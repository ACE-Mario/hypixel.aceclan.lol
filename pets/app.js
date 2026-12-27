'use strict';
/* Pet Score: your score and Magic Find, and every way to raise it (new pets, rarity upgrades, levelling to max).
   The rules live in engine.js (PetEngine); costs use the Talisman page's cost engine (MPEngine.makeCoster) with the
   Craft Planner's Ironman / Coins setting (Craft.mode). Web twin of the mod's /jerry pets.
   Your pets: member.pets_data.pets from the Hypixel profile API (every pet, with its XP, even without the Inventory API). */

const E = window.PetEngine, MP = window.MPEngine;
const KEY = 'ace-hypixel.pets.v1';
const $ = s => document.querySelector(s);

let st = Object.assign({ tab: 'new' }, U.readLS(KEY, {}));
const save = () => U.writeLS(KEY, st);

let D = null;            // data/pet_score.json
let recipes = {}, names = {};
let bazaar = null, lbin = null, coster = null;
let pets = null;         // member.pets_data.pets, or null until a profile is read
let result = null;       // the last PetEngine.analyse()

/* ---------- small helpers ---------- */
const iron = () => Craft.mode.get() === 'ironman';
const RCOL = ['f', 'a', '9', '5', '6', 'd'];   // Minecraft colour code per rarity, Common first
const rarityName = t => U.pretty(D.rarity[t]);
const rarityChip = t => U.named(RCOL[t], rarityName(t));
const petId = (type, t) => type + ';' + t;
const codex = id => '../codex/#' + encodeURIComponent(id);
const icon = type => `<img class="pt-ic" src="../icons/PET_${encodeURIComponent(type)}.png" alt="" width="32" height="32" loading="lazy" onerror="this.style.visibility='hidden'">`;
const coins = n => n >= 1e9 ? (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M'
  : n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : U.num(Math.round(n));
/** "7 days", "3 h", "45 min": how long Kat takes. */
const wait = s => s >= 86400 ? `${+(s / 86400).toFixed(1)} day${s >= 172800 ? 's' : ''}` : s >= 3600 ? `${+(s / 3600).toFixed(1)} h` : `${Math.max(1, Math.round(s / 60))} min`;

function nameOf(id) {
  if (id === MP.COIN) return 'Coins';
  if (MP.isCurrency(id)) return MP.CURRENCY_NAMES[id] || U.pretty(id.replace(/^SKYBLOCK_/, ''));
  const n = names[id];
  return n ? U.plain(String(Array.isArray(n) ? n[n.length - 1] : n)) : U.pretty(id.replace(/;.*/, ''));
}

/* ---------- prices (same as Sack Space and the Talisman Tracker) ---------- */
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

/* ---------- what a step takes ---------- */

/** Into the craft planner: the pet itself when the planner can make it whole, else the list of what Kat wants. */
function planLink(s) {
  const w = s.way;
  if (!w || !E.MADE[w.type] || !w.ins.length) return '';
  const id = petId(s.type, s.to);
  const url = w.type !== 'kat'
    ? `../ironman/?item=${encodeURIComponent(id)}&qty=1`
    : `../ironman/?items=${encodeURIComponent(w.ins.filter(([i]) => i !== MP.COIN).map(([i, n]) => i + ':' + Math.ceil(n)).join(','))}&name=${encodeURIComponent(s.name + ' to ' + rarityName(s.to))}`;
  return `<a class="btn small" href="${url}" title="${w.type === 'kat' ? 'Plan what Kat wants for it' : 'Plan this pet from raw materials'}">+ Craft plan</a>`;
}

/** The "What it takes" cell: materials, then how, roughly what it's worth, and how long Kat takes. */
function wayCell(s) {
  const w = s.way;
  if (s.kind === 'level') {
    const b = result.rows.find(r => r.type === s.type).best;
    return `Level ${b.level} → ${E.maxLevel(D, s.type)}: <b>${U.num(Math.ceil(s.xpLeft))}</b> pet XP to go
      <div class="bar"><span style="width:${Math.min(100, s.part * 100).toFixed(1)}%"></span></div>
      <div class="hint">${(s.part * 100).toFixed(1)}% of the way. Equip it while you grind its skill, or use Pet Exp Boosts and Kat's Pet Candy.</div>`;
  }
  if (!w) return `<span class="muted">No known way to get it in the item data. Its <a href="${codex(petId(s.type, s.to))}">Codex page</a> may say more.</span>`;
  if (E.FIND[w.type]) {
    const where = !w.mob ? '' : w.mobId ? `<a href="${codex(w.mobId)}">${U.esc(w.mob)}</a>` : U.esc(w.mob);
    return `${U.esc(w.how)}${where ? ': ' + where : ''}${w.chance ? ` <span class="muted">(${U.esc(w.chance)})</span>` : ''}
      ${s.ways.length > 1 ? `<div class="hint">${s.ways.length - 1} more way${s.ways.length > 2 ? 's' : ''} on its <a href="${codex(petId(s.type, s.to))}">Codex page</a></div>` : ''}`;
  }
  const mats = w.ins.map(([id, n]) => `${id === MP.COIN ? coins(n) : U.num(Math.ceil(n))} ${U.esc(nameOf(id))}`).join(', ');
  const c = w.cost, hints = [w.type === 'kat' ? `Kat, your ${rarityName(s.from)} one goes in` : w.how];
  if (w.time) hints.push(`takes ${wait(w.time)}`);
  if (c && w.ins.some(([id]) => id !== MP.COIN)) {
    if (iron() && c.grind >= 1) hints.push(`materials worth ≈${coins(c.grind)}`);
    else if (!iron() && c.v >= 1) hints.push(`≈${coins(c.v)} coins in all`);
  }
  if (c && Object.keys(c.need).length) hints.push('needs drops: ' + Object.keys(c.need).map(nameOf).join(', '));
  const req = w.req ? ` <span class="chip req" title="Needed for the recipe">🔒 ${U.esc(w.req)}</span>` : '';
  return `${mats || 'Free'}<div class="hint">${hints.join(' · ')}${req}</div>`;
}

/** First column: icon, pet name (Codex link) and what it becomes. */
function petCell(s) {
  const id = petId(s.type, s.to);
  const sub = s.kind === 'new' ? `${rarityChip(s.to)} · you don't have one`
    : s.kind === 'rarity' ? `${rarityChip(s.from)} → ${rarityChip(s.to)}${s.gain < 1 ? ` · <span class="muted">drops to level ${s.level}</span>` : ''}`
      : `${rarityChip(s.from)} to max level`;
  return `<div class="pt-name">${icon(s.type)}<div><a href="${codex(id)}" title="Open in the Codex">${U.esc(s.name)}</a><div class="hint">${sub}</div></div></div>`;
}
const gainCell = s => `<span class="pt-gain ${s.gain > 0 ? '' : 'zero'}">${s.gain > 0 ? '+' + s.gain : '±0'}</span>`;

/* ---------- render ---------- */
const hit = (q, ...t) => !q || q.split(/\s+/).every(w => t.join(' ').toLowerCase().includes(w));
const table = (head, rows) => `<div class="table-wrap"><table class="table pt-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const stepText = s => [s.name, rarityName(s.to), ...(s.way ? s.way.ins.map(([i]) => nameOf(i)) : []), s.way && s.way.mob || ''];

function stepRows(kind, q) {
  return result.steps.filter(s => s.kind === kind && hit(q, ...stepText(s)))
    .map(s => `<tr><td>${petCell(s)}</td><td>${wayCell(s)}</td><td class="num">${gainCell(s)}</td><td class="pt-act">${planLink(s)}</td></tr>`);
}

function allRows(q) {
  return result.rows.filter(r => hit(q, r.name)).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)).map(r => {
    const b = r.best;
    // One chip per rarity the pet comes in: filled when you have that rarity or better
    const chips = r.tiers.map(t => `<span class="pt-tier ${b && b.tier >= t ? 'have' : ''}" style="--c:${U.MC[RCOL[t]]}" title="${rarityName(t)}">${rarityName(t)[0]}</span>`).join('');
    const yours = b ? `${rarityChip(b.tier)} · level ${b.level}${b.level >= r.max ? ' <span class="ok">max</span>' : ''}` : '<span class="muted">Not owned</span>';
    return `<tr class="${b ? '' : 'pt-miss'}"><td><div class="pt-name">${icon(r.type)}<div><a href="${codex(petId(r.type, (b || { tier: r.tiers[0] }).tier))}">${U.esc(r.name)}</a><div class="hint">${yours}</div></div></div></td>
      <td><div class="pt-tiers">${chips}</div></td><td class="num"><b>${r.points}</b> <small class="muted">/ ${r.top}</small></td></tr>`;
  });
}

function nextBox() {
  if (!result.known) return '';
  const n = E.toNext(result);
  if (!n) return `<div class="next-box"><h3>Top Magic Find reached 🎉</h3><p class="hint">Pet Score ${result.score} gives the most it can: +${result.mf} Magic Find.</p></div>`;
  const pick = s => `<li><b>${U.esc(s.name)}</b> ${s.kind === 'level' ? `to max level <span class="muted">(${U.num(Math.ceil(s.xpLeft))} XP to go)</span>`
    : s.kind === 'rarity' ? `to ${rarityChip(s.to)}` : rarityChip(s.to)} <span class="pt-gain">+${s.gain}</span> <span class="hint">${s.way ? U.esc(s.way.type === 'kat' ? 'Kat' : s.way.how) : ''}</span></li>`;
  return `<div class="next-box"><h3>Next Magic Find: ${n.need} more Pet Score for +${result.next.mf} ✯</h3>
    <p class="hint">${n.picks.length ? `The cheapest ${n.enough ? 'way there' : 'steps we can price'}: pets nearly at max level first, then things you can make, cheapest per point.` : 'Nothing priced yet: prices are still loading.'}</p>
    <ol>${n.picks.map(pick).join('')}</ol></div>`;
}

function rulesHTML() {
  return `<p class="hint">Every kind of pet you own counts once: your best one of it (highest rarity, or highest level if two share a rarity).
    It gives ${D.points.map((p, t) => `${rarityName(t)} ${p}`).join(', ')}, and +${D.max_bonus} more at max level (100, or 200 for the dragons).
    Special pets give nothing. Each point is also ${D.xp_per_point} SkyBlock XP. Kat keeps a pet's XP when it goes up a rarity, but the higher rarity needs more XP per level,
    so a maxed pet can drop below max (marked ±0 above). A Tier Boost isn't counted.</p>
    <div class="pt-mf">${D.mf.map(([at, mf]) => `<span class="pt-mfstep ${result && result.score >= at ? 'have' : ''}"><b>${at}</b> +${mf} ✯</span>`).join('')}</div>`;
}

function render() {
  if (!D) return;
  result = E.analyse(D, pets, { recipes: id => recipes[id] || [], unit: id => coster ? coster(id) : null });
  const q = $('#q').value.trim().toLowerCase();
  document.querySelectorAll('.tab').forEach(b => { b.classList.toggle('on', b.dataset.tab === st.tab); b.setAttribute('aria-selected', b.dataset.tab === st.tab); });
  const count = k => result.known ? result.steps.filter(s => s.kind === k).length : '–';
  $('#nNew').textContent = count('new');
  $('#nRarity').textContent = count('rarity');
  $('#nLevel').textContent = count('level');
  $('#nAll').textContent = result.kinds;
  $('#score').textContent = result.known ? result.score : '–';
  $('#scoreInfo').textContent = result.known ? `+${result.mf} ✯ Magic Find` : 'Log in to see yours';
  $('#stats').innerHTML = !result.known ? '' : [
    ['Kinds of pet', `${result.have} <small class="muted">/ ${result.kinds}</small>`, `${result.kinds - result.have} to get`],
    ['At max level', result.maxed, 'Each gives +1'],
    ['Next Magic Find', result.next ? result.next.at : '–', result.next ? `${result.next.at - result.score} to go for +${result.next.mf}` : 'All done'],
    ['SkyBlock XP', U.num(result.xp), `${D.xp_per_point} per point`],
  ].map(([k, v, h]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="hint">${h}</div></div>`).join('');
  $('#next').innerHTML = nextBox();
  $('#rules').innerHTML = rulesHTML();

  if (!result.known && st.tab !== 'all') {
    $('#note').textContent = '';
    $('#list').innerHTML = '<p class="hint">Log in to see your pets: they are read from your SkyBlock profile (no Inventory API needed). The Every pet tab works without it.</p>';
    return;
  }
  const view = {
    new: [['Pet', 'How to get it', 'Score', ''], () => stepRows('new', q), 'Cheapest per point first: things you can make, then drops and other finds. Each kind is shown at its lowest rarity you can get.', 'You have every kind of pet!'],
    rarity: [['Upgrade', 'What it takes', 'Score', ''], () => stepRows('rarity', q), 'Cheapest per point first. Most go through Kat in the Hub, who keeps the pet while it upgrades.', 'Every pet you have is at its top rarity.'],
    level: [['Pet', 'XP to max level', 'Score', ''], () => stepRows('level', q), 'Least XP to go first. Only your best pet of each kind counts, so only that one is listed.', 'Every pet that counts is at max level.'],
    all: [['Pet', 'Rarities', 'Score'], () => allRows(q), 'Every pet in the game: the rarities it comes in (filled = you have it or better) and the score you get from it now, out of the most it can give.', ''],
  }[st.tab];
  const rows = view[1]();
  $('#note').textContent = view[2];
  $('#list').innerHTML = rows.length ? table(view[0], rows) : `<p class="hint">${q ? 'Nothing matches.' : view[3]}</p>`;
}

/* ---------- from the logged-in profile ---------- */
function applyProfile(d) {
  const pd = d.member && d.member.pets_data;
  pets = pd && Array.isArray(pd.pets) ? pd.pets : [];
  render();
  return `${result.have} kinds of pet · Pet Score ${result.score}`;
}

/* ---------- start ---------- */
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => { st.tab = b.dataset.tab; save(); render(); }));
$('#q').addEventListener('input', render);
Craft.mode.switcher($('#mode'), () => { rebuildCoster(); render(); });
Promise.all(['pet_score', 'recipes'].map(f => fetch(`../data/${f}.json`).then(r => r.json()))).then(([p, r]) => {
  D = p; recipes = r.items || {}; names = r.names || {};
  render();
  loadPrices();
  U.profileBar($('#profileBar'), { what: 'your pets', apply: applyProfile });
}).catch(e => { console.error(e); $('#list').innerHTML = '<p class="hint">Couldn\'t load the pet data. Reload the page to try again.</p>'; });
