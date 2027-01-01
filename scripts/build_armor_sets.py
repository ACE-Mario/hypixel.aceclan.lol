"""Build data/armor_sets.json: every armour and equipment set, for the Codex set pages (site codex/sets.js and the mod).

  {"v": 1, "sets": [{"id": "HOT_CRIMSON", "name": "Hot Crimson Armor", "c": "6",
                     "pieces": [helmet, chestplate, leggings, boots, necklace, cloak, belt, gloves] (those it has, in order),
                     "bonus": [["§8Tiered Bonus: Dominus", "line", ...]],       lore lines with their colour codes
                     "to": ["BURNING_CRIMSON"],                                 sets its pieces are made into
                     "cost": {"BURNING_CRIMSON": [["ESSENCE_CRIMSON", 3200], ...]}}]}    Kuudra prestige cost, whole set

Which pieces belong together:
  1. Hypixel's own museum sets (museum_data.armor_set_donation_xp in its public items list). These know the odd ones:
     the Park set, Reaper Armor with its mask, Armor of the Pack, equipment that counts towards the set bonus.
  2. The fragged (STARRED_) copies of those.
  3. Anything left with the same ID apart from the slot word, at least 3 slots of it: Kuudra tiers, Perfect tiers,
     Great Spook, plain Iron/Diamond armour. Hypixel's museum doesn't list these.
"to" = recipes where a piece goes into the same slot's piece of another set, plus the items list's "prestige" upgrades.

usage: python -I scripts/build_armor_sets.py [items.json]     (a saved copy of Hypixel's items list; default: download it)
Reads data/recipes.json, data/lore.json and data/codex/index.json, so it runs after those steps in data_watch.py.
"""
import json
import os
import re
import sys
import urllib.request
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ITEMS = 'https://api.hypixel.net/v2/resources/skyblock/items'
SLOTS = {'HELMET': 0, 'CHESTPLATE': 1, 'LEGGINGS': 2, 'BOOTS': 3, 'NECKLACE': 4, 'CLOAK': 5, 'BELT': 6,
         'GLOVES': 7, 'GAUNTLET': 7, 'BRACELET': 7}
SLOT_IDS = re.compile('(?:^|_)(' + '|'.join(SLOTS) + r')(?=_|$)')
# the slot word in a display name, so "Necron's Helmet" and "Necron's Boots" both read "Necron's {}"
SLOT_NAMES = re.compile(r'\b(Helmet|Mask|Cap|Hood|Hat|Chestplate|Tunic|Suit|Leggings|Trousers|Pants|Boots|Slippers|'
                        r'Necklace|Cloak|Belt|Gloves|Gauntlet|Bracelet)\b')
MAKE = ('craft', 'forge', 'trade', 'kat', 'npc')
BONUS = re.compile(r'(Full Set Bonus|Tiered Bonus|\d-Piece Set Bonus):')
PIECE = re.compile(r'Piece Bonus: [A-Za-z]')
# where a bonus's text ends in the tooltip
STOP = re.compile(r'Bonus: |^(Extra|Unique Power) Bonus|^(Item )?Ability:|^This item |^Obtained |^Hunter: |Right-click to equip|^[❣☠]|'
                  r'Requires |^\*|Co-op Soulbound|Soulbound|^(a )?(COMMON|UNCOMMON|RARE|EPIC|LEGENDARY|MYTHIC|DIVINE|SPECIAL|'
                  r'VERY SPECIAL|SUPREME)\b')


def load(rel):
    with open(os.path.join(ROOT, 'data', rel), encoding='utf-8') as f:
        return json.load(f)


def plain(s):
    return re.sub('§.', '', s or '').strip()


def clean(s):
    return ''.join(c for c in plain(s) if not 0xE000 <= ord(c) <= 0xF8FF).strip()


def ingredients(r):
    for x in r.get('in') or []:
        yield x[0]
    for c in r.get('grid') or []:
        if c:
            yield c.rsplit(':', 1)[0] if ':' in c else c


def group(items, slot):
    """{set id: {slot: piece id}} from the items list. slot: {item id: 0..7}."""
    museum, sets = defaultdict(list), {}
    parents = defaultdict(set)      # set -> the sets that come before it in the museum
    for i in items.values():
        md = i.get('museum_data') or {}
        for s in md.get('armor_set_donation_xp') or {}:
            museum[s].append(i['id'])
        for low, high in (md.get('parent') or {}).items():
            parents[high].add(low)
    for s, pieces in museum.items():
        by = defaultdict(list)
        for p in pieces:
            if p in slot:
                by[slot[p]].append(p)
        for k, ps in by.items():
            if len(ps) > 1:         # Monster Raider also lists Monster Hunter's boots: keep its own
                lower = {p for low in parents[s] for p in museum.get(low, [])}
                by[k] = [p for p in ps if p not in lower] or ps
        sets[s] = {k: sorted(ps)[0] for k, ps in by.items()}
    sets = {s: p for s, p in sets.items() if len(p) >= 2}       # one necklace on its own is not a set
    for s, pieces in list(sets.items()):
        star = {k: 'STARRED_' + p for k, p in pieces.items() if 'STARRED_' + p in slot}
        if len(star) >= 3:
            sets['STARRED_' + s] = star
    used = {p for ps in sets.values() for p in ps.values()}
    stems = defaultdict(dict)
    for i in sorted(slot):
        m = SLOT_IDS.search(i)
        if i in used or not m:
            continue
        stem = (i[:m.start()] + i[m.end():]).strip('_')
        stems[stem].setdefault(slot[i], i)
    for stem, pieces in stems.items():
        if stem and stem not in sets and len(pieces) >= 3:
            sets[stem] = pieces
    return sets


def tier_key(name):
    """Sorts "Tier IX" before "Tier X"."""
    m = re.search(r'^(.*Tier )([IVX]+)$', name.lstrip('⚚ '))
    if not m:
        return name.lstrip('⚚ '), 0
    v = [{'I': 1, 'V': 5, 'X': 10}[c] for c in m.group(2)]
    return m.group(1), sum(-x if i + 1 < len(v) and x < v[i + 1] else x for i, x in enumerate(v))


def blank(name):
    """The last slot word swapped for {}: "Snow Suit Helmet" -> "Snow Suit {}"."""
    m = list(SLOT_NAMES.finditer(name))
    return name[:m[-1].start()] + '{}' + name[m[-1].end():] if m else name


def set_name(sid, pieces, names):
    word = 'Equipment' if min(pieces) >= 4 else 'Armor'
    main = [p for k, p in sorted(pieces.items()) if k < 4]
    if len(main) < 2:               # the Party set: a hat and four pieces of equipment
        main = list(pieces.values())
    forms = Counter(blank(names.get(p, p)) for p in main)
    form, n = forms.most_common(1)[0]
    if '{}' in form and n * 2 >= len(main) and n > 1:
        rest = ' '.join(form.replace('{}', ' ').split())
        return rest if {word, 'Suit'} & set(rest.split()) else form.replace('{}', word)      # "Armor of Magma Helmet"
    words = [names.get(p, p).split() for p in main]
    k = 0
    while all(len(w) > k and w[k] == words[0][k] for w in words):
        k += 1
    base = ' '.join(words[0][:k]) if k else ' '.join(w.capitalize() for w in sid.split('_'))
    return base if base.endswith(word) else base + ' ' + word


def kept(texts):
    """One bonus as most pieces word it, without paragraphs that differ per piece (Thunder's damage reduction)."""
    def paras(t):
        out = [[]]
        for x in t[1:]:
            if clean(x):
                out[-1].append(x)
            elif out[-1]:
                out.append([])
        return [tuple(x) for x in out if x]
    n, count = sum(texts.values()), Counter()
    for t, k in texts.items():
        for x in paras(t):
            count[x] += k
    best = texts.most_common(1)[0][0]
    out = [best[0]]
    for j, x in enumerate(paras(best)):
        if j == 0 or count[x] * 2 > n:
            out += ([''] if len(out) > 1 else []) + list(x)
    return out


def sections(lines, start):
    """The bonus texts in a tooltip whose first line matches start: [[title, line, ...]]."""
    out, cur = [], None
    for raw in lines:
        t = clean(raw)
        if start.search(t):
            cur = [re.sub(r'\s*(§.)*\(0/\d+\)', '', raw).strip()]
            out.append(cur)
        elif cur is not None and STOP.search(t):
            cur = None
        elif cur is not None:
            cur.append(raw.strip())
    for s in out:
        while len(s) > 1 and not clean(s[-1]):
            s.pop()
    return out


def bonuses(pieces, lore):
    """Each bonus once, in the words most of the pieces use."""
    for start in (BONUS, PIECE):
        by, order = defaultdict(Counter), []
        for p in pieces:
            for s in sections(lore.get(p, [''])[1:], start):
                t = clean(s[0])
                if t not in by:
                    order.append(t)
                by[t][tuple(s)] += 1
        if start is PIECE:          # only when it's the same one on every piece (Blossom, Pesthunter...)
            order = [t for t in order if sum(by[t].values()) >= len(pieces)]
        else:                       # a bonus on one odd piece isn't the set's
            order = [t for t in order if sum(by[t].values()) >= 2]
        if order:
            return [kept(by[t]) for t in order]
    return []


def upgrades(sets, recipes, items):
    """{set: {higher set: whole-set prestige cost or None}}"""
    made = defaultdict(dict)        # higher piece -> {lower piece: prestige cost or None}
    pieces = {p for ps in sets.values() for p in ps.values()}
    for p in pieces:
        for r in recipes.get(p, []):
            if r.get('type') in MAKE:
                for i in ingredients(r):
                    if i in pieces and i != p:
                        made[p].setdefault(i, None)
        pr = (items.get(p) or {}).get('prestige')
        if pr and pr.get('item_id') in pieces:
            made[pr['item_id']][p] = pr.get('costs') or []
    out = defaultdict(dict)
    for high, hp in sets.items():
        found = {}
        for low, lp in sets.items():
            if low == high:
                continue
            same = {k for k in hp if lp.get(k) == hp[k]}
            via = {k for k in hp if lp.get(k) in made.get(hp[k], {})}
            if via and len(via | same) >= max(2, min(len(hp), len(lp)) / 2):
                found[low] = via
        for low, via in found.items():
            # Crimson Hunter is Blaze Armor plus equipment: only Blaze itself leads to Frozen Blaze
            if any(o != low and found[o] >= via and set(sets[o].values()) < set(sets[low].values()) for o in found):
                continue
            cost = Counter()
            for k in via:
                for c in made[hp[k]][sets[low][k]] or []:
                    i = {'ESSENCE': 'ESSENCE_' + str(c.get('essence_type')), 'COINS': 'SKYBLOCK_COIN'}.get(c.get('type'), c.get('item_id'))
                    cost[i] += c.get('amount') or c.get('coins') or 0
            out[low][high] = [[i, n] for i, n in cost.items()]
    return out


def main():
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding='utf-8') as f:
            rows = json.load(f)['items']
    else:
        with urllib.request.urlopen(urllib.request.Request(ITEMS, headers={'User-Agent': 'ace-hypixel-tools'}), timeout=60) as r:
            rows = json.load(r)['items']
    items = {i['id']: i for i in rows}
    recipes, lore = load('recipes.json')['items'], load('lore.json')['lore']
    index = {r[0]: r for r in load('codex/index.json')['items']}
    # the slot: Hypixel's category, else the type on the tooltip ("Dungeon Helmet")
    slot = {}
    for i in set(items) | set(index):
        kind = (items.get(i) or {}).get('category') or str((index.get(i) or [''] * 5)[4]).upper().split(' ')[-1]
        if kind in SLOTS and i in index:
            slot[i] = SLOTS[kind]
    names = {i: clean(r[1]) for i, r in index.items()}
    sets = group(items, slot)
    named = {s: set_name(s, p, names) for s, p in sets.items()}
    # Two sets with one name: a museum set keeps its museum name (Crimson Hunter = Blaze Armor plus equipment), and
    # a copy there's no way to get any more (the first Salmon Armor) is left out.
    # A 'wiki' entry is only a note from the wiki ("it was given out during an event"), not a way to get the item,
    # so it doesn't count: since the Codex started adding those notes, old copies like SALMON had one and stayed in.
    twins = lambda s: [o for o in sets if o != s and named[o] == named[s] and 'STARRED_' not in o + s]
    gettable = lambda p: any(r.get('type') != 'wiki' for r in recipes.get(p) or [])
    for s in sorted(sets, key=lambda s: (-len(s), s)):
        if twins(s) and not any(gettable(p) for p in sets[s].values()):
            print('left out (old copy of %s):' % twins(s)[0], s)
            del sets[s]
    for s in sets:
        if twins(s) and not all(p.startswith(s) for p in sets[s].values()):
            named[s] = ' '.join(w.capitalize() for w in s.split('_')) + ' Armor'
    for s in sets:
        if s.startswith('STARRED_'):
            named[s] = '⚚ ' + named[s]
    up = upgrades(sets, recipes, items)
    out = []
    for s in sorted(sets, key=lambda s: (tier_key(named[s]), s)):
        pieces = [p for _, p in sorted(sets[s].items())]
        e = {'id': s, 'name': named[s], 'c': index[pieces[0]][2] or 'f', 'pieces': pieces}
        b = bonuses(pieces, lore)
        if b:
            e['bonus'] = b
        if up.get(s):
            e['to'] = sorted(up[s])
            cost = {h: c for h, c in up[s].items() if c}
            if cost:
                e['cost'] = cost
        out.append(e)
    path = os.path.join(ROOT, 'data', 'armor_sets.json')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump({'v': 1, 'sets': out}, f, ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'sets,', sum(1 for e in out if e.get('bonus')), 'with a set bonus,', sum(1 for e in out if e.get('to')),
          'that upgrade,', os.path.getsize(path), 'bytes ->', path)


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    main()
