'use strict';
/* Forge Planner (hypixel.aceclan.lol/forge/): queue forges, forge the parts they need too, see every slot's timeline,
   the materials for the whole queue, and which forges are worth it (profit per hour, or NPC coins for Ironman).
   Data: data/forge.json (every forge recipe: {id, name, c colour, in: [[id, n]], coins, count, dur seconds, req},
   from scripts/extract_neu.py). Prices, unlocks, Quick Forge %, the profile's forge set-up and the slot scheduler are
   in shared/craft.js (Craft.*), shared with the Craft Planner, which reads this page's saved settings too (slots,
   Quick Forge, Cole) for its own forge time. Profile: what's in the forge now and your parts, via U.profileBar.
   Links: ?queue=ID:qty,ID:qty (from the Craft Planner's "Send to Forge Planner"). No mod twin. */

const KEY = 'ace-hypixel.forge.v2', OLD_KEY = 'ace-hypixel.forge.v1';
const $ = s => document.querySelector(s);
const COIN = Craft.COIN;
let recipes = [], byId = new Map(), names = {};   // forge.json recipes, by id, and item names for the inputs

// Saved settings and queue. An old v1 save is turned into v2 the first time.
function loadState() {
  const s = U.readLS(KEY, null);
  if (s) return s;
  const o = U.readLS(OLD_KEY, null) || {};
  // v1 kept Quick Forge as a %: turn it back into the perk level
  let qf = 0;
  for (let l = 0; l <= 20; l++) if (Craft.quickForgePct(l) <= (+o.quick || 0)) qf = l;
  return { slots: o.slots || 2, qf, cole: 'auto', startMode: o.startMode || 'now', startAt: o.startAt || '',
    queue: (o.queue || []).map(q => ({ ...q, parts: true })), have: {}, sort: 'perh', onlyMine: false, bestQ: '' };
}
let st = loadState();
st.have = st.have || {};
const save = () => U.writeLS(KEY, st);

// Coloured name HTML / plain name of any id (forge items, inputs, coins).
const nameOf = id => {
  if (id === COIN) return U.named('6', 'Coins');
  const r = byId.get(id);
  if (r) return U.named(r.c, U.sym(r.name).trim());
  const n = names[id];
  return n ? U.named(n[0], U.sym(n[1]).trim()) : U.esc(U.pretty(id));
};
const plainName = id => id === COIN ? 'Coins' : U.sym((byId.get(id) || {}).name || (names[id] || [])[1] || U.pretty(id)).trim();
// -1.5M / 2.25B / 12.5k / 999
const coins = n => {
  if (!isFinite(n)) return '?';
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  if (a >= 1e9) return s + (a / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (a >= 1e6) return s + (a / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (a >= 1e4) return s + (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return s + U.num(Math.round(a));
};

/* ---------- forge time ---------- */
let profile = null;        // { tier, slots, qf } from the profile
let unl = null;            // Craft.unlocks() for the profile
let molten = null, mayorInfo = null;         // Cole's Molten Forge on now? (null = couldn't tell)
let running = [];          // in the forge now: { slot (0-based), id, start (unix s) }
const coleOn = () => st.cole === 'on' || (st.cole === 'auto' && molten === true);
const MOLTEN_FORGE_PCT = 25;   // Cole's Molten Forge perk: forges take 25% less time, on top of Quick Forge
// Total % off every forge's time (Quick Forge + Molten Forge, never more than 100%).
const reduction = () => Math.min(100, Craft.quickForgePct(st.qf) + (coleOn() ? MOLTEN_FORGE_PCT : 0));
const forgeTime = r => r.dur * (1 - reduction() / 100);
const runEnd = j => { const r = byId.get(j.id); return r ? j.start + forgeTime(r) : null; };
const ready = new Map();   // part id -> unix s it comes out of the forge (things forging now)

// When the queue starts (unix seconds): now, or the date/time picked.
function startTime() {
  if (st.startMode === 'custom' && st.startAt) {
    const t = new Date(st.startAt).getTime();
    if (!isNaN(t)) return t / 1000;
  }
  return SB.now();
}

/* ---------- the queue, with the parts each item needs ---------- */
/**
 * Every forge the queue needs. A queue item with "parts" on also forges its forge-made parts (Refined Mithril for a
 * Mithril Plate...), after taking what you already have and what's in the forge now. Parts wait for their own parts.
 * Returns { groups: [{key, qi, id, forges, made, need, depth, after}], mats: Map(id -> n), coins, used: Map(id -> n) }
 */
function expand() {
  const pool = { ...st.have };
  for (const j of running) { const r = byId.get(j.id); if (r) pool[j.id] = (pool[j.id] || 0) + r.count; }
  const groups = new Map(), mats = new Map(), used = new Map();
  let coinTotal = 0;
  function walk(qi, id, qty, depth, parts, path) {
    const r = byId.get(id);
    const key = qi + ':' + id;
    // Materials (and parts you don't want forged) are listed in full, with what you have next to them
    if (!r || (depth > 0 && !parts) || path.includes(id)) { mats.set(id, (mats.get(id) || 0) + qty); return null; }
    if (depth > 0) {
      const take = Math.min(pool[id] || 0, qty);
      if (take) { pool[id] -= take; used.set(id, (used.get(id) || 0) + take); }
      qty -= take;
      if (qty <= 0) return null;
    }
    const forges = Math.ceil(qty / r.count - 1e-9);   // - 1e-9: float noise mustn't add a whole forge
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, qi, id, forges: 0, need: 0, made: 0, depth, after: new Set() });
    g.forges += forges; g.need += qty; g.made += forges * r.count; g.depth = Math.min(g.depth, depth);
    // A forge that makes more than needed leaves spares: the next place in the queue that needs this part uses them.
    const spare = forges * r.count - qty;
    if (spare > 0 && depth > 0) pool[id] = (pool[id] || 0) + spare;
    coinTotal += r.coins * forges;
    for (const [inp, n] of r.in) {
      const k = walk(qi, inp, n * forges, depth + 1, parts, path.concat(id));
      if (k) g.after.add(k);
    }
    return key;
  }
  st.queue.forEach((q, qi) => walk(qi, q.id, q.qty, 0, q.parts !== false, []));
  return { groups: [...groups.values()], mats, coins: coinTotal, used };
}

/** Spread every forge across the slots: parts first, each forge in the slot that lets it start soonest. */
function schedule(ex) {
  const t0 = startTime();
  const free = Array.from({ length: st.slots }, () => t0);
  const lanes = Array.from({ length: st.slots }, () => []);
  let busyUntil = t0;
  ready.clear();
  for (const j of running) {
    const end = runEnd(j);
    if (end === null) continue;
    ready.set(j.id, Math.max(ready.get(j.id) || 0, end));
    if (j.slot >= st.slots || end <= t0) continue;
    free[j.slot] = Math.max(free[j.slot], end);
    lanes[j.slot].push({ id: j.id, slot: j.slot, start: Math.max(t0, j.start), end, running: true });
    busyUntil = Math.max(busyUntil, end);
  }
  // deepest parts first, then queue order
  const order = ex.groups.slice().sort((a, b) => a.qi - b.qi || b.depth - a.depth);
  const jobs = [];
  for (const g of order) {
    const r = byId.get(g.id);
    for (let k = 0; k < g.forges; k++) jobs.push({ key: g.key, qi: g.qi, id: g.id, part: g.depth > 0, dur: forgeTime(r), after: [...g.after], notBefore: 0 });
  }
  // A part you're waiting on from the forge right now: whatever uses it starts once it's out.
  for (const j of jobs) {
    const r = byId.get(j.id);
    for (const [inp] of r.in) if (ex.used.has(inp) && ready.get(inp) > t0) j.notBefore = Math.max(j.notBefore, ready.get(inp));
  }
  const placed = Craft.schedule(jobs, free);
  for (const j of placed) lanes[j.slot].push(j);
  const doneAt = new Map();
  for (const j of placed) if (!j.part) doneAt.set(j.qi, Math.max(doneAt.get(j.qi) || 0, j.end));
  const done = placed.length ? Math.max(...placed.map(j => j.end)) : t0;
  return { t0, lanes, jobs: placed, done, doneAt, span: Math.max(done, busyUntil) };
}

/* ---------- render ---------- */
// The unlock a recipe needs (HotM level, collection...): green if you have it, red if not, plain if unknown.
function lockChip(r) {
  if (!r.req) return '';
  const c = unl ? unl.check(r.req) : { ok: null };
  if (c.ok === true) return `<span class="chip ok" title="You have this unlocked">✓ ${U.esc(r.req)}</span>`;
  if (c.ok === false) return `<span class="chip lock" title="You have ${U.esc(c.have || 'less')}">🔒 ${U.esc(r.req)}</span>`;
  return `<span class="chip req">🔒 ${U.esc(r.req)}</span>`;
}

// Slots, Quick Forge, Cole, start time and the "from your profile" line.
function renderSettings() {
  $('#slots').value = st.slots;
  $('#qf').value = st.qf;
  $('#qfPct').textContent = `${Craft.quickForgePct(st.qf)}%`;
  $('#cole').value = st.cole;
  const mf = mayorInfo && mayorInfo.perks.find(p => Mayor.norm(p.name) === 'moltenforge');
  const coleTxt = molten === true ? `On now: ${mf ? `${mf.by} is ${mf.minister ? 'minister' : 'mayor'}` : 'Cole is in office'}`
    : molten === false ? `Not on right now${mayorInfo ? ` (Mayor ${mayorInfo.mayor}${mayorInfo.minister ? `, Minister ${mayorInfo.minister}` : ''})` : ''}` : '';
  $('#coleNote').textContent = coleTxt;
  $('#startMode').value = st.startMode;
  $('#startAtWrap').hidden = st.startMode !== 'custom';
  $('#startAt').value = st.startAt;
  $('#fromProfile').innerHTML = profile
    ? `From your profile: HotM ${profile.tier} (${profile.slots} slot${profile.slots > 1 ? 's' : ''}), Quick Forge ${profile.qf ? 'level ' + profile.qf : 'not unlocked'}.`
      + ((st.slots !== profile.slots || st.qf !== profile.qf) ? ' <button class="btn ghost small" data-act="useprofile">Use these</button>' : '')
    : '';
  $('#cut').textContent = reduction() ? `Every forge is ${+reduction().toFixed(1)}% faster.` : '';
}

// The queue table: each item, its parts, when it's all done, and move / plan / remove buttons.
function renderQueue(sch, ex) {
  if (!st.queue.length) {
    $('#queue').innerHTML = '<p class="empty-note">Nothing queued yet. Search above, or pick one from "Which forges are worth it" below.</p>';
    return;
  }
  const partsOf = new Map();
  for (const g of ex.groups) if (g.depth > 0) {
    if (!partsOf.has(g.qi)) partsOf.set(g.qi, []);
    partsOf.get(g.qi).push(g);
  }
  $('#queue').innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>Item</th><th class="num">Amount</th><th class="num">Each</th><th>All ready</th><th></th></tr></thead>
    <tbody>${st.queue.map((q, i) => {
      const r = byId.get(q.id);
      if (!r) return '';
      const forges = Math.ceil(q.qty / r.count);
      const parts = partsOf.get(i) || [];
      const canParts = r.in.some(([id]) => byId.has(id));
      return `<tr>
        <td><div class="item-cell">${nameOf(q.id)} ${lockChip(r)}</div>
          <div class="ing">${forges} forge${forges > 1 ? 's' : ''}${r.count > 1 ? ` · makes ${r.count} each` : ''}</div>
          ${canParts ? `<label class="ing parts-toggle"><input type="checkbox" data-parts="${i}" ${q.parts !== false ? 'checked' : ''}> Forge the parts too</label>` : ''}
          ${parts.length ? `<div class="ing">+ ${parts.map(g => `${g.forges}× ${U.esc(plainName(g.id))}`).join(', ')}</div>` : ''}</td>
        <td class="num"><input class="small" type="number" min="1" value="${q.qty}" data-qty="${i}" aria-label="Amount"></td>
        <td class="num nowrap">${U.dur(forgeTime(r))}</td>
        <td class="nowrap">${U.when(sch.doneAt.get(i))}</td>
        <td class="right nowrap">
          <button class="btn ghost icon" data-up="${i}" title="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn ghost icon" data-down="${i}" title="Move down" ${i === st.queue.length - 1 ? 'disabled' : ''}>↓</button>
          <a class="btn ghost icon" href="../ironman/?item=${encodeURIComponent(q.id)}&qty=${q.qty}" title="Plan all its materials in the Craft Planner">Plan</a>
          <button class="btn ghost icon danger" data-del="${i}" title="Remove">✕</button>
        </td>
      </tr>`;
    }).join('')}</tbody></table></div>
    <p class="hint">Everything is done ${U.when(sch.done)} (${U.dur(sch.done - sch.t0)} from start, ${sch.jobs.length} forge${sch.jobs.length === 1 ? '' : 's'}).
    Parts go first and an item waits until its parts are out of the forge.</p>`;
}

function renderParts(ex) {
  // "Have" boxes for every part the queue forges or uses, so you don't forge what you already own
  const ids = new Set();
  for (const g of ex.groups) if (g.depth > 0) ids.add(g.id);
  for (const id of ex.used.keys()) if (byId.has(id)) ids.add(id);
  for (const id of Object.keys(st.have)) if (st.have[id] > 0 && byId.has(id) && st.queue.some(q => q.parts !== false)) ids.add(id);
  const el = $('#parts');
  if (!ids.size) { el.innerHTML = ''; return; }
  el.innerHTML = `<h3 class="section-h">Parts you already have</h3>
    <div class="have-grid">${[...ids].sort((a, b) => plainName(a).localeCompare(plainName(b))).map(id => {
      const inForge = running.filter(j => j.id === id).length;
      return `<label class="have-cell">${nameOf(id)}<input type="number" min="0" value="${st.have[id] || ''}" placeholder="0" data-have="${U.esc(id)}" aria-label="Have ${U.esc(plainName(id))}">${inForge ? `<span class="ing">+${inForge} in the forge</span>` : ''}</label>`;
    }).join('')}</div>
    <p class="hint">${U.login() ? 'Filled in from your sacks and storage. ' : ''}Parts you have (or are forging now) are used first, so fewer forges are queued.</p>`;
}

// A bar per forge slot with every job placed on the time axis (left/width as % of the whole span).
function renderTimeline(sch) {
  if (!sch.jobs.length && sch.span <= sch.t0) { $('#timeline').innerHTML = '<p class="empty-note">Your forge slots will show up here.</p>'; return; }
  const span = Math.max(1, sch.span - sch.t0);
  const pct = t => ((t - sch.t0) / span * 100).toFixed(3);
  $('#timeline').innerHTML = `<div class="slots">${sch.lanes.map((lane, i) => `
    <div class="slot"><div class="lab">Slot ${i + 1}</div>
      <div class="lane">${lane.map(j => `<div class="job${j.running ? ' running' : ''}${j.part ? ' part' : ''}" style="left:${pct(j.start)}%;width:calc(${pct(j.end) - pct(j.start)}% - 2px)"
        title="${j.running ? 'Forging now: ' : j.part ? 'Part: ' : ''}${U.esc(plainName(j.id))}: ${U.esc(U.when(j.start))} → ${U.esc(U.when(j.end))}">${U.esc(plainName(j.id))}</div>`).join('')}
      </div></div>`).join('')}</div>
    <div class="axis"><span>${U.esc(U.when(sch.t0))}</span><span>${U.esc(U.when(sch.t0 + span / 2))}</span><span>${U.esc(U.when(sch.t0 + span))}</span></div>
    <p class="hint"><span class="key part"></span> parts · <span class="key"></span> queue items · <span class="key running"></span> forging now</p>`;
}

// Materials for the whole queue (after parts you have), with buy cost in Coins mode.
function renderMats(ex) {
  const total = ex.mats;
  const coinMode = Craft.mode.get() === 'coins' && Craft.loaded();
  if (!total.size && !ex.coins) { $('#mats').innerHTML = '<p class="empty-note">Nothing yet.</p>'; return; }
  let sum = ex.coins, unknown = 0, done = 0;
  const rows = [...total].sort((a, b) => plainName(a[0]).localeCompare(plainName(b[0]))).map(([id, n]) => {
    n = Math.ceil(n);
    const h = st.have[id] || 0, left = Math.max(0, n - h);
    if (!left) done++;
    let cost = '';
    if (coinMode) {
      const p = Craft.buy(id);
      if (!left) cost = '<td class="num muted">–</td>';
      else if (p) { sum += p.v * left; cost = `<td class="num">${coins(p.v * left)}<div class="ing">${coins(p.v)} each · ${Craft.src(p.src)}</div></td>`; }
      else { unknown++; cost = '<td class="num muted">?</td>'; }
    }
    return `<tr class="${left ? '' : 'done'}"><td>${nameOf(id)}</td><td class="num">${U.num(n)}</td>
      <td class="num"><input class="small" type="number" min="0" value="${h || ''}" placeholder="0" data-have="${U.esc(id)}" aria-label="Have ${U.esc(plainName(id))}"></td>
      <td class="num">${left ? U.num(left) : '✓'}</td>${cost}</tr>`;
  }).join('');
  const items = st.queue.map(q => `${q.id}:${q.qty}`).join(',');
  $('#mats').innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Material</th><th class="num">Needed</th><th class="num">Have</th><th class="num">Left</th>${coinMode ? '<th class="num">Cost of what\'s left</th>' : ''}</tr></thead><tbody>
    ${rows}
    ${ex.coins ? `<tr><td>${U.named('6', 'Coins (forge fees)')}</td><td class="num">${U.num(ex.coins)}</td><td></td><td></td>${coinMode ? `<td class="num">${coins(ex.coins)}</td>` : ''}</tr>` : ''}
    ${coinMode ? `<tr class="total"><td><b>Total</b></td><td></td><td></td><td></td><td class="num"><b>${coins(sum)}</b>${unknown ? `<div class="ing">+ ${unknown} with no price</div>` : ''}</td></tr>` : ''}
  </tbody></table></div>
  <p class="hint">${done} of ${total.size} ready. What goes into the forge, after the parts you already have. Some are crafted, like Enchanted Mithril.
    <a href="../ironman/?items=${encodeURIComponent(items)}&name=${encodeURIComponent('Forge queue')}">Plan the whole queue in the Craft Planner</a> to break it all down to what you farm.</p>`;
}

// What the profile's forge is making right now and when each comes out.
function renderNow() {
  const el = $('#forgeNow');
  if (!running.length) { el.innerHTML = ''; return; }
  const now = SB.now();
  el.innerHTML = `<h3 class="section-h">In your forge now</h3><div class="forge-now">${running.map(j => {
    const end = runEnd(j), done = end !== null && end <= now;
    return `<div class="fn-row ${done ? 'ready' : ''}"><span class="muted">Slot ${j.slot + 1}</span><span class="grow">${nameOf(j.id)}</span>
      <span class="nowrap">${end === null ? 'started ' + U.esc(U.when(j.start)) : done ? '✓ ready to collect' : `ready ${U.esc(U.when(end))} · ${U.countdown(end - now)} left`}</span></div>`;
  }).join('')}</div>
  <p class="hint">New forges go into a slot once it's free. Times use your Quick Forge${coleOn() ? ' and Molten Forge' : ''} above.</p>`;
}

/* ---------- which forges are worth it ---------- */
const costMemo = new Map();
/** Coins to make one of a forge item, buying the inputs (or forging an input when it can't be bought / is cheaper). */
function unitCost(id, depth = 0) {
  if (id === COIN) return 1;
  if (costMemo.has(id)) return costMemo.get(id);
  const p = Craft.buy(id);
  let best = p ? p.v : Infinity;
  const r = byId.get(id);
  if (r && depth < 6) {
    let t = r.coins;
    for (const [inp, n] of r.in) t += unitCost(inp, depth + 1) * n;
    best = Math.min(best, t / r.count);
  }
  costMemo.set(id, best);
  return best;
}
// "Which forges are worth it": every forge recipe with input cost, sell value, profit and profit per slot-hour.
// Ironman values the result at its NPC price only (no Bazaar or Auction House).
function bestRows() {
  costMemo.clear();
  const coinMode = Craft.mode.get() === 'coins';
  const q = (st.bestQ || '').trim().toLowerCase();
  const rows = [];
  for (const r of recipes) {
    if (q && !r.name.toLowerCase().includes(q)) continue;
    const lock = r.req && unl ? unl.check(r.req) : { ok: null };
    if (st.onlyMine && lock.ok === false) continue;
    const t = forgeTime(r), hrs = Math.max(t, 1) / 3600;   // at least 1 s, so a 100% cut can't divide by zero
    let cost = r.coins;
    for (const [inp, n] of r.in) cost += unitCost(inp, 1) * n;
    const s = Craft.sell(r.id);
    const value = coinMode ? (s ? s.v * r.count : NaN) : Craft.npc(r.id) * r.count;
    const profit = coinMode ? value - cost : value;
    rows.push({ r, t, lock, cost, value, profit, perh: profit / hrs, src: s && s.src });
  }
  const dir = { name: 1, t: 1 }[st.sort] || -1;
  const val = x => st.sort === 'name' ? x.r.name : st.sort === 't' ? x.t : isFinite(x[st.sort]) ? x[st.sort] : -Infinity;
  rows.sort((a, b) => { const A = val(a), B = val(b); return (typeof A === 'string' ? A.localeCompare(B) : A - B) * dir; });
  return rows;
}
// Draw the "worth it" table (top 200, sortable by clicking a header).
function renderBest() {
  const el = $('#best');
  const coinMode = Craft.mode.get() === 'coins';
  if (!Craft.loaded() && coinMode) { el.innerHTML = '<p class="empty-note">Loading Bazaar and Auction prices…</p>'; return; }
  const rows = bestRows();
  const focus = document.activeElement && document.activeElement.id === 'bestQ';
  const th = (k, t, cls = 'num') => `<th class="${cls} sortable ${st.sort === k ? 'on' : ''}" data-sort="${k}">${t}${st.sort === k ? ' ▾' : ''}</th>`;
  el.innerHTML = `
    <div class="toolbar">
      <input id="bestQ" type="search" placeholder="Filter…" value="${U.esc(st.bestQ || '')}" style="max-width:200px">
      <label><input type="checkbox" id="onlyMine" ${st.onlyMine ? 'checked' : ''}> Only what I've unlocked</label>
      <span>${coinMode
        ? 'Profit = what it sells for (Bazaar instant sell after tax, or lowest BIN after Auction fees) minus the inputs (bought, or forged when that is cheaper), per hour of one slot.'
        : 'Ironman: coins from selling the result to an NPC, per hour of one slot. Most forge items are worth far more used than sold.'}</span>
    </div>
    <div class="table-wrap best-wrap"><table class="table">
      <thead><tr>${th('name', 'Item', '')}${th('t', 'Time')}${coinMode ? th('cost', 'Inputs cost') + th('value', 'Sells for') + th('profit', 'Profit') : th('value', 'NPC sells')}${th('perh', coinMode ? 'Profit / hour' : 'NPC coins / hour')}<th></th></tr></thead>
      <tbody>${rows.slice(0, 200).map(x => `<tr class="${x.lock.ok === false ? 'locked' : ''}">
        <td><div class="item-cell">${nameOf(x.r.id)} ${lockChip(x.r)}</div>
          <div class="ing">${x.r.in.map(([id, n]) => `${U.num(n)} ${U.esc(plainName(id))}`).join(', ')}${x.r.coins ? `, ${coins(x.r.coins)} coins` : ''}</div></td>
        <td class="num nowrap">${U.dur(x.t)}</td>
        ${coinMode ? `<td class="num">${coins(x.cost)}</td><td class="num">${isFinite(x.value) ? coins(x.value) + `<div class="ing">${Craft.src(x.src)}</div>` : '<span class="muted">no price</span>'}</td>
          <td class="num ${x.profit > 0 ? 'pos' : x.profit < 0 ? 'neg' : ''}">${isFinite(x.profit) ? coins(x.profit) : '?'}</td>` : `<td class="num">${x.value ? coins(x.value) : '<span class="muted">can\'t sell</span>'}</td>`}
        <td class="num ${x.perh > 0 ? 'pos' : x.perh < 0 ? 'neg' : ''}"><b>${isFinite(x.perh) && (coinMode || x.value) ? coins(x.perh) : '–'}</b></td>
        <td class="right"><button class="btn ghost small" data-add="${U.esc(x.r.id)}" title="Add to the queue">＋ Queue</button></td>
      </tr>`).join('') || '<tr><td colspan="7" class="muted">No forge recipe matches.</td></tr>'}</tbody></table></div>`;
  if (focus) { const i = $('#bestQ'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}

// Work out the queue and schedule, then draw everything. Called on every change.
function render() {
  renderSettings();
  renderNow();
  const ex = expand();
  const sch = schedule(ex);
  renderQueue(sch, ex);
  renderParts(ex);
  renderTimeline(sch);
  renderMats(ex);
  renderBest();
}

/* ---------- search ---------- */
// The add-a-forge search box (every word must be in the name).
function search() {
  const q = $('#search').value.trim().toLowerCase();
  const box = $('#results');
  if (!q) { box.hidden = true; return; }
  const words = q.split(/\s+/);
  const hits = recipes.filter(r => words.every(w => r.name.toLowerCase().includes(w))).slice(0, 30);
  box.hidden = false;
  box.innerHTML = hits.length ? hits.map(r => `<button type="button" data-add="${U.esc(r.id)}">
      <span>${U.named(r.c, r.name)} <span class="ing">· ${r.in.map(([id, n]) => `${U.num(n)} ${U.esc(plainName(id))}`).join(', ')}</span></span>
      <span class="ing nowrap">${U.dur(forgeTime(r))}</span></button>`).join('')
    : '<p class="empty-note">No forge recipe matches that.</p>';
}
// Add to the queue, or add to the amount if it's queued already.
function addToQueue(id, qty = 1) {
  const ex = st.queue.find(q => q.id === id);
  if (ex) ex.qty += qty; else st.queue.push({ id, qty, parts: true });
}

// Every control on the page.
function bind() {
  $('#slots').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}">${n}</option>`).join('');
  $('#qf').innerHTML = Array.from({ length: 21 }, (_, l) => `<option value="${l}">${l ? 'Level ' + l : 'None'}</option>`).join('');
  $('#slots').addEventListener('change', e => { st.slots = +e.target.value; save(); render(); });
  $('#qf').addEventListener('change', e => { st.qf = +e.target.value; save(); render(); search(); });
  $('#cole').addEventListener('change', e => { st.cole = e.target.value; save(); render(); search(); });
  $('#startMode').addEventListener('change', e => {
    st.startMode = e.target.value;
    if (st.startMode === 'custom' && !st.startAt) {
      // <input type=datetime-local> wants local time as "YYYY-MM-DDTHH:MM"; toISOString is UTC, so shift by the offset.
      const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
      st.startAt = d.toISOString().slice(0, 16);
    }
    save(); render();
  });
  $('#startAt').addEventListener('change', e => { st.startAt = e.target.value; save(); render(); });
  $('#clear').addEventListener('click', () => { st.queue = []; save(); render(); });
  $('#search').addEventListener('input', search);
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-add]');
    if (a) {
      addToQueue(a.dataset.add);
      $('#search').value = ''; $('#results').hidden = true;
      save(); render();
      return;
    }
    const s = e.target.closest('[data-sort]');
    if (s) { st.sort = s.dataset.sort; save(); renderBest(); return; }
    if (e.target.closest('[data-act="useprofile"]') && profile) { st.slots = profile.slots; st.qf = profile.qf; save(); render(); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'onlyMine') { st.onlyMine = t.checked; save(); renderBest(); }
    else if (t.dataset.have !== undefined) {
      const v = Math.max(0, parseInt(t.value, 10) || 0);
      if (v) st.have[t.dataset.have] = v; else delete st.have[t.dataset.have];
      save(); render();
    } else if (t.dataset.parts !== undefined) { st.queue[+t.dataset.parts].parts = t.checked; save(); render(); }
  });
  let bq;
  document.addEventListener('input', e => {
    if (e.target.id !== 'bestQ') return;
    st.bestQ = e.target.value; save();
    clearTimeout(bq); bq = setTimeout(renderBest, 200);
  });
  $('#queue').addEventListener('change', e => {
    const i = e.target.dataset.qty;
    if (i === undefined) return;
    st.queue[i].qty = Math.max(1, parseInt(e.target.value, 10) || 1);
    save(); render();
  });
  $('#queue').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const q = st.queue;
    if (t.dataset.del !== undefined) q.splice(+t.dataset.del, 1);
    else if (t.dataset.up !== undefined) { const i = +t.dataset.up; [q[i - 1], q[i]] = [q[i], q[i - 1]]; }
    else if (t.dataset.down !== undefined) { const i = +t.dataset.down; [q[i + 1], q[i]] = [q[i], q[i + 1]]; }
    else return;
    save(); render();
  });
  Craft.mode.switcher($('#modeSwitch'), () => { if (Craft.mode.get() === 'coins') Craft.prices().then(render); render(); });
}

/* ---------- profile ---------- */
// Called by the profile bar: what's forging now (forge_processes, slots are 1-based there), the HotM forge set-up,
// and the parts you own. Settings and "have" boxes are only overwritten when the profile changed, so your own
// numbers stay between visits.
async function applyProfile(d, fresh) {
  const f = (d.member.forge && d.member.forge.forge_processes) || {};
  running = [];
  for (const forge of Object.values(f)) {
    for (const p of Object.values(forge || {})) {
      if (!p || !p.id || !p.startTime) continue;
      running.push({ slot: Math.max(0, (+p.slot || 1) - 1), id: p.id, start: p.startTime / 1000 });
    }
  }
  running.sort((a, b) => a.slot - b.slot);
  profile = Craft.forgeSetup(d);
  if (fresh || U.changed('forge-setup', profile)) { st.slots = profile.slots; st.qf = profile.qf; }
  const top = running.reduce((m, j) => Math.max(m, j.slot + 1), 0);
  if (top > st.slots) st.slots = Math.min(7, top);
  const counts = await Craft.profileCounts(d);
  if (counts && (fresh || U.changed('forge-have', counts))) {
    const used = new Set(recipes.flatMap(r => [r.id, ...r.in.map(([id]) => id)]));
    for (const id of Object.keys(st.have)) if (used.has(id) && !(id in counts)) delete st.have[id];
    for (const [id, n] of Object.entries(counts)) if (used.has(id)) st.have[id] = n;
  }
  try { unl = await Craft.unlocks(d); } catch { unl = null; }
  save(); render();
  return (running.length ? `${running.length} item${running.length > 1 ? 's' : ''} forging` : 'Nothing in your forge right now')
    + ` · HotM ${profile.tier}, ${profile.slots} slots, Quick Forge ${profile.qf || 'none'}` + (counts ? '' : ' · Inventory API off, so parts you own aren\'t filled in');
}

// Deep link from the Craft Planner: forge/?queue=ID:qty,ID:qty (parts already counted there, so "parts" is off)
function openLinked() {
  const qp = new URLSearchParams(location.search);
  const q = qp.get('queue'); if (!q) return;
  history.replaceState(null, '', location.pathname);
  let n = 0;
  for (const part of q.split(',')) {
    const [id, c] = part.split(':');
    if (!byId.has(id)) continue;
    const qty = Math.max(1, parseInt(c, 10) || 1);
    const ex = st.queue.find(x => x.id === id);
    if (ex) { ex.qty = qty; ex.parts = false; } else st.queue.push({ id, qty, parts: false });
    n++;
  }
  if (n) save();
}

// Start: load the recipes, drop queued items that no longer exist, take a ?queue= link, draw, then fetch Cole, the
// mayor, prices and the profile. Every minute, redraw so "ready in" times move on.
fetch('../data/forge.json').then(r => r.json()).then(d => {
  recipes = d.forge; names = d.names;
  byId = new Map(recipes.map(r => [r.id, r]));
  st.queue = st.queue.filter(q => byId.has(q.id));
  openLinked();
  bind(); render();
  Craft.moltenForge().then(m => { molten = m; render(); });
  if (window.Mayor) Mayor.load().then(i => { mayorInfo = i; render(); });
  Craft.prices().then(render);
  U.profileBar($('#profileBar'), { what: 'your forge', apply: applyProfile });
  setInterval(() => { if (st.startMode === 'now' && (st.queue.length || running.length)) render(); }, 60000);
}).catch(err => { console.error(err); $('#queue').innerHTML = '<p class="empty-note">Couldn\'t load forge recipes.</p>'; });
