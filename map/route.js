// Find the way: pick an NPC or a place and the map draws the walking route to it, from the warp that gets you
// closest (or from a clan member who's sharing their location there). Same island maps and NPC list as the
// mod's NPC guide line, so "/jerry path <name>" in game shows the same way.
//   data/island_graphs.json: SkyHanni's island graphs (MIT, see data/ISLAND-GRAPHS-LICENSE.txt), converted by
//     scripts/convert_island_graphs.py. p = x,y,z per node; e = a,b,cost*10 per edge; hop = teleport pads;
//     names = [node, name, tag].
//   data/npcs.json: NotEnoughUpdates' NPC list (island + x y z) and island warps.
(function () {
  'use strict';
  var M = window.ACE_MAP;
  if (!M) return;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function norm(s) { return String(s || '').toLowerCase().trim(); }

  var graphs = null, npcData = null, targets = [], loading = null;
  var routeLayer = null, current = null;

  function load() {
    if (loading) return loading;
    loading = Promise.all([
      fetch('../data/island_graphs.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch('../data/npcs.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    ]).then(function (res) {
      graphs = {};
      Object.keys(res[0].islands).forEach(function (k) { graphs[k] = build(k, res[0].islands[k]); });
      npcData = res[1];
      var seen = {};
      npcData.npcs.forEach(function (n) {
        var key = norm(n[0]) + '|' + n[1];
        if (seen[key]) return;
        seen[key] = 1;
        targets.push({ name: n[0], island: n[1], x: n[2], y: n[3], z: n[4], kind: 'NPC' });
      });
      Object.keys(graphs).forEach(function (k) {
        var g = graphs[k], byName = {};
        g.names.forEach(function (nm) {
          var key = norm(nm[1]);
          if (seen[key + '|' + k]) return; // already an NPC from NEU's list
          (byName[key] = byName[key] || { name: nm[1], island: k, kind: kindOf(nm[2]), nodes: [] }).nodes.push(nm[0]);
        });
        Object.keys(byName).forEach(function (key) {
          var t = byName[key], i = t.nodes[0];
          t.x = g.p[i * 3]; t.y = g.p[i * 3 + 1]; t.z = g.p[i * 3 + 2];
          targets.push(t);
        });
      });
      targets.sort(function (a, b) { return a.name.localeCompare(b.name); });
      $('wayList').innerHTML = targets.map(function (t, i) {
        return '<option value="' + esc(t.name + ' · ' + islandName(t.island)) + '"></option>';
      }).join('');
    });
    return loading;
  }
  function kindOf(tag) {
    return { npc: 'NPC', grind_ores: 'Ores', grind_mobs: 'Mobs', grind_crops: 'Crops', fishing_hotspot: 'Fishing spot',
      slayer: 'Slayer', area: 'Area', small_area: 'Area', poi: 'Place' }[tag] || 'Place';
  }
  function islandName(id) {
    var i = npcData && npcData.islands[id];
    return i ? i.name : id;
  }

  function build(key, o) {
    var n = o.p.length / 3, adj = [];
    for (var i = 0; i < n; i++) adj.push([]);
    for (var j = 0; j + 2 < o.e.length; j += 3) {
      var a = o.e[j], b = o.e[j + 1], w = o.e[j + 2] / 10;
      adj[a].push(b, w); adj[b].push(a, w);
    }
    var hop = new Uint8Array(n);
    o.hop.forEach(function (h) { hop[h] = 1; });
    return { key: key, p: o.p, adj: adj, hop: hop, names: o.names, n: n };
  }
  function dist3(g, i, x, y, z) {
    var dx = g.p[i * 3] - x, dy = g.p[i * 3 + 1] - y, dz = g.p[i * 3 + 2] - z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  function nearest(g, x, y, z) {
    var best = -1, bd = Infinity;
    for (var i = 0; i < g.n; i++) {
      var dx = g.p[i * 3] - x, dy = (g.p[i * 3 + 1] - y) * 2, dz = g.p[i * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  // Walking cost from every node to the target (Dijkstra from the target), so any start is one lookup.
  function fromTarget(g, t) {
    var start = nearest(g, t.x, t.y, t.z), cost = new Float64Array(g.n).fill(Infinity), next = new Int32Array(g.n).fill(-1);
    var heap = [[0, start]];
    cost[start] = 0;
    while (heap.length) {
      var top = pop(heap), c = top[0], u = top[1];
      if (c > cost[u]) continue;
      var a = g.adj[u];
      for (var k = 0; k < a.length; k += 2) {
        var v = a[k], nc = c + a[k + 1];
        if (nc < cost[v]) { cost[v] = nc; next[v] = u; push(heap, [nc, v]); }
      }
    }
    return { cost: cost, next: next, end: start };
  }
  function push(h, x) { h.push(x); var i = h.length - 1; while (i > 0) { var p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; var t = h[p]; h[p] = h[i]; h[i] = t; i = p; } }
  function pop(h) {
    var top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last; var i = 0;
      for (;;) { var l = i * 2 + 1, r = l + 1, m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; var t = h[m]; h[m] = h[i]; h[i] = t; i = m; }
    }
    return top;
  }

  // Starts: every warp on the island, plus clan members sharing their location there.
  function starts(g, t, d) {
    var out = [];
    var isl = npcData.islands[t.island];
    (isl ? isl.warps : []).forEach(function (w) {
      var s = nearest(g, w[1], w[2], w[3]);
      out.push({ label: '/warp ' + w[0], x: w[1], y: w[2], z: w[3], node: s, cost: d.cost[s] + dist3(g, s, w[1], w[2], w[3]), warp: true });
    });
    (M.players() || []).forEach(function (p) {
      if (typeof p.x !== 'number' || M.islandKeyFor(p) !== t.island) return;
      var s = nearest(g, p.x, p.y || 70, p.z);
      out.push({ label: p.name, x: p.x, y: p.y, z: p.z, node: s, cost: d.cost[s] + dist3(g, s, p.x, p.y || 70, p.z), player: true });
    });
    return out.filter(function (s) { return isFinite(s.cost); }).sort(function (a, b) { return a.cost - b.cost; });
  }

  function show(t, fromIdx) {
    var g = graphs[t.island];
    clearRoute();
    current = t;
    var box = $('wayOut');
    var cmd = '/jerry path ' + t.name;
    var copy = '<button type="button" class="way-btn" id="wayCopy">Copy ' + esc(cmd) + '</button>';
    if (!g) {
      box.innerHTML = '<div class="way-card"><b>' + esc(t.name) + '</b><small>' + esc(islandName(t.island)) + ' · ' +
        t.x + ', ' + t.y + ', ' + t.z + '</small><small>No walking map for this island yet.</small>' + copy + '</div>';
      wireCopy(cmd);
      return;
    }
    var d = fromTarget(g, t), list = starts(g, t, d);
    var from = list[fromIdx || 0];
    var mapIsl = M.islandByKey(t.island);
    var pts = [], hops = [];
    if (from) {
      var prev = null;
      pts.push([from.x, from.z]);
      for (var u = from.node; u !== -1; u = d.next[u]) {
        if (prev !== null && (g.hop[prev] || g.hop[u]) && dist3(g, prev, g.p[u * 3], g.p[u * 3 + 1], g.p[u * 3 + 2]) > 8) {
          hops.push([[g.p[prev * 3], g.p[prev * 3 + 2]], [g.p[u * 3], g.p[u * 3 + 2]]]);
          pts.push(null);
        }
        pts.push([g.p[u * 3], g.p[u * 3 + 2]]);
        prev = u;
      }
      pts.push([t.x, t.z]);
    }
    if (mapIsl && from) {
      var lines = [], cur = [];
      pts.forEach(function (p) {
        if (p === null) { if (cur.length) lines.push(cur); cur = []; return; }
        cur.push(M.toMap(mapIsl, p[0], p[1]));
      });
      if (cur.length) lines.push(cur);
      routeLayer = L.layerGroup().addTo(M.map);
      lines.forEach(function (ll) {
        L.polyline(ll, { color: '#000', weight: 7, opacity: .45, interactive: false }).addTo(routeLayer);
        L.polyline(ll, { color: '#a78bfa', weight: 4, opacity: 1, interactive: false }).addTo(routeLayer);
      });
      hops.forEach(function (h) {
        L.polyline([M.toMap(mapIsl, h[0][0], h[0][1]), M.toMap(mapIsl, h[1][0], h[1][1])],
          { color: '#a78bfa', weight: 3, dashArray: '6 8', opacity: .9, interactive: false }).addTo(routeLayer);
      });
      L.circleMarker(M.toMap(mapIsl, from.x, from.z), { radius: 6, color: '#fff', weight: 2, fillColor: '#3fbf7f', fillOpacity: 1 })
        .bindTooltip(esc(from.label)).addTo(routeLayer);
      L.circleMarker(M.toMap(mapIsl, t.x, t.z), { radius: 8, color: '#fff', weight: 2, fillColor: '#a78bfa', fillOpacity: 1 })
        .bindTooltip(esc(t.name), { permanent: true, direction: 'top', offset: [0, -8] }).addTo(routeLayer);
      if (M.isUnder) M.setUnder(t.island === 'mining_3' && t.z > 313);
      var wide = window.innerWidth > 640 && !$('side').classList.contains('closed');
      M.map.flyToBounds(L.latLngBounds([].concat.apply([], lines)).pad(0.2),
        { duration: 0.8, maxZoom: 2, paddingTopLeft: [20, 20], paddingBottomRight: [wide ? 300 : 20, 20] });
    }
    var walk = from ? Math.round(from.cost) : null;
    var shown = list.filter(function (s, i) { return s.player || i < 6; });
    var opts = shown.map(function (s) {
      var i = list.indexOf(s);
      return '<button type="button" class="way-from' + (s === from ? ' on' : '') + '" data-i="' + i + '">' +
        (s.player ? '👤 ' : '') + esc(s.label) + ' <span>' + Math.round(s.cost) + ' blocks</span></button>';
    }).join('');
    box.innerHTML = '<div class="way-card"><b>' + esc(t.name) + '</b><small>' + esc(t.kind) + ' · ' + esc(islandName(t.island)) +
      ' · ' + t.x + ', ' + t.y + ', ' + t.z + '</small>' +
      (from ? '<p>' + (from.warp ? 'Use <code>' + esc(from.label) + '</code>' : 'From <b>' + esc(from.label) + '</b>') + ', then walk about <b>' +
        walk + ' blocks</b>' + (hops.length ? ' (with ' + hops.length + ' teleport pad' + (hops.length > 1 ? 's' : '') + ')' : '') + '.</p>' : '') +
      (!mapIsl ? '<small>No picture of this island on the map yet, so the route isn\'t drawn.</small>' : '') +
      (list.length > 1 ? '<div class="way-froms"><small>Start from</small>' + opts + '</div>' : '') +
      copy + '<button type="button" class="way-btn ghost" id="wayClear">Clear</button>' +
      '<small class="way-note">Warps only work once you\'ve unlocked them. In game, the mod draws this route on the ground.</small></div>';
    box.querySelectorAll('.way-from').forEach(function (b) { b.addEventListener('click', function () { show(t, +b.dataset.i); }); });
    $('wayClear').addEventListener('click', function () { clearRoute(); current = null; box.innerHTML = ''; $('wayIn').value = ''; });
    wireCopy(cmd);
    if (window.innerWidth <= 640) M.setSide(false);
  }
  function wireCopy(cmd) {
    var b = $('wayCopy');
    if (!b) return;
    b.addEventListener('click', function () {
      (navigator.clipboard ? navigator.clipboard.writeText(cmd) : Promise.reject()).then(function () {
        b.textContent = 'Copied! Paste it in game chat';
      }, function () { b.textContent = cmd; });
    });
  }
  function clearRoute() { if (routeLayer) { M.map.removeLayer(routeLayer); routeLayer = null; } }

  function pick(text) {
    var q = norm(text);
    if (!q) return null;
    var exact = null, starts_ = null, has = null;
    targets.forEach(function (t) {
      var full = norm(t.name + ' · ' + islandName(t.island)), n = norm(t.name);
      if (!exact && (full === q || n === q)) exact = t;
      if (!starts_ && n.indexOf(q) === 0) starts_ = t;
      if (!has && n.indexOf(q) >= 0) has = t;
    });
    return exact || starts_ || has;
  }

  var form = $('wayForm');
  $('wayIn').addEventListener('focus', function () { load().catch(fail); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    load().then(function () {
      var t = pick($('wayIn').value);
      if (!t) { $('wayOut').innerHTML = '<div class="empty">No NPC or place called that.</div>'; return; }
      show(t, 0);
    }).catch(fail);
  });
  $('wayIn').addEventListener('change', function () { form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit')); });
  function fail() { $('wayOut').innerHTML = '<div class="empty">Couldn\'t load the island maps. Refresh to try again.</div>'; }

  // ?to=Name opens straight onto a route (the Codex links NPCs here)
  var to = new URLSearchParams(location.search).get('to');
  if (to) {
    $('wayIn').value = to;
    load().then(function () { var t = pick(to); if (t) show(t, 0); }).catch(fail);
  }
})();
