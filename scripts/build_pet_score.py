"""Build data/pet_score.json: every pet and the Pet Score rules, for the Pet Score page (pets/) and the mod's /jerry pets.

Usage: python -I scripts/build_pet_score.py

Reads files this repo already has (run after extract_codex.py):
  * data/codex/index.json  rows of group "pet" ("ENDERMAN;4" = a Legendary Enderman): which rarities each pet has
                           and its name.
  * data/codex/pets.json   NEU's pet XP per level, the rarity offsets into it, and the pets with their own levelling
                           (Golden / Jade / Rose Dragon go to level 200).

The rules come from the community wiki (Pets#Pet Score, checked Dec 2026), copied by hand into RULES below:
  * A pet you have gives 1 to 6 Pet Score by rarity (Common 1 ... Mythic 6). Only one pet of each kind counts: the
    highest rarity, or the highest level if two have the same rarity.
  * That pet gives +1 more if it's at its max level.
  * Pet Score gives Magic Find at set totals (10 -> +1 ... 500 -> +13) and 3 SkyBlock XP per point.

Output (kept small: how to GET each pet is read from data/recipes.json at run time, so it never goes out of date here):
  {v, rarity: [names, Common first], points: [1..6], max_bonus, xp_per_point, mf: [[score, mf], ...],
   levels: [XP per level], offset: {rarity: index into levels}, custom: {TYPE: {max, extra: [XP per level past 100]}},
   pets: {TYPE: {name, tiers: [0..5 the pet comes in]}}}
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'pet_score.json')

# Hand-copied from https://hypixelskyblock.minecraft.wiki/w/Pets#Pet_Score (data_watch lists the page under review).
RULES = {
    'rarity': ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'],
    'points': [1, 2, 3, 4, 5, 6],      # Pet Score per rarity, same order as 'rarity'
    'max_bonus': 1,                     # extra Pet Score for a pet at its max level
    'xp_per_point': 3,                  # SkyBlock XP per point of Pet Score
    # [Pet Score needed, Magic Find you have from then on]
    'mf': [[10, 1], [25, 2], [50, 3], [75, 4], [100, 5], [130, 6], [175, 7], [225, 8], [275, 9], [325, 10],
           [375, 11], [450, 12], [500, 13]],
}


def main():
    with open(os.path.join(ROOT, 'data', 'codex', 'index.json'), encoding='utf8') as f:
        index = json.load(f)
    with open(os.path.join(ROOT, 'data', 'codex', 'pets.json'), encoding='utf8') as f:
        xp = json.load(f)

    # Codex index rows are [id, name, colour, rarity, type, group, ...]; pets are group "pet", id TYPE;tier
    pets = {}
    for row in index['items']:
        if len(row) < 6 or row[5] != 'pet' or ';' not in row[0]:
            continue
        kind, tier = row[0].rsplit(';', 1)
        if not tier.isdigit() or int(tier) >= len(RULES['rarity']):
            continue
        p = pets.setdefault(kind, {'name': row[1], 'tiers': []})
        p['tiers'].append(int(tier))
    for p in pets.values():
        p['tiers'] = sorted(set(p['tiers']))

    # Pets with their own levelling: a different max level and/or more XP per level past 100
    custom = {}
    for kind, c in xp.get('custom', {}).items():
        if kind not in pets:
            continue
        out = {}
        if c.get('max_level'):
            out['max'] = int(c['max_level'])
        if c.get('pet_levels'):
            out['extra'] = c['pet_levels']
        if c.get('rarity_offset'):
            out['offset'] = c['rarity_offset']
        if out:
            custom[kind] = out

    res = dict(RULES)
    res.update({'v': 1, 'levels': xp['levels'], 'offset': {k: v for k, v in xp['offset'].items() if k in RULES['rarity']},
                'custom': custom, 'pets': dict(sorted(pets.items()))})
    with open(OUT, 'w', encoding='utf8') as f:
        json.dump(res, f, separators=(',', ':'))
        f.write('\n')
    print(f'{len(pets)} pets, {sum(len(p["tiers"]) for p in pets.values())} pet rarities, {len(custom)} with their own levels -> {OUT}')


if __name__ == '__main__':
    main()
