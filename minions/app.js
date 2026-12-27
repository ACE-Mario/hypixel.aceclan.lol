/* Minion Planner (hypixel.aceclan.lol/minions/).
 *
 * Two tabs:
 *  - My minions: your minions with fuel, upgrades, storage and selling picked per row. Each row shows what it makes a
 *    day (items, coins, skill XP), when its storage is full, a "better upgrades" hint, and what the next tiers cost.
 *  - Best minions: every minion ranked by coins or XP a day with the same gear.
 *
 * Data: data/minions.json (tiers + crafting recipes, scripts/extract_neu.py) and data/minion_calc.json (action times,
 * drops, tier XII trades and raw-material break-downs, scripts/extract_minion_calc.py). All the maths (speed, fuel,
 * upgrades, storage fill, value) is in calc.js (window.MinionCalc); this file is the page around it.
 * Prices: the Bazaar and the NPC sell prices from the public Hypixel API via U.hypixel (Jerry's key relay).
 * The current mayor (Derpy's TURBO MINIONS!!!, Cole's Prospection) comes from shared/mayor.js.
 * Saved in localStorage only (no mod sync). The Unique Minions page links here with ?plan=ID&tier=N.
 */
'use strict';

const KEY = 'ace-hypixel.minions.v1';
const $ = s => document.querySelector(s);
const C = window.MinionCalc;

// Filled once the two data files load (bottom of the file).
let minions = [], byId = new Map(), names = {}, calc = {}, itemNames = {};
let trades = {}, rawOf = {};   // tier XII trades (Generator Upgrade Stone recipes) and {id: [[raw id, qty]]} break-downs
// npc = what an NPC pays, bzSell = Bazaar insta-sell, bzOffer/bzBuy = Bazaar insta-buy (calc.js reads all four).
const prices = { npc: {}, bzSell: {}, bzOffer: {}, bzBuy: {} };
let pricesState = 'loading';   // loading | ok | failed

/* ---------- saved state (v1 saves are upgraded in place) ---------- */
// Old saves stored fuel/storage as list positions and upgrades as lower-case keys; they're turned into item ids below
// so nobody loses their list. The OLD_* tables must never be reordered.
let st = U.readLS(KEY, null) || {};
st.island = st.island || { beacon: 0, scorched: false, postcard: false, crystal: false, other: +st.bonus || 0, afk: false };
delete st.bonus;
st.rows = st.rows || [];
st.tab = st.tab || 'mine';
st.sell = st.sell || 'best';
st.rank = st.rank || { tier: 0, fuel: 'ENCHANTED_LAVA_BUCKET', upg: ['SUPER_COMPACTOR_3000', 'MINION_EXPANDER'], auto: true, sort: 'coins' };
const OLD_FUELS = ['', 'COAL', 'COAL_BLOCK', 'ENCHANTED_BREAD', 'ENCHANTED_COAL', 'ENCHANTED_CHARCOAL', 'ENCHANTED_LAVA_BUCKET',
  'MAGMA_BUCKET', 'PLASMA_BUCKET', 'HAMSTER_WHEEL', 'FOUL_FLESH'];
const OLD_STORE = ['', 'SMALL_ENCHANTED_CHEST', 'MEDIUM_ENCHANTED_CHEST', 'LARGE_ENCHANTED_CHEST', 'XLARGE_ENCHANTED_CHEST', 'XXLARGE_ENCHANTED_CHEST'];
const OLD_UPG = { none: '', super_compactor: 'SUPER_COMPACTOR_3000', dwarven_compactor: 'DWARVEN_COMPACTOR', flycatcher: 'FLYCATCHER_UPGRADE',
  expander: 'MINION_EXPANDER', diamond_spreading: 'DIAMOND_SPREADING', auto_smelter: 'AUTO_SMELTER' };
for (const r of st.rows) {
  if (typeof r.fuel === 'number') r.fuel = OLD_FUELS[r.fuel] || '';
  if (typeof r.storage === 'number') r.storage = OLD_STORE[r.storage] || '';
  if (r.fuel === undefined) r.fuel = '';
  if (r.storage === undefined) r.storage = '';
  r.upg = (r.upg || ['', '']).map(k => {
    if (k === 'budget_hopper' || k === 'enchanted_hopper') { r.shipping = k === 'budget_hopper' ? 'BUDGET_HOPPER' : 'ENCHANTED_HOPPER'; return ''; }
    return k in OLD_UPG ? OLD_UPG[k] : k;
  });
  r.shipping = r.shipping || '';
  delete r.drops;
}
const save = () => U.writeLS(KEY, st);
const ironman = () => st.mode === 'ironman';
// Where things are sold: Ironman can only sell to NPCs; otherwise the "Sell to" pick (best / npc / bazaar).
const how = () => ironman() ? 'npc' : st.sell;

/* ---------- formatting ---------- */
// 1.23B / 4.56M / 12.3k / 999 (coins and XP).
const coins = n => {
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  return s + (a >= 1e9 ? (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(1) + 'k' : Math.round(a).toLocaleString());
};
// Items a day: whole numbers when big, 2 decimals when small (slow minions make 0.3 of something a day).
const amount = n => n >= 100 ? Math.round(n).toLocaleString() : n >= 1 ? n.toFixed(1) : n >= 0.01 ? n.toFixed(2) : n > 0 ? '<0.01' : '0';
const nameOf = id => (itemNames[id] || names[id] || [null, U.pretty(id)])[1];
const ingName = id => {
  const n = itemNames[id] || names[id];
  return n ? U.named(n[0], n[1]) : U.esc(U.pretty(id));
};
// Days -> "3d 4h", or Never for a minion that never fills (a hopper sells it all).
const days = d => d === Infinity ? 'Never' : d * 86400 < 60 ? '<1m' : U.dur(d * 86400);
// <option>s from [[value, label]], with `sel` picked.
const opts = (list, sel) => list.map(([v, label]) => `<option value="${U.esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${U.esc(label)}</option>`).join('');
const SKILLS = ['Farming', 'Mining', 'Combat', 'Foraging', 'Fishing'];
const xpText = xp => Object.entries(xp).filter(([, v]) => v > 0).map(([k, v]) => `${coins(v)} ${k}`).join(' · ') || '—';
const WHERE = { npc: 'NPC', bazaar: 'Bazaar', hopper: 'hopper' };

/* ---------- maths for a row ---------- */
let mayorInfo, mayorState = 'loading';   // shared/mayor.js: who's in office (null = couldn't load)
const MAYOR_PERKS = ['Prospection', 'TURBO MINIONS!!!'];
// Which minion mayor perks count: the picked one, or (auto) whoever is in office now.
function mayorPerks() {
  const mode = st.island.mayor || 'auto';
  if (mode === 'none') return {};
  if (mode === 'prospection') return { prospection: true };
  if (mode === 'turbo') return { turbo: true };
  if (!mayorInfo) return {};
  return { prospection: mayorInfo.has(MAYOR_PERKS[0]), turbo: mayorInfo.has(MAYOR_PERKS[1]) };
}
// The island-wide boosts calc.js needs. Infernos count because each Inferno Minion boosts the others (Inferno fuel).
function island() { return { ...st.island, ...mayorPerks(), infernos: st.rows.filter(r => r.id === 'INFERNO').reduce((n, r) => n + r.count, 0) }; }
// Simulate one row: sim = speed, drops, XP, fill time; val = what that's worth a day (null for unknown minions).
function run(row) {
  const m = calc[row.id];
  if (!m) return null;
  const sim = C.simulate(row.id, m, row, island());
  return { sim, val: C.value(sim, prices, how()) };
}

/* ---------- top controls ---------- */
// Mode buttons, island boosts, mayor line and which tab is showing.
function renderTop() {
  $('#modeCoins').classList.toggle('ghost', ironman());
  $('#modeIron').classList.toggle('ghost', !ironman());
  $('#sellWrap').hidden = ironman();
  $('#sell').value = st.sell;
  const i = st.island;
  $('#beacon').value = i.beacon;
  $('#scorched').checked = !!i.scorched;
  $('#scorched').disabled = !i.beacon;
  $('#postcard').checked = !!i.postcard;
  $('#crystal').checked = !!i.crystal;
  $('#afk').checked = !!i.afk;
  $('#bonus').value = i.other || 0;
  $('#mayorMode').value = i.mayor || 'auto';
  $('#mayorNote').innerHTML = (i.mayor || 'auto') !== 'auto' ? 'Using the mayor perk you picked, not who is in office now.'
    : mayorState === 'loading' ? 'Checking who the mayor is…' : Mayor.line(mayorInfo, MAYOR_PERKS);
  $('#modeNote').innerHTML = ironman()
    ? 'Ironman: everything is valued at what an NPC pays (no Bazaar), and fuel is counted at its NPC value. Skill XP and items per day matter most here.'
    : `Coins: each item is sold wherever pays more after the ${C.BAZAAR_TAX * 100}% Bazaar tax, unless you pick a place.`;
  document.querySelectorAll('.tabs .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  $('#mine').hidden = st.tab !== 'mine';
  $('#best').hidden = st.tab !== 'best';
}

/* ---------- my minions ---------- */
// Dropdown choices for one minion. Fuel shows its boost and how long it lasts (some fuels only work on some minions,
// and combat minions get a different speed from a few fuels).
const fuelOpts = mid => C.FUELS.filter(f => !f.only || f.only.includes(mid)).map(f => [f.id,
  f.id ? `${f.name} (${f.mult ? 'x' + f.mult : '+' + ((C.COMBAT_MOB.includes(mid) && f.combatSpeed) || f.speed) + '%'}${isFinite(f.h) ? `, ${f.h < 1 ? f.h * 60 + 'm' : f.h + 'h'}` : ''})` : 'None']);
const upgOpts = mid => C.UPGRADES.filter(u => C.usable(u, mid)).map(u => [u.id, u.name + (u.speed ? ` (+${u.speed}%)` : '')]);
const storeOpts = C.STORAGES.map(s => [s.id, s.slots ? `${s.name} (+${s.slots} slots)` : 'None']);
const shipOpts = C.SHIPPING.map(s => [s.id, s.name]);

// The "makes a day" chips under a minion.
function outputs(val) {
  if (!val.rows.length) return '<span class="muted">Nothing</span>';
  return val.rows.map(r => `<span class="chip" title="${U.esc(nameOf(r.id))}: ${amount(r.n)} a day at ${coins(r.each)} each (${WHERE[r.where]})">
    ${amount(r.n)} ${ingName(r.id)}${pricesState === 'ok' ? ` <span class="muted">${coins(r.coins)}</span>` : ''}</span>`).join('');
}

// My minions: a card per row, then the totals strip.
function renderList() {
  if (!st.rows.length) {
    $('#list').innerHTML = '<p class="empty-note">No minions yet. Search for one above, or pick one from Best minions.</p>';
    $('#totals').innerHTML = '';
    return;
  }
  const isl = island();
  $('#list').innerHTML = `<div class="cards">${st.rows.map((row, i) => {
    const m = byId.get(row.id); const r = run(row);
    if (!m || !r) return '';
    const { sim, val } = r;
    const best = pricesState === 'ok' ? C.bestUpgrades(row.id, calc[row.id], row, isl, prices, how()) : null;
    const gain = best ? best.v - val.net : 0;
    // Only suggest other upgrades when they're worth it: more than 1 coin and 1% more a day.
    const showBest = best && gain > Math.max(1, Math.abs(val.net) * 0.01);
    return `<div class="card minion">
      <div class="minion-top">
        <h3>${U.esc(m.name)}</h3>
        <label class="field">Tier <select data-k="tier" data-i="${i}">${opts(m.tiers.map(t => [t.tier, U.roman(t.tier)]), row.tier)}</select></label>
        <label class="field">Count <input class="small" type="number" min="1" max="31" value="${row.count}" data-k="count" data-i="${i}"></label>
        <button class="btn ghost icon danger" data-del="${i}" title="Remove">✕</button>
      </div>
      <div class="minion-gear">
        <label class="field">Fuel <select data-k="fuel" data-i="${i}">${opts(fuelOpts(row.id), row.fuel)}</select></label>
        <label class="field">Upgrade 1 <select data-k="upg0" data-i="${i}">${opts(upgOpts(row.id), row.upg[0])}</select></label>
        <label class="field">Upgrade 2 <select data-k="upg1" data-i="${i}">${opts(upgOpts(row.id), row.upg[1])}</select></label>
        <label class="field">Storage <select data-k="storage" data-i="${i}">${opts(storeOpts, row.storage)}</select></label>
        <label class="field">Selling <select data-k="shipping" data-i="${i}">${opts(shipOpts, row.shipping)}</select></label>
        <label class="field chk"><input type="checkbox" data-k="infusion" data-i="${i}" ${row.infusion ? 'checked' : ''}> Mithril Infusion</label>
        <label class="field chk"><input type="checkbox" data-k="freewill" data-i="${i}" ${row.freewill ? 'checked' : ''}> Free Will</label>
      </div>
      <div class="minion-stats">
        <span><span class="muted">Speed</span> +${U.num(sim.speed)}%</span>
        ${sim.mult !== 1 ? `<span title="Drop multiplier from fuel, a Soulflow Engine or Derpy's TURBO MINIONS!!!"><span class="muted">Drops</span> ×${U.num(sim.mult)}</span>` : ''}
        <span title="Seconds between actions; ${sim.aph === 1 ? 'every action harvests' : 'a harvest takes 2 actions'}"><span class="muted">Action</span> ${sim.tba.toFixed(1)}s</span>
        <span><span class="muted">${ironman() ? 'NPC value' : 'Coins'} / day${row.count > 1 ? ` (×${row.count})` : ''}</span> <b>${pricesState === 'ok' ? coins(val.net * row.count) : pricesState === 'loading' ? '…' : '?'}</b></span>
        ${val.fuelCost ? `<span title="Fuel that runs out, per minion per day"><span class="muted">Fuel</span> −${coins(val.fuelCost * row.count)}</span>` : ''}
        <span><span class="muted">XP / day</span> ${xpText(Object.fromEntries(Object.entries(sim.xp).map(([k, v]) => [k, v * row.count])))}</span>
        <span title="${U.num(sim.slots)} slots"><span class="muted">Fills up in</span> <b>${sim.ship.pct ? 'Never (hopper)' : days(sim.fillDays)}</b></span>
      </div>
      <div class="chips">${outputs(val)}</div>
      ${sim.notes.length ? `<p class="hint">${sim.notes.map(U.esc).join(' ')}</p>` : ''}
      ${showBest ? `<p class="hint">Better upgrades: <b>${best.upg.map(k => U.esc(C.UPG[k].name)).join(' + ')}</b> make ${coins(gain * row.count)} more a day.
        <button class="btn small" data-best="${i}" data-u="${best.upg.join(',')}">Use them</button></p>` : ''}
    </div>`;
  }).join('')}</div>`;

  let total = 0, fuel = 0; const xp = {}; const fills = [];
  for (const row of st.rows) {
    const r = run(row); if (!r) continue;
    total += r.val.net * row.count; fuel += r.val.fuelCost * row.count;
    for (const [k, v] of Object.entries(r.sim.xp)) xp[k] = (xp[k] || 0) + v * row.count;
    if (isFinite(r.sim.fillDays)) fills.push(r.sim.fillDays);
  }
  const placed = st.rows.reduce((n, r) => n + r.count, 0);
  $('#totals').innerHTML = `<div class="stats">
    <div class="stat"><div class="k">Minions placed</div><div class="v">${placed}</div></div>
    <div class="stat"><div class="k">${ironman() ? 'NPC value' : 'Profit'} a day</div><div class="v">${pricesState === 'ok' ? coins(total) : '…'}</div>
      ${fuel ? `<div class="hint" style="margin:4px 0 0">after ${coins(fuel)} of fuel</div>` : ''}</div>
    <div class="stat"><div class="k">Skill XP a day</div><div class="v" style="font-size:15px">${xpText(xp)}</div></div>
    <div class="stat"><div class="k">First one full in</div><div class="v">${fills.length ? days(Math.min(...fills)) : 'Never'}</div></div>
  </div>`;
}

/* ---------- upgrade cost ---------- */
// Wooden tools and the fishing rod in tier I recipes: NPCs sell them for next to nothing, so they aren't priced.
const FREE = /^(WOOD_(AXE|HOE|PICKAXE|SPADE|SWORD)|FISHING_ROD)$/;
// Coins to buy a Map of {id: qty} on the Bazaar, or null in Ironman / without prices.
// Things the Bazaar doesn't sell are priced from their raw materials (rawOf) if all of those are on the Bazaar,
// otherwise listed in `missing`.
function buyCost(sum) {
  if (pricesState !== 'ok' || ironman()) return null;
  let total = 0; const missing = [];
  for (const [id, n] of sum) {
    if (FREE.test(id)) continue;
    if (id === 'SKYBLOCK_COIN') { total += n; continue; }
    // Bazaar ids use ":" for block variants (INK_SACK:3) where NEU uses "-". A buy order fills at about the
    // insta-sell price, so that's the price; insta-buy is the fallback when nobody is selling.
    const bz = i => prices.bzSell[i.replace('-', ':')] || prices.bzBuy[i.replace('-', ':')];
    const parts = rawOf[id];
    const p = bz(id) || (parts && parts.every(([b]) => bz(b)) ? parts.reduce((a, [b, k]) => a + bz(b) * k, 0) : 0);
    if (p) total += p * n; else missing.push(id);
  }
  return { total, missing };
}
// What crafting tier t of minion m takes, or null when it has no normal recipe.
// Tier XII of most minions is a trade (Generator Upgrade Stone + items) that's stored apart in minion_calc.json's
// tier12; when NEU only lists the stone, the trade's full list is used instead.
function tierIngredients(m, t) {
  const tt = m.tiers.find(x => x.tier === t);
  if (tt && tt.in.length && !(t === 12 && tt.in.length === 1 && /^GENERATOR_UPGRADE_STONE/.test(tt.in[0][0]) && trades[m.id])) return tt.in;
  return t === 12 && trades[m.id] ? trades[m.id].in : null;
}
// Upgrade cards: everything needed to go from the current tier up to the target (times the row's count),
// its Bazaar cost and how many days it takes to pay for itself. craft1 = "craft tier I" (from ?plan=ID&tier=1).
function renderUpgrades() {
  if (!st.rows.length) { $('#upgrades').innerHTML = '<p class="empty-note">Add a minion to see what its upgrades cost.</p>'; return; }
  $('#upgrades').innerHTML = `<div class="cards">${st.rows.map((row, i) => {
    const m = byId.get(row.id);
    if (!m) return '';
    const max = m.tiers[m.tiers.length - 1].tier;
    const first = row.craft1 ? row.tier : row.tier + 1;
    const target = row.craft1 ? row.tier : Math.min(max, Math.max(row.tier + 1, row.target || row.tier + 1));
    if (!row.craft1 && row.tier >= max) return `<div class="card"><h3>${U.esc(m.name)} ${U.roman(row.tier)}</h3><div class="muted">Already max tier. 🎉</div></div>`;
    const sum = new Map(); const reqs = []; const uncraftable = [];
    for (let t = first; t <= target; t++) {
      const tt = m.tiers.find(x => x.tier === t);
      const ins = tierIngredients(m, t);
      if (!ins) { uncraftable.push(U.roman(t)); continue; }
      for (const [id, n] of ins) sum.set(id, (sum.get(id) || 0) + n);
      if (tt && tt.req) reqs.push(tt.req);
    }
    for (const [id, n] of sum) sum.set(id, n * row.count);
    const cost = buyCost(sum);
    let payback = '';
    if (cost && !row.craft1 && pricesState === 'ok') {
      const now = run(row), next = run({ ...row, tier: target });
      const gain = (next.val.net - now.val.net) * row.count;
      payback = gain > 0 ? `Makes ${coins(gain)} more a day, so it pays for itself in <b>${days(cost.total / gain)}</b>.`
        : next.sim.slots > now.sim.slots ? `Same speed, more storage (${U.num(now.sim.slots)} → ${U.num(next.sim.slots)} slots).` : 'No extra coins a day from this.';
    }
    const ironGain = ironman() && !row.craft1 ? (() => {
      const a = run(row).sim, b = run({ ...row, tier: target }).sim;
      const more = Math.round((b.harvests / a.harvests - 1) * 100);
      return more > 0 ? `${more}% more items and XP a day.` : `Same speed, more storage (${U.num(a.slots)} → ${U.num(b.slots)} slots).`;
    })() : '';
    return `<div class="card">
      <h3>${U.esc(m.name)}: ${row.craft1 ? `craft tier ${U.roman(row.tier)}` : `${U.roman(row.tier)} →
        <select data-k="target" data-i="${i}">${opts(m.tiers.filter(t => t.tier > row.tier).map(t => [t.tier, U.roman(t.tier)]), target)}</select>`}
        ${row.count > 1 ? `<span class="muted">× ${row.count} minions</span>` : ''}</h3>
      ${sum.size ? `<div>${[...sum].map(([id, n]) => id === 'SKYBLOCK_COIN' ? `${coins(n)} coins` : `${U.num(n)} ${ingName(id)}`).join(' · ')}</div>` : ''}
      ${cost ? `<p style="margin:6px 0 0">About <b>${coins(cost.total)}</b> coins on the Bazaar${cost.missing.length ? ` + ${cost.missing.map(ingName).join(', ')}` : ''}. ${payback}</p>` : ''}
      ${ironGain ? `<p style="margin:6px 0 0">${ironGain}</p>` : ''}
      ${reqs.length ? `<div class="chips" style="margin-top:6px">${[...new Set(reqs)].map(r => `<span class="chip req">🔒 ${U.esc(r)}</span>`).join('')}</div>` : ''}
      ${uncraftable.length ? `<p class="hint">Tier ${uncraftable.join(', ')} isn't crafted with a normal recipe, so it isn't included.</p>` : ''}
      <p class="hint"><a href="../ironman/?item=${encodeURIComponent(m.id + '_GENERATOR_' + target)}&qty=${row.count}">Break it down in the Craft Planner →</a>
        ${row.craft1 ? '' : `(enter your current ${U.roman(row.tier)} minions as "have" there)`}</p>
    </div>`;
  }).join('')}</div>`;
}

/* ---------- best minions ---------- */
// Best minions tab: every minion at the picked tier (or its max) with the picked fuel, upgrades (or the best two
// for it when Auto is on) and an XX-Large Storage, sorted by coins or XP a day.
function renderBest() {
  const R = st.rank;
  $('#rTier').value = R.tier; $('#rFuel').value = R.fuel; $('#rU0').value = R.upg[0]; $('#rU1').value = R.upg[1];
  $('#rAuto').checked = R.auto; $('#rSort').value = R.sort;
  $('#rU0').disabled = $('#rU1').disabled = R.auto;
  if (pricesState === 'loading' && R.sort === 'coins') { $('#bestList').innerHTML = '<p class="empty-note">Loading prices…</p>'; return; }
  const isl = island();
  const list = minions.filter(m => calc[m.id]).map(m => {
    const max = m.tiers[m.tiers.length - 1].tier;
    const tier = R.tier ? Math.min(R.tier, max) : max;
    const fuel = C.FUEL[R.fuel] && (!C.FUEL[R.fuel].only || C.FUEL[R.fuel].only.includes(m.id)) ? R.fuel : '';
    let row = { id: m.id, tier, fuel, upg: R.upg.slice(), storage: 'XXLARGE_ENCHANTED_CHEST', shipping: '', infusion: R.infusion, freewill: R.freewill };
    const xpOf = sim => R.sort === 'coins' ? 0 : R.sort === 'xp' ? Object.values(sim.xp).reduce((a, b) => a + b, 0) : sim.xp[R.sort] || 0;
    // Ranking by XP picks the upgrades that give the most XP (coins break ties).
    const score = R.sort === 'coins' ? null : (sim, val) => xpOf(sim) * 1e6 + val.net;
    if (R.auto && (pricesState === 'ok' || score)) row.upg = C.bestUpgrades(m.id, calc[m.id], row, isl, prices, how(), score).upg;
    const sim = C.simulate(m.id, calc[m.id], row, isl);
    const val = C.value(sim, prices, how());
    const xp = xpOf(sim);
    return { m, row, sim, val, xp };
  });
  list.sort((a, b) => R.sort === 'coins' ? b.val.net - a.val.net : b.xp - a.xp);
  const shown = R.sort === 'coins' || R.sort === 'xp' ? list : list.filter(x => x.xp > 0);
  $('#bestList').innerHTML = `<div class="un-scroll"><table class="table mini best-table"><thead><tr><th>#</th><th>Minion</th><th>${ironman() ? 'NPC value' : 'Coins'} / day</th><th>Makes (a day)</th><th>XP / day</th><th>Upgrades</th><th></th></tr></thead><tbody>
    ${shown.map((x, n) => `<tr>
      <td>${n + 1}</td>
      <td><b>${U.esc(x.m.name.replace(/ Minion$/, ''))}</b> ${U.roman(x.row.tier)}<div class="muted" style="font-size:12px">${x.sim.tba.toFixed(1)}s · full in ${days(x.sim.fillDays)}</div></td>
      <td><b>${pricesState === 'ok' ? coins(x.val.net) : '?'}</b>${x.val.fuelCost ? `<div class="muted" style="font-size:12px">after ${coins(x.val.fuelCost)} fuel</div>` : ''}</td>
      <td>${x.val.rows.slice(0, 3).map(r => `${amount(r.n)} ${ingName(r.id)}`).join('<br>')}${x.val.rows.length > 3 ? `<div class="muted" style="font-size:12px">+${x.val.rows.length - 3} more</div>` : ''}</td>
      <td style="font-size:13px">${xpText(x.sim.xp)}</td>
      <td style="font-size:13px">${x.row.upg.filter(Boolean).map(k => U.esc(C.UPG[k].name)).join(' + ') || '—'}</td>
      <td><button class="btn small" data-addbest="${x.m.id}" data-tier="${x.row.tier}" data-u="${x.row.upg.join(',')}" data-f="${x.row.fuel}">Add</button></td></tr>`).join('')}
    </tbody></table></div>
    <p class="hint">One minion each, with an XX-Large Storage and your island boosts above. ${R.auto ? `Upgrades are the two that make the most ${R.sort === 'coins' ? 'coins' : 'XP'} for each minion (one-per-island spreads left out).` : ''}
      ${pricesState === 'failed' ? 'Prices could not load, so coins show as ?.' : ''}</p>`;
}

// Redraw whatever is showing and save. Every change goes through here.
function render() {
  renderTop();
  if (st.tab === 'mine') { renderList(); renderUpgrades(); } else renderBest();
  save();
}

/* ---------- adding ---------- */
// A new My minions row. It copies the gear of the last row you added (most people use the same set-up on every
// minion), dropping upgrades or fuels this minion can't use.
function newRow(m, tier, extra = {}) {
  const prev = st.rows[st.rows.length - 1];
  const keep = k => C.UPG[k] && C.usable(C.UPG[k], m.id) ? k : '';
  return {
    id: m.id, tier, count: 1,
    fuel: prev && (!C.FUEL[prev.fuel] || !C.FUEL[prev.fuel].only) ? prev.fuel : '',
    storage: prev ? prev.storage : '', shipping: prev ? prev.shipping : '',
    upg: prev ? prev.upg.map(keep) : ['SUPER_COMPACTOR_3000', ''],
    infusion: prev ? !!prev.infusion : false, freewill: prev ? !!prev.freewill : false,
    ...extra,
  };
}

// The "add a minion" search box: up to 25 matches with tier count and action time range.
function search() {
  const q = $('#search').value.trim().toLowerCase();
  const box = $('#results');
  if (!q) { box.hidden = true; return; }
  const hits = minions.filter(m => m.name.toLowerCase().includes(q)).slice(0, 25);
  box.hidden = false;
  box.innerHTML = hits.length ? hits.map(m => `<button type="button" data-add="${U.esc(m.id)}">
      <span>${U.esc(m.name)}</span><span class="ing">${m.tiers.length} tiers · ${calc[m.id] ? calc[m.id].tba[0] : m.tiers[0].t}s → ${calc[m.id] ? calc[m.id].tba[calc[m.id].tba.length - 1] : m.tiers[m.tiers.length - 1].t}s</span></button>`).join('')
    : '<p class="empty-note">No minion matches that.</p>';
}

// All the event handlers (one listener per area, reading data-* attributes off the clicked element).
function bind() {
  $('#modeCoins').addEventListener('click', () => { st.mode = 'coins'; render(); });
  $('#modeIron').addEventListener('click', () => { st.mode = 'ironman'; render(); });
  $('#sell').addEventListener('change', e => { st.sell = e.target.value; render(); });
  $('#islandBox').addEventListener('change', e => {
    const t = e.target, i = st.island;
    if (t.id === 'beacon') i.beacon = +t.value;
    else if (t.id === 'bonus') i.other = Math.max(0, +t.value || 0);
    else if (t.id === 'mayorMode') i.mayor = t.value;
    else if (['scorched', 'postcard', 'crystal', 'afk'].includes(t.id)) i[t.id] = t.checked;
    render();
  });
  document.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    st.tab = b.dataset.tab; render();
  });
  $('#search').addEventListener('input', search);
  $('#results').addEventListener('click', e => {
    const b = e.target.closest('[data-add]'); if (!b) return;
    const m = byId.get(b.dataset.add);
    st.rows.push(newRow(m, m.tiers[0].tier));
    $('#search').value = ''; $('#results').hidden = true;
    render();
  });
  // Any dropdown/box on a minion card: data-k = which field, data-i = which row.
  const onChange = e => {
    const { k, i } = e.target.dataset;
    const r = st.rows[i];
    if (!r || !k) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'tier') { r.tier = +v; r.target = 0; delete r.craft1; }
    else if (k === 'count') r.count = Math.max(1, Math.min(31, parseInt(v, 10) || 1));
    else if (k === 'upg0') r.upg[0] = v;
    else if (k === 'upg1') r.upg[1] = v;
    else if (k === 'target') { r.target = +v; delete r.craft1; }
    else r[k] = v;
    render();
  };
  $('#list').addEventListener('change', onChange);
  $('#upgrades').addEventListener('change', onChange);
  $('#list').addEventListener('click', e => {
    const d = e.target.closest('[data-del]');
    if (d) { st.rows.splice(+d.dataset.del, 1); render(); return; }
    const b = e.target.closest('[data-best]');
    if (b) { st.rows[+b.dataset.best].upg = b.dataset.u.split(','); render(); }
  });
  $('#bestBox').addEventListener('change', e => {
    const R = st.rank, t = e.target;
    if (t.id === 'rTier') R.tier = +t.value;
    else if (t.id === 'rFuel') R.fuel = t.value;
    else if (t.id === 'rU0') R.upg[0] = t.value;
    else if (t.id === 'rU1') R.upg[1] = t.value;
    else if (t.id === 'rAuto') R.auto = t.checked;
    else if (t.id === 'rSort') R.sort = t.value;
    else if (t.id === 'rInf') R.infusion = t.checked;
    else if (t.id === 'rFree') R.freewill = t.checked;
    render();
  });
  $('#bestList').addEventListener('click', e => {
    const b = e.target.closest('[data-addbest]'); if (!b) return;
    const m = byId.get(b.dataset.addbest);
    st.rows.push(newRow(m, +b.dataset.tier, { upg: b.dataset.u.split(','), fuel: b.dataset.f, storage: 'XXLARGE_ENCHANTED_CHEST',
      infusion: !!st.rank.infusion, freewill: !!st.rank.freewill }));
    st.tab = 'mine'; render();
    if (U.toast) U.toast(`Added ${m.name}`);
  });
}

// The Best minions dropdowns (only general fuels and upgrades: the per-minion ones would rank unfairly).
function fillBestControls() {
  $('#rTier').innerHTML = opts([[0, 'Max']].concat([...Array(12)].map((_, i) => [i + 1, U.roman(i + 1)])), st.rank.tier);
  $('#rFuel').innerHTML = opts(C.FUELS.filter(f => !f.only).map(f => [f.id, f.id ? `${f.name} (${f.mult ? 'x' + f.mult : '+' + f.speed + '%'})` : 'None']), st.rank.fuel);
  const u = C.UPGRADES.filter(x => !x.only).map(x => [x.id, x.name]);
  $('#rU0').innerHTML = opts(u, st.rank.upg[0]); $('#rU1').innerHTML = opts(u, st.rank.upg[1]);
  $('#rSort').innerHTML = opts([['coins', 'Most coins'], ['xp', 'Most skill XP']].concat(SKILLS.map(s => [s, `Most ${s} XP`])), st.rank.sort);
  $('#rInf').checked = !!st.rank.infusion; $('#rFree').checked = !!st.rank.freewill;
}

/** ?plan=ID&tier=N (from the Unique Minions page): add the minion and show what that tier costs. */
function planFromUrl() {
  const q = new URLSearchParams(location.search);
  const m = byId.get(q.get('plan') || '');
  if (!m) return false;
  const tier = Math.max(1, Math.min(m.tiers[m.tiers.length - 1].tier, +q.get('tier') || 1));
  history.replaceState(null, '', location.pathname);
  let row = st.rows.find(r => r.id === m.id);
  if (!row) { row = newRow(m, 1); st.rows.push(row); }
  if (tier === 1) { row.tier = 1; row.craft1 = true; row.target = 0; }
  else { row.tier = tier - 1; row.target = tier; delete row.craft1; }
  st.tab = 'mine';
  return true;
}

// Bazaar + NPC prices. Either one failing still leaves the other usable; only both failing shows "?".
async function loadPrices() {
  const bz = U.hypixel('/v2/skyblock/bazaar').then(j => {
    for (const [id, p] of Object.entries(j.products || {})) {
      const q = p.quick_status; if (!q) continue;
      if (q.sellPrice) prices.bzSell[id] = q.sellPrice;
      if (q.buyPrice) { prices.bzOffer[id] = q.buyPrice; prices.bzBuy[id] = q.buyPrice; }
    }
  });
  const npc = U.hypixel('/v2/resources/skyblock/items').then(j => {
    for (const i of j.items || []) if (i.npc_sell_price) prices.npc[i.id] = i.npc_sell_price;
  });
  const r = await Promise.allSettled([bz, npc]);
  pricesState = r.every(x => x.status === 'rejected') ? 'failed' : 'ok';
  if (r.some(x => x.status === 'rejected')) console.warn('price load', r);
  render();
}

/** Logged in on an Ironman profile and never picked a mode: start in Ironman. */
async function guessMode() {
  if (st.mode || !U.login || !U.login()) return;
  try {
    const d = await U.myProfile();
    if (d && d.profile && d.profile.game_mode === 'ironman' && !st.mode) { st.mode = 'ironman'; render(); }
  } catch { /* not logged in / offline */ }
}

// Start: load both data files, drop saved rows for minions that no longer exist, draw, then fetch prices and the mayor.
Promise.all([fetch('../data/minions.json').then(r => r.json()), fetch('../data/minion_calc.json').then(r => r.json())]).then(([d, c]) => {
  minions = d.minions; names = d.names; calc = c.minions; trades = c.tier12 || {}; rawOf = c.raw || {}; itemNames = c.names || {};
  byId = new Map(minions.map(m => [m.id, m]));
  st.rows = st.rows.filter(r => byId.has(r.id));
  const planned = planFromUrl();
  fillBestControls();
  bind(); render();
  if (planned) $('#upgrades').scrollIntoView({ behavior: 'smooth', block: 'start' });
  loadPrices();
  Mayor.load().then(i => { mayorInfo = i; mayorState = 'done'; render(); });
  guessMode();
}).catch(err => { console.error(err); $('#list').innerHTML = '<p class="empty-note">Couldn\'t load minion data.</p>'; });
