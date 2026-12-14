"""Builds data/shop_reqs.json: what you have to do before an NPC will sell you something.

NEU's npc_shop recipes only say what an item costs, not what unlocks it. Jake, for example, only sells Hardened Wood
after you bring him an Oasis Sheep, and Rosetta wants a Combat level. The community wiki lists that on every shop
page ({{Merchant Item|item=...|requirement=...}}), so this reads every page that uses that template.

Output: {"source": ..., "reqs": {NPC_ID: {ITEM_ID: "plain text requirement"}}}
Only items that data/recipes.json already sells from that NPC are kept (that's how names become ids without
guessing). Then the requirements are written onto those npc recipes in data/recipes.json as "req" (the field crafts
and forges already use), so the Codex and the mod show them. extract_recipes.py re-applies this file on every rebuild.

Run:  python -I scripts/extract_shop_reqs.py
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = 'https://hypixelskyblock.minecraft.wiki/api.php'
RECIPES = os.path.join(ROOT, 'data', 'recipes.json')
OUT = os.path.join(ROOT, 'data', 'shop_reqs.json')
UA = {'User-Agent': 'ace-hypixel-site-builder'}


def api(q):
    q = dict(q, format='json')
    req = urllib.request.Request(API + '?' + urllib.parse.urlencode(q), headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def shop_pages():
    titles, cont = [], {}
    while True:
        d = api(dict({'action': 'query', 'list': 'embeddedin', 'eititle': 'Template:Merchant Item',
                      'eilimit': 500, 'einamespace': 0}, **cont))
        titles += [p['title'] for p in d['query']['embeddedin']]
        if 'continue' not in d:
            break
        cont = d['continue']
    pages = {}
    for i in range(0, len(titles), 50):
        d = api({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main', 'formatversion': 2,
                 'titles': '|'.join(titles[i:i + 50])})
        for p in d['query']['pages']:
            if p.get('revisions'):
                pages[p['title']] = p['revisions'][0]['slots']['main']['content']
    return pages


def templates(text, name):
    """Every {{name|...}} in text (nested braces kept), as the inside text."""
    out, i = [], 0
    pat = re.compile(r'\{\{\s*' + re.escape(name) + r'\s*\|', re.I)
    while True:
        m = pat.search(text, i)
        if not m:
            return out
        depth, j = 0, m.start()
        while j < len(text):
            if text.startswith('{{', j):
                depth += 1
                j += 2
            elif text.startswith('}}', j):
                depth -= 1
                j += 2
                if depth == 0:
                    break
            else:
                j += 1
        out.append(text[m.end():j - 2])
        i = j


def fields(inner):
    """Top-level a=b fields of a template body."""
    parts, depth, cur = [], 0, ''
    k = 0
    while k < len(inner):
        two = inner[k:k + 2]
        if two in ('{{', '[['):
            depth += 1
            cur += two
            k += 2
            continue
        if two in ('}}', ']]'):
            depth -= 1
            cur += two
            k += 2
            continue
        if inner[k] == '|' and depth == 0:
            parts.append(cur)
            cur = ''
        else:
            cur += inner[k]
        k += 1
    parts.append(cur)
    out = {}
    for p in parts:
        if '=' in p:
            a, b = p.split('=', 1)
            out[a.strip().lower()] = b.strip()
    return out


def plain(t):
    """Wikitext requirement -> one short line of plain text."""
    t = re.sub(r'<ref[^>]*/>|<ref[^>]*>.*?</ref>|<!--.*?-->', '', t, flags=re.S)
    t = re.sub(r'<br\s*/?>', ', ', t)
    t = re.sub(r'<[^>]+>', '', t)
    for _ in range(6):
        t = re.sub(r'\{\{\s*Skill\s*\|\s*([^{}|]+?)\s*\|\s*([^{}|]+?)\s*\}\}', r'\1 \2', t, flags=re.I)
        t = re.sub(r'\{\{\s*Coll\s*\|\s*([^{}|]+?)\s*\}\}',
                   lambda m: m.group(1) + ('' if 'slayer' in m.group(1).lower() else ' Collection'), t, flags=re.I)
        t = re.sub(r'\{\{\s*Hot([MF])\s*\|\s*([^{}|]+?)\s*\}\}', lambda m: 'Hot' + m.group(1).upper() + ' ' + m.group(2), t, flags=re.I)
        t = re.sub(r'\{\{\s*Heart of the (Mountain|Forest)\s*\|\s*([^{}|]+?)\s*\}\}',
                   lambda m: ('HotM ' if m.group(1).lower() == 'mountain' else 'HotF ') + m.group(2), t, flags=re.I)
        t = re.sub(r'\{\{\s*Reputation\s*\|\s*([^{}|]+?)\s*\|\s*([^{}|]+?)\s*\}\}', r'\2 \1 Reputation', t, flags=re.I)
        t = re.sub(r'\{\{\s*BingoText\s*\|\s*(\d+)\s*\}\}', r'Bingo rank \1', t, flags=re.I)
        t = re.sub(r'\{\{\s*Faction\s*\|\s*([^{}|]+?)\s*(?:\|[^{}]*)?\}\}', r'\1 faction', t, flags=re.I)
        t = re.sub(r'\{\{\s*Stat\s*\|\s*([^{}|]+?)\s*(?:\|([^{}|]*))?\}\}', lambda m: ((m.group(2) or '') + ' ' + m.group(1)).strip(), t, flags=re.I)
        # anything else: keep its first argument ({{Green|3}}, {{MobSprite|Sheep}}, {{Item|X}}, {{AN|perk}} ...)
        t = re.sub(r'\{\{\s*[^{}|]+\|\s*([^{}|]*?)\s*(?:\|[^{}]*)?\}\}', r'\1', t)
        t = re.sub(r'\{\{[^{}]*\}\}', '', t)
    t = re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]', r'\1', t)
    t = re.sub(r"'''?", '', t)
    t = re.sub(r'\s+', ' ', t).strip(' ,.')
    return t


def norm(s):
    s = re.sub(r'\s*\((?:rift\s*)?npc\)|\s*\(rift\)', '', s, flags=re.I)
    return re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()


SKIP = re.compile(r'^(already unlocked|none|n/?a|-|always)\b', re.I)


def main():
    with open(RECIPES, encoding='utf-8') as f:
        doc = json.load(f)
    names = {k: (v[1] if isinstance(v, list) else str(v)) for k, v in doc['names'].items()}
    # what each NPC sells, by normalised name: NPC_ID -> {name: {ITEM_ID}}
    sells = {}
    for out_id, lst in doc['items'].items():
        for r in lst:
            if r.get('type') == 'npc' and r.get('npc'):
                sells.setdefault(r['npc'], {}).setdefault(norm(names.get(out_id, out_id)), set()).add(out_id)
    npc_by_name = {}
    for nid, n in doc['npcs'].items():
        npc_by_name.setdefault(norm(n.get('name') or nid), []).append(nid)

    pages = shop_pages()
    found, clash = {}, set()
    for title, text in sorted(pages.items()):
        cands = [n for n in npc_by_name.get(norm(title), []) if n in sells]
        if not cands:
            continue
        for inner in templates(text, 'Merchant Item'):
            f = fields(inner)
            req = plain(f.get('requirement', ''))
            item = plain(f.get('item', ''))
            if not req or not item or SKIP.match(req):
                continue
            for nid in cands:
                for iid in sells[nid].get(norm(item), ()):
                    key = (nid, iid)
                    if key in found and found[key] != req:
                        clash.add(key)     # sold twice with different unlocks: don't guess which is which
                    found[key] = req
    reqs = {}
    for (nid, iid), req in sorted(found.items()):
        if (nid, iid) not in clash:
            reqs.setdefault(nid, {})[iid] = req
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'source': 'hypixelskyblock.minecraft.wiki, pages using Template:Merchant Item', 'reqs': reqs},
                  f, ensure_ascii=False, indent=0, sort_keys=True)
    n = apply(doc, reqs)
    with open(RECIPES, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
    print('shop pages', len(pages), 'npcs', len(reqs), 'requirements', sum(len(v) for v in reqs.values()),
          'skipped (clash)', len(clash), 'recipes updated', n)


def apply(doc, reqs):
    """Put "req" on the matching npc recipes of a recipes.json doc. Used by extract_recipes.py too."""
    n = 0
    for out_id, lst in doc['items'].items():
        for r in lst:
            if r.get('type') == 'npc':
                req = reqs.get(r.get('npc'), {}).get(out_id)
                if req and r.get('req') != req:
                    r['req'] = req
                    n += 1
    return n


if __name__ == '__main__':
    sys.exit(main())
