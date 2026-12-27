'use strict';
/*
 * Tests for storage/engine.js (the Storage page's grouping, totals and search).
 * Run: node scripts/test_storage_engine.js
 *
 * It also runs the real NBT decoder from shared/sb.js on a gzip blob built here, so a change to U.nbtItems that
 * breaks slot numbers (which the Storage grid depends on) fails this test.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const E = require('../storage/engine.js');

let failed = 0;
const test = async (name, f) => {
  try { await f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
};

/* ---------- a tiny NBT writer, just enough for an inventory blob ---------- */
// NBT is: tag type byte, name (u16 length + utf8), payload. Lists are element type + i32 count + payloads.
const T = { end: 0, byte: 1, int: 3, string: 8, list: 9, compound: 10 };
function str(s) { const b = Buffer.from(s, 'utf8'); const h = Buffer.alloc(2); h.writeUInt16BE(b.length); return Buffer.concat([h, b]); }
function payload(type, v) {
  if (type === T.byte) return Buffer.from([v & 255]);
  if (type === T.int) { const b = Buffer.alloc(4); b.writeInt32BE(v); return b; }
  if (type === T.string) return str(v);
  if (type === T.list) { const h = Buffer.alloc(5); h.writeInt8(v.type); h.writeInt32BE(v.items.length, 1); return Buffer.concat([h, ...v.items.map(x => payload(v.type, x))]); }
  if (type === T.compound) return Buffer.concat([...Object.entries(v).map(([k, [t, x]]) => Buffer.concat([Buffer.from([t]), str(k), payload(t, x)])), Buffer.from([0])]);
  throw new Error('type ' + type);
}
/** An inventory blob like the API's: { i: [item or empty compound per slot] }, gzipped and base64'd. */
function blob(slots) {
  const items = slots.map(s => !s ? {} : {
    Count: [T.byte, s.count || 1],
    tag: [T.compound, {
      ExtraAttributes: [T.compound, Object.assign({ id: [T.string, s.id] }, s.petInfo ? { petInfo: [T.string, JSON.stringify(s.petInfo)] } : {})],
      display: [T.compound, { Name: [T.string, s.name || s.id], Lore: [T.list, { type: T.string, items: s.lore || [] }] }],
    }],
  });
  const root = Buffer.concat([Buffer.from([T.compound]), str(''), payload(T.compound, { i: [T.list, { type: T.compound, items }] })]);
  return zlib.gzipSync(root).toString('base64');
}

/* ---------- load U.nbtItems from shared/sb.js without a browser ---------- */
// sb.js reads localStorage/location/document at load time, so give it harmless stand-ins.
function loadSB() {
  const ctx = {
    localStorage: { getItem: () => '1', setItem() {}, removeItem() {} },   // "1" = skipped login, so it doesn't redirect
    sessionStorage: { getItem: () => null, setItem() {} },
    document: { documentElement: { hasAttribute: () => true }, readyState: 'complete', querySelector: () => null },
    location: { replace() {}, pathname: '/' },
  };
  const src = fs.readFileSync(path.join(__dirname, '../shared/sb.js'), 'utf8');
  const f = new Function(...Object.keys(ctx), src + '\nreturn U;');
  return f(...Object.values(ctx));
}

(async () => {
  const U = loadSB();

  await test('NBT decoder keeps each item\'s slot and the container size', async () => {
    const items = await U.nbtItems(blob([{ id: 'HYPERION', name: '§6Hyperion' }, null, null, { id: 'ENCHANTED_DIAMOND', count: 64 }]));
    assert.strictEqual(items.slots, 4);
    assert.deepStrictEqual(items.map(i => [i.id, i.slot, i.count]), [['HYPERION', 0, 1], ['ENCHANTED_DIAMOND', 3, 64]]);
  });

  await test('pet items become their pet id (type;rarity number)', async () => {
    const items = await U.nbtItems(blob([{ id: 'PET', petInfo: { type: 'ENDER_DRAGON', tier: 'LEGENDARY' } }]));
    assert.strictEqual(E.itemId(items[0]), 'ENDER_DRAGON;4');
    assert.strictEqual(E.petId('BLAZE', 'epic'), 'BLAZE;3');
  });

  await test('hotbar moves under the inventory, armour shows helmet first', () => {
    const [inv, armour] = E.containers([
      { key: 'inv_contents', slots: 36, items: [{ id: 'SWORD', slot: 0, count: 1 }, { id: 'DIRT', slot: 9, count: 1 }] },
      { key: 'inv_armor', slots: 4, items: [{ id: 'BOOTS', slot: 0, count: 1 }, { id: 'HELMET', slot: 3, count: 1 }] },
    ]);
    assert.strictEqual(inv.items.find(i => i.id === 'SWORD').slot, 27);   // first hotbar slot = row 4
    assert.strictEqual(inv.items.find(i => i.id === 'DIRT').slot, 0);     // first main slot = top left
    assert.strictEqual(armour.items.find(i => i.id === 'HELMET').slot, 0);
    assert.strictEqual(armour.items.find(i => i.id === 'BOOTS').slot, 3);
  });

  await test('Ender Chest splits into 45-slot pages, empty pages and backpacks are kept', () => {
    const boxes = E.containers([
      { key: 'backpack', index: 1, slots: 27, items: [] },
      { key: 'ender_chest_contents', slots: 90, items: [{ id: 'A', slot: 3, count: 1 }, { id: 'B', slot: 50, count: 2 }] },
      { key: 'personal_vault_contents', slots: 9, items: [] },   // empty vault: left out
    ]);
    assert.deepStrictEqual(boxes.map(b => b.name), ['Ender Chest page 1', 'Ender Chest page 2', 'Backpack 2']);
    assert.strictEqual(boxes[1].items[0].slot, 5);   // slot 50 = page 2, slot 5
  });

  await test('totals add up every place and list the biggest first', () => {
    const boxes = E.containers([
      { key: 'inv_contents', slots: 36, items: [{ id: 'COAL', slot: 9, count: 10 }] },
      { key: 'sacks', slots: 1, items: [{ id: 'COAL', slot: 0, count: 500 }] },
    ]);
    const [coal] = E.totals(boxes);
    assert.strictEqual(coal.total, 510);
    assert.deepStrictEqual(coal.where.map(w => w.name), ['Sacks', 'Inventory']);
  });

  await test('search: words in name or lore, in: for the place', () => {
    const it = { id: 'WITHER_GOGGLES', name: '§5Wither Goggles', lore: ['§7Ability damage +10%'] };
    assert.ok(E.matches('wither', it, 'Wardrobe'));
    assert.ok(E.matches('ability damage', it, 'Wardrobe'));
    assert.ok(E.matches('goggles in:ward', it, 'Wardrobe'));
    assert.ok(!E.matches('goggles in:ender', it, 'Wardrobe'));
    assert.ok(E.matches('wither_goggles', it, 'x'));
  });

  await test('pets: active first, then rarity, with a coloured name', () => {
    const pets = E.petsAsItems([{ type: 'BEE', tier: 'RARE', exp: 5 }, { type: 'BLAZE', tier: 'EPIC', exp: 1 }, { type: 'GOLEM', tier: 'COMMON', active: true }], { 'BLAZE;3': 'Blaze' });
    assert.deepStrictEqual(pets.map(p => p.id), ['GOLEM;0', 'BLAZE;3', 'BEE;2']);
    assert.strictEqual(pets[1].name, '§5Blaze');
  });

  await test('U.coins: the shared short coin format', () => {
    assert.deepStrictEqual([2.74, 950.4, 15300, 1250000, 3e9, -20000, NaN].map(n => U.coins(n)),
      ['2.7', '950', '15.3k', '1.25M', '3B', '-20k', '?']);
    assert.strictEqual(U.coins(undefined, ''), '');
  });

  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
