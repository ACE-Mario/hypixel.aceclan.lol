/* Craft Planner (hypixel.aceclan.lol/ironman/): breaks any item down to raw materials, with a recipe tree, unlocks,
 * crafting steps in order, and a Shops tab (shops.js).
 *
 * Where things come from:
 *  - Recipes: data/recipes.json, the same file the Codex and the mod use (one download, cached by the browser);
 *    wiki links and the enchant shimmer from the Codex lore files (data/codex/lore/NN.json).
 *  - The search list: Hypixel's public items list (no key needed), kept for a day.
 *  - How to get a raw material (mine / NPC / drop...): data/recipes.json, loaded the first time it's needed.
 *  - Prices, unlocks, forge set-up, Ironman / Coins switch: shared/craft.js (Craft.*), shared with the Forge planner
 *    and the Codex. Your items: the logged-in profile (U.profileBar in shared/sb.js).
 *
 * The mod: "Show in game" posts the plan's raw materials + crafting graph to Jerry (/mc/plan) under a private code;
 * the mod's HUD reads it with /jerry plan link <code>. The mod's own plan list is the synced "plans" file
 * (shared/sync.js, bottom of this file). Links in: ?item=ID&qty=N, ?items=ID:n,ID:n&name=... (a custom set). */
'use strict';

/* ---------- config ---------- */
const ITEMS_API = 'https://api.hypixel.net/v2/resources/skyblock/items';
const STORE_KEY = 'ironman-planner.v1';
const RECIPE_CACHE_KEY = 'ironman-planner.recipes.v2';   // the old per-item recipe cache: removed on load
const LIST_CACHE_KEY = 'ironman-planner.list.v1';
const LIST_TTL = 864e5;         // 1 day
const MAX_NODES = 6000;   // a tree bigger than this is cut off (some end-game items have huge trees)

// Minecraft colour codes -> CSS, rarity -> colour code.
const MC = { 0: '#8a8a8a', 1: '#6b6bff', 2: '#3cc13c', 3: '#3cc1c1', 4: '#d94040', 5: '#c04ad0', 6: '#ffaa00', 7: '#aaaaaa',
  8: '#8a8a8a', 9: '#6f6fff', a: '#55ff55', b: '#55ffff', c: '#ff5555', d: '#ff55ff', e: '#ffff55', f: '#ffffff' };
const TIER = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6', MYTHIC: 'd', DIVINE: 'b',
  SPECIAL: 'c', VERY_SPECIAL: 'c', SUPREME: '4', ULTIMATE: '4' };

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => (+n).toLocaleString(undefined, { maximumFractionDigits: 2 });
function coins(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return num(n);
}
function dur(sec) {
  if (!sec) return '0m';
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.round(sec % 3600 / 60);
  return [d && d + 'd', h && h + 'h', m && m + 'm'].filter(Boolean).join(' ') || '<1m';
}
function readLS(key, fb) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fb; } catch { return fb; } }
function writeLS(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } }
// WISE_DRAGON_HELMET -> Wise Dragon Helmet
const pretty = id => id.split(/[_;]/).map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200);
}

/* ---------- item list (search) ---------- */
let itemList = [];   // [{id, name, tier, lc (lower-case name)}]
const listById = new Map();
function setList(items) {
  itemList = items;
  listById.clear();
  for (const i of items) listById.set(i.id, i);
  for (const i of items) i.lc = i.name.toLowerCase();
}
// The search list from Hypixel's items API (cached a day; an old copy is used if the API is down).
async function loadItemList() {
  const c = readLS(LIST_CACHE_KEY, null);
  if (c && Date.now() - c.t < LIST_TTL) { setList(c.items); return; }
  try {
    const r = await fetch(ITEMS_API);
    const j = await r.json();
    const items = j.items.map(i => ({ id: i.id, name: i.name.replace(/§./g, ''), tier: i.tier || 'COMMON' }));
    setList(items);
    writeLS(LIST_CACHE_KEY, { t: Date.now(), items });
  } catch {
    if (c) setList(c.items);
    else toast('Could not load the item list. You can still type an item ID like HYPERION.');
  }
}

/* ---------- recipes ---------- */
// Every recipe comes from the site's own data/recipes.json (built from the NEU repo by scripts/extract_recipes.py,
// the same file the Codex and the mod use), so a plan here breaks down exactly like the Codex and /jerry plan do.
// It used to fetch each item's NEU file from GitHub one by one (hundreds of requests for a big tree); now it's one
// file, which the browser caches. The few things recipes.json leaves out (wiki link, enchant shimmer) come from the
// Codex's lore files, 64 small files split by a hash of the id, each fetched once.
const info = new Map();      // id -> parsed item: { name, req, wiki, vanilla, glint, recipes }
const pending = new Map();   // id -> lookup in flight (so 50 tree nodes needing one item look it up once)
try { localStorage.removeItem(RECIPE_CACHE_KEY); } catch { /* the old per-item GitHub cache isn't used any more */ }

/** data/recipes.json, loaded once and shared with sourceOf() and the Shops tab (srcData). */
let recipesP = null;
function recipeData() {
  if (!recipesP) {
    recipesP = fetch('../data/recipes.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => { if (!srcData) { srcData = d; if (last) render(last); } return d; });
    recipesP.catch(() => { recipesP = null; });   // a failed load is tried again next time
  }
  return recipesP;
}

/** The Codex lore entry for an id: { wiki: [urls], glint, vanilla, req } or null. bucket() = codex_bucket() in
    scripts/extract_codex.py (and bucket() in codex/app.js): the same hash picks the same file. */
const loreFiles = new Map();
function loreFor(id) {
  let h = 0;
  for (const ch of id) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
  const b = String(h % 64).padStart(2, '0');
  if (!loreFiles.has(b)) loreFiles.set(b, fetch('../data/codex/lore/' + b + '.json').then(r => r.ok ? r.json() : {}).catch(() => ({})));
  return loreFiles.get(b).then(m => m[id] || null);
}

// "ID:3" -> {id, count} (crafting grids in recipes.json store each slot this way)
function stack(s) {
  if (!s || typeof s !== 'string') return null;
  const i = s.lastIndexOf(':');
  if (i < 0) return { id: s, count: 1 };
  return { id: s.slice(0, i), count: parseFloat(s.slice(i + 1)) || 1 };
}
// Add up repeated inputs and pull coins out: {inputs: [{id, count}], coins}.
function merge(list) {
  const m = new Map();
  for (const s of list) if (s && s.id) m.set(s.id, (m.get(s.id) || 0) + s.count);
  let c = 0; const inputs = [];
  for (const [id, count] of m) { if (id === 'SKYBLOCK_COIN') c += count; else inputs.push({ id, count }); }
  return { inputs, coins: c };
}
const pairs = list => (list || []).map(([id, count]) => ({ id, count }));   // recipes.json's [[id, n], ...]

// Which recipe kinds the planner breaks an item into, in the order it offers them (the first is the default).
// Drops, chests, mining and the like aren't steps you plan: an item that only comes that way is a raw material.
const PLAN_TYPES = ['craft', 'forge', 'kat', 'trade', 'npc'];

/** One recipes.json recipe -> {type, inputs, coins, count, duration?}, or null when the planner doesn't use it. */
function parseRecipe(r) {
  let out = null;
  if (r.type === 'craft') out = { type: 'craft', ...merge((r.grid || []).map(stack)), count: r.out || 1 };
  else if (r.type === 'forge') out = { type: 'forge', ...merge(pairs(r.in)), count: r.out || 1, duration: r.time || 0 };
  else if (r.type === 'kat') out = { type: 'kat', ...merge(pairs(r.in)), count: 1, duration: r.time || 0 };
  else if (r.type === 'trade') out = { type: 'trade', ...merge(pairs(r.in)), count: r.out || 1 };
  else if (r.type === 'npc') {
    // Only NPCs that trade items for it (Anita's Ring, Kuudra Key, Witch's Artifact...): those break down into
    // what the NPC takes, like the mod's /jerry plan does. Something an NPC sells for coins alone stays a raw
    // material (you'd gather or buy it), so plain shop items don't turn every leaf of the tree into "coins".
    out = { type: 'npc', ...merge(pairs(r.in)), count: r.out || 1 };
    if (!out.inputs.length) return null;
  }
  if (!out || (!out.inputs.length && !out.coins)) return null;
  return out;
}
// Same type, output count and inputs = the same recipe (NEU often lists a recipe twice).
const sig = r => r.type + '|' + r.count + '|' + r.inputs.map(i => i.id + ':' + i.count).sort().join(',');

/** Everything the planner keeps about one item, from recipes.json + its Codex lore entry. */
function parseItem(id, R, lore) {
  const name = (R.names || {})[id];
  const raw = (R.items || {})[id] || [];
  if (!name && !raw.length) return { name: null, req: [], wiki: null, vanilla: false, recipes: [], missing: true };
  const recipes = [];
  for (const t of PLAN_TYPES) for (const r of raw) {
    if (r.type !== t) continue;
    const p = parseRecipe(r);
    if (p && !recipes.some(x => sig(x) === sig(p))) recipes.push(p);
  }
  // Unlocks: craft and forge recipes carry the item's own requirement ("Mithril VII", "Revenant Horror 5"...),
  // written by req_text() in extract_recipes.py; split it so each shows on its own line.
  const req = [];
  for (const r of raw) if ((r.type === 'craft' || r.type === 'forge') && r.req)
    for (const part of r.req.split(', ')) if (!req.includes(part)) req.push(part);
  return {
    name: name ? '§' + (name[0] || 'f') + name[1] : null,
    req,
    wiki: lore && lore.wiki ? lore.wiki[0] : null,
    vanilla: (R.vanilla || []).includes(id) || !!(lore && lore.vanilla),
    glint: !!(lore && lore.glint),
    recipes,
  };
}
/** Look an item up. Resolves to its parsed data; if recipes.json can't be loaded the item is marked `offline` so
    the page can say recipes are missing (and the next refresh tries again). */
function fetchItem(id) {
  if (info.has(id)) return Promise.resolve(info.get(id));
  if (pending.has(id)) return pending.get(id);
  const p = Promise.all([recipeData(), loreFor(id)])
    .then(([R, lore]) => { const d = parseItem(id, R, lore); info.set(id, d); return d; })
    .catch(() => ({ name: null, req: [], wiki: null, vanilla: false, recipes: [], missing: true, offline: true }))
    .finally(() => pending.delete(id));
  pending.set(id, p);
  return p;
}

const COIN = 'SKYBLOCK_COIN';
const PUA = /[-]/g; // Minecraft font glyphs (e.g. the gemstone symbol) show as boxes on the web
// Names keep their § colour code (nameHTML turns it into a colour); plainName drops it.
function nameStr(id) {
  return nameRaw(id).replace(PUA, '').replace(/\s+/g, ' ');
}
function nameRaw(id) {
  if (id === COIN) return '§6Coins';
  const i = info.get(id);
  if (i && i.name) return i.name;
  const l = listById.get(id);
  if (l) return '§' + (TIER[l.tier] || 'f') + l.name;
  return '§f' + pretty(id);
}
function nameHTML(id) {
  const s = nameStr(id);
  const m = s.match(/§([0-9a-f])/i);
  return `<span class="mc" style="color:${m ? MC[m[1].toLowerCase()] : MC.f}">${esc(s.replace(/§./g, '').trim())}</span>`;
}
const plainName = id => nameStr(id).replace(/§./g, '').trim();
// "wiki ↗" link: NEU's wiki link when it has one, else a wiki search.
function wikiLink(id) {
  if (isCustom(id) || id === COIN) return '';
  const i = info.get(id);
  const url = (i && i.wiki) || 'https://hypixelskyblock.minecraft.wiki/w/Special:Search?search=' + encodeURIComponent(plainName(id));
  return `<a class="wiki" href="${esc(url)}" target="_blank" rel="noopener" title="Open on the wiki">wiki ↗</a>`;
}

/* ---------- plans ---------- */
// Everything saved: plans, the active one, open tab, view settings and custom items.
// A plan: {id, name, target, qty, have: {id: n}, fromProfile: [ids filled in from the profile], raw: {id: true =
// treat as raw / false = break down}, choice: {id: recipe index}, done: {id: true = ticked as made}}.
let state = readLS(STORE_KEY, null) || { plans: [], active: null, tab: 'raw', hideDone: false };
function saveState() { writeLS(STORE_KEY, state); }
// New plan, starting with what the profile holds (if it has been read).
function makePlan(name) {
  const counts = profileCounts || {};
  const p = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, target: null, qty: 1, have: { ...counts }, fromProfile: Object.keys(counts), raw: {}, choice: {}, done: {} };
  state.plans.push(p); state.active = p.id; saveState();
  return p;
}
const plan = () => state.plans.find(p => p.id === state.active) || null;

/* ---------- custom items: one target made of several items ---------- */
const SET4 = ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'];
const PRESETS = [
  ['Full Divan Armor', 'DIVAN'], ['Full Sorrow Armor', 'SORROW'], ['Full Glacite Armor', 'GLACITE'],
  ['Full Final Destination', 'FINAL_DESTINATION'], ['Full Fermento Armor', 'FERMENTO'], ['Full Superior Dragon', 'SUPERIOR_DRAGON'],
].map(([name, base]) => ({ id: 'CUSTOM_FULL_' + base, name, preset: true, items: SET4.map(s => ({ id: base + '_' + s, count: 1 })) }));
const isCustom = id => /^CUSTOM_/.test(id);
const newCustomId = () => 'CUSTOM_' + Date.now().toString(36).toUpperCase();
state.custom = state.custom || [];
const allCustom = () => PRESETS.concat(state.custom);
const customById = id => allCustom().find(c => c.id === id) || null;
// A custom item is planned as an item with one "set" recipe made of its parts.
function registerCustom(c) {
  info.set(c.id, {
    name: '§d' + c.name, req: [], wiki: null, vanilla: false, glint: false, custom: true,
    recipes: [{ type: 'set', inputs: c.items.map(i => ({ id: i.id, count: i.count })), coins: 0, count: 1 }],
  });
}
allCustom().forEach(registerCustom);

// Is this item a leaf of the tree? The plan's own choice wins; otherwise anything without a recipe, and vanilla
// items (NEU has recipes for planks etc. that nobody wants listed).
function isRaw(p, id, inf) {
  if (p.raw[id] !== undefined) return p.raw[id];
  return !inf.recipes.length || inf.vanilla;
}

/* ---------- compute ---------- */
// Walk the recipe tree of the plan's target. Returns the tree (root), raw materials (id -> qty), ids whose recipes
// aren't loaded yet (missing: refresh() fetches them and runs this again), the crafting steps, unlocks needed, coins,
// forge and Kat time. What you have is taken off as the walk goes (pool), first come first served.
function compute(p) {
  const pool = { ...p.have };
  const raw = new Map();
  const missing = new Set();
  const steps = new Map();
  const reqs = new Map();
  let coinTotal = 0, forge = 0, kat = 0, nodes = 0, truncated = false;

  function walk(id, qty, path) {
    nodes++;
    // key = the path from the root, so the same item in two places of the tree is two nodes (open/closed separately).
    const key = path.length ? path.join('>') + '>' + id : id;
    const n = { id, qty, key, depth: path.length, children: [] };
    const inf = info.get(id);
    if (!inf) { missing.add(id); n.loading = true; return n; }
    for (const r of inf.req) {
      if (!reqs.has(r)) reqs.set(r, new Set());
      reqs.get(r).add(id);
    }
    n.hasRecipe = inf.recipes.length > 0;
    const cyc = path.includes(id);
    if (cyc || nodes > MAX_NODES || isRaw(p, id, inf)) {
      if (nodes > MAX_NODES) truncated = true;
      n.raw = true; n.cyc = cyc;
      raw.set(id, (raw.get(id) || 0) + qty);
      return n;
    }
    const use = Math.min(pool[id] || 0, qty);
    if (use) pool[id] -= use;
    n.used = use;
    const need = qty - use;
    if (need <= 0) return n;
    const ri = Math.min(p.choice[id] || 0, inf.recipes.length - 1);
    const r = inf.recipes[ri];
    const crafts = Math.ceil(need / r.count - 1e-9);   // - 1e-9: 3 / 0.1-style float noise mustn't add a whole craft
    Object.assign(n, { recipe: r, ri, crafts, extra: crafts * r.count - need, options: inf.recipes });
    // Spares from rounding up go back in the pool, so the next place that needs this item uses them first.
    if (n.extra > 0) pool[id] = (pool[id] || 0) + n.extra;
    // A ticked step is already made: its ingredients were used up, so don't ask for them again.
    const made = r.type !== 'set' && !!p.done[id];
    n.made = made;
    if (!made) {
      coinTotal += r.coins * crafts;
      if (r.type === 'forge') forge += r.duration * crafts;
      if (r.type === 'kat') kat += r.duration * crafts;
    }
    const next = path.concat(id);
    if (!made) for (const inp of r.inputs) n.children.push(walk(inp.id, inp.count * crafts, next));
    if (r.coins && !made) {
      // Coins show up as their own ingredient, so they appear in the tree and the raw materials list.
      const q = r.coins * crafts;
      n.children.push({ id: COIN, qty: q, key: n.key + '>' + COIN, depth: n.depth + 1, children: [], raw: true, coin: true });
      raw.set(COIN, (raw.get(COIN) || 0) + q);
    }
    const s = steps.get(id);
    if (r.type === 'set') { /* a custom bundle isn't a real craft */ }
    else if (s && s.ri === ri) { s.crafts += crafts; s.out += crafts * r.count; }
    else if (!s) steps.set(id, { id, ri, recipe: r, crafts, out: crafts * r.count });
    return n;
  }

  const root = p.target ? walk(p.target, p.qty, []) : null;
  return { root, raw, missing, steps: [...steps.values()], reqs, coins: coinTotal, forge, kat, truncated };
}

/* ---------- refresh loop ---------- */
let tok = 0, last = null;   // tok: a newer refresh() makes older ones stop; last = the latest compute() result
// Compute, draw, fetch the recipes it was missing, and repeat until the whole tree is loaded (80 rounds at most).
async function refresh() {
  const my = ++tok;
  const p = plan();
  renderPlans();
  if (!p || !p.target) { last = null; render(null); return; }
  let res = compute(p);
  render(res);
  let rounds = 0;
  while (res.missing.size && rounds++ < 80) {
    status(`Loading recipes… ${info.size} items so far`);
    await Promise.all([...res.missing].map(fetchItem));
    if (my !== tok) return;
    res = compute(p);
    render(res);
  }
  if (my !== tok) return;
  const offline = [...info.values()].some(i => i.offline);
  status(res.truncated ? 'This tree is huge, so it was cut off. Mark some branches as gathered to shorten it.'
    : offline ? 'Some recipes could not be downloaded (offline?). They are shown as raw materials.' : '');
}
function status(s) { $('#status').textContent = s; }

/* ---------- coins mode, unlocks, sources, forge schedule (shared/craft.js) ---------- */
const coinMode = () => Craft.mode.get() === 'coins';
let unl = null;          // what the profile has unlocked (Craft.unlocks)
let forgeSetup = null;   // { tier, slots, qf } from the profile
let moltenNow = null;    // Cole's Molten Forge on right now?
Craft.moltenForge().then(m => { moltenNow = m; if (last && m) render(last); });
/** Cheapest coins for one: buy it, or make it with its cheapest recipe from cheapest parts. {v, how, ri} */
const cheapMemo = new Map();
function cheapest(id, seen = new Set()) {
  if (id === COIN) return { v: 1, how: 'coins' };
  if (cheapMemo.has(id)) return cheapMemo.get(id);
  const b = Craft.buy(id);
  let best = b ? { v: b.v, how: b.src } : { v: Infinity, how: '' };
  const inf = info.get(id);
  if (inf && !seen.has(id) && !inf.vanilla) {
    seen.add(id);
    inf.recipes.forEach((r, ri) => {
      if (r.type === 'set') return;
      let t = r.coins;
      for (const i of r.inputs) t += cheapest(i.id, seen).v * i.count;
      t /= r.count || 1;
      if (t < best.v) best = { v: t, how: 'make', ri };
    });
    seen.delete(id);
  }
  if (!seen.size) cheapMemo.set(id, best);
  return best;
}
/** Make vs buy for one item: { buy, make, ri (cheapest recipe) } in coins (Infinity when unknown). */
function makeOrBuy(id) {
  const b = Craft.buy(id);
  const inf = info.get(id);
  let make = Infinity, ri = 0;
  if (inf) inf.recipes.forEach((r, i) => {
    if (r.type === 'set') return;
    let t = r.coins;
    for (const x of r.inputs) t += cheapest(x.id).v * x.count;
    t /= r.count || 1;
    if (t < make) { make = t; ri = i; }
  });
  return { buy: b ? b.v : Infinity, src: b && b.src, make, ri };
}
/** Coins mode: buy what's cheaper to buy, make the rest with its cheapest recipe. Runs again as new recipes load. */
async function cheapestPath() {
  const p = plan(); if (!p || !last) return;
  await Craft.prices();
  for (let round = 0; round < 6; round++) {
    cheapMemo.clear();
    let changed = false;
    for (const n of treeNodes(last.root)) {
      if (n.depth === 0 || n.coin || !info.get(n.id) || !info.get(n.id).recipes.length) continue;
      const m = makeOrBuy(n.id);
      if (!isFinite(m.buy) && !isFinite(m.make)) continue;
      const wantRaw = m.buy <= m.make;
      if (p.raw[n.id] !== wantRaw) { p.raw[n.id] = wantRaw; changed = true; }
      if (!wantRaw && (p.choice[n.id] || 0) !== m.ri) { p.choice[n.id] = m.ri; changed = true; }
    }
    saveState();
    if (!changed) break;
    await refresh();
  }
  toast('Set every step to the cheapest way: buy or make.');
}

/** How to get a raw material, from data/recipes.json (the same load as the recipes: recipeData()). */
let srcData = null, srcLoading = false;
function loadSources() {
  if (srcData || srcLoading) return;
  srcLoading = true;
  recipeData().catch(() => { srcData = { items: {} }; });   // same download as the recipes themselves
}
function sourceOf(id) {
  if (!srcData || id === COIN) return '';
  const rs = srcData.items[id] || [];
  const isl = k => (srcData.islands || {})[k] || '';
  const out = [];
  const mine = rs.find(r => r.type === 'mine');
  if (mine) {
    const b = (srcData.blocks || {})[mine.block] || {};
    out.push('Mine ' + (b.name || U.pretty(mine.block)) + (b.where && b.where.length ? ' (' + b.where.map(isl).filter(Boolean).slice(0, 2).join(', ') + ')' : ''));
  }
  const npcs = rs.filter(r => r.type === 'npc' && r.npc);
  if (npcs.length) {
    const r = npcs[0], n = (srcData.npcs || {})[r.npc] || {};
    const c = (r.in || []).find(x => x[0] === COIN);
    out.push('Buy from ' + (n.name || U.pretty(r.npc)) + (n.island ? ' (' + isl(n.island) + ')' : '') + (c ? ' for ' + coins(c[1] / (r.out || 1)) + ' each' : ''));
  }
  const drops = rs.filter(r => r.type === 'drop');
  if (drops.length) {
    const names = [...new Set(drops.map(r => r.mob))];
    out.push('Drop: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : ''));
  }
  const other = { dungeon_chest: 'Dungeon chests', kuudra_chest: 'Kuudra chests', greenhouse_mutation: 'Greenhouse mutation', dark_auction: 'Dark Auction',
    brewing: 'Brewing', chocolate_shop: 'Chocolate Factory shop', skymart: 'SkyMart', trade: 'Trade', furnace: 'Smelt' };
  for (const [t, label] of Object.entries(other)) {
    const r = rs.filter(x => x.type === t);
    if (!r.length) continue;
    if (t === 'dungeon_chest') out.push(label + ' ' + [...new Set(r.map(x => x.floor))].slice(0, 4).join(', '));
    else if (t === 'kuudra_chest') out.push(label + ' (' + [...new Set(r.map(x => x.tier))].join(', ') + ')');
    else out.push(label);
  }
  return out.slice(0, 3).join(' · ');
}

/** Forge steps of the plan fitted into your forge slots (each waits for the forge parts it uses). */
// Forge slots and time cut: the Forge planner's saved settings when there are any, else the profile's.
// Cole's Molten Forge perk takes 25% off on top of Quick Forge.
function forgeSettings() {
  const f = readLS('ace-hypixel.forge.v2', null);
  const slots = f && f.slots ? f.slots : forgeSetup ? forgeSetup.slots : 2;
  const qf = f && f.qf !== undefined ? f.qf : forgeSetup ? forgeSetup.qf : 0;
  const cole = f && f.cole ? f.cole === 'on' || (f.cole === 'auto' && moltenNow === true) : moltenNow === true;
  return { slots, cut: Math.min(100, Craft.quickForgePct(qf) + (cole ? 25 : 0)) };   // Molten Forge: 25% off
}
// Fit the plan's (unticked) forge steps into the forge slots: {span: total time, slots, cut, forges, jobs}.
function forgeSchedule(p, res) {
  const fs = forgeSettings();
  const forges = res.steps.filter(s => s.recipe.type === 'forge' && !p.done[s.id]);
  if (!forges.length) return null;
  const ids = new Set(forges.map(s => s.id));
  const jobs = [];
  // deepest first: a forge's parts come before it in the steps list
  for (const s of forges) {
    const after = s.recipe.inputs.map(i => i.id).filter(id => ids.has(id));
    for (let k = 0; k < s.crafts; k++) jobs.push({ key: s.id, dur: s.recipe.duration * (1 - fs.cut / 100), after });
  }
  const placed = Craft.schedule(jobs, Array(fs.slots).fill(0));
  return { span: Math.max(...placed.map(j => j.end)), slots: fs.slots, cut: fs.cut, forges, jobs: placed.length };
}

/* ---------- render ---------- */
// The plan picker.
function renderPlans() {
  const sel = $('#planSelect');
  sel.innerHTML = state.plans.length
    ? state.plans.map(p => `<option value="${p.id}" ${p.id === state.active ? 'selected' : ''}>${esc(p.name)}</option>`).join('')
    : '<option value="">No plans yet</option>';
  sel.disabled = !state.plans.length;
  $('#renamePlan').disabled = $('#deletePlan').disabled = !plan();
}

// Draw the whole plan view from a compute() result: header, stat cards, tab badges and the open tab. Keeps the focus
// in the box you were typing in (data-focus), since the HTML is rebuilt on every change.
function render(res) {
  last = res;
  const p = plan();
  const has = !!(p && p.target);
  $('#empty').hidden = has;
  $('#planView').hidden = !has;
  if (!has || !res) return;

  const focus = document.activeElement && document.activeElement.dataset.focus;

  // target header
  $('#targetName').innerHTML = `${num(p.qty)}× ${nameHTML(p.target)}`;
  const tInf = info.get(p.target);
  $('#targetReq').innerHTML = tInf ? tInf.req.map(reqChip).join('') : '';
  $('#targetWiki').hidden = isCustom(p.target);
  $('#editCustom').hidden = !state.custom.some(c => c.id === p.target);
  $('#targetWiki').href = (tInf && tInf.wiki) || 'https://hypixelskyblock.minecraft.wiki/w/Special:Search?search=' + encodeURIComponent(plainName(p.target));
  $('#qty').value = p.qty;

  // stats
  let need = 0, got = 0, doneTypes = 0;
  for (const [id, q] of res.raw) {
    if (id === COIN) continue; // coins are tracked in their own card
    const h = Math.min(p.have[id] || 0, q);
    need += q; got += h; if (h >= q) doneTypes++;
  }
  const pct = need ? got / need * 100 : 100;
  const coinHave = Math.min(p.have[COIN] || 0, res.coins);
  const itemTypes = res.raw.size - (res.raw.has(COIN) ? 1 : 0);
  const stepsDone = res.steps.filter(s => p.done[s.id]).length;
  $('#stats').innerHTML = [
    stat('Materials gathered', `${pct.toFixed(pct >= 99.95 || pct === 0 ? 0 : 1)}%`, pct),
    stat('Raw materials done', `${doneTypes} / ${itemTypes}`),
    stat('Crafts done', `${stepsDone} / ${res.steps.length}`, res.steps.length ? stepsDone / res.steps.length * 100 : 100),
    res.coins ? stat('Coins saved', `${coins(coinHave)} / ${coins(res.coins)}`, coinHave / res.coins * 100) : stat('Coins needed', '0'),
    (() => {
      if (!res.forge) return '';
      const fsch = forgeSchedule(p, res);
      return fsch ? stat(`Forge time (${fsch.slots} slots)`, dur(fsch.span)) + `<div class="stat-note"><span class="muted">${fsch.jobs} forge${fsch.jobs > 1 ? 's' : ''}, ${dur(res.forge)} back to back${fsch.cut ? `, ${+fsch.cut.toFixed(1)}% faster with Quick Forge` : ''}.</span>
        <a class="btn ghost small" href="../forge/?queue=${encodeURIComponent(fsch.forges.map(s => s.id + ':' + s.out).join(','))}">Send to Forge Planner</a></div>` : stat('Forge time', dur(res.forge));
    })(),
    coinMode() && Craft.loaded() ? (() => {
      let left = 0, unknown = 0;
      for (const [id, q] of res.raw) {
        if (id === COIN) continue;
        const l = Math.max(0, q - (p.have[id] || 0));
        if (!l) continue;
        const b = Craft.buy(id);
        if (b) left += b.v * l; else unknown++;
      }
      const t = Craft.buy(p.target);
      return stat('Cost of what\'s left', coins(left + Math.max(0, res.coins - (p.have[COIN] || 0))) + (unknown ? `<small class="muted"> +${unknown} unpriced</small>` : ''))
        + (t ? stat('Or buy it', coins(t.v * p.qty) + `<small class="muted"> ${Craft.src(t.src)}</small>`) : '');
    })() : '',
    res.kat ? stat('Kat upgrade time', dur(res.kat)) : '',
  ].join('');

  // tab badges
  const counts = { raw: res.raw.size, tree: '', req: res.reqs.size, steps: res.steps.length, shops: '' };
  document.querySelectorAll('.tab').forEach(t => {
    const k = t.dataset.tab;
    t.classList.toggle('on', state.tab === k);
    t.setAttribute('aria-selected', state.tab === k);
    t.innerHTML = t.textContent.replace(/\d+$/, '').trim() + (counts[k] !== '' ? ` <span class="n">${counts[k]}</span>` : '');
  });
  ['raw', 'tree', 'req', 'steps', 'shops'].forEach(k => ($('#tab-' + k).hidden = state.tab !== k));

  if (state.tab === 'raw') renderRaw(p, res);
  if (state.tab === 'tree') renderTree(p, res);
  if (state.tab === 'req') renderReq(p, res);
  if (state.tab === 'steps') renderSteps(p, res);
  if (state.tab === 'shops') ShopsTab.render();   // shops.js

  renderIngame();
  sendPlan(false);

  if (focus) {
    const el = document.querySelector(`[data-focus="${CSS.escape(focus)}"]`);
    if (el) { el.focus(); if (el.select) el.select(); }
  }
}
/* ---------- show in game (Ace Clan Hypixel mod HUD) ---------- */
// The active plan's raw materials go to Jerry under a private sync code kept in this browser.
// The mod reads them back with the same code (/jerry plan link <code>) and counts what you have live.
const JERRY = 'https://jerry.aceclan.lol';
const SYNC_KEY = 'ace-hypixel.ironman.sync';
let sync = readLS(SYNC_KEY, null) || { on: false, code: '' };
let lastSent = '', sentAt = 0, sendTimer = 0, sendErr = '';
// A random 24-letter code (no look-alike letters like l/1/O/0) that pairs this browser's plan with the mod.
function newCode() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return Array.from(a, b => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[b % 56]).join('');
}
/* Every step of the plan with the recipe picked for it, whatever you already have. The mod redoes the maths
   in game with what you're carrying, so crafting a part (a Gemstone Mixture, say) takes its ingredients off the list. */
function recipeGraph(p) {
  const craft = new Map(), raws = new Set();
  (function visit(id) {
    if (id === COIN || craft.has(id) || raws.has(id) || craft.size >= 400) return;
    const inf = info.get(id);
    if (!inf || isRaw(p, id, inf)) { raws.add(id); return; }
    const r = inf.recipes[Math.min(p.choice[id] || 0, inf.recipes.length - 1)];
    const made = r.type !== 'set' && !!p.done[id];   // ticked as already made: its ingredients are used up
    craft.set(id, { id, name: plainName(id), out: r.count, have: Math.floor(p.have[id] || 0), forge: forgeCounts[id] || 0, made, in: made ? [] : r.inputs.map(i => [i.id, i.count]) });
    if (!made) for (const i of r.inputs) visit(i.id);
  })(p.target);
  return { craft: [...craft.values()], raws: [...raws] };
}
// What Jerry (and the mod's plan list) stores: {code, name, target, qty, items: raw materials, craft: the graph}.
function planPayload(p, res) {
  const g = recipeGraph(p);
  const items = g.raws.map(id => ({ id, name: plainName(id), need: Math.ceil(res.raw.get(id) || 0), have: Math.floor(p.have[id] || 0), forge: forgeCounts[id] || 0 }));
  return { code: sync.code, name: plainName(p.target), target: p.target, qty: p.qty, items: items.slice(0, 400), craft: g.craft };
}
// Send the plan to Jerry when it changed (1.2 s after the last change, so typing doesn't send every key).
function sendPlan(force) {
  const p = plan();
  if (!sync.on || !sync.code || !p || !p.target || !last || last.missing.size) return;
  const body = JSON.stringify(planPayload(p, last));
  if (!force && body === lastSent) return;
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    fetch(JERRY + '/mc/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      .then(r => r.json().then(d => { if (!r.ok || !d.ok) throw new Error(d.error || r.status); }))
      .then(() => { lastSent = body; sentAt = Date.now(); sendErr = ''; })
      .catch(() => { sendErr = "Couldn't reach Jerry. It tries again when the plan changes."; })
      .then(renderIngame);
  }, force ? 0 : 1200);
}
// The "Show in game" bar.
function renderIngame() {
  const el = $('#ingame');
  if (!el) return;
  if (!sync.on) {
    el.innerHTML = `<span class="grow"><b>Show in game</b>: see what's left to gather on your Minecraft HUD with the
      <a href="../mod/">Ace Clan Hypixel mod</a>. It counts your sacks and storage live as you play.</span>
      <button class="btn small" data-ig="on">Turn on</button>`;
    return;
  }
  const when = sentAt ? 'sent ' + new Date(sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'sending…';
  el.innerHTML = `<span class="grow"><span class="on">● Showing in game</span> · ${sendErr ? esc(sendErr) : when}<br>
      In Minecraft, type this once: <code>/jerry plan link ${esc(sync.code)}</code></span>
      <button class="btn small ghost" data-ig="copy">Copy command</button>
      <button class="btn small ghost" data-ig="off">Turn off</button>`;
}
function bindIngame() {
  $('#ingame').addEventListener('click', e => {
    const b = e.target.closest('[data-ig]');
    if (!b) return;
    const act = b.dataset.ig;
    if (act === 'on') {
      if (!sync.code) sync.code = newCode();
      sync.on = true; lastSent = '';
      writeLS(SYNC_KEY, sync); renderIngame(); sendPlan(true);
    } else if (act === 'off') {
      sync.on = false; writeLS(SYNC_KEY, sync);
      fetch(JERRY + '/mc/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: sync.code, clear: true }) }).catch(() => {});
      lastSent = ''; sentAt = 0; renderIngame();
    } else if (act === 'copy') {
      const cmd = '/jerry plan link ' + sync.code;
      (navigator.clipboard ? navigator.clipboard.writeText(cmd) : Promise.reject()).then(() => toast('Copied. Paste it into Minecraft chat.'), () => toast(cmd));
    }
  });
  renderIngame();
}

// One stat card, with a progress bar when pct is given.
function stat(k, v, pct) {
  const bar = pct === undefined ? '' : `<div class="bar ${pct >= 100 ? 'full' : ''}"><span style="width:${Math.min(100, pct)}%"></span></div>`;
  return `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${v}</div>${bar}</div>`;
}

// Every node of a tree, depth first.
function treeNodes(n, out = []) { if (n) { out.push(n); for (const c of n.children || []) treeNodes(c, out); } return out; }

/**
 * Compacted forms of each raw material in this plan: items made from just one ingredient
 * (Mithril -> Enchanted Mithril -> Refined Mithril, Rough -> Flawed -> Fine gemstones...).
 * Returns raw id -> Map(form id -> how many raw one of it is worth), raw itself included.
 */
function compactForms(p) {
  const full = compute({ ...p, have: {} });
  const down = new Map(); // id -> [input id, raw per one]
  for (const n of treeNodes(full.root)) {
    const r = n.recipe;
    if (!r || down.has(n.id) || !['craft', 'forge'].includes(r.type) || r.inputs.length !== 1) continue;
    down.set(n.id, [r.inputs[0].id, r.inputs[0].count / (r.count || 1)]);
  }
  const forms = new Map();
  for (const id of full.raw.keys()) if (id !== COIN) forms.set(id, new Map([[id, 1]]));
  for (const start of down.keys()) {
    let id = start, mult = 1;
    const seen = new Set();
    while (down.has(id) && !seen.has(id)) { seen.add(id); const [inp, k] = down.get(id); mult *= k; id = inp; }
    if (forms.has(id)) forms.get(id).set(start, mult);
  }
  return forms;
}

/** Under a raw row: every compacted form you hold, all counted as the raw material. */
function formsRow(p, r) {
  const { list, worth } = r.forms;
  const inputs = list.map(([id, mult]) => `<label title="Each one is ${num(mult)} ${esc(r.name)}">${esc(plainName(id))} <input type="number" min="0" value="${p.have[id] || ''}" placeholder="0" data-have="${esc(id)}" data-focus="raw:${esc(id)}" aria-label="Have ${esc(plainName(id))}"></label>`).join('');
  return `<tr class="gem-sub ${r.left === 0 ? 'done' : ''}"><td colspan="6"><div class="gem-tiers">
    <span class="muted">You have:</span> ${inputs}
    <span class="muted">= <b>${num(worth)}</b> ${esc(r.name)} in total</span>
  </div></td></tr>`;
}

// Raw materials tab: needed / have / left per item, where to get it, and (Coins mode) what the rest costs to buy.
// Compacted forms you hold (Enchanted Mithril for Mithril...) are typed in under the raw item and count toward it.
function renderRaw(p, res) {
  const forms = new Map([...compactForms(p)].filter(([, m]) => m.size > 1));
  // Same plan without any of those forms in hand, to get the full amount of each raw material
  const formIds = new Set([...forms.values()].flatMap(m => [...m.keys()]));
  const res0 = forms.size ? compute({ ...p, have: Object.fromEntries(Object.entries(p.have).filter(([id]) => !formIds.has(id))) }) : res;
  const rows = [...res.raw].filter(([id]) => !forms.has(id)).map(([id, q]) => {
    const h = p.have[id] || 0;
    return { id, q, h, left: Math.max(0, q - h), name: plainName(id) };
  });
  for (const [id, m] of forms) {
    const q = res0.raw.get(id) || 0;
    if (!q) continue;
    const list = [...m].sort((a, b) => a[1] - b[1]);
    const worth = list.reduce((t, [f, mult]) => t + (p.have[f] || 0) * mult, 0);
    const left = Math.max(0, (res.raw.get(id) || 0) - (p.have[id] || 0));
    rows.push({ id, q, h: q - left, left, name: plainName(id), forms: { list, worth } });
  }
  rows.sort((a, b) => (a.id === COIN ? -1 : b.id === COIN ? 1 : 0) || (a.left === 0) - (b.left === 0) || a.name.localeCompare(b.name));
  const shown = state.hideDone ? rows.filter(r => r.left > 0) : rows;
  const priced = coinMode() && Craft.loaded();
  loadSources();
  const body = shown.map(r => {
    const inf = info.get(r.id);
    const pct = r.q ? Math.min(100, r.h / r.q * 100) : 100;
    const breakBtn = inf && inf.recipes.length
      ? `<button class="btn ghost small" data-act="expand" data-id="${esc(r.id)}" title="This item can be crafted. Show its ingredients instead">Break down</button>` : '';
    return `<tr class="${r.left === 0 ? 'done' : ''}">
      <td><div class="item-cell">${nameHTML(r.id)} ${wikiLink(r.id)} ${breakBtn}</div>${(src => src ? `<div class="ing src">${esc(src)}</div>` : '')(sourceOf(r.id))}</td>
      <td class="num">${num(r.q)}</td>
      <td class="num">${r.forms ? `<b title="Everything below, counted as ${esc(r.name)}">${num(r.forms.worth)}</b>` : `<input type="number" min="0" value="${p.have[r.id] || ''}" placeholder="0" data-have="${esc(r.id)}" data-focus="raw:${esc(r.id)}" aria-label="Have ${esc(r.name)}">`}</td>
      <td class="num">${r.left ? num(r.left) : '✓'}</td>
      <td class="barcell"><div class="bar ${pct >= 100 ? 'full' : ''}"><span style="width:${pct}%"></span></div></td>
      ${priced ? `<td class="num">${r.id === COIN ? coins(r.left) : (b => b && r.left ? `${coins(b.v * r.left)}<div class="ing">${coins(b.v)} · ${Craft.src(b.src)}</div>` : r.left ? '<span class="muted">?</span>' : '–')(Craft.buy(r.id))}</td>` : ''}
    </tr>${r.forms ? formsRow(p, r) : ''}`;
  }).join('');
  $('#tab-raw').innerHTML = `
    <div class="toolbar">
      <label><input type="checkbox" id="hideDone" ${state.hideDone ? 'checked' : ''}> Hide finished</label>
      <span>${U.login() ? 'Filled in from your profile, including items in your Forge. Type over any amount (minion and island chests aren\'t in the API).' : 'Type how many you have of each item. Everything is saved in this browser.'}</span>
    </div>
    <table class="table">
      <thead><tr><th>Item</th><th class="num">Needed</th><th class="num">Have</th><th class="num">Left</th><th class="barcell">Progress</th>${priced ? '<th class="num">Cost to buy</th>' : ''}</tr></thead>
      <tbody>${body || `<tr><td colspan="${priced ? 6 : 5}" class="muted">${rows.length ? 'Everything is gathered! 🎉' : 'Loading…'}</td></tr>`}</tbody>
    </table>`;
}

const openState = new Map(); // key -> bool (user toggled)
// Not toggled: the list view opens two levels, the picture view eight.
function isOpen(n) { return openState.has(n.key) ? openState.get(n.key) : n.depth < (state.treeView === 'list' ? 2 : 8); }
const RTYPE = { craft: ['Craft', ''], forge: ['Forge', 'forge'], npc: ['NPC shop', 'npc'], kat: ['Kat upgrade', 'kat'], trade: ['Trade', 'npc'], set: ['Custom set', 'custom'] };
// "Craft: 3 Enchanted Iron, 1000 coins -> 2" (recipe picker and tooltips).
function recipeLabel(r) {
  const ins = r.inputs.map(i => `${num(i.count)} ${plainName(i.id)}`);
  if (r.coins) ins.push(coins(r.coins) + ' coins');
  return `${RTYPE[r.type][0]}: ${ins.join(', ')}${r.count > 1 ? ` → ${num(r.count)}` : ''}`;
}
// An unlock chip: green when the profile has it, red when it doesn't, plain when we can't tell (not logged in).
function reqChip(r) {
  const c = unl ? unl.check(r) : { ok: null };
  return c.ok === true ? `<span class="chip ok" title="Unlocked">✓ ${esc(r)}</span>`
    : `<span class="chip req ${c.ok === false ? 'lock' : ''}" ${c.have ? `title="You have ${esc(c.have)}"` : ''}>🔒 ${esc(r)}</span>`;
}
// Coins mode: buy-or-make chip for a tree node (and how much making saves).
function priceChip(n) {
  const m = makeOrBuy(n.id);
  const p = plan();
  const left = Math.max(0, n.qty - (n.raw ? (p && p.have[n.id]) || 0 : n.used || 0));
  if (!isFinite(m.buy) && !isFinite(m.make)) return '';
  const canMake = n.hasRecipe && isFinite(m.make);
  if (!canMake) return isFinite(m.buy) ? `<span class="chip coin" title="${Craft.src(m.src)} price">${coins(m.buy * left)}</span>` : '';
  const buyBetter = m.buy <= m.make;
  return `<span class="chip coin ${buyBetter ? 'warn' : ''}" title="Buy: ${isFinite(m.buy) ? coins(m.buy) + ' each (' + Craft.src(m.src) + ')' : 'no price'} · Make: ${coins(m.make)} each">${buyBetter ? (n.raw ? 'buy ' : 'cheaper to buy: ') + coins(m.buy * left) : 'make ' + coins(m.make * left) + (isFinite(m.buy) ? ', saves ' + coins((m.buy - m.make) * left) : '')}</span>`;
}
// One node of the list view, with its chips and controls, and its children when open.
function nodeHTML(p, n) {
  const kids = n.children.length > 0;
  const open = kids && isOpen(n);
  const chips = [];
  if (n.loading) chips.push('<span class="chip">loading…</span>');
  if (n.raw) chips.push(`<span class="chip raw">${n.coin ? 'save up' : n.cyc ? 'raw (loop)' : coinMode() && Craft.buy(n.id) ? 'buy' : 'gather'}</span>`);
  if (n.recipe) {
    const [label, cls] = RTYPE[n.recipe.type];
    let t = `${label} ×${num(n.crafts)}`;
    if (n.recipe.type === 'forge' || n.recipe.type === 'kat') t += ` · ${dur(n.recipe.duration)} each`;
    if (n.recipe.coins) t += ` · ${coins(n.recipe.coins * n.crafts)} coins`;
    chips.push(`<span class="chip ${cls}">${esc(t)}</span>`);
    if (n.extra > 0) chips.push(`<span class="chip" title="Leftover from rounding up crafts">+${num(n.extra)} spare</span>`);
  }
  const inf = info.get(n.id);
  if (inf) for (const r of inf.req) chips.push(reqChip(r));
  if (n.used) chips.push(`<span class="covered">✓ ${num(n.used)} from inventory</span>`);
  if (coinMode() && Craft.loaded() && !n.coin && n.depth > 0) chips.push(priceChip(n));
  if (n.made) chips.push('<span class="covered" title="You ticked this step, so its ingredients aren\'t counted">✓ made</span>');
  if (n.raw && (p.have[n.id] || 0) >= (last && last.raw.get(n.id) || Infinity)) chips.push('<span class="covered">✓ gathered</span>');

  const ctrl = [];
  if (n.options && n.options.length > 1) {
    ctrl.push(`<select data-choice="${esc(n.id)}" title="Pick a recipe">${n.options.map((r, i) =>
      `<option value="${i}" ${i === n.ri ? 'selected' : ''}>${esc(recipeLabel(r))}</option>`).join('')}</select>`);
  }
  if (!n.raw && !n.loading && n.depth > 0) {
    ctrl.push(`<label>have <input type="number" min="0" value="${p.have[n.id] || ''}" placeholder="0" data-have="${esc(n.id)}" data-focus="tree:${esc(n.key)}"></label>`);
  }
  if (n.hasRecipe && !n.cyc && n.depth > 0) {
    ctrl.push(n.raw
      ? `<button class="btn ghost small" data-act="expand" data-id="${esc(n.id)}">Break down</button>`
      : `<button class="btn ghost small" data-act="stop" data-id="${esc(n.id)}" title="Treat this as something you gather or already have, without listing its ingredients">Stop here</button>`);
  }

  return `<li>
    <div class="node-row">
      <button class="twisty ${kids ? '' : 'leaf'}" data-toggle="${esc(n.key)}" aria-label="Toggle">${open ? '▼' : '▶'}</button>
      <span class="qtyx">${num(n.qty)}×</span>
      ${nameHTML(n.id)} ${chips.join(' ')}
      <span class="node-ctrl">${ctrl.join('')}</span>
    </div>
    ${open ? `<ul>${n.children.map(c => nodeHTML(p, c)).join('')}</ul>` : ''}
  </li>`;
}
/* ---- picture view of the tree ---- */
// Icons are stored in ../icons/ (see scripts/fetch_icons.py). Anything not downloaded yet
// falls back to sky.coflnet.com, then to the item's first letter.
const iconFile = id => id.replace(/[^A-Za-z0-9_]/g, c => '-' + c.charCodeAt(0) + '-') + '.png';
let localIcons = null;
fetch('../icons/index.json').then(r => r.ok ? r.json() : []).catch(() => [])
  .then(list => { localIcons = new Set(list); if (state.tab === 'tree' && last) render(last); });
const iconId = id => id === COIN ? 'GOLD_NUGGET' : isCustom(id) ? ((customById(id) || {}).items || [{ id: 'CHEST' }])[0].id : id;
const ICON = id => (id = iconId(id), !localIcons || localIcons.has(iconFile(id)))
  ? '../icons/' + iconFile(id)
  : 'https://sky.coflnet.com/static/icon/' + encodeURIComponent(id);
/** Broken icon: try coflnet once, then show the item's first letter. */
window.iconFail = img => {
  const wrap = img.parentElement;
  if (!img.dataset.tried) {
    img.dataset.tried = '1';
    const url = 'https://sky.coflnet.com/static/icon/' + encodeURIComponent(iconId(img.dataset.id));
    wrap.style.setProperty('--icon', `url('${url}')`);
    img.src = url;
    return;
  }
  wrap.classList.remove('glint');
  img.replaceWith(Object.assign(document.createElement('span'), { className: 'vt-letter', textContent: img.dataset.letter }));
};
/** Items that shimmer in-game (NEU marks them with ench:[]), or anything named Enchanted. */
const hasGlint = id => { const i = info.get(id); return !!(i && i.glint) || /^ENCHANTED_/.test(id); };
let selectedKey = null;
// 1.2M / 15k / 3.5 for the small number under each picture.
function shortNum(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n * 100) / 100);
}
// One node of the picture view (an icon box) and its children.
function picHTML(p, n) {
  const kids = n.children.length > 0;
  const open = kids && isOpen(n);
  const done = n.raw ? (p.have[n.id] || 0) >= (last && last.raw.get(n.id) || Infinity) : n.used >= n.qty;
  const cls = ['vt-box', n.raw ? 'raw' : '', done ? 'done' : '', kids && !open ? 'closed' : '', n.key === selectedKey ? 'sel' : ''].join(' ');
  const tip = `${num(n.qty)}× ${plainName(n.id)}${n.recipe ? ' · ' + recipeLabel(n.recipe) : n.coin ? ' · save up' : n.raw ? ' · gather' : ''}`;
  return `<div class="vt-node">
    <button class="${cls}" data-select="${esc(n.key)}" title="${esc(tip)}">
      <span class="vt-icon ${hasGlint(n.id) ? 'glint' : ''}" style="--icon:url('${ICON(n.id)}')"><img src="${ICON(n.id)}" alt="" loading="lazy" data-id="${esc(n.id)}" data-letter="${esc(plainName(n.id).charAt(0))}" onerror="iconFail(this)"></span>
      <span class="vt-n">${shortNum(n.qty)}</span>
    </button>
    ${open ? `<div class="vt-kids">${n.children.map(c => picHTML(p, c)).join('')}</div>` : ''}
  </div>`;
}
// Details of the picked picture node, under the picture.
function selectedPanel(p, res) {
  const n = selectedKey && findNode(res.root, selectedKey);
  if (!n) return '<p class="hint">Click an item to see its details. Items with a small corner mark have hidden ingredients.</p>';
  const inf = info.get(n.id);
  const bits = [];
  if (n.recipe) {
    const [label, cls] = RTYPE[n.recipe.type];
    bits.push(`<span class="chip ${cls}">${esc(label)} ×${num(n.crafts)}${n.recipe.duration ? ` · ${dur(n.recipe.duration)} each` : ''}</span>`);
  }
  if (n.raw) bits.push(`<span class="chip raw">${n.coin ? 'save up' : 'gather'}</span>`);
  if (inf) for (const r of inf.req) bits.push(`<span class="chip req">🔒 ${esc(r)}</span>`);
  if (n.used) bits.push(`<span class="covered">✓ ${num(n.used)} from inventory</span>`);
  const actions = [];
  if (n.children.length) actions.push(`<button class="btn ghost small" data-toggle="${esc(n.key)}">${isOpen(n) ? 'Hide ingredients' : 'Show ingredients'}</button>`);
  if (n.hasRecipe && !n.cyc && n.depth > 0) {
    actions.push(n.raw
      ? `<button class="btn ghost small" data-act="expand" data-id="${esc(n.id)}">Break down</button>`
      : `<button class="btn ghost small" data-act="stop" data-id="${esc(n.id)}">Stop here</button>`);
  }
  if (n.depth > 0) actions.push(`<label class="node-ctrl" style="margin:0">have <input type="number" min="0" value="${p.have[n.id] || ''}" placeholder="0" data-have="${esc(n.id)}" data-focus="pic:${esc(n.key)}"></label>`);
  actions.push(wikiLink(n.id));
  return `<div class="vt-detail">
    <div class="vt-detail-head"><b>${num(n.qty)}×</b> ${nameHTML(n.id)} ${bits.join(' ')}</div>
    ${n.recipe ? `<div class="ing">${esc(recipeLabel(n.recipe))}</div>` : ''}
    <div class="vt-actions">${actions.join(' ')}</div>
  </div>`;
}

// Tree tab; keeps the picture view's scroll position across redraws.
function renderTree(p, res) {
  const pic = state.treeView !== 'list';
  const oldFrame = $('#tab-tree .vt-frame');
  const scroll = oldFrame ? [oldFrame.scrollLeft, oldFrame.scrollTop] : null;
  renderTreeHTML(p, res, pic);
  const frame = $('#tab-tree .vt-frame');
  if (frame && scroll) [frame.scrollLeft, frame.scrollTop] = scroll;
}
function renderTreeHTML(p, res, pic) {
  $('#tab-tree').innerHTML = `
    <div class="toolbar">
      <span class="seg">
        <button class="btn small ${pic ? '' : 'ghost'}" data-view="pic">Picture</button>
        <button class="btn small ${pic ? 'ghost' : ''}" data-view="list">List</button>
      </span>
      <button class="btn ghost small" data-act="openall">Expand all</button>
      <button class="btn ghost small" data-act="closeall">Collapse all</button>
      ${coinMode() ? '<button class="btn small" data-act="cheapest" title="Buy whatever is cheaper to buy, make the rest the cheapest way">Cheapest way</button>' : ''}
      ${pic ? `<span class="seg">
        <button class="btn ghost small" data-zoom="-1" title="Zoom out">−</button>
        <button class="btn ghost small" data-zoom="0" title="Reset zoom" id="zoomLabel">${Math.round(treeZoom * 100)}%</button>
        <button class="btn ghost small" data-zoom="1" title="Zoom in">+</button>
      </span>` : ''}
      <span>${pic ? 'Scroll to zoom, drag to move, click an item for details.' : 'Enter items you already own and their branches disappear. Use "Stop here" for anything you\'d rather treat as one raw item.'}</span>
    </div>
    ${pic
      ? `<div class="vt-frame"><div class="vt-canvas" style="zoom:${treeZoom}">${picHTML(p, res.root)}</div></div>${selectedPanel(p, res)}`
      : `<ul class="tree">${nodeHTML(p, res.root)}</ul>`}`;
}

// Unlocks tab: locked ones first, then unknown, then unlocked.
function renderReq(p, res) {
  const list = [...res.reqs].map(([r, ids]) => ({ r, ids, c: unl ? unl.check(r) : { ok: null } }))
    .sort((a, b) => (a.c.ok === false ? 0 : a.c.ok === null ? 1 : 2) - (b.c.ok === false ? 0 : b.c.ok === null ? 1 : 2) || a.r.localeCompare(b.r));
  const okN = list.filter(x => x.c.ok === true).length, noN = list.filter(x => x.c.ok === false).length;
  $('#tab-req').innerHTML = list.length ? `
    <div class="toolbar"><span>${unl ? `<b>${okN} of ${list.length}</b> unlocked${noN ? `, <b class="neg">${noN} still locked</b>` : ''}. Checked against your collections, slayers, HotM and reputation.`
      : 'Unlocks you need before you can craft everything in this plan. Log in to see which ones you already have.'}</span></div>
    <div class="cards">${list.map(({ r, ids, c }) => `
      <div class="card req-card ${c.ok === true ? 'ok' : c.ok === false ? 'no' : ''}"><h3>${c.ok === true ? '✓' : '🔒'} ${esc(r)}</h3>
        ${c.ok === false && c.have ? `<div class="ing">You have: ${esc(c.have)}</div>` : ''}
        <div class="muted">Needed for: ${[...ids].map(nameHTML).join(', ')}</div></div>`).join('')}
    </div>` : '<p class="muted">No collection, slayer or HotM requirements were found for this plan.</p>';
}

// Steps tab: every craft in order (ingredients before what they make) with a tick box.
function renderSteps(p, res) {
  $('#tab-steps').innerHTML = res.steps.length ? `
    <div class="toolbar"><span>Crafts in order, with ingredients first. Tick them off as you go: a ticked craft counts as made, so its ingredients come off the materials list.</span></div>
    <div class="cards">${res.steps.map((s, i) => {
      const r = s.recipe;
      const ins = r.inputs.map(x => `${num(x.count * s.crafts)} ${nameHTML(x.id)}`);
      if (r.coins) ins.push(`${coins(r.coins * s.crafts)} coins`);
      const verb = { craft: 'Craft', forge: 'Forge', npc: 'Buy from NPC', kat: 'Upgrade with Kat', trade: 'Trade for' }[r.type];
      let extra = '';
      if (r.type === 'forge' || r.type === 'kat') extra = ` · ${dur(r.duration)} each${s.crafts > 1 ? ` (${dur(r.duration * s.crafts)} total)` : ''}`;
      const done = !!p.done[s.id];
      return `<label class="card step ${done ? 'done' : ''}">
        <input type="checkbox" data-done="${esc(s.id)}" ${done ? 'checked' : ''}>
        <span class="step-num">${i + 1}.</span>
        <span><div class="step-main">${verb} <b>${num(s.out)}×</b> ${nameHTML(s.id)}${s.crafts !== s.out ? ` <span class="muted">(${num(s.crafts)} crafts)</span>` : ''}<span class="muted">${extra}</span></div>
          <div class="step-in">Uses ${ins.join(', ')}</div></span>
      </label>`;
    }).join('')}</div>` : '<p class="muted">Nothing to craft. You already have everything!</p>';
}

/* ---------- search ---------- */
let sugg = [], sIdx = 0;
// Search: every word must be in the name; exact name, then starts-with, then shorter names. Custom sets go first,
// and something that looks like an id can be used as one even if it isn't in the list (new items).
function searchItems(q, opts = {}) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored = [];
  for (const i of itemList) {
    if (!words.every(w => i.lc.includes(w))) continue;
    const s = (i.lc === q ? 0 : i.lc.startsWith(q) ? 1 : 2) * 1000 + i.lc.length;
    scored.push([s, i]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  const out = scored.slice(0, 12).map(x => x[1]);
  if (opts.custom !== false) {
    const cs = allCustom().filter(c => words.every(w => c.name.toLowerCase().includes(w)));
    out.unshift(...cs.slice(0, 4).map(c => ({ id: c.id, name: c.name, tier: 'MYTHIC', custom: true })));
  }
  const asId = q.toUpperCase().replace(/\s+/g, '_');
  if (/^[A-Z0-9_;:\-]+$/.test(asId) && !listById.has(asId) && !out.some(i => i.id === asId)) {
    out.push({ id: asId, name: `Use item ID "${asId}"`, tier: 'COMMON', raw: true });
  }
  if (listById.has(asId) && !out.some(i => i.id === asId)) out.unshift(listById.get(asId));
  return out;
}
function showSuggest() {
  const box = $('#suggest');
  sugg = searchItems($('#search').value);
  sIdx = 0;
  if (!sugg.length) { box.hidden = true; return; }
  box.innerHTML = sugg.map((i, k) => `<button type="button" role="option" data-pick="${k}" class="${k === sIdx ? 'active' : ''}">
    ${i.raw ? esc(i.name) : `<span class="mc" style="color:${MC[TIER[i.tier] || 'f']}">${esc(i.name)}</span>`}
    <span class="id">${i.custom ? 'custom set' : esc(i.id)}</span></button>`).join('');
  box.hidden = false;
}
// Plan the picked item: in the empty plan if there is one, else a new plan.
function pick(i) {
  $('#suggest').hidden = true;
  $('#search').value = '';
  const qty = Math.max(1, parseInt($('#qty').value, 10) || 1);
  let p = plan();
  if (!p || p.target) p = makePlan(i.raw ? pretty(i.id) : i.name);
  else p.name = i.raw ? pretty(i.id) : i.name;
  p.target = i.id; p.qty = qty;
  state.tab = 'raw';
  saveState();
  refresh();
}

/* ---------- events ---------- */
function bind() {
  const search = $('#search');
  search.addEventListener('input', showSuggest);
  search.addEventListener('focus', showSuggest);
  search.addEventListener('keydown', e => {
    const box = $('#suggest');
    if (box.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sIdx = (sIdx + (e.key === 'ArrowDown' ? 1 : -1) + sugg.length) % sugg.length;
      box.querySelectorAll('button').forEach((b, k) => b.classList.toggle('active', k === sIdx));
      box.children[sIdx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); if (sugg[sIdx]) pick(sugg[sIdx]); }
    else if (e.key === 'Escape') box.hidden = true;
  });
  $('#suggest').addEventListener('mousedown', e => {
    const b = e.target.closest('[data-pick]');
    if (b) { e.preventDefault(); pick(sugg[+b.dataset.pick]); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('.search-box')) $('#suggest').hidden = true; });

  $('#qty').addEventListener('change', () => {
    const p = plan();
    const q = Math.max(1, parseInt($('#qty').value, 10) || 1);
    if (p && p.target) { p.qty = q; saveState(); refresh(); }
  });

  $('#planSelect').addEventListener('change', e => { state.active = e.target.value; saveState(); openState.clear(); refresh(); });
  $('#newPlan').addEventListener('click', () => { makePlan('New plan'); refresh(); $('#search').focus(); });
  $('#renamePlan').addEventListener('click', () => {
    const p = plan(); if (!p) return;
    const n = prompt('Rename plan', p.name);
    if (n && n.trim()) { p.name = n.trim(); saveState(); renderPlans(); }
  });
  $('#deletePlan').addEventListener('click', () => {
    const p = plan(); if (!p) return;
    if (!confirm(`Delete the plan "${p.name}"? This can't be undone.`)) return;
    state.plans = state.plans.filter(x => x !== p);
    state.active = state.plans.length ? state.plans[state.plans.length - 1].id : null;
    saveState(); refresh();
  });
  $('#resetHave').addEventListener('click', () => {
    const p = plan(); if (!p) return;
    if (!confirm('Clear every "have" amount and ticked step in this plan?')) return;
    p.have = {}; p.done = {}; saveState(); refresh();
  });
  // Export / import: the plan (and its custom set, if any) as base64 JSON. unescape/escape make btoa/atob UTF-8 safe.
  $('#exportPlan').addEventListener('click', async () => {
    const p = plan(); if (!p) return;
    const c = isCustom(p.target) && state.custom.find(x => x.id === p.target);
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(c ? { ...p, customDef: c } : p))));
    try { await navigator.clipboard.writeText(code); toast('Plan copied to clipboard. Paste it into Import on another device.'); }
    catch { prompt('Copy this plan code:', code); }
  });
  $('#importPlan').addEventListener('click', () => {
    const code = prompt('Paste a plan code:');
    if (!code) return;
    try {
      const p = JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
      if (!p.target) throw 0;
      if (p.customDef && !customById(p.customDef.id)) { state.custom.push(p.customDef); registerCustom(p.customDef); renderPresets(); }
      const np = makePlan(p.name || 'Imported plan');
      Object.assign(np, { target: p.target, qty: p.qty || 1, have: p.have || {}, raw: p.raw || {}, choice: p.choice || {}, done: p.done || {} });
      saveState(); refresh(); toast('Plan imported.');
    } catch { toast("That code doesn't look like a plan."); }
  });

  document.querySelector('.tabs').addEventListener('click', e => {
    const t = e.target.closest('[data-tab]'); if (!t) return;
    state.tab = t.dataset.tab; saveState(); render(last);
  });

  const view = $('#planView');
  view.addEventListener('change', e => {
    const p = plan(); if (!p) return;
    const el = e.target;
    if (el.dataset.have !== undefined) {
      const v = Math.max(0, parseFloat(el.value) || 0);
      if (v) p.have[el.dataset.have] = v; else delete p.have[el.dataset.have];
      saveState();
      setTimeout(() => render(compute(p)), 0); // let focus move first (Tab key)
    } else if (el.dataset.choice !== undefined) {
      p.choice[el.dataset.choice] = +el.value; saveState(); refresh();
    } else if (el.dataset.done !== undefined) {
      if (el.checked) p.done[el.dataset.done] = true; else delete p.done[el.dataset.done];
      saveState(); refresh(); // a ticked step counts as made, so the materials change
    } else if (el.id === 'hideDone') {
      state.hideDone = el.checked; saveState(); render(last);
    }
  });
  view.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.dataset.have !== undefined) e.target.blur();
  });
  view.addEventListener('click', e => {
    const p = plan(); if (!p) return;
    const vw = e.target.closest('[data-view]');
    if (vw) { state.treeView = vw.dataset.view; saveState(); render(last); return; }
    const sel = e.target.closest('[data-select]');
    if (sel) { selectedKey = selectedKey === sel.dataset.select ? null : sel.dataset.select; render(last); return; }
    const tg = e.target.closest('[data-toggle]');
    if (tg) {
      const n = findNode(last.root, tg.dataset.toggle);
      if (n) { openState.set(n.key, !isOpen(n)); render(last); }
      return;
    }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act, id = a.dataset.id;
    if (act === 'expand') { p.raw[id] = false; saveState(); refresh(); }
    if (act === 'stop') { p.raw[id] = true; saveState(); refresh(); }
    if (act === 'cheapest') { cheapestPath(); return; }
    if (act === 'openall' || act === 'closeall') {
      (function walk(n) { if (n.children.length) { openState.set(n.key, act === 'openall'); n.children.forEach(walk); } })(last.root);
      render(last);
    }
  });
}
// The node with this key, or null.
function findNode(n, key) {
  if (!n) return null;
  if (n.key === key) return n;
  for (const c of n.children) { const f = findNode(c, key); if (f) return f; }
  return null;
}

/* ---------- zoom the picture tree (mouse wheel or +/- buttons) ---------- */
let treeZoom = Math.min(2.5, Math.max(0.3, +state.treeZoom || 1));
// Zoom between 30% and 250%.
function setZoom(z, frame, cx, cy) {
  z = Math.min(2.5, Math.max(0.3, Math.round(z * 100) / 100));
  const canvas = frame && frame.querySelector('.vt-canvas');
  if (!canvas || z === treeZoom) return;
  // Keep the point under the cursor (or the frame's centre) in place while zooming.
  const r = frame.getBoundingClientRect();
  const px = cx === undefined ? frame.clientWidth / 2 : cx - r.left;
  const py = cy === undefined ? frame.clientHeight / 2 : cy - r.top;
  const ux = (frame.scrollLeft + px) / treeZoom, uy = (frame.scrollTop + py) / treeZoom;
  treeZoom = z;
  canvas.style.zoom = z;
  frame.scrollLeft = ux * z - px;
  frame.scrollTop = uy * z - py;
  const label = document.getElementById('zoomLabel');
  if (label) label.textContent = Math.round(z * 100) + '%';
  state.treeZoom = z; saveState();
}
document.addEventListener('wheel', e => {
  const frame = e.target.closest && e.target.closest('.vt-frame');
  if (!frame) return;
  e.preventDefault();
  setZoom(treeZoom * Math.exp(-e.deltaY * 0.0015), frame, e.clientX, e.clientY);
}, { passive: false });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-zoom]');
  if (!b) return;
  const frame = $('#tab-tree .vt-frame');
  const d = +b.dataset.zoom;
  setZoom(d === 0 ? 1 : treeZoom * (d > 0 ? 1.25 : 0.8), frame);
});

/* ---------- drag to pan the picture tree ---------- */
(function dragPan() {
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const frame = e.target.closest('.vt-frame');
    if (!frame || e.button !== 0 || e.target.closest('.vt-box')) return;
    drag = { frame, x: e.clientX, y: e.clientY, left: frame.scrollLeft, top: frame.scrollTop, id: e.pointerId };
    frame.classList.add('dragging');
    frame.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.frame.scrollLeft = drag.left - (e.clientX - drag.x);
    drag.frame.scrollTop = drag.top - (e.clientY - drag.y);
  });
  const end = e => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    drag.frame.classList.remove('dragging');
    drag = null;
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
})();

/* ---------- custom item editor ---------- */
let draft = null; // { id, name, items: [{id, count}] }
let cSugg = [];
// The custom set chips (presets + your own).
function renderPresets() {
  $('#presetChips').innerHTML = allCustom().map(c =>
    `<button class="chip custom" data-preset="${esc(c.id)}" title="${esc(c.items.map(i => (i.count > 1 ? i.count + '× ' : '') + plainName(i.id)).join(', '))}">${esc(c.name)}</button>`).join('');
}
// Open the custom item editor on a copy (draft), so Close throws changes away.
function openEditor(c) {
  draft = c ? { id: c.id, name: c.name, items: c.items.map(i => ({ ...i })) } : { id: null, name: '', items: [] };
  $('#customEditor').hidden = false;
  $('#customTitle').textContent = c ? 'Edit custom item' : 'New custom item';
  $('#customName').value = draft.name;
  $('#deleteCustom').hidden = !c;
  renderDraft();
  $('#customName').focus();
}
function renderDraft() {
  $('#customRows').innerHTML = draft.items.length ? draft.items.map((i, k) => `<div class="c-row">
      <span class="grow">${nameHTML(i.id)}</span>
      <input type="number" min="1" value="${i.count}" data-cqty="${k}" aria-label="Amount">
      <button class="btn ghost small danger" data-cdel="${k}" title="Remove">✕</button>
    </div>`).join('')
    : '<p class="hint">No items yet. Search above to add some.</p>';
  const mine = state.custom;
  $('#customList').innerHTML = mine.length ? `<div class="hint">Your custom items:</div><div class="chips" style="margin-top:6px">${mine.map(c =>
    `<button class="chip custom" data-cedit="${esc(c.id)}">✎ ${esc(c.name)}</button>`).join('')}</div>` : '';
}
function addToDraft(it) {
  $('#customSuggest').hidden = true;
  $('#customSearch').value = '';
  const ex = draft.items.find(i => i.id === it.id);
  if (ex) ex.count++; else draft.items.push({ id: it.id, count: 1 });
  fetchItem(it.id).then(() => renderDraft());
  renderDraft();
  $('#customSearch').focus();
}
function saveDraft() {
  draft.name = $('#customName').value.trim();
  if (!draft.name) { toast('Give your custom item a name.'); $('#customName').focus(); return; }
  if (!draft.items.length) { toast('Add at least one item.'); $('#customSearch').focus(); return; }
  let c = draft.id && state.custom.find(x => x.id === draft.id);
  if (c) Object.assign(c, { name: draft.name, items: draft.items });
  else { c = { id: newCustomId(), name: draft.name, items: draft.items }; state.custom.push(c); }
  registerCustom(c);
  // Plans that already use it pick up the change; otherwise start a plan for it.
  for (const p of state.plans) if (p.target === c.id) p.name = c.name;
  $('#customEditor').hidden = true;
  renderPresets();
  if (plan() && plan().target === c.id) { saveState(); openState.clear(); refresh(); }
  else pick({ id: c.id, name: c.name, custom: true });
}
function bindCustom() {
  $('#openCustom').addEventListener('click', () => openEditor(null));
  $('#editCustom').addEventListener('click', () => { const p = plan(); openEditor(p && state.custom.find(c => c.id === p.target)); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('#closeCustom').addEventListener('click', () => ($('#customEditor').hidden = true));
  $('#presetChips').addEventListener('click', e => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    const c = customById(b.dataset.preset);
    if (c) pick({ id: c.id, name: c.name, custom: true });
  });
  const cs = $('#customSearch');
  const show = () => {
    cSugg = searchItems(cs.value, { custom: false }).filter(i => !i.raw || /^[A-Z0-9_;:\-]+$/.test(i.id));
    const box = $('#customSuggest');
    if (!cSugg.length) { box.hidden = true; return; }
    box.innerHTML = cSugg.map((i, k) => `<button type="button" data-cpick="${k}" class="${k ? '' : 'active'}">
      ${i.raw ? esc(i.name) : `<span class="mc" style="color:${MC[TIER[i.tier] || 'f']}">${esc(i.name)}</span>`}
      <span class="id">${esc(i.id)}</span></button>`).join('');
    box.hidden = false;
  };
  cs.addEventListener('input', show);
  cs.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); if (cSugg[0] && !$('#customSuggest').hidden) addToDraft(cSugg[0]); }
    if (e.key === 'Escape') $('#customSuggest').hidden = true;
  });
  $('#customSuggest').addEventListener('mousedown', e => {
    const b = e.target.closest('[data-cpick]');
    if (b) { e.preventDefault(); addToDraft(cSugg[+b.dataset.cpick]); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('#customEditor .search-box')) $('#customSuggest').hidden = true; });
  const ed = $('#customEditor');
  ed.addEventListener('change', e => {
    const k = e.target.dataset.cqty;
    if (k !== undefined) draft.items[+k].count = Math.max(1, parseInt(e.target.value, 10) || 1);
  });
  ed.addEventListener('click', e => {
    const d = e.target.closest('[data-cdel]');
    if (d) { draft.items.splice(+d.dataset.cdel, 1); renderDraft(); return; }
    const ce = e.target.closest('[data-cedit]');
    if (ce) openEditor(state.custom.find(c => c.id === ce.dataset.cedit));
  });
  $('#saveCustom').addEventListener('click', saveDraft);
  $('#deleteCustom').addEventListener('click', () => {
    const c = state.custom.find(x => x.id === draft.id); if (!c) return;
    const used = state.plans.filter(p => p.target === c.id).length;
    if (!confirm(`Delete the custom item "${c.name}"?${used ? ` ${used} plan(s) use it and will be deleted too.` : ''}`)) return;
    state.custom = state.custom.filter(x => x !== c);
    state.plans = state.plans.filter(p => p.target !== c.id);
    if (!plan()) state.active = state.plans.length ? state.plans[state.plans.length - 1].id : null;
    info.delete(c.id);
    $('#customEditor').hidden = true;
    saveState(); renderPresets(); refresh();
  });
}

/* ---------- from the logged-in profile ---------- */
let profileCounts = null;
let forging = 0;   // items in the Forge on the last profile read
let forgeCounts = {};   // item ID -> how many are in the Forge (also counted in "have"); sent to the mod, which can't see the Forge
/** Everything the profile is holding: sacks, inventory, ender chest, backpacks, vault, wardrobe, equipment, coins,
    and whatever is in the Forge right now (it's already paid for, so it counts as had). */
async function profileItems(d) {
  const inv = d.member.inventory;
  if (!inv || (!inv.sacks_counts && !inv.inv_contents)) return null;
  const counts = {};
  forging = 0;
  forgeCounts = {};
  const add = (id, n) => { if (id && n > 0) counts[id] = (counts[id] || 0) + n; };
  for (const [id, n] of Object.entries(inv.sacks_counts || {})) add(id, n);
  const blobs = [inv.inv_contents, inv.ender_chest_contents, inv.personal_vault_contents, ...U.wardrobe(d.member), inv.inv_armor, inv.equipment_contents,
    ...Object.values(inv.backpack_contents || {}), ...Object.entries(inv.bag_contents || {}).filter(([k]) => k !== 'sacks_bag').map(([, v]) => v)];
  for (const b of blobs) {
    if (!b || !b.data) continue;
    try { for (const it of await U.nbtItems(b.data)) add(it.id, it.count); } catch (e) { console.warn('Skipped unreadable storage', e); }
  }
  // Pets you own count as "TYPE;tier" (the Codex's pet ids), and so do the pet items they hold
  const RAR = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
  for (const p of ((d.member.pets_data || {}).pets) || []) {
    const t = RAR.indexOf(String(p.tier || '').toUpperCase());
    if (p.type && t >= 0) add(String(p.type).toUpperCase() + ';' + t, 1);
    if (p.heldItem) add(p.heldItem, 1);
  }
  // Items being forged: each slot gives what its forge recipe makes (usually 1)
  const forges = (d.member.forge && d.member.forge.forge_processes) || {};
  for (const forge of Object.values(forges)) {
    for (const f of Object.values(forge || {})) {
      if (!f || !f.id) continue;
      const it = await fetchItem(f.id);
      const r = (it.recipes || []).find(x => x.type === 'forge');
      add(f.id, r ? r.count : 1);
      forgeCounts[f.id] = (forgeCounts[f.id] || 0) + (r ? r.count : 1);
      forging += 1;
    }
  }
  const purse = (d.member.currencies && d.member.currencies.coin_purse || 0) + (d.profile.banking && d.profile.banking.balance || 0);
  if (purse) counts[COIN] = Math.floor(purse);
  return counts;
}
// Called by the profile bar with a fresh profile: read unlocks, forge set-up and items, and fill "have" in every
// plan (only when the items changed, so hand-typed numbers aren't overwritten on every visit).
async function applyProfile(d, fresh) {
  ShopsTab.profile(d);   // brass, motes and pelts (shops.js)
  try { unl = await Craft.unlocks(d); forgeSetup = Craft.forgeSetup(d); } catch (e) { console.warn(e); }
  const counts = await profileItems(d);
  if (!counts) return 'Your Inventory API is off, so items can\'t be read. Turn it on in SkyBlock Menu → Settings → API Settings';
  const n = Object.keys(counts).length;
  if (fresh || U.changed('ironman', counts)) {
    for (const p of state.plans) {
      // items we filled in last time but that are gone now go back to 0; anything typed by hand for other items stays
      for (const id of p.fromProfile || []) if (!(id in counts)) delete p.have[id];
      Object.assign(p.have, counts);
      p.fromProfile = Object.keys(counts);
    }
    saveState(); refresh();
  }
  profileCounts = counts;
  return `"Have" filled in from ${U.num(n)} item types in your sacks, storage, wardrobe, pets, vault and purse` + (forging ? `, plus ${forging} in your Forge` : '');
}

/* ---------- start ---------- */
bind();
bindIngame();
bindCustom();
renderPresets();
if (state.plans.length && !plan()) state.active = state.plans[0].id;

// Deep link from the other tools: ironman/?item=WHEAT_GENERATOR_5&qty=1
(function openLinkedItem() {
  const qp = new URLSearchParams(location.search);
  const raw = qp.get('item');
  const many = qp.get('items');
  if (many) {
    // ironman/?items=ID:qty,ID:qty&name=Forge%20queue -> one custom set holding them all
    const items = many.split(',').map(x => { const [id, n] = x.split(':'); return { id: (id || '').trim().toUpperCase(), count: Math.max(1, parseInt(n, 10) || 1) }; }).filter(i => /^[A-Z0-9_;:\-]+$/.test(i.id));
    history.replaceState(null, '', location.pathname);
    if (!items.length) return;
    const name = (qp.get('name') || 'Linked set').slice(0, 60);
    let c = state.custom.find(x => x.name === name);
    if (c) c.items = items;
    else { c = { id: newCustomId(), name, items }; state.custom.push(c); }
    registerCustom(c); renderPresets();
    const p = state.plans.find(x => x.target === c.id) || makePlan(name);
    p.target = c.id; p.qty = 1; state.active = p.id; state.tab = 'raw';
    saveState();
    return;
  }
  if (!raw) return;
  const id = raw.trim().toUpperCase();
  const qty = Math.max(1, parseInt(qp.get('qty'), 10) || 1);
  history.replaceState(null, '', location.pathname);
  const existing = state.plans.find(p => p.target === id && p.qty === qty);
  if (existing) { state.active = existing.id; }
  else {
    const p = makePlan(pretty(id));
    p.target = id; p.qty = qty;
    fetchItem(id).then(inf => {
      if (inf.name) { p.name = inf.name.replace(/§./g, '').trim(); saveState(); renderPlans(); }
    });
  }
  state.tab = 'raw';
  saveState();
})();
Craft.mode.switcher($('#modeSwitch'), () => { cheapMemo.clear(); if (coinMode()) Craft.prices().then(() => { cheapMemo.clear(); if (last) render(last); }); if (last) render(last); });
if (coinMode()) Craft.prices().then(() => { cheapMemo.clear(); if (last) render(last); });
refresh();
loadItemList();
U.profileBar($('#profileBar'), { what: 'what you have', apply: applyProfile });

/* ---------- the mod's own plan list, through Jerry's settings sync ----------
   The mod keeps its plans in config/aceclan.json, synced as "plans": {planCode, planHidden, planActive, plans: [{name,
   json, hidden}], ...}. A saved plan's json is the same {name, target, qty, items, craft} this page sends to Jerry.
   Here you can put the plan you're looking at into that list, make the mod follow this page's live plan without
   typing /jerry plan link, and open any of the mod's plans on this page. */
(function modPlans() {
  const host = document.getElementById('modSync');
  if (!host || typeof ModSync === 'undefined') return;
  let modList = [], msg = '';
  const say = t => { msg = t; const el = host.querySelector('.ms-info'); if (el) el.textContent = t; };
  async function reloadMod() {
    try {
      const f = await ModSync.get('account', 'plans');
      modList = (f.data && f.data.plans) || [];
      const linked = f.data && f.data.planCode && sync.code && f.data.planCode === sync.code;
      msg = `${modList.length} plan${modList.length === 1 ? '' : 's'} in the mod${linked ? ', and it follows this page' : ''}.`;
    } catch { modList = []; }
    draw();
  }
  function draw() {
    const el = host.querySelector('[data-ms=extra]');
    if (!el) return;
    el.innerHTML = `<span class="ms-info muted">${esc(msg)}</span>
      <button class="btn small" data-mp="add" title="Save the plan you're looking at in the mod's plan list">Add this plan to the mod</button>
      <button class="btn small ghost" data-mp="follow" title="The mod shows this page's live plan, no /jerry plan link needed">Show my web plan in game</button>
      ${modList.length ? `<select data-mp="pick" aria-label="Open a plan from the mod"><option value="">Open a plan from the mod…</option>${modList.map((p, i) => {
        let t = ''; try { const j = JSON.parse(p.json); t = j.target ? ` (${plainName(j.target)} ×${j.qty || 1})` : ''; } catch { /* not JSON */ }
        return `<option value="${i}">${esc(p.name + t)}</option>`;
      }).join('')}</select>` : ''}`;
  }
  ModSync.bar(host, { what: 'the mod\'s craft plans', onLinked: reloadMod, extra: () => setTimeout(draw) });
  host.addEventListener('change', e => {
    if (e.target.dataset.mp !== 'pick' || e.target.value === '') return;
    const sp = modList[+e.target.value];
    let j;
    try { j = JSON.parse(sp.json); } catch { say("Couldn't read that plan."); return; }
    if (!j.target) { say('That plan has no item to plan (it was made in the mod from a list).'); return; }
    // "Add set to plan" in the mod's Codex: the target is the set (SET:CRIMSON), so make it a custom set here
    const setStep = /^SET:/.test(j.target) && (j.craft || []).find(s => s.id === j.target);
    if (setStep) {
      const items = setStep.in.map(([id, n]) => ({ id, count: n }));
      let c = state.custom.find(x => x.name === sp.name);
      if (c) c.items = items;
      else { c = { id: newCustomId(), name: sp.name, items }; state.custom.push(c); }
      registerCustom(c); renderPresets();
      j.target = c.id;
    }
    const existing = state.plans.find(p => p.target === j.target && p.qty === (j.qty || 1));
    if (existing) state.active = existing.id;
    else { const p = makePlan(sp.name || plainName(j.target)); p.target = j.target; p.qty = j.qty || 1; }
    saveState(); renderPlans(); refresh();
    say('Opened "' + (sp.name || j.target) + '".');
  });
  host.addEventListener('click', async e => {
    const b = e.target.closest('[data-mp]');
    if (!b || b.tagName === 'SELECT') return;
    const p = plan();
    b.disabled = true;
    try {
      if (b.dataset.mp === 'add') {
        if (!p || !p.target || !last || last.missing.size) { say('Pick an item first, and wait for its recipes to load.'); return; }
        const payload = planPayload(p, last);
        delete payload.code;
        payload.name = p.name;
        await ModSync.edit('account', 'plans', data => {
          data = data && typeof data === 'object' ? data : {};
          data.plans = Array.isArray(data.plans) ? data.plans : [];
          const at = data.plans.findIndex(x => x.name === p.name);
          const sp = { name: p.name, json: JSON.stringify(payload), hidden: at >= 0 ? (data.plans[at].hidden || []) : [] };
          if (at >= 0) data.plans[at] = sp;
          else { if (data.plans.length >= 20) data.plans.shift(); data.plans.push(sp); }
          data.planActive = at >= 0 ? at : data.plans.length - 1;   // and show it
          return data;
        });
        say('Added "' + p.name + '" to the mod. It shows on your HUD after the mod syncs.');
      } else if (b.dataset.mp === 'follow') {
        if (!sync.code) sync.code = newCode();
        sync.on = true; lastSent = ''; writeLS(SYNC_KEY, sync); renderIngame(); sendPlan(true);
        await ModSync.edit('account', 'plans', data => {
          data = data && typeof data === 'object' ? data : {};
          data.planCode = sync.code;
          data.planActive = -1;   // -1 = the website's live plan
          return data;
        });
        say('Done: the mod follows this page\'s plan once it syncs.');
      }
      await reloadMod();
    } catch (err) {
      say(err.message);
    } finally { b.disabled = false; }
  });
})();
