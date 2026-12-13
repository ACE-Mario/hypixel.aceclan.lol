'use strict';
/* Minion maths shared by the Minion Planner (and testable in Node).
   Game numbers are from the SkyBlock wiki (hypixelskyblock.minecraft.wiki): Minion Fuel, Minion Upgrades,
   Automated Shipping, Minions and Module:Minion (profit formula). Drops come from data/minion_calc.json. */
(function (root) {
  // Fuels: speed in %, mult = drop multiplier, h = hours one lasts (Infinity = never runs out).
  const FUELS = [
    { id: '', name: 'None', speed: 0, h: Infinity },
    { id: 'COAL', name: 'Coal', speed: 5, h: 0.5 },
    { id: 'COAL_BLOCK', name: 'Block of Coal', speed: 5, h: 5 },
    { id: 'ENCHANTED_BREAD', name: 'Enchanted Bread', speed: 5, h: 12 },
    { id: 'ENCHANTED_COAL', name: 'Enchanted Coal', speed: 10, h: 24 },
    { id: 'ENCHANTED_CHARCOAL', name: 'Enchanted Charcoal', speed: 20, h: 36 },
    { id: 'SOLAR_PANEL', name: 'Solar Panel', speed: 25, h: Infinity, note: 'Only works in the day while your island is loaded.' },
    { id: 'ENCHANTED_LAVA_BUCKET', name: 'Enchanted Lava Bucket', speed: 25, h: Infinity },
    { id: 'MAGMA_BUCKET', name: 'Magma Bucket', speed: 30, h: Infinity },
    { id: 'PLASMA_BUCKET', name: 'Plasma Bucket', speed: 35, h: Infinity },
    { id: 'EVERBURNING_FLAME', name: 'Everburning Flame', speed: 35, combatSpeed: 40, h: Infinity },
    { id: 'HAMSTER_WHEEL', name: 'Hamster Wheel', speed: 50, h: 24 },
    { id: 'FOUL_FLESH', name: 'Foul Flesh', speed: 90, h: 5 },
    { id: 'CHEESE_FUEL', name: 'Tasty Cheese', speed: 0, mult: 2, h: 1 },
    { id: 'CATALYST', name: 'Catalyst', speed: 0, mult: 3, h: 3 },
    { id: 'HYPER_CATALYST', name: 'Hyper Catalyst', speed: 0, mult: 4, h: 6 },
    { id: 'THORNY_VINES', name: 'Thorny Vines', speed: 20, h: Infinity, only: ['FLOWER'] },
    { id: 'DAYSWITCH', name: 'Dayswitch', speed: 20, h: Infinity, only: ['SUNFLOWER'] },
    { id: 'NIGHTSWITCH', name: 'Nightswitch', speed: 20, h: Infinity, only: ['SUNFLOWER'] },
  ];
  const FARMING = ['WHEAT', 'MELON', 'PUMPKIN', 'CARROT', 'POTATO', 'MUSHROOM', 'CACTUS', 'COCOA', 'SUGAR_CANE', 'NETHER_WARTS',
    'SUNFLOWER', 'COW', 'PIG', 'CHICKEN', 'SHEEP', 'RABBIT'];
  const MOB = ['ZOMBIE', 'REVENANT', 'VOIDLING', 'INFERNO', 'VAMPIRE', 'SKELETON', 'CREEPER', 'SPIDER', 'TARANTULA', 'CAVESPIDER',
    'BLAZE', 'MAGMA_CUBE', 'ENDERMAN', 'GHAST', 'SLIME', 'COW', 'PIG', 'CHICKEN', 'SHEEP', 'RABBIT'];
  const COMBAT_MOB = ['BLAZE', 'CAVESPIDER', 'CREEPER', 'ENDERMAN', 'GHAST', 'MAGMA_CUBE', 'SKELETON', 'SLIME', 'SPIDER', 'ZOMBIE',
    'INFERNO', 'REVENANT', 'TARANTULA', 'VOIDLING'];
  // Floating crystals (Farm, Woodcutting, Mithril): +10% to these minions.
  const CRYSTAL = ['OAK', 'SPRUCE', 'BIRCH', 'DARK_OAK', 'ACACIA', 'JUNGLE', 'WHEAT', 'CARROT', 'POTATO', 'PUMPKIN', 'MELON', 'MUSHROOM',
    'COCOA', 'CACTUS', 'SUGAR_CANE', 'NETHER_WARTS', 'COAL', 'IRON', 'GOLD', 'DIAMOND', 'LAPIS', 'EMERALD', 'REDSTONE', 'QUARTZ', 'MITHRIL'];

  // Upgrades (2 slots). only = minions it works in; one = only one per island counts.
  const UPGRADES = [
    { id: '', name: 'None' },
    { id: 'SUPER_COMPACTOR_3000', name: 'Super Compactor 3000', sc: true },
    { id: 'DWARVEN_COMPACTOR', name: 'Dwarven Super Compactor', sc: true, smelt: true },
    { id: 'COMPACTOR', name: 'Compactor', compactor: true },
    { id: 'AUTO_SMELTER', name: 'Auto Smelter', smelt: true },
    { id: 'DIAMOND_SPREADING', name: 'Diamond Spreading', spread: ['DIAMOND', 0.1] },
    { id: 'POTATO_SPREADING', name: 'Potato Spreading', spread: ['POTATO_ITEM', 0.05], one: true },
    { id: 'MINION_EXPANDER', name: 'Minion Expander', speed: 5 },
    { id: 'FLYCATCHER_UPGRADE', name: 'Flycatcher', speed: 20 },
    { id: 'ENCHANTED_EGG', name: 'Enchanted Egg', only: ['CHICKEN'] },
    { id: 'FLINT_SHOVEL', name: 'Flint Shovel', only: ['GRAVEL'] },
    { id: 'HUNTER_KNIFE', name: 'Hunter Knife', only: ['POTATO'] },
    { id: 'ENCHANTED_SHEARS', name: 'Enchanted Shears', only: ['SHEEP'] },
    { id: 'CORRUPT_SOIL', name: 'Corrupt Soil', only: MOB },
    { id: 'BERBERIS_FUEL_INJECTOR', name: 'Berberis Fuel Injector', speed: 15, only: FARMING, every: ['LUSH_BERBERIS', 300, 300] },
    { id: 'LESSER_SOULFLOW_ENGINE', name: 'Lesser Soulflow Engine', half: true, every: ['RAW_SOULFLOW', 180, 185] },
    { id: 'SOULFLOW_ENGINE', name: 'Soulflow Engine', half: true, every: ['RAW_SOULFLOW', 90, 105], voidling: true },
  ];
  const STORAGES = [
    { id: '', name: 'None', slots: 0 },
    { id: 'SMALL_ENCHANTED_CHEST', name: 'Small Storage', slots: 3 },
    { id: 'MEDIUM_ENCHANTED_CHEST', name: 'Medium Storage', slots: 9 },
    { id: 'LARGE_ENCHANTED_CHEST', name: 'Large Storage', slots: 15 },
    { id: 'XLARGE_ENCHANTED_CHEST', name: 'X-Large Storage', slots: 21 },
    { id: 'XXLARGE_ENCHANTED_CHEST', name: 'XX-Large Storage', slots: 27 },
  ];
  // Automated shipping slot: sells everything for this share of the NPC price, so the minion never fills.
  const SHIPPING = [
    { id: '', name: 'None', pct: 0 },
    { id: 'BUDGET_HOPPER', name: 'Golden Hopper (50%)', pct: 0.5 },
    { id: 'ENCHANTED_HOPPER', name: 'Enchanted Golden Hopper (70%)', pct: 0.7 },
  ];
  const BAZAAR_TAX = 0.0125;
  // Compacting for items an upgrade adds (spreading, Corrupt Soil), which a minion's own list doesn't have.
  const EXTRA_SC = [['DIAMOND', 'ENCHANTED_DIAMOND', 160], ['ENCHANTED_DIAMOND', 'ENCHANTED_DIAMOND_BLOCK', 160],
    ['SULPHUR_ORE', 'ENCHANTED_SULPHUR', 160], ['ENCHANTED_SULPHUR', 'ENCHANTED_SULPHUR_CUBE', 160],
    ['POTATO_ITEM', 'ENCHANTED_POTATO', 160], ['ENCHANTED_POTATO', 'ENCHANTED_BAKED_POTATO', 160]];

  const byId = list => Object.fromEntries(list.map(x => [x.id, x]));
  const FUEL = byId(FUELS), UPG = byId(UPGRADES), STORE = byId(STORAGES), SHIP = byId(SHIPPING);
  const usable = (u, mid) => !u.only || u.only.includes(mid);

  /** Everything one minion of this setup does in a day.
   *  m = data/minion_calc.json minion, row = { id, tier, fuel, upg:[a,b], storage, shipping, infusion, freewill }
   *  isl = { beacon 0-5, scorched, postcard, crystal, other %, afk, infernos,
   *          prospection (Cole: Mining minions +25% speed), turbo (Derpy: TURBO MINIONS!!! x2 drops) } */
  function simulate(mid, m, row, isl = {}) {
    const tier = Math.min(row.tier || 1, m.tba.length);
    const fuel = FUEL[row.fuel || ''] || FUEL[''];
    const fuelOk = !fuel.only || fuel.only.includes(mid);
    const ups = (row.upg || []).map(k => UPG[k] || UPG['']).filter(u => u.id && usable(u, mid));
    const has = k => ups.some(u => u.id === k);
    const notes = [];
    if ((row.upg || []).some(k => k && UPG[k] && !usable(UPG[k], mid))) notes.push('An upgrade here does nothing in this minion.');
    if (fuel.only && !fuelOk) notes.push(`${fuel.name} only works in a ${fuel.only.map(x => x.toLowerCase().replace(/_/g, ' ')).join('/')} minion.`);

    // Speed (all bonuses add together).
    let speed = 0;
    if (fuelOk) speed += (COMBAT_MOB.includes(mid) && fuel.combatSpeed) || fuel.speed;
    for (const u of ups) speed += u.speed || 0;
    if (row.infusion) speed += 10;
    if (row.freewill) speed += 10;
    if (isl.beacon) speed += 2 * Math.min(5, isl.beacon) + (isl.scorched ? 1 : 0);
    if (isl.postcard) speed += 5;
    if (isl.crystal && CRYSTAL.includes(mid)) speed += 10;
    if (mid === 'INFERNO') speed += Math.min(180, 18 * Math.max(1, isl.infernos || 1));
    // Mayor perks (wiki: Minions, Mayors tab): Cole's Prospection adds speed like any other boost.
    if (isl.prospection && m.type === 'Mining') speed += 25;
    speed += +isl.other || 0;
    speed += +row.other || 0;

    const tba = m.tba[tier - 1] / (1 + speed / 100);
    // Every harvest takes 2 actions (place/spawn + harvest), except Fishing, and Melon/Pumpkin while you're on the island.
    const aph = mid === 'FISHING' || (isl.afk && (mid === 'MELON' || mid === 'PUMPKIN')) ? 1 : 2;
    const harvests = 86400 / (tba * aph);
    let mult = (fuelOk && fuel.mult) || 1;
    if (ups.some(u => u.half)) mult *= 0.5;
    if (isl.turbo) mult *= 2;            // Derpy's TURBO MINIONS!!!: a 2x drop multiplier on every minion

    // Base drops per harvest.
    let base = m.items.filter(i => !i.if).map(i => ({ ...i }));
    if (has('FLINT_SHOVEL')) {
      const f = m.items.find(i => i.if === 'Flint Shovel');
      if (f) base = base.filter(i => i.id !== f.replaces).concat({ ...f });
    }
    if (has('ENCHANTED_EGG')) {
      const e = m.items.find(i => i.if === 'Enchanted Egg');
      if (e) base.push({ ...e, avg: e.avg * (isl.afk ? 2 : 1) });
    }
    if (has('ENCHANTED_SHEARS')) base = base.map(i => i.id === 'WOOL' ? { ...i, avg: 2 } : i);
    if (fuelOk && fuel.id === 'THORNY_VINES' && m.thorny) base = m.thorny.map(i => ({ ...i, xp: (m.items[0] || {}).xp }));
    if (fuelOk && fuel.id === 'DAYSWITCH') base = base.filter(i => i.id !== 'MOONFLOWER').map(i => ({ ...i, avg: 2 }));
    if (fuelOk && fuel.id === 'NIGHTSWITCH') base = base.filter(i => i.id !== 'DOUBLE_PLANT').map(i => ({ ...i, avg: 2 }));

    const made = new Map();               // item -> per day, before smelting/compacting
    const add = (id, n) => { if (id && n > 0) made.set(id, (made.get(id) || 0) + n); };
    const xp = {};
    let itemCount = 0;
    for (const i of base) {
      const n = i.avg * harvests * mult;
      add(i.id, n); itemCount += n;
      if (i.xp && i.xp[1]) xp[i.xp[1]] = (xp[i.xp[1]] || 0) + i.xp[0] * n;
    }
    for (const u of ups) if (u.spread) add(u.spread[0], itemCount * u.spread[1]);
    if (has('CORRUPT_SOIL')) { add('SULPHUR_ORE', harvests); add('CORRUPTED_FRAGMENT', harvests); }
    const every = new Map();   // two of the same kind of engine don't add up: the faster one counts
    for (const u of ups) if (u.every) {
      // Made on the first harvest after the cooldown, so never more often than the minion harvests.
      let n = Math.min(harvests, 86400 / u.every[isl.afk ? 1 : 2]);
      if (u.voidling && mid === 'VOIDLING') n *= 1 + 0.03 * tier;
      every.set(u.every[0], Math.max(every.get(u.every[0]) || 0, n));
    }
    for (const [id, n] of every) add(id, n);

    // Smelt, then compact.
    let out = new Map(made);
    const convert = (rules, chain) => {
      let changed = true, guard = 0;
      while (changed && guard++ < 6) {
        changed = false;
        for (const [from, to, need] of rules) {
          const n = out.get(from);
          if (!n) continue;
          out.delete(from);
          out.set(to, (out.get(to) || 0) + n / need);
          changed = chain;
        }
      }
    };
    if (ups.some(u => u.smelt)) convert(m.smelt || [], false);
    if (has('HUNTER_KNIFE') && m.knife) convert(m.knife, false);
    if (ups.some(u => u.sc)) {
      const own = new Set((m.sc || []).map(r => r[0]));
      convert((m.sc || []).concat(EXTRA_SC.filter(r => !own.has(r[0]))), true);
    }
    else if (has('COMPACTOR')) convert(m.compactor || [], false);

    // Storage: each slot holds 64 of one item.
    const slots = (m.storage[tier - 1] || 0) / 64 + (STORE[row.storage || ''] || STORE['']).slots;
    const stacksPerDay = [...out.values()].reduce((s, n) => s + n / 64, 0);
    const ship = SHIP[row.shipping || ''] || SHIP[''];
    // Compacting keeps a part stack of each raw item waiting, which uses a slot.
    // About half a slot each on average, as the part stack fills and empties.
    const waiting = 0.5 * [...made.keys()].filter(id => !out.has(id)).length;
    const fillDays = ship.pct ? Infinity : stacksPerDay ? Math.max(0, slots - waiting) / stacksPerDay : Infinity;

    return { tier, speed, tba, aph, harvests, mult, made, out, xp, slots, fillDays, fuel: fuelOk ? fuel : FUEL[''], ship, notes };
  }

  /** Coins a day. prices = { npc:{id:coins}, bzSell:{id} (insta-sell), bzOffer:{id} (sell offer), bzBuy:{id} (insta-buy) }
   *  how = 'best' | 'npc' | 'offer' | 'insta'. Ironman = 'npc'. */
  function value(sim, prices, how) {
    const rows = [];
    let total = 0;
    for (const [id, n] of sim.out) {
      const npc = (prices.npc || {})[id] || 0;
      const bz = how === 'offer' ? (prices.bzOffer || {})[id] : how === 'insta' || how === 'best' ? (prices.bzSell || {})[id] : 0;
      let each, where;
      if (sim.ship.pct) { each = npc * sim.ship.pct; where = 'hopper'; }
      else if (how === 'npc' || !bz) { each = npc; where = 'npc'; }
      else if (how === 'best') {
        const offer = ((prices.bzOffer || {})[id] || bz) * (1 - BAZAAR_TAX);
        each = Math.max(npc, offer); where = each === npc ? 'npc' : 'bazaar';
      } else { each = bz * (1 - BAZAAR_TAX); where = 'bazaar'; }
      rows.push({ id, n, each, where, coins: n * each });
      total += n * each;
    }
    // Fuel that runs out costs money every day.
    let fuelCost = 0;
    if (sim.fuel.id && isFinite(sim.fuel.h)) {
      const p = how === 'npc' ? (prices.npc || {})[sim.fuel.id] : (prices.bzBuy || {})[sim.fuel.id];
      fuelCost = (24 / sim.fuel.h) * (p || 0);
    }
    rows.sort((a, b) => b.coins - a.coins);
    return { rows, gross: total, fuelCost, net: total - fuelCost };
  }

  /** Best two upgrades for this minion by coins/day, or by score(sim, val) (keeps fuel, storage etc.). */
  function bestUpgrades(mid, m, row, isl, prices, how, score) {
    score = score || ((sim, val) => val.net);
    const pool = UPGRADES.filter(u => u.id && usable(u, mid) && !u.one);
    let best = null;
    for (let a = 0; a < pool.length; a++) for (let b = a; b < pool.length; b++) {
      if (a === b && !pool[a].speed) continue;          // only speed upgrades stack with themselves
      if (pool[a].half && pool[b].half) continue;       // one soulflow engine is enough
      const upg = [pool[a].id, pool[b].id];
      const r = { ...row, upg };
      const sim = simulate(mid, m, r, isl);
      const v = score(sim, value(sim, prices, how));
      if (!best || v > best.v + 1e-9) best = { upg, v };
    }
    return best;
  }

  const api = { FUELS, UPGRADES, STORAGES, SHIPPING, FUEL, UPG, STORE, SHIP, FARMING, MOB, COMBAT_MOB, CRYSTAL, BAZAAR_TAX, usable, simulate, value, bestUpgrades };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MinionCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
