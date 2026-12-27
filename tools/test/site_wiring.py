"""hypixel.aceclan.lol's own wiring checks: the places a tool, shared file or mod build is listed by hand all agree.

    python -I tools/test/site_wiring.py        (exit 1 if anything is out of step)

  - shared/nav.js SECTIONS: every tool is a folder with an index.html, every tool folder is in SECTIONS, the home
    page links every tool, and 404.html's TOOLS list knows every tool (OVERVIEW.md "New tool").
  - Cache-busting ?v= on shared files (OVERVIEW.md: "Pages load sb.js?v=<date>: bump the date on every page when it
    changes"): every page asks for the same version of each shared file, and (when git history is there) no shared
    file changed after the date in its ?v=, which would leave visitors on the old copy.
  - Every tool page has an og:image link preview, and OVERVIEW.md mentions every tool folder.
  - mod/latest.json: each jar it names is in mod/ with the sha256 it says (the mod's update check and
    aceclan.lol/download read this file), and mod/changelog.json has that version.
  - scripts/data_watch.py STEPS runs every extract_*/convert_* builder (OVERVIEW.md: a new builder must be added).
"""
import hashlib
import json
import os
import re
import subprocess
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def git(*args):
    try:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=30).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def shallow_edge():
    """Commits where a shallow clone's history is cut off. `git log -- file` blames every file on these, so a date
    from one of them says nothing about when the file really changed (CI checks out the full history to avoid it)."""
    path = git("rev-parse", "--git-path", "shallow")
    path = path if os.path.isabs(path) else os.path.join(ROOT, path)
    if not path or not os.path.isfile(path):
        return set()
    with open(path) as f:
        return {line.strip() for line in f if line.strip()}


EDGE = None


def last_change(rel):
    """yyyymmdd of the last (non-merge) commit that changed a file, or None when git history can't tell."""
    global EDGE
    if EDGE is None:
        EDGE = shallow_edge()
    out = git("log", "-1", "--no-merges", "--format=%H %as", "--", rel)
    if not out:
        return None
    sha, date = out.split()
    return None if sha in EDGE else date.replace("-", "")


def main():
    problems = []

    # nav.js SECTIONS
    nav = read("shared/nav.js")
    tools = re.findall(r"\['([a-z0-9-]+)', '[^']+'\]", nav[nav.find("SECTIONS"):nav.find("];", nav.find("SECTIONS"))])
    if not tools:
        problems.append("shared/nav.js: couldn't read SECTIONS (did its layout change?)")
    folders = sorted(d for d in os.listdir(ROOT) if os.path.isfile(os.path.join(ROOT, d, "index.html")))
    for t in tools:
        if t not in folders:
            problems.append(f"shared/nav.js lists the tool {t!r}, but {t}/index.html doesn't exist")
    for d in folders:
        if d not in tools:
            problems.append(f"{d}/ has a page but shared/nav.js SECTIONS doesn't list it")
    home = read("index.html")
    nf = read("404.html")
    m = re.search(r"var TOOLS = \[(.*?)\];", nf, re.S)
    known404 = set(re.findall(r'"([a-z0-9-]+)"', m.group(1))) if m else set()
    overview = read("OVERVIEW.md")
    for t in tools:
        if not re.search(rf'href="(\./)?{re.escape(t)}/', home):
            problems.append(f"index.html (home) has no link to {t}/")
        if t not in known404:
            problems.append(f"404.html TOOLS doesn't list {t!r}, so a hand-typed /{t.capitalize()} won't find it")
        if f"`{t}/`" not in overview:
            problems.append(f"OVERVIEW.md doesn't mention the {t}/ folder")
        if 'property="og:image"' not in read(f"{t}/index.html"):
            problems.append(f"{t}/index.html: no og:image link preview (copy the block from a sibling page)")

    # ?v= cache busting on shared files
    versions = defaultdict(lambda: defaultdict(list))        # file -> version -> [pages]
    for page in ["index.html"] + [f"{d}/index.html" for d in folders]:
        for f, v in re.findall(r'(?:\.\./|/|\./)?(shared/[\w./-]+\.(?:js|css))\?v=([\w-]+)', read(page)):
            versions[f][v].append(page)
    for f, by in sorted(versions.items()):
        if len(by) > 1:
            parts = "; ".join(f"?v={v} on {len(p)} page(s) e.g. {p[0]}" for v, p in sorted(by.items()))
            problems.append(f"{f} is asked for with different versions ({parts}): use the same date everywhere")
        changed = last_change(f)
        # The oldest version any page asks for is the one that matters: that page's visitors keep the old copy.
        oldest = min(by)
        if changed and re.match(r"\d{8}", oldest) and changed > oldest[:8]:
            problems.append(f"{f} changed on {changed} but {by[oldest][0]} still loads ?v={oldest}: bump it on every page")

    # mod builds
    latest = json.loads(read("mod/latest.json"))
    builds = [(latest.get("file"), latest.get("sha256"))] + [(b.get("file"), b.get("sha256")) for b in latest.get("builds", {}).values()]
    for file, digest in builds:
        path = os.path.join(ROOT, "mod", file or "")
        if not file or not os.path.isfile(path):
            problems.append(f"mod/latest.json names {file!r}, which isn't in mod/")
        elif digest and sha256(path) != digest:
            problems.append(f"mod/latest.json: sha256 of {file} doesn't match (the mod's update check would refuse it)")
    changelog = json.loads(read("mod/changelog.json"))
    text = json.dumps(changelog)
    if f'"{latest.get("version")}"' not in text:
        problems.append(f"mod/changelog.json has no entry for {latest.get('version')} (run python scripts/build_changelog.py)")

    # data watch runs every builder
    dw = read("scripts/data_watch.py")
    for name in sorted(os.listdir(os.path.join(ROOT, "scripts"))):
        if re.match(r"(extract|convert)_\w+\.py$", name) and name not in dw:
            problems.append(f"scripts/{name} is a data builder but scripts/data_watch.py STEPS doesn't run it")

    for p in problems:
        print("FAIL " + p)
    print(f"{len(problems)} problem(s)" if problems else f"site wiring OK ({len(tools)} tools, {len(versions)} versioned shared files, {len(builds)} mod builds)")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
