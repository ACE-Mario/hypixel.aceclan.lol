'use strict';
/* Shared by the Craft Planner (ironman/) and the Forge Planner (forge/), and by the Codex for the mode switch:
   - Craft.prices():   Bazaar, lowest BIN and NPC sell prices (coin players)
   - Craft.unlocks():  checks recipe requirements ("Mithril VII", "HotM 5", "Zombie Slayer 7") against your profile
   - Craft.forgeSetup(): forge slots, Quick Forge and Cole's Molten Forge from your profile and the current mayor
   - Craft.schedule(): fits forge jobs into your slots, waiting for the parts each job needs
   - Craft.mode:       "ironman" or "coins", one setting for both planners (and the Codex); the mod's twin is IronmanMode
   - Craft.profileCounts(): every item the profile holds
   Prices: Bazaar + NPC sell prices from the Hypixel API through Jerry's key relay (U.hypixel), lowest BINs from
   lb.tricked.pro. Pages load this file as craft.js?v=<date>: bump the date on all three pages when it changes. */
window.Craft = (() => {
  const MODE_KEY = 'ace-hypixel.craftmode';
  const COIN = 'SKYBLOCK_COIN';

  /* ---------- Ironman / coins ---------- */
  const listeners = [];
  const mode = {
    // The picked mode, else from the login (an Ironman profile = Ironman), else Ironman.
    get() {
      const v = U.readLS(MODE_KEY, null);
      if (v === 'ironman' || v === 'coins') return v;
      const l = U.login();
      return l && l.mode && l.mode !== 'ironman' ? 'coins' : 'ironman';   // unknown: Ironman (the clan plays it)
    },
    set(v) { U.writeLS(MODE_KEY, v); listeners.forEach(f => f(v)); },
    on(f) { listeners.push(f); },
    /** Two buttons: "♲ Ironman" and "Coins". */
    switcher(host, onChange) {
      if (!host) return;
      const draw = () => {
        const m = mode.get();
        host.innerHTML = `<span class="seg mode-seg" role="group" aria-label="How you get items">
          <button type="button" class="btn small ${m === 'ironman' ? '' : 'ghost'}" data-mode="ironman" title="Make everything yourself: no Bazaar, no Auction House">♲ Ironman</button>
          <button type="button" class="btn small ${m === 'coins' ? '' : 'ghost'}" data-mode="coins" title="Show Bazaar and Auction prices, and when buying beats making">Coins</button></span>`;
      };
      host.addEventListener('click', e => {
        const b = e.target.closest('[data-mode]'); if (!b) return;
        mode.set(b.dataset.mode); draw(); if (onChange) onChange(b.dataset.mode);
      });
      draw();
    },
  };

  /* ---------- prices ---------- */
  let pricesP = null;   // one load per page visit, shared by every caller
  const P = { bazaar: null, lbin: null, npc: null, at: 0 };
  // The Bazaar's id: enchanted books (NAME;LEVEL) are sold as ENCHANTMENT_NAME_LEVEL.
  function bzId(id) {
    if (P.bazaar && P.bazaar[id]) return id;
    if (/;\d+$/.test(id)) { const [n, l] = id.split(';'); return 'ENCHANTMENT_' + n + '_' + l; }
    return id;
  }
  /** What it costs to get one: Bazaar instant buy, else the lowest BIN. {v, src: 'bz'|'ah'} or null. */
  function buy(id) {
    if (id === COIN) return { v: 1, src: 'coins' };
    const b = P.bazaar && P.bazaar[bzId(id)];
    if (b && b.quick_status && b.quick_status.buyPrice > 0) return { v: b.quick_status.buyPrice, src: 'bz' };
    if (P.lbin && P.lbin[id] > 0) return { v: P.lbin[id], src: 'ah' };
    return null;
  }
  /** What one sells for: Bazaar instant sell, else the lowest BIN less the Auction House's 1% + 1% (BIN fee + claim tax).
      (Hypixel's quick_status names prices from the other side: sellPrice is what an instant sell gets you.) */
  function sell(id) {
    const b = P.bazaar && P.bazaar[bzId(id)];
    if (b && b.quick_status && b.quick_status.sellPrice > 0) return { v: b.quick_status.sellPrice * 0.98875, src: 'bz' };   // 1.125% Bazaar tax
    if (P.lbin && P.lbin[id] > 0) return { v: P.lbin[id] * 0.98, src: 'ah' };
    return null;
  }
  /** NPC sell price: the only coins an Ironman gets for an item. */
  const npc = id => (P.npc && P.npc[id]) || 0;
  // Load all three price lists (a failed one stays empty rather than failing the rest). Resolves with Craft itself.
  function prices() {
    if (pricesP) return pricesP;
    const a = U.hypixel('/v2/skyblock/bazaar').then(j => { P.bazaar = j.products || {}; }).catch(() => { P.bazaar = P.bazaar || {}; });
    const b = fetch('https://lb.tricked.pro/lowestbins').then(r => r.json()).then(j => { P.lbin = j; }).catch(() => { P.lbin = P.lbin || {}; });
    const c = U.hypixel('/v2/resources/skyblock/items').then(j => {
      P.npc = {};
      for (const i of j.items || []) if (i.npc_sell_price > 0) P.npc[i.id] = i.npc_sell_price;
    }).catch(() => { P.npc = P.npc || {}; });
    pricesP = Promise.all([a, b, c]).then(() => { P.at = Date.now(); return api; });
    return pricesP;
  }
  const loaded = () => !!(P.bazaar && P.lbin);   // the buy prices are in (NPC prices may still be loading)
  const src = s => s === 'bz' ? 'Bazaar' : s === 'ah' ? 'Auction' : '';

  /* ---------- requirements ---------- */
  const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  // "XIV" -> 14: a smaller numeral before a bigger one is taken away.
  const fromRoman = s => { let n = 0; for (let i = 0; i < s.length; i++) { const v = ROMAN[s[i]], w = ROMAN[s[i + 1]] || 0; n += v < w ? -v : v; } return n; };
  // Slayer keys in the API -> the names recipes use for them ("Zombie Slayer 7", "Revenant Horror 7").
  const SLAYER = {
    zombie: ['zombie', 'revenant horror'], spider: ['spider', 'tarantula broodfather'], wolf: ['wolf', 'sven packmaster'],
    enderman: ['enderman', 'eman', 'voidgloom seraph'], blaze: ['blaze', 'inferno demonlord'], vampire: ['vampire', 'riftstalker bloodfiend'],
  };
  // Slayer XP needed for each level (level n = how many of these you've reached), from the wiki.
  const SLAYER_XP = {
    zombie: [5, 15, 200, 1000, 5000, 20000, 100000, 400000, 1000000],
    spider: [5, 25, 200, 1000, 5000, 20000, 100000, 400000, 1000000],
    wolf: [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000],
    enderman: [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000],
    blaze: [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000],
    vampire: [20, 75, 240, 840, 2400],
  };
  // Heart of the Mountain: total XP for tiers 1-10.
  const HOTM_XP = [0, 3000, 12000, 37000, 97000, 197000, 347000, 557000, 847000, 1247000];
  const hotmTier = xp => { let t = 1; HOTM_XP.forEach((x, i) => { if (xp >= x) t = i + 1; }); return t; };

  let collP = null, collByName = null;
  // Hypixel's collection list (public), by lower-case name, so "Mithril VII" can be looked up. Loaded once.
  function collections() {
    if (collP) return collP;
    collP = U.hypixel('/v2/resources/skyblock/collections').then(j => {
      collByName = new Map();
      for (const cat of Object.values(j.collections || {}))
        for (const [id, c] of Object.entries(cat.items || {})) collByName.set(c.name.toLowerCase(), { id, name: c.name, tiers: c.tiers || [] });
      return collByName;
    }).catch(() => (collByName = new Map()));
    return collP;
  }

  /** What the profile has unlocked, for unlocks().check(). */
  async function unlocks(d) {
    await collections();
    const m = d.member, pd = m.player_data || {};
    const tiers = new Map();   // collection id -> highest unlocked tier
    for (const t of pd.unlocked_coll_tiers || []) {
      // entries look like "MITHRIL_ORE_7": the collection id, then the tier after the last _
      const i = t.lastIndexOf('_'), id = t.slice(0, i), n = +t.slice(i + 1);
      if (n > (tiers.get(id) || 0)) tiers.set(id, n);
    }
    const counts = m.collection || {};
    const sl = (m.slayer && m.slayer.slayer_bosses) || {};
    const slayer = {};
    for (const [k, xps] of Object.entries(SLAYER_XP)) {
      const xp = (sl[k] && sl[k].xp) || 0;
      slayer[k] = xps.filter(x => xp >= x).length;
    }
    const hotm = hotmTier(((m.skill_tree || {}).experience || {}).mining || 0);
    const neth = m.nether_island_player_data || {};
    const rep = { mage: neth.mages_reputation || 0, barbarian: neth.barbarians_reputation || 0 };

    /** One requirement -> {ok: true|false|null (can't tell), have: text}. */
    function one(r) {
      const s = r.trim().replace(/^Requires:?\s*/i, '').replace(/\s+Collection\b/i, '');
      let x;
      if ((x = s.match(/^HotM (\d+)$/i))) return { ok: hotm >= +x[1], have: 'HotM ' + hotm };
      if ((x = s.match(/^(.+?) (\d+)$/)) && /slayer|horror|broodfather|packmaster|seraph|demonlord|bloodfiend/i.test(x[1])) {
        const name = x[1].toLowerCase().replace(/ slayer$/, '');
        const k = Object.keys(SLAYER).find(k => SLAYER[k].some(n => name === n || name.startsWith(n)));
        if (!k) return { ok: null };
        return { ok: slayer[k] >= +x[2], have: 'level ' + slayer[k] };
      }
      if ((x = s.match(/^(Mage|Barbarian) reputation (\d+)$/i))) {
        const v = rep[x[1].toLowerCase()];
        return { ok: v >= +x[2], have: U.num(v) + ' rep' };
      }
      if ((x = s.match(/^(.+?) ([IVXLC]+)$/))) {
        const c = collByName && collByName.get(x[1].toLowerCase());
        if (!c) return { ok: null };
        const need = fromRoman(x[2]);
        let have = tiers.get(c.id) || 0;
        // No unlocked tier list (old API data): work it out from the collection count
        if (!pd.unlocked_coll_tiers && counts[c.id] !== undefined) have = c.tiers.filter(t => counts[c.id] >= t.amountRequired).length;
        return { ok: have >= need, have: have ? c.name + ' ' + U.roman(have) : 'locked' };
      }
      return { ok: null };
    }
    /** A full requirement string, parts split on "&" or ", ". */
    function check(req) {
      const parts = String(req).split(/\s*&\s*|,\s*/).filter(Boolean).map(one);
      if (parts.some(p => p.ok === false)) return { ok: false, have: parts.filter(p => p.ok === false).map(p => p.have).filter(Boolean).join(', ') };
      if (parts.every(p => p.ok === true)) return { ok: true };
      return { ok: null };
    }
    return { check, hotm, slayer };
  }

  /* ---------- the forge ---------- */
  /** Quick Forge % at a perk level (data/hotm.json: under 20 it's 10 + level/2, at 20 it's 30). */
  const quickForgePct = lvl => (lvl = Math.max(0, Math.min(20, +lvl || 0))) === 0 ? 0 : lvl >= 20 ? 30 : 10 + lvl * 0.5;
  /** Slots: 2 at HotM 2, one more per tier up to 7 at HotM 7. */
  const forgeSlots = tier => Math.max(tier >= 2 ? 2 : 1, Math.min(7, tier));
  let electionP = null;
  /** Is Cole's Molten Forge (-25% forge time) on right now? Mayor perk or minister perk. */
  function moltenForge() {
    if (electionP) return electionP;
    // shared/mayor.js (when the page loads it) shares one cached election call with the other planners.
    electionP = (window.Mayor ? window.Mayor.load().then(i => i ? i.has('Molten Forge') : null)
      : U.hypixel('/v2/resources/skyblock/election').then(j => {
        const m = j.mayor || {};
        const perks = (m.perks || []).concat(m.minister && m.minister.perk ? [m.minister.perk] : []);
        return perks.some(p => /molten forge/i.test(U.plain(p.name || '')));
      })).catch(() => null);
    return electionP;
  }
  // {tier: HotM tier, slots, qf: Quick Forge perk level} from the profile's skill tree.
  function forgeSetup(d) {
    const st = d.member.skill_tree || {};
    const tier = hotmTier((st.experience || {}).mining || 0);
    const qf = +(((st.nodes || {}).mining || {}).quick_forge || 0);
    return { tier, slots: forgeSlots(tier), qf };
  }

  /**
   * Fit jobs into slots. jobs: [{key, dur, after: [keys of jobs that must finish first], ...}], in priority order.
   * free: [time each slot frees up]. Returns jobs with slot/start/end filled in. A job takes the slot that lets it
   * start soonest once everything it waits for is done (list scheduling).
   */
  function schedule(jobs, free) {
    free = free.slice();
    const end = new Map(), left = jobs.slice(), out = [];
    const todo = new Map();   // key -> jobs with that key not placed yet (a key can be several forges of one part)
    for (const j of jobs) todo.set(j.key, (todo.get(j.key) || 0) + 1);
    while (left.length) {
      // first job whose parts are all placed (none ready = a loop in the data: just take the first, rather than hang)
      const i = left.findIndex(j => (j.after || []).every(k => !todo.get(k)));
      const j = left.splice(i < 0 ? 0 : i, 1)[0];
      todo.set(j.key, todo.get(j.key) - 1);
      const ready = Math.max(j.notBefore || 0, ...(j.after || []).map(k => end.get(k) || 0));
      // the slot where it can start soonest (ties go to the lowest slot number)
      let s = 0;
      for (let k = 1; k < free.length; k++) if (Math.max(free[k], ready) < Math.max(free[s], ready)) s = k;
      const start = Math.max(free[s], ready);
      const e = start + j.dur;
      free[s] = e;
      end.set(j.key, Math.max(end.get(j.key) || 0, e));
      out.push({ ...j, slot: s, start, end: e });
    }
    return out;
  }

  /** Items the profile holds: sacks, inventory, ender chest, backpacks, vault, wardrobe, equipment. null if the Inventory API is off.
      (The Craft Planner has its own longer copy that also counts pets, the forge and coins.) Storage is gzipped NBT,
      read by U.nbtItems in sb.js; one unreadable blob is skipped, not fatal. */
  async function profileCounts(d) {
    const inv = d.member.inventory;
    if (!inv || (!inv.sacks_counts && !inv.inv_contents)) return null;
    const counts = {};
    const add = (id, n) => { if (id && n > 0) counts[id] = (counts[id] || 0) + n; };
    for (const [id, n] of Object.entries(inv.sacks_counts || {})) add(id, n);
    const blobs = [inv.inv_contents, inv.ender_chest_contents, inv.personal_vault_contents, ...U.wardrobe(d.member), inv.inv_armor, inv.equipment_contents,
      ...Object.values(inv.backpack_contents || {}), ...Object.entries(inv.bag_contents || {}).filter(([k]) => k !== 'sacks_bag').map(([, v]) => v)];
    for (const b of blobs) {
      if (!b || !b.data) continue;
      try { for (const it of await U.nbtItems(b.data)) add(it.id, it.count); } catch (e) { console.warn('Skipped unreadable storage', e); }
    }
    return counts;
  }

  const api = { COIN, profileCounts, mode, prices, loaded, buy, sell, npc, src, unlocks, collections, quickForgePct, forgeSlots, moltenForge, forgeSetup, schedule, hotmTier };
  return api;
})();
