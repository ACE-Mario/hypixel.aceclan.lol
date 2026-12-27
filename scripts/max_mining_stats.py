# Step lists for data/max/mining.json. Run through scripts/max_mining.py (which defines the helpers).
# Order = the advice: cheapest/earliest first. Phases follow HotM: Early = before HotM 4, Mid = HotM 4-6,
# Late = HotM 7-9, End = HotM 10, perfect gems, attributes and other last few points.
# Gains are from the wiki at full strength (max level, max rarity); gain_text says when it depends.
#
# How to read it: each block starts with stat(...) (id, name, search aliases, lore symbol, colour code, one-line
# "about"), and every step(...) / ladder(...) / hotm_perk(...) after it belongs to that stat until the next stat().
# The helpers (step, has, hotm, coll, ench, attr, pet, manual, shard...) are defined in max_mining.py, which exec()s
# this file, so names like STEPS, TOOLS, DRILLS, YOG and MINING_EQUIP come from there too. Never edit
# data/max/mining.json by hand: change it here and re-run max_mining.py, or the next run undoes the edit.
# Aliases must be unique over every data/max file (check_max.py says when one clashes, e.g. "fortune" is taken).
# flake8: noqa

def ladder(slot, rows, stat_word):
    """A line of upgrades for one slot where each replaces the one before (pickaxe -> drill -> better drill).
    rows: (id, item id, phase, total stat of that tier, req list, extra kwargs). Each step's gain is its total minus
    the tier before it, so adding up a whole ladder gives the best tier's total, never the sum of every tier.
    kwargs may hold 'name' (else the item's name), 'kind', 'set' (an armour set prefix: the step is all 4 pieces)
    and anything step() takes."""
    prev = 0
    for sid, item, phase, total, req, kw in rows:
        name = kw.pop('name', None) or nm(item)
        g = round(total - prev, 2)
        kw.setdefault('gain_text', f'{total:g} {stat_word} in total')
        items = armor_set(kw.pop('set')) if 'set' in kw else [item]
        step(sid, name, kw.pop('kind', 'item'), phase, items, g, slot=slot, req=req,
             have=kw.pop('have', has(*items, n=len(items))), **kw)
        prev = total

# Notes and Ironman lines used by many steps.
FIESTA = 'Only during a Mining Fiesta (Mayor Cole perk).'
MINESHAFT = 'Only in Glacite Mineshafts.'
CORPSE = 'Frozen Corpse loot in Glacite Mineshafts'
SNAIL_IRON = 'Craft a Snail pet (Red Sand III: 8 Enchanted Red Sand + Super Enchanted Egg), then upgrade it at Kat (Legendary: 64 Burning Eye, 128 Enchanted Red Sand, 250k coins).'

# =====================================================================================
stat('mining_speed', 'Mining Speed', ['ms', 'mspeed'], '⸕', '6',
     'How fast you break blocks: block strength x 30 / Mining Speed ticks, never under 4 ticks unless you insta-break.')

ladder('tool', [
    ('rookie', 'ROOKIE_PICKAXE', 'Early', 150, [coll('COPPER_INGOT', 2)], {}),
    ('fractured', 'FRACTURED_MITHRIL_PICKAXE', 'Early', 225, [], {'ironman': 'Buy it from the Dwarven Mines blacksmith NPC for 10,000 coins.'}),
    ('bandaged', 'BANDAGED_MITHRIL_PICKAXE', 'Early', 250, [hotm(2)], {}),
    ('mithril_pick', 'MITHRIL_PICKAXE', 'Early', 300, [hotm(2)], {}),
    ('refined_pick', 'REFINED_MITHRIL_PICKAXE', 'Early', 350, [hotm(3)], {}),
    ('mithril_drill_1', 'MITHRIL_DRILL_1', 'Early', 450, [hotm(3)], {}),
    ('mithril_drill_2', 'MITHRIL_DRILL_2', 'Mid', 600, [hotm(4)], {}),
    ('titanium_drill_1', 'TITANIUM_DRILL_1', 'Mid', 700, [hotm(5)], {}),
    ('titanium_drill_2', 'TITANIUM_DRILL_2', 'Mid', 900, [hotm(5)], {}),
    ('titanium_drill_3', 'TITANIUM_DRILL_3', 'Mid', 1200, [hotm(5)], {}),
    ('titanium_drill_4', 'TITANIUM_DRILL_4', 'Mid', 1600, [hotm(6)], {}),
    ('divan_drill', 'DIVAN_DRILL', 'Late', 1800, [hotm(7)], {'note': "Divan Alloy comes from Mines of Divan treasure chests; the forge also takes 50M coins."}),
], 'Mining Speed')

step('efficiency', 'Efficiency I-X', 'enchant', 'Early', ['ENCHANTED_BOOK', 'SIL_EX'], 210,
     levels={'max': 10, 'now': ench('efficiency', TOOLS), 'gain': [30, 20, 20, 20, 20, 20, 20, 20, 20, 20]},
     source='craft', auto_from='SIL_EX',
     ironman='Efficiency I-V from the Enchanting Table. VI-X: apply one Silex per level at an Anvil (craft Silex from 9 Concentrated Stone, needs Hard Stone VII).',
     page='Efficiency Enchantment', icon='ENCHANTED_BOOK')

hotm_perk('hotm_mining_speed', 'mining_speed', 'Early')
hotm_once('speed_boost', 'mining_speed_boost', 'Early', 0, 'Mining Speed Boost (pickaxe ability)',
          gain_text='+200% for 10s (+250% for 15s with Core of the Mountain II)',
          note='A multiplier on everything above while it is active. The Blue Cheese Goblin Omelette makes it +300% for 20s.')

ladder('haste', [
    ('haste_ring', 'HASTE_RING', 'Early', 110, [coll('COBBLESTONE', 6)], {'gain_text': '+10, plus Haste II (+100) on mining islands'}),
    ('haste_artifact', 'HASTE_ARTIFACT', 'Early', 175, [coll('COBBLESTONE', 8)], {'gain_text': '+25, plus Haste III (+150) on mining islands'}),
], 'Mining Speed')

ladder('titanium_acc', [
    ('titanium_talisman', 'TITANIUM_TALISMAN', 'Early', 15, [hotm(2)], {}),
    ('titanium_ring', 'TITANIUM_RING', 'Early', 30, [hotm(3)], {}),
    ('titanium_artifact', 'TITANIUM_ARTIFACT', 'Mid', 45, [hotm(4)], {}),
    ('titanium_relic', 'TITANIUM_RELIC', 'Mid', 60, [hotm(5)], {}),
], 'Mining Speed')

step('mithril_equipment', 'Mithril Equipment (4 pieces)', 'equipment', 'Early',
     ['MITHRIL_NECKLACE', 'MITHRIL_CLOAK', 'MITHRIL_BELT', 'MITHRIL_GAUNTLET'], 80, slot='equip',
     req=[hotm(2)], have=has('MITHRIL_NECKLACE', 'MITHRIL_CLOAK', 'MITHRIL_BELT', 'MITHRIL_GAUNTLET', n=4),
     gain_text='+80, +30 more in the Dwarven Mines (Dwarf Wannabe)', page='Mithril Equipment')
step('titanium_equipment', 'Titanium Equipment (4 pieces)', 'equipment', 'Early',
     ['TITANIUM_NECKLACE', 'TITANIUM_CLOAK', 'TITANIUM_BELT', 'TITANIUM_GAUNTLET'], 40, slot='equip',
     req=[hotm(3)], have=has('TITANIUM_NECKLACE', 'TITANIUM_CLOAK', 'TITANIUM_BELT', 'TITANIUM_GAUNTLET', n=4),
     gain_text='120 in total, +50 more in the Dwarven Mines (True Dwarf)', page='Titanium Equipment')

ladder('engine', [
    ('engine_mithril', 'MITHRIL_DRILL_ENGINE', 'Early', 75, [hotm(3)], {'kind': 'upgrade'}),
    ('engine_titanium', 'TITANIUM_DRILL_ENGINE', 'Mid', 150, [hotm(5)], {'kind': 'upgrade'}),
    ('engine_ruby', 'RUBY_POLISHED_DRILL_ENGINE', 'Late', 250, [hotm(7)], {'kind': 'upgrade'}),
    ('engine_sapphire', 'SAPPHIRE_POLISHED_DRILL_ENGINE', 'Late', 400, [hotm(8)], {'kind': 'upgrade'}),
    ('engine_amber', 'AMBER_POLISHED_DRILL_ENGINE', 'Late', 600, [hotm(9)], {'kind': 'upgrade'}),
], 'Mining Speed')
# The 5 engine steps above: a drill engine isn't an item you own but a part fitted on the drill (an attribute).
for s_ in STEPS[-5:]:
    s_['have'] = attr('drill_part_engine', eq=s_['items'][0].lower(), on=DRILLS)

essence_perk('eager_miner', 'eager_miner', 'Gold', 'Eager Miner (Gold Essence Shop)', 'Mid', 10, 10,
             gain_text='+100 on mining islands')

ladder('armor', [
    ('heat_armor', 'HEAT_CHESTPLATE', 'Early', 60, [coll('HARD_STONE', 2)], {'name': 'Heat Armor', 'kind': 'armor', 'set': 'HEAT'}),
    ('flamebreaker_armor', 'FLAME_BREAKER_CHESTPLATE', 'Mid', 100, [coll('HARD_STONE', 5)], {'name': 'Flamebreaker Armor', 'kind': 'armor', 'set': 'FLAME_BREAKER'}),
    ('yog_armor', 'ARMOR_OF_YOG_CHESTPLATE', 'Mid', 600, [coll('HARD_STONE', 5)],
     {'name': 'Yog Armor', 'kind': 'armor', 'set': 'ARMOR_OF_YOG', 'gain_text': '+100, up to +500 more from Absorb after 2,500 Yogs killed',
      'note': 'Yoggies drop from Yogs in the Magma Fields. Armor of Divan is better for fortune; Yog wins for raw speed.'}),
], 'Mining Speed')

step('mole_pet', 'Mole Pet (Legendary, level 100)', 'pet', 'Mid', ['PET_MOLE'], 150, slot='pet', req=[hotm(4)],
     have=pet('MOLE', 'LEGENDARY'), auto_from='MOLE;4',
     ironman='Forge it from a Claw Fossil (HotM 4) plus 300,000 coins, then level it by mining.')
step('mole_hephaestus', 'Hephaestus Relic on the Mole', 'upgrade', 'End', ['HEPHAESTUS_RELIC'], 75,
     have=manual('Mole Pet holds a Hephaestus Relic'), gain_text='+50% pet stats = +75',
     ironman='Craft it from 3 Minos Relics (Diana / Mythological Ritual drops) and a Hephaestus Anvil.')

step('dwarven_handwarmers', 'Dwarven Handwarmers', 'equipment', 'Late', ['DWARVEN_HANDWARMERS'], 15, req=[hotm(8)],
     have=has('DWARVEN_HANDWARMERS'), gain_text='45, replaces the 30 of a Titanium/Amethyst Gauntlet')
hotm_perk('speedy_mineman', 'speedy_mineman', 'Late')

step('amber_gems_drill', 'Perfect Amber in the drill (2 Amber slots)', 'upgrade', 'Late', ['PERFECT_AMBER_GEM'], 240,
     have=manual('Two Perfect Amber Gemstones in your drill'), cost={'items': {'PERFECT_AMBER_GEM': 2}},
     gain_text='+240 on a recombobulated Divan\'s Drill (Fine/Flawless give less)', source='craft',
     ironman='Mine Amber in the Crystal Hollows (Goblin Holdout/Jungle) and compact: 80 Flawless = 1 Perfect. Unlock the slots at the drill.',
     page='Gemstone')
step('recomb_drill', 'Recombobulate the drill', 'upgrade', 'Late', ['RECOMBOBULATOR_3000'], 0,
     have=attr('rarity_upgrades', on=DRILLS), gain_text='Raises every gemstone and reforge stat on the drill one rarity',
     ironman='Recombobulator 3000 from Catacombs chests (F1+), or the Dark Auction.')
step('ambered', 'Ambered reforge (Amber Material)', 'reforge', 'Late', ['AMBER_MATERIAL'], 200,
     req=[hotm(6), skill('MINING', 30)], have={'reforge': 'ambered', 'on': DRILLS},
     gain_text='+200 on a Divine drill, less at lower rarity')
step('powder_coating_drill', "Divan's Powder Coating on the drill", 'upgrade', 'Late', ['DIVAN_POWDER_COATING'], 500,
     req=[hotm(4)], have=attr('divan_powder_coating', on=DRILLS))
step('polarvoid', 'Polarvoid Books (5 on the drill)', 'upgrade', 'Late', ['POLARVOID_BOOK'], 50,
     levels={'max': 5, 'now': attr('polarvoid', on=DRILLS), 'gain': 10})
step('pendant_of_divan', 'Pendant of Divan', 'equipment', 'End', ['DIVAN_PENDANT'], 70, req=[hotm(10)],
     have=has('DIVAN_PENDANT'), gain_text='100, replaces the 30 of a Titanium/Amber Necklace')
step('pendant_amber', 'Perfect Amber in the Pendant of Divan', 'upgrade', 'End', ['PERFECT_AMBER_GEM'], 100,
     have=manual('Perfect Amber Gemstone in the Pendant of Divan'), cost={'items': {'PERFECT_AMBER_GEM': 1}},
     gain_text='+100 on a recombobulated pendant', source='craft',
     ironman='Mine and compact your own Amber (80 Flawless = 1 Perfect).', page='Pendant of Divan')
step('royal_equipment', 'Royal reforge on equipment (Dwarven Treasure)', 'reforge', 'End', ['DWARVEN_TREASURE'], 60,
     req=[skill('MINING', 14)], have={'reforge': 'royal', 'on': MINING_EQUIP},
     gain_text='+18 on the pendant, +14 each on 3 more pieces (Legendary)', source='event',
     ironman='20% chance from each Dwarven Mines event you take part in.')
step('yog_amber', 'Perfect Amber in Yog Armor (8)', 'upgrade', 'End', ['PERFECT_AMBER_GEM'], 640,
     have=manual('Perfect Amber in both Amber/Universal slots of all 4 Yog pieces'), cost={'items': {'PERFECT_AMBER_GEM': 8}},
     source='craft', ironman='Mine and compact your own Amber.', page='Yog Armor', gain_text='+640 on recombobulated Yog Armor')
step('yog_jaded', 'Jaded reforge on Yog Armor (Jaderald)', 'reforge', 'End', ['JADERALD'], 180,
     req=[skill('MINING', 30)], have={'reforge': 'jaded', 'on': YOG}, source='drop',
     ironman='0.47% roll from the Crystal Nucleus Treasure Stash (place all five crystals).', gain_text='+45 per piece (Mythic)')
step('relic_of_power', 'Relic of Power with a Perfect Amber', 'accessory', 'End', ['POWER_RELIC'], 50, req=[hotm(10)],
     have=has('POWER_RELIC'), gain_text='+50 from its Amber slot (accessory gems count half)')
step('rotten_pickaxe', 'Rotten Pickaxe attribute (Miner Zombie Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_ROTTEN_PICKAXE;1'], 30,
     have=shard('ROTTEN_PICKAXE', 'Rotten Pickaxe attribute at level 10'), source='drop',
     ironman='Catch Miner Zombie shards (Hunting) and level the attribute to X.', page='Miner Zombie Shard')
step('speed_relic', 'Speed Relic', 'accessory', 'End', ['SPEED_RELIC'], 1, have=has('SPEED_RELIC'))
step('flowstate', 'Flowstate III', 'enchant', 'End', ['ENCHANTED_BOOK'], 600,
     levels={'max': 3, 'now': ench('ultimate_flowstate', TOOLS), 'gain': 200}, source='event',
     ironman='Flowstate I books drop from Mining Events; combine to III at an Anvil.',
     gain_text='+600 after 200 blocks in a row (lost after 10s idle)', page='Flowstate Enchantment', icon='ENCHANTED_BOOK')
step('quartz_speed', 'Quartz Speed attribute (Quartzfang Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_QUARTZ_SPEED;1'], 100,
     have=shard('QUARTZ_SPEED', 'Quartz Speed attribute at level 10'), source='drop',
     ironman='Catch Quartzfang shards and level the attribute.', gain_text='+100 during mining-island weather', page='Quartzfang Shard')
hotm_once('sky_mall', 'sky_mall', 'Mid', 100, 'Sky Mall (HotM)', gain_text='+100 on days it rolls the Mining Speed buff')
hotm_perk('eager_adventurer', 'eager_adventurer', 'Late', note=MINESHAFT)
hotm_once('mineshaft_mayhem', 'mineshaft_mayhem', 'Late', 200, 'Mineshaft Mayhem (HotM)', gain_text='+200 when it rolls speed, in Mineshafts')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 60, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS),
     gain_text='+1 level on Mining Speed and Speedy Mineman (+60), and +300% / 20s Mining Speed Boost')
step('haste_potion', 'Haste IV potion', 'consumable', 'End', ['POTION'], 50, have=manual('Drinking Haste IV potions'),
     source='craft', ironman='Brew Haste potions with Coal (Haste IV needs Enchanted Coal).', gain_text='+50 over the Haste Artifact\'s Haste III', page='Haste Potion')
step('will_o_wisp', "Will-o'-wisp", 'consumable', 'End', ['WILL_O_WISP'], 100, req=[hotm(10)],
     have=has('WILL_O_WISP'), gain_text='+100 for 5 minutes while deployed (Glacite Lantern +80 before it)')
step('amber_scroll', 'Amber Power Scroll', 'upgrade', 'End', ['AMBER_POWER_SCROLL'], 30, have=attr('power_ability_scroll', eq='AMBER_POWER_SCROLL'),
     gain_text='+30 for 5s after a right-click ability')

# =====================================================================================
stat('mining_fortune', 'Mining Fortune', ['mnf'], '☘', '6',
     'Extra drops from ores, blocks and gemstones: every 100 is +1 drop, the rest is the chance of one more.')

step('mining_skill', 'Mining skill to 60', 'level', 'Early', [], 240,
     levels={'max': 60, 'now': {'skill': 'MINING'}, 'gain': 4}, source='level',
     ironman='Mine. Commissions, Glacite Mineshafts and Mining XP Boost potions speed it up.', page='Mining', icon='DIAMOND_PICKAXE')
step('fortune_ench', 'Fortune I-IV', 'enchant', 'Early', ['ENCHANTED_BOOK'], 45,
     levels={'max': 4, 'now': ench('fortune', TOOLS), 'gain': [10, 10, 10, 15]}, source='other',
     ironman='Fortune I-III from the Enchanting Table; Fortune IV is a 3.7% Crystal Nucleus bundle drop.',
     page='Fortune Enchantment', icon='ENCHANTED_BOOK')
ladder('tool', [
    ('fractured', 'FRACTURED_MITHRIL_PICKAXE', 'Early', 2, [], {'ironman': 'Buy it from the Dwarven Mines blacksmith NPC for 10,000 coins.'}),
    ('bandaged', 'BANDAGED_MITHRIL_PICKAXE', 'Early', 4, [hotm(2)], {}),
    ('mithril_pick', 'MITHRIL_PICKAXE', 'Early', 7, [hotm(2)], {}),
    ('refined_pick', 'REFINED_MITHRIL_PICKAXE', 'Early', 10, [hotm(3)], {}),
    ('mithril_drill_1', 'MITHRIL_DRILL_1', 'Early', 15, [hotm(3)], {}),
    ('mithril_drill_2', 'MITHRIL_DRILL_2', 'Mid', 20, [hotm(4)], {}),
    ('titanium_drill_1', 'TITANIUM_DRILL_1', 'Mid', 25, [hotm(5)], {}),
    ('titanium_drill_2', 'TITANIUM_DRILL_2', 'Mid', 40, [hotm(5)], {}),
    ('titanium_drill_3', 'TITANIUM_DRILL_3', 'Mid', 70, [hotm(5)], {}),
    ('titanium_drill_4', 'TITANIUM_DRILL_4', 'Mid', 120, [hotm(6)], {}),
    ('divan_drill', 'DIVAN_DRILL', 'Late', 150, [hotm(7)], {}),
], 'Mining Fortune')
hotm_perk('hotm_mining_fortune', 'mining_fortune', 'Early')
ladder('mineral_tal', [
    ('mineral_talisman', 'MINERAL_TALISMAN', 'Early', 3, [], {'kind': 'accessory'}),
    ('glossy_mineral_talisman', 'GLOSSY_MINERAL_TALISMAN', 'Mid', 6, [], {'kind': 'accessory'}),
], 'Mining Fortune')
step('mithril_equipment', 'Mithril Equipment (4 pieces)', 'equipment', 'Early',
     ['MITHRIL_NECKLACE', 'MITHRIL_CLOAK', 'MITHRIL_BELT', 'MITHRIL_GAUNTLET'], 20, slot='equip', req=[hotm(2)],
     have=has('MITHRIL_NECKLACE', 'MITHRIL_CLOAK', 'MITHRIL_BELT', 'MITHRIL_GAUNTLET', n=4),
     gain_text='+20, +5 each on Mithril/Titanium, +5 in the Dwarven Mines', page='Mithril Equipment')
step('titanium_equipment', 'Titanium Equipment (4 pieces)', 'equipment', 'Early',
     ['TITANIUM_NECKLACE', 'TITANIUM_CLOAK', 'TITANIUM_BELT', 'TITANIUM_GAUNTLET'], 20, slot='equip', req=[hotm(3)],
     have=has('TITANIUM_NECKLACE', 'TITANIUM_CLOAK', 'TITANIUM_BELT', 'TITANIUM_GAUNTLET', n=4),
     gain_text='40 in total, +40 more in the Dwarven Mines (True Dwarf)', page='Titanium Equipment')
step('mithril_golem', 'Mithril Golem Pet (level 100)', 'pet', 'Early', ['PET_MITHRIL_GOLEM'], 25, slot='pet',
     have=pet('MITHRIL_GOLEM', 'COMMON'), source='drop',
     ironman='Craft a Common Mithril Golem pet (Mithril III: 256 Mithril + Enchanted Egg), level it and upgrade it at Kat with Enchanted Mithril.')
ladder('engine', [
    ('engine_mithril', 'MITHRIL_DRILL_ENGINE', 'Early', 5, [hotm(3)], {'kind': 'upgrade'}),
    ('engine_titanium', 'TITANIUM_DRILL_ENGINE', 'Mid', 15, [hotm(5)], {'kind': 'upgrade'}),
    ('engine_ruby', 'RUBY_POLISHED_DRILL_ENGINE', 'Late', 30, [hotm(7)], {'kind': 'upgrade'}),
    ('engine_sapphire', 'SAPPHIRE_POLISHED_DRILL_ENGINE', 'Late', 50, [hotm(8)], {'kind': 'upgrade'}),
    ('engine_amber', 'AMBER_POLISHED_DRILL_ENGINE', 'Late', 100, [hotm(9)], {'kind': 'upgrade'}),
], 'Mining Fortune')
# The 5 engine steps above: a drill engine isn't an item you own but a part fitted on the drill (an attribute).
for s_ in STEPS[-5:]:
    s_['have'] = attr('drill_part_engine', eq=s_['items'][0].lower(), on=DRILLS)
step('starfall_seasoning', 'Starfall Seasoning (drill part)', 'upgrade', 'Early', ['STARFALL_SEASONING'], 10, slot='module',
     req=[hotm(2)], have=attr('drill_part_upgrade_module', eq='starfall_seasoning', on=DRILLS),
     gain_text='+10, +10 more near a Fallen Star (also +25 speed)')
step('sunny_side', 'Sunny Side Goblin Omelette', 'upgrade', 'Mid', ['GOBLIN_OMELETTE_SUNNY_SIDE'], 40, slot='module',
     req=[hotm(5)], have=attr('drill_part_upgrade_module', eq='goblin_omelette_sunny_side', on=DRILLS),
     gain_text='+50 (replaces Starfall Seasoning)',
     note='Pros keep a 2nd drill with a Blue Cheese Goblin Omelette for Maniac Miner, then swap back.')
ladder('armor', [
    ('heat_armor', 'HEAT_CHESTPLATE', 'Early', 40, [coll('HARD_STONE', 2)], {'name': 'Heat Armor', 'kind': 'armor', 'set': 'HEAT', 'gain_text': '+40 (on Hard Stone mining islands)'}),
    ('flamebreaker_armor', 'FLAME_BREAKER_CHESTPLATE', 'Mid', 60, [coll('HARD_STONE', 5)], {'name': 'Flamebreaker Armor', 'kind': 'armor', 'set': 'FLAME_BREAKER'}),
    ('yog_armor', 'ARMOR_OF_YOG_CHESTPLATE', 'Mid', 80, [coll('HARD_STONE', 5)], {'name': 'Yog Armor', 'kind': 'armor', 'set': 'ARMOR_OF_YOG'}),
    ('divan_armor', 'DIVAN_CHESTPLATE', 'Late', 120, [hotm(6)], {'name': 'Armor of Divan', 'kind': 'armor', 'set': 'DIVAN',
     'note': 'Divan Fragments come from Mines of Divan treasure chests (Crystal Hollows).'}),
], 'Mining Fortune')
step('gemstone_equipment', 'Sapphire Cloak + Jade Belt', 'equipment', 'Mid', ['SAPPHIRE_CLOAK', 'JADE_BELT'], 0, req=[hotm(5)],
     have=has('SAPPHIRE_CLOAK', 'JADE_BELT', n=2), page='Gemstone Equipment',
     gain_text='Same 10 each as Titanium, but +30 on Sapphire / Jade, and room for Blazing')
step('dwarven_handwarmers', 'Dwarven Handwarmers', 'equipment', 'Late', ['DWARVEN_HANDWARMERS'], 20, req=[hotm(8)],
     have=has('DWARVEN_HANDWARMERS'), gain_text='30, replaces a 10-fortune gauntlet')
step('bal_pet', 'Bal Pet (Legendary, level 100)', 'pet', 'Mid', ['PET_BAL'], 75, slot='pet', have=pet('BAL', 'EPIC'),
     auto_from='BAL;4', gain_text='100 Mining Fortune, plus Heat Resistance',
     ironman='Bal pet drops from Bal (Magma Fields boss); take it to Legendary at Kat with 256 Yoggies + 500k coins.')
step('scatha_pet', 'Scatha Pet (Legendary, level 100)', 'pet', 'Late', ['PET_SCATHA'], 25, slot='pet', have=pet('SCATHA', 'LEGENDARY'),
     auto_from='SCATHA;4', gain_text='125 Mining Fortune (+125 Gemstone Fortune on drills)',
     ironman='Scatha pets drop from Scatha worms in the Crystal Hollows (Goblin Holdout heat); Legendary at Kat with 32 Gemstone Mixture + 500k.')
step('scatha_hephaestus', 'Hephaestus Relic on the Scatha', 'upgrade', 'End', ['HEPHAESTUS_RELIC'], 62.5,
     have=manual('Scatha Pet holds a Hephaestus Relic'), gain_text='+50% pet stats',
     ironman='Craft it from 3 Minos Relics (Diana) and a Hephaestus Anvil.')
step('glacite_coll', 'Glacite collection I, VI, VII, VIII', 'level', 'Late', ['GLACITE'], 4,
     levels={'max': 8, 'now': {'coll': 'GLACITE'}, 'gain': [1, 0, 0, 0, 0, 1, 1, 1]}, source='level',
     ironman='Mine Glacite in the Glacite Tunnels.', page='Glacite')
step('tungsten_coll', 'Tungsten collection I, V, VII, VIII, IX', 'level', 'Late', ['TUNGSTEN'], 5,
     levels={'max': 9, 'now': {'coll': 'TUNGSTEN'}, 'gain': [1, 0, 0, 0, 1, 0, 1, 1, 1]}, source='level',
     ironman='Mine Tungsten in the Glacite Tunnels / Mineshafts.', page='Tungsten')
step('umber_coll', 'Umber collection I, V, VII, VIII', 'level', 'Late', ['UMBER'], 4,
     levels={'max': 8, 'now': {'coll': 'UMBER'}, 'gain': [1, 0, 0, 0, 1, 0, 1, 1]}, source='level',
     ironman='Mine Umber in the Glacite Tunnels / Mineshafts.', page='Umber')
step('obsidian_coll', 'Obsidian collection V, VII, VIII, X', 'level', 'Late', ['OBSIDIAN'], 4,
     levels={'max': 10, 'now': {'coll': 'OBSIDIAN'}, 'gain': [0, 0, 0, 0, 1, 0, 1, 1, 0, 1]}, source='level',
     ironman='Mine Obsidian (minions, the End, Crimson Isle).', page='Obsidian')
hotm_perk('fortunate_mineman', 'fortunate_mineman', 'Late')
step('jade_gems_drill', 'Perfect Jade in the drill (2 Jade slots)', 'upgrade', 'Late', ['PERFECT_JADE_GEM'], 120,
     have=manual("Two Perfect Jade Gemstones in your Divan's Drill"), cost={'items': {'PERFECT_JADE_GEM': 2}},
     source='craft', ironman='Mine Jade in the Mithril Deposits (Crystal Hollows) and compact: 80 Flawless = 1 Perfect.',
     gain_text="+120 on a recombobulated Divan's Drill", page='Gemstone')
step('jade_mining_slot', 'Perfect Jade in the drill\'s Mining slot', 'upgrade', 'Late', ['PERFECT_JADE_GEM'], 60,
     have=manual("Perfect Jade in the Divan's Drill Mining slot"), cost={'items': {'PERFECT_JADE_GEM': 1}},
     source='craft', ironman='Mine and compact your own Jade.', note='The same slot can hold Amber (speed) or Topaz (Pristine).', page='Gemstone')
step('recomb_drill', 'Recombobulate the drill', 'upgrade', 'Late', ['RECOMBOBULATOR_3000'], 0,
     have=attr('rarity_upgrades', on=DRILLS), gain_text='Raises every gem and reforge stat on the drill one rarity',
     ironman='Recombobulator 3000 from Catacombs chests (F1+), or the Dark Auction.')
step('auspicious', 'Auspicious reforge (Dwarven Geode)', 'reforge', 'Mid', ['ROCK_GEMSTONE'], 25, slot='drill_reforge',
     req=[skill('MINING', 21), hotm(3)], have={'reforge': 'auspicious', 'on': DRILLS},
     gain_text='+25 on a Divine drill, plus +1% fortune')
step('glacial', 'Glacial reforge (Frigid Husk)', 'reforge', 'End', ['FRIGID_HUSK'], 0, slot='drill_reforge',
     req=[skill('MINING', 30), hotm(7)], have={'reforge': 'glacial', 'on': DRILLS},
     gain_text='+25, plus +2 per Cold in Glacite Mineshafts (up to +198)')
step('divan_jade', 'Perfect Jade in Armor of Divan + Pendant (9)', 'upgrade', 'End', ['PERFECT_JADE_GEM'], 450,
     have=manual('Perfect Jade in both Jade slots of all 4 Divan pieces and the pendant'), cost={'items': {'PERFECT_JADE_GEM': 9}},
     source='craft', ironman='Mine and compact your own Jade.', gain_text='+450 on recombobulated armor/pendant', page='Armor of Divan')
step('divan_recomb', 'Recombobulate Armor of Divan', 'upgrade', 'End', ['RECOMBOBULATOR_3000'], 0,
     have=attr('rarity_upgrades', on=DIVAN_ARMOR, n=1), gain_text='Needed for the Mythic gem and reforge numbers',
     ironman='Recombobulator 3000 from Catacombs chests.')
step('divan_jaded', 'Jaded reforge on Armor of Divan (Jaderald)', 'reforge', 'End', ['JADERALD'], 120,
     req=[skill('MINING', 30)], have={'reforge': 'jaded', 'on': DIVAN_ARMOR}, source='drop',
     ironman='0.47% roll from the Crystal Nucleus Treasure Stash.', gain_text='+30 per piece (Mythic)')
step('divan_coatings', "Divan's Powder Coating on armor + pendant (5)", 'upgrade', 'End', ['DIVAN_POWDER_COATING'], 50,
     have=attr('divan_powder_coating', on=DIVAN_ARMOR + ['DIVAN_PENDANT']), gain_text='+10 per piece')
step('pendant_of_divan', 'Pendant of Divan', 'equipment', 'End', ['DIVAN_PENDANT'], 15, req=[hotm(10)], have=has('DIVAN_PENDANT'),
     gain_text='25, replaces a 10-fortune necklace')
step('blazing', 'Blazing reforge on equipment (Blazen Sphere)', 'reforge', 'End', ['BLAZEN_SPHERE'], 29,
     req=[skill('MINING', 27)], have={'reforge': 'blazing', 'on': MINING_EQUIP}, gain_text='+8 on the pendant, +7 each on 3 more')
step('relic_of_power', 'Relic of Power with Perfect gems (Jade)', 'accessory', 'End', ['POWER_RELIC'], 25, req=[hotm(10)],
     have=has('POWER_RELIC'), gain_text='+25 from its Jade slot')
step('polarvoid', 'Polarvoid Books', 'upgrade', 'End', ['POLARVOID_BOOK'], 5,
     levels={'max': 5, 'now': attr('polarvoid', on=DRILLS), 'gain': [5, 0, 0, 0, 0]}, gain_text='+5 from the first book')
step('fortunate_miner_attr', 'Fortunate Miner attribute (Flitter Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_FORTUNATE_MINER;1'], 25,
     have=shard('FORTUNATE_MINER', 'Fortunate Miner attribute at level 10'), source='drop',
     ironman='Catch Flitter shards (Hunting) and level the attribute to X.', page='Flitter Shard')
step('ultimate_dna', 'Ultimate DNA attribute (Galaxy Fish Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_ULTIMATE_DNA;1'], 10,
     have=shard('ULTIMATE_DNA', 'Ultimate DNA attribute at level 10'), source='drop',
     ironman='Catch Galaxy Fish shards and level the attribute.', page='Galaxy Fish Shard')
hotm_once('sky_mall', 'sky_mall', 'Mid', 50, 'Sky Mall (HotM)', gain_text='+50 on days it rolls the Mining Fortune buff')
hotm_once('maniac_miner', 'maniac_miner', 'Mid', 500, 'Maniac Miner (pickaxe ability)',
          gain_text='+5 per block for 25-35s, up to +500; also +1 Breaking Power')
hotm_perk('rags_to_riches', 'rags_to_riches', 'Late', note=MINESHAFT)
hotm_once('mineshaft_mayhem', 'mineshaft_mayhem', 'Late', 100, 'Mineshaft Mayhem (HotM)', gain_text='+100 when it rolls fortune, in Mineshafts')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette (instead of Sunny Side)', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 9,
     req=[hotm(5)], have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS),
     gain_text='+1 level on every HotM perk: +9 fortune, +10 Maniac Miner, and +5 Ore/Block, +4 Gemstone Fortune')
step('magic_8_ball', 'Magic 8 Ball', 'accessory', 'End', ['MAGIC_8_BALL'], 25, have=has('MAGIC_8_BALL'),
     gain_text='+25 while it says "Don\'t count on it"')
step('spelunker', 'Spelunker V potion', 'consumable', 'End', ['POTION'], 25, have=manual('Drinking Spelunker V potions'),
     source='craft', ironman='Brew Spelunker from Emerald (V needs Enchanted Emerald Blocks... see wiki).', page='Spelunker Potion')
step('filet', "Filet O' Fortune", 'consumable', 'End', ['FILET_O_FORTUNE'], 20, have=manual("Eat a Filet O' Fortune before mining"),
     gain_text='+20 for 60 minutes')
step('mason_jar', 'Celestial Mason Jar (mixin)', 'consumable', 'End', ['CELESTIAL_MASON_JAR'], 15, have=manual('Celestial Mason Jar mixin active'),
     gain_text='+15 while the God Potion/mixin lasts')
step('will_o_wisp', "Will-o'-wisp", 'consumable', 'End', ['WILL_O_WISP'], 25, req=[hotm(10)], have=has('WILL_O_WISP'),
     gain_text='+25 for 5 minutes (Glacite Lantern +20 before it)')
step('century_cake', 'Century Cake of Hype', 'consumable', 'End', ['POTION'], 5, have=manual('Century Cake of Hype buff active'),
     source='event', ironman='Century Cakes come from the Century Raffle (yearly event).', page='Century Cake')

# =====================================================================================
stat('ore_fortune', 'Ore Fortune', ['of', 'orefortune'], '☘', '6',
     'Extra drops from Ores only, on top of Mining Fortune. No effect on your Private Island.')
hotm_perk('old_school', 'old_school', 'Mid')
step('goblin_pet', 'Goblin Pet (Legendary, level 100)', 'pet', 'Late', ['PET_GOBLIN'], 100, req=[hotm(7)],
     have=pet('GOBLIN', 'LEGENDARY'), auto_from='GOBLIN;4', gain_text='+100 Ore Fortune (Grunt Work: speed on ores too)',
     ironman='Forge it from an Ugly Fossil and a Flawless Amber Gemstone (HotM 7), level it by mining.')
step('ore_oats', "Dwarven O's Ore Oats (eat 5)", 'consumable', 'Late', ['DWARVEN_OS_ORE_OATS'], 10,
     gain_text='+2 per one eaten, 5 max (permanent)',
     have=maybe('member.player_stats.mining.ore_oats', 'Ate 5 Ore Oats', 5),
     source='event', ironman='Chance to drop from Dwarven Mines events.', note='Permanent: +2 per bowl, 5 bowls max.')
step('gold_box', 'Gold Box attribute (Hideonsun Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_GOLD_BOX;1'], 50,
     have=shard('GOLD_BOX', 'Gold Box attribute at level 10'), source='drop', ironman='Catch Hideonsun shards and level the attribute.', page='Hideonsun Shard')
step('royal_riches', 'Royal Riches attribute (Nilbog Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_ROYAL_RICHES;1'], 25,
     have=shard('ROYAL_RICHES', 'Royal Riches attribute at level 10'), source='drop', ironman='Catch Nilbog shards and level the attribute.',
     gain_text='+25 in the Mines of Divan', page='Nilbog Shard')
step('greedy_goblin', 'Greedy Goblin attribute (Gimmiegold Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_GREEDY_GOBLIN;1'], 10,
     have=shard('GREEDY_GOBLIN', 'Greedy Goblin attribute at level 10'), source='drop', ironman='Catch Gimmiegold shards and level the attribute.',
     gain_text='+10% Goblin Pet stats', page='Gimmiegold Shard')
step('echo_of_boxes', 'Echo of Boxes + Echo of Echoes (Cuboa, Tiamat)', 'other', 'End', ['ATTRIBUTE_SHARD_ECHO_OF_BOXES;1', 'ATTRIBUTE_SHARD_ECHO_OF_ECHOES;1'], 15,
     have={'all': [shard('ECHO_OF_BOXES', 'Echo of Boxes at X'), shard('ECHO_OF_ECHOES', 'Echo of Echoes at X')]}, source='drop',
     ironman='Catch Cuboa and Tiamat shards and level both attributes.', gain_text='+15 by boosting Gold Box', page='Cuboa Shard')
step('goblin_hephaestus', 'Hephaestus Relic on the Goblin', 'upgrade', 'End', ['HEPHAESTUS_RELIC'], 55,
     have=manual('Goblin Pet holds a Hephaestus Relic'), ironman='Craft from 3 Minos Relics and a Hephaestus Anvil.')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 5, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Old-School level')

# =====================================================================================
stat('block_fortune', 'Block Fortune', ['bf', 'blockfortune'], '☘', '6',
     'Extra drops from mining blocks (Hard Stone, Glacite, Cobblestone...). No effect on your Private Island.')
ladder('armor', [
    ('mineral_armor', 'MINERAL_CHESTPLATE', 'Early', 100, [], {'name': 'Mineral Armor', 'kind': 'armor', 'set': 'MINERAL'}),
    ('glossy_mineral_armor', 'GLOSSY_MINERAL_CHESTPLATE', 'Mid', 200, [], {'name': 'Glossy Mineral Armor', 'kind': 'armor', 'set': 'GLOSSY_MINERAL'}),
], 'Block Fortune')
step('armadillo_mask', 'Armadillo Mask', 'armor', 'Early', ['ARMADILLO_MASK'], 50, have=has('ARMADILLO_MASK'),
     note='Takes the helmet slot, so only worth it without a full Mineral set bonus.')
hotm_perk('blockhead', 'blockhead', 'Mid')
step('fleet', 'Fleet reforge (Diamonite)', 'reforge', 'Mid', ['DIAMONITE'], 75, req=[hotm(2), skill('MINING', 15)],
     have={'reforge': 'fleet', 'on': TOOLS}, gain_text='+25 to +75 by rarity, +50 Mining Spread on blocks')
step('snail_pet', 'Snail Pet (Legendary)', 'pet', 'Mid', ['PET_SNAIL'], 0, have=pet('SNAIL', 'LEGENDARY'), auto_from='SNAIL;4',
     ironman=SNAIL_IRON,
     gain_text='Slow and Steady: turns Mining Speed above 100 into Block Fortune', note='Takes your pet slot.')
step('block_bran', "Dwarven O's Block Bran (eat 5)", 'consumable', 'Late', ['DWARVEN_OS_BLOCK_BRAN'], 10,
     gain_text='+2 per one eaten, 5 max (permanent)',
     have=maybe('member.player_stats.mining.block_bran', 'Ate 5 Block Bran', 5))
step('mossy_box', 'Mossy Box attribute (Hideonleaf Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_MOSSY_BOX;1'], 50,
     have=shard('MOSSY_BOX', 'Mossy Box attribute at level 10'), source='drop', ironman='Catch Hideonleaf shards and level the attribute.', page='Hideonleaf Shard')
step('echo_of_boxes', 'Echo of Boxes + Echo of Echoes (Cuboa, Tiamat)', 'other', 'End', ['ATTRIBUTE_SHARD_ECHO_OF_BOXES;1', 'ATTRIBUTE_SHARD_ECHO_OF_ECHOES;1'], 15,
     have={'all': [shard('ECHO_OF_BOXES', 'Echo of Boxes at X'), shard('ECHO_OF_ECHOES', 'Echo of Echoes at X')]}, source='drop',
     ironman='Catch Cuboa and Tiamat shards and level both attributes.', gain_text='+15 by boosting Mossy Box', page='Cuboa Shard')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 5, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Blockhead level')

# =====================================================================================
stat('gemstone_fortune', 'Gemstone Fortune', ['gf', 'gemfortune', 'gem_fortune'], '☘', '6',
     'Extra drops from Gemstone blocks, on top of Mining Fortune.')
ladder('tool', [
    ('ruby_drill', 'GEMSTONE_DRILL_1', 'Mid', 60, [hotm(4)], {}),
    ('gemstone_drill', 'GEMSTONE_DRILL_2', 'Mid', 80, [hotm(4)], {}),
    ('topaz_drill', 'GEMSTONE_DRILL_3', 'Mid', 100, [hotm(5)], {}),
    ('jasper_drill', 'GEMSTONE_DRILL_4', 'Mid', 120, [hotm(6)], {'note': 'Gemstone drills also give +800 Mining Speed on gemstones.'}),
], 'Gemstone Fortune')
hotm_perk('gem_lover', 'gem_lover', 'Mid')
hotm_once('front_loaded', 'front_loaded', 'Mid', 150, 'Front Loaded (HotM)', gain_text='+150 (and +250 speed) for your first 2,500 gemstones each day')
step('jungle_amulet', 'Jungle Amulet', 'accessory', 'Mid', ['JUNGLE_AMULET'], 10, have=has('JUNGLE_AMULET'))
step('lapidary', 'Lapidary I-V', 'enchant', 'Mid', ['ENCHANTED_BOOK'], 50,
     levels={'max': 5, 'now': ench('lapidary', TOOLS), 'gain': 10}, source='drop',
     ironman='Lapidary I books are a 21% Crystal Nucleus bundle drop; combine to V at an Anvil.',
     gain_text='+50 (and +100 speed) on gemstones', page='Lapidary Enchantment', icon='ENCHANTED_BOOK')
step('scatha_pet', 'Scatha Pet Drill Infusion (Legendary)', 'pet', 'Late', ['PET_SCATHA'], 125, have=pet('SCATHA', 'LEGENDARY'),
     auto_from='SCATHA;4', gain_text='+125 on drills (+100 at Epic)',
     ironman='Scatha pets drop from Scatha in the Crystal Hollows; Legendary at Kat.')
essence_perk('rhinestone', 'rhinestone_infusion', 'Diamond', 'Rhinestone Infusion (Diamond Essence Shop)', 'Late', 2, 10,
             gain_text='+20 on mining islands')
step('gem_grahams', "Dwarven O's Gemstone Grahams (eat 5)", 'consumable', 'Late', ['DWARVEN_OS_GEMSTONE_GRAHAMS'], 10,
     gain_text='+2 per one eaten, 5 max (permanent)',
     have=maybe('member.player_stats.mining.gemstone_grahams', 'Ate 5 Gemstone Grahams', 5),
     source='drop', ironman='0.47% Crystal Nucleus run reward.')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 4, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Gem Lover level')

# =====================================================================================
stat('dwarven_metal_fortune', 'Dwarven Metal Fortune', ['dmf', 'metalfortune'], '☘', '6',
     'Extra drops from Dwarven Metals (Mithril, Titanium, Umber, Tungsten, Glacite).')
hotm_perk('metal_head', 'metal_head', 'Late')
step('dwarven_metal_talisman', 'Dwarven Metal Talisman', 'accessory', 'Late', ['DWARVEN_METAL'], 15, req=[hotm(8)], have=has('DWARVEN_METAL'))
essence_perk('dwarven_expertise', 'dwarven_expertise', 'Fossil', 'Dwarven Expertise (Fossil Essence Shop)', 'Late', 2, 10,
             gain_text='+20 on mining islands')
step('metallic_minis', "Dwarven O's Metallic Minis (eat 5)", 'consumable', 'End', ['DWARVEN_OS_METALLIC_MINIS'], 10,
     gain_text='+2 per one eaten, 5 max (permanent)',
     have=maybe('member.player_stats.mining.metallic_minis', 'Ate 5 Metallic Minis', 5))
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 5, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Metal Head level')

# =====================================================================================
stat('pristine', 'Pristine', ['pris'], '✧', '5',
     'Chance per gemstone mined to turn the drops into the next quality (Rough to Flawed), x80 value.')
ladder('tool', [
    ('ruby_drill', 'GEMSTONE_DRILL_1', 'Mid', 0.5, [hotm(4)], {}),
    ('gemstone_drill', 'GEMSTONE_DRILL_2', 'Mid', 1.0, [hotm(4)], {}),
    ('topaz_drill', 'GEMSTONE_DRILL_3', 'Mid', 1.5, [hotm(5)], {}),
    ('jasper_drill', 'GEMSTONE_DRILL_4', 'Mid', 2.0, [hotm(6)], {}),
    ('divan_topaz', 'PERFECT_TOPAZ_GEM', 'Late', 2.2, [hotm(7)],
     {'name': "Divan's Drill with a Perfect Topaz", 'kind': 'upgrade', 'have': manual("Perfect Topaz in the Divan's Drill Mining slot"),
      'gain_text': '2.2 on a recombobulated Divan\'s Drill, replacing the Jasper Drill\'s 2.0', 'source': 'craft',
      'ironman': 'Mine Topaz (Khazad-dum, Crystal Hollows) and compact: 80 Flawless = 1 Perfect.', 'cost': {'items': {'PERFECT_TOPAZ_GEM': 1}},
      'page': 'Gemstone'}),
], 'Pristine')
step('prismatic', 'Prismatic I-V', 'enchant', 'Mid', ['ENCHANTED_BOOK'], 2.5,
     levels={'max': 5, 'now': {'any': [ench('prismatic', TOOLS), ench('pristine', TOOLS)]}, 'gain': 0.5}, source='craft',
     ironman='Craft Prismatic I (Gemstone VIII: 24 Paper + 40 Fine Topaz), combine to V at an Anvil.',
     page='Prismatic Enchantment', icon='ENCHANTED_BOOK')
step('divan_topaz_armor', 'Perfect Topaz in Armor of Divan (4)', 'upgrade', 'Late', ['PERFECT_TOPAZ_GEM'], 8.0, req=[hotm(6)],
     have=manual('Perfect Topaz in the Topaz slot of all 4 Divan pieces'), cost={'items': {'PERFECT_TOPAZ_GEM': 4}},
     source='craft', ironman='Mine and compact your own Topaz.', page='Armor of Divan')
step('relic_power_topaz', 'Perfect Topaz in the Relic of Power', 'accessory', 'End', ['POWER_RELIC'], 1.0, req=[hotm(10)],
     have=manual('Perfect Topaz in the Relic of Power'))
step('mining_master', 'Mining Master (HotM)', 'perk', 'End', [], 1.0, req=[hotm(10)],
     levels={'max': 10, 'now': node('mining_master'), 'gain': 0.1}, source='level',
     ironman='HotM Tier 10 perk, paid in Glacite Powder.', page='Heart of the Mountain', icon='EMERALD_BLOCK')
hotm_once('gemstone_infusion', 'gemstone_infusion', 'End', 2.2, 'Gemstone Infusion (pickaxe ability)',
          gain_text="Doubles the drill's gem stats for 20-30s (+2.2 with a Perfect Topaz)", note='Replaces Maniac Miner as your ability.')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 0.1, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Mining Master level')
step('deep_technique', 'Deep Technique attribute (Bal Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_DEEP_TECHNIQUE;1'], 0.1,
     have=shard('DEEP_TECHNIQUE', 'Deep Technique attribute at level 10'), source='drop',
     ironman='Catch Bal shards and level the attribute.', gain_text='10% chance of +1 Pristine on gemstones (about +0.1)', page='Bal Shard')
step('glacite_golem', 'Glacite Golem Pet (Legendary, level 100)', 'pet', 'End', ['PET_GLACITE_GOLEM'], 4.0,
     have=pet('GLACITE_GOLEM', 'LEGENDARY'), auto_from='GLACITE_GOLEM;4', gain_text='+1 per Frozen Corpse looted, up to +4, in that Mineshaft',
     ironman='Craft a Glacite Golem pet (Glacite IV: 64 Enchanted Glacite + Super Enchanted Egg), then upgrade it at Kat (Legendary: 8 Glacite Amalgamation + 2.5M coins).')
step('pendant_of_divan', 'Pendant of Divan (Legacy)', 'equipment', 'End', ['DIVAN_PENDANT'], 0.25, req=[hotm(10)],
     have=has('DIVAN_PENDANT'), gain_text='+0.25 in Glacite Mineshafts')
step('chilled_potato', 'Chilled Pristine Potato', 'consumable', 'End', ['CHILLED_PRISTINE_POTATO'], 0.1,
     have=manual('Eat a Chilled Pristine Potato in the Mineshaft'), gain_text='+0.1 in that Glacite Mineshaft')

# =====================================================================================
stat('mining_spread', 'Mining Spread', ['spread', 'msp'], '▚', 'e',
     'Chance to also break nearby blocks of the same type; every 100 is one extra block.')
hotm_perk('efficient_miner', 'efficient_miner', 'Early')
ladder('armor', [
    ('hardened_diamond', 'HARDENED_DIAMOND_CHESTPLATE', 'Early', 100, [coll('DIAMOND', 5)], {'name': 'Hardened Diamond Armor', 'kind': 'armor', 'set': 'HARDENED_DIAMOND'}),
    ('mineral_armor', 'MINERAL_CHESTPLATE', 'Early', 400, [], {'name': 'Mineral Armor', 'kind': 'armor', 'set': 'MINERAL'}),
    ('glossy_mineral_armor', 'GLOSSY_MINERAL_CHESTPLATE', 'Mid', 600, [], {'name': 'Glossy Mineral Armor', 'kind': 'armor', 'set': 'GLOSSY_MINERAL'}),
], 'Mining Spread on blocks and ores')
hotm_perk('mole', 'mole', 'Mid', note='On Hard Stone only.')
step('fleet', 'Fleet reforge (Diamonite)', 'reforge', 'Mid', ['DIAMONITE'], 50, req=[hotm(2), skill('MINING', 15)],
     have={'reforge': 'fleet', 'on': TOOLS}, gain_text='+50 on blocks')
step('snail_pet', 'Snail Pet (Legendary)', 'pet', 'Mid', ['PET_SNAIL'], 400, slot='pet', have=pet('SNAIL', 'LEGENDARY'), ironman=SNAIL_IRON,
     auto_from='SNAIL;4', gain_text='Slimy Reach: +400 on blocks at level 100')
step('armadillo_spread', 'Armadillo Pet (Legendary)', 'pet', 'Mid', ['PET_ARMADILLO'], 0, slot='pet', have=pet('ARMADILLO', 'LEGENDARY'),
     auto_from='ARMADILLO;4', gain_text='Long Claws: +300 (less than the Snail on blocks)')
step('goblin_pet', 'Goblin Pet (Fetid Thief)', 'pet', 'Late', ['PET_GOBLIN'], 0, have=pet('GOBLIN', 'LEGENDARY'), auto_from='GOBLIN;4',
     gain_text='+100 in the Mines of Divan (pet slot)')
hotm_once('sheer_force', 'sheer_force', 'End', 200, 'Sheer Force (pickaxe ability)', gain_text='+200 for 20-30s')
step('sleepy_spread', 'Sleepy Spread attribute (Snoozle Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_SLEEPY_SPREAD;1'], 10,
     have=shard('SLEEPY_SPREAD', 'Sleepy Spread attribute at level 10'), source='drop', ironman='Catch Snoozle shards and level the attribute.', page='Snoozle Shard')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 4.76, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+3 Efficient Miner, +1.76 Mole, +5s Sheer Force')
step('lustrous', 'Lustrous reforge (Gleaming Crystal)', 'reforge', 'End', ['GLEAMING_CRYSTAL'], 25, req=[skill('MINING', 24)],
     have={'reforge': 'lustrous', 'on': TOOLS}, gain_text='+25 during a Mining Fiesta', note=FIESTA)

# =====================================================================================
stat('gemstone_spread', 'Gemstone Spread', ['gs', 'gemspread'], '▚', 'd',
     'Mining Spread that only works on Gemstones.')
hotm_perk('steady_hand', 'steady_hand', 'Late', note=MINESHAFT)
step('devouring_spread', 'Devouring Spread attribute (Gemzie Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_DEVOURING_SPREAD;1'], 2.5,
     have=shard('DEVOURING_SPREAD', 'Devouring Spread attribute at level 10'), source='drop', ironman='Catch Gemzie shards and level the attribute.', page='Gemzie Shard')
step('pendant_of_divan', 'Pendant of Divan (Legacy)', 'equipment', 'End', ['DIVAN_PENDANT'], 2.5, req=[hotm(10)], have=has('DIVAN_PENDANT'),
     gain_text='+2.5 in Glacite Mineshafts')
step('will_o_wisp', "Will-o'-wisp", 'consumable', 'End', ['WILL_O_WISP'], 2.5, req=[hotm(10)], have=has('WILL_O_WISP'), gain_text='+2.5 while deployed')
step('freezing_spread', 'Freezing Spread attribute (Littlefoot Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_FREEZING_SPREAD;1'], 5,
     have=shard('FREEZING_SPREAD', 'Freezing Spread attribute at level 10'), source='drop', ironman='Catch Littlefoot shards and level the attribute.',
     gain_text='+0.5 per 20 Cold Resistance in Mineshafts (about +5 at 200)', page='Littlefoot Shard')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 0.1, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Steady Hand level')

# =====================================================================================
stat('breaking_power', 'Breaking Power', ['bp', 'breakingpower'], 'Ⓟ', '2',
     'Which blocks your tool can break at all: you need at least the block\'s Breaking Power.', cap=12)
ladder('tool', [
    ('rookie', 'ROOKIE_PICKAXE', 'Early', 2, [coll('COPPER_INGOT', 2)], {}),
    ('iron_pick', 'IRON_PICKAXE', 'Early', 3, [], {}),
    ('diamond_pick', 'DIAMOND_PICKAXE', 'Early', 4, [], {'note': 'BP 4 mines Mithril in the Dwarven Mines.'}),
    ('fractured', 'FRACTURED_MITHRIL_PICKAXE', 'Early', 5, [], {'ironman': 'Buy it from the Dwarven Mines blacksmith NPC for 10,000 coins.',
                                                                  'note': 'BP 5 mines Titanium and Crystal Hollows hard stone.'}),
    ('titanium_pick', 'TITANIUM_PICKAXE', 'Early', 6, [hotm(3)], {'note': 'BP 6 mines Ruby, Amethyst, Jade, Amber, Sapphire.'}),
    ('ruby_drill', 'GEMSTONE_DRILL_1', 'Mid', 7, [hotm(4)], {'note': 'BP 7: Topaz, Opal.'}),
    ('gemstone_drill', 'GEMSTONE_DRILL_2', 'Mid', 8, [hotm(4)], {'note': 'BP 8: Jasper, Glacite.'}),
    ('topaz_drill', 'GEMSTONE_DRILL_3', 'Mid', 9, [hotm(5)], {'note': 'BP 9: Onyx, Aquamarine, Citrine, Peridot, Umber, Tungsten.'}),
    ('divan_drill', 'DIVAN_DRILL', 'Late', 10, [hotm(7)], {}),
], 'Breaking Power')
step('scraped', 'Scraped reforge (Pocket Iceberg)', 'reforge', 'Late', ['POCKET_ICEBERG'], 1, req=[hotm(2), skill('MINING', 25)],
     have={'reforge': 'scraped', 'on': TOOLS})
hotm_once('maniac_miner', 'maniac_miner', 'Mid', 1, 'Maniac Miner (pickaxe ability)', gain_text='+1 while active')

# =====================================================================================
stat('mining_wisdom', 'Mining Wisdom', ['mw', 'miningwisdom', 'mining_xp'], '☯', '3',
     'More Mining XP: each point is +1% Mining XP.')
step('compact', 'Compact I-X', 'enchant', 'Early', ['ENCHANTED_BOOK'], 10,
     levels={'max': 10, 'now': ench('compact', TOOLS), 'gain': 1}, source='npc', cost={'bits': 4000},
     ironman='Compact I from Elizabeth for 4,000 Bits; it levels itself as you mine.', page='Compact Enchantment', icon='ENCHANTED_BOOK')
step('refined_reforge', 'Refined reforge (Andesite Whetstone)', 'reforge', 'Early', ['REFINED_AMBER'], 7, have={'reforge': 'refined', 'on': TOOLS},
     gain_text='+1 to +7 by rarity (+7 on a Divine drill)')
step('silverfish_pet', 'Silverfish Pet (Legendary, level 100)', 'pet', 'Early', ['PET_SILVERFISH'], 30, have=pet('SILVERFISH', 'LEGENDARY'),
     auto_from='SILVERFISH;4', ironman='Craft a Common Silverfish pet (Cobblestone III: 64 Cobblestone + Egg), then upgrade it at Kat with Enchanted Cobblestone.')
essence_perk('dwarven_training', 'dwarven_training', 'Gold', 'Dwarven Training (Gold Essence Shop)', 'Mid', [3, 3, 4], 3,
             gain_text='+10 on mining islands')
hotm_perk('seasoned_mineman', 'seasoned_mineman', 'Mid')
step('abicase', 'Actually Blue Abicase', 'accessory', 'Mid', ['ABICASE_BLUE_BLUE'], 1.5, have=has('ABICASE_BLUE_BLUE'))
step('cavern_wisdom', 'Cavern Wisdom attribute (Cavernshade Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_CAVERN_WISDOM;1'], 5,
     have=shard('CAVERN_WISDOM', 'Cavern Wisdom attribute at level 10'), source='drop', ironman='Catch Cavernshade shards and level the attribute.', page='Cavernshade Shard')
step('echo_wisdom', 'Echo of Wisdom + Echo of Echoes (Wyvern, Tiamat)', 'other', 'End', ['ATTRIBUTE_SHARD_ECHO_OF_WISDOM;1', 'ATTRIBUTE_SHARD_ECHO_OF_ECHOES;1'], 1.5,
     have={'all': [shard('ECHO_OF_WISDOM', 'Echo of Wisdom at X'), shard('ECHO_OF_ECHOES', 'Echo of Echoes at X')]}, source='drop',
     ironman='Catch Wyvern and Tiamat shards and level both attributes.', gain_text='+1 and +0.5 by boosting Cavern Wisdom', page='Wyvern Shard')
step('magic_8_ball', 'Magic 8 Ball', 'accessory', 'End', ['MAGIC_8_BALL'], 1, have=has('MAGIC_8_BALL'), gain_text='+1 while it says "Don\'t count on it"')
ladder('glacial', [
    ('glacial_talisman', 'GLACIAL_TALISMAN', 'End', 5, [], {'kind': 'accessory', 'source': 'event', 'ironman': '0.38% Frozen Treasure in the Glacial Cave (Jerry\'s Workshop).'}),
    ('glacial_ring', 'GLACIAL_RING', 'End', 10, [coll('ICE', 6)], {'kind': 'accessory'}),
    ('glacial_artifact', 'GLACIAL_ARTIFACT', 'End', 15, [coll('ICE', 8)], {'kind': 'accessory'}),
], 'Mining Wisdom on Jerry\'s Workshop')
step('blue_cheese_omelette', 'Blue Cheese Goblin Omelette', 'upgrade', 'End', ['GOBLIN_OMELETTE_BLUE_CHEESE'], 0.1, req=[hotm(5)],
     have=attr('drill_part_upgrade_module', eq='goblin_omelette_blue_cheese', on=DRILLS), gain_text='+1 Seasoned Mineman level')
step('booster_cookie', 'Booster Cookie', 'consumable', 'End', ['BOOSTER_COOKIE'], 25, have=manual('Booster Cookie active'),
     source='shop', ironman='Community Shop for Gems (Ironman can buy it), or from Elizabeth with Bits fame rewards.')
step('mining_xp_potion', 'Mining XP Boost III potion', 'consumable', 'End', ['POTION'], 20, have=manual('Mining XP Boost III active (or a God Potion)'),
     source='craft', ironman='Brew it (Mining XP Boost needs an Enchanted Gold base... see wiki), or drink a God Potion.', page='Mining XP Boost Potion')
step('mason_jar', 'Celestial Mason Jar (mixin)', 'consumable', 'End', ['CELESTIAL_MASON_JAR'], 3, have=manual('Celestial Mason Jar mixin active'))
step('cole', 'Mayor Cole (Mining XP Buff + Mining Fiesta)', 'other', 'End', [], 85, have={'mayor': ['Mining XP Buff']}, source='event',
     ironman='Vote for Cole in the election.', gain_text='+60 on public islands, +25 more during a Fiesta', page='Cole', icon='DIAMOND_PICKAXE')

# =====================================================================================
stat('heat_resistance', 'Heat Resistance', ['hr', 'heat'], '♨', 'c',
     'Slows Heat build-up in the Crystal Hollows Magma Fields.')
step('heat_armor', 'Heat Armor', 'armor', 'Early', armor_set('HEAT'), 80, req=[coll('HARD_STONE', 2)],
     have=has(*armor_set('HEAT'), n=4), auto_from='HEAT_CHESTPLATE', gain_text='+80, and the full set stops Heat completely',
     note='Wearing mining armor instead? Yog Armor and Armor of Divan give +40, Flamebreaker +20.')
hotm_perk('keep_it_cool', 'keep_it_cool', 'Mid')
step('bal_pet', 'Bal Pet (level 100)', 'pet', 'Mid', ['PET_BAL'], 150, have=pet('BAL', 'EPIC'), auto_from='BAL;4',
     ironman='Bal pet drops from Bal (Magma Fields boss); level it in the Magma Fields.')
step('blazing', 'Blazing reforge on equipment (Blazen Sphere)', 'reforge', 'End', ['BLAZEN_SPHERE'], 12, req=[skill('MINING', 27)],
     have={'reforge': 'blazing', 'on': MINING_EQUIP}, gain_text='+1 to +3 per piece')
step('yog_membrane', 'Yog Membrane attribute (Yog Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_YOG_MEMBRANE;1'], 10,
     have=shard('YOG_MEMBRANE', 'Yog Membrane attribute at level 10'), source='drop', ironman='Catch Yog shards and level the attribute.', page='Yog Shard')
step('fried_frozen_chicken', 'Fried Frozen Chicken', 'consumable', 'End', ['FRIED_FROZEN_CHICKEN'], 1, have=manual('Ate a Fried Frozen Chicken'),
     gain_text='+1 (and +1 Cold Resistance), permanent')
step('will_o_wisp', "Will-o'-wisp (or Titanium/Glacite Lantern)", 'consumable', 'End', ['WILL_O_WISP'], 15, have=has('WILL_O_WISP'),
     gain_text='+15 while deployed (+5 / +10 for the lanterns)')

# =====================================================================================
stat('cold_resistance', 'Cold Resistance', ['cr', 'cold'], '❄', 'b',
     'Slows Cold build-up in the Glacite Tunnels and Mineshafts; 100+ removes its speed penalty.')
essence_perk('frozen_skin', 'frozen_skin', 'Ice', 'Frozen Skin (Ice Essence Shop)', 'Mid', 1, 5)
hotm_perk('warm_heart', 'warm_heart', 'Late')
step('ice_cold', 'Ice Cold V on all 4 armor pieces', 'enchant', 'Late', ['ENCHANTED_BOOK'], 20,
     levels={'max': 5, 'now': ench('ice_cold'), 'gain': 4}, source='drop',
     ironman='Ice Cold I from Umber/Tungsten/Vanguard corpses in Mineshafts; combine to V. +1 per level per piece.',
     gain_text='+1 per level on each piece (assumes all 4)', page='Ice Cold Enchantment', icon='ENCHANTED_BOOK')
step('dwarven_handwarmers', 'Dwarven Handwarmers', 'equipment', 'Late', ['DWARVEN_HANDWARMERS'], 5, req=[hotm(8)], have=has('DWARVEN_HANDWARMERS'))
step('pendant_of_divan', 'Pendant of Divan', 'equipment', 'End', ['DIVAN_PENDANT'], 10, req=[hotm(10)], have=has('DIVAN_PENDANT'))
step('penguin', 'Penguin Pet (level 100)', 'pet', 'Late', ['PET_PENGUIN'], 15, have=pet('PENGUIN', 'LEGENDARY'), auto_from='PENGUIN;4',
     gain_text='+15, +7.5 with a Hephaestus Relic, up to +10 more with players nearby')
step('safari_belt', 'Safari Belt (Icy Biome milestone X)', 'equipment', 'End', ['SAFARI_BELT'], 10, have=has('SAFARI_BELT'), source='quest',
     ironman='Free from Andrea / the Safari Manager at the Critter Safari; level the Icy Biome milestones.', gain_text='+10 at Icy milestone X')
step('wumpa', 'Cold Resistance attribute (Wumpa Shard)', 'other', 'End', ['ATTRIBUTE_SHARD_COLD_RESISTANCE;1'], 5,
     have=shard('COLD_RESISTANCE', 'Cold Resistance attribute at level 10'), source='drop', ironman='Catch Wumpa shards and level the attribute.', page='Wumpa Shard')
step('reaper_pepper', 'Reaper Peppers (eat 5)', 'consumable', 'End', ['REAPER_PEPPER'], 5,
     gain_text='+1 per one eaten, 5 max (permanent)',
     have=maybe('member.player_data.reaper_peppers_eaten', 'Ate 5 Reaper Peppers', 5),
     source='drop', ironman='Very rare drop from an Inferno Minion on Hypergolic fuel.')
step('organ_donor', 'Organ Donor Artifact', 'accessory', 'End', ['ORGAN_DONOR_ARTIFACT'], 1.5, have=has('ORGAN_DONOR_ARTIFACT'), source='quest',
     ironman='Upgrade the Organ Donor Ring at Grandpa Wolf at Corpse Milestone VII.')
step('fried_frozen_chicken', 'Fried Frozen Chicken', 'consumable', 'End', ['FRIED_FROZEN_CHICKEN'], 1, have=manual('Ate a Fried Frozen Chicken'))
essence_perk('cut_loose', 'cut_loose', 'Fossil', 'Cut Loose (Fossil Essence Shop)', 'End', 5, 5,
             gain_text='+25 in Mineshafts after 10 Glacial mobs killed')
hotm_once('mineshaft_mayhem', 'mineshaft_mayhem', 'Late', 10, 'Mineshaft Mayhem (HotM)', gain_text='+10 when it rolls Cold Resistance, in Mineshafts')
step('cold_potion', 'Cold Resistance IV potion', 'consumable', 'End', ['POTION'], 10, have=manual('Drinking Cold Resistance IV'),
     source='craft', ironman='Brew it (see wiki for the ingredient).', page='Cold Resistance Potion')
step('will_o_wisp', "Will-o'-wisp", 'consumable', 'End', ['WILL_O_WISP'], 10, req=[hotm(10)], have=has('WILL_O_WISP'), gain_text='+10 while deployed')
step('corpse_cake', 'Corpse-Flavored Century Cake', 'consumable', 'End', ['POTION'], 1, have=manual('Corpse-Flavored Century Cake buff active'),
     source='event', ironman='Century Raffle reward.', page='Century Cake')
