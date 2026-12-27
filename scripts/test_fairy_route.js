'use strict';
/* Node test for fairysouls/route.js and data/fairy_souls.json: node scripts/test_fairy_route.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
const R = require('../fairysouls/route.js');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'fairy_souls.json'), 'utf8'));

// The data: the wiki's total, every island soul has a number, coordinates everywhere except Dungeon rooms
const onIslands = D.islands.reduce((s, i) => s + i.souls.length, 0);
assert.equal(D.total, onIslands + D.other.reduce((s, o) => s + o.count, 0));
assert(D.total >= 290, 'fewer souls than expected: ' + D.total);
for (const isl of D.islands) {
  const ns = new Set();
  for (const s of isl.souls) {
    assert(s.n && !ns.has(s.n), `${isl.key}: duplicate or missing number ${s.n}`);
    ns.add(s.n);
    if (isl.key !== 'dungeons') assert(Number.isFinite(s.x) && Number.isFinite(s.z), `${isl.key} #${s.n} has no x/z`);
  }
}
assert(D.islands.find(i => i.key === 'hub').souls.length >= 80);

// Small walks: a straight line is walked end to end, from the start we pick
const line = [{ x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }];
assert.deepEqual(R.plan(line, 0).order, [0, 2, 3, 1]);
assert.equal(R.plan(line, 0).length, 30);
assert.deepEqual(R.plan(line, 1).order, [1, 3, 2, 0]);
assert.deepEqual(R.plan([], 0), { order: [], length: 0 });
assert.deepEqual(R.plan([{ x: 1, z: 1 }], 0).order, [0]);
// climbing counts 1.5x
assert.equal(R.dist({ x: 0, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }), 15);

// 2-opt never makes nearest neighbour worse, and every soul is visited exactly once
for (const isl of D.islands.filter(i => i.key !== 'dungeons')) {
  const pts = isl.souls;
  const nn = R.nearest(pts, 0), nnLen = R.length(pts, nn);
  const p = R.plan(pts, 0);
  assert.equal(new Set(p.order).size, pts.length, isl.key);
  assert.equal(p.order[0], 0, isl.key + ' must start where asked');
  assert(p.length <= nnLen + 1e-6, `${isl.key}: 2-opt made it longer`);
}
const hub = D.islands.find(i => i.key === 'hub').souls;
console.log(`ok: ${D.total} souls; Hub walk ${Math.round(R.plan(hub, 0).length)} blocks (nearest neighbour alone ${Math.round(R.length(hub, R.nearest(hub, 0)))})`);
