// node scripts/test_shops.js — checks ironman/shops.js (the Shops tab's maths) against data/recipes.json.
'use strict';
const assert = require('assert');
const S = require('../ironman/shops.js');
const R = require('../data/recipes.json');
const D = S.lookup(R);

const list = (name, id, n) => ({ name, target: '', qty: 1, items: { [id]: n }, craft: [] });
const run = (plans, have = {}, picked = {}) => S.solve(plans, D, id => have[id] || 0, picked);

// a raw material of a plan, minus what you have
const thing = { name: 'T', target: 'THING', qty: 2, craft: [{ id: 'THING', out: 1, in: [['KAT_FLOWER', 5], ['WHEAT', 1]] }] };
let r = run([thing], { KAT_FLOWER: 3 });
assert.strictEqual(r.lines.length, 1);
assert.strictEqual(r.lines[0].need, 7);
assert.deepStrictEqual(r.totals, { BITS: 3500 });
assert.strictEqual(run([thing], { THING: 2 }).lines.length, 0);

// what you have is used once across plans
r = run([list('A', 'KAT_FLOWER', 2), list('B', 'KAT_FLOWER', 2)], { KAT_FLOWER: 3 });
assert.strictEqual(r.lines[0].need, 1);
assert.deepStrictEqual(r.lines[0].plans, ['B']);

// a Brass Ring takes a Brass Talisman, which SkyMart sells too; NPC prices beat SkyMart's list
assert.deepStrictEqual(run([list('A', 'COPPER_RING', 1)]).totals, { BRASS: 25000 });
assert.deepStrictEqual(run([list('A', 'COPPER_RING', 1)], { COPPER_TALISMAN: 1 }).totals, { BRASS: 20000 });
assert.deepStrictEqual(run([list('A', 'COPPER_RING', 1)], {}, { COPPER_RING: false }).totals, {});

// packs round up, other things it takes are listed
r = run([list('A', 'WINTER_FRAGMENT', 3), list('B', 'WINTER_FRAGMENT', 1)], { VOLCANIC_ROCK: 1 });
assert.deepStrictEqual([r.lines[0].need, r.lines[0].buys, r.totals.NORTH_STARS], [4, 2, 20]);
assert.deepStrictEqual(r.lines[0].also, { VOLCANIC_ROCK: 1 });

// another way to get it: shown, not counted until ticked
r = run([list('A', 'SCAVENGER;4', 2)]);
assert.ok(!r.lines[0].counted && r.lines[0].others.length);
assert.deepStrictEqual(r.totals, {});
assert.deepStrictEqual(run([list('A', 'SCAVENGER;4', 2)], {}, { 'SCAVENGER;4': true }).totals, { NORTH_STARS: 20 });

// a plan step that costs a currency counts, with its shop; ticked as made: nothing
const web = made => ({ name: 'W', target: 'SCAVENGER;4', qty: 3, craft: [{ id: 'SCAVENGER;4', out: 1, made, in: made ? [] : [['SKYBLOCK_NORTH_STAR', 10]] }] });
r = run([web(false)], { 'SCAVENGER;4': 1 });
assert.deepStrictEqual([r.totals.NORTH_STARS, r.lines[0].route.shop], [20, 'EINARY_NPC']);
assert.strictEqual(run([web(true)]).lines.length, 0);

// both gem spellings; balances; unknown is never 0
assert.deepStrictEqual(S.costOf([['SKYBLOCK_GEM', 250], ['SKYBLOCK_GEMS', 250]]), { GEMS: 500 });
assert.deepStrictEqual(S.apiBalances({ garden_player_data: { copper: 12 }, currencies: { motes_purse: 3.9 }, quests: { trapper_quest: { pelt_count: 0 } } }), { BRASS: 12, MOTES: 3, PELTS: 0 });
assert.deepStrictEqual(S.apiBalances({ currencies: {} }), {});
assert.strictEqual(S.shortBy(10, null), null);
assert.strictEqual(S.shortBy(10, 4), 6);
assert.strictEqual(S.shortBy(0, null), 0);

// every currency item in the data has a usable route and a shop that's known
let n = 0;
for (const id of Object.keys(R.items)) {
  const b = S.best(D.shops(id));
  if (!b) continue;
  n++;
  assert.ok(D.npcName(b.shop), id + ' has no shop name');
}
assert.ok(n > 150, 'only ' + n + ' shop items');
console.log('shops ok (' + n + ' shop items)');
