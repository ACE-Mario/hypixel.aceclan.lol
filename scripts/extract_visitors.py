"""Builds data/visitors.json for the Garden Visitors page (visitors/).

Sources:
  * hypixelskyblock.minecraft.wiki: Garden_Visitors/List (rarity, requirements, wanted items, bonus rewards)
    and The_Garden/Visitor_Milestones (milestone tiers)
  * SkyHanni-REPO constants/Garden.json: visitor head skins + garden level XP table
  * data/recipes.json: how many raw crops each compacted crop item is worth

Run:  python3 scripts/extract_visitors.py [path/to/SkyHanni-REPO]
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIKI = 'https://hypixelskyblock.minecraft.wiki/api.php?action=parse&prop=wikitext&format=json&page='
SH_REPO = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shr'


def wiki(page):
    req = urllib.request.Request(WIKI + urllib.parse.quote(page), headers={'User-Agent': 'ace-hypixel-site-builder'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)['parse']['wikitext']['*']


ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50}


def roman(s):
    total = 0
    for i, ch in enumerate(s):
        v = ROMAN.get(ch, 0)
        total += -v if i + 1 < len(s) and ROMAN.get(s[i + 1], 0) > v else v
    return total


def plain(t):
    """Wikitext -> short plain text (one line per <br>)."""
    t = re.sub(r'<ref[^>]*/>', '', t)
    t = re.sub(r'<ref[^>]*>.*?</ref>', '', t, flags=re.S)
    t = re.sub(r'<ref[^>]*>.*', '', t, flags=re.S)       # unclosed ref (multi-line, cut off by the row split)
    t = re.sub(r'<!--.*?-->', '', t, flags=re.S)
    t = re.sub(r'<del>.*?</del>', '', t, flags=re.S)
    t = re.sub(r'\{\{Footnote\|.*?\}\}', '', t, flags=re.S)
    for _ in range(6):
        t = re.sub(r'\{\{(?:Item|Ench|EnchantmentsLink|PotN|NPC|NPCSprite)\|([^{}|]+)(?:\|[^{}]*)?\}\}',
                   lambda m: m.group(1).strip() + (_amt(m.group(0))), t)
        t = re.sub(r'\{\{Skl\|(\w+)\|([IVXL]+)\}\}', lambda m: f'{m.group(1)} {roman(m.group(2))}', t, flags=re.I)
        t = re.sub(r'\{\{Skill XP\|\+?([^{}]+)\}\}', r'+\1 XP', t)
        t = re.sub(r'\{\{(?:Copper|Brass)\|([^{}]+)\}\}', r'\1 Brass', t)
        t = re.sub(r'\{\{(?:Red|Green|Aqua|Gray|Dark Gray|Mithril|Gemstone|Reputation|Pelts|Sowdust)\|([^{}]+)\}\}', r'\1', t)
        t = re.sub(r'\{\{Chance\|([^{}|]+)(?:\|[^{}]*)?\}\}', r'\1', t)
        t = re.sub(r'\{\{Item List\|([^{}]+)\}\}', lambda m: ' + '.join(x.strip() for x in m.group(1).split('|')), t)
        t = re.sub(r'\{\{(Uncommon|Rare|Legendary|Mythic|Special)(?:\|[^{}]*)?\}\}', r'\1', t)
        t = re.sub(r'\{\{(?:bc)\}\}', '', t)
        t = re.sub(r'\{\{[^{}]*\}\}', '', t)
    t = re.sub(r"'''?", '', t)
    t = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', t)
    t = t.replace('&nbsp;', ' ')
    lines = []
    for part in re.split(r'<br\s*/?>|<hr\s*/?>|\n', t):
        part = re.sub(r'<[^>]+>', '', part).strip(' *-')
        part = re.sub(r'\s+', ' ', part).strip()
        if part:
            lines.append(part)
    return lines


def _amt(tpl):
    m = re.search(r'amount=([\d,]+)', tpl)
    return f' x{m.group(1)}' if m else ''


def parse_list(text):
    out = []
    text = re.sub(r'<ref[^>/]*>.*?</ref>', '', text, flags=re.S)
    rows = text.split('\n|-')
    span = {'left': 0, 'text': ''}
    for row in rows[1:]:
        cells = [c for c in re.split(r'\n\| ?', '\n' + row.strip()) if c is not None][1:]
        if len(cells) == 5 and span['left'] > 0:   # inside a rowspan reward cell (the mayors share one)
            cells.append(span['text'])
        if len(cells) < 6:
            continue
        img, name, rarity, req, wants, rewards = cells[:6]
        m = re.match(r'\s*rowspan="(\d+)"\s*\|(.*)', rewards, flags=re.S)
        if m:
            rewards = m.group(2)
            span.update(left=int(m.group(1)), text=rewards)
        span['left'] -= 1
        name = plain(name)[0] if plain(name) else None
        if not name:
            continue
        rar = re.search(r'\{\{(Uncommon|Rare|Legendary|Mythic|Special)', rarity)
        lvl = re.search(r'data-sort-value="(\d+)"', req)
        req_body = req.split('|', 1)[1] if 'data-sort-value' in req else req
        reqs = [r for r in plain(req_body) if not re.match(r'^Garden \d+$', r)]
        img_m = re.search(r'File:([^|\]]+)', img)
        out.append({
            'name': name,
            'rarity': (rar.group(1) if rar else 'Uncommon').upper(),
            'level': int(lvl.group(1)) if lvl else 1,
            'req': reqs,
            'wants': plain(wants),
            'bonus': plain(rewards),
            'img': img_m.group(1).strip() if img_m else None,
            'note': 'counts as Rare for rewards' if 'counts as {{Rare}}' in rarity else None,
        })
    return out


def parse_milestones(text):
    tabs = {}
    for name, body in re.findall(r'\|-\|([^=]+)=(.*?)(?=\|-\||</tabber>)', text, flags=re.S):
        tiers = []
        for row in body.split('\n|-')[1:]:
            cells = [c.strip() for c in row.strip().split('\n| ')]
            cells = [re.sub(r'^\|\s*', '', c) for c in cells]
            if len(cells) < 4 or not cells[0].isdigit():
                continue
            need = int(re.sub(r'\D', '', plain(cells[2])[0]))
            rw = plain(cells[3])
            tiers.append({'tier': int(cells[0]), 'need': need, 'rewards': rw})
        tabs[name.strip()] = tiers
    return tabs


def skin_hash(b64):
    try:
        import base64
        j = json.loads(base64.b64decode(b64 + '==='))
        return j['textures']['SKIN']['url'].rsplit('/', 1)[1]
    except Exception:
        return None


def raw_counts():
    """Compacted crop item -> (base crop id, raw crops per item), from recipes.json crafting."""
    rec = json.load(open(os.path.join(ROOT, 'data', 'recipes.json')))
    items, names = rec['items'], rec['names']
    bases = ['WHEAT', 'CARROT_ITEM', 'POTATO_ITEM', 'PUMPKIN', 'SUGAR_CANE', 'MELON', 'CACTUS', 'INK_SACK:3',
             'BROWN_MUSHROOM', 'RED_MUSHROOM', 'NETHER_STALK', 'MOONFLOWER', 'DOUBLE_PLANT', 'WILD_ROSE',
             'MUTTON', 'PORK', 'RABBIT', 'SEEDS', 'HAY_BLOCK', 'MELON_BLOCK']
    memo = {}

    def expand(iid, depth=0):
        if iid in memo:
            return memo[iid]
        if iid in bases or depth > 8:
            return {iid: 1.0}
        craft = next((r for r in items.get(iid, []) if r.get('type') == 'craft'), None)
        if not craft:
            return {iid: 1.0}
        out_n = craft.get('out', 1) or 1
        tot = {}
        for cell in craft.get('grid', []):
            if not cell:
                continue
            cid, _, n = cell.rpartition(':') if re.search(r':\d+$', cell) else (cell, '', '1')
            cid = re.sub(r'-(\d+)$', r':\1', cid)
            for k, v in expand(cid, depth + 1).items():
                tot[k] = tot.get(k, 0) + v * int(n) / out_n
        memo[iid] = tot
        return tot

    # hay bale / melon block are themselves compacted
    fold = {'HAY_BLOCK': ('WHEAT', 9), 'MELON_BLOCK': ('MELON', 9)}
    out = {}
    for iid in items:
        nm = (names.get(iid) or ['', ''])[1]
        if not re.search(r'Enchanted|Mutant|Polished|Compacted|Box of Seeds|Hay Bale|Golden Carrot|Melon Block|Bread', nm):
            continue
        tot = expand(iid)
        for k, (b, n) in fold.items():
            if k in tot:
                tot[b] = tot.get(b, 0) + tot.pop(k) * n
        if len(tot) == 1:
            (b, n), = tot.items()
            if b in bases and n > 1:
                out[iid] = [b, round(n, 3)]
    # Hypixel's own ids for the classic hay bales (recipes.json has no recipe for them)
    out['ENCHANTED_HAY_BLOCK'] = ['WHEAT', 1296]
    out['TIGHTLY_TIED_HAY_BALE'] = ['WHEAT', 20736]
    return out


def main():
    lst = parse_list(wiki('Garden_Visitors/List'))
    miles = parse_milestones(wiki('The_Garden/Visitor_Milestones'))
    sh = json.load(open(os.path.join(SH_REPO, 'constants', 'Garden.json')))
    shv = {k.lower(): v for k, v in sh['visitors'].items()}
    for v in lst:
        s = shv.get(v['name'].lower())
        if s:
            sk = s.get('skinOrType', '')
            h = skin_hash(sk) if not sk.startswith('Entity') else None
            if h:
                v['skin'] = h
            elif sk.startswith('Entity'):
                v['mob'] = sk[6:]
            if s.get('need_items'):
                v['crops'] = s['need_items']
    data = {
        'source': 'hypixelskyblock.minecraft.wiki Garden Visitors (CC BY-NC-SA 3.0) + SkyHanni-REPO',
        'visitors': sorted(lst, key=lambda v: v['name'].lower()),
        'milestones': {'unique': miles.get('Unique Visitors Served', []), 'accepted': miles.get('Offers Accepted', [])},
        'gardenXp': sh['garden_exp'],
        'raw': raw_counts(),
    }
    path = os.path.join(ROOT, 'data', 'visitors.json')
    with open(path, 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    print(len(lst), 'visitors,', len(data['raw']), 'compacted items ->', path)


if __name__ == '__main__':
    main()
