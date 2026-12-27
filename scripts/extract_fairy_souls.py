#!/usr/bin/env python3
"""Build data/fairy_souls.json for the Fairy Souls page (fairysouls/).

Source: the Hypixel SkyBlock Wiki (CC BY-NC-SA 3.0), page "Fairy Souls/List" and its sub-page per island
("Fairy Souls/List/Hub", ...). Every soul is one {{FairySoulRow|id=..|x=..|y=..|z=..|location=..|description=..|
walkable=..}} line, so we read those and keep the wiki's own numbering (so "Hub #12" means the same soul here and
on the wiki).

The Exchange rewards (every 5 souls given to Tia = 10 SkyBlock XP, backpack slots at set exchanges) are copied from
the "Fairy Soul" page at the bottom of this file: they change about once a year.

Run:  python3 -I scripts/extract_fairy_souls.py      (data_watch.py re-runs it when the wiki pages change)
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

WIKI = 'https://hypixelskyblock.minecraft.wiki/api.php'
OUT = Path(__file__).resolve().parent.parent / 'data' / 'fairy_souls.json'

# Wiki tab name -> our island key. The keys match map/islands.js (and Hypixel's own "mode" names), so the
# page can draw souls on the same island pictures as the Clan Map. Islands without a picture still get a list.
ISLANDS = {
    'Hub': 'hub',
    'The Farming Islands': 'farming_1',
    'Golemforge': 'mining_1',
    'Deep Caverns': 'mining_2',
    'Dwarven Mines': 'mining_3',
    "Spider's Den": 'combat_1',
    'Crimson Isle': 'crimson_isle',
    'The End': 'combat_3',
    'The Park': 'foraging_1',
    'Moonglade Marsh': 'moonglade_marsh',
    'Torrhus Canyon': 'torrhus_canyon',
    'Critter Safari': 'safari',
    'Backwater Bayou': 'fishing_1',
    'Lotus Atoll': 'lotus_atoll',
    "Jerry's Workshop": 'winter',
    'Rift Dimension': 'rift',
    'Dungeon Hub': 'dungeon_hub',
    'Dungeons': 'dungeons',
}

# Souls with no spot in the world (fishing, Garden visitors, placeable, mineshafts): counted in the total
# but there's nothing to walk to. From the "Miscellaneous Souls" part of the Fairy Soul page.
OTHER = [
    {'id': 'fish', 'name': 'Fishing', 'count': 5,
     'how': 'Your 2nd, 9th and 24th treasure catches are always Fairy Souls, and 2 more can be fished in the Fairy Grotto (0.5% each catch).'},
    {'id': 'garden', 'name': 'Garden visitors', 'count': 2,
     'how': 'The first order you accept from Tia the Fairy and from Bruuh when they visit your Garden.'},
    {'id': 'placeable', 'name': 'Placeable Fairy Soul', 'count': 1,
     'how': 'Place a Placeable Fairy Soul on any Private Island (yours or a friend\'s) and click it.'},
    {'id': 'mineshaft', 'name': 'Glacite Mineshafts', 'count': 1,
     'how': 'Next to the Vanguard Corpse in a Fairy Mineshaft.'},
]

# Tia's exchanges (Fairy Soul page): 5 souls each, +10 SkyBlock XP each, backpack slots at these exchanges.
EXCHANGE = {'souls': 5, 'xp': 10, 'backpack_at': [1, 2, 4, 6, 8, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 44]}


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'ace-hypixel-data/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8')


def wikitext(page):
    q = urllib.parse.urlencode({'action': 'parse', 'page': page, 'prop': 'wikitext', 'format': 'json', 'formatversion': 2})
    return json.loads(get(WIKI + '?' + q))['parse']['wikitext']


def clean(s):
    """Wikitext -> plain text: {{Zone|Taylor's Shop}} -> Taylor's Shop, {{Coordinates|1|2|3}} -> 1, 2, 3, [[A|B]] -> B."""
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    s = re.sub(r'<ref[^>]*?/>|<ref.*?</ref>', '', s, flags=re.S)
    s = re.sub(r'<br\s*/?>', ' ', s)
    for _ in range(4):
        s = re.sub(r'\{\{(?:Coordinates|Coords|Coord)\|([^|}]*)\|([^|}]*)\|([^|}]*)\}\}', r'\1, \2, \3', s, flags=re.I)
        s = re.sub(r'\{\{Key\|([^|}]*)\}\}', r'[\1]', s, flags=re.I)
        s = re.sub(r'\[\[(?:[^|\]]*\|)?([^\]]*)\]\]', r'\1', s)
        # {{Item|X|text=Y}} -> Y, {{Anything|X|...}} -> X (the first argument is the name in nearly every template)
        s = re.sub(r'\{\{[^{}|]+\|[^{}]*?text=([^{}|]*)[^{}]*\}\}', r'\1', s)
        s = re.sub(r'\{\{[^{}|]+\|([^{}|]*)[^{}]*\}\}', r'\1', s)
        s = re.sub(r'\{\{[^{}|]*\}\}', '', s)
    s = s.replace("'''", '').replace("''", '')
    return re.sub(r'\s+', ' ', s).strip()


def args(body):
    """The named arguments of one {{FairySoulRow|...}} call, split on | that aren't inside {{ }} or [[ ]]."""
    out, depth, cur = [], 0, ''
    i = 0
    while i < len(body):
        two = body[i:i + 2]
        if two in ('{{', '[['):
            depth += 1; cur += two; i += 2; continue
        if two in ('}}', ']]'):
            depth -= 1; cur += two; i += 2; continue
        if body[i] == '|' and depth == 0:
            out.append(cur); cur = ''
        else:
            cur += body[i]
        i += 1
    out.append(cur)
    named = {}
    for a in out:
        if '=' in a:
            k, v = a.split('=', 1)
            named[k.strip().lower()] = v.strip()
    return named


def rows_of(text):
    """Every {{FairySoulRow ...}} call in a page (balanced braces, so nested templates stay inside)."""
    out, start = [], 0
    while True:
        i = text.find('{{FairySoulRow', start)
        if i < 0:
            return out
        depth, j = 0, i
        while j < len(text):
            if text.startswith('{{', j):
                depth += 1; j += 2; continue
            if text.startswith('}}', j):
                depth -= 1; j += 2
                if depth == 0:
                    break
                continue
            j += 1
        out.append(text[i + len('{{FairySoulRow'):j - 2])
        start = j


def dungeon_rows(text):
    """The Dungeons tab is a plain table (no coordinates: the rooms move every run). Each row starts with
    !{{Text anchor|D-n}}, then room, how to find it, walkable. Struck-out rows (<s>D-4</s>) were removed in game."""
    out = []
    for raw in re.split(r'\n\|-[^\n]*', text):
        m = re.search(r'^!\{\{Text anchor\|(D-\d+)\}\}\s*$', raw, re.M)
        if not m:
            continue
        cells = [ln[1:] for ln in raw.strip().split('\n') if ln.startswith('|') and not ln.startswith('|}')]
        if len(cells) < 3:
            continue
        walk = cells[2].lower()
        out.append({'n': m.group(1), 'x': None, 'y': None, 'z': None, 'where': clean(cells[0]) + ' room',
                    'what': clean(cells[1]), 'walk': True if 'yes' in walk else False if 'no' in walk else None})
    return out


def num(v):
    try:
        f = float(str(v).replace(',', ''))
        return int(f) if f == int(f) else f
    except ValueError:
        return None


def main():
    index = wikitext('Fairy Souls/List')
    tabs = re.findall(r'\|-\|:Fairy Souls/List/([^|]+)\|([^\n]+)', index)
    if not tabs:
        sys.exit('No island tabs found on "Fairy Souls/List": the page layout changed.')
    islands, total = [], 0
    for page, label in tabs:
        page, label = page.strip(), label.strip()
        key = ISLANDS.get(page) or re.sub(r'[^a-z0-9]+', '_', page.lower()).strip('_')
        souls = []
        text = wikitext('Fairy Souls/List/' + page)
        for body in rows_of(text):
            a = args(body)
            walk = a.get('walkable', '').strip().lower()
            soul = {
                'n': a.get('id', str(len(souls) + 1)),          # the wiki's number ("12", or "RD-1" in the Rift)
                'x': num(a.get('x', '')), 'y': num(a.get('y', '')), 'z': num(a.get('z', '')),
                'where': clean(a.get('location', '')),
                'what': clean(a.get('description', '')),
                'walk': True if walk.startswith('y') else False if walk.startswith('n') else None,
            }
            souls.append(soul)
        if not souls:
            souls = dungeon_rows(text)
        if not souls:
            print(f'warning: no souls on {page}', file=sys.stderr)
            continue
        total += len(souls)
        islands.append({'key': key, 'name': label, 'page': page, 'souls': souls})
        print(f'{label}: {len(souls)}')
    other = sum(o['count'] for o in OTHER)
    data = {
        'v': 1,
        'source': 'https://hypixelskyblock.minecraft.wiki/w/Fairy_Souls/List',
        'total': total + other,
        'islands': islands,
        'other': OTHER,
        'exchange': EXCHANGE,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{total} souls on islands + {other} other = {total + other} -> {OUT}')


if __name__ == '__main__':
    main()
