'use strict';
/* Node test for sacks/engine.js against the real data/sacks.json and recipes: node scripts/test_sacks_engine.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const E = require('../sacks/engine.js'), MP = require('../talismans/engine.js');
const read = f => JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
const m = E.model(read('sacks.json')), R = read('recipes.json').items;
const recipes = id => (R[id] || []).map(r => ({ type: r.type, ins: MP.inputsOf(r), req: r.req }));
const unit = id => id === 'SKYBLOCK_COIN' ? { v: 1, coins: 1, grind: 0, cur: {}, need: {} }
  : MP.isCurrency(id) ? { v: 0, coins: 0, grind: 0, cur: { [id]: 1 }, need: {} } : { v: 10, coins: 0, grind: 10, cur: {}, need: {} };
const run = o => E.analyse(m, Object.assign({ recipes, unit }, o));

// The table: sizes smallest first, every sack can hold something
assert(m.families.length >= 30);
for (const f of m.families) {
  assert(f.items.length || f.prefix, f.id + ' holds nothing');
  f.sacks.forEach((s, i) => assert(s.cap > 0 && (!i || s.cap > f.sacks[i - 1].cap), s.id));
}

// Capacity: same kind adds up, other kinds and Beginner sacks don't, Pocket Sack-in-a-Sack is +200% each
const cap = (owned, id, lvl) => E.capacity(m, owned, id, lvl);
assert.equal(cap([{ id: 'LARGE_MINING_SACK' }], 'COBBLESTONE'), 20160);
assert.equal(cap([{ id: 'LARGE_MINING_SACK' }, { id: 'SMALL_MINING_SACK' }], 'COBBLESTONE'), 22400);
assert.equal(cap([{ id: 'SMALL_MINING_SACK' }, { id: 'BEGINNER_MINING_SACK' }], 'COBBLESTONE'), 2240);
assert.equal(cap([{ id: 'LARGE_MINING_SACK', pss: 1 }], 'COBBLESTONE'), 60480);
assert.equal(cap([{ id: 'LARGE_MINING_SACK', pss: 2 }], 'COBBLESTONE'), 100800);
assert.equal(cap([{ id: 'LARGE_MINING_SACK', pss: 2, cap: 100801 }], 'COBBLESTONE'), 100801);
assert.equal(cap([{ id: 'LARGE_MINING_SACK' }], 'COBBLESTONE', 10), 22176);
assert.equal(cap([{ id: 'LARGE_MINING_SACK' }], 'WHEAT'), 0);
assert.equal(cap([{ id: 'RUNE_SACK' }], 'RUNE_ICE_1'), 64);
assert.equal(E.sizeLevel(m, 0), 0);
assert.equal(E.sizeLevel(m, 4), 3);
assert.equal(E.sizeLevel(m, 32), 10);

// Menu text
assert.deepEqual(E.parseCap('Stored: 1,234/20k'), { cap: 20000, step: 1000 });
assert.deepEqual(E.parseCap('Stored: 0/2.5M'), { cap: 2500000, step: 100000 });
assert.deepEqual(E.parseCap('Stored: 12/640'), { cap: 640, step: 1 });
assert.equal(E.parseCap('Empty sack!'), null);
assert.equal(E.codexId('RUNE_BLOOD_2_1'), 'BLOOD_2_RUNE;1');

// Nothing known: no missing sacks, upgrades or capacities are made up
let r = run({ owned: null, stored: { COBBLESTONE: 99999 }, elsewhere: { WHEAT: 5 } });
assert(!r.known && !r.missing.length && !r.upgrades.length && !r.fills.length && r.unknown === 1);
// ...except a capacity read from a sack menu
r = run({ owned: null, stored: { COBBLESTONE: 19500 }, menuCaps: { COBBLESTONE: { cap: 20000, step: 1000 } } });
assert(r.fills.length === 1 && r.fills[0].kind === 'near' && r.fills[0].approx);

// Full, near, waiting; gems share one capacity; API ids with colons
r = run({ owned: [{ id: 'SMALL_MINING_SACK' }, { id: 'SMALL_FISHING_SACK' }, { id: 'SMALL_GEMSTONE_SACK' }],
  stored: { COBBLESTONE: 2240, COAL: 2100, DIAMOND: 5, 'RAW_FISH:3': 2239, ROUGH_RUBY_GEM: 64000, FLAWED_RUBY_GEM: 400, FINE_RUBY_GEM: 5 },
  elsewhere: { COBBLESTONE: 64, WHEAT: 10, HYPERION: 1 } });
const fill = k => r.fills.find(x => x.key === k);
assert.equal(fill('COBBLESTONE').kind, 'full');
assert.equal(fill('COBBLESTONE').elsewhere, 64);
assert.equal(fill('COAL').kind, 'near');
assert.equal(fill('RAW_FISH-3').kind, 'near');
assert.equal(fill('RUBY_GEM').n, 128000);
assert.equal(fill('RUBY_GEM').kind, 'full');
assert.equal(fill('WHEAT').kind, 'wait');
assert(!fill('DIAMOND') && !fill('HYPERION'));
assert(r.missing.some(x => x.sack.id === 'SMALL_AGRONOMY_SACK') && !r.missing.some(x => x.family.id === 'MINING'));

// Upgrades: the sack you have goes in for free, what adds most help is counted, cheapest first
const up = r.upgrades.find(x => x.family.id === 'MINING');
assert.equal(up.sack.id, 'MEDIUM_MINING_SACK');
assert.equal(up.adds, 4480);
assert.equal(up.tight, 2);
assert.deepEqual(up.way.ins, [['ENCHANTED_COAL', 32]]);
assert.deepEqual(up.way.uses, ['SMALL_MINING_SACK']);
assert.equal(up.way.cost.v, 320);
for (let i = 1; i < r.upgrades.length; i++) assert(r.upgrades[i - 1].group <= r.upgrades[i].group);
// Biggest size: only worth more when something is full
r = run({ owned: [{ id: 'LARGE_MINING_SACK' }], stored: { COBBLESTONE: 5 } });
assert.equal(r.upgrades.length, 0);
r = run({ owned: [{ id: 'LARGE_MINING_SACK' }], stored: { COBBLESTONE: 20160 } });
assert.deepEqual(r.upgrades.map(x => x.kind).sort(), ['copy', 'pocket']);
assert.equal(r.upgrades.find(x => x.kind === 'pocket').way.cost.cur.SKYBLOCK_BIT, 8000);
r = run({ owned: [{ id: 'LARGE_MINING_SACK', pss: 3 }], stored: { COBBLESTONE: 141120 } });
assert.deepEqual(r.upgrades.map(x => x.kind), ['copy']);
// A requirement you don't meet goes below ones you do
r = run({ owned: [{ id: 'SMALL_MINING_SACK' }, { id: 'SMALL_COMBAT_SACK' }], stored: {}, met: q => !/^Coal/.test(q) });
assert.deepEqual(r.upgrades.map(x => x.family.id), ['COMBAT', 'MINING']);
// Events Sack holds everything the Spooky Sack does; a sack in a backpack is "put it back"
r = run({ owned: [{ id: 'LARGE_EVENTS_SACK' }], stored: {}, elsewhere: { LARGE_COMBAT_SACK: 1 } });
assert(!r.missing.some(x => x.family.id === 'CANDY') && r.covered >= 1);
assert.equal(r.missing[0].have.id, 'LARGE_COMBAT_SACK');
// The Events Sack takes the Winter Sack you have; the Winter Sack itself is Sherry's 250,000 coins, not an old trade
r = run({ owned: [{ id: 'LARGE_WINTER_SACK' }], stored: {} });
assert.deepEqual(r.missing.find(x => x.family.id === 'EVENTS').way.uses, ['LARGE_WINTER_SACK']);
r = run({ owned: [], stored: {} });
assert.equal(r.missing.find(x => x.family.id === 'WINTER').way.cost.coins, 250000);
console.log('sacks engine: all good');
