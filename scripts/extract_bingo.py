#!/usr/bin/env python3
"""Build data/bingo.json for the Bingo helper (bingo/).

Sources:
  - Hypixel SkyBlock Wiki "Bingo/Tasks" (CC BY-NC-SA 3.0): every personal goal with its hidden difficulty level
    (1-5) and group, collector goal thresholds per level, community goals.
  - SkyHanni-REPO constants/Bingo.json (MIT, hannibal002): a short note + guide for the goals on recent cards.

The live card itself comes from Hypixel's public /v2/resources/skyblock/bingo in the browser, so this file only
has to be re-run when the wiki adds goals or SkyHanni adds tips:  python3 scripts/extract_bingo.py
"""
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

WIKI = 'https://hypixelskyblock.minecraft.wiki/api.php'
TIPS = 'https://raw.githubusercontent.com/hannibal002/SkyHanni-REPO/main/constants/Bingo.json'
OUT = Path(__file__).resolve().parent.parent / 'data' / 'bingo.json'


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'ace-hypixel-data/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8')


def wikitext(page):
    q = urllib.parse.urlencode({'action': 'parse', 'page': page, 'prop': 'wikitext', 'format': 'json', 'formatversion': 2})
    return json.loads(get(WIKI + '?' + q))['parse']['wikitext']


def clean(s):
    """Wikitext -> plain text (templates like {{Green|5}} -> 5, [[A|B]] -> B, {{Item|X}} -> X)."""
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    for _ in range(4):
        s = re.sub(r'\[\[(?:[^|\]]*\|)?([^\]]*)\]\]', r'\1', s)
        s = re.sub(r'\{\{(?:Stat|stat)\|([^|}]*)\|([^|}]*)(?:\|[^}]*)?\}\}', r'\2 \1', s)
        s = re.sub(r'\{\{(?:Stat|stat)\|([^|}]*)\}\}', r'\1', s)
        s = re.sub(r'\{\{(?:Item|MobSprite|NPCSprite|Zone|Skl|Coins|Pelts|Collection)\|([^|}]*)(?:\|[^}]*)?\}\}', r'\1', s)
        s = re.sub(r'\{\{(?:Common|Uncommon|Rare|Epic|Legendary)\}\}', lambda m: m.group(0)[2:-2], s)
        s = re.sub(r'\{\{Bc\}\}', '', s)
        s = re.sub(r'\{\{[A-Za-z]+\|([^{}]*)\}\}', lambda m: m.group(1).split('|')[-1], s)
    s = s.replace("'''", '').replace("''", '')
    return re.sub(r'\s+', ' ', s).strip()


def rows(table):
    """Split a wikitable into rows of cells, following rowspan so every row has its full set of cells."""
    out, carry = [], {}
    for raw in re.split(r'\n\|-[^\n]*', table):
        lines = [ln for ln in raw.strip().split('\n') if ln.startswith('|') and not ln.startswith('|}') and not ln.startswith('|-')]
        if not lines:
            continue
        cells = []
        for ln in lines:
            cells += [c for c in re.split(r'\s*\|\|\s*', ln[1:])]
        col, row, i = 0, [], 0
        while i < len(cells) or col in carry:
            if col in carry:
                v, n = carry[col]
                row.append(v)
                if n <= 1:
                    del carry[col]
                else:
                    carry[col] = (v, n - 1)
            else:
                c = cells[i]
                i += 1
                m = re.match(r'\s*rowspan="(\d+)"\s*\|\s*(.*)', c)
                if m:
                    c = m.group(2)
                    carry[col] = (c, int(m.group(1)) - 1)
                row.append(c)
            col += 1
        out.append([x.strip() for x in row])
    return out


def num(s):
    s = s.replace(',', '').strip()
    m = re.match(r'([\d.]+)\s*([KM]?)', s, re.I)
    if not m:
        return None
    v = float(m.group(1)) * {'': 1, 'K': 1e3, 'M': 1e6}[m.group(2).upper()]
    return int(v) if v == int(v) else v


def main():
    t = wikitext('Bingo/Tasks')
    tables = re.findall(r'\{\|.*?\n\|\}', t, flags=re.S)
    goals, collectors, community = {}, {}, {}
    for tb in tables:
        head = clean(re.search(r'!\s*colspan="\d+"\s*\|\s*(.*)', tb).group(1)) if 'colspan' in tb else ''
        body = rows(tb.split('\n', 1)[1])
        if 'Across Difficulty Levels' in head and 'Collector' not in head:
            for r in body:
                if len(r) < 3:
                    continue
                name, group, req = clean(r[0]), clean(r[1]), r[2]
                req = re.sub(r'\{\{(Common|Uncommon|Rare|Epic|Legendary)\}\}', r'\1', req)
                req = re.sub(r'\{\{Stat\|(\w+)\|([^{}|]*/[^{}|]*)\}\}', r'{{Green|\2}} \1', req)
                # "Obtain {{Green|7/12/17/22/-}} unique Accessories." -> levels with values 7, 12, 17, 22
                m = re.search(r'\{\{\w+\|([^{}|]*/[^{}|]*)(?:\|[^{}]*)?\}\}', req)
                vals = m.group(1).split('/') if m else []
                levels = {str(i + 1): v.strip() for i, v in enumerate(vals) if v.strip() not in ('-', '-%')}
                g = goals.setdefault(name, {'group': group or None, 'req': clean(re.sub(r'\{\{\w+\|[^{}|]*/[^{}]*\}\}', 'N', req)), 'levels': {}})
                if len(levels) == 0:
                    continue
                for k, v in levels.items():
                    g['levels'].setdefault(k, []).append(v)
        elif 'Each Difficulty Level' in head or (head.startswith('Personal: ') and 'Removed' not in head and 'Collector' not in head and 'Across' not in head):
            for r in body:
                if len(r) < 4 or not r[0].strip().isdigit():
                    continue
                goals[clean(r[1])] = {'group': clean(r[2]) or None, 'req': clean(r[3]), 'level': int(r[0])}
        elif 'Collector' in head:
            for r in body:
                if len(r) < 2:
                    continue
                m = re.search(r'\{\{Green\|([^}]*)\}\}', r[1])
                if m:
                    collectors[clean(r[0])] = [num(v) for v in m.group(1).split('/')]
        elif 'Community' in head:
            for r in body:
                if len(r) >= 2:
                    community.setdefault(clean(r[0]), []).append(clean(r[1]))
    # Level 1-5 numbers as plain numbers where they are numbers (keep words like "Medium" or "Silver" as text).
    for g in goals.values():
        if 'levels' in g:
            g['levels'] = {k: [num(x) if num(x) is not None and re.fullmatch(r'[\d.,]+\s*[KM]?%?', x) else x for x in v]
                           for k, v in g['levels'].items()}
    tips = {}
    try:
        for k, v in json.loads(get(TIPS))['bingo_tips'].items():
            tips[k.replace(' (Community Goal)', '')] = {'difficulty': v.get('difficulty'), 'note': v.get('note', []), 'guide': v.get('guide', [])}
    except Exception as e:  # tips are a bonus: build without them
        print('SkyHanni tips not loaded:', e)
    data = {
        '_about': 'Built by scripts/extract_bingo.py from the Hypixel SkyBlock Wiki Bingo/Tasks (CC BY-NC-SA 3.0) and SkyHanni-REPO Bingo.json (MIT).',
        'goals': dict(sorted(goals.items())),
        'collectors': dict(sorted(collectors.items())),
        'community': dict(sorted(community.items())),
        'tips': tips,
    }
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{len(goals)} personal goals, {len(collectors)} collector items, {len(community)} community goals, {len(tips)} tips -> {OUT}')


if __name__ == '__main__':
    main()
