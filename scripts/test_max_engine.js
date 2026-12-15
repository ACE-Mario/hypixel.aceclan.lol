'use strict';
/* node scripts/test_max_engine.js: checks shared/max_engine.js against data/max/_example.json and a fixture profile,
   then runs every real data/max file through plan() for a logged-out and the fixture player (no crashes, sane totals). */
const fs = require('fs'), path = require('path');
const E = require('../shared/max_engine.js');
const root = path.join(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
let fails = 0;
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); } };

const fx = read('scripts/fixtures/max_profile.json');
const ctx = E.buildCtx({ ...fx, petData: read('data/pets.json'), manual: ['example_fortune/candle'] });
eq('farming level capped at 53', ctx.skills.FARMING, 53);
eq('runecrafting table', ctx.skills.RUNECRAFTING, 1);
eq('collection tier', ctx.coll.WHEAT, 9);
eq('dye collection id', ctx.coll['INK_SACK:3'], 4);
eq('hotm', ctx.hotm, 6);
eq('tier boost makes legendary', ctx.pets[0].tier, 'LEGENDARY');
eq('pet level 100', ctx.pets[0].level, 100);
eq('held pet item', E.value({ held: ['PET_ITEM_TIER_BOOST'] }, ctx), 1);
eq('held wrong pet', E.value({ held: ['PET_ITEM_TIER_BOOST'], pet: 'BEE' }, ctx), 0);
eq('item in sacks', E.value({ item: ['WHEAT'] }, ctx), 1200);
eq('enchant', E.value({ enchant: 'harvesting' }, ctx), 5);
eq('reforge', E.passes({ reforge: 'blessed', on: ['THEORETICAL_HOE_WHEAT_2'] }, ctx), true);
eq('attr eq', E.passes({ attr: 'modifier', eq: 'blessed' }, ctx), true);
eq('path', E.value({ path: 'garden.crop_upgrades_levels.WHEAT' }, ctx), 4);
eq('path star', E.value({ path: 'garden.crop_upgrades_levels.*' }, ctx), 4);
eq('active hotm slot', E.value({ path: 'member.skill_tree.nodes.mining.mining_speed' }, ctx), 40);
eq('old mining_core.nodes', E.value({ path: 'member.mining_core.nodes.sky_mall' }, ctx), 1);
eq('attribute upper case', E.value({ path: 'member.attributes.stacks.MOSSY_BOX' }, ctx), 56);
eq('old garden spelling', E.value({ path: 'garden.crop_upgrades_levels.WHEAT' }, ctx), 4);
eq('missing path is 0', E.value({ path: 'member.nope.x' }, ctx), 0);
eq('all', E.passes({ all: [{ skill: 'FARMING', min: 50 }, { coll: 'WHEAT', min: 10 }] }, ctx), false);
const off = E.buildCtx({ member: fx.member, items: null });
eq('inventory off = unknown', E.value({ enchant: 'harvesting' }, off), null);
eq('inventory off, sacks still count', E.value({ item: ['WHEAT'] }, off), 1200);

const ex = read('data/max/_example.json').stats[0];
const p = E.plan(ex, ctx, { variant: 'wheat' });
const st = Object.fromEntries(p.steps.map(r => [r.step.id, r.status]));
eq('statuses', st, { farming_level: 'partial', hoe_t1: 'done', hoe_t2: 'done', harvesting: 'partial', elephant: 'done', cocoa_upgrade: 'partial', candle: 'done' });
eq('t1 done by later tier', p.steps[1].byLater, true);
eq('have', p.have, 53 * 4 + 10 + 15 + 62.5 + 150 + 20 + 5);
eq('total', p.total, 240 + 10 + 15 + 75 + 150 + 45 + 5);
eq('carrot hides wheat-only', E.plan(ex, ctx, { variant: 'carrot' }).steps.length, 4);
eq('logged out = unknown', E.plan(ex, null).steps.every(r => r.status === 'unknown'), true);
eq('describe', E.describe({ pet: 'ELEPHANT', rarity: 'LEGENDARY', min: 100 }), 'Legendary Elephant pet level 100');

const exf = read('data/max/_example.json');
const sp = E.setupPlan(exf, ctx, { variant: 'wheat' });
const ele = sp.rows.find(r => r.step.id === 'elephant');
eq('setup merges shared step', sp.rows.filter(r => r.step.id === 'elephant').length, 1);
eq('setup lists both gains', ele.gains.map(g => g.stat), ['example_fortune', 'example_wisdom']);
eq('setup extra included', sp.rows.some(r => r.step.id === 'sack' && r.status === 'todo'), true);
eq('setup phase order', sp.rows.map(r => r.step.phase).join(','), 'Early,Early,Early,Mid,Mid,Mid,Late,End');

const idx = read('data/max/index.json');
eq('findStat none', E.findStat(idx, ''), null);
for (const s of idx.skills) {
  const d = read(`data/max/${s.skill}.json`);
  for (const c of [null, ctx, off]) E.setupPlan(d, c, { variant: d.setup && d.setup.variants });
  if (E.findSkill(idx, s.skill).skill !== s.skill) { fails++; console.log(`FAIL findSkill ${s.skill}`); }
  for (const stat of d.stats) {
    for (const c of [null, ctx, off]) {
      const r = E.plan(stat, c, { variant: (stat.variants || [])[0] && stat.variants[0].id });
      if (!(r.have <= r.total + 1e-9)) { fails++; console.log(`FAIL ${stat.id}: have ${r.have} > total ${r.total}`); }
    }
    if (E.findStat(idx, stat.id).id !== stat.id) { fails++; console.log(`FAIL findStat ${stat.id}`); }
    for (const a of stat.aliases || []) if (E.findStat(idx, a).id !== stat.id) { fails++; console.log(`FAIL alias ${a}`); }
  }
}
// other names: skill aliases, and stat ids/aliases/names inside "/ace setup <skill> <stat>" (multi-word too)
for (const s of idx.skills) for (const a of s.aliases || []) {
  const r = E.findSkill(idx, a);
  if (!r || r.skill !== s.skill) { fails++; console.log(`FAIL skill alias ${a}`); }
}
for (const s of idx.skills) for (const t of s.statList || []) for (const w of [t.id, t.name, ...(t.aliases || [])]) {
  const r = E.parseSetup(idx, s.skill + ' ' + w);
  if (!r || r.choices.stat !== t.id || r.unknown.length) { fails++; console.log(`FAIL setup ${s.skill} ${w}`); }
}
eq('setup alias + options', JSON.stringify(E.parseSetup(idx, 'cata mage m7').choices), JSON.stringify({ class: 'mage', floor: 'm7' }));
eq('findStat spaced alias', E.findStat(idx, 'Crit Dmg').id, 'crit_damage');
// gear tabs (the mod's MaxEngine.gearOf copies these rules)
eq('gear armor kind', E.gearOf({ kind: 'armor', name: 'Angler Armor' }), 'armor');
eq('gear enchant on armor', E.gearOf({ kind: 'enchant', name: 'Growth on all 4 armor pieces' }), 'armor');
eq('gear enchant on necklace', E.gearOf({ kind: 'enchant', name: 'Quantum V on your necklace' }), 'equipment');
eq('gear rod slot', E.gearOf({ kind: 'item', name: 'Challenging Rod', slot: 'rod:water' }), 'tool');
eq('gear bare enchant', E.gearOf({ kind: 'enchant', name: 'Angler I-VI' }), 'tool');
eq('gear pet item slot', E.gearOf({ kind: 'item', name: 'Yellow Bandana', slot: 'pet_item' }), 'pets');
eq('gear perk', E.gearOf({ kind: 'perk', name: 'Loch Hook X (attribute)' }), 'upgrades');
eq('gear override', E.gearOf({ kind: 'item', name: 'Fishing Bag', gear: 'upgrades' }), 'upgrades');
eq('gear tab name', E.gearName('tool', 'fishing'), 'Rod');

// attribute shards as steps (the mod's MaxEngine.shardSteps copies these rules)
{
  const shards = read('data/shards.json');
  const ff = read('data/max/farming.json').stats.find(s => s.id === 'farming_fortune');
  const names = E.shardSteps(ff, shards).map(s => s.id);
  eq('shard step for Lunar Power', names.includes('shard_lunar_power') || names.some(n => /lunar/.test(n)), true);
  eq('no shard step a step already has', names.includes('shard_fortunate_farmer'), false);
  const hp = E.shardSteps({ id: 'health', name: 'Health', steps: [] }, shards).map(s => s.name);
  eq('"max health" is not Health', hp.some(n => /Sycophant/.test(n)), false);
  const sp = E.shardSteps({ id: 'speed', name: 'Speed', steps: [] }, shards).map(s => s.name);
  eq('Mining Speed is not Speed', sp.some(n => /Royal Riches/.test(n)), false);
  const grove = E.shardSteps({ id: 'health', name: 'Health', steps: [] }, shards).find(s => /Grove/.test(s.name));
  eq('shard gain is the top level', grove && grove.gain, 20);
  eq('shard have is shards to max', grove && grove.have.min, shards.levelling.COMMON.reduce((a, b) => a + b, 0));
}

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
