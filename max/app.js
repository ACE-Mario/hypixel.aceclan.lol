'use strict';
/* Max a Stat / Skill setup. Data: data/max/*.json (format data/max/README.md), evaluated by shared/max_engine.js.
   ?stat=farming_fortune[&v=wheat]          one stat, every step in order
   ?setup=fishing[&class=mage&floor=m7]     a whole skill/activity setup (all its stats merged), &stat= picks one stat */
const E = window.MaxEngine;
const $ = s => document.querySelector(s);
const KEY = 'ace-hypixel.max.v1';
let st = Object.assign({ hideDone: false }, U.readLS(KEY, {}));
let idx = null, petData = null, names = {}, raw = null, ctx = null, apiOff = false;
// Attribute shards (data/shards.json) become steps of the stats they raise; fusion.json + shards/solver.js give each one's fusion path.
let shardData = null, fusion = null, solverModel = null, solverBest = null;
const files = {};

const loadJSON = p => fetch(p, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); });
const file = sk => files[sk] || (files[sk] = loadJSON(`../data/max/${encodeURIComponent(sk)}.json`));
/* Pictures: data/max/index.json "icons" maps ids whose picture isn't icons/<id>.png (pets -> PET_<TYPE>, enchant
   books -> the book, attribute shards -> SHARD_<NAME>, LOG-1 -> LOG:1). Missing locally: sky.coflnet.com, then a barrier. */
const iconFile = id => id.replace(/[^A-Za-z0-9_]/g, c => '-' + c.charCodeAt(0) + '-') + '.png';
const cfId = id => /;\d+$/.test(id) && !/^(ATTRIBUTE_SHARD_|POTION_)/.test(id) ? (idx && idx.icons && /^PET_/.test(idx.icons[id] || '') ? idx.icons[id].slice(0, -4) : 'ENCHANTED_BOOK') : id;
const img = (id, cls = '') => {
  id = id || 'BARRIER';
  const f = (idx && idx.icons && idx.icons[id]) || shardIcon(id) || iconFile(id);
  return `<img class="${cls}" src="../icons/${encodeURIComponent(f)}" alt="" loading="lazy" data-cf="${U.esc(cfId(id))}" onerror="maxIconFail(this)">`;
};
// shard steps added from data/shards.json (not in index.json "icons"): ATTRIBUTE_SHARD_VEIL;1 -> icons/SHARD_<mob>.png
let shardIcons = null;
const shardIcon = id => {
  if (!shardData || !/^ATTRIBUTE_SHARD_/.test(id)) return '';
  if (!shardIcons) { shardIcons = {}; for (const sh of shardData.shards || []) if (sh.key && sh.id) shardIcons['ATTRIBUTE_SHARD_' + sh.key.toUpperCase() + ';1'] = sh.id + '.png'; }
  return shardIcons[id] || '';
};
// steps that name no item (levels, perks, reforges...) get a picture for their kind instead of a barrier
const KIND_ICON = { level: 'EXP_BOTTLE', perk: 'BEACON', enchant: 'ENCHANTED_BOOK', reforge: 'ANVIL', upgrade: 'NETHER_STAR', other: 'SKYBLOCK_MENU' };
window.maxIconFail = el => {
  if (!el.dataset.tried) { el.dataset.tried = '1'; el.src = 'https://sky.coflnet.com/static/icon/' + encodeURIComponent(el.dataset.cf); return; }
  el.onerror = null; el.src = '../icons/BARRIER.png';
};
const nm = id => names[id] || U.pretty(String(id).replace(/;\d+$/, ''));
const fmt = n => (Math.round(n * 100) / 100).toLocaleString();
const statSpan = (g, s) => `<span style="color:${U.MC[s.colour] || U.MC.f}">${g >= 0 ? '+' : ''}${fmt(g)}${s.symbol ? ' ' + U.esc(s.symbol) : ''}</span>`;

/* ---------- manual ticks (saved per profile) ---------- */
const manualKey = () => 'ace-hypixel.max.manual.' + ((U.login() || {}).profileId || 'none');
const manualSet = () => new Set(U.readLS(manualKey(), []));
function setManual(key, on) {
  const s = manualSet(); on ? s.add(key) : s.delete(key);
  U.writeLS(manualKey(), [...s]);
  rebuildCtx(); render();
}
const hasManual = c => !!c && (c.manual || (c.any || c.all || []).some(hasManual));
function rebuildCtx() {
  if (!raw) { ctx = null; return; }
  ctx = E.buildCtx(Object.assign({}, raw, { petData, manual: [...manualSet()], perks: mayorPerks }));
}

/* ---------- mayor perks (shared/mayor.js): steps with a {"mayor": [...]} condition tick themselves ---------- */
let mayorInfo = null, mayorPerks = null;
const mayorOf = c => !c ? [] : c.mayor ? c.mayor : (c.any || c.all || []).flatMap(mayorOf);
function mayorNote(s) {
  const want = mayorOf(s.have);
  if (!want.length || !mayorInfo) return '';
  const on = mayorInfo.perks.find(p => want.some(w => Mayor.norm(w) === Mayor.norm(p.name)));
  return on ? `<div class="sub" style="color:var(--accent2)">✓ On now: ${U.esc(on.by)} is ${on.minister ? 'minister' : 'mayor'}</div>`
    : `<div class="sub">Not on now (Mayor ${U.esc(mayorInfo.mayor)}${mayorInfo.minister ? `, Minister ${U.esc(mayorInfo.minister)}` : ''})</div>`;
}
const mayorHint = rows => {
  const want = [...new Set(rows.flatMap(r => mayorOf(r.step.have)))];
  return want.length && window.Mayor ? `<p class="hint">${Mayor.line(mayorInfo, want)}</p>` : '';
};
// Not logged in: manual ticks still work (everything else unknown).
function ctxOrManual() {
  if (ctx) return ctx;
  const m = manualSet();
  if (!m.size) return null;
  return E.buildCtx({ member: {}, items: null, manual: [...m], perks: mayorPerks });
}

/* ---------- routing ---------- */
const q = () => new URLSearchParams(location.search);
function go(params) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) u.set(k, v);
  history.pushState(null, '', '?' + u.toString());
  render();
  window.scrollTo({ top: 0 });
}
window.addEventListener('popstate', render);

/* ---------- views ---------- */
function home() {
  const sk = idx.skills;
  const skills = sk.filter(s => s.kind !== 'activity'), acts = sk.filter(s => s.kind === 'activity');
  const card = s => {
    const stats = s.statList || s.stats.map(id => ({ id, name: id }));
    const info = id => idx.stats.find(x => x.id === id) || {};
    return `<div class="mx-skill"><h3>${img(s.icon)} ${U.esc(s.name)}</h3>
      ${stats.length ? `<div class="chips">${stats.map(t => `<a class="chip" href="?stat=${encodeURIComponent(t.id)}" data-go-stat="${U.esc(t.id)}">${U.esc(t.name)}${info(t.id).steps ? '' : ' <small class="muted">(soon)</small>'}</a>`).join('')}</div>`
        : '<p class="empty">Being written…</p>'}
      <p style="margin:8px 0 0"><a class="btn ghost small" href="?setup=${encodeURIComponent(s.skill)}" data-go-setup="${U.esc(s.skill)}">${U.esc(s.name)} setup</a></p></div>`;
  };
  return `<form class="mx-find" id="find"><input id="findIn" type="search" placeholder="Type a stat or a skill: farming fortune, ff, sea creature chance, setup fishing…" autocomplete="off">
      <button class="btn" type="submit">Go</button></form>
    <p class="hint" id="findMsg"></p>
    <h3 class="section-h">Skills</h3><div class="mx-skills">${skills.map(card).join('')}</div>
    ${acts.length ? `<h3 class="section-h">Activities</h3><div class="mx-skills">${acts.map(card).join('')}</div>` : ''}`;
}

function costHtml(c) {
  if (!c) return '';
  const p = [];
  for (const [k, w] of [['coins', 'coins'], ['bits', 'Bits'], ['copper', 'Copper'], ['motes', 'Motes'], ['gems', 'Gems'], ['pelts', 'Pelts'], ['north_stars', 'North Stars']])
    if (c[k]) p.push(`${U.num(c[k])} ${w}`);
  for (const [id, n] of Object.entries(c.items || {})) p.push(`${img(id)} ${U.num(n)}x <a href="../codex/#${encodeURIComponent(id)}">${U.esc(nm(id))}</a>`);
  if (c.text) p.push(U.esc(c.text));
  return p.length ? `<div class="sub mx-cost">Cost: ${p.join(' · ')}</div>` : '';
}

function statusHtml(r) {
  if (r.status === 'done') return r.byLater ? '<span class="ok">✓ Have a better one</span>' : '<span style="color:var(--accent2)">✓ Have it</span>';
  if (r.status === 'partial') return `${r.now}/${r.max}<span class="lv"><i style="width:${Math.round(r.now / r.max * 100)}%"></i></span>`;
  if (r.status === 'locked') return '🔒 Locked';
  if (r.status === 'unknown') return `<span class="muted">${!U.login() ? '? Log in to check' : apiOff ? '? Inventory API off' : '? Can\'t tell'}</span>`;
  return r.max ? `0/${r.max}` : '<span style="color:#f3c969">Missing</span>';
}

/** One step card. gains: [{ gain, symbol, colour, name }] (setup view) or null (stat view: the stat's own gain). */
function stepCard(r, stat, isNext, gains) {
  const s = r.step;
  const icon = s.icon || (s.items || [])[0] || KIND_ICON[s.kind] || 'SKYBLOCK_MENU';
  const link = (s.items || [])[0];
  const title = link ? `<a href="../codex/#${encodeURIComponent(link)}">${U.esc(s.name)}</a>` : U.esc(s.name);
  const kind = [U.pretty(s.kind || 'other'), s.source && s.source !== s.kind ? s.source : null].filter(Boolean).join(' · ');
  const iron = s.ironman === false ? '<div class="iron" style="color:#ff8a8a">♲ Not possible on Ironman</div>'
    : s.ironman ? `<div class="iron">♲ ${U.esc(s.ironman)}</div>` : '';
  const reqs = r.reqs.length ? `<div class="chips">${r.reqs.map(q => q.ok === null ? `<span class="chip">Needs ${U.esc(q.text)}</span>`
    : q.ok ? `<span class="chip ok">✓ ${U.esc(q.text)}</span>` : `<span class="chip req">🔒 ${U.esc(q.text)}</span>`).join('')}</div>` : '';
  const tick = hasManual(s.have) && !(r.status === 'done' && !manualSet().has(r.key))
    ? `<label class="tick"><input type="checkbox" data-manual="${U.esc(r.key)}" ${manualSet().has(r.key) ? 'checked' : ''}> I have this</label>` : '';
  let gainHtml;
  if (gains) {
    gainHtml = gains.length ? `<div class="sub mx-gains">${gains.map(g => `<span>${statSpan(g.gain, g)} ${U.esc(g.name)}</span>`).join('')}</div>` : '';
  } else gainHtml = '';
  const right = gains ? '' : `${statSpan(s.gain || 0, stat)}${s.gain_text ? `<small>${U.esc(s.gain_text)}</small>` : ''}`;
  return `<div class="mx-step ${r.status === 'done' ? 'done' : ''} ${isNext ? 'next' : ''}">
    ${img(icon, 'ic')}
    <div><div class="nm">${title}${isNext ? ' <span class="chip ok">Next</span>' : ''}</div>
      <div class="sub">${U.esc(kind)}${gains && s.gain_text ? ' · ' + U.esc(s.gain_text) : ''}</div>
      ${gainHtml}${iron}${costHtml(r.max && s.levels && Array.isArray(s.levels.cost) && r.now !== null && r.now < r.max ? s.levels.cost[r.now] : s.cost)}
      ${r.max && s.levels && Array.isArray(s.levels.cost) && r.now !== null && r.now < r.max ? '<div class="sub">(cost of the next level)</div>' : ''}
      ${fusionHtml(r)}${reqs}${s.note ? `<div class="sub">${U.esc(s.note)}</div>` : ''}${mayorNote(s)}${tick}
      ${s.wiki ? `<div class="sub"><a href="${U.esc(s.wiki)}" target="_blank" rel="noopener">Wiki</a></div>` : ''}</div>
    <div><div class="gain">${right}</div><div class="st">${statusHtml(r)}</div></div></div>`;
}

/** A shard step's fusion path from the shard solver (fastest way, hunting time): what to hunt, then each fusion. */
function fusionHtml(r) {
  const s = r.step;
  if (!s.shard || r.status === 'done' || !shardData) return '';
  if (!fusion || !window.ShardSolver) return '<div class="sub muted">Working out the fusion path…</div>';
  const S = window.ShardSolver;
  if (!solverModel) {
    solverModel = S.model(JSON.parse(JSON.stringify(shardData)), fusion);
    solverBest = S.solve(solverModel, { lv: {} }, { mode: 'time' });
  }
  const sh = solverModel.byCode.get(s.shard);
  if (!sh) return '';
  const key = (s.have.path || '').split('.').pop();
  const owned = raw && raw.member && raw.member.attributes && raw.member.attributes.stacks ? +raw.member.attributes.stacks[key] || 0 : 0;
  const need = Math.max(1, (s.have.min || 1) - owned);
  const p = S.plan(solverModel, solverBest, sh.idx, need, {});
  if (!p || p.impossible) return '<div class="sub">No way to hunt or fuse it found.</div>';
  const nmS = i => U.esc(solverModel.shards[i].name);
  const hunt = [...p.leaves].filter(([, L]) => L.hunt > 0).map(([i, L]) => `${U.num(Math.ceil(L.hunt))} ${nmS(i)}`);
  const fuses = p.steps.map(st => `${[...st.ins].map(([i, q2]) => `${U.num(q2)} ${nmS(i)}`).join(' + ')} → ${U.num(Math.round(st.made * 100) / 100)} ${nmS(st.i)}`);
  return `<div class="sub mx-fuse"><b>Fusion path</b> for ${U.num(need)}${owned ? ` more (you have ${U.num(owned)})` : ''}: ${hunt.length ? `hunt ${hunt.join(', ')}` : ''}${fuses.length ? `${hunt.length ? ', then ' : ''}fuse ${fuses.join('; ')}` : ''}
    · <a href="../shards/">shard planner</a></div>`;
}

function phaseList(rows, phases, card) {
  const hide = st.hideDone;
  const shown = rows.filter(r => !hide || r.status !== 'done');
  const by = {};
  for (const r of shown) (by[r.step.phase] = by[r.step.phase] || []).push(r);
  const order = [...phases, ...Object.keys(by).filter(p => !phases.includes(p))];
  const html = order.filter(p => by[p]).map(p => `<div class="mx-phase">${U.esc(p)}</div>${by[p].map(card).join('')}`).join('');
  return html || `<p class="empty-note">${rows.length ? 'You have everything here. Maxed!' : 'This list is still being written. Check back soon.'}</p>`;
}

/** Gear tabs (All, Armor, Rod...): only tabs that have steps; the count is what's still missing. Returns [bar html, rows to show]. */
function gearTabs(rows, skill) {
  const g = q().get('gear') || 'all';
  const by = {};
  for (const r of rows) (by[E.gearOf(r.step)] = by[E.gearOf(r.step)] || []).push(r);
  const tabs = ['all', ...E.GEAR.filter(x => by[x])];
  if (tabs.length <= 2) return ['', rows];
  const cur = tabs.includes(g) ? g : 'all';
  const left = list => list.filter(r => r.status !== 'done').length;
  const bar = `<div class="mx-opts mx-gear"><div class="grp"><b>Gear</b>${tabs.map(t => {
    const list = t === 'all' ? rows : by[t];
    return `<button type="button" class="tab ${t === cur ? 'on' : ''}" data-opt="gear" data-val="${t === 'all' ? '' : t}">${U.esc(E.gearName(t, skill))} <small>${ctx ? left(list) : list.length}</small></button>`;
  }).join('')}</div></div>`;
  return [bar, cur === 'all' ? rows : by[cur]];
}

const tools = () => `<div class="mx-tools"><a href="./" data-home>← All stats</a>
  <label><input type="checkbox" id="hideDone" ${st.hideDone ? 'checked' : ''}> Hide what I have</label></div>`;

async function statView(id) {
  const meta = idx.stats.find(s => s.id === id);
  if (!meta) return `${tools()}<p class="empty-note">No stat called “${U.esc(id)}”.</p>`;
  const d = await file(meta.skill);
  let stat = d.stats.find(s => s.id === id);
  if (stat.see) {
    const m2 = idx.stats.find(s => s.id === stat.see);
    if (m2) stat = (await file(m2.skill)).stats.find(s => s.id === stat.see) || stat;
  }
  stat = E.withShards(stat, shardData);
  const vs = stat.variants || [];
  const v = q().get('v') || (vs[0] && vs[0].id) || null;
  const p = E.plan(stat, ctxOrManual(), { variant: v, names });
  const pct = p.total ? Math.min(100, p.have / p.total * 100) : 0;
  const [gearBar, shownSteps] = gearTabs(p.steps, meta.skill);
  const vbar = vs.length ? `<div class="mx-opts"><div class="grp"><b>For</b>${vs.map(x =>
    `<button type="button" class="tab ${x.id === v ? 'on' : ''}" data-v="${U.esc(x.id)}">${x.icon ? img(x.icon) + ' ' : ''}${U.esc(x.name)}</button>`).join('')}</div></div>` : '';
  return `${tools()}<div class="mx-head"><h2 style="color:${U.MC[stat.colour] || ''}">${U.esc(stat.symbol || '')} ${U.esc(stat.name)}</h2>
      <div class="mx-bar"><div class="lbl">${ctx ? `You have <b>${fmt(p.have)}</b> of <b>${fmt(p.total)}</b> from this list${p.unknown ? ` (${p.unknown} can't be checked)` : ''}`
        : `Up to <b>${fmt(p.total)}</b> from this list. Log in to tick off what you have.`}${stat.cap ? ` · capped at ${fmt(stat.cap)}` : ''}</div>
      <div class="track"><div class="fill" style="width:${pct}%"></div></div></div></div>
    ${stat.about ? `<p class="hint">${U.esc(stat.about)}</p>` : ''}${vbar}
    <p class="hint">${U.esc(d.name)} · <a href="?setup=${encodeURIComponent(meta.skill)}" data-go-setup="${U.esc(meta.skill)}">whole ${U.esc(d.name)} setup</a>${d.updated ? ' · checked ' + U.esc(d.updated) : ''}</p>
    ${gearBar}${mayorHint(shownSteps)}${phaseList(shownSteps, stat.phases || E.PHASES, r => stepCard(r, stat, p.next === r, null))}`;
}

async function setupView(sk) {
  const meta = idx.skills.find(s => s.skill === sk);
  if (!meta) return `${tools()}<p class="empty-note">No skill or activity called “${U.esc(sk)}”.</p>`;
  const d = await file(sk);
  const u = q();
  const choices = {};
  for (const o of d.options || []) if (u.get(o.id)) choices[o.id] = u.get(o.id);
  if (u.get('stat')) choices.stat = u.get('stat');
  const v = u.get('v') || (d.setup && d.setup.variants) || null;
  const statInfo = Object.fromEntries(idx.stats.map(s => [s.id, s]));
  const p = E.setupPlan(d, ctxOrManual(), { variant: v, choices, names, statInfo });
  const opt = (o, list) => `<div class="grp"><b>${U.esc(o.name)}</b><button type="button" class="tab ${!choices[o.id] ? 'on' : ''}" data-opt="${U.esc(o.id)}" data-val="">All</button>${list.map(c =>
    `<button type="button" class="tab ${choices[o.id] === c.id ? 'on' : ''}" data-opt="${U.esc(o.id)}" data-val="${U.esc(c.id)}">${U.esc(c.name)}</button>`).join('')}</div>`;
  const statOpt = d.stats.length > 1 ? opt({ id: 'stat', name: d.kind === 'activity' ? 'Guide' : 'Stat' }, d.stats.map(s => ({ id: s.id, name: s.name }))) : '';
  const allVs = [];
  for (const s of d.stats) for (const x of s.variants || []) if (!allVs.some(y => y.id === x.id)) allVs.push(x);
  const vOpt = allVs.length ? opt({ id: 'v', name: 'For' }, allVs) : '';
  const [gearBar, shownRows] = gearTabs(p.rows, sk);
  const total = p.rows.length, pct = total ? (p.done / total * 100) : 0;
  return `${tools()}<div class="mx-head"><h2>${img(d.icon)} ${U.esc(d.name)} setup</h2>
      <div class="mx-bar"><div class="lbl">${ctx ? `<b>${p.missing}</b> missing, ${p.done} of ${total} done${p.unknown ? `, ${p.unknown} can't be checked` : ''}`
        : `${total} things in a maxed ${U.esc(d.name)} setup. Log in to see what you're missing.`}</div>
      <div class="track"><div class="fill" style="width:${pct}%"></div></div></div></div>
    <div class="mx-opts">${(d.options || []).map(o => opt(o, o.choices)).join('')}${statOpt}${vOpt.replace(/data-opt="v"/g, 'data-v-setup="1" data-opt="v"')}</div>
    <p class="hint">Everything from ${U.esc(d.name)}'s stats in one list, in the order to get it. ${d.stats.length ? 'Stat guides: ' + d.stats.map(s =>
      `<a href="?stat=${encodeURIComponent(s.id)}" data-go-stat="${U.esc(s.id)}">${U.esc(s.name)}</a>`).join(', ') : ''}</p>
    ${gearBar}${mayorHint(shownRows)}${phaseList(shownRows, (d.setup && d.setup.phases) || (d.stats[0] && d.stats[0].phases) || E.PHASES, r => stepCard(r, null, false, r.gains))}`;
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const u = q();
  // ?stat=ff, ?setup=cata etc.: other names for a stat or skill go to its real page (the URL is fixed up too)
  let fixed = false;
  if (u.get('setup') && !idx.skills.some(s => s.skill === u.get('setup'))) {
    const s = E.findSkill(idx, u.get('setup'));
    if (s) { u.set('setup', s.skill); fixed = true; }
  }
  const sk = u.get('setup') && idx.skills.find(s => s.skill === u.get('setup'));
  if (u.get('stat') && !idx.stats.some(s => s.id === u.get('stat'))) {
    // inside a setup, look in that file first ("?setup=slayers&stat=rev")
    const s = (sk && (sk.statList || []).find(t => E.parseSetup(idx, [sk.skill, u.get('stat')]).choices.stat === t.id))
      || (!sk && E.findStat(idx, u.get('stat')));
    if (s) { u.set('stat', s.id); fixed = true; }
  }
  if (fixed) history.replaceState(null, '', '?' + u.toString());
  let html;
  try {
    html = u.get('setup') ? await setupView(u.get('setup')) : u.get('stat') ? await statView(u.get('stat')) : home();
  } catch (e) { console.error(e); html = `${tools()}<p class="empty-note">Couldn't load this list. Try refreshing.</p>`; }
  if (seq !== renderSeq) return;
  $('#view').innerHTML = html;
  const t = u.get('setup') ? `${U.pretty(u.get('setup'))} setup` : u.get('stat') ? (idx.stats.find(s => s.id === u.get('stat')) || {}).name : null;
  document.title = (t ? t + ' · ' : '') + 'Max a Stat · ACE Hypixel';
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-go-stat],[data-go-setup],[data-home],[data-v],[data-opt]');
  if (!a) return;
  e.preventDefault();
  const u = q();
  if (a.dataset.goStat) return go({ stat: a.dataset.goStat });
  if (a.dataset.goSetup) return go({ setup: a.dataset.goSetup });
  if (a.hasAttribute('data-home')) return go({});
  if (a.dataset.v !== undefined) { u.set('v', a.dataset.v); return go(Object.fromEntries(u)); }
  if (a.dataset.opt) { u.set(a.dataset.opt, a.dataset.val); return go(Object.fromEntries(u)); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'hideDone') { st.hideDone = e.target.checked; U.writeLS(KEY, st); render(); }
  if (e.target.dataset && e.target.dataset.manual) setManual(e.target.dataset.manual, e.target.checked);
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'find') return;
  e.preventDefault();
  let t = $('#findIn').value.trim().toLowerCase().replace(/^\/?ace\s+/, '');
  const m = t.match(/^setup\s+(.+)$/) || t.match(/^(.+?)\s+setup$/);
  if (m) {
    const ps = E.parseSetup(idx, m[1]);
    if (ps) return go(Object.assign({ setup: ps.skill.skill }, ps.choices));
  }
  t = t.replace(/^max\s+/, '');
  const s = E.findStat(idx, t);
  if (s) return go({ stat: s.id });
  const sk = E.parseSetup(idx, t);
  if (sk) return go(Object.assign({ setup: sk.skill.skill }, sk.choices));
  $('#findMsg').textContent = `Nothing called “${t}” yet. Try a stat name like “mining speed”, or a skill like “fishing”.`;
});

/* ---------- profile ---------- */
async function applyProfile(d) {
  const m = d.member, inv = m.inventory || {};
  const items = [];
  const srcs = [inv.inv_armor, inv.equipment_contents, inv.inv_contents, inv.ender_chest_contents, ...U.wardrobe(m),
    inv.personal_vault_contents, ...Object.values(inv.backpack_contents || {}), ...Object.values(inv.bag_contents || {})];
  for (const s of srcs) {
    if (!s || !s.data) continue;
    try { items.push(...await U.nbtItems(s.data)); } catch (e) { console.error(e); }
  }
  apiOff = !srcs.some(s => s && s.data);
  const [g, mu] = await Promise.all([U.myGarden().catch(() => null), U.myMuseum().catch(() => null)]);
  const museum = (mu && mu.museum) || {};
  try {
    for (const v of [...Object.values(museum.items || {}), ...(museum.special || [])]) {
      if (v.items && v.items.data) items.push(...await U.nbtItems(v.items.data));
    }
  } catch (e) { console.error(e); }
  raw = { member: m, profile: d.profile, garden: (g && g.garden) || {}, museum, items: apiOff && !items.length ? null : items };
  rebuildCtx();
  render();
  return apiOff ? 'Your Inventory API is off, so gear and enchants can\'t be checked (pets, skills, collections and upgrades still are). Turn it on in SkyBlock Menu → Settings → API Settings.'
    : `${items.length} items, ${((m.pets_data || {}).pets || []).length} pets checked`;
}

Promise.all([loadJSON('../data/max/index.json'), loadJSON('../data/pets.json').catch(() => null)]).then(([i, p]) => {
  idx = i; petData = p;
  render();
  U.profileBar($('#profileBar'), { what: 'your gear and progress', apply: applyProfile });
  if (window.Mayor) Mayor.load().then(info => {
    mayorInfo = info; mayorPerks = info ? info.perks.map(x => x.name) : null;
    rebuildCtx(); render();
  });
  // Attribute shards as steps, then the solver for their fusion paths (after the first draw).
  loadJSON('../data/shards.json').then(sd => { shardData = sd; render(); return loadJSON('../data/fusion.json'); })
    .then(f => { fusion = f; render(); }).catch(e => console.warn('No shard steps:', e));
  // Item names for costs and conditions (big file, so after the first draw).
  loadJSON('../data/codex/index.json').then(c => { for (const r of c.items) names[r[0]] = r[1]; render(); }).catch(() => {});
}).catch(err => { console.error(err); $('#view').innerHTML = '<p class="empty-note">Could not load the stat lists. Try refreshing.</p>'; });
