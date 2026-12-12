"""Build data/minion_calc.json (what each minion makes) for the Minion Planner and Unique Minions pages.

Drops, averages, skill XP and compacting chains come from the SkyBlock wiki's
Module:Minion/Data (hypixelskyblock.minecraft.wiki, CC BY-NC-SA 3.0). The Lua
table is parsed as text here, never run. Item names are mapped to NEU ids with
data/recipes.json. Tier XII NPC trades (and their upgrade stones) come from
recipes.json "npc" recipes so the Unique Minions page can price them.

usage: python -I scripts/extract_minion_calc.py [Module_Minion_Data.lua]
       (with no file it downloads the module from the wiki API)
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIKI = 'https://hypixelskyblock.minecraft.wiki/api.php'

# ---------- tiny Lua table-literal parser (no code is executed) ----------
TOK = re.compile(r"""\s*(?:(--\[\[.*?\]\])|(--[^\n]*)|(\[\[.*?\]\])|('(?:\\.|[^'\\])*')|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(.))""", re.S)


def tokens(src):
    out = []
    for m in TOK.finditer(src):
        bc, lc, ls, sq, dq, num, ident, ch = m.groups()
        if bc or lc:
            continue
        if ls:
            out.append(('s', ls[2:-2]))
        elif sq or dq:
            v = (sq or dq)[1:-1]
            out.append(('s', re.sub(r'\\(.)', lambda x: {'n': '\n', 't': '\t'}.get(x.group(1), x.group(1)), v)))
        elif num:
            out.append(('n', float(num) if re.search(r'[.eE]', num) else int(num)))
        elif ident:
            out.append(('i', ident))
        elif ch and ch.strip():
            out.append(('c', ch))
    return out


class Parser:
    def __init__(self, toks):
        self.t, self.i = toks, 0

    def peek(self, k=0):
        return self.t[self.i + k] if self.i + k < len(self.t) else (None, None)

    def take(self):
        self.i += 1
        return self.t[self.i - 1]

    def value(self):
        k, v = self.take()
        if k in ('s', 'n'):
            return v
        if k == 'i':
            return {'true': True, 'false': False, 'nil': None}.get(v, v)
        if (k, v) == ('c', '{'):
            return self.table()
        if (k, v) == ('c', '-'):
            return -self.value()
        raise ValueError(f'unexpected {k} {v!r} at token {self.i}')

    def table(self):
        arr, obj = [], {}
        while True:
            k, v = self.peek()
            if (k, v) == ('c', '}'):
                self.take()
                break
            if (k, v) == ('c', '['):
                self.take()
                key = self.value()
                assert self.take() == ('c', ']') and self.take() == ('c', '=')
                obj[str(key)] = self.value()
            elif k == 'i' and self.peek(1) == ('c', '='):
                self.take()
                self.take()
                obj[v] = self.value()
            else:
                arr.append(self.value())
            if self.peek() in (('c', ','), ('c', ';')):
                self.take()
        if obj and arr:
            obj.update({str(n): a for n, a in enumerate(arr, 1)})
        return obj if obj else arr


def parse_return_table(src):
    p = Parser(tokens(src))
    while p.i < len(p.t):
        if p.take() == ('i', 'return') and p.peek() == ('c', '{'):
            p.take()
            return p.table()
    raise ValueError('no "return {" table found')


def fetch_module():
    q = urllib.parse.urlencode({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main',
                                'format': 'json', 'titles': 'Module:Minion/Data'})
    req = urllib.request.Request(f'{WIKI}?{q}', headers={'User-Agent': 'ace-hypixel-tools'})
    with urllib.request.urlopen(req, timeout=60) as r:
        page = next(iter(json.load(r)['query']['pages'].values()))
    return page['revisions'][0]['slots']['main']['*']


src = open(sys.argv[1], encoding='utf-8').read() if len(sys.argv) > 1 else fetch_module()
wiki = parse_return_table(src)

recipes = json.load(open(os.path.join(ROOT, 'data', 'recipes.json'), encoding='utf-8'))
minions = json.load(open(os.path.join(ROOT, 'data', 'minions.json'), encoding='utf-8'))

names = {}
for iid, (_, n) in sorted(recipes['names'].items(), key=lambda x: len(x[0])):
    names.setdefault(re.sub('§.', '', n).lower(), iid)
# Wiki names that differ from NEU's (or that NEU uses for a different item).
ALIAS = {
    'block of lapis lazuli': 'LAPIS_BLOCK', 'enchanted clay block': 'ENCHANTED_CLAY_BLOCK',
    'sulphur': 'SULPHUR_ORE', 'coin': 'SKYBLOCK_COIN', 'fishing minion xii upgrade stone': 'GENERATOR_UPGRADE_STONE_FISHING_12',
}
missing = set()


def iid(name):
    n = name.strip().lower()
    if n in ALIAS:
        return ALIAS[n]
    if n in names:
        return names[n]
    missing.add(name)
    return None


SKILL = {'Farming': 'Farming', 'Mining': 'Mining', 'Combat': 'Combat', 'Foraging': 'Foraging', 'Fishing': 'Fishing'}


def xp(v, mtype):
    """'0.3 Farming' or 0.3 (skill from the minion type) -> [amount, skill] or None."""
    if v in (None, ''):
        return None
    if isinstance(v, (int, float)):
        return [v, SKILL.get(mtype)] if v and SKILL.get(mtype) else None
    m = re.match(r'([\d.]+)\s*(\w+)', str(v))
    return [float(m.group(1)), m.group(2)] if m and float(m.group(1)) else None


def rules(lists):
    """Compacting/smelting steps: [from, to, how many from make one]."""
    out, seen = [], set()
    for lst in lists:
        for d in lst or []:
            f = d.get('from')
            if not f or not f.get('item'):
                continue
            a, b = iid(f['item']), iid(d['item'])
            if a and b and a not in seen:
                seen.add(a)
                out.append([a, b, f.get('num') or 1])
    return out


neu_by_name = {m['name'].lower(): m['id'] for m in minions['minions']}
out = {}
for wname, w in wiki.items():
    mid = neu_by_name.get(f'{wname} minion'.lower())
    if not mid:
        print('no NEU minion for', wname, file=sys.stderr)
        continue
    mtype = w.get('type', '')
    items = []
    for it in w.get('items', []):
        i = iid(it['item'])
        if not i:
            continue
        row = {'id': i, 'avg': it.get('avg', 1)}
        x = xp(it.get('exp'), mtype)
        if x:
            row['xp'] = x
        if it.get('condition'):
            row['if'] = it['condition']
            if it.get('converts'):
                row['replaces'] = iid(it['converts'])
        items.append(row)
    drops = w.get('drops', {})
    entry = {
        'wiki': wname, 'type': mtype,
        'items': items,
        'smelt': rules([drops.get('smelter')]),
        'compactor': rules([drops.get('compactor'), drops.get('smelter_compactor')]),
        'sc': rules([drops.get('sc3000'), drops.get('smelter_sc3000'), drops.get('flintshovel_sc3000'),
                     drops.get('enchantedegg_sc3000'), drops.get('thornyvines_sc3000')]),
        'tba': [s.get('tba') for s in w.get('stats', [])],
        'storage': [s.get('storage') for s in w.get('stats', [])],
    }
    if drops.get('thornyvines'):
        entry['thorny'] = [{'id': iid(d['item']), 'avg': d.get('avg', 1)} for d in drops['thornyvines']]
    if drops.get('hunterknife'):
        entry['knife'] = rules([[{'item': d['item'], 'from': {'item': 'Potato', 'num': 1}} for d in drops['hunterknife']]])
    if drops.get('legendaryinfernofuel'):
        entry['inferno'] = [{'id': iid(d['item']), 'avg': d.get('avg')} for d in drops['legendaryinfernofuel']]
    out[mid] = entry

# Tier XII NPC trades (and the upgrade stones some tier XII recipes use), for pricing in Unique Minions.
trades = {}
for m in minions['minions']:
    top = m['tiers'][-1]
    if top['tier'] != 12:
        continue
    rs = [r for r in recipes['items'].get(f"{m['id']}_GENERATOR_12", []) if r.get('type') in ('npc', 'trade')]
    ins = [list(x) for x in (rs[0]['in'] if rs else top['in'])]
    flat = []
    for i, n in ins:
        if i.startswith('GENERATOR_UPGRADE_STONE_'):
            st = [r for r in recipes['items'].get(i, []) if r.get('type') == 'npc']
            flat += [list(x) for x in st[0]['in']] if st else [[i, n]]
        elif i != f"{m['id']}_GENERATOR_11":
            flat.append([i, n])
    if flat:
        trades[m['id']] = {'in': flat, 'npc': (rs[0].get('npc') if rs else '')}

# Raw materials for every minion ingredient (for Ironman: what you actually have to gather).
# Expands non-vanilla crafting recipes all the way down; stops at vanilla items and things with no crafting recipe.
VANILLA = set(recipes.get('vanilla', []))


def craft_of(i):
    for r in recipes['items'].get(i, []):
        if r.get('type') == 'craft' and r.get('grid'):
            return r
    return None


raw_memo = {}
# Vanilla blocks that minions (and sacks) deal in as their smaller item.
VANILLA_SPLIT = {'SNOW_BLOCK': ('SNOW_BALL', 4)}


def raw(i, seen=()):
    if i in raw_memo:
        return raw_memo[i]
    if i in VANILLA_SPLIT:
        b, k = VANILLA_SPLIT[i]
        return {b: float(k)}
    r = craft_of(i)
    if i in VANILLA or not r or i in seen or len(seen) > 6:
        return {i: 1.0}
    out = {}
    for cell in r['grid']:
        if not cell:
            continue
        cid, _, n = cell.rpartition(':')
        if not cid:
            cid, n = n, '1'
        for b, k in raw(cid, seen + (i,)).items():
            out[b] = out.get(b, 0) + k * float(n) / (r.get('out') or 1)
    raw_memo[i] = out
    return out


ingredients = set()
for m in minions['minions']:
    for t in m['tiers']:
        ingredients.update(i for i, _ in t['in'])
for t in trades.values():
    ingredients.update(i for i, _ in t['in'])
raw_map = {}
for i in sorted(ingredients):
    if '_GENERATOR_' in i or i == 'SKYBLOCK_COIN':
        continue
    r = raw(i)
    if r != {i: 1.0}:
        raw_map[i] = [[b, round(n, 4)] for b, n in sorted(r.items())]

# Display names (NEU colour code + name) for every item the pages show.
GEAR = ['SUPER_COMPACTOR_3000', 'DWARVEN_COMPACTOR', 'COMPACTOR', 'AUTO_SMELTER', 'DIAMOND_SPREADING', 'POTATO_SPREADING',
        'MINION_EXPANDER', 'FLYCATCHER_UPGRADE', 'ENCHANTED_EGG', 'FLINT_SHOVEL', 'HUNTER_KNIFE', 'ENCHANTED_SHEARS', 'CORRUPT_SOIL',
        'BERBERIS_FUEL_INJECTOR', 'LESSER_SOULFLOW_ENGINE', 'SOULFLOW_ENGINE', 'COAL', 'COAL_BLOCK', 'ENCHANTED_BREAD',
        'ENCHANTED_COAL', 'ENCHANTED_CHARCOAL', 'SOLAR_PANEL', 'ENCHANTED_LAVA_BUCKET', 'MAGMA_BUCKET', 'PLASMA_BUCKET',
        'EVERBURNING_FLAME', 'HAMSTER_WHEEL', 'FOUL_FLESH', 'CHEESE_FUEL', 'CATALYST', 'HYPER_CATALYST', 'THORNY_VINES',
        'DAYSWITCH', 'NIGHTSWITCH', 'BUDGET_HOPPER', 'ENCHANTED_HOPPER', 'MITHRIL_INFUSION', 'FREE_WILL', 'POSTCARD',
        'SMALL_ENCHANTED_CHEST', 'MEDIUM_ENCHANTED_CHEST', 'LARGE_ENCHANTED_CHEST', 'XLARGE_ENCHANTED_CHEST',
        'XXLARGE_ENCHANTED_CHEST', 'SULPHUR_ORE', 'CORRUPTED_FRAGMENT', 'RAW_SOULFLOW', 'LUSH_BERBERIS', 'DIAMOND', 'POTATO_ITEM']
used = set(GEAR)
for e in out.values():
    used.update(i['id'] for i in e['items'])
    for k in ('smelt', 'compactor', 'sc', 'knife'):
        for a, b, _ in e.get(k, []):
            used.update((a, b))
    used.update(i['id'] for i in e.get('thorny', []) + e.get('inferno', []) if i['id'])
for t in trades.values():
    used.update(i for i, _ in t['in'])
for v in raw_map.values():
    used.update(b for b, _ in v)
item_names = {i: recipes['names'][i] for i in sorted(used) if i in recipes['names']}

json.dump({'v': 1, 'source': 'hypixelskyblock.minecraft.wiki Module:Minion/Data (CC BY-NC-SA 3.0)',
           'minions': out, 'tier12': trades, 'raw': raw_map, 'names': item_names}, open(os.path.join(ROOT, 'data', 'minion_calc.json'), 'w', encoding='utf-8'),
          separators=(',', ':'))
print(f'{len(out)} minions, {len(trades)} tier XII trades; unmapped names: {sorted(missing)}')
