'use strict';
/* Slayer Planner: bosses and coins to any slayer level, the best tier for it, and RNG Meter odds.
   Data: ../data/slayers.json (scripts/extract_slayers.py, from the wiki). Maths: engine.js (SlayerEngine).
   Profile: member.slayer.slayer_bosses.<zombie|spider|wolf|enderman|blaze|vampire> =
     { xp, boss_kills_tier_0 .. boss_kills_tier_4 (tier 1 is _0), claimed_levels: { level_1: true, ... } }
   Mayor perks (shared/mayor.js): Aatrox's "Slayer XP Buff" (+25% Slayer XP), "SLASHED Pricing" (half price) and
   "Pathfinder" (+20 Magic Find, doubled on slayer bosses = +40). */

const KEY = 'ace-hypixel.slayers.v1';
const $ = s => document.querySelector(s);
const E = SlayerEngine;
const PERKS = ['Slayer XP Buff', 'SLASHED Pricing', 'Pathfinder'];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

// st.xp: typed XP per boss (used when not logged in). st.mins: your minutes per kill, per boss and tier.
// st.buffs: the switches; 'auto' means "follow the mayor / profile".
let st = Object.assign({ boss: 'zombie', xp: {}, mins: {}, goal: {}, drop: {}, stored: {}, dropTier: {},
  buffs: { xpPerk: 'auto', pricePerk: 'auto', pathfinder: 'auto', veteran: 'auto', extraXp: 0, mf: 0 } }, U.readLS(KEY, {}));
st.buffs = Object.assign({ xpPerk: 'auto', pricePerk: 'auto', pathfinder: 'auto', veteran: 'auto', extraXp: 0, mf: 0 }, st.buffs);
const save = () => U.writeLS(KEY, st);

let D = null;            // slayers.json
let prof = null;         // { zombie: { xp, kills: [t1..t5] }, ... } from the profile
let mayor = null, mayorState = 'loading';

/* ---------- state helpers ---------- */
const boss = () => D.bosses.find(b => b.id === st.boss) || D.bosses[0];
const xpOf = b => prof && prof[b.id] ? prof[b.id].xp : (+st.xp[b.id] || 0);
const killsOf = b => (prof && prof[b.id] ? prof[b.id].kills : []);
/** Tiers this person has beaten at least once (all tiers when not logged in: assume the best case). */
const doneTiers = b => prof && prof[b.id] ? b.tiers.filter(t => (killsOf(b)[t.tier - 1] || 0) > 0).map(t => t.tier) : b.tiers.map(t => t.tier);
const money = (b, n) => b.currency === 'motes' ? `${U.num(Math.round(n))} motes` : coins(n);
function coins(n) {
  if (!isFinite(n)) return '–';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'b';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'm';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
  return U.num(Math.round(n));
}
const hrs = m => !isFinite(m) || m <= 0 ? '–' : m < 60 ? `${Math.round(m)} min` : `${(m / 60).toFixed(m < 600 ? 1 : 0)} h`;

/* ---------- buffs ---------- */
/** One switch: 'on' / 'off' as chosen, or 'auto' = whatever `autoOn` says. */
const on = (key, autoOn) => st.buffs[key] === 'on' || (st.buffs[key] === 'auto' && autoOn);
const mayorHas = p => !!(mayor && mayor.has(p));
/** Veteran (Cheaper Slayer Quests, -4%): level 7 on Zombie, Spider AND Wolf. */
function veteranAuto() {
  const lv = id => { const b = D.bosses.find(x => x.id === id); return b ? E.level(b, xpOf(b)).level : 0; };
  return ['zombie', 'spider', 'wolf'].every(id => lv(id) >= D.veteran.discount_level);
}
function buffs(b) {
  const xpPerk = on('xpPerk', mayorHas('Slayer XP Buff'));
  const price = on('pricePerk', mayorHas('SLASHED Pricing'));
  const path = on('pathfinder', mayorHas('Pathfinder'));
  const vet = b.currency === 'coins' && on('veteran', veteranAuto());
  return {
    xpMult: (xpPerk ? 1.25 : 1) * (1 + (+st.buffs.extraXp || 0) / 100),
    // Motes (Vampire) aren't coins: Aatrox's half price and the Veteran discount are for coin quests
    costMult: b.currency === 'coins' ? (price ? 0.5 : 1) * (vet ? 1 - D.veteran.discount : 1) : 1,
    mf: (+st.buffs.mf || 0) + (path ? 40 : 0),
    flags: { xpPerk, price, path, vet },
  };
}

function buffsHTML(b) {
  const sw = (key, label, autoOn, tip) => {
    const v = st.buffs[key];
    const now = on(key, autoOn);
    return `<label class="sl-sw ${now ? 'on' : ''}" title="${U.esc(tip)}">${label}
      <select data-buff="${key}"><option value="auto" ${v === 'auto' ? 'selected' : ''}>Auto (${autoOn ? 'on' : 'off'})</option>
      <option value="on" ${v === 'on' ? 'selected' : ''}>On</option><option value="off" ${v === 'off' ? 'selected' : ''}>Off</option></select></label>`;
  };
  return sw('xpPerk', 'Slayer XP Buff +25%', mayorHas('Slayer XP Buff'), 'Aatrox perk: earn 25% more Slayer XP. Auto = on while Aatrox (or a minister) has it.')
    + sw('pricePerk', 'SLASHED Pricing ½', mayorHas('SLASHED Pricing'), 'Aatrox perk: starting slayer quests is half price.')
    + sw('pathfinder', 'Pathfinder +40 MF', mayorHas('Pathfinder'), 'Aatrox perk: +20 Magic Find, doubled on slayer bosses.')
    + (b.currency === 'coins' ? sw('veteran', 'Veteran −4%', veteranAuto(), 'Cheaper Slayer Quests: level 7 on Zombie, Spider and Wolf. Auto = from your levels.') : '')
    + `<label class="field">Other Slayer XP %<input type="number" data-num="extraXp" value="${+st.buffs.extraXp || 0}" min="0" step="5" title="Anything else that adds Slayer XP, like the Century Celebration"></label>`
    + `<label class="field">Magic Find<input type="number" data-num="mf" value="${+st.buffs.mf || 0}" min="0" step="10" title="Your Magic Find on the boss (Pathfinder is added on top when it's on)"></label>`;
}

/* ---------- cards ---------- */
function cards() {
  const total = D.bosses.reduce((s, b) => s + xpOf(b), 0);
  $('#total').textContent = U.num(total);
  $('#totalInfo').textContent = prof ? 'from your profile' : 'type your XP below, or log in';
  $('#cards').innerHTML = D.bosses.map(b => {
    const xp = xpOf(b), L = E.level(b, xp), kills = killsOf(b).reduce((s, n) => s + (n || 0), 0);
    const pct = L.next == null ? 100 : Math.min(100, L.into / L.need * 100);
    return `<button type="button" class="sl-card ${b.id === st.boss ? 'on' : ''}" data-boss="${b.id}">
      <div class="sl-card-top">${icon(b.token)}<div><b>${U.esc(b.type)}</b><div class="hint">${U.esc(b.name)}</div></div><span class="sl-lv">${L.level}</span></div>
      <div class="bar ${L.next == null ? 'full' : ''}"><span style="width:${pct.toFixed(1)}%"></span></div>
      <div class="hint">${L.next == null ? `Max · ${U.num(xp)} XP` : `${U.num(xp)} / ${U.num(L.next)} XP`}${prof ? ` · ${U.num(kills)} kills` : ''}</div>
    </button>`;
  }).join('');
}
function icon(id) {
  if (!id) return '<span class="sl-ic letter">?</span>';
  return `<img class="sl-ic" src="../icons/${id}.png" alt="" width="32" height="32" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'sl-ic letter',textContent:'•'}))">`;
}

/* ---------- level up ---------- */
function levelTable(b, bf) {
  const xp = xpOf(b), L = E.level(b, xp);
  const goalLv = Math.min(b.levels.length, Math.max(L.level + 1, +st.goal[b.id] || L.level + 1));
  const goalXp = b.levels[goalLv - 1];
  if (xp >= b.levels[b.levels.length - 1]) return `<p class="empty-note">${U.esc(b.type)} Slayer is maxed. Use the RNG Meter below for drops.</p>`;
  const mins = st.mins[b.id] || {};
  const rows = b.tiers.map(t => {
    const r = E.bossesTo(b, xp, goalXp, t.tier, bf);
    const m = +mins[t.tier] || 0;
    return { t, r, m, time: m ? r.bosses * m : NaN, per: r.costEach / r.xpEach };
  });
  // T5 etc. need the tier before it beaten; mark tiers you can't start yet (logged in only)
  const done = doneTiers(b);
  const canStart = t => !prof || t.tier === 1 || done.includes(t.tier - 1) || done.includes(t.tier);
  const ok = rows.filter(x => canStart(x.t));
  const cheapest = ok.reduce((a, x) => (!a || x.r.cost < a.r.cost ? x : a), null);
  const quickest = ok.filter(x => x.m).reduce((a, x) => (!a || x.time < a.time ? x : a), null);
  return `<p class="hint">To <b>${U.esc(b.type)} ${goalLv}</b> (${U.num(goalXp)} XP): <b>${U.num(goalXp - xp)}</b> XP to go${bf.xpMult !== 1 ? `, with ${Math.round((bf.xpMult - 1) * 100)}% extra Slayer XP` : ''}${bf.costMult !== 1 ? `, quests at ${Math.round(bf.costMult * 100)}% price` : ''}. Type how long a kill takes you (including the spawn) to see the time.</p>
  <div class="table-wrap"><table class="table sl-table"><thead><tr>
    <th>Tier</th><th class="num">XP each</th><th class="num">Bosses</th><th class="num">Cost each</th><th class="num">Total cost</th><th class="num">Per 1 XP</th><th class="num">Minutes a kill</th><th class="num">Time</th>
  </tr></thead><tbody>${rows.map(x => {
    const tags = [x === cheapest ? '<span class="chip ok">Cheapest</span>' : '', x === quickest ? '<span class="chip">Quickest</span>' : '',
      !canStart(x.t) ? `<span class="chip">Beat ${ROMAN[x.t.tier - 1]} first</span>` : ''].join('');
    return `<tr class="${canStart(x.t) ? '' : 'sl-locked'}">
      <td class="nowrap"><b>Tier ${ROMAN[x.t.tier]}</b> ${tags}</td>
      <td class="num">${U.num(x.r.xpEach)}</td>
      <td class="num"><b>${U.num(x.r.bosses)}</b></td>
      <td class="num">${money(b, x.r.costEach)}</td>
      <td class="num"><b>${money(b, x.r.cost)}</b></td>
      <td class="num">${b.currency === 'coins' ? coins(x.per) : U.num(+x.per.toFixed(1))}</td>
      <td class="num"><input type="number" class="small" data-mins="${x.t.tier}" value="${x.m || ''}" min="0" step="0.5" placeholder="–"></td>
      <td class="num">${hrs(x.time)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

/* ---------- RNG meter ---------- */
/** Meter items that at least one Tier III+ tier can drop (the meter only fills from T3 up). */
const meterItems = b => b.meter.filter(m => Object.keys(m.chances).some(t => +t >= 3));

function meterHTML(b, bf) {
  const items = meterItems(b);
  const item = items.find(m => m.name === st.drop[b.id]) || items[items.length - 1];
  if (!item) return '<p class="empty-note">No RNG Meter drops for this boss.</p>';
  const lv = E.level(b, xpOf(b)).level;
  const need = E.meterNeed(b, item, doneTiers(b));
  const stored = Math.max(0, +st.stored[b.id] || 0);
  const mins = st.mins[b.id] || {};
  const tiers = b.tiers.filter(t => t.tier >= 3 && item.chances[String(t.tier)] != null);
  const locked = item.level > lv;
  return `<p class="hint"><b>${U.esc(item.name)}</b> needs <b>${U.num(need)}</b> meter XP to be guaranteed${item.fixed ? ' (dyes have a fixed amount)' : ''}${item.level ? ` and ${U.esc(b.type)} Slayer ${item.level} to drop at all` : ''}.
    ${locked ? `<b class="bad">You're level ${lv}, so it can't drop for you yet.</b>` : ''}
    ${prof && !item.fixed ? 'Based on the tiers you have beaten (the meter uses the best chance among them).' : ''}</p>
  ${need ? `<div class="bar"><span style="width:${Math.min(100, stored / need * 100).toFixed(1)}%"></span></div>` : ''}
  <div class="table-wrap"><table class="table"><thead><tr><th>Farming</th><th class="num">Chance a kill</th><th class="num">Bosses to fill</th><th class="num">Average bosses (meter on it)</th><th class="num">Without the meter</th><th class="num">Average cost</th><th class="num">Average time</th></tr></thead><tbody>
  ${tiers.map(t => {
    const p = E.chanceAt(item, t.tier, bf.mf);
    const gain = E.xpEach(b, t.tier, bf);
    const fill = Math.max(0, Math.ceil((need - stored) / gain));
    const avg = E.expectedKills(p, need, gain, stored);
    const each = Math.round(t.cost * bf.costMult);
    const m = +mins[t.tier] || 0;
    return `<tr><td><b>Tier ${ROMAN[t.tier]}</b> <span class="muted">+${U.num(gain)} meter XP</span></td>
      <td class="num">${pct(p)}</td><td class="num">${U.num(fill)}</td><td class="num"><b>${U.num(Math.round(avg))}</b></td>
      <td class="num">${U.num(Math.round(100 / p))}</td><td class="num">${money(b, avg * each)}</td><td class="num">${hrs(m * avg)}</td></tr>`;
  }).join('')}</tbody></table></div>
  <p class="hint">With the meter set, each kill's chance is the base chance × (1 + Magic Find/100) × up to 3 as the meter fills; a full meter drops it on the next boss. The average counts the lucky early drops too. Magic Find counted: ${U.num(bf.mf)}.</p>`;
}
function pct(p) {
  if (p == null) return '–';
  return p >= 1 ? `${+p.toFixed(2)}%` : `1 in ${U.num(Math.round(100 / p))}`;
}

/* ---------- every drop ---------- */
function dropsHTML(b, bf) {
  const tier = +st.dropTier[b.id] || b.tiers[b.tiers.length - 1].tier;
  const t = b.tiers.find(x => x.tier === tier);
  if (!t || !t.drops) return '';
  const lv = E.level(b, xpOf(b)).level;
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Drop</th><th class="num">Amount</th><th class="num">Chance</th><th class="num">With your Magic Find</th><th class="num">Needs level</th></tr></thead><tbody>
  ${t.drops.map(d => `<tr class="${d.level > lv ? 'sl-locked' : ''}">
    <td><div class="sl-drop">${icon(d.id)}${d.id ? `<a href="../codex/#${d.id}">${U.esc(d.name)}</a>` : U.esc(d.name)}</div></td>
    <td class="num">${U.esc(d.count)}</td><td class="num">${pct(d.chance)}</td>
    <td class="num">${d.chance >= 100 ? '–' : pct(d.chance * (1 + bf.mf / 100))}</td>
    <td class="num">${d.level || '–'}</td></tr>`).join('')}
  </tbody></table></div>`;
}

/* ---------- render ---------- */
function render() {
  const b = boss(), bf = buffs(b);
  cards();
  $('#bossName').innerHTML = `${icon(b.token)} ${U.esc(b.name)} <span class="muted">· ${U.esc(b.type)} Slayer</span>`;
  $('#buffs').innerHTML = buffsHTML(b);
  $('#mayorLine').innerHTML = mayorState === 'loading' ? 'Checking who the mayor is…' : Mayor.line(mayor, PERKS);
  const xpIn = $('#xp');
  xpIn.value = xpOf(b);
  xpIn.disabled = !!(prof && prof[b.id]);
  xpIn.title = xpIn.disabled ? 'From your profile' : 'Type your Slayer XP (or log in)';
  const L = E.level(b, xpOf(b));
  const g = $('#goal');
  g.innerHTML = b.levels.map((x, i) => i + 1 > L.level ? `<option value="${i + 1}">Level ${i + 1} (${U.num(x)} XP)</option>` : '').join('') || '<option>Max</option>';
  g.value = String(Math.max(L.level + 1, +st.goal[b.id] || L.level + 1));
  $('#levelTable').innerHTML = levelTable(b, bf);
  const items = meterItems(b);
  const dsel = $('#drop');
  dsel.innerHTML = items.map(m => `<option ${m.name === st.drop[b.id] ? 'selected' : ''}>${U.esc(m.name)}</option>`).join('');
  if (!items.some(m => m.name === st.drop[b.id]) && items.length) dsel.value = items[items.length - 1].name;
  $('#stored').value = +st.stored[b.id] || 0;
  $('#meter').innerHTML = meterHTML(b, bf);
  const ts = $('#dropTier');
  ts.innerHTML = b.tiers.map(t => `<option value="${t.tier}">Tier ${ROMAN[t.tier]}</option>`).join('');
  ts.value = String(+st.dropTier[b.id] || b.tiers[b.tiers.length - 1].tier);
  $('#drops').innerHTML = dropsHTML(b, bf);
}

function bind() {
  document.addEventListener('click', e => {
    const c = e.target.closest('[data-boss]');
    if (c) { st.boss = c.dataset.boss; save(); history.replaceState(null, '', '#' + st.boss); render(); }
  });
  document.addEventListener('change', e => {
    const t = e.target, b = boss();
    if (t.dataset.buff) st.buffs[t.dataset.buff] = t.value;
    else if (t.dataset.num) st.buffs[t.dataset.num] = Math.max(0, +t.value || 0);
    else if (t.dataset.mins) { st.mins[b.id] = st.mins[b.id] || {}; st.mins[b.id][t.dataset.mins] = Math.max(0, +t.value || 0); }
    else if (t.id === 'xp') st.xp[b.id] = Math.max(0, +t.value || 0);
    else if (t.id === 'goal') st.goal[b.id] = +t.value;
    else if (t.id === 'drop') st.drop[b.id] = t.value;
    else if (t.id === 'stored') st.stored[b.id] = Math.max(0, +t.value || 0);
    else if (t.id === 'dropTier') st.dropTier[b.id] = +t.value;
    else return;
    save(); render();
  });
  const fromHash = () => { const h = (location.hash || '').slice(1); if (D.bosses.some(b => b.id === h) && h !== st.boss) { st.boss = h; save(); render(); } };
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

function apply(d) {
  const sb = ((d.member.slayer || {}).slayer_bosses) || {};
  prof = {};
  for (const b of D.bosses) {
    const s = sb[b.id] || {};
    prof[b.id] = { xp: +s.xp || 0, kills: [0, 1, 2, 3, 4].map(i => +s['boss_kills_tier_' + i] || 0) };
  }
  render();
  return D.bosses.map(b => `${b.type} ${E.level(b, prof[b.id].xp).level}`).join(' · ');
}

fetch('../data/slayers.json').then(r => r.json()).then(d => {
  D = d;
  if (!D.bosses.some(b => b.id === st.boss)) st.boss = D.bosses[0].id;
  bind(); render();
  Mayor.load().then(i => { mayor = i; mayorState = 'done'; render(); });
  U.profileBar($('#profileBar'), { what: 'your slayers', apply });
}).catch(err => { $('#levelTable').innerHTML = '<p class="empty-note">Could not load the slayer data. Try refreshing.</p>'; console.error(err); });
