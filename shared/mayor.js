'use strict';
/* Who is in office right now, and which perks are on (mayor's perks + minister's one perk).
   Same election data the Mayor page loads (/v2/resources/skyblock/election, no key needed).
   Used by the Minion, Forge and Max a Stat planners so mayor perks count by themselves.

   Mayor.load()   -> Promise of { mayor, minister, perks: [{ name, by, minister }], has(name), jerry } or null (couldn't load)
   Mayor.norm(s)  -> a perk name made easy to compare ("Luck of the Sea 2.0" -> "luckofthesea20")
   Mayor.line(info, used) -> a short HTML line: who is in office and which of the `used` perks this page counted */
(function (root) {
  const CACHE = 'ace-hypixel.election.v1', TTL = 10 * 60 * 1000;
  const norm = s => String(s || '').replace(/§./g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const plain = s => String(s || '').replace(/§./g, '');

  function shape(j) {
    const m = (j && j.mayor) || null;
    if (!m) return null;
    const perks = (m.perks || []).map(p => ({ name: plain(p.name), by: m.name, minister: false }));
    const mi = m.minister;
    if (mi && mi.perk) perks.push({ name: plain(mi.perk.name), by: mi.name, minister: true });
    const set = new Set(perks.map(p => norm(p.name)));
    return {
      mayor: m.name, minister: mi ? mi.name : null, perks,
      has: name => [].concat(name).some(n => set.has(norm(n))),
      // Jerry's Perkpocalypse turns on another mayor's perks every 6 hours: the API doesn't say whose.
      jerry: set.has('perkpocalypse'),
    };
  }

  let p = null;
  function load() {
    if (p) return p;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { /* storage unavailable */ }
    if (cached && Date.now() - cached.t < TTL) return (p = Promise.resolve(shape(cached.j)));
    p = U.hypixel('/v2/resources/skyblock/election').then(j => {
      try { localStorage.setItem(CACHE, JSON.stringify({ t: Date.now(), j: { mayor: j.mayor } })); } catch { /* full */ }
      return shape(j);
    }).catch(() => (cached ? shape(cached.j) : null));
    return p;
  }

  function line(info, used) {
    if (!info) return 'Couldn\'t load who the mayor is right now, so mayor perks aren\'t counted.';
    const who = `Mayor <b>${U.esc(info.mayor)}</b>${info.minister ? ` and Minister <b>${U.esc(info.minister)}</b>` : ''} are in office`;
    const on = (used || []).filter(u => info.has(u));
    const counted = on.length ? `: <b>${on.map(U.esc).join('</b>, <b>')}</b> counted here` : ', with no perks that change this page';
    const jerry = info.jerry ? ' Jerry\'s Perkpocalypse swaps in another mayor\'s perks every 6 hours, and the API doesn\'t say whose, so those aren\'t counted.' : '';
    return `${who}${counted}. <a href="../mayor/">Mayor page</a>.${jerry}`;
  }

  root.Mayor = { load, norm, line, shape };
})(window);
