'use strict';
/* global NO_WATER, EFFECTS, SOIL, CROPS, CROP_XP, OTHER, MUTATIONS, DROP_ICON, DROP_NAME, VINE_CHANCE, GRID, DEFAULT_OPEN */

const KEY = 'ace-hypixel.greenhouse.v1';
const $ = s => document.querySelector(s);
const RCOL = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6' };
const RORDER = { COMMON: 0, UNCOMMON: 1, RARE: 2, EPIC: 3, LEGENDARY: 4 };

// Everything that can go in a slot, by id.
const DEF = {};
for (const c of CROPS) DEF[c.id] = { ...c, kind: 'crop', size: 1, xp: CROP_XP };
for (const o of OTHER) DEF[o.id] = { ...o, kind: 'other', size: 1, drops: {}, xp: 0, stages: 0 };
for (const m of MUTATIONS) DEF[m.id] = { ...m, kind: 'mut', icon: m.id };
const MUT_BY_ID = Object.fromEntries(MUTATIONS.map(m => [m.id, m]));

const defaults = () => ({
  open: DEFAULT_OPEN.map(([r, c]) => r + ',' + c),
  plants: [],
  set: { desk: 0, growth: 0, timestalk: 0, flora: 0, yieldDesk: 0, ff: 0 },
  tool: 'inspect', tab: 'plan', sel: null,
  // Auto-planner: what to make, slots it may not use, where it put each target, and whether to fill spare slots.
  reqs: [], blocked: [], targets: [], fill: true,
  // The step plan, which garden of it is on the grid, and ingredient mutations you already have.
  auto: null, view: [0, 0], have: {},
});
let st = Object.assign(defaults(), U.readLS(KEY, {}) || {});
st.set = Object.assign(defaults().set, st.set);
const save = () => U.writeLS(KEY, st);

/* ---------- helpers ---------- */
const iconURL = id => `../icons/${id}.png`;
const img = (id, alt = '') => `<img src="${iconURL(id)}" alt="${U.esc(alt)}" loading="lazy" draggable="false" onerror="this.style.visibility='hidden'">`;
const nameOf = id => DEF[id] ? DEF[id].name : U.pretty(id);
function nameHTML(id) {
  const d = DEF[id];
  if (d && d.kind === 'mut') return U.named(RCOL[d.r], d.name);
  return U.esc(nameOf(id));
}
const fxChip = k => `<span class="chip fx ${EFFECTS[k].good ? 'good' : 'bad'}" title="${U.esc(EFFECTS[k].text)}">${U.esc(EFFECTS[k].name)}</span>`;
const key = (r, c) => r + ',' + c;
const inGrid = (r, c) => r >= 0 && c >= 0 && r < GRID && c < GRID;

/* ---------- analysis ---------- */
let A = null; // latest analysis

function occupancy() {
  const occ = Array.from({ length: GRID }, () => new Array(GRID).fill(-1));
  st.plants.forEach((p, i) => {
    const s = DEF[p.id] ? DEF[p.id].size : 1;
    for (let dr = 0; dr < s; dr++) for (let dc = 0; dc < s; dc++) if (inGrid(p.r + dr, p.c + dc)) occ[p.r + dr][p.c + dc] = i;
  });
  return occ;
}
/** Cells around a size-s square at (r, c), clipped to the grid. */
function ring(r, c, s) {
  const out = [];
  for (let rr = r - 1; rr <= r + s; rr++) for (let cc = c - 1; cc <= c + s; cc++) {
    if (rr >= r && rr < r + s && cc >= c && cc < c + s) continue;
    if (inGrid(rr, cc)) out.push([rr, cc]);
  }
  return out;
}
/** Orthogonal neighbours of a placement (other placement indices). */
function neighbours(i, occ) {
  const p = st.plants[i], s = DEF[p.id].size, set = new Set();
  for (let k = 0; k < s; k++) {
    for (const [rr, cc] of [[p.r - 1, p.c + k], [p.r + s, p.c + k], [p.r + k, p.c - 1], [p.r + k, p.c + s]]) {
      if (inGrid(rr, cc) && occ[rr][cc] >= 0 && occ[rr][cc] !== i) set.add(occ[rr][cc]);
    }
  }
  return [...set];
}
function cycleSeconds(u) {
  const s = st.set;
  const d = Math.min(9, Math.max(0, +s.desk || 0));
  const bonus = 0.025 * u + 0.0025 * (+s.growth || 0) + 0.001 * (+s.timestalk || 0) + (d === 9 ? 0.5 : 0.05 * d);
  return Math.max(6301, 14400 / (1 + bonus)); // can't go below 1h 45m 1s
}

function analyse() {
  const occ = occupancy();
  const open = new Set(st.open);
  // unique crop types (Sunflower/Moonflower and the two mushrooms count once)
  const groups = new Set(st.plants.map(p => DEF[p.id]).filter(d => d && d.kind === 'crop').map(d => d.group || d.id));
  const u = Math.min(10, groups.size + (+st.set.flora || 0));
  const T = cycleSeconds(u);

  const nb = st.plants.map((_, i) => neighbours(i, occ));
  const native = i => (DEF[st.plants[i].id].fx || []);
  const plants = st.plants.map((p, i) => {
    const d = DEF[p.id];
    const got = new Map(); // effect -> source names
    const add = (k, from) => { if (!got.has(k)) got.set(k, new Set()); got.get(k).add(from); };
    for (const j of nb[i]) {
      for (const k of native(j)) add(k, nameOf(st.plants[j].id));
      // Effect Spread: the neighbour also passes on what it receives from its other neighbours.
      if (native(j).includes('ES')) {
        for (const x of nb[j]) if (x !== i) for (const k of native(x)) if (k !== 'ES') add(k, nameOf(st.plants[x].id) + ' (spread)');
      }
    }
    const immune = got.has('IMM');
    const has = k => got.has(k) && (EFFECTS[k].good || !immune);
    const yieldFx = (has('IHB') ? 30 : has('HB') ? 20 : 0) - (has('HL') ? 20 : 0);
    const xpFx = (has('IXB') ? 30 : has('XB') ? 20 : 0) - (has('XPL') ? 20 : 0);
    let water = 20;
    if (has('WD')) water *= 1.3;
    if (has('IWR')) water = 0; else if (has('WR')) water *= 0.5;
    const mult = (1 + (+st.set.ff || 0) / 100) * (1 + 0.025 * u + 0.02 * (+st.set.yieldDesk || 0)) * (1 + yieldFx / 100);
    const drops = {};
    for (const [k, v] of Object.entries(d.drops || {})) drops[k] = v * mult;
    return {
      i, d, got, immune, yieldFx, xpFx, water: NO_WATER.has(d.id) ? null : water, bd: has('BD'), drops,
      xp: (d.xp || 0) * (1 + xpFx / 100), grow: (d.stages || 0) * T,
    };
  });

  // Where can a mutation appear?
  const spots = [];
  const free = (r, c) => inGrid(r, c) && open.has(key(r, c)) && occ[r][c] < 0;
  for (const m of MUTATIONS) {
    if (m.special) continue;
    for (let r = 0; r <= GRID - m.size; r++) for (let c = 0; c <= GRID - m.size; c++) {
      let ok = true;
      for (let dr = 0; dr < m.size && ok; dr++) for (let dc = 0; dc < m.size && ok; dc++) ok = free(r + dr, c + dc);
      if (!ok) continue;
      const cells = ring(r, c, m.size);
      // Counted per slot: a 2×2 or 3×3 plant counts once for each ring slot it covers (that's the only way
      // recipes like Stoplight Petal, 4 Snoozling + 4 Noctilume around one slot, can fit).
      const count = {}, fx = new Set();
      let plantsAround = 0;
      for (const [rr, cc] of cells) {
        const j = occ[rr][cc];
        if (j < 0) continue;
        const id = st.plants[j].id;
        count[id] = (count[id] || 0) + 1;
        if (id !== 'FIRE') plantsAround++;
        for (const k of native(j)) fx.add(k);
      }
      if (m.lonely) ok = plantsAround === 0 && st.plants.length > 0;
      else if (m.godseed) ok = ['HB', 'XB', 'WR', 'IMM', 'BD', 'ES'].every(k => fx.has(k) || fx.has('I' + k));
      else ok = m.need.every(([id, n]) => (count[id] || 0) >= n);
      if (ok) spots.push({ m, r, c });
    }
  }
  // Lonelily fits almost anywhere on an empty board; only list it if nothing better, and cap it.
  const lone = spots.filter(s => s.m.lonely);
  const rest = spots.filter(s => !s.m.lonely);
  const shownSpots = rest.concat(lone.slice(0, rest.length ? 0 : 3));

  A = { occ, open, u, T, plants, spots: shownSpots, allSpots: spots, groups };
  return A;
}

/* ---------- placing ---------- */
function canPlace(id, r, c) {
  const s = DEF[id].size;
  for (let dr = 0; dr < s; dr++) for (let dc = 0; dc < s; dc++) {
    if (!inGrid(r + dr, c + dc) || !st.open.includes(key(r + dr, c + dc))) return false;
  }
  return true;
}
function removeAt(r, c) {
  const occ = occupancy();
  const i = occ[r] && occ[r][c];
  if (i >= 0) st.plants.splice(i, 1);
  return i >= 0;
}
function place(id, r, c) {
  if (!canPlace(id, r, c)) return false;
  const s = DEF[id].size;
  const occ = occupancy();
  const clash = new Set();
  for (let dr = 0; dr < s; dr++) for (let dc = 0; dc < s; dc++) if (occ[r + dr][c + dc] >= 0) clash.add(occ[r + dr][c + dc]);
  if (clash.size === 1 && s === 1) { const p = st.plants[[...clash][0]]; if (p.id === id) return false; }
  st.plants = st.plants.filter((_, i) => !clash.has(i));
  st.plants.push({ id, r, c });
  return true;
}
function toggleOpen(r, c, want) {
  const k = key(r, c), has = st.open.includes(k);
  const v = want === undefined ? !has : want;
  if (v && !has) st.open.push(k);
  if (!v && has) { st.open = st.open.filter(x => x !== k); removeAt(r, c); }
  return v;
}

/* ---------- rendering ---------- */
function renderPalette() {
  const btn = (id, label, extra = '') => `<button class="pal ${st.tool === id ? 'on' : ''}" data-tool="${id}" title="${U.esc(label)}">${extra}</button>`;
  const item = d => btn(d.id, d.name + (d.size > 1 ? ` (${d.size}×${d.size})` : ''), img(d.icon, d.name));
  const muts = [...MUTATIONS].sort((a, b) => RORDER[a.r] - RORDER[b.r]);
  $('#palette').innerHTML = `
    <div class="pal-row">${btn('inspect', 'Look at a slot', '🔍')}${btn('erase', 'Remove plants', '🧹')}${btn('unlock', 'Unlock or lock slots (Ethereal Vine)', '🔓')}</div>
    <div class="pal-h">Crops</div><div class="pal-row">${CROPS.map(c => item(DEF[c.id])).join('')}${OTHER.map(o => item(DEF[o.id])).join('')}</div>
    <div class="pal-h">Mutations</div><div class="pal-row">${muts.filter(m => !m.special).map(m => item(DEF[m.id]).replace('class="pal', `class="pal r-${m.r.toLowerCase()}`)).join('')}</div>
    <p class="hint" id="toolHint">${toolHint()}</p>`;
}
function toolHint() {
  if (st.tool === 'inspect') return 'Click a slot to see its effects and what could grow there.';
  if (st.tool === 'erase') return 'Click or drag over plants to remove them.';
  if (st.tool === 'unlock') return 'Click or drag over slots to unlock or lock them. Each slot costs 1 Ethereal Vine.';
  if (!DEF[st.tool]) return 'Click a slot to see its effects and what could grow there.';
  const d = DEF[st.tool];
  return `Placing <b>${U.esc(d.name)}</b>${d.size > 1 ? ` (${d.size}×${d.size}, click its top-left slot)` : ''}. Click or drag to plant.`;
}
function plantBadge(pl) {
  const out = [];
  if (pl.yieldFx) out.push(`<span class="b ${pl.yieldFx > 0 ? 'up' : 'down'}">${pl.yieldFx > 0 ? '+' : ''}${pl.yieldFx}%</span>`);
  if (pl.bd) out.push('<span class="b bd" title="Bonus Drops">✦</span>');
  if (pl.immune && [...pl.got.keys()].some(k => !EFFECTS[k].good)) out.push('<span class="b imm" title="Immunity is blocking a bad effect">🛡</span>');
  return out.length ? `<span class="badges">${out.join('')}</span>` : '';
}
function renderGrid() {
  const { occ, open, plants, spots } = A;
  const blocked = new Set(st.blocked);
  const near = new Set();
  for (const k of open) {
    const [r, c] = k.split(',').map(Number);
    for (const [rr, cc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) if (inGrid(rr, cc) && !open.has(key(rr, cc))) near.add(key(rr, cc));
  }
  let cells = '';
  for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
    const k = key(r, c);
    const cls = open.has(k) ? (blocked.has(k) ? 'open blocked' : 'open') : near.has(k) ? 'locked next' : 'locked';
    cells += `<div class="gh-cell ${cls} ${st.sel === k ? 'sel' : ''}" data-r="${r}" data-c="${c}" style="grid-area:${r + 1}/${c + 1}"></div>`;
  }
  // Targets from the auto-planner (while their space is still empty), drawn instead of the suggestion there.
  const targets = st.targets.filter(t => MUT_BY_ID[t.id] && occ[t.r] && occ[t.r][t.c] < 0);
  const targetAt = new Set(targets.map(t => key(t.r, t.c)));
  let ghosts = targets.map(t => {
    const m = MUT_BY_ID[t.id], ok = A.allSpots.some(s => s.m.id === m.id && s.r === t.r && s.c === t.c);
    return `<div class="gh-ghost target r-${m.r.toLowerCase()}${ok ? '' : ' broken'}" style="grid-area:${t.r + 1}/${t.c + 1}/span ${m.size}/span ${m.size}" title="Planned: ${U.esc(m.name)}${ok ? '' : " (its ingredients aren't all around it any more)"}">${img(m.id)}</div>`;
  }).join('');
  // best (rarest) mutation suggestion per anchor
  const bestAt = new Map();
  for (const s of spots) {
    if (targetAt.has(key(s.r, s.c))) continue;
    const k = key(s.r, s.c), cur = bestAt.get(k);
    if (!cur || RORDER[s.m.r] > RORDER[cur.m.r] || (RORDER[s.m.r] === RORDER[cur.m.r] && s.m.size > cur.m.size)) bestAt.set(k, s);
  }
  const counts = new Map();
  for (const s of spots) counts.set(key(s.r, s.c), (counts.get(key(s.r, s.c)) || 0) + 1);
  for (const [k, s] of bestAt) {
    const n = counts.get(k);
    ghosts += `<div class="gh-ghost r-${s.m.r.toLowerCase()}" style="grid-area:${s.r + 1}/${s.c + 1}/span ${s.m.size}/span ${s.m.size}" title="Can mutate into ${U.esc(s.m.name)}${n > 1 ? ` (+${n - 1} more)` : ''}">${img(s.m.id)}${n > 1 ? `<span class="n">+${n - 1}</span>` : ''}</div>`;
  }
  const items = st.plants.map((p, i) => {
    const d = DEF[p.id], pl = plants[i];
    return `<div class="gh-plant ${d.kind === 'mut' ? 'mut r-' + d.r.toLowerCase() : d.kind} ${d.block ? 'block' : ''}" style="grid-area:${p.r + 1}/${p.c + 1}/span ${d.size}/span ${d.size}" title="${U.esc(d.name)}">${img(d.icon, d.name)}${plantBadge(pl)}</div>`;
  }).join('');
  $('#grid').innerHTML = cells + ghosts + items;
  $('#grid').dataset.tool = st.tool;
}
function dropsHTML(drops) {
  const e = Object.entries(drops).filter(([, v]) => v > 0);
  if (!e.length) return '<span class="muted">nothing</span>';
  return e.map(([k, v]) => `<span class="drop">${img(DROP_ICON[k])}${U.num(v)} ${U.esc(DROP_NAME[k])}</span>`).join(' ');
}
function renderSummary() {
  const { u, T, plants, spots, open } = A;
  const total = {};
  let xp = 0, vines = 0;
  for (const pl of plants) {
    for (const [k, v] of Object.entries(pl.drops)) total[k] = (total[k] || 0) + v;
    xp += pl.xp;
    if (pl.d.kind === 'mut') vines += VINE_CHANCE[pl.d.r] || 0;
    if (pl.bd) vines += 0.05;
  }
  const locked = GRID * GRID - open.size;
  $('#cycle').textContent = U.dur(T);
  $('#cycleInfo').textContent = `${u}/10 unique crop bonus`;
  const needWater = plants.filter(p => p.water !== null);
  const thirsty = needWater.filter(p => p.water >= 20).length;
  $('#summary').innerHTML = `
    <div class="stats">
      <div class="stat"><div class="k">Growth cycle</div><div class="v">${U.dur(T)}</div></div>
      <div class="stat"><div class="k">Unique crops</div><div class="v">${A.groups.size}${+st.set.flora ? ` + ${st.set.flora} Flora` : ''}</div><div class="hint">+${(2.5 * u).toFixed(1)}% speed and yield</div></div>
      <div class="stat"><div class="k">Mutation spots</div><div class="v">${spots.length}</div></div>
      <div class="stat"><div class="k">Ethereal Vines per harvest</div><div class="v">≈ ${vines.toFixed(2)}</div></div>
      <div class="stat"><div class="k">Slots unlocked</div><div class="v">${open.size} / ${GRID * GRID}</div><div class="hint">${locked ? `${locked} more Ethereal Vines to unlock the rest` : 'All unlocked'}</div></div>
    </div>
    <div class="card"><b>One full harvest</b> <span class="muted">(estimate, with your fortune and upgrades)</span>
      <div class="drops">${dropsHTML(total)}</div>
      <div class="muted" style="margin-top:4px">+${U.num(xp)} Farming XP${needWater.length ? ` · ${needWater.length} plant${needWater.length > 1 ? 's need' : ' needs'} watering${thirsty ? ` (${thirsty} with no Water Retain next to ${thirsty > 1 ? 'them' : 'it'})` : ''}` : ' · nothing here needs watering'}</div>
    </div>`;
}
function renderSide() {
  const panel = $('#detail');
  const sel = st.sel && st.sel.split(',').map(Number);
  let html = '';
  if (sel) {
    const [r, c] = sel;
    const i = A.occ[r][c];
    if (!A.open.has(key(r, c))) {
      html = `<div class="card"><b>Locked slot</b><p class="hint">Use an Ethereal Vine on a slot next to an unlocked one. Switch to 🔓 to mark it unlocked here.</p></div>`;
    } else if (i >= 0) {
      const pl = A.plants[i], d = pl.d;
      const got = [...pl.got].map(([k, from]) => `<li>${fxChip(k)} <span class="muted">from ${U.esc([...from].join(', '))}</span>${!EFFECTS[k].good && pl.immune ? ' <span class="muted">(blocked by Immunity)</span>' : ''}</li>`).join('');
      html = `<div class="card gh-info">
        <div class="item-cell">${img(d.icon)} <b>${nameHTML(d.id)}</b> ${d.kind === 'mut' ? `<span class="chip">${d.r.toLowerCase()}</span>` : ''}</div>
        ${d.note ? `<p class="hint">${U.esc(d.note)}</p>` : ''}
        ${d.fx.length ? `<div class="k">Gives its neighbours</div><div class="chips">${d.fx.map(fxChip).join('')}</div>` : ''}
        <div class="k">Gets from its neighbours</div>${got ? `<ul class="fx-list">${got}</ul>` : '<p class="hint" style="margin:0">No effects. Plant something next to it.</p>'}
        ${d.kind !== 'other' ? `<div class="k">Harvest</div><div class="drops">${dropsHTML(pl.drops)}</div>
        <p class="hint">+${U.num(pl.xp)} Farming XP · ${pl.grow ? `grows in ${U.dur(pl.grow)} (${d.stages} cycles)` : 'appears fully grown'} · ${pl.water === null ? "doesn't need water" : `water lost per cycle: ${pl.water ? Math.round(pl.water) : 'none'}`}</p>` : ''}
      </div>`;
    } else {
      const here = A.allSpots.filter(s => r >= s.r && r < s.r + s.m.size && c >= s.c && c < s.c + s.m.size);
      html = `<div class="card"><b>Empty slot</b> <span class="muted">row ${r + 1}, column ${c + 1}</span>
        ${here.length ? `<div class="k">Can mutate into</div>${here.map(s => spotRow(s)).join('')}` : '<p class="hint">Nothing can mutate here with this layout.</p>'}</div>`;
    }
  }
  const list = [...A.spots].sort((a, b) => RORDER[b.m.r] - RORDER[a.m.r] || a.m.name.localeCompare(b.m.name));
  html += `<h3 class="section-h" style="margin-top:14px">Mutations this layout can make</h3>
    ${list.length ? list.map(s => spotRow(s, true)).join('') : '<p class="hint">None yet. Pick a mutation in the Mutation guide tab and press <b>Try it</b> to load its layout.</p>'}`;
  panel.innerHTML = html;
}
function spotRow(s, withPos) {
  return `<div class="spot">${img(s.m.id)} <span class="grow">${nameHTML(s.m.id)} <span class="muted">${s.m.chance ? s.m.chance + '% per cycle' : ''}${withPos ? ` · row ${s.r + 1}, col ${s.c + 1}` : ''}</span></span>
    <button class="btn ghost small" data-spot="${s.m.id},${s.r},${s.c}" title="Plant it here to plan the next step">Place</button></div>`;
}

/* ---------- mutation guide ---------- */
function needHTML(m) {
  if (m.special) return `<span class="muted">${U.esc(m.special)}</span>`;
  if (m.lonely) return '<span class="muted">No plants in the 8 slots around it.</span>';
  if (m.godseed) return '<span class="muted">Every positive effect around it: harvest, XP, water, Immunity, Bonus Drops and Effect Spread.</span>';
  return m.need.map(([id, n]) => `<span class="need">${img(DEF[id].icon)}<b>${n}×</b> ${nameHTML(id)}</span>`).join(' ');
}
/** Every mutation that has to exist before this one, deepest first. */
function prereqs(m, seen = new Set()) {
  for (const [id] of m.need) {
    const x = MUT_BY_ID[id];
    if (x && !seen.has(id)) { prereqs(x, seen); seen.add(id); }
  }
  if (m.id === 'SHELLFRUIT') { for (const id of ['TURTLELLINI', 'BLASTBERRY']) if (!seen.has(id)) { prereqs(MUT_BY_ID[id], seen); seen.add(id); } }
  return seen;
}
let found = null; // Set of mutation ids this profile has discovered, once loaded
function renderGuide() {
  const q = ($('#gq').value || '').trim().toLowerCase();
  const r = $('#gr').value, f = $('#gf').value;
  const list = MUTATIONS.filter(m => (!r || m.r === r) && (!q || (m.name + ' ' + m.need.map(n => nameOf(n[0])).join(' ')).toLowerCase().includes(q))
    && (!f || !found || (f === 'found') === found.has(m.id)));
  const T = A.T;
  $('#guide').innerHTML = list.map(m => {
    const pre = [...prereqs(m)];
    return `<article class="card mut-card r-${m.r.toLowerCase()}">
      <div class="item-cell">${img(m.id)} <b>${nameHTML(m.id)}</b>
        <span class="chip">${m.r.toLowerCase()}</span>${m.size > 1 ? `<span class="chip">${m.size}×${m.size}</span>` : ''}
        <span class="chip">${SOIL[m.soil]}</span>${found ? (found.has(m.id) ? '<span class="chip raw">✓ discovered</span>' : '<span class="chip req">not found yet</span>') : ''}</div>
      <div class="k">Needs around it</div><div>${needHTML(m)}</div>
      ${pre.length ? `<div class="k">Mutations to grow first (${pre.length}, in order)</div><div class="path">${pre.map(id => `<span class="need">${img(id)}${nameHTML(id)}</span>`).join('')}</div>` : ''}
      <div class="k">Effects</div><div class="chips">${m.fx.length ? m.fx.map(fxChip).join('') : '<span class="muted">none</span>'}</div>
      <div class="k">Harvest</div><div class="drops">${dropsHTML(m.drops)}</div>
      <p class="hint">${m.chance ? `${m.chance}% chance per cycle · ` : ''}${m.stages ? `grows in ${U.dur(m.stages * T)}` : 'appears fully grown'} · +${U.num(m.xp)} XP · ${Math.round(VINE_CHANCE[m.r] * 100)}% Ethereal Vine chance</p>
      ${autoLayout(m) ? `<button class="btn small" data-try="${m.id}">Try it in my greenhouse</button>` : ''}
      ${!m.special && !m.godseed ? `<button class="btn ghost small" data-plan="${m.id}">Auto-plan it</button>` : ''}
    </article>`;
  }).join('') || '<p class="empty-note">No mutations match.</p>';
}
/** Put a ready-made layout for `m` into the first free area of the user's greenhouse. */
function tryLayout(m) {
  const s = m.size, open = new Set(st.open), occ = occupancy();
  const fits = (r, c) => {
    for (let rr = r - 1; rr <= r + s; rr++) for (let cc = c - 1; cc <= c + s; cc++) {
      if (!inGrid(rr, cc) || !open.has(key(rr, cc)) || occ[rr][cc] >= 0) return false;
    }
    return true;
  };
  let at = null;
  for (let r = 1; r <= GRID - s - 1 && !at; r++) for (let c = 1; c <= GRID - s - 1 && !at; c++) if (fits(r, c)) at = [r, c];
  if (!at) { toast(`No free ${s + 2}×${s + 2} area. Clear some plants or unlock more slots (🔓).`); return; }
  const cells = ring(at[0], at[1], s);
  const queue = m.lonely ? [] : m.need.flatMap(([id, n]) => Array(n).fill(id));
  queue.slice(0, cells.length).forEach((id, k) => st.plants.push({ id, r: cells[k][0], c: cells[k][1] }));
  st.sel = key(at[0], at[1]);
  st.tab = 'plan';
  save(); render();
  toast(`Loaded a ${m.name} layout. The faded icon shows where it can appear.`);
}
/** Auto layouts only work when every ingredient takes a single slot. */
const autoLayout = m => !m.special && !m.godseed && !m.lonely && m.need.every(([id]) => DEF[id].size === 1);

/* ---------- auto-planner ---------- */
// Everything with a plain recipe can be planned, plus Lonelily (nothing around it). Godseed needs effects, and
// Shellfruit / Jerryflower can't be made by layout, so they're left out.
const PLANNABLE = MUTATIONS.filter(m => !m.special && !m.godseed).sort((a, b) => RORDER[a.r] - RORDER[b.r] || a.name.localeCompare(b.name));

/**
 * Lay out the requested mutations on the unlocked, unblocked slots. Each target is an empty space (1×1, 2×2 or 3×3)
 * with its ingredients in the ring around it. Targets are added one at a time, slowest request first, each
 * at the spot that needs the fewest new plants, so neighbouring targets share ingredients. `reqs`: [{ id, n, max }].
 */
function greedyPlan(reqs, fill, rng) {
  const jit = k => (rng ? rng() * k : 0);
  const open = new Set(st.open), blocked = new Set(st.blocked);
  const usable = (r, c) => inGrid(r, c) && open.has(key(r, c)) && !blocked.has(key(r, c));
  const cell = new Map();      // slot -> plant id
  const reserved = new Set();  // target spaces, which must stay empty
  const noPlant = new Set();   // slots around a Lonelily, which must stay empty
  const plants = [], targets = [], placed = {};
  const canPlant = (r, c) => usable(r, c) && !cell.has(key(r, c)) && !reserved.has(key(r, c)) && !noPlant.has(key(r, c));
  const square = (r, c, s) => { const out = []; for (let dr = 0; dr < s; dr++) for (let dc = 0; dc < s; dc++) out.push([r + dr, c + dc]); return out; };
  const centre = () => {
    const pts = [...cell.keys(), ...reserved].map(k => k.split(',').map(Number));
    if (!pts.length) {
      const o = [...open].map(k => k.split(',').map(Number));
      return o.length ? [o.reduce((n, p) => n + p[0], 0) / o.length, o.reduce((n, p) => n + p[1], 0) / o.length] : [4.5, 4.5];
    }
    return [pts.reduce((n, p) => n + p[0], 0) / pts.length, pts.reduce((n, p) => n + p[1], 0) / pts.length];
  };
  // Free slots around a slot; ingredients go where few are free, which keeps open space together for more targets.
  const freeAround = (r, c) => ring(r, c, 1).filter(([a, b]) => canPlant(a, b)).length;

  /** True if planting `adds` for target t lets no other mutation grow at t or at a target already placed
      (apart from ones its own recipe can't avoid, like Witherbloom under Zombud's 4 Dead Plants). */
  function clean(t, adds) {
    if (!adds.length && !targets.length) return true;
    const cells = new Map(cell);
    for (const a of adds) for (const p of square(a.r, a.c, DEF[a.id].size)) cells.set(key(...p), a.id);
    const touched = new Set(adds.flatMap(a => square(a.r, a.c, DEF[a.id].size)).map(p => key(...p)));
    const near = x => ring(x.r, x.c, MUT_BY_ID[x.id].size).some(p => touched.has(key(...p)));
    return [t, ...targets.filter(near)].every(x => !rivalsIn(x, cells).some(id => !inherentRival(x.id, id)));
  }
  function tryTarget(m) {
    const s = m.size, [cr, cc] = centre();
    let best = null;
    for (let r = 0; r <= GRID - s; r++) for (let c = 0; c <= GRID - s; c++) {
      const space = square(r, c, s);
      if (!space.every(([a, b]) => canPlant(a, b))) continue;
      const spaceKeys = new Set(space.map(p => key(...p)));
      const around = ring(r, c, s);
      let adds = [], cost;
      if (m.lonely) {
        if (around.some(([a, b]) => cell.has(key(a, b)) || reserved.has(key(a, b)))) continue;
        cost = around.filter(([a, b]) => usable(a, b)).length;   // open slots it keeps empty
      } else {
        // Plants already around this space, counted per slot like the game does.
        const have = {};
        for (const [a, b] of around) { const id = cell.get(key(a, b)); if (id) have[id] = (have[id] || 0) + 1; }
        const aroundKeys = new Set(around.map(p => key(...p)));
        /** Fill the ring. A 2×2 or 3×3 ingredient counts once per ring slot it covers; `aim` is how many ring
            slots each one should cover (never more than still needed), so different aims give different shapes. */
        const fillRing = aim => {
          const out = [], taken = new Set();
          // Big ingredients first: they need the corners and sides, single plants fill the gaps.
          for (const [id, n] of [...m.need].sort((x, y) => DEF[y[0]].size - DEF[x[0]].size)) {
            let need = n - (have[id] || 0);
            const k = DEF[id].size;
            while (need > 0) {
              if (k === 1) {
                const pick = around.filter(([a, b]) => canPlant(a, b) && !taken.has(key(a, b)))
                  .map(p => [p, freeAround(...p) + jit(1.5)]).sort((x, y) => x[1] - y[1]).map(x => x[0])[0];
                if (!pick) return null;
                taken.add(key(...pick)); out.push({ id, r: pick[0], c: pick[1] }); need--;
                continue;
              }
              const want = Math.min(aim, need);
              let bp = null, bo = 0;
              for (let a = r - k; a <= r + s; a++) for (let b = c - k; b <= c + s; b++) {
                const sq = square(a, b, k);
                if (!sq.every(([x, y]) => canPlant(x, y) && !taken.has(key(x, y)) && !spaceKeys.has(key(x, y)))) continue;
                const ov = sq.filter(p => aroundKeys.has(key(...p))).length;
                if (ov && ov <= need && (!bp || Math.abs(ov - want) < Math.abs(bo - want))) { bo = ov; bp = [a, b]; }
              }
              if (!bp) return null;
              for (const p of square(bp[0], bp[1], k)) taken.add(key(...p));
              out.push({ id, r: bp[0], c: bp[1] }); need -= bo;
            }
          }
          return { out, cost: taken.size };
        };
        const done = fillRing(Infinity) || fillRing(2) || fillRing(1);
        if (!done) continue;
        adds = done.out; cost = done.cost;
      }
      const score = cost * 10 + Math.abs(r + (s - 1) / 2 - cr) + Math.abs(c + (s - 1) / 2 - cc) + jit(rng && rng.big || 6);
      if ((!best || score < best.score) && clean({ id: m.id, r, c }, adds)) best = { r, c, adds, score, around };
    }
    if (!best) return false;
    for (const p of square(best.r, best.c, s)) reserved.add(key(...p));
    for (const a of best.adds) {
      for (const p of square(a.r, a.c, DEF[a.id].size)) cell.set(key(...p), a.id);
      plants.push(a);
    }
    if (m.lonely) for (const p of best.around) noPlant.add(key(...p));
    targets.push({ id: m.id, r: best.r, c: best.c });
    return true;
  }

  const left = reqs.filter(q => MUT_BY_ID[q.id]).map(q => ({ m: MUT_BY_ID[q.id], n: q.max ? Infinity : Math.max(0, +q.n || 0) }));
  if (rng) for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  // Next target goes to the slowest request: the one with the most expected cycles per spot it has so far
  // (copies wanted × cycles each copy takes ÷ spots). A 6% Lonelily or a 20-copy order gets more spots than a
  // 30% one-off. "As many as fit" requests share what is left after that, taking turns.
  const slow = q => q.want * (100 / Math.max(1, q.m.chance) + (q.m.stages || 0)) / ((placed[q.m.id] || 0) + 1);
  for (const q of left) q.want = q.n;
  for (;;) {
    const fin = left.filter(q => q.n > 0 && q.n !== Infinity);
    let q = fin.length ? fin.reduce((a, b) => (slow(b) > slow(a) ? b : a)) : null;
    if (!q) {
      const inf = left.filter(x => x.n > 0);
      if (!inf.length) break;
      q = inf.reduce((a, b) => ((placed[b.m.id] || 0) < (placed[a.m.id] || 0) ? b : a));
    }
    if (tryTarget(q.m)) { q.n--; placed[q.m.id] = (placed[q.m.id] || 0) + 1; } else q.n = 0;
  }

  // Spare slots: one of each crop type not used yet, for the unique-crop bonus (never next to a target, so
  // they can't change what grows there).
  if (fill) {
    const nearTarget = new Set(targets.flatMap(t => ring(t.r, t.c, MUT_BY_ID[t.id].size).map(p => key(...p))));
    const groups = new Set(plants.map(p => DEF[p.id]).filter(d => d.kind === 'crop').map(d => d.group || d.id));
    const [cr, cc] = centre();
    const spare = [...open].map(k => k.split(',').map(Number))
      .filter(([r, c]) => canPlant(r, c) && !nearTarget.has(key(r, c)))
      .sort((x, y) => Math.abs(x[0] - cr) + Math.abs(x[1] - cc) - Math.abs(y[0] - cr) - Math.abs(y[1] - cc));
    const want = 10 - Math.min(10, +st.set.flora || 0);
    for (const c of CROPS) {
      if (groups.size >= want || !spare.length) break;
      const g = c.group || c.id;
      if (groups.has(g)) continue;
      const [r, cc2] = spare.shift();
      plants.push({ id: c.id, r, c: cc2 }); cell.set(key(r, cc2), c.id); groups.add(g);
    }
  }
  return { plants, targets, placed };
}

/** Small seeded random numbers, so the same request always gives the same plan. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/**
 * The greedy layout gets stuck easily (on the starting 12 slots it fits 6 Choconut where 8 fit), so try it many
 * times with small random nudges and keep the best: most wanted targets placed, then fewest mutation ingredients (each one has to be grown first), then fewest plants.
 */
let planMs = 250;          // time for extra tries per garden; quick re-plans (typing a number, blocking a slot) use less
const planCache = new Map();
function autoPlan(reqs, fill) {
  const ck = JSON.stringify([reqs, fill, st.open, st.blocked, +st.set.flora || 0, planMs]);
  if (planCache.has(ck)) return planCache.get(ck);
  if (planCache.size > 200) planCache.clear();
  const res = bestPlan(reqs, fill);
  planCache.set(ck, res);
  return res;
}
function bestPlan(reqs, fill) {
  const worth = res => reqs.reduce((n, q) => n + Math.min(res.placed[q.id] || 0, q.max ? Infinity : Math.max(0, +q.n || 0)), 0);
  // Mutation ingredients cost whole earlier steps to grow, so fewer of those beats fewer plants overall.
  const cost = res => [res.plants.filter(p => MUT_BY_ID[p.id]).length, res.plants.length];
  let best = greedyPlan(reqs, fill, null), bw = worth(best), bc = cost(best);
  const open = st.open.length - st.blocked.length;
  const tries = open <= 30 ? 400 : open <= 60 ? 150 : 60;
  const t0 = Date.now();
  for (let i = 0; i < tries && Date.now() - t0 < planMs; i++) {
    const rng = seeded(i * 7919 + 17);
    rng.big = [3, 6, 12, 25][i % 4];
    const res = greedyPlan(reqs, fill, rng), w = worth(res);
    const c = cost(res);
    if (w > bw || (w === bw && (c[0] < bc[0] || (c[0] === bc[0] && c[1] < bc[1])))) { best = res; bw = w; bc = c; }
  }
  return best;
}

/* ---------- step planner: earlier mutations first, as many gardens as it takes ---------- */
// Shellfruit isn't grown from a layout: you explode a Turtlellini with a Blastberry (one of each per Shellfruit).
const MANUAL = { SHELLFRUIT: [['TURTLELLINI', 1], ['BLASTBERRY', 1]] };
const recipeOf = m => MANUAL[m.id] || m.need;
const DEPTH = {};
/** 0 for crops, 1 for mutations made from crops, 2 for ones that need those, and so on. */
function depthOf(id) {
  if (id in DEPTH) return DEPTH[id];
  const m = MUT_BY_ID[id];
  if (!m) return (DEPTH[id] = 0);
  DEPTH[id] = 1;
  return (DEPTH[id] = 1 + Math.max(0, ...recipeOf(m).map(([x]) => depthOf(x))));
}
/** Expected growth cycles until `d` of `k` spots have mutated, each rolling chance p every cycle:
    the sum over t of P(fewer than d successes after t cycles), with successes ~ Binomial(k, 1 − (1 − p)^t). */
function orderStat(d, k, p) {
  let e = 0;
  for (let t = 0; t < 5000; t++) {
    const q = 1 - Math.pow(1 - p, t);
    let cdf = 0, term = Math.pow(1 - q, k);
    for (let i = 0; i < d; i++) { cdf += term; term = q >= 1 ? 0 : term * (k - i) / (i + 1) * q / (1 - q); }
    e += cdf;
    if (cdf < 1e-7) break;
  }
  return e;
}
/** Cycles for k spots to give `copies` mutations. A spot that mutates is busy while it grows (`grow` cycles),
    then you harvest it and the empty spot rolls again. */
function cyclesFor(k, p, copies, grow) {
  if (!copies) return 0;
  if (p <= 0 || k <= 0) return Infinity;
  const full = Math.floor(copies / k), rest = copies % k;
  return full * (orderStat(k, k, p) + grow) + (rest ? orderStat(rest, k, p) + grow : 0);
}
// Minimum mutation value (wiki "Greenhouse", Decay): how many successful mutations a plant helps with before it can
// decay into a Dead Plant. Plants of the same kind in one greenhouse share one pool. Not listed = unknown, assume 6.
const MUT_VALUE = {
  DEAD_PLANT: 10, FERMENTO: Infinity, MAGIC_JELLYBEAN: Infinity,
  COALROOT: 10, CHOCOBERRY: 10,
  CREAMBLOOM: 8, DUSKBLOOM: 8, THORNSHADE: 8, CINDERSHADE: 8, CHLORONITE: 8, CHEESEBITE: 8, SOGGYBUD: 8,
  BLASTBERRY: 8, NOCTILUME: 8, DO_NOT_EAT_SHROOM: 8, SNOOZLING: 8,
};
const decayAt = d => (d.id in MUT_VALUE ? MUT_VALUE[d.id] : d.kind === 'crop' ? 12 : d.kind === 'mut' && d.r === 'COMMON' ? 10 : 6);
/** Other mutations whose recipe is also met at target t, so they can grow there instead (weights decide which).
    `cells`: Map of slot -> plant id. */
function rivalsIn(t, cells) {
  const m = MUT_BY_ID[t.id], count = {};
  for (const [r, c] of ring(t.r, t.c, m.size)) { const id = cells.get(key(r, c)); if (id) count[id] = (count[id] || 0) + 1; }
  return MUTATIONS.filter(x => x.id !== m.id && x.size === m.size && !x.special && !x.godseed && !x.lonely && x.need.length
    && x.need.every(([id, n]) => (count[id] || 0) >= n)).map(x => x.id);
}
function rivalsAt(t, plants) {
  const cells = new Map();
  for (const p of plants) { const s = DEF[p.id].size; for (let dr = 0; dr < s; dr++) for (let dc = 0; dc < s; dc++) cells.set(key(p.r + dr, p.c + dc), p.id); }
  return rivalsIn(t, cells);
}
/** Rival x is met by target m's own recipe, so no layout can keep it out. */
const inherentRival = (m, x) => MUT_BY_ID[x].need.every(([id, n]) => (MUT_BY_ID[m].need.find(q => q[0] === id) || [0, 0])[1] >= n);

/** Everything about one garden: cycle time, setup, time per target, and plants that will decay. */
function gardenInfo(res, want) {
  const groups = new Set(res.plants.map(p => DEF[p.id]).filter(d => d.kind === 'crop').map(d => d.group || d.id));
  const u = Math.min(10, groups.size + (+st.set.flora || 0)), T = cycleSeconds(u);
  // Plants only count once they're fully grown, so nothing can mutate before the slowest one is.
  const setup = Math.max(0, ...res.plants.map(p => DEF[p.id].stages || 0));
  const spots = {};
  for (const t of res.targets) spots[t.id] = (spots[t.id] || 0) + 1;
  const per = Object.keys(spots).map(id => {
    const m = MUT_BY_ID[id], copies = Math.max(want[id] || 0, 0);
    return { id, spots: spots[id], copies, cycles: cyclesFor(spots[id], m.chance / 100, copies, m.stages || 0) };
  });
  // Each plant helps every target it touches, once per mutation there.
  const perSpot = Object.fromEntries(per.map(x => [x.id, x.copies / x.spots]));
  const touch = new Map();
  for (const t of res.targets) {
    const near = new Set(ring(t.r, t.c, MUT_BY_ID[t.id].size).map(p => key(...p)));
    res.plants.forEach((p, i) => {
      const s = DEF[p.id].size;
      for (let dr = 0; dr < s; dr++) for (let dc = 0; dc < s; dc++) {
        if (near.has(key(p.r + dr, p.c + dc))) { touch.set(i, (touch.get(i) || 0) + perSpot[t.id]); return; }
      }
    });
  }
  // Same-kind plants share one pool: they can start decaying once their combined uses pass the sum of their values.
  const pool = {};
  for (const [i, n] of touch) { const id = res.plants[i].id; pool[id] = pool[id] || { used: 0, cap: 0 }; pool[id].used += n; pool[id].cap += decayAt(DEF[id]); }
  const decays = Object.keys(pool).filter(id => pool[id].used > pool[id].cap);
  for (const x of per) x.rivals = [...new Set(res.targets.filter(t => t.id === x.id).flatMap(t => rivalsAt(t, res.plants)))];
  const cycles = setup + Math.max(0, ...per.map(x => x.cycles));
  return { plants: res.plants, targets: res.targets, per, u, T, setup, cycles, time: cycles * T, decays };
}

/**
 * The whole plan. Mutations are handled deepest first, so each step knows how many copies of its ingredients the
 * later steps use; then the steps are shown simplest first. Mutations that don't fit together get another garden.
 */
function planAll() {
  const finalWant = {}, maxIds = new Set();
  for (const q of st.reqs) {
    if (!MUT_BY_ID[q.id]) continue;
    if (q.max) maxIds.add(q.id); else finalWant[q.id] = (finalWant[q.id] || 0) + Math.max(1, +q.n || 1);
  }
  const all = new Set([...Object.keys(finalWant), ...maxIds]);
  const visit = id => { for (const [x] of recipeOf(MUT_BY_ID[id])) if (MUT_BY_ID[x] && !all.has(x)) { all.add(x); visit(x); } };
  [...all].forEach(visit);
  const extra = {};   // copies later steps plant as ingredients
  const steps = [];
  for (let d = Math.max(0, ...[...all].map(depthOf)); d >= 1; d--) {
    const want = {};
    for (const id of all) {
      if (depthOf(id) !== d) continue;
      const n = Math.max(0, (extra[id] || 0) - (+st.have[id] || 0)) + (finalWant[id] || 0);
      if (n > 0 || maxIds.has(id)) want[id] = n;
    }
    const ingr = {};
    for (const id of all) if (depthOf(id) === d && extra[id]) ingr[id] = extra[id];
    if (!Object.keys(want).length) {
      // You already have every copy this step would make: keep it as a note so the "I already have" box stays.
      if (Object.keys(ingr).length) steps.unshift({ want: {}, gardens: [], manual: [], failed: [], ingr, done: true });
      continue;
    }
    const step = { want: {}, gardens: [], manual: [], failed: [], ingr };
    for (const id of Object.keys(want)) {
      if (!MANUAL[id]) continue;
      step.manual.push({ id, n: want[id] }); step.want[id] = want[id];
      for (const [x, k] of MANUAL[id]) extra[x] = (extra[x] || 0) + k * want[id];
      delete want[id];
    }
    let left = Object.keys(want);
    for (let guard = 0; left.length && guard < 12; guard++) {
      const res = autoPlan(left.map(id => ({ id, n: want[id], max: maxIds.has(id) })), st.fill);
      const got = left.filter(id => res.placed[id]);
      if (!got.length) {
        // Doesn't fit yet, but still plan what it's made from (one recipe's worth each), so the earlier steps show.
        step.failed.push(...left);
        for (const id of left) { step.want[id] = want[id] || 1; for (const [x, k] of recipeOf(MUT_BY_ID[id])) if (MUT_BY_ID[x]) extra[x] = (extra[x] || 0) + k; }
        break;
      }
      for (const id of got) step.want[id] = maxIds.has(id) ? Math.max(res.placed[id], want[id]) : want[id];
      step.gardens.push(gardenInfo(res, step.want));
      for (const p of res.plants) if (MUT_BY_ID[p.id]) extra[p.id] = (extra[p.id] || 0) + 1;
      left = left.filter(id => !res.placed[id]);
    }
    steps.unshift(step);
  }
  return steps;
}

function renderAuto() {
  const box = $('#auto');
  const groups = Object.keys(RORDER).map(r => {
    const ms = PLANNABLE.filter(m => m.r === r);
    return ms.length ? `<optgroup label="${U.pretty(r)}">${ms.map(m => `<option value="${m.id}">${U.esc(m.name)}${m.size > 1 ? ` (${m.size}×${m.size})` : ''}${found && !found.has(m.id) ? ' · not found yet' : ''}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const rows = st.reqs.map((q, i) => {
    const m = MUT_BY_ID[q.id];
    return `<div class="spot">${img(m.id)} <span class="grow">${nameHTML(m.id)}</span>
      ${q.max ? '<span class="chip">as many as fit</span>' : `<input type="number" min="1" max="99" value="${q.n}" data-qn="${i}" style="width:58px" aria-label="How many">`}
      <button class="btn ghost small${q.max ? ' on' : ''}" data-qmax="${i}" title="As many as fit in one garden">Max</button>
      <button class="btn ghost small" data-qdel="${i}" title="Remove">✕</button></div>`;
  }).join('');
  const steps = st.auto || [];
  const [vs, vg] = st.view || [0, 0];
  const total = steps.reduce((n, s) => n + s.gardens.reduce((x, g) => x + g.time, 0), 0);
  const nGardens = steps.reduce((n, s) => n + s.gardens.length, 0);
  const cyc = (c, T) => (c === Infinity ? 'never' : `≈ ${c < 10 ? c.toFixed(1) : Math.round(c)} cycles (${U.dur(c * T)})`);
  const list = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<span class="need">${img(DEF[id].icon)}<b>${n}×</b> ${nameHTML(id)}</span>`).join(' ');
  // Every garden of every step is a round: one greenhouse layout at a time, each starting when the one before is harvested.
  const rounds = roundList(steps);
  const roundOf = (si, gi) => rounds.find(x => x.si === si && x.gi === gi);
  const stepHTML = (s, si) => {
    const title = s.done ? 'nothing: you have enough' : Object.entries(s.want).map(([id, n]) => `${nameHTML(id)}${n ? ` ×${n}` : ''}`).join(', ');
    const time = s.gardens.reduce((x, g) => x + g.time, 0);
    const ingr = Object.keys(s.ingr);
    return `<div class="gh-step${si === vs ? ' on' : ''}${s.done ? ' done' : ''}">
      <div class="gh-step-h"><b>Step ${si + 1}</b> <span class="grow">Grow ${title}</span>${time ? `<span class="muted">≈ ${time === Infinity ? '—' : U.dur(time)}</span>` : ''}</div>
      ${ingr.length ? `<div class="gh-have">${ingr.map(id => `<label>${img(id)}<span>${nameHTML(id)}: ${s.ingr[id]} needed later. I already have</span><input type="number" min="0" max="999" value="${st.have[id] || ''}" placeholder="0" data-have="${id}" style="width:56px"></label>`).join('')}</div>` : ''}
      ${s.manual.map(x => `<p class="hint">${img(x.id)} <b>${U.esc(MUT_BY_ID[x.id].name)} ×${x.n}:</b> ${U.esc(MUT_BY_ID[x.id].special)} You need one Turtlellini and one Blastberry for each, from the steps before.</p>`).join('')}
      ${s.gardens.map((g, gi) => {
        const on = si === vs && gi === vg;
        const count = {};
        for (const p of g.plants) count[p.id] = (count[p.id] || 0) + 1;
        const soils = [...new Set(g.per.map(x => SOIL[MUT_BY_ID[x.id].soil]))];
        return `<div class="gh-garden${on ? ' on' : ''}">
          <div class="gh-garden-h"><b>Round ${roundOf(si, gi).n}</b> <span class="muted">${U.esc(dayText(roundOf(si, gi)))}</span>
            <button class="btn small${on ? '' : ' ghost'}" data-view="${si},${gi}">${on ? 'On the grid' : 'Show on grid'}</button></div>
          <ul class="fx-list">${g.per.map(x => `<li>${nameHTML(x.id)}: ${x.spots} spot${x.spots > 1 ? 's' : ''} for ${x.copies} · ${MUT_BY_ID[x.id].chance}% a cycle · ${cyc(x.cycles, g.T)}${MUT_BY_ID[x.id].stages ? `, counting ${MUT_BY_ID[x.id].stages} cycles to grow` : ''}${x.rivals && x.rivals.length ? `<br><span class="ht-warn">${x.rivals.map(id => U.esc(MUT_BY_ID[id].name)).join(', ')} can grow in ${x.spots > 1 ? 'these spots' : 'this spot'} too (same plants around it), so expect it to take longer and harvest any ${x.rivals.length > 1 ? 'of those' : U.esc(MUT_BY_ID[x.rivals[0]].name)} that appears.</span>` : ''}</li>`).join('')}</ul>
          <div class="path">${list(count)}</div>
          <p class="hint">Cycle ${U.dur(g.T)} (${g.u}/10 unique crops)${g.setup ? ` · ${g.setup} cycles (${U.dur(g.setup * g.T)}) for the plants to grow before anything can mutate` : ''} · Soil for the spots: ${U.esc(soils.join(', '))}.
            ${count.DEAD_PLANT ? '<br>Dead Plants come from plants that decayed (each plant lasts 6 to 12 mutations).' : ''}${g.decays.length ? `<br><b>Will decay:</b> ${g.decays.map(id => U.esc(nameOf(id))).join(', ')} help with more mutations than they last (6 to 12 each, shared by plants of the same kind), so replant them when they turn into Dead Plants.` : ''}</p>
        </div>`;
      }).join('')}
      ${s.failed.length ? `<p class="ht-warn">${s.failed.map(id => U.esc(MUT_BY_ID[id].name)).join(', ')} won't fit. Unlock more slots (🔓 on the Planner tab) or unblock some.</p>` : ''}
    </div>`;
  };
  box.innerHTML = `<div class="card gh-info">
    <b>Auto-planner</b>
    <p class="hint" style="margin:4px 0 8px">Pick the mutations you want. Any mutation they're made from comes first as its own step,
      and mutations that don't fit together get another garden. Gold outlines on the grid are where each one grows.</p>
    <div class="toolbar"><select id="aSel" style="flex:1;min-width:0">${groups}</select>
      <input id="aN" type="number" min="1" max="99" value="1" style="width:58px" aria-label="How many">
      <button id="aAdd" class="btn small">Add</button></div>
    ${rows || '<p class="hint">Nothing added yet.</p>'}
    <label style="display:block;margin-top:8px"><input type="checkbox" id="aFill" ${st.fill ? 'checked' : ''}> Fill spare slots with other crops (faster cycles from the unique-crop bonus)</label>
    <label style="display:block;margin-top:4px"><input type="checkbox" id="aBlock" ${st.tool === 'block' ? 'checked' : ''}> Block slots: click slots on the grid the planner must leave alone${st.blocked.length ? ` (${st.blocked.length} blocked)` : ''}</label>
    <div class="toolbar" style="margin-top:10px"><button id="aGo" class="btn" ${st.reqs.length ? '' : 'disabled'}>${steps.length ? 'Plan again' : 'Make the plan'}</button>
      ${st.blocked.length ? '<button id="aUnblock" class="btn ghost small">Clear blocked slots</button>' : ''}</div>
    ${steps.length ? `<div class="gh-total"><span><b>${steps.length}</b> step${steps.length > 1 ? 's' : ''}</span><span><b>${nGardens}</b> round${nGardens === 1 ? '' : 's'}</span><span>≈ <b>${total === Infinity ? '—' : U.dur(total)}</b> in all${total !== Infinity && total > 0 ? ` (${Math.max(1, Math.ceil(total / 86400))} day${Math.ceil(total / 86400) > 1 ? 's' : ''})` : ''}</span>
      ${nGardens > 1 ? `<span class="grow"></span><button class="btn ghost small" data-step="-1">◀ Previous</button><button class="btn ghost small" data-step="1">Next ▶</button>` : ''}</div>
      ${nGardens > 1 ? `<p class="hint">It doesn't all fit in your greenhouse at once with ${st.open.length - st.blocked.length} slots, so it's split into ${nGardens} rounds. Plant round 1; when its mutations are grown and harvested, clear it and plant round 2, and so on. Days count from when you plant round 1.</p>` : ''}
      <div class="toolbar" style="margin:6px 0 10px"><button id="aMod" class="btn small" title="The mod shows the round you pick as ghost crops in your real greenhouse (/jerry greenhouse)">Send rounds to the mod</button>
        <span class="hint" style="margin:0">Then <code>/jerry greenhouse</code> in game: ghost crops in your greenhouse, round by round, and missing seeds to your craft plan.</span></div>
      ${steps.map(stepHTML).join('')}
      <p class="hint">Times are averages: each empty spot rolls its chance once a growth cycle, the plants around it must be fully grown,
        and a mutation that needs to grow keeps its spot busy until you harvest it. Keep everything watered: each cycle drains 20 water,
        and a plant at −100 stops growing and can't help mutations.</p>` : ''}
  </div>`;
}
/** Every garden of every step, in order, as rounds with the day each starts and ends (days from planting round 1). */
function roundList(steps) {
  const out = [];
  let at = 0;
  (steps || []).forEach((s, si) => s.gardens.forEach((g, gi) => {
    const from = at, to = at + (g.time === Infinity ? 0 : g.time);
    out.push({ n: out.length + 1, si, gi, g, from, to, never: g.time === Infinity });
    at = to;
  }));
  return out;
}
const dayOf = sec => Math.floor(sec / 86400) + 1;
function dayText(r) {
  if (!r) return '';
  if (r.never) return 'can\'t finish (a mutation never appears)';
  const a = dayOf(r.from), b = dayOf(Math.max(r.from, r.to - 1));
  return a === b ? `day ${a}` : `days ${a} to ${b}`;
}

/* ---------- the mod (/jerry greenhouse) ---------- */
// What you plant for each crop or plant: SkyBlock item ids (mutations are planted as their own item).
const SEED = {
  WHEAT: 'SEEDS', CARROT: 'CARROT_ITEM', POTATO: 'POTATO_ITEM', PUMPKIN: 'PUMPKIN_SEEDS', MELON: 'MELON_SEEDS',
  SUGAR_CANE: 'SUGAR_CANE', CACTUS: 'CACTUS', COCOA: 'INK_SACK:3', RED_MUSHROOM: 'RED_MUSHROOM', BROWN_MUSHROOM: 'BROWN_MUSHROOM',
  NETHER_WART: 'NETHER_STALK', SUNFLOWER: 'DOUBLE_PLANT', MOONFLOWER: 'MOONFLOWER', WILD_ROSE: 'WILD_ROSE', FERMENTO: 'FERMENTO',
};
// Ghost colours in game: crops by what they look like, mutations by rarity.
const GHOST = {
  WHEAT: 0xE6C35C, CARROT: 0xF08A24, POTATO: 0xC8A060, PUMPKIN: 0xE07B00, SUGAR_CANE: 0x9BE36B, MELON: 0x5DBB3A, CACTUS: 0x2E8B3A,
  COCOA: 0x8B5A2B, RED_MUSHROOM: 0xD83A3A, BROWN_MUSHROOM: 0x9A6B4A, NETHER_WART: 0x9E1B32, SUNFLOWER: 0xFFE030, MOONFLOWER: 0x6C8CFF,
  WILD_ROSE: 0xFF6FA8, DEAD_PLANT: 0x777777, FERMENTO: 0xB06BFF, FIRE: 0xFF5A1F,
};
const RGHOST = { COMMON: 0xFFFFFF, UNCOMMON: 0x55FF55, RARE: 0x5555FF, EPIC: 0xAA00AA, LEGENDARY: 0xFFAA00 };
/** The plan in the mod's format (config/aceclan_greenhouse.json, one entry per SkyBlock profile). */
function modRounds() {
  const rounds = roundList(st.auto || []);
  const ids = new Set();
  const out = rounds.map(r => {
    const s = st.auto[r.si];
    for (const p of r.g.plants) ids.add(p.id);
    for (const t of r.g.targets) ids.add(t.id);
    return {
      n: r.n, step: r.si + 1, from: Math.round(r.from), to: r.never ? -1 : Math.round(r.to),
      grow: r.g.per.map(x => `${MUT_BY_ID[x.id].name} ×${x.copies}`).join(', '),
      plants: r.g.plants.map(p => ({ id: p.id, r: p.r, c: p.c, s: DEF[p.id].size || 1 })),
      targets: r.g.targets.map(t => ({ id: t.id, r: t.r, c: t.c, s: MUT_BY_ID[t.id].size || 1 })),
      soil: [...new Set(r.g.per.map(x => SOIL[MUT_BY_ID[x.id].soil]))].join(', '),
      manual: s.manual.map(x => `${MUT_BY_ID[x.id].name} ×${x.n}`),
    };
  });
  const info = {};
  for (const id of ids) {
    const d = DEF[id];
    info[id] = { name: d.name, seed: SEED[id] || (d.kind === 'mut' ? id : ''), colour: d.kind === 'mut' ? RGHOST[d.r] : (GHOST[id] || 0xAAAAAA), r: d.r || '' };
  }
  // Mutations no round could fit in your unlocked slots, so the mod can say what's left out
  const wont = [...new Set((st.auto || []).flatMap(s => s.failed || []))].map(id => MUT_BY_ID[id].name);
  return { rounds: out, info, wont, open: st.open.filter(k => !st.blocked.includes(k)), sent: Date.now(), grid: GRID };
}
async function sendToMod() {
  if (!window.ModSync || !ModSync.ready()) { toast('Link the mod first: paste your link code in the Mod sync bar above.'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (!st.auto || !roundList(st.auto).length) { toast('Make the plan first.'); return; }
  const prof = ModSync.profile() || 'default';
  const plan = modRounds();
  try {
    await ModSync.edit('account', 'greenhouse', f => {
      f = f && f.profiles ? f : { profiles: {} };
      const old = f.profiles[prof] || {};
      // keep where the mod found your greenhouse; a new plan starts at round 1
      f.profiles[prof] = Object.assign({}, plan, { anchor: old.anchor || null, round: 0 });
      return f;
    });
    toast(`Sent ${plan.rounds.length} round${plan.rounds.length > 1 ? 's' : ''} to the mod for ${prof}. In game: /jerry greenhouse (after /jerry sync now if Minecraft is open).`);
  } catch (err) { toast(err.message); }
}

/** Put garden gi of step si on the grid. */
function showGarden(si, gi) {
  const s = st.auto && st.auto[si], g = s && s.gardens[gi];
  if (!g) return;
  st.view = [si, gi];
  st.plants = g.plants.map(p => ({ ...p }));
  st.targets = g.targets.map(t => ({ ...t }));
  st.sel = null;
  save(); render();
}
function runPlan(quiet) {
  if (!st.reqs.length) { st.auto = null; save(); renderAuto(); return; }
  if (!quiet && st.plants.length && !st.auto && !confirm('Replace the plants in your layout with the planned ones?')) return;
  planMs = quiet ? 60 : 250;
  st.auto = planAll();
  // Stay on the same step and garden when re-planning, if it still exists.
  const [vs, vg] = st.view || [0, 0];
  const si = st.auto[vs] && st.auto[vs].gardens.length ? vs : st.auto.findIndex(s => s.gardens.length);
  if (si >= 0) showGarden(si, Math.min(vg, st.auto[si].gardens.length - 1));
  else { st.plants = []; st.targets = []; save(); render(); }
  if (!quiet) {
    const n = st.auto.reduce((x, s) => x + s.gardens.length, 0);
    toast(n ? `${st.auto.length} step${st.auto.length > 1 ? 's' : ''}, ${n} garden${n > 1 ? 's' : ''}. Step ${st.view[0] + 1}, garden ${st.view[1] + 1} is on the grid.` : 'Nothing fits. Unlock more slots or unblock some.');
  }
}
const replan = () => { if (st.auto) runPlan(true); else { save(); renderAuto(); } };
function bindAuto() {
  const box = $('#auto');
  box.addEventListener('click', e => {
    const t = e.target;
    if (t.id === 'aAdd') {
      const id = $('#aSel').value, n = Math.max(1, Math.min(99, +$('#aN').value || 1));
      const q = st.reqs.find(x => x.id === id);
      if (q) { q.n += n; q.max = false; } else st.reqs.push({ id, n });
      replan(); return;
    }
    if (t.id === 'aGo') { runPlan(); return; }
    if (t.id === 'aMod') { sendToMod(); return; }
    if (t.id === 'aUnblock') { st.blocked = []; replan(); return; }
    const del = t.closest('[data-qdel]'), max = t.closest('[data-qmax]'), view = t.closest('[data-view]'), step = t.closest('[data-step]');
    if (del) { st.reqs.splice(+del.dataset.qdel, 1); replan(); }
    if (max) { const q = st.reqs[+max.dataset.qmax]; q.max = !q.max; replan(); }
    if (view) { const [si, gi] = view.dataset.view.split(',').map(Number); showGarden(si, gi); }
    if (step && st.auto) {
      const flat = st.auto.flatMap((s, si) => s.gardens.map((_, gi) => [si, gi]));
      const at = flat.findIndex(([a, b]) => a === st.view[0] && b === st.view[1]);
      showGarden(...flat[(at + +step.dataset.step + flat.length) % flat.length]);
    }
  });
  box.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.qn !== undefined) { st.reqs[+t.dataset.qn].n = Math.max(1, Math.min(99, +t.value || 1)); replan(); }
    if (t.dataset.have !== undefined) { st.have[t.dataset.have] = Math.max(0, +t.value || 0); replan(); }
    if (t.id === 'aFill') { st.fill = t.checked; replan(); }
    if (t.id === 'aBlock') { st.tool = t.checked ? 'block' : 'inspect'; save(); $('#grid').dataset.tool = st.tool; }
  });
}

/* ---------- toast ---------- */
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3500);
}

/* ---------- main render ---------- */
function render() {
  analyse();
  // The block tool only exists on the auto-planner tab.
  if (st.tab !== 'auto' && st.tool === 'block') st.tool = 'inspect';
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
  $('#tab-plan').hidden = st.tab === 'guide';
  $('#tab-guide').hidden = st.tab !== 'guide';
  $('#palette').hidden = $('#detail').hidden = st.tab === 'auto';
  $('#auto').hidden = st.tab !== 'auto';
  renderSummary();
  if (st.tab === 'plan') { renderPalette(); renderGrid(); renderSide(); } else if (st.tab === 'auto') { renderGrid(); renderAuto(); } else renderGuide();
}

/* ---------- events ---------- */
function applyTool(r, c, start) {
  const t = st.tool;
  if (t === 'inspect') { if (start) { st.sel = st.sel === key(r, c) ? null : key(r, c); } return true; }
  if (t === 'erase') return removeAt(r, c);
  if (t === 'unlock') { if (start) drag.want = !st.open.includes(key(r, c)); toggleOpen(r, c, drag.want); return true; }
  if (t === 'block') {
    if (!st.open.includes(key(r, c))) return false;
    if (start) drag.want = !st.blocked.includes(key(r, c));
    blockEdit = true;
    st.blocked = st.blocked.filter(k => k !== key(r, c));
    if (drag.want) st.blocked.push(key(r, c));
    return true;
  }
  return place(t, r, c);
}
const drag = { on: false, last: null, want: true };
let blockEdit = false;   // blocked slots changed during this drag, so re-plan when it ends
function bind() {
  document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; save(); render(); } });
  $('#palette').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) { st.tool = b.dataset.tool; save(); renderPalette(); $('#grid').dataset.tool = st.tool; } });
  const grid = $('#grid');
  const cellAt = e => { const el = document.elementFromPoint(e.clientX, e.clientY); const c = el && el.closest('.gh-cell'); return c ? [+c.dataset.r, +c.dataset.c] : null; };
  grid.addEventListener('pointerdown', e => {
    const at = cellAt(e); if (!at || e.button !== 0) return;
    e.preventDefault();
    drag.on = st.tool !== 'inspect'; drag.last = key(...at);
    if (drag.on) grid.setPointerCapture(e.pointerId);
    applyTool(at[0], at[1], true);
    save(); render();
  });
  grid.addEventListener('pointermove', e => {
    if (!drag.on) return;
    const at = cellAt(e); if (!at || key(...at) === drag.last) return;
    drag.last = key(...at);
    if (applyTool(at[0], at[1], false)) { save(); render(); }
  });
  const end = () => { drag.on = false; if (blockEdit) { blockEdit = false; replan(); } };
  grid.addEventListener('pointerup', end); grid.addEventListener('pointercancel', end);

  $('#detail').addEventListener('click', e => {
    const b = e.target.closest('[data-spot]'); if (!b) return;
    const [id, r, c] = b.dataset.spot.split(',');
    place(id, +r, +c); st.sel = key(+r, +c); save(); render();
  });
  $('#guide').addEventListener('click', e => {
    const b = e.target.closest('[data-try]'); if (b) { tryLayout(MUT_BY_ID[b.dataset.try]); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    const p = e.target.closest('[data-plan]');
    if (p) {
      const q = st.reqs.find(x => x.id === p.dataset.plan);
      if (!q) st.reqs.push({ id: p.dataset.plan, n: 1 });
      st.tab = 'auto'; save(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
  $('#gq').addEventListener('input', renderGuide);
  $('#gr').addEventListener('change', renderGuide);
  $('#gf').addEventListener('change', renderGuide);

  $('#clearPlants').addEventListener('click', () => { if (st.plants.length && confirm('Remove every plant from the layout?')) { st.plants = []; st.targets = []; st.sel = null; st.auto = null; save(); render(); } });
  $('#resetSlots').addEventListener('click', () => { if (confirm('Go back to the 12 starting slots?')) { st.open = defaults().open; st.plants = st.plants.filter(p => canPlace(p.id, p.r, p.c)); save(); render(); } });
  $('#unlockAll').addEventListener('click', () => { st.open = []; for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) st.open.push(key(r, c)); save(); render(); });

  for (const k of Object.keys(st.set)) {
    const el = document.getElementById('set-' + k); if (!el) continue;
    el.value = st.set[k];
    el.addEventListener('change', () => { st.set[k] = Math.max(0, +el.value || 0); save(); render(); });
  }
}

/* ---------- from the logged-in profile ---------- */
const LEG_LEVELS = [1, 1, 1, 2, 2, 2, 3, 3, 4, 5]; // legendary shards per attribute level
function shardLevel(n) { let l = 0, s = 0; while (l < 10 && s + LEG_LEVELS[l] <= n) s += LEG_LEVELS[l++]; return l; }
async function loadGarden(force) {
  const [p, g] = await Promise.all([U.myProfile(force), U.myGarden(force)]);
  return { at: Math.min(p.at, g.at), member: p.member, garden: g.garden };
}
function applyProfile(d, fresh) {
  const out = [];
  const gp = d.member.garden_player_data || {};
  found = new Set((gp.discovered_greenhouse_crops || []).map(x => String(x).toUpperCase()));
  $('#gf').hidden = false;
  out.push(`${found.size} of ${MUTATIONS.length} mutations discovered`);

  const slots = (d.garden.greenhouse_slots || []).filter(s => s && inGrid(s.z, s.x)).map(s => key(s.z, s.x));
  if (slots.length) {
    const open = [...new Set([...defaults().open, ...slots])].sort();
    if (fresh || U.changed('gh-slots', open)) {
      st.open = open;
      st.plants = st.plants.filter(p => canPlace(p.id, p.r, p.c));
    }
    out.unshift(`${open.length} unlocked slots`);
  }
  const stacks = (d.member.attributes && d.member.attributes.stacks) || {};
  const shard = { timestalk: shardLevel(stacks.greenhouse_speed || 0), flora: shardLevel(stacks.flora || stacks.unique_bonus || 0) };
  if (fresh || U.changed('gh-shards', shard)) {
    for (const [k, v] of Object.entries(shard)) { st.set[k] = v; const el = document.getElementById('set-' + k); if (el) el.value = v; }
  }
  save(); render();
  return out.join(' · ');
}

bind();
bindAuto();
render();
if (window.ModSync) ModSync.bar($('#modSync'), {
  what: 'your greenhouse rounds',
  note: 'Rounds reach the game when Minecraft starts, or after /jerry sync now. Then /jerry greenhouse.',
  extra: el => { el.innerHTML = '<button class="btn small" data-ghm="send">Send rounds to the mod</button>'; el.onclick = e => { if (e.target.closest('[data-ghm]')) sendToMod(); }; },
});
U.profileBar($('#profileBar'), { what: 'your Greenhouse', load: loadGarden, apply: applyProfile });
