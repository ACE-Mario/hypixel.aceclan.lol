"""Build data/hotm.json and data/hotf.json for the Heart of the Mountain / Forest planners.

Source: constants/hotmlayout.json and constants/hotflayout.json from the NotEnoughUpdates repo zip.
Positions, max levels, stats and lore come from there (as small lisp expressions the page evaluates).
NEU leaves most Heart of the Forest costs blank, so those are filled in from the SkyBlock wiki below.

usage: python -I scripts/extract_trees.py NotEnoughUpdates-REPO-master.zip
   or: python -I scripts/extract_trees.py <folder with hotmlayout.json and hotflayout.json>
"""
import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Heart of the Forest powder cost per level, from the SkyBlock wiki: cost to go from `level` to
# `level + 1` is floor((level + 2) ^ k), same shape as Heart of the Mountain.
HOTF_EXP = {
    'sweep': 3, 'luck_of_the_forest': 3.07, 'foraging_fortune': 3.05, 'collector': 2.9,
    'deep_waters': 2.9, 'hunters_luck': 3.2, 'galateas_might': 3.2, 'iron_lungs': 2.9,
    '250_gifts': 3.07, 'strength_boost': 3.1, 'speed_boost': 3.1, 'starlyn_supreme': 2.6,
    'efficient_forager': 2.6, 'half_empty': 4.1, 'half_full': 4.1, 'ricochet': 5.5,
    'two_for_one': 2.45, 'essence_fortune': 3.2, 'forest_speed': 3.4, 'forest_strength': 3.4,
}
HOTF_EST = set()   # perks whose cost isn't on the wiki yet (shown as "cost estimated")
HOTF_COST = {
    'daily_wishes': '(+ 200 (* 18 (+ level 1)))',
    'timber': '(pow (+ level 8) 5)',
}

# Heart of the Mountain costs where NEU is out of date, from the SkyBlock wiki (each checked against the
# wiki's total to max: Quick Forge 93,838, Mole 6,646,936, Subterranean Fisher 945,621).
HOTM_COST = {
    'quick_forge': '(pow (+ level 2) 3.2)',
    'mole': '(pow (+ level 2) 2.17883)',
    'subterranean_fisher': '(pow (+ level 2) 3.07)',
}

# Pickaxe ability numbers by ability level (SkyBlock wiki, Dec 2026): level 2 from Core of the Mountain II (level 3
# needs a Blue Cheese Goblin Omelette, not modelled). `potm` is the planned core level minus 1, in both the site and
# the mod (the mod downloads this file), so (lt potm 1) means core level 1 = ability level 1.
def by_abil(a, b):
    return f'(if (lt potm 1) {a} {b})'


HOTM_STATS = {
    'mining_speed_boost': {'statBoost': by_abil(200, 250), 'statDuration': by_abil(10, 15)},
    'pickobulus': {'stat': by_abil(60, 50)},
    'anomalous_desire': {'stat': by_abil(30, 40), 'statCooldown': by_abil(120, 110)},
    'maniac_miner': {'stat': by_abil(5, 10), 'statDuration': by_abil(25, 30)},
    'sheer_force': {'stat': by_abil(20, 25)},
    'gemstone_infusion': {'statDuration': by_abil(20, 25)},
}
# Lore lines NEU has wrong: (perk, old text, new text).
HOTM_LORE = [
    ('pickobulus', '§a2 §7block radius', '§a3 §7block radius'),
    ('sheer_force', '§a§a25s', '§a{stat}s'),
    ('gemstone_infusion', 'Cooldown: §a140s', 'Cooldown: §a120s'),
]

# Heart of the Forest perks NEU still has from before the Tier 8 update (Jul 2026), from the SkyBlock wiki:
# Forest Fisher totals 945,621 to max; Speed Boost is 2 per level; Half Empty/Full give 1 Fortune and 0.4 Sweep
# per level per player; Daily Wishes gives 400 Forest or 800 Desert Whispers per level; Two-for-one now gives a
# chance at an extra Safari Ticket from Miria's Contest (tree felling moved to the Timber stat).
HOTF_FIX = {
    'forest_fisher': {'cost': '(pow (+ level 2) 3.07)'},
    'speed_boost': {'stats': {'stat': '(* level 2)'}},
    'half_empty': {'stats': {'statFortune': '(id level)', 'statSweep': '(* level 0.4)'}},
    'half_full': {'stats': {'statFortune': '(id level)', 'statSweep': '(* level 0.4)'}},
    'daily_wishes': {
        'stats': {'stat': '(* level 400)', 'statDesert': '(* level 800)'},
        'lore': ['§7Gain §a{stat} §3Forest Whispers §7or', '§a{statDesert} §6Desert Whispers §7from the first',
                 '§7type of log you cut on §2Galatea §7every day.'],
    },
    'two_for_one': {'lore': ['§7Grants a §a+{stat}% §7chance to receive an', "§7extra §aSafari Ticket §7from §6Miria's Contest",
                             '§7rewards.']},
}

TREES = {
    'hotm': {
        'file': 'hotmlayout.json', 'rows': 10,
        # Cumulative tree XP to reach each tier, and tokens given by each tier.
        'xp': [0, 3000, 12000, 37000, 97000, 197000, 347000, 557000, 847000, 1247000],
        'tokens': [1, 2, 2, 2, 2, 2, 3, 2, 2, 2],
        'core': 'core_of_the_mountain', 'coreTokens': {1: 1, 5: 1, 7: 1, 10: 2},
        'abilities': ['mining_speed_boost', 'pickobulus', 'anomalous_desire', 'maniac_miner', 'gemstone_infusion', 'sheer_force'],
        'powders': {'MITHRIL': ['2', 'Mithril Powder'], 'GEMSTONE': ['d', 'Gemstone Powder'], 'GLACITE': ['b', 'Glacite Powder']},
    },
    'hotf': {
        'file': 'hotflayout.json', 'rows': 8,
        'xp': [0, 3000, 12000, 37000, 97000, 197000, 347000, 547000],
        'tokens': [1, 2, 2, 2, 2, 2, 2, 2],
        'core': 'center_of_the_forest', 'coreTokens': {1: 1, 5: 1},
        'abilities': None,
        'powders': {'FOREST_WHISPERS': ['3', 'Forest Whispers'], 'DESERT_WHISPERS': ['6', 'Desert Whispers']},
    },
}


def main(zpath):
    if os.path.isdir(zpath):
        read = lambda name: open(os.path.join(zpath, name), encoding='utf8').read()
    else:
        z = zipfile.ZipFile(zpath)
        root = z.namelist()[0].split('/')[0]
        read = lambda name: z.read(f'{root}/constants/{name}').decode('utf8')
    for key, cfg in TREES.items():
        raw = json.loads(read(cfg['file']))
        tree = raw[key]
        perks = {}
        for pid, p in tree['perks'].items():
            cost = p.get('cost', '')
            est = False
            if key == 'hotf' and not cost:
                if pid in HOTF_COST:
                    cost = HOTF_COST[pid]
                elif pid in HOTF_EXP:
                    cost = f'(pow (+ level 2) {HOTF_EXP[pid]})'
                    est = pid in HOTF_EST
            if key == 'hotm' and pid in HOTM_COST:
                cost = HOTM_COST[pid]
            fix = HOTF_FIX.get(pid, {}) if key == 'hotf' else {}
            if 'cost' in fix:
                cost = fix['cost']
            if key == 'hotm' and pid == 'core_of_the_mountain':
                # NEU's list is out of date: the wiki has levels 4-7 on Gemstone and 8-10 on Glacite powder.
                cost = '(list.at (list.new 0 50000 100000 200000 300000 400000 500000 750000 1000000 1250000 0) level)'
                p = {**p, 'powder': '(if (lt level 3) MITHRIL (if (lt level 7) GEMSTONE GLACITE))'}
            if p['maxLevel'] == 1:
                cost = cost or '0'
            out = {
                'name': p['name'], 'x': p['x'], 'tier': cfg['rows'] - p['y'], 'max': p['maxLevel'],
                'powder': p.get('powder', ''), 'cost': cost, 'lore': p.get('lore', []), 'item': p.get('item', ''),
            }
            stats = {k: v for k, v in p.items() if k.startswith('stat')}
            if key == 'hotm' and pid in HOTM_STATS:
                stats = HOTM_STATS[pid]
            if key == 'hotm':
                for fid, old, new in HOTM_LORE:
                    if fid == pid:
                        assert any(old in l for l in out['lore'] if isinstance(l, str)), (pid, old)
                        out['lore'] = [l.replace(old, new) if isinstance(l, str) else l for l in out['lore']]
            if 'stats' in fix:
                stats = fix['stats']
            if 'lore' in fix:
                out['lore'] = fix['lore']
            # NEU sometimes writes {stats} for the "stat" value (Iron Lungs); the mod only fills in real stat names.
            out['lore'] = [l.replace('{stats}', '{stat}') if isinstance(l, str) else l for l in out['lore']]
            if stats:
                out['stats'] = stats
            if est:
                out['est'] = True
            ability = p.get('isAbility') or (cfg['abilities'] and pid in cfg['abilities'])
            if ability:
                out['ability'] = True
            if pid == cfg['core']:
                out['core'] = True
            perks[pid] = out
        data = {
            'rows': cfg['rows'], 'xp': cfg['xp'], 'tokens': cfg['tokens'], 'coreTokens': cfg['coreTokens'],
            'powders': cfg['powders'], 'prelude': raw['prelude'], 'perks': perks,
        }
        with open(os.path.join(ROOT, 'data', f'{key}.json'), 'w', encoding='utf8') as f:
            json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        print(key, len(perks), 'perks')


if __name__ == '__main__':
    main(sys.argv[1])
