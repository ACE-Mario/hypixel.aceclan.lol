#!/usr/bin/env python3
"""Check data/max/<skill>.json files (format: data/max/README.md) and rebuild data/max/index.json.

    python3 scripts/check_max.py                      # check every file
    python3 scripts/check_max.py data/max/farming.json
    python3 scripts/check_max.py --index              # check all, then write data/max/index.json

Exit code 1 when there are errors. Warnings (unknown item ids etc.) don't fail.

What it's for: the Max a Stat page (max/, shared/max_engine.js) and the mod's Java copy of that engine both read
these hand-made files, so a typo (unknown key, a gain that doesn't add up, a condition the engine can't evaluate)
would silently show a wrong plan. This script catches those before they're pushed. data_watch.py runs it after the
max builders, and --index writes the small index.json the page loads first (skill list, stat list, picture map).

Item ids are checked against data/codex/index.json (+ attribute shards from data/shards.json and icons/SHARD_*.png);
those are only warnings, because a brand new item can be in the game before NEU / the Codex has it.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAX = os.path.join(ROOT, 'data', 'max')

# The allowed values for each field (see data/max/README.md). max_engine.js understands exactly these, so a new
# kind/source/cost/condition needs adding there (and in the mod's Java copy) as well as here.
# SKILLS is also the order of the skill list on the page; files not named here go after, A-Z.
SKILLS = ['farming', 'mining', 'combat', 'foraging', 'fishing', 'enchanting', 'alchemy', 'taming', 'carpentry',
          'runecrafting', 'hunting', 'dungeons', 'slayers', 'kuudra']
KINDS = {'item', 'armor', 'equipment', 'accessory', 'pet', 'enchant', 'reforge', 'upgrade', 'perk', 'level',
         'consumable', 'other'}
SOURCES = {'craft', 'npc', 'shop', 'drop', 'forge', 'quest', 'upgrade', 'bazaar', 'ah', 'event', 'level', 'other'}
COST_KEYS = {'coins', 'bits', 'copper', 'motes', 'gems', 'pelts', 'north_stars', 'items', 'text'}
RARITIES = {'COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'}
SKILL_NAMES = {'FARMING', 'MINING', 'COMBAT', 'FORAGING', 'FISHING', 'ENCHANTING', 'ALCHEMY', 'TAMING', 'CARPENTRY',
               'RUNECRAFTING', 'SOCIAL', 'HUNTING'}
ID_RE = re.compile(r'^[a-z0-9_]+$')
STEP_KEYS = {'id', 'name', 'kind', 'phase', 'icon', 'items', 'slot', 'gain', 'gain_text', 'levels', 'only', 'req',
             'have', 'cost', 'source', 'ironman', 'note', 'wiki', 'adds', 'gear'}
GEAR = {'armor', 'tool', 'equipment', 'accessories', 'pets', 'consumables', 'upgrades'}
STAT_KEYS = {'id', 'name', 'aliases', 'symbol', 'colour', 'about', 'variants', 'cap', 'phases', 'steps', 'see'}


def known_ids():
    """Every item id we know about, for the "not in the Codex" warning. None when the Codex index is missing
    (e.g. a fresh clone without data), which turns the id check off instead of warning about everything."""
    ids = set()
    try:
        with open(os.path.join(ROOT, 'data', 'codex', 'index.json'), encoding='utf-8') as f:
            ids.update(r[0] for r in json.load(f)['items'])
    except (OSError, ValueError, KeyError):
        return None
    try:  # attribute shards are Bazaar items but not in the Codex
        with open(os.path.join(ROOT, 'data', 'shards.json'), encoding='utf-8') as f:
            sh = json.load(f)
        # shards.json has been both {shards: [...]} and a bare list/dict over time: accept any of them.
        rows = sh.get('shards', sh) if isinstance(sh, dict) else sh
        for r in (rows.values() if isinstance(rows, dict) else rows):
            if isinstance(r, dict) and r.get('id'):
                ids.add(r['id'])
    except (OSError, ValueError):
        pass
    ids.update(f[:-4] for f in os.listdir(os.path.join(ROOT, 'icons')) if f.startswith('SHARD_') and f.endswith('.png'))
    return ids


def icon_file(i):
    """Must match iconFile() in codex/app.js (and fetch_icons.py)."""
    return re.sub(r'[^A-Za-z0-9_]', lambda m: '-%d-' % ord(m.group(0)), i) + '.png'


def icon_resolver():
    """id -> file in icons/ (or None). Same idea as iconURL() in codex/app.js: pets use PET_<TYPE>, enchant books the
    book, attribute shards their SHARD_<NAME> picture, variants (LOG-1, POTION_X;3) their base item."""
    try:
        with open(os.path.join(ROOT, 'icons', 'index.json'), encoding='utf-8') as f:
            have = set(json.load(f))
    except (OSError, ValueError):
        have = {f for f in os.listdir(os.path.join(ROOT, 'icons')) if f.endswith('.png')}
    rows = {}
    try:
        with open(os.path.join(ROOT, 'data', 'codex', 'index.json'), encoding='utf-8') as f:
            rows = {r[0]: r for r in json.load(f)['items']}
    except (OSError, ValueError, KeyError):
        pass

    def resolve(i):
        # Codex index rows are [id, name, ...]; column 5 is the group (pet, book, ...) when present.
        r = rows.get(i)
        group = r[5] if r and len(r) > 5 else ''
        cands = []  # file names to try, best first
        if i.startswith('ATTRIBUTE_SHARD_') and r:
            # "Bogged Shard" -> SHARD_BOGGED
            cands.append('SHARD_' + re.sub(r'\W+', '_', re.sub(r'\s*Shard$', '', r[1])).upper().strip('_'))
        # Pets: NEU ids are TYPE;RARITY, the picture is PET_TYPE. (Pet potions sit in the pet group too.)
        if group == 'pet' and not i.startswith('POTION_') or i.startswith('PET_'):
            cands.append(i if i.startswith('PET_') else 'PET_' + i.split(';')[0])
        if group == 'book':
            cands.append('ENCHANTED_BOOK')
        cands.append(i)
        # Block variants: LOG-1 is the API spelling, LOG:1 the NEU file name, LOG the plain fallback.
        m = re.match(r'^(.+)-(\d+)$', i)
        if m:
            cands += [m[1] + ':' + m[2], m[1]]
        if ';' in i:
            cands.append(i.split(';')[0])
        if i.startswith('POTION_'):
            cands.append('POTION')
        if i.startswith('ATTRIBUTE_SHARD_'):
            cands.append('ATTRIBUTE_SHARD')
        for c in cands:
            if icon_file(c) in have:
                return icon_file(c)
        return None
    return resolve


def used_icons(d):
    """Every item id the max/ page draws a picture for in one data file."""
    out = set()

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == 'icon' and isinstance(v, str) and v:
                    out.add(v)
                elif k == 'items' and isinstance(v, list):
                    out.update(x for x in v if isinstance(x, str) and x)
                elif k == 'items' and isinstance(v, dict):
                    out.update(x for x in v if x)
                walk(v)
        elif isinstance(o, list):
            for x in o:
                walk(x)
    walk(d)
    return out


class Checker:
    """Walks one or more max files and collects errors / warnings as "where: message" lines.
    `where` is a breadcrumb like farming.stats[0] (farming_fortune).steps[3] (melon_dicer) so the line is easy to find."""

    def __init__(self, ids):
        self.ids = ids
        self.errors = []
        self.warnings = []
        self.options = {}  # the current file's options: {option id: [choice ids]}, for checking step "only"

    def err(self, where, msg):
        self.errors.append(f'{where}: {msg}')

    def warn(self, where, msg):
        self.warnings.append(f'{where}: {msg}')

    def item(self, where, i):
        """One item id: must be a string; warn when the Codex doesn't know it (pets are built ids, so skipped)."""
        if not isinstance(i, str) or not i:
            self.err(where, f'item id must be a string, got {i!r}')
        elif self.ids is not None and i not in self.ids and not i.startswith('PET_'):
            self.warn(where, f'item id {i} is not in the Codex (data/codex/index.json)')

    def cond(self, where, c, numeric=False):
        """A condition (step have / req / levels.now). Each kind is told apart by which key it has, in the same
        order max_engine.js checks them. numeric=True means the condition must give a number (levels.now), which
        rules out the yes/no-only kinds (mayor, manual)."""
        if not isinstance(c, dict):
            return self.err(where, f'condition must be an object, got {c!r}')
        if 'min' in c and not isinstance(c['min'], (int, float)):
            self.err(where, 'min must be a number')
        if 'any' in c or 'all' in c:  # combinators: check each part the same way
            k = 'any' if 'any' in c else 'all'
            if not isinstance(c[k], list) or not c[k]:
                return self.err(where, f'{k} must be a non-empty list')
            for j, x in enumerate(c[k]):
                self.cond(f'{where}.{k}[{j}]', x, numeric)
            return
        p = c.get('path')
        if isinstance(p, str) and p.startswith('member.attributes.stacks.') and self.ids is not None:
            # The API keys attributes by the Codex id (ATTRIBUTE_SHARD_<KEY>;1), lower case: Bogged's Creature
            # Fisher is "hunter", Viper's Hunter's Fang is "hunters_fangs". Ability names are often different.
            key = p.split('.')[3]
            if key != key.lower() or f'ATTRIBUTE_SHARD_{key.upper()};1' not in self.ids:
                self.warn(where, f'{p}: attribute keys are the lower-case Codex id (ATTRIBUTE_SHARD_<KEY>;1), not the ability name')
        if 'held' in c:
            if not isinstance(c['held'], list) or not c['held']:
                return self.err(where, 'held must be a non-empty list of pet item ids')
            for i in c['held']:
                self.item(where, i)
        elif 'item' in c:
            if not isinstance(c['item'], list) or not c['item']:
                return self.err(where, 'item must be a non-empty list of ids')
            for i in c['item']:
                self.item(where, i)
        elif 'pet' in c:
            if c.get('rarity') and c['rarity'] not in RARITIES:
                self.err(where, f'unknown rarity {c["rarity"]}')
        elif 'enchant' in c or 'reforge' in c or 'attr' in c:
            k = 'enchant' if 'enchant' in c else 'reforge' if 'reforge' in c else 'attr'
            if not isinstance(c[k], str) or c[k] != c[k].strip():
                self.err(where, f'{k} must be a string')
            if k == 'enchant' and c[k] != c[k].lower():
                self.err(where, 'enchant names are the API keys: lower case, e.g. "harvesting", "ultimate_legion"')
            if 'on' in c:
                if not isinstance(c['on'], list) or not c['on']:
                    self.err(where, 'on must be a non-empty list of ids')
                else:
                    for i in c['on']:
                        self.item(where, i)
        elif 'skill' in c:
            if c['skill'] not in SKILL_NAMES:
                self.err(where, f'unknown skill {c["skill"]} (use {sorted(SKILL_NAMES)})')
        elif 'hotm' in c or 'hotf' in c:
            pass
        elif 'coll' in c:
            if not isinstance(c['coll'], str):
                self.err(where, 'coll must be a collection id like WHEAT or INK_SACK:3')
        elif 'slayer' in c:
            if c['slayer'] not in {'zombie', 'spider', 'wolf', 'enderman', 'blaze', 'vampire'}:
                self.err(where, f'unknown slayer {c["slayer"]}')
        elif 'floor' in c or 'master' in c:
            pass
        elif 'path' in c:
            p = c['path']
            if not isinstance(p, str) or p.split('.')[0] not in {'member', 'profile', 'garden', 'museum'}:
                self.err(where, 'path must start with member., profile., garden. or museum.')
        elif 'mayor' in c:
            if numeric:
                self.err(where, 'mayor can\'t give a level (levels.now)')
            m = c['mayor']
            if not isinstance(m, list) or not m or not all(isinstance(x, str) and x for x in m):
                self.err(where, 'mayor needs a list of perk names, e.g. ["Luck of the Sea 2.0"]')
        elif 'manual' in c:
            if numeric:
                self.err(where, 'manual can\'t give a level (levels.now): use a path, or any [path, manual]')
            if not isinstance(c['manual'], str) or len(c['manual']) < 6:
                self.err(where, 'manual needs a text saying what to check')
        else:
            self.err(where, f'unknown condition {json.dumps(c)[:80]}')

    def cost(self, where, c):
        """A cost object: currency amounts, {ID: qty} items, or a free text."""
        if not isinstance(c, dict):
            return self.err(where, 'cost must be an object')
        for k, v in c.items():
            if k not in COST_KEYS:
                self.err(where, f'unknown cost key {k}')
            elif k == 'items':
                if not isinstance(v, dict):
                    self.err(where, 'cost.items must be {ID: qty}')
                else:
                    for i, q in v.items():
                        self.item(where, i)
                        if not isinstance(q, (int, float)) or q <= 0:
                            self.err(where, f'cost.items {i} needs a positive number')
            elif k == 'text':
                if not isinstance(v, str):
                    self.err(where, 'cost.text must be a string')
            elif not isinstance(v, (int, float)) or v < 0:
                self.err(where, f'cost.{k} must be a number')

    def step(self, where, s, stat, phases, variants, seen):
        """One upgrade step. `seen` holds the step ids already used in this stat (ids must be unique per stat).
        A step is either levelled (levels: now/max/gain, done when now >= max) or one-off (have: a condition)."""
        for k in s:
            if k not in STEP_KEYS:
                self.err(where, f'unknown key {k}')
        if 'gear' in s and s['gear'] not in GEAR:
            self.err(where, f"gear must be one of {sorted(GEAR)}")
        sid = s.get('id')
        if not isinstance(sid, str) or not ID_RE.match(sid):
            self.err(where, 'id must be snake_case')
        elif sid in seen:
            self.err(where, f'duplicate step id {sid}')
        seen.add(sid)
        where = f'{where} ({sid})'
        if not s.get('name'):
            self.err(where, 'name missing')
        if s.get('kind') not in KINDS:
            self.err(where, f'kind must be one of {sorted(KINDS)}')
        if s.get('phase') not in phases:
            self.err(where, f'phase must be one of {phases}')
        if s.get('source') is not None and s['source'] not in SOURCES:
            self.err(where, f'source must be one of {sorted(SOURCES)}')
        if 'ironman' not in s:
            self.err(where, 'ironman missing (how to get it on Ironman, or false)')
        elif s['ironman'] is False:
            if not s.get('note'):
                self.err(where, 'ironman false needs a note saying why')
        elif not isinstance(s['ironman'], str) or len(s['ironman']) < 8:
            self.err(where, 'ironman must be a sentence, or false')
        if not isinstance(s.get('gain'), (int, float)):
            self.err(where, 'gain must be a number')
        for i in s.get('items', []):
            self.item(where, i)
        # "only" limits a step to some setups: a dict keyed by the file's options, or a list of the stat's variants.
        if isinstance(s.get('only'), dict):
            for k, l in s['only'].items():
                o = self.options.get(k)
                if o is None:
                    self.err(where, f'only: {k} is not one of the file\'s options')
                elif not isinstance(l, list) or not l:
                    self.err(where, f'only.{k} must be a non-empty list')
                else:
                    for v in l:
                        if v not in o:
                            self.err(where, f'only.{k}: unknown choice {v}')
        elif s.get('only'):
            if not variants:
                self.err(where, 'only used but the stat has no variants')
            for v in s['only']:
                if v not in variants:
                    self.err(where, f'only: unknown variant {v}')
        if 'adds' in s:
            if not isinstance(s['adds'], dict) or not all(isinstance(v, (int, float)) for v in s['adds'].values()):
                self.err(where, 'adds must be {stat_id: number}')
        for j, c in enumerate(s.get('req', [])):
            self.cond(f'{where}.req[{j}]', c)
        if 'cost' in s:
            self.cost(where, s['cost'])
        lv = s.get('levels')
        if lv is not None:
            if 'have' in s:
                self.err(where, 'a levelled step has no have (done when levels.now >= levels.max)')
            if not isinstance(lv.get('max'), int) or lv['max'] < 1:
                self.err(where, 'levels.max must be a whole number')
            if 'now' not in lv:
                self.err(where, 'levels.now missing')
            else:
                self.cond(f'{where}.levels.now', lv['now'], numeric=True)
            # gain per level is either one number (same every level) or a list with one entry per level;
            # either way the step's total gain must match it, since the page shows both.
            g = lv.get('gain')
            if isinstance(g, list):
                if len(g) != lv.get('max'):
                    self.err(where, 'levels.gain list must have levels.max entries')
                tot = sum(g)
            elif isinstance(g, (int, float)):
                tot = g * (lv.get('max') or 0)
            else:
                tot = None
                self.err(where, 'levels.gain must be a number or a list')
            if tot is not None and isinstance(s.get('gain'), (int, float)) and abs(tot - s['gain']) > 1e-6:
                self.err(where, f'gain ({s["gain"]}) must equal the sum of levels.gain ({tot})')
            if isinstance(lv.get('cost'), list):
                if len(lv['cost']) != lv.get('max'):
                    self.err(where, 'levels.cost list must have levels.max entries')
                for j, c in enumerate(lv['cost']):
                    self.cost(f'{where}.levels.cost[{j}]', c)
        else:
            if 'have' not in s:
                self.err(where, 'have missing (how to tell the player has it)')
            else:
                self.cond(f'{where}.have', s['have'])
        if s.get('wiki') and not str(s['wiki']).startswith('https://'):
            self.err(where, 'wiki must be a https link')
        if s.get('wiki') and 'wiki.hypixel.net' in s['wiki']:
            self.warn(where, 'wiki.hypixel.net is closed: use hypixelskyblock.minecraft.wiki')

    def stat(self, where, st, stat_ids, aliases, skill):
        """One stat (e.g. farming_fortune). stat_ids / aliases are shared across every file, so the same id or
        alias in two skills is caught (the page's search box looks them up in one list)."""
        for k in st:
            if k not in STAT_KEYS:
                self.err(where, f'unknown key {k}')
        sid = st.get('id')
        if not isinstance(sid, str) or not ID_RE.match(sid):
            return self.err(where, 'stat id must be snake_case')
        if sid in stat_ids:
            self.err(where, f'stat id {sid} is also in {stat_ids[sid]}.json')
        stat_ids.setdefault(sid, skill)
        where = f'{where} ({sid})'
        if not st.get('name'):
            self.err(where, 'name missing')
        for a in st.get('aliases', []):
            if a != a.lower():
                self.err(where, f'alias {a} must be lower case')
            if a in stat_ids and a != sid:
                self.err(where, f'alias {a} is another stat\'s id')
            if a in aliases and aliases[a] != sid:
                self.err(where, f'alias {a} is also used by {aliases[a]}')
            aliases[a] = sid
        if 'see' in st:  # a pointer stat ("see mining_speed"): no steps of its own
            if st.get('steps'):
                self.err(where, 'a stat with see has no steps')
            return
        phases = st.get('phases') or ['Early', 'Mid', 'Late', 'End']
        variants = [v.get('id') for v in st.get('variants', [])]
        seen = set()
        steps = st.get('steps')
        if not isinstance(steps, list):
            return self.err(where, 'steps must be a list')
        last_phase = 0
        for i, s in enumerate(steps):
            self.step(f'{where}.steps[{i}]', s, st, phases, variants, seen)
            p = phases.index(s['phase']) if s.get('phase') in phases else last_phase
            if p < last_phase:
                self.warn(f'{where}.steps[{i}] ({s.get("id")})', f'phase {s.get("phase")} after a later phase: check the order')
            last_phase = max(last_phase, p)
        if not steps:
            self.warn(where, 'no steps yet')

    def file(self, path, stat_ids, aliases):
        """Check one data/max/<skill>.json. Returns the parsed file (None when it isn't valid JSON)."""
        name = os.path.basename(path)[:-5]
        try:
            with open(path, encoding='utf-8') as f:
                d = json.load(f)
        except ValueError as e:
            return self.err(name, f'not valid JSON: {e}')
        if d.get('v') != 1:
            self.err(name, 'v must be 1')
        if d.get('skill') != name:
            self.err(name, f'skill must be "{name}" (the file name)')
        if not d.get('name'):
            self.err(name, 'name missing')
        if d.get('kind', 'skill') not in ('skill', 'activity'):
            self.err(name, 'kind must be skill or activity')
        self.options = {}
        for o in d.get('options') or []:
            if not ID_RE.match(str(o.get('id', ''))) or not o.get('name') or not isinstance(o.get('choices'), list) or not o['choices']:
                self.err(name, f'option needs id, name and choices: {json.dumps(o)[:80]}')
                continue
            if o['id'] == 'stat':
                self.err(name, 'option id "stat" is reserved (a setup word naming a stat)')
            self.options[o['id']] = [c.get('id') for c in o['choices']]
            for c in o['choices']:
                if not ID_RE.match(str(c.get('id', ''))) or not c.get('name'):
                    self.err(name, f'option {o["id"]}: each choice needs a snake_case id and a name')
        if not isinstance(d.get('stats'), list):
            return self.err(name, 'stats must be a list')
        for i, st in enumerate(d['stats']):
            self.stat(f'{name}.stats[{i}]', st, stat_ids, aliases, name)
        # Same step id in several stats = the same thing (setup view merges them): must be detected the same way.
        first = {}
        for st in d['stats']:
            for s in st.get('steps') or []:
                sig = json.dumps([s.get('have'), (s.get('levels') or {}).get('now'), (s.get('levels') or {}).get('max')], sort_keys=True)
                if s.get('id') in first and first[s['id']][1] != sig:
                    self.err(f'{name}.{st.get("id")}.{s["id"]}', f'same step id as in {first[s["id"]][0]} but a different have/levels: '
                             'use the same id only for the same thing')
                first.setdefault(s.get('id'), (st.get('id'), sig))
        su = d.get('setup')
        if su is not None:
            if not isinstance(su, dict):
                self.err(name, 'setup must be an object')
            else:
                for k in su:
                    if k not in {'stats', 'variants', 'extra', 'phases'}:
                        self.err(name, f'setup: unknown key {k}')
                ids = {st.get('id') for st in d['stats']}
                for x in su.get('stats', []):
                    if x not in ids:
                        self.err(name, f'setup.stats: {x} is not a stat in this file')
                seen = set()
                for i, s in enumerate(su.get('extra', [])):
                    self.step(f'{name}.setup.extra[{i}]', s, {}, su.get('phases') or ['Early', 'Mid', 'Late', 'End'], [], seen)
        return d


def main(argv):
    """Check the files, print the report, and with --index (and no errors) write data/max/index.json."""
    write_index = '--index' in argv
    files = [a for a in argv if not a.startswith('--')]
    all_files = sorted(os.path.join(MAX, f) for f in os.listdir(MAX)
                       if f.endswith('.json') and f != 'index.json' and not f.startswith('_'))
    c = Checker(known_ids())
    stat_ids, aliases, loaded = {}, {}, {}
    # Always load every file so ids/aliases clashing across files are caught; report only the asked ones.
    for p in all_files + [os.path.abspath(f) for f in files if os.path.abspath(f) not in all_files]:
        n0, w0 = len(c.errors), len(c.warnings)
        d = c.file(p, stat_ids, aliases)
        if files and os.path.abspath(p) not in [os.path.abspath(f) for f in files]:
            del c.errors[n0:]
            del c.warnings[w0:]
        if d:
            loaded[d.get('skill')] = d
    for w in c.warnings:
        print('warning:', w)
    for e in c.errors:
        print('ERROR:', e)
    steps = sum(len(s.get('steps') or []) for d in loaded.values() for s in d.get('stats', []))
    print(f'{len(loaded)} files, {len(stat_ids)} stats, {steps} steps: {len(c.errors)} errors, {len(c.warnings)} warnings')
    if c.errors:
        return 1
    if write_index:
        # index.json = what the page needs before it opens a skill: the skill list (with its stat list and how many
        # distinct steps the whole-setup view has) and a flat stat list for the search box.
        idx = {'v': 1, 'skills': [], 'stats': []}
        for sk in SKILLS + sorted(k for k in loaded if k not in SKILLS):
            d = loaded.get(sk)
            if not d:
                continue
            idx['skills'].append({'skill': sk, 'name': d['name'], 'kind': d.get('kind', 'skill'), 'icon': d.get('icon'),
                                  'updated': d.get('updated'), 'aliases': d.get('aliases') or [],
                                  'options': d.get('options') or [],
                                  'stats': [s['id'] for s in d['stats']],
                                  'statList': [{'id': s['id'], 'name': s['name'], 'aliases': s.get('aliases') or []} for s in d['stats']],
                                  'setup': len({x['id'] for s in d['stats'] for x in s.get('steps') or []}
                                               | {x['id'] for x in (d.get('setup') or {}).get('extra', [])})})
            for s in d['stats']:
                idx['stats'].append({k: v for k, v in {
                    'id': s['id'], 'name': s['name'], 'skill': sk, 'aliases': s.get('aliases') or None,
                    'symbol': s.get('symbol'), 'colour': s.get('colour'), 'see': s.get('see'),
                    'variants': [{'id': v['id'], 'name': v['name']} for v in s.get('variants', [])] or None,
                    'steps': len(s.get('steps') or []),
                    'total': sum(x.get('gain', 0) for x in s.get('steps') or []),
                }.items() if v is not None})
        # Pictures: only ids whose file isn't simply icons/<id>.png are listed (pets, books, shards, variants).
        resolve, icons, no_icon = icon_resolver(), {}, []
        for i in sorted(set().union(*(used_icons(d) for d in loaded.values()))):
            f = resolve(i)
            if f is None:
                no_icon.append(i)
            elif f != icon_file(i):
                icons[i] = f
        idx['icons'] = icons
        for i in no_icon:
            print(f'warning: no picture in icons/ for {i} (the page falls back to sky.coflnet.com)')
        with open(os.path.join(MAX, 'index.json'), 'w', encoding='utf-8') as f:
            json.dump(idx, f, ensure_ascii=False, separators=(',', ':'))
            f.write('\n')
        print('wrote data/max/index.json')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
