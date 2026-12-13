'use strict';
/* Trophy Fish + Trophy Frogs: every tier you have and miss, where/when each bites, pity, Odger/Ribery rewards.
   Data: ../data/trophy.json (hand-copied from the wiki). Catches: member.trophy_fish from the Hypixel profile API
   ({ blobfish: total, blobfish_bronze: n, …, rewards: [1..4], total_caught, last_caught }). The API has no Trophy
   Frogs today, so frogs are ticked by hand (kept in this browser) unless a frog object shows up in the profile. */

const KEY = 'ace-hypixel.trophy.v1';
const $ = s => document.querySelector(s);
const TIERS = ['bronze', 'silver', 'gold', 'diamond'];
const TNAME = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', diamond: 'Diamond' };
const RAR = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'];
const RCOL = { COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6' };
const RULE_TIER = { count15: 'bronze', bronze: 'bronze', silver: 'silver', gold: 'gold', diamond: 'diamond' };

let st = Object.assign({ tab: 'fish', manual: { fish: {}, frogs: {} }, f: { show: '', zone: '', sort: 'rarity' } }, U.readLS(KEY, {}));
st.manual = Object.assign({ fish: {}, frogs: {} }, st.manual);
const save = () => U.writeLS(KEY, st);

let D = null;                         // trophy.json
const api = { fish: null, frogs: null }; // lower-case key -> count, from the profile
let rewardsClaimed = null;            // Odger tiers claimed (1..4) from the API
let lastCaught = '';

/* ---------- catches ---------- */
const kindData = k => D[k];
const fromApi = k => !!api[k];
/** Count of one tier (number, or true/false for hand ticks). */
function count(k, f, tier) {
  if (api[k]) return +api[k][(f.id + '_' + tier).toLowerCase()] || 0;
  const m = st.manual[k][f.id];
  return m && m[TIERS.indexOf(tier)] ? 1 : 0;
}
const has = (k, f, tier) => count(k, f, tier) > 0;
const hasAtLeast = (k, f, tier) => TIERS.slice(TIERS.indexOf(tier)).some(t => has(k, f, t));
function fishTotal(k, f) {
  if (!api[k]) return null;
  const t = +api[k][f.id.toLowerCase()];
  return t || TIERS.reduce((s, x) => s + count(k, f, x), 0);
}
const tiersHad = (k, f) => TIERS.filter(t => has(k, f, t)).length;
const anyData = k => fromApi(k) || Object.values(st.manual[k]).some(a => a && a.some(Boolean));

function totalCaught(k) {
  if (api[k] && +api[k].total_caught) return +api[k].total_caught;
  return kindData(k).list.reduce((s, f) => s + TIERS.reduce((a, t) => a + count(k, f, t), 0), 0);
}
function meets(k, f, rule) {
  if (rule === 'count15') return true;                 // a total, not per fish
  if (rule === 'diamond') return TIERS.every(t => has(k, f, t));
  return hasAtLeast(k, f, rule);
}
function milestoneDone(k, m, i) {
  if (k === 'fish' && rewardsClaimed && rewardsClaimed.includes(i + 1)) return true;
  if (m.rule === 'count15') return totalCaught(k) >= 15;
  return kindData(k).list.every(f => meets(k, f, m.rule));
}
const nextMilestone = k => {
  const ms = kindData(k).milestones;
  const i = ms.findIndex((m, j) => !milestoneDone(k, m, j));
  return i < 0 ? null : { m: ms[i], i };
};

/* ---------- odds ---------- */
const pityOf = (k, f) => f.pity || kindData(k).pity;
function fishChance(f) {
  if (f.chance != null) return f.chance;
  return f.id === 'MANA_RAY' ? 1.5 : 0.5;              // Mana Ray ≈ 1,500 mana; Golden Fish rarely, on a timer
}
/** First tier still missing (lowest), or null. */
const firstMissing = (k, f) => TIERS.find(t => !has(k, f, t)) || null;
/** Rough chance (in %) that one roll of this trophy gives the wanted tier. */
const rollChance = (f, tier) => fishChance(f) / 100 * D.tierChance[tier];
function easeScore(k, f) {
  const t = firstMissing(k, f);
  return t ? rollChance(f, t) : -1;
}
const oneIn = p => p > 0 ? (p >= 50 ? '1 in 2' : '1 in ' + U.num(Math.round(100 / p))) : '–';

/* ---------- helpers ---------- */
const rarity = r => U.named(RCOL[r] || 'f', U.pretty(r));
function icon(k, f) {
  const order = f.icons || [];          // tiers with a picture in icons/ (trophy.json)
  const best = TIERS.slice().reverse().find(t => has(k, f, t) && order.includes(t.toUpperCase()));
  const first = best ? best.toUpperCase() : order[0];
  const tries = (first ? [first, ...order.filter(t => t !== first)] : []).map(t => `../icons/${f.id}_${t}.png`);
  if (!tries.length) return `<span class="tf-ic letter">${k === 'frogs' ? '🐸' : '🐟'}</span>`;
  const emoji = k === 'frogs' ? '🐸' : '🐟';
  return `<img class="tf-ic" src="${tries[0]}" alt="" width="32" height="32" loading="lazy" data-tries="${tries.slice(1).join('|')}" data-emoji="${emoji}" onerror="tfIconFail(this)">`;
}
window.tfIconFail = img => {
  const rest = (img.dataset.tries || '').split('|').filter(Boolean);
  if (rest.length) { img.dataset.tries = rest.slice(1).join('|'); img.src = rest[0]; return; }
  img.replaceWith(Object.assign(document.createElement('span'), { className: 'tf-ic letter', textContent: img.dataset.emoji }));
};
const mapLink = f => f.map ? `<a href="../map/?to=${encodeURIComponent(f.map)}" title="Find the way on the Clan Map">${U.esc(f.where)}</a>` : U.esc(f.where);

/* ---------- render ---------- */
function stats() {
  const all = ['fish', 'frogs'].map(k => {
    const L = kindData(k).list;
    return { k, have: L.reduce((s, f) => s + tiersHad(k, f), 0), of: L.length * 4, done: L.filter(f => tiersHad(k, f) === 4).length, n: L.length };
  });
  const have = all.reduce((s, a) => s + a.have, 0), of = all.reduce((s, a) => s + a.of, 0);
  $('#total').textContent = anyData('fish') || anyData('frogs') ? `${have}/${of}` : '–';
  $('#totalInfo').textContent = anyData('fish') || anyData('frogs') ? `${of - have} tiers to go` : 'Log in or tick tiers below';
  $('#nFish').textContent = `${all[0].have}/${all[0].of}`;
  $('#nFrogs').textContent = `${all[1].have}/${all[1].of}`;
  const pct = (a, b) => Math.min(100, a / Math.max(1, b) * 100).toFixed(1);
  const xp = k => kindData(k).list.reduce((s, f) => s + TIERS.reduce((a, t, i) => a + (has(k, f, t) ? kindData(k).xp[i] : 0), 0), 0);
  const nm = k => { const n = nextMilestone(k); return n ? `Next: ${n.m.name}` : 'Every reward done'; };
  $('#stats').innerHTML = all.map(a => `
    <div class="stat"><div class="k">${a.k === 'fish' ? 'Trophy Fish' : 'Trophy Frog'} tiers</div>
      <div class="v">${a.have} <small class="muted">/ ${a.of}</small></div>
      <div class="bar ${a.have >= a.of ? 'full' : ''}"><span style="width:${pct(a.have, a.of)}%"></span></div>
      <div class="hint">${a.done} of ${a.n} complete · ${nm(a.k)}</div></div>`).join('') + `
    <div class="stat"><div class="k">SkyBlock XP from trophies</div><div class="v">${xp('fish') + xp('frogs')}</div>
      <div class="hint">of ${['fish', 'frogs'].reduce((s, k) => s + kindData(k).list.length * kindData(k).xp.reduce((a, b) => a + b, 0), 0)} possible</div></div>
    <div class="stat"><div class="k">Trophy Fish caught</div><div class="v">${fromApi('fish') ? U.num(totalCaught('fish')) : '–'}</div>
      <div class="hint">${lastCaught ? 'Last: ' + U.esc(lastCaughtName()) : fromApi('fish') ? '' : 'Log in to see your count'}</div></div>`;
}
function lastCaughtName() {
  const m = /^(.*)_(bronze|silver|gold|diamond)$/.exec(lastCaught);
  if (!m) return U.pretty(lastCaught.toUpperCase());
  const f = D.fish.list.find(x => x.id.toLowerCase() === m[1]);
  return `${f ? f.name : U.pretty(m[1].toUpperCase())} (${TNAME[m[2]]})`;
}

function nextHTML(k) {
  const K = kindData(k);
  if (!anyData(k)) {
    return `<div class="next-box"><h3>What you're missing</h3><p class="hint">${k === 'fish'
      ? 'Log in to fill this in from your profile, or click the tiers below to tick what you have.'
      : "Hypixel's API doesn't share Trophy Frogs yet, so click the tiers below to tick what you have (the mod reads them from Ribery's journal). Ticks are saved in this browser."}</p></div>`;
  }
  const n = nextMilestone(k);
  if (!n) return `<div class="next-box"><h3>All done 🎉</h3><p class="hint">You've finished every ${K.npc} reward. ${k === 'fish' ? 'Diamond the Fish' : 'Ribbit the Fish'} is yours.</p></div>`;
  if (n.m.rule === 'count15') {
    const left = 15 - totalCaught(k);
    return `<div class="next-box"><h3>Next reward: ${n.m.name} (${U.esc(K.npc)})</h3><p>${U.esc(n.m.need)}: <b>${left}</b> more to go. Blobfish, Sulphur Skitter and Obfuscated-1 bite the most.</p></div>`;
  }
  const tier = RULE_TIER[n.m.rule];
  const need = K.list.filter(f => !meets(k, f, n.m.rule))
    .sort((a, b) => rollChance(b, n.m.rule === 'diamond' ? firstMissing(k, b) : tier) - rollChance(a, n.m.rule === 'diamond' ? firstMissing(k, a) : tier));
  return `<div class="next-box"><h3>Next reward: ${n.m.name} (${U.esc(K.npc)})</h3>
    <p class="hint">${U.esc(n.m.need)}. ${need.length} left, easiest first. Gives: ${U.esc(n.m.rewards.join(', '))}.</p>
    <ol>${need.map(f => {
      const t = n.m.rule === 'diamond' ? TIERS.filter(x => !has(k, f, x)).map(x => TNAME[x]).join(' + ') : TNAME[tier];
      return `<li><b>${U.esc(f.name)}</b> <span class="muted">(${t})</span> · ${mapLink(f)}${f.when ? ` · <span class="tf-when">${U.esc(f.when)}</span>` : ''} · <span class="hint">${U.esc(f.how)}</span></li>`;
    }).join('')}</ol></div>`;
}

function listHTML(k) {
  const K = kindData(k);
  const q = $('#q').value.trim().toLowerCase();
  const nm = nextMilestone(k);
  let rows = K.list.filter(f => {
    if (q && !`${f.name} ${f.where} ${f.how} ${f.when}`.toLowerCase().includes(q)) return false;
    if (st.f.zone && !f.zones.includes(st.f.zone)) return false;
    if (st.f.show === 'missing' && tiersHad(k, f) === 4) return false;
    if (st.f.show === 'done' && tiersHad(k, f) < 4) return false;
    if (st.f.show === 'next' && (!nm || nm.m.rule === 'count15' ? tiersHad(k, f) === 4 : meets(k, f, nm.m.rule))) return false;
    return true;
  });
  if (st.f.sort === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
  else if (st.f.sort === 'easy') rows.sort((a, b) => easeScore(k, b) - easeScore(k, a));
  else rows.sort((a, b) => RAR.indexOf(a.rarity) - RAR.indexOf(b.rarity) || K.list.indexOf(a) - K.list.indexOf(b));
  $('#count').textContent = `${rows.length} of ${K.list.length} ${k === 'fish' ? 'Trophy Fish' : 'Trophy Frogs'}`;
  if (!rows.length) return '<p class="empty-note">Nothing matches.</p>';
  const manual = !fromApi(k);
  return `<div class="table-wrap"><table class="table tf-table"><thead><tr>
    <th>${k === 'fish' ? 'Fish' : 'Frog'}</th><th>Tiers</th><th>Where</th><th class="tf-hide-sm">How and when</th><th class="num">Bites</th>${fromApi(k) ? '<th>Pity</th>' : ''}
  </tr></thead><tbody>${rows.map(f => {
    const tot = fishTotal(k, f), pity = pityOf(k, f);
    const tierCells = TIERS.map(t => {
      const c = count(k, f, t), cls = `tier ${t} ${c ? 'have' : 'miss'}`;
      const label = `${TNAME[t]}${c && !manual ? `<small>${U.num(c)}</small>` : c ? '<small>✔</small>' : `<small>${oneIn(rollChance(f, t))}</small>`}`;
      const tip = c ? `${TNAME[t]}: ${manual ? 'ticked' : U.num(c) + ' caught'}` : `${TNAME[t]} missing: about ${oneIn(rollChance(f, t))} trophy rolls when you can catch it`;
      return manual
        ? `<button type="button" class="${cls}" data-tick="${f.id}" data-t="${t}" title="${U.esc(tip)} (click to change)">${label}</button>`
        : `<a class="${cls}" href="../codex/#${f.id}_${t.toUpperCase()}" title="${U.esc(tip)}">${label}</a>`;
    }).join('');
    const pityCell = fromApi(k) ? (() => {
      const bits = [];
      if (!has(k, f, 'gold')) bits.push(`Gold ${Math.min(tot, pity[0])}/${pity[0]}<div class="bar"><span style="width:${Math.min(100, tot / pity[0] * 100)}%"></span></div>`);
      if (!has(k, f, 'diamond')) bits.push(`Diamond ${Math.min(tot, pity[1])}/${pity[1]}<div class="bar"><span style="width:${Math.min(100, tot / pity[1] * 100)}%"></span></div>`);
      return `<td class="tf-pity">${bits.join('') || '<span class="ok">✔</span>'}</td>`;
    })() : '';
    return `<tr class="tf-row ${tiersHad(k, f) === 4 ? 'complete' : ''}">
      <td><div class="tf-name">${icon(k, f)}<div><a href="../codex/#${f.id}_BRONZE">${U.esc(f.name)}</a><br>${rarity(f.rarity)}${tot != null ? ` <span class="muted">· ${U.num(tot)} caught</span>` : ''}</div></div></td>
      <td><div class="tiers">${tierCells}</div></td>
      <td class="tf-where">${mapLink(f)}</td>
      <td class="tf-hide-sm">${U.esc(f.how)}${f.when ? `<div class="tf-when">⏱ ${U.esc(f.when)}</div>` : ''}</td>
      <td class="num nowrap">${f.chance != null ? f.chance + '%' : U.esc(f.chanceText || '')}</td>
      ${pityCell}
    </tr>`;
  }).join('')}</tbody></table></div>`;
}

function rewardsHTML(k) {
  const K = kindData(k);
  return `<p class="hint">From ${U.esc(K.npc)} on the ${U.esc(K.island)}. First catch of each tier also gives ${K.xp.join(', ')} SkyBlock XP (Bronze to Diamond), and every Gold or Diamond gives 15 or 30 Bits.</p>
    <div class="ms">${K.milestones.map((m, i) => {
      const done = anyData(k) && milestoneDone(k, m, i);
      const left = m.rule === 'count15' ? Math.max(0, 15 - totalCaught(k)) : K.list.filter(f => !meets(k, f, m.rule)).length;
      return `<div class="card ${done ? 'done' : ''}"><h4>${m.name}${done ? ' <span class="ok">✔</span>' : ''}</h4>
        <div class="hint">${U.esc(m.need)}${anyData(k) && !done ? ` · <b>${left}</b> ${m.rule === 'count15' ? 'to go' : 'left'}` : ''}</div>
        <ul>${m.rewards.map(r => `<li>${U.esc(r)}</li>`).join('')}</ul></div>`;
    }).join('')}</div>`;
}

function oddsHTML(k) {
  const K = kindData(k);
  const p = pityOf(k, {});
  const ex = K.list.filter(f => f.pity).map(f => f.name);
  return `<div class="table-wrap"><table class="table mini"><thead><tr><th>Tier</th><th class="num">Chance</th><th class="num">With Charm VI</th><th class="num">Pity</th></tr></thead><tbody>
    ${TIERS.slice().reverse().map(t => `<tr><td><span class="tier have ${t}">${TNAME[t]}</span></td><td class="num">${D.tierChance[t]}%</td><td class="num">${+D.tierChanceCharm6[t].toFixed(3)}%</td>
      <td class="num">${t === 'gold' ? `${p[0]} catches` : t === 'diamond' ? `${p[1]} catches` : '–'}</td></tr>`).join('')}
  </tbody></table></div>
  <p class="hint">"Bites" is how often that ${k === 'fish' ? 'fish' : 'frog'} is picked when a trophy roll happens and you meet its conditions. The tier odds above then pick its tier.
    The small "1 in N" under a missing tier multiplies the two. If you still haven't got Gold or Diamond of one, it's guaranteed after ${p[0]} or ${p[1]} catches of it${ex.length ? ` (${ex.join(' and ')}: 50 and 300)` : ''}.
    Trophy Chance makes trophies bite more often; Midas Lure, Radiant Fisher, Barrel of Riches, Lotus Crown, Froggles and ${k === 'fish' ? 'Hellstorm' : 'Blossoming'} weather push Gold and Diamond up.</p>`;
}

function render() {
  stats();
  const k = st.tab;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === k));
  const zones = kindData(k).zones;
  const zs = $('#fZone');
  if (zs.dataset.k !== k) {
    zs.dataset.k = k;
    zs.innerHTML = '<option value="">Anywhere</option>' + zones.map(z => `<option>${U.esc(z)}</option>`).join('');
    if (!zones.includes(st.f.zone)) st.f.zone = '';
    zs.value = st.f.zone;
  }
  $('#next').innerHTML = nextHTML(k);
  $('#list').innerHTML = listHTML(k);
  $('#manualNote').innerHTML = !fromApi(k)
    ? `<p class="hint">${k === 'frogs' ? "Trophy Frogs aren't in Hypixel's API yet, so these" : 'These'} are ticked by hand and saved in this browser. <button type="button" class="btn ghost small" id="clearTicks">Clear ticks</button></p>` : '';
  $('#rewards').innerHTML = rewardsHTML(k);
  $('#odds').innerHTML = oddsHTML(k);
}

function bind() {
  document.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    st.tab = b.dataset.tab; save(); history.replaceState(null, '', '#' + st.tab); render();
  });
  for (const [id, k] of Object.entries({ fShow: 'show', fZone: 'zone', sort: 'sort' })) {
    $('#' + id).value = st.f[k] || '';
    $('#' + id).addEventListener('change', e => { st.f[k] = e.target.value; save(); render(); });
  }
  let qt;
  $('#q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(render, 150); });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tick]');
    if (b) {
      const m = st.manual[st.tab], id = b.dataset.tick, i = TIERS.indexOf(b.dataset.t);
      m[id] = m[id] || [false, false, false, false];
      m[id][i] = !m[id][i];
      save(); render();
      return;
    }
    if (e.target.id === 'clearTicks') { st.manual[st.tab] = {}; save(); render(); }
  });
  const fromHash = () => { const h = (location.hash || '').slice(1); if ((h === 'fish' || h === 'frogs') && h !== st.tab) { st.tab = h; save(); render(); } };
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

/** Look for Trophy Frog catches anywhere obvious in the member data (the API has none today). */
function findFrogs(member) {
  const looks = o => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).some(x => /^(common_frog|bullfrog|cave_frog)(_|$)/.test(x));
  for (const key of ['trophy_frogs', 'trophy_frog']) if (looks(member[key])) return member[key];
  for (const v of Object.values(member)) {
    if (looks(v)) return v;
    if (v && typeof v === 'object') for (const w of Object.values(v)) if (looks(w)) return w;
  }
  return null;
}

function apply(d) {
  const tf = d.member.trophy_fish;
  api.fish = tf && typeof tf === 'object' && Object.keys(tf).length ? tf : null;
  rewardsClaimed = api.fish && Array.isArray(tf.rewards) ? tf.rewards.map(Number) : null;
  lastCaught = api.fish && typeof tf.last_caught === 'string' ? tf.last_caught : '';
  api.frogs = findFrogs(d.member);
  render();
  if (!api.fish) return 'No Trophy Fish on this profile yet (tick tiers by hand if you have some)';
  const have = D.fish.list.reduce((s, f) => s + tiersHad('fish', f), 0);
  return `${have}/${D.fish.list.length * 4} Trophy Fish tiers`;
}

fetch('../data/trophy.json').then(r => r.json()).then(d => {
  D = d;
  bind(); render();
  U.profileBar($('#profileBar'), { what: 'your Trophy Fish', apply });
}).catch(err => { $('#list').innerHTML = '<p class="empty-note">Could not load the Trophy Fish list. Try refreshing.</p>'; console.error(err); });
