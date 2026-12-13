// node scripts/test_chest_engine.js : checks chests/engine.js against the wiki's own dungeon chest chances
const E = require('../chests/engine.js');
const wiki = require('../data/codex/wiki.json');
let se = 0, n = 0, worst = 0;
for (const f of Object.keys(E.BASE_QUALITY)) for (const c of E.CHESTS) {
  const s = E.simulateDungeon(wiki, f, c, {}, 6000); if (!s) continue;
  s.table.forEach((e, i) => { if (e.kind === 'roll') { const d = s.appear[i] - e.wikiChance; se += d * d; n++; worst = Math.max(worst, Math.abs(d)); } });
}
const rms = Math.sqrt(se / n);
console.log(`dungeon items: ${n}, RMS gap to wiki ${(rms * 100).toFixed(2)} points, worst ${(worst * 100).toFixed(1)} points`);
if (rms > 0.01 || worst > 0.06) { console.error('FAIL: simulation drifted from the wiki chances'); process.exit(1); }
// Kuudra: each slot's chances add up to 1, every tier has a table
for (const t of E.KUUDRA_TIERS) { const k = E.kuudraTable(wiki, t);
  for (const sl of ['first', 'second']) { const p = k[sl].reduce((a, r) => a + r.p, 0); if (Math.abs(p - 1) > 1e-9) { console.error('FAIL', t, sl, p); process.exit(1); } } }
// quality buffs apply twice (wiki bug): F7 Bedrock 370, S+ and Treasure Artifact
const q = E.quality('F7', 'Bedrock', { splus: true, treasure: 'artifact', bossLuck: 10 });
if (q !== Math.round(Math.round(Math.floor(370 * 1.05) * 1.03 + 10) * 1.03 + 10)) { console.error('FAIL quality', q); process.exit(1); }
console.log('ok');
