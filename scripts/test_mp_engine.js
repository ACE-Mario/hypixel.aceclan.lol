// node scripts/test_mp_engine.js  -  checks for talismans/engine.js (Magical Power maths, costs, budget plan)
const assert = require('assert');
const fs = require('fs');
const E = require('../talismans/engine.js');
const all = JSON.parse(fs.readFileSync(__dirname + '/../data/accessories.json')).accessories;
const recipes = JSON.parse(fs.readFileSync(__dirname + '/../data/recipes.json')).items;
const byId = new Map(all.map(a => [a.id, a]));

// MP values
assert.strictEqual(E.mpOf('X', 'LEGENDARY'), 16);
assert.strictEqual(E.mpOf('HEGEMONY_ARTIFACT', 'LEGENDARY'), 32);
assert.strictEqual(E.mpOf('HEGEMONY_ARTIFACT', 'MYTHIC'), 44);
assert.strictEqual(E.mpOf('ABICASE', 'RARE', { contacts: 80 }), 48);
assert.strictEqual(E.mpOf('ABICASE', 'EPIC', { contacts: 13 }), 18);
assert.strictEqual(E.mpOf('RIFT_PRISM', 'RARE'), 11);
assert(Math.abs(E.mult(250) - 9.65) < 0.02, 'multiplier at 250 ' + E.mult(250));

// Fake prices: every bazaar item costs 100 to buy, 80 to sell.
const bazaar = {};
for (const id of ['BLOOD_STAINED_COINS', 'FRESHLY_MINTED_COINS', 'BLOOD_SOAKED_COINS', 'RECOMBOBULATOR_3000', 'ENCHANTED_HELIX_LOG', 'ENCHANTED_RUBY_VEILSHROOM', 'HELIXIS', 'VEILSHROOM_BUNCH'])
  bazaar[id] = { quick_status: { buyPrice: 100, sellPrice: 80 } };
bazaar.RECOMBOBULATOR_3000.quick_status = { buyPrice: 6e6, sellPrice: 5.8e6 };
const lbin = { SCAVENGER_ARTIFACT: 1e9 };
const coinCost = E.makeCoster({ mode: 'coins', prices: { bazaar, lbin }, recipes, isAccessory: id => byId.has(id) });
const ironCost = E.makeCoster({ mode: 'ironman', prices: { bazaar, lbin }, recipes, isAccessory: id => byId.has(id) });

// Scavenger Artifact: craft from Ring (owned -> free) + 4 Blood-Soaked + 16 Freshly-Minted = 2000
let c = coinCost('SCAVENGER_ARTIFACT', new Set(['SCAVENGER_RING']));
assert.strictEqual(c.v, 2000); assert.strictEqual(c.how, 'Craft');
// Not owning the ring: recursive, ring = talisman(NPC 10k coins) + 4 blood-stained + 8 minted = 11.2k, artifact = 13.2k
c = coinCost('SCAVENGER_ARTIFACT', new Set());
assert(c.v > 2000 && c.v < 1e9, 'recursive craft beats the 1B BIN: ' + c.v);
// Ironman: never the BIN; materials at sell price
c = ironCost('SCAVENGER_ARTIFACT', new Set(['SCAVENGER_RING']));
assert.strictEqual(c.grind, 1600); assert.strictEqual(c.coins, 0);
c = ironCost('SCAVENGER_ARTIFACT', new Set());
assert(c.coins >= 10000, 'ironman talisman from the NPC costs real coins: ' + JSON.stringify(c));

// Analysis with an owned bag
const own = new Map([['SCAVENGER_RING', { tier: 'UNCOMMON' }], ['SCAVENGER_TALISMAN', { tier: 'COMMON' }], ['HEGEMONY_ARTIFACT', { tier: 'LEGENDARY' }], ['ACCRETION_ARTIFACT', { tier: 'RARE', recomb: false }]]);
const rc = { v: 6e6, coins: 6e6, grind: 0, cur: {}, need: {}, how: 'Bazaar' };
const r = E.analyse(all, own, { contacts: 0, cost: coinCost, recombCost: rc });
assert.strictEqual(r.mp, 5 + 32 + 8, 'only the best of a line counts: ' + r.mp);
const scav = r.missing.find(m => m.a.id === 'SCAVENGER_ARTIFACT');
assert.strictEqual(scav.gain, 3); assert.strictEqual(scav.cost.v, 2000);
const heg = r.recombs.find(x => x.a.id === 'HEGEMONY_ARTIFACT');
assert.strictEqual(heg.gain, 12); assert(heg.isTop);
const ring = r.recombs.find(x => x.a.id === 'SCAVENGER_RING');
assert(ring && !ring.isTop, 'scavenger ring is not top of line');
assert.strictEqual(r.tuning, 4);

// Budget plan: 1M buys cheap things, never a 6M recomb; 7M+ includes the Hegemony recomb
let p = E.plan(all, r, { budget: 1e6, cost: coinCost, recombCost: rc });
assert(p.spent <= 1e6 && p.picks.length > 0 && !p.picks.some(x => x.kind === 'recomb'));
assert(p.picks.some(x => x.a.id === 'SCAVENGER_ARTIFACT'));
p = E.plan(all, r, { budget: 20e6, cost: coinCost, recombCost: rc });
assert(p.picks.some(x => x.kind === 'recomb' && x.a.id === 'HEGEMONY_ARTIFACT'), 'hegemony recomb picked');
// Slots: 0 free slots means only upgrades/recombs
p = E.plan(all, r, { budget: 20e6, slots: 0, cost: coinCost, recombCost: rc });
assert(p.picks.every(x => !x.newSlot), 'no new slots used');
// Bag slots
assert.strictEqual(E.bagSlots(0, 0), 18); assert.strictEqual(E.bagSlots(300000, 3), 72);
console.log('engine ok:', r.missing.length, 'missing,', p.picks.length, 'plan steps with 0 slots');
