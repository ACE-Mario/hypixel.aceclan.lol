'use strict';
/* Mod sync: the website edits the same synced files as the Ace Clan mod (craft plans, HotM plan, garden layouts),
   through Jerry's settings sync (G:\Discord\mc_sync.py on the clan PC, jerry.aceclan.lol/mc/sync/...).

   Who you are: your Jerry link code (jry_..., the mod's Ace menu > Settings > General > Copy link code), pasted once and kept
   in this browser only, sent as the X-Jerry-Key header. Which Minecraft account: the one you logged in with on
   this site (U.login().uuid). Each synced file is one JSON text; the site only changes its own part of it
   (one profile's HotM plan, one garden layout, ...) and leaves the rest as the mod wrote it.
   Pushes say which version they were based on; if the mod saved in between (409), the site reads it again,
   redoes its change on top and sends that. The mod picks changes up when the game starts or on /jerry sync now.

   Needs: U (shared/sb.js). Use: ModSync.bar(el, {what, onChange}), ModSync.get(scope, name), ModSync.edit(scope, name, fn). */
const ModSync = (() => {
  const JERRY = 'https://jerry.aceclan.lol';
  const KEY = 'ace-hypixel.jerrykey.v1';
  const listeners = new Set();
  let cache = null, cacheAt = 0, inflight = null, lastError = '';

  const code = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
  function setCode(c) {
    try { if (c) localStorage.setItem(KEY, c); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
    cache = null; changed();
  }
  const uuid = () => { const l = U.login(); return l && l.uuid ? String(l.uuid).replace(/-/g, '').toLowerCase() : ''; };
  const profile = () => { const l = U.login(); return (l && l.cuteName) || ''; };
  const ready = () => !!(code() && uuid());
  function changed() { for (const f of listeners) try { f(); } catch (e) { console.error(e); } }

  async function call(method, path, body) {
    const r = await fetch(JERRY + path, {
      method, cache: 'no-store',
      headers: Object.assign({ 'X-Jerry-Key': code() }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = {};
    try { j = await r.json(); } catch { /* not JSON */ }
    if (!r.ok) throw Object.assign(new Error(j.message || j.error || 'HTTP ' + r.status), { status: r.status, body: j });
    return j;
  }

  /** Every synced file of this account (and the shared ones): Map "scope:name" -> {version, t, by, data}. */
  async function pull(force) {
    if (!ready()) throw new Error(code() ? 'Log in on this site first.' : 'No link code yet.');
    if (!force && cache && Date.now() - cacheAt < 15e3) return cache;
    if (inflight) return inflight;
    inflight = call('GET', '/mc/sync/pull?uuid=' + uuid()).then(j => {
      const m = new Map();
      for (const e of j.entries || []) m.set(e.scope + ':' + e.name, e);
      cache = m; cacheAt = Date.now(); lastError = '';
      return m;
    }).catch(err => {
      lastError = err.status === 401 ? "Jerry doesn't know that link code." : err.message === 'Failed to fetch' ? "Couldn't reach Jerry (is the clan PC on?)." : err.message;
      throw err;
    }).finally(() => { inflight = null; changed(); });
    return inflight;
  }

  /** One file, parsed: {data: object|null, version, t, by}. */
  async function get(scope, name, force) {
    const e = (await pull(force)).get(scope + ':' + name);
    if (!e) return { data: null, version: 0, t: 0, by: '' };
    let data = null;
    try { data = JSON.parse(e.data); } catch { /* not JSON */ }
    return { data, version: e.version, t: e.t, by: e.by };
  }

  /**
   * Change one file: fn(current object or null) returns the new object (or changes it in place and returns
   * nothing). If the mod saved in between, it's read again and fn runs again on the newer copy.
   */
  async function edit(scope, name, fn) {
    for (let tries = 0; tries < 3; tries++) {
      const cur = await get(scope, name, tries > 0);
      const obj = cur.data === null ? null : JSON.parse(JSON.stringify(cur.data));
      const out = fn(obj);
      const next = out === undefined ? obj : out;
      if (next === null || next === undefined) return cur;
      const text = JSON.stringify(next);
      try {
        const r = await call('POST', '/mc/sync/push', { uuid: uuid(), scope, name, data: text, base_version: cur.version, mtime: Date.now() });
        if (cache) cache.set(scope + ':' + name, { scope, name, version: r.version, t: r.t, by: 'website', data: text });
        changed();
        return { data: next, version: r.version };
      } catch (err) {
        if (err.status !== 409) { lastError = err.message; changed(); throw err; }
      }
    }
    throw new Error('The mod kept saving at the same time. Try again.');
  }

  const ago = t => {
    if (!t) return '';
    const s = Date.now() / 1000 - t;
    return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago';
  };

  /**
   * The "Mod sync" strip on a planner page: paste the link code once, then it shows which account and profile
   * it's syncing. opts.what = what's synced ("your HotM plan"), opts.extra(el) can add buttons when linked.
   */
  function bar(host, opts = {}) {
    if (!host) return;
    if (!document.getElementById('modsync-css')) {
      const st = document.createElement('style');
      st.id = 'modsync-css';
      st.textContent = `.modsync { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; padding: 9px 12px; margin: 0 0 14px;
        border-radius: 10px; background: var(--card2, #20242f); border: 1px solid var(--line, #2b3040); font-size: .9rem; }
        .modsync .ms-msg { flex: 1; min-width: 220px; color: var(--muted, #9ca3af); }
        .modsync .ms-msg b { color: var(--text, #e8e8e8); }
        .modsync .ms-on { color: #3fbf7f; font-weight: 600; }
        .modsync .ms-bad { color: #ff8a8a; }
        .modsync input { min-width: 220px; flex: 1; max-width: 340px; }
        .modsync .ms-btns { display: flex; gap: 6px; flex-wrap: wrap; }`;
      document.head.append(st);
    }
    const draw = () => {
      host.className = 'modsync';
      const what = opts.what || 'this';
      if (!uuid()) {
        host.innerHTML = `<span class="ms-msg"><b>Edit ${U.esc(what)} from the mod here too</b>: <a href="../?login">log in</a> with your Minecraft name first.</span>`;
      } else if (!code()) {
        host.innerHTML = `<span class="ms-msg"><b>Edit ${U.esc(what)} from the mod here too.</b> Paste your Jerry link code (it starts with
          <code>jry_</code>). In Minecraft, open the Ace menu (<b>Y</b> or <code>/jerry</code>) → Settings → General → <b>Copy link code</b>.
          <details><summary>Not linked yet?</summary>Run <code>/jerry link</code> in the clan Discord, paste the command it gives you into
          Minecraft chat, then copy the code as above. Don't run <code>/jerry link</code> again if you're already linked: it makes a new
          code and the old one stops working.</details>Keep the code private: anyone with it can change your plans. It's only kept in this browser.</span>
          <input type="password" autocomplete="off" spellcheck="false" placeholder="jry_…" aria-label="Jerry link code" data-ms="code">
          <button class="btn small" data-ms="save">Link</button>`;
      } else {
        const l = U.login();
        host.innerHTML = `<span class="ms-msg">${lastError ? `<span class="ms-bad">${U.esc(lastError)}</span>` :
          `<span class="ms-on">● Linked to the mod</span> · ${U.esc(l.name)}, profile <b>${U.esc(profile())}</b>`}
          <br><small>${opts.note ? U.esc(opts.note) : 'Changes reach the game when Minecraft starts or after <code>/jerry sync now</code>.'}</small></span>
          <span class="ms-btns" data-ms="extra"></span><button class="btn small ghost" data-ms="forget">Unlink</button>`;
        if (opts.extra) opts.extra(host.querySelector('[data-ms=extra]'));
      }
    };
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-ms]');
      if (!b) return;
      if (b.dataset.ms === 'save') {
        const v = host.querySelector('[data-ms=code]').value.trim();
        if (!v) return;
        setCode(v);
        pull(true).then(() => opts.onLinked && opts.onLinked()).catch(() => {});
      } else if (b.dataset.ms === 'forget') { setCode(''); lastError = ''; draw(); }
    });
    host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.ms === 'code') host.querySelector('[data-ms=save]').click(); });
    listeners.add(draw);
    draw();
    if (ready()) pull().then(() => opts.onLinked && opts.onLinked()).catch(() => {});
  }

  return { code, setCode, uuid, profile, ready, pull, get, edit, bar, ago, onChange: f => listeners.add(f), get error() { return lastError; } };
})();
