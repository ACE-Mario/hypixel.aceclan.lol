#!/usr/bin/env python3
"""Build data/slayers.json for the Slayer Planner (slayers/).

Sources (Hypixel SkyBlock Wiki, CC BY-NC-SA 3.0):
  - One page per boss (Revenant Horror, Tarantula Broodfather, ...): the {{Mob Variants}} block gives each tier's
    start cost, the Combat XP the quest needs and the Slayer XP it gives; the {{Mob Drops Table}} per tier lists
    every drop with its flat chance (since the Nov 17 2026 slayer update) and the slayer level it needs.
    The Riftstalker Bloodfiend page has no Mob Variants block: its costs (in Motes) come from its Spawning table.
  - "Slayer": the XP needed for each level and the Vampire XP per tier (copied into LEVELS / VAMPIRE_XP below,
    because that table is all rowspans; data_watch.py lists the page under review when it changes).
  - "RNG Meter" (Template:RNG Meter/Slayer): Required Slayer XP = 100 x multiplier / highest base drop chance (%),
    multiplier 225 for Vampire and 500 for the rest; dyes have a fixed requirement (DYES below).

Item names become ids through data/codex/index.json, so the page can show icons and link Codex pages.
Run:  python3 -I scripts/extract_slayers.py
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

WIKI = 'https://hypixelskyblock.minecraft.wiki/api.php'
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'slayers.json'

# id (the key Hypixel's profile uses under member.slayer.slayer_bosses) -> boss page, token drop, colour code
BOSSES = [
    ('zombie', 'Revenant Horror', 'Zombie', 'REVENANT_FLESH', '2'),
    ('spider', 'Tarantula Broodfather', 'Spider', 'TARANTULA_WEB', '4'),
    ('wolf', 'Sven Packmaster', 'Wolf', 'WOLF_TOOTH', 'f'),
    ('enderman', 'Voidgloom Seraph', 'Enderman', 'NULL_SPHERE', '5'),
    ('blaze', 'Inferno Demonlord', 'Blaze', 'DERELICT_ASHE', '6'),
    ('vampire', 'Riftstalker Bloodfiend', 'Vampire', 'COVEN_SEAL', 'c'),
]

# Cumulative Slayer XP for levels 1..9 (wiki "Slayer", Slayer Levels table).
LEVELS = {
    'zombie': [5, 15, 200, 1000, 5000, 20000, 100000, 400000, 1000000],
    'spider': [5, 25, 200, 1000, 5000, 20000, 100000, 400000, 1000000],
    'wolf': [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000],
    'enderman': [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000],
    'blaze': [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000],
    'vampire': [20, 75, 240, 840, 2400],
}
VAMPIRE_XP = [10, 25, 60, 120, 150]          # the Bloodfiend page has no XP per tier
TIER_XP = [5, 25, 100, 500, 1500]            # the other bosses (wiki "Slayer"), used when a boss page leaves one out
RNG_MULT = {'vampire': 225, 'other': 500}
DYES = {'Matcha Dye': 25000000, 'Brick Red Dye': 25000000, 'Celeste Dye': 25000000, 'Byzantium Dye': 25000000,
        'Sangria Dye': 500000, 'Flame Dye': 25000000}
# Slayer bonus rewards for levels on Zombie, Spider AND Wolf (wiki "Slayer", Rewards)
VETERAN = {'discount_level': 7, 'discount': 0.04}


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'ace-hypixel-data/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8')


def wikitext(page):
    q = urllib.parse.urlencode({'action': 'parse', 'page': page, 'prop': 'wikitext', 'format': 'json', 'formatversion': 2})
    return json.loads(get(WIKI + '?' + q))['parse']['wikitext']


def num(s):
    s = re.sub(r'<ref.*?(/>|</ref>)', '', str(s)).replace(',', '').strip()
    m = re.match(r'([\d.]+)\s*([km]?)', s, re.I)
    if not m:
        return None
    v = float(m.group(1)) * {'': 1, 'k': 1e3, 'm': 1e6}[m.group(2).lower()]
    return int(v) if v == int(v) else v


def chance(s):
    """'0.1%' -> 0.1, '1/25k' -> 0.004 (always a percentage)."""
    s = s.strip().replace(',', '')
    if s.endswith('%'):
        return float(s[:-1])
    m = re.match(r'(\d+(?:\.\d+)?)\s*/\s*([\d.]+\s*[km]?)', s, re.I)
    if m:
        return float(m.group(1)) / num(m.group(2)) * 100
    return None


def balanced(text, start):
    """End index (exclusive) of the {{...}} that opens at text[start]."""
    depth, j = 0, start
    while j < len(text):
        if text.startswith('{{', j):
            depth += 1; j += 2; continue
        if text.startswith('}}', j):
            depth -= 1; j += 2
            if depth == 0:
                return j
            continue
        j += 1
    return j


def blocks(text, name):
    out, i = [], 0
    while True:
        i = text.find('{{' + name, i)
        if i < 0:
            return out
        j = balanced(text, i)
        out.append(text[i:j])
        i = j


def field(block, key):
    m = re.search(r'\|\s*' + key + r'\s*=\s*([^\n|]*)', block)
    return m.group(1).strip() if m else ''


def names_to_ids():
    idx = json.loads((ROOT / 'data' / 'codex' / 'index.json').read_text(encoding='utf-8'))
    out = {}
    for row in idx['items']:
        iid, name = row[0], row[1]
        out.setdefault(name.lower(), iid)
    return out


ROMAN = {'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10}


def item_id(name, ids):
    """Drop name -> SkyBlock id ('Enchanted Book &Smite VI&' -> ENCHANTMENT_SMITE_6), or None."""
    m = re.match(r'Enchanted Book &(.+?) ([IVX]+)&', name)
    if m:
        return 'ENCHANTMENT_' + re.sub(r'[^A-Z0-9]+', '_', m.group(1).upper()).strip('_') + '_' + str(ROMAN.get(m.group(2), 1))
    return ids.get(name.lower())


def pretty(name):
    m = re.match(r'Enchanted Book &(.+?)&', name)
    return f'Enchanted Book ({m.group(1)})' if m else name


def boss(bid, page, label, token, colour, ids):
    text = wikitext(page)
    tiers = []
    mv = blocks(text, 'Mob Variants')
    if mv:
        b = mv[0]
        for t in range(1, 6):
            sfx = '' if t == 1 else str(t)
            cost = num(field(b, 'slayer_cost' + sfx))
            if cost is None:
                break
            tiers.append({'tier': t, 'cost': cost, 'combat_xp': num(field(b, 'slayer_combat_xp_required' + sfx)),
                          'xp': num(field(b, 'slayer_xp_reward' + sfx)) or TIER_XP[t - 1]})
    else:
        # Bloodfiend: Spawning table rows "{{motes|2000}}" + "{{Skill XP|+360 Combat...}}"
        costs = [int(x) for x in re.findall(r'\{\{motes\|(\d+)\}\}', text)][:5]
        cxp = [int(x) for x in re.findall(r'\{\{Skill XP\|\+([\d,]+) Combat', text)][:5]
        for t, c in enumerate(costs, 1):
            tiers.append({'tier': t, 'cost': c, 'combat_xp': cxp[t - 1] if t - 1 < len(cxp) else None, 'xp': VAMPIRE_XP[t - 1]})
    # drops: one Mob Drops Table per tier, in order
    tables = blocks(text, 'Mob Drops Table')
    for t, tab in zip(tiers, tables):
        drops = []
        for row in blocks(tab[2:], 'Mob Drops Row'):
            name = field(row, 'drop')
            ch = chance(field(row, 'chance'))
            if not name or ch is None:
                continue
            req = re.search(r'(\d+)\s*$', field(row, 'requirement'))
            drops.append({'name': pretty(name), 'id': item_id(name, ids), 'count': field(row, 'count'),
                          'chance': ch, 'level': int(req.group(1)) if req else 0})
        t['drops'] = drops
    if len(tables) < len(tiers):
        print(f'warning: {page}: {len(tiers)} tiers but {len(tables)} drop tables', file=sys.stderr)
    mult = RNG_MULT['vampire' if bid == 'vampire' else 'other']
    # RNG meter: every non-token drop of tier 3+ (the meter only fills from T3+), with the best base chance per tier
    rng = {}
    for t in tiers:
        for d in t.get('drops', []):
            if d['chance'] >= 100 or d['id'] == token:
                continue
            r = rng.setdefault(d['name'], {'name': d['name'], 'id': d['id'], 'level': d['level'], 'chances': {}})
            r['chances'][str(t['tier'])] = d['chance']
    meter = []
    for r in rng.values():
        meter.append(dict(r, fixed=DYES.get(r['name'])))
    print(f'{label}: {len(tiers)} tiers, {sum(len(t.get("drops", [])) for t in tiers)} drops, {len(meter)} meter items')
    return {'id': bid, 'name': page, 'type': label, 'token': token, 'colour': colour,
            'currency': 'motes' if bid == 'vampire' else 'coins', 'levels': LEVELS[bid], 'rng_mult': mult,
            'tiers': tiers, 'meter': meter}


def main():
    ids = names_to_ids()
    data = {'v': 1, 'source': 'https://hypixelskyblock.minecraft.wiki/w/Slayer', 'veteran': VETERAN,
            'bosses': [boss(*b, ids) for b in BOSSES]}
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print('->', OUT)


if __name__ == '__main__':
    main()
