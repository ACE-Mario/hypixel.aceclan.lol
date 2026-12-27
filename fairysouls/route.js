'use strict';
/* Shortest walk through a set of points (the Fairy Souls still to find on one island).

   This is the "travelling salesman" problem without the trip home: visit every point once, in the order
   that keeps the total distance smallest. Finding the very best order is too slow for 80 souls, so we do
   what route planners usually do:
     1. Nearest neighbour: from the start, always walk to the closest soul you haven't visited yet.
        Quick, and usually within 25% of the best walk.
     2. 2-opt: look at every pair of legs (A->B ... C->D). If walking A->C ... B->D (the middle part
        reversed) is shorter, flip it. Repeat until no flip helps. This removes the crossings that
        nearest neighbour leaves behind and gets close to the best walk.

   Height counts extra: climbing 10 blocks takes longer than walking 10, so dy is weighted by CLIMB.

   FsRoute.plan(points, startIndex) -> { order: [indices into points], length: blocks }
   FsRoute.dist(a, b)               -> weighted distance between two { x, y, z } points
   Works in the browser (window.FsRoute) and in Node (module.exports), for scripts/test_fairy_route.js. */
(function (root) {
  const CLIMB = 1.5;

  /** Distance between two points, with height weighted by CLIMB. Missing y (no height known) counts as 0. */
  function dist(a, b) {
    const dx = a.x - b.x, dz = a.z - b.z, dy = ((a.y || 0) - (b.y || 0)) * CLIMB;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /** Total length of walking `order` from first to last (no trip back). */
  function length(points, order) {
    let s = 0;
    for (let i = 1; i < order.length; i++) s += dist(points[order[i - 1]], points[order[i]]);
    return s;
  }

  /** Step 1: always go to the nearest unvisited point. */
  function nearest(points, start) {
    const left = new Set(points.map((_, i) => i));
    const order = [start];
    left.delete(start);
    while (left.size) {
      const at = points[order[order.length - 1]];
      let best = -1, bestD = Infinity;
      for (const i of left) {
        const d = dist(at, points[i]);
        if (d < bestD) { bestD = d; best = i; }
      }
      order.push(best);
      left.delete(best);
    }
    return order;
  }

  /** Step 2: flip any middle stretch that makes the walk shorter, until none does. The first point stays first
      (it's where you're standing), the last one may change (the walk can end anywhere). */
  function twoOpt(points, order) {
    const P = i => points[order[i]];
    const n = order.length;
    let better = true, guard = 0;
    while (better && guard++ < 200) {
      better = false;
      for (let i = 0; i < n - 2; i++) {
        for (let k = i + 2; k < n; k++) {
          // legs i->i+1 and k->k+1 become i->k and i+1->k+1; when k is the last point there's no k+1 leg
          const before = dist(P(i), P(i + 1)) + (k + 1 < n ? dist(P(k), P(k + 1)) : 0);
          const after = dist(P(i), P(k)) + (k + 1 < n ? dist(P(i + 1), P(k + 1)) : 0);
          if (after < before - 1e-9) {
            // reverse the stretch i+1..k in place
            for (let a = i + 1, b = k; a < b; a++, b--) { const t = order[a]; order[a] = order[b]; order[b] = t; }
            better = true;
          }
        }
      }
    }
    return order;
  }

  /** The walk through every point, starting at points[start] (default: the first). */
  function plan(points, start = 0) {
    if (!points.length) return { order: [], length: 0 };
    if (start < 0 || start >= points.length) start = 0;
    const order = twoOpt(points, nearest(points, start));
    return { order, length: length(points, order) };
  }

  const api = { plan, dist, length, nearest, twoOpt, CLIMB };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FsRoute = api;
})(typeof window !== 'undefined' ? window : globalThis);
