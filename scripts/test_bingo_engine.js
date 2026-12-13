// node scripts/test_bingo_engine.js — checks bingo/engine.js against the Dec 2026 card (scripts/fixtures/bingo_card.json).
'use strict';
const assert = require('assert');
const E = require('../bingo/engine.js');
const D = require('../data/bingo.json');
const { card } = require('./fixtures/bingo_card.json');

const lv = name => E.difficulty(card.goals.find(g => g.name === name), D);
assert.deepStrictEqual(lv('Divan\'s Chance'), { level: 5, sure: true });
assert.deepStrictEqual(lv('Miner'), { level: 1, sure: true });              // "Obtain level 5 in the Mining Skill"
assert.deepStrictEqual(lv('Fashionable'), { level: 5, sure: true });        // 18 sets
assert.deepStrictEqual(lv('Podium Position'), { level: 1, sure: true });    // Bronze
assert.deepStrictEqual(lv('Friend Of The Seas'), { level: 2, sure: true }); // Common
assert.strictEqual(lv('Bone Collector').level, 3);                          // 60k sits between the wiki's 50k (3) and 100k (4)
assert.strictEqual(E.parseNum('Reach 60,000 Bone'), 60000);
assert.strictEqual(E.parseNum('Kill 400k Goblins'), 400000);

// Nobody logged in: a full plan for all 20 personal goals, easiest first.
let a = E.analyse(card, D, null, new Set());
assert.strictEqual(a.tiles.filter(t => t.community).length, 5);
assert.strictEqual(a.plan.length, 20);
assert.strictEqual(a.points.max, 20 + 10 * 5 + 10 + 5);
assert.ok(a.plan[0].tile.level <= 2, 'starts with an easy goal');
assert.strictEqual(a.plan[a.plan.length - 1].total, 20 + 10 * 5 + 10, 'plan collects every personal point and line bonus');
assert.ok(a.lines.find(L => L.id === 'd1').done, 'community diagonal done (fixture has all at Tier I)');

// A player with some progress.
const member = {
  player_data: {
    experience: { SKILL_MINING: 1300, SKILL_FARMING: 9925, SKILL_COMBAT: 22425 },
    unlocked_coll_tiers: ['BONE_5', 'DIAMOND_3'], crafted_generators: ['COBBLESTONE_1', 'COBBLESTONE_2', 'WHEAT_1'],
  },
  collection: { BONE: 61000, DIAMOND: 12000, MUSHROOM_COLLECTION: 100 },
  pets_data: { pets: [{ type: 'DOLPHIN', tier: 'COMMON' }] },
};
const me = E.buildMe({ member, profile: { members: { u: member }, banking: { balance: 5 } }, items: ['CAT_TALISMAN'], accessories: ['CAT_TALISMAN'],
  collections: { Bone: 'BONE', Diamond: 'DIAMOND', Mushroom: 'MUSHROOM_COLLECTION' } });
const done = new Set(['a_real_head_scratcher', 'podium_position']);
a = E.analyse(card, D, me, done);
const t = n => a.tiles.find(x => x.name === n);
assert.strictEqual(a.personalDone, 2);
assert.deepStrictEqual([t('Miner').prog.have, t('Miner').prog.need], [5, 5]);
assert.ok(t('Miner').ready, 'Miner 5 reached');
assert.ok(t('Bone Collector').ready);
assert.deepStrictEqual([t('Diamond Collector').prog.have, t('Diamond Collector').prog.need], [12000, 40000]);
assert.deepStrictEqual([t('Minion Machine').prog.have, t('Minion Machine').prog.need], [3, 25]);
assert.strictEqual(t('Friend Of The Seas').prog.have, 1);
assert.strictEqual(t('Cheetah').prog.have, 0);
assert.strictEqual(t('Bedazzled').prog.have, 1);
assert.ok(t('Skill Average').prog.have > 0);
assert.strictEqual(a.plan.length, 18);
assert.ok(['Miner', 'Bone Collector', 'Friend Of The Seas'].includes(a.plan[0].tile.name), 'goals already met come first: ' + a.plan[0].tile.name);
assert.ok(a.quickest && a.quickest.left >= 1);
console.log('bingo engine OK. Plan:', a.plan.slice(0, 6).map(p => p.tile.name + (p.finishes.length ? ' [' + p.finishes.map(L => L.name).join(', ') + ']' : '')).join(' > '));
console.log('Quickest line:', a.quickest.name, a.quickest.effort.toFixed(1));
