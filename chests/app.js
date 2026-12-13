'use strict';
/* Croesus & Kuudra chest helper (chests/). Maths in engine.js; this file is prices + page.
   Data: ../data/codex/wiki.json (chest tables, shared with the Codex and the mod), ../data/shards.json
   (attribute shard -> Bazaar shard id), ../data/recipes.json (Kuudra key NPC costs).
   Prices: Hypixel Bazaar (public, via U.hypixel) and lowest BIN from lb.tricked.pro, like codex/ and talismans/. */
(function () {
  const E = window.ChestEngine;
  const $ = s => document.querySelector(s);
  const LS = 'ace-hypixel.chests.v1';
  const FLOORS = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7'];
  const st = Object.assign({ tab: 'dungeon', floor: 'F7', chest: 'Bedrock', splus: true, treasure: 'none', bossLuck: 0, box: 0,
    sell: 'instant', tier: 'Infernal', faction: 'cheapest', keyOverride: '', mineD: {}, mineK: {} }, U.readLS(LS, {}));
  const save = () => U.writeLS(LS, st);

  let wiki = null, shardIds = {}, keyRecipes = {}, bazaar = null, lbin = null, pricesAt = 0, priceErr = '';

  /* ---------------- prices ---------------- */
  function bzId(id) {
    if (!bazaar) return null;
    if (bazaar[id]) return id;
    let m = id.match(/^ATTRIBUTE_SHARD_(.+);\d+$/);
    if (m && shardIds[m[1]] && bazaar[shardIds[m[1]]]) return shardIds[m[1]];
    m = id.match(/^([A-Z0-9_]+);(\d+)$/);
    if (m && bazaar['ENCHANTMENT_' + m[1] + '_' + m[2]]) return 'ENCHANTMENT_' + m[1] + '_' + m[2];
    return null;
  }
  /** What you'd get selling one. */
  function sellPrice(id) {
    const b = bzId(id), q = b && bazaar[b].quick_status;
    if (q) {
      const v = st.sell === 'offer' ? (q.buyPrice || q.sellPrice) : (q.sellPrice || q.buyPrice);
      if (v > 0) return v;
    }
    if (lbin) {
      const v = lbin[id] || lbin[id.replace(';', '-')] || (id.includes(';') ? lbin['ENCHANTMENT_' + id.replace(';', '_')] : 0);
      if (v > 0) return v;
    }
    return null;
  }
  /** What it costs to buy one now (Kismet Feather, Dungeon Chest Key, key materials). */
  function buyPrice(id) {
    const b = bzId(id), q = b && bazaar[b].quick_status;
    if (q && q.buyPrice > 0) return q.buyPrice;
    return lbin && lbin[id] > 0 ? lbin[id] : null;
  }

  function coins(n) {
    if (n == null || !isFinite(n)) return '?';
    const s = n < 0 ? '-' : '', a = Math.abs(n);
    if (a >= 1e9) return s + (a / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    if (a >= 1e4) return s + (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
    return s + U.num(Math.round(a));
  }
  const signed = n => (n > 0 ? '+' : '') + coins(n);
  const pct = p => (p >= 0.995 ? '100%' : p <= 0 ? '0%' : p < 0.001 ? '<0.1%' : (p * 100).toFixed(p < 0.1 ? 1 : 0) + '%');
  const cls = n => (n > 0 ? 'good' : n < 0 ? 'bad' : '');
  function iconFile(id) {
    const m = id.match(/^ATTRIBUTE_SHARD_(.+);\d+$/);
    if (m) return shardIds[m[1]] || 'ATTRIBUTE_SHARD';
    return id.includes(';') ? 'ENCHANTED_BOOK' : id; // enchanted books (BANK;1) share one picture
  }
  const icon = id => (id ? `<img class="ch-ico" src="../icons/${encodeURIComponent(iconFile(id))}.png" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '<img class="ch-ico" src="../icons/ENCHANTED_BOOK.png" alt="" loading="lazy">');
  const itemLink = (id, name) => (id ? `<a href="../codex/#${encodeURIComponent(id)}">${U.esc(name)}</a>` : U.esc(name));
  const an = w => (/^[AEIOU]/.test(w) ? 'an ' : 'a ') + w;
  const amt = n => (n === 1 ? '' : `<b>${n % 1 ? n.toFixed(1) : U.num(n)}×</b> `);

  /* ---------------- dungeon ---------------- */
  const simCache = new Map();
  function sim(floor, chest) {
    const o = { splus: st.splus, treasure: st.treasure, bossLuck: st.bossLuck, box: st.box };
    const key = floor + chest + E.quality(floor, chest, o);
    if (!simCache.has(key)) simCache.set(key, E.simulateDungeon(wiki, floor, chest, o));
    return simCache.get(key);
  }
  const chestsOf = floor => E.CHESTS.filter(c => wiki.types.dungeon_chest.floors[floor] && wiki.types.dungeon_chest.floors[floor][c]);

  function floorStats(floor) {
    return chestsOf(floor).map(c => ({ chest: c, sim: sim(floor, c), s: E.dungeonStats(sim(floor, c), sellPrice) }));
  }

  function renderDungeon() {
    $('#floors').innerHTML = FLOORS.map(f => `<button class="chip ${f === st.floor ? 'on' : ''}" data-floor="${f}">${f.startsWith('M') ? 'M' + f.slice(1) : 'F' + f.slice(1)}</button>`).join('');
    $('#dSetSum').textContent = '· ' + [st.splus ? 'S+' : 'no S+', st.treasure !== 'none' ? 'Treasure ' + st.treasure : '', +st.bossLuck ? 'Boss Luck +' + st.bossLuck : '', +st.box ? 'Box +' + st.box : '',
      st.sell === 'offer' ? 'sell offers' : 'instant sell'].filter(Boolean).join(', ');
    if (!bazaar) { $('#dTable').innerHTML = `<p class="empty-note">${U.esc(priceErr || 'Loading prices…')}</p>`; $('#dMine').innerHTML = $('#dLoot').innerHTML = $('#dFloors').innerHTML = ''; return; }
    const rows = floorStats(st.floor);
    if (!rows.some(r => r.chest === st.chest)) st.chest = rows[rows.length - 1].chest;
    const paid = rows.filter(r => r.s.cost > 0);
    const best = paid.slice().sort((a, b) => b.s.profit - a.s.profit)[0];
    const keyP = buyPrice('DUNGEON_CHEST_KEY'), kisP = buyPrice('KISMET_FEATHER');
    // with a Dungeon Chest Key you open the two best; the free Wood chest is always yours if nothing else pays
    const byProfit = rows.slice().sort((a, b) => b.s.profit - a.s.profit);
    const second = byProfit[1];
    $('#dTable').innerHTML = `
      <h3 class="ch-h">${st.floor.startsWith('M') ? 'Master Mode Floor ' : 'Floor '}${st.floor.slice(1)}: average chest</h3>
      <div class="table-wrap"><table class="table ch-table">
        <thead><tr><th>Chest</th><th class="num">Quality</th><th class="num">Cost to open</th><th class="num">Average loot</th><th class="num">Average profit</th><th class="num">Pays off</th><th class="num">Bad / typical / good</th></tr></thead>
        <tbody>${rows.map(r => `<tr class="${r.chest === st.chest ? 'sel' : ''}" data-chest="${r.chest}">
          <td><span class="ch-chest c-${r.chest.toLowerCase()}"></span>${r.chest}${r === best && best.s.profit > 0 ? ' <span class="badge live">Best pick</span>' : ''}</td>
          <td class="num">${r.sim.Q}</td>
          <td class="num">${r.s.cost ? coins(r.s.cost) : 'Free'}</td>
          <td class="num">${coins(r.s.value)}</td>
          <td class="num ${cls(r.s.profit)}">${signed(r.s.profit)}</td>
          <td class="num">${r.s.cost ? pct(r.s.winChance) : '—'}</td>
          <td class="num ch-spread"><span class="${cls(r.s.p10)}">${signed(r.s.p10)}</span> / <span class="${cls(r.s.p50)}">${signed(r.s.p50)}</span> / <span class="${cls(r.s.p90)}">${signed(r.s.p90)}</span></td>
        </tr>`).join('')}</tbody>
      </table></div>
      <p class="hint">Click a chest to see its loot or check the one you got. "Bad / typical / good" is the profit of the worst 10%, middle and best 10% of chests.
        ${best && best.s.profit > 0 ? `On average the <b>${best.chest}</b> chest pays best here.` : 'On average no paid chest here pays for itself, so take the free Wood chest unless yours rolled something good.'}
        ${keyP ? ` A Dungeon Chest Key costs ${coins(keyP)}: ${second && second.s.profit > keyP ? `on average a second chest (${second.chest}, ${signed(second.s.profit)}) pays for it.` : 'on average a second chest doesn\'t pay for it, so only use one on a chest that rolled well.'}` : ''}
        ${kisP ? ` Kismet Feather: ${coins(kisP)}.` : ''}</p>`;
    const cur = rows.find(r => r.chest === st.chest);
    renderMineDungeon(cur, keyP, kisP);
    renderLoot('#dLoot', `What's in ${an(cur.chest)} chest`, cur.s.rows.filter(r => r.mean > 0.0005).map(r => ({ ...r, chance: r.kind === 'roll' ? r.appear : null })), cur.s.value);
    renderAllFloors();
  }

  function renderMineDungeon(cur, keyP, kisP) {
    const t = cur.sim.table;
    const mine = st.mineD[st.floor + cur.chest] || (st.mineD[st.floor + cur.chest] = { got: {}, ess: {}, cost: '' });
    const items = t.map((e, i) => ({ e, i })).filter(x => x.e.kind === 'roll' && cur.s.rows[x.i].mean > 0)
      .sort((a, b) => (cur.s.rows[b.i].price || 0) * b.e.amt - (cur.s.rows[a.i].price || 0) * a.e.amt);
    const essIds = [...new Set(t.filter(e => /^ESSENCE_/.test(e.id || '')).map(e => e.id))];
    let value = 0, cost = cur.sim.base;
    for (const { e, i } of items) if (mine.got[i]) { value += e.amt * (cur.s.rows[i].price || 0); cost += e.cost; }
    for (const id of essIds) value += (+mine.ess[id] || 0) * (sellPrice(id) || 0);
    const typed = mine.cost !== '' && +mine.cost >= 0;
    if (typed) cost = +mine.cost;
    const profit = value - cost;
    const anything = Object.values(mine.got).some(Boolean) || essIds.some(id => +mine.ess[id] > 0);
    const k = E.kismet(profit, cur.s, kisP || 0);
    const verdicts = anything ? [
      cost === 0 ? `<div class="ch-v good"><b>Free chest.</b> Open it unless you're spending your one claim on a better chest.</div>`
        : `<div class="ch-v ${cls(profit)}"><b>${profit > 0 ? 'Worth opening' : 'Not worth opening'}</b>: ${coins(value)} of loot for ${coins(cost)}, ${signed(profit)}.</div>`,
      keyP ? `<div class="ch-v ${profit > keyP ? 'good' : 'bad'}"><b>As a second chest with a Dungeon Chest Key</b> (${coins(keyP)}): ${profit > keyP ? 'yes' : 'no'}, ${signed(profit - keyP)} after the key.</div>` : '',
      kisP ? `<div class="ch-v ${k.reroll ? 'good' : ''}"><b>${k.reroll ? 'Reroll it with a Kismet Feather' : 'Keep it, don\'t reroll'}</b>: a fresh ${cur.chest} chest is worth about ${coins(k.rerollWorth + kisP)} to you (bad ones count as zero), ${coins(k.rerollWorth)} after the ${coins(kisP)} feather, against ${coins(k.keep)} now. A reroll beats what you have ${pct(k.beat)} of the time.</div>` : '',
    ].join('') : `<p class="hint">Tick what's in your chest (Croesus shows it when you click the run). We work out the value, the cost and whether to reroll.</p>`;
    $('#dMine').innerHTML = `
      <div class="card ch-mine">
        <div class="ch-mine-h"><h3>Check the ${cur.chest} chest you got</h3>
          <select id="mineChest" aria-label="Chest">${chestsOf(st.floor).map(c => `<option ${c === cur.chest ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <button class="btn small ghost" id="mineClear">Clear</button></div>
        <div class="ch-got">${items.map(({ e, i }) => `<label class="ch-item ${mine.got[i] ? 'on' : ''}"><input type="checkbox" data-got="${i}" ${mine.got[i] ? 'checked' : ''}>${icon(e.id)}<span>${amt(e.amt)}${U.esc(e.name)}</span><small>${coins(e.amt * (cur.s.rows[i].price || 0))}${e.cost ? ` · costs +${coins(e.cost)}` : ''}</small></label>`).join('')}</div>
        <div class="controls">
          ${essIds.map(id => `<label class="field"><span>${icon(id)}${U.esc((t.find(e => e.id === id) || {}).name || id)} (total)</span>
            <input type="number" min="0" step="1" data-ess="${id}" value="${mine.ess[id] || ''}" placeholder="0"></label>`).join('')}
          <label class="field">Cost Croesus shows
            <input type="number" min="0" step="1000" id="mineCost" value="${typed ? mine.cost : ''}" placeholder="${U.num(cost)}"></label>
        </div>
        ${verdicts}
      </div>`;
  }

  /** Every floor's best chest, so you can see which floors pay. */
  function renderAllFloors() {
    const box = $('#dFloors');
    if (!box.dataset.open) { box.innerHTML = `<button class="btn ghost" id="allFloors">Compare every floor</button>`; return; }
    const kisP = buyPrice('KISMET_FEATHER') || 0;
    const rows = FLOORS.map(f => {
      const r = floorStats(f), paid = r.filter(x => x.s.cost > 0).sort((a, b) => b.s.profit - a.s.profit);
      const b = paid[0], wood = r.find(x => x.chest === 'Wood');
      return { f, b, wood, kis: b ? b.s.keepBest - kisP : null };
    });
    box.innerHTML = `<h3 class="ch-h">Every floor at a glance</h3>
      <div class="table-wrap"><table class="table ch-table"><thead><tr><th>Floor</th><th>Best paid chest</th><th class="num">Average profit</th><th class="num">Pays off</th><th class="num">Free Wood chest</th></tr></thead>
      <tbody>${rows.map(r => `<tr data-goto="${r.f}"><td>${r.f}</td><td>${r.b ? r.b.chest : '—'}</td><td class="num ${cls(r.b && r.b.s.profit)}">${r.b ? signed(r.b.s.profit) : '—'}</td><td class="num">${r.b ? pct(r.b.s.winChance) : '—'}</td><td class="num">${r.wood ? coins(r.wood.s.value) : '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">Uses your quality settings above. Click a floor to open it.</p>`;
  }

  /* ---------------- Kuudra ---------------- */
  function keyCost(tier) {
    if (st.keyOverride !== '' && +st.keyOverride >= 0) return { v: +st.keyOverride, how: 'your price' };
    const opts = (keyRecipes[E.KUUDRA_KEYS[tier]] || []).filter(r => r.type === 'npc' && /EMISSARY/.test(r.npc || ''));
    // Both Emissaries ask the same coins for a tier (200k / 400k / 750k / 1.5M / 3M); the item data has one odd Mage row
    // for the Basic key (7,600 coins), so every option uses the highest coin price listed for the tier.
    const coinsFor = Math.max(0, ...opts.map(r => (r.in.find(x => x[0] === 'SKYBLOCK_COIN') || [0, 0])[1]));
    let best = null;
    for (const r of opts) {
      const fac = /MAGE/.test(r.npc) ? 'MAGE' : 'BARBARIAN';
      if (st.faction !== 'cheapest' && st.faction !== fac) continue;
      let v = 0, ok = true;
      for (const [id, n] of r.in) { if (id === 'SKYBLOCK_COIN') v += coinsFor; else { const p = buyPrice(id); if (p == null) ok = false; else v += p * n; } }
      if (ok && (!best || v < best.v)) best = { v, how: (fac === 'MAGE' ? 'Mage' : 'Barbarian') + ' Emissary: ' + r.in.map(([id, n]) => id === 'SKYBLOCK_COIN' ? coins(coinsFor) + ' coins' : n + '× ' + U.pretty(id)).join(' + ') };
    }
    return best || { v: 0, how: 'no price' };
  }
  function tierStats(tier) {
    const tab = E.kuudraTable(wiki, tier);
    const key = keyCost(tier);
    return { tier, tab, key, s: E.kuudraStats(tab, sellPrice, key.v) };
  }

  function renderKuudra() {
    $('#tiers').innerHTML = E.KUUDRA_TIERS.map(t => `<button class="chip ${t === st.tier ? 'on' : ''}" data-tier="${t}">${t}</button>`).join('');
    $('#kSetSum').textContent = '· ' + [st.keyOverride !== '' ? 'key ' + coins(+st.keyOverride) : st.faction === 'cheapest' ? 'cheapest Emissary' : st.faction.toLowerCase() + ' key', st.sell === 'offer' ? 'sell offers' : 'instant sell'].join(', ');
    if (!bazaar) { $('#kTable').innerHTML = `<p class="empty-note">${U.esc(priceErr || 'Loading prices…')}</p>`; $('#kMine').innerHTML = $('#kLoot').innerHTML = $('#kTiers').innerHTML = ''; return; }
    const cur = tierStats(st.tier), s = cur.s, kisP = buyPrice('KISMET_FEATHER');
    $('#kTable').innerHTML = `
      <h3 class="ch-h">${st.tier} Kuudra</h3>
      <div class="stats">
        <div class="stat"><div class="k">Free chest</div><div class="v">${coins(s.freeValue)}</div><div class="hint">always take it</div></div>
        <div class="stat"><div class="k">Paid chest loot</div><div class="v">${coins(s.value)}</div><div class="hint">${coins(s.guaranteed)} guaranteed + 2 rolled slots</div></div>
        <div class="stat"><div class="k">Key</div><div class="v">${coins(cur.key.v)}</div><div class="hint">${U.esc(cur.key.how)}</div></div>
        <div class="stat"><div class="k">Average profit</div><div class="v ${cls(s.profit)}">${signed(s.profit)}</div><div class="hint">pays off ${pct(s.winChance)} of the time</div></div>
      </div>
      <p class="hint">Bad / typical / good paid chest after the key: <span class="${cls(s.p10)}">${signed(s.p10)}</span> / <span class="${cls(s.p50)}">${signed(s.p50)}</span> / <span class="${cls(s.p90)}">${signed(s.p90)}</span>.
        ${s.profit > 0 ? 'On average the paid chest is worth the key here.' : 'On average the paid chest isn\'t worth the key here; open it only when it rolled something good.'}
        ${kisP ? ` Kismet Feather: ${coins(kisP)}.` : ''}${s.missing.length ? ` No price for: ${s.missing.slice(0, 6).map(r => U.esc(r.name)).join(', ')}${s.missing.length > 6 ? '…' : ''} (counted as 0).` : ''}</p>`;
    renderMineKuudra(cur, kisP);
    const rows = [...s.always.map(r => ({ ...r, chance: 1, slot: 'Guaranteed' })), ...s.first.map(r => ({ ...r, chance: r.appear, slot: 'Slot 1' })), ...s.second.map(r => ({ ...r, chance: r.appear, slot: 'Slot 2' }))];
    renderLoot('#kLoot', `What's in ${an(st.tier)} paid chest`, rows, s.value);
    renderAllTiers();
  }

  function renderMineKuudra(cur, kisP) {
    const s = cur.s, m = st.mineK[st.tier] || (st.mineK[st.tier] = { a: '', b: '' });
    const opt = (list, sel) => `<option value="">Pick the item…</option>` + list.map((r, i) => ({ r, i })).sort((x, y) => (y.r.price || 0) * y.r.amt - (x.r.price || 0) * x.r.amt)
      .map(({ r, i }) => `<option value="${i}" ${String(i) === String(sel) ? 'selected' : ''}>${r.amt !== 1 ? r.amt + '× ' : ''}${U.esc(r.name)} (${coins(r.amt * (r.price || 0))})</option>`).join('');
    const a = m.a !== '' ? s.first[+m.a] : null, b = m.b !== '' ? s.second[+m.b] : null;
    let html = '';
    if (a && b) {
      const value = s.guaranteed + a.amt * (a.price || 0) + b.amt * (b.price || 0), profit = value - cur.key.v;
      const k = E.kismet(profit, s, kisP || 0, true);
      html = `<div class="ch-v ${cls(profit)}"><b>${profit > 0 ? 'Worth the key' : 'Not worth the key'}</b>: ${coins(value)} of loot (${coins(s.guaranteed)} guaranteed) for a ${coins(cur.key.v)} key, ${signed(profit)}.</div>` +
        (kisP ? `<div class="ch-v ${k.reroll ? 'good' : ''}"><b>${k.reroll ? 'Reroll it with a Kismet Feather' : 'Keep it, don\'t reroll'}</b>: a fresh ${st.tier} paid chest is worth about ${coins(k.rerollWorth + kisP)} to you after the key (bad ones count as zero), ${coins(k.rerollWorth)} after the ${coins(kisP)} feather, against ${coins(k.keep)} now. A reroll beats it ${pct(k.beat)} of the time.</div>` : '');
    } else html = `<p class="hint">Pick the two items in your paid chest (the guaranteed essence and teeth are counted for you).</p>`;
    $('#kMine').innerHTML = `<div class="card ch-mine">
      <div class="ch-mine-h"><h3>Check the paid chest you got</h3><button class="btn small ghost" id="kClear">Clear</button></div>
      <div class="controls">
        <label class="field grow">First slot<select id="kA">${opt(s.first, m.a)}</select></label>
        <label class="field grow">Second slot<select id="kB">${opt(s.second, m.b)}</select></label>
      </div>${html}</div>`;
  }

  function renderAllTiers() {
    const kisP = buyPrice('KISMET_FEATHER') || 0;
    $('#kTiers').innerHTML = `<h3 class="ch-h">Every tier at a glance</h3>
      <div class="table-wrap"><table class="table ch-table"><thead><tr><th>Tier</th><th class="num">Free chest</th><th class="num">Paid chest loot</th><th class="num">Key</th><th class="num">Average profit</th><th class="num">Pays off</th></tr></thead>
      <tbody>${E.KUUDRA_TIERS.map(t => { const r = tierStats(t); return `<tr data-gotier="${t}" class="${t === st.tier ? 'sel' : ''}"><td>${t}</td><td class="num">${coins(r.s.freeValue)}</td><td class="num">${coins(r.s.value)}</td><td class="num">${coins(r.key.v)}</td><td class="num ${cls(r.s.profit)}">${signed(r.s.profit)}</td><td class="num">${pct(r.s.winChance)}</td></tr>`; }).join('')}</tbody></table></div>
      ${st.keyOverride !== '' ? '<p class="hint">Your typed key cost is used for every tier.</p>' : ''}`;
  }

  /* ---------------- shared loot table ---------------- */
  function renderLoot(sel, title, rows, total) {
    const list = rows.slice().sort((a, b) => (b.each || 0) - (a.each || 0));
    $(sel).innerHTML = `<details class="ch-loot"><summary><h3 class="ch-h">${U.esc(title)}</h3> <span class="hint">where the ${coins(total)} average comes from</span></summary>
      <div class="table-wrap"><table class="table ch-table"><thead><tr><th>Item</th>${rows.some(r => r.slot) ? '<th>Slot</th>' : ''}<th class="num">Chance</th><th class="num">Price</th><th class="num">Per chest</th><th class="num">Share</th></tr></thead>
      <tbody>${list.map(r => `<tr><td class="item-cell">${icon(r.id)}${amt(r.amt)}${itemLink(r.id, r.name)}${r.cost ? ` <small class="hint">+${coins(r.cost)} to open</small>` : ''}</td>${r.slot ? `<td>${r.slot}</td>` : rows.some(x => x.slot) ? '<td></td>' : ''}
        <td class="num">${r.chance == null ? (r.mean ? '≈' + (r.mean * r.amt).toFixed(r.mean * r.amt < 10 ? 1 : 0) + ' each' : '') : pct(r.chance)}</td>
        <td class="num">${r.price == null ? '<span class="muted">no price</span>' : coins(r.price)}</td>
        <td class="num">${r.each == null ? '—' : coins(r.each)}</td>
        <td class="num">${r.each && total > 0 ? pct(r.each / total) : ''}</td></tr>`).join('')}</tbody></table></div></details>`;
    const d = $(sel + ' details');
    if (st['open' + sel]) d.open = true;
    d.addEventListener('toggle', () => { st['open' + sel] = d.open; save(); });
  }

  /* ---------------- page ---------------- */
  function render() {
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === st.tab));
    document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== st.tab; });
    $('#splus').checked = !!st.splus; $('#treasure').value = st.treasure; $('#bossLuck').value = String(st.bossLuck); $('#box').value = st.box;
    document.querySelectorAll('.sellMode').forEach(s => { s.value = st.sell; });
    $('#faction').value = st.faction; $('#keyOverride').value = st.keyOverride;
    $('#priceAge').textContent = bazaar ? Math.max(0, Math.round((Date.now() - pricesAt) / 60000)) + 'm ago' : priceErr ? 'offline' : '…';
    $('#priceInfo').innerHTML = bazaar ? `Bazaar + lowest BIN · <a href="#" id="refresh">refresh</a>` : '';
    if (!wiki) return;
    if (st.tab === 'dungeon') renderDungeon();
    if (st.tab === 'kuudra') renderKuudra();
    save();
  }

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tab],[data-floor],[data-chest],[data-tier],[data-goto],[data-gotier],#allFloors,#mineClear,#kClear,#refresh');
    if (!t) return;
    if (t.dataset.tab) { st.tab = t.dataset.tab; location.hash = t.dataset.tab; }
    else if (t.dataset.floor) st.floor = t.dataset.floor;
    else if (t.dataset.chest) st.chest = t.dataset.chest;
    else if (t.dataset.tier) st.tier = t.dataset.tier;
    else if (t.dataset.goto) { st.floor = t.dataset.goto; window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (t.dataset.gotier) st.tier = t.dataset.gotier;
    else if (t.id === 'allFloors') $('#dFloors').dataset.open = '1';
    else if (t.id === 'mineClear') delete st.mineD[st.floor + st.chest];
    else if (t.id === 'kClear') delete st.mineK[st.tier];
    else if (t.id === 'refresh') { e.preventDefault(); loadPrices(); }
    render();
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'splus') st.splus = t.checked;
    else if (t.id === 'treasure') st.treasure = t.value;
    else if (t.id === 'bossLuck') st.bossLuck = +t.value;
    else if (t.id === 'box') st.box = Math.max(0, Math.min(13, Math.round(+t.value || 0)));
    else if (t.classList.contains('sellMode')) st.sell = t.value;
    else if (t.id === 'faction') st.faction = t.value;
    else if (t.id === 'keyOverride') st.keyOverride = t.value === '' ? '' : String(Math.max(0, +t.value || 0));
    else if (t.id === 'mineChest') st.chest = t.value;
    else if (t.dataset.got != null) { const m = st.mineD[st.floor + st.chest]; m.got[t.dataset.got] = t.checked; }
    else if (t.dataset.ess) { const m = st.mineD[st.floor + st.chest]; m.ess[t.dataset.ess] = t.value === '' ? '' : Math.max(0, +t.value || 0); }
    else if (t.id === 'mineCost') { const m = st.mineD[st.floor + st.chest]; m.cost = t.value === '' ? '' : String(Math.max(0, +t.value || 0)); }
    else if (t.id === 'kA' || t.id === 'kB') { const m = st.mineK[st.tier]; m[t.id === 'kA' ? 'a' : 'b'] = t.value; }
    else return;
    render();
  });

  function loadPrices() {
    priceErr = '';
    const a = U.hypixel('/v2/skyblock/bazaar').then(j => { bazaar = j.products || {}; pricesAt = j.lastUpdated || Date.now(); })
      .catch(err => { console.error(err); if (!bazaar) priceErr = "Couldn't load Bazaar prices. Try again in a minute."; });
    const b = fetch('https://lb.tricked.pro/lowestbins').then(r => r.json()).then(j => { lbin = j; }).catch(() => { lbin = lbin || {}; });
    return Promise.all([a, b]).then(render);
  }

  const hashTab = location.hash.slice(1);
  if (['dungeon', 'kuudra', 'how'].includes(hashTab)) st.tab = hashTab;
  render();
  Promise.all([
    fetch('../data/codex/wiki.json').then(r => r.json()),
    fetch('../data/shards.json').then(r => r.json()).catch(() => ({ shards: [] })),
    fetch('../data/recipes.json').then(r => r.json()).catch(() => ({ items: {} })),
  ]).then(([w, sh, rec]) => {
    wiki = w;
    // ATTRIBUTE_SHARD_<old attribute>;1 -> SHARD_<mob> on the Bazaar, matched by the shard's name ("Kraken Shard" -> Kraken)
    const byName = new Map((sh.shards || []).map(s => [s.name, s.id]));
    const each = e => { const m = (e.id || '').match(/^ATTRIBUTE_SHARD_(.+);\d+$/); if (m && byName.has(e.name.replace(/ Shard$/, ''))) shardIds[m[1]] = byName.get(e.name.replace(/ Shard$/, '')); };
    for (const t of Object.values(w.types.kuudra_chest.tiers)) for (const l of Object.values(t)) l.forEach(each);
    for (const f of Object.values(w.types.dungeon_chest.floors)) for (const l of Object.values(f)) l.forEach(each);
    for (const id of Object.values(E.KUUDRA_KEYS)) keyRecipes[id] = (rec.items || {})[id] || [];
    render();
    loadPrices();
    setInterval(loadPrices, 5 * 60 * 1000);
  }).catch(err => { console.error(err); $('#dTable').innerHTML = $('#kTable').innerHTML = '<p class="empty-note">Couldn\'t load the chest tables.</p>'; });
})();
