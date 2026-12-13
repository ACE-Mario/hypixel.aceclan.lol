'use strict';
/* Bingo helper engine: no DOM, so node can test it (scripts/test_bingo_engine.js).
   card  = Hypixel /v2/resources/skyblock/bingo (public): { id, name, start, end, modifier, goals[25] in card order }
   D     = data/bingo.json (scripts/extract_bingo.py): wiki difficulty levels + SkyHanni tips
   me    = what the player's Bingo profile shows (from buildMe), or null */
(function (root) {
  const plain = s => String(s || '').replace(/[-]/g, '').replace(/Â/g, '').replace(/§./g, '').replace(/\s+/g, ' ').trim();
  const RAR = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
  const NON_COSMETIC = ['FARMING', 'MINING', 'COMBAT', 'FORAGING', 'FISHING', 'ENCHANTING', 'ALCHEMY', 'TAMING', 'CARPENTRY'];

  /** "60,000" -> 60000, "400k" -> 400000, "1.5M" -> 1500000. */
  function parseNum(s) {
    const m = String(s).replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([kKmMbB])?\b/);
    if (!m) return null;
    return Math.round(+m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1));
  }
  const firstNum = lore => parseNum(lore);

  /** The 12 lines on a card. Row/column = 5 points, the bottom-left to top-right diagonal = 10, and the
      top-left to bottom-right diagonal (the five Community Goals) pays 5 once each reaches Tier I. */
  function lines() {
    const out = [];
    for (let r = 0; r < 5; r++) out.push({ id: 'r' + r, name: `Row ${r + 1}`, tiles: [0, 1, 2, 3, 4].map(c => r * 5 + c), bonus: 5 });
    for (let c = 0; c < 5; c++) out.push({ id: 'c' + c, name: `Column ${c + 1}`, tiles: [0, 1, 2, 3, 4].map(r => r * 5 + c), bonus: 5 });
    out.push({ id: 'd2', name: 'Diagonal ↗', tiles: [20, 16, 12, 8, 4], bonus: 10 });
    out.push({ id: 'd1', name: 'Community diagonal ↘', tiles: [0, 6, 12, 18, 24], bonus: 5, community: true });
    return out;
  }
  const LINES = lines();

  /** Community goal tier reached (0 = not even Tier I yet). */
  function tierOf(g) {
    const t = g.tiers || [];
    let n = 0;
    for (const v of t) if ((g.progress || 0) >= v) n++;
    return n;
  }

  /** Hidden difficulty 1-5 from the wiki table. { level, sure } (sure=false: guessed). */
  function difficulty(g, D) {
    const lore = plain(g.lore || (g.fullLore || []).join(' '));
    const pick = levels => {
      const words = Object.entries(levels).filter(([, v]) => v.some(x => typeof x === 'string'));
      if (words.length) {
        for (const [k, v] of words) if (v.some(x => typeof x === 'string' && new RegExp('\\b' + x + '\\b', 'i').test(lore))) return { level: +k, sure: true };
      }
      const n = firstNum(lore);
      if (n === null) return null;
      let best = null;
      for (const [k, v] of Object.entries(levels)) for (const x of v) {
        if (typeof x !== 'number' || !x) continue;
        const d = Math.abs(Math.log(n / x));
        if (!best || d < best.d) best = { level: +k, d };
      }
      return best && { level: best.level, sure: best.d < 0.01 };
    };
    const e = D.goals[g.name];
    if (e && e.level) return { level: e.level, sure: true };
    if (e && e.levels && Object.keys(e.levels).length) { const p = pick(e.levels); if (p) return p; }
    const cm = g.name.match(/^(.+) Collector$/);
    if (cm) {
      const item = Object.keys(D.collectors).find(k => k.toLowerCase() === cm[1].toLowerCase())
        || Object.keys(D.collectors).find(k => k.toLowerCase().startsWith(cm[1].toLowerCase()));
      if (item) {
        const lv = {}; D.collectors[item].forEach((v, i) => { if (v) lv[i + 1] = [v]; });
        const p = pick(lv);
        if (p) return { level: p.level, sure: false };   // the wiki marks collector thresholds as outdated
      }
      return { level: 3, sure: false };
    }
    return { level: 3, sure: false };
  }

  /** SkyHanni tip for a goal, by name. */
  const tipFor = (g, D) => (D.tips || {})[g.name] || null;

  /* ---------- the player's side ---------- */
  const SKILL_XP = [50, 175, 375, 675, 1175, 1925, 2925, 4425, 6425, 9925, 14925, 22425, 32425, 47425, 67425, 97425,
    147425, 222425, 322425, 522425, 822425, 1222425, 1722425, 2322425, 3022425, 3822425, 4722425, 5722425, 6822425,
    8022425, 9322425, 10722425, 12222425, 13822425, 15522425, 17322425, 19222425, 21222425, 23322425, 25522425,
    27822425, 30222425, 32722425, 35322425, 38072425, 40972425, 44072425, 47472425, 51172425, 55172425, 59472425,
    64072425, 68972425, 74172425, 79672425, 85472425, 91572425, 97972425, 104672425, 111672425];

  /**
   * What the Bingo profile shows, from the raw profile API. items = item ids found in the accessory bag and
   * inventories (decoded by the page; [] when the Inventory API is off), accessories = unique ids in the bag.
   * collections = { "Bone": "BONE", ... } from /v2/resources/skyblock/collections.
   */
  function buildMe({ member, profile, items, accessories, collections }) {
    const m = member || {}, pd = m.player_data || {}, p = profile || {};
    const skills = {};
    for (const [k, v] of Object.entries(pd.experience || {})) skills[k.replace(/^SKILL_/, '')] = SKILL_XP.filter(n => v >= n).length;
    const coll = {};
    for (const t of pd.unlocked_coll_tiers || []) {
      const i = t.lastIndexOf('_'), id = t.slice(0, i), n = +t.slice(i + 1);
      if (!(id in coll) || n > coll[id]) coll[id] = n;
    }
    const slayer = {};
    for (const [k, v] of Object.entries(((m.slayer || {}).slayer_bosses) || {})) {
      const claimed = Object.keys(v.claimed_levels || {}).map(x => +((x.match(/^level_(\d+)/) || [])[1] || 0));
      slayer[k] = Math.max(0, ...claimed);
    }
    // Minions count across every member of the profile (a co-op's minions are shared).
    const gens = new Set();
    for (const mem of Object.values(p.members || { me: m })) for (const g of ((mem.player_data || {}).crafted_generators || [])) gens.add(g);
    if (!p.members) for (const g of pd.crafted_generators || []) gens.add(g);
    const kills = Object.entries((m.bestiary || {}).kills || {}).reduce((a, [k, v]) => a + (k === 'last_killed_mob' || typeof v !== 'number' ? 0 : v), 0);
    const mc = m.mining_core || {};
    const powder = kind => mc['powder_' + kind + '_total'] || ((mc['powder_' + kind] || 0) + (mc['powder_spent_' + kind] || 0)) || null;
    return {
      skills, coll, slayer, gens, kills: kills || null,
      collection: m.collection || {},
      collections: collections || {},
      bank: (p.banking || {}).balance,
      fairy: (m.fairy_soul || {}).total_collected,
      pets: ((m.pets_data || {}).pets || []).map(x => ({ type: x.type, tier: x.heldItem === 'PET_ITEM_TIER_BOOST' ? RAR[Math.min(5, RAR.indexOf(x.tier) + 1)] : x.tier })),
      items: new Set(items || []),
      accessories: accessories || null,
      powder: { mithril: powder('mithril'), gemstone: powder('gemstone') },
    };
  }

  /**
   * How far the player is on a personal goal, when the API shows it: { have, need, text? } or null.
   * Bingo lore says what is needed ("Reach 60,000 Bone Collection."), so the target is read from the lore.
   */
  function progress(g, me) {
    if (!me) return null;
    const lore = plain(g.lore || (g.fullLore || []).join(' '));
    const need = firstNum(lore);
    let m;
    if ((m = lore.match(/level (\d+) in (?:the )?(\w+)(?: Skill)?/i))) {
      const s = m[2].toUpperCase();
      return { have: me.skills[s] || 0, need: +m[1], unit: `${m[2]} level` };
    }
    if (/Skill Average/i.test(lore)) {
      const avg = NON_COSMETIC.reduce((a, s) => a + Math.min(me.skills[s] || 0, 50), 0) / NON_COSMETIC.length;
      return { have: Math.round(avg * 10) / 10, need, unit: 'skill average' };
    }
    if ((m = lore.match(/Reach ([\d,.]+\s*[kKmM]?) (.+?) Collection/i))) {
      const want = m[2].toLowerCase();
      const id = Object.entries(me.collections).find(([n]) => n.toLowerCase() === want)?.[1]
        || Object.entries(me.collections).find(([n]) => n.toLowerCase().startsWith(want))?.[1];
      if (!id) return null;
      return { have: me.collection[id] || 0, need: parseNum(m[1]), unit: `${m[2]} collection` };
    }
    if ((m = lore.match(/(\d+) Collections? to at least tier (\d+)/i))) {
      return { have: Object.values(me.coll).filter(t => t >= +m[2]).length, need: +m[1], unit: `collections at tier ${m[2]}+` };
    }
    if ((m = lore.match(/(\d+) unique Collections/i))) return { have: Object.keys(me.coll).length, need: +m[1], unit: 'collections unlocked' };
    if (/unique Minions/i.test(lore)) return { have: me.gens.size, need, unit: 'unique minions' };
    if ((m = lore.match(/Tier (\d+) Minion/i))) {
      const top = Math.max(0, ...[...me.gens].map(x => +(x.match(/_(\d+)$/) || [])[1] || 0));
      return { have: top, need: +m[1], unit: 'best minion tier' };
    }
    if (/Bank/i.test(lore) && me.bank !== undefined) return { have: Math.floor(me.bank || 0), need, unit: 'coins in the bank' };
    if (/Fairy Souls?/i.test(lore) && me.fairy !== undefined) return { have: me.fairy || 0, need, unit: 'Fairy Souls' };
    if ((m = lore.match(/Level (\d+) for any Slayer/i))) return { have: Math.max(0, ...Object.values(me.slayer)), need: +m[1], unit: 'best Slayer level' };
    if (/unique Pets/i.test(lore)) return { have: new Set(me.pets.map(p => p.type)).size, need, unit: 'unique pets' };
    if ((m = lore.match(/(Common|Uncommon|Rare|Epic|Legendary) or higher tiered (.+?) Pet/i))) {
      const type = m[2].toUpperCase().replace(/ /g, '_'), min = RAR.indexOf(m[1].toUpperCase());
      const has = me.pets.some(p => p.type === type && RAR.indexOf(p.tier) >= min);
      return { have: has ? 1 : 0, need: 1, unit: `${m[1]}+ ${m[2]} Pet`, text: has ? 'You have one. Equip it to tick this off.' : null };
    }
    if (/unique Accessories/i.test(lore) && me.accessories) return { have: me.accessories.length, need, unit: 'unique accessories' };
    if ((m = lore.match(/Obtain an? (.+? Talisman)/i)) && me.items.size) {
      const id = m[1].toUpperCase().replace(/[^A-Z ]/g, '').replace(/ /g, '_');
      return { have: me.items.has(id) ? 1 : 0, need: 1, unit: m[1] };
    }
    if ((m = lore.match(/Kill ([\d,.]+\s*[kK]?) Mobs/i)) && me.kills) return { have: me.kills, need: parseNum(m[1]), unit: 'mobs killed (Bestiary)' };
    if (/Mithril Powder/i.test(lore) && me.powder.mithril !== null) return { have: me.powder.mithril, need, unit: 'Mithril Powder' };
    if (/Gemstone Powder/i.test(lore) && me.powder.gemstone !== null) return { have: me.powder.gemstone, need, unit: 'Gemstone Powder' };
    return null;
  }

  /**
   * Everything the page shows about one card.
   * done = Set of personal goal ids completed (API + ticked by hand). Returns { tiles, lines, plan, quickest, points }.
   */
  function analyse(card, D, me, done) {
    const mult = /EXTREME/i.test(card.modifier || '') ? 2 : 1;
    const tiles = (card.goals || []).slice(0, 25).map((g, i) => {
      const community = Array.isArray(g.tiers) && g.tiers.length > 0;
      const t = { i, row: Math.floor(i / 5), col: i % 5, g, id: g.id, name: g.name, lore: plain(g.lore || (g.fullLore || []).join(' ')), community };
      if (community) {
        t.tier = tierOf(g); t.tiers = g.tiers; t.progressN = g.progress || 0;
        t.next = g.tiers[Math.min(t.tier, g.tiers.length - 1)];
        t.done = t.tier >= 1;                       // counts toward lines once it reaches Tier I
      } else {
        const d = difficulty(g, D);
        t.level = d.level; t.sure = d.sure;
        t.done = done.has(g.id);
        t.prog = t.done ? null : progress(g, me);
        const frac = t.prog && t.prog.need ? Math.min(1, t.prog.have / t.prog.need) : 0;
        t.frac = frac;
        if (t.prog && frac >= 1) t.ready = true;    // the API says it's met: tick it off in game
        t.effort = t.done ? 0 : Math.max(0.15, t.level * (1 - Math.min(0.9, frac)));
      }
      t.tip = tipFor(g, D);
      return t;
    });
    const lineState = LINES.map(L => {
      const ts = L.tiles.map(i => tiles[i]).filter(Boolean);
      const left = ts.filter(t => !t.done);
      return { ...L, bonus: L.bonus * mult, done: ts.length === 5 && !left.length, left: left.length,
        effort: left.reduce((a, t) => a + (t.community ? 0 : t.effort), 0),
        waitingOnCommunity: left.some(t => t.community) };
    });

    // Greedy plan: next is the goal with the most points per effort, counting the line bonuses it finishes now
    // and a share of the ones it moves closer. Community Goals are assumed to reach Tier I (they nearly always do).
    const sim = new Set(tiles.filter(t => t.done || t.community).map(t => t.i));
    const todo = tiles.filter(t => !t.community && !t.done);
    const plan = [];
    let total = 0;
    while (todo.length) {
      let best = null;
      for (const t of todo) {
        let gain = mult, finishes = [];
        for (const L of lineState) {
          if (L.community || !L.tiles.includes(t.i)) continue;
          const n = L.tiles.filter(i => !sim.has(i)).length;
          if (n === 1) { gain += L.bonus; finishes.push(L); } else gain += L.bonus / (n * 2);
        }
        const score = gain / t.effort;
        if (!best || score > best.score) best = { t, score, finishes };
      }
      sim.add(best.t.i);
      todo.splice(todo.indexOf(best.t), 1);
      const pts = mult + best.finishes.reduce((a, L) => a + L.bonus, 0);
      total += pts;
      plan.push({ tile: best.t, finishes: best.finishes, points: pts, total });
    }
    const open = lineState.filter(L => !L.done && !L.community);
    const quickest = open.sort((a, b) => a.effort - b.effort)[0] || null;
    const earnedLines = lineState.filter(L => L.done).reduce((a, L) => a + L.bonus, 0);
    const personalDone = tiles.filter(t => !t.community && t.done).length;
    return {
      tiles, lines: lineState, plan, quickest, mult,
      points: { personal: personalDone * mult, lines: earnedLines, left: total + (lineState.find(L => L.community && !L.done) ? 5 * mult : 0),
        max: 20 * mult + LINES.reduce((a, L) => a + L.bonus * mult, 0) },
      personalDone,
    };
  }

  const api = { plain, parseNum, LINES, tierOf, difficulty, progress, buildMe, analyse, NON_COSMETIC };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BingoEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
