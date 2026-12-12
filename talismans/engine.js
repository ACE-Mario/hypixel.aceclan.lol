/* Magical Power (Accessory Power) engine for the Talisman Tracker.
 * Pure functions, no DOM: the page (app.js) and the node test (talismans/test_engine.js) both use it.
 * The mod's accessory panel follows the same rules (see the comments marked "mod").
 *
 * Rules (community wiki, Dec 2026):
 *  - MP per rarity: Common 3, Uncommon 5, Rare 8, Epic 12, Legendary 16, Mythic 22, Special 3, Very Special 5.
 *  - Hegemony Artifact gives double. Abicase gives +1 per 2 Abiphone contacts on top. A consumed Rift Prism gives +11.
 *  - Only the best accessory of each upgrade line counts, and only once per alias group.
 *  - A Recombobulator 3000 raises the rarity by one (once per item).
 *  - Power stats = base x 29.97 x ln(0.0019 x MP + 1) ^ 1.2. Every 10 MP = 1 Tuning Point; an Accessory Enrichment
 *    (5,000 bits, Legendary or Mythic only) adds 1 Tuning Point.
 */
(function (root) {
  'use strict';

  const TIERS = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY_SPECIAL', 'SUPREME'];
  const MP = { COMMON: 3, UNCOMMON: 5, RARE: 8, EPIC: 12, LEGENDARY: 16, MYTHIC: 22, DIVINE: 22, SPECIAL: 3, VERY_SPECIAL: 5, SUPREME: 22 };
  // What a Recombobulator turns each rarity into (Mythic -> Divine is worth no extra MP, so it isn't suggested).
  const RECOMB_TO = { COMMON: 'UNCOMMON', UNCOMMON: 'RARE', RARE: 'EPIC', EPIC: 'LEGENDARY', LEGENDARY: 'MYTHIC', SPECIAL: 'VERY_SPECIAL' };
  const HEGEMONY = 'HEGEMONY_ARTIFACT', ABICASE = 'ABICASE', PRISM = 'RIFT_PRISM', RECOMB = 'RECOMBOBULATOR_3000';
  const COIN = 'SKYBLOCK_COIN';
  // Ways to make an item. Ironman can use all of these (no Bazaar or Auction House).
  const MADE = { craft: 'Craft', forge: 'Forge', npc: 'NPC shop', trade: 'Trade', skymart: 'SkyMart' };
  const CURRENCY_NAMES = {
    SKYBLOCK_BIT: 'bits', SKYBLOCK_COPPER: 'copper', SKYBLOCK_NORTH_STAR: 'North Stars', SKYBLOCK_GEM: 'gems',
    SKYBLOCK_PEST: 'pests', SKYBLOCK_PELT: 'pelts', SKYBLOCK_MOTE: 'motes', SKYBLOCK_KERNEL: 'kernels',
    SKYBLOCK_BINGO_POINT: 'Bingo points', SKYBLOCK_CARNIVAL_POINT: 'Carnival tokens', SKYBLOCK_CHOCOLATE: 'chocolate',
  };
  const isCurrency = id => id !== COIN && /^SKYBLOCK_/.test(id);

  /** Accessory Power multiplier for Powers. */
  const mult = mp => mp > 0 ? 29.97 * Math.pow(Math.log(0.0019 * mp + 1), 1.2) : 0;

  /** MP one accessory gives at a rarity. ctx.contacts = Abiphone contacts. */
  function mpOf(id, tier, ctx) {
    if (id === PRISM) return 11;
    let v = MP[tier] || 0;
    if (id === HEGEMONY) v *= 2;
    if (id === ABICASE) v += Math.floor(((ctx && ctx.contacts) || 0) / 2);
    return v;
  }

  function stackOf(s) {
    if (Array.isArray(s)) return s;
    if (!s || typeof s !== 'string') return null;
    const i = s.lastIndexOf(':'), n = i > 0 ? parseFloat(s.slice(i + 1)) : NaN;
    return isNaN(n) ? [s, 1] : [s.slice(0, i), n];
  }
  function inputsOf(r) {
    const m = new Map();
    const list = r.in && r.in.length ? r.in : r.grid || [];
    for (const c of list) { const x = stackOf(c); if (x && x[0]) m.set(x[0], (m.get(x[0]) || 0) + x[1]); }
    return [...m];
  }

  /* ---------- prices ---------- */
  /** prices = { bazaar: {ID: {quick_status:{buyPrice, sellPrice}}}, lbin: {ID: n} } */
  function bzBuy(P, id) { const b = P.bazaar && P.bazaar[id]; return b && b.quick_status && b.quick_status.buyPrice > 0 ? b.quick_status.buyPrice : null; }
  function bzSell(P, id) { const b = P.bazaar && P.bazaar[id]; return b && b.quick_status && b.quick_status.sellPrice > 0 ? b.quick_status.sellPrice : null; }
  const lbinOf = (P, id) => (P.lbin && P.lbin[id] > 0 ? P.lbin[id] : null);

  /* ---------- cost engine ----------
   * A cost is { v, coins, grind, cur: {currency: n}, need: {id: n}, how }.
   *   coins mode   : v = coins you spend (Bazaar buy, lowest BIN, or the cheapest recipe, all the way down).
   *   ironman mode : nothing from the Bazaar or Auction House. coins = real NPC coins; grind = what the materials you
   *                  farm/collect yourself are worth (Bazaar sell price, as a measure of effort). v = coins + grind.
   *   cur  : other currencies (bits, copper, North Stars...) that have no coin price.
   *   need : items with no known way to make or price them (drops, events): the page lists them.
   */
  function makeCoster(opts) {
    const P = opts.prices || {}, R = opts.recipes || {}, iron = opts.mode === 'ironman';
    const isAcc = opts.isAccessory || (() => false);
    const memo = new Map(); // only for non-accessory items (their cost never depends on what you own)

    const zero = () => ({ v: 0, coins: 0, grind: 0, cur: {}, need: {}, how: '' });
    const addInto = (t, c, n) => {
      t.coins += c.coins * n; t.grind += c.grind * n; t.v += c.v * n;
      for (const k in c.cur) t.cur[k] = (t.cur[k] || 0) + c.cur[k] * n;
      for (const k in c.need) t.need[k] = (t.need[k] || 0) + c.need[k] * n;
    };
    const blocked = c => Object.keys(c.need).length > 0;
    // Lower is better: anything that still needs an unknown item loses to anything that doesn't;
    // other currencies count as a small extra so a coin-only route wins a tie.
    const rank = c => (blocked(c) ? 1e18 : 0) + c.v + Object.keys(c.cur).length * 1e3;

    function unit(id, own, stack) {
      if (id === COIN) return { v: 1, coins: 1, grind: 0, cur: {}, need: {}, how: '' };
      if (isCurrency(id)) return { v: 0, coins: 0, grind: 0, cur: { [id]: 1 }, need: {}, how: '' };
      if (own && own.has(id)) return zero();
      const acc = isAcc(id);
      if (!acc && memo.has(id)) return memo.get(id);
      if (stack.has(id) || stack.size > 8) return null;
      stack.add(id);
      let best = null;
      const take = c => { if (c && (!best || rank(c) < rank(best))) best = c; };
      if (!iron) {
        const b = bzBuy(P, id); if (b) take({ v: b, coins: b, grind: 0, cur: {}, need: {}, how: 'Bazaar' });
        const l = lbinOf(P, id); if (l) take({ v: l, coins: l, grind: 0, cur: {}, need: {}, how: 'Auction' });
      } else if (!acc) {
        const s = bzSell(P, id) || bzBuy(P, id);
        if (s) take({ v: s, coins: 0, grind: s, cur: {}, need: {}, how: 'Collect' });
      }
      for (const r of R[id] || []) {
        if (!MADE[r.type]) continue;
        const ins = inputsOf(r);
        if (!ins.length) continue;
        const t = zero();
        let ok = true;
        for (const [iid, n] of ins) {
          const c = unit(iid, own, stack);
          if (!c) { ok = false; break; }
          addInto(t, c, n);
        }
        if (!ok) continue;
        const out = Math.max(1, r.out || 1);
        if (out > 1) for (const k of ['v', 'coins', 'grind']) t[k] /= out;
        if (out > 1) { for (const k in t.cur) t.cur[k] /= out; for (const k in t.need) t.need[k] /= out; }
        t.how = MADE[r.type];
        t.req = r.req || null;
        take(t);
      }
      if (!best && iron && !acc) {
        // Not on the Bazaar and no recipe: something you have to find. Use its lowest BIN as a rough effort guess.
        const l = lbinOf(P, id) || 0;
        best = { v: l, coins: 0, grind: l, cur: {}, need: { [id]: 1 }, how: 'Find' };
      }
      stack.delete(id);
      if (!acc && best) memo.set(id, best);
      return best;
    }
    /** Cheapest way to get one `id`, treating everything in `own` (a Set of ids) as already yours. */
    return (id, own) => unit(id, own || new Set(), new Set());
  }

  /* ---------- analysis ---------- */
  const famKey = a => a.fam || a.alias || a.id;

  /**
   * all     : accessories.json list
   * own     : Map id -> { tier, recomb, enriched }
   * opts    : { contacts, prism, rift (include Rift accessories), cost: (id, ownSet) => cost|null, recombCost }
   */
  function analyse(all, own, opts) {
    opts = opts || {};
    const byId = new Map(all.map(a => [a.id, a]));
    const ctx = { contacts: opts.contacts || 0 };
    const best = new Map();
    for (const [id, v] of own) {
      const a = byId.get(id); if (!a || a.skip || id === PRISM) continue;
      const k = famKey(a), cur = best.get(k);
      const m = mpOf(id, v.tier, ctx);
      if (!cur || (a.rank || 0) > (cur.a.rank || 0) || ((a.rank || 0) === (cur.a.rank || 0) && m > cur.mp)) best.set(k, { a, v, mp: m });
    }
    let mp = 0;
    for (const b of best.values()) mp += b.mp;
    const prism = !!opts.prism || own.has(PRISM);
    if (prism) mp += 11;

    // Highest rank that exists in each line (for "top of line" recomb advice).
    const top = new Map();
    for (const a of all) if (!a.skip && !a.alias && a.id !== PRISM) top.set(famKey(a), Math.max(top.get(famKey(a)) || 0, a.rank || 0));

    const ownSet = new Set(own.keys());
    const missing = [];
    for (const a of all) {
      if (a.skip || a.alias || own.has(a.id)) continue;
      if (a.id === PRISM) { if (prism) continue; }
      if (a.rift && !opts.rift && a.id !== PRISM) continue;
      const b = best.get(famKey(a));
      if (b && (b.a.rank || 0) >= (a.rank || 0)) continue;
      const gain = mpOf(a.id, a.tier, ctx) - (b ? b.mp : 0);
      const c = opts.cost ? opts.cost(a.id, ownSet) : null;
      missing.push({ a, gain, from: b ? b.a : null, cost: c, per: c && gain > 0 && !Object.keys(c.need).length && c.v > 0 ? c.v / gain : null, newSlot: !b && a.id !== PRISM });
    }
    const lineMax = new Map();
    for (const m of missing) lineMax.set(famKey(m.a), Math.max(lineMax.get(famKey(m.a)) || 0, m.gain));
    let available = 0;
    for (const g of lineMax.values()) available += Math.max(0, g);
    const next = new Map();
    for (const m of missing) {
      const k = famKey(m.a), cur = next.get(k);
      if (!cur || (m.a.rank || 0) < (cur.a.rank || 0)) next.set(k, m);
    }

    // Recombobulator candidates: the counted accessory of each line, not yet recombobulated.
    const recombs = [];
    for (const [k, b] of best) {
      if (b.v.recomb || !RECOMB_TO[b.v.tier]) continue;
      const gain = mpOf(b.a.id, RECOMB_TO[b.v.tier], ctx) - b.mp;
      if (gain <= 0) continue;
      const isTop = (b.a.rank || 0) >= (top.get(k) || 0);
      const c = opts.recombCost || null;
      recombs.push({ a: b.a, tier: b.v.tier, to: RECOMB_TO[b.v.tier], gain, isTop, cost: c, per: c && c.v > 0 ? c.v / gain : null });
    }
    let recombGain = 0;
    for (const r of recombs) if (r.isTop) recombGain += r.gain;

    // Enrichment: Legendary/Mythic accessories that count and aren't enriched (+1 Tuning Point each).
    let enriched = 0, enrichable = 0;
    for (const b of best.values()) {
      if (b.v.tier !== 'LEGENDARY' && b.v.tier !== 'MYTHIC') continue;
      if (b.v.enriched) enriched++; else enrichable++;
    }
    return { own, best, mp, prism, missing, next, available, recombs, recombGain, top, enriched, enrichable,
      tuning: Math.floor(mp / 10) + enriched, slotsUsed: best.size };
  }

  /**
   * Spend a budget for the most MP. Greedy on coins per MP, one step at a time, so an upgrade line can be bought
   * at a low tier and upgraded later, and a Recombobulator goes on the top accessory of a line.
   *   opts: { budget, slots (free bag slots, or null for no limit), cost(id, ownSet), recombCost, contacts, rift }
   * Returns { picks: [{kind:'acc'|'recomb', a, gain, cost, from}], spent, mp }.
   */
  function plan(all, r, opts) {
    const ctx = { contacts: opts.contacts || 0 };
    const own = new Set(r.own.keys());
    const lines = new Map(); // fam -> sorted accessories
    for (const a of all) {
      if (a.skip || a.alias || a.id === PRISM) continue;
      if (a.rift && !opts.rift) continue;
      const k = famKey(a);
      if (!lines.has(k)) lines.set(k, []);
      lines.get(k).push(a);
    }
    for (const l of lines.values()) l.sort((x, y) => (x.rank || 0) - (y.rank || 0));
    const state = new Map(); // fam -> { a, tier, mp, recomb }
    for (const [k, b] of r.best) state.set(k, { a: b.a, tier: b.v.tier, mp: b.mp, recomb: !!b.v.recomb });
    let left = opts.budget, slots = opts.slots == null ? Infinity : opts.slots, mp = 0;
    const picks = [];
    const cache = new Map();
    const usable = c => c && c.v > 0 && !Object.keys(c.need).length && !Object.keys(c.cur).length;
    function options(k) {
      if (cache.has(k)) return cache.get(k);
      const s = state.get(k), out = [];
      for (const a of lines.get(k) || []) {
        if (own.has(a.id) || (s && (a.rank || 0) <= (s.a.rank || 0))) continue;
        const c = opts.cost(a.id, own);
        if (!usable(c)) continue;
        const gain = mpOf(a.id, a.tier, ctx) - (s ? s.mp : 0);
        if (gain > 0) out.push({ kind: 'acc', k, a, gain, cost: c, from: s ? s.a : null, newSlot: !s });
      }
      const top = (lines.get(k) || []).slice(-1)[0];
      if (s && !s.recomb && RECOMB_TO[s.tier] && usable(opts.recombCost) && (!top || (s.a.rank || 0) >= (top.rank || 0))) {
        const gain = mpOf(s.a.id, RECOMB_TO[s.tier], ctx) - s.mp;
        if (gain > 0) out.push({ kind: 'recomb', k, a: s.a, gain, cost: opts.recombCost });
      }
      cache.set(k, out);
      return out;
    }
    for (let guard = 0; guard < 2000; guard++) {
      let bestO = null;
      for (const k of lines.keys()) {
        for (const o of options(k)) {
          if (o.cost.v > left || (o.newSlot && slots <= 0)) continue;
          const per = o.cost.v / o.gain;
          if (!bestO || per < bestO.per) bestO = Object.assign({ per }, o);
        }
      }
      if (!bestO) break;
      picks.push(bestO);
      left -= bestO.cost.v; mp += bestO.gain;
      const s = state.get(bestO.k);
      if (bestO.kind === 'recomb') {
        s.recomb = true; s.tier = RECOMB_TO[s.tier]; s.mp += bestO.gain;
      } else {
        if (bestO.newSlot) slots--;
        if (s) own.delete(s.a.id);
        own.add(bestO.a.id);
        state.set(bestO.k, { a: bestO.a, tier: bestO.a.tier, mp: (s ? s.mp : 0) + bestO.gain, recomb: false });
      }
      cache.delete(bestO.k);
    }
    return { picks, spent: opts.budget - left, mp };
  }

  /** Stats a power gives at this MP: base x multiplier (+ the flat unique bonus). */
  function powerStats(p, mp) {
    const m = mult(mp), out = {};
    for (const k in p.stats) out[k] = p.stats[k] * m;
    for (const k in p.bonus || {}) out[k] = (out[k] || 0) + p.bonus[k];
    return out;
  }

  /** Accessory Bag slots from what the API shows: 18 base (wiki) + Redstone collection + Jacobus upgrades. */
  const REDSTONE = [[250, 6], [750, 12], [1500, 18], [2500, 24], [5000, 30], [25000, 36], [100000, 42], [250000, 48]];
  function bagSlots(redstone, jacobus) {
    let s = 18;
    for (const [n, add] of REDSTONE) if ((redstone || 0) >= n) s = 18 + add;
    return s + 2 * (jacobus || 0);
  }

  const api = { TIERS, MP, RECOMB_TO, MADE, CURRENCY_NAMES, COIN, RECOMB, ABICASE, PRISM, HEGEMONY, isCurrency,
    mult, mpOf, inputsOf, stackOf, makeCoster, analyse, plan, powerStats, bagSlots, famKey, bzBuy, bzSell };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MPEngine = api;
})(typeof self !== 'undefined' ? self : this);
