# hypixel.aceclan.lol: overview

Read this first. It says what every page, data file and script does and how the site ties to the mod and the clan
PC, so you can answer "what does X do" or find the code to change without reading the repo. `README.md` has the
longer notes (how each data file is refreshed, mod release steps).

**Keep it current:** any PR that adds, moves or removes a page, data file, script or shared file, or changes how the
site talks to the mod or the PC, updates this file in the same PR.

## What the site is

ACE Clan's Hypixel SkyBlock tools + the download home of the Ace Clan Fabric mod. Static GitHub Pages, no build
step. Each tool is a folder with `index.html` + `app.js` (most logic in `app.js`). The PC's auto deploy pulls `main`;
GitHub Pages serves it, so merges go live by themselves. Run locally: `python -m http.server 8767`; tool pages
redirect home unless logged in, so set `localStorage['ace-hypixel.skiplogin']='1'` when testing.

Not in this repo: the **mod source** (Java, Fabric) is on the PC in `G:\hypixel skyblock\melody-harp-helper`
(local git), and **Jerry** (`G:\Discord`) serves `jerry.aceclan.lol/mc/...`: the Hypixel key relay
(`/mc/hypixel/...`, `hypixel_proxy.py`), mod/site settings sync (`/mc/sync`) and the drop tracker
(`/mc/drops-public`, `mc_tracker.py`).

Person's rule: mod features must also go on this site.

## Who's on (for aceclan.lol/admin)

`shared/presence.js` (loaded by `shared/nav.js`, so on every page): pings `play.aceclan.lol/api/presence` every 30 s so the
host's admin page (aceclan.lol/admin) can show who's on which page. Same file in all three site repos: change one, change
all three. Server side: games repo `server/suite.py`.

## Five sections (`shared/nav.js` `SECTIONS`)

Page addresses never move (the mod links to them). New tool: add it to `SECTIONS` and to the home page section.

| Section | Folder | What it is |
| --- | --- | --- |
| Codex | `codex/` | ACE Codex: a page per item/NPC/mob (`#ITEM_ID` or `?item=`): tooltip, every way to get it, uses, reforges, live Bazaar/BIN/NPC prices, cheapest recipe, price history, Add to craft plan. Ironman / Coins switch (`Craft.mode`, shared with the Craft and Forge planners): Ironman hides Bazaar and Auction House prices; the mod's twin is `IronmanMode`. Armour set pages (`#SET:CRIMSON` or `?set=CRIMSON`, `codex/sets.js`, test `scripts/test_armor_sets.js`): pieces, set bonus, upgrade line, whole set to the planner; same page in the mod (`SetScreen`). Reads `data/recipes.json`, `data/codex/`, `data/armor_sets.json` |
| Planners | `ironman/` | Craft Planner: any item down to raw materials (`?item=ID&qty=N`), syncs with the mod. Recipes from `data/recipes.json` (craft, forge, Kat, trade, and NPCs that trade items; coin-only shop items stay raw, like the mod), wiki links/shimmer from `data/codex/lore/`. Shared maths `shared/craft.js`. Shops tab (`shops.js`, test `scripts/test_shops.js`): what your plans need from the bits, brass (copper), gem, mote, North Star and pelt shops, from `data/recipes.json` (npc/skymart recipes with a `SKYBLOCK_BIT`/`COPPER`/`GEM(S)`/`MOTE`/`NORTH_STAR`/`PELT` cost). Balances: brass, motes and pelts from the profile API; bits, gems and North Stars aren't in the API, so they're typed (localStorage). Twin of the mod's `/jerry shops` (`shops/ShopMaths.java`): keep the rules the same |
| | `minions/` | Minion Planner: output/day, storage fill, upgrade costs (`calc.js`, `data/minion_calc.json`) |
| | `forge/` | Forge Queue Planner (`data/forge.json`, `shared/craft.js`) |
| | `hotm/`, `hotf/` | Heart of the Mountain / Forest planners (`shared/tree.js`, `gear.js` stat panels, `data/hotm.json`/`hotf.json`); HotM syncs with the mod |
| | `greenhouse/` | Greenhouse Planner + Auto-planner (`autoPlan` in `app.js`; crop/mutation facts hand-copied from the wiki in `data.js`). Splits a plan that doesn't fit into rounds with days; "Send rounds to the mod" syncs them as the `greenhouse` file (mod: `/jerry greenhouse`) |
| | `garden/` | Garden Layout Designer: edits the mod's `aceclan_garden.json` through sync. 2D / 3D switch (key V): `view3d.js` shows every layer as blocks (view only, three.js loaded on first use; "Hide layers above" cuts away) |
| | `shards/` | Attribute Shards: tracker + fusion solver (`solver.js`, also run by Node tests; mod's FusionHelper mirrors it). `data/shards.json`, `fusion.json` |
| | `uniques/` | Unique Minions: crafts, slots, cheapest next tiers |
| | `chests/` | Croesus & Kuudra Chests: dungeon chest values per floor (simulated from the wiki loot tables in `data/codex/wiki.json`, `engine.js`, test `scripts/test_chest_engine.js`), Kuudra paid chest vs key, Dungeon Chest Key + Kismet reroll verdicts, live Bazaar/BIN prices. Mod has the same loot tables (Codex chest pages) but no chest prices |
| | `slayers/` | Slayer Planner: bosses + coins (or motes) to any slayer level per tier, cheapest/quickest tier, time from your minutes per kill, RNG Meter (wiki formula: 100 x 500 (Vampire 225) / best base chance of tiers you've beaten; average kills with the meter filling, `engine.js`, test `scripts/test_slayer_engine.js`), every drop per tier. Aatrox perks auto from `shared/mayor.js`, Veteran -4% from Zombie/Spider/Wolf 7. `data/slayers.json` |
| My profile | `progress/` | What to Get Next: gear ladders per skill (`data/progress.json`) |
| | `max/` | Max a Stat: every upgrade for a stat or setup (`data/max/*.json`, `shared/max_engine.js`; mod has a Java copy). Attribute shards are steps too, with their fusion path from the shard solver |
| | `talismans/` | Talisman Tracker: Magical Power, missing accessories, budget (`engine.js`; `data/accessories.json`, `accessory_sources.json`, `powers.json`) |
| | `museum/` | Museum Tracker (`data/museum.json`) |
| | `visitors/` | Garden Visitors: live requests from the garden API, logbook, milestones (`data/visitors.json`) |
| | `bingo/` | Bingo Helper: this month's card (public API), goals done (relay), difficulty, quickest order to finish (`engine.js`, test `scripts/test_bingo_engine.js`; `data/bingo.json`) |
| | `trophy/` | Trophy Fish + Trophy Frogs: tiers had/missing from `member.trophy_fish`, where/how/when each bites, pity, Odger/Ribery ranks (`data/trophy.json`). Frogs aren't in the API: hand ticks in localStorage. Web twin of the mod's `/jerry trophy` |
| | `sacks/` | Sack Space: missing sacks, full / nearly full items, cheapest upgrades (`engine.js`, mirrored by the mod's `SackEngine.java`: change both; test `scripts/test_sacks_engine.js`; costs from `talismans/engine.js`). Owned sacks and slots from `bag_contents.sacks_bag`, counts from `sacks_counts`. Web twin of the mod's `/jerry missing sacks` |
| | `fairysouls/` | Fairy Souls: all 295 souls on SVG maps of their islands (pictures + corners from `map/islands.js`, pan/zoom), ticks per soul in localStorage (the API only has the total: `member.fairy_soul`), shortest walk through the rest (`route.js` nearest neighbour + 2-opt, climbing 1.5x; test `scripts/test_fairy_route.js`), Tia exchanges + backpack slots. `data/fairy_souls.json` |
| | `pets/` | Pet Score: your score (each kind of pet counts once: rarity 1-6, +1 at max level) and the Magic Find it gives, pets to get, rarity upgrades (Kat), pets to level to max, cheapest picks to the next Magic Find total, + Craft plan (`engine.js`, test `scripts/test_pet_engine.js` with `scripts/fixtures/pet_score_pets.json`, costs from `talismans/engine.js`; `data/pet_score.json`). Pets from `member.pets_data.pets`. Web twin of the mod's `/jerry pets` (`petscore/PetScoreEngine.java`): keep the rules the same |
| | `storage/` | Storage: everything you own on one page (inventory, armour, equipment, Ender Chest pages, backpacks, wardrobe, vault, bags, pets, sacks) drawn as game-style slot grids with tooltips, search across names/lore (`in:wardrobe` for one place), All items table (total, where, worth), starred items (localStorage). Grouping/totals/search in `engine.js` (test `scripts/test_storage_engine.js`, which also checks `U.nbtItems` slot numbers). Worth: `Craft.sell` in Coins mode, NPC price in Ironman. Web twin of the mod's storage viewer |
| Live | `events/` | Event Timers from the SkyBlock calendar |
| | `mayor/` | Mayor, minister and election votes (public Hypixel API) |
| | `drops/` | Drop Trackers: live sessions from the PC's tracker (`/mc/drops-public`) |
| | `map/` | Clan Map: island pictures (`img/`, SkyGuide), places (`islands.js`), Find the way routes (`route.js`, `?to=NPC`) using `data/island_graphs.json` + `data/npcs.json` (same as the mod's `/jerry path`) |
| Mod | `mod/` | Mod download page + jars, `latest.json` (read by the mod's update check and aceclan.lol/download), `changelog.json` |

`index.html` is the home page with the five sections. `404.html` is GitHub Pages' not-found page: sends hand-typed
links on (`/Codex` -> `/codex/`, `/item/HYPERION` -> `/codex/#HYPERION`, `/craft` -> `/ironman/`; lists in its script),
otherwise offers All tools / Codex / mod. `favicon.ico` + `apple-touch-icon.png` = site icon; each page's `og:` tags
(Discord link previews) use `shared/ace-512.png`: copy the block from a sibling page for a new tool.

## Shared code (`shared/`)

- `sb.js`: helpers for every page: SkyBlock calendar, formatting, login (Minecraft name), Hypixel API calls through
  Jerry's key relay (no key in the browser at all), lore glyph -> symbol mapping, `U.nbtItems` (decodes the API's gzip NBT inventories; each item keeps its `slot`). Pages load `sb.js?v=<date>`:
  bump the date on every page when it changes.
- `SB.wardrobe(member)` in `sb.js`: every stored armour set and equipment set. Hypixel moved them to
  `member.loadout.armor` / `.equipment` (the worn set isn't in there); don't read `inventory.wardrobe_contents` yourself.
- `nav.js`: the five sections bar. `sync.js`: ModSync, link code login, pull/push synced mod files (`/mc/sync`).
- `craft.js`: recipe breakdown for Craft + Forge planners. `tree.js`: HotM/HotF tree view. `max_engine.js`: Max a Stat evaluator.
- `ace.css`: shared "matte game night" tokens and fonts (same as the other two sites; load before a page's own style). `site.css`: older shared styles. `fonts/`: incl. `ace-symbols.woff2` for lore symbols.
- `vendor/three.min.js`: three.js r187 (MIT, see `vendor/README.md`), loaded only by 3D views.
- `config.js` (root): site settings. No Hypixel key here (public repo): the key lives only on the PC (`G:\Discord\data\hypixel_key.txt`, set with `Launchers\Update Hypixel key.bat`).

## Data (`data/`) and scripts (`scripts/`)

Most data is built from the NotEnoughUpdates item repo (NEU), the Hypixel items API or the community wiki
(hypixelskyblock.minecraft.wiki; the official wiki closed). Rebuild with the matching script (`python -I scripts/<x>.py`):

| Data | Script | Used by |
| --- | --- | --- |
| `recipes.json` | `extract_recipes.py` (shared with the mod; keep the schema additive) | Codex, Craft Planner (all its recipes), mod item viewer |
| `codex/index.json`, `codex/lore/*.json` | `extract_codex.py` | Codex |
| `codex/wiki.json` | hand-made types (dungeon/Kuudra chests, Dark Auction, mutations, brewing, Chocolate Factory) copied from project files, plus `extract_wiki_sources.py` (run before `extract_recipes.py`): the wiki's own data tables (Bucket `mob_drops`, `merchant`, event/gem shops, bundles), trophy fish/frog tiers and shards from our files, and the "Obtaining" text of an item's page for the rest. Its rows are marked `"auto"` and become `drop` / `npc` / `wiki` recipes in `recipes.json` (so the mod gets them too). Rusty's buy-backs stay text, not a shop, so planners don't count them | Codex, mod item viewer |
| `lore.json` | `extract_lore.py` | mod Codex tooltips |
| `minions.json`, `forge.json` | `extract_neu.py` | minions, forge |
| `minion_calc.json` | `extract_minion_calc.py` | minions, uniques |
| `shards.json`, `fusion.json` | `extract_shards.py` (SkyShards, MIT) | shards |
| `accessories.json`, `powers.json` | `extract_accessories.py`, `extract_powers.py` | talismans |
| `museum.json` | `extract_museum.py` | museum |
| `armor_sets.json` | `build_armor_sets.py` (Hypixel's museum sets + matching ids, set bonus from `lore.json`, upgrades from `recipes.json` and Kuudra prestiges; run after those. Two sets with one name: the copy with no real way to get it is left out, and a `wiki` note in `recipes.json` doesn't count as a way) | Codex set pages, mod (which also bundles a copy in `assets/aceclan/`) |
| `pets.json` | `extract_pets.py` | HotM gear panel |
| `hotm.json`, `hotf.json` | `extract_trees.py` | hotm, hotf |
| `progress.json` | `extract_progress.py` | progress |
| `visitors.json` | `extract_visitors.py` | visitors |
| `bingo.json` | `extract_bingo.py` (wiki Bingo/Tasks difficulty + SkyHanni tips) | bingo |
| `sacks.json` | `extract_sacks.py` (NEU sack contents and capacity lore; Beginner sacks' contents from the wiki). The mod bundles a copy as a fallback | sacks, mod `/jerry missing sacks` |
| `fairy_souls.json` | `extract_fairy_souls.py` (wiki "Fairy Souls/List" + one sub-page per island, keeps the wiki's soul numbers; Tia rewards + no-map souls typed in the script) | fairysouls |
| `slayers.json` | `extract_slayers.py` (wiki boss pages: tier costs/XP from Mob Variants, flat drop chances from Mob Drops Table; level XP table + RNG Meter rules typed in the script from "Slayer"; names -> ids via `codex/index.json`) | slayers |
| `pet_score.json` | `build_pet_score.py` (pets + rarities from `codex/index.json`, levelling from `codex/pets.json`, Pet Score rules hand-copied from the wiki into the script; run after `extract_codex.py`) | pets, mod `/jerry pets` |
| `trophy.json` | none: hand-copied from the wiki (Trophy Fish/List, Trophy Frogs/List, Odger, Researcher Ribery) | trophy |
| `max/*.json` | `build_max_farming.py`, `max_mining.py`, `check_max.py` (format: `data/max/README.md`) | max |
| `island_graphs.json`, `npcs.json` | `convert_island_graphs.py` (SkyHanni, MIT) | map, Codex NPC pages |
| `shop_reqs.json` | `extract_shop_reqs.py` (wiki shop pages: what unlocks each NPC shop item, e.g. Jake wants an Oasis Sheep first; also writes `req` onto npc recipes in `recipes.json`, re-applied by `extract_recipes.py`) | Codex, mod item viewer |

**Updates itself:** `data_watch.py` (on the PC, every 6 h) watches NEU, the Hypixel items list, the wiki pages these
scripts read, SkyHanni-REPO and SkyShards, re-runs the matching script above, catches renamed items
(`data/renames.json`, used by the Codex for old links; ids replaced in `max/*.json`, `codex/wiki.json`), checks and
pushes as "ACE data watch". Hand-copied files (`trophy.json`, `max/*.json`, `codex/wiki.json`, `greenhouse/data.js`)
are only listed under `review` in `data/auto_update.json` when their wiki page changes. A new builder script must be
added to `STEPS` in `data_watch.py`; a new hand-copied file to `REVIEW_PAGES`. Tests: `test_data_watch.py`.

Other scripts: `fetch_icons.py` (item icons into `icons/`, ~42 MB), `pet_icons.py`, `clear_icon_bg.py`,
`build_changelog.py` (rebuilds `mod/changelog.json`). Node tests: `test_max_engine.js`, `test_mp_engine.js`,
`test_shard_solver.js`, `test_shops.js`, `test_armor_sets.js`, `test_sacks_engine.js`, `test_fairy_route.js`, `test_slayer_engine.js`, `test_pet_engine.js`, `test_storage_engine.js` (`node scripts/<file>`); fixtures in `scripts/fixtures/`.

## Tests (`tools/test/`)

`python tools/test/run.py` runs every test (~3 min; `quick` = no browser, `--list`): the `scripts/test_*` engine tests,
`check_max.py`, and new ones below. GitHub runs it on every PR and push to main (`.github/workflows/tests.yml`, no
secrets). A new `scripts/test_*.js` goes in `NODE_TESTS` in `run.py`.
- `pages.test.cjs`: every tool from `nav.js` SECTIONS in Chromium as a guest with the PC off, at phone size, and logged in
  as a made-up player (`scripts/fixtures/max_profile.json` served by a stand-in Hypixel relay); Codex item/set pages;
  `404.html` redirects. No page errors allowed.
- `site_wiring.py`: SECTIONS vs folders/home/`404.html`/this file, the same `?v=` for a shared file on every page and
  not older than the file's last commit, `og:image`, `mod/latest.json` jars + sha256, data watch STEPS has every builder.
- `site_check.py` (same file in all three repos): local links, JSON, JS (+ inline `<script>`) and Python syntax.

## New mod version

Copy the jar into `mod/`, update `mod/latest.json` (version, file, sha256, notes), run
`python scripts/build_changelog.py`. Publishing a mod version needs the person's OK unless they pre-approved it.

## Rules to keep

- Never move page URLs. Never commit a NEU repo zip (gitignored).
- Prices: Bazaar (public Hypixel API), lowest BIN `lb.tricked.pro`, history `sky.coflnet.com`. The cloud can't
  reach those or `jerry.aceclan.lol`; test live data through the PC's browser.
