'use strict';
/* Sack Space: missing sacks, full items and the cheapest upgrades. The maths lives in engine.js (SackEngine); prices
   use the Talisman page's cost engine (MPEngine.makeCoster). Web twin of the mod's /jerry missing sacks.
   Which sacks you have: member.inventory.bag_contents.sacks_bag (the Sack of Sacks; its length is your unlocked
   slots) and sacks in your inventory. What's in them: member.inventory.sacks_counts. */

const E = window.SackEngine, MP = window.MPEngine;
const KEY = 'ace-hypixel.sacks.v1';
const $ = s => document.querySelector(s);

let st = Object.assign({ tab: 'missing', mode: '' }, U.readLS(KEY, {}));
const save = () => U.writeLS(KEY, st);

let M = null, recipes = {}, names = {}, bazaar = null, lbin = null, coster = null;
let mine = null;     // { owned, stored, elsewhere, slots, inBag, sizeLvl, gameMode } from the profile
let problem = '';    // why the sacks aren't known

/* ---------- helpers ---------- */
const iron = () => (st.mode || (mine && mine.gameMode ? 'ironman' : mine ? 'coins' : 'ironman')) === 'ironman';
function nameOf(id) {
  const n = names[E.codexId(id)];
  if (id === MP.COIN) return 'Coins';
  if (MP.isCurrency(id)) return MP.CURRENCY_NAMES[id] || U.pretty(id.replace(/^SKYBLOCK_/, ''));
  return n ? U.plain(String(Array.isArray(n) ? n[n.length - 1] : n)) : U.pretty(id.replace(/;.*/, ''));
}
const coins = n => n >= 1e9 ? (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M'
  : n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : U.num(Math.round(n));
const codex = id => '../codex/#' + encodeURIComponent(E.codexId(id));
const icon = id => `<img class="sk-ic" src="../icons/${encodeURIComponent(E.codexId(id).replace(/;.*/, ''))}.png" alt="" width="32" height="32" loading="lazy" onerror="this.style.visibility='hidden'">`;
const nameCell = (id, name, sub) => `<div class="sk-name">${icon(id)}<div><a href="${codex(id)}" title="Open in the Codex">${U.esc(name)}</a><div class="hint">${sub}</div></div></div>`;
const have = id => mine ? (mine.have[id] || 0) : 0;

/** Into the craft planner: the sack itself when it's crafted from nothing you have, else the list of what's left. */
function planLink(id, way) {
  if (!way || !way.ins.length) return '';
  const craft = way.how === 'Craft' && !way.uses.length;
  const url = craft ? `../ironman/?item=${encodeURIComponent(id)}&qty=1`
    : `../ironman/?items=${encodeURIComponent(way.ins.map(([i, n]) => i + ':' + Math.ceil(n)).join(','))}&name=${encodeURIComponent(nameOf(id))}`;
  return `<a class="btn small" href="${url}" title="${craft ? 'Plan this sack from raw materials' : 'Plan what this takes'}">+ Craft plan</a>`;
}
function costCell(w, met) {
  if (!w) return '<span class="muted">No known way to get it</span>';
  const mats = w.ins.map(([id, n]) => {
    const h = have(id), q = Math.ceil(n);
    return `${U.num(q)} ${U.esc(nameOf(id))}${mine && !MP.isCurrency(id) && id !== MP.COIN ? (h >= q ? ' <span class="covered">✓</span>' : h ? ` <span class="muted">(have ${U.num(h)})</span>` : '') : ''}`;
  }).join(', ');
  const c = w.cost, hints = [w.how];
  if (c && c.grind + (iron() ? 0 : c.coins) >= 1 && w.ins.some(([id]) => id !== MP.COIN)) hints.push(iron() ? `materials worth ≈${coins(c.grind)}` : `≈${coins(c.v)} coins`);
  if (w.uses.length) hints.push(`your ${U.esc(nameOf(w.uses[0]))} goes in`);
  const req = w.req ? ` <span class="chip req" title="${met === false ? "You don't have this yet" : 'Needed for the recipe'}">🔒 ${U.esc(w.req)}</span>` : '';
  return `${mats || 'Free'}<div class="hint">${hints.join(' · ')}${req}</div>`;
}

/* ---------- prices ---------- */
// Recipes write INK_SACK-3 where the Bazaar writes INK_SACK:3
const aliased = p => { for (const k of Object.keys(p)) if (k.includes(':')) p[k.replace(/:/g, '-')] = p[k]; return p; };
function rebuildCoster() {
  coster = (bazaar || lbin) ? MP.makeCoster({ mode: iron() ? 'ironman' : 'coins', prices: { bazaar, lbin }, recipes }) : null;
}
function loadPrices() {
  const a = U.hypixel('/v2/skyblock/bazaar').then(j => { bazaar = aliased(j.products || {}); }).catch(() => { bazaar = bazaar || {}; });
  const b = fetch('https://lb.tricked.pro/lowestbins').then(r => r.json()).then(j => { lbin = j; }).catch(() => { lbin = lbin || {}; });
  return Promise.all([a, b]).then(() => { rebuildCoster(); render(); });
}

/* ---------- render ---------- */
function analyse() {
  return E.analyse(M, Object.assign({
    recipes: id => (recipes[id] || []).map(r => ({ type: r.type, ins: MP.inputsOf(r), req: r.req })),
    unit: id => coster ? coster(id) : null,
  }, mine || { owned: null }));
}
const hit = (q, ...t) => !q || q.split(/\s+/).every(w => t.join(' ').toLowerCase().includes(w));
const table = (head, rows) => `<div class="table-wrap"><table class="table sk-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const holds = f => f.prefix ? 'Every rune' : f.items.slice(0, 4).map(nameOf).join(', ') + (f.items.length > 4 ? ` and ${f.items.length - 4} more` : '');

function missingRows(r, q) {
  return r.missing.filter(x => hit(q, x.sack.name, ...x.family.items.map(nameOf))).map(x => `<tr>
    <td>${nameCell(x.sack.id, x.sack.name, U.esc(holds(x.family)))}</td>
    <td>${x.have ? `<b>You have it</b><div class="hint">Your ${U.esc(x.have.name)} is in storage: put it in your Sack of Sacks</div>` : costCell(x.way, x.met)}</td>
    <td class="sk-adds">${U.num(x.adds)} <small class="muted">${x.family.pool ? 'per gem type' : 'of each'}</small>${x.waiting ? `<div class="hint">${x.waiting} item${x.waiting > 1 ? 's' : ''} waiting in storage</div>` : ''}</td>
    <td class="sk-act">${x.have ? '' : planLink(x.sack.id, x.way)}</td></tr>`);
}
function fillRows(r, q) {
  return r.fills.filter(x => hit(q, nameOf(x.item), ...x.families.map(f => f.name))).map(x => {
    const open = x.item, nm = x.key === x.item ? nameOf(x.item) : U.pretty(x.key.replace(/_GEM$/, '')) + ' Gemstones';
    const fam = x.families.map(f => f.name).join(' or ');
    if (x.kind === 'wait') {
      const miss = r.missing.filter(m => x.families.includes(m.family))[0], up = r.upgrades.filter(u => x.families.includes(u.family))[0], to = miss || up;
      return `<tr><td>${nameCell(open, nm, U.esc(fam))}</td><td><b>${U.num(x.n)}</b> in storage<div class="hint">No sack of yours holds it</div></td>
        <td>${to ? U.esc(to.sack.name) : ''}</td><td class="sk-act">${to && !to.have ? planLink(to.sack.id, to.way) : ''}</td></tr>`;
    }
    const up = r.upgrades.filter(u => x.families.includes(u.family))[0];
    return `<tr><td>${nameCell(open, nm, U.esc(fam))}</td>
      <td class="sk-fill ${x.kind}"><b>${x.kind === 'full' ? 'Full' : Math.floor(x.pct * 100) + '%'}</b> ${U.num(x.n)} / ${x.approx ? '≈' : ''}${U.num(x.cap)}
        <div class="bar ${x.pct >= 1 ? 'full' : ''}"><span style="width:${Math.min(100, x.pct * 100).toFixed(1)}%"></span></div>${x.elsewhere ? `<div class="hint">${U.num(x.elsewhere)} more in storage</div>` : ''}</td>
      <td>${up ? `${U.esc(up.sack.name)} <span class="sk-adds">+${U.num(up.adds)}</span>` : ''}</td>
      <td class="sk-act">${up ? planLink(up.sack.id, up.way) : ''}</td></tr>`;
  });
}
function upgradeRows(r, q) {
  const what = { size: x => `From your ${U.esc(x.from.name)}`, pocket: x => `Goes in your ${U.esc(x.from.name)} (${x.pss} of ${M.data.pocket.max} in it)`,
    copy: () => 'A second one: the two add up, and it takes a slot' };
  return r.upgrades.filter(x => hit(q, x.sack.name, x.family.name)).map(x => `<tr>
    <td>${nameCell(x.sack.id, x.sack.name, what[x.kind](x))}</td>
    <td>${x.have ? '<b>You have one</b><div class="hint">It\'s in your storage</div>' : costCell(x.way, x.met)}</td>
    <td class="sk-adds">+${U.num(x.adds)} <small class="muted">${x.family.pool ? 'per gem type' : 'of each'}</small>${x.tight ? `<div class="hint">${x.tight} full or nearly full</div>` : ''}</td>
    <td class="sk-act">${x.have ? '' : planLink(x.sack.id, x.way)}</td></tr>`);
}

function render() {
  if (!M) return;
  const r = analyse(), q = $('#q').value.trim().toLowerCase();
  document.querySelectorAll('.tab').forEach(b => { b.classList.toggle('on', b.dataset.tab === st.tab); b.setAttribute('aria-selected', b.dataset.tab === st.tab); });
  const full = r.fills.filter(x => x.kind === 'full').length, near = r.fills.filter(x => x.kind === 'near').length, wait = r.fills.length - full - near;
  $('#nMissing').textContent = r.known ? r.missing.length : '–';
  $('#nFills').textContent = r.known ? full + near : '–';
  $('#nUpgrades').textContent = r.known ? r.upgrades.length : '–';
  $('#mode').textContent = iron() ? 'Prices: Ironman' : 'Prices: Coins';
  $('#mode').title = iron() ? 'Materials ranked by what they would sell for, as a measure of effort. Click to count Bazaar and Auction prices instead.' : 'Bazaar and Auction prices. Click for Ironman: no buying.';
  $('#slots').textContent = mine && mine.slots ? `${mine.inBag}/${mine.slots}` : '–';
  $('#slotsInfo').textContent = !mine || !mine.slots ? '' : mine.inBag >= mine.slots ? 'No free slots: swap or upgrade' : `${mine.slots - mine.inBag} free slot${mine.slots - mine.inBag === 1 ? '' : 's'}`;
  $('#stats').innerHTML = !r.known ? '' : [['Kinds of sack', `${r.kinds - r.missing.length - r.covered} <small class="muted">/ ${r.kinds - r.covered}</small>`, r.covered ? `${r.covered} more held by a sack you have` : ''],
    ['Full', full, 'Extra goes to your inventory'], ['Nearly full', near, 'At 90% or more'], ['Waiting in storage', wait, 'Items no sack of yours holds']]
    .map(([k, v, h]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="hint">${h}</div></div>`).join('');
  if (!r.known) {
    $('#note').textContent = '';
    $('#list').innerHTML = `<p class="hint">${U.esc(problem || 'Log in to see which sacks you have. They are read from your profile.')}</p>`;
    return;
  }
  const size = mine.sizeLvl ? ` Your Sack Size attribute (level ${mine.sizeLvl}) is counted as +${mine.sizeLvl}%, so capacities are marked ≈.` : '';
  const view = {
    missing: [['Sack', 'What it takes', 'Holds', ''], missingRows, 'Cheapest first. Locked recipes are marked 🔒.', 'You have every kind of sack.'],
    fills: [['Item', 'In your sacks', 'More space', ''], fillRows, 'Fullest first, then things in your chests and backpacks that no sack of yours holds.' + size, 'Nothing is close to full.'],
    upgrades: [['Upgrade', 'What it takes', 'Adds', ''], upgradeRows, 'Cheapest first: materials and coins, then bits and other currencies. Second sacks and Pocket Sack-in-a-Sacks show only for your biggest sacks that are filling up.', 'Every sack you have is the biggest size, and none is filling up.'],
  }[st.tab];
  const rows = view[1](r, q);
  $('#note').textContent = view[2];
  $('#list').innerHTML = rows.length ? table(view[0], rows) : `<p class="hint">${q ? 'Nothing matches.' : view[3]}</p>`;
}

/* ---------- from the logged-in profile ---------- */
async function applyProfile(d) {
  const inv = d.member.inventory, bags = inv && inv.bag_contents, sb = bags && bags.sacks_bag;
  mine = null;
  if (!inv || (!inv.sacks_counts && !inv.inv_contents)) {
    problem = "Your Inventory API is off, so your sacks can't be read. Turn it on in SkyBlock Menu → Settings → API Settings.";
    render();
    return problem;
  }
  const read = async b => { try { return b && b.data ? await U.nbtItems(b.data) : []; } catch (e) { console.warn('Skipped unreadable storage', e); return null; } };
  const bag = sb ? await read(sb) : null;
  const elsewhere = {}, onYou = [], all = {};
  const add = (o, id, n) => { o[id] = (o[id] || 0) + n; };
  for (const b of [inv.inv_contents, inv.ender_chest_contents, inv.personal_vault_contents, ...Object.values(inv.backpack_contents || {})]) {
    for (const it of await read(b) || []) {
      const id = E.norm(it.id);
      add(all, id, it.count);
      if (b === inv.inv_contents && M.sacks.has(id)) onYou.push(it); else add(elsewhere, id, it.count);
    }
  }
  for (const [id, n] of Object.entries(inv.sacks_counts || {})) add(all, E.norm(id), n);
  const toSack = it => {
    const m = /Capacity: ([\d,]+)/.exec((it.lore || []).map(l => U.plain(l)).join('\n'));
    return { id: it.id, pss: it.ea.sack_pss || 0, cap: m ? +m[1].replace(/,/g, '') : 0 };
  };
  const fused = ((d.member.attributes || {}).stacks || {})[M.data.size.stack] || 0;
  const common = { stored: inv.sacks_counts || {}, elsewhere, have: all, gameMode: d.profile.game_mode || '', sizeLvl: E.sizeLevel(M, fused) };
  if (!bag) {
    problem = "Hypixel didn't send your Sack of Sacks, so which sacks you have isn't known. In the mod, open /sacks → Sack of Sacks once instead.";
    mine = Object.assign(common, { owned: null, slots: 0, inBag: 0 });
  } else {
    problem = '';
    const inBag = bag.filter(it => M.sacks.has(it.id));
    mine = Object.assign(common, { owned: [...inBag, ...onYou].map(toSack), slots: bag.slots || 0, inBag: bag.length });
  }
  rebuildCoster();
  render();
  return bag ? `${bag.length} sacks read` : problem;
}

/* ---------- start ---------- */
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { st.tab = b.dataset.tab; save(); render(); }));
$('#q').addEventListener('input', render);
$('#mode').addEventListener('click', () => { st.mode = iron() ? 'coins' : 'ironman'; save(); rebuildCoster(); render(); });
Promise.all(['sacks', 'recipes'].map(f => fetch(`../data/${f}.json`).then(r => r.json()))).then(([s, r]) => {
  M = E.model(s); recipes = r.items || {}; names = r.names || {};
  render();
  loadPrices();
  U.profileBar($('#profileBar'), { what: 'your sacks', apply: applyProfile });
}).catch(e => { console.error(e); $('#list').innerHTML = '<p class="hint">Couldn\'t load the sack data. Reload the page to try again.</p>'; });
