"""Build the ACE Codex item pages' text from the NotEnoughUpdates item repo.

    python -I scripts/extract_codex.py <NotEnoughUpdates-REPO folder or zip> [data/codex]

Writes:
  index.json        every item, NPC and mob: [id, name, colour, rarity, type, group]  (search + browse)
  pets.json         pet XP per level (NEU constants/pets.json) for the pet level slider
  lore/NN.json      tooltip lines, wiki links and NEU's own "how to get" text, split into 64 small files
                    so an item page only downloads one of them (bucket = codex_bucket(id), same in codex/app.js)

Recipes, usages, NPC shops, mob drops and the rest come from data/recipes.json
(scripts/extract_recipes.py), which the mod's item viewer reads too, so the site and the mod always agree.
Pet tooltips are filled in at level 100 from NEU's petnums.json.
"""
import base64
import io
import json
import os
import re
import sys
import zipfile

RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY SPECIAL',
            'SUPREME', 'ULTIMATE', 'ADMIN']
RARITY_RE = re.compile(r'^(?:a )?(' + '|'.join(sorted(RARITIES, key=len, reverse=True)) + r')\b\s*(.*)$')
# NEU pet ids are TYPE;N with N = this index (Gold Golem / Phoenix also come as ;7 Special).
PET_TIERS = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY SPECIAL']
STRIP = re.compile('§.')
BUCKETS = 64


def codex_bucket(item_id):
    """Small stable hash (same as bucket() in codex/app.js)."""
    h = 0
    for ch in item_id:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % BUCKETS


class Repo:
    def __init__(self, path):
        self.zip = None
        if zipfile.is_zipfile(path):
            self.zip = zipfile.ZipFile(path)
            names = self.zip.namelist()
            self.root = names[0].split('/')[0] + '/'
            self.names = names
        else:
            self.root = path

    def items(self):
        if self.zip:
            for n in self.names:
                if n.startswith(self.root + 'items/') and n.endswith('.json'):
                    yield json.loads(self.zip.read(n).decode('utf-8'))
        else:
            folder = os.path.join(self.root, 'items')
            for n in sorted(os.listdir(folder)):
                if n.endswith('.json'):
                    with open(os.path.join(folder, n), encoding='utf-8') as f:
                        yield json.load(f)

    def constant(self, name):
        if self.zip:
            return json.loads(self.zip.read(self.root + 'constants/' + name).decode('utf-8'))
        with open(os.path.join(self.root, 'constants', name), encoding='utf-8') as f:
            return json.load(f)


def is_pet(item_id, d):
    """Pet items are TYPE;N and their name starts with "[Lvl {LVL}]" (potions like Pet Growth I don't)."""
    return bool(re.match(r'^[A-Z0-9_]+;\d$', item_id)) and '[Lvl {LVL}]' in (d.get('displayname') or '')


def pet_extra(lore, item_id, petnums):
    """What the Codex page needs to redraw a pet's tooltip at any level: the raw lore with {STAT}/{0}
    placeholders and NEU's level 1 / level 100 numbers (the page interpolates between them, like NEU does)."""
    name, tier = item_id.rsplit(';', 1)
    rarity = PET_TIERS[int(tier)] if int(tier) < len(PET_TIERS) else ''
    nums = (petnums.get(name) or {}).get(rarity.replace(' ', '_')) or {}
    if not nums.get('1') or not nums.get('100'):
        return None
    out = {'tpl': lore,
           'n': {lv: {'s': nums[lv].get('statNums', {}), 'o': nums[lv].get('otherNums', [])} for lv in ('1', '100')}}
    if nums.get('stats_levelling_curve'):   # "101:200:1": stats go from the level 1 to the level 100 numbers over levels 101-200
        out['curve'] = nums['stats_levelling_curve']
    return out


def group_for(item_id, d, rarity, kind):
    """The browse shelf an item goes on."""
    k = kind.upper()
    if item_id.endswith('_NPC'):
        return 'npc'
    if re.search(r'_(MONSTER|ANIMAL|SC|BOSS|MINIBOSS|MOB)$', item_id) or 'SEA CREATURE' == k:
        return 'mob'
    if d.get('itemid') == 'minecraft:enchanted_book' and ';' in item_id:
        return 'book'
    if re.search(r'_GENERATOR_\d+$', item_id):
        return 'minion'
    if is_pet(item_id, d):
        return 'pet'
    if 'COSMETIC' in k or 'SKIN' in item_id or k == 'DYE':
        return 'cosmetic'
    if any(w in k for w in ('HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS')):
        return 'armor'
    if any(w in k for w in ('SWORD', 'BOW', 'WAND', 'LONGSWORD', 'DAGGER', 'FIST', 'GAUNTLET')):
        return 'weapon'
    if any(w in k for w in ('ACCESSORY', 'NECKLACE', 'CLOAK', 'BELT', 'GLOVES', 'BRACELET', 'POWER STONE')):
        return 'accessory'
    if any(w in k for w in ('PICKAXE', 'DRILL', 'AXE', 'HOE', 'SHOVEL', 'ROD', 'FARMING TOOL', 'VACUUM', 'SHEARS', 'TOOL')):
        return 'tool'
    if 'RUNE' in item_id and ';' in item_id:
        return 'rune'
    if 'ATTRIBUTE_SHARD' in item_id or k == 'SHARD':
        return 'shard'
    return 'item'


def fill_pet(lore, item_id, petnums):
    """Put level 100 numbers into a pet's {STAT} / {0} placeholders."""
    if ';' not in item_id:
        return lore
    name, tier = item_id.rsplit(';', 1)
    try:
        rarity = PET_TIERS[int(tier)]
    except (ValueError, IndexError):
        return lore
    nums = (petnums.get(name) or {}).get(rarity.replace(' ', '_'), {}).get('100')
    if not nums:
        return lore
    stats, other = nums.get('statNums', {}), nums.get('otherNums', [])

    def fmt(v):
        return str(int(v)) if float(v).is_integer() else ('%.2f' % v).rstrip('0').rstrip('.')

    def sub(m):
        key = m.group(1)
        if key.isdigit():
            i = int(key)
            return fmt(other[i]) if i < len(other) else m.group(0)
        return fmt(stats[key]) if key in stats else m.group(0)
    return [re.sub(r'\{([A-Z_0-9]+)\}', sub, line) for line in lore]


def skin_hash(nbt):
    m = re.search(r'Value:"([A-Za-z0-9+/=]+)"', nbt)
    if not m:
        return None
    try:
        j = json.loads(base64.b64decode(m.group(1) + '==').decode('utf-8', 'replace'))
        return j['textures']['SKIN']['url'].rsplit('/', 1)[-1]
    except Exception:
        return None


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    repo = Repo(sys.argv[1])
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join('data', 'codex')
    os.makedirs(os.path.join(out, 'lore'), exist_ok=True)
    try:
        petnums = repo.constant('petnums.json')
    except Exception:
        petnums = {}

    index, buckets = [], [dict() for _ in range(BUCKETS)]
    for d in repo.items():
        iid = d.get('internalname')
        if not iid:
            continue
        name = d.get('displayname', iid).replace('Â', '')
        name = re.sub(r'(§.)*\[Lvl [^\]]*\]\s*', '', name).strip()
        m = re.match(r'^(?:§.)*', name)
        colour = ''
        for code in re.findall('§(.)', m.group(0) if m else ''):
            if code.lower() in '0123456789abcdef':
                colour = code.lower()
        plain = STRIP.sub('', name).strip()
        lore = [s.replace('Â', '') for s in d.get('lore') or []]
        last = STRIP.sub('', lore[-1]).strip() if lore else ''
        rm = RARITY_RE.match(last)
        rarity, kind = (rm.group(1), rm.group(2).strip()) if rm else ('', '')
        group = group_for(iid, d, rarity, kind)
        pet = None
        if group == 'pet':
            pet = pet_extra(lore, iid, petnums)
            lore = fill_pet(lore, iid, petnums)
            if not rarity:   # Bingo's tooltip doesn't end in a rarity line
                rarity, kind = PET_TIERS[int(iid.rsplit(';', 1)[1])], 'Pet'
        # Enchanted books are all called "Enchanted Book": use the enchant line instead.
        if group == 'book':
            for line in lore:
                t = STRIP.sub('', line).strip()
                if t and not t.startswith('Combinable'):
                    plain, colour = t, (re.findall('§(.)', line) or ['9'])[0]
                    break
        if group in ('npc', 'mob'):
            plain = re.sub(r'\s*\((NPC|Monster|Animal|Sea Creature|Boss|Miniboss)\)\s*$', '', plain, flags=re.I)
        row = [iid, plain, colour or 'f', rarity, kind.title(), group]
        if group in ('npc', 'mob'):   # their head, for the picture (mc-heads.net/head/<hash>)
            h = skin_hash(d.get('nbttag') or '')
            if h:
                row.append(h)
        index.append(row)
        entry = {'lore': lore}
        if pet:
            entry['pet'] = pet
        wiki = [u for u in d.get('info') or [] if isinstance(u, str) and u.startswith('http')]
        if wiki:
            entry['wiki'] = wiki
        ct = (d.get('crafttext') or '').strip()
        if ct:
            entry['req'] = ct
        if d.get('vanilla'):
            entry['vanilla'] = True
        if re.search(r'\bench:\[', d.get('nbttag') or ''):
            entry['glint'] = True
        buckets[codex_bucket(iid)][iid] = entry

    index.sort(key=lambda r: (re.sub(r'^[^a-z0-9]+', '', r[1].lower()), r[0]))
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump({'v': 1, 'buckets': BUCKETS, 'cols': ['id', 'name', 'colour', 'rarity', 'type', 'group', 'skin (NPCs and mobs)'],
                   'items': index}, f, ensure_ascii=False, separators=(',', ':'))
    for i, b in enumerate(buckets):
        with open(os.path.join(out, 'lore', '%02d.json' % i), 'w', encoding='utf-8') as f:
            json.dump(b, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    # Pet levelling (XP per level, rarity offsets, Golden/Jade/Rose Dragon to 200, Bingo's flat curve) for the level slider.
    try:
        pc = repo.constant('pets.json')
        with open(os.path.join(out, 'pets.json'), 'w', encoding='utf-8') as f:
            json.dump({'levels': pc['pet_levels'], 'offset': pc['pet_rarity_offset'], 'custom': pc.get('custom_pet_leveling', {})},
                      f, separators=(',', ':'))
    except Exception as e:
        print('codex: no pet levelling (%s)' % e)
    print('codex: %d entries, %d lore files -> %s' % (len(index), BUCKETS, out))


if __name__ == '__main__':
    main()
