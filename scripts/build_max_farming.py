#!/usr/bin/env python3
"""Builds data/max/farming.json (the "max a stat" guide for Farming).

Numbers come from the community wiki (hypixelskyblock.minecraft.wiki), checked 2026-12-12:
Farming Fortune, Farming Wisdom, Bonus Pest Chance, Farming Tools, the armor/equipment pages, Anita,
Garden Chips, Account & Profile Upgrades. Item ids and simple shop/craft costs come from
data/recipes.json so they stay in step with the Codex.

Run:  python3 scripts/build_max_farming.py   (then python3 scripts/check_max.py data/max/farming.json)
Format: /mnt/project-files/hypixel/max-stat-spec.md (short version: data/max/README.md)

How it fits together: the file this writes is read by the Max a Stat page (max/, shared/max_engine.js) and by the
mod's Java copy of that engine. Each "step" is one upgrade: what it is, how much stat it gives, how to tell from the
profile API whether the player already has it (`have` / `levels.now`), what it costs and how to get it on Ironman.
data_watch.py doesn't re-run this (it's a hand-made file, listed in HAND_FILES): when the wiki changes, edit the
numbers here, run it, run check_max.py, and commit both. Never hand-edit farming.json itself, or the next run of
this script quietly undoes it.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(ROOT, 'data', 'recipes.json'), encoding='utf-8') as _f:
    RECIPES = json.load(_f)['items']  # {item id: [recipe, ...]} (schema: scripts/extract_recipes.py)
W = 'https://hypixelskyblock.minecraft.wiki/w/'  # step() adds this in front of a bare page name

# ---------------------------------------------------------------- helpers

# Recipe inputs that are currencies, not items: which field of a step's cost they go in.
CURRENCY = {'SKYBLOCK_COPPER': 'copper', 'SKYBLOCK_COIN': 'coins', 'SKYBLOCK_BIT': 'bits',
            'SKYBLOCK_PELT': 'pelts', 'SKYBLOCK_MOTE': 'motes', 'SKYBLOCK_GEM': 'gems',
            'SKYBLOCK_NORTH_STAR': 'north_stars'}
# Currencies the cost block has no field for: left out of cost, the ironman line says them.
NOTE_ONLY = {'SKYBLOCK_PEST', 'SKYBLOCK_GOLD_MEDAL', 'SKYBLOCK_SILVER_MEDAL', 'SKYBLOCK_BRONZE_MEDAL'}


def add(c, k, n):
    """c[k] += n, starting from 0."""
    c[k] = c.get(k, 0) + n


def recipe_cost(item, skip=()):
    """Cost of one item from its first craft / shop recipe, without the item it upgrades from."""
    out = {}
    for e in RECIPES.get(item, []):
        if e['type'] == 'craft':
            for g in e['grid']:
                if g:
                    k, n = g.rsplit(':', 1)
                    if k not in skip:
                        add(out.setdefault('items', {}), k, int(n))
            return out
        if e['type'] in ('npc', 'skymart'):
            for k, n in e.get('in', []):
                if k in skip or k in NOTE_ONLY:
                    continue
                if k in CURRENCY:
                    add(out, CURRENCY[k], n)
                else:
                    add(out.setdefault('items', {}), k, n)
            return out
    return out


def costs(items, skip=()):
    """recipe_cost() of several items (e.g. the four armour pieces) added together."""
    total = {}
    for i in items:
        for k, v in recipe_cost(i, skip).items():
            if k == 'items':
                for a, b in v.items():
                    add(total.setdefault('items', {}), a, b)
            else:
                add(total, k, v)
    return total


def step(id, name, kind, phase, gain, ironman, wiki, **kw):
    """One step dict with its keys in the same order as the README, so farming.json diffs stay readable.
    Extra keyword arguments are the optional keys (icon, items, slot, gain_text, levels, only, req, have, cost,
    source, note); an unknown one fails the assert instead of being dropped."""
    s = {'id': id, 'name': name, 'kind': kind, 'phase': phase}
    for k in ('icon', 'items', 'slot'):
        if k in kw:
            s[k] = kw.pop(k)
    s['gain'] = gain
    for k in ('gain_text', 'levels', 'only', 'req', 'have', 'cost', 'source'):
        if k in kw:
            s[k] = kw.pop(k)
    s['ironman'] = ironman
    for k in ('note',):
        if k in kw:
            s[k] = kw.pop(k)
    s['wiki'] = wiki if wiki.startswith('http') else W + wiki
    assert not kw, kw
    return s


def own(*ids, min=None):
    """Condition: owns any of these items (anywhere the API shows: inventory, wardrobe, storage...).
    min = how many of them, e.g. min=4 for a full armour set."""
    c = {'item': list(ids)}
    if min:
        c['min'] = min
    return c


def manual(text):
    """Condition the API can't see: the page shows a tick box with this text."""
    return {'manual': text}


def skill(n):
    """Condition: Farming level n or higher."""
    return {'skill': 'FARMING', 'min': n}


def ARMOR(p):
    """The four armour piece ids of a set, e.g. ARMOR('MELON') -> MELON_HELMET ... MELON_BOOTS."""
    return [p + '_HELMET', p + '_CHESTPLATE', p + '_LEGGINGS', p + '_BOOTS']


# The Garden armour line (each set is crafted from the one before it).
# key: (item id prefix, name, Farming Fortune of the full set, Bonus Pest Chance of the full set)
SETS = {
    'farmhand': ('FARM_SUIT', 'Farmhand Armor', 20, 0),
    'haymaker': ('FARM_ARMOR', 'Haymaker Armor', 40, 0),
    'sprout': ('PUMPKIN', 'Sprout Armor', 60, 0),
    'tater': ('MELON', 'Tater Armor', 100, 40),
    'cropie': ('CROPIE', 'Cropie Armor', 135, 50),
    'squash': ('SQUASH', 'Squash Armor', 170, 60),
    'fermento': ('FERMENTO', 'Fermento Armor', 205, 70),
    'helianthus': ('HELIANTHUS', 'Helianthus Armor', 225, 80),
}
FARM_ARMOR_ALL = [i for k in SETS.values() for i in ARMOR(k[0])]
LATE_ARMOR = [i for k in ('cropie', 'squash', 'fermento', 'helianthus') for i in ARMOR(SETS[k][0])]

# ---------------------------------------------------------------- crops

# id, name, icon, Garden API key, tool ids Mk I-III, tool name, turbo enchant key, Carrolyn export item
CROPS = [
    ('wheat', 'Wheat', 'WHEAT', 'WHEAT', ['THEORETICAL_HOE_WHEAT_1', 'THEORETICAL_HOE_WHEAT_2', 'THEORETICAL_HOE_WHEAT_3'], "Euclid's Wheat Sickle", 'turbo_wheat', 'FINE_FLOUR'),
    ('carrot', 'Carrot', 'CARROT_ITEM', 'CARROT_ITEM', ['THEORETICAL_HOE_CARROT_1', 'THEORETICAL_HOE_CARROT_2', 'THEORETICAL_HOE_CARROT_3'], 'Gauss Carrot Shovel', 'turbo_carrot', 'EXPORTABLE_CARROTS'),
    ('potato', 'Potato', 'POTATO_ITEM', 'POTATO_ITEM', ['THEORETICAL_HOE_POTATO_1', 'THEORETICAL_HOE_POTATO_2', 'THEORETICAL_HOE_POTATO_3'], 'Pythagorean Potato Shovel', 'turbo_potato', None),
    ('pumpkin', 'Pumpkin', 'PUMPKIN', 'PUMPKIN', ['PUMPKIN_DICER', 'PUMPKIN_DICER_2', 'PUMPKIN_DICER_3'], 'Pumpkin Dicer', 'turbo_pumpkin', 'EXPIRED_PUMPKIN'),
    ('sugar_cane', 'Sugar Cane', 'SUGAR_CANE', 'SUGAR_CANE', ['THEORETICAL_HOE_CANE_1', 'THEORETICAL_HOE_CANE_2', 'THEORETICAL_HOE_CANE_3'], 'Turing Sugar Cane Cutter', 'turbo_cane', None),
    ('melon', 'Melon', 'MELON', 'MELON', ['MELON_DICER', 'MELON_DICER_2', 'MELON_DICER_3'], 'Melon Dicer', 'turbo_melon', None),
    ('cactus', 'Cactus', 'CACTUS', 'CACTUS', ['CACTUS_KNIFE', 'CACTUS_KNIFE_2', 'CACTUS_KNIFE_3'], 'Cactus Knife', 'turbo_cactus', 'POTTED_CACTUS'),
    ('cocoa_beans', 'Cocoa Beans', 'COCOA', 'INK_SACK:3', ['COCO_CHOPPER', 'COCO_CHOPPER_2', 'COCO_CHOPPER_3'], 'Cocoa Chopper', 'turbo_coco', 'SUPREME_CHOCOLATE_BAR'),
    ('mushroom', 'Mushroom', 'RED_MUSHROOM', 'MUSHROOM_COLLECTION', ['FUNGI_CUTTER', 'FUNGI_CUTTER_2', 'FUNGI_CUTTER_3'], 'Fungi Cutter', 'turbo_mushrooms', 'HALF_EATEN_MUSHROOM'),
    ('nether_wart', 'Nether Wart', 'NETHER_STALK', 'NETHER_STALK', ['THEORETICAL_HOE_WARTS_1', 'THEORETICAL_HOE_WARTS_2', 'THEORETICAL_HOE_WARTS_3'], 'Newton Nether Wart Cutter', 'turbo_warts', 'WARTY'),
    ('sunflower', 'Sunflower', 'DOUBLE_PLANT', 'DOUBLE_PLANT', ['THEORETICAL_HOE_SUNFLOWER_1', 'THEORETICAL_HOE_SUNFLOWER_2', 'THEORETICAL_HOE_SUNFLOWER_3'], 'Eclipse Sickle', 'turbo_sunflower', None),
    ('moonflower', 'Moonflower', 'MOONFLOWER', 'MOONFLOWER', ['THEORETICAL_HOE_SUNFLOWER_1', 'THEORETICAL_HOE_SUNFLOWER_2', 'THEORETICAL_HOE_SUNFLOWER_3'], 'Eclipse Sickle', 'turbo_moonflower', None),
    ('wild_rose', 'Wild Rose', 'WILD_ROSE', 'WILD_ROSE', ['THEORETICAL_HOE_WILD_ROSE_1', 'THEORETICAL_HOE_WILD_ROSE_2', 'THEORETICAL_HOE_WILD_ROSE_3'], 'Wild Rose Cutter', 'turbo_rose', 'PRICKLY_KISS'),
]
CROP_IDS = [c[0] for c in CROPS]
ALL_TOOLS = sorted({t for c in CROPS for t in c[4]})
BASIC_TOOLS = ['ROOKIE_HOE', 'ROOKIE_FARMING_AXE', 'BASIC_GARDENING_HOE', 'BASIC_GARDENING_AXE',
               'ADVANCED_GARDENING_HOE', 'ADVANCED_GARDENING_AXE']
TOOLS_ANY = ALL_TOOLS + BASIC_TOOLS
EQUIP = ['LOTUS_NECKLACE', 'LOTUS_CLOAK', 'LOTUS_BELT', 'LOTUS_BRACELET',
         'BLOSSOM_NECKLACE', 'BLOSSOM_CLOAK', 'BLOSSOM_BELT', 'BLOSSOM_BRACELET', 'ZORROS_CAPE']
# Crops the Cropie / Squash / Fermento accessories count for (wiki: Farming Fortune page, Accessories tab)
CROPIE_CROPS = ['wheat', 'carrot', 'potato']
SQUASH_CROPS = CROPIE_CROPS + ['pumpkin', 'melon', 'cocoa_beans']
FERMENTO_CROPS = [c for c in CROP_IDS if c not in ('wild_rose', 'sunflower', 'moonflower')]
PESTS = ['pests']
CROPS_ONLY = CROP_IDS  # steps that are crop fortune (never pests)

# How many shards of each rarity take an attribute to level X (data/shards.json levelling).
SHARD_TOTAL = {'COMMON': 96, 'UNCOMMON': 64, 'RARE': 48, 'EPIC': 32, 'LEGENDARY': 24}


def shard_step(id, name, shard_item, attr_key, rarity, gain, phase, ironman, note=None, only=None, gain_text=None):
    """An attribute shard levelled to X. Done when member.attributes.stacks.<attr_key> holds enough shards;
    attr_key is the lower-case Codex id, not the ability name (check_max.py warns when it isn't)."""
    kw = {}
    if note:
        kw['note'] = note
    if only:
        kw['only'] = only
    if gain_text:
        kw['gain_text'] = gain_text
    return step(id, name + ' X', 'other', phase, gain, ironman, 'Attributes', items=[shard_item],
                have={'path': 'member.attributes.stacks.' + attr_key, 'min': SHARD_TOTAL[rarity]},
                cost={'items': {shard_item: SHARD_TOTAL[rarity]}}, source='other', **kw)


PET_ALT = 'You can only use one pet: this is a swap for that crop, not on top. Worth it until your Rose Dragon is maxed.'
SHARD_IRONMAN = 'Hunt the shard yourself (Hunting skill: nets, traps and Fusion at the Fusion Machine), then fuse it into the attribute.'

# ---------------------------------------------------------------- Farming Fortune


def farming_fortune():
    """Farming Fortune steps, roughly in the order a player gets them. `only` limits a step to some crops
    (the stat's variants: one per crop + pests)."""
    S = []
    # ----- Early
    S.append(step('farming_levels', 'Farming levels 1-50', 'level', 'Early', 200,
                  'Farm crops anywhere (the Garden is best). +4 Farming Fortune per level.', 'Farming',
                  icon='DIAMOND_HOE', items=[],
                  gain_text='+4 per level, +200 at Farming 50',
                  levels={'max': 50, 'now': {'skill': 'FARMING'}, 'gain': 4},
                  source='level'))
    S.append(step('rookie_hoe', 'Rookie Hoe / Rookie Farming Axe', 'item', 'Early', 5,
                  'Buy from the Farm Merchant in the Hub for 10 coins.', 'Rookie_Hoe',
                  items=['ROOKIE_HOE', 'ROOKIE_FARMING_AXE'], slot='tool',
                  have=own(*TOOLS_ANY), cost={'coins': 10}, source='npc', only=CROPS_ONLY))
    S.append(step('farmhand_armor', 'Farmhand Armor', 'armor', 'Early', 20,
                  'Craft from 192 Wheat (unlocked at Wheat II, needs Farming 3).', 'Farmhand_Armor',
                  items=ARMOR('FARM_SUIT'), slot='armor',
                  req=[{'coll': 'WHEAT', 'min': 2}, skill(3)],
                  have=own(*FARM_ARMOR_ALL, min=4), cost=costs(ARMOR('FARM_SUIT')), source='craft',
                  note='Each set below is crafted from the one before it, so keep the pieces.'))
    S.append(step('farming_talisman', 'Farming Talisman', 'accessory', 'Early', 3,
                  'Craft from 80 Enchanted Wheat and 16 Enchanted Seeds (Wheat VII).', 'Farming_Talisman',
                  items=['FARMING_TALISMAN'], req=[{'coll': 'WHEAT', 'min': 7}],
                  have=own('FARMING_TALISMAN'), cost=costs(['FARMING_TALISMAN']), source='craft'))
    S.append(step('garden_plots', 'Unlock all 24 Garden plots', 'upgrade', 'Early', 72,
                  'Make Compost in your Composter and spend it at the Desk. Plots also need Garden levels 1/3/5/7.',
                  'The_Garden#Plots', icon='COMPOST', items=['COMPOST'],
                  gain_text='+3 per plot',
                  levels={'max': 24, 'now': {'path': 'garden.unlocked_plots_ids'}, 'gain': 3,
                          'cost': [{'items': {'COMPOST': n}} for n in
                                   [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 160, 160, 320, 320, 480, 480, 640, 800, 1120, 1280, 1600, 1920, 2400]]},
                  source='upgrade',
                  note='Cost depends on the plot tier and how many of that tier you own; listed cheapest-first.'))
    S.append(step('basic_gardening_hoe', 'Basic Gardening Hoe / Axe', 'item', 'Early', 5,
                  'SkyMart at the Garden Desk for 5 Brass (Copper).', 'Basic_Gardening_Hoe',
                  items=['BASIC_GARDENING_HOE', 'BASIC_GARDENING_AXE'], slot='tool',
                  have=own(*([t for t in TOOLS_ANY if t not in ('ROOKIE_HOE', 'ROOKIE_FARMING_AXE')])),
                  cost={'copper': 5}, source='shop', only=CROPS_ONLY))
    S.append(step('advanced_gardening_hoe', 'Advanced Gardening Hoe / Axe', 'item', 'Early', 5,
                  'SkyMart: trade in the Basic Gardening Hoe/Axe + 20 Brass (Copper).', 'Advanced_Gardening_Hoe',
                  items=['ADVANCED_GARDENING_HOE', 'ADVANCED_GARDENING_AXE'], slot='tool',
                  have=own(*(ALL_TOOLS + ['ADVANCED_GARDENING_HOE', 'ADVANCED_GARDENING_AXE'])),
                  cost={'copper': 20}, source='shop', only=CROPS_ONLY,
                  note='Fine for any crop until you get the Specialized tool for your crop.'))
    S.append(step('haymaker_armor', 'Haymaker Armor', 'armor', 'Early', 20,
                  'Craft from your Farmhand pieces + 32 Enchanted Wheat (Wheat VI, Farming 10).', 'Haymaker_Armor',
                  items=ARMOR('FARM_ARMOR'), slot='armor',
                  req=[{'coll': 'WHEAT', 'min': 6}, skill(10)],
                  have=own(*[i for k in list(SETS)[1:] for i in ARMOR(SETS[k][0])], min=4),
                  cost=costs(ARMOR('FARM_ARMOR'), skip=ARMOR('FARM_SUIT')), source='craft',
                  gain_text='40 for the set (+20 over Farmhand)'))
    # Crop upgrades (one per crop)
    up_cost = [{'copper': n} for n in [5, 10, 20, 50, 100, 500, 1000, 2000, 4000]]
    for cid, cname, icon, gkey, tools, tname, turbo, export in CROPS:
        S.append(step('crop_upgrade_' + cid, cname + ' crop upgrades', 'upgrade', 'Early', 45,
                      'Buy at the Garden Desk (Crop Upgrades) with Brass (Copper) from Garden visitors.',
                      'The_Garden#Crop_Upgrades', icon=icon, items=[],
                      gain_text='+5 ' + cname + ' Fortune per level',
                      levels={'max': 9, 'now': {'any': [{'path': 'garden.crop_upgrade_levels.' + gkey},
                                                      {'path': 'garden.crop_upgrades_levels.' + gkey}]},
                              'gain': 5, 'cost': up_cost},
                      only=[cid], source='upgrade'))
    # Specialized tools Mk I
    for cid, cname, icon, gkey, tools, tname, turbo, export in CROPS:
        S.append(step('tool1_' + cid, tname + ' Mk. I (level 14)', 'item', 'Early', 41,
                      'SkyMart at the Garden Desk for 250 Brass (Copper). Levels up as you farm ' + cname + '.',
                      'Specialized_Farming_Tool', items=[tools[0]], slot='tool',
                      gain_text='+4 ' + cname + ' Fortune at level 1, +56 at level 14 (+41 over the Advanced hoe)',
                      req=[skill(10)], have=own(*tools), cost={'copper': 250}, source='shop', only=[cid],
                      note='Also +1 Farming Wisdom. The Advanced hoe\'s flat +15 is lost, so it\'s worth it from about level 4.'))
    S.append(step('cropie_talisman', 'Cropie Talisman', 'accessory', 'Early', 10,
                  'Craft from 256 Cropie (drops while farming Wheat/Carrot/Potato in Tater/Cropie armor or from mutations).',
                  'Cropie_Talisman', items=['CROPIE_TALISMAN'], slot='acc:cropie',
                  gain_text='+10 Crop Fortune for Wheat, Carrot, Potato',
                  have=own('CROPIE_TALISMAN', 'SQUASH_RING', 'FERMENTO_ARTIFACT', 'HELIANTHUS_RELIC'),
                  cost=costs(['CROPIE_TALISMAN']), source='craft', only=CROPIE_CROPS))
    S.append(step('sprout_armor', 'Sprout Armor', 'armor', 'Early', 20,
                  'Craft from your Haymaker pieces + 256 Enchanted Carrot (Carrot VIII, Farming 15).', 'Sprout_Armor',
                  items=ARMOR('PUMPKIN'), slot='armor', req=[{'coll': 'CARROT_ITEM', 'min': 8}, skill(15)],
                  have=own(*[i for k in list(SETS)[2:] for i in ARMOR(SETS[k][0])], min=4),
                  cost=costs(ARMOR('PUMPKIN'), skip=ARMOR('FARM_ARMOR')), source='craft',
                  gain_text='60 for the set (+20 over Haymaker)'))
    S.append(step('garden_account_upgrade', 'Garden Farming Fortune account upgrade', 'upgrade', 'Early', 40,
                  'Free: start it at Elizabeth (Community Shop, Account & Profile Upgrades). 10 tiers, 3 to 30+ days each.',
                  'Account_%26_Profile_Upgrades', icon='WHEAT', items=[],
                  gain_text='+4 per tier, Garden only',
                  have=manual('Garden Farming Fortune account upgrade is at tier X (Community Shop)'),
                  source='upgrade', note='Takes real days, so start it early and let it run. Not in the profile API, tick it yourself.'))
    S.append(step('peony_set', 'Peony equipment (all 4)', 'equipment', 'Early', 80,
                  'SkyMart: Necklace 200, Cloak 500, Belt 100, Bracelet 50 Brass (Copper).', 'Peony_Set',
                  items=['LOTUS_NECKLACE', 'LOTUS_CLOAK', 'LOTUS_BELT', 'LOTUS_BRACELET'], slot='equipment',
                  gain_text='+5 to +20 per piece, grows with visitors served (max at 2,500)',
                  have=own('LOTUS_NECKLACE', 'LOTUS_CLOAK', 'LOTUS_BELT', 'LOTUS_BRACELET',
                           'BLOSSOM_NECKLACE', 'BLOSSOM_CLOAK', 'BLOSSOM_BELT', 'BLOSSOM_BRACELET', min=4),
                  cost={'copper': 850}, source='shop', only=CROPS_ONLY + PESTS))
    S.append(step('yellow_bandana', 'Yellow Bandana (pet item)', 'item', 'Early', 30,
                  'SkyMart for 300 Brass (Copper).', 'Yellow_Bandana', items=['YELLOW_BANDANA'], slot='pet_item',
                  have=own('YELLOW_BANDANA', 'GREEN_BANDANA'), cost={'copper': 300}, source='shop'))
    S.append(step('mooshroom_pet', 'Mooshroom Cow pet', 'pet', 'Early', 100,
                  'Craft a Common one (Mycelium III), level it and upgrade rarity at Kat.', 'Mooshroom_Cow_Pet',
                  icon='PET_MOOSHROOM_COW', items=['PET_MOOSHROOM_COW'], slot='pet',
                  gain_text='+100 at level 100, plus +0.7 per 20 Strength (Legendary)',
                  have={'pet': 'MOOSHROOM_COW', 'rarity': 'LEGENDARY', 'min': 100}, source='craft',
                  req=[{'coll': 'MYCELIUM', 'min': 3}],
                  note='Best pet for mushrooms. Elephant and Rose Dragon later beat it for other crops.'))
    # ----- Mid
    S.append(step('harvesting_5', 'Harvesting V', 'enchant', 'Mid', 62.5,
                  'Enchanting Table on your farming tool.', 'Harvesting', icon='ENCHANTED_BOOK', items=[],
                  have={'enchant': 'harvesting', 'on': TOOLS_ANY, 'min': 5}, source='other',
                  gain_text='+12.5 per level', only=CROPS_ONLY))
    S.append(step('cultivating', 'Cultivating (to X)', 'enchant', 'Mid', 20,
                  'Cultivating I from Elizabeth for 4,000 Bits (or a Librarian visitor). It levels itself as you farm.',
                  'Cultivating', icon='ENCHANTED_BOOK', items=[],
                  gain_text='+2 per level, +20 at X (also +10 Farming Wisdom)',
                  levels={'max': 10, 'now': {'enchant': 'cultivating', 'on': TOOLS_ANY}, 'gain': 2},
                  cost={'bits': 4000}, source='shop', only=CROPS_ONLY,
                  note='Put it on your Specialized tool, not a hoe you will replace: it can\'t be moved.'))
    S.append(step('tater_armor', 'Tater Armor', 'armor', 'Mid', 40,
                  'Craft from Sprout pieces + 1,024 Enchanted Potato (Potato IX, Farming 20).', 'Tater_Armor',
                  items=ARMOR('MELON'), slot='armor', req=[{'coll': 'POTATO_ITEM', 'min': 9}, skill(20)],
                  have=own(*[i for k in list(SETS)[3:] for i in ARMOR(SETS[k][0])], min=4),
                  cost=costs(ARMOR('MELON'), skip=ARMOR('PUMPKIN')), source='craft',
                  gain_text='100 for the set (+40 over Sprout). Starts dropping Cropie.'))
    for cid, cname, icon, gkey, tools, tname, turbo, export in CROPS:
        S.append(step('turbo_' + cid, 'Turbo-' + cname + ' V', 'enchant', 'Mid', 25,
                      'Turbo-Crop I books from Jacob\'s Farming Contests or a Librarian visitor; combine 16 on an Anvil for V.',
                      'Turbo-Crop', icon='ENCHANTED_BOOK', items=[],
                      gain_text='+5 ' + cname + ' Fortune per level',
                      levels={'max': 5, 'now': {'enchant': turbo, 'on': tools}, 'gain': 5},
                      only=[cid], source='other'))
    for cid, cname, icon, gkey, tools, tname, turbo, export in CROPS:
        S.append(step('tool2_' + cid, tname + ' Mk. II (level 29)', 'item', 'Mid', 60,
                      'Craft at level 14+ from your Mk. I, Jacob\'s Tickets and crops (see cost).',
                      'Specialized_Farming_Tool', items=[tools[1]], slot='tool',
                      gain_text='+116 ' + cname + ' Fortune at level 29 (+60 over Mk. I)',
                      req=[skill(15)], have=own(tools[1], tools[2]),
                      cost=costs([tools[1]], skip=[tools[0]]), source='craft', only=[cid]))
    S.append(step('dedication_3', 'Dedication III', 'enchant', 'Mid', 69,
                  'Dedication I from SkyMart for 250 Brass (Copper); combine 4 on an Anvil for III.', 'Dedication',
                  icon='ENCHANTED_BOOK', items=[], slot='dedication',
                  gain_text='+1 Crop Fortune per crop milestone tier (max +46 at milestone 46 for that crop)',
                  have={'enchant': 'dedication', 'on': ALL_TOOLS, 'min': 3}, cost={'copper': 1000},
                  source='shop', only=CROPS_ONLY,
                  note='Strength depends on that crop\'s Garden milestone, so it grows as you farm.'))
    S.append(step('squash_ring', 'Squash Ring', 'accessory', 'Mid', 10,
                  'Craft from your Cropie Talisman + 128 Squash (drops in Cropie armor).', 'Squash_Ring',
                  items=['SQUASH_RING'], slot='acc:cropie',
                  gain_text='+20 Crop Fortune for Wheat, Carrot, Potato, Pumpkin, Melon, Cocoa',
                  have=own('SQUASH_RING', 'FERMENTO_ARTIFACT', 'HELIANTHUS_RELIC'),
                  cost=costs(['SQUASH_RING'], skip=['CROPIE_TALISMAN']), source='craft', only=SQUASH_CROPS))
    S.append(step('cropie_armor', 'Cropie Armor', 'armor', 'Mid', 35,
                  'Craft from Tater pieces + Cropie, Enchanted Hay Bales and Box of Seeds (Farming 30).', 'Cropie_Armor',
                  items=ARMOR('CROPIE'), slot='armor', req=[skill(30)],
                  have=own(*LATE_ARMOR, min=4), cost=costs(ARMOR('CROPIE'), skip=ARMOR('MELON')), source='craft',
                  gain_text='135 for the set. Starts dropping Squash.'))
    S.append(step('pesthunter_guide_bug_blender', 'Bug Blender V', 'enchant', 'Mid', 100,
                  'Craft Bug Blender I (Pest drops), combine on an Anvil to V.', 'Bug_Blender',
                  icon='ENCHANTED_BOOK', items=[],
                  gain_text='+20 Farming Fortune on Pests per level',
                  levels={'max': 5, 'now': {'enchant': 'bug_blender', 'on': ALL_TOOLS + BASIC_TOOLS}, 'gain': 20},
                  only=PESTS, source='craft'))
    S.append(step('green_thumb', 'Green Thumb V on equipment', 'enchant', 'Mid', 146,
                  'Green Thumb I from SkyMart for 1,500 Brass (Copper); combine on an Anvil to V; put it on all 4 equipment pieces.',
                  'Green_Thumb', icon='ENCHANTED_BOOK', items=[],
                  gain_text='+0.05 per level per unique visitor served, on each piece (max +146 for all 4)',
                  have={'enchant': 'green_thumb', 'on': EQUIP, 'min': 5},
                  req=[{'path': 'garden.commission_data.unique_npcs_served', 'min': 20}],
                  cost={'copper': 24000}, source='shop',
                  note='Grows with unique visitors served (garden.commission_data.unique_npcs_served). Needs 4 books at V.'))
    S.append(step('pesterminator', 'Pesterminator VI on all armor', 'enchant', 'Mid', 48,
                  'Pesterminator I drops from Pests; combine on an Anvil to V; VI with A Beginner\'s Guide to Pesthunting (Phillip, 500 Pests).',
                  'Pesterminator', icon='ENCHANTED_BOOK', items=['PESTHUNTING_GUIDE'],
                  gain_text='+2 per level per piece (+12 each at VI)',
                  have={'enchant': 'pesterminator', 'on': FARM_ARMOR_ALL, 'min': 6}, source='drop',
                  note='Needs it on all 4 pieces; the profile check only sees the best piece.'))
    S.append(step('squash_armor', 'Squash Armor', 'armor', 'Mid', 35,
                  'Craft from Cropie pieces + Squash, Enchanted Melon Blocks, Polished Pumpkin, Enchanted Cookies (Farming 35).',
                  'Squash_Armor', items=ARMOR('SQUASH'), slot='armor', req=[skill(35)],
                  have=own(*[i for k in ('squash', 'fermento', 'helianthus') for i in ARMOR(SETS[k][0])], min=4),
                  cost=costs(ARMOR('SQUASH'), skip=ARMOR('CROPIE')), source='craft',
                  gain_text='170 for the set. Starts dropping Fermento.'))
    S.append(step('fermento_artifact', 'Fermento Artifact', 'accessory', 'Mid', 10,
                  'Craft from your Squash Ring + 8 Condensed Fermento.', 'Fermento_Artifact',
                  items=['FERMENTO_ARTIFACT'], slot='acc:cropie',
                  gain_text='+30 Crop Fortune for every crop except Sunflower, Moonflower, Wild Rose',
                  have=own('FERMENTO_ARTIFACT', 'HELIANTHUS_RELIC'),
                  cost=costs(['FERMENTO_ARTIFACT'], skip=['SQUASH_RING']), source='craft', only=FERMENTO_CROPS))
    S.append(step('elephant_pet', 'Elephant pet (Legendary, level 100)', 'pet', 'Mid', 50,
                  'Buy from Oringo during the Traveling Zoo (coins + items), then level it.', 'Elephant_Pet',
                  icon='PET_ELEPHANT', items=['PET_ELEPHANT'], slot='pet',
                  gain_text='+150 at level 100 (+50 over Mooshroom); Mythic +200',
                  have={'pet': 'ELEPHANT', 'rarity': 'LEGENDARY', 'min': 100}, source='event'))
    S.append(step('earthy_reforge', 'Earthy reforge on your tool (+ Recombobulator)', 'reforge', 'Mid', 25,
                  'Large Walnut from SkyMart for 150 Brass (Copper), apply at the Reforge Anvil.', 'Large_Walnut',
                  items=['LARGE_WALNUT'], slot='reforge:tool',
                  gain_text='+20 on an Epic Mk. III, +25 once recombobulated to Legendary',
                  have={'reforge': 'earthy', 'on': ALL_TOOLS}, cost={'copper': 150}, source='shop', only=CROPS_ONLY,
                  note='Overpriced (crafted Overpriced Drink) is the same +25. Blessed trades fortune for Farming Wisdom.'))
    S.append(step('bustling_reforge', 'Bustling reforge on armor', 'reforge', 'Mid', 32,
                  'SkyMart Brochure from SkyMart for 100 Brass (Copper) each, apply at the Reforge Anvil.', 'SkyMart_Brochure',
                  items=['SKYMART_BROCHURE'], slot='reforge:armor',
                  gain_text='+1 to +10 per piece by rarity (+8 each on Legendary)',
                  have={'reforge': 'bustling', 'on': FARM_ARMOR_ALL}, cost={'copper': 400}, source='shop',
                  note='Cheap stand-in until you find Overgrown Grass for Mossy.'))
    S.append(step('peridot_tool_fine', 'Fine Peridot gems in your tool', 'other', 'Mid', 12,
                  'Mine Peridot in the Crystal Hollows / Glacite Tunnels and refine it yourself; unlock slots with coins + Fine Peridot.',
                  'Peridot_Gemstone', icon='FINE_PERIDOT_GEM', items=['FINE_PERIDOT_GEM'], slot='gems:tool',
                  gain_text='+3 per Fine gem on an Epic tool (4 slots by level 50)',
                  have={'attr': 'gems', 'on': ALL_TOOLS}, source='other', only=CROPS_ONLY,
                  note='Slots open at tool level 5, 15, 25 and 50.'))
    # ----- Late
    for cid, cname, icon, gkey, tools, tname, turbo, export in CROPS:
        S.append(step('tool3_' + cid, tname + ' Mk. III (level 40)', 'item', 'Late', 44,
                      'Craft at level 29 from your Mk. II, 256 Jacob\'s Tickets and crops (see cost).',
                      'Specialized_Farming_Tool', items=[tools[2]], slot='tool',
                      gain_text='+160 ' + cname + ' Fortune at level 40 (+44 over Mk. II)',
                      req=[skill(20)], have=own(tools[2]),
                      cost=costs([tools[2]], skip=[tools[1]]), source='craft', only=[cid]))
    S.append(step('fermento_armor', 'Fermento Armor', 'armor', 'Late', 35,
                  'Craft from Squash pieces + Condensed Fermento and enchanted crops (Farming 40).', 'Fermento_Armor',
                  items=ARMOR('FERMENTO'), slot='armor', req=[skill(40)],
                  have=own(*[i for k in ('fermento', 'helianthus') for i in ARMOR(SETS[k][0])], min=4),
                  cost=costs(ARMOR('FERMENTO'), skip=ARMOR('SQUASH')), source='craft',
                  gain_text='205 for the set. Starts dropping Helianthus.'))
    S.append(step('dedication_4', 'Dedication IV', 'enchant', 'Late', 23,
                  'From the Librarian visitor (0.5% chance) or guaranteed from the Ravenous Rhino visitor.', 'Dedication',
                  icon='ENCHANTED_BOOK', items=[], slot='dedication',
                  gain_text='up to +92 Crop Fortune with that crop\'s milestone maxed (+23 over III)',
                  have={'enchant': 'dedication', 'on': ALL_TOOLS, 'min': 4}, source='other', only=CROPS_ONLY))
    S.append(step('turbo_6_7', 'Turbo-Crop VI-VII (Turbo Gourds)', 'enchant', 'Late', 10,
                  'Craft a Turbo Gourd (Aggourdian, Gloomgourd, Squash, Polished Pumpkin) for VI, then 5 of them into an Enchanted Turbo Gourd for VII.',
                  'Turbo-Crop', items=['TURBO_GOURD', 'ENCHANTED_TURBO_GOURD'],
                  gain_text='+5 per level, +35 at VII',
                  have={'any': [{'enchant': c[6], 'on': c[4]} for c in CROPS], 'min': 7},
                  cost=costs(['TURBO_GOURD']), source='craft', only=CROPS_ONLY,
                  note='Endcap upgrades for the Turbo enchant of that tool\'s crop.'))
    S.append(step('blossom_set', 'Blossom equipment (all 4)', 'equipment', 'Late', 38,
                  'SkyMart: trade each Peony piece + Brass (Copper): Necklace 7,500, Cloak 10,000, Belt 5,000, Bracelet 2,500.',
                  'Blossom_Set', items=['BLOSSOM_NECKLACE', 'BLOSSOM_CLOAK', 'BLOSSOM_BELT', 'BLOSSOM_BRACELET'],
                  slot='equipment', gain_text='+7 to +29.5 per piece (+118 for 4 at 2,500 visitors served)',
                  have=own('BLOSSOM_NECKLACE', 'BLOSSOM_CLOAK', 'BLOSSOM_BELT', 'BLOSSOM_BRACELET', min=4),
                  cost={'copper': 25000}, source='shop', only=CROPS_ONLY + PESTS))
    S.append(step('mossy_reforge', 'Mossy reforge on armor', 'reforge', 'Late', 88,
                  'Overgrown Grass: Garden visitors (0.1%), Harvest Bounties (0.1%), one from DNA Analysis Milestone II.',
                  'Overgrown_Grass', items=['OVERGROWN_GRASS'], slot='reforge:armor',
                  gain_text='+25 per Legendary piece, +30 per Mythic (recombobulated) piece: +120 for the set',
                  have={'reforge': 'mossy', 'on': FARM_ARMOR_ALL}, source='other'))
    S.append(step('rooted_reforge', 'Rooted reforge on equipment', 'reforge', 'Late', 72,
                  'Burrowing Spores: rare drop farming Mushrooms on the Garden, or a Greenhouse Harvest Bounty (0.2%).',
                  'Burrowing_Spores', items=['BURROWING_SPORES'], slot='reforge:equipment',
                  gain_text='+15 per Epic piece, +18 recombobulated (+72 for 4)',
                  have={'reforge': 'rooted', 'on': EQUIP}, source='drop', only=CROPS_ONLY + PESTS))
    S.append(step('helianthus_armor', 'Helianthus Armor', 'armor', 'Late', 20,
                  'Craft from Fermento pieces + Condensed Helianthus and Compacted Sunflower/Moonflower/Wild Rose (Farming 50).',
                  'Helianthus_Armor', items=ARMOR('HELIANTHUS'), slot='armor', req=[skill(50)],
                  have=own(*ARMOR('HELIANTHUS'), min=4), cost=costs(ARMOR('HELIANTHUS'), skip=ARMOR('FERMENTO')),
                  source='craft', gain_text='225 for the set (+20 over Fermento)'))
    S.append(step('helianthus_relic', 'Helianthus Relic', 'accessory', 'Late', 10,
                  'Craft from your Fermento Artifact + 8 Condensed Helianthus.', 'Helianthus_Relic',
                  items=['HELIANTHUS_RELIC'], slot='acc:cropie', gain_text='+40 Farming Fortune (all crops)',
                  have=own('HELIANTHUS_RELIC'), cost=costs(['HELIANTHUS_RELIC'], skip=['FERMENTO_ARTIFACT']),
                  source='craft', only=FERMENTO_CROPS))
    S.append(step('helianthus_relic_flowers', 'Helianthus Relic', 'accessory', 'Late', 40,
                  'Craft from a Fermento Artifact + 8 Condensed Helianthus.', 'Helianthus_Relic',
                  items=['HELIANTHUS_RELIC'], gain_text='+40 Farming Fortune (the Cropie line adds nothing here before it)',
                  have=own('HELIANTHUS_RELIC'), cost=costs(['HELIANTHUS_RELIC'], skip=['FERMENTO_ARTIFACT']),
                  source='craft', only=['sunflower', 'moonflower', 'wild_rose', 'pests']))
    S.append(step('anita_bonus', 'Anita: Extra Farming Fortune', 'perk', 'Late', 60,
                  "Buy from Anita with Gold medals and Jacob's Tickets from Jacob's Farming Contests.",
                  'Anita#Extra_Farming_Fortune', icon='WHEAT', items=['JACOBS_TICKET'],
                  gain_text='+4 per tier, 15 tiers',
                  levels={'max': 15, 'now': {'path': 'member.jacobs_contest.perks.double_drops'}, 'gain': 4,
                          'cost': [{'items': {'JACOBS_TICKET': t}} if t else {} for t in
                                   [0, 50, 50, 100, 100, 150, 150, 200, 200, 250, 300, 350, 400, 450, 1000]]},
                  source='shop', note='Also costs 1,1,1,2,2,3,3,4,4,5,6,7,8,9,10 Gold medals per tier.'))
    S.append(step('farming_cap', 'Farming levels 51-60 (Anita level cap)', 'level', 'Late', 40,
                  "Buy +1 Farming Level Cap from Anita (Gold medals + Jacob's Tickets, needs Gold in 1-10 crops), then earn the XP.",
                  'Anita#+1_Farming_Level_Cap', icon='HAY_BLOCK', items=['JACOBS_TICKET'],
                  gain_text='+4 per level',
                  levels={'max': 10, 'now': {'path': 'member.jacobs_contest.perks.farming_level_cap'}, 'gain': 4,
                          'cost': [{'items': {'JACOBS_TICKET': t}} if t else {} for t in
                                   [0, 50, 50, 100, 100, 150, 150, 200, 250, 500]]},
                  source='shop', note='Each cap also costs 1,1,1,1,1,2,2,2,2,3 Gold medals. The cap counts once you reach the level.'))
    S.append(step('personal_bests', 'Anita: Personal Bests', 'perk', 'Late', 100,
                  "Buy from Anita for 2 Gold medals + 64 Jacob's Tickets; then beat your contest records.",
                  'Anita#Personal_Bests', icon='PAPER', items=['JACOBS_TICKET'],
                  gain_text='up to +100 Crop Fortune per crop, from your best contest score in it',
                  have={'path': 'member.jacobs_contest.perks.personal_bests'},
                  cost={'items': {'JACOBS_TICKET': 64}}, source='shop', only=CROPS_ONLY))
    S.append(step('rose_dragon', 'Rose Dragon pet (level 200)', 'pet', 'Late', 186.7,
                  'Buy the Rose Dragon Egg from Ludleth (500m coins, 20k Brass, Condensed Helianthus + mutations); level the egg to 100 to hatch it.',
                  'Rose_Dragon_Pet', icon='PET_ROSE_DRAGON', items=['PET_ROSE_DRAGON'], slot='pet',
                  gain_text='+336.7 maxed: 40 base, 180 at Farming 60, 89.7 with all crop milestones, 27 for 9 other maxed farming pets',
                  have={'pet': 'ROSE_DRAGON', 'min': 200}, cost={'coins': 500000000, 'copper': 20000},
                  source='npc', req=[skill(50)]))
    S.append(step('green_bandana', 'Green Bandana (pet item)', 'item', 'Late', 30,
                  'Rare Garden visitor reward (0.4% from Rare+ visitors).', 'Green_Bandana',
                  items=['GREEN_BANDANA'], slot='pet_item', gain_text='+4 per Garden level, +60 at Garden 15 (+30 over Yellow)',
                  have=own('GREEN_BANDANA'), source='other',
                  note='Hephaestus Relic (+50% pet base stats) is the other choice; Green Bandana wins on Rose Dragon.'))
    S.append(step('peridot_armor', 'Perfect Peridot in all armor slots', 'other', 'Late', 80,
                  'Mine and refine Peridot yourself (Crystal Hollows); unlock the 8 slots with coins + Fine/Flawless Peridot.',
                  'Peridot_Gemstone', icon='PERFECT_PERIDOT_GEM', items=['PERFECT_PERIDOT_GEM'],
                  gain_text='+10 per Perfect gem on Mythic armor (8 slots on Fermento/Helianthus)',
                  have={'attr': 'gems', 'on': LATE_ARMOR}, source='other',
                  note='Flawless (+8) is a fine stop on the way.'))
    S.append(step('peridot_tool_perfect', 'Perfect Peridot in your tool', 'other', 'Late', 20,
                  'As above; the 4th slot opens at tool level 50.', 'Peridot_Gemstone', icon='PERFECT_PERIDOT_GEM',
                  items=['PERFECT_PERIDOT_GEM'], slot='gems:tool', gain_text='+8 per Perfect gem on a Legendary tool (+32 for 4)',
                  have={'attr': 'gems', 'on': ALL_TOOLS}, source='other', only=CROPS_ONLY))
    S.append(step('harvesting_6', 'Harvesting VI', 'enchant', 'Late', 12.5,
                  'Drops from Shiny Pigs (Shiny Pig bestiary, about 1%).', 'Harvesting', icon='ENCHANTED_BOOK', items=[],
                  have={'enchant': 'harvesting', 'on': TOOLS_ANY, 'min': 6}, source='drop', only=CROPS_ONLY))
    S.append(step('farming_for_dummies', 'Farming for Dummies x5', 'item', 'Late', 5,
                  'Drops from Shiny Pigs (about 4.8%). Apply 5 to your tool.', 'Farming_for_Dummies',
                  items=['FARMING_FOR_DUMMIES'], gain_text='+1 each',
                  have={'attr': 'farming_for_dummies_count', 'on': ALL_TOOLS, 'min': 5}, source='drop', only=CROPS_ONLY))
    S.append(step('overclock', 'Overclock your tool to level 50', 'upgrade', 'Late', 40,
                  'Overclocker 3000s come from Garden activities (pity system) and Greenhouse Harvest Bounties. Apply 10.',
                  'Overclocker_3000', items=['OVERCLOCKER_3000'], gain_text='+4 Crop Fortune per level 41-50 (+200 at 50)',
                  have=manual('Your Specialized tool is level 50 (10 Overclockers applied)'),
                  cost={'items': {'OVERCLOCKER_3000': 10}}, source='other', only=CROPS_ONLY,
                  note='Also opens the 4th gem slot. Each crop\'s tool is separate.'))
    S.append(step('cropshot_chip', 'Cropshot Chip (level 20)', 'upgrade', 'Late', 100,
                  'Jeff gives the first one (Garden Chips tutorial); more from SkyMart for 500 Brass (Copper). Level with Sowdust.',
                  'Cropshot_Chip', items=['CROPSHOT_GARDEN_CHIP'], gain_text='+100 at level 20 (Legendary: 21 chips)',
                  have=manual('Cropshot Chip at level 20'), cost={'copper': 10000}, source='shop',
                  note='Levels cost Sowdust (25M for 1 to 20). Rarity caps the level: get 21 chips for Legendary.'))
    S.append(step('dna_milestones', 'Crop Analyzer DNA milestones I-VI', 'perk', 'Late', 30,
                  'Analyze mutations at Jake\'s Crop Analyzer in the Greenhouse.', 'Crop_Analyzer#Milestones',
                  icon='WHEAT', items=[], gain_text='+5 per milestone',
                  have={'any': [{'path': 'member.garden_player_data.analyzed_greenhouse_crops'},
                                manual('Reached DNA Analysis Milestone VI')], 'min': 1},
                  source='other', note='Milestone VI needs a lot of different mutations analyzed.'))
    S.append(step('pest_bestiary', 'Garden (Pest) bestiary', 'perk', 'Late', 100,
                  'Kill Pests on the Garden.', 'Pest', icon='PEST_TRAP', items=[],
                  gain_text='up to +100 with every Pest bestiary maxed',
                  have=manual('All Pest bestiaries maxed'), source='drop',
                  note='Hedgehog pet\'s Hunter\'s Insight also scales with this.'))
    for cid, cname, icon, gkey, tools, tname, turbo, export in CROPS:
        if not export:
            continue
        S.append(step('carrolyn_' + cid, 'Carrolyn: ' + cname + ' export', 'perk', 'Late', 12,
                      'Give Carrolyn in Scarleton 3,000 of the export item (rare drop farming that crop).', 'Carrolyn',
                      icon=export, items=[export], have=manual('Gave Carrolyn 3,000 ' + RECIPE_NAME(export)),
                      cost={'items': {export: 3000}}, source='quest', only=[cid]))
    S.append(step('rosewater', 'Rosewater Flask x5', 'consumable', 'Late', 5,
                  'Craft from Compacted Wild Rose + a Bottle of Jyrre (Wild Rose VI). Drink 5.', 'Rosewater_Flask',
                  items=['ROSEWATER_FLASK'], gain_text='+1 each, 5 max', have=manual('Drank 5 Rosewater Flasks'),
                  cost={'items': {'COMPACTED_WILD_ROSE': 160, 'NEW_BOTTLE_OF_JYRRE': 5}}, source='craft',
                  req=[{'coll': 'WILD_ROSE', 'min': 6}]))
    S.append(step('chocolate_fortune', 'Chocolate Fortune (Chocolate Shop)', 'perk', 'Late', 25,
                  'Chocolate Shop (Chocolate Factory level 6), 25 tiers.', 'Chocolate_Shop', icon='COCOA', items=[],
                  gain_text='+1 Cocoa Beans Fortune per tier', have=manual('Bought all 25 Chocolate Fortune tiers'),
                  source='shop', only=['cocoa_beans']))
    S.append(step('refined_truffle', 'Refined Dark Cacao Truffle x5', 'consumable', 'Late', 5,
                  'Refine Dark Cacao Truffles (Chocolate Factory) and eat 5.', 'Refined_Dark_Cacao_Truffle',
                  items=['REFINED_DARK_CACAO_TRUFFLE'], gain_text='+1 Cocoa Beans Fortune each',
                  have=manual('Ate 5 Refined Dark Cacao Truffles'), source='craft', only=['cocoa_beans']))
    # ----- End (shards, small and situational)
    S.append(shard_step('shard_fortunate_farmer', 'Fortunate Farmer', 'ATTRIBUTE_SHARD_FORTUNATE_FARMER;1',
                        'fortunate_farmer', 'COMMON', 25, 'End', SHARD_IRONMAN + ' Fly shards.'))
    S.append(shard_step('shard_solar_lunar', 'Solar Power / Lunar Power', 'ATTRIBUTE_SHARD_SOLAR_POWER;1',
                        'solar_power', 'EPIC', 50, 'End', SHARD_IRONMAN + ' Firefly (day) or Lunar Moth (night) shards.',
                        gain_text='+50 during the day (Solar) or night (Lunar)',
                        note='Lunar Power (Lunar Moth shard) is the night version; the check looks at Solar.'))
    S.append(shard_step('shard_ultimate_dna', 'Ultimate DNA', 'ATTRIBUTE_SHARD_ULTIMATE_DNA;1',
                        'ultimate_dna', 'LEGENDARY', 10, 'End', SHARD_IRONMAN + ' Galaxy Fish shards.'))
    S.append(shard_step('shard_infiltration', 'Infiltration', 'ATTRIBUTE_SHARD_INFILTRATION;1',
                        'infiltration', 'UNCOMMON', 30, 'End', SHARD_IRONMAN + ' Earthworm shards.',
                        gain_text='+30 only while your plot has a Pest in it'))
    S.append(shard_step('shard_pest_fortune', 'Pest Fortune', 'ATTRIBUTE_SHARD_PEST_FORTUNE;1',
                        'pest_fortune', 'UNCOMMON', 50, 'End', SHARD_IRONMAN + ' Cricket shards.', only=PESTS))
    S.append(step('hedgehog_pet', 'Hedgehog pet (Legendary)', 'pet', 'End', 0,
                  'Buy from the Hedgehog merchant listed on the wiki, then level it.', 'Hedgehog_Pet',
                  icon='PET_HEDGEHOG', items=['PET_HEDGEHOG'],
                  gain_text='+100 on Pests, +157.5 more with the Pest bestiary maxed',
                  have={'pet': 'HEDGEHOG', 'rarity': 'LEGENDARY', 'min': 100}, source='npc', only=PESTS,
                  note='Only beats your main pet before you have a maxed Rose Dragon (+336.7 counts on Pests too).'))
    S.append(step('relic_of_power', 'Relic of Power (all Perfect gems)', 'accessory', 'End', 5,
                  'Forge at HotM 10 from a Power Artifact, Perfect Plate and Glacite Amalgamation; fill every slot with Perfect gems.',
                  'Relic_of_Power', items=['POWER_RELIC'], gain_text='+5 with all Perfect gems (+4 with just Peridot)',
                  have=own('POWER_RELIC'), source='forge', req=[{'hotm': True, 'min': 10}]))
    S.append(step('atmospheric_filter', 'Atmospheric Filter', 'accessory', 'End', 25,
                  'Drops from Mites (Pests, 0.5%).', 'Atmospheric_Filter', items=['ATMOSPHERIC_FILTER'],
                  gain_text='+25 on the Garden in Spring (+20% more with Filter Upgrade X, Mite shards)',
                  have=own('ATMOSPHERIC_FILTER'), source='drop'))
    S.append(step('magic_8_ball', 'Magic 8 Ball', 'accessory', 'End', 25,
                  'Rare reward; see the wiki for where it drops.', 'Magic_8_Ball', items=['MAGIC_8_BALL'],
                  gain_text='+25 for one random SkyBlock season', have=own('MAGIC_8_BALL'), source='other'))
    S.append(step('anita_artifact', "Anita's Talisman / Ring / Artifact", 'accessory', 'End', 25,
                  "Anita: Talisman 2 Bronze + 32 Tickets, Ring 2 Silver + 64, Artifact 2 Gold + 100.", "Anita%27s_Artifact",
                  items=['ANITA_ARTIFACT'], gain_text='+25 Crop Fortune for one contest crop, contests only',
                  have=own('ANITA_ARTIFACT'), cost={'items': {'JACOBS_TICKET': 196}}, source='shop', only=CROPS_ONLY))
    S.append(step('zorros_cape', "Zorro's Cape (contests)", 'equipment', 'End', 49.5,
                  'Chocolate Shop for 20b Chocolate after Chocolate Factory V and finding Zorro.', "Zorro%27s_Cape",
                  items=['ZORROS_CAPE'], gain_text='+10, doubled in Jacob\'s Contests: beats a Blossom Cloak by +49.5 there',
                  have=own('ZORROS_CAPE'), source='shop', only=CROPS_ONLY,
                  note='Swap it in for contests only.'))
    S.append(step('overdrive_chip', 'Overdrive Chip (level 20)', 'upgrade', 'End', 140,
                  'Anita for 2 Gold medals (after the Gearing Up quest). Level with Sowdust.', 'Overdrive_Chip',
                  items=['OVERDRIVE_GARDEN_CHIP'], gain_text='+140 Crop Fortune for contest crops, contests only',
                  have=manual('Overdrive Chip at level 20'), source='shop', only=CROPS_ONLY))
    S.append(step('hypercharge_chip', 'Hypercharge Chip (level 20)', 'upgrade', 'End', 0,
                  'Garden visitor reward (2%). Level with Sowdust.', 'Hypercharge_Chip',
                  items=['HYPERCHARGE_GARDEN_CHIP'], gain_text='Temporary Farming Fortune buffs +100% stronger',
                  have=manual('Hypercharge Chip at level 20'), source='other'))
    S.append(step('pest_turn_in', 'Pesthunter Phillip vacuum turn-in', 'consumable', 'End', 200,
                  'Hand Phillip up to 40 Pests from your vacuum.', 'Pesthunter_Phillip', icon='PEST_TRAP', items=[],
                  gain_text='+5 per Pest, +200 for 40 (temporary)', have=manual('Using the Phillip buff'), source='npc'))
    S.append(step('harvest_harbinger', 'Harvest Harbinger V potion', 'consumable', 'End', 50,
                  'Brew it, or buy from Maeve.', 'Harvest_Harbinger_Potion', items=['POTION_HARVEST_HARBINGER;5'],
                  gain_text='+50 for 25 min', have=manual('Harvest Harbinger active'), source='npc'))
    S.append(step('mixins', 'Celestial Mason Jar or Melon Juice Mixin', 'consumable', 'End', 15,
                  'Mixins with a God Potion.', 'Celestial_Mason_Jar', items=['CELESTIAL_MASON_JAR', 'MELON_JUICE_MIXIN'],
                  gain_text='+15 while active', have=manual('Mixin active'), source='other'))
    S.append(step('century_cake', 'Chocolate Century Cake', 'consumable', 'End', 5,
                  'Century Cakes from the Raffle of the Century / Century Cake parties.', 'Century_Cakes',
                  items=['EPOCH_CAKE_BROWN'], gain_text='+5 while active', have=manual('Chocolate Century Cake active'),
                  source='event'))
    S.append(step('crop_fever', 'Crop Fever V', 'enchant', 'End', 100,
                  'Crop Fever I is crafted after Moonflower VII; combine on an Anvil to V.', 'Crop_Fever',
                  icon='ENCHANTED_BOOK', items=[], gain_text='+100 for 60s on a 0.005% proc per crop',
                  have={'enchant': 'ultimate_crop_fever', 'on': ALL_TOOLS, 'min': 5}, source='craft', only=CROPS_ONLY,
                  req=[{'coll': 'MOONFLOWER', 'min': 7}]))
    S.append(step('feast', 'Fortunate Feasting (Harvest Feast)', 'perk', 'End', 25,
                  "Doug's Fortunate Feasting perk while a Harvest Feast or Grand Feast is on.", 'Doug#Harvest_Feast',
                  icon='WHEAT', items=[], gain_text='+25 during a Feast', have=manual('Fortunate Feasting perk unlocked'),
                  source='event'))
    S.append(step('mosquito_pet', 'Mosquito pet (Sugar Cane)', 'pet', 'End', 0,
                  'Craft a Common one (Spider Slayer VII), upgrade at Kat.', 'Mosquito_Pet', icon='PET_MOSQUITO',
                  items=['PET_MOSQUITO'], gain_text='+175 Sugar Cane Fortune with all unique visitors served (level 64+ Epic)',
                  have={'pet': 'MOSQUITO', 'rarity': 'EPIC', 'min': 100}, source='craft', only=['sugar_cane'],
                  note=PET_ALT,
                  req=[{'slayer': 'spider', 'min': 7}]))
    S.append(step('pig_pet', 'Pig pet + Flying Pig (Potato)', 'pet', 'End', 0,
                  'Pig pet from the Pig collection recipe; Flying Pig pet item; bestiary for Shiny Pigs.', 'Pig_Pet',
                  icon='PET_PIG', items=['PET_PIG', 'PET_ITEM_FLYING_PIG'],
                  gain_text='up to +195 Potato Fortune (Year of the Pig, maxed Shiny Pig bestiary)',
                  have={'pet': 'PIG', 'rarity': 'LEGENDARY', 'min': 100}, source='craft', only=['potato'], note=PET_ALT))
    S.append(step('bee_pet', 'Bee pet + Bee Mask (flowers)', 'pet', 'End', 0,
                  'Craft the Bee pet, upgrade at Kat; Bee Mask doubles its fortune.', 'Bee_Pet', icon='PET_BEE',
                  items=['PET_BEE', 'BEE_MASK'], gain_text='+40 (+80 with Bee Mask); Mythic adds +160 Sunflower/Moonflower/Wild Rose Fortune',
                  have={'pet': 'BEE', 'min': 100}, source='craft', only=['sunflower', 'moonflower', 'wild_rose'], note=PET_ALT))
    S.append(step('slug_pet', 'Slug pet (sprayed plots)', 'pet', 'End', 0,
                  'Drops from Slugs (Epic 1%, Legendary 0.2%).', 'Slug_Pet', icon='PET_SLUG', items=['PET_SLUG'],
                  gain_text='+100 in a plot sprayed with a Sprayonator (doubled by Hypercharge)',
                  have={'pet': 'SLUG', 'rarity': 'LEGENDARY', 'min': 100}, source='drop', note=PET_ALT))
    return S


def RECIPE_NAME(i):
    """Rough display name from an item id (EXPIRED_PUMPKIN -> Expired Pumpkin) for the manual tick box texts."""
    return i.replace('_', ' ').title()


# ---------------------------------------------------------------- Farming Wisdom

def farming_wisdom():
    """Farming Wisdom (+1% Farming XP each) steps."""
    S = []
    S.append(step('xp_boost_potion', 'Farming XP Boost III potion', 'consumable', 'Early', 20,
                  'Brew it yourself (Enchanted Wheat base + Alchemy).', 'Farming_XP_Boost_Potion',
                  items=['POTION_FARMING_XP_BOOST;3'], have=manual('Farming XP Boost III active'), source='craft',
                  gain_text='+20 while active (I: +5, II: +10)'))
    S.append(step('tool_wisdom', 'Specialized farming tool', 'item', 'Early', 3,
                  'SkyMart for 250 Brass (Copper); +1 at Mk. I, +2 Mk. II, +3 Mk. III.', 'Specialized_Farming_Tool',
                  items=['THEORETICAL_HOE_WHEAT_1'], have=own(*[c[4][2] for c in CROPS]), cost={'copper': 250},
                  source='shop', gain_text='+1 to +3 by tier'))
    S.append(step('cultivating', 'Cultivating X', 'enchant', 'Early', 10,
                  'Cultivating I from Elizabeth for 4,000 Bits; levels itself as you farm.', 'Cultivating',
                  icon='ENCHANTED_BOOK', items=[], gain_text='+1 per level',
                  levels={'max': 10, 'now': {'enchant': 'cultivating', 'on': TOOLS_ANY}, 'gain': 1},
                  cost={'bits': 4000}, source='shop'))
    S.append(step('rabbit_pet', 'Rabbit pet (Epic+ level 100)', 'pet', 'Early', 30,
                  'Craft a Common one (Raw Rabbit III), upgrade at Kat.', 'Rabbit_Pet', icon='PET_RABBIT',
                  items=['PET_RABBIT'], gain_text='+0.3 per level (Epic+), +25 at Rare',
                  have={'pet': 'RABBIT', 'rarity': 'EPIC', 'min': 100}, source='craft',
                  req=[{'coll': 'RABBIT', 'min': 3}]))
    S.append(step('agarimoo', 'Agarimoo Artifact', 'accessory', 'Early', 1, 'See the wiki (Agarimoo).',
                  'Agarimoo_Artifact', items=['AGARIMOO_ARTIFACT'], have=own('AGARIMOO_ARTIFACT'), source='other'))
    S.append(step('booster_cookie', 'Booster Cookie', 'consumable', 'Mid', 25,
                  'On Ironman: from the Community Shop with gems, or as a reward; see the wiki.', 'Booster_Cookie',
                  items=['BOOSTER_COOKIE'], have={'path': 'member.profile.cookie_buff_active'}, source='other',
                  note='Booster Cookie status isn\'t in the profile API; tick it if active.'))
    S.append(step('blessed_reforge', 'Blessed reforge on your tool', 'reforge', 'Mid', 5,
                  'Blessed Fruit from the Smithmonger (16 Trade Tokens), needs Mining 25 to apply.', 'Blessed_Fruit',
                  items=['BLESSED_FRUIT'], gain_text='+4 on Epic, +5 Legendary (also +13/+16 Farming Fortune)',
                  have={'reforge': 'blessed', 'on': ALL_TOOLS}, source='npc',
                  note='Earthy gives more Farming Fortune; Blessed is the wisdom pick.'))
    S.append(step('sunny_reforge', 'Sunny reforge on armor', 'reforge', 'Mid', 24,
                  'Sunstone (see the wiki), apply at the Reforge Anvil.', 'Sunstone', items=['SUNSTONE'],
                  gain_text='+5 per Legendary piece, +6 Mythic',
                  have={'reforge': 'sunny', 'on': FARM_ARMOR_ALL}, source='other',
                  note='Replaces Mossy (Farming Fortune). Only for a separate XP set.'))
    S.append(shard_step('shard_garden_wisdom', 'Garden Wisdom', 'ATTRIBUTE_SHARD_GARDEN_WISDOM;1',
                        'garden_wisdom', 'EPIC', 5, 'Mid', SHARD_IRONMAN + ' Dragonfly shards.'))
    S.append(step('sowledge_chip', 'Sowledge Chip (level 20)', 'upgrade', 'Late', 30,
                  'SkyMart for 200 Brass (Copper); 21 for Legendary. Level with Sowdust.', 'Sowledge_Chip',
                  items=['SOWLEDGE_GARDEN_CHIP'], gain_text='+1 / +1.25 / +1.5 per level by rarity',
                  have=manual('Sowledge Chip at level 20'), cost={'copper': 4200}, source='shop'))
    S.append(step('atmospheric_filter', 'Atmospheric Filter', 'accessory', 'Late', 20,
                  'Drops from Mites (Pests, 0.5%).', 'Atmospheric_Filter', items=['ATMOSPHERIC_FILTER'],
                  gain_text='+20 in Summer', have=own('ATMOSPHERIC_FILTER'), source='drop'))
    S.append(step('celestial_jar', 'Celestial Mason Jar', 'consumable', 'Late', 3, 'Mixin with a God Potion.',
                  'Celestial_Mason_Jar', items=['CELESTIAL_MASON_JAR'], gain_text='+3 Global Wisdom',
                  have=manual('Celestial Mason Jar active'), source='other'))
    S.append(step('lunar_equipment', 'Lunar reforge on belt and gloves', 'reforge', 'Late', 8,
                  'Moonstone, apply at the Reforge Anvil. Best on Pelt Belt / Gillsplash gear.', 'Moonstone',
                  items=['MOONSTONE', 'PELT_BELT'], gain_text='+4 each on Legendary pieces',
                  have={'reforge': 'lunar', 'on': ['PELT_BELT', 'GILLSPLASH_BELT', 'DOJO_BLACK_BELT', 'GILLSPLASH_GLOVES']},
                  source='other', note='Replaces Rooted on those pieces.'))
    S.append(step('zorros_cape', "Zorro's Cape (contests)", 'equipment', 'Late', 10,
                  'Chocolate Shop for 20b Chocolate.', "Zorro%27s_Cape", items=['ZORROS_CAPE'],
                  gain_text='+1, doubled in contests; +10 with Lunar + recombobulator', have=own('ZORROS_CAPE'), source='shop'))
    S.append(step('rift_necklace', 'Rift Necklace (7+ Timecharms, Lunar, Quantum V)', 'equipment', 'Late', 7,
                  'Secure 7 Rift Timecharms; Quantum V works on weekends with Farming Wisdom picked.', 'Rift_Necklace',
                  items=['RIFT_NECKLACE_OUTSIDE'], have=own('RIFT_NECKLACE_OUTSIDE'), source='quest'))
    S.append(shard_step('shard_echo_wisdom', 'Echo of Wisdom', 'ATTRIBUTE_SHARD_ECHO_OF_WISDOM;1',
                        'echo_of_wisdom', 'LEGENDARY', 1, 'End', SHARD_IRONMAN + ' Wyvern shards.',
                        gain_text='+20% to Garden Wisdom'))
    S.append(shard_step('shard_echo_echoes', 'Echo of Echoes', 'ATTRIBUTE_SHARD_ECHO_OF_ECHOES;1',
                        'echo_of_echoes', 'LEGENDARY', 0.5, 'End', SHARD_IRONMAN + ' Tiamat shards.',
                        gain_text='+50% to Echo of Wisdom'))
    S.append(step('abicase', 'Blue™ but Yellow Abicase', 'accessory', 'End', 1.5, 'Abiphone case; see the wiki.',
                  'Blue%E2%84%A2_but_Yellow_Abicase', items=['ABICASE_BLUE_YELLOW'], have=own('ABICASE_BLUE_YELLOW'),
                  source='other'))
    S.append(step('fruit_bowl', 'Fruit Bowl (complete)', 'item', 'End', 1,
                  'Garden visitor reward (0.2%); collect every fruit profile name.', 'Fruit_Bowl', items=['FRUIT_BOWL'],
                  have=manual('Fruit Bowl completed'), source='other'))
    S.append(step('magic_8_ball', 'Magic 8 Ball ("It is certain.")', 'accessory', 'End', 1, 'See the wiki.', 'Magic_8_Ball',
                  items=['MAGIC_8_BALL'], have=own('MAGIC_8_BALL'), source='other'))
    S.append(step('moldy_bread', 'Very Moldy Bread x5 (+ active)', 'consumable', 'End', 35,
                  'Not Very Moldy Bread evolves into Very Moldy Bread at +30; eat 5 for +1 each permanently.', 'Very_Moldy_Bread',
                  items=['VERY_MOLDY_BREAD'], gain_text='+5 forever, +30 for 60 min', have=manual('Ate 5 Very Moldy Bread'),
                  source='other'))
    return S


# ---------------------------------------------------------------- Bonus Pest Chance

def bonus_pest_chance():
    """Bonus Pest Chance steps (more Pests at once on the Garden)."""
    S = []
    S.append(step('pesthunter_badge', 'Pesthunter Badge', 'accessory', 'Early', 20,
                  'Pesthunter Phillip for 25 Pests.', 'Pesthunter_Badge', items=['PESTHUNTER_BADGE'], slot='acc:pesthunter',
                  have=own('PESTHUNTER_BADGE', 'PESTHUNTER_RING', 'PESTHUNTER_ARTIFACT', 'PESTHUNTER_RELIC'), source='npc'))
    S.append(step('pesthunter_equipment', "Pesthunter's Necklace, Belt, Gloves", 'equipment', 'Early', 15,
                  'Pesthunter Phillip: 40 / 40 / 100 Pests.', 'Pesthunter%27s_Necklace',
                  items=['PESTHUNTERS_NECKLACE', 'PESTHUNTERS_BELT', 'PESTHUNTERS_GLOVES'], gain_text='+5 each',
                  have=own('PESTHUNTERS_NECKLACE', 'PESTHUNTERS_BELT', 'PESTHUNTERS_GLOVES', min=3), source='npc',
                  note='Swap them in for pest hunting; the Blossom set is better for crops.'))
    S.append(step('tater_armor', 'Tater Armor', 'armor', 'Early', 40,
                  'Farming armor line (see Farming Fortune).', 'Tater_Armor', items=ARMOR('MELON'), slot='armor',
                  have=own(*[i for k in list(SETS)[3:] for i in ARMOR(SETS[k][0])], min=4), source='craft'))
    S.append(step('pesthunter_ring', 'Pesthunter Ring', 'accessory', 'Mid', 20, 'Phillip: Badge + 50 Pests.',
                  'Pesthunter_Badge', items=['PESTHUNTER_RING'], slot='acc:pesthunter',
                  have=own('PESTHUNTER_RING', 'PESTHUNTER_ARTIFACT', 'PESTHUNTER_RELIC'), source='npc'))
    S.append(step('cropie_armor', 'Cropie Armor', 'armor', 'Mid', 10, 'See Farming Fortune.', 'Cropie_Armor',
                  items=ARMOR('CROPIE'), slot='armor', have=own(*LATE_ARMOR, min=4), source='craft'))
    S.append(step('pest_vest', 'Pest Vest', 'equipment', 'Mid', 10, 'Talbot (Hunting) for 250 Pelts.', 'Pest_Vest',
                  items=['PEST_VEST'], have=own('PEST_VEST'), cost={'pelts': 250}, source='npc'))
    S.append(step('larva', 'Wriggling Larva x5', 'consumable', 'Mid', 10, 'Drops from Moths (Pests, 1%). Eat 5.',
                  'Wriggling_Larva', items=['WRIGGLING_LARVA'], gain_text='+2 each',
                  levels={'max': 5, 'now': {'path': 'member.garden_player_data.larva_consumed'}, 'gain': 2},
                  source='drop'))
    S.append(step('pesterminator', 'Pesterminator VI on all armor', 'enchant', 'Mid', 24,
                  'See Farming Fortune.', 'Pesterminator', icon='ENCHANTED_BOOK', items=['PESTHUNTING_GUIDE'],
                  gain_text='+1 per level per piece', have={'enchant': 'pesterminator', 'on': FARM_ARMOR_ALL, 'min': 6},
                  source='drop'))
    S.append(step('squash_armor', 'Squash Armor', 'armor', 'Mid', 10, 'See Farming Fortune.', 'Squash_Armor',
                  items=ARMOR('SQUASH'), slot='armor',
                  have=own(*[i for k in ('squash', 'fermento', 'helianthus') for i in ARMOR(SETS[k][0])], min=4), source='craft'))
    S.append(step('pesthunter_artifact', 'Pesthunter Artifact', 'accessory', 'Mid', 20, 'Phillip: Ring + 100 Pests.',
                  'Pesthunter_Badge', items=['PESTHUNTER_ARTIFACT'], slot='acc:pesthunter',
                  have=own('PESTHUNTER_ARTIFACT', 'PESTHUNTER_RELIC'), source='npc'))
    S.append(step('mosquito_pet', 'Mosquito pet (level 100)', 'pet', 'Late', 50,
                  'Craft a Common one (Spider Slayer VII), upgrade at Kat.', 'Mosquito_Pet', icon='PET_MOSQUITO',
                  items=['PET_MOSQUITO'], gain_text='+0.5 per level', have={'pet': 'MOSQUITO', 'rarity': 'EPIC', 'min': 100}, source='craft'))
    S.append(step('brown_bandana', 'Brown Bandana (pet item)', 'item', 'Late', 45,
                  'Talbot for 200 Pelts.', 'Brown_Bandana', items=['BROWN_BANDANA'],
                  gain_text='+0.2 per Pest bestiary tier (+45 maxed)', have=own('BROWN_BANDANA'),
                  cost={'pelts': 200}, source='npc'))
    S.append(step('fermento_armor', 'Fermento Armor', 'armor', 'Late', 10, 'See Farming Fortune.', 'Fermento_Armor',
                  items=ARMOR('FERMENTO'), slot='armor',
                  have=own(*[i for k in ('fermento', 'helianthus') for i in ARMOR(SETS[k][0])], min=4), source='craft'))
    S.append(step('pesthunter_relic', 'Pesthunter Relic', 'accessory', 'Late', 20, 'Phillip: Artifact + 200 Pests.',
                  'Pesthunter_Badge', items=['PESTHUNTER_RELIC'], slot='acc:pesthunter', have=own('PESTHUNTER_RELIC'),
                  source='npc'))
    S.append(step('helianthus_armor', 'Helianthus Armor', 'armor', 'Late', 10, 'See Farming Fortune.', 'Helianthus_Armor',
                  items=ARMOR('HELIANTHUS'), slot='armor', have=own(*ARMOR('HELIANTHUS'), min=4), source='craft'))
    S.append(step('vermin_chip', 'Vermin Vaporizer Chip (level 20)', 'upgrade', 'Late', 100,
                  'Drops from Dragonflies (Pests, 2%). Level with Sowdust.', 'Vermin_Vaporizer_Chip',
                  items=['VERMIN_VAPORIZER_GARDEN_CHIP'], gain_text='+5 per level', have=manual('Vermin Vaporizer Chip at level 20'),
                  source='drop'))
    S.append(shard_step('shard_bpc', 'Bonus Pest Chance', 'ATTRIBUTE_SHARD_BONUS_PEST_CHANCE;1', 'bonus_pest_chance',
                        'UNCOMMON', 10, 'End', SHARD_IRONMAN + ' Keeled Slug shards.'))
    S.append(step('mantid_reforge', 'Mantid reforge on armor', 'reforge', 'End', 10,
                  'Mantid Claw drops from Praying Mantis (2%).', 'Mantid_Claw', items=['MANTID_CLAW'],
                  gain_text='+2.5 per Mythic piece (+0.25 per Pest killed for 10 min, up to +5)',
                  have={'reforge': 'mantid', 'on': FARM_ARMOR_ALL}, source='drop', note='Replaces Mossy, so only for a pest set.'))
    S.append(step('squeaky_reforge', 'Squeaky reforge on pest equipment', 'reforge', 'End', 6.5,
                  'Squeaky Toy drops from Field Mice (5%).', 'Squeaky_Toy', items=['SQUEAKY_TOY'],
                  gain_text='+1.5 each on 3 Pesthunter pieces, +2 on a Legendary Pest Vest',
                  have={'reforge': 'squeaky', 'on': ['PESTHUNTERS_NECKLACE', 'PESTHUNTERS_BELT', 'PESTHUNTERS_GLOVES', 'PEST_VEST']},
                  source='drop'))
    S.append(step('sprayonator', 'Sprayonator spray', 'consumable', 'End', 75,
                  'Sprayonator from SkyMart / Phillip; Juicy and Salty sprays are stronger.', 'Sprayonator',
                  items=['SPRAYONATOR'], gain_text='+25 / +50 / +75 in the sprayed plot', have=own('SPRAYONATOR'),
                  source='shop'))
    S.append(step('stinky_cheese', 'Douce Pluie de Stinky Cheese potion', 'consumable', 'End', 20,
                  'Brew it yourself.', 'Douce_Pluie_de_Stinky_Cheese_Potion', icon='POTION', items=[],
                  gain_text='+20 while active', have=manual('Stinky Cheese potion active'), source='craft'))
    return S


def build():
    """The whole farming.json: three stats, Farming Fortune with one variant per crop plus Pests."""
    variants = [{'id': c[0], 'name': c[1], 'icon': c[2]} for c in CROPS]
    variants.append({'id': 'pests', 'name': 'Pests', 'icon': 'PEST_TRAP'})
    data = {
        'v': 1,
        'skill': 'farming',
        'name': 'Farming',
        'icon': 'DIAMOND_HOE',
        'updated': '2026-12-12',
        'sources': [
            ['Wiki: Farming Fortune', W + 'Farming_Fortune'],
            ['Wiki: Farming Wisdom', W + 'Farming_Wisdom'],
            ['Wiki: Bonus Pest Chance', W + 'Bonus_Pest_Chance'],
            ['Wiki: Farming Tools', W + 'Specialized_Farming_Tool'],
            ['Wiki: Anita', W + 'Anita'],
        ],
        'stats': [
            {'id': 'farming_fortune', 'name': 'Farming Fortune', 'aliases': ['ff', 'crop_fortune', 'farming'],
             'symbol': '☘', 'colour': '6',
             'about': 'Each 100 is one extra drop per crop or Pest broken. Crop Fortune adds for one crop only.',
             'variants': variants, 'steps': farming_fortune()},
            {'id': 'farming_wisdom', 'name': 'Farming Wisdom', 'aliases': ['fwis', 'farming_xp'],
             'symbol': '☯', 'colour': '3', 'about': 'Each 1 is +1% Farming XP.', 'steps': farming_wisdom()},
            {'id': 'bonus_pest_chance', 'name': 'Bonus Pest Chance', 'aliases': ['bpc', 'pest_chance'],
             'symbol': 'ൠ', 'colour': '2',
             'about': 'Each 100 spawns one more Pest at once, and lets one more Pest sit before your fortune drops.',
             'steps': bonus_pest_chance()},
        ],
    }
    # Tidy up: step ids must be unique per stat, and empty only / cost keys are left out of the file.
    for st in data['stats']:
        ids = [s['id'] for s in st['steps']]
        assert len(ids) == len(set(ids)), [i for i in ids if ids.count(i) > 1]
        for s in st['steps']:
            if s.get('only') is None:
                s.pop('only', None)
            if 'cost' in s and not s['cost']:
                del s['cost']
    return data


if __name__ == '__main__':
    out = os.path.join(ROOT, 'data', 'max', 'farming.json')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    d = build()
    with open(out, 'w', encoding='utf-8') as f:  # utf-8: the stat symbols (☘ ☯) aren't in Windows' default codepage
        json.dump(d, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print(out, sum(len(s['steps']) for s in d['stats']), 'steps', os.path.getsize(out) // 1024, 'KB')
