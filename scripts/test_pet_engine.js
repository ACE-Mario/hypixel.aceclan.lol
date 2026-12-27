'use strict';
/* Node test for pets/engine.js against the real data/pet_score.json and recipes: node scripts/test_pet_engine.js
   scripts/fixtures/pet_score_pets.json is shared with the mod's PetScoreEngineTest, so both give the same answers. */
const assert = require('assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const E = require('../pets/engine.js');
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const D = read('data/pet_score.json'), R = read('data/recipes.json').items, F = read('scripts/fixtures/pet_score_pets.json');

// Every material costs 10 "coins of effort", coins cost themselves: enough to check the ordering
const unit = id => id === E.COIN ? { v: 1, coins: 1, grind: 0, cur: {}, need: {} } : { v: 10, coins: 0, grind: 10, cur: {}, need: {} };
const opts = { recipes: id => R[id] || [], unit };

// The data: every pet has at least one rarity, rarities are in order, the dragons go to 200
assert(Object.keys(D.pets).length >= 80, 'pets in pet_score.json');
for (const [t, p] of Object.entries(D.pets)) assert(p.tiers.length && p.tiers.every((x, i) => !i || x > p.tiers[i - 1]), t);
assert.equal(E.maxLevel(D, 'GOLDEN_DRAGON'), 200);
assert.equal(E.maxLevel(D, 'ENDERMAN'), 100);

// Levels: known totals from the wiki (Legendary 1-100 = 25,353,230 XP, Common = 5,624,785); the dragons' levels past 100
// are NEU's extra steps added on top
assert.equal(E.xpTo(D, 'ENDERMAN', 4, 100), 25353230);
assert.equal(E.xpTo(D, 'BEE', 0, 100), 5624785);
assert.equal(E.xpTo(D, 'GOLDEN_DRAGON', 4, 200), 25353230 + D.custom.GOLDEN_DRAGON.extra.slice(0, 100).reduce((a, b) => a + b, 0));
assert.equal(E.levelOf(D, 'ENDERMAN', 4, 25353230), 100);
assert.equal(E.levelOf(D, 'ENDERMAN', 4, 25353229), 99);
assert.equal(E.levelOf(D, 'ENDERMAN', 4, 0), 1);

// Magic Find totals
assert.deepEqual(E.mfOf(D, 9), { mf: 0, next: { at: 10, mf: 1 } });
assert.deepEqual(E.mfOf(D, 10), { mf: 1, next: { at: 25, mf: 2 } });
assert.deepEqual(E.mfOf(D, 600), { mf: 13, next: null });

// The shared fixture
const r = E.analyse(D, F.pets, opts);
assert.equal(r.score, F.expect.score);
assert.equal(r.mf, F.expect.mf);
assert.equal(r.next.at, F.expect.next);
assert.equal(r.have, F.expect.have);
assert.equal(r.maxed, F.expect.maxed);
for (const [t, pts] of Object.entries(F.expect.points)) assert.equal(r.rows.find(x => x.type === t).points, pts, t);
for (const [t, lvl] of Object.entries(F.expect.levels)) assert.equal(r.rows.find(x => x.type === t).best.level, lvl, t);
assert.equal(r.xp, F.expect.score * 3);

// Steps: no level step for maxed pets; Scatha goes to Epic through Kat with the Rare one going in
assert(!r.steps.some(s => s.kind === 'level' && s.type === 'ENDERMAN'));
const sc = r.steps.find(s => s.kind === 'rarity' && s.type === 'SCATHA');
assert(sc && sc.to === 3 && sc.way.type === 'kat' && sc.way.uses[0] === 'SCATHA;2', 'Scatha Kat step');
assert(!sc.way.ins.some(([i]) => i === 'SCATHA;2'), 'the pet you put in costs nothing');
assert.equal(sc.gain, 1);
// Kat on a maxed pet: Ender Legendary -> Mythic keeps the XP; Legendary and Mythic share the XP table, so it stays maxed
const en = r.steps.find(s => s.kind === 'rarity' && s.type === 'ENDERMAN');
assert(en && en.to === 5 && en.gain === 1, 'Enderman to Mythic: +1');
// Kat from Common to Uncommon on a maxed Bee drops it below max level: the +1 rarity is cancelled by the lost max bonus
const bee = r.steps.find(s => s.kind === 'rarity' && s.type === 'BEE');
assert(bee && bee.gain === 0 && bee.level < 100, 'Bee Uncommon loses the max bonus');
// A new pet uses the lowest rarity that has a way to get it; with nothing known it's still listed, without a way
const pig = r.steps.find(s => s.kind === 'new' && s.type === 'PIG');
assert(pig && pig.way, 'Pig can be got');
// Crafted pets read their grid: the Bat isn't free
const bat = r.steps.find(s => s.kind === 'new' && s.type === 'BAT');
assert(bat && bat.way.type === 'craft' && bat.way.ins.length, 'Bat crafting grid');
const noWay = r.steps.filter(s => s.kind === 'new' && !s.way);
assert(noWay.every(s => s.gain === D.points[s.to]));
// Sorted: things you can make first (cheapest per point), level steps after them, then finds and unknowns
const kinds = r.steps.map(s => !s.way && s.kind !== 'level' ? 3 : s.kind === 'level' ? 1 : E.FIND[s.way.type] ? 2 : 0);
for (let i = 1; i < kinds.length; i++) assert(kinds[i] >= kinds[i - 1] || kinds[i - 1] === 0 && kinds[i] === 0, 'order at ' + i);

// Next total: picks add up to what's needed, one per kind
const n = E.toNext(r);
assert.equal(n.need, 25 - 16);
assert(n.enough && n.picks.reduce((s, x) => s + x.gain, 0) >= n.need);
assert.equal(new Set(n.picks.map(p => p.type)).size, n.picks.length);

// Unknown pets list: everything at 0, no steps
const u = E.analyse(D, null, opts);
assert(!u.known && u.score === 0 && !u.steps.length);

console.log(`pet engine OK: ${Object.keys(D.pets).length} pets, fixture score ${r.score}, ${r.steps.length} steps, next MF in ${n.need} (${n.picks.length} picks)`);
