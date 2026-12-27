'use strict';
/* Fairy Souls: every soul on a map of its island, ticks for the ones you've found, the shortest walk
   through the rest, and Tia's exchange rewards.

   Data: ../data/fairy_souls.json (scripts/extract_fairy_souls.py, from the wiki's "Fairy Souls/List"):
     { total, islands: [{ key, name, souls: [{ n, x, y, z, where, what, walk }] }], other: [...], exchange: {...} }
   Island pictures: ../map/islands.js (the Clan Map's; x1,z1 = top-left block, x2,z2 = bottom-right block).
   Profile: member.fairy_soul = { total_collected, unspent_souls, fairy_exchanges }. Hypixel only shares the
   total, not WHICH souls, so the per-soul ticks are kept in this browser. */

const KEY = 'ace-hypixel.fairysouls.v1';
const $ = s => document.querySelector(s);
const SVGNS = 'http://www.w3.org/2000/svg';

// st.found: island key -> array of the wiki numbers you've ticked. st.start: island key -> soul number the walk starts at.
let st = Object.assign({ tab: 'hub', found: {}, start: {}, f: { show: 'left', walkOnly: false, route: true } }, U.readLS(KEY, {}));
st.f = Object.assign({ show: 'left', walkOnly: false, route: true }, st.f);
const save = () => U.writeLS(KEY, st);

let D = null;          // fairy_souls.json
let api = null;        // { total, unspent, exchanges } from the profile, or null when not logged in
let view = null;       // the map's current viewBox { x, y, w, h } (block coordinates)

/* ---------- ticks ---------- */
const island = () => D.islands.find(i => i.key === st.tab) || D.islands[0];
const foundSet = k => new Set(st.found[k] || []);
const isFound = (k, s) => foundSet(k).has(s.n);
function setFound(k, n, on) {
  const s = foundSet(k);
  if (on) s.add(n); else s.delete(n);
  st.found[k] = [...s];
  save();
}
const ticked = k => (st.found[k] || []).length;
const tickedAll = () => D.islands.reduce((a, i) => a + ticked(i.key), 0);
const hasXYZ = s => s.x != null && s.z != null;

/* ---------- the walk ---------- */
/** Souls still to find on this island (with coordinates, and walkable ones only if that box is ticked), in the
    shortest walking order from the chosen start soul. */
function walk(isl) {
  const left = isl.souls.filter(s => hasXYZ(s) && !isFound(isl.key, s) && (!st.f.walkOnly || s.walk !== false));
  if (!left.length) return { list: [], length: 0 };
  const start = Math.max(0, left.findIndex(s => s.n === st.start[isl.key]));
  const r = FsRoute.plan(left, start);
  return { list: r.order.map(i => left[i]), length: r.length };
}

/* ---------- stats + Tia ---------- */
function stats() {
  const E = D.exchange;
  const total = api ? api.total : tickedAll();
  $('#total').textContent = `${total}/${D.total}`;
  $('#totalInfo').textContent = api ? `${D.total - total} still out there` : 'From your ticks (log in for your real total)';
  const ex = api ? api.exchanges : Math.floor(total / E.souls);
  const slotsHad = E.backpack_at.filter(x => x <= ex).length;
  const nextSlot = E.backpack_at.find(x => x > ex);
  const ready = api ? Math.floor(api.unspent / E.souls) : 0;
  const pct = (a, b) => Math.min(100, a / Math.max(1, b) * 100).toFixed(1);
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Found</div><div class="v">${total} <small class="muted">/ ${D.total}</small></div>
      <div class="bar ${total >= D.total ? 'full' : ''}"><span style="width:${pct(total, D.total)}%"></span></div>
      <div class="hint">${api ? `${tickedAll()} ticked on this page` : 'Ticked on this page'}</div></div>
    <div class="stat"><div class="k">Exchanges with Tia</div><div class="v">${ex} <small class="muted">/ ${Math.floor(D.total / E.souls)}</small></div>
      <div class="hint">${ready ? `<b>${ready}</b> ready to hand in (${api.unspent} souls waiting)` : 'Every 5 souls = 1 exchange'}</div></div>
    <div class="stat"><div class="k">Backpack slots from souls</div><div class="v">${slotsHad} <small class="muted">/ ${E.backpack_at.length}</small></div>
      <div class="hint">${!nextSlot ? 'All of them' : total >= nextSlot * E.souls
        ? `Next at exchange ${nextSlot}: you have the souls, hand them to Tia`
        : `Next at exchange ${nextSlot} (${nextSlot * E.souls} souls, ${nextSlot * E.souls - total} to go)`}</div></div>
    <div class="stat"><div class="k">SkyBlock XP from Tia</div><div class="v">${ex * E.xp}</div>
      <div class="hint">of ${Math.floor(D.total / E.souls) * E.xp} possible</div></div>`;
  if (api && Math.abs(api.total - tickedAll()) > 0) {
    $('#totalInfo').textContent += ` · ${tickedAll()} ticked here`;
  }
}

function tiaHTML() {
  const E = D.exchange;
  const total = api ? api.total : tickedAll();
  const ex = api ? api.exchanges : Math.floor(total / E.souls);
  return `<p class="hint">Hand souls to Tia the Fairy in the Hub's Wilderness, 5 at a time. Every exchange gives ${E.xp} SkyBlock XP, and these exchanges also add a backpack slot to your Storage.
    ${api ? `You've done <b>${ex}</b> exchanges${api.unspent ? ` and have <b>${api.unspent}</b> souls waiting to hand in` : ''}.` : 'Log in to see how many you have done.'}</p>
    <div class="fs-slots">${E.backpack_at.map((x, i) => `<span class="fs-slot ${x <= ex ? 'have' : ''}" title="Backpack slot ${i + 1}: exchange ${x} (${x * E.souls} souls)">
      <b>${x * E.souls}</b><small>slot ${i + 1}</small></span>`).join('')}</div>`;
}

function otherHTML() {
  const dung = D.islands.find(i => i.key === 'dungeons');
  return `<p class="hint">These count towards the ${D.total}, but you can't walk to them. Hypixel doesn't say which you have, so check your Quest Log (SkyBlock Menu, then Quest Log, then Fairy Souls) for the breakdown.</p>
    <ul class="fs-other">${D.other.map(o => `<li><b>${U.esc(o.name)}</b> <span class="muted">(${o.count})</span>: ${U.esc(o.how)}</li>`).join('')}
    ${dung ? `<li><b>Dungeon rooms</b> <span class="muted">(${dung.souls.length})</span>: inside certain Catacombs rooms, which move every run. See the <a href="#dungeons" data-go="dungeons">Dungeons tab</a>.</li>` : ''}</ul>`;
}

/* ---------- tabs ---------- */
function tabs() {
  $('#tabs').innerHTML = D.islands.map(i => {
    const n = ticked(i.key), of = i.souls.length;
    return `<button role="tab" data-tab="${i.key}" class="tab ${i.key === st.tab ? 'on' : ''} ${n >= of ? 'done' : ''}">${U.esc(i.name)} <span class="n">${n}/${of}</span></button>`;
  }).join('');
}

/* ---------- map ---------- */
/** The island picture for a tab, from the Clan Map's list (null if the map has no picture of it). */
const pic = isl => (window.ISLANDS || []).find(p => p.key === isl.key) || null;

/** Box (in blocks) that holds the whole island: the picture's corners, or every soul with some room round them. */
function bounds(isl) {
  const p = pic(isl);
  if (p) return { x: p.x1, y: p.z1, w: p.x2 - p.x1, h: p.z2 - p.z1 };
  const pts = isl.souls.filter(hasXYZ);
  if (!pts.length) return null;
  const xs = pts.map(s => s.x), zs = pts.map(s => s.z);
  const pad = 30, x1 = Math.min(...xs) - pad, x2 = Math.max(...xs) + pad, z1 = Math.min(...zs) - pad, z2 = Math.max(...zs) + pad;
  return { x: x1, y: z1, w: x2 - x1, h: z2 - z1 };
}

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function drawMap(isl, route) {
  const box = $('#map');
  const b = bounds(isl);
  box.innerHTML = '';
  if (!b) {
    box.innerHTML = `<p class="empty-note">These souls are in Dungeon rooms, which move every run, so there's no map. The list says how to spot each room.</p>`;
    return;
  }
  if (!view || view.key !== isl.key) view = Object.assign({ key: isl.key }, b);
  const svg = el('svg', { viewBox: `${view.x} ${view.y} ${view.w} ${view.h}`, role: 'img', 'aria-label': `Map of ${isl.name} with its Fairy Souls` }, box);
  // Sizes below are in blocks, so they'd shrink when you zoom in: scale them with the zoom so dots stay the same size on screen.
  const k = view.w / 500;
  const p = pic(isl);
  if (p) el('image', { href: '../map/' + p.img, x: p.x1, y: p.z1, width: p.x2 - p.x1, height: p.z2 - p.z1, preserveAspectRatio: 'none' }, svg);
  else {
    // no picture: a faint grid every 50 blocks so distances still read
    el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, class: 'fs-blank' }, svg);
    for (let x = Math.ceil(b.x / 50) * 50; x < b.x + b.w; x += 50) el('line', { x1: x, x2: x, y1: b.y, y2: b.y + b.h, class: 'fs-grid' }, svg);
    for (let z = Math.ceil(b.y / 50) * 50; z < b.y + b.h; z += 50) el('line', { x1: b.x, x2: b.x + b.w, y1: z, y2: z, class: 'fs-grid' }, svg);
  }
  // the walk: a line through the souls still to find, in order
  if (st.f.route && route.list.length > 1) {
    el('polyline', { points: route.list.map(s => `${s.x},${s.z}`).join(' '), class: 'fs-route', 'stroke-width': 2.2 * k }, svg);
  }
  const step = new Map(route.list.map((s, i) => [s.n, i + 1]));
  for (const s of isl.souls.filter(hasXYZ)) {
    const f = isFound(isl.key, s), i = step.get(s.n);
    const g = el('g', { class: `fs-dot ${f ? 'found' : 'left'} ${i === 1 ? 'first' : ''}`, 'data-n': s.n, tabindex: 0 }, svg);
    el('circle', { cx: s.x, cy: s.z, r: (i === 1 ? 7 : 5.5) * k, 'stroke-width': 1.6 * k }, g);
    if (i && st.f.route) {
      const t = el('text', { x: s.x, y: s.z + 2.6 * k, 'font-size': 7 * k }, g);
      t.textContent = i;
    }
    const tip = el('title', {}, g);
    tip.textContent = `#${s.n} ${s.where}: ${s.what} (${s.x}, ${s.y}, ${s.z})${f ? ' · found' : i ? ` · stop ${i} of the walk` : ''}. Click to ${f ? 'untick' : 'tick'}.`;
  }
  panZoom(svg, b);
}

/** Drag to pan, wheel or pinch to zoom, all by changing the SVG viewBox (no re-render, so it stays smooth). */
function panZoom(svg, b) {
  const set = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  const toBlocks = (cx, cy) => {
    const r = svg.getBoundingClientRect();
    // the SVG keeps its aspect ratio (xMidYMid meet), so work out the real scale and the letterbox offset
    const s = Math.min(r.width / view.w, r.height / view.h);
    const ox = (r.width - view.w * s) / 2, oy = (r.height - view.h * s) / 2;
    return { x: view.x + (cx - r.left - ox) / s, y: view.y + (cy - r.top - oy) / s, s };
  };
  const zoom = (cx, cy, f) => {
    const at = toBlocks(cx, cy);
    const w = Math.min(b.w * 1.5, Math.max(40, view.w * f)), h = view.h * (w / view.w);
    view.x = at.x - (at.x - view.x) * (w / view.w);
    view.y = at.y - (at.y - view.y) * (h / view.h);
    view.w = w; view.h = h;
    set();
  };
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.clientX, e.clientY, e.deltaY > 0 ? 1.18 : 1 / 1.18); }, { passive: false });
  svg.addEventListener('dblclick', e => { if (!e.target.closest('.fs-dot')) zoom(e.clientX, e.clientY, 0.5); });
  // pointer drag (mouse and one finger); two fingers = pinch zoom
  const pts = new Map();
  let last = null, pinch = 0, moved = 0, downDot = null;
  svg.addEventListener('pointerdown', e => {
    // remember the dot under the finger now: once the SVG captures the pointer, pointerup's target is the SVG itself
    downDot = e.target.closest('.fs-dot');
    pts.set(e.pointerId, e); svg.setPointerCapture(e.pointerId); last = e; moved = 0;
  });
  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, e);
    if (pts.size === 2) {
      const [a, c] = [...pts.values()];
      const d = Math.hypot(a.clientX - c.clientX, a.clientY - c.clientY);
      if (pinch) zoom((a.clientX + c.clientX) / 2, (a.clientY + c.clientY) / 2, pinch / d);
      pinch = d; moved = 99;
      return;
    }
    const s = toBlocks(0, 0).s;
    view.x -= (e.clientX - last.clientX) / s;
    view.y -= (e.clientY - last.clientY) / s;
    moved += Math.abs(e.clientX - last.clientX) + Math.abs(e.clientY - last.clientY);
    last = e;
    set();
  });
  const up = e => {
    pts.delete(e.pointerId); pinch = 0;
    // a click that didn't drag on a dot ticks it
    if (moved < 5 && downDot) toggle(downDot.dataset.n);
    downDot = null;
  };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = 0; });
  svg.addEventListener('keydown', e => { const d = e.target.closest('.fs-dot'); if (d && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(d.dataset.n); } });
}

function toggle(n) {
  const isl = island(), s = isl.souls.find(x => x.n === n);
  if (!s) return;
  setFound(isl.key, n, !isFound(isl.key, s));
  render();
}

/* ---------- list ---------- */
function listHTML(isl, route) {
  const q = $('#q').value.trim().toLowerCase();
  const step = new Map(route.list.map((s, i) => [s.n, i + 1]));
  // still-to-find souls in walking order first, then the rest in wiki order
  const rows = isl.souls.slice().sort((a, b) => (step.get(a.n) || 1e9) - (step.get(b.n) || 1e9)).filter(s => {
    const f = isFound(isl.key, s);
    if (st.f.show === 'left' && f) return false;
    if (st.f.show === 'found' && !f) return false;
    if (q && !`${s.n} ${s.where} ${s.what}`.toLowerCase().includes(q)) return false;
    return true;
  });
  $('#count').textContent = `${rows.length} shown · ${ticked(isl.key)} of ${isl.souls.length} on ${isl.name} ticked`;
  if (!rows.length) return `<li class="empty-note">${st.f.show === 'left' && ticked(isl.key) >= isl.souls.length ? `Every soul on ${U.esc(isl.name)} found 🎉` : 'Nothing matches.'}</li>`;
  return rows.map(s => {
    const f = isFound(isl.key, s), i = step.get(s.n);
    const xyz = hasXYZ(s) ? `${s.x} ${s.y} ${s.z}` : '';
    return `<li class="fs-item ${f ? 'found' : ''}">
      <label class="fs-tick"><input type="checkbox" data-tick="${U.esc(s.n)}" ${f ? 'checked' : ''} aria-label="Found soul ${U.esc(s.n)}"></label>
      <span class="fs-step">${i && st.f.route ? i : ''}</span>
      <div class="fs-body">
        <div><b>${U.esc(s.where)}</b> <span class="muted">#${U.esc(s.n)}</span>
          ${s.walk === false ? '<span class="chip">Needs a jump, AOTV or pearl</span>' : ''}</div>
        <div class="hint">${U.esc(s.what)}</div>
        <div class="fs-acts">${xyz ? `<button type="button" class="btn ghost small" data-copy="${xyz}" title="Copy x y z">${xyz}</button>` : ''}
          ${i && i !== 1 ? `<button type="button" class="btn ghost small" data-start="${U.esc(s.n)}" title="Plan the walk from here">Start here</button>` : ''}</div>
      </div></li>`;
  }).join('');
}

/* ---------- render ---------- */
function render() {
  stats();
  tabs();
  const isl = island();
  const route = walk(isl);
  drawMap(isl, route);
  $('#list').innerHTML = listHTML(isl, route);
  $('#routeInfo').textContent = route.list.length
    ? `${route.list.length} souls to find here: about ${U.num(Math.round(route.length))} blocks of walking (climbing counts 1.5x), starting at ${route.list[0].where} #${route.list[0].n}. Scroll to zoom, drag to move, click a soul to tick it.`
    : (bounds(isl) ? `Nothing left to find on ${isl.name}.` : '');
  $('#tia').innerHTML = tiaHTML();
  $('#other').innerHTML = otherHTML();
}

function bind() {
  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    go(b.dataset.tab);
  });
  const go = k => { st.tab = k; save(); history.replaceState(null, '', '#' + k); render(); };
  $('#fShow').value = st.f.show;
  $('#fShow').addEventListener('change', e => { st.f.show = e.target.value; save(); render(); });
  $('#walkOnly').checked = st.f.walkOnly;
  $('#walkOnly').addEventListener('change', e => { st.f.walkOnly = e.target.checked; save(); render(); });
  $('#showRoute').checked = st.f.route;
  $('#showRoute').addEventListener('change', e => { st.f.route = e.target.checked; save(); render(); });
  $('#zoomReset').addEventListener('click', () => { view = null; render(); });
  let qt;
  $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(render, 150); });
  $('#allFound').addEventListener('click', () => { const i = island(); st.found[i.key] = i.souls.map(s => s.n); save(); render(); });
  $('#noneFound').addEventListener('click', () => { st.found[island().key] = []; save(); render(); });
  $('#copyRoute').addEventListener('click', () => {
    const isl = island(), r = walk(isl);
    const text = r.list.map((s, i) => `${i + 1}. ${isl.name} #${s.n} at ${s.x} ${s.y} ${s.z}: ${s.where}, ${s.what}`).join('\n');
    copy(text || `Nothing left to find on ${isl.name}.`, $('#copyRoute'));
  });
  document.addEventListener('change', e => {
    const t = e.target.closest('[data-tick]'); if (!t) return;
    setFound(island().key, t.dataset.tick, t.checked); render();
  });
  document.addEventListener('click', e => {
    const c = e.target.closest('[data-copy]'); if (c) { copy(c.dataset.copy, c); return; }
    const s = e.target.closest('[data-start]'); if (s) { st.start[island().key] = s.dataset.start; save(); render(); return; }
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); scrollTo({ top: 0, behavior: 'smooth' }); }
  });
  const fromHash = () => { const h = (location.hash || '').slice(1); if (h && h !== st.tab && D.islands.some(i => i.key === h)) { st.tab = h; save(); render(); } };
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

/** Copy text, and show "Copied" on the button for a moment (or the text itself if the clipboard is blocked). */
function copy(text, btn) {
  const old = btn.textContent;
  const done = msg => { btn.textContent = msg; setTimeout(() => { btn.textContent = old; }, 1200); };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done('Copied'), () => prompt('Copy this:', text));
  else done(text);
}

/** The profile's soul count. Older profiles used flat keys, newer ones a fairy_soul object. */
function apply(d) {
  const m = d.member, fs = m.fairy_soul || {};
  const total = +(fs.total_collected ?? m.fairy_souls_collected ?? 0);
  api = {
    total,
    unspent: +(fs.unspent_souls ?? m.fairy_souls ?? 0),
    exchanges: +(fs.fairy_exchanges ?? m.fairy_exchanges ?? 0),
  };
  render();
  return `${total}/${D.total} Fairy Souls`;
}

fetch('../data/fairy_souls.json').then(r => r.json()).then(d => {
  D = d;
  if (!D.islands.some(i => i.key === st.tab)) st.tab = D.islands[0].key;
  bind(); render();
  U.profileBar($('#profileBar'), { what: 'your Fairy Souls', apply });
}).catch(err => { $('#list').innerHTML = '<li class="empty-note">Could not load the Fairy Soul list. Try refreshing.</li>'; console.error(err); });
