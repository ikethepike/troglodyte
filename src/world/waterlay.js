import { W, CELL, GRID, HALF, height, riverRaw, lastRiver, insideBigger, groundAt, lakeAt, overBank, comesIn } from './worldgen.js';
import { smoothstep, clamp } from '../util/noise.js';

// Rivers are ribbons along the generated drainage network; lakes are flat sheets over their basins.
// Ribbons extend over the floodplain: at normal flow the terrain hides the outer parts,
// when the water rises (uFlood) it spills onto the low ground on its own.
const TILE = 256;
// how far over its own level a creek's sheet is drawn, by its channel's half-width (below; and main.js surfaceInfo: ice is stood on where it is drawn)
export const sheetLift = (w) => 0.12 * (1 - smoothstep(1.5, 3, w));

// Worked out in parts, on the chunk workers while the main thread puts up the buildings (chunks.js water): each part is a
// run of cross-sections, from..to of all there are, one stream after another; the last has the lakes too. Put together in
// order they are the same, vertex for vertex, as if it had been done in one.
export const waterSections = () => W.rivers.reduce((n, r) => n + Math.max(0, r.length - 1), 0);
export function layWater(from, to, lakes) {
  const tiles = new Map();
  const tile = (x, z) => {
    const k = Math.floor(x / TILE) + ',' + Math.floor(z / TILE);
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { pos: [], flow: [], flow2: [], bank: [], rise: [], acr: [], stain: [], src: [], mouth: [], idx: [], n: 0 }));
    return t;
  };
  // Each cross-section runs from the centre line out to the stream's reach, with vertices close at
  // the banks. Every vertex carries the highest ground between it and the channel (the bank crest)
  // and the ground under it: when the stage is below the crest the shader tucks the vertex under
  // the ground, so water only shows where it could actually flow (the same rule as waterAt).
  const SIDE = 11, R = SIDE * 2 + 1;
  // the lines a reach's water stops at (a fall's lip, a stream's square start: worldgen initWorld)
  const cuts = new Map();
  for (const sg of W.segs) { const c = [sg.cut, sg.cut0].filter(Boolean); if (c.length) cuts.set(sg.ri * 100000 + sg.i, c); }
  const pastCut = (cl, x, z) => cl && cl.some((c) => (x - c[0]) * c[2] + (z - c[1]) * c[3] > 0.01);
  let first = 0; // (this stream's first section, among all of them)
  W.rivers.forEach((r, ri) => {
    const i0 = Math.max(0, from - first), i1 = Math.min(r.length - 1, to - first); first += Math.max(0, r.length - 1);
    if (i0 >= i1) return;
    const cs = [];
    // a pond's last sections turn to face its dam, so the sheet ends along it (over the pool's own width: a
    // quicker turn would fold them over one another on the inside of the bend)
    const face = new Map();
    for (let j = 1; j < r.length; j++) if (r[j].damDir) for (let i = j, back = 0; i >= 0 && r[i].lvl > r[j].lvl - 0.01 && r[i].lvl < r[j].lvl + 0.01; i--) {
      if (i < j) back += Math.hypot(r[i + 1].x - r[i].x, r[i + 1].z - r[i].z);
      const f = 1 - smoothstep(0, r[j].reach * 1.3, back); if (f <= 0) break;
      face.set(i, [r[j].damDir, f]);
    }
    // a river coming in over the edge of the map is laid in from out past it, square to the edge, and on over its first
    // point as far as its own width: whichever way it turns there no corner is left bare (worldgen comesIn). These come
    // before its own sections, a hair under them where the two overlap
    const run = i0 === 0 ? comesIn(r) : null, EXT = 4, ext = run ? Math.ceil((run.L + r[0].w) / EXT) + 1 : 0;
    if (run) for (let i = -ext; i < 0; i++) face.set(i, [[run.dx, run.dz], 1]);
    for (let i = i0 - ext; i <= i1; i++) {
      const e = (i + ext) * EXT - (run?.L || 0), p = i < 0 ? { ...r[0], x: r[0].x + run.dx * e, z: r[0].z + run.dz * e, along: e, reach: run.reach } : r[i], along = p.along; // (worldgen initWorld)
      // (at a waterfall's lip the section faces the incoming water, so it can't swing out over the drop)
      const a = r[Math.max(0, i - 1)], b = p.fall && i > 0 ? p : r[clamp(i + 1, 0, r.length - 1)];
      let tx = b.x - a.x, tz = b.z - a.z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      // far out the section swings onto the stream's heading over about ±12 m: across a wide ribbon a degree
      // or two of wobble between sections 2 m apart is enough to cross them (two sheets in one place,
      // fighting in the depth buffer). Near the channel it stays square to the water it belongs to.
      const a6 = r[Math.max(0, i - 6)], b6 = p.fall && i > 0 ? p : r[clamp(i + 6, 0, r.length - 1)];
      let ux = b6.x - a6.x, uz = b6.z - a6.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
      const fd = face.get(i);
      if (fd) {
        const [[ex, ez], f] = fd, turn = (x, z) => { const vx = x + (ex - x) * f, vz = z + (ez - z) * f, l = Math.hypot(vx, vz); return l > 0.2 ? [vx / l, vz / l] : [x, z]; };
        [tx, tz] = turn(tx, tz); [ux, uz] = turn(ux, uz);
      }
      const dirAt = (o) => { const f = p.fall ? 0 : smoothstep(0, p.w, o), nx = -tz * (1 - f) - uz * f, nz = tx * (1 - f) + ux * f, l = Math.hypot(nx, nz) || 1; return [nx / l, nz / l]; };
      const ff = p.resp ?? 0.5, steep = p.steep, halfW = p.reach; // (worldgen initWorld: shared with waterAt)
      const nx = -tz, nz = tx;
      // offsets: channel, bank, then out over the floodplain
      // (a wide river's sheet needs a vertex well inside its channel too: one on the bank would tuck the
      // whole outer strip under the ground where a creek's mouth or a bar stands at the edge)
      const offs = [0, p.w * 0.5, p.w * 0.75, p.w * 0.9];
      const verts = new Array(R);
      const cl = i < 0 ? null : cuts.get(ri * 100000 + i) || cuts.get(ri * 100000 + i - 1);
      for (const sd of [-1, 1]) {
        // walking out from the channel: the bank crest so far, and the lowest ground on each span (a
        // vertex the water can't reach is tucked under all of it, so its triangles never bridge a
        // hollow). Ground that belongs to another, lower reach ends the sheet right there.
        // (on the inside of a bend the sheet stops short of the bend's own centre)
        let crest = -1e4, stop = Infinity, prev = 0;
        // the shore: where the drawn ground first comes up through the water. A vertex goes just inside the bank there
        // and stays at the water's level, so the sheet is flat right up to the edge. (Without it the sheet dived from
        // its last wet vertex to one tucked under the bank, went under the bed on the way, and the shore was cut in
        // straight-sided corners.)
        const into = Math.min(0.7, 0.2 + p.w * 0.3); let shore = -1;
        for (let s2 = p.w * 0.75, h0 = NaN; s2 < Math.min(halfW, p.w + 6); s2 += 0.8) {
          const [dx2, dz2] = dirAt(s2), h = groundAt(p.x + dx2 * s2 * sd, p.z + dz2 * s2 * sd);
          if (h > p.lvl) { shore = Math.min(halfW, s2 - (h0 <= p.lvl ? 0.8 * (h - p.lvl) / (h - h0) : 0) + into); break; }
          h0 = h;
        }
        const b0 = shore > p.w * 0.9 ? shore : Math.min(halfW, p.w + 1);
        offs.length = 4; offs[3] = shore > 0 ? Math.min(p.w * 0.9, shore) : p.w * 0.9;
        for (let k = 0; k < SIDE - 3; k++) offs.push(Math.max(offs[offs.length - 1], b0 + (halfW - b0) * Math.pow(k / (SIDE - 4), 1.1)));
        for (let k = 0; k < offs.length; k++) {
          let o = Math.min(offs[k], halfW, stop), low = 1e4;
          for (let s2 = prev; s2 < o || (k === 0 && s2 === 0); s2 += s2 < p.w + 16 ? 2 : 4) {
            const [dx2, dz2] = dirAt(s2), x = p.x + dx2 * s2 * sd, z = p.z + dz2 * s2 * sd, inCh = s2 < p.w * 0.85;
            const hg = inCh ? 0 : height(x, z), q = inCh ? riverRaw(x, z) : lastRiver();
            // stop short of: a lower reach's water (below a fall, the trunk at a confluence); a bigger stream's
            // channel at about this level (it draws that water: one sheet there, not two); a lake at this level, or lying lower
            const lid = Math.abs(x) < HALF && Math.abs(z) < HALF ? lakeAt(x, z) : -1;
            if (q.d < 1e8 && q.lvl < p.lvl - 0.4 || s2 > 0 && pastCut(cl, x, z) || q.d < 0.5 && q.ri !== ri && q.w > p.w * 1.2 && Math.abs(q.lvl - p.lvl) < 0.3 || lid >= 0 && (Math.abs(W.lakes[lid].level - p.lvl) < 0.5 || W.lakes[lid].level < p.lvl && height(x, z) < W.lakes[lid].level)) { stop = o = Math.max(prev, s2 - 2); break; }
            if (inCh) continue;
            crest = Math.max(crest, hg); low = Math.min(low, hg);
          }
          prev = o;
          const [dx3, dz3] = dirAt(o), x = p.x + dx3 * o * sd, z = p.z + dz3 * o * sd, hg = height(x, z);
          verts[SIDE + sd * k] = { x, z, crest: o >= stop ? 1e4 : o === shore ? -1e4 : crest > -9e3 ? overBank(x, z, hg, p, crest) : crest, ground: o === shore ? hg : Math.min(hg, low), mouth: Math.max(-20, insideBigger(x, z, ri, p.w, p.lvl)), f: 0.5 + (o / Math.max(halfW, 0.01)) * 0.5 * sd, acr: o * sd, cw: p.w };
        }
      }
      cs.push({ verts, lvl: i < 0 ? p.lvl - 0.04 : p.lvl, along, ff, steep, speed: 0.5 + Math.min(3, steep * 25), k: [p.kf, p.ks, p.kd], stain: p.amd || 0 });
    }
    for (let i = i0 - ext; i < i1; i++) {
      if (i === -1 || i >= 0 && r[i].fall) continue; // drawn as a falling veil instead (waterfalls.js)
      const a = cs[i - i0 + ext], b = cs[i + 1 - i0 + ext];
      const t = tile((a.verts[SIDE].x + b.verts[SIDE].x) / 2, (a.verts[SIDE].z + b.verts[SIDE].z) / 2);
      // (a section is laid once in a tile, and shared by the water above it and the water below)
      const lay = (c, n) => { if (t.at === ri * 100000 + n) return t.from; t.from = t.n; t.at = ri * 100000 + n; for (const v of c.verts) {
        // (a small creek's water is drawn a little proud: the drawn ground is a lattice 1.67 m apart, and
        // across a channel narrower than that it can sit a few centimetres over the water, breaking it up)
        const lift = sheetLift(v.cw);
        t.pos.push(v.x, c.lvl + lift, v.z);
        // "across" in units of the main channel width so foam hugs the real banks
        t.flow.push(c.along * 0.3, v.f, c.ff);
        t.flow2.push(c.speed, Math.min(1, c.steep * 4));
        t.bank.push(v.crest, v.ground);
        t.rise.push(c.k[0], c.k[1], c.k[2]);
        t.acr.push(v.acr, v.cw); // across the stream in metres, and the channel's half-width
        t.stain.push(c.stain); // (iron from a mine upstream: worldgen coalMines)
        t.src.push(ri, Math.max(0, n)); // (which stream and section drew it: debug.js overlaps)
        t.mouth.push(v.mouth); // (how far out over a bigger stream it has run: the shader lets that one's water take over)
      } t.n += R; return t.from; };
      const qa = lay(a, i), qb = lay(b, i + 1);
      for (let s2 = 0; s2 < R - 1; s2++) {
        const q = qa + s2, p = qb + s2;
        t.idx.push(q, q + 1, p, q + 1, p + 1, p);
      }
    }
  });
  // lakes
  if (lakes) for (const L of W.lakes) {
    const R = L.dam ? W.reservoir : null; // (the company's lake ends inside its dam)
    const cells = new Set();
    for (const c of L.cells) {
      const x = c % GRID, y = (c / GRID) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cells.add((y + dy) * GRID + (x + dx));
    }
    for (const c of cells) {
      const x = c % GRID, y = (c / GRID) | 0;
      const x0 = -HALF + x * CELL, z0 = -HALF + y * CELL;
      const cs = [[x0, z0], [x0 + CELL, z0], [x0, z0 + CELL], [x0 + CELL, z0 + CELL]];
      if (R) { let over = 0; for (const c2 of cs) { const u = (c2[0] - R.x) * R.dx + (c2[1] - R.z) * R.dz - 0.6; if (u > 0) { over++; c2[0] -= R.dx * u; c2[1] -= R.dz * u; } } if (over === 4) continue; }
      const t = tile(x0 + CELL / 2, z0 + CELL / 2);
      // (a cell past the lake's edge, only there to run its sheet in under the bank: where the ground falls away again behind
      // the bank the sheet stops, or it would hang out over the hollow)
      let quads = [cs];
      if (W.lakeId[c] < 0 && !R) {
        const over = (x2, z2) => [[0, 0], [-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].some(([u, v]) => lakeAt(x2 + u, z2 + v) < 0 && height(x2 + u, z2 + v) < L.level - 0.3);
        const n = 4, d = CELL / n, keep = []; let any = false, up = [];
        for (let j = 0; j < n; j++) {
          // (in strips along each row; a strip the same as one in the row above runs on down from it)
          const row = [];
          for (let i = 0; i < n; i++) { if (over(x0 + (i + 0.5) * d, z0 + (j + 0.5) * d)) any = true; else if (row.length && row[row.length - 1].b === i) row[row.length - 1].b++; else row.push({ a: i, b: i + 1, j0: j, j1: j + 1 }); }
          up = row.map((q) => { const o = up.find((p) => p.a === q.a && p.b === q.b); if (o) { o.j1 = j + 1; return o; } keep.push(q); return q; });
        }
        if (any) quads = keep.map((q) => { const xa = x0 + q.a * d, xb = x0 + q.b * d, za = z0 + q.j0 * d, zb = z0 + q.j1 * d; return [[xa, za], [xb, za], [xa, zb], [xb, zb]]; });
      }
      for (const quad of quads) {
      const b = t.n;
      for (const [px, pz] of quad) {
        t.pos.push(px, L.level, pz);
        t.flow.push(px * 0.3, 0.5, 0.7);
        // (along x, 'across' z: still water's ripples need two axes, or they draw as stripes)
        t.flow2.push(0.05, 0); t.bank.push(-1e4, -1e4); t.rise.push(0, 0.8, 0); t.acr.push(pz, 1e3); t.stain.push(0); t.src.push(-1 - W.lakes.indexOf(L), 0); t.mouth.push(-20);
      }
      t.idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      t.n += 4;
      }
    }
  }
  // flooded quarries: still, dark, deep
  if (lakes) for (const Q of W.quarries || []) {
    if (Q.level === null) continue;
    const t = tile(Q.x, Q.z), b = t.n, n = 28, R = Q.r + 4;
    t.pos.push(Q.x, Q.level, Q.z); t.flow.push(Q.x * 0.3, 0.5, 0.7); t.flow2.push(0.05, 0); t.bank.push(-1e4, -1e4); t.rise.push(0, 0.3, 0); t.acr.push(Q.z, 1e3); t.stain.push(0); t.src.push(-1000, 0); t.mouth.push(-20);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283;
      t.pos.push(Q.x + Math.cos(a) * R, Q.level, Q.z + Math.sin(a) * R); t.flow.push((Q.x + Math.cos(a) * R) * 0.3, 0.5, 0.7); t.flow2.push(0.05, 0); t.bank.push(-1e4, -1e4); t.rise.push(0, 0.3, 0); t.acr.push(Q.z + Math.sin(a) * R, 1e3); t.stain.push(0); t.src.push(-1000, 0); t.mouth.push(-20);
    }
    for (let i = 0; i < n; i++) t.idx.push(b, b + 1 + ((i + 1) % n), b + 1 + i);
    t.n += n + 1;
  }
  // (as typed arrays, which can be handed over without copying)
  const out = [];
  for (const [k, t] of tiles) if (t.n) out.push({
    k, n: t.n, pos: Float32Array.from(t.pos), flow: Float32Array.from(t.flow), flow2: Float32Array.from(t.flow2), bank: Float32Array.from(t.bank), rise: Float32Array.from(t.rise), acr: Float32Array.from(t.acr),
    stain: Uint8Array.from(t.stain, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), src: Int16Array.from(t.src), mouth: Float32Array.from(t.mouth), idx: Uint32Array.from(t.idx),
  });
  return out;
}
