'use strict';
/* Slayer Planner maths, kept apart from the page so scripts/test_slayer_engine.js can check it in Node.

   Everything works from one boss entry of data/slayers.json:
     { id, levels: [cumulative XP for level 1..9], rng_mult, tiers: [{ tier, cost, combat_xp, xp, drops: [...] }],
       meter: [{ name, id, level, chances: { "3": 0.1, ... }, fixed }] }
   and a "buffs" object built by the page:
     { xpMult: 1.25 (Aatrox's Slayer XP Buff and anything else that adds Slayer XP),
       costMult: 0.48 (SLASHED Pricing halves it, Veteran takes 4% off), mf: 120 (Magic Find on the boss) }

   SlayerEngine.level(boss, xp)               -> { level, into, need, next, max }
   SlayerEngine.bossesTo(boss, xp, goal, tier, buffs) -> { bosses, cost, xpEach } to reach `goal` XP on one tier
   SlayerEngine.meterNeed(boss, item, doneTiers) -> RNG Meter XP needed to guarantee `item`
   SlayerEngine.expectedKills(p, need, gain)  -> average bosses until the drop with the meter set on it
   SlayerEngine.chanceAt(item, tier, mf)      -> drop chance in % on one kill without the meter */
(function (root) {
  /** Level for an XP total, plus how far into the next level you are. */
  function level(boss, xp) {
    const L = boss.levels;
    let lv = 0;
    while (lv < L.length && xp >= L[lv]) lv++;
    const prev = lv ? L[lv - 1] : 0, next = lv < L.length ? L[lv] : null;
    return { level: lv, max: L.length, next, into: xp - prev, need: next == null ? 0 : next - prev, left: next == null ? 0 : next - xp };
  }

  /** XP one kill of `tier` gives with buffs. The game rounds Slayer XP down to a whole number. */
  function xpEach(boss, tier, buffs) {
    const t = boss.tiers.find(x => x.tier === tier);
    return t ? Math.floor(t.xp * (buffs.xpMult || 1)) : 0;
  }

  /** Bosses of one tier (and their start cost) to go from `xp` to `goal` XP. */
  function bossesTo(boss, xp, goal, tier, buffs) {
    const t = boss.tiers.find(x => x.tier === tier);
    const each = xpEach(boss, tier, buffs);
    if (!t || !each) return { bosses: Infinity, cost: Infinity, xpEach: 0 };
    const bosses = Math.max(0, Math.ceil((goal - xp) / each));
    return { bosses, cost: bosses * Math.round(t.cost * (buffs.costMult || 1)), xpEach: each, costEach: Math.round(t.cost * (buffs.costMult || 1)) };
  }

  /** Drop chance (%) of `item` on one kill of `tier`, raised by Magic Find; null if that tier can't drop it. */
  function chanceAt(item, tier, mf) {
    const c = item.chances[String(tier)];
    return c == null ? null : c * (1 + (mf || 0) / 100);
  }

  /** RNG Meter XP that guarantees `item` (wiki "RNG Meter/Slayer"): dyes are fixed, everything else is
      100 x multiplier / the best base chance (%) among the tiers you've completed. Tiers you haven't done don't
      count, so if you've only killed T4s an item that's better at T5 still uses its T4 chance. */
  function meterNeed(boss, item, doneTiers) {
    if (item.fixed) return item.fixed;
    const chances = Object.entries(item.chances).filter(([t]) => !doneTiers || doneTiers.includes(+t)).map(([, c]) => c);
    if (!chances.length) return null;
    return Math.round(100 * boss.rng_mult / Math.max(...chances));
  }

  /** Average number of kills until the drop when the meter is set on it.
      p = chance per kill in % (with Magic Find), need = meter XP to guarantee it, gain = meter XP per kill.
      Each kill: chance = p x (1 + min(2 x stored / need, 2)), so it climbs to 3x as the meter fills, and once
      stored >= need the drop is certain. Average kills = sum over k of P(still no drop after k - 1 kills). */
  function expectedKills(p, need, gain, stored = 0) {
    const base = p / 100;
    if (!(base > 0)) return Infinity;
    if (!(need > 0) || !(gain > 0)) return 1 / base;
    let alive = 1, expected = 0, s = stored;
    for (let k = 0; k < 1e6; k++) {
      // the roll uses the meter as it stands BEFORE this kill ("filled meter = guaranteed on the NEXT boss"),
      // then the kill's Slayer XP goes into the meter
      expected += alive;
      if (s >= need) return expected;             // full meter: this kill drops it
      const chance = Math.min(1, base * (1 + Math.min(2 * s / need, 2)));
      alive *= 1 - chance;
      if (alive < 1e-12) return expected;
      s += gain;
    }
    return expected;
  }

  const api = { level, xpEach, bossesTo, chanceAt, meterNeed, expectedKills };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SlayerEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
