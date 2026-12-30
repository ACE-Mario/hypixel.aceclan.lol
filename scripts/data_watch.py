"""Keep hypixel.aceclan.lol's SkyBlock data up to date by itself.

Watches the places the site's data comes from, and when one of them changes it rebuilds the files that depend on
it with the normal scripts/extract_*.py builders, catches renamed items, checks the result and publishes it:

  Sources                                    Rebuilds
  NotEnoughUpdates-REPO (git)                recipes, lore, Codex, minions, forge, pets, HotM/HotF, progress, shards
  Hypixel items list (api.hypixel.net)       museum, accessories, new item icons (+ official-name renames)
  Community wiki (hypixelskyblock...wiki)    minion_calc (Module:Minion/Data), powers, visitors, bingo
  SkyHanni-REPO (git)                        island_graphs, visitors (Garden.json), bingo tips
  SkyShards (git)                            shards + fusion

Renames: an item id that disappears while a near-identical one appears (MINE_MERCHANT_NPC -> MINING_MERCHANT_NPC,
GOLD_GOLEM;8 -> GOLD_GOLEM;7) is an id rename. Every id rename is written to data/renames.json (the Codex sends old
links to the new page) and replaced in the hand-written files (data/max/*.json, data/codex/wiki.json and the quoted
ids in HAND_FILES below). A name change on the same id (Infinileap -> InfiniLeap) is listed in data/renames.json and
fixed in Max a Stat step names and text.

Hand-checked pages: Max a Stat files, greenhouse/data.js and data/codex/wiki.json were copied from wiki pages by
hand (data/trophy.json too). When one of those pages is edited the job can't rebuild them, so it lists them under "review" in
data/auto_update.json and the status file (nothing is changed).

Checks before anything is published: every changed .json parses, no data file shrinks by more than SHRINK
(recipes names must keep 97%), scripts/check_max.py has no new errors, and the node tests in scripts/test_*.js
pass. If any check fails, nothing is pushed, the failure goes to Jerry's Errors tab and the next run tries again.
New check_max warnings (a Max a Stat step uses an item that's gone) don't stop the update: they're listed in the
commit message and data/auto_update.json for a person to fix.

The job works in its own clone (work folder, never the live checkout the PC auto deploy pulls into), commits as
"ACE data watch" and pushes to main (publish "main", the default) or to the data-update branch (publish "branch").

usage:
  python scripts/data_watch.py --check          what changed since the last run (fetches, builds nothing)
  python scripts/data_watch.py --once           one full run: check, rebuild what changed, test, publish
  python scripts/data_watch.py --loop           run every interval_hours (default 6) until stopped
  options: --all (rebuild everything) --no-publish (commit in the work clone only) --repo PATH (use that
           checkout instead of the work clone; never pushes) --config FILE --work DIR --quiet

Settings come from data_watch.json in the work folder (or --config): see DEFAULTS. State, log and the latest
status are kept in the work folder: state.json, data-watch.log, status.json.
Runs on Python 3.8+ with git on PATH; node is optional (tests are skipped without it).
"""
import argparse
import datetime
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import traceback
import urllib.parse
import urllib.request

if os.name == 'nt':
    # The startup shortcut runs this with pythonw (no console), so every git/node/python call would open its own
    # command prompt window. Run them all hidden unless a call asks for something else.
    _popen_init = subprocess.Popen.__init__

    def _hidden_popen_init(self, *args, **kwargs):
        kwargs.setdefault('creationflags', subprocess.CREATE_NO_WINDOW)
        _popen_init(self, *args, **kwargs)

    subprocess.Popen.__init__ = _hidden_popen_init

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {'User-Agent': 'ace-hypixel-data-watch/1.0'}
WIKI_API = 'https://hypixelskyblock.minecraft.wiki/api.php'
HYPIXEL_ITEMS = 'https://api.hypixel.net/v2/resources/skyblock/items'
# Builders open data files with a plain open(): on Windows that means cp1252, which breaks on the UTF-8 data.
# Children run with -X utf8 (UTF-8 mode; -I ignores PYTHONUTF8) so they read and write UTF-8 by default.


def child_env():
    """Environment for the builder scripts: UTF-8 on stdout too, so a print of an item name can't crash a step."""
    return dict(os.environ, PYTHONIOENCODING='utf-8')


DEFAULTS = {
    'repo_url': 'https://github.com/ACE-Mario/hypixel.aceclan.lol.git',
    'branch': 'main',
    'publish': 'main',              # main | branch | none
    'publish_branch': 'data-update',
    'interval_hours': 6,
    'report_url': 'http://127.0.0.1:5000/errors/report',   # Jerry's Errors tab ('' = off)
    'git_name': 'ACE data watch',
    'git_email': 'data-watch@aceclan.lol',
    'step_timeout': 1500,           # seconds one builder may take (fetch_icons on a fresh clone is the slow one)
}
SHRINK = 0.8   # a data file that comes out smaller than 80% of before is treated as a broken build, not an update

# name -> how to fingerprint it. git sources: fingerprint = HEAD, or the tree hashes of `paths` when given (so a
# commit elsewhere in a big repo doesn't count).
GIT_SOURCES = {
    'neu': {'url': 'https://github.com/NotEnoughUpdates/NotEnoughUpdates-REPO.git', 'ref': 'master'},
    'skyhanni_graphs': {'url': 'https://github.com/hannibal002/SkyHanni-REPO.git', 'ref': 'main',
                        'paths': ['constants/island_graphs'], 'clone': 'skyhanni'},
    'skyhanni_garden': {'url': 'https://github.com/hannibal002/SkyHanni-REPO.git', 'ref': 'main',
                        'paths': ['constants/Garden.json'], 'clone': 'skyhanni'},
    'skyhanni_bingo': {'url': 'https://github.com/hannibal002/SkyHanni-REPO.git', 'ref': 'main',
                       'paths': ['constants/Bingo.json'], 'clone': 'skyhanni'},
    'skyshards': {'url': 'https://github.com/Campionnn/SkyShards.git', 'ref': 'master',
                  'paths': ['public/fusion-data.json', 'public/rates.json', 'src/desc.json']},
}
# wiki pages a builder script reads: source name -> pages
WIKI_SOURCES = {
    'wiki_minions': ['Module:Minion/Data'],
    'wiki_powers': ['Powers/List of Accessory Powers', 'Power Stones/List of Power Stones'],
    'wiki_visitors': ['Garden Visitors/List', 'The Garden/Visitor Milestones'],
    'wiki_bingo': ['Bingo/Tasks'],
    'wiki_sacks': ['Agronomy Sack', 'Combat Sack', 'Fishing Sack', 'Foraging Sack', 'Husbandry Sack', 'Mining Sack'],
    # Fairy Souls: the tab list + one page per island (a new island tab shows up as a change to the list page)
    'wiki_fairy_souls': ['Fairy Souls/List'] + ['Fairy Souls/List/' + p for p in (
        'Hub', 'The Farming Islands', 'Golemforge', 'Deep Caverns', 'Dwarven Mines', "Spider's Den", 'Crimson Isle',
        'The End', 'The Park', 'Moonglade Marsh', 'Torrhus Canyon', 'Critter Safari', 'Backwater Bayou', 'Lotus Atoll',
        "Jerry's Workshop", 'Rift Dimension', 'Dungeon Hub', 'Dungeons')],
    'wiki_slayers': ['Revenant Horror', 'Tarantula Broodfather', 'Sven Packmaster', 'Voidgloom Seraph', 'Inferno Demonlord',
                     'Riftstalker Bloodfiend'],
}
# wiki pages behind files copied by hand (review only): file -> pages. Max a Stat files add their own "sources".
REVIEW_PAGES = {
    'greenhouse/data.js': ['Greenhouse', 'Mutations'],
    'data/trophy.json': ['Trophy Fish/List', 'Trophy Frogs/List', 'Odger', 'Researcher Ribery'],
    # level XP table, Vampire XP, RNG Meter rules and dye amounts are typed into the script itself
    'scripts/extract_slayers.py': ['Slayer', 'Template:RNG Meter/Slayer', 'Fairy Soul'],
    'scripts/build_pet_score.py': ['Pets'],   # Pet Score points and Magic Find totals (RULES in the script)
    'data/codex/wiki.json': ['Kuudra/Loot', 'Dungeon Reward Chest', 'Dark Auction', 'Mutations', 'Potions',
                             'Chocolate Factory'],
}
# Hand-written files where a quoted item id ('ID' or "ID") is replaced when the id is renamed.
HAND_FILES = ['scripts/extract_progress.py', 'scripts/build_max_farming.py', 'scripts/max_mining.py',
              'scripts/max_mining_stats.py', 'greenhouse/data.js']

# Steps run in this order. srcs: sources that make it run; after: steps whose changed output makes it run too;
# args: {neu} = NEU folder, {neu_zip} = NEU zip, {skyhanni} = SkyHanni folder, {skyhanni_head} = its commit;
# out: files/folders it writes; optional: a failure only drops this step's output instead of stopping the run.
STEPS = [
    # the wiki's data tables (mob drops, NPC shops, event/gem shops) -> data/codex/wiki.json, read by 'recipes' next
    {'id': 'wiki_sources', 'srcs': ['neu'], 'net': 'wiki', 'script': 'extract_wiki_sources.py', 'args': [],
     'out': ['data/codex/wiki.json'], 'optional': True},
    {'id': 'recipes', 'srcs': ['neu'], 'after': ['wiki_sources'], 'script': 'extract_recipes.py', 'args': ['{neu}', '-', 'data/codex/wiki.json'],
     'out': ['data/recipes.json'], 'hand': ['data/codex/wiki.json']},
    {'id': 'shop_reqs', 'srcs': ['neu'], 'after': ['recipes'], 'net': 'wiki', 'script': 'extract_shop_reqs.py', 'args': [],
     'out': ['data/shop_reqs.json'], 'optional': True},  # also adds "req" to data/recipes.json
    {'id': 'lore', 'srcs': ['neu'], 'script': 'extract_lore.py', 'args': ['{neu}'], 'out': ['data/lore.json']},
    {'id': 'sacks', 'srcs': ['neu', 'wiki_sacks'], 'script': 'extract_sacks.py', 'args': ['{neu}'], 'out': ['data/sacks.json'],
     'optional': True},
    {'id': 'codex', 'srcs': ['neu'], 'script': 'extract_codex.py', 'args': ['{neu}'], 'out': ['data/codex/index.json', 'data/codex/lore', 'data/codex/pets.json']},
    {'id': 'pet_score', 'srcs': ['neu'], 'after': ['codex'], 'script': 'build_pet_score.py', 'args': [],
     'out': ['data/pet_score.json'], 'hand': ['scripts/build_pet_score.py']},
    {'id': 'minions', 'srcs': ['neu'], 'script': 'extract_neu.py', 'args': ['{neu_zip}', 'data'],
     'out': ['data/minions.json', 'data/forge.json']},
    {'id': 'pets', 'srcs': ['neu'], 'script': 'extract_pets.py', 'args': ['{neu_zip}'], 'out': ['data/pets.json']},
    {'id': 'trees', 'srcs': ['neu'], 'script': 'extract_trees.py', 'args': ['{neu_zip}'], 'out': ['data/hotm.json', 'data/hotf.json']},
    {'id': 'progress', 'srcs': ['neu'], 'script': 'extract_progress.py', 'args': ['{neu_zip}'], 'out': ['data/progress.json'],
     'hand': ['scripts/extract_progress.py']},
    {'id': 'minion_calc', 'srcs': ['wiki_minions'], 'after': ['recipes', 'minions'], 'script': 'extract_minion_calc.py',
     'args': [], 'out': ['data/minion_calc.json']},
    {'id': 'visitors', 'srcs': ['wiki_visitors', 'skyhanni_garden'], 'after': ['recipes'], 'script': 'extract_visitors.py',
     'args': ['{skyhanni}'], 'out': ['data/visitors.json']},
    {'id': 'bingo', 'srcs': ['wiki_bingo', 'skyhanni_bingo'], 'script': 'extract_bingo.py', 'args': [],
     'out': ['data/bingo.json'], 'optional': True},
    {'id': 'fairy_souls', 'srcs': ['wiki_fairy_souls'], 'script': 'extract_fairy_souls.py', 'args': [],
     'out': ['data/fairy_souls.json'], 'optional': True},
    {'id': 'slayers', 'srcs': ['wiki_slayers'], 'after': ['codex'], 'script': 'extract_slayers.py', 'args': [],
     'out': ['data/slayers.json'], 'optional': True},
    {'id': 'powers', 'srcs': ['wiki_powers'], 'script': 'extract_powers.py', 'args': [], 'out': ['data/powers.json']},
    {'id': 'island_graphs', 'srcs': ['skyhanni_graphs'], 'script': 'convert_island_graphs.py',
     'args': ['{skyhanni}/constants/island_graphs', 'data/island_graphs.json', '{skyhanni_head}'], 'out': ['data/island_graphs.json']},
    {'id': 'shards', 'srcs': ['neu', 'skyshards'], 'script': 'extract_shards.py', 'args': [],
     'out': ['data/shards.json', 'data/fusion.json', 'icons'], 'optional': True},
    {'id': 'museum', 'srcs': ['neu', 'hypixel_items'], 'net': 'hypixel_items', 'script': 'extract_museum.py',
     'args': ['{neu_zip}'], 'out': ['data/museum.json'], 'optional': True},
    {'id': 'armor_sets', 'srcs': ['neu', 'hypixel_items'], 'after': ['recipes', 'lore', 'codex'], 'net': 'hypixel_items',
     'script': 'build_armor_sets.py', 'args': [], 'out': ['data/armor_sets.json'], 'optional': True},
    {'id': 'accessories', 'srcs': ['neu', 'hypixel_items'], 'net': 'hypixel_items', 'script': 'extract_accessories.py',
     'args': [], 'out': ['data/accessories.json'], 'optional': True},
    {'id': 'icons', 'srcs': ['neu', 'hypixel_items'], 'net': 'hypixel_items', 'script': 'fetch_icons.py',
     'args': ['{neu_zip}'], 'out': ['icons'], 'optional': True},
]
# Every Node test in scripts/: they read the data files this job rebuilds, so a bad build fails one of them.
NODE_TESTS = ['scripts/test_max_engine.js', 'scripts/test_mp_engine.js', 'scripts/test_shard_solver.js',
              'scripts/test_bingo_engine.js', 'scripts/test_armor_sets.js', 'scripts/test_sacks_engine.js',
              'scripts/test_pet_engine.js', 'scripts/test_shops.js', 'scripts/test_chest_engine.js']
RENAMES_FILE = 'data/renames.json'
STATUS_FILE = 'data/auto_update.json'


# ---------------------------------------------------------------- small helpers
class Log:
    """log(...) prints a timestamped line (unless quiet) and adds it to the log file."""

    def __init__(self, path=None, quiet=False):
        self.path, self.quiet = path, quiet

    def __call__(self, *parts):
        line = time.strftime('%Y-%m-%d %H:%M:%S ') + ' '.join(str(p) for p in parts)
        if not self.quiet:
            print(line, flush=True)
        if self.path:
            try:
                with open(self.path, 'a', encoding='utf-8') as f:
                    f.write(line + '\n')
            except OSError:
                pass


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()


def read_json(path, default=None):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data, compact=False):
    """Write through a .tmp file and rename, so a crash mid-write never leaves half a JSON file behind."""
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        if compact:
            json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    os.replace(tmp, path)


def http_json(url, timeout=60):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return json.load(r)


def git(cwd, *args, check=True, timeout=600):
    """Run git in cwd and return its output; check=True raises with git's own message when it fails."""
    r = subprocess.run(['git', *args], cwd=cwd, capture_output=True, text=True, encoding='utf-8', errors='replace',
                       timeout=timeout)
    if check and r.returncode:
        raise RuntimeError('git %s failed: %s' % (' '.join(args), (r.stderr or r.stdout).strip()[-800:]))
    return r.stdout.strip()


def plain(name):
    """Display name without colour codes, (NPC)-style tags and trademark signs, for comparing names."""
    name = re.sub('§.', '', name or '')
    name = re.sub(r'\s*\((?:Rift )?NPC\)$|\s*\(Monster\)$', '', name)
    return re.sub(r'[™®]', '', name).strip()


# ---------------------------------------------------------------- sources
def sync_git(work, name, spec, log):
    """Shallow-fetch a git source into work/sources/<clone> and return (folder, fingerprint, head)."""
    folder = os.path.join(work, 'sources', spec.get('clone', name))
    if not os.path.isdir(os.path.join(folder, '.git')):
        os.makedirs(folder, exist_ok=True)
        git(folder, 'init', '-q')
        git(folder, 'remote', 'add', 'origin', spec['url'])
    git(folder, 'fetch', '-q', '--depth', '1', 'origin', spec['ref'], timeout=1800)
    git(folder, 'reset', '-q', '--hard', 'FETCH_HEAD')
    head = git(folder, 'rev-parse', 'HEAD')
    # HEAD:<path> is the tree/blob hash of just that path: it only changes when something under it changes.
    if spec.get('paths'):
        fp = ','.join(git(folder, 'rev-parse', 'HEAD:' + p, check=False) or 'missing' for p in spec['paths'])
    else:
        fp = head
    return folder, fp, head


def wiki_revisions(pages):
    """{page: last revision id} for up to 50 pages per call (redirects followed, missing pages -> 0)."""
    out = {}
    pages = sorted(set(pages))
    for i in range(0, len(pages), 50):
        part = pages[i:i + 50]
        q = urllib.parse.urlencode({'action': 'query', 'prop': 'info', 'redirects': 1, 'format': 'json',
                                    'titles': '|'.join(part)})
        d = http_json(WIKI_API + '?' + q)['query']
        # The answer uses the wiki's own spelling of each title (normalised, after redirects): map it back to ours.
        back = {}
        for n in d.get('normalized', []):
            back[n['to']] = n['from']
        for r in d.get('redirects', []):
            back[r['to']] = back.get(r['from'], r['from'])
        for p in d.get('pages', {}).values():
            title = p.get('title')
            out[back.get(title, title)] = int(p.get('lastrevid') or 0)
    return out


def hypixel_items():
    """(lastUpdated, {id: name}) from Hypixel's public items list."""
    d = http_json(HYPIXEL_ITEMS, timeout=90)
    if not d.get('success'):
        raise RuntimeError('Hypixel items list said success=false')
    return d.get('lastUpdated'), {i['id']: i.get('name', '') for i in d.get('items', []) if i.get('id')}


def max_review_pages(repo):
    """{data/max/x.json: [wiki pages]} from each Max a Stat file's "sources"."""
    out = {}
    folder = os.path.join(repo, 'data', 'max')
    for f in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not f.endswith('.json') or f.startswith('_') or f == 'index.json':
            continue
        d = read_json(os.path.join(folder, f), {}) or {}
        pages = []
        for s in d.get('sources') or []:
            url = s[1] if isinstance(s, list) and len(s) > 1 else ''
            m = re.match(r'https://hypixelskyblock\.minecraft\.wiki/w/([^#?]+)', url or '')
            if m:
                pages.append(urllib.parse.unquote(m.group(1)).replace('_', ' '))
        if pages:
            out['data/max/' + f] = pages
    return out


# ---------------------------------------------------------------- renames
def detect_renames(old, new):
    """old/new: {id: display name}. Returns (id_renames {old: new}, name_changes [(id, old, new)]).

    An id rename needs an id that's gone and one that's new with the same or nearly the same name, and ids that
    look alike (same part before ';' or similar text). Each new id is used once, best match first."""
    gone = [k for k in old if k not in new]
    added = [k for k in new if k not in old]
    pairs = []
    for g in gone:
        gn = plain(old[g]).lower()
        for a in added:
            an = plain(new[a]).lower()
            name_sim = 1.0 if gn == an else difflib.SequenceMatcher(None, gn, an).ratio()
            id_sim = difflib.SequenceMatcher(None, g, a).ratio()
            same_base = g.split(';')[0] == a.split(';')[0] and ';' in g
            if not gn or not an:
                continue
            if (name_sim == 1.0 and (same_base or id_sim >= 0.6)) or (name_sim >= 0.8 and id_sim >= 0.75):
                pairs.append((name_sim + id_sim + (0.5 if same_base else 0), g, a))
    # Greedy: best-scoring pairs first, each old and each new id used at most once.
    renames, used = {}, set()
    for _, g, a in sorted(pairs, reverse=True):
        if g in renames or a in used:
            continue
        # a name shared by several new ids (pet rarities, NPC copies) is only trusted with a similar id
        if sum(1 for x in added if plain(new[x]).lower() == plain(old[g]).lower()) > 1 and \
                difflib.SequenceMatcher(None, g, a).ratio() < 0.75:
            continue
        renames[g] = a
        used.add(a)
    changes = [(k, old[k], new[k]) for k in old if k in new and plain(old[k]) != plain(new[k]) and old[k] and new[k]]
    return renames, changes


def walk_replace(obj, mapping):
    """Replace every string (value or key) that is exactly an old id. Returns (new obj, count)."""
    n = 0
    if isinstance(obj, str):
        return (mapping[obj], 1) if obj in mapping else (obj, 0)
    if isinstance(obj, list):
        out = []
        for x in obj:
            y, c = walk_replace(x, mapping)
            out.append(y)
            n += c
        return out, n
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            y, c = walk_replace(v, mapping)
            n += c
            if k in mapping:
                k = mapping[k]
                n += 1
            if k in out and isinstance(out[k], list) and isinstance(y, list):
                out[k] = out[k] + [x for x in y if x not in out[k]]   # both ids had entries (wiki.json by_item)
            else:
                out[k] = y
        return out, n
    return obj, 0


def rename_text(obj, names, counter, mentions, where=''):
    """Max a Stat files: a step named exactly like one of its items' old name gets the new name. Old names
    inside free text (ironman, note...) are only listed in `mentions`: the same words often mean something else
    ("Librarian visitor" is not the Librarian NPC)."""
    if isinstance(obj, list):
        return [rename_text(x, names, counter, mentions, where) for x in obj]
    if isinstance(obj, dict):
        out = {}
        ids = set(obj.get('items') or []) if isinstance(obj.get('items'), list) else set()
        for k, v in obj.items():
            if isinstance(v, str):
                for item, old_n, new_n in names:
                    if k == 'name' and v == old_n and item in ids:
                        counter[0] += 1
                        v = new_n
                    elif k in ('name', 'ironman', 'note', 'gain_text') and old_n.lower() != new_n.lower() and \
                            re.search(r'(?<![\w])' + re.escape(old_n) + r'(?![\w])', v):
                        mentions.append('%s %s: "%s" (now "%s")' % (where, obj.get('id', k), old_n, new_n))
                out[k] = v
            else:
                out[k] = rename_text(v, names, counter, mentions, where)
        return out
    return obj


def apply_renames(repo, id_map, name_changes, log):
    """Write id renames into the hand-written files. Returns {file: replacements}."""
    done = {}
    if id_map:
        targets = ['data/codex/wiki.json']
        mx = os.path.join(repo, 'data', 'max')
        if os.path.isdir(mx):
            targets += ['data/max/' + f for f in sorted(os.listdir(mx))
                        if f.endswith('.json') and f != 'index.json' and not f.startswith('_')]
        for rel in targets:
            p = os.path.join(repo, rel)
            d = read_json(p)
            if d is None:
                continue
            nd, c = walk_replace(d, id_map)
            if c:
                # keep each file's own style: wiki.json may be one long line, the max files are indented
                compact = rel.endswith('wiki.json') and '\n' not in open(p, encoding='utf-8').read().strip()
                write_json(p, nd, compact=compact)
                done[rel] = c
        for rel in HAND_FILES:
            p = os.path.join(repo, rel)
            if not os.path.isfile(p):
                continue
            with open(p, encoding='utf-8') as f:
                s = f.read()
            c = 0
            # Only whole quoted ids ('ID' or "ID"), so an id that's part of a longer one is left alone.
            for o, n in id_map.items():
                pat = re.compile(r'([\'"])' + re.escape(o) + r'\1')
                s, k = pat.subn(lambda m: m.group(1) + n + m.group(1), s)
                c += k
            if c:
                with open(p, 'w', encoding='utf-8', newline='') as f:
                    f.write(s)
                done[rel] = c
    # NPC renames are skipped: Max a Stat steps never name an NPC item, and NPC names repeat a lot.
    names = [(i, plain(o), plain(n)) for i, o, n in name_changes if not i.endswith('_NPC')]
    mentions = []
    if names:
        mx = os.path.join(repo, 'data', 'max')
        for f in sorted(os.listdir(mx)) if os.path.isdir(mx) else []:
            if not f.endswith('.json') or f == 'index.json' or f.startswith('_'):
                continue
            p = os.path.join(mx, f)
            d = read_json(p)
            counter = [0]
            nd = rename_text(d, names, counter, mentions, 'data/max/' + f)
            if counter[0]:
                write_json(p, nd)
                done['data/max/' + f] = done.get('data/max/' + f, 0) + counter[0]
    for rel, c in done.items():
        log('renamed', c, 'in', rel)
    for m in mentions:
        log('old name still in text:', m)
    return done, mentions


def update_renames_file(repo, id_map, name_changes, official):
    """data/renames.json: {"ids": {old: [new, date]}, "names": [[id, old, new, date, source]]} (newest first, 300)."""
    p = os.path.join(repo, RENAMES_FILE)
    d = read_json(p, None) or {'v': 1, 'about': 'Item renames caught by scripts/data_watch.py. ids: old id -> [new id, '
                                                'date]; the Codex sends old links to the new page. names: [id, old '
                                                'name, new name, date, source].', 'ids': {}, 'names': []}
    day = now_iso()[:10]
    for o, n in id_map.items():
        d['ids'][o] = [n, day]
    # follow chains a -> b -> c, and drop loops back to a live id
    for o in list(d['ids']):
        seen, cur = {o}, d['ids'][o][0]
        while cur in d['ids'] and cur not in seen:
            seen.add(cur)
            cur = d['ids'][cur][0]
        if cur == o:
            del d['ids'][o]
        else:
            d['ids'][o][0] = cur
    for o in list(d['ids']):
        if o in id_map.values():        # an id that came back is live again
            del d['ids'][o]
    rows = [[i, o, n, day, 'neu'] for i, o, n in name_changes] + [[i, o, n, day, 'hypixel'] for i, o, n in official]
    d['names'] = (rows + d.get('names', []))[:300]
    if id_map or rows or not os.path.exists(p):
        write_json(p, d)
    return d


# ---------------------------------------------------------------- checks
def count_names(path):
    """How many item names recipes.json has (a quick "did NEU parse fully" check)."""
    d = read_json(path, {}) or {}
    return len(d.get('names', {}))


def check_max(repo):
    """Run check_max.py: (exit code, number of warnings, ERROR lines, last part of its output)."""
    r = subprocess.run([sys.executable, '-I', '-X', 'utf8', 'scripts/check_max.py'], cwd=repo, capture_output=True, text=True,
                       encoding='utf-8', errors='replace', env=child_env())
    warn = sum(1 for l in r.stdout.splitlines() if l.startswith('warning:'))
    errs = [l for l in r.stdout.splitlines() if l.startswith('ERROR:')]
    if r.returncode and not errs:
        errs = ['check_max.py crashed: ' + (r.stderr or r.stdout).strip()[-300:]]
    return r.returncode, warn, errs, r.stdout[-1500:]


def run_checks(repo, before, log):
    """before: {rel path: size} of every output before the run, + 'max_warn', 'names'. Returns problems."""
    problems = []
    changed = changed_files(repo)
    for rel in changed:
        p = os.path.join(repo, rel)
        if rel.endswith('.json') and os.path.exists(p):
            try:
                with open(p, encoding='utf-8') as f:
                    json.load(f)
            except ValueError as e:
                problems.append('%s is not valid JSON (%s)' % (rel, e))
        old = before.get('sizes', {}).get(rel)
        if old and os.path.exists(p) and rel.endswith('.json') and os.path.getsize(p) < old * SHRINK:
            problems.append('%s shrank from %d to %d bytes' % (rel, old, os.path.getsize(p)))
        if old and not os.path.exists(p) and not rel.startswith('icons/'):
            problems.append('%s was deleted' % rel)
    n_old, n_new = before.get('names', 0), count_names(os.path.join(repo, 'data', 'recipes.json'))
    if n_old and n_new < n_old * 0.97:
        problems.append('recipes.json has %d item names, was %d' % (n_new, n_old))
    code, warn, errs, out = check_max(repo)
    if len(errs) > before.get('max_errs', 0):     # only new errors count: an old one isn't this update's fault
        problems.append('check_max.py: ' + '; '.join(errs[:5]))
    notes = []
    if warn > before.get('max_warn', 0):    # e.g. an item a Max a Stat step uses was removed: publish, but flag it
        notes = [l[9:] for l in out.splitlines() if l.startswith('warning:')][:30]
    node = shutil.which('node')
    if node:
        for t in NODE_TESTS:
            if os.path.exists(os.path.join(repo, t)):
                r = subprocess.run([node, t], cwd=repo, capture_output=True, text=True, encoding='utf-8',
                                   errors='replace', timeout=600)
                if r.returncode:
                    problems.append('%s failed: %s' % (t, (r.stdout + r.stderr).strip()[-400:]))
    else:
        log('node not found: skipping', ', '.join(NODE_TESTS))
    return problems, notes


def changed_files(repo):
    """Every changed, added or deleted file in the work tree (paths relative to the repo)."""
    r = subprocess.run(['git', 'status', '--porcelain', '-z', '--untracked-files=all', '--no-renames'], cwd=repo,
                       capture_output=True, text=True, encoding='utf-8', errors='replace', check=True)
    # -z entries are "XY path" (two status letters and a space), NUL-separated, so odd file names are safe.
    return [e[3:] for e in r.stdout.split('\0') if len(e) > 3]


def drop_noop_changes(repo):
    """Put back changed .json files whose data is the same as before (only key order or spacing moved), so a
    rebuild with nothing new makes no commit."""
    for rel in changed_files(repo):
        if not rel.endswith('.json'):
            continue
        r = subprocess.run(['git', 'show', 'HEAD:' + rel], cwd=repo, capture_output=True)
        if r.returncode:
            continue            # new file
        try:
            same = json.loads(r.stdout.decode('utf-8')) == read_json(os.path.join(repo, rel), object())
        except ValueError:
            same = False
        if same:
            git(repo, 'checkout', '--', rel, check=False)


def output_sizes(repo):
    """{file: bytes} of every step output (and the Max a Stat files) before a run, for the SHRINK check.
    icons/ is skipped: thousands of files, and a picture getting smaller is fine."""
    sizes = {}
    for st in STEPS:
        for rel in st['out'] + st.get('hand', []):
            p = os.path.join(repo, rel)
            if os.path.isfile(p):
                sizes[rel] = os.path.getsize(p)
            elif os.path.isdir(p) and rel != 'icons':
                for f in os.listdir(p):
                    q = os.path.join(p, f)
                    if os.path.isfile(q):
                        sizes[rel + '/' + f] = os.path.getsize(q)
    for rel in ['data/max/' + f for f in os.listdir(os.path.join(repo, 'data', 'max'))] if os.path.isdir(os.path.join(repo, 'data', 'max')) else []:
        sizes[rel] = os.path.getsize(os.path.join(repo, rel))
    return sizes


# ---------------------------------------------------------------- the job
class Job:
    """One data watch: settings, the work clone, the source fingerprints and the run itself (run())."""

    def __init__(self, args):
        self.args = args
        self.work = os.path.abspath(args.work or os.path.join(os.path.expanduser('~'), '.ace-data-watch'))
        os.makedirs(self.work, exist_ok=True)
        self.cfg = dict(DEFAULTS)
        self.cfg.update(read_json(args.config or os.path.join(self.work, 'data_watch.json'), {}) or {})
        self.log = Log(os.path.join(self.work, 'data-watch.log'), args.quiet)
        self.state_path = os.path.join(self.work, 'state.json')
        self.state = read_json(self.state_path, {}) or {}
        self.repo = os.path.abspath(args.repo) if args.repo else os.path.join(self.work, 'site')
        self.paths = {}   # source clone folders ({neu}, {skyhanni}...) and their heads, filled by fingerprints()

    # -- status / reports
    def save_state(self):
        write_json(self.state_path, self.state)

    def status(self, **kw):
        """Update status.json in the work folder (what the PC's status panel shows)."""
        s = read_json(os.path.join(self.work, 'status.json'), {}) or {}
        s.update(kw)
        s['updated'] = now_iso()
        write_json(os.path.join(self.work, 'status.json'), s)

    def report(self, message, kind='data-update', extra=None):
        """Send a problem to Jerry's Errors tab (not when testing on a --repo checkout)."""
        url = self.cfg.get('report_url')
        if not url or self.args.repo:
            return
        body = json.dumps({'source': 'hypixel-site', 'kind': kind, 'message': message[:900], 'where': 'scripts/data_watch.py',
                           'extra': extra or {}}).encode()
        try:
            urllib.request.urlopen(urllib.request.Request(url, data=body, headers={'Content-Type': 'application/json', **UA}),
                                   timeout=10).read()
        except Exception as e:  # noqa: BLE001  Jerry may be off; the status file still has it
            self.log('could not reach the Errors tab:', e)

    # -- repo
    def prepare_repo(self):
        """Make the work clone exactly origin/main (local branch data-watch). With --repo, just refuse a dirty tree."""
        if self.args.repo:
            if changed_files(self.repo):
                raise RuntimeError('%s has uncommitted changes; commit or stash them first' % self.repo)
            return
        if not os.path.isdir(os.path.join(self.repo, '.git')):
            self.log('cloning', self.cfg['repo_url'])
            git(self.work, 'clone', '-q', '--branch', self.cfg['branch'], self.cfg['repo_url'], self.repo, timeout=1800)
        git(self.repo, 'fetch', '-q', 'origin', self.cfg['branch'])
        git(self.repo, 'checkout', '-q', '-B', 'data-watch', 'origin/' + self.cfg['branch'])
        git(self.repo, 'reset', '-q', '--hard', 'origin/' + self.cfg['branch'])
        git(self.repo, 'clean', '-q', '-fd')

    # -- fingerprints
    def fingerprints(self):
        """({source: fingerprint}, {source: error}) for every git source, wiki source and the Hypixel items list.
        A source that can't be reached only skips the steps that need it."""
        fps, errors = {}, {}
        for name, spec in GIT_SOURCES.items():
            try:
                folder, fp, head = sync_git(self.work, name, spec, self.log)
                fps[name] = fp
                self.paths[spec.get('clone', name)] = folder
                self.paths[spec.get('clone', name) + '_head'] = head
            except Exception as e:  # noqa: BLE001
                errors[name] = str(e)[:300]
        review = dict(REVIEW_PAGES)
        if os.path.isdir(os.path.join(self.repo, 'data', 'max')):
            review.update(max_review_pages(self.repo))
        pages = sorted({p for ps in WIKI_SOURCES.values() for p in ps} | {p for ps in review.values() for p in ps})
        try:
            revs = wiki_revisions(pages)
            for name, ps in WIKI_SOURCES.items():
                fps[name] = ','.join('%s=%s' % (p, revs.get(p, 0)) for p in ps)
            self.revs, self.review_map = revs, review
        except Exception as e:  # noqa: BLE001
            errors['wiki'] = str(e)[:300]
            self.revs, self.review_map = None, review
        try:
            last, names = hypixel_items()
            fps['hypixel_items'] = str(last)
            self.hypixel_names = names
        except Exception as e:  # noqa: BLE001
            errors['hypixel_items'] = str(e)[:300]
            self.hypixel_names = None
        return fps, errors

    def neu_zip(self):
        """NEU repo as a zip (the zip-reading scripts want NotEnoughUpdates-REPO-master/items/...)."""
        p = os.path.join(self.work, 'sources', 'neu.zip')
        head = self.paths.get('neu_head')
        stamp = p + '.head'
        if os.path.exists(p) and os.path.exists(stamp):
            with open(stamp) as f:
                if f.read().strip() == head:
                    return p
        git(self.paths['neu'], 'archive', '--format=zip', '--prefix=NotEnoughUpdates-REPO-master/', '-o', p, 'HEAD',
            timeout=1800)
        with open(stamp, 'w') as f:
            f.write(head or '')
        return p

    # -- steps
    def run_step(self, st):
        """Run one builder script in the repo with its {placeholders} filled in. Returns (ok, last 3 output lines)."""
        subs = {'neu': self.paths.get('neu', ''), 'skyhanni': self.paths.get('skyhanni', ''),
                'skyhanni_head': self.paths.get('skyhanni_head', '')}
        args = []
        for a in st['args']:
            if '{neu_zip}' in a:
                a = a.replace('{neu_zip}', self.neu_zip())
            args.append(a.format(**subs))
        cmd = [sys.executable, '-I', '-X', 'utf8', os.path.join('scripts', st['script'])] + args
        t0 = time.time()
        r = subprocess.run(cmd, cwd=self.repo, capture_output=True, text=True, encoding='utf-8', errors='replace',
                           timeout=self.cfg['step_timeout'], env=child_env())
        tail = (r.stdout + r.stderr).strip().splitlines()[-3:]
        self.log('  %s: exit %d in %.0fs  %s' % (st['id'], r.returncode, time.time() - t0, ' | '.join(tail)[-300:]))
        return r.returncode == 0, '\n'.join(tail)

    def step_changed(self, st):
        """Did this step change any of its outputs (after putting back files whose data didn't really change)?"""
        drop_noop_changes(self.repo)
        files = changed_files(self.repo)
        return any(f == o or f.startswith(o.rstrip('/') + '/') for f in files for o in st['out'])

    def revert(self, outs):
        """Throw away changes (and new files) under these paths."""
        for o in outs:
            git(self.repo, 'checkout', '--', o, check=False)
            git(self.repo, 'clean', '-q', '-fd', '--', o, check=False)

    # -- one run
    def run(self, check_only=False):
        """One whole run. Returns 0 (done or nothing to do), 2 (checks failed, nothing published); raises on a
        broken step or push. In order: fingerprints -> which steps to run -> run them (renames after recipes) ->
        checks -> commit -> push -> remember the fingerprints."""
        t0 = time.time()
        self.status(state='running', started=now_iso())
        self.prepare_repo()
        fps, errors = self.fingerprints()
        old = self.state.get('sources', {})
        changed = sorted(k for k, v in fps.items() if old.get(k) != v)
        for k, e in errors.items():
            self.log('source', k, 'unreachable:', e)
        self.log('sources changed:', ', '.join(changed) or 'none')
        review = self.review_list()
        official = self.official_changes()
        if check_only:
            self.status(state='checked', changed=changed, unreachable=errors, review=review)
            print(json.dumps({'changed': changed, 'unreachable': errors, 'review': review,
                              'hypixel': {k: len(v) for k, v in official.items()}}, indent=1))
            return 0
        steps = STEPS if self.args.all else None
        if steps is None and not changed and not official.get('renamed'):
            self.finish(fps, errors, review, official_ok=True)
            self.status(state='idle', result='nothing new', changed=[], unreachable=errors, review=review,
                        took=round(time.time() - t0))
            return 0
        # What things looked like before, for the checks (sizes, check_max counts) and for spotting renames.
        mx = check_max(self.repo)
        before = {'sizes': output_sizes(self.repo), 'max_warn': mx[1], 'max_errs': len(mx[2]),
                  'names': count_names(os.path.join(self.repo, 'data', 'recipes.json'))}
        old_names = (read_json(os.path.join(self.repo, 'data', 'recipes.json'), {}) or {}).get('names', {})
        old_names = {k: v[1] if isinstance(v, list) and len(v) > 1 else str(v) for k, v in old_names.items()}
        ran, outputs_changed, failed, skipped = [], set(), [], []
        self.retry_srcs = set()
        id_map, name_changes, mentions = {}, [], []
        for st in STEPS:
            # A step runs when one of its sources changed, or a step it builds on changed its output this run.
            why = self.args.all or bool(set(st['srcs']) & set(changed)) or bool(set(st.get('after', [])) & outputs_changed)
            if not why:
                continue
            net = st.get('net')
            if (net and net in errors) or any(s in errors for s in st['srcs'] if s in GIT_SOURCES):
                skipped.append(st['id'])
                self.log('  %s: skipped (source unreachable)' % st['id'])
                continue
            ok, tail = self.run_step(st)
            if not ok:
                # optional step: drop just its output and try its sources again next run; otherwise stop everything
                if st.get('optional'):
                    self.revert(st['out'])
                    self.retry_srcs |= set(st['srcs'])
                    failed.append('%s (dropped): %s' % (st['id'], tail[-200:]))
                    continue
                self.revert(['data', 'icons'] + HAND_FILES)
                raise RuntimeError('%s failed: %s' % (st['id'], tail[-500:]))
            ran.append(st['id'])
            if self.step_changed(st):
                outputs_changed.add(st['id'])
            if st['id'] == 'recipes':
                new_names = (read_json(os.path.join(self.repo, 'data', 'recipes.json'), {}) or {}).get('names', {})
                new_names = {k: v[1] if isinstance(v, list) and len(v) > 1 else str(v) for k, v in new_names.items()}
                id_map, name_changes = detect_renames(old_names, new_names)
                if id_map:
                    self.log('id renames:', ', '.join('%s -> %s' % kv for kv in id_map.items()))
                    mentions = apply_renames(self.repo, id_map, name_changes, self.log)[1]
                    # the wiki file feeds recipes.json, so build it again with the new ids
                    if 'data/codex/wiki.json' in changed_files(self.repo):
                        ok, tail = self.run_step(st)
                        if not ok:
                            raise RuntimeError('recipes (after renames) failed: ' + tail[-500:])
                elif name_changes:
                    mentions = apply_renames(self.repo, {}, name_changes, self.log)[1]
        if id_map or name_changes or official.get('renamed'):
            update_renames_file(self.repo, id_map, name_changes, official.get('renamed', []))
        files = changed_files(self.repo)
        if any(f.startswith('data/max/') for f in files):
            subprocess.run([sys.executable, '-I', '-X', 'utf8', 'scripts/check_max.py', '--index'], cwd=self.repo, capture_output=True,
                           env=child_env())
            files = changed_files(self.repo)
        summary = {'ran': ran, 'changed_steps': sorted(outputs_changed), 'failed': failed, 'skipped': skipped,
                   'id_renames': id_map, 'name_changes': [[i, o, n] for i, o, n in name_changes][:50],
                   'hypixel': {k: (v if k != 'renamed' else [list(x) for x in v])[:50] for k, v in official.items()},
                   'old_name_mentions': mentions[:50], 'files': len(files)}
        if not files:
            self.finish(fps, errors, review, official_ok=True)
            self.status(state='idle', result='rebuilt, no data changed', changed=changed, unreachable=errors,
                        review=review, last=summary, took=round(time.time() - t0))
            self.log('nothing changed in the data')
            return 0
        problems, notes = run_checks(self.repo, before, self.log)
        summary['max_warnings'] = notes
        for n in notes:
            self.log('Max a Stat warning:', n)
        if problems:
            self.log('CHECKS FAILED, nothing published:', *problems)
            self.status(state='error', result='checks failed', problems=problems, changed=changed, last=summary,
                        took=round(time.time() - t0))
            self.report('Hypixel data update held back: ' + '; '.join(problems)[:700], extra={'summary': summary})
            if not self.args.repo:
                self.revert(['data', 'icons'] + HAND_FILES)
            return 2
        self.write_public_status(fps, review, summary)
        sha = self.commit(changed, summary)
        pushed = self.publish(sha)
        self.finish(fps, errors, review, official_ok=True)
        self.state['last_update'] = {'at': now_iso(), 'commit': sha, 'pushed': pushed, 'summary': summary}
        self.save_state()
        self.status(state='idle', result='updated' + (' and pushed to ' + pushed if pushed else ' (not pushed)'),
                    commit=sha, changed=changed, unreachable=errors, review=review, last=summary, problems=[],
                    took=round(time.time() - t0))
        return 0

    def finish(self, fps, errors, review, official_ok):
        """Remember the fingerprints (so the next run only does what's new) and the snapshots for next time."""
        srcs = dict(self.state.get('sources', {}))
        for k, v in fps.items():
            if k not in getattr(self, 'retry_srcs', ()):     # a step that failed tries again next run
                srcs[k] = v
        self.state['sources'] = srcs
        if self.hypixel_names is not None:
            snap = os.path.join(self.work, 'hypixel_names.json')
            write_json(snap, self.hypixel_names, compact=True)
        if self.revs is not None:
            self.state['wiki_revs'] = {p: r for p, r in self.revs.items()}
        self.state['last_check'] = now_iso()
        self.save_state()

    def review_list(self):
        """Hand-checked files whose wiki pages changed since the last run (first run: nothing, just remembers)."""
        if self.revs is None:
            return self.state.get('review', [])
        seen = self.state.get('wiki_revs')
        keep = {r['file']: r for r in self.state.get('review', [])}
        if seen is not None:
            for f, pages in sorted(self.review_map.items()):
                moved = [p for p in pages if p in seen and self.revs.get(p) and self.revs[p] != seen[p]]
                if moved:
                    r = keep.setdefault(f, {'file': f, 'pages': [], 'since': now_iso()})
                    r['pages'] = sorted(set(r['pages']) | set(moved))
        for f in list(keep):    # someone updated the file since: done
            since = datetime.datetime.fromisoformat(keep[f]['since']).timestamp()
            for line in git(self.repo, 'log', '-10', '--format=%ct%x09%an', '--', f, check=False).splitlines():
                t, _, who = line.partition('\t')
                if who != self.cfg['git_name']:          # the job's own rename commits don't count
                    if t.isdigit() and int(t) > since:
                        del keep[f]
                    break
        out = list(keep.values())
        self.state['review'] = out
        return out

    def official_changes(self):
        """New / removed / renamed ids in Hypixel's own items list since the last run."""
        if self.hypixel_names is None:
            return {}
        prev = read_json(os.path.join(self.work, 'hypixel_names.json'))
        if not prev:
            return {}
        new = self.hypixel_names
        return {'added': sorted(k for k in new if k not in prev)[:200],
                'removed': sorted(k for k in prev if k not in new)[:200],
                'renamed': [(k, prev[k], new[k]) for k in sorted(new) if k in prev and plain(prev[k]) != plain(new[k])]}

    def write_public_status(self, fps, review, summary):
        """data/auto_update.json in the repo: the public "last data update" note (sources, review list, renames)."""
        p = os.path.join(self.repo, STATUS_FILE)
        d = read_json(p, {}) or {}
        d.update({'v': 1, 'about': 'Written by scripts/data_watch.py each time it updates the data.',
                  'updated': now_iso(), 'sources': {k: v for k, v in fps.items() if not k.startswith('wiki_')},
                  'review': review, 'last': {k: summary[k] for k in ('changed_steps', 'id_renames', 'name_changes', 'old_name_mentions', 'max_warnings')}})
        d['last']['hypixel_new'] = summary['hypixel'].get('added', [])[:50]
        write_json(p, d)

    def commit(self, changed, summary):
        """Commit the data changes as "ACE data watch" with a message listing what changed and what needs a person."""
        git(self.repo, 'add', '-A', '--', 'data', 'icons', *[f for f in HAND_FILES if os.path.exists(os.path.join(self.repo, f))])
        lines = ['Data watch: ' + (', '.join(summary['changed_steps']) or 'renames') + ' updated', '',
                 'Sources that changed: ' + (', '.join(changed) or 'none (full rebuild)')]
        if summary['id_renames']:
            lines.append('Renamed ids: ' + ', '.join('%s -> %s' % kv for kv in list(summary['id_renames'].items())[:20]))
        if summary['name_changes']:
            lines.append('Renamed items: ' + ', '.join('%s "%s" -> "%s"' % tuple(x) for x in summary['name_changes'][:15]))
        if summary['hypixel'].get('added'):
            lines.append('New in Hypixel items list: ' + ', '.join(summary['hypixel']['added'][:20]))
        if summary.get('old_name_mentions'):
            lines.append('Old names still in Max a Stat text (check by hand): ' + '; '.join(summary['old_name_mentions'][:10]))
        if summary.get('max_warnings'):
            lines.append('Max a Stat warnings (check by hand): ' + '; '.join(summary['max_warnings'][:10]))
        if summary['failed']:
            lines.append('Dropped (failed): ' + '; '.join(summary['failed']))
        if summary['skipped']:
            lines.append('Skipped (source unreachable): ' + ', '.join(summary['skipped']))
        msg = '\n'.join(lines)
        env = dict(os.environ, GIT_AUTHOR_NAME=self.cfg['git_name'], GIT_AUTHOR_EMAIL=self.cfg['git_email'],
                   GIT_COMMITTER_NAME=self.cfg['git_name'], GIT_COMMITTER_EMAIL=self.cfg['git_email'])
        r = subprocess.run(['git', 'commit', '-q', '-F', '-'], cwd=self.repo, input=msg, text=True, env=env,
                           capture_output=True, encoding='utf-8')
        if r.returncode:
            raise RuntimeError('git commit failed: ' + (r.stderr or r.stdout)[-400:])
        sha = git(self.repo, 'rev-parse', '--short', 'HEAD')
        self.log('committed', sha, '-', lines[0])
        return sha

    def publish(self, sha):
        """Push to main (or force-push the data-update branch). Returns the branch pushed to, '' when not pushing."""
        mode = 'none' if (self.args.no_publish or self.args.repo) else self.cfg['publish']
        if mode == 'none':
            self.log('not pushing (publish none / --no-publish / --repo)')
            return ''
        target = self.cfg['branch'] if mode == 'main' else self.cfg['publish_branch']
        for attempt in range(2):
            args = ['push', '-q', 'origin', 'HEAD:refs/heads/' + target]
            if mode == 'branch':
                args.insert(2, '--force')       # the job owns this branch; it always holds one update on top of main
            r = subprocess.run(['git', *args], cwd=self.repo, capture_output=True, text=True, encoding='utf-8', timeout=600)
            if r.returncode == 0:
                self.log('pushed', sha, 'to', target)
                return target
            # main moved on while we built: put our commit on top if it applies cleanly, else wait for the next run
            self.log('push refused:', (r.stderr or '').strip()[-300:])
            git(self.repo, 'fetch', '-q', 'origin', self.cfg['branch'])
            # rebase rewrites the commit, so it needs the same committer as the commit itself (the PC has no git identity)
            env = dict(os.environ, GIT_COMMITTER_NAME=self.cfg['git_name'], GIT_COMMITTER_EMAIL=self.cfg['git_email'])
            rb = subprocess.run(['git', 'rebase', '-q', 'origin/' + self.cfg['branch']], cwd=self.repo, capture_output=True,
                                text=True, env=env)
            if rb.returncode:
                self.log('rebase failed:', ((rb.stderr or '') + (rb.stdout or '')).strip()[-300:])
                subprocess.run(['git', 'rebase', '--abort'], cwd=self.repo, capture_output=True)
                break
        raise RuntimeError('could not push the data update to %s (main changed the same files?)' % target)


def main(argv=None):
    """Command line. A lock file stops two runs at once (stale after 6 h); --loop sleeps in 1-minute steps so a
    'stop' file in the work folder ends it, and restarts itself when the auto deploy brings a new data_watch.py."""
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--once', action='store_true')
    ap.add_argument('--loop', action='store_true')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--no-publish', action='store_true')
    ap.add_argument('--repo')
    ap.add_argument('--config')
    ap.add_argument('--work')
    ap.add_argument('--quiet', action='store_true')
    args = ap.parse_args(argv)
    job = Job(args)
    lock = os.path.join(job.work, 'running.lock')
    if os.path.exists(lock) and time.time() - os.path.getmtime(lock) < 6 * 3600:
        job.log('another run is going (%s); stopping' % lock)
        return 3
    if not (args.check or args.once or args.loop):
        ap.print_help()
        return 1
    me = os.path.abspath(__file__)
    my_mtime = os.path.getmtime(me)
    while True:
        open(lock, 'w').close()
        code = 1
        try:
            code = job.run(check_only=args.check)
        except Exception as e:  # noqa: BLE001
            job.log('RUN FAILED:', e)
            job.log(traceback.format_exc())
            job.status(state='error', result='run failed', problems=[str(e)[:500]])
            job.report('Hypixel data watch failed: ' + str(e)[:600], kind='crash', extra={'trace': traceback.format_exc()[-1500:]})
        finally:
            try:
                os.remove(lock)
            except OSError:
                pass
        if not args.loop:
            return code
        hours = float(job.cfg.get('interval_hours') or 6)
        nxt = time.time() + hours * 3600
        job.status(next_run=datetime.datetime.fromtimestamp(nxt, datetime.timezone.utc).replace(microsecond=0).isoformat())
        while time.time() < nxt:
            time.sleep(60)
            if os.path.exists(os.path.join(job.work, 'stop')):
                job.log('stop file found; exiting')
                return 0
        job.cfg.update(read_json(args.config or os.path.join(job.work, 'data_watch.json'), {}) or {})
        if os.path.getmtime(me) != my_mtime:     # the PC auto deploy pulled a new version of this script
            job.log('data_watch.py changed; restarting with the new version')
            os.execv(sys.executable, [sys.executable, me] + (argv if argv is not None else sys.argv[1:]))


if __name__ == '__main__':
    sys.exit(main())
