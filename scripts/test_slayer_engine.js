'use strict';
/* Node test for slayers/engine.js against data/slayers.json: node scripts/test_slayer_engine.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
const E = require('../slayers/engine.js');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'slayers.json'), 'utf8'));
const B = id => D.bosses.find(b => b.id === id);

// The data: six bosses, tiers in order with costs and XP, drops on every tier
assert.deepEqual(D.bosses.map(b => b.id), ['zombie', 'spider', 'wolf', 'enderman', 'blaze', 'vampire']);
for (const b of D.bosses) {
  assert(b.tiers.length >= 4, b.id);
  b.tiers.forEach((t, i) => {
    assert.equal(t.tier, i + 1);
    assert(t.cost > 0 && t.xp > 0, `${b.id} T${t.tier}`);
    assert(!i || (t.xp > b.tiers[i - 1].xp && t.cost > b.tiers[i - 1].cost), `${b.id} T${t.tier} not above T${i}`);
    assert(t.drops && t.drops.length, `${b.id} T${t.tier} no drops`);
  });
  assert(b.meter.length, b.id + ' no meter items');
}
assert.deepEqual(B('zombie').tiers.map(t => t.xp), [5, 25, 100, 500, 1500]);
assert.equal(B('vampire').currency, 'motes');

// Levels (wiki: Zombie 5 / 15 / 200 / ... / 1,000,000)
const z = B('zombie');
assert.equal(E.level(z, 0).level, 0);
assert.equal(E.level(z, 15).level, 2);
assert.equal(E.level(z, 999999).level, 8);
assert.equal(E.level(z, 999999).left, 1);
assert.equal(E.level(z, 1e6).level, 9);
assert.equal(E.level(z, 5e6).next, null);

// Bosses to a goal, with buffs: Aatrox +25% XP rounds down, half price
assert.deepEqual(E.bossesTo(z, 0, 1500, 5, { xpMult: 1, costMult: 1 }), { bosses: 1, cost: 100000, xpEach: 1500, costEach: 100000 });
assert.equal(E.bossesTo(z, 0, 1e6, 4, { xpMult: 1, costMult: 1 }).bosses, 2000);   // the wiki's "2000 Tier IV" for level 9
assert.equal(E.bossesTo(z, 0, 1e6, 4, { xpMult: 1, costMult: 1 }).cost, 100e6);    // ...costing 100m
assert.equal(E.xpEach(z, 2, { xpMult: 1.25 }), 31);                              // 31.25 -> 31
assert.equal(E.bossesTo(z, 0, 1e6, 5, { xpMult: 1.25, costMult: 0.5 }).costEach, 50000);

// RNG meter: 100 x 500 / best chance; dyes fixed; only completed tiers count
const heart = z.meter.find(m => m.name === 'Warden Heart');
assert.equal(E.meterNeed(z, heart, [1, 2, 3, 4, 5]), Math.round(50000 / heart.chances['5']));
const dye = z.meter.find(m => m.fixed);
assert.equal(E.meterNeed(z, dye, [5]), 25000000);
const scythe = z.meter.find(m => m.name === 'Scythe Blade');
assert(E.meterNeed(z, scythe, [4]) >= E.meterNeed(z, scythe, [4, 5]));
assert.equal(E.meterNeed(z, heart, [1, 2]), null);

// Expected kills: no meter = 1/p; with the meter it's fewer, never more than the kills to fill it + 1
assert.equal(E.expectedKills(1, 0, 0), 100);
const need = 2.5e6, gain = 1500, fill = Math.ceil(need / gain);
const avg = E.expectedKills(0.02, need, gain);
assert(avg < 5000 && avg <= fill + 1, String(avg));
assert(E.expectedKills(0.02, need, gain, need) === 1, 'a full meter drops on the next kill');
assert(E.expectedKills(50, need, gain) < 2.1);
console.log(`ok: Warden Heart ${need} meter XP, about ${Math.round(avg)} T5s with the meter vs ${1 / 0.0002} without`);
