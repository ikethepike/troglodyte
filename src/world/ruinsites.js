// Where the works people left behind stand: a company's dam and the lake behind it, and the smaller ruins
// (a breached splash dam, a fallen swinging bridge, a row of coke ovens, a schoolhouse or a church alone up a
// hollow, a brick works fallen in, a tobacco barn, cars dumped on a creek bank, a cable car over the river). Built in ruins.js.
// Any one of them is in perhaps a third of worlds or fewer. Each draws from its own stream of chance, so nothing laid
// out before them moves for their being there; the lake has to be known before the falls and springs are.
import { GRID, CELL, HALF } from './worldconst.js';
import { mulberry32, clamp, smoothstep } from '../util/noise.js';

const N = GRID;
export function gridTools(H) {
  const cellOf = (x, z) => clamp(Math.floor((z + HALF) / CELL), 1, N - 2) * N + clamp(Math.floor((x + HALF) / CELL), 1, N - 2);
  const at = (x, z) => {
    const gx = clamp((x + HALF) / CELL - 0.5, 0, N - 1.001), gz = clamp((z + HALF) / CELL - 0.5, 0, N - 1.001);
    const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, k = j * N + i;
    return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fz) + (H[k + N] * (1 - fx) + H[k + N + 1] * fx) * fz;
  };
  const slope = (x, z, e = CELL) => Math.hypot(at(x + e, z) - at(x - e, z), at(x, z + e) - at(x, z - e)) / (2 * e);
  return { cellOf, at, slope };
}
const flowAt = (r, i, m = 4) => { const a = r[Math.max(0, i - m)], b = r[Math.min(r.length - 1, i + m)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
const nearRail = (rail, x, z, d) => !!rail && rail.some((p) => Math.abs(p.x - x) < d && Math.abs(p.z - z) < d && Math.hypot(p.x - x, p.z - z) < d);

// ------------------------------------------------------------------ the company dam
// A power company's or a coal company's: eight to eleven metres of stained concrete across a hollow where its
// sides come in close, and the hollow behind it drowned. Found by trying the creeks for a narrow place with
// room above it, then letting the water in: every cell the lake would cover, back to where the ground stands
// above it. What was in the hollow is under it: the creek (its rivers now end in the lake, and one begins at
// the foot of the dam), the road that ran up it, somebody's chimney.
export function placeReservoir({ H, rivers, trunk, lakeId, lakes, sites, rail, seed }) {
  const rnd = mulberry32(seed + 7707); if (rnd() > 0.26) return null;
  const { cellOf, at } = gridTools(H), start = sites.find((s) => s.kind === 'start');
  const cands = [];
  for (const r of rivers) {
    if (r === trunk) continue;
    for (let i = 40; i < r.length - 24; i += 3) {
      const p = r[i];
      if (p.w < 1.3 || p.w > 8 || Math.abs(p.x) > HALF - 260 || Math.abs(p.z) > HALF - 260) continue;
      if (start && Math.hypot(start.x - p.x, start.z - p.z) < 480) continue;
      if (sites.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < (s.kind === 'town' ? 480 : 80))) continue;
      if (nearRail(rail, p.x, p.z, 90)) continue;
      const [dx, dz] = flowAt(r, i, 6), nx = -dz, nz = dx, ht = 8 + rnd() * 3.5, level = p.lvl + ht;
      const reach = (x, z, max) => { for (let d = 2; d <= max; d += 2) if (at(x + nx * d, z + nz * d) > level + 1.2) return d; return 0; };
      const back = (x, z, max) => { for (let d = 2; d <= max; d += 2) if (at(x - nx * d, z - nz * d) > level + 1.2) return d; return 0; };
      const sr = reach(p.x, p.z, 58), sl = back(p.x, p.z, 58); if (!sr || !sl || sr + sl > 92 || sr + sl < 18) continue;
      // (the room above it: how wide the hollow is at the lake's level, up the creek)
      let room = 0, j = i, al = 0;
      for (; j > 0 && r[j].lvl < level && al < 700; j--) { al += Math.hypot(r[j].x - r[j - 1].x, r[j].z - r[j - 1].z); if ((i - j) % 12 === 11) room += Math.min(90, reach(r[j].x, r[j].z, 90) || 90) + Math.min(90, back(r[j].x, r[j].z, 90) || 90); }
      if (r[j].lvl < level || al < 90) continue;
      cands.push({ r, i, dx, dz, level, ht, sl, sr, score: room / Math.pow(sl + sr, 0.4) * (0.8 + rnd() * 0.4) });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  for (const c of cands.slice(0, 120)) {
    const p = c.r[c.i], { dx, dz, level } = c, nx = -dz, nz = dx;
    const along = (x, z) => (x - p.x) * dx + (z - p.z) * dz, across = (x, z) => (x - p.x) * nx + (z - p.z) * nz;
    const cx = (k) => -HALF + ((k % N) + 0.5) * CELL, cz = (k) => -HALF + (((k / N) | 0) + 0.5) * CELL;
    // let the water in
    const seen = new Set(), q = []; let bad = false;
    for (let j = c.i; j > 0 && q.length < 4; j--) if (along(c.r[j].x, c.r[j].z) < -CELL) { const k = cellOf(c.r[j].x, c.r[j].z); if (H[k] < level && !seen.has(k)) { seen.add(k); q.push(k); } }
    for (let i = 0; i < q.length && !bad; i++) {
      const k = q[i], x = k % N, y = (k / N) | 0;
      if (x < 6 || y < 6 || x > N - 7 || y > N - 7 || q.length > 1300 || lakeId[k] >= 0) { bad = true; break; }
      for (let e = 0; e < 9; e++) {
        const k2 = k + ((e % 3) - 1) + (((e / 3) | 0) - 1) * N; if (seen.has(k2) || H[k2] >= level) continue;
        const X = cx(k2), Z = cz(k2);
        if (along(X, Z) > 0) { const v = across(X, Z); if (along(X, Z) < CELL * 1.5 && v > -c.sl - 2 && v < c.sr + 2) continue; if (along(X, Z) < CELL * 6 && Math.abs(v) < 130) { bad = true; break; } } // (it would get round the end of the dam)
        seen.add(k2); q.push(k2);
      }
    }
    if (bad || q.length < 120) continue;
    const near = (x, z, d) => { for (const k of q) if (Math.hypot(cx(k) - x, cz(k) - z) < d) return true; return false; };
    if (sites.some((s) => near(s.x, s.z, s.kind === 'ghosttown' ? 95 : 55) && s.h < level + 6)) continue;
    if (rail && rail.some((s, i) => i % 3 === 0 && near(s.x, s.z, 70))) continue;
    if (trunk && trunk.some((s, i) => i % 4 === 0 && near(s.x, s.z, s.w + 40))) continue;

    // it holds. The lake, and the water in the cells the dam itself stands in
    const lid = lakes.length, old = c.r.slice(0, c.i + 1);
    lakes.push({ id: lid, level, cells: Int32Array.from(q), dam: true });
    for (const k of q) lakeId[k] = lid;
    for (let v = -c.sl - 6; v <= c.sr + 6; v += 3) for (let u = 0; u <= CELL * 2; u += 4) { const k = cellOf(p.x + nx * v + dx * u, p.z + nz * v + dz * u); if (lakeId[k] < 0 && H[k] < level && along(cx(k), cz(k)) > 0) lakeId[k] = lid; }
    // the creeks end in it; the one it stands on begins again at its foot
    const inLake = (a) => a.lvl < level + 0.4 && (() => { const k = cellOf(a.x, a.z); for (let e = 0; e < 9; e++) if (lakeId[k + ((e % 3) - 1) + (((e / 3) | 0) - 1) * N] === lid) return true; return false; })() && along(a.x, a.z) < 2;
    let down = null;
    for (let n = rivers.length - 1; n >= 0; n--) {
      const r = rivers[n]; let i0 = 0; while (i0 < r.length && !inLake(r[i0])) i0++;
      if (i0 === r.length) continue;
      if (r === c.r) { let j = c.i; while (j < r.length && along(r[j].x, r[j].z) < 3.2) j++; down = r.slice(j); down[0].outlet = true; }
      if (i0 < 6) { rivers.splice(n, 1); continue; }
      r.length = Math.min(r.length, i0 + 5); for (const a of r) a.lvl = Math.max(a.lvl, level);
    }
    rivers.push(down);
    // the road that ran up the hollow beside the creek: it comes down past the head of the lake and goes in
    const road = []; {
      let bestSd = 1, bs = 1e9;
      const line = (sd) => { const L = []; for (let j = 0; j < old.length; j += 3) { const a = old[j]; if (a.lvl > level + 9 || a.lvl < level - 3.2) continue; const [fx, fz] = flowAt(old, j, 10), o = a.w + 7; L.push({ x: a.x - fz * sd * o, z: a.z + fx * sd * o }); } return L; };
      for (const sd of [-1, 1]) { const L = line(sd); let s = 0; for (const a of L) s += Math.abs(at(a.x, a.z) - at(a.x + 3, a.z)) + Math.abs(at(a.x, a.z) - at(a.x, a.z + 3)); s /= L.length || 1; if (s < bs) { bs = s; bestSd = sd; } }
      let L = line(bestSd);
      for (let it = 0; it < 6; it++) L = L.map((a, i) => (i && i < L.length - 1 ? { x: (L[i - 1].x + 2 * a.x + L[i + 1].x) / 4, z: (L[i - 1].z + 2 * a.z + L[i + 1].z) / 4 } : a));
      let last = null; for (const a of L) if (!last || Math.hypot(a.x - last.x, a.z - last.z) > 5) { road.push(last = { x: a.x, z: a.z, h: at(a.x, a.z) }); }
      const hs = road.map((a) => a.h); road.forEach((a, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - 4); j <= Math.min(road.length - 1, i + 4); j++) { s += hs[j]; n++; } a.h = s / n; });
      for (let i = 1; i < road.length; i++) road[i].h = Math.min(road[i - 1].h + 0.3, Math.max(road[i].h, road[i - 1].h - 1.2));
    }
    // standing in the water: a chimney near the road where it is knee- to head-deep, and the drowned trees
    let chimney = null, snags = [];
    for (let n = 0; n < 4000 && (snags.length < 26 || !chimney); n++) {
      const k = q[Math.floor(rnd() * q.length)], x = cx(k) + (rnd() - 0.5) * 6, z = cz(k) + (rnd() - 0.5) * 6, h = at(x, z), dep = level - h;
      if (along(x, z) > -14) continue;
      if (!chimney && dep > 1.1 && dep < 3.4 && (n > 1500 || road.some((a) => { const d = Math.hypot(a.x - x, a.z - z); return d > 6 && d < 26; }))) { chimney = { x, z, h, yaw: rnd() * 6.283 }; continue; }
      if (snags.length < 26 && dep > 0.8 && dep < 6 && snags.every((s) => Math.hypot(s.x - x, s.z - z) > 5) && !road.some((a) => Math.hypot(a.x - x, a.z - z) < 4)) snags.push({ x, z, h, t: 3 + rnd() * 6, r: 0.12 + rnd() * 0.16, a: rnd() });
    }
    const res = { x: p.x, z: p.z, dx, dz, level, bottom: down[0].lvl, sl: c.sl, sr: c.sr, lid, w: down[0].w, area: p.area, road, chimney, snags, cells: q.length };
    sites.push({ kind: 'reservoir', x: p.x, z: p.z, h: level, id: 'reservoir', res });
    return res;
  }
  return null;
}
// is a cell in, or within a few cells of, the company's lake?
export function byReservoir(res, lakeId, k, r = 3) {
  if (!res) return false;
  const x = k % N, y = (k / N) | 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const a = x + i, b = y + j; if (a >= 0 && b >= 0 && a < N && b < N && lakeId[b * N + a] === res.lid) return true; }
  return false;
}

// ------------------------------------------------------------------ the power line
// Where there is a company dam there is a power line, and the line outlived it: when the big one came through, the wheel in
// the little powerhouse was shut off. It comes in over one edge of the country, past the foot of the dam, and goes out over
// another, straight as they could string it, from rise to rise; it is live. The woods are kept cut under it (worldgen.js
// powerDist). Returns { pts: the line's corners, poles: [{ x, z, h (how tall) }] }, or null if there is no way through.
export const POWER = { half: 8.5, drop: 0.35, sag: 1.9e-4 }; // (the cut strip's half width; how far under the pole's top the wire hangs; its sag, by the span squared)
export function placePower({ H, lakeId, sites, rail, roads, rivers, res, seed }) {
  if (!res) return null;
  const { cellOf, at } = gridTools(H), rnd = mulberry32(seed + 9191), ST = 6, EDGE = HALF - 24;
  const wet = new Set(); for (const r of rivers) for (const p of r) if (p.w > 0.8) { const R = Math.ceil((p.w + 1) / CELL), k = cellOf(p.x, p.z); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) if (Math.hypot(i, j) * CELL < p.w + 6) wet.add(k + j * N + i); }
  const near = (L, x, z, d) => L.some((p) => Math.abs(p.x - x) < d && Math.abs(p.z - z) < d && Math.hypot(p.x - x, p.z - z) < d);
  const KEEP = { town: 75, ghosttown: 85, start: 60, homestead: 42, reservoir: 0, overlook: 24 };
  // one way out of T: the poles along it, and what it costs
  const ray = (T, a) => {
    const ux = Math.cos(a), uz = Math.sin(a), S = [];
    for (let d = 0; ; d += ST) { const x = T.x + ux * d, z = T.z + uz * d; if (Math.abs(x) > EDGE || Math.abs(z) > EDGE) break; S.push({ d, x, z }); }
    if (S.length < 20) return null;
    for (const s of sites) { const dx = s.x - T.x, dz = s.z - T.z, t = dx * ux + dz * uz, K = KEEP[s.kind] ?? 30; if (K && Math.hypot(dx - ux * Math.max(0, t), dz - uz * Math.max(0, t)) < K) return null; }
    for (const s of S) {
      const k = cellOf(s.x, s.z); s.h = at(s.x, s.z); s.top = s.h;
      const lk = lakeId[k] >= 0; if (lk || wet.has(k)) s.no = 1; if (lakeId[k] === res.lid) s.top = Math.max(s.h, res.level);
      if (rail && near(rail, s.x, s.z, 12)) { s.no = 1; s.top += 5; } if (roads.some((L) => near(L, s.x, s.z, 10))) { s.no = 1; s.top += 1; }
      if (Math.hypot(at(s.x + 4, s.z) - at(s.x - 4, s.z), at(s.x, s.z + 4) - at(s.x, s.z - 4)) / 8 > 0.9) s.no = 1; // (nowhere to dig a hole)
    }
    // where to stand them: each span as long as the ground under it lets it be
    const n = S.length, best = new Array(n).fill(null); if (S[0].no) return null; best[0] = { c: 0, i: -1, h: 13 };
    for (let j = 1; j < n; j++) {
      if (S[j].no) continue;
      for (let i = j - 1; i >= 0 && j - i <= 28; i--) {
        const A = best[i]; if (!A || j - i < 5) continue;
        for (const h of [13, 16]) {
          const L = (j - i) * ST, ya = S[i].h + A.h - POWER.drop, yb = S[j].h + h - POWER.drop, sag = POWER.sag * L * L; let clr = 99;
          for (let q = i + 1; q < j; q++) { const f = (q - i) / (j - i); clr = Math.min(clr, ya + (yb - ya) * f - sag * 4 * f * (1 - f) - S[q].top); }
          if (clr < 3.2) continue;
          const c = A.c + 1 + (L > 100 ? (L - 100) * 0.02 : 0) + (h > 13 ? 0.5 : 0) + Math.max(0, 6.5 - clr) * 0.7 + Math.abs(yb - ya) / L * 0.5;
          if (!best[j] || c < best[j].c) best[j] = { c, i, h };
        }
      }
    }
    let e = -1; for (let j = n - 1; j > n - 9 && j > 0; j--) if (best[j]) { e = j; break; } if (e < 0) return null;
    const poles = []; for (let j = e; j >= 0; j = best[j].i) poles.unshift({ x: S[j].x, z: S[j].z, h: best[j].h });
    return { a, c: best[e].c / S.length * 100 + rnd() * 0.8, poles, end: S[S.length - 1] };
  };
  // (the corner on dry ground below the dam, to one side of the creek or the other)
  for (const [u, v] of [[58, 26], [58, -26], [75, 40], [75, -40], [95, 24], [95, -24], [110, 55], [110, -55], [48, 60], [48, -60]]) {
    const T = { x: res.x + res.dx * u - res.dz * v, z: res.z + res.dz * u + res.dx * v }; if (wet.has(cellOf(T.x, T.z)) || lakeId[cellOf(T.x, T.z)] >= 0) continue;
    const R = []; for (let k = 0; k < 48; k++) { const r = ray(T, (k + rnd() * 0.6) / 48 * 6.2832); if (r) R.push(r); }
    let B = null;
    for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { let t = Math.abs(R[i].a - R[j].a); if (t > Math.PI) t = 6.2832 - t; if (t < 1.8) continue; const c = R[i].c + R[j].c + (Math.PI - t) * 1.5; if (!B || c < B.c) B = { c, i, j }; }
    if (!B) continue;
    const a = R[B.i], b = R[B.j]; a.poles[0].h = b.poles[0].h = 16; // (the corner, a tall one)
    return { pts: [a.end, T, b.end].map((p) => ({ x: p.x, z: p.z })), poles: [...a.poles.slice(1).reverse(), ...b.poles] };
  }
  return null;
}

// ------------------------------------------------------------------ the rest of what was left
export function placeRuins(C) {
  const { H, rivers, trunk, lakeId, sites, rail, seed, fords, crossings, dams, falls, roads, roadBridges, bridge, open, caves, shelters, sinks, res } = C;
  const { cellOf, at, slope } = gridTools(H), start = sites.find((s) => s.kind === 'start');
  const want = (k, p) => { const r = mulberry32(seed + 8800 + k * 131), u = r(); return u < p ? r : null; };
  const clear = (x, z, d, list = sites) => list.every((s) => Math.hypot(s.x - x, s.z - z) > d);
  const offRoad = (x, z, d) => roads.every((L) => L.every((p) => Math.abs(p.x - x) > d || Math.abs(p.z - z) > d || Math.hypot(p.x - x, p.z - z) > d));
  const roadD = (x, z) => { let b = 1e9; for (const L of roads) for (const p of L) if (Math.abs(p.x - x) < b && Math.abs(p.z - z) < b) b = Math.min(b, Math.hypot(p.x - x, p.z - z)); return b; };
  const creekD = (x, z) => { let b = 1e9; for (const r of rivers) for (let i = 0; i < r.length; i++) { const p = r[i], m = b + p.w; if (Math.abs(p.x - x) >= m || Math.abs(p.z - z) >= m) continue; const d = Math.hypot(p.x - x, p.z - z) - p.w; if (d < b) b = d; } return b; };
  const inMap = (p, m = 200) => Math.abs(p.x) < HALF - m && Math.abs(p.z) < HALF - m;
  const far = (x, z, d = 260) => !start || Math.hypot(start.x - x, start.z - z) > d;
  const dry = (x, z) => !byReservoir(res, lakeId, cellOf(x, z), 4) && lakeId[cellOf(x, z)] < 0;
  const add = (kind, s) => { const q = { kind, id: kind + sites.length, ...s }; sites.push(q); return q; };
  // ground level enough to build on: how much it falls across the footprint
  const lie = (x, z, r) => { let lo = 1e9, hi = -1e9; for (let a = 0; a < 12; a++) for (const f of [0.5, 1]) { const h = at(x + Math.cos(a * 0.5236) * r * f, z + Math.sin(a * 0.5236) * r * f); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo; };
  // a flat place for a building, tried at chance: { near, a..b m from it, r footprint, fall allowed, ... }
  const plot = (rnd, { from = null, a = 0, b = 0, r, fall, creek = [16, 1e9], road = [r + 8, 1e9], gap = 90, tries = 5000, gapOf = null, score }) => {
    let best = null;
    for (let n = 0; n < tries; n++) {
      let x, z;
      if (from) { const o = from[Math.floor(rnd() * from.length)], t = rnd() * 6.283, d = a + rnd() * (b - a); x = o.x + Math.cos(t) * d; z = o.z + Math.sin(t) * d; } else { x = (rnd() - 0.5) * (2 * HALF - 400); z = (rnd() - 0.5) * (2 * HALF - 400); }
      if (!inMap({ x, z }) || !far(x, z) || slope(x, z) > 0.3 || !dry(x, z) || nearRail(rail, x, z, 45)) continue;
      const f = lie(x, z, r); if (f > fall) continue;
      if (!sites.every((s) => Math.hypot(s.x - x, s.z - z) > (gapOf?.(s) ?? gap)) || !clear(x, z, 60, falls) || !clear(x, z, 70, [...caves, ...shelters]) || !clear(x, z, 40, sinks)) continue;
      const cd = creekD(x, z); if (cd < creek[0] || cd > creek[1]) continue;
      const rd = roadD(x, z); if (rd < road[0] || rd > road[1]) continue;
      const sc = (score ? score(x, z, cd, rd) : 0) - f * 0.5 + rnd() * 0.5;
      if (!best || sc > best.sc) best = { x, z, h: at(x, z), sc };
      if (best && n > tries * 0.6) break;
    }
    return best && { x: best.x, z: best.z, h: best.h };
  };
  // a reach of a creek (not the big river): the best by score
  const reachOf = (rnd, ok, river = null) => {
    let best = null;
    for (const r of river ? [river] : rivers) {
      if (!river && r === trunk) continue;
      for (let i = 16; i < r.length - 16; i += 2) {
        const p = r[i]; if (!inMap(p) || !far(p.x, p.z) || p.tailrace) continue;
        let bad = false; for (let k = i - 12; k <= i + 12; k++) if (r[k].fall || r[k].pool || r[k].ford) { bad = true; break; } if (bad) continue;
        const s = ok(p, i, r); if (s === null || s === undefined) continue;
        const sc = s + rnd() * 0.6; if (!best || sc > best.sc) best = { sc, p, i, r };
      }
    }
    return best;
  };
  const grade = (r, i, m = 8) => { const a = r[i - m], b = r[i + m]; return (a.lvl - b.lvl) / (Math.hypot(a.x - b.x, a.z - b.z) || 1); };
  let rnd;

  // a splash dam: loggers' cribbing across a creek, tripped to send the logs down, and one spring it went itself
  if ((rnd = want(1, 0.3))) {
    const ht = 4.2, bankTo = (p, nx, nz, s) => { for (let d = 1; d < 26; d++) if (at(p.x + nx * s * d, p.z + nz * s * d) > p.lvl + ht - 0.6) return d; return 0; };
    const B = reachOf(rnd, (p, i, r) => {
      if (p.w < 1.4 || p.w > 5) return null; const g = grade(r, i); if (g < 0.004 || g > 0.06) return null;
      const [dx, dz] = flowAt(r, i), a = bankTo(p, -dz, dx, 1), b = bankTo(p, -dz, dx, -1); if (!a || !b || a + b < 11 || a + b > 40) return null;
      if (!clear(p.x, p.z, 110) || !clear(p.x, p.z, 90, dams) || !clear(p.x, p.z, 60, crossings) || !clear(p.x, p.z, 70, roadBridges) || !offRoad(p.x, p.z, 26) || nearRail(rail, p.x, p.z, 60)) return null;
      return -(a + b) * 0.04;
    });
    if (B) {
      const { p, i, r } = B, [dx, dz] = flowAt(r, i), sr = bankTo(p, -dz, dx, 1), sl = bankTo(p, -dz, dx, -1);
      add('splashdam', { x: p.x, z: p.z, h: p.lvl, dam: { dx, dz, w: p.w, lvl: p.lvl, ht, sl, sr } });
      // the silt it held, grown up in meadow
      for (let k = i, al = 0; k > 1 && al < 95; k--) { const a = r[k]; al += Math.hypot(a.x - r[k - 1].x, a.z - r[k - 1].z); if (a.lvl > p.lvl + 3) break; for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) { const q = cellOf(a.x + di * CELL, a.z + dj * CELL), f = 1 - smoothstep(12, 34, Math.hypot(di, dj) * CELL); if (H[q] < p.lvl + ht) open[q] = Math.max(open[q], Math.round(f * 235)); } }
    }
  }
  // coke ovens, by a coal camp: a bank of brick beehives
  const camps = sites.filter((s) => s.kind === 'ghosttown');
  if (camps.length && (rnd = want(2, 0.35))) {
    const P = plot(rnd, { from: camps, a: 95, b: 260, r: 13, fall: 3.4, creek: [14, 400], road: [18, 1e9], gapOf: (s) => (s.kind === 'ghosttown' ? 90 : 70) });
    if (P) add('cokeovens', P);
  }
  // a one-room school, or a church, by itself up a hollow; there is a creek near for the bucket
  if ((rnd = want(3, 0.36))) {
    const P = plot(rnd, { r: 10, fall: 2.6, creek: [16, 90], road: [20, 420], gapOf: (s) => (s.kind === 'ghosttown' || s.kind === 'town' ? 420 : s.kind === 'homestead' ? 190 : 110), tries: 9000 });
    if (P) add('schoolhouse', { ...P, church: rnd() < 0.5 });
  }
  // tobacco barns, a field or two off from a homeplace
  const homes = sites.filter((s) => s.kind === 'homestead');
  if (homes.length && (rnd = want(4, 0.36))) {
    const P = plot(rnd, { from: homes, a: 65, b: 240, r: 8, fall: 2.2, creek: [18, 1e9], road: [16, 1e9], gapOf: (s) => (s.kind === 'homestead' ? 62 : 80) });
    if (P) add('tobaccobarn', P);
  }
  // a works: brick, one long floor under tall windows, put up where a road and a creek gave it a way out
  // and water for the boiler. There is one in perhaps every fourth world, and it has been shut a long time
  if ((rnd = want(8, 0.26))) {
    const P = plot(rnd, { r: 17, fall: 3.6, creek: [26, 170], road: [27, 240], gapOf: (s) => (s.kind === 'ghosttown' || s.kind === 'town' ? 150 : 120), tries: 14000, score: (x, z, cd, rd) => -rd / 200 });
    if (P) add('factory', P);
  }
  // old cars tipped down a creek bank to hold it, where the creek was taking a road or a field
  if ((rnd = want(5, 0.32))) {
    const B = reachOf(rnd, (p, i, r) => {
      if (p.w < 1.6 || p.w > 8 || !clear(p.x, p.z, 75) || !clear(p.x, p.z, 45, dams) || !clear(p.x, p.z, 35, crossings) || !clear(p.x, p.z, 45, roadBridges) || nearRail(rail, p.x, p.z, 40) || grade(r, i) > 0.05) return null;
      const d = roadD(p.x, p.z); if (d < p.w + 16 || d > 150) return null;
      return Math.abs(p.curv) * 2 - d / 80;
    });
    if (B) { const [dx, dz] = flowAt(B.r, B.i), p = B.p; add('carbank', { x: p.x, z: p.z, h: p.lvl, bank: { dx, dz, w: p.w, lvl: p.lvl, side: p.curv > 0 ? -1 : 1, n: 3 + Math.floor(rnd() * 3) } }); }
  }
  // over the big river, well away from the ways that still serve: what is left of another swinging bridge ...
  if (trunk) {
    const others = [...fords, ...(bridge ? [bridge] : [])];
    const span = (p, i, r, room) => { // both banks standing up out of the water close by
      const [dx, dz] = flowAt(r, i), out = {}; for (const s of [-1, 1]) { let d = Math.max(4, p.w * 0.8); for (; d < p.w + room; d += 1) if (at(p.x - dz * s * d, p.z + dx * s * d) > p.lvl + 1.6 && d > p.w + 2) break; if (d >= p.w + room) return null; out[s] = d; } return { dx, dz, l: out[-1], r: out[1] };
    };
    const okAt = (p) => !p.shoal && clear(p.x, p.z, 420, others) && clear(p.x, p.z, 130) && !nearRail(rail, p.x, p.z, p.w + 26) && offRoad(p.x, p.z, p.w + 20);
    if ((rnd = want(6, 0.3))) {
      const B = reachOf(rnd, (p, i, r) => (okAt(p) && span(p, i, r, 22) ? -p.w * 0.1 : null), trunk);
      if (B) add('fallenbridge', { x: B.p.x, z: B.p.z, h: B.p.lvl, over: { ...span(B.p, B.i, trunk, 22), w: B.p.w, lvl: B.p.lvl } });
    }
    // ... and a car on a cable that somebody pulled across by hand to get to the store
    if ((rnd = want(7, 0.3))) {
      const B = reachOf(rnd, (p, i, r) => (okAt(p) && span(p, i, r, 18) ? -p.w * 0.1 : null), trunk);
      if (B) add('cablecar', { x: B.p.x, z: B.p.z, h: B.p.lvl, over: { ...span(B.p, B.i, trunk, 18), w: B.p.w, lvl: B.p.lvl } });
    }
  }
  // the county's bridges that went out in some flood and were not put back
  { const r = mulberry32(seed + 8899); let n = 0; for (const B of roadBridges) { const u = r(); if (n < 2 && B.span > 5.5 && B.w < 5 && u < 0.09) { B.out = true; n++; } } }
}
