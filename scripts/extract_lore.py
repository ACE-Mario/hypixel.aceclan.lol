"""Build data/lore.json for the mod's ACE Codex tooltips: {"v": 1, "lore": {ITEM_ID: [display name, lore lines...]}}.

Usage: python -I scripts/extract_lore.py <NotEnoughUpdates-REPO checkout> [out]
Lines keep their section-sign colour codes, as NEU has them.
"""
import glob
import json
import os
import sys

repo = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'lore.json')
lore = {}
for f in sorted(glob.glob(os.path.join(repo, 'items', '*.json'))):
    try:
        with open(f, encoding='utf8') as fh:
            d = json.load(fh)
    except (OSError, ValueError):
        continue
    iid = d.get('internalname') or os.path.basename(f)[:-5]
    lines = d.get('lore') or []
    if lines:
        lore[iid] = [d.get('displayname', '')] + [str(x) for x in lines]
with open(out, 'w', encoding='utf8', newline='\n') as fh:
    json.dump({'v': 1, 'lore': lore}, fh, ensure_ascii=False, separators=(',', ':'))
print(len(lore), 'items,', os.path.getsize(out), 'bytes ->', out)
