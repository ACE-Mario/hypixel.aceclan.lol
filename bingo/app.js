'use strict';
/* Bingo Helper: this month's card (public /v2/resources/skyblock/bingo), the player's completed goals
   (/v2/skyblock/bingo through the clan PC relay), progress from their Bingo profile, and the quickest order to
   finish. The maths is in engine.js (tested by scripts/test_bingo_engine.js). */

const KEY = 'ace-hypixel.bingo.v1';
const $ = s => document.querySelector(s);
const E = window.BingoEngine;
let st = Object.assign({ player: '', manual: {} }, U.readLS(KEY, {}));
const save = () => U.writeLS(KEY, st);

let D = null, card = null, collections = {};
let who = null;            // { name, uuid, events, ev, member, profile, me, note }
let A = null;              // engine analysis
let open = null;           // tile index shown in the detail box

const short = n => n >= 1e9 ? (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'
  : n >= 1e4 ? Math.round(n / 1e3) + 'k' : U.num(n);
const dots = (n, sure) => `<span class="bdots${sure ? '' : ' guess'}" title="Difficulty ${n} of 5${sure ? '' : ' (best guess)'}">${'●'.repeat(n)}${'○'.repeat(5 - n)}</span>`;
const manualSet = () => new Set((card && st.manual[card.id]) || []);

/* ---------- event clock ---------- */
function clock() {
  if (!card) return;
  const now = Date.now();
  const k = $('#clockK'), v = $('#clockV'), h = $('#clockHint');
  if (now < card.start) { k.textContent = 'Starts in'; v.textContent = U.countdown((card.start - now) / 1000); h.textContent = U.when(card.start / 1000); }
  else if (now < card.end) { k.textContent = 'Ends in'; v.textContent = U.countdown((card.end - now) / 1000); h.textContent = U.when(card.end / 1000); }
  else {
    // Bingo runs the first week of every month; the NPC stays 3 days after for the shop and item transfers.
    // Same day and time as this card's start, one month on (or later if that has passed too).
    const next = new Date(card.start);
    while (next <= now) next.setUTCMonth(next.getUTCMonth() + 1);
    k.textContent = 'Next Bingo in'; v.textContent = U.countdown((next - now) / 1000);
    h.textContent = `This card ended ${U.when(card.end / 1000)}. A new card comes out at the start of each month.`;
  }
}

/* ---------- loading ---------- */
async function loadCard() {
  const [d, c, cols] = await Promise.all([
    fetch('../data/bingo.json', { cache: 'no-cache' }).then(r => r.json()),
    U.hypixel('/v2/resources/skyblock/bingo'),
    U.hypixel('/v2/resources/skyblock/collections').catch(() => ({})),
  ]);
  D = d; card = c;
  for (const cat of Object.values(cols.collections || {})) for (const [id, it] of Object.entries(cat.items || {})) collections[it.name] = id;
  const modes = { EXTREME: 'Extreme · double points', SECRET: 'Secret' };
  if (modes[card.modifier]) { $('#mode').textContent = modes[card.modifier]; $('#mode').className = 'badge soon'; $('#mode').hidden = false; }
  $('#eventName').textContent = `${card.name ? card.name + ' card' : 'This month\'s card'}: what you've done, how hard each goal is, and the quickest way to finish the rest.`;
  clock(); setInterval(clock, 1000);
}

async function itemsOf(m) {
  const inv = m.inventory || {}, ids = [], acc = new Set();
  const srcs = [inv.inv_armor, inv.equipment_contents, inv.inv_contents, inv.ender_chest_contents, inv.wardrobe_contents,
    inv.personal_vault_contents, ...Object.values(inv.backpack_contents || {}), ...Object.values(inv.bag_contents || {})];
  for (const s of srcs) {
    if (!s || !s.data) continue;
    try {
      const list = await U.nbtItems(s.data);
      for (const it of list) { ids.push(it.id); if (s === (inv.bag_contents || {}).talisman_bag) acc.add(it.id); }
    } catch (e) { console.error(e); }
  }
  const apiOn = srcs.some(s => s && s.data);
  return { items: ids, accessories: apiOn && (inv.bag_contents || {}).talisman_bag ? [...acc] : null, apiOn };
}

async function loadPlayer(name, force) {
  const l = U.login();
  const msg = $('#whoMsg');
  $('#whoRefresh').hidden = true;
  if (!name) {
    who = null;
    msg.innerHTML = 'Showing the card on its own. <a href="../?login">Log in</a> or type a name to see someone\'s progress.';
    render(); return;
  }
  msg.textContent = `Loading ${name}'s Bingo…`;
  try {
    const p = l && l.name.toLowerCase() === name.toLowerCase() ? { name: l.name, uuid: l.uuid } : await U.lookupPlayer(name);
    if (force) for (const k of Object.keys(sessionStorage)) if (k.startsWith('ace-hypixel.bingo')) sessionStorage.removeItem(k);
    const [bingo, profiles] = await Promise.all([
      U.hypixel('/v2/skyblock/bingo?uuid=' + p.uuid).catch(e => { if (e.status === 404) return { events: [] }; throw e; }),
      U.skyblockProfiles(p.uuid).catch(e => { console.error(e); return []; }),
    ]);
    const events = bingo.events || [];
    const ev = events.find(e => e.key === card.id) || null;
    const bp = profiles.find(x => x.game_mode === 'bingo');
    const member = bp ? bp.members[p.uuid] : null;
    let me = null, note = '';
    if (member) {
      const it = await itemsOf(member);
      me = E.buildMe({ member, profile: bp, items: it.items, accessories: it.accessories, collections });
      if (!it.apiOn) note = ' The Inventory API is off on this profile, so accessories and talismans aren\'t counted.';
    }
    who = { ...p, events, ev, member, me, at: Date.now() };
    const parts = [];
    if (ev) parts.push(`${ev.points} points, ${(ev.completed_goals || []).length} goals done`);
    else parts.push(events.length ? 'hasn\'t played this card' : 'has never played Bingo');
    if (ev && !member) parts.push(Date.now() > card.end ? 'the Bingo profile is gone now the event is over' : 'no Bingo profile found');
    msg.innerHTML = `<img src="${U.avatar(p.uuid, 24)}" alt="" width="20" height="20"> <b>${U.esc(p.name)}</b> · ${U.esc(parts.join(' · '))}.${U.esc(note)}`;
    $('#whoRefresh').hidden = false;
  } catch (e) {
    console.error(e);
    who = null;
    msg.textContent = U.apiError(e);
  }
  render();
}

/* ---------- drawing ---------- */
function render() {
  if (!card) return;
  const done = new Set([...(who && who.ev ? who.ev.completed_goals || [] : []), ...manualSet()]);
  A = E.analyse(card, D, who && who.me, done);
  stats(); drawCard(); drawPlan(); drawDetail(); drawHistory();
}

function stats() {
  const linesDone = A.lines.filter(L => L.done).length;
  const pts = who && who.ev ? who.ev.points : A.points.personal + A.points.lines;
  $('#stats').innerHTML = `
    <div class="stat"><div class="k">Bingo points${who && who.ev ? '' : ' (if ticked)'}</div><div class="v">${pts} <small class="muted">/ ${A.points.max}</small></div>
      <div class="bar"><span style="width:${Math.min(100, pts / A.points.max * 100)}%"></span></div></div>
    <div class="stat"><div class="k">Personal goals</div><div class="v">${A.personalDone} <small class="muted">/ 20</small></div>
      <div class="bar${A.personalDone === 20 ? ' full' : ''}"><span style="width:${A.personalDone / 20 * 100}%"></span></div></div>
    <div class="stat"><div class="k">Lines done</div><div class="v">${linesDone} <small class="muted">/ 12</small></div>
      <div class="bar"><span style="width:${linesDone / 12 * 100}%"></span></div></div>
    <div class="stat"><div class="k">Points still on the card</div><div class="v">${A.points.left}</div>
      <div class="hint">${A.personalDone === 20 ? 'Card finished: claim your Bingo Card from Jerry.' : `${20 - A.personalDone} goals + line bonuses`}</div></div>`;
}

function lineMark(L) {
  const cls = L.done ? 'ok' : L.left === 1 ? 'one' : '';
  return `<div class="bline ${cls}" title="${U.esc(L.name)}: ${L.done ? 'done' : L.left + ' left'} (+${L.bonus})">${L.done ? '✓' : '+' + L.bonus}</div>`;
}

function drawCard() {
  const cells = [];
  const ln = id => A.lines.find(L => L.id === id);
  cells.push(lineMark(ln('d1')));
  for (let c = 0; c < 5; c++) cells.push(lineMark(ln('c' + c)));
  cells.push('<div></div>');
  for (let r = 0; r < 5; r++) {
    cells.push('<div></div>');
    for (let c = 0; c < 5; c++) {
      const t = A.tiles[r * 5 + c];
      if (!t) { cells.push('<div class="btile empty"></div>'); continue; }
      let foot;
      if (t.community) {
        const pct = Math.min(100, t.progressN / t.next * 100);
        foot = `<div class="bmeta">Tier ${U.roman(t.tier) || '0'} · ${short(t.progressN)}/${short(t.next)}</div><div class="bar${t.tier >= t.tiers.length ? ' full' : ''}"><span style="width:${pct}%"></span></div>`;
      } else if (t.done) {
        foot = `<div class="bmeta">${dots(t.level, t.sure)}</div>`;
      } else {
        const p = t.prog;
        foot = `<div class="bmeta">${dots(t.level, t.sure)}${p ? ` <span>${short(p.have)}/${short(p.need)}</span>` : ''}</div>`
          + (p ? `<div class="bar${t.ready ? ' full' : ''}"><span style="width:${t.frac * 100}%"></span></div>` : '');
      }
      const cls = ['btile', t.community ? 'comm' : '', t.done ? 'done' : '', t.ready ? 'ready' : '', open === t.i ? 'sel' : '',
        manualSet().has(t.id) ? 'manual' : ''].join(' ');
      cells.push(`<button type="button" class="${cls}" data-i="${t.i}" title="${U.esc(t.lore)}">
        <div class="bname">${t.done && !t.community ? '✓ ' : ''}${U.esc(t.name)}</div>${foot}</button>`);
    }
    cells.push(lineMark(ln('r' + r)));
  }
  cells.push(lineMark(ln('d2')));
  $('#card').innerHTML = cells.join('');
}

function drawPlan() {
  const q = A.quickest;
  const ready = A.tiles.filter(t => t.ready && !t.done);
  let html = '';
  if (ready.length) html += `<div class="bnote ok">Already met on your profile: <b>${ready.map(t => U.esc(t.name)).join(', ')}</b>. Open your Bingo card in game to tick ${ready.length > 1 ? 'them' : 'it'} off.</div>`;
  if (q) html += `<div class="bnote">Quickest Bingo: <b>${U.esc(q.name)}</b>, ${q.left} goal${q.left > 1 ? 's' : ''} left (${A.tiles.filter(t => q.tiles.includes(t.i) && !t.done && !t.community).map(t => U.esc(t.name)).join(', ')}) for +${q.bonus}${q.waitingOnCommunity ? ', once its Community Goal reaches Tier I' : ''}.</div>`;
  if (!A.plan.length) html += '<p class="hint">Every personal goal is done. Nice.</p>';
  else html += `<p class="hint">Do them in this order for the most points per hour. Easy goals and goals that finish a row or column come first; dots are difficulty, the bar is how far you are.</p>`;
  $('#quick').innerHTML = html;
  $('#plan').innerHTML = A.plan.map(s => {
    const t = s.tile;
    return `<li class="${t.ready ? 'ready' : ''}" data-i="${t.i}">
      <div class="bp-top"><b>${U.esc(t.name)}</b> ${dots(t.level, t.sure)} <span class="bp-pts">+${s.points}${s.finishes.length ? ` · finishes ${s.finishes.map(L => U.esc(L.name)).join(' + ')}` : ''}</span></div>
      <div class="bp-lore">${U.esc(t.lore)}</div>
      ${t.prog ? `<div class="bp-prog"><div class="bar${t.ready ? ' full' : ''}"><span style="width:${t.frac * 100}%"></span></div><small>${U.num(t.prog.have)} / ${U.num(t.prog.need)} ${U.esc(t.prog.unit)}</small></div>` : ''}
      <div class="bp-total">${s.total} pts</div></li>`;
  }).join('');
}

function drawDetail() {
  const box = $('#detail');
  const t = open !== null && A.tiles[open];
  if (!t) { box.hidden = true; return; }
  box.hidden = false;
  const tip = t.tip;
  const inLines = A.lines.filter(L => L.tiles.includes(t.i));
  let body = `<div class="bd-head"><h3>${U.esc(t.name)}</h3><button type="button" class="btn ghost small" data-close>Close</button></div>
    <p>${U.mcText(t.g.lore || '')}</p>`;
  if (t.community) {
    body += `<p><b>Community Goal</b>: everyone playing Bingo adds to it. Tier ${U.roman(t.tier) || '0'} of ${t.tiers.length}, ${U.num(t.progressN)} so far, next tier at ${U.num(t.next)}.
      Each tier pays up to 7 points depending on how much you helped (top 1%), and 1 point for anyone who chipped in.</p>`;
  } else {
    const p = t.prog;
    body += `<p>Difficulty ${dots(t.level, t.sure)} ${t.level}/5${t.sure ? '' : ' <span class="muted">(best guess)</span>'}${(D.goals[t.name] || {}).group ? ` · only one ${U.esc(D.goals[t.name].group)} goal per card` : ''}</p>`;
    if (p) body += `<p>Your profile: <b>${U.num(p.have)}</b> / ${U.num(p.need)} ${U.esc(p.unit)}${t.ready ? ' · <span class="ok">met, tick it off in game</span>' : ''}${p.text ? ' · ' + U.esc(p.text) : ''}</p>`;
    else if (!t.done && who && who.me) body += '<p class="muted">Hypixel\'s API doesn\'t show this one, so check it in game.</p>';
  }
  if (tip) {
    body += `<div class="bd-tip"><b>${U.esc((tip.note || []).join(' '))}</b>${tip.difficulty ? ` <span class="chip">${U.esc(tip.difficulty)}</span>` : ''}
      <p>${U.esc((tip.guide || []).join(' '))}</p></div>`;
  }
  body += `<p class="hint">In ${inLines.map(L => `${U.esc(L.name)} (${L.done ? 'done' : L.left + ' left'}, +${L.bonus})`).join(', ')}.</p>`;
  if (!t.community) {
    const apiDone = who && who.ev && (who.ev.completed_goals || []).includes(t.id);
    body += apiDone ? '<p class="ok">Done on your Bingo profile.</p>'
      : `<label class="bd-tick"><input type="checkbox" data-tick="${U.esc(t.id)}" ${manualSet().has(t.id) ? 'checked' : ''}> I've done this (the API can be a few minutes behind)</label>`;
  }
  body += `<p class="hint"><a href="https://hypixelskyblock.minecraft.wiki/w/Special:Search?search=${encodeURIComponent(t.name + ' bingo')}" target="_blank" rel="noopener">Search the wiki</a></p>`;
  box.innerHTML = body;
}

function drawHistory() {
  const evs = (who && who.events) || [];
  $('#histH').hidden = !evs.length;
  if (!evs.length) { $('#hist').innerHTML = ''; return; }
  const best = Math.max(...evs.map(e => e.points || 0));
  $('#hist').innerHTML = `<div class="table-wrap"><table class="table bhist"><thead><tr><th>Event</th><th>Points</th><th>Goals</th><th></th></tr></thead><tbody>
    ${evs.slice().reverse().map(e => `<tr><td>Event #${e.key}${e.key === card.id ? ' <span class="badge live">this card</span>' : ''}</td><td>${e.points || 0}${e.points === best && best ? ' ★' : ''}</td>
      <td>${(e.completed_goals || []).length}</td><td><div class="bar"><span style="width:${best ? (e.points || 0) / best * 100 : 0}%"></span></div></td></tr>`).join('')}
    </tbody></table></div>`;
}
/* ---------- events ---------- */
document.addEventListener('click', e => {
  const tile = e.target.closest('[data-i]');
  if (tile && (tile.closest('#card') || tile.closest('#plan'))) {
    const i = +tile.dataset.i;
    open = open === i && tile.closest('#card') ? null : i;
    drawCard(); drawDetail();
    if (tile.closest('#plan')) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (e.target.closest('[data-close]')) { open = null; drawCard(); drawDetail(); }
});
document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.tick;
  if (!id) return;
  const s = manualSet();
  if (e.target.checked) s.add(id); else s.delete(id);
  st.manual = { [card.id]: [...s] };     // only the current card's ticks are kept
  save(); render();
});
$('#who').addEventListener('submit', e => {
  e.preventDefault();
  const n = $('#whoName').value.trim();
  st.player = n; save();
  const u = new URL(location.href);
  if (n) u.searchParams.set('player', n); else u.searchParams.delete('player');
  history.replaceState(null, '', u);
  loadPlayer(n || (U.login() || {}).name || '', false);
});
$('#whoRefresh').addEventListener('click', () => who && loadPlayer(who.name, true));

(async () => {
  try { await loadCard(); } catch (e) {
    console.error(e);
    $('#whoMsg').textContent = 'Could not load this month\'s Bingo card from Hypixel. Try refreshing in a minute.';
    return;
  }
  const q = new URLSearchParams(location.search).get('player');
  const name = q || st.player || (U.login() || {}).name || '';
  $('#whoName').value = q || st.player || '';
  render();
  loadPlayer(name, false);
})();
