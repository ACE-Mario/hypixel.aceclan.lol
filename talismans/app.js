'use strict';

const KEY = 'ace-hypixel.talismans.v1';
const $ = s => document.querySelector(s);
const TIERS = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY_SPECIAL', 'SUPREME'];
const MP = { COMMON: 3, UNCOMMON: 5, RARE: 8, EPIC: 12, LEGENDARY: 16, MYTHIC: 22, DIVINE: 22, SPECIAL: 3, VERY_SPECIAL: 5, SUPREME: 22 };
const TCOL = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6', MYTHIC: 'd', DIVINE: 'b', SPECIAL: 'c', VERY_SPECIAL: 'c', SUPREME: '4' };
const HOW = { craft: ['Craft', 'raw'], forge: ['Forge', 'forge'], trade: ['Trade', 'npc'], npc: ['NPC shop', 'npc'], kat: ['Kat', 'kat'] };
const HEGEMONY = 'HEGEMONY_ARTIFACT';

let st = U.readLS(KEY, null) || {};
st = Object.assign({ tab: 'missing', manual: {}, f: { tier: '', how: '', sort: 'gain', next: true, rift: false } }, st);
const save = () => U.writeLS(KEY, st);

let all = [], byId = new Map();
let bag = null;   // id -> { tier, recomb } from the logged-in profile's Accessory Bag
let extra = { prism: false, highest: null };

/* ---------- helpers ---------- */
const tierName = t => U.pretty(t);
const mpOf = (id, tier) => (MP[tier] || 0) * (id === HEGEMONY ? 2 : 1);
const nameHTML = (a, tier = a.tier) => U.named(TCOL[tier] || 'f', a.name);
function icon(a) {
  return `<span class="sh-icon small"><img src="../icons/${encodeURIComponent(a.id)}.png" alt="" loading="lazy"
    onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'vt-letter',textContent:'${U.esc(a.name.charAt(0))}'}))"></span>`;
}
const famKey = a => a.fam || a.id;

/* ---------- prices: cheapest way to buy or make each accessory (Bazaar, lowest BIN, or its recipe) ---------- */
const COIN = 'SKYBLOCK_COIN';
let bazaar = null, lbin = null, recipes = null;
function unit(id) {
  if (id === COIN) return 1;
  const b = bazaar && bazaar[id];
  if (b && b.quick_status && b.quick_status.buyPrice > 0) return b.quick_status.buyPrice;
  if (lbin && lbin[id] > 0) return lbin[id];
  return null;
}
function stackOf(s) {
  if (Array.isArray(s)) return s;
  if (!s || typeof s !== 'string') return null;
  const i = s.lastIndexOf(':'), n = i > 0 ? parseFloat(s.slice(i + 1)) : NaN;
  return isNaN(n) ? [s, 1] : [s.slice(0, i), n];
}
function inputsOf(r) {
  if (r.in && r.in.length) return r.in.map(stackOf).filter(Boolean);
  const m = new Map();
  for (const c of r.grid || []) { const x = stackOf(c); if (x) m.set(x[0], (m.get(x[0]) || 0) + x[1]); }
  return [...m];
}
const MADE = { craft: 'Craft', forge: 'Forge', npc: 'NPC shop', trade: 'Trade', kat: 'Kat' };
/** {v, how} cheapest known cost for an accessory, counting accessories you already own as free. */
function costOf(a, own) {
  if (!bazaar && !lbin) return null;
  let best = null;
  const take = (v, how) => { if (v > 0 && (!best || v < best.v)) best = { v, how }; };
  const b = bazaar && bazaar[a.id];
  if (b && b.quick_status && b.quick_status.buyPrice > 0) take(b.quick_status.buyPrice, 'Bazaar');
  if (lbin && lbin[a.id] > 0) take(lbin[a.id], 'Auction');
  for (const r of (recipes && recipes[a.id]) || []) {
    if (!MADE[r.type]) continue;
    let t = 0, ok = true;
    for (const [id, n] of inputsOf(r)) {
      if (own.has(id)) continue;           // the accessory you're upgrading from
      const u = unit(id);
      if (u === null) { ok = false; break; }
      t += u * n;
    }
    if (ok && t > 0) take(t / Math.max(1, r.out || 1), MADE[r.type]);
  }
  return best;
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
function loadPrices() {
  const a = U.hypixel('/v2/skyblock/bazaar').then(j => { bazaar = j.products || {}; }).catch(() => { bazaar = bazaar || {}; });
  const b = fetch('https://lb.tricked.pro/lowestbins').then(r => r.json()).then(j => { lbin = j; }).catch(() => { lbin = lbin || {}; });
  const c = recipes ? null : fetch('../data/recipes.json').then(r => r.json()).then(j => { recipes = j.items || {}; }).catch(() => { recipes = {}; });
  return Promise.all([a, b, c]).then(() => render());
}

/** What you own: id -> { tier, recomb, manual } */
function owned() {
  const o = new Map();
  for (const id of Object.keys(st.manual)) { const a = byId.get(id); if (a) o.set(id, { tier: a.tier, manual: true }); }
  if (bag) for (const [id, v] of bag) o.set(id, v);
  return o;
}

/** Work out Magical Power and what's missing. */
function analyse() {
  const own = owned();
  // best owned accessory in each upgrade line
  const best = new Map();
  for (const [id, v] of own) {
    const a = byId.get(id); if (!a || a.skip) continue;
    const k = famKey(a), cur = best.get(k);
    if (!cur || (a.rank || 0) > (cur.a.rank || 0)) best.set(k, { a, v });
  }
  let mp = 0;
  for (const { a, v } of best.values()) mp += mpOf(a.id, v.tier);
  if (extra.prism) mp += 11;

  const missing = [];
  let available = 0;
  const topOfLine = new Map(); // family -> highest MP still available
  for (const a of all) {
    if (a.skip || a.alias || own.has(a.id)) continue;
    if (a.rift && !st.f.rift) continue;
    const b = best.get(famKey(a));
    if (b && (b.a.rank || 0) >= (a.rank || 0)) continue; // you already have this or something better
    const gain = mpOf(a.id, a.tier) - (b ? mpOf(b.a.id, b.v.tier) : 0);
    const c = costOf(a, own);
    missing.push({ a, gain, from: b ? b.a : null, cost: c, per: c && gain > 0 ? c.v / gain : null });
    const k = famKey(a);
    topOfLine.set(k, Math.max(topOfLine.get(k) || 0, gain));
  }
  for (const g of topOfLine.values()) available += Math.max(0, g);
  // next step only: the lowest missing rank above what you own in each line
  const next = new Map();
  for (const m of missing) {
    const k = famKey(m.a), cur = next.get(k);
    if (!cur || (m.a.rank || 0) < (cur.a.rank || 0)) next.set(k, m);
  }
  return { own, best, mp, missing, next, available };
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
const sorters = {
  gain: (x, y) => y.gain - x.gain || x.a.name.localeCompare(y.a.name),
  name: (x, y) => x.a.name.localeCompare(y.a.name),
  cheap: (x, y) => (x.per === null || x.per === undefined ? Infinity : x.per) - (y.per === null || y.per === undefined ? Infinity : y.per) || y.gain - x.gain,
  tier: (x, y) => TIERS.indexOf(y.tier || y.a.tier) - TIERS.indexOf(x.tier || x.a.tier) || x.a.name.localeCompare(y.a.name),
};

function renderStats(r) {
  $('#mp').textContent = U.num(r.mp);
  $('#mpInfo').textContent = extra.highest ? `Hypixel's saved best: ${U.num(extra.highest)} (updates when you open your bag)` : (bag ? '' : 'From the ones you tick');
  const counted = r.best.size;
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Accessories counted</div><div class="v">${counted}</div></div>
    <div class="stat"><div class="k">Missing</div><div class="v">${r.next.size}</div><div class="hint">upgrade lines and single accessories</div></div>
    <div class="stat"><div class="k">Magical Power still to get</div><div class="v">+${U.num(r.available)}</div><div class="hint">with everything at its best tier</div></div>`;
}

function renderMissing(r) {
  const rows = (st.f.next ? [...r.next.values()] : r.missing).filter(m => matches(m.a)).sort(sorters[st.f.sort] || sorters.gain);
  $('#count').textContent = `${rows.length} accessor${rows.length === 1 ? 'y' : 'ies'}`;
  if (!rows.length) { $('#list').innerHTML = '<p class="empty-note">Nothing missing with these filters. 🎉</p>'; return; }
  $('#list').innerHTML = `<div class="table-wrap"><table class="table acc-table">
    <thead><tr><th>Accessory</th><th class="num">Magical Power</th><th class="num">Cheapest</th><th class="num">Coins per MP</th><th>How to get it</th><th></th></tr></thead>
    <tbody>${rows.map(({ a, gain, from, cost, per }) => `<tr>
      <td><div class="item-cell">${icon(a)} ${nameHTML(a)} <span class="muted">${tierName(a.tier)}</span></div>
        ${from ? `<div class="hint">Upgrades your ${U.esc(from.name)}</div>` : ''}</td>
      <td class="num"><b>+${gain}</b></td>
      <td class="num nowrap">${cost ? `${coins(cost.v)}<div class="hint">${cost.how}</div>` : `<span class="muted">${bazaar || lbin ? '?' : '…'}</span>`}</td>
      <td class="num nowrap">${per ? coins(per) : ''}</td>
      <td><div class="chips">${howChips(a)}</div></td>
      <td class="right nowrap">
        <a class="btn ghost small" href="../codex/#${encodeURIComponent(a.id)}" title="Recipes, where to get it and prices in the ACE Codex">Codex</a>
        ${(a.how || []).some(h => h === 'craft' || h === 'forge') ? `<a class="btn ghost small" href="../ironman/?item=${encodeURIComponent(a.id)}&qty=1" title="Plan every material in the Craft Planner">Plan</a>` : ''}
        ${a.wiki ? `<a class="btn ghost small" href="${U.esc(a.wiki)}" target="_blank" rel="noopener">Wiki ↗</a>` : ''}
        <button class="btn ghost small" data-have="${U.esc(a.id)}" title="Mark this as owned">I have it</button>
      </td></tr>`).join('')}</tbody></table></div>`;
}

function renderOwned(r) {
  const rows = [...r.own].map(([id, v]) => ({ a: byId.get(id), v, tier: v.tier })).filter(x => x.a && matches(x.a));
  const counts = new Set([...r.best.values()].map(b => b.a.id));
  rows.sort(sorters[st.f.sort === 'gain' ? 'tier' : st.f.sort]);
  $('#count').textContent = `${rows.length} owned`;
  if (!rows.length) {
    $('#list').innerHTML = `<p class="empty-note">${bag ? 'No accessories match.' : 'Log in to load your Accessory Bag, or use "I have it" on the Missing tab.'}</p>`;
    return;
  }
  $('#list').innerHTML = `<div class="table-wrap"><table class="table acc-table">
    <thead><tr><th>Accessory</th><th class="num">Magical Power</th><th>Notes</th><th></th></tr></thead>
    <tbody>${rows.map(({ a, v }) => {
      const counted = counts.has(a.id);
      const better = !counted && !a.skip && r.best.get(famKey(a));
      const note = a.skip ? 'Doesn\'t count towards Magical Power' : better ? `Doesn't count: you have ${U.esc(better.a.name)}${(better.a.rank || 0) === (a.rank || 0) ? ', which counts as the same accessory' : ''}` : '';
      return `<tr class="${counted ? '' : 'done'}">
        <td><div class="item-cell">${icon(a)} ${nameHTML(a, v.tier)} <span class="muted">${tierName(v.tier)}${v.recomb ? ' ★' : ''}</span></div></td>
        <td class="num">${counted ? mpOf(a.id, v.tier) : '–'}</td>
        <td class="hint">${note}${v.recomb ? `${note ? ' · ' : ''}Recombobulated` : ''}${v.manual ? `${note || v.recomb ? ' · ' : ''}Ticked by you` : ''}</td>
        <td class="right">${v.manual ? `<button class="btn ghost small" data-unhave="${U.esc(a.id)}">Remove</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

/** Spend a budget on the most Magical Power: in each upgrade line take the option with the best coins per MP,
    then buy lines cheapest-per-MP first until the money runs out. */
function renderBudget(r) {
  const el = $('#budget');
  if (!el) return;
  if (!bazaar && !lbin) { el.querySelector('.bd-out').innerHTML = '<span class="muted">Loading prices…</span>'; return; }
  const money = parseCoins(st.budget);
  const lines = new Map();
  for (const m of r.missing) {
    if (!m.per || m.gain <= 0) continue;
    const k = famKey(m.a), cur = lines.get(k);
    if (!cur || m.per < cur.per) lines.set(k, m);
  }
  const all = [...lines.values()].sort((x, y) => x.per - y.per);
  let left = money, mp = 0;
  const pick = [];
  for (const m of all) { if (m.cost.v <= left) { pick.push(m); left -= m.cost.v; mp += m.gain; } }
  const out = el.querySelector('.bd-out');
  if (!money) {
    const cheap = all.slice(0, 5);
    out.innerHTML = cheap.length ? `<span class="muted">Cheapest Magical Power right now:</span> ${cheap.map(m => `${nameHTML(m.a)} <span class="muted">${coins(m.per)}/MP</span>`).join(' · ')}` : '';
    return;
  }
  out.innerHTML = pick.length ? `<div><b>+${U.num(mp)} Magical Power</b> for <b>${coins(money - left)}</b> coins (${coins(left)} left), ${pick.length} accessor${pick.length === 1 ? 'y' : 'ies'}:</div>
    <ol class="bd-list">${pick.map(m => `<li>${icon(m.a)} <a href="../codex/#${encodeURIComponent(m.a.id)}">${nameHTML(m.a)}</a> <b>+${m.gain}</b>
      <span class="muted">${coins(m.cost.v)} · ${m.cost.how}${m.from ? ' · upgrades ' + U.esc(m.from.name) : ''}</span></li>`).join('')}</ol>` :
    '<span class="muted">Nothing priced fits in that budget.</span>';
}

function render() {
  const r = analyse();
  renderStats(r);
  renderBudget(r);
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  $('#nextWrap').hidden = st.tab !== 'missing';
  if (st.tab === 'owned') renderOwned(r); else renderMissing(r);
}

/* ---------- events ---------- */
function bind() {
  document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; save(); render(); } });
  const F = { fTier: 'tier', fHow: 'how', sort: 'sort' };
  for (const [id, k] of Object.entries(F)) {
    $('#' + id).value = st.f[k] || '';
    $('#' + id).addEventListener('change', e => { st.f[k] = e.target.value; save(); render(); });
  }
  $('#nextOnly').checked = !!st.f.next;
  $('#nextOnly').addEventListener('change', e => { st.f.next = e.target.checked; save(); render(); });
  $('#showRift').checked = !!st.f.rift;
  $('#showRift').addEventListener('change', e => { st.f.rift = e.target.checked; save(); render(); });
  if ($('#budgetIn')) {
    $('#budgetIn').value = st.budget || '';
    let bt;
    $('#budgetIn').addEventListener('input', e => { clearTimeout(bt); bt = setTimeout(() => { st.budget = e.target.value; save(); render(); }, 200); });
  }
  let qt;
  $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(render, 120); });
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
  extra = { prism: !!(m.rift && m.rift.access && m.rift.access.consumed_prism), highest: acc.highest_magical_power || null };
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
    let tier = mt ? mt[1].replace(' ', '_') : a.tier;
    if (!mt && recomb) tier = TIERS[Math.min(TIERS.indexOf(a.tier) + 1, 5)] || a.tier;
    const cur = bag.get(it.id);
    if (!cur || TIERS.indexOf(tier) > TIERS.indexOf(cur.tier)) bag.set(it.id, { tier, recomb });
  }
  render();
  return `${bag.size} accessories in your Accessory Bag`;
}

/* ---------- start ---------- */
fetch('../data/accessories.json').then(r => r.json()).then(d => {
  all = d.accessories;
  byId = new Map(all.map(a => [a.id, a]));
  bind(); render();
  loadPrices();
  setInterval(() => { if (!document.hidden) loadPrices(); }, 5 * 60e3);
  U.profileBar($('#profileBar'), { what: 'your Accessory Bag', apply: applyProfile });
}).catch(err => { $('#list').innerHTML = '<p class="empty-note">Could not load the accessory list. Try refreshing.</p>'; console.error(err); });
