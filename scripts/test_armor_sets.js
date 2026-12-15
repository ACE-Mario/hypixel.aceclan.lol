// node scripts/test_armor_sets.js: checks data/armor_sets.json (scripts/build_armor_sets.py) and codex/sets.js.
// Uses sets that have been the same for years, so a data update only fails here when the grouping broke.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Sets = require('../codex/sets.js');
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
const D = read('armor_sets.json');
Sets.load(D);

const four = s => ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'].map(x => s + '_' + x);
for (const s of ['SUPERIOR_DRAGON', 'POWER_WITHER', 'WISE_WITHER', 'TANK_WITHER', 'SPEED_WITHER', 'CRIMSON', 'INFERNAL_TERROR',
  'DIVAN', 'FERMENTO', 'MELON', 'FINAL_DESTINATION', 'GLACITE', 'MINERAL']) {
  assert.deepStrictEqual(Sets.get(s).pieces, four(s), s);
}
assert.ok(D.sets.length > 150, 'sets: ' + D.sets.length);
const names = new Set(), items = new Set(read('codex/index.json').items.map(r => r[0]));
for (const s of D.sets) {
  assert.ok(s.pieces.length >= 2 && s.pieces.length <= 8, s.id);
  assert.ok(!names.has(s.name), 'two sets called ' + s.name);
  names.add(s.name);
  for (const p of s.pieces) assert.ok(items.has(p), p);
  for (const t of s.to || []) assert.ok(Sets.get(t), s.id + ' -> ' + t);
}
// odd ids, from Hypixel's museum sets
assert.deepStrictEqual(Sets.get('PARK').pieces, ['MOLE_HAT', 'KELLY_TSHIRT', 'CHARLIE_TROUSERS', 'MELODY_SHOES']);
assert.strictEqual(Sets.get('ARACHNE').pieces.length, 8);
assert.ok(!Sets.forPiece('HYPERION').length && !Sets.forPiece('DIVAN_PENDANT').length);
// upgrade lines
assert.deepStrictEqual(Sets.line('BURNING_CRIMSON').flat(), ['CRIMSON', 'HOT_CRIMSON', 'BURNING_CRIMSON', 'FIERY_CRIMSON', 'INFERNAL_CRIMSON']);
const farm = Sets.line('FERMENTO').flat();
assert.deepStrictEqual(farm.slice(farm.indexOf('MELON')), ['MELON', 'CROPIE', 'SQUASH', 'FERMENTO', 'HELIANTHUS']);
assert.deepStrictEqual(Sets.line('POWER_WITHER'), [['WITHER'], ['POWER_WITHER']]);
assert.deepStrictEqual(Sets.line('WITHER')[1].slice().sort(), ['POWER_WITHER', 'SPEED_WITHER', 'TANK_WITHER', 'WISE_WITHER']);
assert.deepStrictEqual(Sets.line('SUPERIOR_DRAGON'), [['SUPERIOR_DRAGON']]);
assert.ok(Sets.cost('CRIMSON', 'HOT_CRIMSON').some(c => c[0] === 'ESSENCE_CRIMSON' && c[1] > 0));
// bonus text and the planner link
assert.ok(/Superior Blood/.test(Sets.get('SUPERIOR_DRAGON').bonus[0][0]));
assert.ok(!/0\/4|reforged|Requires/.test(JSON.stringify(D.sets.map(s => s.bonus))));
const q = new URLSearchParams(Sets.planURL(Sets.get('CRIMSON')).split('?')[1]);
assert.strictEqual(q.get('items'), four('CRIMSON').map(p => p + ':1').join(','));
assert.strictEqual(q.get('name'), 'Crimson Armor');
console.log('armor sets: ok (' + D.sets.length + ' sets)');
