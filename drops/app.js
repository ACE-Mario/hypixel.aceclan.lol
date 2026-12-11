'use strict';
// Drop Trackers: reads jerry.aceclan.lol/mc/drops-public (the Hypixel tracker on the clan PC).

const JERRY = 'https://jerry.aceclan.lol';
const $ = id => document.getElementById(id);
const st = { data: null, tab: null, who: 'all', open: new Set(), fail: 0 };
const ORDER = ['powder_mining', 'nucleus', 'dungeons', 'kuudra', 'slayer', 'fishing', 'diana', 'pests', 'rare_drops', 'pickups'];

const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
function merge(list) {
  const out = {};
  for (const items of list) for (const [k, v] of Object.entries(items || {})) out[k] = (out[k] || 0) + v;
  return out;
}
const perHour = (n, sec) => sec >= 60 ? n / (sec / 3600) : null;
const fmtRate = r => r == null ? '–' : r >= 100 ? U.num(Math.round(r)) : r.toFixed(r >= 10 ? 1 : 2);
const me = () => (U.login() || {}).name || '';

/** Players in a {player: {item: n}} map, filtered by the player picker. */
function pick(players) {
  if (st.who === 'all') return players || {};
  return (players || {})[st.who] ? { [st.who]: players[st.who] } : {};
}

function itemTable(players, seconds, { limit = 0 } = {}) {
  const names = Object.keys(players).sort((a, b) => sum(players[b]) - sum(players[a]));
  const all = merge(Object.values(players));
  let rows = Object.entries(all).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const more = limit && rows.length > limit ? rows.length - limit : 0;
  if (more) rows = rows.slice(0, limit);
  if (!rows.length) return '<p class="empty-note">Nothing yet.</p>';
  const multi = names.length > 1;
  const top = rows[0][1] || 1;
  return `<div class="table-wrap"><table class="table drops-t"><thead><tr><th>Item</th>${multi ? names.map(n => `<th class="num">${face(n)}</th>`).join('') : ''}
    <th class="num">${multi ? 'Total' : 'Count'}</th>${seconds ? '<th class="num">Per hour</th>' : ''}<th class="barcell"></th></tr></thead><tbody>
    ${rows.map(([k, v]) => `<tr><td>${U.esc(k)}</td>${multi ? names.map(n => `<td class="num">${players[n][k] ? U.num(players[n][k]) : '<span class="muted">–</span>'}</td>`).join('') : ''}
      <td class="num"><b>${U.num(v)}</b></td>${seconds ? `<td class="num">${fmtRate(perHour(v, seconds))}</td>` : ''}
      <td class="barcell"><div class="bar"><span style="width:${(v / top * 100).toFixed(1)}%"></span></div></td></tr>`).join('')}
    </tbody></table></div>${more ? `<p class="hint">and ${more} more items</p>` : ''}`;
}

function face(name) {
  const you = name === me();
  return `<span class="nowrap${you ? ' you' : ''}" title="${U.esc(name)}"><img class="face" src="https://mc-heads.net/avatar/${encodeURIComponent(name)}/16" alt="" width="16" height="16" loading="lazy"> ${U.esc(name)}</span>`;
}

function sessionLen(s, now) { return Math.max(0, (s.ended_at || now) - (s.started_at || now)); }

/** A session's three biggest items, for the session list. */
const headline = items => Object.entries(items).sort((a, b) => b[1] - a[1]).slice(0, 3);

function render() {
  const d = st.data; if (!d) return;
  const now = d.now;
  const live = ORDER.filter(n => d.trackers[n] && d.trackers[n].active);
  $('liveCount').textContent = live.length ? live.length : 'None';
  $('liveLabel').textContent = live.length === 1 ? 'Tracker running' : 'Trackers running';
  $('updated').textContent = live.length ? live.map(n => d.trackers[n].title).join(', ') : 'Start one in game';

  // Tabs: trackers with anything to show, running ones first
  const has = n => {
    const t = d.trackers[n] || {};
    return Object.keys(t.players || {}).length || d.sessions.some(s => s.tracker === n) || Object.keys(d.lifetime[n] || {}).length;
  };
  const tabs = ORDER.filter(has).sort((a, b) => (d.trackers[b].active ? 1 : 0) - (d.trackers[a].active ? 1 : 0));
  if (!tabs.length) {
    $('tabs').innerHTML = '';
    $('content').innerHTML = '<p class="empty-note">No drops tracked yet. Start a tracker with <code>/jerry start</code> in game and it shows up here.</p>';
    return;
  }
  if (!tabs.includes(st.tab)) st.tab = tabs[0];
  $('tabs').innerHTML = tabs.map(n => {
    const t = d.trackers[n];
    return `<button class="tab${n === st.tab ? ' on' : ''}" data-tab="${n}" role="tab">${t.emoji} ${U.esc(t.title)}${t.active ? ' <span class="live-dot" title="Running now"></span>' : ''}</button>`;
  }).join('');

  const n = st.tab, t = d.trackers[n];
  const sessions = d.sessions.filter(s => s.tracker === n);
  const life = d.lifetime[n] || {};
  // Everyone who appears anywhere on this tracker, for the player picker
  const everyone = [...new Set([...Object.keys(t.players || {}), ...sessions.flatMap(s => Object.keys(s.players)), ...Object.keys(life)])].sort((a, b) => a.localeCompare(b));
  if (st.who !== 'all' && !everyone.includes(st.who)) st.who = 'all';

  const parts = [];
  parts.push(`<div class="toolbar"><label>Player <select id="who"><option value="all">Everyone</option>${everyone.map(p => `<option${p === st.who ? ' selected' : ''}>${U.esc(p)}</option>`).join('')}</select></label>
    <span>${everyone.length} player${everyone.length === 1 ? '' : 's'} · ${sessions.length} past session${sessions.length === 1 ? '' : 's'}</span></div>`);

  // This session
  const cur = pick(t.players);
  const curLen = t.started_at ? sessionLen({ started_at: t.started_at, ended_at: t.active ? null : t.stopped_at }, now) : 0;
  const curTotal = sum(merge(Object.values(cur)));
  // A stopped session is already in Past sessions, so only show it here while it runs (or if it wasn't saved)
  if (t.active || (Object.keys(cur).length && !sessions.some(s => s.started_at === t.started_at))) {
    parts.push(`<h3 class="section-h">${t.active ? '<span class="live-dot"></span> This session, live' : 'Last session'}</h3>
      <div class="stats">
        <div class="stat"><div class="k">${t.active ? 'Running for' : 'Lasted'}</div><div class="v">${curLen ? U.dur(curLen) : '–'}</div></div>
        <div class="stat"><div class="k">Items</div><div class="v">${U.num(curTotal)}</div></div>
        <div class="stat"><div class="k">Items per hour</div><div class="v">${fmtRate(perHour(curTotal, curLen))}</div></div>
        <div class="stat"><div class="k">Players</div><div class="v">${Object.keys(cur).length}</div></div>
      </div>
      ${itemTable(cur, curLen)}
      ${t.started_at ? `<p class="hint">Started ${U.when(t.started_at)}${t.active ? '' : `, stopped ${U.when(t.stopped_at)}`}.${t.active ? ' Updates every 15 seconds.' : ''}</p>` : ''}`);
  }

  // Past sessions, with the best rate for each of the session's top items
  const past = sessions.map(s => ({ s, p: pick(s.players) })).filter(x => Object.keys(x.p).length);
  if (past.length) {
    const best = {};
    for (const { s, p } of past) {
      const len = sessionLen(s, now);
      for (const [k, v] of Object.entries(merge(Object.values(p)))) {
        const r = perHour(v, len);
        if (r != null && (!best[k] || r > best[k])) best[k] = r;
      }
    }
    parts.push(`<h3 class="section-h">Past sessions</h3>
      <div class="table-wrap"><table class="table"><thead><tr><th>When</th><th class="num">Length</th><th>Players</th><th>Top items (per hour)</th><th class="num">Items</th><th></th></tr></thead><tbody>
      ${past.map(({ s, p }) => {
        const len = sessionLen(s, now), items = merge(Object.values(p)), open = st.open.has(s.id);
        const tops = headline(items).map(([k, v]) => {
          const r = perHour(v, len), isBest = r != null && best[k] === r && past.length > 1;
          return `<span class="chip${isBest ? ' best' : ''}" title="${isBest ? 'Best rate for this item' : ''}">${U.esc(k)} ${U.num(v)}${r != null ? ` · ${fmtRate(r)}/h` : ''}${isBest ? ' ★' : ''}</span>`;
        }).join(' ');
        return `<tr><td class="nowrap">${U.when(s.started_at)}</td><td class="num">${U.dur(len)}</td>
          <td>${Object.keys(p).map(face).join(' ')}</td><td><div class="chips">${tops}</div></td>
          <td class="num">${U.num(sum(items))}</td><td><button class="btn ghost small" data-open="${U.esc(s.id)}">${open ? 'Hide' : 'All items'}</button></td></tr>
          ${open ? `<tr class="sub"><td colspan="6">${itemTable(p, len)}</td></tr>` : ''}`;
      }).join('')}</tbody></table></div>
      <p class="hint">${past.length > 1 ? '★ marks the best rate any session got for that item. ' : ''}Rates use the whole session length, start to stop.</p>`);
  }

  // All time, by player and profile
  const lifeRows = Object.entries(life).filter(([p]) => st.who === 'all' || p === st.who);
  if (lifeRows.length) {
    const byPlayer = Object.fromEntries(lifeRows.map(([p, profs]) => [p, merge(Object.values(profs))]));
    const profs = lifeRows.flatMap(([p, pr]) => Object.keys(pr).map(x => `${U.esc(p)} on ${U.esc(x)}`));
    parts.push(`<h3 class="section-h">All time</h3>${itemTable(byPlayer, 0, { limit: 40 })}
      <p class="hint">Counted on ${profs.join(', ')}. All-time totals stay when a session is reset.</p>`);
  }
  $('content').innerHTML = parts.join('');
}

async function load() {
  try {
    const r = await fetch(JERRY + '/mc/drops-public', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    st.data = await r.json(); st.fail = 0;
    render();
  } catch (e) {
    st.fail++;
    if (!st.data) $('content').innerHTML = '<p class="empty-note">Couldn\'t reach Jerry\'s Hypixel tracker on the clan PC. It may be off right now; this page tries again every 30 seconds.</p>';
    $('liveCount').textContent = st.data ? $('liveCount').textContent : '–';
  }
  const live = st.data && Object.values(st.data.trackers).some(t => t.active);
  setTimeout(load, live && !document.hidden ? 15000 : 30000);
}

$('tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  st.tab = b.dataset.tab; st.open.clear(); render();
});
$('content').addEventListener('click', e => {
  const b = e.target.closest('[data-open]'); if (!b) return;
  st.open.has(b.dataset.open) ? st.open.delete(b.dataset.open) : st.open.add(b.dataset.open);
  render();
});
$('content').addEventListener('change', e => { if (e.target.id === 'who') { st.who = e.target.value; render(); } });
load();
