'use strict';
/* Croesus and Kuudra chest maths. No DOM here, so scripts/test_chest_engine.js can run it in node.

   Loot tables come from data/codex/wiki.json (types.dungeon_chest / types.kuudra_chest): the same wiki tables the
   mod's ACE Codex shows on its chest pages, so the site and the mod agree on what each chest can hold.

   Dungeon chests are rolled the way the wiki's "Loot Rolling Process" describes:
     - the chest gets a quality (base per floor and chest, times S+ / Treasure accessory, plus Boss Luck and the
       Catacombs Box shard; the game applies those buffs twice, a known bug we copy on purpose),
     - entries with weight are drawn by weight while their quality cost still fits; each item at most once,
       essence entries with weight and quality can come again,
     - the weight 0 / quality 1 essence entry then soaks up whatever quality is left,
     - weight 0 / quality 0 entries are always added.
   Each chest is simulated a few thousand times, so we get the full spread of what it could hold and the chance it
   pays for itself, not only an average.

   Kuudra paid chests: everything without a weight is guaranteed, then one item is drawn by weight for the first
   slot and one for the second. The free chest is drawn by its listed chances. */
(function (root) {
  const BASE_QUALITY = {
    F1: [110, 160, 200, 240, 300], F2: [120, 170, 210, 250, 320], F3: [125, 180, 220, 260, 330], F4: [125, 180, 220, 260, 330],
    F5: [125, 180, 220, 260, 330, 370], F6: [125, 180, 220, 260, 330, 370], F7: [125, 180, 220, 260, 330, 370],
    M1: [120, 170, 215, 255, 320], M2: [130, 180, 225, 265, 340], M3: [135, 195, 235, 280, 350], M4: [135, 195, 240, 280, 355],
    M5: [140, 195, 240, 280, 355, 405], M6: [140, 200, 245, 290, 365, 410], M7: [140, 200, 245, 290, 370, 420],
  };
  const CHESTS = ['Wood', 'Gold', 'Diamond', 'Emerald', 'Obsidian', 'Bedrock'];
  // Base coin cost to open (wiki Dungeon Reward Chest, "Base Cost"); items in the chest add their own cost on top.
  const BASE_COST = {
    1: [0, 25000, 50000, 100000, 250000],
    2: [0, 50000, 100000, 250000, 500000],
    3: [0, 100000, 250000, 500000, 1000000],
    5: [0, 100000, 250000, 500000, 1000000, 2000000],
  };
  function baseCost(floor, chest) {
    const n = +floor.slice(1), row = n === 1 ? BASE_COST[1] : n === 2 ? BASE_COST[2] : n <= 4 ? BASE_COST[3] : BASE_COST[5];
    return row[CHESTS.indexOf(chest)] || 0;
  }
  const TREASURE = { none: 1, talisman: 1.01, ring: 1.02, artifact: 1.03 };

  /** Chest quality after buffs (wiki "Quality Formula", buffs applied twice). */
  function quality(floor, chest, o = {}) {
    const base = (BASE_QUALITY[floor] || [])[CHESTS.indexOf(chest)];
    if (!base) return 0;
    const T = TREASURE[o.treasure] || 1, B = +o.bossLuck || 0, C = +o.box || 0;
    const initial = Math.floor(base * (o.splus ? 1.05 : 1));
    const round = x => Math.floor(x + 0.5);
    const intended = round(initial * T + B + C);
    return round(intended * T + B + C);
  }

  const num = v => (typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''))) || 0;
  /** "3-4" -> 3.5, "1" -> 1 */
  function amount(a) {
    const s = String(a == null ? 1 : a);
    const m = s.match(/^\s*([\d,.]+)\s*-\s*([\d,.]+)\s*$/);
    return m ? (num(m[1]) + num(m[2])) / 2 : num(s) || 1;
  }

  /* Vitality books have no id in the wiki table; these are their Bazaar ids (Strong = STRONG_MANA etc.). */
  const NAME_IDS = {
    'Enchanted Book (Strong Vitality V)': 'STRONG_MANA;5', 'Enchanted Book (Hardened Vitality V)': 'HARDENED_MANA;5',
    'Enchanted Book (Vivacious Vitality V)': 'FEROCIOUS_MANA;5', 'Enchanted Book (Vampiric Vitality V)': 'MANA_VAMPIRE;5',
  };
  const entryId = e => e.id || NAME_IDS[e.name] || null;

  /* ---------------- dungeon chests ---------------- */
  /** One chest's loot table, cleaned: { id, name, amt, cost, q, w, kind: 'roll' | 'repeat' | 'fill' | 'always' } */
  function dungeonTable(wiki, floor, chest) {
    const rows = (((wiki.types || {}).dungeon_chest || {}).floors || {})[floor];
    if (!rows || !rows[chest]) return null;
    return rows[chest].map(e => {
      const q = num(e.quality), w = num(e.weight), essence = /^ESSENCE_/.test(e.id || '');
      const kind = w > 0 ? (essence && q > 0 ? 'repeat' : 'roll') : (q > 0 ? 'fill' : 'always');
      return { id: entryId(e), name: e.name, amt: amount(e.amount), cost: num(e.cost), q, w, kind,
        wikiChance: num(e.avg_chance) / 100 };
    });
  }

  function rng(seed) { // mulberry32: same seed, same samples, so numbers don't wobble between renders
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /** Roll one chest. Returns counts per table row (how many times each row landed; fill rows count units). */
  function rollDungeon(table, Q, rand) {
    const counts = new Float64Array(table.length);
    const used = new Uint8Array(table.length);
    let left = Q;
    for (;;) {
      let total = 0;
      for (let i = 0; i < table.length; i++) {
        const e = table[i];
        if ((e.kind === 'roll' && !used[i]) || e.kind === 'repeat') { if (e.q <= left) total += e.w; }
      }
      if (total <= 0) break;
      let r = rand() * total, pick = -1;
      for (let i = 0; i < table.length; i++) {
        const e = table[i];
        if (!((e.kind === 'roll' && !used[i]) || e.kind === 'repeat') || e.q > left) continue;
        pick = i; r -= e.w; if (r < 0) break;
      }
      if (pick < 0) break;
      used[pick] = 1; counts[pick] += 1; left -= table[pick].q;
    }
    for (let i = 0; i < table.length; i++) {
      const e = table[i];
      if (e.kind === 'fill' && left > 0) { const n = Math.floor(left / e.q); counts[i] += n; left -= n * e.q; }
      else if (e.kind === 'always') counts[i] += 1;
    }
    return counts;
  }

  /** Many simulated chests: { table, Q, samples: Float64Array[] , appear: per-row chance it shows up, mean: per-row mean count } */
  function simulateDungeon(wiki, floor, chest, o = {}, n = 4000) {
    const table = dungeonTable(wiki, floor, chest);
    if (!table) return null;
    const Q = quality(floor, chest, o);
    const rand = rng(hash(floor + chest + Q));
    const samples = [], appear = new Float64Array(table.length), mean = new Float64Array(table.length);
    for (let s = 0; s < n; s++) {
      const c = rollDungeon(table, Q, rand);
      samples.push(c);
      for (let i = 0; i < c.length; i++) if (c[i] > 0) { appear[i] += 1 / n; mean[i] += c[i] / n; }
    }
    return { kind: 'dungeon', floor, chest, table, Q, samples, appear, mean, base: baseCost(floor, chest) };
  }

  /* ---------------- Kuudra ---------------- */
  const KUUDRA_TIERS = ['Basic', 'Hot', 'Burning', 'Fiery', 'Infernal'];
  const KUUDRA_KEYS = { Basic: 'KUUDRA_TIER_KEY', Hot: 'KUUDRA_HOT_TIER_KEY', Burning: 'KUUDRA_BURNING_TIER_KEY', Fiery: 'KUUDRA_FIERY_TIER_KEY', Infernal: 'KUUDRA_INFERNAL_TIER_KEY' };

  /** { free: rows, always: rows, first: rows, second: rows } with each row { id, name, amt, w, p } */
  function kuudraTable(wiki, tier) {
    const t = (((wiki.types || {}).kuudra_chest || {}).tiers || {})[tier];
    if (!t) return null;
    const row = e => ({ id: entryId(e), name: e.name, amt: amount(e.amount), w: num(e.weight), p: num(e.chance) / 100 });
    const out = { free: (t.free || []).map(row), always: [], first: [], second: [] };
    for (const e of t.paid || []) {
      const r = row(e);
      if (!(r.w > 0)) out.always.push(r);
      else (/second/i.test(e.slot || '') ? out.second : out.first).push(r);
    }
    for (const k of ['first', 'second']) {
      const tot = out[k].reduce((s, r) => s + r.w, 0);
      for (const r of out[k]) r.p = tot ? r.w / tot : 0;
    }
    return out;
  }

  /* ---------------- money ---------------- */
  /** Average, spread and chance of profit for a set of simulated dungeon chests at given prices.
      price(id) -> coins each or null. */
  function dungeonStats(sim, price) {
    const t = sim.table, val = t.map(e => (e.id ? price(e.id) : null));
    const profits = new Float64Array(sim.samples.length);
    let sv = 0, sc = 0;
    for (let s = 0; s < sim.samples.length; s++) {
      const c = sim.samples[s];
      let v = 0, cost = sim.base;
      for (let i = 0; i < c.length; i++) if (c[i]) { v += c[i] * t[i].amt * (val[i] || 0); cost += c[i] * t[i].cost; }
      sv += v; sc += cost; profits[s] = v - cost;
    }
    const n = profits.length;
    profits.sort();
    let pos = 0, win = 0;
    for (const p of profits) { if (p > 0) { pos += p; win++; } }
    const rows = t.map((e, i) => ({ ...e, price: val[i], appear: sim.appear[i], mean: sim.mean[i],
      each: val[i] == null ? null : sim.mean[i] * e.amt * val[i] }));
    return { value: sv / n, cost: sc / n, profit: (sv - sc) / n, winChance: win / n,
      // what a fresh chest is worth to you when you may still walk away from a bad one (used for Kismet)
      keepBest: pos / n, p10: profits[Math.floor(n * 0.1)], p50: profits[Math.floor(n * 0.5)], p90: profits[Math.min(n - 1, Math.floor(n * 0.9))],
      profits, rows, missing: rows.filter(r => r.id && r.price == null && r.mean > 0.001) };
  }

  /** Kuudra paid chest averages at given prices; keyCost is what opening it costs you. */
  function kuudraStats(tab, price, keyCost) {
    const v = r => (r.id ? price(r.id) : null);
    const line = (r, chance) => ({ ...r, price: v(r), appear: chance, each: v(r) == null ? null : chance * r.amt * v(r) });
    const free = tab.free.map(r => line(r, r.p));
    const always = tab.always.map(r => line(r, 1));
    const first = tab.first.map(r => line(r, r.p)), second = tab.second.map(r => line(r, r.p));
    const sum = a => a.reduce((s, r) => s + (r.each || 0), 0);
    const guaranteed = sum(always), value = guaranteed + sum(first) + sum(second);
    // every combination of slot 1 and slot 2 -> exact spread
    const profits = [];
    let pos = 0, win = 0;
    for (const a of first) for (const b of second) {
      const p = guaranteed + a.amt * (a.price || 0) + b.amt * (b.price || 0) - keyCost, w = a.p * b.p;
      profits.push([p, w]);
      if (p > 0) { pos += p * w; win += w; }
    }
    profits.sort((x, y) => x[0] - y[0]);
    const quant = q => { let acc = 0; for (const [p, w] of profits) { acc += w; if (acc >= q) return p; } return profits.length ? profits[profits.length - 1][0] : 0; };
    const all = [...always, ...first, ...second];
    return { free, always, first, second, freeValue: sum(free), guaranteed, value, cost: keyCost, profit: value - keyCost,
      winChance: win, keepBest: pos, profits, p10: quant(0.1), p50: quant(0.5), p90: quant(0.9),
      missing: all.filter(r => r.id && r.price == null).concat(all.filter(r => !r.id)) };
  }

  /** Should you reroll with a Kismet Feather? current = profit of what's in the chest now (value - cost to open).
      A reroll gives a fresh chest of the same kind; you can still skip it if it's bad, so a fresh chest is worth
      keepBest. Keeping what you have is worth max(current, 0). */
  function kismet(current, stats, kismetPrice, profitsAreWeighted) {
    const keep = Math.max(current, 0);
    const reroll = stats.keepBest - (kismetPrice || 0);
    let beat = 0;
    if (profitsAreWeighted) { for (const [p, w] of stats.profits) if (p > current) beat += w; }
    else { let c = 0; for (const p of stats.profits) if (p > current) c++; beat = c / stats.profits.length; }
    return { reroll: reroll > keep, gain: reroll - keep, keep, rerollWorth: reroll, beat };
  }

  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  const api = { BASE_QUALITY, CHESTS, TREASURE, KUUDRA_TIERS, KUUDRA_KEYS, baseCost, quality, amount, dungeonTable, rollDungeon,
    simulateDungeon, kuudraTable, dungeonStats, kuudraStats, kismet, entryId, rng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChestEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
