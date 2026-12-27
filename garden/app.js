'use strict';
/* Garden Layout Designer (hypixel.aceclan.lol/garden/): edits the same file as the mod's garden planner (config/aceclan_garden.json, synced as
   "garden" per Minecraft account). Format, from the mod's GardenLayouts.java:
   {projection, allLayers, layer, profiles: {<SkyBlock profile>: {layouts: [{name, baseY, layers: {"<n>": RLE}}], plots: {"<plot>": name}}}}
   A layer is 96x96 cells (x + z*96), each a block letter or "." for nothing; saved run-length ("96.3w93f").
   Layer 0 is the ground at baseY, 1 the block above it. Blocks and presets mirror GardenBlock / GardenPresets.
   Where it's kept: localStorage (LOCAL) always, and the mod's copy through shared/sync.js (ModSync, Jerry's /mc/sync)
   when the page is linked: "Load the mod's layouts" / "Send to the mod". In game the mod draws the picked layout as a
   projection on each plot it's assigned to. 2D editing is on the canvas here; view3d.js is a look-only 3D view.
   Links: ?crop=<preset name> (e.g. ?crop=Melon) opens with that crop's preset applied. */
(() => {
  // A Garden plot is 96 x 96 blocks. Layers go a bit below the ground (water channels) and well above (cocoa walls).
  const SIZE = 96, CELLS = SIZE * SIZE, NONE = '.', MIN_LAYER = -6, MAX_LAYER = 12;
  const BASE_Y = 66;   // a new layout's ground height: the Garden's plot surface
  const LOCAL = 'ace-hypixel.garden.v1';
  const $ = s => document.querySelector(s);
  const esc = U.esc;

  // code, label, colour, SkyBlock item it's placed with (null = nothing), items per block, tip.
  // The codes are what the saved file holds, shared with the mod: never change or reuse one.
  const BLOCKS = [
    ['_', 'Air (keep empty)', '#3A3F55', null, 0, 'Must stay empty: the projection outlines anything in the way'],
    ['d', 'Dirt', '#7A5634', 'DIRT', 1, ''],
    ['f', 'Farmland', '#4E3420', 'DIRT', 1, 'Dirt you hoe'],
    ['w', 'Water', '#2F6BE0', 'WATER_BUCKET', 0, 'Water source. One Water Bucket places them all'],
    ['a', 'Sand', '#DCCF9A', 'SAND', 1, ''],
    ['o', 'Soul Sand', '#54402F', 'SOUL_SAND', 1, ''],
    ['m', 'Mycelium', '#7B6A7E', 'MYCEL', 1, ''],
    ['p', 'Podzol', '#5E4223', 'DIRT-2', 1, ''],
    ['J', 'Jungle Log', '#5B4A21', 'LOG-3', 1, 'For cocoa beans'],
    ['g', 'Glass', '#BFE3EA', 'GLASS', 1, ''],
    ['S', 'Stone', '#7D7D7D', 'STONE', 1, ''],
    ['s', 'Slab', '#9E9E9E', 'STEP', 1, 'Any slab counts as right'],
    ['t', 'Trapdoor', '#9C7A45', 'TRAP_DOOR', 1, 'Any trapdoor counts as right'],
    ['l', 'Glowstone', '#F2D27A', 'GLOWSTONE', 1, ''],
    ['L', 'Sea Lantern', '#CFE6E0', 'SEA_LANTERN', 1, ''],
    ['j', "Jack o' Lantern", '#E59A2A', 'JACK_O_LANTERN', 1, ''],
    ['T', 'Torch', '#FFE070', 'TORCH', 1, ''],
    ['W', 'Wheat', '#D8C04A', 'SEEDS', 1, 'Planted with Seeds, on farmland'],
    ['C', 'Carrot', '#F08A1C', 'CARROT_ITEM', 1, 'On farmland'],
    ['P', 'Potato', '#C9A55A', 'POTATO_ITEM', 1, 'On farmland'],
    ['K', 'Pumpkin stem', '#9AA83A', 'PUMPKIN_SEEDS', 1, 'On farmland, with a fruit spot beside it'],
    ['M', 'Melon stem', '#6FA83A', 'MELON_SEEDS', 1, 'On farmland, with a fruit spot beside it'],
    ['r', 'Fruit spot', '#3F7A2A', null, 0, 'Where a pumpkin or melon grows: empty, or the fruit'],
    ['c', 'Cocoa', '#8A5530', 'INK_SACK-3', 1, 'On the side of a jungle log'],
    ['X', 'Cactus', '#2F8A3A', 'CACTUS', 1, 'On sand, nothing beside it'],
    ['U', 'Sugar Cane', '#8EDB6A', 'SUGAR_CANE', 1, 'Next to water'],
    ['N', 'Nether Wart', '#A52A2A', 'NETHER_STALK', 1, 'On soul sand'],
    ['R', 'Red Mushroom', '#D23A3A', 'RED_MUSHROOM', 1, 'On mycelium or podzol'],
    ['B', 'Brown Mushroom', '#9A6A4A', 'BROWN_MUSHROOM', 1, 'On mycelium or podzol'],
    ['F', 'Sunflower', '#FFD21E', 'DOUBLE_PLANT', 1, 'Two blocks tall: leave the block above free'],
    ['O', 'Moonflower', '#4AA8E0', 'MOONFLOWER', 1, ''],
    ['E', 'Wild Rose', '#E0457A', 'WILD_ROSE', 1, 'Two blocks tall: leave the block above free'],
  ];
  const BY = Object.fromEntries(BLOCKS.map(b => [b[0], { code: b[0], label: b[1], color: b[2], item: b[3], per: b[4], tip: b[5] }]));
  const ERASE = { code: NONE, label: 'Nothing (erase)', color: 'transparent', tip: 'Leaves the block as it is in the world' };

  // Presets, the same patterns as GardenPresets.java: (x, layer, z) -> code or null
  // rows: water every 9th row (x % 9 === 4) hydrates the 4 rows on each side of it, the usual farmland reach.
  // stems: every 3rd row is a dirt "fruit spot" row shared by the stem rows either side of it.
  const rows = (crop, ground) => (x, l) => { const w = x % 9 === 4; return l === 0 ? (w ? 'w' : ground) : l === 1 ? (w ? null : crop) : null; };
  const stems = stem => (x, l) => { const f = x % 3 === 0; return l === 0 ? (f ? 'd' : 'f') : l === 1 ? (f ? 'r' : stem) : null; };
  const flowers = fl => (x, l) => (l === 0 ? 'd' : l === 1 ? fl : null);
  const PRESETS = [
    ['Wheat', 'Classic rows: farmland with water every 9th row, wheat on the rest', rows('W', 'f')],
    ['Carrot', 'Classic rows: farmland with water every 9th row, carrot on the rest', rows('C', 'f')],
    ['Potato', 'Classic rows: farmland with water every 9th row, potato on the rest', rows('P', 'f')],
    ['Nether Wart', 'Classic rows: soul sand with water every 9th row, nether wart on the rest', rows('N', 'o')],
    ['Melon', 'Stem rows in pairs on farmland, each with its own fruit row beside it (fruit on dirt)', stems('M')],
    ['Pumpkin', 'Stem rows in pairs on farmland, each with its own fruit row beside it (fruit on dirt)', stems('K')],
    ['Sugar Cane', 'Water every 3rd row with a cane row on each side of it, on dirt',
      (x, l) => { const w = x % 3 === 1; return l === 0 ? (w ? 'w' : 'd') : l === 1 ? (w ? null : 'U') : null; }],
    ['Cactus', 'Cactus in a checkerboard on sand: no two cacti side by side',
      (x, l, z) => (l === 0 ? 'a' : l === 1 ? ((x + z) % 2 === 0 ? 'X' : '_') : null)],
    ['Cocoa Beans', 'Jungle log walls 3 high with cocoa on both sides, and a walkway every 4th row',
      (x, l) => { const m = x % 4; if (l === 0) return m === 1 ? 'J' : 'd'; if (l < 1 || l > 3) return null; return m === 1 ? 'J' : m === 3 ? '_' : 'c'; }],
    ['Mushroom', 'Mycelium floor with alternating rows of red and brown mushrooms',
      (x, l) => (l === 0 ? 'm' : l === 1 ? (x % 2 === 0 ? 'R' : 'B') : null)],
    ['Sunflower', 'Sunflower on every block of a dirt floor (two blocks tall)', flowers('F')],
    ['Moonflower', 'Moonflower on every block of a dirt floor', flowers('O')],
    ['Wild Rose', 'Wild Rose on every block of a dirt floor (two blocks tall)', flowers('E')],
  ];

  // Plot numbers on the 5x5 garden, from GardenPlots.java (0 = the barn)
  const GRID = [[21, 13, 9, 14, 22], [15, 5, 1, 6, 16], [10, 2, 0, 3, 11], [17, 7, 4, 8, 18], [23, 19, 12, 20, 24]];

  /* ── run-length text, exactly like GardenLayouts.encode/decode ── */
  // ["." x 96, "w" x 3, ...] -> "96.3w..." (a count only in front of runs longer than 1).
  function encode(cells) {
    let s = '';
    for (let i = 0; i < cells.length;) {
      let j = i;
      while (j < cells.length && cells[j] === cells[i]) j++;
      if (j - i > 1) s += (j - i);
      s += cells[i];
      i = j;
    }
    return s;
  }
  // The other way. Unknown block letters (from a newer mod) become "." so they're left alone, not mis-drawn.
  function decode(s) {
    const out = new Array(CELLS).fill(NONE);
    let at = 0, n = 0;
    for (let i = 0; i < s.length && at < CELLS; i++) {
      let c = s[i];
      if (c >= '0' && c <= '9') { n = n * 10 + (+c); continue; }
      const run = Math.max(1, n);
      n = 0;
      if (c !== NONE && !BY[c]) c = NONE;
      for (let k = 0; k < run && at < CELLS; k++) out[at++] = c;
    }
    return out;
  }

  /* ── state ── */
  let file = load();          // the whole garden file (all profiles), as the mod writes it
  let prof = '';              // which profile's layouts we're editing
  let cur = 0;                // index of the layout being edited
  let layer = 1;              // layer being edited (1 = crop layer)
  let block = 'W';            // block code being painted
  let tool = 'paint';         // paint | rect | fill | pick
  let size = 1;               // brush width (1, 3, 5...)
  let rowMode = false;        // paint whole z columns at once (one click = one crop row)
  let undo = [], redo = [];   // snapshots of `cells` (JSON), 40 deep
  let dirty = false;          // changed since the last send to / load from the mod
  let modVersion = 0, modT = 0;
  let cells = {};             // decoded layers of the current layout: {layer: array}
  let cellsOf = null;         // the layout object `cells` belongs to, so flush() always writes back to the right one

  // This browser's copy of the garden file (or an empty one).
  function load() {
    try { const j = JSON.parse(localStorage.getItem(LOCAL) || 'null'); if (j && j.profiles) return j; } catch { /* broken copy */ }
    return { projection: true, allLayers: true, layer: 1, profiles: {} };
  }
  // Save to localStorage; _dirty remembers "not sent to the mod yet" across reloads.
  function saveLocal() {
    flush();
    try { localStorage.setItem(LOCAL, JSON.stringify(Object.assign(file, { _dirty: dirty }))); } catch { /* full */ }
  }
  // The profile being edited (made on first use) and its open layout.
  const P = () => (file.profiles[prof] = file.profiles[prof] || { layouts: [], plots: {} });
  const L = () => P().layouts[cur] || null;

  // Save the open layout's edits, then decode layout i of the current profile for editing.
  function openLayout(i) {
    flush();
    cur = Math.max(0, Math.min(i, P().layouts.length - 1));
    cells = {};
    const l = cellsOf = L();
    if (l) for (const [k, v] of Object.entries(l.layers || {})) cells[k] = decode(v);
    undo = []; redo = [];
  }
  /** Write the decoded layers back into the file (drops empty ones, like Layout.tidy). */
  // It writes into cellsOf, not L(): after a delete, a profile switch or loading the mod's file, L() is already a
  // different layout and writing `cells` there would wipe it.
  function flush() {
    const l = cellsOf;
    if (!l) return;
    const layers = {};
    for (const k of Object.keys(cells).map(Number).sort((a, b) => a - b)) {
      if (cells[k].some(c => c !== NONE)) layers[k] = encode(cells[k]);
    }
    l.layers = layers;
  }
  // Read / write one cell. Layers are only made when something is put in them.
  const get = (ly, x, z) => (cells[ly] ? cells[ly][x + z * SIZE] : NONE);
  function set(ly, x, z, c) {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return;
    if (!cells[ly]) { if (c === NONE) return; cells[ly] = new Array(CELLS).fill(NONE); }
    cells[ly][x + z * SIZE] = c;
  }
  // Undo: call remember() before a change; changed() after it (saves and redraws).
  const snapshot = () => JSON.stringify(cells);
  function remember() { undo.push(snapshot()); if (undo.length > 40) undo.shift(); redo = []; }
  function changed() { dirty = true; saveLocal(); drawAll(); }

  // base, or "base 2", "base 3"... whichever isn't taken in this profile.
  function freeName(base) {
    let n = base;
    for (let i = 2; P().layouts.some(l => l.name === n); i++) n = base + ' ' + i;
    return n;
  }

  /* ── drawing ── */
  const cv = $('#cv'), ctx = cv.getContext('2d');
  let px = 7;   // pixels per block on screen
  // Size the canvas to its box (up to 7 px a block) at the screen's pixel density, then redraw.
  function fit() {
    const w = Math.min(672, cv.parentElement.clientWidth - 4);
    px = Math.max(3, Math.floor(w / SIZE));
    const dpr = window.devicePixelRatio || 1;
    cv.style.width = cv.style.height = px * SIZE + 'px';
    cv.width = cv.height = px * SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  let preview = null; // rectangle being dragged: {x0,z0,x1,z1}
  // The 2D grid: the layer below faded, this layer, grid lines, and the rectangle being dragged.
  // Air ("must stay empty") is drawn as a diagonal line so it can't be mistaken for a block.
  function draw() {
    const W = px * SIZE;
    ctx.fillStyle = '#11141b';
    ctx.fillRect(0, 0, W, W);
    const l = L();
    if (!l) {
      ctx.fillStyle = '#8f8da0'; ctx.font = '15px system-ui'; ctx.textAlign = 'center';
      const msg = 'Make a layout (New, or Start from a crop) to begin';
      if (ctx.measureText(msg).width <= W - 16) ctx.fillText(msg, W / 2, W / 2);
      else { ctx.fillText('Make a layout', W / 2, W / 2 - 11); ctx.fillText('(New, or Start from a crop) to begin', W / 2, W / 2 + 11); }
      return;
    }
    // the layer below, faded, so you can see what you're building on
    const below = cells[layer - 1];
    if (below) {
      ctx.globalAlpha = 0.28;
      for (let i = 0; i < CELLS; i++) { const c = below[i]; if (c !== NONE && c !== '_') { ctx.fillStyle = BY[c].color; ctx.fillRect((i % SIZE) * px, Math.floor(i / SIZE) * px, px, px); } }
      ctx.globalAlpha = 1;
    }
    const here = cells[layer];
    if (here) {
      for (let i = 0; i < CELLS; i++) {
        const c = here[i];
        if (c === NONE) continue;
        const x = (i % SIZE) * px, z = Math.floor(i / SIZE) * px;
        if (c === '_') { ctx.strokeStyle = '#5b6383'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 1, z + 1); ctx.lineTo(x + px - 1, z + px - 1); ctx.stroke(); continue; }
        ctx.fillStyle = BY[c].color; ctx.fillRect(x, z, px, px);
      }
    }
    // grid: faint every block when zoomed in, stronger every 8
    if (px >= 6) {
      ctx.strokeStyle = '#ffffff0d'; ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 1; i < SIZE; i++) { if (i % 8) { ctx.moveTo(i * px + .5, 0); ctx.lineTo(i * px + .5, W); ctx.moveTo(0, i * px + .5); ctx.lineTo(W, i * px + .5); } }
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff22'; ctx.beginPath();
    for (let i = 8; i < SIZE; i += 8) { ctx.moveTo(i * px + .5, 0); ctx.lineTo(i * px + .5, W); ctx.moveTo(0, i * px + .5); ctx.lineTo(W, i * px + .5); }
    ctx.stroke();
    if (preview) {
      const [x0, x1] = [Math.min(preview.x0, preview.x1), Math.max(preview.x0, preview.x1)];
      const [z0, z1] = [Math.min(preview.z0, preview.z1), Math.max(preview.z0, preview.z1)];
      ctx.fillStyle = block === NONE ? '#e2585b44' : BY[block].color + '99';
      ctx.fillRect(x0 * px, z0 * px, (x1 - x0 + 1) * px, (z1 - z0 + 1) * px);
      ctx.strokeStyle = '#fff'; ctx.strokeRect(x0 * px + .5, z0 * px + .5, (x1 - x0 + 1) * px - 1, (z1 - z0 + 1) * px - 1);
    }
  }

  // Layer buttons. Far layers are hidden until used, so the bar stays short: only one spare layer beyond the used ones.
  function drawLayers() {
    const used = new Set(Object.keys(cells).filter(k => cells[k].some(c => c !== NONE)).map(Number));
    let h = '<span class="muted small">Layer</span>';
    for (let i = MAX_LAYER; i >= MIN_LAYER; i--) {
      if (i > 5 && !used.has(i) && i !== layer && i > Math.max(4, ...used) + 1) continue;
      if (i < -2 && !used.has(i) && i !== layer && i < Math.min(-1, ...used) - 1) continue;
      const y = baseY() + i;
      h += `<button data-layer="${i}" class="${i === layer ? 'on' : ''}${used.has(i) ? ' used' : ''}" title="${i === 0 ? 'Ground (Y ' + y + ')' : 'Y ' + y}">${i === 0 ? '0 ground' : i === 1 ? '1 crop' : i}</button>`;
    }
    $('#layers').innerHTML = h;
  }

  // Block buttons in two groups, and the tip for the picked block.
  function drawPalette() {
    const firstCrop = BLOCKS.findIndex(b => b[0] === 'W');   // BLOCKS lists ground/building blocks, then crops from Wheat
    const groups = [['Ground and building', BLOCKS.slice(0, firstCrop)], ['Crops', BLOCKS.slice(firstCrop)]];
    $('#palette').innerHTML = groups.map(([t, list]) => `<div class="gd-pg"><div class="muted small">${t}</div>` +
      list.map(b => `<button data-block="${esc(b[0])}" class="${block === b[0] ? 'on' : ''}" title="${esc(b[1])}"><i style="background:${b[2]}"></i>${esc(b[1])}</button>`).join('') + '</div>').join('') +
      `<div class="gd-pg"><button data-block="." class="${block === NONE ? 'on' : ''}"><i class="erase"></i>Nothing (erase)</button></div>`;
    const b = block === NONE ? ERASE : BY[block];
    $('#tip').innerHTML = `<b>${esc(b.label)}</b>${b.tip ? ': ' + esc(b.tip) : ''}`;
  }

  // The 5x5 plot map: click a plot to give it the open layout (again to clear). Each layout gets its own colour.
  function drawPlots() {
    const p = P(), l = L();
    const names = [...new Set(Object.values(p.plots))];
    // 67 degrees apart on the colour wheel: neighbouring layouts get clearly different colours.
    const hue = n => (names.indexOf(n) * 67) % 360;
    $('#plots').innerHTML = GRID.map(row => row.map(n => {
      if (n === 0) return '<div class="gd-plot barn">Barn</div>';
      const a = p.plots[n];
      const mine = l && a === l.name;
      return `<button class="gd-plot${mine ? ' mine' : ''}${a ? ' set' : ''}" data-plot="${n}" ${a ? `style="--h:${hue(a)}"` : ''} title="Plot ${n}${a ? ': ' + esc(a) : ''}"><b>${n}</b><small>${a ? esc(a) : ''}</small></button>`;
    }).join('')).join('');
  }

  // Materials list: blocks of every layer added up per SkyBlock item (links to the Codex).
  function drawMats() {
    const n = {};
    for (const arr of Object.values(cells)) for (const c of arr) if (c !== NONE) n[c] = (n[c] || 0) + 1;
    const items = {};
    for (const [c, k] of Object.entries(n)) {
      const b = BY[c];
      if (!b || !b.item) continue;
      items[b.item] = items[b.item] || { need: 0, blocks: [] };
      items[b.item].need += b.per ? b.per * k : 0;
      items[b.item].blocks.push(b.label);
    }
    if (items.WATER_BUCKET) items.WATER_BUCKET.need = 1;   // one infinite Water Bucket places every source
    const rows = Object.entries(items).sort((a, b) => b[1].need - a[1].need);
    const total = Object.entries(n).filter(([c]) => c !== '_').reduce((a, [, k]) => a + k, 0);
    $('#mats').innerHTML = rows.length ? `<table class="gd-mtable"><tbody>${rows.map(([id, r]) =>
      `<tr><td><a href="../codex/#${encodeURIComponent(id)}">${esc(r.blocks.join(', '))}</a></td><td class="num">${U.num(r.need)}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">${U.num(total)} blocks planned over every layer.</p>` : '<p class="muted small">Nothing planned yet.</p>';
  }

  // Layout / profile pickers and the "in step with the mod" note.
  function drawTop() {
    const p = P();
    $('#layoutSel').innerHTML = p.layouts.length ? p.layouts.map((l, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${esc(l.name)}</option>`).join('') : '<option value="">No layouts yet</option>';
    for (const b of document.querySelectorAll('[data-act=copy],[data-act=rename],[data-act=delete]')) b.disabled = !L();
    $('#profName').textContent = prof;
    const linked = ModSync.ready();
    $('#profHint').textContent = !linked ? 'Saved in this browser' : dirty ? 'Not sent to the mod yet' : modT ? 'In step with the mod' : '';
    const keys = Object.keys(file.profiles);
    $('#profField').hidden = keys.length < 2 && keys.every(k => k === prof);
    $('#profSel').innerHTML = [...new Set([prof, ...keys])].map(k => `<option${k === prof ? ' selected' : ''}>${esc(k)}</option>`).join('');
    const send = document.querySelector('[data-gd=send]');
    if (send) send.classList.toggle('ghost', !dirty);
  }

  function drawAll() { drawTop(); drawLayers(); drawPalette(); drawPlots(); drawMats(); draw(); draw3d(); }

  /* ── 3D view (view3d.js, loaded the first time it's opened; editing stays on the 2D grid) ── */
  let view3d = null, mode3d = false;
  const baseY = () => (L() || {}).baseY || BASE_Y;
  const draw3d = () => { if (mode3d && view3d) view3d.update({ cells, blocks: BY, layer, baseY: baseY(), upTo: $('#cutAway').checked }); };
  // Switch between the 2D editor and the 3D view (the drawing tools are off in 3D). three.js only loads the first time.
  async function setMode(three) {
    mode3d = three;
    for (const b of document.querySelectorAll('[data-view]')) b.classList.toggle('on', (b.dataset.view === '3d') === three);
    $('#cv').hidden = three; $('#hover').hidden = three;
    $('#view3d').hidden = !three; $('#cutAwayWrap').hidden = !three;
    for (const el of document.querySelectorAll('.gd-tools [data-tool], #sizeSel, #rowMode')) el.disabled = three;
    if (!three) return fit();
    if (!view3d) {
      $('#view3d').innerHTML = '<div class="gd-3d-msg">Loading 3D…</div>';
      try { view3d = await (await import('./view3d.js?v=20261223a')).mount($('#view3d')); }
      catch (err) { $('#view3d').innerHTML = '<div class="gd-3d-msg">3D needs WebGL, which this browser has switched off.</div>'; console.warn(err); return; }
    }
    view3d.resize();
    draw3d();
  }
  document.addEventListener('click', e => { const v = e.target.closest('[data-view]'); if (v) setMode(v.dataset.view === '3d'); });

  /* ── editing ── */
  // Pointer position -> [x, z] cell (the canvas may be scaled by CSS, so use its real on-screen size).
  function cellAt(e) {
    const r = cv.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left) / (r.width / SIZE)), Math.floor((e.clientY - r.top) / (r.height / SIZE))];
  }
  // Paint a brush-sized square at (x, z), or the whole column (all z) in row mode.
  function paintAt(x, z) {
    const h = Math.floor(size / 2);
    if (rowMode) { for (let zz = 0; zz < SIZE; zz++) for (let dx = -h; dx <= h; dx++) set(layer, x + dx, zz, block); return; }
    for (let dz = -h; dz <= h; dz++) for (let dx = -h; dx <= h; dx++) set(layer, x + dx, z + dz, block);
  }
  // Bucket fill: every connected cell (4 directions) with the same block as the clicked one. A stack, not
  // recursion, so a big empty layer (9,216 cells) can't overflow.
  function fillFrom(x, z) {
    const from = get(layer, x, z);
    if (from === block) return;
    const seen = new Uint8Array(CELLS), st = [[x, z]];
    while (st.length) {
      const [a, b] = st.pop();
      if (a < 0 || b < 0 || a >= SIZE || b >= SIZE || seen[a + b * SIZE] || get(layer, a, b) !== from) continue;
      seen[a + b * SIZE] = 1;
      set(layer, a, b, block);
      st.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
    }
  }
  function line(x0, z0, x1, z1) { // so fast strokes don't leave gaps
    const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0), 1);
    for (let i = 0; i <= n; i++) paintAt(Math.round(x0 + (x1 - x0) * i / n), Math.round(z0 + (z1 - z0) * i / n));
  }

  // Mouse / touch on the canvas. One undo step per stroke: remember() on pointer down, changed() on pointer up.
  let down = null;   // last cell of the stroke being drawn (null = not drawing)
  cv.addEventListener('pointerdown', e => {
    if (!L()) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    const [x, z] = cellAt(e);
    if (tool === 'pick') { pick(x, z); return; }
    remember();
    down = { x, z };
    if (tool === 'paint') { paintAt(x, z); draw(); }
    else if (tool === 'fill') { fillFrom(x, z); down = null; changed(); }
    else if (tool === 'rect') { preview = { x0: x, z0: z, x1: x, z1: z }; draw(); }
  });
  cv.addEventListener('pointermove', e => {
    const [x, z] = cellAt(e);
    if (x >= 0 && z >= 0 && x < SIZE && z < SIZE && L()) {
      const c = get(layer, x, z), b = c === NONE ? null : BY[c];
      $('#hover').textContent = `x ${x}, z ${z}, layer ${layer}${b ? ' · ' + b.label : ''}`;
    }
    if (!down) return;
    if (tool === 'paint') { line(down.x, down.z, x, z); down = { x, z }; draw(); }
    else if (tool === 'rect') { preview.x1 = Math.max(0, Math.min(SIZE - 1, x)); preview.z1 = Math.max(0, Math.min(SIZE - 1, z)); draw(); }
  });
  const up = () => {
    if (!down) return;
    if (tool === 'rect' && preview) {
      const [x0, x1] = [Math.min(preview.x0, preview.x1), Math.max(preview.x0, preview.x1)];
      const [z0, z1] = [Math.min(preview.z0, preview.z1), Math.max(preview.z0, preview.z1)];
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) set(layer, x, z, block);
      preview = null;
    }
    down = null;
    changed();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { $('#hover').textContent = ''; });

  // Eyedropper: the top block at (x, z) from this layer downwards.
  function pick(x, z) {
    for (let ly = layer; ly >= MIN_LAYER; ly--) { const c = get(ly, x, z); if (c !== NONE) { block = c; break; } }
    setTool('paint');
    drawPalette();
  }
  function setTool(t) {
    tool = t;
    for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
    cv.style.cursor = t === 'pick' ? 'copy' : 'crosshair';
  }
  // Undo (from = undo, to = redo) or redo (the other way round).
  function doUndo(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    cells = JSON.parse(from.pop());
    changed();
  }

  // Every button in the page's tool bars, by its data-* attribute.
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tool],[data-layer],[data-block],[data-plot],[data-act]');
    if (!t) return;
    if (t.dataset.tool) setTool(t.dataset.tool);
    else if (t.dataset.layer !== undefined) { layer = +t.dataset.layer; drawLayers(); draw(); draw3d(); }
    else if (t.dataset.block !== undefined) { block = t.dataset.block; if (tool === 'pick') setTool('paint'); drawPalette(); }
    else if (t.dataset.plot) {
      const l = L();
      if (!l) return toast('Make a layout first.');
      const p = P(), n = t.dataset.plot;
      if (p.plots[n] === l.name) delete p.plots[n]; else p.plots[n] = l.name;
      changed();
    } else act(t.dataset.act);
  });

  // The layout buttons: new, copy, rename, delete. Plots follow a renamed layout and are cleared with a deleted one.
  function act(a) {
    const p = P(), l = L();
    if (a === 'new') {
      const name = prompt('Name for the new layout', freeName('Layout'));
      if (!name || !name.trim()) return;
      flush();
      p.layouts.push({ name: freeName(name.trim()), baseY: BASE_Y, layers: {} });
      openLayout(p.layouts.length - 1);
      changed();
    } else if (a === 'copy' && l) {
      flush();
      p.layouts.push({ name: freeName(l.name + ' copy'), baseY: l.baseY || BASE_Y, layers: Object.assign({}, l.layers) });
      openLayout(p.layouts.length - 1);
      changed();
    } else if (a === 'rename' && l) {
      const name = (prompt('New name', l.name) || '').trim();
      if (!name || name === l.name) return;
      if (p.layouts.some(x => x.name === name)) return toast('There is already a layout called that.');
      for (const k of Object.keys(p.plots)) if (p.plots[k] === l.name) p.plots[k] = name;
      l.name = name;
      changed();
    } else if (a === 'delete' && l) {
      if (!confirm(`Delete "${l.name}"? Plots using it are cleared too. (The mod keeps its last 5 saved versions if you send this by mistake.)`)) return;
      cells = {};
      p.layouts.splice(cur, 1);
      for (const k of Object.keys(p.plots)) if (p.plots[k] === l.name) delete p.plots[k];
      openLayout(Math.max(0, cur - 1));
      changed();
    }
  }

  $('#layoutSel').addEventListener('change', e => { if (e.target.value !== '') { openLayout(+e.target.value); drawAll(); } });
  $('#profSel').addEventListener('change', e => { flush(); prof = e.target.value; P(); openLayout(0); drawAll(); });
  $('#sizeSel').addEventListener('change', e => { size = +e.target.value; });
  $('#rowMode').addEventListener('change', e => { rowMode = e.target.checked; });
  $('#undoBtn').addEventListener('click', () => doUndo(undo, redo));
  $('#redoBtn').addEventListener('click', () => doUndo(redo, undo));
  for (const [name, tip] of PRESETS) $('#presetSel').insertAdjacentHTML('beforeend', `<option title="${esc(tip)}">${esc(name)}</option>`);
  // Start from a crop: fills layers -1 to 4 with the preset's pattern (a new layout if none is open).
  $('#presetSel').addEventListener('change', e => {
    const pr = PRESETS.find(x => x[0] === e.target.value);
    e.target.value = '';
    if (!pr) return;
    let l = L();
    if (!l) {
      P().layouts.push({ name: freeName(pr[0]), baseY: BASE_Y, layers: {} });
      openLayout(P().layouts.length - 1);
      l = L();
    } else if (Object.values(cells).some(a => a.some(c => c !== NONE)) && !confirm(`Replace layers -1 to 4 of "${l.name}" with the ${pr[0]} pattern?`)) return;
    remember();
    for (let ly = -1; ly <= 4; ly++) delete cells[ly];
    for (let ly = -1; ly <= 4; ly++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const c = pr[2](x, ly, z);
      if (c) set(ly, x, z, c);
    }
    layer = 1;
    toast(pr[1]);
    changed();
  });
  // Keys: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, P R F I tools, [ ] or PageUp/PageDown layers, V 2D/3D.
  document.addEventListener('keydown', e => {
    if (e.target.closest('input,select,textarea')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); doUndo(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doUndo(redo, undo); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'p') setTool('paint'); else if (k === 'r') setTool('rect'); else if (k === 'f') setTool('fill'); else if (k === 'i') setTool('pick');
    else if (k === 'pageup' || k === ']') { layer = Math.min(MAX_LAYER, layer + 1); drawLayers(); draw(); draw3d(); }
    else if (k === 'pagedown' || k === '[') { layer = Math.max(MIN_LAYER, layer - 1); drawLayers(); draw(); draw3d(); }
    else if (k === 'v') setMode(!mode3d);
  });

  let toastT = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500);
  }

  /* ── the mod ── */
  // Take the mod's garden file (quiet = no toast when it has nothing, used on link). The mod's copy wins for every
  // profile it has; profiles only this browser has are kept.
  async function fromMod(quiet) {
    try {
      const r = await ModSync.get('account', 'garden', true);
      modVersion = r.version; modT = r.t;
      if (!r.data || !r.data.profiles) { if (!quiet) toast("The mod hasn't saved any garden layouts yet."); return; }
      flush();
      // keep the mod's other settings and profiles; take its copy of every profile
      const mine = file.profiles;
      file = r.data;
      const want = ModSync.profile() || prof;
      // layouts made here before logging in (kept under "Unknown") move to your profile
      let moved = 0;
      if (mine.Unknown && !file.profiles.Unknown && want !== 'Unknown' && (mine.Unknown.layouts || []).length) {
        const tp = file.profiles[want] = file.profiles[want] || { layouts: [], plots: {} };
        for (const l of mine.Unknown.layouts) if (!tp.layouts.some(x => x.name === l.name)) { tp.layouts.push(l); moved++; }
        for (const [n, name] of Object.entries(mine.Unknown.plots || {})) if (!tp.plots[n]) tp.plots[n] = name;
        delete mine.Unknown;
      }
      for (const [k, v] of Object.entries(mine)) if (!file.profiles[k]) file.profiles[k] = v;
      if (file.profiles[want]) prof = want;
      else if (!file.profiles[prof]) prof = Object.keys(file.profiles)[0] || want;
      dirty = moved > 0;
      openLayout(0);
      saveLocal();
      drawAll();
      if (moved) toast(`Added ${moved} layout${moved === 1 ? '' : 's'} you made here to ${want}. Send to the mod when you're ready.`);
      else if (!quiet) toast(`Loaded ${P().layouts.length} layout${P().layouts.length === 1 ? '' : 's'} from the mod (${ModSync.ago(r.t)}).`);
    } catch (err) { toast(err.message); }
  }
  // Send this profile's layouts to the mod. ModSync.edit reads the newest copy and changes only this profile, so
  // other profiles (and the mod's own settings in the same file) aren't overwritten.
  async function toMod() {
    flush();
    const mineP = JSON.parse(JSON.stringify(P()));
    try {
      const r = await ModSync.edit('account', 'garden', f => {
        f = f && f.profiles ? f : { projection: true, allLayers: true, layer: 1, profiles: {} };
        f.profiles[prof] = mineP;
        return f;
      });
      modVersion = r.version; modT = Date.now() / 1000;
      dirty = false;
      saveLocal(); drawTop();
      toast(`Sent to the mod. It shows up when Minecraft starts, or after /jerry sync now (mod 1.26.1+).`);
    } catch (err) { toast(err.message); }
  }

  // The link bar (shared/sync.js) with this page's Load / Send buttons.
  ModSync.bar($('#modSync'), {
    what: 'your garden layouts',
    note: 'Layouts reach the game when Minecraft starts, or after /jerry sync now on mod 1.26.1 or newer.',
    onLinked: () => { if (!dirty || !P().layouts.length) fromMod(true); else drawTop(); },
    extra: el => {
      el.innerHTML = `<button class="btn small ghost" data-gd="load">Load the mod's layouts</button><button class="btn small${dirty ? '' : ' ghost'}" data-gd="send">Send to the mod</button>`;
      el.onclick = e => {
        const b = e.target.closest('[data-gd]');
        if (!b) return;
        if (b.dataset.gd === 'load') { if (!dirty || confirm('Replace what you changed here with the mod\'s layouts?')) fromMod(false); }
        else toMod();
      };
    },
  });

  /* ── start ── */
  dirty = !!file._dirty;
  delete file._dirty;
  prof = ModSync.profile() || Object.keys(file.profiles)[0] || 'Unknown';
  P();
  openLayout(0);
  const fromLink = new URLSearchParams(location.search).get('crop');
  window.addEventListener('resize', () => { if (mode3d && view3d) view3d.resize(); else fit(); });
  $('#cutAway').addEventListener('change', draw3d);
  drawAll();
  fit();
  if (fromLink) { const s = $('#presetSel'); s.value = fromLink; s.dispatchEvent(new Event('change')); }
  // For the browser console and tests.
  window.GardenDesigner = { encode, decode, get file() { flush(); return file; } };
})();
