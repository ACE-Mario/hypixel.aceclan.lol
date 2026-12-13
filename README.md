# hypixel.aceclan.lol

ACE Clan's Hypixel SkyBlock tools. This is a separate site from the main clan site (aceclan.lol).

- `index.html`: landing page, tools grouped into the site's five sections: Codex, Planners, My profile, Live, Mod.
  `shared/nav.js` puts the same five sections in the top bar of every page, plus a row with the other tools of the
  section you're in. Page addresses never move (the mod links to them). New tool: add it to `SECTIONS` in
  `shared/nav.js` and to its section on the home page.
- `codex/`: ACE Codex, a page for every item, NPC and mob (`codex/#ITEM_ID`, or `codex/?item=ITEM_ID`): tooltip, every way
  to get it (crafting, forge, NPC shops with where the NPC stands, mob drops, Kat, trades, essence stars, gem slots, anvil,
  runes, smelting, SkyMart, shop perks, mining, plus wiki-only ones like dungeon/Kuudra chests, Dark Auction, brewing,
  mutations, Hoppity), what it's used in, reforge stones, live Bazaar / lowest BIN / NPC prices, the cheapest recipe at
  today's prices, a week of price history (sky.coflnet.com) and "Add to craft plan" (opens `ironman/?item=`).
  Same recipes as the mod's item viewer: both read `data/recipes.json` (`scripts/extract_recipes.py`). The Codex also
  reads `data/codex/` (`python -I scripts/extract_codex.py <NEU repo folder or zip>`: names, groups, tooltips in 64
  small files) and `data/codex/wiki.json` (wiki-sourced ways to get items NEU has no data for).
- `ironman/`: Ironman Craft Planner. Breaks any item down to raw materials using recipes from the
  [NotEnoughUpdates item repo](https://github.com/NotEnoughUpdates/NotEnoughUpdates-REPO).
  Other tools link into it with `ironman/?item=ITEM_ID&qty=N`.
- `minions/`: Minion Planner. Output per day, time until storage is full, and upgrade costs.
- `forge/`: Forge Queue Planner. Spreads forges across your slots and shows when each one is ready.
- `events/`: Event Timers. Countdowns worked out from the SkyBlock calendar.
- `mayor/`: Mayor Tracker. Current mayor, minister and election votes from the public Hypixel API.
- `greenhouse/`: Greenhouse Planner. 10x10 layout editor with crop effects, growth cycle time and
  mutation spots, plus an Auto-planner tab: pick mutations and how many (or Max), block slots, and it
  packs the targets and their ingredients onto your unlocked slots (`autoPlan` in `greenhouse/app.js`: a greedy
  layout retried with seeded random nudges, slowest request gets spots first, and no spot may also meet another
  mutation's recipe unless the target's own recipe forces it, like Witherbloom under Zombud).
  The crop and mutation facts live in `greenhouse/data.js`, copied by hand from the wiki's Greenhouse
  and Mutations pages, so update that file when Hypixel changes mutations.
- `shards/`: Attribute Shards. Level tracker and fusion planner (cheapest time to each shard).
- `talismans/`: Talisman Tracker. Magical Power, missing accessories (only the next tier in each upgrade
  line by default) and how to get each one. Reads the Accessory Bag when logged in.
- `museum/`: Museum Tracker. Donations from the Museum API, XP per item, and each item's raw materials
  priced live from the Bazaar so the cheapest donations are easy to find.
- `uniques/`: Unique Minions. Unique minion crafts (whole co-op), minion slots and the next threshold,
  and the cheapest tiers to craft next. Each tier's Plan button opens it in the Minion Planner.
- `hotm/` and `hotf/`: Heart of the Mountain / Heart of the Forest planners. Both use `shared/tree.js`
  with preset builds defined in each page's `app.js`; they read your tree and powder from the profile.
  `hotm/gear.js` and `hotf/gear.js` read your gear (inventory, wardrobe, storage and Museum), accessories,
  skill and pet for the mining / foraging stat panels.
- `max/`: Max a Stat. Every upgrade for a stat (`max/?stat=farming_fortune`) or a whole skill/activity setup
  (`max/?setup=dungeons&class=mage&floor=m7`) in order, ticked off from the profile. Data in `data/max/` (format and
  how to check a file: `data/max/README.md`), evaluated by `shared/max_engine.js`; the mod's `/ace max` and
  `/ace setup` use a Java copy of it.
- `progress/`: What to Get Next. Gear ladders per skill from `data/progress.json`, built by
  `scripts/extract_progress.py` (ladders are listed at the top of that script; equipment ladders are built
  from every item with that skill's stats). It reads inventory, storage, wardrobe, pets and Museum items.
- `scripts/data_watch.py`: keeps the data up to date by itself. Runs on the clan PC every 6 hours, watches the
  NEU repo, Hypixel's items list, the wiki pages the builders read, SkyHanni-REPO and SkyShards, and when one moves it
  re-runs the matching `scripts/extract_*.py` builders in its own clone, catches renamed items (id renames go into
  `data/renames.json`, which the Codex uses to send old links to the new page, and are replaced in `data/max/`,
  `data/codex/wiki.json` and a few hand-written scripts), checks the result (valid JSON, nothing shrinks, check_max,
  node tests) and pushes it as "ACE data watch". Hand-copied files whose wiki page changed are listed under `review` in
  `data/auto_update.json`. Failures go to Jerry's Errors tab. Details and options at the top of the script; tests:
  `python -I scripts/test_data_watch.py`.
  PC setup: `pythonw scripts\data_watch.py --loop --work G:\AceClan\tools\data-watch` from the live checkout
  (it restarts itself when auto deploy pulls a new version); settings in `<work>\data_watch.json`
  (`publish`: `main` or `branch`, `interval_hours`), status in `<work>\status.json`, stop by creating `<work>\stop`.
- `scripts/pet_icons.py`: makes `icons/PET_<TYPE>.png` pet head icons from the NEU pet skins.
- `scripts/clear_icon_bg.py`: makes the solid square background on some 16px item icons transparent.
- `drops/`: Drop Trackers. Reads `jerry.aceclan.lol/mc/drops-public` from the Hypixel tracker on the clan PC
  (G:\Discord\mc_tracker.py): each tracker's live session, items per hour, past sessions (kept when a tracker is
  stopped or reset, last 300) and all-time totals. Minecraft names only.
- Profile data: `shared/sb.js` sends keyed Hypixel API calls through `jerry.aceclan.lol/mc/hypixel/...`
  (G:\Discord\hypixel_proxy.py), which adds the key from G:\Discord\data\hypixel_key.txt, caches for a minute and
  rate-limits. The site itself never holds a key: when the PC is off, profile tools say so.
- `map/`: SkyBlock map with island pictures (`map/img/`) and places (`map/islands.js`), from SkyGuide
  (see `map/SKYGUIDE-LICENSE.txt`). "Find the way" (`map/route.js`, `map/?to=NPC name`) draws the walking route to any NPC
  or place from the closest warp or a clan member sharing their location, using `data/island_graphs.json` (SkyHanni's
  island graphs, MIT, `scripts/convert_island_graphs.py`) and `data/npcs.json` (NEU's NPC list, the same file the mod
  bundles). The mod's `/jerry path` guide line uses the same maps. Codex NPC pages link to it.
- `mod/`: download page for the Ace Clan Hypixel Fabric mod, with the jar next to it. `mod/latest.json` is what
  the mod's own update check and both download pages (this one and aceclan.lol/download) read. For a new
  version: copy the new jar in, delete the old one, update `mod/latest.json` (version, file, sha256, notes),
  then run `python scripts/build_changelog.py` to rebuild `mod/changelog.json`. The version text in
  `mod/index.html` is only a fallback for when latest.json can't load.
- `config.js`: site settings. It must never hold the Hypixel API key (this repo is public). To change the key,
  run `Launchers\Update Hypixel key.bat` on the clan PC, which writes G:\Discord\data\hypixel_key.txt only.
- `shared/`: the shared ACE look (`ace.css` + `fonts/`: same "matte game night" tokens and fonts as games.aceclan.lol and aceclan.lol; load it before `site.css` and use its tokens, no gloss or neon glows), the shared stylesheet (`site.css`), helpers (`sb.js`: SkyBlock calendar, formatting, login, Hypixel
  API calls) and the skill-tree view used by HotM and HotF (`tree.js`). Every page loads `sb.js?v=<date>`: bump
  that date in all the pages when `sb.js` changes, so browsers don't keep the old copy.
- `icons/`: item icons for the Ironman planner's picture tree, plus `index.json` listing them.
  Fetched from sky.coflnet.com with `python scripts/fetch_icons.py NotEnoughUpdates-REPO-master.zip`
  (existing icons are skipped, so re-running only grabs new items).
- `data/`: `minions.json` and `forge.json`, extracted from the NEU item repo. Re-extract them when new
  minions or forge recipes are added: download the NEU repo zip, then run
  `python scripts/extract_neu.py NotEnoughUpdates-REPO-master.zip data`.
- `data/shards.json` and `data/fusion.json`: shard list (NEU) plus effects, hunt rates and fusion
  recipes from [SkyShards](https://github.com/Campionnn/SkyShards) (MIT, see `data/SKYSHARDS-LICENSE.txt`).
  Refresh with `python scripts/extract_shards.py`, which also downloads any new shard icons.

- `data/accessories.json`: every accessory (Hypixel items API) with upgrade lines and recipes (NEU).
  Refresh with `python scripts/extract_accessories.py` when new accessories come out.

- `data/museum.json`: museum items, XP and armour sets (Hypixel items API) with recipes broken down to
  raw materials (NEU). Refresh with `python scripts/extract_museum.py NotEnoughUpdates-REPO-master.zip`.

- `data/pets.json`: pet levelling and the stats of pets that help mining (NEU), for the HotM gear panel.
  Refresh with `python scripts/extract_pets.py NotEnoughUpdates-REPO-master.zip`.
- `data/hotm.json` and `data/hotf.json`: tree layouts, costs and stats (NEU). Heart of the Forest costs
  aren't in NEU, so `scripts/extract_trees.py` fills them in from the wiki (update `HOTF_EXP` there if
  they change). Refresh with `python scripts/extract_trees.py NotEnoughUpdates-REPO-master.zip`.

It's a static site with no build step, hosted on GitHub Pages with the custom domain in `CNAME`.

## Run locally

```bash
python -m http.server 8767
```
Then open http://localhost:8767
