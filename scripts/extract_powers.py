"""Build data/powers.json for the Magical Power optimizer: every Accessory Power (Maxwell) and its stats.

Source: the community wiki (hypixelskyblock.minecraft.wiki), "Powers/List of Accessory Powers" (base stats in the
wikitext) and "Power Stones/List of Power Stones" (rendered at 250 Accessory Power, divided back to base).
Stats are stored per 1.0 of the Accessory Power multiplier:  multiplier = 29.97 * ln(0.0019 * MP + 1) ^ 1.2

Run from the repo root:  python scripts/extract_powers.py
"""
import html
import json
import math
import os
import re
import urllib.parse
import urllib.request

API = 'https://hypixelskyblock.minecraft.wiki/api.php?'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {'User-Agent': 'ace-hypixel-tools'}
SHORT = {'hp': 'hp', 'def': 'def', 'spd': 'spd', 'str': 'str', 'int': 'int', 'cc': 'cc', 'cd': 'cd', 'as': 'as'}
LONG = {'Health': 'hp', 'Defense': 'def', 'Speed': 'spd', 'Strength': 'str', 'Intelligence': 'int', 'Crit Chance': 'cc',
        'Crit Damage': 'cd', 'Attack Speed': 'as', 'True Defense': 'td', 'Ferocity': 'fer', 'Ability Damage': 'ad',
        'Combat Wisdom': 'cw', 'Magic Find': 'mf'}
ROMAN = {'X': 10, 'XV': 15, 'XX': 20, 'XXV': 25, 'XXX': 30, 'XXXV': 35, 'XL': 40}


def api(**q):
    q.setdefault('format', 'json')
    with urllib.request.urlopen(urllib.request.Request(API + urllib.parse.urlencode(q), headers=UA), timeout=60) as r:
        return json.load(r)


def mult(mp):
    return 29.97 * math.log(0.0019 * mp + 1) ** 1.2


def stat_list(s):
    out = {}
    for v, name in re.findall(r'(-?[\d.]+)[^\w\d-]*(Crit Damage|Crit Chance|True Defense|Attack Speed|Ability Damage|Combat Wisdom|Magic Find|'
                              r'Health|Defense|Speed|Strength|Intelligence|Ferocity)', s):
        out[LONG[name]] = float(v)
    return out


def main():
    powers = []
    wt = api(action='parse', page='Powers/List of Accessory Powers', prop='wikitext')['parse']['wikitext']['*']
    for row in wt.split('\n|-\n'):
        m = re.search(r'\{\{TA\|([^}]+)\}\}', row)
        if not m:
            continue
        body = re.search(r'Stats List\|\n(.*?)\|short', row, re.S).group(1)
        stats = {SHORT[k]: float(v) for v, k in re.findall(r'\*\+?(-?[\d.]+) (\w+)', body) if k in SHORT}
        req = re.search(r'Combat (X[XVL]*|V?I*)\}\}', row)
        powers.append({'id': m.group(1).lower(), 'name': m.group(1), 'stats': stats,
                       'combat': ROMAN.get(req.group(1), 0) if req else 0})

    m250 = mult(250)
    t = api(action='parse', page='Power Stones/List of Power Stones', prop='text')['parse']['text']['*']
    for row in re.findall(r'<tr>(.*?)</tr>', t, re.S):
        cells = [re.sub(r'\s+', ' ', html.unescape(re.sub('<[^>]+>', ' ', c))).strip()
                 for c in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)]
        if len(cells) < 5:
            continue
        stone, name = cells[1], cells[2]
        stats = {k: round(v / m250, 3) for k, v in stat_list(cells[3]).items()}
        req = re.search(r'Combat (\w+)', cells[-1])
        powers.append({'id': name.split(' ')[0].lower(), 'name': name.split(' (')[0], 'stone': stone, 'stats': stats,
                       'bonus': stat_list(cells[4]), 'how': cells[5][:160] if len(cells) > 5 else '',
                       'combat': ROMAN.get(req.group(1), 0) if req else 0})

    out = {'v': 1, 'source': 'hypixelskyblock.minecraft.wiki', 'powers': powers}
    with open(os.path.join(ROOT, 'data', 'powers.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
    print(len(powers), 'powers')


if __name__ == '__main__':
    main()
