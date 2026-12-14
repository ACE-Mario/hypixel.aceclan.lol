# Max a stat: data format (`data/max/`)

"How do I max Farming Fortune?" One file per skill lists every stat that skill cares about, and for each
stat every upgrade, item, enchant, pet, perk and level that adds to it, **in the order a player should get
them**. The site page `max/` (hypixel.aceclan.lol/max/) and the mod command `/ace max <stat>` both read
these files and tick off what the player already has from their profile.

Files are either a **skill** (`farming`, `fishing`…) or an **activity** (`dungeons`, `slayers`, `kuudra`):
same format, an activity just sets `"kind": "activity"` and usually has `options` (see 1.1).

Two views read the same files:

- **Max a stat**: `/ace max farming_fortune`, page `max/?stat=farming_fortune`: one stat, every step in order.
- **Skill setup**: `/ace setup fishing`, page `max/?setup=fishing`: the whole setup for a skill (gear, pet,
  accessories, enchants, rod parts, upgrades…): every step of every stat in that skill's file merged into one list
  in progression order, showing what's missing. A step that helps several stats shows once with all its gains
  (see 3.3). So the skill files must cover the whole setup, not just the headline stat.

Files:

| File | Owner |
| --- | --- |
| `data/max/<skill>.json` | one per skill: `farming`, `mining`, `combat`, `foraging`, `fishing`, `enchanting`, `alchemy`, `taming`, `carpentry`, `runecrafting`, `hunting` |
| `data/max/<activity>.json` | one per activity: `dungeons`, `slayers`, `kuudra` (more later) |
| `data/max/index.json` | built by `python3 scripts/check_max.py --index` (never edit by hand) |
| `shared/max_engine.js` | the one evaluator (site + node tests); the mod's `MaxEngine.java` copies it rule for rule |

**Check your file before pushing:** `python3 scripts/check_max.py data/max/farming.json`
(schema, ids exist in the Codex, conditions are valid, order sanity). Then `node scripts/test_max_engine.js`.
Look at it in the page: `python3 -m http.server 8767` then `http://localhost:8767/max/?stat=farming_fortune`
(set `localStorage['ace-hypixel.skiplogin']='1'` to skip login).

The person plays **Ironman**: every step needs an `ironman` line (how to get it without the Auction House or
trading), or `"ironman": false` with a `note` if it really can't be had on Ironman.

---

## 1. File

```jsonc
{
  "v": 1,                        // format version, always 1
  "skill": "farming",            // file name without .json
  "name": "Farming",
  "icon": "DIAMOND_HOE",         // item id with an icon in icons/
  "updated": "2026-12-12",       // when the numbers were last checked against the wiki
  "sources": [["Wiki: Farming Fortune", "https://hypixelskyblock.minecraft.wiki/w/Farming_Fortune"]],
  "stats": [ /* Stat, see 2 */ ],
  "kind": "skill",               // or "activity"
  "aliases": ["dungeon", "cata"],  // optional extra words for /ace setup
  "options": [ /* activity choices, see 1.1 */ ],
  "setup": {                     // optional, for /ace setup <skill>
    "stats": ["sea_creature_chance", "fishing_speed"],   // which stats count (default: all in the file)
    "variants": "water",         // optional default variant for the setup view
    "extra": [ /* Steps that belong in the setup but add no stat (gain 0): e.g. Fishing Bag, bait, a sack */ ]
  }
}
```

### 1.1 Activities and options

An activity's setup depends on choices: Dungeons class and floor, Slayer boss and tier, Kuudra tier. Two tools:

- **One stat per main choice** when the choices are really separate guides (Slayers: a stat per boss, `revenant`,
  `tarantula`…, with `phases` = the boss tiers `["T1","T2","T3","T4","T5"]`). A word after the activity picks
  one stat: `/ace setup slayers rev` (stat id, alias or name). `/ace max revenant` works too.
- **`options`** when one list of steps is filtered by choices (Dungeons: class + floor; Kuudra: tier):

```jsonc
"options": [
  { "id": "class", "name": "Class", "choices": [ { "id": "mage", "name": "Mage" }, { "id": "berserk", "name": "Berserk" } ] },
  { "id": "floor", "name": "Floor", "choices": [ { "id": "f7", "name": "F7" }, { "id": "m7", "name": "M7" } ] }
]
```

  A step then says which choices it's for with the object form of `only`: `"only": { "class": ["mage"], "floor":
  ["m5", "m6", "m7"] }` (leave a key out = every choice). `/ace setup dungeons mage m7` matches each word to a
  choice id or name; an option the player didn't pick shows every step. Choice ids must be unique across options.

Steps in an activity often don't add one stat of their own. Use `gain: 0`, put the meaning in `gain_text`
("~40k EHP for T4"), and list the stats it gives with `adds` (`"adds": {"strength": 50, "crit_damage": 30}`,
stat ids from any file: shown in setup, not totalled). Breakpoint steps ("what you need for T4") are
`kind: "other"` with a `have` like `{"slayer": "zombie", "min": 4}` or a `manual`.

## 2. Stat

```jsonc
{
  "id": "farming_fortune",       // unique across ALL files, snake_case. The command uses it: /ace max farming_fortune
  "name": "Farming Fortune",
  "aliases": ["ff", "fortune"],  // other words for the command (lower case, unique across all files)
  "symbol": "☘", "colour": "6", // § colour code of the stat
  "about": "One line: what it does.",
  "variants": [                  // optional: a stat that depends on a choice (crop, sea creature water/lava, mob type...)
    { "id": "wheat", "name": "Wheat", "icon": "WHEAT" }
  ],
  "cap": 2000,                   // optional: hard cap if the game has one
  "phases": ["Early", "Mid", "Late", "End"],  // optional: headings to group steps; default the four above
  "steps": [ /* Step, see 3, IN PROGRESSION ORDER */ ]
}
```

A stat the skill only touches lightly (e.g. Strength in Taming) still belongs to the skill that owns it most;
other files may point at it with a stat of their own (own unique id, e.g. `enchanting_intelligence`) that has
`"see": "intelligence"` instead of `steps`, so it shows in their list and opens the owner's guide.

## 3. Step

```jsonc
{
  "id": "euclid_t1",             // unique within the stat
  "name": "Euclid's Wheat Hoe Tier 1",
  "kind": "item",                // item | armor | equipment | accessory | pet | enchant | reforge | upgrade
                                 // | perk | level | consumable | other  (picks the icon/wording only)
  "phase": "Early",              // one of the stat's phases
  "icon": "THEORETICAL_HOE_WHEAT_1",   // optional, defaults to items[0]
  "items": ["THEORETICAL_HOE_WHEAT_1"],  // item/pet ids this step is about (Codex links + price lookups)
  "slot": "tool:wheat",          // optional: steps sharing a slot REPLACE each other (tool tiers, armor sets,
                                 // pet tiers). gain = increase over the previous step in the same slot.
  "gain": 10,                    // stat added by this step (for a slot: on top of the step before it)
  "gain_text": "+10, +25 at Tier 3",   // optional, when a number alone misleads
  "adds": { "strength": 5 },     // optional: other stats it gives (any file), shown in the setup view
  "levels": { ... },             // optional, for a step done in levels (see 3.2)
  "only": ["wheat"],             // optional: only for these stat variants; or { "class": ["mage"] } for file options (1.1)
  "req": [ /* Conditions that must be met first, see 4 */ ],
  "have": { /* Condition: the player has done this step, see 4 */ },
  "cost": { "coins": 1000000, "bits": 0, "copper": 0, "motes": 0, "gems": 0, "pelts": 0, "north_stars": 0,
            "items": { "ENCHANTED_HAY_BALE": 64 } },   // all optional; items priced live from the Bazaar on the site
  "source": "craft",             // craft | npc | shop | drop | forge | quest | upgrade | bazaar | ah | event | level | other
  "ironman": "Craft at the Garden Desk from 2,560 Wheat...",   // REQUIRED: how to get it on Ironman, or false
  "note": "Optional extra line shown under the step.",
  "wiki": "https://hypixelskyblock.minecraft.wiki/w/Euclid%27s_Wheat_Hoe",
  "gear": "tool"                 // optional: which gear tab it shows under (see 3.4); normally worked out for you
}
```

### 3.1 Order

Steps are shown in the order written. That order **is** the advice: cheapest gain per effort and what unlocks
first. A step whose `req` isn't met yet still shows, locked. Within a `slot`, list tiers lowest first.
If the player `have`s a later step in a slot, the earlier ones in that slot count as done too (you own the
Tier 3 hoe, so Tier 1 and 2 are behind you).

### 3.2 Levelled steps

For things done in levels (Garden crop upgrades, Cultivating, an enchant from I to V, a pet from 1 to 100, Anita
perks, HotM nodes, Wisdom levels…) use one step with `levels` instead of one step per level:

```jsonc
"levels": {
  "max": 9,
  "now": { "path": "garden.crop_upgrade_levels.WHEAT" },   // a Condition without "min": its value is the level
  "gain": [5, 5, 5, 5, 5, 5, 5, 5, 5],      // gain per level (length = max); or one number for "same every level"
  "cost": [ { "copper": 5 }, { "copper": 10 } ]   // optional, per level, same shape as cost
}
```

`gain` (the step's top-level one) is then the total for all levels; the page shows `3/9` and what's left.
Leave `have` out: a levelled step is done when `now >= max`.

### 3.3 The same thing in several stats

When one item/upgrade adds to more than one stat of the same file (a rod part giving Fishing Speed **and** Sea
Creature Chance, a pet giving fortune **and** wisdom), give it **the same step `id` in each stat**, with the
same `have`/`levels.now`, and that stat's own `gain`. The setup view merges steps by id and lists every gain.
Different things must have different ids (the checker fails if two steps share an id but not `have`).
Setup order is by phase, then the order steps first appear in the file, so put the main stat first.

### 3.4 Gear tabs

The page and the mod's setup screen split a list into tabs: All, Armor, the tool tab (named Rod for fishing,
Weapon for combat/dungeons/slayers/kuudra, Tool otherwise), Equipment, Accessories, Pets, Consumables, Upgrades &
perks. `gearOf` in `shared/max_engine.js` picks the tab from `kind`, then `slot` + `name` words ("on all armor",
"on your necklace", "rod"...): pets, accessories, armor, equipment and consumables by kind, perks and levels to
Upgrades, a bare enchant/reforge/item to the tool tab. If a step lands in the wrong tab, set `"gear"` to one of
`armor`, `tool`, `equipment`, `accessories`, `pets`, `consumables`, `upgrades`.

## 4. Conditions (`have`, `req`, `levels.now`)

One small language, so the site and the mod agree. Every condition has a **value** (a number) and passes when
value ≥ `min` (default 1). A value of `null` means "can't tell" (API off, not logged in): shown as unknown, never
as missing.

| Condition | Value | Example |
| --- | --- | --- |
| `{"item": ["ID", …]}` | how many of these the player has anywhere (inventory, armor, equipment, wardrobe, ender chest, backpacks, vault, bags incl. Accessory Bag, sacks, Museum) | `{"item": ["FARMING_TALISMAN"]}` |
| `{"pet": "ELEPHANT", "rarity": "LEGENDARY"}` | best level of that pet at or above the rarity (0 if none). `rarity` optional | `{"pet": "ELEPHANT", "rarity": "LEGENDARY", "min": 100}` |
| `{"held": ["PET_ITEM_…", …], "pet": "ELEPHANT"}` | how many pets hold one of these pet items (`pets_data.pets[].heldItem`). `pet` optional | `{"held": ["GREEN_BANDANA"]}` |
| `{"enchant": "harvesting", "on": ["ID", …]}` | highest level of the enchant on any owned item in `on` (any item if `on` is left out). Enchant names are the API's lower case keys | `{"enchant": "harvesting", "min": 5}` |
| `{"attr": "farmed_cultivating", "on": [...]}` | highest number in that ExtraAttributes key on an owned item in `on` (string/bool keys: 1 if set). `"eq": "value"` compares strings instead | `{"attr": "modifier", "eq": "blessed", "on": [...]}` |
| `{"reforge": "blessed", "on": [...]}` | 1 if an owned item in `on` has that reforge (shorthand for attr modifier) | |
| `{"skill": "FARMING"}` | skill level (FARMING, MINING, COMBAT, FORAGING, FISHING, ENCHANTING, ALCHEMY, TAMING, CARPENTRY, RUNECRAFTING, SOCIAL, HUNTING) | `{"skill": "FARMING", "min": 50}` |
| `{"hotm": true}` / `{"hotf": true}` | Heart of the Mountain / Forest tier | `{"hotm": true, "min": 7}` |
| `{"coll": "WHEAT"}` | highest unlocked collection tier | `{"coll": "WHEAT", "min": 9}` |
| `{"slayer": "zombie"}` | slayer level | `{"slayer": "spider", "min": 7}` |
| `{"floor": 7}` / `{"master": 7}` | completions of that Catacombs / Master Mode floor | `{"floor": 7}` |
| `{"path": "member.x.y"}` | a number (true = 1, missing = 0) read from the API. Roots: `member.` (your profile member), `profile.` (the whole profile, e.g. `profile.community_upgrades`), `garden.` (Garden API), `museum.` (your Museum entry). `*` in a path sums every child | `{"path": "member.jacobs_contest.perks.farming_level_cap", "min": 10}` |
| `{"mayor": ["Perk name", …]}` | 1 if the current mayor or minister has one of these perks (from the election API, same as the Mayor page; perk names as the game shows them, case and punctuation ignored). Unknown if the election can't load. Use this, not `manual`, for mayor perks | `{"mayor": ["Luck of the Sea 2.0"]}` |
| `{"manual": "text"}` | can't be read from the API: the player ticks it themselves (saved per profile). `text` says what to check | `{"manual": "Bought the Carrot Candle from Anita"}` |
| `{"any": [ … ]}` | largest value of the conditions in it | |
| `{"all": [ … ]}` | smallest value (each inner condition must pass its own `min`; `all` passes when every one does) | |

Checked against a real profile (Dec 12): attribute shards are `member.attributes.stacks.<lower_case_id>` (shards
owned, only listed once you have one). The key is the Codex id `ATTRIBUTE_SHARD_<KEY>;1` in lower case, NOT the
ability name: Creature Fisher (Bogged) is `hunter`, Sea Wisdom is `fishing_experience`, Hunter's Fang is
`hunters_fangs`, Kat's Favorite is `kat_favorite` (check_max.py warns otherwise). Essence shop perks are
`member.player_data.perks.<NEU essenceshops.json id>` (Eagle's Advantage is `eagle_advantage`); Kuudra runs are
`member.nether_island_player_data.kuudra_completed_tiers.{none,hot,burning,fiery,infernal}`; HotM/HotF nodes are `member.skill_tree.nodes.mining.<node>` /
`.foraging.<node>` (values are strings; the engine reads the player's **active** loadout slot for you); Garden crop
upgrades are `garden.crop_upgrade_levels.<CROP>` (0 = left out); Booster Cookie is `member.profile.cookie_buff_active`;
pet items held by pets use the `held` condition (`heldItem` is a string). There is no `member.player_stats.mining`.

Prefer `path` over `manual` whenever the API has it. Check paths against a real profile: on the PC the relay is
`https://jerry.aceclan.lol/mc/hypixel/v2/skyblock/profile?profile=<id>`; in the cloud there is a fixture at
`scripts/fixtures/max_profile.json` (shape only). If you're not sure a path exists, use `any` of the path and a
`manual`, so it still works when the API doesn't have it.

## 5. Which file owns which stat

Stat ids are unique across files. Suggested owners (a thread may add more; run `check_max.py --index`
to see what's taken):

| File | Stats |
| --- | --- |
| farming | `farming_fortune` (variants: each crop), `farming_wisdom`, `bonus_pest_chance` |
| mining | `mining_speed`, `mining_fortune`, `ore_fortune`, `block_fortune`, `gemstone_fortune`, `pristine`, `mining_spread`, `breaking_power`, `mining_wisdom`, `heat_resistance`, `cold_resistance` |
| combat | `health`, `defense`, `true_defense`, `strength`, `crit_damage`, `crit_chance`, `attack_speed`, `ferocity`, `intelligence`, `ability_damage`, `magic_find`, `speed`, `vitality`, `mending`, `combat_wisdom` |
| foraging | `foraging_fortune`, `sweep`, `foraging_wisdom` |
| fishing | `sea_creature_chance`, `fishing_speed`, `treasure_chance`, `double_hook_chance`, `trophy_fish_chance`, `fishing_wisdom` |
| enchanting | `enchanting_wisdom` |
| alchemy | `alchemy_wisdom` |
| taming | `pet_growth` (was Pet Luck, renamed in 0.28), `exp_share_rate`, `taming_wisdom`, `taming_level` |
| slayers | one per boss: `revenant`, `tarantula`, `sven`, `voidgloom`, `inferno`, `riftstalker` |
| dungeons | e.g. `catacombs_level`, `class_level` stats, or just `setup` with options class + floor |
| kuudra | e.g. per-tier setup with option `tier` |
| carpentry | `carpentry_wisdom` |
| runecrafting | `runecrafting_wisdom` |
| hunting | `hunter_fortune` (if that's the current name), `hunting_wisdom` |

A skill with few stats can also have a stat for the skill itself, e.g. `enchanting_level` ("max out Enchanting
XP": the fastest XP methods in order), using `kind: "level"` steps.

## 6. Rules of thumb for the skill threads

- Attribute shard ids (`SHARD_…`, from `data/shards.json`) are fine too.
- Use Codex item ids (`data/codex/index.json`). Pets: Codex id with rarity number (`ELEPHANT;4` = Legendary) in `items`, `"icon": "PET_ELEPHANT"`, and `{"pet": "ELEPHANT", ...}` in `have`.
- A worked example of every feature: `data/max/_example.json` (files starting with `_` aren't loaded).
- Numbers from the community wiki (hypixelskyblock.minecraft.wiki; the official wiki is closed). Put the page in `wiki`.
- Every source of the stat goes in, even tiny ones, so "max" really is max. Put the minor ones late.
- Gains are what the step adds at full strength (max upgrades, max level). Use `gain_text` when it depends.
- Don't add things that are removed from the game, or Rift-only stats unless the stat is a Rift stat.
- Ironman wording: say where it comes from (craft from X, Y drop, Z shop for N copper), not "buy on AH".
- Keep a file under ~300 KB. Don't touch other skills' files; ask in your thread if you need a new condition type.

## Pictures and other names (Dec 13)

`check_max.py --index` also writes `"icons"` into index.json: item id -> file in `icons/` for every id whose picture
isn't simply `icons/<id>.png` (pets -> `PET_<TYPE>`, enchant books -> `ENCHANTED_BOOK`, attribute shards ->
`SHARD_<NAME>`, `LOG-1` -> `LOG:1`). It warns about ids with no local picture; the page then tries
sky.coflnet.com. Steps with no `icon` or `items` get a picture for their `kind` (level, perk, enchant...).

Stat and skill `aliases` work everywhere: `/ace max crit dmg`, `/ace setup cata mage m7`,
`/ace setup fishing sea creature chance`, and in URLs (`?stat=ff`, `?setup=rc`). Matching ignores case, spaces,
dashes and underscores; after the skill, the longest run of words that names an option or a stat wins.

