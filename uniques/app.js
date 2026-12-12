'use strict';

const KEY = 'ace-hypixel.uniques.v1';
const $ = s => document.querySelector(s);

// Unique crafts needed for each bonus minion slot (on top of the 5 you start with). SkyBlock wiki, Minions#Minion_Slots.
const SLOT_AT = [5, 15, 30, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300, 350, 400, 450, 500, 550, 600, 650, 700];
const BASE_SLOTS = 5;
// Plain Minecraft tools in tier I recipes: cheap enough to count as free.
const FREE = /^(WOOD_(AXE|HOE|PICKAXE|SPADE|SWORD)|FISHING_ROD)$/;
const coins = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n));

let st = U.readLS(KEY, null) || {};
st = { tab: st.tab || 'next', manual: st.manual || {}, canNow: !!st.canNow, mode: st.mode || '', buy: st.buy || 'order', ahead: st.ahead || 1 };
const save = () => U.writeLS(KEY, st);
const ironman = () => st.mode === 'ironman';

let minions = [], names = {}, nameToId = new Map(), byId = new Map();
let calc = { tier12: {}, raw: {}, names: {} };
let prices = null;          // id -> coins to buy (Bazaar)
let npc = {};               // id -> NPC sell price (Ironman "grind value")
let fromApi = null;         // Set of 'ID_TIER' crafted on the profile (whole co-op)
let collTiers = null;       // Set of 'ITEM_N' collection tiers unlocked
let sacks = null;           // id -> count in your sacks
let community = 0;          // bonus slots from the Community Shop

const ingName = id => { const n = calc.names[id] || names[id]; return n ? U.named(n[0], n[1]) : U.esc(U.pretty(id)); };
const key = (m, t) => `${m.id}_${t}`;
function crafted(m, t) {
  const k = key(m, t);
  if (st.manual[k] !== undefined) return !!st.manual[k];
  return fromApi ? fromApi.has(k) : false;
}
const uniqueCount = () => minions.reduce((n, m) => n + m.tiers.filter(t => crafted(m, t.tier)).length, 0);
function slotsFor(n) {
  let b = 0;
  SLOT_AT.forEach(need => { if (n >= need) b++; });
  return b;
}

/** "Acacia Log I" → is that collection tier unlocked? null when we can't tell. */
function reqMet(req) {
  if (!req || !collTiers) return null;
  const m = req.match(/^(.*) ([IVXL]+)$/);
  if (!m) return null;
  const id = nameToId.get(m[1].toLowerCase());
  if (!id) return null;
  const n = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 }[m[2]];
  return collTiers.has(`${id.replace('-', ':')}_${n}`);
}

/** What a tier takes: its recipe, or for tier XII the NPC trade (upgrade stones opened up). */
function inputsOf(m, t) {
  const tr = calc.tier12[m.id];
  if (t.tier === 12 && tr && (!t.in.length || /^GENERATOR_UPGRADE_STONE/.test(t.in[0][0]))) return { ins: tr.in, trade: true };
  return { ins: t.in, trade: false };
}

/** Cost of one whole other minion used as an ingredient (e.g. Revenant needs a Zombie Minion): every tier up to it. */
const chainMemo = new Map();
function minionCost(genId) {
  if (chainMemo.has(genId)) return chainMemo.get(genId);
  const mm = genId.match(/^(.*)_GENERATOR_(\d+)$/);
  const m = mm && byId.get(mm[1]);
  chainMemo.set(genId, null);   // guards loops
  if (!m) return null;
  let total = 0, missing = [], rawNeed = new Map();
  for (const t of m.tiers) {
    if (t.tier > +mm[2]) break;
    const c = costOf(m, t);
    total += c.total; missing = missing.concat(c.missing);
    for (const [id, n] of c.rawNeed) rawNeed.set(id, (rawNeed.get(id) || 0) + n);
  }
  const r = { total, missing, rawNeed };
  chainMemo.set(genId, r);
  return r;
}

/** Cost of one tier's own ingredients (the tier below is part of the recipe and already yours).
 *  Coins: Bazaar price (buy order or insta-buy). Ironman: raw materials you'd still have to gather (after what's in
 *  your sacks), valued at NPC price as a rough "how much grinding" number. */
function costOf(m, t) {
  let total = 0; const missing = []; const rawNeed = new Map();
  const own = `${m.id}_GENERATOR_${t.tier - 1}`;
  const { ins } = inputsOf(m, t);
  for (const [id, n] of ins) {
    if (FREE.test(id) || id === own) continue;
    if (id === 'SKYBLOCK_COIN') { total += ironman() ? 0 : n; continue; }
    if (/_GENERATOR_\d+$/.test(id)) {
      const c = minionCost(id);
      if (!c) { missing.push(id); continue; }
      total += c.total * n; missing.push(...c.missing);
      for (const [b, k] of c.rawNeed) rawNeed.set(b, (rawNeed.get(b) || 0) + k * n);
      continue;
    }
    if (ironman()) {
      // Ready-made ingredients in your sacks (e.g. Enchanted Cobblestone) count first, the rest breaks down to raw items.
      const left = n - Math.min(n, sacks ? sacks[id] || 0 : 0);
      const parts = calc.raw[id] || [[id, 1]];
      if (left > 0) for (const [b, k] of parts) rawNeed.set(b, (rawNeed.get(b) || 0) + k * left);
      continue;
    }
    const p = prices && prices[id.replace('-', ':')];
    if (p) { total += p * n; continue; }
    // Not on the Bazaar (e.g. Molten Powder): price what it's crafted from, if all of that is.
    const parts = calc.raw[id];
    const each = parts && prices && parts.every(([b]) => prices[b.replace('-', ':')]) ? parts.reduce((a, [b, k]) => a + prices[b.replace('-', ':')] * k, 0) : 0;
    if (each) total += each * n; else missing.push(id);
  }
  if (ironman()) {
    // Raw items still to gather after your sacks, valued at the NPC price (1 coin when there's no NPC price).
    for (const [b, n] of rawNeed) {
      const left = Math.max(0, n - (sacks ? sacks[b] || 0 : 0));
      total += left * (npc[b] || 1);
    }
  }
  return { total, missing: [...new Set(missing)], rawNeed };
}

/** Raw items this craft needs that your sacks don't cover. */
function shortfall(rawNeed) {
  const out = [];
  for (const [b, n] of rawNeed) {
    const left = n - (sacks ? sacks[b] || 0 : 0);
    if (left > 0.5) out.push([b, left]);
  }
  return out;
}

/** Tiers you can craft next: not made yet, and you've made the tier below (or it's tier I). */
function candidates() {
  const out = [];
  for (const m of minions) for (const t of m.tiers) {
    if (crafted(m, t.tier)) continue;
    if (!t.in.length && !(t.tier === 12 && calc.tier12[m.id])) continue;
    if (t.tier > 1 && !crafted(m, t.tier - 1)) continue;
    const req = m.tiers[0].req || t.req;
    out.push({ m, t, c: costOf(m, t), req, ok: reqMet(req), trade: inputsOf(m, t).trade });
  }
  return out;
}
const byCost = (a, b) => (a.c.missing.length > 0) - (b.c.missing.length > 0) || a.c.total - b.c.total || a.t.tier - b.t.tier;

/** Exact cheapest set of `need` crafts. Within a minion you must go in tier order, so each minion is a chain
 *  and we pick how far along each chain to go (a small knapsack, so a cheap tier behind a pricier one isn't missed). */
function cheapestPath(need) {
  const chains = [];
  for (const c of candidates()) {
    if (st.canNow && c.ok === false) continue;
    const chain = [];
    let t = c.t;
    while (t && !crafted(c.m, t.tier) && chain.length < need) {
      if (!t.in.length && !(t.tier === 12 && calc.tier12[c.m.id])) break;
      const cost = t === c.t ? c.c : costOf(c.m, t);
      if (cost.missing.length) break;
      chain.push({ m: c.m, t, c: cost });
      t = c.m.tiers.find(x => x.tier === t.tier + 1);
    }
    if (chain.length) chains.push(chain);
  }
  // best[k] = cheapest cost for k crafts, with the choice per chain kept to rebuild the path.
  let best = [{ cost: 0, picks: [] }];
  for (const chain of chains) {
    const pre = [0];
    for (const s of chain) pre.push(pre[pre.length - 1] + s.c.total);
    const next = best.slice();
    for (let k = 0; k < best.length; k++) {
      if (!best[k]) continue;
      for (let j = 1; j <= chain.length && k + j <= need; j++) {
        const cost = best[k].cost + pre[j];
        if (!next[k + j] || cost < next[k + j].cost) next[k + j] = { cost, picks: best[k].picks.concat([[chain, j]]) };
      }
    }
    best = next;
  }
  const got = best[Math.min(need, best.length - 1)];
  if (!got) return null;
  const steps = got.picks.flatMap(([chain, j]) => chain.slice(0, j));
  let cost = got.cost;
  if (ironman()) {
    // Each craft was checked against your whole sacks; for the path as a whole, the sacks are only used once.
    const need2 = new Map();
    for (const s of steps) for (const [b, n] of s.c.rawNeed) need2.set(b, (need2.get(b) || 0) + n);
    cost = 0;
    for (const [b, n] of need2) cost += Math.max(0, n - (sacks ? sacks[b] || 0 : 0)) * (npc[b] || 1);
  }
  return { steps, cost, short: steps.length < need };
}

function matches(m) {
  const q = $('#q').value.trim().toLowerCase();
  return !q || m.name.toLowerCase().includes(q);
}

function renderStats() {
  const n = uniqueCount();
  const bonus = slotsFor(n);
  const next = SLOT_AT.find(need => need > n);
  const total = BASE_SLOTS + bonus + community;
  const possible = minions.reduce((s, m) => s + m.tiers.length, 0);
  $('#slots').textContent = total;
  $('#slotInfo').textContent = `${BASE_SLOTS} + ${bonus} from crafts${community ? ` + ${community} Community Shop` : ''}`;
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Unique crafts</div><div class="v">${n} <small>/ ${possible}</small></div></div>
    <div class="stat"><div class="k">Next slot</div><div class="v">${next ? `${next - n} more` : 'All done'}</div>
      <div class="hint" style="margin:4px 0 0">${next ? `at ${next} crafts` : 'Every slot from crafting is unlocked'}</div></div>
    <div class="stat"><div class="k">Slots from crafting</div><div class="v">${bonus} <small>/ ${SLOT_AT.length}</small></div></div>
    <div class="stat"><div class="k">Community Shop slots</div><div class="v">${community} <small>/ 5</small></div></div>`;
  return { n, next };
}

function planBtn(m, t) {
  return `<a class="btn small" href="../minions/?plan=${encodeURIComponent(m.id)}&tier=${t.tier}" title="Add to the Minion Planner and show what it costs">Plan</a>`;
}
function reqChip(c) {
  if (!c.req) return '';
  if (c.ok === null) return `<span class="chip" title="Requirement">Needs ${U.esc(c.req)}</span>`;
  return c.ok ? `<span class="chip ok" title="You have this">✓ ${U.esc(c.req)}</span>`
    : `<span class="chip req" title="You don't have this yet">🔒 ${U.esc(c.req)}</span>`;
}
function costCell(c) {
  const parts = [];
  if (ironman()) {
    if (sacks) {
      const s = shortfall(c.rawNeed);
      if (!s.length) return '<span class="chip ok">✓ In your sacks</span>';
      parts.push(`<span title="Raw items you still need, valued at NPC price">~${coins(c.total)}</span>`);
      parts.push(`<div class="muted" style="font-size:12px">Still need ${s.slice(0, 3).map(([b, k]) => `${U.num(Math.ceil(k))} ${ingName(b)}`).join(', ')}${s.length > 3 ? '…' : ''}</div>`);
    } else parts.push(`~${coins(c.total)}`);
  } else if (prices === null) parts.push('<span class="muted">pricing…</span>');
  else if (c.total) parts.push(`~${coins(c.total)}`);
  if (c.missing.length) parts.push(`<span class="muted">+ ${c.missing.map(ingName).join(', ')}</span>`);
  return parts.join(' ') || '<span class="muted">Free</span>';
}
const ingText = (m, t) => {
  const { ins, trade } = inputsOf(m, t);
  const own = `${m.id}_GENERATOR_${t.tier - 1}`;
  return ins.filter(([id]) => id !== own).map(([id, q]) => id === 'SKYBLOCK_COIN' ? `${coins(q)} coins` : `${U.num(q)} ${ingName(id)}`).join(', ')
    + (t.tier > 1 ? `<span class="muted"> + your ${U.roman(t.tier - 1)} minion</span>` : '')
    + (trade ? `<div class="muted" style="font-size:12px">NPC trade${calc.tier12[m.id].npc ? ` (${U.esc(U.pretty(calc.tier12[m.id].npc.replace(/_NPC$|_SHOP_NPC$/, '')))})` : ''}</div>` : '');
};

/** Path steps -> one chip per minion, e.g. "Cobblestone VI–IX". */
function groupSteps(steps) {
  const out = [];
  for (const s of steps) {
    const g = out.find(x => x.m === s.m && x.to === s.t.tier - 1);
    if (g) { g.to = s.t.tier; g.cost += s.c.total; } else out.push({ m: s.m, from: s.t.tier, to: s.t.tier, cost: s.c.total });
  }
  return out.sort((a, b) => a.m.name.localeCompare(b.m.name) || a.from - b.from);
}

function renderNext(next, n) {
  let list = candidates().filter(c => matches(c.m));
  if (st.canNow) list = list.filter(c => c.ok !== false);
  list.sort(byCost);
  // Cheapest crafts to reach the next slot (or a few slots ahead).
  let path = '';
  const targets = SLOT_AT.filter(need => need > n).slice(0, 4);
  if (targets.length && (prices || ironman())) {
    const target = targets[Math.min(st.ahead, targets.length) - 1];
    const p = cheapestPath(target - n);
    const slotNo = BASE_SLOTS + slotsFor(target) + community;
    if (p && p.steps.length) {
      const what = ironman() ? (sacks ? 'of raw materials you still need to gather (NPC value)' : 'of raw materials (NPC value)') : "coins' worth of materials";
      path = `<div class="card" style="margin-bottom:12px">
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">
          <h3 style="margin:0">Cheapest way to slot ${slotNo}</h3>
          <label class="field" style="flex-direction:row;align-items:center;gap:6px">Plan to
            <select id="ahead">${targets.map((t, i) => `<option value="${i + 1}" ${i + 1 === Math.min(st.ahead, targets.length) ? 'selected' : ''}>slot ${BASE_SLOTS + slotsFor(t) + community} (${t - n} crafts)</option>`).join('')}</select></label>
        </div>
        <p class="muted" style="margin:6px 0 8px">${ironman() && sacks && p.cost < 1 ? `Craft these ${p.steps.length}: everything they need is already in your sacks.` : `Craft these ${p.steps.length} for about ${coins(p.cost)} ${what}.`}${p.short ? ` Only ${p.steps.length} can be priced, so you'll need ${target - n - p.steps.length} more from the list below.` : ''}</p>
        <div class="chips">${groupSteps(p.steps).map(g => `<span class="chip" title="~${coins(g.cost)}">${U.esc(g.m.name.replace(/ Minion$/, ''))} ${U.roman(g.from)}${g.to > g.from ? '–' + U.roman(g.to) : ''}</span>`).join('')}</div></div>`;
    }
  }
  $('#count').textContent = `${list.length} tiers you can craft next`;
  $('#list').innerHTML = path + (list.length ? `<div class="un-scroll"><table class="table mini"><thead><tr><th>Minion</th><th>Tier</th><th>Ingredients</th><th>${ironman() ? 'Still to gather' : 'Cost'}</th><th></th></tr></thead><tbody>
    ${list.slice(0, 80).map(c => `<tr>
      <td>${U.esc(c.m.name)}<div class="chips" style="margin-top:3px">${reqChip(c)}</div></td>
      <td>${U.roman(c.t.tier)}</td>
      <td>${ingText(c.m, c.t)}</td>
      <td>${costCell(c.c)}</td>
      <td>${planBtn(c.m, c.t)}</td></tr>`).join('')}</tbody></table></div>
    ${list.length > 80 ? `<p class="hint">Showing the 80 cheapest. Search to find others.</p>` : ''}`
    : '<p class="empty-note">Nothing left to craft here.</p>');
}

function renderAll() {
  const list = minions.filter(matches);
  $('#count').textContent = `${list.length} minions · click a tier to mark it crafted or not`;
  $('#list').innerHTML = `<div class="un-list">${list.map(m => {
    const done = m.tiers.filter(t => crafted(m, t.tier)).length;
    return `<div class="un-row"><div class="un-name">${U.esc(m.name)} <span class="muted">${done}/${m.tiers.length}</span></div>
      <div class="un-tiers">${m.tiers.map(t => {
        const k = key(m, t.tier), on = crafted(m, t.tier);
        const man = st.manual[k] !== undefined;
        return `<button type="button" class="un-t${on ? ' on' : ''}${man ? ' man' : ''}" data-k="${k}" title="${U.esc(m.name)} ${U.roman(t.tier)}${man ? ' (set by you)' : ''}">${U.roman(t.tier)}</button>`;
      }).join('')}</div></div>`;
  }).join('')}</div>`;
}

function render() {
  chainMemo.clear();
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  $('#canNow').checked = st.canNow;
  $('#canNow').parentElement.hidden = st.tab !== 'next';
  $('#modeCoins').classList.toggle('ghost', ironman());
  $('#modeIron').classList.toggle('ghost', !ironman());
  $('#buyWrap').hidden = ironman() || st.tab !== 'next';
  $('#buy').value = st.buy;
  const { n, next } = renderStats();
  if (st.tab === 'next') renderNext(next, n); else renderAll();
  const manual = Object.keys(st.manual).length;
  $('#note').innerHTML = (ironman()
    ? `Ironman: costs are the raw items each craft needs${sacks ? ' minus what is in your sacks' : ''}, valued at NPC price, as a rough guide to how much grinding it takes. Coins for NPC trades aren't counted. ${sacks ? '' : 'Log in (with the Inventory API on) to check your sacks. '}`
    : `Costs are the ingredients at live Bazaar ${st.buy === 'insta' ? 'insta-buy' : 'buy order'} prices. Tier XII NPC trades include their coin cost. Tiers marked "+ item" use something that isn't on the Bazaar. `)
    + `${fromApi ? '' : 'Log in to fill in what you have crafted, or mark tiers yourself in "All minions". '}
    ${manual ? `${manual} tier${manual > 1 ? 's are' : ' is'} set by hand. <a href="#" id="resetManual">Clear those</a>` : ''}`;
  save();
}

function bind() {
  document.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    st.tab = b.dataset.tab; render();
  });
  $('#q').addEventListener('input', render);
  $('#canNow').addEventListener('change', e => { st.canNow = e.target.checked; render(); });
  $('#modeCoins').addEventListener('click', () => { st.mode = 'coins'; render(); });
  $('#modeIron').addEventListener('click', () => { st.mode = 'ironman'; render(); });
  $('#buy').addEventListener('change', e => { st.buy = e.target.value; loadPrices(); });
  $('#list').addEventListener('change', e => { if (e.target.id === 'ahead') { st.ahead = +e.target.value; render(); } });
  $('#list').addEventListener('click', e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const k = b.dataset.k;
    const [id, tier] = [k.slice(0, k.lastIndexOf('_')), +k.slice(k.lastIndexOf('_') + 1)];
    const m = minions.find(x => x.id === id);
    const now = crafted(m, tier);
    const api = fromApi ? fromApi.has(k) : false;
    if (!now === api) delete st.manual[k]; else st.manual[k] = now ? 0 : 1;
    render();
  });
  $('#note').addEventListener('click', e => {
    if (e.target.id !== 'resetManual') return;
    e.preventDefault(); st.manual = {}; render();
  });
}

let bazaar = null;
async function loadPrices() {
  try {
    if (!bazaar) bazaar = await U.hypixel('/v2/skyblock/bazaar');
    prices = {};
    for (const [id, p] of Object.entries(bazaar.products)) {
      const q = p.quick_status;
      // A buy order fills at about the insta-sell price; insta-buy pays the lowest sell offer.
      if (q) prices[id] = st.buy === 'insta' ? q.buyPrice || q.sellPrice || 0 : q.sellPrice || q.buyPrice || 0;
    }
  } catch (err) { console.error(err); prices = prices || {}; }
  render();
}
async function loadNpc() {
  try {
    const j = await U.hypixel('/v2/resources/skyblock/items');
    for (const i of j.items || []) if (i.npc_sell_price) npc[i.id] = i.npc_sell_price;
  } catch (err) { console.error(err); }
  if (ironman()) render();
}

function applyProfile(d) {
  const set = new Set();
  for (const mem of Object.values(d.profile.members || {})) {
    for (const g of ((mem.player_data || {}).crafted_generators || [])) set.add(g);
  }
  fromApi = set;
  collTiers = new Set(((d.member.player_data || {}).unlocked_coll_tiers) || []);
  const sc = (d.member.inventory || {}).sacks_counts;
  sacks = sc && Object.keys(sc).length ? sc : null;
  community = 0;
  for (const u of ((d.profile.community_upgrades || {}).upgrade_states || [])) {
    if (u.upgrade === 'minion_slots') community = Math.max(community, u.tier || 0);
  }
  if (!st.mode && d.profile.game_mode === 'ironman') st.mode = 'ironman';
  render();
  return `${set.size} unique crafts across your ${Object.keys(d.profile.members || {}).length > 1 ? 'co-op' : 'profile'}${sacks ? ', sacks loaded' : ''}`;
}

Promise.all([fetch('../data/minions.json').then(r => r.json()), fetch('../data/minion_calc.json').then(r => r.json()).catch(() => null)]).then(([d, c]) => {
  minions = d.minions; names = d.names;
  if (c) calc = c;
  byId = new Map(minions.map(m => [m.id, m]));
  for (const [id, [, name]] of Object.entries(names)) if (!nameToId.has(name.toLowerCase())) nameToId.set(name.toLowerCase(), id);
  bind(); render();
  loadPrices(); loadNpc();
  U.profileBar($('#profileBar'), { what: 'your minions', apply: applyProfile });
}).catch(err => { console.error(err); $('#list').innerHTML = '<p class="empty-note">Could not load minion data. Try refreshing.</p>'; });
