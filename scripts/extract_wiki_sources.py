"""Add the ways to get items that NEU has no data for to data/codex/wiki.json, straight from the community wiki's
own data tables (Bucket), so items like Livid Fragment stop saying "Source unknown".

usage: python -I scripts/extract_wiki_sources.py
       (then re-run extract_recipes.py so data/recipes.json, which the Codex AND the mod read, gets them too)

Where it reads from (hypixelskyblock.minecraft.wiki, api.php?action=bucket):
  mob_drops       every mob / boss page's {{Mob Drops Table}}: what it drops, how many, the chance, the mob's level
  merchant        every NPC shop page's {{Merchant}} rows: item, cost, stock, what unlocks it
  event_shop      event shops (Spooky Festival etc.): skins bought with event silver
  fire_sales      Fire Sales in the gem shop (one-off skins)
  seasonal_bundles, reward_bundles, taylors_collection, cosmetic_miscellaneous_sources: other cosmetic sources
  Item pages      for items still without a source: the item's own page (found by name, checked by the
                  infobox |id=), and the first lines of its "Obtaining" section as plain text

What it writes (kept next to the hand-made types already in wiki.json, which it never touches):
  types.mob_drops  {source, note, drops: [{id, name, mob, mob_page, level, count, chance}]}
  types.merchants  {source, note, items: [{id, name, merchant, npc, cost: ["ID:n"], cost_text, stock, req}]}
  types.other      {source, note, items: [{id, name, how, url}]}
  by_item[ID]      the same rows in the Codex's shape: {"type": "drop"|"npc"|"wiki", ...}
extract_recipes.py turns them into recipes ("src": "wiki"): drop -> "drop", merchants -> "npc", other -> "wiki".

Names -> ids: the Codex index (data/codex/index.json), then the wiki pages' own infobox ids for names it doesn't know.
"""
import collections
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

WIKI = 'https://hypixelskyblock.minecraft.wiki'
API = WIKI + '/api.php'
ROOT = Path(__file__).resolve().parent.parent
WIKI_JSON = ROOT / 'data' / 'codex' / 'wiki.json'
INDEX = ROOT / 'data' / 'codex' / 'index.json'
RECIPES = ROOT / 'data' / 'recipes.json'
# The types this script owns inside wiki.json (everything else in there is hand-made and left alone)
OWN = ('mob_drops', 'merchants', 'other')
OWN_ROW_TYPES = {'drop', 'npc', 'wiki'}


# ── talking to the wiki ────────────────────────────────────────────────────
def get(params):
    """One api.php call (JSON). Retries a few times: the wiki sometimes answers 503 when busy."""
    url = API + '?' + urllib.parse.urlencode(dict(params, format='json'))
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'ace-hypixel-data/1.0'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 + attempt * 3)


def bucket(name, fields):
    """Every row of one Bucket table (the wiki's structured data). Pages through in 5000s."""
    rows, offset = [], 0
    while True:
        q = "bucket('%s').select(%s).limit(5000).offset(%d).run()" % (name, ','.join("'%s'" % f for f in fields), offset)
        j = get({'action': 'bucket', 'query': q})
        if 'error' in j:
            raise SystemExit('bucket %s: %s' % (name, j['error']))
        got = j.get('bucket') or []
        rows += got
        if len(got) < 5000:
            return rows
        offset += 5000


def page_texts(titles):
    """{asked title: (real title, wikitext)} for many pages, 50 per call, following redirects."""
    out = {}
    titles = list(dict.fromkeys(t for t in titles if t))
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        j = get({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main', 'redirects': 1,
                 'titles': '|'.join(chunk), 'formatversion': 2})
        q = j.get('query') or {}
        back = {}                                   # the wiki's spelling -> the one we asked for
        for n in q.get('normalized') or []:
            back[n['to']] = n['from']
        for r in q.get('redirects') or []:
            back[r['to']] = back.get(r['from'], r['from'])
        for p in q.get('pages') or []:
            if p.get('missing') or not p.get('revisions'):
                continue
            asked = back.get(p['title'], p['title'])
            out[asked] = (p['title'], p['revisions'][0]['slots']['main']['content'])
    return out


# ── turning wiki markup into plain text ────────────────────────────────────
def balanced(text, start):
    """End index (exclusive) of the {{...}} that opens at text[start]."""
    depth, j = 0, start
    while j < len(text):
        if text.startswith('{{', j):
            depth += 1; j += 2; continue
        if text.startswith('}}', j):
            depth -= 1; j += 2
            if depth == 0:
                return j
            continue
        j += 1
    return j


# Templates whose first argument is the text to keep ({{Item|Livid Dagger}} -> Livid Dagger, {{Green|50%}} -> 50%)
KEEP_FIRST = re.compile(r'^(item|itemsprite|mobsprite|mob|npc|npcsprite|icon|sprite|petsprite|[a-z_]+sprite|green|red|gold|'
                        r'aqua|blue|gray|grey|dark[ _]?\w+|light[ _]?\w+|yellow|white|black|pink|purple|lime|orange|'
                        r'common|uncommon|rare|epic|legendary|mythic|divine|special|very special|supreme|color|c|'
                        r'skill|collection|coll|romnum|location|loc|area|zone|link|l|stat|island)$', re.I)


def template_text(t):
    """What a {{template|...}} should read as in plain text: its first argument for the simple ones, else nothing."""
    inner = t[2:-2]
    parts = [p.strip() for p in re.split(r'\|(?![^\[]*\]\])', inner)]
    name = parts[0].strip().lower()
    args = [p for p in parts[1:] if '=' not in p.split('|')[0]]
    if name in ('coins', 'coin'):
        return (args[0] + ' coins') if args else 'coins'
    if name in ('rarity',) and args:
        return args[0]
    if KEEP_FIRST.match(name) and args:
        # {{Color|gold|text}}: the text is the last argument
        return args[-1] if name in ('color', 'c') else args[0]
    if name in ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'divine', 'special'):
        return name.title()
    return ''


def plain(text):
    """Wiki markup -> one line of plain text."""
    text = re.sub(r'<!--.*?-->', '', text, flags=re.S)
    text = re.sub(r'<ref[^>]*/>|<ref.*?</ref>', '', text, flags=re.S)
    # templates, innermost first
    for _ in range(6):
        i = text.find('{{')
        if i < 0:
            break
        out, k = [], 0
        while True:
            i = text.find('{{', k)
            if i < 0:
                out.append(text[k:]); break
            j = balanced(text, i)
            out.append(text[k:i])
            block = text[i:j]
            out.append(template_text(block) if block.count('{{') == 1 else block)
            k = j
        new = ''.join(out)
        if new == text:
            break
        text = new
    text = re.sub(r'\{\{.*?\}\}', '', text, flags=re.S)
    text = re.sub(r'\[\[(?:File|Image|Category):[^\]]*\]\]', '', text, flags=re.I)
    text = re.sub(r'\[\[[^\]|]*\|([^\]]*)\]\]', r'\1', text)
    text = re.sub(r'\[\[([^\]]*)\]\]', r'\1', text)
    text = re.sub(r'\[https?://\S+ ([^\]]*)\]', r'\1', text)
    text = re.sub(r'<[^>]+>', '', text)
    text = text.replace('&nbsp;', ' ').replace('&#160;', ' ').replace('&amp;', '&')
    text = re.sub(r"'{2,}", '', text)
    text = re.sub(r'^[*#:;]+\s*', '', text, flags=re.M)
    text = re.sub(r'[ \t]+', ' ', text)
    return text.strip()


def clean_name(s):
    """Item names in Bucket rows can carry markup ('#<span ...>Gold</span> [[Bank Upgrade]]')."""
    s = re.sub(r'<[^>]+>', '', s or '')
    s = re.sub(r'\[\[(?:File|Image):[^\]]*\]\]', '', s, flags=re.I)  # item icons
    s = re.sub(r'\[\[[^\]|]*\|([^\]]*)\]\]', r'\1', s)
    s = re.sub(r'\[\[([^\]]*)\]\]', r'\1', s)
    s = re.sub(r'^\s*#', '', s)
    s = re.sub(r'^\$[\w ]+\$\s*', '', s)             # '$c$ Enderman Pet' / '$Rare$ ...': a rarity, see Names.find
    s = re.sub(r'^Enchanted Book &(.+?)&.*$', r'Enchanted Book (\1)', s)
    return re.sub(r'\s+', ' ', s.replace('&nbsp;', ' ')).strip()


def url_of(title):
    return WIKI + '/w/' + urllib.parse.quote(title.replace(' ', '_'), safe='/():,\'')


# ── names -> SkyBlock ids ─────────────────────────────────────────────────
PET_RARITY = {'f': 0, 'a': 1, '9': 2, '5': 3, '6': 4, 'd': 5}       # NEU pet ids end ;0 common .. ;5 mythic


class Names:
    """Item name -> id, from the Codex index first, then infobox ids read off the wiki's own pages."""

    def __init__(self, rows):
        self.by_name = {}
        self.ids = set()
        self.rarity = {}
        for row in rows:
            iid, name, group = row[0], row[1], (row[5] if len(row) > 5 else '')
            if group in ('npc', 'mob'):
                continue
            self.ids.add(iid)
            self.rarity[iid] = (row[3] if len(row) > 3 else '').lower()
            key = self.key(name)
            self.by_name.setdefault(key, []).append(iid)
        self.from_wiki = {}                               # name key -> id, from wiki infoboxes

    @staticmethod
    def key(name):
        return re.sub(r'[^a-z0-9+]+', ' ', re.sub(r'§.', '', name).lower().replace('◆', '')).strip()

    def find(self, name, raw=''):
        """The one id for this name, or None when unknown or ambiguous."""
        # 'Enchanted Book &Smite VI&' -> the book 'Smite VI'
        b = re.match(r'^Enchanted Book [&(](.+?)[&)]', name)
        if b:
            name = b.group(1)
        # '$Rare$ Fishing Exp Boost': one of several rarities of the same item
        r = re.match(r'^\$([A-Za-z ]+)\$\s*(.+)$', raw or '')
        if r and len(r.group(1)) > 1:
            want = r.group(1).lower()
            k2 = self.key(r.group(2))
            pool = self.by_name.get(k2, []) + (self.by_name.get(k2[:-4], []) if k2.endswith(' pet') else [])
            got = [i for i in pool if self.rarity.get(i) == want]
            if len(got) == 1:
                return got[0]
        k = self.key(name)
        m = re.match(r'^\$(\w)\$', raw or '')
        if m and k.endswith(' pet'):                       # a pet drop: '$5$ Enderman Pet' -> ENDERMAN;3
            for iid in self.by_name.get(k[:-4], []) + self.by_name.get(k, []):
                base = iid.split(';')[0]
                cand = '%s;%d' % (base, PET_RARITY.get(m.group(1), 0))
                if cand in self.ids:
                    return cand
        if k in self.from_wiki:
            return self.from_wiki[k]
        got = self.by_name.get(k) or self.by_name.get(k + ' i') or []
        if len(got) == 1:
            return got[0]
        if len(got) > 1:
            # several NEU items share the name (skins per variant, old ids...): keep the plain one if there is one
            plainest = [i for i in got if not re.search(r'[;:]|_(SKIN|PERSONALITY)', i)]
            return plainest[0] if len(plainest) == 1 else None
        return None


def infobox_id(text):
    m = re.search(r'\{\{\s*Infobox/[^|}]*\|(?:[^{}]|\{\{[^{}]*\}\})*?\|\s*id\s*=\s*([A-Z0-9_:;\-]+)', text, re.S)
    return m.group(1) if m else None


def obtaining(text):
    """The plain text of a page's '== Obtaining ==' section (first two sentences), or ''."""
    m = re.search(r'^==\s*(Obtaining|Obtainment|How to obtain|Acquisition)\s*==\s*$', text, re.M | re.I)
    if not m:
        return ''
    rest = text[m.end():]
    end = re.search(r'^==[^=]', rest, re.M)
    sec = rest[:end.start()] if end else rest
    # sub-headings become "Heading: "; tables are dropped (the Bucket tables above already cover those)
    sec = re.sub(r'^\{\|.*?^\|\}', '', sec, flags=re.S | re.M)
    sec = re.sub(r'^===+\s*(.*?)\s*===+\s*$', r'\1:', sec, flags=re.M)
    lines = [plain(l) for l in sec.split('\n')]
    # (potion pages: the "Modifying" note is about every potion, not how to get this one)
    lines = [l for l in lines if l and not l.endswith(':') and len(l) > 12 and not l.startswith('Certain brewing ingredients')]
    lines = [re.sub(r'\s+([.,;:])', r'\1', l) for l in lines]      # an icon template we dropped left a space
    txt = ' '.join(lines)
    sentences = re.split(r'(?<=[.!?])\s+', txt)
    txt = ' '.join(sentences[:2]).strip()
    return txt[:320] + ('...' if len(txt) > 320 else '')


def parse_cost(text, names):
    """'5000000 Coins, 1 Enchanted Gold Block' -> ['SKYBLOCK_COIN:5000000', 'ENCHANTED_GOLD_BLOCK:1'] (None if any part
    can't be named: then only the text is shown)."""
    out = []
    for part in re.split(r',\s*', plain(text or '')):
        m = re.match(r'^([\d.,]+)\s*([kmb]?)\s+(.+)$', part.strip(), re.I)
        if not m:
            return None
        n = float(m.group(1).replace(',', '')) * {'': 1, 'k': 1e3, 'm': 1e6, 'b': 1e9}[m.group(2).lower()]
        what = m.group(3).strip()
        iid = 'SKYBLOCK_COIN' if what.lower() in ('coins', 'coin') else names.find(re.sub(r's$', '', what)) or names.find(what)
        if not iid:
            return None
        out.append('%s:%s' % (iid, int(n) if n == int(n) else n))
    return out or None


# ── main ───────────────────────────────────────────────────────────────────
def main():
    wiki = json.loads(WIKI_JSON.read_text(encoding='utf-8'))
    index = json.loads(INDEX.read_text(encoding='utf-8'))['items']
    recipes = json.loads(RECIPES.read_text(encoding='utf-8'))
    names = Names(index)
    npc_by_name = {}
    for nid, n in (recipes.get('npcs') or {}).items():
        npc_by_name.setdefault(Names.key(n.get('name') or ''), nid)
    mob_by_name = {}
    for mid, m in (recipes.get('mobs') or {}).items():
        mob_by_name.setdefault(Names.key(m.get('name') or ''), mid)

    print('reading the wiki tables...')
    mob_rows = bucket('mob_drops', ['page_name', 'json'])
    merch_rows = bucket('merchant', ['page_name', 'merchant', 'item', 'amount', 'enchant', 'cost', 'stock', 'requirement'])
    event_rows = bucket('event_shop', ['page_name', 'name', 'event_name', 'event_year', 'event_silver_cost', 'rank_purchase_requirement'])
    fire_rows = bucket('fire_sales', ['page_name', 'name', 'date', 'gems_cost', 'stock'])
    season_rows = bucket('seasonal_bundles', ['page_name', 'name', 'bundle_season', 'bundle_year', 'gems_cost'])
    reward_rows = bucket('reward_bundles', ['page_name', 'name', 'event', 'year_added', 'ranks'])
    taylor_rows = bucket('taylors_collection', ['page_name', 'name', 'gems_cost'])
    cosm_rows = bucket('cosmetic_miscellaneous_sources', ['page_name', 'source'])

    # Every name the tables use: the ones the index can't name get looked up on the wiki (infobox id)
    wanted = set()
    for r in mob_rows:
        for d in json.loads(r['json']).get('drops') or []:
            wanted.add(clean_name(d.get('name')))
    for r in merch_rows:
        wanted.add(clean_name(r.get('item')))
    for rows in (event_rows, fire_rows, season_rows, reward_rows, taylor_rows):
        wanted.update(clean_name(r.get('name')) for r in rows)
    wanted.update(clean_name(r.get('page_name')) for r in cosm_rows)
    unknown = sorted(n for n in wanted if n and not names.find(n))
    # Items with no recipe at all: their own page may say how to get them (and confirms their wiki name)
    # (rows this script made last time don't count: otherwise a re-run would think those items are fine and drop them)
    have = {i for i, rs in recipes['items'].items()
            if any(r.get('src') != 'wiki' or r.get('type') not in OWN_ROW_TYPES for r in rs)}
    missing = [row for row in index if row[0] not in have and (row[5] if len(row) > 5 else '') not in ('npc', 'mob')]
    print('names to look up on the wiki:', len(unknown), '| items with no recipe:', len(missing))
    pages = page_texts(unknown + [clean_name(row[1]) for row in missing])
    found = {}
    for asked, (title, text) in pages.items():
        iid = infobox_id(text)
        if iid and iid in names.ids:
            found[Names.key(asked)] = iid
    # An id that several different names point at is a shared page (every potion's infobox says POTION): don't use it
    shared = {i for i, n in collections.Counter(found.values()).items() if n > 1}
    names.from_wiki.update({k: i for k, i in found.items() if i not in shared and i != 'POTION'})

    by_item = {}

    def add(iid, row):
        if iid:
            by_item.setdefault(iid, []).append(row)

    # 1. Mob drops (bosses, slayers, dungeon mobs, sea creatures...)
    drops = []
    for r in mob_rows:
        j = json.loads(r['json'])
        mob = clean_name(j.get('source') or r['page_name'])
        page = j.get('link') or r['page_name']
        for d in j.get('drops') or []:
            nm = clean_name(d.get('name'))
            iid = names.find(nm, d.get('name'))
            chance = ', '.join(plain(c).rstrip('*') for c in (d.get('chance') or []) if c and c != '?')
            count = ', '.join(plain(c) for c in (d.get('count') or []) if c and c != '?')
            row = {'id': iid, 'name': nm, 'mob': mob, 'mob_page': page, 'level': j.get('level') or '', 'count': count, 'chance': chance}
            if j.get('variant'):
                row['variant'] = j['variant']
            if d.get('requirement'):
                row['req'] = plain(d['requirement'])
            drops.append(row)
            if iid:
                o = {'type': 'drop', 'mob': mob + (' (%s)' % j['variant'] if j.get('variant') else ''), 'chance': chance,
                     'amount': count, 'url': url_of(page)}
                mid = mob_by_name.get(Names.key(mob))
                if mid:
                    o['mobId'] = mid
                if row.get('req'):
                    o['req'] = row['req']
                add(iid, o)

    # 2. NPC shops
    merch = []
    for r in merch_rows:
        nm = clean_name(r.get('item'))
        iid = names.find(nm)
        if r.get('enchant'):                              # an enchanted book: the row's item is just "Enchanted Book"
            nm = clean_name(r['enchant'])
            iid = names.find(nm)
        npc = npc_by_name.get(Names.key(r.get('merchant') or r.get('page_name') or ''))
        cost = parse_cost(r.get('cost'), names)
        row = {'id': iid, 'name': nm, 'merchant': clean_name(r.get('merchant') or r.get('page_name')), 'npc': npc,
               'cost': cost, 'cost_text': re.sub(r'\d{4,}', lambda m: '{:,}'.format(int(m.group())), plain(r.get('cost') or '')), 'stock': plain(r.get('stock') or ''),
               'req': plain(r.get('requirement') or '')}
        # Rusty only sells back things you've had before: a real shop recipe would make the planners think
        # anyone can buy it, so that one is said in words instead
        buy_back = row['req'].lower().startswith('already unlocked')
        if buy_back:
            row['req'] = "only if you've had it before"

        merch.append(row)
        if iid:
            if buy_back:
                o = {'type': 'wiki', 'text': '%s sells it back for %s, but only if you have had it before.' % (row['merchant'], row['cost_text'] or '?')}
            elif npc and cost:
                o = {'type': 'npc', 'npc': npc, 'inputs': cost}
            else:                                         # NPC not on our map or cost we can't name: say it in words
                o = {'type': 'wiki', 'text': 'Sold by %s for %s.' % (row['merchant'], row['cost_text'] or '?')}
            if row['req'] and not buy_back:
                o['req'] = row['req']
            o['url'] = url_of(r.get('page_name') or row['merchant'])
            add(iid, o)

    # 3. Everything else, as a sentence
    other = []

    def say(name, how, page):
        iid = names.find(name)
        other.append({'id': iid, 'name': name, 'how': how, 'url': url_of(page)})
        add(iid, {'type': 'wiki', 'text': how, 'url': url_of(page)})

    for r in event_rows:
        cost = ' for %s silver' % r['event_silver_cost'] if r.get('event_silver_cost') else ''
        rank = ' (needs %s)' % r['rank_purchase_requirement'] if r.get('rank_purchase_requirement') else ''
        say(clean_name(r['name']), '%s event shop %s%s%s.' % (r.get('event_name') or '', r.get('event_year') or '', cost, rank), r['page_name'])
    for r in fire_rows:
        say(clean_name(r['name']), 'Fire Sale in the gem shop (%s): %s gems, %s made.' % (r.get('date') or '?', r.get('gems_cost') or '?', r.get('stock') or '?'), 'Fire Sales')
    for r in season_rows:
        say(clean_name(r['name']), '%s %s seasonal bundle in the gem shop: %s gems.' % (r.get('bundle_season') or '', r.get('bundle_year') or '', r.get('gems_cost') or '?'), r['page_name'])
    for r in reward_rows:
        ranks = ', '.join(r.get('ranks') or [])
        say(clean_name(r['name']), '%s reward bundle (%s)%s.' % (r.get('event') or 'Event', r.get('year_added') or '?', ', ranks ' + ranks if ranks else ''), r['page_name'])
    for r in taylor_rows:
        say(clean_name(r['name']), "Taylor's Collection in the gem shop: %s gems." % (r.get('gems_cost') or '?'), r['page_name'])
    for r in cosm_rows:
        say(clean_name(r['page_name']), plain(r.get('source') or ''), r['page_name'])

    # 4. Items still with nothing: the "Obtaining" section of their own page
    for row in missing:
        iid = row[0]
        if iid in by_item:
            continue
        hit = pages.get(clean_name(row[1]))
        if not hit:
            continue
        title, text = hit
        if infobox_id(text) not in (None, iid) and not names.from_wiki.get(Names.key(row[1])) == iid:
            continue                                      # that page is about another item with the same name
        how = obtaining(text)
        if how:
            other.append({'id': iid, 'name': row[1], 'how': how, 'url': url_of(title)})
            add(iid, {'type': 'wiki', 'text': how, 'url': url_of(title)})

    # 5. Trophy fish / frogs and attribute shards: our own data files (also copied from the wiki) already say how
    trophy = json.loads((ROOT / 'data' / 'trophy.json').read_text(encoding='utf-8'))
    tier_of = re.compile(r'^(.*)_(BRONZE|SILVER|GOLD|DIAMOND)$')
    trophy_by_name = {}
    for kind, label in (('fish', 'Trophy Fishing'), ('frogs', 'Trophy Frog catching')):
        block = trophy.get(kind) or {}
        for f in block.get('list') or []:
            trophy_by_name[Names.key(f.get('name') or '')] = (f, label, block.get('island') or '')
    shards = json.loads((ROOT / 'data' / 'shards.json').read_text(encoding='utf-8')).get('shards') or []
    shard_by_name = {Names.key(s.get('name') or ''): s for s in shards}

    def hunt_text(s):
        """shards.json "hunt" is coloured lines ([[text, colour], ...] per line): join them into one sentence."""
        lines = [''.join(p[0] for p in line).strip().lstrip('- ').strip() for line in s.get('hunt') or []]
        return ' '.join(l for l in lines if l)

    for row in missing:
        iid, name = row[0], row[1]
        if iid in by_item:
            continue
        m = tier_of.match(iid)
        if m and (row[4] if len(row) > 4 else '') == 'Trophy':
            hit = trophy_by_name.get(Names.key(re.sub(r'\s+(BRONZE|SILVER|GOLD|DIAMOND)$', '', name)))
            if hit:
                f, label, island = hit
                how = '%s tier, from %s on the %s. Where: %s. %s' % (m.group(2).title(), label, island,
                                                                    (f.get('where') or '?').rstrip('.'), f.get('how') or '')
                how = re.sub(r'\s+', ' ', how).strip()
                page = f.get('name') or label
                other.append({'id': iid, 'name': name, 'how': how, 'url': url_of(page)})
                add(iid, {'type': 'wiki', 'text': how, 'url': url_of(page)})
                continue
        if iid.startswith('ATTRIBUTE_SHARD_'):
            s = shard_by_name.get(Names.key(re.sub(r'\s+Shard$', '', name)))
            how = s and hunt_text(s)
            if how:
                url = s.get('wiki') or url_of(name)
                other.append({'id': iid, 'name': name, 'how': how, 'url': url})
                add(iid, {'type': 'wiki', 'text': how, 'url': url})

    # 6. Still nothing: try the page of the item's family ('Strength VII Potion' -> 'Strength Potion',
    #    'Campfire God Badge II' -> 'Campfire God Badge', 'Red 5th Anniversary Balloon Hat' -> '5th Anniversary
    #    Balloon Hat', a pet 'Kuudra' -> 'Kuudra Pet'). These pages cover every level/colour of the item.
    COLOURS = r'(white|orange|magenta|light blue|yellow|lime|pink|gray|grey|light gray|cyan|purple|blue|brown|green|red|black|gold|aqua)'

    def family(row):
        name, kind = re.sub(r'^◆\s*', '', row[1]), (row[4] if len(row) > 4 else '')
        out = []
        if kind == 'Pet':
            out.append(name + ' Pet')
        no_level = re.sub(r'\s+[IVX]+(\s+Potion)?$', lambda m: m.group(1) or '', name)
        out.append(no_level)
        out.append(re.sub(r'^' + COLOURS + r'\s+', '', no_level, flags=re.I))
        out.append(re.sub(r'\s+Animated\b', '', out[-1]))
        return [t for t in dict.fromkeys(out) if t and t != name]

    # (not potions: the potion page's text is about brewing levels I-V, not where a level like VII comes from)
    left = [row for row in missing if row[0] not in by_item and (row[5] if len(row) > 5 else '') != 'cosmetic'
            and not row[0].endswith('_CREATURE') and not row[0].startswith('POTION_')]
    fam_pages = page_texts([t for row in left for t in family(row)])
    for row in left:
        for t in family(row):
            hit = fam_pages.get(t)
            how = hit and obtaining(hit[1])
            if how:
                other.append({'id': row[0], 'name': row[1], 'how': how, 'url': url_of(hit[0])})
                add(row[0], {'type': 'wiki', 'text': how, 'url': url_of(hit[0])})
                break

    # Write: our three types replace their old copies; hand-made by_item rows stay as they were
    types = wiki.setdefault('types', {})
    types['mob_drops'] = {'source': WIKI + '/w/Bucket:Mob_drops',
                          'note': "Every mob and boss page's drop table on the wiki (chance without Magic Find).",
                          'drops': drops}
    types['merchants'] = {'source': WIKI + '/w/Bucket:Merchant', 'note': 'Every NPC shop table on the wiki.', 'items': merch}
    types['other'] = {'source': WIKI, 'note': "Event shops, gem shop sales and bundles, and the Obtaining section of an item's own page.",
                      'items': other}
    old = wiki.get('by_item') or {}
    merged = {}
    for iid, rows in old.items():
        keep = [r for r in rows if not r.get('auto')]
        if keep:
            merged[iid] = keep
    for iid, rows in by_item.items():
        seen = set()
        for r in rows:
            sig = json.dumps(r, sort_keys=True)
            if sig in seen:
                continue
            seen.add(sig)
            r['auto'] = 1                                 # made by this script (re-runs replace these rows)
            merged.setdefault(iid, []).append(r)
    wiki['by_item'] = dict(sorted(merged.items()))
    WIKI_JSON.write_text(json.dumps(wiki, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    named = lambda rows: sum(1 for x in rows if x['id'])
    print('mob drops %d (%d named), shop items %d (%d named), other %d (%d named); items with a wiki source now %d'
          % (len(drops), named(drops), len(merch), named(merch), len(other), named(other), len(by_item)))


if __name__ == '__main__':
    sys.exit(main())
