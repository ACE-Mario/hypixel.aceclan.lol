'use strict';
/* Sack maths, no page and no network: what every sack holds, how full each item is, which sacks are missing and what
   the next size costs. The mod has the same rules in SackEngine.java, so change both together.
   Data: ../data/sacks.json (scripts/extract_sacks.py). Node test: scripts/test_sacks_engine.js. */
(function (root) {
  // No villager trades: NEU still lists one for the Winter Sack that the wiki doesn't know
  const MADE = { craft: 'Craft', forge: 'Forge', npc: 'NPC shop', skymart: 'SkyMart' };
  const NEAR = 0.9;
  const RUNE = /^RUNE_(.+)_(\d+)$/;

  /** The API writes INK_SACK:3, recipes and sacks.json write INK_SACK-3. */
  const norm = id => String(id).replace(/:/g, '-');
  /** The Codex's id for something in a sack: RUNE_ICE_1 is ICE_RUNE;1. */
  const codexId = id => { const m = RUNE.exec(id); return m ? `${m[1]}_RUNE;${m[2]}` : id; };

  function model(data) {
    const m = { data, families: data.families, sacks: new Map(), holders: new Map() };
    for (const f of data.families) {
      f.sacks.forEach((s, i) => m.sacks.set(s.id, { f, s, i }));
      for (const it of f.items) {
        if (!m.holders.has(it)) m.holders.set(it, []);
        m.holders.get(it).push(f);
      }
    }
    return m;
  }
  const holders = (m, id) => m.holders.get(id) || (RUNE.test(id) ? m.families.filter(f => f.prefix && id.startsWith(f.prefix)) : []);

  /** Items that share a capacity share a key: [key, weight]. Everything else is its own key and weighs 1. */
  function keyOf(m, id) {
    for (const f of holders(m, id)) for (const p in f.pool || {}) if (id.startsWith(p)) return [id.slice(p.length), f.pool[p]];
    return [id, 1];
  }

  /** One sack's capacity: its own "Capacity" line when known, else its size with any Pocket Sack-in-a-Sacks. */
  function sackCap(m, o) {
    const e = m.sacks.get(o.id);
    return o.cap > 0 ? o.cap : e ? e.s.cap * (1 + m.data.pocket.add * Math.min(o.pss || 0, m.data.pocket.max)) : 0;
  }

  /** Sack Size attribute level from the shards fused in. */
  function sizeLevel(m, fused) {
    let l = 0, left = fused || 0;
    for (const n of m.data.size.steps) { if (left < n) break; left -= n; l++; }
    return l;
  }

  /** The most of one item your sacks hold. Sacks of one kind add up; different kinds (and Beginner sacks) don't. */
  function capacity(m, owned, id, lvl) {
    let best = 0;
    for (const f of holders(m, id)) {
      let sum = 0;
      for (const o of owned) {
        const e = m.sacks.get(o.id);
        if (!e || e.f !== f) continue;
        if (e.s.items) { if (e.s.items.includes(id)) best = Math.max(best, sackCap(m, o)); } else sum += sackCap(m, o);
      }
      best = Math.max(best, sum);
    }
    return Math.floor(best * (100 + (lvl || 0)) / 100);
  }

  /** "Stored: 1,234/20k" -> {cap: 20000, step: 1000}: the menu rounds, so step says how much. */
  function parseCap(text) {
    const m = /Stored: [\d,.]+[kKmM]?\s*\/\s*([\d,]+)(?:\.(\d+))?([kKmM]?)/.exec(text);
    if (!m) return null;
    const unit = { k: 1e3, m: 1e6 }[m[3].toLowerCase()] || 1, dec = m[2] || '';
    return { cap: Math.round(parseFloat(m[1].replace(/,/g, '') + '.' + (dec || 0)) * unit), step: unit / Math.pow(10, dec.length) };
  }

  /** The cheapest way to make one sack when the ones in `own` (a Set) go in for free.
      unit(id) prices one material (null = no way known, or no prices yet). */
  function way(recipes, own, unit) {
    let best = null;
    for (const r of recipes || []) {
      if (!MADE[r.type]) continue;
      const ins = r.ins.filter(([id]) => !own.has(id));
      const c = { v: 0, coins: 0, grind: 0, cur: {}, need: {}, how: MADE[r.type], req: r.req || null };
      let ok = true;
      for (const [id, n] of ins) {
        const u = unit(id);
        if (!u) { ok = false; break; }
        c.v += u.v * n; c.coins += u.coins * n; c.grind += u.grind * n;
        for (const k in u.cur) c.cur[k] = (c.cur[k] || 0) + u.cur[k] * n;
        for (const k in u.need) c.need[k] = (c.need[k] || 0) + u.need[k] * n;
      }
      const w = { how: MADE[r.type], req: r.req || null, ins, uses: r.ins.map(x => x[0]).filter(id => own.has(id)), cost: ok ? c : null };
      if (!best || rankCost(w.cost) < rankCost(best.cost)) best = w;
    }
    return best;
  }
  const rankCost = c => !c ? 1e19 : (Object.keys(c.need).length ? 1e18 : 0) + c.v + Object.keys(c.cur).length * 1e3;
  /** Coins and materials first, then bits and other currencies, then what you can't make yet, then unknown costs. */
  function group(w, met) {
    if (!w || !w.cost || Object.keys(w.cost.need).length) return 3;
    if (met === false) return 2;
    return Object.keys(w.cost.cur).length ? 1 : 0;
  }
  const order = (a, b) => a.group - b.group || rankCost(a.way && a.way.cost) - rankCost(b.way && b.way.cost)
    || curSum(a) - curSum(b) || (a.sack.name < b.sack.name ? -1 : a.sack.name > b.sack.name ? 1 : 0);
  const curSum = r => r.way && r.way.cost ? Object.values(r.way.cost.cur).reduce((s, n) => s + n, 0) : 0;

  /**
   * o.owned     : [{id, pss, cap}] in use (Sack of Sacks + inventory), or null when nobody has told us
   * o.stored    : item id -> how many are in your sacks
   * o.elsewhere : item id -> how many are in chests, backpacks... (sacks lying there too)
   * o.menuCaps  : key -> {cap, step} read from a sack menu
   * o.sizeLvl   : Sack Size attribute level
   * o.recipes(id) -> [{type, ins: [[id, n]], req}], o.unit(id) -> cost, o.met(req) -> true / false / null
   */
  function analyse(m, o) {
    const known = !!o.owned, owned = (o.owned || []).filter(s => m.sacks.has(s.id));
    const lvl = o.sizeLvl || 0, met = o.met || (() => null), unit = o.unit || (() => null), recipes = o.recipes || (() => []);
    // A sack that goes into another sack is priced from its own recipe
    const price = id => { if (!m.sacks.has(id)) return unit(id); const w = way(recipes(id), new Set(), price); return w && w.cost; };
    const sums = (src, want) => {
      const out = new Map();
      for (const raw in src || {}) {
        const id = norm(raw), n = +src[raw] || 0;
        if (n <= 0 || !holders(m, id).length) continue;
        const [key, w] = keyOf(m, id), r = out.get(key) || { key, item: id, n: 0 };
        r.n += n * w;
        out.set(key, r);
      }
      return out;
    };
    const stored = sums(o.stored), elsewhere = sums(o.elsewhere), lying = {};
    for (const raw in o.elsewhere || {}) if (m.sacks.has(norm(raw))) lying[norm(raw)] = +o.elsewhere[raw];

    // Full, nearly full, and things with no sack
    const fills = [];
    let unknown = 0;
    for (const s of stored.values()) {
      const computed = known ? capacity(m, owned, s.item, lvl) : 0, menu = (o.menuCaps || {})[s.key];
      let cap = computed, approx = lvl > 0;
      if (menu) {
        if (computed > 0 && Math.abs(computed - menu.cap) < Math.max(1, menu.step)) approx = false;
        else { cap = menu.cap; approx = menu.step > 1; }
      }
      if (!cap) { unknown++; continue; }
      const pct = s.n / cap;
      if (pct >= NEAR) fills.push({ kind: pct >= 1 ? 'full' : 'near', key: s.key, item: s.item, n: s.n, cap, approx, pct,
        elsewhere: (elsewhere.get(s.key) || { n: 0 }).n, families: holders(m, s.item) });
    }
    fills.sort((a, b) => b.pct - a.pct || b.n - a.n || (a.key < b.key ? -1 : 1));
    if (known) {
      const wait = [];
      for (const s of elsewhere.values()) {
        if (capacity(m, owned, s.item, 0) > 0) continue;
        wait.push({ kind: 'wait', key: s.key, item: s.item, n: s.n, cap: 0, approx: false, pct: 0, elsewhere: s.n, families: holders(m, s.item) });
      }
      wait.sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1));
      fills.push(...wait);
    }
    const tight = f => fills.filter(x => x.kind !== 'wait' && x.families.includes(f)).length;

    const missing = [], upgrades = [];
    let covered = 0;
    if (known) for (const f of m.families) {
      const mine = owned.filter(s => m.sacks.get(s.id).f === f);
      if (!mine.length) {
        if (f.items.length && f.items.every(it => capacity(m, owned, it, 0) > 0)) { covered++; continue; }
        const sack = f.sacks.find(s => !s.items) || f.sacks[0];
        const w = way(recipes(sack.id), new Set([...owned.map(s => s.id), ...Object.keys(lying)]), price);   // Events takes your Winter and Spooky
        const have = f.sacks.filter(s => lying[s.id]).pop() || null;
        missing.push({ family: f, sack, have, way: w, met: w && w.req ? met(w.req) : null, adds: sack.cap,
          waiting: fills.filter(x => x.kind === 'wait' && x.families.includes(f)).length });
        continue;
      }
      mine.sort((a, b) => m.sacks.get(b.id).i - m.sacks.get(a.id).i || (b.pss || 0) - (a.pss || 0));
      const best = m.sacks.get(mine[0].id), next = f.sacks[best.i + 1], n = tight(f);
      if (next) {
        const w = way(recipes(next.id), new Set(mine.map(s => s.id)), price);
        upgrades.push({ kind: 'size', family: f, from: best.s, sack: next, way: w, met: w && w.req ? met(w.req) : null,
          adds: next.cap - best.s.cap, tight: n, pss: mine[0].pss || 0, have: !!lying[next.id] });
      } else if (n) {
        // The biggest size and still full: a Pocket Sack-in-a-Sack, or the same sack again
        const p = m.data.pocket;
        if ((mine[0].pss || 0) < p.max) upgrades.push({ kind: 'pocket', family: f, from: best.s, sack: { id: p.id, name: 'Pocket Sack-in-a-Sack' },
          way: way(recipes(p.id), new Set(), price), met: null, adds: best.s.cap * p.add, tight: n, pss: mine[0].pss || 0, have: !!lying[p.id] });
        const w = way(recipes(best.s.id), new Set(), price);
        upgrades.push({ kind: 'copy', family: f, from: best.s, sack: best.s, way: w, met: w && w.req ? met(w.req) : null,
          adds: best.s.cap, tight: n, pss: 0, have: !!lying[best.s.id] });
      }
    }
    for (const r of missing) r.group = r.have ? -1 : group(r.way, r.met);
    for (const r of upgrades) r.group = r.have ? -1 : group(r.way, r.met);
    missing.sort(order);
    upgrades.sort(order);
    return { known, missing, fills, upgrades, covered, unknown, kinds: m.families.length };
  }

  const api = { NEAR, MADE, norm, codexId, model, holders, keyOf, sackCap, sizeLevel, capacity, parseCap, way, analyse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SackEngine = api;
})(typeof self !== 'undefined' ? self : this);
