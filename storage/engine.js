'use strict';
/*
 * Storage engine: the maths behind hypixel.aceclan.lol/storage, kept apart from the page so Node can test it
 * (scripts/test_storage_engine.js). It never touches the page or the network.
 *
 * The page hands it the decoded containers from the profile API and gets back:
 *   - containers(): every container in the order the game's own menus show them, each with a grid size
 *   - totals():     one row per item id with how many you have in all and where they are
 *   - matches():    whether an item fits what's typed in the search box
 *
 * Web twin of the mod's storage viewer (Y menu → Storage), which shows the same containers.
 */
(function (root) {
  /* ---------- the containers, in the order the game shows them ---------- */

  // Every place the profile API stores items, keyed by where it sits in member.inventory.
  //   name:  what the page calls it
  //   group: containers are drawn in groups (all Ender Chest pages under one heading, and so on)
  //   cols:  how many slots across the game draws it (9 for chests; the armour slots are one row of 4)
  const PLACES = {
    inv_contents:            { name: 'Inventory',      group: 'On you',      cols: 9 },
    inv_armor:               { name: 'Armour',         group: 'On you',      cols: 4 },
    equipment_contents:      { name: 'Equipment',      group: 'On you',      cols: 4 },
    ender_chest_contents:    { name: 'Ender Chest',    group: 'Ender Chest', cols: 9 },
    backpack:                { name: 'Backpack',       group: 'Backpacks',   cols: 9 },
    wardrobe:                { name: 'Wardrobe',       group: 'Wardrobe',    cols: 4 },
    personal_vault_contents: { name: 'Personal Vault', group: 'Vault',       cols: 9 },
    talisman_bag:            { name: 'Accessory Bag',  group: 'Bags',        cols: 9 },
    fishing_bag:             { name: 'Fishing Bag',    group: 'Bags',        cols: 9 },
    potion_bag:              { name: 'Potion Bag',     group: 'Bags',        cols: 9 },
    quiver:                  { name: 'Quiver',         group: 'Bags',        cols: 9 },
    sacks:                   { name: 'Sacks',          group: 'Sacks',       cols: 0 },   // 0 = a list, not a grid
    pets:                    { name: 'Pets',           group: 'Pets',        cols: 9 },
  };
  const GROUP_ORDER = ['On you', 'Ender Chest', 'Backpacks', 'Wardrobe', 'Vault', 'Bags', 'Pets', 'Sacks'];

  // Pet rarities by the number Hypixel's pet ids use: "ENDER_DRAGON;4" is a Legendary Ender Dragon.
  const PET_TIERS = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
  // Rarity colour codes, so a pet's name shows in the colour the game uses for it.
  const TIER_COLOUR = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6', MYTHIC: 'd' };

  /** "ENDER_DRAGON" + "LEGENDARY" -> "ENDER_DRAGON;4", the id the Codex and the Auction House use for that pet. */
  function petId(type, tier) {
    const t = PET_TIERS.indexOf(String(tier || '').toUpperCase());
    return String(type || 'UNKNOWN').toUpperCase() + ';' + (t < 0 ? 0 : t);
  }

  /**
   * An item from the NBT decoder, given its real id. A pet in a chest is stored as id "PET" with the kind and
   * rarity in petInfo (a JSON string), so it's turned into its pet id here; everything else keeps its id.
   */
  function itemId(it) {
    if (it.id !== 'PET' || !it.ea || !it.ea.petInfo) return it.id;
    try {
      const p = typeof it.ea.petInfo === 'string' ? JSON.parse(it.ea.petInfo) : it.ea.petInfo;
      return petId(p.type, p.tier);
    } catch { return it.id; }
  }

  /**
   * Turn member.pets_data.pets (pets in your Pets menu, which have no item data) into items like the rest,
   * so they draw in a grid and count in the totals. The active pet goes first, as in the game.
   *   pets:  [{ type, tier, exp, heldItem, candyUsed, active }]
   *   names: id -> plain name (from the Codex index), used for the label
   */
  function petsAsItems(pets, names) {
    const list = (pets || []).slice().sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0)
      || PET_TIERS.indexOf(b.tier) - PET_TIERS.indexOf(a.tier) || (b.exp || 0) - (a.exp || 0));
    return list.map((p, slot) => {
      const id = petId(p.type, p.tier);
      const tier = String(p.tier || 'COMMON').toUpperCase();
      const label = (names && names[id]) || pretty(p.type);
      const lore = [`§7${pretty(tier)} pet`, `§7Pet XP: §b${Math.round(p.exp || 0).toLocaleString('en')}`];
      if (p.heldItem) lore.push(`§7Held item: §a${(names && names[p.heldItem]) || pretty(p.heldItem)}`);
      if (p.candyUsed) lore.push(`§7Pet candy used: §e${p.candyUsed}`);
      if (p.active) lore.push('', '§aThis is your active pet');
      return { id, count: 1, name: `§${TIER_COLOUR[tier] || 'f'}${label}`, lore, slot, active: !!p.active };
    });
  }

  /** "ENDER_DRAGON" -> "Ender Dragon" (only for names the Codex doesn't know). */
  const pretty = s => String(s || '').toLowerCase().split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  /**
   * Build the list of containers to draw.
   *   raw: [{ key: one of PLACES' keys, index?: page or backpack number, items: [decoded items], slots: size }]
   * Returns them sorted into the game's order, each with { key, name, group, cols, slots, items, label }.
   * Empty Ender Chest pages and backpacks are kept (they're part of your storage); the rest only when they hold something.
   */
  function containers(raw) {
    const out = [];
    for (const r of raw) {
      const place = PLACES[r.key]; if (!place) continue;
      const items = (r.items || []).map(it => Object.assign({}, it, { id: itemId(it) }));
      let slots = r.slots || items.length;
      let cols = place.cols;
      // The inventory is stored hotbar first (slots 0-8), but the game draws the hotbar under the other 27 rows,
      // so move those 9 slots to the end.
      if (r.key === 'inv_contents') for (const it of items) it.slot = it.slot < 9 ? it.slot + 27 : it.slot - 9;
      // Armour is stored boots first; the game draws the helmet first.
      if (r.key === 'inv_armor') for (const it of items) it.slot = (slots || 4) - 1 - it.slot;
      // The Ender Chest comes as one long list of 45-slot pages: split it so each page is its own box.
      if (r.key === 'ender_chest_contents' && slots > 45) {
        for (let p = 0; p * 45 < slots; p++) {
          out.push({ key: r.key, index: p, name: `${place.name} page ${p + 1}`, group: place.group, cols,
            slots: Math.min(45, slots - p * 45),
            items: items.filter(it => Math.floor(it.slot / 45) === p).map(it => Object.assign({}, it, { slot: it.slot % 45 })) });
        }
        continue;
      }
      if (!items.length && r.key !== 'backpack' && r.key !== 'ender_chest_contents') continue;
      const name = r.key === 'backpack' ? `${place.name} ${(r.index || 0) + 1}` : r.label || place.name;
      out.push({ key: r.key, index: r.index || 0, name, group: place.group, cols, slots, items });
    }
    // Groups in the game's order, then pages and backpacks by number.
    out.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group)
      || Object.keys(PLACES).indexOf(a.key) - Object.keys(PLACES).indexOf(b.key) || a.index - b.index);
    return out;
  }

  /**
   * One row per item id: { id, total, where: [{ name, count }], sample } where sample is one real copy of the item
   * (its name and lore, for the tooltip). Items with a uuid are each one of a kind, but they still count under their id,
   * so "Hyperion ×2, in Ender Chest page 1 and Wardrobe" reads the way you'd expect.
   */
  function totals(list) {
    const rows = new Map();
    for (const c of list) {
      for (const it of c.items) {
        let r = rows.get(it.id);
        if (!r) rows.set(it.id, r = { id: it.id, total: 0, where: [], sample: it });
        r.total += it.count;
        const w = r.where.find(x => x.name === c.name);
        if (w) w.count += it.count; else r.where.push({ name: c.name, group: c.group, count: it.count });
      }
    }
    // Most-held place first, so the "where" line starts with where most of them are.
    for (const r of rows.values()) r.where.sort((a, b) => b.count - a.count);
    return [...rows.values()];
  }

  /**
   * Does an item fit the search? Every typed word has to appear somewhere in its name, its id, its lore or
   * (with "in:") the container it's in: "hyperion", "wither in:wardrobe", "fishing rod" all work.
   */
  function matches(query, it, where) {
    // Underscores count as spaces on both sides, so "wither_goggles" (an id) and "wither goggles" both find it.
    const q = String(query || '').toLowerCase().replace(/_/g, ' ').trim();
    if (!q) return true;
    const text = [it.id, plain(it.name), ...(it.lore || []).map(plain)].join(' ').toLowerCase().replace(/_/g, ' ');
    const place = String(where || '').toLowerCase();
    return q.split(/\s+/).every(w => w.startsWith('in:') ? place.includes(w.slice(3)) : text.includes(w));
  }
  // Strip Minecraft colour codes (§a, §l...) from a name or lore line.
  const plain = s => String(s || '').replace(/§./g, '');

  const api = { PLACES, GROUP_ORDER, PET_TIERS, petId, itemId, petsAsItems, containers, totals, matches, plain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StorageEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
