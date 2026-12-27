'use strict';
/*
 * Storage: everything you own on one page, the web twin of the mod's storage viewer.
 *
 * Where the data comes from (all from the logged-in profile, through the clan PC's key relay):
 *   member.inventory.*            inventory, armour, equipment, Ender Chest, backpacks, vault, bags, sacks
 *   SB.wardrobe(member)           every saved armour/equipment set (Hypixel moved them to member.loadout)
 *   member.pets_data.pets         pets in your Pets menu (they have no item data, so storage/engine.js makes some)
 * The grouping, totals and search live in storage/engine.js (tested by scripts/test_storage_engine.js);
 * this file only loads data and draws it.
 *
 * Values: Coins mode uses Bazaar instant-sell, else the lowest BIN less Auction House fees (Craft.sell in
 * shared/craft.js). Ironman mode uses what an NPC pays, since that's the only way an Ironman turns items into coins.
 * The Ironman / Coins switch is the same setting the Codex and the planners use.
 */

const E = window.StorageEngine;
const KEY = 'ace-hypixel.storage.v1';          // this page's own settings (tab, sort, favourites)
const $ = s => document.querySelector(s);

// Saved between visits: which tab is open, how the All items table is sorted, and starred item ids.
const st = Object.assign({ tab: 'boxes', sort: 'value', fav: [] }, U.readLS(KEY, {}));
const save = () => U.writeLS(KEY, st);

let names = {};          // item id -> plain name, from the Codex index (for pets and held items)
let boxes = [];          // containers from StorageEngine.containers(), in the game's order
let rows = [];           // one row per item id from StorageEngine.totals()
let problem = '';        // why nothing could be read (Inventory API off, PC offline...)
let pricesReady = false; // Bazaar/BIN/NPC prices loaded
let petIds = new Set();  // every pet id the Codex knows ("BLAZE;4"), so icons can tell pets from enchanted books

/* ---------- small helpers ---------- */

const iron = () => Craft.mode.get() === 'ironman';

/** Value of one of this item: NPC price for Ironman, else Bazaar sell or lowest BIN (both after tax). 0 when unknown. */
function unit(id) {
  if (!pricesReady) return 0;
  if (iron()) return Craft.npc(id);
  const p = Craft.sell(id);
  return p ? p.v : 0;
}

/** 1234567 -> "1.23M", 15300 -> "15.3k": the short coin format the other pages use. */
function coins(n) {
  if (!n) return '–';
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return U.num(Math.round(n));
}

/** The Codex address and icon file for an id. Pets ("BLAZE;4") use the PET_BLAZE icon; books use the book icon. */
const codexUrl = id => '../codex/#' + encodeURIComponent(id);
function iconFile(id) {
  if (petIds.has(id)) return 'PET_' + id.split(';')[0];   // a pet: every rarity shares one icon
  if (/;\d+$/.test(id)) return 'ENCHANTED_BOOK';            // an enchanted book, stored per enchant ("SHARPNESS;5")
  return id;
}

const isFav = id => st.fav.includes(id);
function toggleFav(id) {
  st.fav = isFav(id) ? st.fav.filter(x => x !== id) : [...st.fav, id];
  save(); render();
}

/* ---------- the tooltip (hover an item) ---------- */

const tip = $('#tip');
/** Show the game-style tooltip for an item next to the pointer: coloured name, its lore, then what it's worth. */
function showTip(it, ev) {
  const v = unit(it.id);
  const row = rows.find(r => r.id === it.id);
  const lines = [
    `<div class="st-tname">${U.mcText(it.name || names[it.id] || it.id)}</div>`,
    ...(it.lore || []).map(l => `<div>${U.mcText(l) || '&nbsp;'}</div>`),
    '<hr>',
    v ? `<div class="st-tval">${it.count > 1 ? `${U.num(it.count)} × ${coins(v)} = <b>${coins(v * it.count)}</b>` : `Worth <b>${coins(v)}</b>`}
      <span class="muted">${iron() ? 'to an NPC' : 'if sold'}</span></div>` : '',
    row && row.total > it.count ? `<div class="muted">You have ${U.num(row.total)} in all: ${row.where.map(w => `${U.esc(w.name)} ${U.num(w.count)}`).join(', ')}</div>` : '',
    '<div class="muted">Click: open in the Codex · Right-click: star it</div>',
  ];
  tip.innerHTML = lines.join('');
  tip.hidden = false;
  moveTip(ev);
}
/** Keep the tooltip beside the pointer but inside the window. */
function moveTip(ev) {
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - 8);
  tip.style.left = Math.max(8, x) + 'px';
  tip.style.top = y + 'px';
}
const hideTip = () => { tip.hidden = true; };

/* ---------- drawing ---------- */

/** One slot: the item's icon with its stack size, dimmed when it doesn't fit the search. */
function slotHtml(it, q, where) {
  if (!it) return '<div class="st-slot st-empty"></div>';
  const hit = E.matches(q, it, where);
  return `<a class="st-slot${hit ? (q ? ' hit' : '') : ' dim'}${isFav(it.id) ? ' fav' : ''}" href="${codexUrl(it.id)}" data-key="${U.esc(where)}" data-slot="${it.slot}">
    <img src="../icons/${encodeURIComponent(iconFile(it.id))}.png" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    ${it.count > 1 ? `<b>${it.count >= 1e4 ? coins(it.count) : it.count}</b>` : ''}</a>`;
}

/** One container as the game draws it: a grid of slots (or, for Sacks, a list of what's in them). */
function boxHtml(c, q) {
  const value = c.items.reduce((s, it) => s + unit(it.id) * it.count, 0);
  const hits = q ? c.items.filter(it => E.matches(q, it, c.name)).length : 0;
  const head = `<header><h3>${U.esc(c.name)}</h3><span class="muted">${c.items.length}${c.cols ? '/' + c.slots : ''} ${c.cols ? 'slots used' : 'kinds'}${q ? ` · <b>${hits} match${hits === 1 ? '' : 'es'}</b>` : ''}</span>
    <span class="st-val">${coins(value)}</span></header>`;
  if (!c.cols) {
    // Sacks hold thousands of kinds: list only what fits the search, biggest value first.
    const list = c.items.filter(it => E.matches(q, it, c.name))
      .sort((a, b) => unit(b.id) * b.count - unit(a.id) * a.count || b.count - a.count).slice(0, q ? 200 : 60);
    return `<section class="st-box sacks">${head}<div class="st-sacklist">${list.map(it => `<div class="st-sackrow">${slotHtml(it, q, c.name)}
      <span>${U.esc(names[it.id] || U.pretty(it.id))}</span><b>${U.num(it.count)}</b><span class="st-val">${coins(unit(it.id) * it.count)}</span></div>`).join('')}</div>
      ${c.items.length > list.length ? `<p class="hint">${c.items.length - list.length} more kinds: search to find one.</p>` : ''}</section>`;
  }
  // Put each item in its own slot so empty gaps show where they are in game.
  const grid = new Array(c.slots).fill(null);
  for (const it of c.items) if (it.slot >= 0 && it.slot < c.slots) grid[it.slot] = it; else grid.push(it);
  return `<section class="st-box${q && !hits ? ' nohit' : ''}">${head}
    <div class="st-grid" style="--cols:${c.cols}">${grid.map(it => slotHtml(it, q, c.name)).join('')}</div></section>`;
}

/** The Storage tab: every container, grouped like the mod (On you, Ender Chest, Backpacks, ...). */
function renderBoxes(q) {
  const groups = E.GROUP_ORDER.map(g => [g, boxes.filter(c => c.group === g)]).filter(([, cs]) => cs.length);
  // While searching, hide containers with nothing that fits, so the answer to "where is it" is what's left.
  const shown = q ? groups.map(([g, cs]) => [g, cs.filter(c => c.items.some(it => E.matches(q, it, c.name)))]).filter(([, cs]) => cs.length) : groups;
  if (!shown.length) return `<p class="hint">${q ? 'Nothing you own matches that.' : U.esc(problem || 'Nothing to show yet.')}</p>`;
  return favStrip() + shown.map(([g, cs]) => `<h2 class="st-group">${U.esc(g)}</h2><div class="st-boxes">${cs.map(c => boxHtml(c, q)).join('')}</div>`).join('');
}

/** Starred items at the top, each with how many you have and where: like the mod's favourites row. */
function favStrip() {
  if (!st.fav.length) return '';
  const cells = st.fav.map(id => {
    const r = rows.find(x => x.id === id);
    return `<a class="st-favcell" href="${codexUrl(id)}" data-fav="${U.esc(id)}" title="Right-click to un-star">
      <img src="../icons/${encodeURIComponent(iconFile(id))}.png" alt="" onerror="this.style.visibility='hidden'">
      <span><b>${U.esc(names[id] || U.pretty(id))}</b><small>${r ? `${U.num(r.total)} · ${U.esc(r.where[0].name)}${r.where.length > 1 ? ` +${r.where.length - 1}` : ''}` : 'None right now'}</small></span></a>`;
  }).join('');
  return `<h2 class="st-group">Starred</h2><div class="st-favs">${cells}</div>`;
}

/** The All items tab: one row per item with the total, where they are and what they're worth. */
function renderTable(q) {
  const list = rows.filter(r => r.where.some(w => E.matches(q, r.sample, w.name)));
  const val = r => unit(r.id) * r.total;
  const sorts = { value: (a, b) => val(b) - val(a) || b.total - a.total, count: (a, b) => b.total - a.total,
    name: (a, b) => (names[a.id] || a.id).localeCompare(names[b.id] || b.id) };
  list.sort(sorts[st.sort] || sorts.value);
  if (!list.length) return `<p class="hint">${q ? 'Nothing you own matches that.' : U.esc(problem || 'Nothing to show yet.')}</p>`;
  const th = (k, label) => `<th><button type="button" class="st-sort${st.sort === k ? ' on' : ''}" data-sort="${k}">${label}</button></th>`;
  const body = list.slice(0, 600).map(r => `<tr>
    <td><button type="button" class="st-star${isFav(r.id) ? ' on' : ''}" data-star="${U.esc(r.id)}" title="Star it">${isFav(r.id) ? '★' : '☆'}</button></td>
    <td><a class="st-iname" href="${codexUrl(r.id)}"><img src="../icons/${encodeURIComponent(iconFile(r.id))}.png" alt="" loading="lazy" onerror="this.style.visibility='hidden'">${U.mcText(r.sample.name || names[r.id] || r.id)}</a></td>
    <td class="num">${U.num(r.total)}</td>
    <td class="st-where">${r.where.slice(0, 4).map(w => `${U.esc(w.name)} <small>${U.num(w.count)}</small>`).join(', ')}${r.where.length > 4 ? ` and ${r.where.length - 4} more` : ''}</td>
    <td class="num">${coins(unit(r.id))}</td><td class="num"><b>${coins(val(r))}</b></td></tr>`).join('');
  return `<div class="table-wrap"><table class="table st-table"><thead><tr><th></th>${th('name', 'Item')}${th('count', 'Have')}<th>Where</th><th class="num">Each</th>${th('value', 'Worth')}</tr></thead>
    <tbody>${body}</tbody></table></div>${list.length > 600 ? `<p class="hint">Showing the top 600 of ${list.length}: search to narrow it down.</p>` : ''}`;
}

/** The numbers across the top: what you own in all, split by where it is. */
function renderStats() {
  const byGroup = {};
  let total = 0, kinds = new Set();
  for (const c of boxes) for (const it of c.items) {
    const v = unit(it.id) * it.count;
    byGroup[c.group] = (byGroup[c.group] || 0) + v; total += v; kinds.add(it.id);
  }
  const cell = (k, v, h) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="hint">${h}</div></div>`;
  const top = Object.entries(byGroup).sort((a, b) => b[1] - a[1]).slice(0, 3);
  $('#stats').innerHTML = !boxes.length ? '' : [
    cell('Worth in all', pricesReady ? coins(total) : '…', iron() ? 'What NPCs would pay' : 'Bazaar sell or lowest BIN, after tax'),
    cell('Kinds of item', U.num(kinds.size), `${boxes.filter(c => c.cols).length} containers`),
    ...top.map(([g, v]) => cell(g, coins(v), total ? Math.round(v / total * 100) + '% of it' : '')),
  ].join('');
}

/** Redraw the whole page from the current state (tab, search, prices). */
function render() {
  hideTip();   // the slot under the pointer is about to be replaced, so its mouseout would never come
  const q = $('#q').value.trim();
  document.querySelectorAll('.tab').forEach(b => { const on = b.dataset.tab === st.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('#nBoxes').textContent = boxes.length ? boxes.filter(c => c.cols).length : '–';
  $('#nItems').textContent = rows.length ? U.num(rows.length) : '–';
  renderStats();
  $('#list').innerHTML = st.tab === 'items' ? renderTable(q) : renderBoxes(q);
}

/* ---------- reading the profile ---------- */

/** Decode one NBT blob from the API, or null (and a console note) when it can't be read. */
async function decode(blob) {
  try { return blob && blob.data ? await U.nbtItems(blob.data) : null; } catch (e) { console.warn('Skipped unreadable storage', e); return null; }
}

/** Read every container on the profile and work out the grids and totals. Returns the profile bar's message. */
async function applyProfile(d) {
  const inv = d.member.inventory || {};
  if (!inv.inv_contents && !inv.ender_chest_contents && !inv.sacks_counts) {
    problem = "Your Inventory API is off, so your storage can't be read. Turn it on in SkyBlock Menu → Settings → API Settings.";
    boxes = []; rows = []; render();
    return problem;
  }
  problem = '';
  const raw = [];
  const add = async (key, blob, index) => {
    const items = await decode(blob);
    if (items) raw.push({ key, index, items, slots: items.slots });
  };
  // Simple one-blob containers.
  for (const key of ['inv_contents', 'inv_armor', 'equipment_contents', 'ender_chest_contents', 'personal_vault_contents']) await add(key, inv[key]);
  // Backpacks: { "0": blob, "1": blob ... } by backpack slot.
  for (const [i, blob] of Object.entries(inv.backpack_contents || {})) await add('backpack', blob, +i);
  // The bags (accessory, fishing, potion, quiver); the Sack of Sacks is left out because the Sacks list covers it.
  for (const [k, blob] of Object.entries(inv.bag_contents || {})) if (k !== 'sacks_bag') await add(k, blob);
  // The wardrobe is one blob on old profiles and one blob per piece since Loadouts: put every piece in one box.
  const ward = [];
  for (const blob of U.wardrobe(d.member)) { const items = await decode(blob); if (items) ward.push(...items); }
  if (ward.length) raw.push({ key: 'wardrobe', items: ward.map((it, slot) => Object.assign(it, { slot })), slots: Math.ceil(ward.length / 4) * 4 });
  // Sacks: plain counts, no item data.
  const sacks = Object.entries(inv.sacks_counts || {}).filter(([, n]) => n > 0)
    .map(([id, n], slot) => ({ id, count: n, name: '§f' + (names[id] || U.pretty(id)), lore: [], slot }));
  if (sacks.length) raw.push({ key: 'sacks', items: sacks, slots: sacks.length });
  // Pets from the Pets menu.
  const pets = E.petsAsItems(((d.member.pets_data || {}).pets) || [], names);
  if (pets.length) raw.push({ key: 'pets', items: pets, slots: Math.ceil(pets.length / 9) * 9 });

  boxes = E.containers(raw);
  rows = E.totals(boxes);
  render();
  return `${U.num(rows.reduce((s, r) => s + r.total, 0))} items in ${boxes.length} places`;
}

/* ---------- start ---------- */

// Tabs, search, sort and stars.
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { st.tab = b.dataset.tab; save(); render(); }));
$('#q').addEventListener('input', render);
$('#list').addEventListener('click', e => {
  const s = e.target.closest('[data-sort]'); if (s) { st.sort = s.dataset.sort; save(); render(); return; }
  const f = e.target.closest('[data-star]'); if (f) { toggleFav(f.dataset.star); }
});
// Right-click an item (in a grid or the starred row) to star or un-star it, like F in the mod.
$('#list').addEventListener('contextmenu', e => {
  const a = e.target.closest('.st-slot[data-slot], [data-fav]'); if (!a) return;
  e.preventDefault();
  toggleFav(a.dataset.fav || findItem(a).id);
});
// Tooltips: look up which item a slot is from its container name and slot number.
function findItem(a) {
  const c = boxes.find(x => x.name === a.dataset.key);
  return c && c.items.find(it => String(it.slot) === a.dataset.slot);
}
$('#list').addEventListener('mouseover', e => {
  const a = e.target.closest('.st-slot[data-slot]'); if (!a) return;
  const it = findItem(a); if (it) showTip(it, e);
});
$('#list').addEventListener('mousemove', e => { if (!tip.hidden) moveTip(e); });
$('#list').addEventListener('mouseout', e => { if (e.target.closest('.st-slot')) hideTip(); });

// Ironman / Coins: same switch as the Codex and the planners.
Craft.mode.switcher($('#mode'), () => render());
Craft.mode.on(() => render());

// Load the Codex index (names, and which ids are pets), then prices and the profile at the same time.
fetch('../data/codex/index.json').then(r => r.json()).then(ix => {
  const cols = ix.cols || [];
  const iId = cols.indexOf('id'), iName = cols.indexOf('name'), iGroup = cols.indexOf('group');
  for (const e of ix.items || []) {
    names[e[iId]] = e[iName];
    if (e[iGroup] === 'pet') petIds.add(e[iId]);
  }
}).catch(e => console.warn('No Codex names', e)).finally(() => {
  render();
  Craft.prices().then(() => { pricesReady = true; render(); });
  U.profileBar($('#profileBar'), { what: 'your storage', apply: applyProfile });
});
