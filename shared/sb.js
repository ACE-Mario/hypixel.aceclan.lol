'use strict';
/* Shared helpers for the ACE Hypixel tools, loaded by every page as shared/sb.js?v=<date> (bump the date on every
   page when this changes, so browsers don't keep the old copy).
   - SB: the SkyBlock calendar (dates, clock) for the event timers and anything time-based.
   - U: formatting, Minecraft colours / lore symbols, localStorage helpers, the login (Minecraft name + profile kept
     in this browser), Hypixel API calls through Jerry's key relay (no key is ever in the browser), the logged-in
     profile / garden / museum with a short cache, the "From your profile" bar, wardrobe + NBT inventory reading. */

const SB = (() => {
  // SkyBlock calendar: Year 1, Early Spring 1st began at this unix time.
  const EPOCH = 1560275700;
  const DAY = 1200;            // 20 real minutes
  const MONTH = DAY * 31;      // 10h 20m
  const YEAR = MONTH * 12;     // 124h
  const MONTHS = ['Early Spring', 'Spring', 'Late Spring', 'Early Summer', 'Summer', 'Late Summer',
    'Early Autumn', 'Autumn', 'Late Autumn', 'Early Winter', 'Winter', 'Late Winter'];

  const now = () => Date.now() / 1000;

  /** SkyBlock date for a unix time (seconds). month is 0-based, day 1-based. */
  function date(t = now()) {
    const e = t - EPOCH;
    const yi = Math.floor(e / YEAR);
    let r = e - yi * YEAR;
    const month = Math.floor(r / MONTH); r -= month * MONTH;
    const di = Math.floor(r / DAY); r -= di * DAY;
    const mins = Math.floor(r / DAY * 1440);
    return { year: yi + 1, month, day: di + 1, hour: Math.floor(mins / 60), minute: mins % 60, monthName: MONTHS[month] };
  }

  /** Unix time (seconds) of a SkyBlock moment. year 1-based, month 0-based, day 1-based, hour 0-24. */
  function at(year, month, day, hour = 0) {
    return EPOCH + (year - 1) * YEAR + month * MONTH + (day - 1) * DAY + hour / 24 * DAY;
  }

  // 1st 2nd 3rd 4th ... 11th 12th 13th ... 21st. The (n % 100 >> 3 ^ 1) part is 0 for 8-15 (so 11-13 get "th"),
  // otherwise the last digit picks st/nd/rd.
  const ordinal = n => n + ([, 'st', 'nd', 'rd'][(n % 100 >> 3 ^ 1) && n % 10] || 'th');
  const fmtDate = d => `${d.monthName} ${ordinal(d.day)}`;
  // The in-game clock moves in 10-minute steps, so show it the same way ("6:40am").
  function fmtClock(d) {
    const h = d.hour % 12 || 12;
    return `${h}:${String(d.minute - d.minute % 10).padStart(2, '0')}${d.hour < 12 ? 'am' : 'pm'}`;
  }

  return { EPOCH, DAY, MONTH, YEAR, MONTHS, now, date, at, ordinal, fmtDate, fmtClock };
})();

const U = (() => {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => (+n).toLocaleString(undefined, { maximumFractionDigits: 1 });
  /**
   * Short coin amount, the one format every page uses: 2.7, 950, 15.3k, 1.25M, 3B (negative amounts keep their sign).
   * Under 100 it keeps one decimal (cheap Bazaar items cost a few coins each), up to 10k it's whole coins.
   * `bad` is what an unknown amount (null, NaN, Infinity) shows as.
   */
  function coins(n, bad = '?') {
    if (n == null || !isFinite(n)) return bad;
    const s = n < 0 ? '-' : '', a = Math.abs(n);
    if (a >= 1e9) return s + (a / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    if (a >= 1e4) return s + (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return s + num(a < 100 ? a : Math.round(a));
  }
  // Minecraft colour codes (§0-§f) -> CSS, tuned a little for the dark page background.
  const MC = { 0: '#8a8a8a', 1: '#6b6bff', 2: '#3cc13c', 3: '#3cc1c1', 4: '#d94040', 5: '#c04ad0', 6: '#ffaa00', 7: '#aaaaaa',
    8: '#8a8a8a', 9: '#6f6fff', a: '#55ff55', b: '#55ffff', c: '#ff5555', d: '#ff55ff', e: '#ffff55', f: '#ffffff' };

  /** Countdown text: "2d 4h", "3h 12m", "4m 09s". */
  function countdown(sec) {
    sec = Math.max(0, Math.floor(sec));
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }
  /** Duration text: "1d 6h", "8h", "45m", "30s". */
  function dur(sec) {
    sec = Math.round(sec);
    if (sec < 60) return sec + 's';
    // Round to whole minutes first, so 59m 50s shows as "1h", not "60m".
    const t = Math.round(sec / 60), d = Math.floor(t / 1440), h = Math.floor(t % 1440 / 60), m = t % 60;
    return [d && d + 'd', h && h + 'h', m && m + 'm'].filter(Boolean).join(' ');
  }
  /** Local date/time for a unix time in seconds. */
  function when(t) {
    const d = new Date(t * 1000);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    const tomorrow = new Date(today.getTime() + 864e5).toDateString() === d.toDateString();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return 'today ' + time;
    if (tomorrow) return 'tomorrow ' + time;
    return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + time;
  }

  /** Render a name in its colour: (colourCode, text) */
  const named = (c, text) => `<span class="mc" style="color:${MC[c] || MC.f}">${esc(text)}</span>`;

  /** Render a Minecraft §-formatted string as coloured HTML. */
  /* Hypixel's 1.21 resource pack draws stat and mob-type icons as private-use characters (U+E000...), which no
     normal font has. Swap them for the classic SkyBlock symbols (❤ Health, ❈ Defense, ❁ Strength...); unknown ones go. */
  const PUA = {'\ue001':'⚔','\ue002':'๑','\ue003':'✎','\ue004':'✎','\ue005':'Ⓟ','\ue006':'❄','\ue007':'☠','\ue008':'❈','\ue009':'⚓','\ue00a':'☠','\ue00b':'⫽','\ue00c':'☂','\ue00d':'❁','\ue00e':'⛽','\ue00f':'▚','\ue010':'❤','\ue011':'❣','\ue012':'♨','\ue013':'✜','\ue014':'☄','\ue015':'⸕','\ue016':'▚','\ue017':'⇶','\ue018':'ൠ','\ue019':'ൠ','\ue01a':'✯','\ue01b':'❍','\ue01c':'✧','\ue01d':'⚶','\ue01e':'❁','\ue01f':'❤','\ue020':'ф','\ue021':'α','\ue022':'✦','\ue023':'∮','\ue024':'Ⓢ','\ue025':'⛃','\ue027':'❂','\ue028':'♨','\ue02a':'♔','\ue02b':'✿','\ue02c':'☣','\ue02d':'ᛷ','\ue02e':'⸙','\ue02f':'♦','\ue050':'❁','\ue051':'☘','\ue053':'☘','\ue054':'☘','\ue05b':'☘','\ue067':'⏣','\ue068':'⚚','\ue070':'✈','\ue071':'☮','\ue072':'⚓','\ue073':'♃','\ue074':'Ж','\ue075':'⚙','\ue076':'⚂','\ue077':'⌛','\ue078':'⊙','\ue079':'☃','\ue07a':'❄','\ue07b':'✰','\ue07c':'♨','\ue07d':'♆','\ue07e':'✿','\ue07f':'ൠ','\ue080':'⛨','\ue081':'☠','\ue082':'☽','\ue083':'⛏','\ue084':'༕','\ue085':'☠','\ue086':'⸙','\ue087':'☺','\ue088':'☁'};
  const sym = s => String(s || '').replace(/[\ue000-\uf8ff]/g, c => PUA[c] || '');
  // § codes: 0-9a-f set a colour (and end bold), l = bold, r = reset; k/m/n/o are ignored.
  function mcText(s) {
    let color = MC[7], bold = false, out = '';
    const parts = sym(s).replace(/Â/g, '').split(/§([0-9a-fk-or])/i);
    for (let i = 0; i < parts.length; i++) {
      if (i % 2) {
        const c = parts[i].toLowerCase();
        if (MC[c]) { color = MC[c]; bold = false; } else if (c === 'l') bold = true; else if (c === 'r') { color = MC[7]; bold = false; }
      } else if (parts[i]) {
        out += `<span style="color:${color}${bold ? ';font-weight:700' : ''}">${esc(parts[i])}</span>`;
      }
    }
    return out;
  }
  // Text without § codes (and with the lore symbols swapped in).
  const plain = s => sym(s).replace(/Â/g, '').replace(/§./g, '');

  // localStorage as JSON; a broken value or blocked storage gives the fallback instead of throwing.
  function readLS(key, fb) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fb; } catch { return fb; } }
  function writeLS(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }

  const pretty = id => id.split(/[_;]/).map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
  const roman = n => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'][n] || String(n);

  /** Kept for old callers: the site never holds a Hypixel key (the clan PC adds it), so this is always ''. */
  const apiKey = () => '';

  // Hypixel's public resources need no key. Leaving the key off those keeps them from using up the shared
  // key's rate limit (every visitor shares it) and skips the extra CORS preflight request a custom header causes.
  const PUBLIC = /^\/v2\/(resources\/|skyblock\/(bazaar|auctions|auctions_ended|firesales)(\?|$))/;

  // Paths that need a key go through the clan PC (jerry.aceclan.lol/mc/hypixel/...), which adds the key there,
  // caches answers for a minute and shares one request between visitors. There is no fallback key: a key in a
  // public file is public, so when the PC can't be reached the page says the PC is offline.
  const RELAY = 'https://jerry.aceclan.lol/mc/hypixel';
  const fail = (j, status) => Object.assign(new Error(j.cause || 'HTTP ' + status), { status });

  // Straight to api.hypixel.net (public endpoints only).
  async function direct(path, key) {
    const r = await fetch('https://api.hypixel.net' + path, { headers: key ? { 'API-Key': key } : {} });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw fail(j, r.status);
    return j;
  }

  /** GET a Hypixel API path (e.g. '/v2/counts'). Resolves to the JSON body. */
  async function hypixel(path, key) {
    if (key !== undefined || PUBLIC.test(path)) return direct(path, key || '');
    let r = null;
    try { r = await fetch(RELAY + path, { cache: 'no-store' }); } catch { /* PC or tunnel down */ }
    // 502 / 504 / 530 come from Cloudflare when the PC or its tunnel is down: that's "offline", not an API error.
    if (r && r.status !== 502 && r.status !== 504 && r.status !== 530) {
      const j = await r.json().catch(() => ({}));
      // The relay answers 503 + key "expired" when the PC's key has run out: same message as an expired key here.
      if (r.status === 503 && j.key === 'expired') throw fail(j, 403);
      if (!r.ok || j.success === false) throw fail(j, r.status);
      return j;
    }
    throw fail({ cause: "The clan PC that loads profile data is offline right now. Try again later." }, 503);
  }

  /* ---------- login (Minecraft name + SkyBlock profile, saved in this browser) ---------- */
  // LOGIN = {name, uuid, profileId, cuteName, mode}; SKIP = "don't send me to the login page" (also used by tests).
  const LOGIN = 'ace-hypixel.login.v1', SKIP = 'ace-hypixel.skiplogin';
  const login = () => readLS(LOGIN, null);
  function setLogin(v) {
    try { if (v) { localStorage.setItem(LOGIN, JSON.stringify(v)); localStorage.removeItem(SKIP); } else localStorage.removeItem(LOGIN); } catch { /* storage unavailable */ }
  }
  const skipped = () => { try { return !!localStorage.getItem(SKIP); } catch { return true; } };
  const skipLogin = () => { try { localStorage.setItem(SKIP, '1'); } catch { /* storage unavailable */ } };
  const avatar = (uuid, size = 32) => `https://crafthead.net/avatar/${encodeURIComponent(uuid)}/${size}`;
  const MODES = { ironman: '♲ Ironman', island: '☀ Stranded', bingo: 'Ⓑ Bingo' };

  /** Minecraft name -> { name, uuid } (uuid without dashes). Mojang's own API blocks browsers, so use mirrors. */
  async function lookupPlayer(name) {
    name = String(name).trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) throw new Error("That isn't a valid Minecraft name.");
    try {
      const j = await fetch('https://playerdb.co/api/player/minecraft/' + encodeURIComponent(name)).then(r => r.json());
      if (j.success && j.data && j.data.player) return { name: j.data.player.username, uuid: j.data.player.raw_id };
      if (j.code === 'minecraft.invalid_username') throw Object.assign(new Error('notfound'), { nf: true });
    } catch (e) { if (e.nf) throw new Error(`No Minecraft player is called "${name}".`); }
    const r = await fetch('https://api.ashcon.app/mojang/v2/user/' + encodeURIComponent(name));
    if (r.status === 404) throw new Error(`No Minecraft player is called "${name}".`);
    if (!r.ok) throw new Error('Could not look up that name right now. Try again in a moment.');
    const j = await r.json();
    return { name: j.username, uuid: j.uuid.replace(/-/g, '') };
  }
  /** SkyBlock profiles the player is still a member of. */
  async function skyblockProfiles(uuid) {
    const j = await hypixel('/v2/skyblock/profiles?uuid=' + encodeURIComponent(uuid));
    return (j.profiles || []).filter(p => {
      const m = p.members && p.members[uuid];
      return m && !(m.profile && m.profile.deletion_notice);
    });
  }

  /* ---------- the logged-in profile's data (cached for a few minutes per tab) ---------- */
  const CACHE_TTL = 5 * 60e3, memo = {}, inFlight = {};
  // One API answer, kept 5 minutes in memory and sessionStorage (so moving between tool pages doesn't ask again).
  // force = Refresh: always ask.
  async function cachedApi(key, path, force) {
    if (!force) {
      if (memo[key] && Date.now() - memo[key].t < CACHE_TTL) return memo[key];
      try { const c = JSON.parse(sessionStorage.getItem(key)); if (c && Date.now() - c.t < CACHE_TTL) return (memo[key] = c); } catch { /* none */ }
    }
    // Two parts of a page asking at once share one request instead of each spending the shared key.
    if (inFlight[key]) return inFlight[key];
    inFlight[key] = (async () => {
      try {
        const c = { t: Date.now(), j: await hypixel(path) };
        memo[key] = c;
        try { sessionStorage.setItem(key, JSON.stringify(c)); } catch { /* too big for sessionStorage: memory only */ }
        return c;
      } finally { delete inFlight[key]; }
    })();
    return inFlight[key];
  }
  /** { at, profile, member, login } for the logged-in profile, or null when not logged in. */
  async function myProfile(force = false) {
    const l = login(); if (!l) return null;
    const c = await cachedApi('ace-hypixel.p.' + l.profileId, '/v2/skyblock/profile?profile=' + encodeURIComponent(l.profileId), force);
    const p = c.j.profile;
    if (!p || !p.members || !p.members[l.uuid]) throw new Error(`Couldn't find ${l.name} on the ${l.cuteName} profile any more. Log in again to pick a profile.`);
    return { at: c.t, profile: p, member: p.members[l.uuid], login: l };
  }
  /** Garden data for the logged-in profile ({} when they have no Garden). */
  async function myGarden(force = false) {
    const l = login(); if (!l) return null;
    try {
      const c = await cachedApi('ace-hypixel.g.' + l.profileId, '/v2/skyblock/garden?profile=' + encodeURIComponent(l.profileId), force);
      return { at: c.t, garden: c.j.garden || {}, login: l };
    } catch (e) { if (e.status === 404) return { at: Date.now(), garden: {}, login: l }; throw e; }
  }
  /** Museum donations for the logged-in profile: { at, museum (this member's entry, or {}), login }. */
  async function myMuseum(force = false) {
    const l = login(); if (!l) return null;
    const c = await cachedApi('ace-hypixel.m.' + l.profileId, '/v2/skyblock/museum?profile=' + encodeURIComponent(l.profileId), force);
    return { at: c.t, museum: (c.j.members || {})[l.uuid] || {}, login: l };
  }
  // A friendly message for a failed profile load.
  const apiError = e => e.status === 403 ? "The clan's Hypixel API key has expired, so profile data can't load right now. It's been reported, so it should be back soon."
    : e.status === 429 ? 'Too many requests to Hypixel right now. Try Refresh in a minute.' : (e.message || 'Could not load profile data.');

  /**
   * Remembers a fingerprint of profile data per page so it's only applied again when it changes in game;
   * anything typed by hand stays until then. Returns true when `value` is new.
   */
  function changed(key, value) {
    const sig = JSON.stringify(value);
    const all = readLS('ace-hypixel.applied.v1', {});
    const k = (login() || {}).profileId + ':' + key;
    if (all[k] === sig) return false;
    all[k] = sig; writeLS('ace-hypixel.applied.v1', all);
    return true;
  }

  /**
   * A small "From your profile" bar. `apply(data, fresh)` uses the data and returns a short message;
   * `fresh` is true when the person pressed Refresh (apply everything again).
   */
  function profileBar(host, { what, load = myProfile, apply }) {
    if (!host) return;
    const l = login();
    const bar = document.createElement('div');
    bar.className = 'profile-bar';
    host.appendChild(bar);
    if (!l) {
      bar.innerHTML = `<span>Log in to fill in ${esc(what)} from your SkyBlock profile.</span> <a href="../?login">Log in</a>`;
      return;
    }
    bar.innerHTML = `<img src="${avatar(l.uuid, 24)}" alt="" width="20" height="20"><span class="pb-msg"></span><button type="button" class="btn ghost small">Refresh</button>`;
    const msg = bar.querySelector('.pb-msg'), btn = bar.querySelector('button');
    const run = async force => {
      btn.disabled = true; bar.classList.remove('bad');
      msg.textContent = `Loading ${what} from ${l.name} on ${l.cuteName}…`;
      try {
        const d = await load(force);
        const ago = Math.round((Date.now() - d.at) / 60000);
        msg.textContent = `${await apply(d, force)} · from ${l.name} on ${l.cuteName}, ${ago ? ago + 'm ago' : 'just now'}`;
      } catch (e) { bar.classList.add('bad'); msg.textContent = apiError(e); console.error(e); }
      btn.disabled = false;
    };
    btn.addEventListener('click', () => run(true));
    run(false);
  }

  /** Every saved armour and equipment set: since Hypixel's Loadouts update they're in member.loadout.armor / .equipment
      ({"3": {id: 3, HELMET: {data}, ...}}, without the set being worn); older profiles have inventory.wardrobe_contents. */
  function wardrobe(member) {
    const out = [], inv = (member && member.inventory) || {}, lo = (member && member.loadout) || {};
    if (inv.wardrobe_contents) out.push(inv.wardrobe_contents);
    for (const k of ['armor', 'equipment']) for (const set of Object.values(lo[k] || {}))
      if (set && typeof set === 'object') out.push(...Object.values(set).filter(x => x && x.data));
    return out;
  }
  /** Decode a gzip+base64 NBT inventory from the API into [{ id, count, name, lore, ea (ExtraAttributes), slot }].
      The array also carries .slots: how many slots the container has, empty ones included. */
  async function nbtItems(b64) {
    if (!b64 || typeof DecompressionStream === 'undefined') return [];
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const buf = new Uint8Array(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const dv = new DataView(buf.buffer), td = new TextDecoder();
    let o = 0;
    const str = () => { const n = dv.getUint16(o); o += 2; const s = td.decode(buf.subarray(o, o + n)); o += n; return s; };
    function tag(t) {
      switch (t) {
        case 1: return dv.getInt8(o++);
        case 2: { const v = dv.getInt16(o); o += 2; return v; }
        case 3: { const v = dv.getInt32(o); o += 4; return v; }
        case 4: { o += 8; return 0; }
        case 5: { const v = dv.getFloat32(o); o += 4; return v; }
        case 6: { const v = dv.getFloat64(o); o += 8; return v; }
        case 7: { const n = dv.getInt32(o); o += 4 + n; return null; }
        case 8: return str();
        case 9: { const et = dv.getInt8(o++), n = dv.getInt32(o); o += 4; const a = []; for (let i = 0; i < n; i++) a.push(tag(et)); return a; }
        case 10: { const c = {}; for (;;) { const tt = dv.getInt8(o++); if (!tt) return c; const k = str(); c[k] = tag(tt); } }
        case 11: { const n = dv.getInt32(o); o += 4 + 4 * n; return null; }
        case 12: { const n = dv.getInt32(o); o += 4 + 8 * n; return null; }
      }
      throw new Error('Unreadable item data');
    }
    // NBT: each tag is a type byte, a name (u16 length + UTF-8) and its value. Numbers we never need (longs, arrays)
    // are skipped over rather than read. The root is a compound whose "i" list holds one compound per slot.
    const rt = dv.getInt8(o++); str();
    const root = tag(rt);
    const out = [];
    out.slots = (root.i || []).length;   // every slot, empty ones too (the Sack of Sacks: your unlocked slots)
    (root.i || []).forEach((it, slot) => {
      const ea = it && it.tag && it.tag.ExtraAttributes;
      if (!ea || !ea.id) return;   // an empty slot (or a menu filler without a SkyBlock id)
      let id = ea.id;
      // Enchanted books are stored per enchant in recipe data (e.g. SHARPNESS;5)
      if (id === 'ENCHANTED_BOOK' && ea.enchantments) {
        const e = Object.entries(ea.enchantments);
        if (e.length === 1) id = e[0][0].toUpperCase() + ';' + e[0][1];
      }
      const d = it.tag.display || {};
      // slot = where it sits in the container, so pages like Storage can draw the grid the way the game does
      out.push({ id, count: it.Count || 1, name: d.Name, lore: d.Lore || [], ea, slot });
    });
    return out;
  }

  /** "Logged in as" chip in the top bar of every tool page. */
  function userChip() {
    const nav = document.querySelector('.sitebar nav, .nav nav');
    if (!nav || nav.querySelector('.user-chip')) return;
    const l = login();
    const home = document.documentElement.hasAttribute('data-hub') ? './' : '../';
    const a = document.createElement('a');
    a.className = 'user-chip';
    a.href = home + '?login';
    if (l) {
      a.title = 'Switch player or profile';
      a.innerHTML = `<img src="${avatar(l.uuid, 24)}" alt="" width="20" height="20"><span>${esc(l.name)}</span><small>${esc(l.cuteName)}${l.mode ? ' ' + esc((MODES[l.mode] || '').split(' ')[0]) : ''}</small>`;
    } else {
      a.textContent = 'Log in';
    }
    nav.prepend(a);
  }

  // First visit to a tool page: send people to the login page, then bring them back.
  // Pages that don't use your profile (data-nologin, like the Codex) never send you there.
  if (!document.documentElement.hasAttribute('data-hub') && !document.documentElement.hasAttribute('data-nologin') && !login() && !skipped()) {
    location.replace('../?next=' + encodeURIComponent(location.pathname + location.search));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', userChip); else userChip();

  return { esc, num, coins, MC, countdown, dur, when, named, mcText, plain, sym, readLS, writeLS, pretty, roman, apiKey, hypixel,
    login, setLogin, skipped, skipLogin, avatar, MODES, lookupPlayer, skyblockProfiles, userChip,
    myProfile, myGarden, myMuseum, apiError, changed, profileBar, nbtItems, wardrobe };
})();
