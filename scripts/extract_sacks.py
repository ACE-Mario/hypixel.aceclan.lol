"""Build data/sacks.json: every sack, what it holds and how many of each item, per size.

Usage: python -I scripts/extract_sacks.py <NotEnoughUpdates-REPO checkout> [--no-wiki]

Sources:
  * NEU constants/sacks.json: what each kind of sack holds.
  * NEU items/*_SACK.json: the sack's own "Capacity: 20,160 of each item" line, for every size.
  * Community wiki (hypixelskyblock.minecraft.wiki), sack pages: what the Beginner sacks hold (NEU doesn't list them
    apart), and a cross-check of NEU's capacities and contents. Differences are printed, NEU wins. When the wiki can't
    be reached, the Beginner lists from the last sacks.json are kept.

Output: {v, pocket: {id, add, max}, size: {stack, steps}, families: [{id, name, items, prefix?, pool?, sacks: [{id,
name, size, cap, items?}]}]}. Sacks go smallest first. "items" on a sack: it holds only these (Beginner sacks), and its
capacity doesn't add up with the family's other sizes. "prefix": the API's ids start with this (runes). "pool": these
items share one capacity, each weighing this much (ROUGH_RUBY_GEM 1, FLAWED_RUBY_GEM 80...).
The mod bundles a copy (assets/aceclan/sacks.json) for when the site can't be reached.
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'sacks.json')
API = 'https://hypixelskyblock.minecraft.wiki/api.php'
UA = {'User-Agent': 'ace-hypixel-site-builder'}
SIZES = ['BEGINNER', 'SMALL', 'MEDIUM', 'LARGE']
CAP = re.compile(r'Capacity: ([\d,]+)')
# NEU's list has no contents for the Rune Sack; the API counts runes as RUNE_<TYPE>_<LEVEL>.
PREFIX = {'RUNE_SACK': 'RUNE_'}
# A Gemstone Sack's capacity is shared by one gem's Rough, Flawed and Fine ones, weighing 1, 80 and 6,400 (wiki).
POOL = {'GEMSTONE': {'ROUGH_': 1, 'FLAWED_': 80, 'FINE_': 6400}}
# Pocket Sack-in-a-Sack: +200% of the sack's own capacity each, at most 3 per sack (wiki). Sack Size attribute: +1%
# per level; steps = shards fused in for each level of an Epic shard (same table as the Shards page).
POCKET = {'id': 'POCKET_SACK_IN_A_SACK', 'add': 2, 'max': 3}
SIZE_ATTR = {'stack': 'sack_size', 'steps': [1, 1, 2, 2, 3, 3, 4, 4, 5, 7]}


def plain(s):
    return ''.join(c for c in re.sub('§.', '', s or '') if not 0xE000 <= ord(c) <= 0xF8FF).strip()


def wiki_rows():
    """{sack name: (capacity, [item names])} from every {{Sack Items Row}} on the sack pages."""
    def api(q):
        req = urllib.request.Request(API + '?' + urllib.parse.urlencode(dict(q, format='json', formatversion=2)), headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    titles = [p['title'] for p in api({'action': 'query', 'list': 'embeddedin', 'eititle': 'Template:Sack Items Row',
                                       'eilimit': 500, 'einamespace': 0})['query']['embeddedin']]
    out = {}
    for i in range(0, len(titles), 50):
        for p in api({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main',
                      'titles': '|'.join(titles[i:i + 50])})['query']['pages']:
            if not p.get('revisions'):
                continue
            text = p['revisions'][0]['slots']['main']['content']
            for row in re.split(r'\{\{\s*Sack Items Row', text)[1:]:
                f = dict(re.findall(r'\|\s*(sack\d?|capacity\d?)\s*=\s*([^\n|]*)', row))
                m = re.search(r'\|\s*items\s*=(.*?)(?:\n\s*\}\}|\n\s*\|)', row, re.S)
                items = [x.strip() for x in (m.group(1) if m else '').split('*') if x.strip()]
                for n in ['', '2', '3', '4', '5']:
                    cap = f.get('capacity' + n, '').replace(',', '').strip()
                    if f.get('sack' + n) and cap.isdigit():
                        out[f['sack' + n].strip()] = (int(cap), items)
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    neu = args[0]

    def item(iid):
        try:
            with open(os.path.join(neu, 'items', iid.replace(':', '-') + '.json'), encoding='utf-8') as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def capacity(d):
        for line in (d or {}).get('lore') or []:
            m = CAP.search(plain(line))
            if m:
                return int(m.group(1).replace(',', ''))
        return None

    with open(os.path.join(neu, 'constants', 'sacks.json'), encoding='utf-8') as f:
        kinds = json.load(f)['sacks']
    old = {}
    if os.path.exists(OUT):
        with open(OUT, encoding='utf-8') as f:
            old = {s['id']: s['items'] for fam in json.load(f)['families'] for s in fam['sacks'] if s.get('items')}
    wiki = {}
    if '--no-wiki' not in sys.argv:
        try:
            wiki = wiki_rows()
        except (OSError, ValueError, KeyError) as e:
            print('wiki not reachable, keeping the old Beginner lists:', e)

    families, notes, seen = [], [], set()
    for kind in kinds.values():
        top = kind['item']
        base = re.sub('^LARGE_', '', top)
        ids = [s + '_' + base for s in SIZES] if top.startswith('LARGE_') else [top]
        sacks = []
        for iid in ids:
            d = item(iid)
            cap = capacity(d)
            if not cap:
                if iid == top:
                    notes.append('%s has no capacity line: left out' % iid)
                continue
            seen.add(iid)
            size = iid.split('_')[0].capitalize() if len(ids) > 1 else 'Large'
            sacks.append({'id': iid, 'name': plain(d['displayname']), 'size': size, 'cap': cap})
        if not sacks:
            continue
        items = list(dict.fromkeys(kind['contents']))
        if len(sacks) == 1:
            sacks[0]['size'] = ''
        fam = {'id': base.replace('_SACK', ''), 'name': re.sub('^Large ', '', sacks[-1]['name']), 'items': items}
        if top in PREFIX:
            fam['prefix'] = PREFIX[top]
        if fam['id'] in POOL:
            fam['pool'] = POOL[fam['id']]
        if not items and top not in PREFIX:
            notes.append('%s: NEU lists nothing in it' % top)
        names = {}
        for i in items:
            d = item(i)
            if d:
                names[plain(d.get('displayname')).lower()] = i
        for s in sacks:
            w = wiki.get(s['name'])
            if w and w[0] != s['cap']:
                notes.append('%s: capacity %d in NEU, %d on the wiki' % (s['name'], s['cap'], w[0]))
            if s['size'] == 'Beginner':
                got = [names[n.lower()] for n in w[1] if n.lower() in names] if w else old.get(s['id'])
                if w:
                    notes += ['%s: the wiki\'s "%s" is not in NEU\'s %s' % (s['name'], n, fam['name'])
                              for n in w[1] if n.lower() not in names]
                if got:
                    s['items'] = got
                else:
                    notes.append('%s: what it holds is unknown, left out' % s['name'])
                    s['cap'] = 0
            elif w and w[1] and items:
                a, b = set(names), {n.lower() for n in w[1]}
                if a != b and s is sacks[-1]:
                    notes.append('%s: only in NEU %s, only on the wiki %s' % (s['name'], sorted(a - b), sorted(b - a)))
            elif wiki and not w and s is sacks[-1]:
                notes.append('%s: no table on the wiki' % s['name'])
        fam['sacks'] = [s for s in sacks if s['cap']]
        families.append(fam)
    for f in sorted(os.listdir(os.path.join(neu, 'items'))):
        iid = f[:-5]
        if iid.endswith('_SACK') and iid not in seen and 'Sack' in plain((item(iid) or {}).get('displayname')):
            notes.append('%s is not in NEU\'s sacks.json%s' % (iid, '' if capacity(item(iid)) else ' (and has no capacity line)'))
    families.sort(key=lambda f: f['name'])
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump({'v': 1, 'source': 'NotEnoughUpdates-REPO constants/sacks.json and item lore; Beginner sacks from hypixelskyblock.minecraft.wiki',
                   'pocket': POCKET, 'size': SIZE_ATTR, 'families': families}, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    for n in notes:
        print('note:', n)
    print(len(families), 'kinds,', sum(len(f['sacks']) for f in families), 'sacks ->', os.path.relpath(OUT, ROOT))


main()
