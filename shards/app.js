/* Attribute Shards (hypixel.aceclan.lol/shards/): three tabs.
 *  - Shards: every shard with its effect at your level, how to get it, level / goal tracking and what's still needed.
 *  - Fusion planner: the cheapest way to get N of a shard (hunting, fusing, buying on the Bazaar, or a mix), with
 *    your own swaps, the shards already in your Hunting Box, and "what can my box level right now".
 *  - Flips: Bazaar fusion flips, cheapest chains and coins per hour from hunting.
 * Data: data/shards.json (shards, hunt rates, levelling) + data/fusion.json (every fusion recipe), both from
 * scripts/extract_shards.py (SkyShards). The maths is in solver.js (window.ShardSolver, also run by
 * scripts/test_shard_solver.js); the mod's FusionHelper is a Java copy of it, so change both together.
 * Profile: attribute levels (member.attributes.stacks) and the Hunting Box (member.shards.owned) via U.profileBar.
 * The mod: "Push to game" / "Get from game" swap a path through Jerry (/mc/shardpath) with the same link code as the
 * Craft Planner; in game it's /jerry shards. Bazaar prices: U.hypixel (Jerry's key relay). */
'use strict';

const KEY = 'ace-hypixel.shards.v1';
const $ = s => document.querySelector(s);
const RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'];
const RCOL = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6' };
// The colour names SkyShards' effect text uses -> CSS.
const COLORS = {
  black: '#555', dark_blue: '#5555d0', dark_green: '#2fae2f', dark_aqua: '#2fb5b5', dark_red: '#d94040', dark_purple: '#b64ad0',
  gold: '#ffaa00', gray: '#aaaaaa', dark_gray: '#8a8a8a', blue: '#6f6fff', green: '#55ff55', aqua: '#55ffff', red: '#ff5555',
  light_purple: '#ff55ff', yellow: '#ffff55', white: '#ffffff',
};
const S = window.ShardSolver;
const BONUS_SHARDS = S.BONUS;   // shards whose own level changes hunt rates or fusion output (set at the top of the page)

// data = shards.json; M = the solver's model; fusion = its recipe columns, one entry per recipe (out = makes, a/b =
// inputs, q = how many it makes, rep = has a Reptile input);
// best = time-only solve (the Shards tab), bestPlan = a solve in the picked pay mode (the Fusion planner).
let data = null, byCode = new Map(), M = null, fusion = null, best = null, bestPlan = null;
// Swaps, shared by every plan (and with the mod): shard code -> 'h' (hunt it), 'x' (don't hunt, fuse it) or 'A,B' (use this recipe).
let recOf = [], pairIdx = new Map(), swapOpen = null;
// Saved settings: hf = Hunting Fortune, penalty = seconds one fusion takes you, cham = Chameleon can be hunted (0 = leave it out), track = your
// level and goal per shard, f = list filters, ovr = swaps, flip = Flips tab options.
let st = U.readLS(KEY, null) || {};
st = Object.assign({ hf: 0, penalty: 1, cham: 1, noBait: 0, kuudra: '', kMoney: '', kTime: '', track: {}, tab: 'list',
  fuse: { code: null, qty: 1, goal: 0 }, f: {}, ovr: {},
  // How plans are priced: 'time' (Ironman: hunt and fuse only), 'coins' (buy shards on the Bazaar) or 'mixed' (coins + your time)
  mode: 'time', cph: '', buy: 'instant', useBox: 1, keepMine: 1, ironman: null,
  flip: { buy: 'instant', sell: 'instant', tax: 1.25, minVol: 20, show: 'single' } }, st);
const save = () => U.writeLS(KEY, st);

/* ---------- helpers ---------- */
const lvlOf = code => (st.track[code] && st.track[code].lvl) || 0;
let owned = {}; // shard code -> how many are sitting in the Hunting Box (from the profile)
let bazaar = null, bazaarAt = 0, bazaarErr = '';
// Shard pictures are icons/SHARD_<NAME>.png; a missing one becomes the shard's first letter.
const iconURL = s => `../icons/${s.id}.png`;
function icon(s, cls = '') {
  return `<span class="sh-icon ${cls}"><img src="${iconURL(s)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'vt-letter',textContent:'${U.esc(s.name.charAt(0))}'}))"></span>`;
}
const nameHTML = s => U.named(RCOL[s.rarity], s.name);
const shardsFor = (rarity, from, to) => S.shardsFor(M, rarity, from, to);
/** Effect text; level ranges are shown at `lvl` (1–10) with the max value after it. */
function textHTML(segs, lvl) {
  return segs.map(p => {
    if (Array.isArray(p)) return `<span style="color:${COLORS[p[1]] || COLORS.gray}${p[2] ? ';font-weight:700' : ''}">${U.esc(p[0])}</span>`;
    // A {r: [level 1 value, level 10 value]} segment grows in a straight line over the 9 steps between them.
    const [a, b] = p.r, L = Math.max(1, lvl || 1);
    const v = a + (b - a) * (L - 1) / 9;
    const fmt = x => (Math.round(x * 100) / 100) + (p.u || '');
    return `<b style="color:${COLORS[p.c] || COLORS.gray}" title="Level 1: ${fmt(a)} · Level 10: ${fmt(b)}">+${fmt(v)}</b>${L < 10 ? `<span class="muted" style="font-size:11px"> (max ${fmt(b)})</span>` : ''}`;
  }).join('');
}
// Hours -> "2h 30m"; coins -> 1.5m / 12k (shards are cheap, so lower-case units like the Bazaar's).
const hrs = h => !isFinite(h) ? 'not possible' : h < 1 / 60 ? '< 1m' : U.dur(h * 3600);
const coins = c => !isFinite(c) ? 'no price' : c >= 1e9 ? (c / 1e9).toFixed(2) + 'b' : c >= 1e6 ? (c / 1e6).toFixed(2) + 'm' : c >= 1e4 ? Math.round(c / 1e3) + 'k' : U.num(Math.round(c));
/** Cost in the planner's unit (hours or coins). */
const fmtCost = (v, b = bestPlan) => b && b.unit === 'coins' ? coins(v) : hrs(v);
const isIron = () => !!st.ironman;
const planMode = () => isIron() ? 'time' : st.mode;

/* ---------- hunt rates and best fusion paths ---------- */
// What the solver needs to know about you: Hunting Fortune, bonus options and the bonus shards' levels.
const params = () => ({ hf: st.hf, cham: st.cham, noBait: st.noBait, kuudra: st.kuudra, kMoney: st.kMoney, kTime: st.kTime,
  lv: Object.fromEntries(BONUS_SHARDS.map(c => [c, lvlOf(c)])) });
const rateOf = s => S.rateOf(s, params());
/** Bazaar price per shard for buying: instant buy, or what a buy order costs. */
function buyPrices(mode = st.buy) {
  const out = {};
  // Hypixel's quick_status is named from the seller's side: buyPrice = what insta-buy costs, sellPrice = what a buy
  // order pays (the top order), so a buy order costs about sellPrice.
  if (!bazaar) return out;
  for (const s of data.shards) {
    const b = bazaar[s.id] && bazaar[s.id].quick_status; if (!b) continue;
    const v = mode === 'order' ? b.sellPrice : b.buyPrice;
    if (v > 0) out[s.code] = v;
  }
  return out;
}
/** Time solve for the shard list and totals; a second solve in the planner's own unit when it differs. */
function computeBest() {
  const p = params();
  best = S.solve(M, p, { mode: 'time', penalty: st.penalty, ovr: st.ovr });
  const mode = planMode();
  bestPlan = mode === 'time' ? best
    : S.solve(M, p, { mode, penalty: st.penalty, ovr: st.ovr, prices: buyPrices(), cph: S.money(st.cph) === Infinity ? 0 : S.money(st.cph) });
}
/** Shards the plan may take from the Hunting Box (minus the ones you're levelling yourself). */
function boxOpt() {
  if (!+st.useBox) return {};
  const keep = new Set();
  if (+st.keepMine) for (const [code, t] of Object.entries(st.track)) if (t.target > t.lvl) keep.add(code);
  return { box: owned, keep };
}

/* ---------- list ---------- */
// The one-line summary on the collapsed "your stats" box.
function renderStatsSummary() {
  const parts = [];
  if (+st.hf) parts.push(`${st.hf} Hunting Fortune`);
  const lv = BONUS_SHARDS.filter(c => lvlOf(c)).map(c => `${byCode.get(c).name} ${lvlOf(c)}`);
  if (lv.length) parts.push(lv.join(', '));
  $('#statsSummary').textContent = parts.length ? '· ' + parts.join(' · ') : '· none set';
}
// One shard card on the Shards tab. "Need" takes off what's already in your Hunting Box.
function cardHTML(s) {
  const t = st.track[s.code];
  const lvl = t ? t.lvl : 0, target = t ? t.target : 10;
  const box = owned[s.code] || 0;
  const need = Math.max(0, (t ? shardsFor(s.rarity, lvl, target) : shardsFor(s.rarity, 0, 10)) - box);
  const i = byCode.get(s.code).idx;
  const r = rateOf(s);
  const how = r > 0 ? `<span class="chip raw" title="Average with your Hunting Fortune">≈ ${U.num(r)}/h hunting</span>` : '<span class="chip forge">Fusion only</span>';
  const c = best.cost[i];
  const opts = (sel, from) => Array.from({ length: 11 - from }, (_, k) => k + from).map(v => `<option ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
  return `<article class="shard ${t ? 'tracked' : ''} ${t && lvl >= target ? 'done' : ''}">
    <div class="shard-head">
      ${icon(s)}
      <div class="grow">
        <div>${nameHTML(s)} <span class="muted code">${s.code}</span></div>
        <div class="muted ability">${U.esc(s.ability)}</div>
      </div>
      <a class="wiki" href="${U.esc(s.wiki)}" target="_blank" rel="noopener" title="Open on the wiki">wiki ↗</a>
    </div>
    <div class="shard-desc">${textHTML(s.desc, lvl)}</div>
    <div class="chips">${how}
      ${s.alignment ? `<span class="chip">${U.esc(s.alignment)}</span>` : ''}
      ${s.family.map(f => `<span class="chip">${U.esc(f)}</span>`).join('')}
      ${s.req ? `<span class="chip req">🔒 ${U.esc(s.req)}</span>` : ''}
    </div>
    ${s.hunt.length ? `<details class="shard-hunt"><summary>How to get it</summary>${s.hunt.map(l => `<div>${textHTML(l, 1)}</div>`).join('')}</details>` : ''}
    <div class="shard-track">
      <label>Level <select data-lvl="${s.code}">${opts(lvl, 0)}</select></label>
      <label>Goal <select data-target="${s.code}">${opts(target, 1)}</select></label>
      <span class="need">${need ? `<b>${need}</b> more · ${hrs(need * c)}` : '✓ done'}${box ? ` <span class="muted" title="Not fused yet">(${box} in your Hunting Box)</span>` : ''}</span>
      ${need && !(r > 0 && best.how[i] < 0) && isFinite(c) ? `<button class="btn ghost small" data-plan="${s.code}" data-qty="${need}" data-goal="${target}">Fusion plan</button>` : ''}
    </div>
  </article>`;
}
// The Shards tab list after the filters and search words.
function filtered() {
  const q = ($('#q').value || '').trim().toLowerCase();
  const words = q ? q.split(/\s+/) : [];
  const f = st.f;
  return data.shards.filter(s => {
    if (f.rarity && s.rarity !== f.rarity) return false;
    if (f.align && s.alignment !== f.align) return false;
    if (f.family && !s.family.includes(f.family)) return false;
    if (f.get === 'hunt' && !(s.rate > 0)) return false;
    if (f.get === 'fuse' && s.rate > 0) return false;
    if (f.tracked && !st.track[s.code]) return false;
    if (words.length) {
      const hay = s.hay || (s.hay = [s.name, s.code, s.ability, s.family.join(' '), s.alignment,
        s.desc.map(p => Array.isArray(p) ? p[0] : '').join('')].join(' ').toLowerCase());
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  });
}
// Draw the Shards tab list.
function renderList() {
  const list = filtered();
  $('#count').textContent = `${list.length} of ${data.shards.length} shards`;
  $('#shards').innerHTML = list.length ? list.map(cardHTML).join('') : '<p class="empty-note">No shards match those filters.</p>';
}
// Totals over every tracked shard: shards still needed and the time to hunt/fuse them.
function renderTotals() {
  let need = 0, time = 0, n = 0, impossible = 0;
  for (const [code, t] of Object.entries(st.track)) {
    const s = byCode.get(code); if (!s) continue;
    const k = Math.max(0, shardsFor(s.rarity, t.lvl, t.target) - (owned[code] || 0));
    if (!k) continue;
    n++; need += k;
    const c = best.cost[s.idx] * k;
    if (isFinite(c)) time += c; else impossible++;
  }
  $('#totNeed').textContent = U.num(need);
  $('#totInfo').textContent = n ? `${n} shard${n > 1 ? 's' : ''} below goal · ≈ ${hrs(time)}${impossible ? ` (+${impossible} with no known source)` : ''}` : 'Set a level on any shard to track it';
}
// Re-solve (settings or swaps may have changed) and redraw the open tab. Bazaar prices load only when needed.
function renderAll() {
  computeBest(); renderStatsSummary(); renderTotals();
  if (st.tab === 'list') renderList(); else if (st.tab === 'flip') renderFlips(); else renderFuse();
  if ((st.tab === 'flip' || planMode() !== 'time') && !isIron() && !bazaar) loadBazaar();
}

/* ---------- fusion planner ---------- */
/** The buttons on a tree row: break down / hunt instead / swap recipe, and undo when you've changed it. */
function swapButtons(s, leaf) {
  const i = s.idx, v = st.ovr[s.code];
  const b = [];
  if (leaf && recOf[i].length) b.push(`<button class="btn ghost small" data-ovr="${s.code}" data-v="x" title="Don't hunt or buy it: fuse it from other shards">Break down</button>`);
  if (!leaf && isFinite(bestPlan.direct[i])) b.push(`<button class="btn ghost small" data-ovr="${s.code}" data-v="h" title="${bestPlan.viaBuy[i] ? 'Buy it' : 'Hunt it yourself'} instead of fusing it">${bestPlan.viaBuy[i] ? 'Buy' : 'Hunt'} instead</button>`);
  if (!leaf && recOf[i].length > 1) b.push(`<button class="btn ghost small ${swapOpen === s.code ? 'on' : ''}" data-ovr="${s.code}" data-v="swap" title="Pick a different pair of shards to fuse">⇄ Swap (${recOf[i].length})</button>`);
  if (v) b.push(`<button class="btn ghost small" data-ovr="${s.code}" data-v="" title="Back to the best way">↺ Undo</button>`);
  return `<span class="swaps">${b.join('')}</span>`;
}
/** Other recipes for a shard, cheapest first. */
function swapList(s) {
  const { a, b } = fusion, { cost, q, pen } = bestPlan, fuse = M.fuse;
  const cur = st.ovr[s.code];
  const rows = recOf[s.idx].map(k => {
    const A = data.shards[a[k]], B = data.shards[b[k]];
    return { k, A, B, pair: A.code + ',' + B.code, c: (cost[a[k]] * fuse[a[k]] + cost[b[k]] * fuse[b[k]] + pen) / q[k] };
  }).sort((x, y) => x.c - y.c).slice(0, 30);
  return `<div class="swap-list">${rows.map(r => `<button type="button" data-ovr="${s.code}" data-v="${r.pair}" class="${cur === r.pair || (!cur && bestPlan.how[s.idx] === r.k) ? 'on' : ''}">
    ${icon(r.A, 'small')} ${r.A.fuse} ${nameHTML(r.A)} + ${icon(r.B, 'small')} ${r.B.fuse} ${nameHTML(r.B)}
    <span class="muted">${isFinite(r.c) ? fmtCost(r.c) + ' each' : 'no known source'}</span></button>`).join('')}</div>`;
}
// The fusion tree, one row per node: leaves are hunted / bought / taken from the box, others are fused.
function treeHTML(n) {
  const s = data.shards[n.i];
  const swapped = st.ovr[s.code] ? ' <span class="chip custom" title="You changed this">swapped</span>' : '';
  const have = `${n.box ? ` <span class="chip box" title="Taken from your Hunting Box">${U.num(n.box)} from box</span>` : ''}${n.spare ? ` <span class="chip" title="Spare shards left over from an earlier fusion in this plan">${U.num(n.spare)} spare used</span>` : ''}`;
  if (!n.kids) {
    const r = (n.hunt || 0) + (n.buy || 0);
    const what = !r ? '' : !isFinite(n.leafCost) ? ' <span class="chip req">no known source</span>'
      : n.buy ? ` <span class="chip forge">buy · ${coins(n.leafCost)}</span>` : ` <span class="chip raw">hunt · ${fmtCost(n.leafCost)}</span>`;
    return `<li><div class="node-row">${icon(s, 'small')} <span class="qtyx">${U.num(n.qty)}×</span> ${nameHTML(s)}${have}${what}${swapped}${r ? swapButtons(s, true) : ''}</div></li>`;
  }
  const extra = n.made - (n.qty - (n.box || 0) - (n.spare || 0));
  return `<li><div class="node-row">${icon(s, 'small')} <span class="qtyx">${U.num(n.qty)}×</span> ${nameHTML(s)}${have}
    <span class="chip kat">fuse ×${U.num(n.crafts)}</span>${extra > 1e-9 ? ` <span class="chip" title="Left over from rounding up fusions; used later in the plan when it can be">+${U.num(Math.round(extra * 100) / 100)} spare</span>` : ''}${swapped}${swapButtons(s, false)}</div>
    ${swapOpen === s.code ? swapList(s) : ''}
    <ul>${n.kids.map(treeHTML).join('')}</ul></li>`;
}
/** Mode, Bazaar and Hunting Box options above the plan. */
function renderPlanOpts() {
  const el = $('#planOpts');
  const boxN = Object.values(owned).reduce((x, y) => x + y, 0);
  const iron = isIron();
  el.innerHTML = `
    <label class="field">Pay with
      <select id="pMode" ${iron ? 'disabled title="Ironman: no Bazaar"' : ''}>
        <option value="time" ${planMode() === 'time' ? 'selected' : ''}>Time only (hunt + fuse)</option>
        <option value="coins" ${planMode() === 'coins' ? 'selected' : ''}>Coins (buy on the Bazaar)</option>
        <option value="mixed" ${planMode() === 'mixed' ? 'selected' : ''}>Coins + my time</option>
      </select></label>
    ${!iron && planMode() !== 'time' ? `<label class="field">Buy with
      <select id="pBuy"><option value="instant" ${st.buy === 'instant' ? 'selected' : ''}>Instant buy</option><option value="order" ${st.buy === 'order' ? 'selected' : ''}>Buy orders</option></select></label>` : ''}
    ${!iron && planMode() === 'mixed' ? `<label class="field">My time is worth <span class="hint">coins per hour</span>
      <input id="pCph" type="text" placeholder="e.g. 10m" value="${U.esc(st.cph)}" style="width:110px"></label>` : ''}
    <label class="field">Ironman <span class="hint">${st.ironmanFrom ? 'from your profile' : ''}</span>
      <select id="pIron"><option value="0" ${iron ? '' : 'selected'}>No</option><option value="1" ${iron ? 'selected' : ''}>Yes</option></select></label>
    <label class="chk"><input type="checkbox" id="pBox" ${+st.useBox ? 'checked' : ''}> Use shards in my Hunting Box${boxN ? ` <span class="muted">(${U.num(boxN)})</span>` : ' <span class="muted">(log in to load it)</span>'}</label>
    <label class="chk"><input type="checkbox" id="pKeep" ${+st.keepMine ? 'checked' : ''} ${+st.useBox ? '' : 'disabled'}> Keep shards I'm levelling</label>`;
  const note = $('#planNote');
  if (planMode() === 'time') note.textContent = '';
  else if (!bazaar) note.textContent = bazaarErr || 'Loading Bazaar prices…';
  else note.textContent = `Bazaar prices from ${Math.max(0, Math.round((Date.now() - bazaarAt) / 60000))}m ago.` + (planMode() === 'mixed' && !(S.money(st.cph) < Infinity) ? ' Type what an hour of your time is worth to compare hunting with buying.' : '');
}
// The Fusion planner tab: options, goal, sync bar, then the plan for the picked shard (totals, shards to get,
// fusions in order and the tree).
function renderFuse() {
  const out = $('#fuseOut');
  const s = st.fuse.code && byCode.get(st.fuse.code);
  renderPlanOpts();
  renderGoal(s);
  renderSync();
  $('#fuseQty').value = st.fuse.qty;
  if (!s) { out.innerHTML = '<p class="empty-note">Pick a shard to see the fastest way to get it.</p>' + boxHTML(); return; }
  $('#fuseSearch').placeholder = s.name;
  const qty = Math.max(1, +st.fuse.qty || 1);
  const P = S.plan(M, bestPlan, s.idx, qty, Object.assign({ ovr: st.ovr }, boxOpt()));
  const coinsMode = bestPlan.unit === 'coins';
  let huntH = 0, buyC = 0;
  const rows = [...P.leaves].map(([i, L]) => {
    const sh = data.shards[i], r = rateOf(sh);
    const h = L.hunt ? L.hunt / r : 0, c = L.buy ? L.buy * bestPlan.direct[i] : 0;
    if (L.hunt) huntH += h;
    if (L.buy) buyC += c;
    return { s: sh, L, h, c, r };
  }).sort((x, y) => (y.c + y.h * 1e6) - (x.c + x.h * 1e6));   // biggest first: an hour of hunting outweighs any coin cost
  const fuseH = P.fusions * (+st.penalty || 0) / 3600;
  const direct = qty * bestPlan.direct[s.idx];
  const huntDirect = qty / rateOf(s);
  out.innerHTML = `
    <div class="stats">
      <div class="stat"><div class="k">${coinsMode ? 'Total cost' : 'Total time'}</div><div class="v">${P.impossible ? 'not possible' : coinsMode ? coins(P.total) : hrs(P.total)}</div>
        ${coinsMode && !P.impossible ? `<div class="hint">${[buyC ? coins(buyC) + ' on the Bazaar' : '', huntH ? hrs(huntH) + ' hunting' : '', bestPlan.mode === 'mixed' && P.fusions && bestPlan.pen ? hrs(fuseH) + ' fusing' : ''].filter(Boolean).join(' + ')}</div>` : ''}</div>
      <div class="stat"><div class="k">${coinsMode && bestPlan.viaBuy[s.idx] ? 'Buying it directly' : 'Hunting it directly'}</div><div class="v">${coinsMode && bestPlan.viaBuy[s.idx] ? coins(direct) : isFinite(huntDirect) ? hrs(huntDirect) : 'not huntable'}</div></div>
      <div class="stat"><div class="k">Fusions</div><div class="v">${U.num(P.fusions)}</div>${P.fusions ? `<div class="hint">≈ ${hrs(fuseH)} at ${st.penalty}s each</div>` : ''}</div>
      <div class="stat"><div class="k">From your box</div><div class="v">${U.num(P.boxUsed)}</div>${P.boxUsed ? '<div class="hint">shards you already own</div>' : ''}</div>
    </div>
    ${!P.tree.kids && !P.tree.box ? `<p class="hint">${st.ovr[s.code] === 'h' ? `You chose not to fuse ${U.esc(s.name)}.` : `${coinsMode && bestPlan.viaBuy[s.idx] ? 'Buying' : 'Hunting'} ${U.esc(s.name)} yourself beats any fusion here.`}
      ${recOf[s.idx].length ? `<button class="btn ghost small" data-ovr="${s.code}" data-v="x">Break it down anyway</button>` : ''}</p>` : ''}
    ${Object.keys(st.ovr).length ? `<p class="hint">You've changed ${Object.keys(st.ovr).length} shard${Object.keys(st.ovr).length > 1 ? 's' : ''} from the best way. Every plan uses your changes.
      <button class="btn ghost small" data-ovr="*" data-v="">Reset all swaps</button></p>` : `<p class="hint">Use <b>Break down</b>, <b>${coinsMode ? 'Buy' : 'Hunt'} instead</b> or <b>⇄ Swap</b> on any row to change the path.</p>`}
    <h3 class="section-h">Shards to get</h3>
    <table class="table">
      <thead><tr><th>Shard</th><th class="num">From box</th><th class="num">${coinsMode ? 'Hunt / buy' : 'Hunt'}</th><th class="num">Rate</th><th class="num">${coinsMode ? 'Cost' : 'Time'}</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td><div class="item-cell">${icon(r.s, 'small')} ${nameHTML(r.s)}</div>
        ${r.L.hunt && r.s.hunt.length ? `<div class="hint">${r.s.hunt.map(l => textHTML(l, 1)).join('<br>')}</div>` : ''}</td>
        <td class="num">${r.L.box ? U.num(r.L.box) : '–'}</td>
        <td class="num">${r.L.hunt ? U.num(r.L.hunt) + ' hunt' : ''}${r.L.hunt && r.L.buy ? '<br>' : ''}${r.L.buy ? U.num(r.L.buy) + ' buy' : ''}${!r.L.hunt && !r.L.buy ? '–' : ''}</td>
        <td class="num">${r.L.buy ? coins(bestPlan.direct[r.s.idx]) + ' ea' : r.r > 0 ? U.num(r.r) + '/h' : '–'}</td>
        <td class="num">${r.L.buy ? coins(r.c) : r.L.hunt ? (isFinite(r.h) ? hrs(r.h) : 'not possible') : 'owned'}</td></tr>`).join('')}</tbody>
    </table>
    ${P.steps.length ? `<h3 class="section-h">Fusions in order</h3>
    <div class="cards">${P.steps.map((n, k) => {
      const ins = [...n.ins].map(([i, q]) => `${U.num(q)} ${nameHTML(data.shards[i])}`).join(' + ');
      return `<div class="card step"><span class="step-num">${k + 1}.</span><span>Fuse ${ins} <b>${n.crafts}×</b> → ${U.num(Math.round(n.made * 100) / 100)} ${nameHTML(data.shards[n.i])}</span></div>`;
    }).join('')}</div>
    <h3 class="section-h">Fusion tree</h3>
    <ul class="tree">${treeHTML(P.tree)}</ul>` : ''}
    ${boxHTML()}`;
}

/* ---------- what your Hunting Box can level right now (no hunting, no buying) ---------- */
let boxCache = null;
function boxHTML() {
  const n = Object.values(owned).reduce((x, y) => x + y, 0);
  if (!n) return '';
  return `<h3 class="section-h">Level up from your box</h3>
    <p class="hint">What the ${U.num(n)} shards in your Hunting Box can level right now with fusions alone, no hunting or buying.${+st.keepMine ? " Shards you're levelling are kept." : ''}</p>
    <div id="boxLevels">${boxCache ? boxCache : '<button class="btn small" id="boxRun">Work it out</button>'}</div>`;
}
// "Level up from your box": for each shard, the highest level reachable by fusing only what's in the box. Done by
// solving with every owned shard priced 1 coin and nothing else buyable, then checking each plan needs no hunting.
function boxLevels() {
  const keep = new Set();
  if (+st.keepMine) for (const [code, t] of Object.entries(st.track)) if (t.target > t.lvl) keep.add(code);
  // Every owned shard costs 1, everything else can't be had: a plan is possible only if it never hunts or buys.
  const prices = {};
  for (const [code, k] of Object.entries(owned)) if (k > 0 && !keep.has(code)) prices[code] = 1;
  const b = S.solve(M, params(), { mode: 'coins', prices, ovr: {} });
  const res = [];
  for (const s of data.shards) {
    const lvl = lvlOf(s.code); if (lvl >= 10) continue;
    let gained = 0, used = 0;
    for (let to = lvl + 1; to <= 10; to++) {
      const need = shardsFor(s.rarity, lvl, to) - (owned[s.code] || 0);
      if (need <= 0) { gained = to; continue; }
      if (!isFinite(b.cost[s.idx])) break;
      const keepT = new Set(keep); keepT.delete(s.code);
      const P = S.plan(M, b, s.idx, need, { box: owned, keep: keepT });
      if (P.impossible || [...P.leaves.values()].some(L => L.buy || L.hunt)) break;
      gained = to; used = P.boxUsed;
    }
    if (gained > lvl) res.push({ s, lvl, gained, used });
  }
  res.sort((x, y) => (y.gained - y.lvl) - (x.gained - x.lvl) || RARITIES.indexOf(y.s.rarity) - RARITIES.indexOf(x.s.rarity));
  boxCache = res.length ? `<table class="table"><thead><tr><th>Shard</th><th class="num">Level</th><th class="num">Box shards used</th><th></th></tr></thead><tbody>
    ${res.slice(0, 40).map(r => `<tr><td><div class="item-cell">${icon(r.s, 'small')} ${nameHTML(r.s)}</div></td><td class="num">${r.lvl} → <b>${r.gained}</b></td>
      <td class="num">${r.used ? U.num(r.used) : 'already in box'}</td><td><button class="btn ghost small" data-plan="${r.s.code}" data-goal="${r.gained}">Plan</button></td></tr>`).join('')}</tbody></table>`
    : '<p class="empty-note">Nothing can level up from your box alone yet.</p>';
  $('#boxLevels').innerHTML = boxCache;
}

/* ---------- fusion flips and money from hunting (Bazaar players) ---------- */
// Bazaar quick_status of a shard, or undefined.
function qs(s) { return bazaar && bazaar[s.id] && bazaar[s.id].quick_status; }
// Flips tab: one-fusion flips, cheapest chains, or hunting for coins, after tax and a minimum traded volume.
function renderFlips() {
  const el = $('#flipOut'), F = st.flip;
  const opts = `<div class="controls">
      <label class="field">View <select id="flShow">
        <option value="single" ${F.show === 'single' ? 'selected' : ''}>One fusion: buy inputs, sell output</option>
        <option value="chain" ${F.show === 'chain' ? 'selected' : ''}>Cheapest chain vs selling</option>
        <option value="hunt" ${F.show === 'hunt' ? 'selected' : ''}>Hunt and sell (coins per hour)</option></select></label>
      <label class="field">Buy with <select id="flBuy"><option value="instant" ${F.buy === 'instant' ? 'selected' : ''}>Instant buy</option><option value="order" ${F.buy === 'order' ? 'selected' : ''}>Buy orders</option></select></label>
      <label class="field">Sell with <select id="flSell"><option value="instant" ${F.sell === 'instant' ? 'selected' : ''}>Instant sell</option><option value="offer" ${F.sell === 'offer' ? 'selected' : ''}>Sell offers</option></select></label>
      <label class="field">Bazaar tax % <input id="flTax" type="number" min="0" max="5" step="0.125" value="${F.tax}" style="width:90px"></label>
      <label class="field">Min. traded <span class="hint">per hour</span> <input id="flVol" type="number" min="0" step="5" value="${F.minVol}" style="width:90px"></label>
    </div>`;
  if (isIron()) { el.innerHTML = '<p class="empty-note">Ironman profiles can\'t use the Bazaar, so flips are off. Set Ironman to No in the Fusion planner to see them.</p>'; return; }
  if (!bazaar) { el.innerHTML = opts + `<p class="empty-note">${U.esc(bazaarErr || 'Loading Bazaar prices…')}</p>`; return; }
  const keep = 1 - Math.min(Math.max(+F.tax || 0, 0), 100) / 100;
  const buyP = s => { const b = qs(s); return b ? (F.buy === 'order' ? b.sellPrice : b.buyPrice) : 0; };
  const sellP = s => { const b = qs(s); return b ? (F.sell === 'offer' ? b.buyPrice : b.sellPrice) : 0; };
  // Units traded per hour on the side you trade with: instant buys and sell offers fill from insta-buyers, and the other way round.
  const volIn = s => { const b = qs(s); return b ? (F.buy === 'order' ? b.sellMovingWeek : b.buyMovingWeek) / 168 : 0; };
  const volOut = s => { const b = qs(s); return b ? (F.sell === 'offer' ? b.buyMovingWeek : b.sellMovingWeek) / 168 : 0; };
  const minVol = Math.max(0, +F.minVol || 0);
  const m = S.mults(params().lv);
  let rows = [], head = '', note = '';
  if (F.show === 'hunt') {
    note = 'What an hour of hunting each shard is worth if you sell everything, with your Hunting Fortune and bonus shards.';
    for (const sh of data.shards) {
      const r = rateOf(sh), p = sellP(sh);
      if (!(r > 0) || !(p > 0) || volOut(sh) < minVol) continue;
      rows.push({ v: r * p * keep, html: `<td><div class="item-cell">${icon(sh, 'small')} ${nameHTML(sh)}</div><div class="hint">${U.esc(sh.short || '')}</div></td>
        <td class="num">${U.num(r)}/h</td><td class="num">${coins(p)}</td><td class="num">${U.num(Math.round(volOut(sh)))}</td><td class="num"><b>${coins(r * p * keep)}</b>/h</td>` });
    }
    head = '<th>Shard</th><th class="num">Rate</th><th class="num">Sells for</th><th class="num">Sold/h</th><th class="num">Coins/h</th>';
  } else if (F.show === 'chain') {
    note = 'Shards that cost less to make (buying the cheapest inputs, fusing through as many steps as needed) than they sell for. Plan one to see the path.';
    const prices = {};
    for (const sh of data.shards) { const p = buyP(sh); if (p > 0 && volIn(sh) >= minVol) prices[sh.code] = p; }
    const b = S.solve(M, params(), { mode: 'coins', prices, ovr: {} });
    for (const sh of data.shards) {
      const p = sellP(sh), c = b.cost[sh.idx];
      if (!(p > 0) || !isFinite(c) || b.how[sh.idx] < 0 || volOut(sh) < minVol) continue;
      const profit = p * keep - c;
      if (profit <= 0) continue;
      const P = S.plan(M, b, sh.idx, 1);
      rows.push({ v: profit / c, html: `<td><div class="item-cell">${icon(sh, 'small')} ${nameHTML(sh)}</div></td>
        <td class="num">${coins(c)}</td><td class="num">${coins(p)}</td><td class="num">${U.num(P.fusions)}</td><td class="num">${U.num(Math.round(volOut(sh)))}</td>
        <td class="num"><b>${coins(profit)}</b> <span class="muted">(${Math.round(profit / c * 100)}%)</span></td>
        <td><button class="btn ghost small" data-flipplan="${sh.code}">Plan</button></td>` });
    }
    head = '<th>Shard</th><th class="num">Cost to make</th><th class="num">Sells for</th><th class="num">Fusions</th><th class="num">Sold/h</th><th class="num">Profit each</th><th></th>';
  } else {
    note = 'Buy both inputs, fuse once, sell what comes out. "Per hour" is capped by how fast the Bazaar trades those shards (you get about a tenth of it).';
    const { out, a, b, q, rep } = fusion;
    const seen = new Set();
    for (let k = 0; k < out.length; k++) {
      const O = data.shards[out[k]], A = data.shards[a[k]], B = data.shards[b[k]];
      const key = out[k] + ':' + Math.min(a[k], b[k]) + ':' + Math.max(a[k], b[k]);
      if (seen.has(key)) continue; seen.add(key);
      const pa = buyP(A), pb = buyP(B), po = sellP(O);
      if (!(pa > 0) || !(pb > 0) || !(po > 0)) continue;
      const qq = rep[k] ? q[k] * m.croc : q[k];   // a Reptile-family input: the Crocodile bonus shard adds to the output
      const cost = A.fuse * pa + B.fuse * pb, profit = qq * po * keep - cost;
      if (profit <= 0) continue;
      const perH = Math.min(volIn(A) / A.fuse, volIn(B) / B.fuse, volOut(O) / qq) * 0.1;
      if (Math.min(volIn(A), volIn(B), volOut(O)) < minVol) continue;
      rows.push({ v: profit * perH, html: `<td><div class="item-cell">${icon(A, 'small')} ${A.fuse} ${nameHTML(A)} + ${icon(B, 'small')} ${B.fuse} ${nameHTML(B)}</div></td>
        <td><div class="item-cell">→ ${U.num(Math.round(qq * 100) / 100)} ${icon(O, 'small')} ${nameHTML(O)}</div></td>
        <td class="num">${coins(cost)}</td><td class="num"><b>${coins(profit)}</b> <span class="muted">(${Math.round(profit / cost * 100)}%)</span></td>
        <td class="num">${perH >= 1 ? U.num(Math.floor(perH)) : '< 1'}</td><td class="num">${coins(profit * perH)}/h</td>` });
    }
    head = '<th>Inputs</th><th>Makes</th><th class="num">Cost</th><th class="num">Profit each</th><th class="num">Fusions/h</th><th class="num">Profit/h</th>';
  }
  rows.sort((x, y) => y.v - x.v);
  el.innerHTML = `${opts}<p class="hint">${note} Prices from ${Math.max(0, Math.round((Date.now() - bazaarAt) / 60000))}m ago. Bazaar prices move fast, so check before you buy.</p>
    ${rows.length ? `<div class="table-wrap"><table class="table"><thead><tr>${head}</tr></thead><tbody>${rows.slice(0, 100).map(r => `<tr>${r.html}</tr>`).join('')}</tbody></table></div>`
      : '<p class="empty-note">Nothing makes a profit with these settings right now.</p>'}`;
}
let bazaarLoading = null;
// Load Bazaar prices once (a failed load can be tried again), then redraw.
function loadBazaar(force) {
  if (bazaarLoading && !force) return bazaarLoading;
  bazaarLoading = U.hypixel('/v2/skyblock/bazaar').then(j => {
    bazaar = j.products || {}; bazaarAt = j.lastUpdated || Date.now(); bazaarErr = '';
  }).catch(e => { bazaarErr = "Couldn't load Bazaar prices. Try again in a minute."; console.error(e); bazaarLoading = null; })
    .then(() => renderAll());
  return bazaarLoading;
}

let fSugg = [];
// Search box on the Fusion planner.
function showFuseSuggest() {
  const q = $('#fuseSearch').value.trim().toLowerCase();
  const box = $('#fuseSuggest');
  if (!q) { box.hidden = true; return; }
  fSugg = data.shards.filter(s => s.name.toLowerCase().includes(q) || s.code.toLowerCase() === q).slice(0, 10);
  box.innerHTML = fSugg.map((s, k) => `<button type="button" data-f="${k}" class="${k ? '' : 'active'}">${nameHTML(s)}<span class="id">${s.code}</span></button>`).join('');
  box.hidden = !fSugg.length;
}
/** Your level, the goal level and Max: the amount is what takes you from your level to the goal. */
function renderGoal(s) {
  const el = $('#fuseGoal');
  if (!s) { el.innerHTML = ''; return; }
  const lvl = lvlOf(s.code), box = owned[s.code] || 0;
  const goal = st.fuse.goal || 0;
  const opts = Array.from({ length: 10 - lvl }, (_, k) => k + lvl + 1)
    .map(v => `<option value="${v}" ${v === goal ? 'selected' : ''}>Level ${v} · ${Math.max(0, shardsFor(s.rarity, lvl, v) - box)} shards</option>`).join('');
  el.innerHTML = lvl >= 10 ? `<span class="hint">${U.esc(s.name)} is already level 10.</span>` : `
    <label class="field">Goal <span class="hint">you're level ${lvl}${box ? `, ${box} in your box` : ''}</span>
      <select id="goalSel"><option value="0" ${goal ? '' : 'selected'}>Custom amount</option>${opts}</select></label>
    <button type="button" class="btn ghost small" id="goalMax" style="align-self:end" title="Enough to reach level 10">Max</button>`;
}
// Pick a goal level: the amount becomes the shards from your level to it, minus what's in your box.
function setGoal(goal) {
  const s = byCode.get(st.fuse.code); if (!s) return;
  st.fuse.goal = goal;
  if (goal) st.fuse.qty = Math.max(1, shardsFor(s.rarity, lvlOf(s.code), goal) - (owned[s.code] || 0));
  save(); renderFuse();
}

/* ---------- send a path to the game and back, through Jerry, with the same link code as the Ironman planner ---------- */
const JERRY = 'https://jerry.aceclan.lol';
const SYNC_KEY = 'ace-hypixel.ironman.sync';
let syncMsg = '';
// The shared link code (made here if the Craft Planner never made one). Same alphabet: no look-alike letters.
function syncCode() {
  const sync = U.readLS(SYNC_KEY, null) || { on: false, code: '' };
  if (!sync.code) {
    const a = new Uint8Array(24);
    crypto.getRandomValues(a);
    sync.code = Array.from(a, b => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[b % 56]).join('');
    U.writeLS(SYNC_KEY, sync);
  }
  return sync.code;
}
// The Push / Get bar.
function renderSync() {
  const el = $('#fuseSync');
  const s = st.fuse.code && byCode.get(st.fuse.code);
  const code = (U.readLS(SYNC_KEY, null) || {}).code;
  el.innerHTML = `<span class="grow">${syncMsg ? U.esc(syncMsg) : 'Send this path (amount and swaps) to the mod, or get the one you made in game.'}
      ${code ? `<br><span class="hint">Linked with <code>/jerry plan link ${U.esc(code)}</code> (type it once in Minecraft)</span>` : ''}</span>
    <button class="btn small" data-sync="push" ${s ? '' : 'disabled'}>Push to game</button>
    <button class="btn small ghost" data-sync="pull">Get from game</button>`;
}
// Push this path to Jerry, or get the last one pushed (from the game or another browser).
async function syncAct(act) {
  const code = syncCode();
  const body = act === 'push'
    ? { code, from: 'site', path: { target: st.fuse.code, qty: Math.max(1, +st.fuse.qty || 1), goal: st.fuse.goal || 0, ovr: st.ovr } }
    : { code, get: true };
  syncMsg = act === 'push' ? 'Sending…' : 'Checking…';
  renderSync();
  try {
    const r = await fetch(JERRY + '/mc/shardpath', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (act === 'push') {
      if (!r.ok || !d.ok) throw new Error(d.error);
      syncMsg = 'Sent. In game, open /jerry shards and press "From site".';
    } else if (r.status === 404) {
      syncMsg = 'Nothing pushed from the game yet. In /jerry shards, open a shard and press "Push to site".';
    } else {
      if (!d.ok) throw new Error(d.error);
      const p = d.path, s = byCode.get(p.target);
      if (!s) throw new Error('unknown shard');
      st.ovr = p.ovr || {};
      st.fuse = { code: p.target, qty: p.qty || 1, goal: p.goal || 0 };
      if (st.fuse.goal) st.fuse.qty = Math.max(1, shardsFor(s.rarity, lvlOf(s.code), st.fuse.goal) - (owned[s.code] || 0));
      save();
      syncMsg = `Got ${s.name} from ${d.from === 'mc' ? 'the game' : 'this site'} (${d.age < 120 ? 'just now' : U.dur(d.age) + ' ago'}).`;
      setTab('fuse');
      return;
    }
  } catch (e) {
    syncMsg = "Couldn't reach Jerry. Try again in a minute.";
  }
  renderSync();
}

// Open a shard in the Fusion planner (a fresh pick aims for its next level).
function pickFuse(s, qty, goal) {
  swapOpen = null;
  st.fuse = { code: s.code, qty: qty || st.fuse.qty || 1, goal: goal || 0 };
  if (!qty && !goal) {   // fresh pick: aim for the next level
    const lvl = lvlOf(s.code);
    if (lvl < 10) { st.fuse.goal = lvl + 1; st.fuse.qty = Math.max(1, shardsFor(s.rarity, lvl, lvl + 1) - (owned[s.code] || 0)); }
  }
  $('#fuseSearch').value = ''; $('#fuseSuggest').hidden = true;
  save(); setTab('fuse');
}

/* ---------- tabs and events ---------- */
// Switch tab (the box result is worked out again, since settings may have changed).
function setTab(t) {
  st.tab = t; save();
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('#tab-list').hidden = t !== 'list';
  $('#tab-fuse').hidden = t !== 'fuse';
  $('#tab-flip').hidden = t !== 'flip';
  boxCache = null;
  renderAll();
}
// Every control on the page.
function bind() {
  document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  const lvlSel = v => Array.from({ length: 11 }, (_, k) => `<option ${k === v ? 'selected' : ''}>${k}</option>`).join('');
  for (const code of BONUS_SHARDS) {
    const el = $('#lvl-' + code);
    el.innerHTML = lvlSel(lvlOf(code));
    el.addEventListener('change', () => setLevel(code, +el.value));
  }
  $('#hf').value = st.hf; $('#penalty').value = st.penalty; $('#cham').value = st.cham;
  $('#hf').addEventListener('change', e => { st.hf = Math.max(0, +e.target.value || 0); save(); renderAll(); });
  $('#penalty').addEventListener('change', e => { st.penalty = Math.max(0, +e.target.value || 0); save(); renderAll(); });
  $('#cham').addEventListener('change', e => { st.cham = +e.target.value; save(); renderAll(); });
  const opt = { noBait: 'noBait', kuudra: 'kuudra', kMoney: 'kMoney', kTime: 'kTime' };
  for (const [id, k] of Object.entries(opt)) {
    $('#' + id).value = st[k];
    $('#' + id).addEventListener('change', e => { st[k] = e.target.value; save(); renderAll(); });
  }
  $('#maxBonus').addEventListener('click', () => {
    for (const c of BONUS_SHARDS) { const r = st.track[c] || (st.track[c] = { lvl: 0, target: 10 }); r.lvl = 10; r.target = 10; $('#lvl-' + c).value = 10; }
    save(); renderAll();
  });

  const fam = [...new Set(data.shards.flatMap(s => s.family))].sort();
  $('#fFamily').innerHTML += fam.map(f => `<option>${U.esc(f)}</option>`).join('');
  const F = { fRarity: 'rarity', fAlign: 'align', fFamily: 'family', fGet: 'get' };
  for (const [id, k] of Object.entries(F)) {
    $('#' + id).value = st.f[k] || '';
    $('#' + id).addEventListener('change', e => { st.f[k] = e.target.value; save(); renderList(); });
  }
  $('#fTracked').checked = !!st.f.tracked;
  $('#fTracked').addEventListener('change', e => { st.f.tracked = e.target.checked; save(); renderList(); });
  let qt;
  $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(renderList, 120); });

  $('#shards').addEventListener('change', e => {
    const l = e.target.dataset.lvl, t = e.target.dataset.target;
    if (l) setLevel(l, +e.target.value);
    if (t) { const r = st.track[t] || (st.track[t] = { lvl: 0, target: 10 }); r.target = +e.target.value; save(); renderTotals(); renderList(); }
  });
  $('#shards').addEventListener('click', e => {
    const b = e.target.closest('[data-plan]');
    if (b) { pickFuse(byCode.get(b.dataset.plan), +b.dataset.qty, +b.dataset.goal || 0); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });

  $('#fuseSearch').addEventListener('input', showFuseSuggest);
  $('#fuseSearch').addEventListener('keydown', e => {
    if (e.key === 'Enter' && fSugg[0] && !$('#fuseSuggest').hidden) { e.preventDefault(); pickFuse(fSugg[0]); }
    if (e.key === 'Escape') $('#fuseSuggest').hidden = true;
  });
  $('#fuseSuggest').addEventListener('mousedown', e => { const b = e.target.closest('[data-f]'); if (b) { e.preventDefault(); pickFuse(fSugg[+b.dataset.f]); } });
  document.addEventListener('click', e => { if (!e.target.closest('#tab-fuse .search-box')) $('#fuseSuggest').hidden = true; });
  $('#fuseQty').addEventListener('change', e => { st.fuse.qty = Math.max(1, parseInt(e.target.value, 10) || 1); st.fuse.goal = 0; save(); renderFuse(); });
  $('#fuseGoal').addEventListener('change', e => { if (e.target.id === 'goalSel') setGoal(+e.target.value); });
  $('#fuseGoal').addEventListener('click', e => { if (e.target.id === 'goalMax') setGoal(10); });
  $('#fuseSync').addEventListener('click', e => { const b = e.target.closest('[data-sync]'); if (b && !b.disabled) syncAct(b.dataset.sync); });
  $('#planOpts').addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'pMode') st.mode = t.value;
    else if (t.id === 'pBuy') st.buy = t.value;
    else if (t.id === 'pCph') st.cph = t.value;
    else if (t.id === 'pIron') { st.ironman = +t.value ? 1 : 0; st.ironmanFrom = 0; }
    else if (t.id === 'pBox') st.useBox = t.checked ? 1 : 0;
    else if (t.id === 'pKeep') st.keepMine = t.checked ? 1 : 0;
    else return;
    boxCache = null; save(); renderAll();
  });
  $('#flipOut').addEventListener('change', e => {
    const k = { flShow: 'show', flBuy: 'buy', flSell: 'sell', flTax: 'tax', flVol: 'minVol' }[e.target.id];
    if (!k) return;
    st.flip[k] = e.target.type === 'number' ? Math.max(0, +e.target.value || 0) : e.target.value;
    save(); renderFlips();
  });
  $('#flipOut').addEventListener('click', e => {
    const b = e.target.closest('[data-flipplan]'); if (!b) return;
    if (st.mode === 'time') st.mode = 'coins';
    pickFuse(byCode.get(b.dataset.flipplan), 1, 0);
  });
  $('#fuseOut').addEventListener('click', e => {
    if (e.target.id === 'boxRun') { e.target.disabled = true; e.target.textContent = 'Working…'; setTimeout(boxLevels, 30); return; }
    const pl = e.target.closest('[data-plan]');
    if (pl) { pickFuse(byCode.get(pl.dataset.plan), 0, +pl.dataset.goal); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const b = e.target.closest('[data-ovr]'); if (!b) return;
    const code = b.dataset.ovr, v = b.dataset.v;
    if (v === 'swap') { swapOpen = swapOpen === code ? null : code; renderFuse(); return; }
    if (code === '*') st.ovr = {};
    else if (!v) delete st.ovr[code];
    else st.ovr[code] = v;
    if (v && v.includes(',')) swapOpen = null;
    save(); renderAll();
  });
}
// Set your level of a shard (and raise its goal to match if needed).
function setLevel(code, v) {
  const r = st.track[code] || (st.track[code] = { lvl: 0, target: 10 });
  r.lvl = v;
  if (r.target < v) r.target = Math.max(v, 1);
  const sel = document.getElementById('lvl-' + code);
  if (sel) sel.value = v;
  save(); renderAll();
}

/* ---------- from the logged-in profile ---------- */
// Lower case, letters and digits only, to match ability names loosely.
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
/** Shards fused into an attribute -> its level. */
function levelFromStacks(rarity, n) {
  const per = data.levelling[rarity] || [];
  let lvl = 0, sum = 0;
  while (lvl < per.length && sum + per[lvl] <= n) sum += per[lvl++];
  return lvl;
}
// Called by the profile bar: Ironman/Stranded mode, Hunting Box contents and attribute levels. Levels are copied into
// your tracking only when they changed (or on a fresh load), so goals you set by hand stay.
function applyProfile(d, fresh) {
  const m = d.member;
  const stacks = (m.attributes && m.attributes.stacks) || {};
  // The API keys attributes by NEU's ATTRIBUTE_SHARD_<KEY> id in lower case (shards.json "key"), not by the
  // ability name: Bogged's Creature Fisher is "hunter". The ability name stays as a fallback.
  const byKey = new Map(data.shards.filter(s => s.key).map(s => [s.key, s]));
  const byAbility = new Map(data.shards.map(s => [norm(s.ability), s]));
  // Ironman and Stranded profiles can't use the Bazaar: plan with time only (unless you changed it by hand)
  const gm = d.profile && d.profile.game_mode;
  if (st.ironman == null || st.ironmanFrom) { st.ironman = gm === 'ironman' || gm === 'island' ? 1 : 0; st.ironmanFrom = 1; }
  boxCache = null;
  // Shards waiting in the Hunting Box
  owned = {};
  const byId = new Map(data.shards.map(s => [s.id, s]));
  for (const o of (m.shards && m.shards.owned) || []) {
    const s = byId.get('SHARD_' + o.type); if (s && o.amount_owned > 0) owned[s.code] = o.amount_owned;
  }
  let n = 0, bonus = 0;
  const levels = {};
  for (const [k, v] of Object.entries(stacks)) {
    const s = byKey.get(String(k).toLowerCase()) || byAbility.get(norm(k));
    if (!s || !(v > 0)) continue;
    levels[s.code] = levelFromStacks(s.rarity, v);
  }
  const apply = fresh || U.changed('shards', levels);
  for (const [code, lvl] of Object.entries(levels)) {
    n++;
    if (BONUS_SHARDS.includes(code) && lvl) bonus++;
    if (!apply) continue;
    const t = st.track[code];
    if (t) { t.lvl = lvl; if (t.target < lvl) t.target = lvl; } else st.track[code] = { lvl, target: lvl };
    const sel = document.getElementById('lvl-' + code);
    if (sel) sel.value = lvl;
  }
  if (apply) save();
  renderAll();
  const box = Object.values(owned).reduce((a, b) => a + b, 0);
  if (!n && !box) return 'No attribute shards on this profile yet';
  return `${n} attribute${n === 1 ? '' : 's'} (${bonus} bonus shard${bonus === 1 ? '' : 's'})${box ? ` and ${U.num(box)} shards in the Hunting Box` : ''}`;
}

/* ---------- start ---------- */
(async function start() {
  try {
    const [d, f] = await Promise.all([fetch('../data/shards.json').then(r => r.json()), fetch('../data/fusion.json').then(r => r.json())]);
    data = d;
    M = S.model(data, f);
    byCode = M.byCode; recOf = M.recOf; pairIdx = M.pairIdx;
    fusion = { out: M.out, a: M.a, b: M.b, q: M.q, rep: M.rep };
    bind();
    setTab(['fuse', 'flip'].includes(st.tab) ? st.tab : 'list');
    U.profileBar($('#profileBar'), { what: 'your shard levels', apply: applyProfile });
  } catch (err) {
    $('#shards').innerHTML = '<p class="empty-note">Could not load the shard data. Try refreshing.</p>';
    console.error(err);
  }
})();
