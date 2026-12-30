"""Build data/recipes.json (the in-game recipe viewer of the Ace Clan Hypixel mod) from a NotEnoughUpdates-REPO checkout.

usage: python -I scripts/extract_recipes.py <NEU-REPO folder> [out file] [ace_wiki_sources.json]
       (out file defaults to data/recipes.json next to this script's folder; "-" for the default when giving
       the third input. The wiki file adds the sources NEU doesn't have, see below.)

Output (compact JSON):
  {
    "v": 1,
    "items": { OUTPUT_ID: [recipe, ...] },
    "names": { ID: [colour char, plain name] },     every NEU item, so pets/books/NPCs have names too
    "npcs":  { NPC_ID: {name, island, x, y, z} },   where the NPCs that sell things stand
    "mobs":  { MOB_ID: {name, island?, x?, y?, z?, level?, coins?, xp?, ..._xp?, extra?: [lines], model?} },
             model = how to draw the mob as a small 3D entity (from NEU's "render" / repo mobs/*.json):
               {"e": vanilla entity id path ("zombie", "player", ...), "eq": {"head"|"chest"|"legs"|"feet"|"hand": item},
                "baby": 1, "charged": 1, "size": n, "inv": 1, "ride": model (drawn on top)}
               item = vanilla or SkyBlock id, "ID#rrggbb" (dyed leather) or "SKULL#texture"; a player wears the
               mob's own head texture ("skin") as its skin. No model: the mod shows the head icon.
    "islands": { island id: shown name },
    "reforges": { STONE_ID: {name, types, stats: {RARITY: {stat: n}}, cost: {RARITY: coins}, ability} },
    "fits": { ITEM_ID: [STONE_ID, ...] },            reforge stones that go on that item
    "vanilla": [ID, ...]                             vanilla items: the planner treats them as raw materials
  }
  recipe = {"type": craft|forge|npc|trade|kat|drop|stars|gemslots|skymart|perk|mine|anvil|rune|furnace, "in": [[id, count], ...] (not on craft: add up the grid), "out": count,
            "grid": 9 x "ID:n" or "" (craft only, A1..C3), "time": seconds (forge, kat),
            "req": "HotM 5" (when the item says so; on npc: what unlocks it in that shop, from data/shop_reqs.json), "npc": NPC_ID (npc), "mob": name, "chance": "5%" (drop),
            "essence": ESSENCE_X + "levels": [[essence, [[id, n]...]] per star] (stars: in = the whole path),
            "slots": {SLOT_0: [[id, n]...]} (gemslots: in = every slot)}
            "super": true (craft: can be supercrafted), "min"/"max" (trade), "block": block id (mine),
            "levels": [cost per tier] + "shop" (perk: an essence shop or event token shop perk, output id "PERK:shop:key")}
  Also: "blocks": {block id: {name, power, strength, drop, where: [islands]}} (mining blocks).
  Worked out from the data: anvil (two books of level N -> N+1, up to the enchanting table max, ultimates to V),
  rune (two runes of level N -> N+1 at the Runic Pedestal), furnace (vanilla smelting of ores and food).
  Left out: itemsOverlay (item data patches, no recipes).
  Coins are the ingredient SKYBLOCK_COIN, like the Ironman planner.
  From the community wiki (optional third input, every recipe gets "src": "wiki"; additive, nothing else changes):
    kuudra_chest   {"tier": Basic..Infernal, "chest": free|paid, "chance", "slot"?}       (paid needs that tier's key)
    dungeon_chest  {"floor": F1..M7, "chest": Wood..Obsidian, "cost": coins to open (0 = free), "chance"}
    dark_auction   {"min_bid", "chance"}
    greenhouse_mutation {"in": crops needed next to it, "adj": ["2x Fire", ...] (all neighbours, by name), "surface": [..], "chance"}
    brewing        {"in": [[base potion, 1], [ingredient, 1]], "unlock": collection}
    chocolate_shop {"in": other items it costs, "chocolate": "2m", "level": factory level, "stock": per year}
    faction_rabbit {"faction", "rarity"}                                                    (faction rabbits)
    anvil / rune / furnace from the wiki file only when the item has none of that kind yet.
    From the wiki's data tables (rows extract_wiki_sources.py marks "auto"):
    drop           {"mob", "mobId"?, "chance", "amount"?, "req"?, "url"}  only for items NEU has no mob drop for
    npc            {"npc", "in", "req"?}                                  shops NEU doesn't list for that NPC
    wiki           {"text": how to get it, "url"}                         only for items with no other source

Who reads it: the Codex (codex/app.js), the Craft and Forge planners (shared/craft.js), the Shops tab and the mod's
item viewer / Craft Planner, which downloads this same file. So the schema above only ever grows: never rename or
drop a field, the mod in players' hands still expects it. data_watch.py re-runs this when NEU changes (STEPS entry
'recipes', with data/codex/wiki.json as the third input).

How it runs, top to bottom: read every NEU item file, turn each item's recipes into ours, then the constants files
(essence stars, gemstone slots, SkyMart, essence/event shops, mining blocks), the recipes we work out ourselves
(anvil, runes, furnace), reforge stones, the optional wiki file, and last the shop unlocks from data/shop_reqs.json.
"""
import json
import os
import re
import sys

repo = sys.argv[1]
wiki_path = sys.argv[3] if len(sys.argv) > 3 else None
out_path = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '-' else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'recipes.json')

# NEU's crafting grid keys, in reading order (row A = top). Our "grid" keeps this order.
SLOTS = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3']


def stack(s):
    """'ID:3' -> ('ID', 3). Pets are 'FROG;0' (no count) and books 'ENCHANT;5'."""
    if not s or not isinstance(s, str):
        return None
    i = s.rfind(':')
    if i < 0:
        return s, 1
    try:
        n = float(s[i + 1:])
    except ValueError:
        return s, 1
    return s[:i], int(n) if n == int(n) else n


def merge(stacks):
    """(id, n) stacks -> [[id, total], ...], adding up repeats (a grid with 3 slots of the same item), in first-seen order."""
    out = {}
    for st in stacks:
        if st and st[0]:
            out[st[0]] = out.get(st[0], 0) + st[1]
    return [[k, v] for k, v in out.items()]


def plain(s):
    """Display name without colour codes (§x) or NEU's pet level placeholder. 'Â' is mojibake NEU sometimes has
    in front of §."""
    s = (s or '').replace('Â', '')
    s = re.sub(r'\[Lvl \{LVL\}\]\s*', '', s)
    return re.sub(r'§.', '', s).strip()


def colour(s):
    """The first colour code of a name (its rarity colour), 'f' (white) when there is none."""
    s = re.sub(r'\[Lvl \{LVL\}\]\s*', '', (s or '').replace('Â', ''))
    m = re.search(r'§([0-9a-f])', s)
    return m.group(1) if m else 'f'


def skin(d):
    """The base64 skull texture in an item's NBT (NPC and mob heads), or None."""
    m = re.search(r'Value:"([A-Za-z0-9+/=]{40,})', d.get('nbttag') or '')
    return m.group(1) if m else None


# slayer_req keys (ZOMBIE_5) -> the boss name players know.
SLAYER = {'ZOMBIE': 'Revenant Horror', 'SPIDER': 'Tarantula Broodfather', 'WOLF': 'Sven Packmaster', 'EMAN': 'Voidgloom Seraph',
          'BLAZE': 'Inferno Demonlord', 'VAMPIRE': 'Riftstalker Bloodfiend'}


def req_text(d):
    """What the recipe needs unlocked: collection (crafttext), slayer level, Crimson Isle reputation."""
    parts = []
    ct = re.sub(r'^Requires:?\s*', '', d.get('crafttext') or '', flags=re.I).strip()
    if ct:
        parts.append(ct)
    sr = d.get('slayer_req')
    if sr and 'slayer' not in ct.lower():
        boss, _, lvl = sr.rpartition('_')
        parts.append('%s %s' % (SLAYER.get(boss, boss.title()), lvl))
    rr = d.get('reputation_req')
    if rr:
        fac, _, n = str(rr).partition(':')
        parts.append('%s reputation %s' % (fac.title(), n))
    return ', '.join(parts)


# Every NEU item file, by internal id. A broken file is skipped rather than stopping the whole build.
items = {}
for n in sorted(os.listdir(os.path.join(repo, 'items'))):  # sorted: same order on every OS
    if not n.endswith('.json'):
        continue
    try:
        with open(os.path.join(repo, 'items', n), encoding='utf-8') as f:
            d = json.load(f)
    except Exception:
        continue
    items[d.get('internalname') or n[:-5]] = d

# NEU's short entity names (its "render" field) -> vanilla entity ids
ENTITY_NAMES = {'Eisengolem': 'iron_golem', 'Dragon': 'ender_dragon', 'Pigman': 'zombified_piglin', 'Snowman': 'snow_golem',
                'Horse': 'horse', 'PigZombie': 'zombified_piglin', 'LavaSlime': 'magma_cube', 'Mooshroom': 'mooshroom'}
# NEU equipment modifier keys -> our model "eq" slots.
EQ_SLOTS = {'helmet': 'head', 'chestplate': 'chest', 'leggings': 'legs', 'feet': 'feet', 'boots': 'feet', 'hand': 'hand'}


def entity_id(name):
    """NEU's entity name -> vanilla entity id: minecraft:zombie / a known old name / CamelCase -> camel_case."""
    if not name:
        return None
    name = str(name)
    if name.startswith('minecraft:'):
        return name[10:]
    if name in ENTITY_NAMES:
        return ENTITY_NAMES[name]
    return re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()


def model_from(entity, mods, depth=0):
    """Our model dict from an entity id + NEU's render modifiers. Riders nest (a jockey), but only two deep so a
    bad file can't loop forever."""
    m = {'e': entity}
    for mo in mods or []:
        t = mo.get('type')
        if t == 'equipment':
            eq = {EQ_SLOTS[k]: v for k, v in mo.items() if k in EQ_SLOTS and v}
            if eq:
                m.setdefault('eq', {}).update(eq)
        elif t == 'playerdata':
            if mo.get('hand'):
                m.setdefault('eq', {})['hand'] = mo['hand']
        elif t == 'age' and str(mo.get('baby')).lower() == 'true':
            m['baby'] = 1
        elif t == 'charged':
            m['charged'] = 1
        elif t == 'size' and mo.get('size') is not None:
            m['size'] = int(mo['size'])
        elif t == 'invisible' and mo.get('invisible', True) not in (False, 'false'):
            m['inv'] = 1
        elif t == 'riding' and depth < 2:
            r = model_from(entity_id(mo.get('entity')), mo.get('modifiers'), depth + 1)
            if r.get('e'):
                m['ride'] = r
    return m


def mob_model(render, name):
    """NEU's render hint for a mob -> our model dict, or None (the mod then shows the head)."""
    if not render:
        return None
    if render.startswith('@neurepo:'):
        path = render[len('@neurepo:'):]
        if not path.endswith('.json'):
            path += '.json'
        try:
            with open(os.path.join(repo, *path.split('/')), encoding='utf-8') as f:
                d = json.load(f)
        except Exception:
            return None
        m = model_from(entity_id(d.get('entitytype') or d.get('entity')), d.get('modifiers'))
    else:
        m = {'e': entity_id(render)}
    if not m.get('e'):
        return None
    # An invisible armour stand wearing a head is just the head: the icon shows that better
    if m['e'] == 'armor_stand' and m.get('inv') and set(m.get('eq', {})) <= {'head'} and not m.get('ride'):
        return None
    if 'baby' not in m and re.search(r'\bbaby\b', name or '', re.I) and m['e'] != 'player':
        m['baby'] = 1
    return m


# What the build collects (all written out at the end).
recipes = {}   # output id -> [recipe, ...]
vanilla = []
mobs = {}
npcs = {}
names = {}


def add(out_id, r):
    """Add a recipe for out_id unless the exact same one is already there (NEU often lists a recipe twice:
    once in "recipe", once in "recipes")."""
    lst = recipes.setdefault(out_id, [])
    sig = json.dumps(r, sort_keys=True)
    if not any(json.dumps(x, sort_keys=True) == sig for x in lst):
        lst.append(r)


def crafting(iid, d, r):
    """A 3x3 crafting recipe. overrideOutputId: NEU sometimes puts a recipe on the item it's used in."""
    grid = []
    for k in SLOTS:
        st = stack(r.get(k))
        grid.append('' if not st else '%s:%s' % st)
    ins = merge(stack(r.get(k)) for k in SLOTS)
    if not ins:
        return
    # "in" is left out: it's the grid added up (the mod does that), which keeps the file small
    out = {'type': 'craft', 'out': int(float(r.get('count') or 1)), 'grid': grid}
    if r.get('supercraftable'):
        out['super'] = True
    req = req_text(d)
    if req:
        out['req'] = req
    add(r.get('overrideOutputId') or iid, out)


# ---- every item: its name, NPC location, and the recipes NEU lists on it ----
for iid, d in items.items():
    names[iid] = [colour(d.get('displayname')), plain(d.get('displayname')) or iid]
    if iid.endswith('_NPC') and 'island' in d:
        npcs[iid] = {'name': re.sub(r'\s*\(NPC\)$', '', plain(d.get('displayname'))), 'island': d.get('island'),
                     'x': int(round(float(d.get('x') or 0))), 'y': int(round(float(d.get('y') or 0))), 'z': int(round(float(d.get('z') or 0)))}
        if skin(d):
            npcs[iid]['skin'] = skin(d)
    if d.get('vanilla'):
        vanilla.append(iid)
    if d.get('recipe'):
        crafting(iid, d, d['recipe'])
    for r in d.get('recipes') or []:
        t = r.get('type')
        if t == 'crafting':
            crafting(iid, d, r)
        elif t == 'forge':
            ins = merge(stack(s) for s in r.get('inputs') or [])
            out = {'type': 'forge', 'in': ins, 'out': int(float(r.get('count') or 1)), 'time': int(r.get('duration') or 0)}
            req = req_text(d)
            if req:
                out['req'] = req
            add(r.get('overrideOutputId') or iid, out)
        # NPC shops sit on the NPC's item: the result is the thing sold, the NPC is iid.
        elif t == 'npc_shop':
            res = stack(r.get('result'))
            if not res:
                continue
            add(res[0], {'type': 'npc', 'in': merge(stack(s) for s in r.get('cost') or []), 'out': res[1], 'npc': iid})
        elif t == 'trade':
            res = stack(r.get('result'))
            cost = merge([stack(r.get('cost'))])
            if res and cost:
                o = {'type': 'trade', 'in': cost, 'out': res[1]}
                if r.get('min') is not None:
                    o['min'], o['max'] = r.get('min'), r.get('max')
                add(res[0], o)
        # Kat pet upgrades: the pet going in, extra items, coins, and how long Kat takes.
        elif t == 'katgrade':
            ins = merge([stack(r.get('input'))] + [stack(s) for s in r.get('items') or []])
            if r.get('coins'):
                ins.append(['SKYBLOCK_COIN', r['coins']])
            add(r.get('output') or iid, {'type': 'kat', 'in': ins, 'out': 1, 'time': int(r.get('time') or 0)})
        # Mob drops sit on the mob's item: we also keep the mob itself (where, level, XP, 3D model) for its Codex page.
        elif t == 'drops':
            mob = plain(r.get('name')) or plain(d.get('displayname'))
            m = mobs.setdefault(iid, {'name': mob})
            if skin(d):
                m['skin'] = skin(d)
            isl = d.get('island') or r.get('panorama')
            if isl:
                m['island'] = isl
            if 'x' in d and 'z' in d:
                m['x'], m['y'], m['z'] = (int(round(float(d.get(k) or 0))) for k in 'xyz')
            for k in ('level', 'coins', 'xp', 'combat_xp', 'fishing_xp', 'mining_xp', 'foraging_xp', 'farming_xp', 'hunting_xp'):
                if r.get(k):
                    m[k] = r[k]
            extra = [plain(x) for x in r.get('extra') or [] if plain(x)]
            if extra:
                m['extra'] = extra[:8]
            if 'model' not in m:
                mdl = mob_model(r.get('render'), mob)
                if mdl:
                    m['model'] = mdl
            for dr in r.get('drops') or []:
                st = stack(dr.get('id'))
                if not st:
                    continue
                o = {'type': 'drop', 'in': [], 'out': st[1], 'mob': mob, 'mobId': iid}
                if dr.get('chance'):
                    o['chance'] = str(dr['chance'])
                add(st[0], o)


def const(name):
    """A file from NEU's constants/ folder, {} when it's missing (so an old repo checkout still builds)."""
    try:
        with open(os.path.join(repo, 'constants', name), encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


# ---- dungeon / essence stars: the whole upgrade path as one recipe, each star in "levels" ----
# essencecosts.json: {item: {type: Wither, "1": essence for star 1, ..., items: {"1": [extra stacks]}}}
for iid, e in const('essencecosts.json').items():
    ess = 'ESSENCE_' + str(e.get('type') or '').upper()
    levels, total = [], {}
    for n in range(1, 16):  # up to 15 stars (5 normal + 10 master); stops at the first missing star
        if str(n) not in e:
            break
        extra = merge(stack(x) for x in (e.get('items') or {}).get(str(n)) or [])
        levels.append([e[str(n)], extra])
        total[ess] = total.get(ess, 0) + e[str(n)]
        for k, v in extra:
            total[k] = total.get(k, 0) + v
    if levels:
        add(iid, {'type': 'stars', 'in': [[k, v] for k, v in total.items()], 'out': 1, 'essence': ess, 'levels': levels})

# ---- gemstone slots: what unlocking each slot costs ----
for iid, slots in const('gemstonecosts.json').items():
    per, total = {}, {}
    for slot, cost in slots.items():
        m = merge(stack(x) for x in cost or [])
        per[slot] = m
        for k, v in m:
            total[k] = total.get(k, 0) + v
    if per:
        add(iid, {'type': 'gemslots', 'in': [[k, v] for k, v in total.items()], 'out': 1, 'slots': per})

# ---- SkyMart (the Garden's copper shop) ----
# SkyMart prices are in copper (shown in game as Brass since late 2026), some in coins or gems.
CURRENCY = {'copper': 'SKYBLOCK_COPPER', 'coins': 'SKYBLOCK_COIN', 'gems': 'SKYBLOCK_GEMS'}
for iid, e in const('skymart.json').items():
    cur = CURRENCY.get(e.get('currency'), 'SKYBLOCK_COIN')
    add(iid, {'type': 'skymart', 'in': [[cur, e.get('price') or 0]], 'out': 1})
# Currencies aren't NEU items, so give them names for the planners.
names.setdefault('SKYBLOCK_COPPER', ['c', 'Copper'])
names.setdefault('SKYBLOCK_GEMS', ['a', 'SkyBlock Gems'])
names.setdefault('SKYBLOCK_COIN', ['6', 'Coins'])

# ---- essence shop perks and event token shops (perks, not items: their own ids "PERK:...") ----
for ess, perks in const('essenceshops.json').items():
    for key, p in perks.items():
        pid = 'PERK:%s:%s' % (ess, key)
        names[pid] = ['d', '%s (%s shop)' % (p.get('name') or key, names.get(ess, ['f', ess])[1])]
        costs = p.get('costs') or []
        add(pid, {'type': 'perk', 'in': [[ess, sum(costs)]], 'out': 1, 'levels': costs, 'shop': ess})
for event, perks in (const('carnivalshops.json').get('carnivalTokenShops') or {}).items():
    for key, p in perks.items():
        pid = 'PERK:%s:%s' % (event, key)
        names[pid] = ['d', '%s (%s)' % (p.get('name') or key, event.replace('_', ' '))]
        costs = p.get('costs') or []
        add(pid, {'type': 'perk', 'in': [['SKYBLOCK_CARNIVAL_POINT', sum(costs)]], 'out': 1, 'levels': costs, 'shop': event.replace('_', ' ')})

# ---- mining blocks: breaking power, strength, what drops, where ----
blocks = {}
for root_dir, _, files in os.walk(os.path.join(repo, 'mining', 'blocks')):
    for fn in files:
        if not fn.endswith('.json'):
            continue
        try:
            with open(os.path.join(root_dir, fn), encoding='utf-8') as f:
                b = json.load(f)
        except Exception:
            continue
        # NEU lists the block twice (1.8.9 and 1.21 block states), each with the islands it's on.
        where = sorted({i for v in (b.get('blocks189') or []) + (b.get('blocks1_21') or []) for i in (v.get('onlyIn') or [])})
        bid = fn[:-5]
        blocks[bid] = {'name': b.get('name') or bid, 'power': b.get('breakingPower'), 'strength': b.get('blockStrength'),
                       'drop': b.get('baseDrop'), 'where': where}
        if b.get('baseDrop'):
            add(b['baseDrop'], {'type': 'mine', 'in': [], 'out': 1, 'block': bid})

# ---- worked out from the data: anvil books, rune fusing, furnace ----
# Two books of level N make level N+1 on an anvil, but only up to the enchanting table's max (higher levels come
# from elsewhere); ultimates combine up to V. Runes fuse the same way at the Runic Pedestal, up to their top level.
ench = const('enchants.json')
maxlv = {k.upper(): v for k, v in (ench.get('max_xp_table_levels') or {}).items()}
levels = {}  # base id -> every level NEU has an item for (ENCHANT;5 -> SHARPNESS: {1..7})
for iid in items:
    base, sep, lv = iid.partition(';')
    if sep and lv.isdigit():
        levels.setdefault(base, set()).add(int(lv))
for base, lvs in levels.items():
    is_rune = base.endswith('_RUNE')
    is_book = base in maxlv or base.startswith('ULTIMATE_')
    if not (is_rune or is_book):
        continue
    top = max(lvs) if is_rune else maxlv.get(base, 5)
    for n in sorted(lvs):
        if n + 1 in lvs and n + 1 <= top:
            add('%s;%d' % (base, n + 1), {'type': 'rune' if is_rune else 'anvil', 'in': [['%s;%d' % (base, n), 2]], 'out': 1})
# Vanilla smelting the planners need (input, output); only added when NEU has both items.
FURNACE = [('IRON_ORE', 'IRON_INGOT'), ('GOLD_ORE', 'GOLD_INGOT'), ('COBBLESTONE', 'STONE'), ('SAND', 'GLASS'),
           ('PORK', 'GRILLED_PORK'), ('RAW_BEEF', 'COOKED_BEEF'), ('RAW_CHICKEN', 'COOKED_CHICKEN'), ('RAW_RABBIT', 'COOKED_RABBIT'),
           ('MUTTON', 'COOKED_MUTTON'), ('RAW_FISH', 'COOKED_FISH'), ('RAW_FISH:1', 'COOKED_FISH:1'), ('POTATO_ITEM', 'BAKED_POTATO'),
           ('CLAY_BALL', 'CLAY_BRICK'), ('NETHERRACK', 'NETHER_BRICK_ITEM'), ('DIAMOND_ORE', 'DIAMOND'), ('EMERALD_ORE', 'EMERALD'),
           ('COAL_ORE', 'COAL'), ('QUARTZ_ORE', 'QUARTZ'), ('LAPIS_ORE', 'INK_SACK:4'), ('REDSTONE_ORE', 'REDSTONE'), ('CACTUS', 'INK_SACK:2'),
           ('LOG', 'COAL:1')]
for a, b in FURNACE:
    if a in items and b in items:
        add(b, {'type': 'furnace', 'in': [[a, 1]], 'out': 1})

# Island ids -> shown names (constants/islands.json area_names).
islands = {}
try:
    with open(os.path.join(repo, 'constants', 'islands.json'), encoding='utf-8') as f:
        islands = json.load(f).get('area_names') or {}
except Exception:
    pass


# ---- reforge stones: what each gives, and which items each fits ----
RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY SPECIAL']
# NEU's reforge item types -> the item types Hypixel writes on the last lore line
TYPE_GROUPS = {
    'ARMOR': {'HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'},
    'EQUIPMENT': {'NECKLACE', 'CLOAK', 'BELT', 'GLOVES', 'BRACELET'},
    'ROD': {'FISHING ROD', 'FISHING WEAPON'},
    'SWORD': {'SWORD', 'LONGSWORD'},
    'PICKAXE': {'PICKAXE', 'DRILL', 'GAUNTLET'},
    'FARMING_TOOL': {'FARMING TOOL', 'HOE'},
    'FISHING_NET': {'FISHING NET'},
}


def item_type(d):
    """The item type from the rarity line at the bottom of the lore ("LEGENDARY DUNGEON SWORD" -> "SWORD").
    Longest rarity first, so VERY SPECIAL isn't read as SPECIAL."""
    lore = d.get('lore') or []
    for line in reversed(lore[-3:]):
        t = plain(line).upper()
        for r in sorted(RARITIES, key=len, reverse=True):
            if t.startswith(r + ' ') or t == r:
                t = t[len(r):].strip()
                if t.startswith('DUNGEON '):
                    t = t[8:]
                return t
    return ''


types = {iid: item_type(d) for iid, d in items.items()}
reforges = {}
fits = {}
try:
    with open(os.path.join(repo, 'constants', 'reforgestones.json'), encoding='utf-8') as f:
        stones = json.load(f)
except Exception:
    stones = {}
# itemTypes is either {internalName: [ids]} (stone fits only those items) or a type string like "ARMOR/EQUIPMENT".
for sid, st in stones.items():
    it = st.get('itemTypes')
    ok_ids = set()
    label = ''
    if isinstance(it, dict):
        ok_ids = set(it.get('internalName') or [])
        label = ', '.join(names.get(x, ['f', x])[1] for x in sorted(ok_ids))
    elif isinstance(it, str):
        label = it.replace('_', ' ').title().replace('/', ' / ')
        wanted = set()
        for part in it.split('/'):
            wanted |= TYPE_GROUPS.get(part, {part.replace('_', ' ')})
        ok_ids = {iid for iid, t in types.items() if t in wanted}
    stats = {}
    for rar, sv in (st.get('reforgeStats') or {}).items():
        stats[rar] = {k: (int(v) if float(v) == int(v) else v) for k, v in sv.items()} if isinstance(sv, dict) else sv
    ability = st.get('reforgeAbility')
    if isinstance(ability, dict):
        ability = next(iter(ability.values()), '')
    reforges[sid] = {'name': st.get('reforgeName') or sid, 'types': label, 'stats': stats,
                     'cost': st.get('reforgeCosts') or {}, 'ability': plain(ability) if ability else ''}
    # sorted: a set's order changes from run to run (string hashing is random per process), which reshuffled
    # "fits" on every build, so recipes.json differed byte for byte even when NEU hadn't changed.
    for iid in sorted(ok_ids):
        fits.setdefault(iid, []).append(sid)


# ── community wiki sources (optional third input) ──────────────────────────
def wiki_merge(path):
    """Add the recipe kinds NEU doesn't have from data/codex/wiki.json (made from the community wiki). Every one is
    marked "src": "wiki" so the Codex can say where it's from. Additive only: nothing from NEU is changed."""
    with open(path, encoding='utf-8') as f:
        w = json.load(f)
    t = w.get('types') or {}
    before = set(recipes)
    added = 0

    def num(v):
        """Wiki amounts are text ("1,000", "2"); anything that isn't a number counts as 1."""
        try:
            n = float(str(v).replace(',', ''))
            return int(n) if n == int(n) else n
        except (TypeError, ValueError):
            return 1

    def put(iid, o):
        nonlocal added
        if not iid:
            return
        o['src'] = 'wiki'
        add(iid, o)
        added += 1

    for tier, chests in ((t.get('kuudra_chest') or {}).get('tiers') or {}).items():
        for chest, rows in chests.items():
            for x in rows:
                o = {'type': 'kuudra_chest', 'in': [], 'out': num(x.get('amount')), 'tier': tier, 'chest': chest}
                for k in ('chance', 'slot'):
                    if x.get(k):
                        o[k] = str(x[k])
                put(x.get('id'), o)
    for floor, chests in ((t.get('dungeon_chest') or {}).get('floors') or {}).items():
        for chest, rows in chests.items():
            for x in rows:
                o = {'type': 'dungeon_chest', 'in': [], 'out': num(x.get('amount')), 'floor': floor, 'chest': chest,
                     'cost': num(x.get('cost') or 0)}
                ch = x.get('avg_chance') or x.get('first_roll_chance')
                if ch:
                    o['chance'] = str(ch)
                put(x.get('id'), o)
    for x in (t.get('dark_auction') or {}).get('items') or []:
        o = {'type': 'dark_auction', 'in': [], 'out': 1}
        if x.get('min_bid'):
            o['min_bid'] = str(x['min_bid'])
        if x.get('overall_chance'):
            o['chance'] = str(x['overall_chance'])
        put(x.get('id'), o)
    for x in (t.get('greenhouse_mutation') or {}).get('mutations') or []:
        adj = x.get('needs_adjacent') or []
        o = {'type': 'greenhouse_mutation', 'in': merge((a['id'], num(a.get('amount') or 1)) for a in adj if a.get('id')), 'out': 1,
             'adj': ['%sx %s' % (a.get('amount') or 1, a.get('name') or a.get('id')) for a in adj],
             'surface': x.get('growth_surface') or []}
        if x.get('spawn_chance'):
            o['chance'] = str(x['spawn_chance'])
        put(x.get('id'), o)
    for pot in (t.get('brewing') or {}).get('potions') or []:
        for tr in pot.get('tiers') or []:
            ins = [[i, 1] for i in (tr.get('base_id'), tr.get('ingredient_id')) if i]
            o = {'type': 'brewing', 'in': ins, 'out': 1}
            if pot.get('unlock'):
                o['unlock'] = pot['unlock']
            put(tr.get('potion_id'), o)
    cf = t.get('chocolate_factory') or {}
    for x in cf.get('chocolate_shop') or []:
        o = {'type': 'chocolate_shop', 'in': merge((a['id'], 1) for a in x.get('also_costs') or [] if a.get('id')), 'out': 1,
             'chocolate': str(x.get('chocolate') or ''), 'level': x.get('factory_level'), 'stock': str(x.get('yearly_stock') or '')}
        put(x.get('id'), o)
    for x in cf.get('faction_rabbits') or []:
        put(x.get('id'), {'type': 'faction_rabbit', 'in': [], 'out': 1, 'faction': x.get('faction'), 'rarity': x.get('rarity')})
    # Anvil books, runes and smelting: we already work these out; only fill gaps
    kinds = {'anvil_books': 'anvil', 'runes': 'rune', 'rune_fusion': 'rune', 'smelting': 'furnace'}
    for key, kind in kinds.items():
        for x in (t.get('derived') or {}).get(key) or []:
            out = x.get('output')
            if not out or any(r.get('type') == kind for r in recipes.get(out, [])):
                continue
            ins = merge(stack(i) for i in x.get('inputs') or [])
            if ins:
                put(out, {'type': kind, 'in': ins, 'out': 1})
    # Rows made by extract_wiki_sources.py from the wiki's own tables ("auto": 1 in by_item):
    #   drop -> a "drop" recipe, only for items NEU has no mob drop for (so NEU's own drop cards never double up)
    #   npc  -> an "npc" recipe, only when NEU has no recipe from that same NPC
    #   wiki -> {"type": "wiki", "text": how to get it, "url"}: last, and only for items that still have nothing
    auto = [(iid, r) for iid, rows in (w.get('by_item') or {}).items() for r in rows if r.get('auto')]
    for iid, r in auto:
        have = recipes.get(iid, [])
        if r.get('type') == 'drop' and not any(x.get('type') == 'drop' and x.get('src') != 'wiki' for x in have):
            o = {'type': 'drop', 'in': [], 'out': num((r.get('amount') or '1').split('-')[0].split(',')[0]), 'mob': r.get('mob') or ''}
            for k in ('mobId', 'chance', 'amount', 'req', 'url'):
                if r.get(k):
                    o[k] = r[k]
            put(iid, o)
        elif r.get('type') == 'npc' and r.get('npc') and not any(x.get('type') == 'npc' and x.get('npc') == r['npc'] for x in have):
            ins = merge(stack(i) for i in r.get('inputs') or [])
            if ins:
                o = {'type': 'npc', 'in': ins, 'out': 1, 'npc': r['npc']}
                if r.get('req'):
                    o['req'] = r['req']
                put(iid, o)
    for iid, r in auto:
        if r.get('type') == 'wiki' and r.get('text') and all(x.get('type') == 'wiki' for x in recipes.get(iid, [])):
            put(iid, {'type': 'wiki', 'in': [], 'out': 1, 'text': r['text'], **({'url': r['url']} if r.get('url') else {})})
    new = len(set(recipes) - before)
    print('wiki: added', added, 'recipes;', new, 'items had no source before')


if wiki_path:
    wiki_merge(wiki_path)

# What unlocks an NPC shop item (NEU only has the price): data/shop_reqs.json, built by extract_shop_reqs.py.
shop_reqs_path = os.path.join(os.path.dirname(os.path.abspath(out_path)), 'shop_reqs.json')
if os.path.isfile(shop_reqs_path):
    with open(shop_reqs_path, encoding='utf-8') as f:
        shop_reqs = json.load(f).get('reqs', {})
    n = 0
    for out_id, lst in recipes.items():
        for r in lst:
            req = r.get('type') == 'npc' and shop_reqs.get(r.get('npc'), {}).get(out_id)
            if req:
                r['req'] = req
                n += 1
    print('shop unlocks:', n, 'npc recipes')

# Compact JSON (no spaces): the file is ~3 MB and the mod and every Codex visit download it.
doc = {'v': 1, 'items': recipes, 'names': names, 'npcs': npcs, 'mobs': mobs, 'islands': islands,
       'reforges': reforges, 'fits': fits, 'vanilla': sorted(vanilla), 'blocks': blocks}
os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
print('mobs with a 3D model', sum(1 for m in mobs.values() if m.get('model')), 'of', len(mobs))
print('items with recipes', len(recipes), 'recipes', sum(len(v) for v in recipes.values()), 'npcs', len(npcs), 'mobs', len(mobs), 'reforges', len(reforges),
      'bytes', os.path.getsize(out_path))
