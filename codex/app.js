'use strict';
/* ACE Codex: a page for every SkyBlock item.
   - ../data/codex/index.json   names, rarity, type and shelf of every item, NPC and mob (scripts/extract_codex.py)
   - ../data/codex/lore/NN.json tooltip lines + wiki links, 64 small files (bucket() below = codex_bucket() there)
   - ../data/recipes.json       every way to get every item, the same file the mod's item viewer reads
                                (scripts/extract_recipes.py). Usages are worked out from it here.
   - ../data/codex/wiki.json    optional: ways to get items NEU has no data for (Kuudra/dungeon chests, ...)
   Prices: Hypixel Bazaar (public), lowest BIN from lb.tricked.pro, a week of history from sky.coflnet.com.
   Ironman mode (Craft.mode in shared/craft.js, one setting with the Craft and Forge planners) hides everything bought
   from players: Bazaar and Auction House prices, costs worked out from them and the price history.
   Pages are #ITEM_ID (also ?item=ITEM_ID, which the mod and other tools can link to). Armour sets are #SET:ID, in sets.js.
   The mod has its own Codex (item viewer, R/U tabs, SetScreen) built on the same recipes.json, so recipe types and
   their names here follow the mod's. "Add to craft plan" hands the item to the Craft Planner (../ironman/?item=&qty=). */

const $ = (s, el = document) => el.querySelector(s);
const esc = U.esc;
const COIN = 'SKYBLOCK_COIN';
const PAGE = 120;   // cards shown at first on the browse page ("Show more" adds two pages)

// Browse shelves: [group id from codex/index.json column 5, label].
const GROUPS = [['all', 'All'], ['weapon', 'Weapons'], ['armor', 'Armour'], ['set', 'Armour sets'], ['accessory', 'Accessories'], ['tool', 'Tools'],
  ['pet', 'Pets'], ['minion', 'Minions'], ['book', 'Enchanted books'], ['item', 'Materials & other'], ['shard', 'Shards'],
  ['cosmetic', 'Cosmetics'], ['npc', 'NPCs'], ['mob', 'Mobs']];
// Pet ids are TYPE;N where N is the position in this list (BLAZE;4 = Legendary Blaze).
const PET_TIERS = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY_SPECIAL'];
// Rarity -> Minecraft colour code (U.MC turns the code into a CSS colour).
const RARITY_COL = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6', MYTHIC: 'd', DIVINE: 'b', SPECIAL: 'c',
  'VERY SPECIAL': 'c', SUPREME: '4', ULTIMATE: '4', ADMIN: '4' };

// Recipe types in data/recipes.json, in the order they show on a page (names match the mod's R/U tabs).
const TYPES = {
  craft: ['Crafting', '🛠'], forge: ['Forge', '🔥'], npc: ['NPC shop', '🛒'], trade: ['Trade', '🤝'], drop: ['Mob drop', '⚔'],
  kat: ['Kat pet upgrade', '🐱'], stars: ['Essence stars', '✪'], gemslots: ['Gemstone slots', '💎'], anvil: ['Anvil', '⚒'],
  rune: ['Rune fusing', '🔮'], furnace: ['Smelting', '♨'], mine: ['Mining', '⛏'], skymart: ['SkyMart (Garden)', '🌾'],
  perk: ['Shop perk', '⭐'], dungeon_chest: ['Dungeon chest', '🗝'], kuudra_chest: ['Kuudra chest', '🦑'],
  dark_auction: ['Dark Auction', '🕯'], greenhouse_mutation: ['Greenhouse mutation', '🌱'], brewing: ['Brewing', '⚗'],
  chocolate_shop: ['Chocolate shop', '🍫'], faction_rabbit: ['Hoppity rabbit', '🐰'], anvil_combine: ['Anvil', '⚒'],
  rune_fusion: ['Rune fusing', '🔮'], smelting: ['Smelting', '♨'], wiki: ['From the wiki', '📚'],
};
const typeName = t => (TYPES[t] || [U.pretty(t || 'other')])[0];
const typeIcon = t => (TYPES[t] || [, '•'])[1];
const typeOrder = t => { const i = Object.keys(TYPES).indexOf(t); return i < 0 ? 99 : i; };

/* ---------------- data ---------------- */
// IDX = codex/index.json rows [id, name, colour, rarity, type, group, skull hash?]; byId = the same by id;
// R = recipes.json; usages = id -> [[output id, recipe]] (what it's used in); wiki = extra ways to get items;
// localIcons = file names in ../icons/ (null until icons/index.json loads: then every icon is tried locally).
let IDX = [], byId = new Map(), R = null, usages = new Map(), wiki = {}, localIcons = null;
// old id -> new id, from data/renames.json (scripts/data_watch.py), so links to a renamed item still open it
let renamed = {};
const loreCache = new Map();   // bucket "07" -> promise of that lore file

function bucket(id) {   // same as codex_bucket() in scripts/extract_codex.py
  let h = 0;
  for (const ch of id) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
  return h % 64;
}
// fetch + JSON, throwing on a 404/500 so callers can fall back.
async function getJSON(url, opt) {
  const r = await fetch(url, opt);
  if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
  return r.json();
}
// Tooltip lines, wiki link, pet numbers etc. of one item. Lore is split into 64 files by a hash of the id, so a page
// downloads ~1/64 of it; each file is fetched once.
function loreFor(id) {
  if (!id) return Promise.resolve(null);
  const b = String(bucket(id)).padStart(2, '0');
  if (!loreCache.has(b)) loreCache.set(b, getJSON('../data/codex/lore/' + b + '.json').catch(() => ({})));
  return loreCache.get(b).then(m => m[id] || null);
}

const recipesOf = id => (R && R.items[id]) || [];
// [[id, qty], ...] a recipe takes. Crafting recipes only store the 3x3 grid (to keep recipes.json small), so the
// grid is added up here, the same way the mod does it.
const inputsOf = r => {
  if (r.in && r.in.length) return r.in;
  if (r.grid) {
    const m = new Map();
    for (const c of r.grid) { const s = stack(c); if (s) m.set(s[0], (m.get(s[0]) || 0) + s[1]); }
    return [...m];
  }
  return [];
};
// "ID:3" -> ["ID", 3]. Pets (FROG;0) and books (ENCHANT;5) have no count; the last ":" is the count, if it's a number.
function stack(s) {
  if (!s || typeof s !== 'string') return null;
  const i = s.lastIndexOf(':');
  if (i <= 0) return [s, 1];
  const n = parseFloat(s.slice(i + 1));
  return isNaN(n) ? [s, 1] : [s.slice(0, i), n];
}
// The "Used in" index, made once at load: for every recipe, each different input points back at the output.
// Essence stars and gem slots also count their per-level extras. Coins and the item itself are skipped.
function buildUsages() {
  usages = new Map();
  for (const [out, list] of Object.entries(R.items)) {
    for (const r of list) {
      const seen = new Set();
      const ins = inputsOf(r).map(x => x[0]);
      if (r.type === 'stars') for (const l of r.levels || []) for (const x of l[1] || []) ins.push(x[0]);
      if (r.type === 'gemslots') for (const v of Object.values(r.slots || {})) for (const x of v) ins.push(x[0]);
      for (const id of ins) {
        if (id === COIN || seen.has(id) || id === out) continue;
        seen.add(id);
        if (!usages.has(id)) usages.set(id, []);
        usages.get(id).push([out, r]);
      }
    }
  }
}


/* Ways to get items that NEU has no data for, from the community wiki (/mnt/project-files/hypixel/ace_wiki_sources.json,
   copied to data/codex/wiki.json). Once extract_recipes.py merges a type into data/recipes.json, the copy here is skipped. */
const SAME_AS = { anvil_combine: 'anvil', rune_fusion: 'rune', smelting: 'furnace' };
function addWiki(j) {
  wiki = {};
  const by = j.by_item || {};
  for (const [id, list] of Object.entries(by)) {
    const have = new Set(recipesOf(id).map(r => r.type));
    const out = [];
    for (const w of list) {
      if (have.has(w.type) || have.has(SAME_AS[w.type])) continue;
      const r = Object.assign({ wiki: true }, w);
      r.in = (w.inputs || []).map(stack).filter(Boolean);
      if (w.type === 'brewing') r.in = [w.base, w.ingredient].filter(Boolean).map(x => [x, 1]);
      out.push(r);
      for (const [i] of r.in) {
        if (i === COIN || i === id) continue;
        if (!usages.has(i)) usages.set(i, []);
        if (!usages.get(i).some(x => x[0] === id && x[1].type === r.type)) usages.get(i).push([id, r]);
      }
    }
    if (out.length) wiki[id] = out;
  }
  wikiTypes = j.types || {};
}
let wikiTypes = {};
const wikiSrc = t => (wikiTypes[t] && wikiTypes[t].source) ? ` <a href="${esc(wikiTypes[t].source)}" target="_blank" rel="noopener" class="cx-src">wiki ↗</a>` : '';

/* names, colours, icons */
// Shown name: the Codex index, then recipes.json names (NPCs, mobs, perks), then the id made readable.
function nameOf(id) {
  const e = byId.get(id);
  if (e) return U.sym(e[1]);
  const n = R && R.names && R.names[id];
  if (Array.isArray(n)) return U.sym(n[1]);
  if (typeof n === 'string') return U.plain(n);
  if (id.startsWith('PERK:')) return U.pretty(id.split(':').pop());
  return U.pretty(id);
}
// Minecraft colour code of the name (its rarity colour).
function colourOf(id) {
  const e = byId.get(id);
  if (e) return e[2];
  const n = R && R.names && R.names[id];
  if (Array.isArray(n)) return n[0] || 'f';
  if (typeof n === 'string') { const m = n.match(/§([0-9a-f])/); return m ? m[1] : 'f'; }
  return 'f';
}
function petLabel(id) {   // "Blaze (Legendary)": every tier of a pet has the same name
  const e = byId.get(id);
  if (!e || e[5] !== 'pet') return '';
  const t = id.split(';')[1];
  return PET_TIERS[+t] ? ' (' + U.pretty(PET_TIERS[+t]) + ')' : '';
}
const named = (id, extra = '') => `<span style="color:${U.MC[colourOf(id)] || U.MC.f}">${esc(nameOf(id) + petLabel(id))}</span>${extra}`;

// The file name of an id in ../icons/: anything but letters, digits and _ becomes -<char code>- (so ";" and ":"
// work on every file system). Must match icon_file() in scripts/check_max.py and fetch_icons.py.
const iconFile = id => id.replace(/[^A-Za-z0-9_]/g, c => '-' + c.charCodeAt(0) + '-') + '.png';
/* Variants with no icon of their own use the base item's: STAINED_GLASS-15 -> STAINED_GLASS:15 (how icons/ names
   damage values) or STAINED_GLASS, POTION_SPEED;5 -> POTION, ICE_RUNE;3 -> RUNE, ATTRIBUTE_SHARD_X;1 -> ATTRIBUTE_SHARD. */
function iconFallbacks(i) {
  const out = [];
  const m = i.match(/^(.+)-(\d+)$/);
  if (m) out.push(m[1] + ':' + m[2], m[1]);
  if (i.includes(';')) out.push(i.split(';')[0]);
  if (/^POTION_/.test(i)) out.push('POTION');
  if (/^ATTRIBUTE_SHARD_/.test(i)) out.push('ATTRIBUTE_SHARD');
  if (/_RUNE;\d+$/.test(i)) out.push('RUNE');
  return out;
}
// Which item's picture to draw: books all look like an Enchanted Book, pets use PET_<TYPE>, a set its first piece.
function iconId(id) {
  if (id === COIN) return 'GOLD_NUGGET';
  if (Sets.isSet(id) && Sets.get(id)) return Sets.get(id).pieces[0];
  const e = byId.get(id);
  if (e && e[5] === 'book') return 'ENCHANTED_BOOK';
  if (e && e[5] === 'pet') return 'PET_' + id.split(';')[0];
  if (id.startsWith('PERK:')) return id.split(':')[1];
  if (/^ESSENCE_/.test(id)) return id;
  return id;
}
// The texture hash inside a base64 skull "textures" value (mc-heads.net draws heads from that hash).
function skinHash(b64) {
  try { const j = JSON.parse(atob(b64)); return j.textures.SKIN.url.split('/').pop(); } catch { return null; }
}
// Picture URL: player heads from mc-heads.net, NPCs/mobs without a skin get none (a letter is drawn), items come
// from ../icons/ (or a base item's icon), and sky.coflnet.com when we have nothing.
function iconURL(id) {
  const e = byId.get(id);
  if (e && e[6]) return 'https://mc-heads.net/head/' + e[6] + '/64';
  const place = R && (R.npcs[id] || R.mobs[id]);
  if (place && place.skin) { const h = skinHash(place.skin); if (h) return 'https://mc-heads.net/head/' + h + '/64'; }
  if (place) return '';
  const i = iconId(id);
  if (!localIcons || localIcons.has(iconFile(i))) return '../icons/' + iconFile(i);
  const alt = iconFallbacks(i).find(a => localIcons.has(iconFile(a)));
  return alt ? '../icons/' + iconFile(alt) : 'https://sky.coflnet.com/static/icon/' + encodeURIComponent(i);
}
// An <img> icon in a fixed-size box; on error it tries coflnet once, then shows the item's first letter.
function icon(id, size = 32) {
  const letter = esc((nameOf(id)[0] || '?').toUpperCase());
  const url = iconURL(id);
  if (!url) return `<span class="cx-ic" style="width:${size}px;height:${size}px"><span class="cx-letter">${R.npcs[id] ? '🧑' : '👾'}</span></span>`;
  return `<span class="cx-ic" style="width:${size}px;height:${size}px"><img src="${url}" alt="" loading="lazy" width="${size}" height="${size}" data-id="${esc(id)}" data-letter="${letter}" onerror="iconFail(this)"></span>`;
}
window.iconFail = img => {
  if (!img.dataset.tried) {
    img.dataset.tried = '1';
    img.src = 'https://sky.coflnet.com/static/icon/' + encodeURIComponent(iconId(img.dataset.id));
    return;
  }
  img.replaceWith(Object.assign(document.createElement('span'), { className: 'cx-letter', textContent: img.dataset.letter }));
};
// Link to another Codex page, and an item with its amount (and its price with opt.priced).
const link = (id, inner) => `<a class="cx-link" href="#${encodeURIComponent(id)}">${inner}</a>`;
function stackHTML(id, n, opt = {}) {
  if (id === COIN) return `<span class="cx-stack coin">${icon(COIN, 24)}<b>${U.num(n)}</b> coins</span>`;
  const p = priceOne(id);
  const cost = opt.priced && p ? `<small class="cx-each">${coins(p.v * n)}</small>` : '';
  return link(id, `<span class="cx-stack">${icon(id, 24)}${n !== 1 || opt.always ? `<b>${fmtN(n)}×</b>` : ''} ${named(id)}${cost}</span>`);
}
// Amounts: 12,345 when big, up to 2 decimals when small (drops can be 0.25 a kill).
const fmtN = n => (n >= 1e4 ? U.num(n) : String(Math.round(n * 100) / 100));

/* ---------------- prices ---------------- */
let bazaar = null, lbin = null;   // Bazaar products and {id: lowest BIN}; null until loaded
const iron = () => Craft.mode.get() === 'ironman';
// The Bazaar's id for an item. Enchanted books are sold as ENCHANTMENT_<NAME>_<LEVEL>, everything else by its own id.
function bzId(id) {
  if (bazaar && bazaar[id]) return id;
  const e = byId.get(id);
  if (e && e[5] === 'book') { const [n, l] = id.split(';'); return 'ENCHANTMENT_' + n + '_' + l; }
  return id;
}
// What one costs to buy right now: {v, src: 'bz' | 'ah' | 'coins'}, or null (Ironman, or nobody sells it).
// Bazaar instant-buy first (it's what you'd actually pay), lowest BIN when the Bazaar doesn't have it.
function priceOne(id) {
  if (id === COIN) return { v: 1, src: 'coins' };
  if (iron()) return null;
  const b = bazaar && bazaar[bzId(id)];
  if (b && b.quick_status && b.quick_status.buyPrice > 0) return { v: b.quick_status.buyPrice, src: 'bz' };
  if (lbin && lbin[id] > 0) return { v: lbin[id], src: 'ah' };
  return null;
}
// 1.5B / 2.25M / 12.5k / 999 (trailing zeros dropped).
const coins = n => U.coins(n, '');   // shared short format (shared/sb.js); unknown prices show nothing
// Bazaar (Jerry's key relay) + lowest BINs, then redraw the open page. Runs every 5 minutes; a failed source keeps
// its last copy.
function loadPrices() {
  if (iron()) return Promise.resolve();   // switching to Coins loads them
  const a = U.hypixel('/v2/skyblock/bazaar').then(j => { bazaar = j.products || {}; }).catch(() => { bazaar = bazaar || {}; });
  const b = getJSON('https://lb.tricked.pro/lowestbins').then(j => { lbin = j; }).catch(() => { lbin = lbin || {}; });
  return Promise.all([a, b]).then(() => { if (current) { renderPrices(current); if (tab && tab !== 'price' && document.querySelector(`#tabs [data-tab="${tab}"]`)) renderTab(current, tab); } });
}

/* ---------------- browse / search ---------------- */
let group = 'all', shown = PAGE, current = null;
// "_" counts as a space so IDs typed with underscores (ender_pearl) find the item too
function norm(s) { return s.toLowerCase().replace(/_/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' '); }
// The browse list for the search box and shelf: every word must match (name or id); exact names first, then names
// that start with it, then shorter names.
function search() {
  const q = norm($('#q').value.trim());
  let list = IDX;
  if (group !== 'all') list = list.filter(r => r[5] === group);
  if (!q) return list;
  const words = q.split(/\s+/);
  const scored = [];
  for (const r of list) {
    const n = r.n || (r.n = norm(r[1] + ' ' + r[0] + (r[5] === 'pet' ? ' ' + r[3] + ' pet' : '')));   // "yeti legendary" finds the pet tier
    if (!words.every(w => n.includes(w))) continue;
    const name = norm(r[1]);
    // shorter names first, but tiers of one thing (Sharpness I..VII, pet rarities) stay in order by their ID
    scored.push([name === q ? 0 : name.startsWith(q) ? 1 : 2, name.replace(/\b([ivx]+|\d+)\b/g, '').length, r]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2][0].localeCompare(b[2][0], undefined, { numeric: true }));
  return scored.map(x => x[2]);
}
// Shelf chips with counts, and the result cards ("3 ways to get · used in 12").
function renderBrowse() {
  const counts = {};
  for (const r of IDX) counts[r[5]] = (counts[r[5]] || 0) + 1;
  $('#groups').innerHTML = GROUPS.map(([g, n]) =>
    `<button class="chip ${g === group ? 'on' : ''}" data-g="${g}" role="tab" aria-selected="${g === group}">${n}<small>${U.num(g === 'all' ? IDX.length : counts[g] || 0)}</small></button>`).join('');
  const list = search();
  $('#results').innerHTML = list.length ? list.slice(0, shown).map(r => {
    const got = recipesOf(r[0]).length + (wiki[r[0]] || []).length, used = (usages.get(r[0]) || []).length;
    return `<a class="cx-card" href="#${encodeURIComponent(r[0])}">${icon(r[0], 32)}<span class="cx-card-t">${named(r[0])}
      <small>${esc([r[3] && U.pretty(r[3]), r[4]].filter(Boolean).join(' ') || groupName(r[5]))}</small>
      <small class="cx-card-n">${got ? got + ' way' + (got > 1 ? 's' : '') + ' to get' : ''}${got && used ? ' · ' : ''}${used ? 'used in ' + used : ''}</small></span></a>`;
  }).join('') : '<p class="muted">Nothing matches that. Try fewer words, or the item\'s ID like HYPERION.</p>';
  $('#more').hidden = list.length <= shown;
  $('#more').textContent = `Show more (${U.num(list.length - shown)} left)`;
}
const groupName = g => (GROUPS.find(x => x[0] === g) || [, ''])[1];

/* ---------------- item page ---------------- */
// Draw one item / NPC / mob page: header, prices, tabs (the remembered tab if this page has it, else the first one
// with something in it), then the tooltip once its lore file has loaded.
async function showItem(id) {
  if (Sets.get(id) && Sets.isSet(id)) { Sets.show(id); return; }
  current = id;
  $('#browse').hidden = true;
  const el = $('#item');
  el.hidden = false;
  const e = byId.get(id);
  const isNpc = R.npcs[id], isMob = R.mobs[id];
  const rec = recipesOf(id), use = usages.get(id) || [];
  document.title = nameOf(id) + petLabel(id) + ' · ACE Codex';
  const sub = isNpc ? 'NPC' : isMob ? 'Mob' : e ? [e[3] && U.pretty(e[3]), e[4] || groupName(e[5])].filter(Boolean).join(' ') : '';
  el.innerHTML = `
    <a class="cx-back" href="#">← All items</a>
    <div class="cx-head">
      ${icon(id, 64)}
      <div class="cx-title">
        <h2>${named(id)}</h2>
        <div class="cx-sub">${sub ? `<span style="color:${U.MC[RARITY_COL[e[3]] || 'f']}">${esc(sub)}</span> · ` : ''}<code>${esc(id)}</code></div>
        ${Sets.partOf(id)}
        <div class="cx-prices" id="prices"></div>
      </div>
      <div class="cx-actions">
        ${isNpc || isMob || id.startsWith('PERK:') ? '' : `<div class="cx-plan">
          <label>Amount <input id="planQty" type="number" min="1" value="1"></label>
          <button id="addPlan" class="btn">＋ Add to craft plan</button></div>`}
        <div class="cx-links" id="links"></div>
      </div>
    </div>
    <div class="cx-cols">
      <div class="cx-left">
        <div class="cx-tip" id="tip"><span class="muted">Loading tooltip…</span></div>
        <div id="side"></div>
      </div>
      <div class="cx-right">
        <nav class="cx-tabs" id="tabs"></nav>
        <div id="panel"></div>
      </div>
    </div>`;
  renderPrices(id);
  renderSide(id);

  const tabs = [];
  if (isNpc) tabs.push(['sells', 'Sells', (R.sold.get(id) || []).length]);
  if (isMob) tabs.push(['drops', 'Drops', (R.sold.get(id) || []).length]);
  const w = wiki[id] || [];
  if (!isNpc && !isMob) tabs.push(['get', 'How to get it', rec.length + w.length]);
  if (use.length) tabs.push(['use', 'Used in', use.length]);
  if (R.fits[id]) tabs.push(['reforge', 'Reforge stones', R.fits[id].length]);
  if (R.reforges[id]) tabs.push(['stone', 'Reforge', 1]);
  if (!isNpc && !isMob && !id.startsWith('PERK:') && !iron()) tabs.push(['price', 'Price history', null]);
  const want = tab && tabs.some(t => t[0] === tab) ? tab : (tabs.find(t => t[2]) || tabs[0])[0];
  $('#tabs').innerHTML = tabs.map(([k, n, c]) => `<button data-tab="${k}" class="${k === want ? 'on' : ''}">${n}${c !== null ? `<small>${c}</small>` : ''}</button>`).join('');
  renderTab(id, want);

  const lore = await loreFor(id);
  if (current !== id) return;   // the reader moved on to another page while the lore loaded
  if (e && e[5] === 'pet') renderPet(id, e, lore);
  else $('#tip').innerHTML = lore && lore.lore && lore.lore.length
    ? `<div class="cx-tip-name">${U.mcText((e && e[2] ? '§' + e[2] : '') + nameOf(id))}</div>` + lore.lore.map(l => `<div>${U.mcText(l) || '&nbsp;'}</div>`).join('')
    : '<span class="muted">No tooltip for this one.</span>';
  const links = [];
  const wurl = (lore && lore.wiki && lore.wiki[0]) || 'https://hypixelskyblock.minecraft.wiki/w/Special:Search?search=' + encodeURIComponent(nameOf(id));
  links.push(`<a href="${esc(wurl)}" target="_blank" rel="noopener">Wiki ↗</a>`);
  if (lore && lore.req) links.push(`<span class="muted">Requires: ${U.mcText(lore.req.replace(/^Requires:?\s*/i, ''))}</span>`);
  links.push(`<button class="linkbtn" id="copyLink">Copy link</button>`);
  $('#links').innerHTML = links.join('');
  const noSource = !rec.length && !w.length && !isNpc && !isMob;
  if (noSource && want === 'get') renderTab(id, 'get', lore);
}

/* ---- pets: rarity switch + level slider (tooltip numbers and XP at any level, like the mod) ----
   lore.pet = { tpl: tooltip with {STAT}/{0} placeholders, n: { 1: {s, o}, 100: {s, o} }, curve?: "101:200:1" }
   from NEU petnums.json; ../data/codex/pets.json = NEU's XP per level + rarity offsets + custom curves. */
let petXP = null, petLevel = null;
const petXPData = () => petXP || (petXP = getJSON('../data/codex/pets.json').catch(() => null));
// Highest level of a pet type (100, or e.g. 200 for Golden Dragon).
function petMax(type, xp) { return (xp && xp.custom[type] && xp.custom[type].max_level) || 100; }
function petXPTo(type, rarity, level, xp) {   // total pet XP from level 1 to `level`
  // One shared XP table; each rarity starts further into it (rarity offset), and a few pets have their own extra
  // levels past 100 (pet_levels) or their own offsets.
  const c = xp.custom[type] || {};
  const off = ((c.rarity_offset || xp.offset)[rarity]) ?? 0;
  const lv = xp.levels.slice(off, off + 99).concat(c.pet_levels || []);
  let t = 0;
  for (let i = 0; i < level - 1 && i < lv.length; i++) t += lv[i];
  return t;
}
// The tooltip numbers at `level`: straight-line between the level 1 and level 100 values. A curve "a:b:..." means the
// stats only grow between levels a and b (pets that go past 100 grow over their own range).
function petNums(pet, level) {
  const [a, b] = pet.curve ? pet.curve.split(':').map(Number) : [1, 100];
  const f = Math.min(1, Math.max(0, (level - a) / (b - a)));
  const lo = pet.n['1'], hi = pet.n['100'];
  const s = {}, o = [];
  for (const k of Object.keys(hi.s)) s[k] = (lo.s[k] ?? 0) + ((hi.s[k] ?? 0) - (lo.s[k] ?? 0)) * f;
  hi.o.forEach((v, i) => { o[i] = (lo.o[i] ?? 0) + (v - (lo.o[i] ?? 0)) * f; });
  return { s, o };
}
// 1 decimal for numbers >= 1, 2 below, no trailing zeros.
const petFmt = v => { const d = Math.abs(v) >= 1 ? 10 : 100, r = Math.round(v * d) / d; return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''); };
// Pet page extras above the tooltip: rarity chips, level slider, and the XP to reach that level.
async function renderPet(id, e, lore) {
  const [type, tier] = id.split(';');
  const rarity = PET_TIERS[+tier] || e[3];
  const xp = await petXPData();
  if (current !== id) return;
  const max = petMax(type, xp), c = (xp && xp.custom[type]) || {};
  const pet = lore && lore.pet;
  const lines = pet ? pet.tpl : (lore && lore.lore) || [];
  const tiers = PET_TIERS.map((t, i) => [t, type + ';' + i]).filter(([, i]) => byId.has(i));
  document.querySelectorAll('.cx-pet').forEach(x => x.remove());   // showItem can run twice for one page
  const ctl = document.createElement('div');
  ctl.className = 'cx-pet';
  ctl.innerHTML = `
    ${tiers.length > 1 ? `<div class="cx-chips small cx-pet-tiers">${tiers.map(([t, i]) =>
      `<a class="chip ${i === id ? 'on' : ''}" href="#${encodeURIComponent(i)}" style="color:${U.MC[RARITY_COL[t] || 'f']}">${esc(U.pretty(t))}</a>`).join('')}</div>` : ''}
    ${pet ? `<label class="cx-pet-level">Level <input type="range" id="petLvl" min="1" max="${max}">
      <input type="number" id="petLvlN" min="1" max="${max}"></label>` : `<div class="cx-note">This pet's tooltip numbers don't change with level.</div>`}
    <div class="cx-note" id="petXP"></div>`;
  $('#tip').before(ctl);
  const r = $('#petLvl'), n = $('#petLvlN');
  const draw = () => {
    const lvl = pet ? Math.min(petLevel ?? max, max) : max;
    const nums = pet ? petNums(pet, lvl) : null;
    const fill = l => nums ? l.replace(/\{([A-Z_0-9]+)\}/g, (m, k) => /^\d+$/.test(k)
      ? (nums.o[+k] !== undefined ? petFmt(nums.o[+k]) : m) : (k in nums.s ? petFmt(nums.s[k]) : m)) : l;
    $('#tip').innerHTML = lines.length
      ? `<div class="cx-tip-name">${U.mcText(`§7[Lvl ${lvl}] §` + (e[2] || 'f') + nameOf(id))}</div>` + lines.map(l => `<div>${U.mcText(fill(l)) || '&nbsp;'}</div>`).join('')
      : '<span class="muted">No tooltip for this one.</span>';
    if (r) { r.value = lvl; if (document.activeElement !== n) n.value = lvl; }
    if (xp) {
      const to = petXPTo(type, rarity, lvl, xp), all = petXPTo(type, rarity, max, xp);
      $('#petXP').innerHTML = (lvl > 1 ? `Level ${lvl} takes <b>${U.num(to)}</b> pet XP from level 1` : 'Level 1') +
        (lvl < max ? ` · <b>${U.num(all - to)}</b> more to level ${max}.` : ' · max level.') +
        (c.xp_multiplier ? ` This pet gains ${c.xp_multiplier}× pet XP.` : '') +
        (pet && pet.curve ? ` Its stats only grow from level ${pet.curve.split(':')[0]} to ${pet.curve.split(':')[1]}.` : '');
    }
  };
  const set = v => { petLevel = Math.max(1, Math.min(max, Math.round(+v) || 1)); draw(); };
  if (r) { r.oninput = () => set(r.value); n.oninput = () => { if (n.value) set(n.value); }; n.onchange = () => set(n.value); }
  draw();
}

// The price chips under the item name: Bazaar, lowest BIN, NPC sell price and "Make it for" (cheapest recipe at
// today's prices). Ironman shows only the NPC price.
function renderPrices(id) {
  const el = $('#prices');
  if (!el || current !== id) return;
  if (R.npcs[id] || R.mobs[id] || id.startsWith('PERK:')) { el.innerHTML = ''; return; }
  if (iron()) {
    el.innerHTML = npcSell[id] ? `<span class="cx-price npc" title="What an NPC pays you for one">Sell to NPC <b>${coins(npcSell[id])}</b></span>` : '';
    return;
  }
  if (!bazaar && !lbin) { el.innerHTML = '<span class="muted">Loading prices…</span>'; return; }
  const out = [];
  const b = bazaar && bazaar[bzId(id)];
  if (b && b.quick_status) {
    const q = b.quick_status;
    out.push(`<span class="cx-price bz" title="Bazaar: instant buy / instant sell">Bazaar <b>${coins(q.buyPrice)}</b> buy · <b>${coins(q.sellPrice)}</b> sell <small>${U.num(Math.round(q.buyMovingWeek / 7))}/day traded</small></span>`);
  }
  if (!(b && b.quick_status) && lbin && lbin[id] > 0) out.push(`<span class="cx-price ah" title="Cheapest Buy It Now on the Auction House">Lowest BIN <b>${coins(lbin[id])}</b></span>`);
  // NPC sell price from the Hypixel items list (loaded with the item list)
  if (npcSell[id]) out.push(`<span class="cx-price npc" title="What an NPC pays you for one">Sell to NPC <b>${coins(npcSell[id])}</b></span>`);
  // cheapest recipe, priced from its ingredients
  let best = null;
  for (const r of recipesOf(id)) {
    if (!['craft', 'forge', 'npc', 'trade', 'kat', 'anvil', 'rune', 'furnace', 'skymart'].includes(r.type)) continue;
    const c = recipeCost(r);
    if (c !== null && (!best || c < best.c)) best = { c, t: r.type, r };
  }
  if (best) {
    // say what it's made from when that's short ("Stone Blade + 8 Scarf Fragment"), so a fragged/upgraded item is clear
    const ins = inputsOf(best.r).filter(([i]) => i !== COIN);
    const from = ins.length && ins.length <= 3 ? ': ' + ins.map(([i, n]) => (n !== 1 ? fmtN(n) + '× ' : '') + nameOf(i)).join(' + ') : '';
    out.push(`<span class="cx-price craft" title="Cheapest recipe, buying every ingredient at today's prices">Make it for <b>${coins(best.c)}</b> <small>${esc(typeName(best.t) + from)}</small></span>`);
  }
  el.innerHTML = out.join('') || '<span class="muted">Not sold on the Bazaar or Auction House right now.</span>';
}
let npcSell = {};   // {id: coins an NPC pays}, from Hypixel's items list
// Coins for one of the recipe's output, buying every input; null when any input has no price.
function recipeCost(r) {
  let t = 0;
  for (const [i, n] of inputsOf(r)) { const p = priceOne(i); if (!p) return null; t += p.v * n; }
  return t / Math.max(1, r.out || 1);
}

let tab = null;   // the open tab, kept when moving to another item that has the same tab
function renderTab(id, which, lore) {
  tab = which;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === which);
  const p = $('#panel');
  if (which === 'get') {
    const list = recipesOf(id).slice();
    for (const w of wiki[id] || []) list.push(w);
    p.innerHTML = list.length ? grouped(list.map(r => [id, r]), false) : noSourceHTML(id, lore);
    if (!list.length && lore === undefined) loreFor(id).then(l => { if (current === id && tab === 'get') p.innerHTML = noSourceHTML(id, l); });
  } else if (which === 'use') {
    const u = usages.get(id) || [];
    p.innerHTML = u.length ? usesHTML(id, u) : '<p class="muted">Nothing uses this in a recipe.</p>';
  } else if (which === 'sells' || which === 'drops') {
    const list = (R.sold.get(id) || []);
    p.innerHTML = list.length ? `<div class="cx-sells">${list.map(([out, r]) => sellRow(out, r, which)).join('')}</div>` : '<p class="muted">Nothing listed.</p>';
  } else if (which === 'reforge') {
    p.innerHTML = `<p class="muted">Reforge stones that work on this item: what each gives at this item's rarity, and with a Recombobulator, plus the coins the Reforge Anvil charges.</p><div class="cx-reforges">` +
      (R.fits[id] || []).map(s => stoneHTML(s, id)).join('') + '</div>';
  } else if (which === 'stone') {
    p.innerHTML = stoneHTML(id, false);
  } else if (which === 'price') {
    p.innerHTML = '<div id="chart" class="cx-chart"><span class="muted">Loading a week of prices…</span></div>';
    priceHistory(id);
  }
}

// Recipes in sections by type (Crafting, Forge, NPC shop...), in TYPES order. showOut: say what each one makes.
function grouped(pairs, showOut) {
  const by = new Map();
  for (const pr of pairs) { const t = pr[1].type; if (!by.has(t)) by.set(t, []); by.get(t).push(pr); }
  const keys = [...by.keys()].sort((a, b) => typeOrder(a) - typeOrder(b));
  return keys.map(t => `<section class="cx-rgroup"><h3>${typeIcon(t)} ${esc(typeName(t))} <small>${by.get(t).length}</small></h3>
    <div class="cx-recipes">${by.get(t).map(([out, r]) => recipeHTML(out, r, showOut)).join('')}</div></section>`).join('');
}
// The "Used in" tab: type filter chips, then the recipes; past 60 a compact list instead of full recipe cards.
function usesHTML(id, list) {
  const types = [...new Set(list.map(x => x[1].type))].sort((a, b) => typeOrder(a) - typeOrder(b));
  const f = usesFilter && types.includes(usesFilter) ? usesFilter : 'all';
  const shownList = list.filter(x => f === 'all' || x[1].type === f);
  shownList.sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])));
  const bar = types.length > 1 ? `<div class="cx-chips small">${['all', ...types].map(t => `<button class="chip ${t === f ? 'on' : ''}" data-uf="${t}">${t === 'all' ? 'All' : esc(typeName(t))}<small>${t === 'all' ? list.length : list.filter(x => x[1].type === t).length}</small></button>`).join('')}</div>` : '';
  const many = shownList.length > 60;
  return bar + (many
    ? `<div class="cx-uselist">${shownList.map(([out, r]) => `${link(out, `<span class="cx-use">${icon(out, 28)}<span>${named(out)}<small>${esc(typeName(r.type))} · needs ${fmtN(qtyIn(r, id))}</small></span></span>`)}`).join('')}</div>`
    : grouped(shownList, true));
}
let usesFilter = 'all';
// How many of `id` a recipe takes (including star / gem slot extras).
function qtyIn(r, id) {
  let n = 0;
  for (const [i, c] of inputsOf(r)) if (i === id) n += c;
  if (!n && r.type === 'stars') for (const l of r.levels || []) for (const [i, c] of l[1] || []) if (i === id) n += c;
  if (!n && r.type === 'gemslots') for (const v of Object.values(r.slots || {})) for (const [i, c] of v) if (i === id) n += c;
  return n;
}

// "📍 Hub 12, 70, -30" for an NPC or mob.
function where(placeId, kind) {
  const p = kind === 'npc' ? R.npcs[placeId] : R.mobs[placeId];
  if (!p) return '';
  const isl = islandName(p.island);
  const xyz = p.x != null ? ` <span class="cx-xyz" title="Coordinates">${p.x}, ${p.y != null ? p.y + ', ' : ''}${p.z}</span>` : '';
  return isl || xyz ? `<span class="cx-where">📍 ${esc(isl)}${xyz}</span>` : '';
}
function islandName(k) {
  if (!k) return '';
  const v = R.islands && R.islands[k];
  return typeof v === 'string' ? v : v && v.name ? v.name : U.pretty(k);
}
const dur = s => s ? U.dur(s) : '';
// "Level 50 · 300 coins · 120 Combat XP" for a mob (drop cards and the mob page's Where box).
const mobStats = m => [m.level && 'Level ' + m.level, m.coins && U.num(m.coins) + ' coins',
  m.combat_xp && U.num(m.combat_xp) + ' Combat XP', m.fishing_xp && U.num(m.fishing_xp) + ' Fishing XP'].filter(Boolean).join(' · ');

/* extract_recipes.py (mod 1.26.0) merges the wiki types into recipes.json with shorter field names; read both shapes. */
const WIKI_ALIAS = { avg_chance: 'chance', overall_chance: 'chance', spawn_chance: 'chance', needs_adjacent: 'adj', growth_surface: 'surface', factory_level: 'level', yearly_stock: 'stock' };
function wikiShape(r) {
  if (r.src !== 'wiki' || r._n) return r;
  const o = Object.assign({ _n: 1 }, r);
  for (const [k, v] of Object.entries(WIKI_ALIAS)) if (o[k] === undefined && r[v] !== undefined) o[k] = r[v];
  if (o.amount === undefined && r.out > 1) o.amount = String(r.out);
  if (typeof o.yearly_stock === 'string') o.yearly_stock = o.yearly_stock.trim();
  return o;
}
// One recipe card. Each type has its own layout; every card can add "Requires..." and the ingredient cost.
function recipeHTML(out, r, showOut) {
  r = wikiShape(r);
  const head = showOut ? `<div class="cx-rout">${link(out, `${icon(out, 28)} ${named(out)}`)}${r.out > 1 ? ` <b>×${r.out}</b>` : ''}</div>` : '';
  const ins = inputsOf(r);
  const cost = iron() ? null : recipeCost(r);
  const costHTML = cost !== null && cost > 0 && r.type !== 'drop' ? `<div class="cx-cost">≈ ${coins(cost * (r.out || 1))} coins of ingredients${r.out > 1 ? ` (${coins(cost)} each)` : ''}</div>` : '';
  const req = r.req ? `<div class="cx-req">${r.type === 'npc' ? '🔒 To unlock: ' : 'Requires '}${esc(r.req)}</div>` : '';
  let body = '';
  switch (r.type) {
    case 'craft':
      body = `<div class="cx-craft"><div class="cx-grid">${(r.grid || Array(9).fill('')).map(c => {
        const s = stack(c);
        return s ? link(s[0], `<span class="cx-slot" title="${esc(nameOf(s[0]))}">${icon(s[0], 32)}${s[1] > 1 ? `<i>${fmtN(s[1])}</i>` : ''}</span>`) : '<span class="cx-slot"></span>';
      }).join('')}</div><span class="cx-arrow">→</span>${link(out, `<span class="cx-slot big">${icon(out, 40)}${r.out > 1 ? `<i>${r.out}</i>` : ''}</span>`)}</div>
      ${r.supercraft === false ? '<div class="cx-note">Can\'t be supercrafted.</div>' : ''}${/^[A-Z0-9_-]+$/.test(out) ? `<button class="btn cx-recipecmd" data-id="${esc(out)}" title="Copies /recipe ${esc(out)}: paste it in Hypixel chat to open the craft menu. In the mod: the + under the result, or C over the item">＋ Copy /recipe</button>` : ''}<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n, { priced: true, always: true })).join('')}</div>`;
      break;
    case 'forge': case 'kat':
      body = `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n, { priced: true })).join('')}</div>
        ${r.time ? `<div class="cx-time">⏱ ${dur(r.time)}${r.type === 'forge' ? ' in the Forge' : ' with Kat'}</div>` : ''}`;
      break;
    case 'npc': case 'skymart':
      body = `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n)).join('')}</div>
        ${r.npc ? `<div class="cx-from">from ${link(r.npc, named(r.npc))} ${where(r.npc, 'npc')}</div>` : r.type === 'skymart' ? '<div class="cx-from">SkyMart on the Garden (Sam)</div>' : ''}`;
      break;
    case 'drop': {
      const m = R.mobs[r.mobId] || {};
      const stats = mobStats(m);
      body = `<div class="cx-drop">${r.mobId ? link(r.mobId, `${icon(r.mobId, 28)} ${named(r.mobId)}`) : esc(r.mob || '')}
        ${r.chance ? `<span class="cx-chance">${esc(r.chance)}</span>` : ''}${r.out > 1 ? ` <b>×${r.out}</b>` : ''}</div>
        ${where(r.mobId, 'mob')}${stats ? `<div class="cx-note">${esc(stats)}</div>` : ''}${m.req && m.req.length ? `<div class="cx-req">Needs ${esc([].concat(m.req).join(', '))}</div>` : ''}
        ${r.src === 'wiki' && r.url ? `<div class="cx-note">From the wiki's drop table, before Magic Find. <a href="${esc(r.url)}" target="_blank" rel="noopener" class="cx-src">wiki ↗</a></div>` : ''}`;
      break;
    }
    case 'trade': case 'anvil': case 'rune': case 'furnace':
      body = `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n, { priced: true, always: r.type !== 'trade' })).join('')}</div>
        <div class="cx-note">${{ trade: 'Trade it in the trades menu.', anvil: 'Combine two in an Anvil.', rune: 'Fuse two at the Runic Pedestal.', furnace: 'Smelt in a furnace.' }[r.type]}${r.min ? ` Trade ${r.min}–${r.max || r.min} at a time.` : ''}</div>`;
      break;
    case 'stars': {
      const ess = r.essence || (ins[0] && ins[0][0]);
      let total = 0;
      body = `<table class="cx-table"><tr><th>Star</th><th>${ess ? link(ess, named(ess)) : 'Essence'}</th><th>Also</th><th>Total essence</th></tr>${(r.levels || []).map((l, i) => {
        total += l[0];
        return `<tr><td>${'✪'.repeat(i + 1)}</td><td>${U.num(l[0])}</td><td>${(l[1] || []).map(([id, n]) => id === COIN ? coins(n) + ' coins' : stackHTML(id, n)).join(' ') || '—'}</td><td>${U.num(total)}</td></tr>`;
      }).join('')}</table><div class="cx-note">Upgrade at an Essence shop / the anvil in the Dungeon Hub.</div>`;
      break;
    }
    case 'gemslots':
      body = `<table class="cx-table"><tr><th>Slot</th><th>Unlock cost</th></tr>${Object.entries(r.slots || {}).map(([s, c]) =>
        `<tr><td>${esc(U.pretty(s.replace(/_\d+$/, '')))}</td><td>${c.length ? c.map(([id, n]) => id === COIN ? coins(n) + ' coins' : stackHTML(id, n, { always: true })).join(' ') : '<span class="muted">Free / unlocked</span>'}</td></tr>`).join('')}</table>`;
      break;
    case 'mine': {
      const b = (R.blocks || {})[r.block] || {};
      body = `<div class="cx-note"><b>${esc(b.name || U.pretty(r.block || ''))}</b>${b.power ? ` · Breaking Power ${b.power}` : ''}${b.strength ? ` · Block Strength ${U.num(b.strength)}` : ''}</div>
        ${(b.where || b.islands || []).length ? `<div class="cx-where">📍 ${esc((b.where || b.islands).map(islandName).join(', '))}</div>` : ''}`;
      break;
    }
    case 'perk': {
      // essence shops link to the essence; event shops (shop: "Spooky Festival") are just a name
      const shop = !r.shop ? 'Shop' : known(r.shop) ? link(r.shop, named(r.shop)) + ' shop' : esc(r.shop) + ' shop';
      body = `<div class="cx-note">${shop} perk, ${(r.levels || []).length} level${(r.levels || []).length === 1 ? '' : 's'}: ${(r.levels || []).map(n => U.num(n)).join(' / ')} (${U.num((r.levels || []).reduce((a, b) => a + b, 0))} in all)</div>`;
      break;
    }
    case 'dungeon_chest':
      body = `<div class="cx-drop"><b>${esc(r.floor || '')}</b> ${esc(r.chest || '')} chest${r.amount && r.amount !== '1' ? ` <b>×${esc(r.amount)}</b>` : ''}
        ${r.avg_chance ? `<span class="cx-chance" title="Average chance per run">${esc(r.avg_chance)}</span>` : ''}</div>
        <div class="cx-note">${r.cost ? 'Opening costs ' + coins(+r.cost) + ' coins.' : 'Free to open.'}${wikiSrc(r.type)}</div>`;
      break;
    case 'kuudra_chest':
      body = `<div class="cx-drop"><b>${esc(r.tier || '')}</b> tier, ${r.chest === 'paid' ? 'paid chest (needs a Kuudra Key)' : 'free chest'}${r.amount && r.amount !== '1' ? ` <b>×${esc(r.amount)}</b>` : ''}
        ${r.chance ? `<span class="cx-chance">${esc(r.chance)}</span>` : ''}</div>${r.slot ? `<div class="cx-note">${esc(r.slot)}${wikiSrc(r.type)}</div>` : `<div class="cx-note">${wikiSrc(r.type)}</div>`}`;
      break;
    case 'dark_auction':
      body = `<div class="cx-drop">Dark Auction${r.overall_chance ? ` <span class="cx-chance" title="Chance it's in a given auction">${esc(r.overall_chance)}</span>` : ''}</div>
        <div class="cx-note">${r.min_bid ? 'Starting bid ' + esc(r.min_bid) + ' coins.' : ''}${wikiSrc(r.type)}</div>`;
      break;
    case 'greenhouse_mutation':
      body = `<div class="cx-note">Grows next to: ${esc((r.needs_adjacent || []).join(', ') || '?')}</div>
        ${(r.growth_surface || []).length ? `<div class="cx-note">On: ${esc(r.growth_surface.join(', '))}</div>` : ''}
        ${r.spawn_chance ? `<div><span class="cx-chance">${esc(r.spawn_chance)} a cycle</span></div>` : ''}<a href="../greenhouse/">Plan it in the Greenhouse Planner →</a>`;
      break;
    case 'brewing':
      body = `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n)).join('')}</div><div class="cx-note">Brewing stand: add the ingredient to the base potion.${wikiSrc(r.type)}</div>
        ${r.unlock ? `<div class="cx-req">Unlocked at ${esc(r.unlock)}</div>` : ''}`;
      break;
    case 'chocolate_shop':
      body = `<div class="cx-note">Hoppity's Chocolate Factory shop: <b>${esc(r.chocolate || '?')}</b> chocolate${r.factory_level ? `, factory level ${esc(r.factory_level)}` : ''}${r.yearly_stock ? `, ${esc(r.yearly_stock)} a year` : ''}.</div>
        ${(r.also_costs || []).length ? `<div class="cx-note">Also: ${esc(r.also_costs.join(', '))}</div>` : ''}`;
      break;
    case 'faction_rabbit':
      body = `<div class="cx-note">Found during Hoppity's Hunt${r.faction ? ` (${esc(r.faction)} faction` : ''}${r.rarity ? `, ${esc(r.rarity)})` : r.faction ? ')' : ''}.${wikiSrc('chocolate_factory')}</div>`;
      break;
    case 'anvil_combine': case 'rune_fusion': case 'smelting':
      body = `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n, { priced: true, always: true })).join('')}</div>
        <div class="cx-note">${{ anvil_combine: 'Combine two in an Anvil.', rune_fusion: 'Fuse two at the Runic Pedestal.', smelting: 'Smelt in a furnace.' }[r.type]}</div>`;
      break;
    case 'wiki':
      body = `<div class="cx-note">${esc(r.text || r.how || '')}</div>${ins.length ? `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n)).join('')}</div>` : ''}
        ${r.chance ? `<div class="cx-chance">${esc(r.chance)}</div>` : ''}${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">Wiki ↗</a>` : ''}`;
      break;
    default:
      body = `<div class="cx-ins">${ins.map(([i, n]) => stackHTML(i, n)).join('')}</div>`;
  }
  return `<div class="cx-recipe">${head}${body}${req}${costHTML}</div>`;
}
// One row of an NPC's Sells tab (with its price) or a mob's Drops tab (with the chance).
function sellRow(out, r, which) {
  const ins = inputsOf(r);
  return link(out, `<span class="cx-sell">${icon(out, 28)}<span>${named(out)}${r.out > 1 ? ` ×${r.out}` : ''}
    <small>${which === 'drops' ? esc(r.chance || '') : ins.map(([i, n]) => i === COIN ? coins(n) + ' coins' : fmtN(n) + '× ' + esc(nameOf(i))).join(', ')}</small></span></span>`);
}
const RARITY_ORDER = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE'];
/** A reforge stone. With forItem, only the stats at that item's rarity and one up (recombobulated), and what it costs. */
function stoneHTML(stone, forItem) {
  const s = R.reforges[stone];
  if (!s) return '';
  const rar = Object.keys(s.stats || {});
  const row = r => Object.entries(s.stats[r] || {}).map(([k, v]) => `+${v} ${U.pretty(k)}`).join(', ');
  const cost = r => (s.cost && s.cost[r] ? `<span class="cx-rcost">${coins(s.cost[r])} coins</span>` : '');
  const rname = r => `<span style="color:${U.MC[RARITY_COL[r]] || U.MC.f}">${U.pretty(r)}</span>`;
  const head = `<div class="cx-stonehead">${link(stone, `${icon(stone, 28)} ${named(stone)}`)}<span class="cx-arrow">→</span><b>${esc(s.name || '')}</b>
    <span class="muted">${esc(String(s.types || '').split('/').map(t => { t = U.pretty(t); return t.charAt(0).toUpperCase() + t.slice(1); }).join(' / '))}</span></div>`;
  let body;
  if (forItem) {
    const e = byId.get(forItem);
    const r0 = e && RARITY_ORDER.includes(e[3]) ? e[3] : null;
    const r1 = r0 ? RARITY_ORDER[RARITY_ORDER.indexOf(r0) + 1] : null;
    const lines = [];
    if (r0 && s.stats[r0]) lines.push(`<div class="cx-rline">${rname(r0)}: ${esc(row(r0)) || '<span class="muted">no stats</span>'} ${cost(r0)}</div>`);
    if (r1 && s.stats[r1]) lines.push(`<div class="cx-rline muted-ish">With a Recombobulator (${rname(r1)}): ${esc(row(r1))} ${cost(r1)}</div>`);
    if (!lines.length && rar.length) lines.push(`<div class="cx-rline">${rname(rar[rar.length - 1])}: ${esc(row(rar[rar.length - 1]))}</div>`);
    body = lines.join('');
  } else {
    body = `<table class="cx-table"><tr><th>Rarity</th><th>Stats</th><th>Cost</th></tr>${rar.map(r => `<tr><td>${rname(r)}</td><td>${esc(row(r))}</td><td>${s.cost && s.cost[r] ? coins(s.cost[r]) : ''}</td></tr>`).join('')}</table>`;
  }
  return `<div class="cx-recipe cx-stone">${head}${s.ability ? `<div class="cx-note">${U.mcText(s.ability)}</div>` : ''}${body}</div>`;
}
// "How to get it" for an item with no recipe: a best guess from its type, plus any source lines in its tooltip.
function noSourceHTML(id, lore) {
  const e = byId.get(id);
  const lines = (lore && lore.lore || []).map(U.plain);
  // NEU's own tooltips sometimes list sources ("Sources:" on books, "Found in", "Obtained from"...)
  const hints = [];
  const si = lines.findIndex(l => /^Sources?:/i.test(l.trim()));
  if (si >= 0) for (let i = si + 1; i < lines.length && lines[i].trim().startsWith('-'); i++) hints.push(lines[i].trim().replace(/^-\s*/, ''));
  for (const l of lines) if (/(found in|obtained|dropped by|purchas|rewarded|reward from|caught|bought from)/i.test(l) && !hints.includes(l.trim())) hints.push(l.trim());
  const label = e && e[5] === 'cosmetic' ? iron() ? 'Shop or event only' : 'Shop, event or Auction House only' :
    e && e[5] === 'book' ? `Enchanting table, experiments${iron() ? '' : ', the Bazaar'} or drops (see the tooltip)` : 'Source unknown in the item data';
  return `<div class="cx-recipe"><b>${esc(label)}</b>
    ${hints.length ? `<ul class="cx-hints">${hints.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    <div class="cx-note">NEU's data has no recipe for this. Check the wiki link at the top for more.</div></div>`;
}
// NPC / mob pages: the Where box, with a "Show the way" link to the clan map's route finder for NPCs.
function renderSide(id) {
  const out = [];
  const n = R.npcs[id], m = R.mobs[id];
  if (n || m) {
    const p = n || m;
    out.push(`<div class="cx-box"><h4>Where</h4>${where(id, n ? 'npc' : 'mob') || '<span class="muted">Not listed.</span>'}
      ${m ? `<div class="cx-note">${mobStats(m)}</div>` : ''}
      ${n && n.island && n.name ? `<a href="../map/?to=${encodeURIComponent(n.name)}">Show the way on the map →</a>`
        : p.island ? `<a href="../map/">Open the clan map →</a>` : ''}</div>`);
  }
  $('#side').innerHTML = out.join('');
}

/* coflnet price history: a small SVG line chart (average per point) */
const SIX_HOURS = 6 * 3600e3;
async function priceHistory(id) {
  const el = $('#chart');
  const bz = bazaar && bazaar[bzId(id)];
  const url = bz ? `https://sky.coflnet.com/api/bazaar/${encodeURIComponent(bzId(id))}/history/week`
    : `https://sky.coflnet.com/api/item/price/${encodeURIComponent(id)}/history/week`;
  try {
    const j = await getJSON(url);
    if (current !== id || !$('#chart')) return;
    const pts = j.map(p => ({ t: Date.parse(p.timestamp || p.time), v: bz ? p.buy : p.avg, lo: bz ? p.sell : p.min }))
      .filter(p => p.v > 0 && isFinite(p.t)).sort((a, b) => a.t - b.t);
    if (!bz) {   // auction sales are lumpy hour to hour: show 6-hour blocks (median average sale, cheapest sale)
      const blocks = new Map();
      for (const p of pts) { const k = Math.floor(p.t / SIX_HOURS); if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(p); }
      pts.length = 0;
      for (const [k, list] of blocks) {
        const v = list.map(p => p.v).sort((a, b) => a - b);
        pts.push({ t: k * SIX_HOURS + SIX_HOURS / 2, v: v[Math.floor(v.length / 2)], lo: Math.min(...list.map(p => p.lo || p.v)) });
      }
      pts.sort((a, b) => a.t - b.t);
    }
    if (pts.length < 2) { el.innerHTML = '<span class="muted">No sales in the last week.</span>'; return; }
    const W = 640, H = 200, P = 34;   // SVG size and the left margin for the price labels
    // The y range skips the top and bottom 2% so one silly sale doesn't flatten the whole line.
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const vs = pts.flatMap(p => [p.v, p.lo]).filter(v => v > 0).sort((a, b) => a - b);
    const lo = vs[Math.floor(vs.length * 0.02)], hi = vs[Math.floor(vs.length * 0.98)] || vs[vs.length - 1];
    const x = t => P + (t - t0) / (t1 - t0 || 1) * (W - P - 6);
    const y = v => H - 18 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1) * (H - 30);
    const path = k => pts.filter(p => p[k] > 0).map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p[k]).toFixed(1)).join(' ');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="cx-svg" role="img" aria-label="Price over the last week">
      <text x="2" y="${y(hi) + 4}">${coins(hi)}</text><text x="2" y="${y(lo) + 4}">${coins(lo)}</text>
      <line x1="${P}" x2="${W}" y1="${y(hi)}" y2="${y(hi)}" class="grid"/><line x1="${P}" x2="${W}" y1="${y(lo)}" y2="${y(lo)}" class="grid"/>
      <path d="${path('lo')}" class="lo"/><path d="${path('v')}" class="hi"/></svg>
      <div class="cx-note">${bz ? '<span class="k hi"></span> instant buy · <span class="k lo"></span> instant sell' : '<span class="k hi"></span> typical sale · <span class="k lo"></span> cheapest sale (6-hour blocks)'} · last 7 days (sky.coflnet.com)</div>`;
  } catch {
    if ($('#chart')) $('#chart').innerHTML = '<span class="muted">Couldn\'t load price history right now.</span>';
  }
}

/* ---------------- routing + events ---------------- */
// Does the Codex have a page for this id?
const known = id => byId.has(id) || recipesOf(id).length || usages.has(id) || wiki[id];
// Show whatever the address asks for: ?set= / ?item= become #SET:ID / #ID, lower-case ids are fixed, renamed ids
// are sent on to their new page (data/renames.json), anything else shows the browse list.
function route() {
  const qp = new URLSearchParams(location.search);
  if (qp.get('set')) history.replaceState(null, '', location.pathname + '#SET:' + encodeURIComponent(qp.get('set').toUpperCase()));
  else if (qp.get('item')) { const id = qp.get('item').toUpperCase(); history.replaceState(null, '', location.pathname + '#' + encodeURIComponent(id)); }
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)).trim(); } catch { /* bad % escape: show the list */ }
  // typed links like #hyperion or #ender_pearl
  if (id && !known(id) && known(id.toUpperCase())) { history.replaceState(null, '', location.pathname + location.search + '#' + encodeURIComponent(id.toUpperCase())); id = id.toUpperCase(); }
  const was = id && !known(id) && (renamed[id] || renamed[id.toUpperCase()]);
  if (was && known(was)) {
    history.replaceState(null, '', location.pathname + location.search + '#' + encodeURIComponent(was));
    toast(id.toUpperCase() + ' was renamed: showing ' + ((byId.get(was) || [])[1] || was) + '.');
    id = was;
  }
  if (id && known(id)) { tab = null; usesFilter = 'all'; showItem(id); scrollTo(0, 0); return; }
  current = null;
  document.title = 'ACE Codex · every SkyBlock item · ACE Hypixel';
  $('#item').hidden = true;
  $('#browse').hidden = false;
  renderBrowse();
}
// Search box (typing waits 120 ms), "/" to search, shelves, Show more, and the buttons on item pages.
function bind() {
  let t;
  $('#q').addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { shown = PAGE; if (current) location.hash = ''; else renderBrowse(); }, 120);
  });
  $('#q').addEventListener('keydown', e => {
    if (e.key === 'Enter') { const r = search()[0]; if (r) location.hash = encodeURIComponent(r[0]); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement !== $('#q') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  });
  $('#groups').addEventListener('click', e => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    group = b.dataset.g; shown = PAGE; renderBrowse();
  });
  $('#more').addEventListener('click', () => { shown += PAGE * 2; renderBrowse(); });
  $('#item').addEventListener('click', e => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { renderTab(current, tb.dataset.tab); return; }
    const uf = e.target.closest('[data-uf]');
    if (uf) { usesFilter = uf.dataset.uf; renderTab(current, 'use'); return; }
    if (e.target.id === 'addPlan') {
      const qty = Math.max(1, parseInt($('#planQty').value, 10) || 1);
      location.href = '../ironman/?item=' + encodeURIComponent(current) + '&qty=' + qty;
      return;
    }
    if (e.target.classList && e.target.classList.contains('cx-recipecmd')) {
      const cmd = '/recipe ' + e.target.dataset.id;
      (navigator.clipboard ? navigator.clipboard.writeText(cmd) : Promise.reject()).then(() => toast('Copied ' + cmd + ': paste it in Hypixel chat.'), () => toast(cmd));
      return;
    }
    if (e.target.id === 'copyLink') {
      const url = location.origin + location.pathname + '#' + encodeURIComponent(current);
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Link copied.'), () => toast(url));
    }
  });
  window.addEventListener('hashchange', route);
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3000); }

// Load everything: icons list (no wait), then the index, recipes, renames and armour sets together; wiki.json and
// NPC sell prices arrive later and redraw what's open.
async function start() {
  bind();
  fetch('../icons/index.json').then(r => r.ok ? r.json() : []).catch(() => []).then(l => { localIcons = new Set(l); });
  try {
    const [idx, rec, ren, sets] = await Promise.all([getJSON('../data/codex/index.json'), getJSON('../data/recipes.json'),
      getJSON('../data/renames.json').catch(() => null), getJSON('../data/armor_sets.json').catch(() => null)]);
    for (const [o, v] of Object.entries((ren && ren.ids) || {})) renamed[o] = Array.isArray(v) ? v[0] : v;
    Sets.load(sets);
    IDX = idx.items.concat(Sets.rows(norm));
    for (const r of IDX) byId.set(r[0], r);
    R = rec;
    R.npcs = R.npcs || {}; R.mobs = R.mobs || {}; R.reforges = R.reforges || {}; R.fits = R.fits || {}; R.items = R.items || {};
    // NPCs and mobs in the item list that recipes.json has no place for (Duncan, Odawa, mayor mobs...) still get
    // an NPC / mob page (Sells / Drops tabs) instead of an item page with a price chart and "Add to craft plan".
    for (const r of IDX) {
      if (r[5] === 'npc' && !R.npcs[r[0]]) R.npcs[r[0]] = {};
      if (r[5] === 'mob' && !R.mobs[r[0]]) R.mobs[r[0]] = {};
    }
    // what each NPC sells / each mob drops
    R.sold = new Map();
    for (const [out, list] of Object.entries(R.items)) for (const r of list) {
      const k = r.npc || r.mobId;
      if (!k) continue;
      if (!R.sold.has(k)) R.sold.set(k, []);
      R.sold.get(k).push([out, r]);
    }
    buildUsages();
  } catch (err) {
    $('#status').textContent = "Couldn't load the Codex data. Try refreshing. (" + err.message + ')';
    return;
  }
  getJSON('../data/codex/wiki.json').then(j => { addWiki(j); if (current) route(); else renderBrowse(); }).catch(() => {});
  // NPC sell prices come from Hypixel's public item list
  U.hypixel('/v2/resources/skyblock/items').then(j => {
    for (const i of j.items || []) if (i.npc_sell_price) npcSell[i.id] = i.npc_sell_price;
    if (current) renderPrices(current);
  }).catch(() => {});
  $('#status').hidden = true;
  route();
  Craft.mode.switcher($('#modeSwitch'), () => { loadPrices(); if (current) showItem(current); });
  loadPrices();
  setInterval(loadPrices, 5 * 60e3);
}
start();
