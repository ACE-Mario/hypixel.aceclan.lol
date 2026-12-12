'use strict';
/* Garden Visitors: live requests from the Hypixel garden API (active_commissions), sacks from the profile,
   the full visitor logbook and milestone progress. Data: ../data/visitors.json (scripts/extract_visitors.py). */

const KEY = 'ace-hypixel.visitors.v1';
const $ = s => document.querySelector(s);
const RAR = ['UNCOMMON', 'RARE', 'LEGENDARY', 'MYTHIC', 'SPECIAL'];
const RCOL = { UNCOMMON: 'a', RARE: '9', LEGENDARY: '6', MYTHIC: 'd', SPECIAL: 'c' };
// Wiki formulas (Garden Visitors > Requests / Rewards). Legendary and up share the top multipliers.
const QTY_MULT = { UNCOMMON: 1, RARE: 1.5, LEGENDARY: 3, MYTHIC: 3, SPECIAL: 3 };
const BRASS_MULT = { UNCOMMON: 1, RARE: 2.4, LEGENDARY: 5, MYTHIC: 5, SPECIAL: 5 };
const ITEM_MULT = { WHEAT: 1, CARROT_ITEM: 3.5, POTATO_ITEM: 3, PUMPKIN: 0.85, SUGAR_CANE: 2, MELON: 4, CACTUS: 1.5, 'INK_SACK:3': 2,
  BROWN_MUSHROOM: 0.95, RED_MUSHROOM: 0.95, NETHER_STALK: 3, MOONFLOWER: 2, DOUBLE_PLANT: 2, WILD_ROSE: 2, MUTTON: 1, PORK: 1, RABBIT: 1 };
const CROP_NAMES = { WHEAT: 'Wheat', CARROT_ITEM: 'Carrot', POTATO_ITEM: 'Potato', PUMPKIN: 'Pumpkin', SUGAR_CANE: 'Sugar Cane',
  MELON: 'Melon Slice', CACTUS: 'Cactus', 'INK_SACK:3': 'Cocoa Beans', BROWN_MUSHROOM: 'Brown Mushroom', RED_MUSHROOM: 'Red Mushroom',
  NETHER_STALK: 'Nether Wart', MOONFLOWER: 'Moonflower', DOUBLE_PLANT: 'Sunflower', WILD_ROSE: 'Wild Rose', MUTTON: 'Raw Mutton',
  PORK: 'Raw Porkchop', RABBIT: 'Raw Rabbit', SEEDS: 'Seeds' };
// Rare drops any visitor can give (wiki "Other Rewards"): never refuse a visitor showing one of these.
const RARE_DROPS = [
  ['Hypercharge Chip', '0.03%', ''], ['Quickdraw Chip', '0.03%', ''], ['Flowering Bouquet', '0.02%', ''], ['Fruit Bowl', '0.002%', ''],
  ['Green Bandana', '0.004%', 'Rare and up'], ['Overgrown Grass', '0.001%', ''],
  ['Brass Dye', '0.00001% to 0.002%', 'higher for rarer visitors'], ['Wild Strawberry Dye', '0.0004%', 'Vincent only'],
];
const KEEP = ['Flowering Bouquet', 'Overgrown Grass', 'Green Bandana', 'Dedication IV', 'Music Rune', 'Space Helmet', 'Cultivating I',
  'Replenish I', 'Delicate V', 'Brass Dye', 'Copper Dye', 'Jungle Key', 'Fruit Bowl', 'Harvest Harbinger', 'Hypercharge Chip', 'Quickdraw Chip',
  'Farming Exp Boost', 'Unfulfilled Jerryseed', "Voter's Badge", 'Wild Strawberry Dye', 'Velvet Top Hat', 'Cashmere Jacket', 'Satin Trousers',
  'Oxford Shoes', 'Carnival Ticket', "Visitors' Gratitude", 'Farming Contest Display', 'Astronaut Minion Skin', 'Fast Food Barn Skin', 'Jelly Garden Greenhouse Skin'];

let st = Object.assign({ tab: 'now', f: { status: '', rarity: '', crop: '', sort: 'name' } }, U.readLS(KEY, {}));
const save = () => U.writeLS(KEY, st);

let D = null;                 // visitors.json
let byKey = new Map();        // normalised name -> visitor
let me = null;                // { level, xp, visits, completed, total, unique, active, sacks, ironman }
let items = {};               // Hypixel items API: id -> { name, tier, npc }

/* ---------- helpers ---------- */
const norm = s => String(s).toLowerCase().replace(/^mayor[ _]/, '').replace(/^the[ _]/, '').replace(/[^a-z0-9]/g, '');
const findVisitor = apiId => byKey.get(norm(apiId)) || null;
const short = n => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : U.num(Math.round(n));
const itemName = id => (items[id] && items[id].name) || CROP_NAMES[id] || U.pretty(String(id).replace(/:\d+$/, ''));
function head(v, size = 32) {
  if (v && v.skin) return `<img class="vh" src="https://mc-heads.net/head/${encodeURIComponent(v.skin)}/${size}" alt="" width="${size}" height="${size}" loading="lazy"
    onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'vh letter',textContent:'${U.esc(v.name.charAt(0))}',style:'width:${size}px;height:${size}px'}))">`;
  const mob = v && v.mob ? { Villager: '🧑‍🌾', Witch: '🧙', Zombie: '🧟', Skeleton: '💀', Enderman: '👾', Blaze: '🔥', Creeper: '💥',
    PigZombie: '🐷', Slime: '🟢', Spider: '🕷️', Wolf: '🐺', Pig: '🐖', Sheep: '🐑', Cow: '🐄', Chicken: '🐔', Horse: '🐎' }[v.mob] : null;
  return `<span class="vh letter" style="width:${size}px;height:${size}px">${mob || U.esc((v ? v.name : '?').charAt(0))}</span>`;
}
const rarity = r => U.named(RCOL[r] || 'f', U.pretty(r));
const keeps = v => (v ? v.bonus : []).filter(b => KEEP.some(k => b.toLowerCase().includes(k.toLowerCase())));

function gardenLevel(xp) {
  let lvl = 0, need = 0;
  for (let i = 0; i < D.gardenXp.length; i++) {
    if (xp < need + D.gardenXp[i]) return { lvl: Math.max(1, lvl), into: xp - need, next: D.gardenXp[i] };
    need += D.gardenXp[i]; lvl = i + 1;
  }
  return { lvl: Math.min(lvl, D.gardenXp.length), into: 0, next: 0, max: true };
}
/** Raw crops (or items) you already have toward `id`, counting every compacted form in your sacks. */
function haveRaw(base) {
  if (!me || !me.sacks) return null;
  let n = +me.sacks[base] || 0;
  for (const [id, [b, per]] of Object.entries(D.raw)) if (b === base) n += (+me.sacks[id] || 0) * per;
  return n;
}
function brassEstimate(req, rar) {
  const im = ITEM_MULT[req.original_item];
  if (!im) return null;
  const base = req.original_amount / (im * QTY_MULT[rar]);
  return Math.max(2, Math.round(1.3 * base * BRASS_MULT[rar] / (2000 * im)));
}
function status(v) {
  if (!me) return '';
  const k = v.apiId;
  if (me.level < v.level) return 'locked';
  if ((me.completed[k] || 0) > 0) return 'served';
  if ((me.visits[k] || 0) > 0) return 'visited';
  return 'never';
}

/* ---------- stats + level ---------- */
function stats() {
  const n = D.visitors.length;
  if (!me) {
    $('#stats').innerHTML = `<div class="stat"><div class="k">Visitors in SkyBlock</div><div class="v">${n}</div></div>`;
    return;
  }
  const g = gardenLevel(me.xp);
  $('#glevel').textContent = g.lvl;
  $('#glevelInfo').textContent = g.max ? 'Max level' : `${U.num(Math.floor(g.into))} / ${U.num(g.next)} XP to ${g.lvl + 1}`;
  const nextOf = (list, have) => list.find(t => t.need > have);
  const nu = nextOf(D.milestones.unique, me.unique), na = nextOf(D.milestones.accepted, me.total);
  const pct = (a, b) => Math.min(100, a / Math.max(1, b) * 100).toFixed(1);
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Unique visitors served</div><div class="v">${me.unique} <small class="muted">/ ${n}</small></div>
      <div class="bar ${me.unique >= n ? 'full' : ''}"><span style="width:${pct(me.unique, n)}%"></span></div>
      <div class="hint">${nu ? `Milestone ${nu.tier} at ${U.num(nu.need)}` : 'Every milestone done'}</div></div>
    <div class="stat"><div class="k">Offers accepted</div><div class="v">${U.num(me.total)}</div>
      ${na ? `<div class="bar"><span style="width:${pct(me.total, na.need)}%"></span></div><div class="hint">Milestone ${na.tier} at ${U.num(na.need)}</div>` : '<div class="hint">Every milestone done</div>'}</div>
    <div class="stat"><div class="k">Never visited you</div><div class="v">${D.visitors.filter(v => status(v) === 'never').length}</div>
      <div class="hint">${D.visitors.filter(v => status(v) === 'locked').length} more need a higher Garden level</div></div>
    <div class="stat"><div class="k">Visited, never accepted</div><div class="v">${D.visitors.filter(v => status(v) === 'visited').length}</div>
      <div class="hint">Accept these next time for the unique milestone</div></div>`;
}

/* ---------- Waiting now ---------- */
function nowHTML() {
  if (!U.login()) return `<p class="empty-note">Log in to see the visitors waiting in your Garden and what they want. <a href="../?login">Log in</a></p>`;
  if (!me) return `<p class="empty-note">Loading your Garden…</p>`;
  const act = Object.entries(me.active || {}).sort((a, b) => (a[1].position || 0) - (b[1].position || 0));
  if (!act.length) return `<p class="empty-note">No visitors are waiting in your Garden right now (or the API hasn't caught up yet: it's a few minutes behind the game).</p>`;

  const list = new Map();   // shopping list: original_item -> { need, visitors[] }
  const cards = act.map(([id, c]) => {
    const v = findVisitor(id) || { name: U.pretty(id), rarity: 'UNCOMMON', bonus: [], level: 1, apiId: id };
    const reqs = (c.requirement || []).filter(r => r && (r.original_item || r.item));
    let brass = 0, brassKnown = true, npc = 0, npcKnown = true, ready = true;
    const rows = reqs.map(r => {
      const raw = r.original_item || r.item, amt = +r.original_amount || +r.amount || 0;
      const e = list.get(raw) || { need: 0, visitors: [] };
      e.need += amt; e.visitors.push(v.name); list.set(raw, e);
      const b = brassEstimate({ original_item: raw, original_amount: amt }, v.note ? 'RARE' : v.rarity);
      if (b === null) brassKnown = false; else brass += b;
      const p = items[raw] && items[raw].npc;
      if (p) npc += p * amt; else npcKnown = false;
      const have = haveRaw(raw);
      if (have === null || have < amt) ready = false;
      const showItem = r.item && r.item !== raw;
      return `<tr><td><b>${U.num(r.amount || amt)}×</b> ${U.esc(itemName(r.item || raw))}
          ${showItem ? `<div class="hint">= ${U.num(amt)} ${U.esc(itemName(raw))}</div>` : ''}</td>
        <td class="num">${have === null ? '<span class="muted">?</span>' : have >= amt ? '<span class="ok">✔ have</span>'
          : `<span class="bad">need ${short(amt - have)}</span><div class="hint">${short(have)} in sacks</div>`}</td></tr>`;
    }).join('');
    const firstTime = !(me.completed[id] > 0);
    const k = keeps(v);
    const extra = (c.extra_rewards || []).map(x => Object.values(x).map(itemName).join(', ')).filter(Boolean);
    const flags = [
      firstTime ? `<span class="chip best" title="Accepting counts toward the Unique Visitors Served milestone">★ First time: don't refuse</span>` : '',
      k.length ? `<span class="chip keep" title="This visitor can give a reward worth keeping">♦ Can give ${U.esc(k.join(', '))}</span>` : '',
      ready ? '<span class="chip ok">Ready to accept</span>' : '',
    ].join('');
    return `<article class="vcard ${ready ? 'ready' : ''}">
      <header>${head(v, 40)}<div><h3>${U.esc(v.name)}</h3><div class="hint">${rarity(v.rarity)}${v.note ? ` · ${U.esc(v.note)}` : ''} ·
        visited ${U.num(me.visits[id] || 0)}×, accepted ${U.num(me.completed[id] || 0)}×</div></div></header>
      ${flags ? `<div class="chips">${flags}</div>` : ''}
      <table class="table mini"><tbody>${rows || '<tr><td class="muted">Open them in game to see the request.</td></tr>'}</tbody></table>
      <div class="vfoot">
        ${brassKnown && reqs.length ? `<span title="Wiki formula; the menu shows the exact amount">≈ <b>${brass}</b> Brass</span>` : ''}
        ${npcKnown && npc ? `<span title="What the items would sell to an NPC for: your cost on Ironman">${short(npc)} coins at NPC${brassKnown && brass ? ` · ${short(npc / brass)} per Brass` : ''}</span>` : ''}
        ${extra.length ? `<span>+ ${U.esc(extra.join(', '))}</span>` : ''}
      </div>
      ${v.bonus && v.bonus.length ? `<div class="hint">Bonus: ${U.esc(v.bonus.join(' · '))}</div>` : ''}
    </article>`;
  });

  const shop = [...list.entries()].map(([id, e]) => ({ id, ...e, have: haveRaw(id) }));
  const shopHTML = `<h3 class="sub">Shopping list</h3>
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Item</th><th class="num">Needed</th><th class="num">In sacks</th><th class="num">Still to farm</th><th>For</th></tr></thead>
      <tbody>${shop.map(s => `<tr><td>${U.esc(itemName(s.id))}</td><td class="num">${U.num(s.need)}</td>
        <td class="num">${s.have === null ? '?' : U.num(s.have)}</td>
        <td class="num">${s.have === null ? '?' : s.have >= s.need ? '<span class="ok">✔</span>' : `<b>${U.num(s.need - s.have)}</b>`}</td>
        <td class="hint">${U.esc([...new Set(s.visitors)].join(', '))}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint">Sacks count every compacted form (an Enchanted Hay Bale counts as 1,296 Wheat), so you may still need to craft it down or up. ${me.sacks ? '' : 'Your sacks couldn\'t be read, so "have" is unknown.'} Items in your inventory or storage aren't in the API: the mod's visitor panel counts those too.</p>`;
  return `<div class="vgrid">${cards.join('')}</div>${shopHTML}`;
}

/* ---------- Logbook ---------- */
function matches(v) {
  const q = ($('#q').value || '').trim().toLowerCase();
  if (q && ![v.name, ...v.wants, ...v.bonus, ...v.req].join(' ').toLowerCase().includes(q)) return false;
  if (st.f.rarity && v.rarity !== st.f.rarity) return false;
  if (st.f.crop && !(v.crops || []).includes(st.f.crop) && !v.wants.some(w => w.includes(st.f.crop))) return false;
  const s = status(v);
  if (st.f.status === 'unserved' && (s === 'served' || !me)) return false;
  if (st.f.status && st.f.status !== 'unserved' && s !== st.f.status) return false;
  return true;
}
const sorters = {
  name: (a, b) => a.name.localeCompare(b.name),
  rarity: (a, b) => RAR.indexOf(b.rarity) - RAR.indexOf(a.rarity) || a.name.localeCompare(b.name),
  level: (a, b) => a.level - b.level || a.name.localeCompare(b.name),
  visits: (a, b) => ((me && me.visits[b.apiId]) || 0) - ((me && me.visits[a.apiId]) || 0) || a.name.localeCompare(b.name),
  accepted: (a, b) => ((me && me.completed[b.apiId]) || 0) - ((me && me.completed[a.apiId]) || 0) || a.name.localeCompare(b.name),
};
const STATUS = { never: ['Never visited', ''], visited: ['Not accepted yet', 'best'], served: ['Served', 'ok'], locked: ['Needs Garden ', 'req'] };
function bookHTML() {
  const rows = D.visitors.filter(matches).sort(sorters[st.f.sort] || sorters.name);
  $('#count').textContent = `${rows.length} of ${D.visitors.length} visitors${me ? '' : ' · log in to see which ones you have served'}`;
  if (!rows.length) return '<p class="empty-note">No visitor matches.</p>';
  return `<div class="table-wrap"><table class="table vbook">
    <thead><tr><th>Visitor</th><th>Needs</th><th>Wants</th><th>Bonus rewards</th>${me ? '<th class="num">Visits</th><th class="num">Accepted</th>' : ''}</tr></thead>
    <tbody>${rows.map(v => {
      const s = status(v), S = STATUS[s];
      const k = keeps(v);
      return `<tr class="${s === 'served' ? 'done' : ''}">
        <td><div class="item-cell">${head(v, 28)}<div><b>${U.esc(v.name)}</b><div class="hint">${rarity(v.rarity)}${v.note ? ` · ${U.esc(v.note)}` : ''}</div>
          ${S ? `<span class="chip ${S[1]}">${S[0]}${s === 'locked' ? v.level : ''}</span>` : ''}</div></div></td>
        <td class="hint">${v.level > 1 ? `Garden ${v.level}` : ''}${v.req.length ? (v.level > 1 ? '<br>' : '') + v.req.map(U.esc).join('<br>') : v.level > 1 ? '' : '–'}</td>
        <td>${v.wants.map(U.esc).join('<br>') || '–'}</td>
        <td>${v.bonus.length ? v.bonus.map(b => k.includes(b) ? `<span class="keep-text">♦ ${U.esc(b)}</span>` : U.esc(b)).join('<br>') : '<span class="muted">–</span>'}</td>
        ${me ? `<td class="num">${U.num(me.visits[v.apiId] || 0)}</td><td class="num">${U.num(me.completed[v.apiId] || 0)}</td>` : ''}
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

/* ---------- Rewards ---------- */
function rewardsHTML() {
  const tiers = (list, have, what) => `<div class="table-wrap"><table class="table mini">
    <thead><tr><th>Tier</th><th class="num">${what}</th><th>Rewards</th></tr></thead>
    <tbody>${list.map(t => `<tr class="${me && have >= t.need ? 'done' : ''}"><td>${t.tier}${me && have >= t.need ? ' ✔' : ''}</td>
      <td class="num">${U.num(t.need)}</td><td class="hint">${U.esc(t.rewards.join(' · '))}</td></tr>`).join('')}</tbody></table></div>`;
  return `<div class="cols2">
    <div><h3 class="sub">Rare drops from any visitor</h3>
      <div class="table-wrap"><table class="table mini"><thead><tr><th>Reward</th><th class="num">Chance</th><th>Only from</th></tr></thead>
      <tbody>${RARE_DROPS.map(r => `<tr><td class="keep-text">♦ ${U.esc(r[0])}</td><td class="num">${r[1]}</td><td class="hint">${U.esc(r[2])}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">The visitor's menu shows the drop if it rolled: never refuse a visitor offering one. Charming a visitor with a Carrot-Colored Vinyl Set gives 1.5× Brass,
        3× the chance of these, and a Visitors' Gratitude on their next visit. Every accepted visitor also gives 5 Bits and has a 75% chance to leave 2 to 5 Brass in the Fungal Tip Jar.</p>
      <h3 class="sub">How much they ask for</h3>
      <p class="hint">Crops asked for = a random base amount for your Garden level × the crop's multiplier × the visitor's rarity (Uncommon 1, Rare 1.5, Legendary and up 3).
        Brass is roughly 1.3 × base ÷ (2,000 × crop multiplier) × rarity (1, 2.4, 5), at least 2. Rarer visitors ask for more but pay far more Brass per crop.</p>
    </div>
    <div><h3 class="sub">Unique visitors served${me ? ` <small class="muted">(${me.unique})</small>` : ''}</h3>${tiers(D.milestones.unique, me ? me.unique : 0, 'Visitors')}
      <h3 class="sub">Offers accepted${me ? ` <small class="muted">(${U.num(me.total)})</small>` : ''}</h3>${tiers(D.milestones.accepted, me ? me.total : 0, 'Offers')}</div>
  </div>`;
}

/* ---------- render ---------- */
function render() {
  stats();
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== st.tab; });
  $('#nNow').textContent = me ? Object.keys(me.active || {}).length : 0;
  $('#nBook').textContent = me ? `${me.unique}/${D.visitors.length}` : D.visitors.length;
  if (st.tab === 'now') $('#now').innerHTML = nowHTML();
  if (st.tab === 'book') $('#book').innerHTML = bookHTML();
  if (st.tab === 'rewards') $('#rewards').innerHTML = rewardsHTML();
}

function bind() {
  $('#fRarity').innerHTML += RAR.map(r => `<option value="${r}">${U.pretty(r)}</option>`).join('');
  const crops = [...new Set(D.visitors.flatMap(v => v.crops || []))].filter(c => Object.values(CROP_NAMES).includes(c) || /^(Cropie|Squash|Fermento)$/.test(c)).sort();
  $('#fCrop').innerHTML += crops.map(c => `<option>${U.esc(c)}</option>`).join('');
  document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; save(); render(); } });
  for (const [id, k] of Object.entries({ fStatus: 'status', fRarity: 'rarity', fCrop: 'crop', sort: 'sort' })) {
    $('#' + id).value = st.f[k] || '';
    $('#' + id).addEventListener('change', e => { st.f[k] = e.target.value; save(); render(); });
  }
  let qt;
  $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(render, 150); });
  const fromHash = () => { const h = (location.hash || '').slice(1); if (['now', 'book', 'rewards'].includes(h) && h !== st.tab) { st.tab = h; save(); render(); } };
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

async function load(force) {
  const [p, g] = await Promise.all([U.myProfile(force), U.myGarden(force)]);
  return { at: Math.min(p.at, g.at), member: p.member, profile: p.profile, garden: g.garden };
}
function apply(d) {
  const cd = d.garden.commission_data || {};
  const sacks = (d.member.inventory && d.member.inventory.sacks_counts) || null;
  me = {
    xp: +d.garden.garden_experience || 0, visits: cd.visits || {}, completed: cd.completed || {},
    total: +cd.total_completed || 0, unique: +cd.unique_npcs_served || 0, active: d.garden.active_commissions || {}, sacks,
  };
  me.level = gardenLevel(me.xp).lvl;
  // match API ids (e.g. "fear_mongerer") to visitors by name
  for (const id of new Set([...Object.keys(me.visits), ...Object.keys(me.active)])) { const v = findVisitor(id); if (v) v.apiId = id; }
  render();
  const n = Object.keys(me.active).length;
  if (!d.garden.garden_experience && !cd.total_completed) return 'No Garden found on this profile yet';
  return `${n} visitor${n === 1 ? '' : 's'} waiting · ${me.unique} unique served`;
}

fetch('../data/visitors.json').then(r => r.json()).then(d => {
  D = d;
  for (const v of D.visitors) { v.apiId = v.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); byKey.set(norm(v.name), v); }
  bind(); render();
  // names, rarities and NPC sell prices (public, no key)
  U.hypixel('/v2/resources/skyblock/items').then(j => {
    for (const i of j.items || []) items[i.id] = { name: U.plain(i.name || ''), tier: i.tier, npc: i.npc_sell_price || 0 };
    render();
  }).catch(e => console.warn('items', e));
  U.profileBar($('#profileBar'), { what: 'your Garden visitors', load, apply });
}).catch(err => { $('#now').innerHTML = '<p class="empty-note">Could not load the visitor list. Try refreshing.</p>'; console.error(err); });
