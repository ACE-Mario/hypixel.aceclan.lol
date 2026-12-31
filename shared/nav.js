'use strict';
/* The site's five sections: a link per section in the top bar of every page, plus a row with the other
   tools of the section you're in. Page addresses never change, so links from the mod and old bookmarks keep
   working. To add a tool: add it to its section here and to the home page (index.html). */
(function () {
  const SECTIONS = [
    { id: 'codex', name: 'Codex', tools: [['codex', 'ACE Codex']] },
    { id: 'planners', name: 'Planners', tools: [['ironman', 'Craft Planner'], ['minions', 'Minions'], ['forge', 'Forge'],
      ['hotm', 'HotM'], ['hotf', 'HotF'], ['greenhouse', 'Greenhouse'], ['garden', 'Garden layouts'], ['shards', 'Shards'], ['uniques', 'Unique Minions'], ['chests', 'Chests'], ['slayers', 'Slayers']] },
    { id: 'profile', name: 'My profile', tools: [['progress', 'What to Get Next'], ['max', 'Max a Stat'], ['talismans', 'Talismans'], ['museum', 'Museum'], ['visitors', 'Garden Visitors'], ['bingo', 'Bingo'], ['trophy', 'Trophy Fish'], ['sacks', 'Sack Space'], ['storage', 'Storage'], ['pets', 'Pet Score'], ['fairysouls', 'Fairy Souls']] },
    { id: 'live', name: 'Live', tools: [['events', 'Event Timers'], ['mayor', 'Mayor'], ['drops', 'Drop Trackers'], ['map', 'Clan Map']] },
    { id: 'mod', name: 'Mod', tools: [['mod', 'Ace Clan Mod']] },
  ];
  const hub = document.documentElement.hasAttribute('data-hub');
  const root = hub ? './' : '../';
  const here = hub ? '' : (location.pathname.split('/').filter(Boolean)[0] || '');
  const cur = SECTIONS.find(s => s.tools.some(t => t[0] === here));

  function draw() {
    const nav = document.querySelector('.sitebar nav, .nav nav');
    if (!nav || nav.querySelector('.sec-links')) return;
    // the old "All tools" link: the ACE logo already goes home
    for (const a of nav.querySelectorAll('a')) if (!a.classList.contains('user-chip') && a.getAttribute('href') === '../') a.remove();
    const box = document.createElement('span');
    box.className = 'sec-links';
    box.innerHTML = SECTIONS.map(s => {
      const href = s.tools.length === 1 ? root + s.tools[0][0] + '/' : root + '#' + s.id;
      return `<a href="${href}" class="${cur === s ? 'on' : ''}">${s.name}</a>`;
    }).join('');
    nav.append(box);
    const bar = nav.closest('.sitebar, .nav');
    if (cur && cur.tools.length > 1 && bar && !document.querySelector('.sec-sub')) {
      const sub = document.createElement('div');
      sub.className = 'sec-sub';
      sub.innerHTML = `<div class="wrap"><span class="sec-name">${cur.name}</span>` + cur.tools.map(t =>
        `<a href="${root}${t[0]}/" class="${t[0] === here ? 'on' : ''}">${t[1]}</a>`).join('') + '</div>';
      bar.after(sub);
    }
  }
  const css = document.createElement('style');
  css.textContent = `
    .sec-links { display: inline-flex; gap: 4px; flex-wrap: wrap; align-items: center; }
    .sec-links a { color: var(--muted); text-decoration: none; font: 700 .92rem/1 var(--display); letter-spacing: 1.5px; text-transform: uppercase; padding: 9px 12px; border-radius: var(--r-sm, 8px); }
    .sec-links a:hover { color: var(--text); background: rgba(255, 255, 255, .04); }
    .sec-links a.on { color: var(--text); background: rgba(255, 255, 255, .06); }
    .sitebar nav, .nav nav { flex-wrap: wrap; justify-content: flex-end; }
    .sec-sub { background: var(--surface-1); border-bottom: 1px solid var(--line); font-size: .85rem; }
    .sec-sub .wrap { display: flex; gap: 6px 14px; flex-wrap: wrap; align-items: center; padding-top: 7px; padding-bottom: 7px; }
    .sec-sub .sec-name { color: var(--muted-2); font: 700 .78rem/1 var(--display); letter-spacing: 2.5px; text-transform: uppercase; }
    .sec-sub a { color: var(--muted); text-decoration: none; padding: 2px 8px; border-radius: 999px; }
    .sec-sub a:hover { color: var(--text); background: var(--surface-3); }
    .sec-sub a.on { color: var(--text); background: var(--accent-soft); }
    @media (max-width: 640px) { .sitebar-inner, .nav { flex-wrap: wrap; } .sitebar nav, .nav nav { width: 100%; justify-content: flex-start; }
      .sec-links { gap: 12px; overflow-x: auto; flex-wrap: nowrap; } nav .sec-links a { font-size: .75rem; letter-spacing: .5px; white-space: nowrap; } }
  `;
  document.head.append(css);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', draw); else draw();
  window.ACE_SECTIONS = SECTIONS;

  // "Who's on the site right now" for the host's admin page (aceclan.lol/admin): see shared/presence.js.
  const ping = document.createElement('script');
  ping.src = root + 'shared/presence.js';
  ping.defer = true;
  document.head.appendChild(ping);
})();
