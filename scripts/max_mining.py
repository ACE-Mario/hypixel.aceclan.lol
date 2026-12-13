#!/usr/bin/env python3
"""Builds data/max/mining.json (max-a-stat guide, Mining stats).

Numbers come from the community wiki (hypixelskyblock.minecraft.wiki), checked 2026-12-12:
the "Theoretical maximum" tables on each stat page plus the "Increasing ..." tabs.
Costs and Ironman lines for crafted/forged items are filled in from data/recipes.json
(the Codex's recipe data), so they stay in step with the Codex; hand-written text wins.
HotM perk gains and powder come from data/hotm.json (the HotM planner's wiki-checked tree).

Run:  python3 scripts/max_mining.py   then   python3 scripts/check_max.py data/max/mining.json
"""
import json, math, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = json.load(open(os.path.join(ROOT, 'data/recipes.json')))
HOTM = json.load(open(os.path.join(ROOT, 'data/hotm.json')))['perks']
NAMES = {k: ' '.join(re.sub('§.|[\ue000-\uf8ff]', '', v[1]).split()) for k, v in R['names'].items()}
NPCS = R.get('npcs', {})
W = 'https://hypixelskyblock.minecraft.wiki/w/'

# ---------- helpers ----------

def nm(i):
    return NAMES.get(i, i.replace('_', ' ').title())

def wiki(page):
    return W + page.replace(' ', '_').replace("'", '%27')

def dur(sec):
    sec = int(sec or 0)
    if sec >= 86400 and sec % 86400 == 0: return f'{sec // 86400}d'
    if sec >= 3600: return f'{sec / 3600:g}h'
    if sec >= 60: return f'{sec // 60}m'
    return f'{sec}s'

def ingredients(r):
    c = {}
    if 'in' in r:
        for i, q in r['in']: c[i] = c.get(i, 0) + q
    for g in r.get('grid', []):
        if g:
            i, q = g.rsplit(':', 1); c[i] = c.get(i, 0) + int(q)
    return c

def lst(c):
    return ', '.join(f'{q:,g} {nm(i)}' for i, q in c.items())

def auto(item):
    """(cost, source, ironman) from the item's first useful recipe, or (None, None, None)."""
    for r in R['items'].get(item, []):
        t = r['type']
        if t in ('gemslots', 'stars', 'anvil'): continue
        c = ingredients(r)
        coins = c.pop('SKYBLOCK_COIN', 0)
        cost = {}
        if coins: cost['coins'] = int(coins)
        if 'BIT' in c:
            cost['bits'] = int(c.pop('BIT'))
        if c: cost['items'] = {k: int(v) if float(v).is_integer() else v for k, v in c.items()}
        req = f" (needs {r['req']})" if r.get('req') else ''
        money = f'{int(coins):,} coins' if coins else ''
        parts = ', '.join(x for x in [lst(c), money] if x)
        if t == 'forge':
            return cost, 'forge', f"Forge it in the Forge{req}, {dur(r.get('time'))}: {parts}."
        if t == 'craft':
            return cost, 'craft', f'Craft it{req}: {parts}.'
        if t == 'npc':
            who = (NPCS.get(r.get('npc'), {}) or {}).get('name') or nm(r.get('npc', '')).replace(' Npc', '')
            what = parts or 'coins'
            if 'bits' in cost: what = f"{cost['bits']:,} Bits" + (f', {lst(c)}' if c else '')
            return cost, 'npc', f'Buy it from {who}: {what}.'
        if t == 'kat':
            return cost, 'upgrade', f'Upgrade the pet a rarity at Kat, {dur(r.get("time"))}: {parts}.'
        if t == 'drop':
            return cost, 'drop', f"Drops from {r.get('mob', 'mobs')} ({r.get('chance', '?')} chance)."
        if t == 'dark_auction':
            return cost, 'other', 'Dark Auction (bid with your own coins; Ironman can bid).'
    return None, None, None

STEPS = []

def step(sid, name, kind, phase, items=None, gain=0, *, slot=None, req=None, have=None, levels=None,
         cost=None, source=None, ironman=None, note=None, page=None, gain_text=None, icon=None, auto_from=None):
    s = {'id': sid, 'name': name, 'kind': kind, 'phase': phase}
    if icon: s['icon'] = icon
    s['items'] = items or []
    if slot: s['slot'] = slot
    s['gain'] = round(gain, 3) if isinstance(gain, float) else gain
    if gain_text: s['gain_text'] = gain_text
    if levels: s['levels'] = levels
    if req: s['req'] = req
    if have and not levels: s['have'] = have
    a_cost, a_src, a_iron = auto(auto_from or (items[0] if items else '')) if (auto_from or items) else (None, None, None)
    if (auto_from is None and items and len(items) > 1 and a_iron and kind in ('armor', 'equipment')
            and ironman is None and all(auto(i)[0] for i in items)):
        # A set: price every piece, and say the chestplate/first piece's recipe is the pattern.
        tot = {}
        for i in items:
            c_ = auto(i)[0]
            for k, v in c_.items():
                if k == 'items':
                    t = tot.setdefault('items', {})
                    for ik, iv in v.items(): t[ik] = t.get(ik, 0) + iv
                else:
                    tot[k] = tot.get(k, 0) + v
        tot.get('items', {}).pop(items[0], None)
        cost = cost or tot
        ironman = f'Make all {len(items)} pieces (cost is the whole set). {nm(items[0])}: ' + a_iron[0].lower() + a_iron[1:]
    if cost is None and a_cost: cost = a_cost
    if cost: s['cost'] = cost
    s['source'] = source or a_src or 'other'
    s['ironman'] = ironman if ironman is not None else (a_iron or 'See the wiki page.')
    if note: s['note'] = note
    s['wiki'] = wiki(page or (nm(items[0]) if items else name))
    STEPS.append(s)
    return s

# ---------- conditions ----------

def has(*ids, n=1):
    c = {'item': list(ids)}
    if n != 1: c['min'] = n
    return c

def hotm(n):
    return {'hotm': True, 'min': n}

def node(pid):
    return {'path': f'member.skill_tree.nodes.mining.{pid}'}

def skill(name, n):
    return {'skill': name, 'min': n}

def coll(cid, n):
    return {'coll': cid, 'min': n}

def manual(text):
    return {'manual': text}

def maybe(path, text, n=1):
    """A path we believe is right, with a manual tick as backup."""
    p = {'path': path}
    if n != 1: p['min'] = n
    return {'any': [p, manual(text)]}

def pet(ptype, rarity, lv=100):
    return {'pet': ptype, 'rarity': rarity, 'min': lv}

def attr(key, eq=None, on=None, n=1):
    c = {'attr': key}
    if eq is not None: c['eq'] = eq
    if on: c['on'] = on
    if n != 1: c['min'] = n
    return c

def ench(e, on=None, n=1):
    c = {'enchant': e}
    if on: c['on'] = on
    if n != 1: c['min'] = n
    return c

def essence(perk):
    return {'path': f'member.player_data.perks.{perk}'}

def shard(sid, text):
    # Attribute levels: path not confirmed on a real profile yet, so a manual tick backs it up.
    return {'any': [{'path': f'member.attributes.stacks.{sid.lower()}', 'min': 1}, manual(text)]}

# ---------- shared lists ----------

PICKS = ['ROOKIE_PICKAXE', 'IRON_PICKAXE', 'DIAMOND_PICKAXE', 'FRACTURED_MITHRIL_PICKAXE', 'BANDAGED_MITHRIL_PICKAXE',
         'MITHRIL_PICKAXE', 'REFINED_MITHRIL_PICKAXE', 'TITANIUM_PICKAXE', 'REFINED_TITANIUM_PICKAXE', 'PICKONIMBUS',
         'STONK_PICKAXE', 'GEMSTONE_GAUNTLET']
DRILLS = ['MITHRIL_DRILL_1', 'MITHRIL_DRILL_2', 'GEMSTONE_DRILL_1', 'GEMSTONE_DRILL_2', 'GEMSTONE_DRILL_3',
          'GEMSTONE_DRILL_4', 'TITANIUM_DRILL_1', 'TITANIUM_DRILL_2', 'TITANIUM_DRILL_3', 'TITANIUM_DRILL_4', 'DIVAN_DRILL']
TOOLS = PICKS + DRILLS
DIVAN_ARMOR = ['DIVAN_HELMET', 'DIVAN_CHESTPLATE', 'DIVAN_LEGGINGS', 'DIVAN_BOOTS']
YOG = ['ARMOR_OF_YOG_HELMET', 'ARMOR_OF_YOG_CHESTPLATE', 'ARMOR_OF_YOG_LEGGINGS', 'ARMOR_OF_YOG_BOOTS']
MINING_EQUIP = ['MITHRIL_NECKLACE', 'MITHRIL_CLOAK', 'MITHRIL_BELT', 'MITHRIL_GAUNTLET', 'TITANIUM_NECKLACE',
                'TITANIUM_CLOAK', 'TITANIUM_BELT', 'TITANIUM_GAUNTLET', 'AMBER_NECKLACE', 'SAPPHIRE_CLOAK', 'JADE_BELT',
                'AMETHYST_GAUNTLET', 'DIVAN_PENDANT', 'DWARVEN_HANDWARMERS']

def armor_set(prefix, parts=('HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS')):
    return [f'{prefix}_{p}' for p in parts]

def ev(expr, level):
    """Tiny evaluator for hotm.json's stat formulas."""
    toks = expr.replace('(', ' ( ').replace(')', ' ) ').split()
    def parse(ts):
        t = ts.pop(0)
        if t == '(':
            out = []
            while ts[0] != ')': out.append(parse(ts))
            ts.pop(0); return out
        return t
    def run(x):
        if isinstance(x, str):
            if x == 'level': return level
            return float(x)
        op, *a = x
        v = [run(y) for y in a]
        if op == '*': return math.prod(v)
        if op == '+': return sum(v)
        if op == '-': return v[0] - sum(v[1:])
        if op == '/': return v[0] / v[1]
        if op == 'pow': return v[0] ** v[1]
        if op == 'round-decimals': return round(v[0], int(v[1]))
        raise ValueError(op)
    return run(parse(toks))

def hotm_perk(sid, pid, phase, name=None, *, stat='stat', note=None, req_extra=None, gain_text=None):
    p = HOTM[pid]
    mx = p['max']
    vals = [ev(p['stats'][stat], L) for L in range(1, mx + 1)]
    gains = [round(vals[0], 3)] + [round(vals[i] - vals[i - 1], 3) for i in range(1, mx)]
    if len(set(gains)) == 1: gains = gains[0]
    powder = sum(math.floor(ev(p['cost'], L)) for L in range(1, mx))
    pw = p['powder'].title()
    tier = p['tier']
    txt = f"HotM Tier {tier} perk: 1 token to unlock, then {powder:,} {pw} Powder for levels 2-{mx}."
    req = [hotm(tier)] + (req_extra or [])
    total = round(sum(gains), 3) if isinstance(gains, list) else gains * mx
    return step(sid, name or f"{p['name']} (HotM perk)", 'perk', phase, [], total, req=req,
                levels={'max': mx, 'now': node(pid), 'gain': gains},
                source='level', ironman=txt + ' Powder comes from mining, commissions and Glacite Mineshafts.',
                note=note, page='Heart of the Mountain', gain_text=gain_text, icon='EMERALD_BLOCK')

def hotm_once(sid, pid, phase, gain, name=None, *, note=None, gain_text=None):
    p = HOTM[pid]
    return step(sid, name or f"{p['name']} (HotM)", 'perk', phase, [], gain, req=[hotm(p['tier'])],
                have={'path': f'member.skill_tree.nodes.mining.{pid}'}, source='level',
                ironman=f"HotM Tier {p['tier']}: spend 1 token.", note=note, page='Heart of the Mountain',
                gain_text=gain_text, icon='EMERALD_BLOCK')

def essence_perk(sid, perk, shop, name, phase, per, mx, gain_text=None, note=None):
    total = sum(per) if isinstance(per, list) else per * mx
    return step(sid, name, 'perk', phase, [], total, levels={'max': mx, 'now': essence(perk), 'gain': per},
                source='shop', ironman=f'{shop} Essence Shop perk (bought with {shop} Essence).',
                note=note, page='Essence Shops', gain_text=gain_text, icon=f'ESSENCE_{shop.upper()}')

STATS = []

def stat(sid, name, aliases, symbol, colour, about, **kw):
    global STEPS
    STEPS = []
    s = {'id': sid, 'name': name, 'aliases': aliases, 'symbol': symbol, 'colour': colour, 'about': about}
    s.update(kw)
    s['steps'] = STEPS
    STATS.append(s)
    return s

# The step lists live in max_mining_stats.py (one block per stat), run here with these helpers.
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'max_mining_stats.py')).read())

# Show order: by phase, keeping the written order inside a phase (ladders are written lowest tier first).
PH = ['Early', 'Mid', 'Late', 'End']
for s_ in STATS:
    s_['steps'].sort(key=lambda st: PH.index(st['phase']))

# Pets: Codex id with rarity number in items (Legendary = ;4), PET_<TYPE> as the icon (README section 6).
for s_ in STATS:
    for st in s_['steps']:
        its = st.get('items') or []
        if its and its[0].startswith('PET_') and not its[0].startswith('PET_ITEM_'):
            st['icon'] = its[0]
            st['items'] = [its[0][4:] + ';4'] + its[1:]

out = {
    'v': 1, 'skill': 'mining', 'name': 'Mining', 'icon': 'DIAMOND_PICKAXE', 'updated': '2026-12-12',
    'sources': [[f'Wiki: {p.replace("_", " ")}', W + p] for p in [
        'Mining_Speed', 'Mining_Fortune', 'Ore_Fortune', 'Block_Fortune', 'Gemstone_Fortune', 'Pristine',
        'Mining_Spread', 'Gemstone_Spread', 'Breaking_Power', 'Mining_Wisdom', 'Heat_Resistance', 'Cold_Resistance',
        'Heart_of_the_Mountain']],
    'stats': STATS,
}
os.makedirs(os.path.join(ROOT, 'data/max'), exist_ok=True)
with open(os.path.join(ROOT, 'data/max/mining.json'), 'w') as f:
    json.dump(out, f, indent=1, ensure_ascii=False)
    f.write('\n')
print('wrote data/max/mining.json:', len(STATS), 'stats,', sum(len(s['steps']) for s in STATS), 'steps')
