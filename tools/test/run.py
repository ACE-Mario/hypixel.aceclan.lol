"""One command for every automated test of hypixel.aceclan.lol (the scripts/test_*.js engine tests, the data
checks and a browser test of every page).

    python tools/test/run.py            # everything (~4 min)
    python tools/test/run.py quick      # no browser (~10 s)
    python tools/test/run.py --list     # what each test checks

GitHub runs it on every pull request (.github/workflows/tests.yml). Nothing here needs the clan PC, the internet or
a secret: the data is in the repo, and Jerry's Hypixel relay is a stand-in inside the browser test (the cloud can't
reach it, lb.tricked.pro or coflnet anyway, OVERVIEW.md). The data watch test uses a local fake GitHub.

Needs Python 3 and Node 22+. The browser test needs Playwright (`npm install` in tools/test/, then
`npx playwright install chromium`); without it that test is skipped (a failure under --strict, which CI uses).
"""
import argparse
import os
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.dirname(os.path.abspath(__file__))
PY = sys.executable
# On Windows (the clan PC) child processes must never flash a console window.
HIDDEN = {"creationflags": 0x08000000} if os.name == "nt" else {}

# (name, set, command, needs a browser, what it checks)
NODE_TESTS = [
    ("max-engine", "scripts/test_max_engine.js", "Max a Stat evaluator on a made-up profile"),
    ("mp-engine", "scripts/test_mp_engine.js", "Talisman Tracker: Magical Power, missing accessories, budget plan"),
    ("shard-solver", "scripts/test_shard_solver.js", "Attribute Shards fusion solver"),
    ("shops", "scripts/test_shops.js", "Shops tab: bits/copper/gem/mote/North Star/pelt costs from recipes"),
    ("armor-sets", "scripts/test_armor_sets.js", "Codex armour set pages: pieces, bonus, upgrade line"),
    ("sacks-engine", "scripts/test_sacks_engine.js", "Sack Space engine (the mod's SackEngine.java mirrors it)"),
    ("bingo-engine", "scripts/test_bingo_engine.js", "Bingo Helper: goal difficulty and quickest line"),
    ("chest-engine", "scripts/test_chest_engine.js", "Croesus & Kuudra chest values from the wiki loot tables"),
    ("fairy-route", "scripts/test_fairy_route.js", "Fairy Souls shortest walk (nearest neighbour + 2-opt)"),
    ("slayer-engine", "scripts/test_slayer_engine.js", "Slayer Planner: costs to a level, RNG Meter maths"),
    ("pet-engine", "scripts/test_pet_engine.js", "Pet Score and Magic Find picks (the mod's PetScoreEngine mirrors it)"),
    ("storage-engine", "scripts/test_storage_engine.js", "Storage page grouping, totals, search and NBT slot numbers"),
]
TESTS = [
    ("site-check", "quick", [PY, "-I", "tools/test/site_check.py"], False,
     "local links exist; JSON, JS (incl. inline <script>) and Python are valid"),
    ("site-wiring", "quick", [PY, "-I", "tools/test/site_wiring.py"], False,
     "nav.js SECTIONS, home, 404.html, OVERVIEW.md, shared ?v= dates, mod jars + sha256, data watch STEPS agree"),
    *[(name, "quick", ["node", path], False, what) for name, path, what in NODE_TESTS],
    ("data-watch", "quick", [PY, "-I", "scripts/test_data_watch.py"], False,
     "data_watch.py: renames, checks and a whole run against a local fake GitHub"),
    ("max-files", "quick", [PY, "-I", "scripts/check_max.py"], False, "data/max/*.json follow data/max/README.md"),
    ("pages", "full", ["node", "tools/test/pages.test.cjs"], True,
     "every page in Chromium: guest with the PC off, phone size, a made-up profile; Codex pages; 404 redirects"),
]


def tail(path, n=25):
    with open(path, encoding="utf-8", errors="replace") as f:
        return "".join(f.readlines()[-n:])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("set", nargs="?", default="full", choices=["quick", "full"])
    ap.add_argument("--only", help="comma-separated test names")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--strict", action="store_true", help="a skipped test counts as a failure")
    ap.add_argument("--logs", help="folder for logs (default: a temporary folder)")
    args = ap.parse_args()
    if args.list:
        for name, s, _, _, what in TESTS:
            print(f"{name:13} {s:6} {what}")
        return 0

    tests = [t for t in TESTS if (args.only and t[0] in args.only.split(",")) or
             (not args.only and (args.set == "full" or t[1] == "quick"))]
    logs = args.logs or tempfile.mkdtemp(prefix="ace-hypixel-test-")
    os.makedirs(logs, exist_ok=True)
    env = dict(os.environ)
    env["NODE_PATH"] = os.pathsep.join(filter(None, [os.path.join(HERE, "node_modules"), env.get("NODE_PATH")]))
    env.setdefault("SHOTDIR", os.path.join(logs, "shots"))
    browser = subprocess.run(["node", "-e", "require('playwright')"], cwd=ROOT, env=env,
                             capture_output=True, **HIDDEN).returncode == 0

    results = []
    for name, _, cmd, needs_browser, what in tests:
        if needs_browser and not browser:
            print(f"skip {name}: Playwright isn't installed")
            results.append((name, "skip", 0, what))
            continue
        log = os.path.join(logs, name + ".log")
        print(f"run  {name} ...", end=" ", flush=True)
        start = time.time()
        with open(log, "w", encoding="utf-8") as f:
            try:
                code = subprocess.run(cmd, cwd=ROOT, env=env, stdout=f, stderr=subprocess.STDOUT, timeout=900, **HIDDEN).returncode
            except subprocess.TimeoutExpired:
                code = "timeout"
        took = time.time() - start
        print(f"{'ok' if code == 0 else 'FAIL'} ({took:.0f} s)")
        if code != 0:
            print("     " + tail(log).replace("\n", "\n     ").rstrip())
        results.append((name, "ok" if code == 0 else "fail", took, what))

    bad = [r for r in results if r[1] == "fail" or (args.strict and r[1] == "skip")]
    print(f"\n{len(results) - len(bad)} of {len(results)} passed. Logs: {logs}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("| Test | Result | Time | What it checks |\n|---|---|---|---|\n")
            for name, status, took, what in results:
                f.write(f"| `{name}` | {dict(ok='✅ ok', fail='❌ FAIL', skip='⏭ skipped')[status]} | {took:.0f} s | {what} |\n")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
