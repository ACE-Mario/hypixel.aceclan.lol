/* Pet Score engine: your Pet Score, the Magic Find it gives, and every way to raise it.
 * Pure functions, no DOM: the page (app.js) and the Node test (scripts/test_pet_engine.js) both use it.
 * The mod's /jerry pets has the same rules in PetScoreEngine.java: change both together.
 *
 * Rules (community wiki, Pets#Pet Score, Dec 2026), stored in data/pet_score.json by scripts/build_pet_score.py:
 *  - Each KIND of pet you own counts once: its best one (highest rarity, or highest level when the rarities tie).
 *  - That pet gives points by rarity (Common 1 ... Mythic 6), and +1 more when it's at its max level.
 *  - Pet Score gives Magic Find at set totals (10 -> +1 ... 500 -> +13), and 3 SkyBlock XP per point.
 *  - A Tier Boost on a pet isn't counted: the API's "tier" is the pet's own rarity (our reading of the wiki).
 *
 * Three ways to raise it, each a "step":
 *  - new    : get a kind of pet you don't have yet (its cheapest rarity that has a way to get it)
 *  - rarity : take your best one up one rarity (Kat, or another way to get the higher one)
 *  - level  : level your best one to its max level (+1)
 */
(function (root) {
  'use strict';

  // Recipe types you can make yourself (Ironman too), and types where you have to find / win the pet.
  const MADE = { kat: 'Kat', craft: 'Craft', forge: 'Forge', npc: 'NPC shop', trade: 'Trade', skymart: 'SkyMart' };
  const FIND = { drop: 'Drop', dungeon_chest: 'Dungeon chest', kuudra_chest: 'Kuudra chest', dark_auction: 'Dark Auction',
    mine: 'Mining', faction_rabbit: 'Hoppity', chocolate_shop: 'Chocolate shop', brewing: 'Brewing' };
  const COIN = 'SKYBLOCK_COIN';

  /* ---------- levels ---------- */

  /** XP for each level step of one kind of pet at one rarity: step i takes you from level i+1 to i+2. */
  function steps(D, type, tier) {
    const c = D.custom[type] || {};
    const rarity = D.rarity[tier];
    const off = ((c.offset || D.offset)[rarity]) || 0;
    // NEU's table: 99 steps from the rarity's offset for levels 1-100, then the pet's own extra steps (dragons to 200)
    return D.levels.slice(off, off + 99).concat(c.extra || []);
  }
  /** The highest level a kind of pet can reach (100, or 200 for the dragons). */
  const maxLevel = (D, type) => (D.custom[type] && D.custom[type].max) || 100;

  /** Total XP from level 1 to `level`. */
  function xpTo(D, type, tier, level) {
    const s = steps(D, type, tier);
    let t = 0;
    for (let i = 0; i < level - 1 && i < s.length; i++) t += s[i];
    return t;
  }

  /** Level a pet is at with this much XP (1 to its max). */
  function levelOf(D, type, tier, exp) {
    const s = steps(D, type, tier), max = maxLevel(D, type);
    let level = 1, need = 0;
    for (let i = 0; i < max - 1 && i < s.length; i++) {
      need += s[i];
      if ((exp || 0) >= need) level = i + 2; else break;
    }
    return level;
  }

  /* ---------- score ---------- */

  /** Points one pet gives: its rarity's points, +1 at max level. */
  function pointsOf(D, type, tier, level) {
    return (D.points[tier] || 0) + (level >= maxLevel(D, type) ? D.max_bonus : 0);
  }

  /** Magic Find for a Pet Score, and the next total that gives more ({at, mf} or null when maxed). */
  function mfOf(D, score) {
    let mf = 0, next = null;
    for (const [at, v] of D.mf) {
      if (score >= at) mf = v;
      else if (!next) next = { at, mf: v };
    }
    return { mf, next };
  }

  /**
   * Your pets from the profile API (member.pets_data.pets: [{type, tier, exp, heldItem}]) as
   * [{type, tier: 0-5, exp, level}], leaving out anything that isn't a known pet rarity.
   */
  function readPets(D, list) {
    const out = [];
    for (const p of list || []) {
      if (!p || !p.type) continue;
      const type = String(p.type).toUpperCase(), tier = D.rarity.indexOf(String(p.tier || '').toUpperCase());
      if (tier < 0) continue;   // Special / Very Special pets give no Pet Score
      const exp = +p.exp || 0;
      out.push({ type, tier, exp, level: p.level || levelOf(D, type, tier, exp) });
    }
    return out;
  }

  /** The pet that counts for each kind: highest rarity, then highest level, then most XP. type -> pet */
  function bestOf(pets) {
    const best = new Map();
    for (const p of pets) {
      const b = best.get(p.type);
      if (!b || p.tier > b.tier || (p.tier === b.tier && (p.level > b.level || (p.level === b.level && p.exp > b.exp)))) best.set(p.type, p);
    }
    return best;
  }

  /* ---------- ways to get a pet ---------- */

  /**
   * Every way to get one pet id (TYPE;tier), cheapest first.
   * opts.recipes(id) -> recipe list from data/recipes.json; opts.unit(id) -> a cost ({v, coins, grind, cur, need})
   * from the Talisman page's cost engine, or null when prices aren't known; `owned` = the pet you already have of
   * this kind (it goes into Kat, so it costs nothing).
   */
  function waysFor(id, opts, owned) {
    const out = [];
    for (const r of opts.recipes(id) || []) {
      const how = MADE[r.type] || FIND[r.type];
      if (!how) continue;
      const ins = inputsOf(r);
      // Kat needs the rarity under it: only a step for the next rarity of a pet you have
      const uses = ins.filter(([i]) => i.includes(';') && i.split(';')[0] === id.split(';')[0]).map(([i]) => i);
      if (r.type === 'kat' && !(owned && uses.includes(owned))) continue;
      const w = { id, how, type: r.type, ins: ins.filter(([i]) => !uses.includes(i)), uses, req: r.req || null,
        time: r.time || 0, mob: r.mob || null, mobId: r.mobId || null, chance: r.chance || null, npc: r.npc || null, cost: null };
      w.cost = MADE[r.type] ? costOf(w.ins, opts) : null;
      out.push(w);
    }
    // Things you can make come before things you have to find; then cheapest first
    const rank = w => (FIND[w.type] ? 2e18 : 0) + (w.cost ? (Object.keys(w.cost.need).length ? 1e18 : 0) + w.cost.v : 1e17);
    return out.sort((a, b) => rank(a) - rank(b));
  }

  /**
   * What a recipe takes, as [[id, amount]] with repeats added up. Recipes list it in "in" ([id, n] or "ID:n"), and
   * crafting recipes in "grid" (nine "ID:n" cells, empty ones ""). Same reading as MPEngine.inputsOf.
   */
  function inputsOf(r) {
    const total = new Map();
    for (const cell of (r.in && r.in.length ? r.in : r.grid) || []) {
      let id, n;
      if (Array.isArray(cell)) [id, n] = cell;
      else if (typeof cell === 'string' && cell) {
        const i = cell.lastIndexOf(':'), num = i > 0 ? parseFloat(cell.slice(i + 1)) : NaN;
        [id, n] = isNaN(num) ? [cell, 1] : [cell.slice(0, i), num];
      }
      if (id) total.set(id, (total.get(id) || 0) + (n || 1));
    }
    return [...total];
  }

  /** Adds up the cost of a list of [id, amount] (null when any part has no price yet). */
  function costOf(ins, opts) {
    const t = { v: 0, coins: 0, grind: 0, cur: {}, need: {} };
    for (const [id, n] of ins) {
      const c = id === COIN ? { v: 1, coins: 1, grind: 0, cur: {}, need: {} } : opts.unit ? opts.unit(id) : null;
      if (!c) return null;
      t.v += c.v * n; t.coins += c.coins * n; t.grind += c.grind * n;
      for (const k in c.cur) t.cur[k] = (t.cur[k] || 0) + c.cur[k] * n;
      for (const k in c.need) t.need[k] = (t.need[k] || 0) + c.need[k] * n;
    }
    return t;
  }

  /* ---------- the whole picture ---------- */

  /**
   * D    : data/pet_score.json
   * list : member.pets_data.pets (or the mod's saved pets), null when unknown
   * opts : { recipes: id -> recipes, unit: id -> cost | null }
   * Returns { known, score, mf, next, kinds, have, maxed, xp, rows, steps }
   *   rows  : one per kind of pet, with the one that counts (best) and its points
   *   steps : every way to raise your score ({kind, type, name, from, to, gain, way, xpLeft, level}), best first
   */
  function analyse(D, list, opts) {
    const known = Array.isArray(list);
    const pets = readPets(D, known ? list : []);
    const best = bestOf(pets);
    const rows = [], out = [];
    let score = 0, maxed = 0;

    for (const [type, info] of Object.entries(D.pets)) {
      const b = best.get(type) || null;
      const max = maxLevel(D, type);
      const pts = b ? pointsOf(D, type, b.tier, b.level) : 0;
      score += pts;
      if (b && b.level >= max) maxed++;
      rows.push({ type, name: info.name, tiers: info.tiers, best: b, points: pts, max, top: pointsOf(D, type, info.tiers[info.tiers.length - 1], max) });
      if (!known) continue;

      if (!b) {
        // A new kind: the lowest rarity you can get (any way), with the cheapest way to get it.
        // When nothing in the recipe data says how, it's still listed (lowest rarity, no way) so you can see it.
        let to = info.tiers[0], ways = [];
        for (const t of info.tiers) {
          const w = waysFor(type + ';' + t, opts, null);
          if (w.length) { to = t; ways = w; break; }
        }
        out.push({ kind: 'new', type, name: info.name, from: null, to, gain: D.points[to], way: ways[0] || null, ways, level: 1, xpLeft: 0 });
        continue;
      }

      // Up one rarity: Kat keeps the pet's XP, so its level is worked out again at the new rarity
      const up = info.tiers.find(t => t > b.tier);
      if (up != null) {
        const ways = waysFor(type + ';' + up, opts, type + ';' + b.tier);
        const lvl = levelOf(D, type, up, b.exp);
        const gain = pointsOf(D, type, up, lvl) - pts;
        out.push({ kind: 'rarity', type, name: info.name, from: b.tier, to: up, gain, way: ways[0] || null, ways, level: lvl, xpLeft: 0 });
      }

      // Level to max: +1
      if (b.level < max) {
        const left = Math.max(0, xpTo(D, type, b.tier, max) - b.exp);
        out.push({ kind: 'level', type, name: info.name, from: b.tier, to: b.tier, gain: D.max_bonus, way: null, ways: [], level: b.level, xpLeft: left,
          part: b.exp / Math.max(1, xpTo(D, type, b.tier, max)) });
      }
    }

    out.sort(compare);
    const m = mfOf(D, score);
    return { known, score, mf: m.mf, next: m.next, kinds: rows.length, have: best.size, maxed, xp: score * D.xp_per_point, rows, steps: out };
  }

  /** Cost of a step for sorting: no way at all last, things to find after things to make, then cheapest per point. */
  function effort(s) {
    if (s.kind === 'level') return 1e15 + s.xpLeft / 1e3;     // after costed steps: XP isn't coins
    if (!s.way) return 1e20;
    if (FIND[s.way.type]) return 1e19;
    if (!s.way.cost) return 1e18;
    if (Object.keys(s.way.cost.need).length) return 1e17;
    // Other currencies (bits, pests, North Stars...) have no coin price: after everything paid in coins or materials
    if (Object.keys(s.way.cost.cur).length) return 1e16 + s.way.cost.v / Math.max(1, s.gain);
    return s.way.cost.v / Math.max(1, s.gain);
  }
  const compare = (a, b) => effort(a) - effort(b) || b.gain - a.gain || a.name.localeCompare(b.name);

  /**
   * The cheapest few steps that reach your next Magic Find total (one step per kind of pet, things you can make
   * first, pets nearly at max level next). Returns { need, picks, enough } or null at the top total.
   */
  function toNext(r) {
    if (!r.next) return null;
    const need = r.next.at - r.score, picks = [], used = new Set();
    let got = 0;
    // Nearly-maxed pets (90%+ of the way) are cheap points: take them first
    const near = r.steps.filter(s => s.kind === 'level' && s.part >= 0.9);
    const rest = r.steps.filter(s => s.gain > 0 && !near.includes(s) && s.way && MADE[s.way.type] && s.way.cost
      && !Object.keys(s.way.cost.need).length && !Object.keys(s.way.cost.cur).length);
    for (const s of near.concat(rest)) {
      if (got >= need) break;
      if (used.has(s.type)) continue;
      used.add(s.type); picks.push(s); got += s.gain;
    }
    return { need, picks, enough: got >= need };
  }

  const api = { MADE, FIND, COIN, steps, maxLevel, xpTo, levelOf, pointsOf, mfOf, readPets, bestOf, waysFor, inputsOf, costOf, analyse, toNext, effort };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PetEngine = api;
})(typeof self !== 'undefined' ? self : this);
