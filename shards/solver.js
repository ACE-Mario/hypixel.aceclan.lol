/*
 * ACE shard fusion solver. Pure maths, no page code, so the same file runs in the browser
 * (window.ShardSolver) and in Node tests (require). The mod's FusionHelper follows the same steps.
 *
 * 1. rates(): shards per hour for each shard with your Hunting Fortune and bonus shards (SkyShards' maths).
 * 2. solve(): cheapest cost of one of every shard, hunting/buying it or fusing it (Bellman-Ford relaxation).
 *    Costs are hours ("time", the Ironman way), coins ("coins": Bazaar prices) or coins with your time
 *    priced in ("mixed": each shard is the cheaper of buying it or hunting it at your coins per hour).
 * 3. plan(): turns that into a real plan for N of a shard. Unlike a plain tree it
 *      - takes shards you already own from your Hunting Box first (and can pick a different recipe
 *        because of them), keeping back shards you're levelling yourself,
 *      - pools spare shards from rounded-up fusions and uses them later in the same plan,
 *      - merges the same fusion from different branches into one step.
 */
(function (root) {
  'use strict';

  const FORTUNE = { COMMON: ['C35', 2], UNCOMMON: ['U8', 2], RARE: ['R8', 1], EPIC: ['E5', 1] };
  const CHAMELEON = 'L4', PYTHON = 'R9', KING_COBRA = 'R54', SEA_SERPENT = 'E32', TIAMAT = 'L6', CROCODILE = 'R45', KRAKEN = 'L15', SHINYFISH = 'L23';
  const BLACK_HOLE = { L47: 0, L27: 0, L26: 0, L17: 0, E33: 1, E29: 0, E20: 0, E18: 1, E17: 0, E14: 0, R56: 0, R49: 0, R42: 0, R39: 1,
    R38: 0, R36: 1, R31: 1, R21: 0, R18: 0, R6: 1, U38: 1, U36: 1, U33: 1, U32: 1, U30: 0, U29: 0, U27: 0, U18: 1, U15: 1, U12: 1,
    C36: 1, C33: 1, C30: 1, C27: 0, C21: 1, C20: 0, C15: 1, C14: 0, C12: 1, C9: 1, C8: 0 };
  const WOODEN_BAIT = ['R29', 'L23', 'R59', 'R23', 'R49'];
  // [run seconds, key cost, shards per run]
  const KUUDRA = { t1: [60, 155000, 1], t2: [60, 310000, 1], t3: [60, 582000, 1], t4: [60, 1164000, 1.25], t5: [100, 2328000, 1.5] };
  // Owned shards are not free: using one now means hunting it again later if you need it. A small share of
  // its normal cost keeps the plan from burning rare shards to save a few seconds on common ones.
  const BOX_COST = 0.02;

  /** shards.json + fusion.json -> the graph the solver runs on. */
  function model(data, fusionRaw) {
    const shards = data.shards, byCode = new Map();
    shards.forEach((s, i) => { s.idx = i; byCode.set(s.code, s); });
    const out = [], a = [], b = [], q = [], rep = [], pairIdx = new Map();
    const reptile = s => s.family.includes('Reptile');
    for (const [o, byQty] of Object.entries(fusionRaw)) {
      const oi = byCode.get(o); if (!oi) continue;
      for (const [qty, list] of Object.entries(byQty)) {
        for (const pair of list.split(';')) {
          const [x, y] = pair.split(',');
          const xi = byCode.get(x), yi = byCode.get(y);
          if (!xi || !yi) continue;
          pairIdx.set(oi.idx + ':' + x + ',' + y, out.length);
          out.push(oi.idx); a.push(xi.idx); b.push(yi.idx); q.push(+qty); rep.push(reptile(xi) || reptile(yi) ? 1 : 0);
        }
      }
    }
    const recOf = shards.map(() => []);
    out.forEach((o, k) => recOf[o].push(k));
    return { shards, byCode, levelling: data.levelling, out: Int32Array.from(out), a: Int32Array.from(a), b: Int32Array.from(b),
      q: Float64Array.from(q), rep: Uint8Array.from(rep), recOf, pairIdx, fuse: shards.map(s => s.fuse) };
  }

  /** "200k", "2.5m", "2b" -> number; empty or unreadable -> Infinity. */
  function money(v) {
    const m = String(v == null ? '' : v).trim().toLowerCase().replace(/,/g, '').match(/^([\d.]+)\s*([kmb]?)$/);
    if (!m) return Infinity;
    return +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1);
  }

  function mults(lv) {
    const L = c => +(lv[c] || 0);
    const tiamat = 1 + 5 * L(TIAMAT) / 100;
    const sea = 1 + 2 * L(SEA_SERPENT) / 100 * tiamat;
    return { croc: 1 + 2 * L(CROCODILE) / 100, python: 5 * L(PYTHON) / 100 * sea, cobra: L(KING_COBRA) / 100 * sea };
  }

  function kuudraRate(p) {
    const t = KUUDRA[p.kuudra]; if (!t) return 0;
    const run = (+p.kTime > 0 ? +p.kTime : t[0]) + 25;
    const mph = money(p.kMoney);
    const costTime = mph === Infinity ? 0 : mph === 0 ? 1e12 : t[1] / mph * 3600;
    return t[2] * 3600 / (run + costTime);
  }

  /**
   * Shards per hour for one shard. p = { hf, lv: {code: level}, cham, noBait, kuudra, kMoney, kTime }.
   */
  function rateOf(s, p, m = mults(p.lv || {})) {
    let rate = s.rate;
    if (s.code === KRAKEN && !rate) rate = kuudraRate(p);
    if (!rate || (s.code === CHAMELEON && !+p.cham)) return 0;
    if (+p.noBait && WOODEN_BAIT.includes(s.code)) rate *= s.code === SHINYFISH ? 0.1 : 0.05;
    if (s.noFortune) return rate;
    const f = FORTUNE[s.rarity];
    let hf = (+p.hf || 0) + (f ? (+(p.lv || {})[f[0]] || 0) * f[1] : 0);
    if (s.code in BLACK_HOLE) {
      if (BLACK_HOLE[s.code]) rate *= 1 + m.python;
      hf *= 1 + m.cobra;
    }
    return rate * (1 + hf / 100);
  }

  /**
   * Cheapest cost of one of each shard.
   * opt = { mode: 'time'|'coins'|'mixed', penalty (seconds per fusion), cph (coins per hour, mixed),
   *         prices: {code: coins} (coins/mixed), ovr: {code: 'h'|'x'|'A,B'}, noHunt: bool }
   * Returns { cost, direct, how, viaBuy, q, pen, unit }.
   */
  function solve(M, p, opt) {
    const n = M.shards.length, mode = opt.mode || 'time';
    const m = mults(p.lv || {});
    const cph = Math.max(0, +opt.cph || 0);
    const prices = opt.prices || {};
    const cost = new Float64Array(n).fill(Infinity), direct = new Float64Array(n).fill(Infinity), hunt = new Float64Array(n).fill(Infinity);
    const how = new Int32Array(n).fill(-1), viaBuy = new Uint8Array(n);
    M.shards.forEach((s, i) => {
      const r = opt.noHunt ? 0 : rateOf(s, p, m);
      hunt[i] = r > 0 ? 1 / r : Infinity;
      const price = prices[s.code] > 0 ? prices[s.code] : Infinity;
      let d;
      if (mode === 'coins') { d = price; viaBuy[i] = 1; }
      else if (mode === 'mixed') {
        const h = cph > 0 ? hunt[i] * cph : Infinity;
        if (price <= h) { d = price; viaBuy[i] = 1; } else d = h;
      } else d = hunt[i];
      direct[i] = d; cost[i] = d;
    });
    // Your swaps: 1 = always hunt, 2 = never hunt, 3 = only this recipe
    const kind = new Uint8Array(n), forced = new Int32Array(n).fill(-1);
    for (const [code, v] of Object.entries(opt.ovr || {})) {
      const s = M.byCode.get(code); if (!s) continue;
      if (v === 'h') kind[s.idx] = 1;
      else if (v === 'x') { kind[s.idx] = 2; cost[s.idx] = Infinity; }
      else { const k = M.pairIdx.get(s.idx + ':' + v); if (k != null) { kind[s.idx] = 3; forced[s.idx] = k; cost[s.idx] = Infinity; } }
    }
    const q = Float64Array.from(M.q, (x, k) => M.rep[k] ? x * m.croc : x);
    const pen = mode === 'time' ? (+opt.penalty || 0) / 3600 : mode === 'mixed' ? (+opt.penalty || 0) * cph / 3600 : 0;
    const tie = mode === 'time' ? 1e-9 : 1e-3; // breaks ties towards fewer fusions when the penalty is 0
    const { out, a, b } = M, fuse = M.fuse;
    for (let pass = 0; pass < 100; pass++) {
      let changed = false;
      for (let k = 0; k < out.length; k++) {
        const o = out[k];
        if (kind[o] === 1 || (kind[o] === 3 && forced[o] !== k)) continue;
        const c = (cost[a[k]] * fuse[a[k]] + cost[b[k]] * fuse[b[k]] + pen + tie) / q[k];
        if (c < cost[o] * (1 - 1e-9) - 1e-12) { cost[o] = c; how[o] = k; changed = true; }
      }
      if (!changed) break;
    }
    return { cost, direct, hunt, how, viaBuy, q, pen, mode, unit: mode === 'time' ? 'h' : 'coins' };
  }

  /** Shards to go from level `from` to level `to` for a rarity. */
  function shardsFor(M, rarity, from, to) {
    const per = M.levelling[rarity] || [];
    let n = 0;
    for (let i = from; i < to; i++) n += per[i] || 0;
    return n;
  }

  /**
   * A plan for `qty` of shard index `target`.
   * opt = { box: {code: owned}, keep: Set(code) of shards not to use up, noHunt }
   * Returns { tree, steps, leaves: Map(idx -> {hunt, buy, box, spare}), fusions, total, impossible }.
   * Tree nodes: { i, qty, box, spare, hunt|buy (leaf amounts), crafts, made, k, kids }.
   */
  function plan(M, best, target, qty, opt = {}) {
    // Picking recipes around the box is greedy: one branch can use up box shards another branch was
    // counting on and end up dearer. So also try the solver's own recipes (still taking box shards where
    // they fit) and no box at all, and keep the cheapest.
    let pick = null;
    for (const way of ['aware', 'plain', 'none']) {
      if (way !== 'aware' && !Object.keys(opt.box || {}).length) break;
      const r = planOnce(M, best, target, qty, way === 'none' ? Object.assign({}, opt, { box: {} }) : opt, way === 'plain');
      if (!pick || (pick.impossible && !r.impossible) || (r.impossible === pick.impossible && r.total < pick.total - 1e-9)) pick = r;
    }
    return pick;
  }
  function planOnce(M, best, target, qty, opt, plain) {
    const { a, b } = M, fuse = M.fuse, q = best.q;
    const box = new Map(), boxStart = new Map();
    for (const [code, n] of Object.entries(opt.box || {})) {
      const s = M.byCode.get(code);
      if (!s || !(n > 0) || (opt.keep && opt.keep.has(code))) continue;
      box.set(s.idx, n); boxStart.set(s.idx, n);
    }
    box.delete(target); // the target's own box shards are already taken off the amount by the page
    const spare = new Map();
    const huntCost = i => best.direct[i];
    const forcedHunt = new Set(), forcedFuse = new Set();
    for (const [code, v] of Object.entries(opt.ovr || {})) {
      const s = M.byCode.get(code); if (!s) continue;
      if (v === 'h') forcedHunt.add(s.idx); else forcedFuse.add(s.idx);
    }

    /** Cost of `need` more of shard j, given what's still in the box and spare pool. */
    function marginal(j, need) {
      const free = (box.get(j) || 0) + (spare.get(j) || 0);
      const fromBox = Math.min(free, need);
      return fromBox * best.cost[j] * BOX_COST + (need - fromBox) * best.cost[j];
    }
    /** Pick how to make `r` of shard i: a recipe index, or -1 to hunt/buy. Box-aware. */
    function choose(i, r, path) {
      let bestK = forcedFuse.has(i) ? -2 : -1;
      let bestC = forcedFuse.has(i) ? Infinity : huntCost(i) * r;
      if (forcedHunt.has(i)) return -1;
      const ov = (opt.ovr || {})[M.shards[i].code];
      const list = ov && ov.includes(',') ? [M.pairIdx.get(i + ':' + ov)].filter(k => k != null) : M.recOf[i];
      // Without anything in the box or spare pool, the solver's choice is already the cheapest.
      const anyFree = !plain && (box.size || spare.size);
      if (!anyFree && !(ov && ov.includes(','))) {
        const k = best.how[i];
        if (k >= 0 && !path.has(a[k]) && !path.has(b[k])) return k;
        if (k < 0 && !forcedFuse.has(i)) return -1;
      }
      for (const k of list) {
        if (path.has(a[k]) || path.has(b[k])) continue;
        const crafts = Math.ceil(r / q[k] - 1e-9);
        let c;
        if (a[k] === b[k]) c = marginal(a[k], crafts * fuse[a[k]] * 2);
        else c = marginal(a[k], crafts * fuse[a[k]]) + marginal(b[k], crafts * fuse[b[k]]);
        c += crafts * best.pen;
        if (c < bestC - 1e-12) { bestC = c; bestK = k; }
      }
      if (bestK === -2) return best.how[i] >= 0 ? best.how[i] : -1;
      return bestK;
    }

    function take(pool, i, n) {
      const have = pool.get(i) || 0, t = Math.min(have, n);
      if (t) { if (have - t > 0) pool.set(i, have - t); else pool.delete(i); }
      return t;
    }

    function expand(i, need, path) {
      const node = { i, qty: need };
      let r = need;
      if (i !== target || path.size) {
        const s = take(spare, i, r); r -= s; if (s) node.spare = s;
        const bx = take(box, i, r); r -= bx; if (bx) node.box = bx;
      }
      if (r <= 0) return node;
      const k = choose(i, r, path);
      if (k < 0) {
        if (best.viaBuy[i]) node.buy = r; else node.hunt = r;
        node.leafCost = r * best.direct[i];
        return node;
      }
      const crafts = Math.ceil(r / q[k] - 1e-9);
      node.k = k; node.crafts = crafts; node.made = crafts * q[k];
      const extra = node.made - r;
      if (extra > 1e-9) spare.set(i, (spare.get(i) || 0) + extra);
      const next = new Set(path).add(i);
      node.kids = a[k] === b[k] ? [expand(a[k], crafts * fuse[a[k]] * 2, next)]
        : [expand(a[k], crafts * fuse[a[k]], next), expand(b[k], crafts * fuse[b[k]], next)];
      return node;
    }

    const tree = expand(target, qty, new Set());

    // Totals, leaves, and fusion steps merged by recipe (inputs before outputs).
    const leaves = new Map(), stepMap = new Map(), order = [];
    let fusions = 0, total = 0, impossible = false;
    const leaf = i => leaves.get(i) || (leaves.set(i, { hunt: 0, buy: 0, box: 0, spare: 0 }), leaves.get(i));
    (function walk(n) {
      if (n.box) leaf(n.i).box += n.box;
      if (n.hunt || n.buy) {
        const L = leaf(n.i);
        L.hunt += n.hunt || 0; L.buy += n.buy || 0;
        if (isFinite(n.leafCost)) total += n.leafCost; else impossible = true;
      }
      if (n.kids) {
        n.kids.forEach(walk);
        fusions += n.crafts;
        let st = stepMap.get(n.k);
        if (!st) { st = { k: n.k, i: n.i, crafts: 0, made: 0, ins: new Map() }; stepMap.set(n.k, st); order.push(st); }
        st.crafts += n.crafts; st.made += n.made;
        for (const c of n.kids) st.ins.set(c.i, (st.ins.get(c.i) || 0) + c.qty);
      }
    })(tree);
    total += fusions * best.pen;
    // Inputs before outputs: a step waits for every step that makes one of its inputs.
    const makers = new Map();
    for (const st of order) (makers.get(st.i) || makers.set(st.i, []).get(st.i)).push(st);
    const steps = [], state = new Map();
    const visit = st => {
      if (state.get(st)) return;
      state.set(st, 1);
      for (const j of st.ins.keys()) for (const m2 of makers.get(j) || []) visit(m2);
      steps.push(st);
    };
    order.forEach(visit);
    let boxUsed = 0;
    for (const L of leaves.values()) boxUsed += L.box;
    return { tree, steps, leaves, fusions, total, impossible, boxUsed, spareLeft: spare };
  }

  const api = { model, money, mults, rateOf, solve, plan, shardsFor, BOX_COST, FORTUNE, KUUDRA,
    BONUS: [...Object.values(FORTUNE).map(f => f[0]), PYTHON, KING_COBRA, SEA_SERPENT, TIAMAT, CROCODILE] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShardSolver = api;
})(typeof window !== 'undefined' ? window : globalThis);
