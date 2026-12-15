'use strict';
/* Max a stat: the one evaluator for data/max/<skill>.json (format in data/max/README.md).
   Pure functions, no DOM: the site's max/ page and node (scripts/test_max_engine.js) both use it, and the mod's
   MaxEngine.java copies it rule for rule. Change one, change the other. */
(function (root) {
  const SKILL_XP = [50, 175, 375, 675, 1175, 1925, 2925, 4425, 6425, 9925, 14925, 22425, 32425, 47425, 67425, 97425,
    147425, 222425, 322425, 522425, 822425, 1222425, 1722425, 2322425, 3022425, 3822425, 4722425, 5722425, 6822425,
    8022425, 9322425, 10722425, 12222425, 13822425, 15522425, 17322425, 19222425, 21222425, 23322425, 25522425,
    27822425, 30222425, 32722425, 35322425, 38072425, 40972425, 44072425, 47472425, 51172425, 55172425, 59472425,
    64072425, 68972425, 74172425, 79672425, 85472425, 91572425, 97972425, 104672425, 111672425];
  const cum = a => a.reduce((o, n) => (o.push((o.length ? o[o.length - 1] : 0) + n), o), []);
  const RUNE_XP = cum([50, 100, 125, 160, 200, 250, 315, 400, 500, 625, 785, 1000, 1250, 1600, 2000, 2465, 3125, 4000, 5000,
    6200, 7800, 9800, 12200, 15300, 19050]);
  const SOCIAL_XP = cum([50, 100, 150, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3750, 4500, 6000, 8000, 10000,
    12500, 15000, 20000, 25000, 30000, 35000, 40000, 50000]);
  const HOTM_XP = [0, 3000, 12000, 37000, 97000, 197000, 347000, 557000, 847000, 1247000];
  const HOTF_XP = [0, 3000, 12000, 37000, 97000, 197000, 347000, 547000];
  const RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
  const PHASES = ['Early', 'Mid', 'Late', 'End'];
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const tierOf = (xp, table) => table.filter(n => xp >= n).length;
  const pretty = s => String(s).toLowerCase().replace(/[_:;]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim();

  /** Pet level from XP (data/pets.json levels/offset/custom). */
  function petLevel(p, petData) {
    if (!petData) return null;
    const custom = (petData.custom || {})[p.type] || {};
    const max = custom.max || 100;
    const levels = petData.levels.slice(petData.offset[p.tier] || 0).concat(custom.levels || []);
    let level = 1, need = 0;
    for (let i = 0; i < max - 1 && i < levels.length; i++) { need += levels[i]; if ((p.exp || 0) >= need) level = i + 2; else break; }
    return level;
  }

  /**
   * Everything the conditions read, from raw API data.
   * raw = { member, profile, garden, museum, items: [{ id, count, ea }] or null when the inventory API is off,
   *         petData (data/pets.json), manual: ["statId/stepId", ...],
   *         perks: ["Luck of the Sea 2.0", ...] perks on now (mayor + minister), or null when the election couldn't load }
   */
  /** Perk names compared without case, colour codes or punctuation ("Luck of the Sea 2.0" = "luckofthesea20"). */
  const perkKey = s => String(s || '').replace(/\u00a7./g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  function buildCtx(raw) {
    const m = raw.member || {};
    const pd = m.player_data || {};
    const skills = {};
    for (const [k, v] of Object.entries(pd.experience || {})) {
      const s = k.replace(/^SKILL_/, '');
      skills[s] = tierOf(v, s === 'RUNECRAFTING' ? RUNE_XP : s === 'SOCIAL' ? SOCIAL_XP : SKILL_XP);
    }
    if (skills.FARMING !== undefined) {
      const cap = 50 + (((m.jacobs_contest || {}).perks || {}).farming_level_cap || 0);
      skills.FARMING = Math.min(skills.FARMING, cap);
    }
    const coll = {};
    for (const t of pd.unlocked_coll_tiers || []) {
      const i = t.lastIndexOf('_');
      const id = t.slice(0, i), n = +t.slice(i + 1);
      if (n > (coll[id] || 0)) coll[id] = n;
    }
    const slayer = {};
    for (const [k, v] of Object.entries(((m.slayer || {}).slayer_bosses) || {})) {
      const claimed = Object.keys(v.claimed_levels || {}).map(x => +((x.match(/^level_(\d+)/) || [])[1] || 0));
      slayer[k] = Math.max(0, ...claimed);
    }
    const dt = (m.dungeons || {}).dungeon_types || {};
    const floors = (dt.catacombs || {}).tier_completions || {}, master = (dt.master_catacombs || {}).tier_completions || {};
    const tx = ((m.skill_tree || {}).experience) || {};
    const pets = (((m.pets_data || {}).pets) || []).map(p => {
      let tier = p.tier;
      if (p.heldItem === 'PET_ITEM_TIER_BOOST') tier = RARITIES[Math.min(5, RARITIES.indexOf(p.tier) + 1)];
      return { type: p.type, tier, level: petLevel(p, raw.petData), held: p.heldItem || null };
    });
    let counts = null, eaList = null;
    if (raw.items) {
      counts = {}; eaList = [];
      for (const it of raw.items) {
        counts[it.id] = (counts[it.id] || 0) + (it.count || 1);
        if (it.ea) eaList.push({ id: it.id, ea: it.ea });
      }
    }
    // Sacks hold materials only, but they are "owned" too (always in the profile API, even with inventory API off).
    const sacks = ((m.inventory || {}).sacks_counts) || {};
    return {
      counts, eaList, sacks, skills, coll, slayer, floors, master, pets,
      hotm: tierOf(tx.mining || 0, HOTM_XP), hotf: tierOf(tx.foraging || 0, HOTF_XP),
      roots: { member: m, profile: raw.profile || {}, garden: raw.garden || {}, museum: raw.museum || {} },
      manual: new Set(raw.manual || []),
      perks: Array.isArray(raw.perks) ? new Set(raw.perks.map(perkKey)) : null,
    };
  }

  /* Path fixes, so data files can use the obvious spelling:
     - member.skill_tree.nodes.mining.X / .foraging.X read the ACTIVE loadout slot (nodes.mining_2 when
       selected_skill_tree_slot.mining = 2); member.mining_core.nodes.X (old HotM home) means the same.
     - a missing key is retried in lower case (attribute shard ids are lower case: attributes.stacks.mossy_box)
     - garden.crop_upgrades_levels is the README's old spelling of garden.crop_upgrade_levels */
  function fixPath(parts, ctx) {
    if (parts[0] === 'member' && parts[1] === 'mining_core' && parts[2] === 'nodes') parts = ['member', 'skill_tree', 'nodes', 'mining', ...parts.slice(3)];
    if (parts[0] === 'member' && parts[1] === 'skill_tree' && parts[2] === 'nodes' && /^(mining|foraging)$/.test(parts[3] || '')) {
      const st = ctx.roots.member.skill_tree || {};
      const slot = +((st.selected_skill_tree_slot || {})[parts[3]] || 1);
      const key = slot > 1 ? parts[3] + '_' + slot : parts[3];
      if ((st.nodes || {})[key]) parts = [...parts.slice(0, 3), key, ...parts.slice(4)];
    }
    if (parts[0] === 'garden' && parts[1] === 'crop_upgrades_levels') parts = ['garden', 'crop_upgrade_levels', ...parts.slice(2)];
    return parts;
  }

  /** Number at a dotted path ("member.a.b", "*" sums every child); true = 1, missing = 0. */
  function readPath(path, ctx) {
    const parts = fixPath(path.split('.'), ctx);
    const rootObj = ctx.roots[parts[0]];
    if (rootObj === undefined) return null;
    const walk = (o, i) => {
      if (o === undefined || o === null) return 0;
      if (i === parts.length) {
        if (typeof o === 'number') return o;
        if (typeof o === 'boolean') return o ? 1 : 0;
        if (typeof o === 'string') return o ? (isFinite(+o) ? +o : 1) : 0;
        if (Array.isArray(o)) return o.length;
        return Object.keys(o).length ? 1 : 0;
      }
      if (typeof o !== 'object') return 0;
      if (parts[i] === '*') return Object.values(o).reduce((s, v) => s + walk(v, i + 1), 0);
      return walk(o[parts[i]] !== undefined ? o[parts[i]] : o[parts[i].toLowerCase()], i + 1);
    };
    return walk(rootObj, 1);
  }

  /** Owned items (with ExtraAttributes) filtered by an `on` list. null when the inventory API is off. */
  function owned(on, ctx) {
    if (!ctx.eaList) return null;
    return on ? ctx.eaList.filter(x => on.includes(x.id)) : ctx.eaList;
  }

  /** The value of a condition (a number), or null when it can't be told. `key` names manual ticks. */
  function value(c, ctx, key) {
    if (!c) return null;
    if (c.any) {
      const v = c.any.map(x => value(x, ctx, key)).filter(x => x !== null);
      return v.length ? Math.max(...v) : null;
    }
    if (c.all) {
      // passes only when every part passes its own min: report 1/0 (null if any part can't be told and none failed)
      let unknown = false;
      for (const x of c.all) {
        const v = value(x, ctx, key);
        if (v === null) unknown = true; else if (v < (x.min === undefined ? 1 : x.min)) return 0;
      }
      return unknown ? null : 1;
    }
    if (c.item) {
      let n = 0;
      for (const id of c.item) n += ctx.sacks[id] || 0;
      if (ctx.counts) for (const id of c.item) n += ctx.counts[id] || 0;
      else if (!n) return null;
      return n;
    }
    if (c.held) {
      // pet items held by pets (pets_data.pets[].heldItem); "pet" narrows it to one pet type
      return ctx.pets.filter(p => p.held && c.held.includes(p.held) && (!c.pet || p.type === c.pet)).length;
    }
    if (c.pet && !c.held) {
      const r = c.rarity ? RARITIES.indexOf(c.rarity) : 0;
      let best = 0;
      for (const p of ctx.pets) if (p.type === c.pet && RARITIES.indexOf(p.tier) >= r) best = Math.max(best, p.level === null ? 1 : p.level);
      return best;
    }
    if (c.enchant) {
      const l = owned(c.on, ctx); if (!l) return null;
      return Math.max(0, ...l.map(x => +((x.ea.enchantments || {})[c.enchant]) || 0));
    }
    if (c.reforge) {
      const l = owned(c.on, ctx); if (!l) return null;
      return l.some(x => x.ea.modifier === c.reforge) ? 1 : 0;
    }
    if (c.attr) {
      const l = owned(c.on, ctx); if (!l) return null;
      if (c.eq !== undefined) return l.some(x => String(x.ea[c.attr]) === String(c.eq)) ? 1 : 0;
      return Math.max(0, ...l.map(x => {
        const v = x.ea[c.attr];
        return typeof v === 'number' ? v : v === undefined || v === null || v === '' ? 0 : isFinite(+v) ? +v : 1;
      }));
    }
    if (c.skill) return ctx.skills[c.skill] === undefined ? (Object.keys(ctx.skills).length ? 0 : null) : ctx.skills[c.skill];
    if (c.hotm) return ctx.hotm;
    if (c.hotf) return ctx.hotf;
    if (c.coll) return ctx.coll[c.coll] || 0;
    if (c.slayer) return ctx.slayer[c.slayer] || 0;
    if (c.floor !== undefined) return +(ctx.floors[c.floor] || 0);
    if (c.master !== undefined) return +(ctx.master[c.master] || 0);
    if (c.path) return readPath(c.path, ctx);
    if (c.mayor) return ctx.perks ? (c.mayor.some(p => ctx.perks.has(perkKey(p))) ? 1 : 0) : null;
    if (c.manual) return ctx.manual.has(key) ? 1 : 0;
    return null;
  }
  /** true / false, or null when it can't be told. */
  function passes(c, ctx, key) {
    const v = value(c, ctx, key);
    return v === null ? null : v >= (c.min === undefined ? 1 : c.min);
  }

  /** Short words for a condition: "Farming 50", "Legendary Elephant level 100". `names` maps item ids to names. */
  function describe(c, names = {}) {
    const nm = id => names[id] || names[String(id).replace(':', '-')] || pretty(id);
    const min = c.min === undefined ? 1 : c.min;
    if (c.any) return c.any.map(x => describe(x, names)).join(' or ');
    if (c.all) return c.all.map(x => describe(x, names)).join(' and ');
    if (c.item) return (min > 1 ? min.toLocaleString() + 'x ' : '') + c.item.slice(0, 2).map(nm).join(' or ') + (c.item.length > 2 ? '…' : '');
    if (c.held) return `${c.pet ? pretty(c.pet) + ' holding ' : ''}${c.held.slice(0, 2).map(nm).join(' or ')}${c.pet ? '' : ' on a pet'}`;
    if (c.pet) return `${c.rarity ? pretty(c.rarity) + ' ' : ''}${pretty(c.pet)} pet${min > 1 ? ' level ' + min : ''}`;
    if (c.enchant) return `${pretty(c.enchant.replace(/^ultimate_/, ''))} ${ROMAN[min] || min}${c.on ? ' on ' + nm(c.on[0]) : ''}`;
    if (c.reforge) return `${pretty(c.reforge)} reforge${c.on ? ' on ' + nm(c.on[0]) : ''}`;
    if (c.attr) return c.eq !== undefined ? `${pretty(c.attr)} ${pretty(c.eq)}` : `${pretty(c.attr)} ${min.toLocaleString()}`;
    if (c.skill) return `${pretty(c.skill)} ${min}`;
    if (c.hotm) return `HotM ${min}`;
    if (c.hotf) return `HotF ${min}`;
    if (c.coll) return `${nm(c.coll)} collection ${ROMAN[min] || min}`;
    if (c.slayer) return `${pretty(c.slayer)} Slayer ${min}`;
    if (c.floor !== undefined) return `Catacombs Floor ${ROMAN[c.floor] || c.floor}`;
    if (c.master !== undefined) return `Master Mode Floor ${ROMAN[c.master] || c.master}`;
    if (c.path) return c.text || pretty(c.path.split('.').pop()) + (min > 1 ? ' ' + min : '');
    if (c.mayor) return `${c.mayor.join(' or ')} (mayor perk) on now`;
    if (c.manual) return c.manual;
    return '?';
  }

  const levelGain = (lv, i) => Array.isArray(lv.gain) ? (lv.gain[i] || 0) : (lv.gain || 0);

  /**
   * Walk a stat's steps for a player. ctx null = not logged in (everything unknown).
   * Returns { steps: [{ step, key, status, now, max, have, left, reqs: [{ text, ok }] }], have, total, unknown, next }.
   * status: done | partial | todo | locked | unknown.
   */
  function plan(stat, ctx, opts = {}) {
    const variant = opts.variant || null, names = opts.names || {};
    const choices = opts.choices || {};
    const shown = s => {
      if (!s.only) return true;
      if (Array.isArray(s.only)) return !variant || s.only.includes(variant);
      // object form: { optionId: [choice ids] } for an activity file's options (class, floor, slayer tier...)
      return Object.entries(s.only).every(([k, l]) => !choices[k] || l.includes(choices[k]));
    };
    const steps = (stat.steps || []).filter(shown);
    const out = steps.map(s => {
      const key = stat.id + '/' + s.id;
      const reqs = (s.req || []).map(c => ({ text: describe(c, names), ok: ctx ? passes(c, ctx, key) : null }));
      let status, now = null, max = null, have = 0, left = s.gain || 0;
      if (s.levels) {
        max = s.levels.max;
        now = ctx ? value(s.levels.now, ctx, key) : null;
        if (now !== null) {
          now = Math.max(0, Math.min(max, Math.floor(now)));
          have = 0; for (let i = 0; i < now; i++) have += levelGain(s.levels, i);
          let all = 0; for (let i = 0; i < max; i++) all += levelGain(s.levels, i);
          left = Math.max(0, all - have);
          status = now >= max ? 'done' : now > 0 ? 'partial' : 'todo';
        } else status = 'unknown';
      } else {
        const ok = ctx && s.have ? passes(s.have, ctx, key) : null;
        status = ok === null ? 'unknown' : ok ? 'done' : 'todo';
        if (ok) { have = s.gain || 0; left = 0; }
      }
      if ((status === 'todo' || status === 'unknown') && reqs.some(r => r.ok === false)) status = status === 'todo' ? 'locked' : status;
      return { step: s, key, status, now, max, have, left, reqs };
    });
    // A later tier in the same slot means the earlier ones are behind you.
    const lastDone = {};
    out.forEach((r, i) => { if (r.step.slot && r.status === 'done') lastDone[r.step.slot] = i; });
    out.forEach((r, i) => {
      if (r.step.slot && lastDone[r.step.slot] > i && r.status !== 'done') {
        r.status = 'done'; r.have = r.step.gain || 0; r.left = 0; r.byLater = true;
      }
    });
    const total = out.reduce((s, r) => s + (r.step.gain || 0), 0);
    const have = out.reduce((s, r) => s + r.have, 0);
    const unknown = out.filter(r => r.status === 'unknown').length;
    const next = out.find(r => r.status === 'todo' || r.status === 'partial') || null;
    return { steps: out, have, total, unknown, next };
  }

  /**
   * "/ace setup <skill>": every step of every stat in a skill file, merged, in progression order.
   * A step id used in several stats of the file is ONE thing (it adds to each of them): it shows once, with every
   * gain. file.setup.stats limits which stats count (default all); file.setup.extra adds steps that are part of the
   * setup but give no stat (gain 0, e.g. a Fishing Bag). Order: by phase, then the order the steps first appear.
   * Returns { rows: [{ ...plan row, gains: [{ stat, name, symbol, colour, gain, have, left }] }], missing, done, unknown }.
   */
  function setupPlan(file, ctx, opts = {}) {
    const cfg = file.setup || {};
    const pick = (opts.choices || {}).stat;
    const stats = (file.stats || []).filter(s => !s.see && (pick ? s.id === pick : !cfg.stats || cfg.stats.includes(s.id)));
    const variant = opts.variant || null;
    const byId = new Map();
    let n = 0;
    const add = (stat, r) => {
      const id = r.step.id;
      let row = byId.get(id);
      if (!row) {
        row = Object.assign({}, r, { key: (stat ? stat.id : 'setup') + '/' + id, gains: [], order: n++ });
        byId.set(id, row);
      } else if (row.status === 'unknown' && r.status !== 'unknown') Object.assign(row, { status: r.status, now: r.now, reqs: r.reqs });
      if (stat && (r.step.gain || 0)) row.gains.push({ stat: stat.id, name: stat.name, symbol: stat.symbol || '', colour: stat.colour || 'f',
        gain: r.step.gain || 0, have: r.have, left: r.left, text: r.step.gain_text || null });
    };
    for (const stat of stats) {
      const v = variant && (stat.variants || []).some(x => x.id === variant) ? variant : null;
      for (const r of plan(stat, ctx, { variant: v, names: opts.names, choices: opts.choices }).steps) add(stat, r);
    }
    if (cfg.extra && cfg.extra.length) for (const r of plan({ id: 'setup', steps: cfg.extra }, ctx, opts).steps) add(null, r);
    // "adds": { statId: n } on a step = stats it gives that live in another file (shown, not totalled)
    for (const row of byId.values()) for (const [sid, g] of Object.entries(row.step.adds || {})) {
      if (row.gains.some(x => x.stat === sid)) continue;
      const meta = (opts.statInfo || {})[sid] || {};
      row.gains.push({ stat: sid, name: meta.name || pretty(sid), symbol: meta.symbol || '', colour: meta.colour || 'f',
        gain: g, have: row.status === 'done' ? g : 0, left: row.status === 'done' ? 0 : g, text: null });
    }
    const phases = cfg.phases || PHASES;
    const rows = [...byId.values()].sort((a, b) =>
      (phases.indexOf(a.step.phase) - phases.indexOf(b.step.phase)) || (a.order - b.order));
    return {
      rows,
      done: rows.filter(r => r.status === 'done').length,
      missing: rows.filter(r => r.status === 'todo' || r.status === 'partial' || r.status === 'locked').length,
      unknown: rows.filter(r => r.status === 'unknown').length,
    };
  }

  /** Lower case, spaces/dashes as "_": "Crit Dmg", "crit-dmg" and "crit_dmg" all compare equal. */
  const norm = q => String(q == null ? '' : q).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const nameKey = n => norm(String(n || '').replace(/\(.*?\)/g, '').replace(/\s*\/\s*/g, ' '));
  const named = (x, k) => !!x && (norm(x.id) === k || norm(x.name) === k || nameKey(x.name) === k
    || (x.aliases || []).some(a => norm(a) === k));

  /** Find a skill for "/ace setup <skill>" in data/max/index.json: id, name or one of the file's aliases ("cata", "rc"). */
  function findSkill(index, q) {
    const k = norm(q);
    if (!k) return null;
    const all = index.skills || [];
    return all.find(s => norm(s.skill) === k) || all.find(s => named({ id: s.skill, name: s.name, aliases: s.aliases }, k))
      || all.find(s => s.skill.startsWith(k)) || null;
  }

  /**
   * "/ace setup dungeons mage m7" -> { skill, choices: { class: 'mage', floor: 'm7' }, unknown: [words not matched] }.
   * After the skill, the longest run of words that names something wins, so "/ace setup fishing sea creature chance"
   * and "/ace setup combat crit dmg" pick one stat. A run can name an option choice (id, name or alias) or one stat of
   * the file (id, name or alias).
   */
  function parseSetup(index, words) {
    const w = (Array.isArray(words) ? words : String(words || '').split(/\s+/)).filter(Boolean);
    if (!w.length) return null;
    // the skill itself can be more than one word ("max a stat" files are single words today, but aliases may not be)
    let skill = null, start = 1;
    for (let j = w.length; j >= 1 && !skill; j--) { skill = findSkillExact(index, w.slice(0, j).join(' ')); if (skill) start = j; }
    if (!skill) skill = findSkill(index, w[0]);
    if (!skill) return null;
    const choices = {}, unknown = [];
    for (let i = start; i < w.length;) {
      let hit = null, len = 0;
      for (let j = w.length; j > i && !hit; j--) {
        const k = norm(w.slice(i, j).join(' '));
        for (const o of skill.options || []) {
          if (choices[o.id]) continue;
          const c = (o.choices || []).find(c => named(c, k));
          if (c) { hit = [o.id, c.id]; break; }
        }
        // a run can also name one stat of the file ("/ace setup slayers rev" = only the Revenant stat)
        if (!hit && !choices.stat) {
          const st = (skill.statList || []).find(t => named(t, k));
          if (st) hit = ['stat', st.id];
        }
        if (hit) len = j - i;
      }
      if (hit) { choices[hit[0]] = hit[1]; i += len; } else { unknown.push(w[i]); i++; }
    }
    return { skill, choices, unknown };
  }
  function findSkillExact(index, q) {
    const k = norm(q);
    return k ? (index.skills || []).find(s => named({ id: s.skill, name: s.name, aliases: s.aliases }, k)) || null : null;
  }

  /** Find a stat by id, alias or name ("ff", "farming fortune", "farming_fortune", "Crit Dmg") in data/max/index.json. */
  function findStat(index, q) {
    const k = norm(q);
    if (!k) return null;
    const all = index.stats || [];
    return all.find(s => s.id === k) || all.find(s => (s.aliases || []).some(a => norm(a) === k))
      || all.find(s => norm(s.name) === k || nameKey(s.name) === k)
      || all.find(s => s.id.startsWith(k)) || null;
  }


  /* Gear tabs for the step lists ("All", "Armor", "Rod"...). A step can say `"gear": "<tab id>"`; otherwise its kind,
     slot and name decide. The mod's MaxEngine.gearOf copies these rules word for word. */
  const GEAR = ['armor', 'tool', 'equipment', 'accessories', 'pets', 'consumables', 'upgrades'];
  const GEAR_WORDS = [
    ['armor', /\b(armou?r|helmet|helm|chestplate|leggings|boots|hat|crown)\b/],
    ['equipment', /\b(equipment|equip|necklace|cloak|belt|gloves?|gauntlet|bracelet|scarf|vest|cape)\b/],
    ['accessories', /\b(accessor(y|ies)|talisman|ring|artifact|relic|acc)\b/],
    ['tool', /\b(tool|rod|weapon|sword|bow|wand|staff|blade|dagger|hoe|axe|pickaxe|drill|shovel|shears|net|lasso|dicer|chopper|engine|sinker|hook|line|module|fuel tank|upgrade module)\b/]
  ];
  function gearOf(step) {
    const s = step || {};
    if (s.gear && GEAR.includes(s.gear)) return s.gear;
    const kind = s.kind || 'other';
    const slot = String(s.slot || '').toLowerCase();
    if (kind === 'pet' || /^pet/.test(slot) || /\bpet item\b/i.test(String(s.name || ''))) return 'pets';
    if (kind === 'accessory' || /^(acc|accessory|titanium_acc|mineral_tal)/.test(slot)) return 'accessories';
    if (kind === 'armor') return 'armor';
    if (kind === 'equipment') return 'equipment';
    if (kind === 'consumable') return 'consumables';
    if (kind === 'perk' || kind === 'level') return 'upgrades';
    const text = (slot.replace(/[_:]+/g, ' ') + ' ' + String(s.name || '')).toLowerCase();
    for (const [g, re] of GEAR_WORDS) if (re.test(text)) return g;
    return kind === 'item' || kind === 'enchant' || kind === 'reforge' ? 'tool' : 'upgrades';
  }
  /** Tab names. The "tool" tab is named for what the skill holds (Rod for fishing, Weapon for combat...). */
  function gearName(g, skill) {
    if (g === 'tool') return ({ fishing: 'Rod', combat: 'Weapon', dungeons: 'Weapon', slayers: 'Weapon', kuudra: 'Weapon' })[skill] || 'Tool';
    return ({ all: 'All', armor: 'Armor', equipment: 'Equipment', accessories: 'Accessories', pets: 'Pets', consumables: 'Consumables', upgrades: 'Upgrades & perks' })[g] || pretty(g);
  }

  /* ---------- attribute shards as steps (data/shards.json) ---------- */
  /** Text of a shard's description with each number range as \u0001<index>\u0001 (the range comes just before
      the stat it raises: "Grants +2.5-25 Farming Fortune"). */
  function shardText(desc) {
    let t = '', ranges = [];
    for (const p of desc || []) {
      if (Array.isArray(p)) t += String(p[0]);
      else if (p && Array.isArray(p.r)) { t += '\u0001' + ranges.length + '\u0001'; ranges.push(p); }
    }
    return { text: t.replace(/\s+/g, ' '), ranges };
  }
  /** Where `name` (a stat name) stands as a stat of its own in the text: not the tail of a longer stat ("Speed" in
      "Mining Speed") and not the start of one ("Health" in "Health Regen"). Returns the index or -1. */
  function statAt(text, name) {
    const want = name;   // case matters: "max health" isn't the Health stat
    for (let i = text.indexOf(want); i >= 0; i = text.indexOf(want, i + 1)) {
      const after = text.charAt(i + want.length);
      if (/[A-Za-z]/.test(after) || (after === ' ' && /^ [A-Z][a-z]/.test(text.slice(i + want.length, i + want.length + 3)) && !/^ (and|or|during|while|when|for|in|on)\b/i.test(text.slice(i + want.length)))) continue;
      const before = text.slice(0, i).replace(/\s+$/, '');
      const prev = before.split(' ').pop() || '';
      if (/[A-Za-z]$/.test(text.slice(0, i))) continue;            // inside a word
      if (/^[A-Z]/.test(prev) && !/,$/.test(prev)) continue;        // "Mining Speed" when looking for "Speed"
      return i;
    }
    return -1;
  }
  /** Shards needed to reach the top level, from data/shards.json levelling. */
  const shardsToMax = (data, rarity) => (data.levelling[rarity] || []).reduce((a, b) => a + b, 0);
  /**
   * Every attribute shard that raises a stat, as Max a Stat steps (kind "other", last phase, "shard": true), so
   * /ace max and the max/ page list them with the rest. A shard a step already covers (same attributes.stacks key
   * or ATTRIBUTE_SHARD id) is left out. gain = the stat at the top level. The mod's MaxEngine.shardSteps copies it.
   */
  function shardSteps(stat, data) {
    if (!stat || !data || !Array.isArray(data.shards) || stat.see || !stat.name) return [];
    const used = new Set();
    for (const s of stat.steps || []) {
      for (const id of s.items || []) used.add(String(id).toUpperCase());
      const m = JSON.stringify(s.have || '').match(/attributes\.stacks\.([a-z0-9_]+)/g) || [];
      for (const x of m) used.add('ATTRIBUTE_SHARD_' + x.split('.').pop().toUpperCase() + ';1');
    }
    const phases = stat.phases || PHASES, phase = phases[phases.length - 1];
    const names = [stat.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()];
    const out = [];
    for (const sh of data.shards) {
      if (!sh.key) continue;
      const item = 'ATTRIBUTE_SHARD_' + sh.key.toUpperCase() + ';1';
      if (used.has(item) || used.has(String(sh.id).toUpperCase())) continue;
      const { text, ranges } = shardText(sh.desc);
      let at = -1;
      for (const n of names) if ((at = statAt(text, n)) >= 0) break;
      if (at < 0) continue;
      const marks = [...text.slice(0, at).matchAll(/\u0001(\d+)\u0001/g)];
      // "+0.5 Gemstone Spread for every 20 Cold Resistance" doesn't raise Cold Resistance
      if (marks.length && /\bevery\s*$/i.test(text.slice(0, marks[marks.length - 1].index))) continue;
      const r = marks.length ? ranges[+marks[marks.length - 1][1]] : null;
      const top = r ? +r.r[1] : 0, unit = r && r.u ? r.u : '';
      const need = shardsToMax(data, sh.rarity);
      const plain = text.replace(/\u0001(\d+)\u0001/g, (_, k) => { const x = ranges[+k]; return `+${x.r[0]}-${x.r[1]}${x.u || ''}`; }).trim();
      out.push({
        id: 'shard_' + sh.key, name: `${sh.ability} (${sh.name} Shard)`, kind: 'other', phase,
        icon: sh.id, items: [item], shard: sh.code,
        gain: unit === '%' ? 0 : top, gain_text: `${unit === '%' ? `+${top}% ` : ''}at level ${(data.levelling[sh.rarity] || []).length || 10}: ${plain}`,
        have: { path: 'member.attributes.stacks.' + sh.key, min: need },
        cost: { items: { [item]: need } },
        source: 'shard', ironman: `Hunt or fuse ${need} ${sh.name} shards (${sh.short || 'Hunting'}), then use them at the Attribute Menu.`,
        wiki: sh.wiki || 'https://hypixelskyblock.minecraft.wiki/w/Attributes'
      });
    }
    return out;
  }
  /** The stat with its shard steps added at the end (a copy; the stat itself isn't changed). */
  const withShards = (stat, data) => { const extra = shardSteps(stat, data); return extra.length ? Object.assign({}, stat, { steps: [...(stat.steps || []), ...extra] }) : stat; };

  const api = { shardSteps, withShards, shardText, statAt, buildCtx, value, passes, describe, plan, setupPlan, findStat, findSkill, parseSetup, petLevel, readPath, gearOf, gearName, GEAR, PHASES, RARITIES, SKILL_XP, HOTM_XP, HOTF_XP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MaxEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
