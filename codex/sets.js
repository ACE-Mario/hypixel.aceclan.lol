'use strict';
/* Armour set pages in the Codex: #SET:CRIMSON (also ?set=CRIMSON), one page with every piece, the set bonus and the
   upgrade line, and one button that puts the whole set in the craft planner. The mod has the same page (SetScreen).
   Data: ../data/armor_sets.json (scripts/build_armor_sets.py). The first half has no page code, so Node tests it
   (scripts/test_armor_sets.js); the mod's ArmorSets.java does the same sums. */
const Sets = (() => {
  const PRE = 'SET:';
  let byId = new Map(), ofPiece = new Map(), from = new Map();

  function load(j) {
    byId = new Map(); ofPiece = new Map(); from = new Map();
    for (const s of (j && j.sets) || []) {
      byId.set(s.id, s);
      for (const p of s.pieces) { if (!ofPiece.has(p)) ofPiece.set(p, []); ofPiece.get(p).push(s); }
    }
    for (const s of byId.values()) for (const t of s.to || []) { if (!from.has(t)) from.set(t, []); from.get(t).push(s.id); }
  }
  const isSet = id => String(id).startsWith(PRE);
  const get = id => byId.get(isSet(id) ? id.slice(PRE.length) : id) || null;
  const forPiece = id => ofPiece.get(id) || [];

  /** The upgrade line as steps, lowest first: [['CRIMSON'], ['HOT_CRIMSON'], ...]. A step has several sets where the
      line splits (Wither Armor into Necron's, Storm's, Goldor's and Maxor's). */
  function line(id) {
    const walk = next => {
      const out = [], seen = new Set([id]);
      for (let cur = [id]; ;) {
        cur = [...new Set(cur.flatMap(next))].filter(x => byId.has(x) && !seen.has(x));
        if (!cur.length) return out;
        cur.forEach(x => seen.add(x));
        out.push(cur);
      }
    };
    return [...walk(x => from.get(x) || []).reverse(), [id], ...walk(x => (byId.get(x) || {}).to || [])];
  }
  /** Kuudra prestige: what it costs to turn the whole set into the next one, or null. */
  const cost = (low, high) => ((byId.get(low) || {}).cost || {})[high] || null;
  const planURL = s => '../ironman/?items=' + encodeURIComponent(s.pieces.map(p => p + ':1').join(',')) + '&name=' + encodeURIComponent(s.name);

  /** Rows for the Codex list and search, in data/codex/index.json's columns. norm = the search's own clean-up. */
  const rows = norm => [...byId.values()].map(s => Object.assign([PRE + s.id, s.name, s.c, '', `Set · ${s.pieces.length} pieces`, 'set'],
    { n: norm(s.name + ' ' + s.id + ' armour armor set') }));

  /* ---------------- the page (uses app.js's icon, named, link...) ---------------- */
  let have = null;   // item id -> how many, once your profile is read

  async function applyProfile(d) {
    const counts = await Craft.profileCounts(d);
    if (!counts) return 'Your Inventory API is off, so the pieces you have can\'t be read';
    // a piece in the Forge is already yours
    for (const f of Object.values((d.member.forge && d.member.forge.forge_processes) || {})) {
      for (const p of Object.values(f || {})) if (p && p.id) counts[p.id] = (counts[p.id] || 0) + 1;
    }
    have = counts;
    const s = get(current || '');
    if (s && $('#setPieces')) $('#setPieces').innerHTML = piecesHTML(s);
    return 'Pieces you have are ticked';
  }

  const canMake = id => recipesOf(id).some(r => ['craft', 'forge', 'trade', 'kat'].includes(r.type) && inputsOf(r).some(x => x[0] !== COIN));
  function piecesHTML(s) {
    const got = have ? s.pieces.filter(p => have[p] > 0).length : 0;
    return `<h3>Pieces <small>${have ? `you have ${got} of ${s.pieces.length}` : s.pieces.length}</small></h3>
      <div class="cx-uselist">${s.pieces.map(p => {
        const e = byIdItem(p), ok = have && have[p] > 0;
        const ways = [...new Set([...recipesOf(p), ...(wiki[p] || [])].filter(r => !['stars', 'gemslots'].includes(r.type)).map(r => typeName(r.type)))];
        return link(p, `<span class="cx-use${ok ? ' cx-has' : ''}">${icon(p, 32)}<span>${named(p)}<small>${esc([e && e[4], ways.slice(0, 3).join(', ')].filter(Boolean).join(' · '))}</small></span>
          ${have ? `<b class="cx-tick">${ok ? '✔ have' : '✖ missing'}</b>` : ''}</span>`);
      }).join('')}</div>`;
  }
  const byIdItem = id => IDX.find(r => r[0] === id);
  const setChip = (id, on) => link(PRE + id, `<span class="cx-use${on ? ' on' : ''}">${icon(PRE + id, 28)}<span>${named(PRE + id)}${on ? '<small>this set</small>' : ''}</span></span>`);
  const costHTML = (low, high) => {
    const c = cost(low, high);
    return c ? `<div class="cx-note">${esc(byId.get(low).name)} → ${esc(byId.get(high).name)}, all pieces: ${c.map(([i, n]) => stackHTML(i, n, { always: true })).join(' ')}</div>` : '';
  };
  function lineHTML(s) {
    const steps = line(s.id);
    if (steps.length < 2) return '<h3>Upgrade line</h3><p class="muted">This set isn\'t made from another set, and nothing upgrades it.</p>';
    return `<h3>Upgrade line</h3><div class="cx-line">${steps.map(st => `<div class="cx-step">${st.map(x => setChip(x, x === s.id)).join('')}</div>`).join('<span class="cx-arrow">→</span>')}</div>
      ${(from.get(s.id) || []).map(x => costHTML(x, s.id)).join('')}${(s.to || []).map(x => costHTML(s.id, x)).join('')}`;
  }
  function bonusHTML(s) {
    if (!s.bonus) return '<span class="muted">No set bonus: each piece only has its own stats.</span>';
    const tiered = s.bonus.some(b => /Tiered Bonus/.test(b[0]));
    return s.bonus.map(b => b.map((l, i) => `<div${i ? '' : ' class="cx-tip-name"'}>${U.mcText(l) || '&nbsp;'}</div>`).join('')).join('<div>&nbsp;</div>')
      + (tiered ? '<div>&nbsp;</div><div class="muted">Tiered: it grows with each piece you wear.\nThe numbers are from the plain tooltip.</div>' : '');
  }

  function show(id) {
    const s = get(id), el = $('#item');
    current = PRE + s.id;
    $('#browse').hidden = true;
    el.hidden = false;
    document.title = s.name + ' · ACE Codex';
    const raw = s.pieces.filter(p => !canMake(p));
    el.innerHTML = `
      <a class="cx-back" href="#">← All items</a>
      <div class="cx-head">
        ${icon(current, 64)}
        <div class="cx-title"><h2>${named(current)}</h2>
          <div class="cx-sub">Set of ${s.pieces.length} pieces · <code>${esc(current)}</code></div></div>
        <div class="cx-actions">
          <a class="btn" id="addSet" href="${esc(planURL(s))}">＋ Add set to craft plan</a>
          ${raw.length ? `<div class="cx-note">${raw.length === s.pieces.length ? 'No piece has a recipe' : 'No recipe for ' + raw.map(p => esc(nameOf(p))).join(', ')}: the plan lists ${raw.length === 1 ? 'it' : 'them'} as something to get.</div>` : ''}
          <div class="cx-links"><button class="linkbtn" id="copyLink">Copy link</button></div>
        </div>
      </div>
      <div class="cx-cols">
        <div class="cx-left"><div class="cx-tip">${bonusHTML(s)}</div></div>
        <div class="cx-right"><div id="setProfile"></div><div id="setPieces">${piecesHTML(s)}</div><div id="setLine">${lineHTML(s)}</div></div>
      </div>`;
    U.profileBar($('#setProfile'), { what: 'the pieces you have', apply: applyProfile });
  }

  /** "Part of: Crimson Armor" on a piece's own page. */
  const partOf = id => forPiece(id).length ? `<div class="cx-partof">Part of ${forPiece(id).map(s => link(PRE + s.id, named(PRE + s.id))).join(', ')}</div>` : '';

  return { load, isSet, get, forPiece, line, cost, planURL, rows, show, partOf };
})();
if (typeof module !== 'undefined') module.exports = Sets;
