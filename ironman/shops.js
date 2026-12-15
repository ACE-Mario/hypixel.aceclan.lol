'use strict';
/* Currency shops: what your craft plans still need from the shops that take bits, brass (copper), gems, motes,
   North Stars and pelts. Twin of the mod's /jerry shops (shops/ShopMaths.java): keep the rules the same.
   - Shops       the maths, no DOM, so node can test it (scripts/test_shops.js)
   - ShopsTab    the planner's Shops tab. Uses app.js (plans, recipes) and recipes.json (who sells what) */
(function (root) {
  const CUR = [
    { id: 'BITS', label: 'Bits', colour: '#55ffff', account: true, ids: ['SKYBLOCK_BIT'] },
    { id: 'BRASS', label: 'Brass (Copper)', colour: '#ff5555', ids: ['SKYBLOCK_COPPER'], api: m => m.garden_player_data && m.garden_player_data.copper },
    { id: 'GEMS', label: 'Gems', colour: '#55ff55', account: true, ids: ['SKYBLOCK_GEM', 'SKYBLOCK_GEMS'] },
    { id: 'MOTES', label: 'Motes', colour: '#ff55ff', ids: ['SKYBLOCK_MOTE'], api: m => m.currencies && m.currencies.motes_purse },
    { id: 'NORTH_STARS', label: 'North Stars', colour: '#ffff55', ids: ['SKYBLOCK_NORTH_STAR'] },
    { id: 'PELTS', label: 'Pelts', colour: '#c04ad0', ids: ['SKYBLOCK_PELT'], api: m => m.quests && m.quests.trapper_quest && m.quests.trapper_quest.pelt_count },
  ];
  const COINS = 'SKYBLOCK_COIN';
  const TRADE_ONLY = ['dark_auction', 'bazaar', 'auction', 'ah'];
  const NOT_A_WAY = ['stars', 'gemslots', 'perk', 'skymart', 'npc'];   // they improve an item you have, or are the shops themselves
  const curOf = id => CUR.find(c => c.ids.includes(id)) || null;

  /** [[id, n]...] -> { BRASS: 250 } for the part paid in one of our currencies. */
  function costOf(list) {
    const cost = {};
    for (const [id, n] of list) { const c = curOf(id); if (c) cost[c.id] = (cost[c.id] || 0) + Math.ceil(n); }
    return cost;
  }
  const hasCost = r => Object.keys(r.cost).length > 0;

  /** Looks things up in data/recipes.json: shops(id) = routes that cost a currency, others(id) = other ways to get it. */
  function lookup(R, ironman = true) {
    const of = id => (R.items && R.items[id]) || [];
    const npcName = k => { const n = (R.npcs || {})[k]; return n ? String(n.name).replace(/§./g, '').replace(/\s*\((Rift )?NPC\)\s*$/, '') : ''; };
    return {
      npcName,
      shops: id => of(id).filter(r => ['npc', 'skymart', 'perk'].includes(r.type)).map(r => ({
        shop: r.npc || (r.type === 'skymart' ? 'SKYMART_NPC' : ''), type: r.type, cost: costOf(r.in || []), out: Math.max(1, r.out || 1),
        extra: (r.in || []).filter(x => !curOf(x[0])), req: r.req || '',
      })).filter(hasCost),
      others: id => {
        const out = new Set();
        for (const r of of(id)) {
          if (ironman && TRADE_ONLY.includes(r.type)) continue;
          if (r.type === 'npc') {
            if (!(r.in || []).some(x => x[0] !== COINS && x[0].startsWith('SKYBLOCK_'))) out.add('buy from ' + npcName(r.npc));
          } else if (!NOT_A_WAY.includes(r.type)) out.add(r.type === 'drop' && r.mob ? 'drop from ' + r.mob : r.type.replace(/_/g, ' '));
        }
        return [...out];
      },
    };
  }

  /** NPC recipes (with what you trade in) over SkyMart's own price list, then the cheapest for one item, then the fewest extras. */
  function best(routes) {
    const npc = routes.some(r => r.type === 'npc');
    const each = r => Object.values(r.cost).reduce((a, b) => a + b, 0) / r.out;
    let b = null;
    for (const r of routes) {
      if (!hasCost(r) || (npc && r.type !== 'npc')) continue;
      if (!b || each(r) < each(b) || (each(r) === each(b) && r.extra.length < b.extra.length)) b = r;
    }
    return b;
  }

  /**
   * plans: [{ name, target, qty, items: { id: need }, craft: [{ id, out, made, in: [[id, n]] }] }], have(id) -> n,
   * picked: { id: true (count) | false (leave out) }. Returns { lines, totals }.
   * What you have is used once across all plans; a step that costs a currency always counts; a raw material a shop
   * sells counts unless there's another way to get it; what a shop item takes is bought too when a shop sells it.
   */
  function solve(plans, data, have, picked = {}) {
    const pool = {}, lines = new Map();
    let nodes = 0;
    const take = (id, q) => {
      if (!(id in pool)) pool[id] = Math.max(0, Math.floor(have(id) || 0));
      const use = Math.min(pool[id], q);
      pool[id] -= use;
      return q - use;
    };
    const line = (id, route, planned) => {
      if (!lines.has(id)) {
        const others = data.others(id);
        lines.set(id, { id, route, others, counted: id in picked ? picked[id] : planned || !others.length, plans: [], need: 0, also: {}, stepBuys: 0, rawNeed: 0,
          get buys() { return this.stepBuys + Math.ceil(this.rawNeed / this.route.out); } });
      }
      return lines.get(id);
    };
    const note = (l, plan) => { if (!l.plans.includes(plan)) l.plans.push(plan); };

    function raw(plan, id, q, depth) {
      if (curOf(id) || q <= 0) return;
      const need = take(id, q);
      if (need <= 0) return;
      const r = best(data.shops(id));
      if (!r) return;
      const l = line(id, r, false);
      note(l, plan);
      l.need += need;
      const before = l.buys;
      l.rawNeed += need;
      const more = l.buys - before;
      if (!l.counted || more <= 0 || depth >= 30) return;
      for (const [x, n] of l.route.extra) {
        const want = Math.ceil(n * more);
        if (best(data.shops(x))) raw(plan, x, want, depth + 1);
        else {
          const left = x === COINS ? want : take(x, want);
          if (left > 0) l.also[x] = (l.also[x] || 0) + left;
        }
      }
    }
    function stepRoute(s, cost) {
      const sig = c => JSON.stringify(Object.entries(c).sort());
      const all = data.shops(s.id);
      const same = all.find(r => sig(r.cost) === sig(cost) && r.out === s.out) || all.find(r => Object.keys(r.cost).sort().join() === Object.keys(cost).sort().join());
      return { shop: same ? same.shop : '', type: same ? same.type : 'npc', cost, out: s.out, extra: s.in.filter(x => !curOf(x[0])), req: same ? same.req : '' };
    }
    function walk(p, steps, id, q, path) {
      if (curOf(id) || id === COINS || q <= 0) return;
      const s = steps.get(id);
      if (!s || path.includes(id) || ++nodes > 20000) { raw(p.name, id, q, 0); return; }
      const need = take(id, q);
      if (need <= 0) return;
      const crafts = Math.ceil(need / s.out - 1e-9), extra = crafts * s.out - need;
      if (extra > 0) pool[id] += extra;
      if (s.made) return;
      const cost = costOf(s.in);
      if (Object.keys(cost).length) {
        const l = line(id, stepRoute(s, cost), true);
        note(l, p.name);
        l.need += need;
        l.stepBuys += crafts;
      }
      for (const [x, n] of s.in) walk(p, steps, x, Math.ceil(n * crafts), path.concat(id));
    }

    for (const p of plans) {
      nodes = 0;
      const steps = new Map((p.craft || []).map(s => [s.id, { ...s, out: Math.max(1, s.out || 1) }]));
      if (steps.has(p.target)) walk(p, steps, p.target, p.qty, []);
      else for (const [id, n] of Object.entries(p.items || {})) raw(p.name, id, n, 0);
    }
    const totals = {};
    for (const l of lines.values()) if (l.counted) for (const [c, n] of Object.entries(l.route.cost)) totals[c] = (totals[c] || 0) + n * l.buys;
    return { lines: [...lines.values()], totals };
  }

  /** How much more you need; null when the balance isn't known and something is needed. */
  const shortBy = (total, balance) => total <= 0 ? 0 : balance === null || balance === undefined ? null : Math.max(0, total - balance);

  /** Brass, motes and pelts from a profile member. Missing = not known (bits, gems and North Stars are never in the API). */
  function apiBalances(member) {
    const out = {};
    for (const c of CUR) {
      const v = c.api ? c.api(member || {}) : null;
      if (typeof v === 'number' && isFinite(v)) out[c.id] = Math.floor(v);
    }
    return out;
  }

  const Shops = { CUR, curOf, costOf, lookup, best, solve, shortBy, apiBalances };
  if (typeof module !== 'undefined' && module.exports) { module.exports = Shops; return; }
  root.Shops = Shops;

  /* ---------- the Shops tab ---------- */
  /* global U, Craft, state, info, plan, isRaw, fetchItem, recipeGraph, loadSources, srcData, plainName, nameHTML, esc, num, render, last */
  const BAL_KEY = 'ace-hypixel.currencies.v1', TYPED_BEATS_API = 5 * 60e3;
  const picked = {};
  let all = true, loading = false;

  // Balances: { account or account|profile: { BRASS: { n, at, from: 'profile' | 'typed' } } }
  const owner = c => { const l = U.login() || {}; return (l.uuid || '') + (c.account ? '' : '|' + (l.profileId || '')); };
  const balance = c => ((U.readLS(BAL_KEY, {}) || {})[owner(c)] || {})[c.id] || null;
  function setBalance(c, n, from, at) {
    const b = U.readLS(BAL_KEY, {}) || {}, k = owner(c), old = (b[k] || {})[c.id];
    if (from === 'profile' && old && old.from === 'typed' && Date.now() - old.at < TYPED_BEATS_API) return;
    b[k] = b[k] || {};
    if (n === null) delete b[k][c.id]; else b[k][c.id] = { n, at, from };
    U.writeLS(BAL_KEY, b);
  }
  function profile(d) {
    const got = apiBalances(d.member);
    for (const c of CUR) if (c.id in got) setBalance(c, got[c.id], 'profile', d.at);
    if (state.tab === 'shops' && last) render(last);
  }
  const ago = t => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };

  const chosen = () => { const now = plan(); return all ? [now, ...state.plans.filter(p => p !== now)].filter(p => p && p.target) : [now]; };

  /** Recipes a plan uses that aren't loaded yet (the planner only loads the plan you're looking at). */
  function missing(p) {
    const out = new Set(), seen = new Set(), todo = [p.target];
    while (todo.length && seen.size < 2000) {
      const id = todo.pop();
      if (seen.has(id) || id === COINS || curOf(id)) continue;
      seen.add(id);
      const inf = info.get(id);
      if (!inf) { out.add(id); continue; }
      if (isRaw(p, id, inf)) continue;
      for (const i of inf.recipes[Math.min(p.choice[id] || 0, inf.recipes.length - 1)].inputs) todo.push(i.id);
    }
    return [...out];
  }
  async function loadAll() {
    if (loading) return;
    loading = true;
    try {
      for (let round = 0; round < 80; round++) {
        const ids = [...new Set(chosen().flatMap(missing))];
        if (!ids.length) break;
        await Promise.all(ids.map(fetchItem));
      }
    } finally { loading = false; }
    if (state.tab === 'shops' && last) render(last);
  }

  function asPlan(p) {
    const g = recipeGraph(p);
    return { name: p.name, target: p.target, qty: p.qty, craft: g.craft, items: g.craft.length ? {} : { [p.target]: p.qty } };
  }

  /** The item's coloured name; books are all called "Enchanted Book" in the item files, so those are named from their id. */
  const label = id => {
    const [base, lvl] = id.split(';');
    return lvl && plainName(id) === 'Enchanted Book' ? `<span class="mc">${esc(U.pretty(base) + ' ' + U.roman(+lvl))} (Book)</span>` : nameHTML(id);
  };

  function row(l, c) {
    const each = l.route.cost[c.id], out = l.route.out;
    const bits = [];
    if (all) bits.push('For ' + l.plans.join(', '));
    if (l.route.req) bits.push('Shop asks for: ' + l.route.req);
    if (l.route.extra.length) bits.push('Also costs ' + l.route.extra.map(([x, n]) => num(n) + ' ' + plainName(x)).join(', '));
    const also = Object.entries(l.also).map(([x, n]) => num(n) + ' ' + plainName(x)).join(', ');
    return `<tr class="${l.counted ? '' : 'done'}">
      <td><label class="item-cell"><input type="checkbox" data-shop-pick="${esc(l.id)}" ${l.counted ? 'checked' : ''} aria-label="Count ${esc(plainName(l.id))}"> ${label(l.id)}</label>
        ${bits.length ? `<div class="ing src">${esc(bits.join(' · '))}</div>` : ''}${also ? `<div class="ing src neg">Still to get: ${esc(also)}</div>` : ''}
        ${l.others.length ? `<div class="ing src">Other way: ${esc(l.others.slice(0, 3).join(', '))}${l.counted ? '' : ' (not counted, tick to buy it)'}</div>` : ''}</td>
      <td class="num">${num(l.need)}</td>
      <td class="num">${num(each)}${out > 1 ? ` for ${out}` : ''}</td>
      <td class="num">${l.counted ? num(each * l.buys) : '–'}</td></tr>`;
  }

  function renderTab() {
    const host = document.getElementById('tab-shops');
    loadSources();
    const plans = chosen();
    if (!srcData) { host.innerHTML = '<p class="muted">Loading the shops…</p>'; return; }
    const more = plans.some(p => missing(p).length);
    if (more) loadAll();
    const data = lookup(srcData, Craft.mode.get() === 'ironman');
    const have = id => Math.max(0, ...plans.map(p => +p.have[id] || 0));
    const res = solve(plans.map(asPlan), data, have, picked);
    const cards = CUR.map(c => {
      const lines = res.lines.filter(l => c.id in l.route.cost), total = res.totals[c.id] || 0, b = balance(c), short = shortBy(total, b && b.n);
      const shops = new Map();
      for (const l of lines) shops.set(l.route.shop, (shops.get(l.route.shop) || []).concat(l));
      const body = [...shops].map(([k, ls]) => {
        const n = (srcData.npcs || {})[k], isl = n && n.island ? (srcData.islands || {})[n.island] || '' : '';
        return `<tr class="shop-name"><td colspan="4"><b>${esc(data.npcName(k) || 'Shop not known')}</b>${isl ? ` <span class="muted">${esc(isl)}</span>` : ''}
          ${n && n.x !== undefined ? `<a class="wiki" href="../map/?to=${encodeURIComponent(n.name)}">find the way ↗</a>` : ''}</td></tr>` + ls.map(l => row(l, c)).join('');
      }).join('');
      const seen = b ? (b.from === 'typed' ? 'typed ' : 'from your profile, ') + ago(b.at) : c.api ? (U.login() ? 'not in your profile data: type it' : 'log in or type it') : 'not in Hypixel\'s API: type it';
      return `<section class="shop-cur">
        <div class="shop-head"><h3 style="color:${c.colour}">${c.label}</h3>
          <span>${total ? `Need <b>${num(total)}</b>` : '<span class="muted">Nothing to buy</span>'}</span>
          <label>Have <input type="number" min="0" value="${b ? b.n : ''}" placeholder="not known" data-shop-bal="${c.id}" data-focus="shop:${c.id}" aria-label="${c.label} you have"> <small class="muted">${esc(seen)}</small></label>
          <span class="shop-short">${!total ? '' : short === null ? '<span class="muted">Short by: not known</span>' : short > 0 ? `<b class="neg">Short by ${num(short)}</b>` : '<b class="pos">✓ Enough</b>'}</span></div>
        ${body ? `<table class="table"><thead><tr><th>Item</th><th class="num">Needed</th><th class="num">Cost each</th><th class="num">Total</th></tr></thead><tbody>${body}</tbody></table>` : ''}
      </section>`;
    });
    host.innerHTML = `<div class="toolbar">
        <label><input type="checkbox" data-shop-all ${all ? 'checked' : ''}> Add up all my plans</label>
        <span>What's left to buy after what you have. Untick an item to leave it out.${more ? ' <b>Loading recipes…</b>' : ''} In game: <code>/jerry shops</code>.</span>
      </div>${cards.join('')}`;
  }

  document.addEventListener('change', e => {
    const t = e.target, d = t.dataset || {};
    if (d.shopPick) picked[d.shopPick] = t.checked;
    else if ('shopAll' in d) all = t.checked;
    else if (d.shopBal) {
      const n = t.value.trim() === '' ? null : Math.max(0, Math.floor(+t.value));
      setBalance(CUR.find(c => c.id === d.shopBal), Number.isFinite(n) ? n : null, 'typed', Date.now());
    } else return;
    if (last) render(last);
  });

  const css = document.createElement('style');
  css.textContent = `.shop-cur { margin: 0 0 18px; }
    .shop-head { display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; padding: 8px 0; }
    .shop-head h3 { margin: 0; min-width: 130px; } .shop-head input { width: 110px; } .shop-short { margin-left: auto; }
    .shop-name td { background: var(--bg2); } .shop-cur .pos { color: var(--good); }`;
  document.head.append(css);
  root.ShopsTab = { render: renderTab, profile };
})(typeof window !== 'undefined' ? window : globalThis);
