'use strict';
/* Talisman Tracker / Magical Power optimizer. The maths lives in engine.js (MPEngine). */

const E = window.MPEngine;
const KEY = 'ace-hypixel.talismans.v1';
const $ = s => document.querySelector(s);
const TCOL = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6', MYTHIC: 'd', DIVINE: 'b', SPECIAL: 'c', VERY_SPECIAL: 'c', SUPREME: '4' };
const HOW = { craft: ['Craft', 'raw'], forge: ['Forge', 'forge'], trade: ['Trade', 'npc'], npc: ['NPC shop', 'npc'], kat: ['Kat', 'kat'] };
const STATS = { str: ['Strength', '❁'], cd: ['Crit Damage', '☠'], cc: ['Crit Chance', '☣'], hp: ['Health', '❤'], def: ['Defense', '❈'],
  int: ['Intelligence', '✎'], spd: ['Speed', '✦'], as: ['Attack Speed', '⚔'], td: ['True Defense', '❂'], fer: ['Ferocity', '⫽'],
  ad: ['Ability Damage', '๑'], cw: ['Combat Wisdom', '☯'], mf: ['Magic Find', '✯'] };
// What each "focus" values. Flat numbers, so a power is judged on what it gives at your MP.
const FOCUS = {
  melee: { name: 'Melee damage', w: { str: 1, cd: 1, cc: 0.5, as: 0.5, fer: 2 } },
  str: { name: 'Strength', w: { str: 1 } },
  cd: { name: 'Crit Damage', w: { cd: 1 } },
  mage: { name: 'Mage (Intelligence)', w: { int: 1, ad: 15 } },
  tank: { name: 'Tank (Health + Defense)', w: { hp: 1, def: 1.5, td: 2 } },
  speed: { name: 'Speed', w: { spd: 1 } },
};

let st = U.readLS(KEY, null) || {};
st = Object.assign({ tab: 'missing', manual: {}, mode: '', focus: 'melee', slots: '', f: { tier: '', how: '', sort: 'gain', next: true, rift: false } }, st);
const save = () => U.writeLS(KEY, st);

let all = [], byId = new Map(), sources = {}, powers = [];
let bag = null;   // id -> { tier, recomb, enriched } from the logged-in profile's Accessory Bag
let extra = { prism: false, highest: null, contacts: 0, gameMode: '', selected: null, unlocked: null, slots: null };

/* ---------- helpers ---------- */
const tierName = t => U.pretty(t);
const nameHTML = (a, tier = a.tier) => U.named(TCOL[tier] || 'f', a.name);
const mode = () => st.mode || (extra.gameMode === 'ironman' ? 'ironman' : 'coins');
const iron = () => mode() === 'ironman';
function icon(a) {
  return `<span class="sh-icon small"><img src="../icons/${encodeURIComponent(a.id)}.png" alt="" loading="lazy"
    onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'vt-letter',textContent:'${U.esc(a.name.charAt(0))}'}))"></span>`;
}
function coins(n) {
  if (!isFinite(n)) return '';
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return U.num(Math.round(n));
}
function parseCoins(s) {
  const m = String(s || '').trim().toLowerCase().replace(/,/g, '').match(/^([\d.]+)\s*([kmb]?)$/);
  if (!m) return 0;
  return parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1);
}
function itemName(id) {
  const n = recipesNames && recipesNames[id];
  if (n) return U.plain(String(Array.isArray(n) ? n[n.length - 1] : n));
  const a = byId.get(id);
  return a ? a.name : U.pretty(id.replace(/;.*/, ''));
}

/* ---------- prices + recipes ---------- */
let bazaar = null, lbin = null, recipes = null, recipesNames = null, coster = null;
function rebuildCoster() {
  coster = (bazaar || lbin) && recipes ? E.makeCoster({ mode: mode(), prices: { bazaar, lbin }, recipes, isAccessory: id => byId.has(id) }) : null;
}
const costOf = (id, own) => (coster ? coster(id, own) : null);
function recombCost() {
  if (!bazaar) return null;
  const b = E.bzBuy({ bazaar }, E.RECOMB), s = E.bzSell({ bazaar }, E.RECOMB) || b;
  if (iron()) return s ? { v: s, coins: 0, grind: s, cur: {}, need: {}, how: 'Dungeon chests' } : null;
  return b ? { v: b, coins: b, grind: 0, cur: {}, need: {}, how: 'Bazaar' } : null;
}
function loadPrices() {
  const a = U.hypixel('/v2/skyblock/bazaar').then(j => { bazaar = j.products || {}; }).catch(() => { bazaar = bazaar || {}; });
  const b = fetch('https://lb.tricked.pro/lowestbins').then(r => r.json()).then(j => { lbin = j; }).catch(() => { lbin = lbin || {}; });
  const c = recipes ? null : fetch('../data/recipes.json').then(r => r.json()).then(j => { recipes = j.items || {}; recipesNames = j.names || {}; }).catch(() => { recipes = {}; });
  return Promise.all([a, b, c]).then(() => { rebuildCoster(); render(); });
}

/** What you own: id -> { tier, recomb, enriched, manual } */
function owned() {
  const o = new Map();
  for (const id of Object.keys(st.manual)) { const a = byId.get(id); if (a) o.set(id, { tier: a.tier, manual: true }); }
  if (bag) for (const [id, v] of bag) o.set(id, v);
  return o;
}
function analyse() {
  return E.analyse(all, owned(), { contacts: extra.contacts, prism: extra.prism, rift: st.f.rift, cost: costOf, recombCost: recombCost() });
}

/* ---------- cost text ---------- */
function curText(c) {
  return Object.entries(c.cur || {}).map(([k, n]) => `${U.num(Math.ceil(n))} ${E.CURRENCY_NAMES[k] || U.pretty(k.replace(/^SKYBLOCK_/, ''))}`).join(' + ');
}
function needText(c) {
  return Object.entries(c.need || {}).map(([k, n]) => `${n > 1 ? U.num(Math.ceil(n)) + '× ' : ''}${U.esc(itemName(k))}`).join(', ');
}
/** The "Cheapest" / "What it takes" cell. */
function costCell(m) {
  const c = m.cost, a = m.a;
  if (!c) {
    const src = sources[a.id];
    if (src) return `<span class="hint">${U.esc(src)}</span>`;
    return `<span class="muted">${bazaar || lbin ? (iron() ? 'Drop or event' : '?') : '…'}</span>`;
  }
  const bits = [];
  if (iron()) {
    if (c.coins >= 1) bits.push(`${coins(c.coins)} coins`);
    if (c.grind >= 1) bits.push(`≈${coins(c.grind)} of materials`);
  } else if (c.v >= 1) bits.push(coins(c.v));
  const cur = curText(c); if (cur) bits.push(cur);
  const need = needText(c);
  return `${bits.join(' + ') || (need ? '' : 'Free')}<div class="hint">${U.esc(c.how || '')}${need ? `${c.how ? ' · ' : ''}needs ${need}` : ''}</div>`;
}

/* ---------- render ---------- */
function howChips(a) {
  const c = (a.how || []).map(h => `<span class="chip ${HOW[h] ? HOW[h][1] : ''}">${U.esc(HOW[h] ? HOW[h][0] : h)}</span>`);
  if (!c.length) c.push('<span class="chip">Drop or other</span>');
  return c.join('') + (a.req || []).map(r => `<span class="chip req">🔒 ${U.esc(r)}</span>`).join('');
}
function matches(a) {
  const q = ($('#q').value || '').trim().toLowerCase();
  if (q && !(a.name + ' ' + (a.req || []).join(' ')).toLowerCase().includes(q)) return false;
  if (st.f.tier && a.tier !== st.f.tier) return false;
  const h = st.f.how;
  if (h === 'other' && (a.how || []).length) return false;
  if (h === 'trade' && !(a.how || []).some(x => x === 'trade' || x === 'npc')) return false;
  if (h && h !== 'other' && h !== 'trade' && !(a.how || []).includes(h)) return false;
  return true;
}
const perOf = x => (x.per === null || x.per === undefined ? Infinity : x.per);
const sorters = {
  gain: (x, y) => y.gain - x.gain || x.a.name.localeCompare(y.a.name),
  name: (x, y) => x.a.name.localeCompare(y.a.name),
  cheap: (x, y) => perOf(x) - perOf(y) || y.gain - x.gain,
  tier: (x, y) => E.TIERS.indexOf(y.tier || y.a.tier) - E.TIERS.indexOf(x.tier || x.a.tier) || x.a.name.localeCompare(y.a.name),
};

function renderStats(r) {
  $('#mp').textContent = U.num(r.mp);
  const info = [];
  if (extra.highest) info.push(`Hypixel's saved best: ${U.num(extra.highest)}`);
  else if (!bag) info.push('From the ones you tick');
  $('#mpInfo').textContent = info.join(' · ');
  const slots = extra.slots ? `<div class="stat"><div class="k">Bag slots</div><div class="v">${r.slotsUsed} / ${extra.slots}</div><div class="hint">at least ${Math.max(0, extra.slots - r.slotsUsed)} free (Redstone + Jacobus; other slot sources aren't in the API)</div></div>` : '';
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Accessories counted</div><div class="v">${r.best.size}</div></div>
    <div class="stat"><div class="k">Missing</div><div class="v">${r.next.size}</div><div class="hint">upgrade lines and single accessories</div></div>
    <div class="stat"><div class="k">Still to get</div><div class="v">+${U.num(r.available)}</div><div class="hint">every accessory at its best tier</div></div>
    <div class="stat"><div class="k">From Recombobulators</div><div class="v">+${U.num(r.recombGain)}</div><div class="hint">${r.recombs.filter(x => x.isTop).length} maxed accessories not recombobulated</div></div>
    <div class="stat"><div class="k">Tuning Points</div><div class="v">${U.num(r.tuning)}</div><div class="hint">${bag ? `${r.enriched} enriched · ${r.enrichable} more could be (5k bits each)` : '1 per 10 MP'}</div></div>
    ${slots}`;
}

function renderMissing(r) {
  const rows = (st.f.next ? [...r.next.values()] : r.missing).filter(m => matches(m.a)).sort(sorters[st.f.sort] || sorters.gain);
  $('#count').textContent = `${rows.length} accessor${rows.length === 1 ? 'y' : 'ies'}${iron() ? ' · Ironman: only things you can make, buy from NPCs or find yourself' : ''}`;
  if (!rows.length) { $('#list').innerHTML = '<p class="empty-note">Nothing missing with these filters. 🎉</p>'; return; }
  $('#list').innerHTML = `<div class="table-wrap"><table class="table acc-table">
    <thead><tr><th>Accessory</th><th class="num">MP</th><th class="num">${iron() ? 'What it takes' : 'Cheapest'}</th><th class="num">${iron() ? 'Value per MP' : 'Coins per MP'}</th><th>How to get it</th><th></th></tr></thead>
    <tbody>${rows.map(m => {
      const { a, gain, from, per } = m;
      return `<tr>
      <td><div class="item-cell">${icon(a)} ${nameHTML(a)} <span class="muted">${tierName(a.tier)}</span></div>
        ${from ? `<div class="hint">Upgrades your ${U.esc(from.name)}</div>` : ''}${a.id === E.ABICASE ? `<div class="hint">+1 MP per 2 Abiphone contacts${extra.contacts ? ` (you have ${extra.contacts})` : ''}</div>` : ''}</td>
      <td class="num"><b>+${gain}</b></td>
      <td class="num">${costCell(m)}</td>
      <td class="num nowrap">${per ? coins(per) : ''}</td>
      <td><div class="chips">${howChips(a)}</div>${m.cost && sources[a.id] ? `<div class="hint">${U.esc(sources[a.id])}</div>` : ''}</td>
      <td class="right nowrap">
        <a class="btn ghost small" href="../codex/#${encodeURIComponent(a.id)}" title="Recipes, where to get it and prices in the ACE Codex">Codex</a>
        ${(a.how || []).some(h => h === 'craft' || h === 'forge') ? `<a class="btn ghost small" href="../ironman/?item=${encodeURIComponent(a.id)}&qty=1" title="Plan every material in the Craft Planner">Plan</a>` : ''}
        ${a.wiki ? `<a class="btn ghost small" href="${U.esc(a.wiki)}" target="_blank" rel="noopener">Wiki ↗</a>` : ''}
        <button class="btn ghost small" data-have="${U.esc(a.id)}" title="Mark this as owned">I have it</button>
      </td></tr>`;
    }).join('')}</tbody></table></div>`;
}

function renderRecombs(r) {
  const rows = r.recombs.filter(x => matches(x.a)).sort((x, y) => (y.isTop - x.isTop) || y.gain - x.gain || x.a.name.localeCompare(y.a.name));
  const rc = recombCost();
  $('#count').textContent = `${rows.length} accessor${rows.length === 1 ? 'y' : 'ies'} you could recombobulate`
    + (rc ? ` · Recombobulator 3000: ${iron() ? `from Dungeon chests or boss collections (worth ≈${coins(rc.v)})` : coins(rc.v) + ' on the Bazaar'}` : '');
  if (!bag && !Object.keys(st.manual).length) { $('#list').innerHTML = '<p class="empty-note">Log in to see which of your accessories are not recombobulated yet.</p>'; return; }
  if (!rows.length) { $('#list').innerHTML = '<p class="empty-note">Every accessory that counts is already recombobulated. 🎉</p>'; return; }
  $('#list').innerHTML = `<div class="table-wrap"><table class="table acc-table">
    <thead><tr><th>Accessory</th><th class="num">MP</th><th class="num">${iron() ? 'Value per MP' : 'Coins per MP'}</th><th>Advice</th></tr></thead>
    <tbody>${rows.map(x => `<tr class="${x.isTop ? '' : 'done'}">
      <td><div class="item-cell">${icon(x.a)} ${nameHTML(x.a, x.tier)} <span class="muted">${tierName(x.tier)} → ${tierName(x.to)}</span></div></td>
      <td class="num"><b>+${x.gain}</b></td>
      <td class="num nowrap">${x.per ? coins(x.per) : ''}</td>
      <td class="hint">${x.isTop ? 'Maxed: safe to recombobulate' : 'Upgrade it first: a Recombobulator on a lower tier is wasted when you craft the next one'}</td></tr>`).join('')}</tbody></table></div>`;
}

function renderOwned(r) {
  const rows = [...r.own].map(([id, v]) => ({ a: byId.get(id), v, tier: v.tier })).filter(x => x.a && matches(x.a));
  const counts = new Set([...r.best.values()].map(b => b.a.id));
  rows.sort(sorters[st.f.sort === 'gain' || st.f.sort === 'cheap' ? 'tier' : st.f.sort]);
  $('#count').textContent = `${rows.length} owned`;
  if (!rows.length) {
    $('#list').innerHTML = `<p class="empty-note">${bag ? 'No accessories match.' : 'Log in to load your Accessory Bag, or use "I have it" on the Missing tab.'}</p>`;
    return;
  }
  const ctx = { contacts: extra.contacts };
  $('#list').innerHTML = `<div class="table-wrap"><table class="table acc-table">
    <thead><tr><th>Accessory</th><th class="num">MP</th><th>Notes</th><th></th></tr></thead>
    <tbody>${rows.map(({ a, v }) => {
      const counted = counts.has(a.id) || a.id === E.PRISM;
      const better = !counted && !a.skip && r.best.get(E.famKey(a));
      const notes = [];
      if (a.skip) notes.push('Doesn\'t count towards Magical Power');
      else if (better) notes.push(`Doesn't count: you have ${U.esc(better.a.name)}${(better.a.rank || 0) === (a.rank || 0) ? ', which counts as the same accessory' : ''}`);
      if (v.recomb) notes.push('Recombobulated');
      if (v.enriched) notes.push('Enriched');
      if (v.manual) notes.push('Ticked by you');
      return `<tr class="${counted ? '' : 'done'}">
        <td><div class="item-cell">${icon(a)} ${nameHTML(a, v.tier)} <span class="muted">${tierName(v.tier)}${v.recomb ? ' ★' : ''}</span></div></td>
        <td class="num">${counted ? E.mpOf(a.id, v.tier, ctx) : '–'}</td>
        <td class="hint">${notes.join(' · ')}</td>
        <td class="right">${v.manual ? `<button class="btn ghost small" data-unhave="${U.esc(a.id)}">Remove</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

/** Powers at your MP, best for the chosen focus first. */
function renderPowers(r) {
  const f = FOCUS[st.focus] || FOCUS.melee;
  const score = s => Object.entries(f.w).reduce((t, [k, w]) => t + (s[k] || 0) * w, 0);
  const unl = extra.unlocked ? new Set(extra.unlocked.map(x => String(x).toLowerCase())) : null;
  const rows = powers.map(p => {
    const s = E.powerStats(p, r.mp), s100 = E.powerStats(p, r.mp + 100);
    const have = !p.stone || (unl ? unl.has(p.id) : null);
    return { p, s, sc: score(s), gain100: score(s100) - score(s), have };
  }).sort((x, y) => y.sc - x.sc);
  const keys = Object.keys(STATS).filter(k => rows.some(x => Math.abs(x.s[k] || 0) >= 0.5));
  $('#count').innerHTML = `At <b>${U.num(r.mp)} MP</b> powers are ×${E.mult(r.mp).toFixed(2)} their base stats; +100 MP makes that ×${E.mult(r.mp + 100).toFixed(2)}. `
    + `Ranked for <select id="focus" class="inline">${Object.entries(FOCUS).map(([k, v]) => `<option value="${k}"${k === st.focus ? ' selected' : ''}>${v.name}</option>`).join('')}</select>`
    + (extra.selected ? ` · You use <b>${U.esc(U.pretty(String(extra.selected).toUpperCase()))}</b>` : '');
  $('#list').innerHTML = `<div class="table-wrap"><table class="table acc-table">
    <thead><tr><th>Power</th>${keys.map(k => `<th class="num" title="${STATS[k][0]}">${STATS[k][1]} ${STATS[k][0].replace('Crit ', 'C. ')}</th>`).join('')}<th>Unlock</th></tr></thead>
    <tbody>${rows.map((x, i) => {
      const sel = extra.selected && extra.selected.toLowerCase() === x.p.id;
      const lock = x.p.stone ? `${x.have === true ? '✓ ' : ''}9× ${U.esc(x.p.stone)}${x.p.combat ? ` · Combat ${x.p.combat}` : ''}` : (x.p.combat ? `Combat ${x.p.combat}` : 'Starter');
      return `<tr class="${x.have === false ? 'done' : ''}">
        <td><b>${i === 0 ? '★ ' : ''}${U.esc(x.p.name)}</b>${sel ? ' <span class="chip npc">yours</span>' : ''}${x.p.bonus && Object.keys(x.p.bonus).length ? `<div class="hint">Unique bonus: ${Object.entries(x.p.bonus).map(([k, v]) => `+${v} ${STATS[k] ? STATS[k][0] : k}`).join(', ')}</div>` : ''}</td>
        ${keys.map(k => `<td class="num">${x.s[k] ? Math.round(x.s[k]) : ''}</td>`).join('')}
        <td class="hint">${lock}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="hint">Stats include each power's unique bonus. Greyed out: power stones you haven't unlocked (from your profile). Tuning Points: ${U.num(r.tuning)} (1 per 10 MP${r.enriched ? `, +${r.enriched} from enrichments` : ''}).</p>`;
}

/** Spend a budget on the most Magical Power (engine.plan: step by step, upgrades and Recombobulators included). */
function renderBudget(r) {
  const el = $('#budget');
  if (!el) return;
  const out = el.querySelector('.bd-out');
  if (!coster) { out.innerHTML = '<span class="muted">Loading prices…</span>'; return; }
  const money = parseCoins(st.budget);
  const slots = st.slots === '' ? (extra.slots ? Math.max(0, extra.slots - r.slotsUsed) : null) : Math.max(0, parseInt(st.slots, 10) || 0);
  const opt = { budget: money || 1e15, slots, cost: costOf, recombCost: recombCost(), contacts: extra.contacts, rift: st.f.rift };
  const p = E.plan(all, r, opt);
  const what = iron() ? 'value' : 'coins';
  if (!money) {
    const cheap = p.picks.slice(0, 6);
    out.innerHTML = cheap.length ? `<span class="muted">Cheapest Magical Power ${iron() ? 'to make yourself' : 'right now'}:</span> ${cheap.map(m => `${nameHTML(m.a)}${m.kind === 'recomb' ? ' <span class="muted">(recomb)</span>' : ''} <span class="muted">${coins(m.per)}/MP</span>`).join(' · ')}` : '';
    return;
  }
  out.innerHTML = p.picks.length ? `<div><b>+${U.num(p.mp)} Magical Power</b> for <b>${coins(p.spent)}</b> ${what} (${coins(money - p.spent)} left), ${p.picks.length} step${p.picks.length === 1 ? '' : 's'}${slots != null ? `, using ${p.picks.filter(x => x.newSlot).length} of ${slots} free slots` : ''}:</div>
    <ol class="bd-list">${p.picks.map((m, i) => `${i === 25 ? '</ol><details><summary>Show the other ' + (p.picks.length - 25) + ' steps</summary><ol class="bd-list" start="26">' : ''}<li>${icon(m.a)} ${m.kind === 'recomb' ? 'Recombobulate ' : ''}<a href="../codex/#${encodeURIComponent(m.a.id)}">${nameHTML(m.a)}</a> <b>+${m.gain}</b>
      <span class="muted">${coins(m.cost.v)} · ${U.esc(m.cost.how || '')}${m.from ? ' · upgrades ' + U.esc(m.from.name) : ''}</span></li>`).join('')}</ol>${p.picks.length > 25 ? '</details>' : ''}` :
    '<span class="muted">Nothing priced fits in that budget.</span>';
}

function render() {
  const r = analyse();
  renderStats(r);
  renderBudget(r);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  $('#nextWrap').hidden = st.tab !== 'missing';
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode()));
  $('#modeHint').textContent = iron()
    ? 'Ironman: no Bazaar or Auction House. Costs are NPC coins plus what the materials you farm are worth.'
    : 'Coins: cheapest of Bazaar, lowest BIN, or crafting it from bought materials.';
  $('#budgetWhat').textContent = iron() ? 'value of' : '';
  $('.toolbar').style.display = st.tab === 'powers' ? 'none' : '';
  if (st.tab === 'owned') renderOwned(r);
  else if (st.tab === 'recombs') renderRecombs(r);
  else if (st.tab === 'powers') renderPowers(r);
  else renderMissing(r);
}

/* ---------- events ---------- */
function bind() {
  document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; save(); render(); } });
  document.querySelector('.modes').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    st.mode = b.dataset.mode === (extra.gameMode === 'ironman' ? 'ironman' : 'coins') ? '' : b.dataset.mode;
    save(); rebuildCoster(); render();
  });
  const F = { fTier: 'tier', fHow: 'how', sort: 'sort' };
  for (const [id, k] of Object.entries(F)) {
    $('#' + id).value = st.f[k] || '';
    $('#' + id).addEventListener('change', e => { st.f[k] = e.target.value; save(); render(); });
  }
  $('#nextOnly').checked = !!st.f.next;
  $('#nextOnly').addEventListener('change', e => { st.f.next = e.target.checked; save(); render(); });
  $('#showRift').checked = !!st.f.rift;
  $('#showRift').addEventListener('change', e => { st.f.rift = e.target.checked; save(); render(); });
  let bt;
  $('#budgetIn').value = st.budget || '';
  $('#budgetIn').addEventListener('input', e => { clearTimeout(bt); bt = setTimeout(() => { st.budget = e.target.value; save(); render(); }, 200); });
  $('#slotsIn').value = st.slots || '';
  $('#slotsIn').addEventListener('input', e => { clearTimeout(bt); bt = setTimeout(() => { st.slots = e.target.value.trim(); save(); render(); }, 200); });
  let qt;
  $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(render, 120); });
  $('#count').addEventListener('change', e => { if (e.target.id === 'focus') { st.focus = e.target.value; save(); render(); } });
  $('#list').addEventListener('click', e => {
    const h = e.target.closest('[data-have]'), u = e.target.closest('[data-unhave]');
    if (h) { st.manual[h.dataset.have] = 1; save(); render(); }
    if (u) { delete st.manual[u.dataset.unhave]; save(); render(); }
  });
}

/* ---------- from the logged-in profile ---------- */
const RARITY = /\b(VERY SPECIAL|UNCOMMON|COMMON|RARE|EPIC|LEGENDARY|MYTHIC|DIVINE|SPECIAL|SUPREME)\b/;
async function applyProfile(d) {
  const m = d.member;
  const acc = m.accessory_bag_storage || {};
  const abiphone = (m.nether_island_player_data && m.nether_island_player_data.abiphone) || {};
  const redstone = (m.collection && m.collection.REDSTONE) || 0;
  const gm = (d.profile && d.profile.game_mode) || '';
  const before = mode();
  extra = {
    prism: !!(m.rift && m.rift.access && m.rift.access.consumed_prism),
    highest: acc.highest_magical_power || null,
    contacts: Array.isArray(abiphone.active_contacts) ? abiphone.active_contacts.length : 0,
    gameMode: gm,
    selected: acc.selected_power || null,
    unlocked: Array.isArray(acc.unlocked_powers) ? acc.unlocked_powers : null,
    slots: m.collection ? E.bagSlots(redstone, acc.bag_upgrades_purchased) : null,
  };
  if (mode() !== before) rebuildCoster();
  const blob = m.inventory && m.inventory.bag_contents && m.inventory.bag_contents.talisman_bag;
  if (!blob || !blob.data) {
    bag = null; render();
    return 'Your Inventory API is off, so your Accessory Bag can\'t be read. Turn it on in SkyBlock Menu → Settings → API Settings';
  }
  bag = new Map();
  for (const it of await U.nbtItems(blob.data)) {
    const a = byId.get(it.id); if (!a) continue;
    // Rarity is the last lore line (this includes recombobulation)
    const last = U.plain(it.lore[it.lore.length - 1] || '');
    const mt = last.match(RARITY);
    const recomb = !!(it.ea && it.ea.rarity_upgrades);
    const enriched = !!(it.ea && it.ea.talisman_enrichment);
    let tier = mt ? mt[1].replace(' ', '_') : a.tier;
    if (!mt && recomb) tier = E.RECOMB_TO[a.tier] || a.tier;
    const cur = bag.get(it.id);
    if (!cur || E.TIERS.indexOf(tier) > E.TIERS.indexOf(cur.tier)) bag.set(it.id, { tier, recomb, enriched });
  }
  render();
  return `${bag.size} accessories in your Accessory Bag${gm === 'ironman' ? ' · Ironman profile' : ''}`;
}

/* ---------- start ---------- */
Promise.all([
  fetch('../data/accessories.json').then(r => r.json()),
  fetch('../data/accessory_sources.json').then(r => r.json()).catch(() => ({ src: {} })),
  fetch('../data/powers.json').then(r => r.json()).catch(() => ({ powers: [] })),
]).then(([d, s, p]) => {
  all = d.accessories;
  byId = new Map(all.map(a => [a.id, a]));
  sources = s.src || {};
  powers = p.powers || [];
  bind(); render();
  loadPrices();
  setInterval(() => { if (!document.hidden) loadPrices(); }, 5 * 60e3);
  U.profileBar($('#profileBar'), { what: 'your Accessory Bag', apply: applyProfile });
}).catch(err => { $('#list').innerHTML = '<p class="empty-note">Could not load the accessory list. Try refreshing.</p>'; console.error(err); });
