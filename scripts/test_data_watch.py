"""Tests for scripts/data_watch.py: rename catching, rename writing, checks, and a whole run against a local
"GitHub" (a bare repo) with fake sources and a fake builder, so no network is needed.

    python -I scripts/test_data_watch.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import data_watch as dw  # noqa: E402

fails = []


def ok(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        fails.append(what)


def sh(cwd, *a):
    return subprocess.run(list(a), cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


# ---- detect_renames (cases seen in NEU on 2026-12-13)
old = {'GOLD_GOLEM;8': 'Gold Golem', 'MINE_MERCHANT_NPC': 'Mine Merchant (NPC)', 'BESTIARY_NPC': 'Bestiary (NPC)',
       'INFINITE_SPIRIT_LEAP': 'Infinileap', 'LIBRARIAN_NPC': 'Librarian (NPC)', 'HYPERION': 'Hyperion',
       'OLD_SWORD': 'Rusty Sword', 'FROG;4': 'Frog'}
new = {'GOLD_GOLEM;7': 'Gold Golem', 'MINING_MERCHANT_NPC': 'Mining Merchant (NPC)', 'GENEROW_NPC': 'Generow (NPC)',
       'INFINITE_SPIRIT_LEAP': 'InfiniLeap™', 'LIBRARIAN_NPC': 'Master Librarian (NPC)', 'HYPERION': 'Hyperion',
       'BOOGER_THE_FISH': 'Booger the Fish', 'FROG;3': 'Frog', 'FROG;5': 'Frog'}
ids, names = dw.detect_renames(old, new)
ok(ids.get('GOLD_GOLEM;8') == 'GOLD_GOLEM;7', 'pet rarity move GOLD_GOLEM;8 -> ;7')
ok(ids.get('MINE_MERCHANT_NPC') == 'MINING_MERCHANT_NPC', 'NPC id rename caught')
ok('BESTIARY_NPC' not in ids and 'OLD_SWORD' not in ids, 'removed items with no look-alike are not renames')
ok('FROG;4' in ids and ids['FROG;4'] in ('FROG;3', 'FROG;5'), 'same-base pet id with two candidates picks one')
ok(('INFINITE_SPIRIT_LEAP', 'Infinileap', 'InfiniLeap™') in names, 'display name change listed')
ok(not any(i == 'HYPERION' for i, _, _ in names), 'unchanged names not listed')
ok(dw.plain('§aWizard but Weird (Rift NPC)') == 'Wizard but Weird', 'plain() strips colours and NPC tags')

# ---- walk_replace keeps both lists when a key is renamed onto an existing one
d, n = dw.walk_replace({'by_item': {'A': [1], 'B': [2]}, 'x': ['A', 'C']}, {'A': 'B'})
ok(sorted(d['by_item']) == ['B'] and sorted(d['by_item']['B']) == [1, 2] and d['x'] == ['B', 'C'] and n == 2, 'walk_replace values + keys + merge')

# ---- apply_renames on a fake repo
tmp = tempfile.mkdtemp(prefix='dwtest-')
try:
    repo = os.path.join(tmp, 'site')
    os.makedirs(os.path.join(repo, 'data', 'max'))
    os.makedirs(os.path.join(repo, 'data', 'codex'))
    os.makedirs(os.path.join(repo, 'scripts'))
    step = {'id': 's1', 'name': 'Infinileap', 'items': ['INFINITE_SPIRIT_LEAP', 'GOLD_GOLEM;8'],
            'ironman': 'Buy from the Librarian (NPC) or a Librarian visitor.', 'have': {'item': ['GOLD_GOLEM;8']}}
    dw.write_json(os.path.join(repo, 'data', 'max', 'mining.json'), {'v': 1, 'stats': [{'id': 'x', 'steps': [step]}]})
    dw.write_json(os.path.join(repo, 'data', 'codex', 'wiki.json'), {'by_item': {'GOLD_GOLEM;8': [{'type': 't'}]}}, compact=True)
    with open(os.path.join(repo, 'scripts', 'extract_progress.py'), 'w') as f:
        f.write("L = ['GOLD_GOLEM;8', \"GOLD_GOLEM;8\", 'GOLD_GOLEM;80']\n")
    done, mentions = dw.apply_renames(repo, {'GOLD_GOLEM;8': 'GOLD_GOLEM;7'},
                                      [('INFINITE_SPIRIT_LEAP', 'Infinileap', 'InfiniLeap™'),
                                       ('LIBRARIAN_NPC', 'Librarian (NPC)', 'Master Librarian (NPC)')], lambda *a: None)
    m = dw.read_json(os.path.join(repo, 'data', 'max', 'mining.json'))['stats'][0]['steps'][0]
    ok(m['items'] == ['INFINITE_SPIRIT_LEAP', 'GOLD_GOLEM;7'] and m['have']['item'] == ['GOLD_GOLEM;7'], 'max ids renamed')
    ok(m['name'] == 'InfiniLeap', 'step named after its item gets the new name')
    ok(m['ironman'] == step['ironman'], 'free text is left alone ("Librarian visitor")')
    ok(dw.read_json(os.path.join(repo, 'data', 'codex', 'wiki.json')) == {'by_item': {'GOLD_GOLEM;7': [{'type': 't'}]}},
       'wiki.json key renamed')
    src = open(os.path.join(repo, 'scripts', 'extract_progress.py')).read()
    ok(src == "L = ['GOLD_GOLEM;7', \"GOLD_GOLEM;7\", 'GOLD_GOLEM;80']\n", 'quoted ids renamed in hand files, not prefixes')

    rn = dw.update_renames_file(repo, {'A': 'B'}, [], [])
    rn = dw.update_renames_file(repo, {'B': 'C'}, [], [('X', 'Old', 'New')])
    ok(rn['ids']['A'][0] == 'C' and rn['ids']['B'][0] == 'C', 'rename chains A -> B -> C resolve to C')
    rn = dw.update_renames_file(repo, {'C': 'A'}, [], [])
    ok('A' not in rn['ids'], 'an id that comes back is live again')
    ok(rn['names'][0][:3] == ['X', 'Old', 'New'], 'official name changes kept')
finally:
    shutil.rmtree(tmp, ignore_errors=True)

# ---- whole run: bare "origin", fake sources, fake builder that writes data/recipes.json
tmp = tempfile.mkdtemp(prefix='dwrun-')
try:
    origin = os.path.join(tmp, 'origin.git')
    seed = os.path.join(tmp, 'seed')
    sh(tmp, 'git', 'init', '-q', '--bare', '-b', 'main', origin)
    os.makedirs(os.path.join(seed, 'scripts'))
    os.makedirs(os.path.join(seed, 'data', 'max'))
    os.makedirs(os.path.join(seed, 'data', 'codex'))
    os.makedirs(os.path.join(seed, 'icons'))
    open(os.path.join(seed, 'icons', 'HYPERION.png'), 'wb').close()
    with open(os.path.join(seed, 'scripts', 'fake_build.py'), 'w') as f:
        f.write('import json,os,sys\nsrc=json.load(open(os.environ["DW_FAKE"]))\n'
                'json.dump(src,open("data/recipes.json","w"),separators=(",",":"))\n'
                'sys.exit(src.get("exit",0))\n')
    shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'check_max.py'), os.path.join(seed, 'scripts'))
    dw.write_json(os.path.join(seed, 'data', 'codex', 'index.json'), {'items': [['HYPERION', 'Hyperion'], ['GOLD_GOLEM;8', 'Gold Golem']]}, compact=True)
    names0 = {'HYPERION': ['5', 'Hyperion'], 'GOLD_GOLEM;8': ['6', 'Gold Golem']}
    names0.update({'I%d' % i: ['f', 'Item %d' % i] for i in range(100)})
    dw.write_json(os.path.join(seed, 'data', 'recipes.json'), {'names': names0}, compact=True)
    dw.write_json(os.path.join(seed, 'data', 'codex', 'wiki.json'), {'by_item': {}}, compact=True)
    sh(seed, 'git', 'init', '-q', '-b', 'main')
    sh(seed, 'git', 'add', '-A')
    sh(seed, 'git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'seed')
    sh(seed, 'git', 'push', '-q', origin, 'main')

    fake = os.path.join(tmp, 'fake.json')
    dw.STEPS[:] = [{'id': 'recipes', 'srcs': ['neu'], 'script': 'fake_build.py', 'args': [], 'out': ['data/recipes.json']}]
    dw.NODE_TESTS[:] = []
    state = {'fp': 'v1'}

    def fake_fps(self):
        self.revs, self.review_map, self.hypixel_names = {}, {}, None
        return {'neu': state['fp']}, {}
    dw.Job.fingerprints = fake_fps
    os.environ['DW_FAKE'] = fake
    work = os.path.join(tmp, 'work')
    os.makedirs(work)
    dw.write_json(os.path.join(work, 'data_watch.json'), {'repo_url': origin, 'report_url': ''})

    def run(*extra):
        return dw.main(['--once', '--work', work, '--quiet', *extra])

    def head():
        return sh(tmp, 'git', '--git-dir', origin, 'log', '-1', '--format=%s%n%an')

    names1 = dict(names0)
    del names1['GOLD_GOLEM;8']
    names1['GOLD_GOLEM;7'] = ['6', 'Gold Golem']
    names1['NEW_THING'] = ['a', 'New Thing']
    with open(fake, 'w') as f:
        json.dump({'names': names1}, f)
    code = run()
    ok(code == 0, 'first run succeeds')
    if code:
        print(open(os.path.join(work, 'data-watch.log')).read()[-3000:])
    ok(head().startswith('Data watch: recipes updated') and head().endswith('ACE data watch'), 'pushed to main as ACE data watch')
    ren = json.loads(sh(tmp, 'git', '--git-dir', origin, 'show', 'main:data/renames.json'))
    ok(ren['ids'].get('GOLD_GOLEM;8', [''])[0] == 'GOLD_GOLEM;7', 'renames.json published')
    ok('data/auto_update.json' in sh(tmp, 'git', '--git-dir', origin, 'show', '--name-only', '--format=', 'main'),
       'auto_update.json published')

    n_commits = sh(tmp, 'git', '--git-dir', origin, 'rev-list', '--count', 'main')
    ok(run() == 0 and sh(tmp, 'git', '--git-dir', origin, 'rev-list', '--count', 'main') == n_commits,
       'nothing changed: no new commit')

    state['fp'] = 'v2'      # source moved but the data is the same
    ok(run() == 0 and sh(tmp, 'git', '--git-dir', origin, 'rev-list', '--count', 'main') == n_commits,
       'source moved, same data: no commit')

    state['fp'] = 'v3'      # a broken build: most names gone -> held back
    with open(fake, 'w') as f:
        json.dump({'names': {'HYPERION': ['5', 'Hyperion']}}, f)
    ok(run() == 2, 'shrunken data is held back (exit 2)')
    ok(sh(tmp, 'git', '--git-dir', origin, 'rev-list', '--count', 'main') == n_commits, '... and nothing pushed')
    st = dw.read_json(os.path.join(work, 'status.json'))
    ok(st['state'] == 'error' and any('shrank' in p or 'item names' in p for p in st['problems']), 'status says why')
    ok(dw.read_json(os.path.join(work, 'state.json'))['sources']['neu'] == 'v2', 'failed run retries next time')

    state['fp'] = 'v4'      # builder crashes
    with open(fake, 'w') as f:
        json.dump({'names': names1, 'exit': 1}, f)
    ok(run() == 1, 'builder crash -> run failed')
    ok(dw.read_json(os.path.join(work, 'status.json'))['state'] == 'error', 'status error after crash')

    state['fp'] = 'v5'      # someone pushed to main meanwhile: the job rebases on top
    other = os.path.join(tmp, 'other')
    sh(tmp, 'git', 'clone', '-q', origin, other)
    with open(os.path.join(other, 'README.md'), 'w') as f:
        f.write('hi\n')
    sh(other, 'git', 'add', '-A')
    sh(other, 'git', '-c', 'user.name=p', '-c', 'user.email=p@p', 'commit', '-qm', 'person edit')
    names2 = dict(names1)
    names2['ANOTHER'] = ['a', 'Another']
    with open(fake, 'w') as f:
        json.dump({'names': names2}, f)
    job = dw.Job(type('A', (), {'work': work, 'config': None, 'quiet': True, 'repo': None, 'all': False,
                                'no_publish': False, 'check': False})())
    job.prepare_repo()
    _orig_prepare = dw.Job.prepare_repo
    dw.Job.prepare_repo = lambda self: (sh(other, 'git', 'push', '-q', 'origin', 'main'), None)[1]  # lands mid-run
    ok(job.run() == 0, 'run with main moving underneath succeeds')
    dw.Job.prepare_repo = _orig_prepare
    log = sh(tmp, 'git', '--git-dir', origin, 'log', '-2', '--format=%s')
    ok(log.splitlines()[0].startswith('Data watch') and log.splitlines()[1] == 'person edit', 'data commit rebased on the person\'s commit')

    state['fp'] = 'v6'      # branch mode
    dw.write_json(os.path.join(work, 'data_watch.json'), {'repo_url': origin, 'report_url': '', 'publish': 'branch'})
    names2['BRANCHY'] = ['a', 'Branchy']
    with open(fake, 'w') as f:
        json.dump({'names': names2}, f)
    main_before = sh(tmp, 'git', '--git-dir', origin, 'rev-parse', 'main')
    ok(run() == 0, 'branch mode run')
    ok(sh(tmp, 'git', '--git-dir', origin, 'rev-parse', 'main') == main_before, 'branch mode leaves main alone')
    ok(sh(tmp, 'git', '--git-dir', origin, 'log', '-1', '--format=%s', 'data-update').startswith('Data watch'), 'branch mode pushes data-update')
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print('%d failed' % len(fails) if fails else 'all passed')
sys.exit(1 if fails else 0)
