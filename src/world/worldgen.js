// World queries shared by the main thread and the chunk workers.
// The generated world (eroded height grid, drainage network, lakes, sites) is installed with initWorld();
// sample() then gives height + site conditions anywhere at full resolution.
import { makeSimplex, clamp, lerp, smoothstep } from '../util/noise.js';
import { GRID, WORLD, CELL, HALF } from './terrainGen.js';
import { makeGeology, ROCK, KINDS, KIND } from './geology.js';
import { prepSlide, slideShape, crackShape } from './slides.js';
export { ROCK, KINDS, KIND };

export { GRID, WORLD, CELL, HALF };
export const CHUNK = 80;
export const SEG = 48;

const nD = makeSimplex(1926), nC = makeSimplex(1927);
export const noiseD = nD, noiseC = nC;

export let W = null;          // the world
export let GEO = null;        // the rock (geology.js)
let segHash = null;           // river segment spatial hash
const SH = 32;                // hash cell (m)
let pads = [], overlookPads = [], fieldPads = [];
let townPad = null;
let quarries = [];
let plunges = [];
let spills = []; // the ground under the mill dams' spillways: { x, z, dx, dz, bottom, sw, foot, span }
let mills = []; // wheel pits and tailraces: { wx, wz, dx, dz, R, bottom, race: [{x,z,lvl}], cx, cz, ext }
let HT = null;
let caveCuts = [];
let trailHash = new Map();
let mines = [], drainHash = new Map();
// landslides that have gone: the world's own old ones (terrainGen) and any that went while you were here
let baked = [], live = [], slideList = [];
const SLO = { in: 0, bare: 0, zone: 0, age: 0, ovS: 0, ovD: 0, notch: 0, damTop: -1e9, damW: 0 };
let roadHash = new Map();
let railHash = null;
let portals = []; // tunnel mouths: { x, z, h, ux, uz (into the hill) }
const railQ = { d: 99, h: 0, tx: 1, tz: 0, beyond: 0 };
function railQuery(x, z) {
  railQ.d = 99;
  const a = railHash && railHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return railQ;
  for (const s of a) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    const d = Math.hypot(x - s.ax - vx * t, z - s.az - vz * t);
    if (d < railQ.d) { railQ.d = d; railQ.h = s.ha + (s.hb - s.ha) * t; const L = Math.sqrt(L2); railQ.tx = vx / L; railQ.tz = vz / L; const tr = ((x - s.ax) * vx + (z - s.az) * vz) / L2; railQ.beyond = s.pb && tr > 1 || s.pa && tr < 0 ? 1 : 0; }
  }
  return railQ;
}
export function railAt(x, z) { return { ...railQuery(x, z) }; }
export function tunnelPortals() { return portals; }
const roadQ = { d: 99, h: 0 };
function roadQuery(x, z) {
  roadQ.d = 99;
  const a = roadHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return roadQ;
  for (const s of a) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    const d = Math.hypot(x - s.ax - vx * t, z - s.az - vz * t);
    if (d < roadQ.d) { roadQ.d = d; roadQ.h = s.ha + (s.hb - s.ha) * t; }
  }
  return roadQ;
}
let lo = 0, hi = 1;
// The lake a point is in (-1: none). The company's lake (W.reservoir) stops at its dam: past the plane of it the
// cells the wall itself stands in are dry ground, eight metres and more below the water behind them.
const pastDam = (x, z) => { const R = W.reservoir; return (x - R.x) * R.dx + (z - R.z) * R.dz > 0; };
export function lakeAt(x, z) { const id = W.lakeId[cellIndex(x, z)]; return id >= 0 && W.reservoir && id === W.reservoir.lid && pastDam(x, z) ? -1 : id; }
// A creek's line runs on into the water it joins, out toward the middle of it. Inside that water it stands at that
// water's level: left at its own, falling at its own grade from the top of the bank, it hung in the air over a lake or a
// river. What is left between the bank and there is a last steep run down to it, in a notch of its own.
// A pond lying in a river's own bed, and standing higher or lower than the river, is no pond: the water is the river's,
// which fills the low ground there from its own channel at its own level. (A creek runs through a pond at the pond's level,
// and that is a pond. It keeps its place in the list, with nothing in it: the others go by their numbers.)
function drownPonds() {
  const R = 6; // (the narrowest river that does it, by its half-width)
  for (const r of W.rivers) for (const p of r) {
    if (p.w < R || p.pool || p.fall) continue;
    for (let dz = -p.w; dz <= p.w; dz += CELL / 2) for (let dx = -p.w; dx <= p.w; dx += CELL / 2) {
      const x = p.x + dx, z = p.z + dz; if (dx * dx + dz * dz > p.w * p.w || Math.abs(x) >= HALF || Math.abs(z) >= HALF) continue;
      const L = W.lakes[W.lakeId[cellIndex(x, z)]]; if (!L || L.dam || L.id === W.reservoir?.lid || Math.abs(L.level - p.lvl) < 0.15) continue;
      for (const c of L.cells) W.lakeId[c] = -1; L.cells = L.cells.slice(0, 0);
    }
  }
}
function meetWaters() {
  const C = 32, big = new Map(), key = (x, z) => Math.floor(x / C) * 4099 + Math.floor(z / C);
  W.rivers.forEach((r, ri) => { for (const p of r) if (p.w > 0.8 && !p.fall) { const k = key(p.x, p.z), a = big.get(k); if (a) a.push(ri, p); else big.set(k, [ri, p]); } });
  const over = (p, ri) => { // the level of the water a point is inside of, if that is another's and lower
    const lid = lakeAt(p.x, p.z); if (lid >= 0 && W.lakes[lid].level < p.lvl - 0.3) return W.lakes[lid].level;
    let bd = 0, L = Infinity;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const a = big.get(key(p.x + dx * C, p.z + dz * C)); if (a) for (let i = 0; i < a.length; i += 2) { const q = a[i + 1]; if (a[i] === ri || q.w < p.w * 1.2 || q.lvl > p.lvl - 0.3) continue; const d = Math.hypot(q.x - p.x, q.z - p.z) - q.w * 0.95; if (d < bd) { bd = d; L = q.lvl; } } }
    return L;
  };
  W.rivers.forEach((r, ri) => {
    let i = Math.max(1, r.length - 20), cur = Infinity;
    for (let j = i; j < r.length; j++) if (r[j].fall || r[j].dam || r[j].ford) i = j + 2; // (never what a fall, a dam or a ford was built to)
    for (; i < r.length; i++) { const p = r[i]; cur = Math.min(cur, over(p, ri) + 0.02); if (p.lvl > cur) p.lvl = cur; }
  });
}

export function initWorld(data) {
  W = data; forgetGround();
  GEO = makeGeology(W.seed); // functions: kept out of W, which is copied to the workers
  { // the lie of the country, hills and hollows smoothed away: what the great contacts in the rock are measured against
    const B = 24, n = Math.ceil(GRID / B), A = new Float32Array(n * n), H = W.H0 || W.H;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let b = j * B; b < Math.min(GRID, j * B + B); b += 2) for (let a = i * B; a < Math.min(GRID, i * B + B); a += 2) { s += H[b * GRID + a]; c++; } A[j * n + i] = s / c; }
    const S = B * CELL; GEO.ref = (x, z) => { const u = clamp((x + HALF) / S - 0.5, 0, n - 1.001), v = clamp((z + HALF) / S - 0.5, 0, n - 1.001), i = u | 0, j = v | 0, a = smoothstep(0, 1, u - i), b = smoothstep(0, 1, v - j), k = j * n + i; return lerp(lerp(A[k], A[k + 1], a), lerp(A[k + n], A[k + n + 1], a), b); };
  }
  drownPonds();
  meetWaters();
  // the strata as the height grid weathered them, cell by cell (terrainGen weatherStrata): sample()
  // takes this coarse version out and puts the same weathering back at its own point, so a sandstone
  // ledge is a step in the ground a few metres wide, not a ramp the width of a grid cell
  HT = null;
  if (W.H0) {
    const N = GRID, A = W.H0; HT = Float32Array.from(A);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i, sl = Math.hypot(A[k + 1] - A[k - 1], A[k + N] - A[k - N]) / (2 * CELL);
      HT[k] = GEO.terrace(A[k], -HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL, sl);
    }
  }
  segHash = new Map();
  const add = (cx, cz, s) => { const k = cx * 100003 + cz; let a = segHash.get(k); if (!a) segHash.set(k, (a = [])); a.push(s); };
  W.segs = [];
  // how far each point's water may spread (the drawn ribbon and waterAt() both read this)
  for (const [ri, r] of W.rivers.entries()) {
    let along = 0;
    for (let i = 0; i < r.length; i++) {
      const p = r[i]; p.ri = ri; p.ix = i; // (which it is, for what asks after a point by itself: riseOf)
      if (i > 0) along += Math.hypot(p.x - r[i - 1].x, p.z - r[i - 1].z);
      const steep = i > 0 ? Math.max(0, (r[i - 1].lvl - p.lvl) / Math.max(0.5, Math.hypot(p.x - r[i - 1].x, p.z - r[i - 1].z))) : 0;
      p.steep = steep; p.along = along; // (along: as water.js measures it, for what is laid along a stream)
      // creeks begin as a seep: the first metres fade in from nothing
      p.reach = ribbonReach(p.w, p.resp ?? 0.5, steep, p.curv, p.pool) * (r[0].spring || r[0].outlet || r[0].w > 2 ? 1 : Math.min(1, 0.15 + along / 14)); // (not a river coming in across the edge, or out of a lake)
    }
  }
  // plunge pools: below each fall the soft rock under the caprock is scoured into a bowl where the
  // water lands (waterfalls.js draws the veil into it). Deeper under a higher fall.
  plunges = (W.falls || []).filter((f) => !f.dam).map((f) => {
    let dx = f.x2 - f.x, dz = f.z2 - f.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const drop = f.top - f.bottom, land = Math.min(1.6, 0.25 + f.w * 0.35) + drop * 0.04 + 0.2; // (where the veil lands)
    const R = Math.max(3.2, f.w * 1.4 + 1.6 + drop * 0.12);
    return { lx: f.x, lz: f.z, w: f.w, land, dx, dz, x: f.x + dx * (land + R * 0.35), z: f.z + dz * (land + R * 0.35), R, Ra: R + 2.5 + drop * 0.45, D: Math.min(2.6, 0.9 + drop * 0.17), lvl: f.bottom, drop };
  });
  W.plunges = plunges;
  spills = (W.falls || []).filter((f) => f.dam === 'mill').map((f) => { const S = spillway(f), l = Math.hypot(f.x2 - f.x, f.z2 - f.z) || 1; return { x: f.x, z: f.z, dx: (f.x2 - f.x) / l, dz: (f.z2 - f.z) / l, bottom: f.bottom, sw: S.sw, foot: S.foot, span: ((W.dams || []).find((d) => d.x === f.x && d.z === f.z)?.pw || 20) + 6 }; });
  mills = (W.dams || []).filter((d) => d.wheel && d.race).map((d) => {
    const R = Math.max(0.9, Math.min(2.3, (d.top - d.bottom - 0.6) / 2)), xs = [d.wheel.x, ...d.race.map((p) => p.x)], zs = [d.wheel.z, ...d.race.map((p) => p.z)];
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    return { wx: d.wheel.x, wz: d.wheel.z, dx: d.dx, dz: d.dz, R, bottom: d.bottom, race: d.race, cx, cz, ext: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 10 };
  });
  // gorges: a waterfall retreats upstream through the caprock and leaves a slot below it, sheer-walled
  // as far down as its drop has cut (fading out where the creek rejoins its valley); and where the
  // big river had to be cut down through ground not yet worn to it (the water gap: terrainGen graded),
  // it runs between walls too. A weight per stream point (0..1), read by sample().
  for (const r of W.rivers) for (const q of r) q.gorge = 0;
  for (const P of plunges) {
    let best = null, bi = -1, bd = 1e9;
    for (const r of W.rivers) for (let i = 0; i < r.length; i++) if (r[i].fall) { const d = Math.hypot(r[i].x - P.lx, r[i].z - P.lz); if (d < bd) { bd = d; best = r; bi = i; } }
    if (!best) continue;
    const L = 25 * P.drop + 60;
    for (let i = bi + 1, al = 0; i < best.length && al < L; i++) { al += Math.hypot(best[i].x - best[i - 1].x, best[i].z - best[i - 1].z); best[i].gorge = Math.max(best[i].gorge, 1 - smoothstep(L * 0.5, L, al)); }
  }
  if (W.graded?.length) {
    const trunk = W.rivers.reduce((b, r) => (r.length > (b?.length || 0) ? r : b), null);
    for (const [gx, gz, dl] of W.graded) { let bq = null, bd = 1e9; for (const q of trunk) { const d = Math.abs(q.x - gx) + Math.abs(q.z - gz); if (d < bd) { bd = d; bq = q; } } if (bq) bq.gorge = Math.max(bq.gorge, smoothstep(2, 9, dl)); }
    // (smoothed along the river, so the walls rise and fall gradually)
    for (let pass = 0; pass < 6; pass++) for (let i = 1; i < trunk.length - 1; i++) trunk[i].gorge = Math.max(trunk[i].gorge, (trunk[i - 1].gorge + trunk[i + 1].gorge) * 0.45);
  }
  // the pool's water fills its bowl: the reaches just below the fall spread as far as its rim
  for (const P of plunges) for (const r of W.rivers) for (const q of r) {
    const d = Math.hypot(q.x - P.x, q.z - P.z);
    if (d < P.R + 2 && Math.abs(q.lvl - P.lvl) < 0.05) q.reach = Math.max(q.reach, d + P.R + 1);
  }
  W.rivers.forEach((r, ri) => {
    let along = 0;
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i], b = r[i + 1];
      const segAlong = along; along += Math.hypot(b.x - a.x, b.z - a.z);
      // over a fall (or a dam's spillway) only the falling water is there: as wide as the stream below;
      // and the water above it ends at the lip's line, so a millpond can't round past its dam
      const fw = a.fall ? Math.min(a.w, b.w) : 0;
      const s = { sha: a.shoalB || 0, shb: b.shoalB || 0, ga: a.gorge || 0, gb: b.gorge || 0, fall: a.fall ? 1 : 0, ax: a.x, az: a.z, bx: b.x, bz: b.z, la: a.lvl, lb: b.lvl, wa: fw || a.w, wb: fw || b.w, da: a.depth, db: b.depth, ri, i,
        resp: a.resp ?? 0.5, ord: a.ord || 1, ca: a.curv || 0, cb: b.curv || 0, pool: a.pool || b.pool ? 1 : 0, ra: a.reach, rb: b.reach, along: segAlong, sa: a.steep, sb: b.steep };
      const m = Math.max(Math.max(a.w, b.w) + 44, Math.max(a.reach, b.reach) + 4); // covers the shaping (d < 40) and the widest flood ribbon
      for (let cx = Math.floor((Math.min(a.x, b.x) - m) / SH); cx <= Math.floor((Math.max(a.x, b.x) + m) / SH); cx++)
        for (let cz = Math.floor((Math.min(a.z, b.z) - m) / SH); cz <= Math.floor((Math.max(a.z, b.z) + m) / SH); cz++) add(cx, cz, s);
      W.segs.push(s);
    }
  });
  layRuns();
  // a stream that comes in across the map edge (or out of a lake) starts square at its first point:
  // its first segment doesn't round back behind it (there's no water drawn there)
  // (one that comes in across the edge comes in across it: its bed and its water run on out past it, straight
  // over the edge, whichever way its first steps happen to lie: it may go along the edge a good while)
  for (const r of W.rivers) {
    const run = comesIn(r); if (!run) continue; const a = r[0], o = W.segs.find((q) => q.ri === a.ri && q.i === 0), s = { ...o, ax: a.x - run.dx * run.L, az: a.z - run.dz * run.L, bx: a.x, bz: a.z, la: a.lvl, lb: a.lvl, wa: a.w, wb: a.w, da: a.depth, db: a.depth, sha: a.shoalB || 0, shb: a.shoalB || 0, ga: a.gorge || 0, gb: a.gorge || 0, ca: 0, cb: 0, fall: 0, ra: run.reach, rb: run.reach, along: 0, sa: 0, sb: 0, comes: 1 };
    const m = Math.max(a.w + 44, run.reach + 4);
    for (let cx = Math.floor((Math.min(s.ax, s.bx) - m) / SH); cx <= Math.floor((Math.max(s.ax, s.bx) + m) / SH); cx++) for (let cz = Math.floor((Math.min(s.az, s.bz) - m) / SH); cz <= Math.floor((Math.max(s.az, s.bz) + m) / SH); cz++) add(cx, cz, s);
    W.segs.push(s);
  }
  for (const sg of W.segs) if (sg.i === 0 && W.rivers[sg.ri][0].w > 2 && !comesIn(W.rivers[sg.ri])) {
    const L = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az) || 1;
    sg.cut0 = [sg.ax, sg.az, -(sg.bx - sg.ax) / L, -(sg.bz - sg.az) / L];
  }
  // the lip of each fall (and dam): the reach above it, as far back as its width, stops at the lip's line.
  // A fall's line is square to the water coming in; a dam's is the dam's own, which is built square to the
  // creek going out: where the creek bends at the lip the pond still ends all along the dam, not askew of it
  {
    const segOf = new Map(); for (const sg of W.segs) if (!sg.comes) segOf.set(sg.ri * 100000 + sg.i, sg);
    W.rivers.forEach((r, ri) => {
      for (let j = 1; j < r.length; j++) {
        if (!r[j].fall) continue;
        const q = r[j], pr = r[j - 1], L = Math.hypot(q.x - pr.x, q.z - pr.z) || 1, D = (W.dams || []).find((d) => d.x === q.x && d.z === q.z);
        const cut = D ? [q.x, q.z, D.dx, D.dz] : [q.x, q.z, (q.x - pr.x) / L, (q.z - pr.z) / L];
        if (D) q.damDir = [D.dx, D.dz]; // (water.js faces the pond's last sections to it)
        for (let i = j - 1, back = 0; i >= 0 && back < q.w * 1.3 + 3 + Math.max(...[r[i].w, 0]); i--) {
          const sg = segOf.get(ri * 100000 + i); if (sg && !sg.cut) sg.cut = cut;
          if (i > 0) back += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
        }
      }
    });
  }
  // How each reach answers a flood: stage rise = fast·kf + slow·ks − drought·kd. Headwaters answer
  // the flash, big rivers the slow wave. Near its mouth a stream's water stands at the stage of what
  // it runs into (backwater): a lake's, or the bigger river's. Shared by the drawn water and waterAt().
  for (const r of W.rivers) for (const p of r) { const re = p.resp ?? 0.5; p.kf = (1 - re) * 1.8; p.ks = re * 3; p.kd = (1 - re) * 0.14; p.hf = p.hs = 0; }
  // Water can't stand higher than the ground at the edge of its reach: past that it would
  // spread, and both the drawn sheet and waterAt() stop at the reach, so a higher stage would be a
  // ribbon or shelf of water standing in the air. In a narrow hollow the extra flow goes into speed,
  // not stage. Capped at the highest stage play reaches (fast 1.4, slow 1.2: environment.js).
  // The capped stage is held to the lowest along about a reach's width of river either side: a flood
  // stage runs smooth down a valley, and waterAt() takes the highest stage of any reach that covers a
  // spot, so one loose cap would lift the water there above the drawn sheet.
  for (const r of W.rivers) {
    const cap = new Float32Array(r.length), al = new Float32Array(r.length);
    for (let i = 0; i < r.length; i++) {
      const p = r[i], a = r[Math.max(0, i - 1)], b = r[Math.min(r.length - 1, i + 1)], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / tl, nz = (b.x - a.x) / tl;
      if (i > 0) al[i] = al[i - 1] + Math.hypot(p.x - r[i - 1].x, p.z - r[i - 1].z);
      const edge = Math.min(height(p.x + nx * p.reach, p.z + nz * p.reach), height(p.x - nx * p.reach, p.z - nz * p.reach));
      // (a big river's flood still spreads over its bottomland: at least half a metre, a lip that far out)
      cap[i] = Math.min(p.kf * 1.4 + p.ks * 1.2, Math.max(p.w >= 6 ? 0.5 : 0.15, edge - p.lvl - 0.05));
    }
    let j0 = 0, j1 = 0;
    const held = new Float32Array(r.length);
    for (let i = 0; i < r.length; i++) {
      const win = Math.max(8, r[i].reach);
      while (al[i] - al[j0] > win) j0++;
      j1 = Math.max(j1, i); while (j1 < r.length - 1 && al[j1 + 1] - al[i] <= win) j1++;
      let m = 1e9; for (let j = j0; j <= j1; j++) m = Math.min(m, cap[j]);
      held[i] = m;
    }
    // (and it can't jump where the lowest leaves the window, a valley opening out below a narrows: the stage
    // changes by no more than a millimetre and a half in a metre of river)
    for (let i = 1; i < r.length; i++) held[i] = Math.min(held[i], held[i - 1] + 0.0014 * (al[i] - al[i - 1]));
    for (let i = r.length - 2; i >= 0; i--) held[i] = Math.min(held[i], held[i + 1] + 0.0014 * (al[i + 1] - al[i]));
    for (let i = 0; i < r.length; i++) {
      const p = r[i], R = p.kf * 1.4 + p.ks * 1.2, m = held[i];
      if (R > m) {
        // (what is held back is not lost: near you it goes out over the land, hf and hs of it to the flash and the swell: game/freshet.js.
        // Less of it on a rill, and where a steep bed takes it off in speed)
        const s = m / R, o = (1 - s) * (0.45 + 0.5 * smoothstep(0.6, 7, p.w)) * (1 - 0.5 * smoothstep(0.05, 0.2, p.steep || 0)) * (p.pool ? 0 : 1);
        p.hf = p.kf * o; p.hs = p.ks * o; p.kf *= s; p.ks *= s;
      }
    }
  }
  W.mouths = []; // (where each stream runs into another, and how far up the backwater reaches: game/runoff.js)
  W.rivers.forEach((r, ri) => {
    const e = r[r.length - 1];
    let rk = null, rl = 0, to = null;
    const lid = lakeAt(e.x, e.z);
    if (lid >= 0) { rk = [0, 0.8, 0, 0, 0]; rl = W.lakes[lid].level; }
    else {
      let best = 1e9;
      for (const sg of segHash.get(Math.floor(e.x / SH) * 100003 + Math.floor(e.z / SH)) || []) {
        if (sg.ri === ri) continue;
        const vx = sg.bx - sg.ax, vz = sg.bz - sg.az, L2 = vx * vx + vz * vz || 1, t = clamp(((e.x - sg.ax) * vx + (e.z - sg.az) * vz) / L2, 0, 1);
        const d = Math.hypot(e.x - sg.ax - vx * t, e.z - sg.az - vz * t) - lerp(sg.wa, sg.wb, t);
        if (d < Math.max(4, best)) { if (d >= best) continue; best = d; const q = W.rivers[sg.ri][sg.i]; rk = [q.kf, q.ks, q.kd, q.hf, q.hs]; rl = lerp(sg.la, sg.lb, t); to = [sg.ri, sg.i]; }
      }
    }
    if (!rk) return;
    const back = [];
    for (let i = r.length - 1; i >= 0; i--) {
      const p = r[i], bw = 1 - smoothstep(0.2, 1.5, p.lvl - rl);
      if (bw <= 0) break;
      p.kf = lerp(p.kf, rk[0], bw); p.ks = lerp(p.ks, rk[1], bw); p.kd = lerp(p.kd, rk[2], bw); p.hf = lerp(p.hf, rk[3], bw); p.hs = lerp(p.hs, rk[4], bw);
      back.push([i, bw]);
    }
    if (to && back.length) W.mouths.push({ ri, to, bw: back });
  });
  for (const sg of W.segs) { const a = W.rivers[sg.ri][sg.i], b = W.rivers[sg.ri][sg.i + 1]; sg.kfa = a.kf; sg.kfb = b.kf; sg.ksa = a.ks; sg.ksb = b.ks; sg.kda = a.kd; sg.kdb = b.kd; }
  lo = 1e9; hi = -1e9;
  for (let k = 0; k < W.H.length; k++) { lo = Math.min(lo, W.H[k]); hi = Math.max(hi, W.H[k]); }
  W.lo = lo; W.hi = hi;
  const PAD_R = { town: 34, ghosttown: 48, lookout: 9, camp: 7, start: 6, shack: 7, spring: 3, overlook: 12, quarry: 24, falls: 10, cave: 6, shelter: 6, ford: 0, bridge: 6, mill: 7, beaver: 0, reservoir: 0, splashdam: 0, cokeovens: 13, schoolhouse: 10, tobaccobarn: 7, factory: 21, carbank: 0, fallenbridge: 0, cablecar: 0 };
  const NOFLAT = new Set(['quarry', 'overlook', 'falls', 'cave', 'shelter', 'ford', 'spring', 'bridge', 'beaver', 'reservoir', 'splashdam', 'carbank', 'fallenbridge', 'cablecar']);
  pads = W.sites.map((s) => ({ x: s.x, z: s.z, r: PAD_R[s.kind] ?? 13, h: s.h, kind: s.kind, flat: !NOFLAT.has(s.kind) }));
  // cave mouths: a notch cut back into the cliff so the passage can open from it
  caveCuts = (W.caves || []).map((c) => ({ ...c }));
  // rock shelters: the soft bed weathered back under the sandstone cap — a wide shallow recess
  for (const c of W.shelters || []) caveCuts.push({ ...c, shelter: true });
  W.pads = pads; fieldPads = pads.filter((P) => ['homestead', 'town', 'ghosttown', 'shack', 'schoolhouse', 'tobaccobarn', 'factory'].includes(P.kind));
  overlookPads = pads.filter((p) => p.kind === 'overlook');
  townPad = pads.find((P) => P.kind === 'town') || null;
  baked = (W.slides || []).map((S) => prepSlide({ ...S })); live = []; slideList = baked;
  // old roads: segment hash carrying the road-bed height
  roadHash = new Map();
  for (const t of W.roads || []) for (let i = 0; i < t.length - 1; i++) {
    const a = t[i], b = t[i + 1], sg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, ha: a.h, hb: b.h };
    for (let cx = Math.floor((Math.min(a.x, b.x) - 8) / SH); cx <= Math.floor((Math.max(a.x, b.x) + 8) / SH); cx++)
      for (let cz = Math.floor((Math.min(a.z, b.z) - 8) / SH); cz <= Math.floor((Math.max(a.z, b.z) + 8) / SH); cz++) {
        const k = cx * 100003 + cz; let arr = roadHash.get(k); if (!arr) roadHash.set(k, (arr = [])); arr.push(sg);
      }
  }
  // the railroad: segment hash carrying the bed height
  railHash = null; portals = [];
  if (W.rail && W.rail.length > 1) {
    railHash = new Map();
    // (a tunnel's stretch shapes nothing: the hill stands over it as it was; the open segment at a portal
    // stops its cutting at the portal's plane, which is the face the portal is built into)
    portals = [];
    for (let i = 0; i < W.rail.length - 1; i++) {
      const a = W.rail[i], b = W.rail[i + 1];
      if (a.tun && b.tun) continue;
      const sg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, ha: a.h, hb: b.h, pa: a.tun ? 1 : 0, pb: b.tun ? 1 : 0 };
      if (sg.pb || sg.pa) { const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, p = sg.pb ? b : a, s1 = sg.pb ? 1 : -1; portals.push({ x: p.x, z: p.z, h: p.h, ux: (b.x - a.x) / L * s1, uz: (b.z - a.z) / L * s1 }); }
      for (let cx = Math.floor((Math.min(a.x, b.x) - 42) / SH); cx <= Math.floor((Math.max(a.x, b.x) + 42) / SH); cx++)
        for (let cz = Math.floor((Math.min(a.z, b.z) - 42) / SH); cz <= Math.floor((Math.max(a.z, b.z) + 42) / SH); cz++) {
          const k = cx * 100003 + cz; let arr = railHash.get(k); if (!arr) railHash.set(k, (arr = [])); arr.push(sg);
        }
    }
  }
  // game trails: segment hash for a fast distance query
  trailHash = new Map();
  for (const t of W.trails || []) for (let i = 0; i < t.length - 1; i++) {
    const a = t[i], b = t[i + 1], sg = { ax: a.x, az: a.z, bx: b.x, bz: b.z };
    for (let cx = Math.floor((Math.min(a.x, b.x) - 4) / SH); cx <= Math.floor((Math.max(a.x, b.x) + 4) / SH); cx++)
      for (let cz = Math.floor((Math.min(a.z, b.z) - 4) / SH); cz <= Math.floor((Math.max(a.z, b.z) + 4) / SH); cz++) {
        const k = cx * 100003 + cz; let arr = trailHash.get(k); if (!arr) trailHash.set(k, (arr = [])); arr.push(sg);
      }
  }
  // quarries: a pit cut back into the hillside; rain fills it to just under its lowest rim
  quarries = W.sites.filter((s) => s.kind === 'quarry').map((s) => {
    const r = 19;
    let rim = 1e9;
    for (let a = 0; a < 24; a++) rim = Math.min(rim, bil(W.H, s.x + Math.cos(a / 24 * 6.283) * (r + 5), s.z + Math.sin(a / 24 * 6.283) * (r + 5)));
    // dug below grade all round: a tall face on the uphill side, a lip on the downhill side
    const floor = Math.min(s.h - 8, rim - 6);
    const level = Math.min(floor + 4.5, rim - 1.5);
    return { x: s.x, z: s.z, r, floor, level: level > floor + 0.8 ? level : null, site: s };
  });
  W.quarries = quarries;
  if (!W.flood) W.flood = { fast: 0, slow: 0 };
  coalMines(); GEO.keep = [...(W.caves || []), ...mines];
}

// ------------------------------------------------------------------ the coal
// Drift mines near each coal camp, driven straight into the hill where the seam outcrops (a dark band at
// the foot of the sandstone): a bench cut back to a highwall at the portal, the slate and bony coal picked
// out of the run dumped off the end of it as a flat-topped gob pile at the angle of repose. Their water
// still drains out: acid and iron, it runs off the bench and down the gob to the nearest creek and stains
// it orange (the iron settling on the bed as "yellow boy") until enough clean water has joined it.
// Computed the same on every thread; sample() shapes the ground, the chunks colour it.
function coalMines() {
  mines = []; drainHash = new Map(); W.mines = mines;
  if (!GEO.coal) return;
  const H = (x, z) => sample(x, z, null), hashf = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  const camps = W.sites.filter((q) => q.kind === 'ghosttown');
  // (each camp's mines where one can be driven, near it or, failing that, farther up the hollow; a hole that comes to nothing only
  // if there would be no mine in the country at all)
  const dig = (C, far, sure) => {
    const cand = [];
    for (let r = far ? 427 : 70; r <= (far ? 700 : 420); r += 7) {
      const n = Math.floor((r * 6.283) / 7);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.283 + r * 0.13, x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
        if (Math.abs(x) > HALF - 160 || Math.abs(z) > HALF - 160) continue;
        const h = H(x, z), dc = GEO.coal(x, z, h);
        if (dc > 2.5) continue;
        const gx = (H(x + 2, z) - H(x - 2, z)) / 4, gz = (H(x, z + 2) - H(x, z - 2)) / 4, sl = Math.hypot(gx, gz);
        if (sl < 0.3 || sl > 1.3) continue;
        const ux = -gx / sl, uz = -gz / sl;
        // a hill to drive into, room below to dump the spoil, no creek or road or homeplace in the way
        if (H(x - ux * 9, z - uz * 9) - h < 4 || h - H(x + ux * 22, z + uz * 22) < 3) continue;
        if (riverQuery(x, z).d < 22 || riverQuery(x + ux * 20, z + uz * 20).d < 6 || clearing(x, z) || clearing(x + ux * 15, z + uz * 15)) continue;
        if ((W.roads || []).some((t) => t.some((p) => Math.abs(p.x - x) < 18 && Math.abs(p.z - z) < 18))) continue;
        if (W.rail && W.rail.some((p) => Math.abs(p.x - x) < 20 && Math.abs(p.z - z) < 20)) continue;
        // (nor where its cut or its spoil, tipped off the end of the bench and down the hill, would bury a road or the track)
        { const L = 14 + hashf(z, x) * 8, buries = (p) => { const dx = p.x - x, dz = p.z - z; if (Math.abs(dx) > 60 || Math.abs(dz) > 60) return false; const u = dx * ux + dz * uz, av = Math.abs(dz * ux - dx * uz); if (u < -16 || u > L + 32 || av > 28) return false; return (u < 7 && av < 14) || h + 0.8 - (Math.max(0, av - (u < 6 ? 3.4 : 3.4 + (u - 6) * 0.32)) + Math.max(0, u - 6 - L) + Math.max(0, -u)) * 0.72 > p.h - 1; };
          if ((W.roads || []).some((t) => t.some(buries)) || (W.rail && W.rail.some(buries))) continue; }
        // (not on an old slide, nor where one is waiting to go)
        if ([...baked, ...(W.slideSites || [])].some((S) => Math.hypot(S.x + S.ux * (S.Ls + S.Ld) * 0.5 - x, S.z + S.uz * (S.Ls + S.Ld) * 0.5 - z) < (S.Ls + S.Ld) * 0.5 + 45)) continue;
        // (nor where the seam falls away into the hill: a drift there drowns at its first turn. They went in where it lay level or rose)
        const down = GEO.fold(x - ux * 14, z - uz * 14) - GEO.fold(x, z);
        cand.push({ x, z, y: h, ux, uz, dc, bad: down > 0.5 ? 6 + down : H(x - ux * 13, z - uz * 13) - h + down < 4.4 ? 6 : 0, score: dc * 0.6 + r / 500 + hashf(x, z) * 0.3 });
      }
    }
    // (the seam where it shows; failing that, the nearest good hillside: the seam may lie under cover there)
    cand.sort((a, b) => (a.score + a.bad + (a.dc > 0.8 ? 3 : 0)) - (b.score + b.bad + (b.dc > 0.8 ? 3 : 0)));
    const bench = (c) => { const sf = GEO.seamAt(c.x, c.z, c.y); return c.y > sf + 0.5 || c.y < sf - 0.3 ? sf + 0.3 : c.y; };
    // Is there a mine to be had in there? From the end of the way in, some heading along the seam with rock enough over it for two
    // crosscuts' length (the same rules it is laid out by: underground.js layMine)
    const drives = (c) => {
      const y = bench(c), s0 = GEO.seamAt(c.x, c.z, y + 0.5) - 0.25 + GEO.fold(c.x, c.z), ix = c.x - c.ux * 13, iz = c.z - c.uz * 13, clear = (x, z, d) => {
        let f = s0 - GEO.fold(x, z); if (f < y - 1.4) { if (d > 11) return false; f = y - 1.4; } // (drowned; but the way in is held up off the dip)
        for (const [a, b] of [[0, 0], [2.6, 0], [-2.6, 0], [0, 2.6], [0, -2.6]]) if (H(x + a, z + b) < f + 3.5) return false;
        return true;
      };
      if (!clear(ix, iz, 0)) return false;
      for (let k = 0; k <= 18; k++) { const a = (k & 1 ? -1 : 1) * ((k + 1) >> 1) * 0.15, ca = Math.cos(a), sa = Math.sin(a), dx = -c.ux * ca + c.uz * sa, dz = -c.uz * ca - c.ux * sa; let d = 3; while (d <= 27 && clear(ix + dx * d, iz + dz * d, d)) d += 3; if (d > 27) return true; }
      return false;
    };
    let n = 0;
    for (const c of cand) {
      if (n >= 2 || (n && c.bad)) break; // (a poor place for one only where the camp has no better)
      if (mines.some((m) => Math.hypot(m.x - c.x, m.z - c.z) < 90)) continue;
      if (sure && !drives(c)) continue;
      // (the bench is cut to the seam, not to wherever the hillside happened to be)
      c.y = bench(c);
      mines.push({ x: c.x, z: c.z, y: c.y, ux: c.ux, uz: c.uz, camp: C.id, id: 'mine' + mines.length, L: 14 + hashf(c.z, c.x) * 8 });
      n++;
    }
    return cand.length ? n : -1; // (-1: no hillside for one near that camp, and it never had one)
  };
  for (const C of camps) { if (dig(C, false, true) === 0) dig(C, true, true); }
  for (const C of camps) if (mines.length) break; else dig(C, false, false);
  // the drainage: from the portal along the bench, then down the fall of the ground to a creek
  for (const M of mines) {
    // (in a ditch along one side of the bench, then off its end)
    let x = M.x + M.ux * 1.2 - M.uz * 2.4, z = M.z + M.uz * 1.2 + M.ux * 2.4, dx = M.ux, dz = M.uz;
    const path = [{ x, z }];
    for (let k = 1; k <= Math.ceil((M.L + 6) / 2); k++) { x += M.ux * 2; z += M.uz * 2; path.push({ x, z }); }
    for (let k = 0; k < 400; k++) {
      const h0 = H(x, z);
      let best = null, bh = 1e9;
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * 6.283, ex = Math.cos(ang), ez = Math.sin(ang);
        if (ex * dx + ez * dz < -0.2) continue; // (no turning back on itself)
        const hh = H(x + ex * 2, z + ez * 2) - (ex * dx + ez * dz) * 0.02;
        if (hh < bh) { bh = hh; best = [ex, ez]; }
      }
      if (!best) break;
      // (in a hollow: the water fills it and spills out over the lowest side; from there it follows the
      // fall of the ground as the drainage grid has it, the way the creeks themselves were laid out)
      const back = path[Math.max(0, path.length - 15)];
      if (bh > h0 + 0.3 || (path.length > 15 + (M.L + 6) / 2 && Math.hypot(x - back.x, z - back.z) < 6)) { // (stuck, or wandering a flat)
        let i = clamp(Math.floor((x + HALF) / CELL), 1, GRID - 2), j = clamp(Math.floor((z + HALF) / CELL), 1, GRID - 2);
        const seen = new Set();
        for (let s2 = 0; s2 < 300; s2++) {
          seen.add(j * GRID + i);
          let bi2 = -1, bj2 = -1, bv = 1e9;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const k2 = (j + dj) * GRID + i + di; if (seen.has(k2)) continue; const v = W.H[k2]; if (v < bv) { bv = v; bi2 = i + di; bj2 = j + dj; } }
          if (bi2 < 1 || bj2 < 1 || bi2 > GRID - 2 || bj2 > GRID - 2) break;
          i = bi2; j = bj2; x = -HALF + (i + 0.5) * CELL; z = -HALF + (j + 0.5) * CELL;
          path.push({ x, z });
          const q = riverQuery(x, z);
          if (q.d < 1.5 && q.ri >= 0) { M.join = { ri: q.ri, i: q.i }; break; }
        }
        break;
      }
      dx = dx * 0.4 + best[0] * 0.6; dz = dz * 0.4 + best[1] * 0.6; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      x += dx * 2; z += dz * 2;
      path.push({ x, z });
      const q = riverQuery(x, z);
      if (q.d < 0.3 && q.ri >= 0) { M.join = { ri: q.ri, i: q.i }; break; }
    }
    M.drain = path;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1], sg = { ax: a.x, az: a.z, bx: b.x, bz: b.z };
      for (let cx = Math.floor((Math.min(a.x, b.x) - 4) / SH); cx <= Math.floor((Math.max(a.x, b.x) + 4) / SH); cx++)
        for (let cz = Math.floor((Math.min(a.z, b.z) - 4) / SH); cz <= Math.floor((Math.max(a.z, b.z) + 4) / SH); cz++) {
          const k2 = cx * 100003 + cz; let arr = drainHash.get(k2); if (!arr) drainHash.set(k2, (arr = [])); arr.push(sg);
        }
    }
  }
  // the stain, down the creek it reaches and on into the ones that creek joins: it thins as clean water
  // comes in (the stream widens) and as the iron settles out along the way
  for (const M of mines) {
    if (!M.join) continue;
    let ri = M.join.ri, i = M.join.i, s = 1, w0 = W.rivers[ri][i].w, along = 0;
    for (let hop = 0; hop < 12 && s > 0.06; hop++) {
      const r = W.rivers[ri];
      for (; i < r.length; i++) {
        if (i > 0) along += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
        const k = s * Math.min(1, ((w0 + 0.6) / (r[i].w + 0.6)) ** 1.4) * Math.exp(-along / 1400);
        r[i].amd = Math.max(r[i].amd || 0, k);
        if (k < 0.05) { s = 0; break; }
      }
      if (!s) break;
      // on into the stream this one ends in
      const e = r[r.length - 1];
      let bi = -1, bj = -1, bd = e.w + 12;
      W.rivers.forEach((o, oi) => { if (oi === ri) return; for (let j = 0; j < o.length; j++) { const d = Math.hypot(o[j].x - e.x, o[j].z - e.z); if (d < bd) { bd = d; bi = oi; bj = j; } } });
      if (bi < 0) break;
      s = e.amd || 0; w0 = e.w; ri = bi; i = bj;
    }
  }
  for (const sg of W.segs) { sg.ama = W.rivers[sg.ri][sg.i].amd || 0; sg.amb = W.rivers[sg.ri][sg.i + 1]?.amd || 0; }
}
// distance to a mine's drainage (m), or 99
export function drainDist(x, z) {
  const a = drainHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return 99;
  let best = 99;
  for (const s of a) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1, t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    best = Math.min(best, Math.hypot(x - s.ax - vx * t, z - s.az - vz * t));
  }
  return best;
}
// how stained a stream is here by mine water upstream (0 clean .. 1), off the water: 0
export function stainAt(x, z) { const q = riverQuery(x, z); return q.d < 3 ? q.amd || 0 : 0; }
export function coalAt(x, z, h) { return GEO.coal ? GEO.coal(x, z, h) : 99; }

function bil(A, x, z) {
  let gx = (x + HALF) / CELL - 0.5, gz = (z + HALF) / CELL - 0.5;
  gx = clamp(gx, 0, GRID - 1.001); gz = clamp(gz, 0, GRID - 1.001);
  const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, k = j * GRID + i;
  return (A[k] * (1 - fx) + A[k + 1] * fx) * (1 - fz) + (A[k + GRID] * (1 - fx) + A[k + GRID + 1] * fx) * fz;
}
// Catmull-Rom through the grid, with the slope it has there (CG: rise per metre east and south)
const CG = { x: 0, z: 0 }, cw = new Float64Array(4), cd = new Float64Array(4), rw = new Float64Array(4), rd = new Float64Array(4);
function basis(t, w, d) {
  const t2 = t * t, t3 = t2 * t;
  w[0] = -0.5 * t + t2 - 0.5 * t3; w[1] = 1 - 2.5 * t2 + 1.5 * t3; w[2] = 0.5 * t + 2 * t2 - 1.5 * t3; w[3] = -0.5 * t2 + 0.5 * t3;
  d[0] = -0.5 + 2 * t - 1.5 * t2; d[1] = -5 * t + 4.5 * t2; d[2] = 0.5 + 4 * t - 4.5 * t2; d[3] = -t + 1.5 * t2;
}
function cubic(A, x, z) {
  const gx = clamp((x + HALF) / CELL - 0.5, 0, GRID - 1.001), gz = clamp((z + HALF) / CELL - 0.5, 0, GRID - 1.001), i = gx | 0, j = gz | 0;
  basis(gx - i, cw, cd); basis(gz - j, rw, rd);
  const i0 = i > 0 ? i - 1 : 0, i3 = i < GRID - 2 ? i + 2 : GRID - 1;
  let h = 0, dx = 0, dz = 0;
  for (let m = 0; m < 4; m++) {
    const r = clamp(j + m - 1, 0, GRID - 1) * GRID, a = A[r + i0], b = A[r + i], c = A[r + i + 1], e = A[r + i3];
    const v = a * cw[0] + b * cw[1] + c * cw[2] + e * cw[3];
    h += v * rw[m]; dz += v * rd[m]; dx += (a * cd[0] + b * cd[1] + c * cd[2] + e * cd[3]) * rw[m];
  }
  CG.x = dx / CELL; CG.z = dz / CELL;
  return h;
}
// what the 4 m ground adds to the 8 m grid here
function fineAt(x, z) {
  const N = GRID * 2, A = W.D, gx = clamp((x + HALF) / CELL * 2 - 0.5, 0, N - 1.001), gz = clamp((z + HALF) / CELL * 2 - 0.5, 0, N - 1.001), i = gx | 0, j = gz | 0, k = j * N + i;
  const u = gx - i, v = gz - j, fx = u * u * (3 - 2 * u), fz = v * v * (3 - 2 * v);
  return (A[k] * (1 - fx) + A[k + 1] * fx) * (1 - fz) + (A[k + N] * (1 - fx) + A[k + N + 1] * fx) * fz;
}
export function cellIndex(x, z) {
  const i = clamp(Math.floor((x + HALF) / CELL), 0, GRID - 1), j = clamp(Math.floor((z + HALF) / CELL), 0, GRID - 1);
  return j * GRID + i;
}

// nearest river segment
const rq = { d: 1e9, lvl: 0, w: 0, depth: 0, fx: 0, fz: 0, resp: 0, slope: 0, ord: 1, side: 0, curv: 0, pool: 0, cx: 0, cz: 0, ri: -1, i: -1, kf: 0, ks: 0, kd: 0, amd: 0, t: 0 };
const rq2 = { ...rq }; // the nearest other stream
// a road bridge's span (between its abutments' faces), if x,z lies under one
function bridgeAt(x, z) {
  for (const B of W.roadBridges || []) {
    const dx = x - B.x, dz = z - B.z; if (dx * dx + dz * dz > (B.span / 2 + 10) ** 2) continue;
    const u = dx * B.ux + dz * B.uz, v = -dx * B.uz + dz * B.ux;
    if (Math.abs(u) < B.span / 2 && Math.abs(v) < 8) return B;
  }
  return null;
}
export { bridgeAt };
function fillReach(o, s, t, d, x, z) {
  const vx = s.bx - s.ax, vz = s.bz - s.az, L = Math.hypot(vx, vz) || 1;
  o.d = d; o.w = lerp(s.wa, s.wb, t); o.lvl = lerp(s.la, s.lb, t); o.depth = lerp(s.da, s.db, t);
  o.fx = vx / L; o.fz = vz / L; o.resp = s.resp; o.ord = s.ord; o.slope = (s.la - s.lb) / L;
  o.side = Math.sign(vx * (z - s.az) - vz * (x - s.ax)); o.curv = lerp(s.ca, s.cb, t); o.pool = s.pool; o.ri = s.ri; o.i = s.i; o.t = t;
  o.cx = s.ax + vx * t; o.cz = s.az + vz * t;
  o.kf = lerp(s.kfa, s.kfb, t); o.ks = lerp(s.ksa, s.ksb, t); o.kd = lerp(s.kda, s.kdb, t);
  o.steepV = lerp(s.sa, s.sb, t); // the steepness as the drawn water has it (per point, interpolated)
  o.reach = lerp(s.ra, s.rb, t);
  o.gorge = lerp(s.ga, s.gb, t);
  o.shoal = lerp(s.sha, s.shb, t);
  o.amd = lerp(s.ama || 0, s.amb || 0, t);
}
const QD = new Float64Array(4096), QT = new Float64Array(4096); // scratch: each candidate's distance and t
// A cell has hundreds of candidates, and nearly all are out of the running. They come in runs, stretches of one stream
// up to RUN segments long, each with a circle round it (RB4: middle, radius, widest half-channel): a run whose circle is farther off
// than the best so far is passed over whole, and the answer is the same as if every one had been measured.
const RUN = 8, GL = new Float64Array(4096), GC = new Float64Array(4096), GE = new Uint8Array(4096); // (each run's nearest possible water, nearest possible middle line, and whether it has been measured)
let RB4 = new Float64Array(0), runOf = new Map(); // (a run's number, by stream and stretch)
function layRuns() { RB4 = new Float64Array(Math.ceil(W.segs.length / RUN + W.rivers.length * 2 + 1) * 4); runOf = new Map(); }
function runsOf(a) {
  const n = Math.min(a.length, 4096), st = [], id = [];
  for (let j = 0; j < n; j++) {
    const s = a[j], k = s.comes ? -1 - s.ri : s.ri * 100000 + ((s.i / RUN) | 0); if (j && !s.comes && !a[j - 1].comes && a[j - 1].ri === s.ri && ((a[j - 1].i / RUN) | 0) === ((s.i / RUN) | 0)) continue;
    let r = runOf.get(k);
    if (r === undefined) {
      runOf.set(k, (r = runOf.size));
      // (what a river comes in by, out past the edge, is a stretch of its own)
      const L = s.comes ? [{ x: s.ax, z: s.az, w: s.wa }, { x: s.bx, z: s.bz, w: s.wb }] : W.rivers[s.ri], i0 = s.comes ? 0 : ((s.i / RUN) | 0) * RUN, i1 = Math.min(L.length - 1, i0 + RUN); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, w = 0, R = 0;
      for (let i = i0; i <= i1; i++) { const p = L[i]; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); w = Math.max(w, p.w); }
      const x = (x0 + x1) / 2, z = (z0 + z1) / 2; for (let i = i0; i <= i1; i++) R = Math.max(R, Math.hypot(L[i].x - x, L[i].z - z));
      RB4[r * 4] = x; RB4[r * 4 + 1] = z; RB4[r * 4 + 2] = R + 1e-6; RB4[r * 4 + 3] = w;
    }
    st.push(j); id.push(r);
  }
  st.push(n);
  return (a.runs = { n: id.length, st: Uint16Array.from(st), id: Uint16Array.from(id) });
}
// one run measured (past a lip below it, or behind a square start: none)
function measure(a, j0, j1, x, z) {
  for (let j = j0; j < j1; j++) {
    const s = a[j];
    if (s.cut && (x - s.cut[0]) * s.cut[2] + (z - s.cut[1]) * s.cut[3] > 0 || s.cut0 && (x - s.cut0[0]) * s.cut0[2] + (z - s.cut0[1]) * s.cut0[3] > 0) { QD[j] = 1e9; continue; }
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    QD[j] = Math.hypot(x - (s.ax + vx * t), z - (s.az + vz * t)) - lerp(s.wa, s.wb, t); QT[j] = t;
  }
}
function riverQuery(x, z, second = false) {
  rq.d = 1e9; rq2.d = 1e9;
  if (!segHash) return rq;
  const a = segHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return rq;
  const { n, st, id } = a.runs || runsOf(a);
  let g0 = 0, lo = 1e18;
  for (let g = 0; g < n; g++) { const r = id[g] * 4, dx = x - RB4[r], dz = z - RB4[r + 1], c = Math.sqrt(dx * dx + dz * dz) - RB4[r + 2]; GC[g] = c; GE[g] = 0; if ((GL[g] = c - RB4[r + 3]) < lo) { lo = GL[g]; g0 = g; } }
  // (the likeliest run first; of two as near, the first in the list)
  let best = 1e9, bi = -1;
  for (let q = -1; q < n; q++) {
    const g = q < 0 ? g0 : q; if (GE[g] || GL[g] > best) continue;
    measure(a, st[g], st[g + 1], x, z); GE[g] = 1;
    for (let j = st[g]; j < st[g + 1]; j++) { const d = QD[j]; if (d < best || d === best && j < bi) { best = d; bi = j; } }
  }
  if (bi < 0) return rq;
  const bs = a[bi];
  fillReach(rq, bs, QT[bi], best, x, z);
  rq.lvlS = rq.lvl;
  if (second && best < 40) {
    // the level the ground is shaped to: the highest of this stream's nearby water, each point of it counting
    // for less the farther it is than the nearest (by the square of the distance, so the best point along each
    // segment has a closed form and the level runs smooth past every vertex: no ribs down a steep creek's
    // banks, no jump on the inside of a bend). And the nearest other stream, for the blend
    let b2 = 1e9, i2 = -1, D2 = 1e18;
    for (let g = 0; g < n; g++) {
      const own = a[st[g]].ri === bs.ri;
      if (own ? GL[g] > best + 8 && GC[g] > 0 && GC[g] * GC[g] > D2 : GL[g] > b2) continue;
      if (!GE[g]) { measure(a, st[g], st[g + 1], x, z); GE[g] = 1; }
      for (let j = st[g]; j < st[g + 1]; j++) {
        const d = QD[j]; if (d > 1e8) continue;
        const s = a[j];
        if (!own) { if (d < b2) { b2 = d; i2 = j; } continue; }
        const px = x - s.ax - (s.bx - s.ax) * QT[j], pz = z - s.az - (s.bz - s.az) * QT[j]; D2 = Math.min(D2, px * px + pz * pz);
      }
    }
    const c = 0.5 / (1 + Math.sqrt(D2) * 0.25);
    for (let g = 0; g < n; g++) {
      if (GL[g] > best + 8 || a[st[g]].ri !== bs.ri) continue;
      for (let j = st[g]; j < st[g + 1]; j++) {
        const s = a[j]; if (QD[j] > best + 8) continue;
        const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1;
        const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2 + (s.lb - s.la) / (2 * c * L2), 0, 1), px = x - s.ax - vx * t, pz = z - s.az - vz * t;
        rq.lvlS = Math.max(rq.lvlS, lerp(s.la, s.lb, t) - c * (px * px + pz * pz - D2));
      }
    }
    if (i2 >= 0) { fillReach(rq2, a[i2], QT[i2], b2, x, z); rq2.lvlS = rq2.lvl; }
  }
  return rq;
}

// How far (m) a point lies inside the channel of a bigger stream than ri (of two the same size, the first), whose
// water stands at about this level: negative outside it. Where a creek's mouth runs out over a river there are two
// sheets of water in one place; the drawn water (water.js, materials.js) gives the creek's up to the river's by this.
export function insideBigger(x, z, ri, w, lvl) {
  let best = -1e3;
  const a = segHash?.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH)); if (!a) return best;
  for (const s of a) {
    if (s.ri === ri || s.fall) continue;
    if (s.cut && (x - s.cut[0]) * s.cut[2] + (z - s.cut[1]) * s.cut[3] > 0 || s.cut0 && (x - s.cut0[0]) * s.cut0[2] + (z - s.cut0[1]) * s.cut0[3] > 0) continue;
    const vx = s.bx - s.ax, vz = s.bz - s.az, t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / (vx * vx + vz * vz || 1), 0, 1), sw = lerp(s.wa, s.wb, t);
    if (sw < w || sw === w && s.ri > ri || Math.abs(lerp(s.la, s.lb, t) - lvl) > 0.15) continue;
    best = Math.max(best, sw - Math.hypot(x - s.ax - vx * t, z - s.az - vz * t));
  }
  return best;
}

// The ground shaped by one reach: channel, banks, point bars, cut banks, levees, a pond's drowned
// floor. S gets wet / bar / pond. (sample() blends two of these across the line where the nearest
// reach changes, so the ground never jumps there.)
const SA = { wet: 0, bar: 0, pond: 0, rock: 0 }, SB = { wet: 0, bar: 0, pond: 0, rock: 0 };
const WMIN = 1.2;
function shapeRiver(h, r, x, z, S) {
  S.wet = 0; S.bar = 0; S.pond = 0; S.rock = 0;
  const w = r.w, d = r.d + w;
  const lvl = r.pool ? r.lvl : (r.lvlS ?? r.lvl); // (a pond is level anyway)
  // at a ford the banks are low gravel slopes (that is why the crossing is there)
  let fd = 0;
  for (const F of W.fords || []) { const dx = x - F.x, dz = z - F.z, d2 = dx * dx + dz * dz; if (d2 < 2500) fd = Math.max(fd, 1 - smoothstep(18, 50, Math.sqrt(d2))); }
  if (r.pool) {
    // a millpond or beaver pond: level water backed over the valley floor. Ground that stands
    // above the pool is shore; below it, the old ground is drowned (the creek's channel still
    // runs down the middle of it)
    if (d < w + 2) {
      const below = 1 - smoothstep(lvl - 0.1, lvl + 0.6, h), u = Math.min(1, d / w);
      const t = Math.max(below * (1 - smoothstep(w * 0.85, w + 2, d)), 1 - smoothstep(0.25, 0.45, u)); // the old creek channel always lies under it
      h = lerp(h, Math.min(h, lvl - 0.3 - r.depth * 0.45 * (1 - u * u)), t);
      if (h < lvl) { S.wet = 1; S.pond = 1; }
    }
    // out to the pool's reach the shore stands just above it (where the valley floor lay lower the
    // pond would have run out there: the drawn pool and waterAt() both stop at the reach)
    if (r.reach) h = Math.max(h, lvl + 0.15 - smoothstep(r.reach, r.reach + 8, d) * 8 - (1 - smoothstep(w + 1, w + 3, d)) * 8);
    return h;
  }
  // bends: on the inside the river drops gravel and sand in a point bar that shelves gently into
  // the water; on the outside it scours a deep pool and cuts a steep bank
  const bend = Math.abs(r.curv), bendF = smoothstep(0.05, 0.35, bend) * smoothstep(1.2, 3, w) * (1 - fd);
  const inside = r.curv * r.side > 0 ? bendF : 0, outside = r.curv * r.side < 0 ? bendF : 0;
  const bank = 0.22 * (1 - fd * 0.65) * (1 + outside * 1.6), reach = (26 + fd * 26) * (1 - outside * 0.45);
  // the drawn ground is a lattice CHUNK/SEG (1.67 m) apart: a run narrower than that would fall between
  // its points, and the drawn bank would lie over the water. A small creek's channel is cut at least
  // WMIN wide either side (shallowing to its edges), so the drawn ground always holds its water.
  const wc = Math.max(w, WMIN);
  const u = d / wc, prof = 1 - u * u;
  let bed = d < wc ? lvl - Math.max(r.depth, 0.3) * prof * (1 - fd * 0.45) * (1 + outside * 0.5 * u) - 0.1 : lvl - 0.1 + Math.min(0.3, (d - wc) * 1.5) + (d - wc) * bank; // (the bank rises from the water's edge: no lip)
  // a shoal: the bed is a hard ledge, shallow, broken into ribs running along the strike of the beds;
  // their crests break the water (wet rock), the white water runs in the slots between
  if (r.shoal > 0.01 && d < w + 1) {
    const sh = r.shoal * (1 - smoothstep(w * 0.85, w + 1, d)), st = GEO.strike, v = -x * Math.sin(st) + z * Math.cos(st);
    const rib = smoothstep(0.45, 0.8, Math.abs(Math.sin(v / 3.2 + nD(x * 0.04, z * 0.04) * 2.2))) * (0.6 + 0.4 * nD(x * 0.11 + 7, z * 0.11));
    const ledge = lvl - 0.75 + rib * 1.0; // (slots about waist deep, crests a hand above the water)
    bed = lerp(bed, Math.max(bed, ledge), sh);
    S.rock = Math.max(S.rock || 0, sh * smoothstep(-0.05, 0.1, ledge - lvl));
  }
  const tt = d < wc ? 0 : smoothstep(wc, wc + reach, d);
  let hh = lerp(bed, h, tt);
  const rim = Math.max(0, Math.min(0.3, (d - wc) * 1.5)); // (rising from the water's edge, not stepping up at it)
  if (d >= wc) hh = Math.max(hh, lvl - 0.1 + rim - Math.max(0, d - (wc + 18)) * 0.6);
  if (inside > 0) {
    // the point bar: gravel and sand dropped on the inside of the bend. It takes the inner part of
    // the channel (the water's edge moves out toward the cut bank) and shelves gently up the bank.
    const u0 = 1 - 0.6 * inside, edge = u0 * w;
    if (d > edge - 2) {
      const barH = lvl + 0.06 + (d - edge) * 0.055;
      const f = smoothstep(edge - 2, edge + 1, d) * (1 - smoothstep(w + w * inside * 0.8, w + w * inside * 1.6, d));
      hh = d < w ? lerp(hh, Math.max(hh, barH), f) : Math.min(hh, lerp(hh, barH, f));
      if (hh < lvl + 0.9) S.bar = f * inside;
    }
  }
  // natural levees on the big river: overbank floods drop their silt nearest the channel, so the
  // bank is a low ridge, and the bottomland behind it lies lower and floods first
  if (w > 4 && d > w) {
    const L = smoothstep(4, 12, w) * (1 - fd), xx = (d - w) / w;
    const levee = 0.7 * Math.exp(-((xx - 0.7) ** 2) / 0.35) - 0.35 * smoothstep(1.4, 2.6, xx) * (1 - smoothstep(4, 7, xx));
    if (hh < lvl + 3) hh += levee * L * (1 - smoothstep(lvl + 1.5, lvl + 3, hh));
  }
  // within the reach its floods spread over, the bottomland stands just above the river at normal
  // flow: a flood drowns it, ordinary water doesn't (no standing backwater cut off at the reach's edge)
  if (d >= wc && r.reach) hh = Math.max(hh, lvl - 0.1 + Math.min(0.22, rim) - smoothstep(r.reach - 8, r.reach, d) * 8); // (fading out over the last metres: no step)
  S.wet = 1 - smoothstep(wc, wc + 5, d);
  return hh;
}

export function sample(x, z, out) {
  // the grid's ground as a smooth surface through its points (a bilinear one creases along every cell edge)
  let h = cubic(W.H, x, z);
  // cliffs, ledges and benches: the folded beds weathered at this point (hard sandstone squeezed into a
  // near-vertical face, soft shale spread into a bench), in place of the grid's cell-wide version
  // The 4 m ground (hollows, spurs, rills: terrainGen growRange) goes in under the weathering, except where the
  // grid was made over since: a filled bottom, a graded river.
  let fine = 0;
  if (HT) {
    const h0 = cubic(W.H0, x, z), sl = Math.hypot(CG.x, CG.z), was = cubic(HT, x, z), made = Math.abs(h - was);
    if (W.D && made < 1.5) fine = fineAt(x, z) * (1 - smoothstep(0.2, 1.5, made));
    h += GEO.terrace(h0, x, z, sl) - was;
  }
  const m = bil(W.moist, x, z), tp = bil(W.tpi, x, z);
  const r = riverQuery(x, z, true), amd0 = r.d < 3 ? r.amd || 0 : 0;
  const rLvl0 = r.d < 1e8 ? r.lvl : 1e9, rD0 = r.d; // (kept: the query object is reused below)
  const nearW = r.d < 30 ? smoothstep(4, 30, r.d) : 1;
  // (what is left to noise is only what noise is good for: root heaves, old windthrow pits, a footstep's worth)
  h += (fine + 0.22 * nD(x * 0.09, z * 0.09) + 0.13 * nD(x * 0.27, z * 0.27)) * nearW;
  // landslides: the chute let down, the toe piled below it (slides.js). Before the streams are shaped, so
  // a creek keeps cutting its own channel through anything that came down to it
  SLO.in = 0; SLO.bare = 0; SLO.zone = 0; SLO.age = 0; SLO.ovS = 0; SLO.ovD = 0; SLO.notch = 0; SLO.damTop = -1e9; SLO.damW = 0;
  for (let i = 0; i < slideList.length; i++) {
    const S = slideList[i];
    if (x < S.x0 || x > S.x1 || z < S.z0 || z > S.z1) continue;
    h = slideShape(S, x, z, h, nC, SLO);
  }
  SLO.crack = 0; SLO.pre = 0;
  for (let i = 0; i < cracks.length; i++) {
    const S = cracks[i];
    if (x < S.x0 || x > S.x1 || z < S.z0 || z > S.z1) continue;
    h = crackShape(S, x, z, h, nC, SLO);
  }
  const hSl = h; // (the ground with the slides in it, before anything was cut or built: what one that reaches lies over)
  let wet = 0, riverD = r.d, bar = 0, pond = 0, bedrock = 0;
  if (r.d < 40) {
    const BL = 8;
    let hA = shapeRiver(h, r, x, z, SA);
    wet = SA.wet; bar = SA.bar; pond = SA.pond; bedrock = SA.rock;
    if (rq2.d < 40 && rq2.d - r.d < BL) {
      // near the line where the nearest reach changes (two streams, two loops at different levels):
      // blend the ground each would shape, half and half on the line itself
      const hB = shapeRiver(h, rq2, x, z, SB), t = 0.5 + 0.5 * smoothstep(0, BL, rq2.d - r.d), hA0 = hA;
      hA = hB + (hA - hB) * t;
      // at a confluence each channel cuts through: half of one's bank and half of the other's bed would be
      // a bar across the mouth (a creek coming down steeply into a river crosses the river's bank too).
      // Within its own channel the ground is never above what that channel shapes; symmetric, so seamless
      // where the nearest reach changes over
      // (a creek drowned at its mouth by a pond, backed up to the pond's level, cuts the pond's shore too: its
      // water stands at the pond's own level, so nothing drains through)
      // (a stream lower than a pond beside it - the creek below its dam, whose pond's wide reach is the next
      // nearest for a long way down - still cuts its own channel through the pond's shore, short of the
      // pond's water itself: otherwise the shore's height buried the creek under dry ground for tens of metres)
      const okA = !r.pool, okB = !rq2.pool;
      if (okA || okB) {
        const below = (a, b) => (b.pool && a.lvl < b.lvl - 0.05 ? smoothstep(0, 2, b.d) : 1);
        const cA = okA ? (1 - smoothstep(Math.max(r.w, WMIN), Math.max(r.w, WMIN) + 1.5, r.d + r.w)) * below(r, rq2) : 0, cB = okB ? (1 - smoothstep(Math.max(rq2.w, WMIN), Math.max(rq2.w, WMIN) + 1.5, rq2.d + rq2.w)) * below(rq2, r) : 0;
        if (cA > 0 && hA0 < hA) hA = lerp(hA, hA0, cA);
        if (cB > 0 && hB < hA) hA = lerp(hA, hB, cB);
      }
      wet = Math.max(wet, SB.wet * (1 - t)); bar *= t; pond = t > 0.5 ? pond : SB.pond; bedrock = bedrock * t + SB.rock * (1 - t);
    }
    h = hA;
  }
  // a gorge: the walls stand sheer from just beyond the stream's edge up to the ground they cut through
  // (the strata above then step them into ledges)
  if (r.d < 40 && r.gorge > 0.01) {
    const target = r.lvl + 0.4 + Math.max(0, r.d - 1.5) * 3.6, k = r.gorge * (1 - smoothstep(26, 40, r.d));
    if (target < h) h -= (h - target) * k;
  }
  // a fall's amphitheatre: where a creek drops off a caprock ledge it undercuts the soft rock below,
  // and the ledge breaks back in a ring of cliff round the plunge pool it scours. Below the lip line
  // the ground is cut down to a bowl (the pool), then a floor of fallen blocks rising gently to the
  // foot of a near-vertical wall that climbs back to the hillside; above the lip line the caprock is
  // left as it is, so the creek, the ledge and the cliff band are all the ground itself. (Bare rock on
  // the walls comes from the steep-ground rules: terrain colour and outcrops, chunkWorker.js.)
  let spray = 0;
  for (let i = 0; i < plunges.length; i++) {
    const P = plunges[i], px = x - P.x, pz = z - P.z, d2 = px * px + pz * pz, Rm = P.Ra + 14;
    if (d2 > Rm * Rm) continue;
    const d = Math.sqrt(d2);
    spray = Math.max(spray, 1 - smoothstep(P.R * 0.6, P.Ra + 4, d));
    const o = (x - P.lx) * P.dx + (z - P.lz) * P.dz; if (o < 0.1) continue;
    const t = d / P.R;
    let target = d < P.R ? P.lvl - P.D * (1 - t * t) // the pool
      : d < P.Ra ? P.lvl + (d - P.R) * 0.22 // the floor of fallen blocks
      : P.lvl + (P.Ra - P.R) * 0.22 + (d - P.Ra) * 3.2; // the wall
    target = Math.max(target, h - P.drop - 3); // (no deeper than the ledge stands over the pool, and a little)
    const k = smoothstep(0.1, 0.9, o) * (1 - smoothstep(P.Ra + 8, Rm, d));
    if (target < h) h -= (h - target) * k;
    if (d < P.R * 0.92 && k > 0.5) { wet = 1; riverD = Math.min(riverD, -0.5); }
  }
  // old roads: a level bed cut into the slope, its banks blending back into the hillside
  let road = 0, roadD = 99;
  if (roadHash.size) {
    const rq2 = roadQuery(x, z);
    // under a bridge the creek keeps its channel and its banks: the road is on the deck (landmarks.js),
    // its fills stop at the abutments
    const underBridge = rq2.d < 9 && bridgeAt(x, z);
    // (where the bed stands well above a creek it crosses, the fill is carried over it and the creek runs
    // through a culvert beneath: no slot through the road)
    if (underBridge) { /* the ground as the creek left it */ }
    else if (rq2.d < 7 && (r.d > 1.2 || rq2.h > r.lvl + 1.2)) {
      const bed = rq2.h + 0.15 - Math.min(rq2.d, 2.3) * 0.04; // a slight crown
      h = lerp(h, bed, 1 - smoothstep(2.3, 7, rq2.d));
      road = 1 - smoothstep(1.6, 2.8, rq2.d); roadD = rq2.d;
    } else if (rq2.d < 9 && r.d <= 1.2) {
      // the ford itself: wagons and stock have kept a gravel riffle shallow across the bed
      h = Math.max(h, lerp(h, Math.min(rq2.h, r.lvl) - 0.28, 1 - smoothstep(3, 9, rq2.d)));
    }
  }
  // the railroad bed: a level ballast top five metres wide, cut slopes of 1:1 into the hill and fills
  // of 1.5:1 below it. Near a creek or the river the shaping gives way, so the water keeps its channel
  // and the line goes over on a trestle (landmarks.js).
  let rail = 0, railD = 99, railH = 0;
  if (railHash) {
    const q = railQuery(x, z); railD = q.d; railH = q.h;
    if (q.d < 40 && !q.beyond) { // (past a portal's plane the hill stands: the line is inside it)
      const e = Math.max(0, q.d - 2.6), bed = q.h - 0.05;
      // fills are built up to about ten metres; across anything deeper the line goes over on a trestle and
      // the ground is left as it lies (no fifty-metre earth dam across a gorge)
      const inTown = townPad ? 1 - smoothstep(townPad.r + 10, townPad.r + 30, Math.hypot(x - townPad.x, z - townPad.z)) : 0;
      const fillOK = Math.max(1 - smoothstep(6, 11, bed - h), inTown); // (through the flag stop the line is always on its fill)
      const hr = Math.min(Math.max(h, lerp(h, bed - e * 0.66, fillOK)), bed + e * 1.0);
      // the cut or fill holds right up to a creek; only the creek's own notch is cut through it (under a
      // trestle where the line is on fill; down through the floor of a cut, which already stands above
      // the creek). Taking the lower of the two never raises a wall where the line runs in a cut.
      const notch = riverD < 1e8 ? 1 - smoothstep(0.3, 6, riverD) : 0;
      // a road beside the line keeps its own bed: the embankment's side slope doesn't spill over it (on
      // the track bed itself the rail wins, which is where a level crossing meets it at the rail's height)
      // (and where it goes under the line, the fill is open to let it through, and the line is on a trestle over it)
      const open = roadD < 7 && (W.underpasses || []).some((U) => Math.abs(U.x - x) < 26 && Math.abs(U.z - z) < 26 && q.h - roadQ.h > 4 && Math.hypot(U.x - x, U.z - z) < 26);
      const keepRoad = open ? 1 - smoothstep(3.2, 7, roadD) : roadD < 7 ? (1 - smoothstep(2.3, 7, roadD)) * smoothstep(2.6, 4.5, q.d) * (1 - inTown) : 0;
      h = lerp(lerp(hr, Math.min(hr, h), notch), h, keepRoad);
      rail = (1 - smoothstep(2.4, 3.4, q.d)) * (1 - notch) * (open ? 1 - keepRoad : 1);
      if (rail > road) { road = rail; roadD = Math.min(roadD, q.d); }
    }
  }
  // lakes: the shore is the smooth (bilinear) edge of the lake cells; below it the bed is kept
  // under water, above it the ground is kept above water, so the flat sheet never shows on land
  let lid = -1;
  {
    let gx = (x + HALF) / CELL - 0.5, gz = (z + HALF) / CELL - 0.5;
    gx = clamp(gx, 0, GRID - 1.001); gz = clamp(gz, 0, GRID - 1.001);
    const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, k0 = j * GRID + i;
    const L = W.lakeId;
    let near = -1;
    for (let dj = -1; dj <= 2 && near < 0; dj++) for (let di = -1; di <= 2; di++) { const q = k0 + dj * GRID + di; if (q >= 0 && q < L.length && L[q] >= 0) { near = L[q]; break; } }
    if (near >= 0 && !(W.reservoir && near === W.reservoir.lid && pastDam(x, z))) {
      const ind = (q) => (L[q] >= 0 ? 1 : 0);
      const lk = (ind(k0) * (1 - fx) + ind(k0 + 1) * fx) * (1 - fz) + (ind(k0 + GRID) * (1 - fx) + ind(k0 + GRID + 1) * fx) * fz;
      const lev = W.lakes[near].full ?? W.lakes[near].level; // (full: as it stood before its dam went, jams.js: the ground is what it was)
      // the shore: kept above the water outside, the bed kept under it inside, blended across a
      // narrow band so the ground never steps (the lake sheet meets it on the shore)
      let hOut = Math.max(h, lev + 0.2 + (0.5 - lk) * 0.8);
      const hIn = Math.min(h, lev - 0.25 - (lk - 0.5) * 3);
      // (except in a stream's own channel - the lake's outlet, a creek running along the shore at about the
      // lake's level: there the shore was burying the stream under dry ground for tens of metres)
      if (rLvl0 < 1e8) hOut = lerp(hOut, h, 1 - smoothstep(-0.3, 1.2, rD0));
      h = lerp(hOut, hIn, smoothstep(0.42, 0.58, lk));
      if (lk > 0.5) lid = near;
    }
  }
  if (lid >= 0) { riverD = Math.min(riverD, -1); wet = 1; }
  // (no pad is levelled across the railroad, except the flag stop's, which stands at the bed's own height:
  // the platform side is level ground right up to the track, no cutting bank)
  const keepW = smoothstep(0, 3, riverD), keep = keepW * smoothstep(2.6, 7, railD);
  if (keepW > 0) for (let i = 0; i < pads.length; i++) {
    const P = pads[i]; if (!P.flat) continue;
    const dx = x - P.x, dz = z - P.z, d2 = dx * dx + dz * dz, R = P.r + 16;
    if (d2 < R * R) { const t = smoothstep(P.r, R, Math.sqrt(d2)), k = P === townPad ? keepW * Math.max(smoothstep(2.6, 7, railD), 1 - smoothstep(P.r * 0.6, P.r + 8, Math.sqrt(d2))) : keep, d = Math.sqrt(d2), own = roadD < 7 && d > P.r ? (1 - smoothstep(2.3, 7, roadD)) * smoothstep(P.r, P.r + 3, d) : 0; // (a road coming up the bank to it keeps its own grade)
      const ph = P === townPad && railD < 6 ? lerp(railH, P.h, smoothstep(2.4, 6, railD)) : P.h; h = lerp(h, lerp(ph, h, t), k * (1 - own)); } // (the flag stop's yard comes up or down to the track where the line climbs through it)
  }
  // under a mill dam's spillway the bed is dug out, from wall to wall, down to where the creek takes the water up: no
  // bank stands up through the planks it runs down
  for (let i = 0; i < spills.length; i++) {
    const S = spills[i], ox = x - S.x, oz = z - S.z, al = ox * S.dx + oz * S.dz, ac = Math.abs(-ox * S.dz + oz * S.dx); if (al < -4 || al > 9 || ac > S.sw + 4) continue;
    h = Math.min(h, S.bottom - 0.35 + (Math.max(0, ac - S.sw - 1.1) + Math.max(0, al - S.foot - 1.2) + Math.max(0, -1.2 - al)) * 1.4);
  }
  // a mill's wheel pit and its tailrace, cut into the bank: the wheel's foot turns in the water, and the race
  // carries it back to the creek (its own water is the stream terrainGen added; the ground is cut here,
  // after the mill's levelled yard, so the yard doesn't fill them in)
  for (let i = 0; i < mills.length; i++) {
    const M = mills[i]; if (Math.abs(x - M.cx) > M.ext || Math.abs(z - M.cz) > M.ext) continue;
    const ox = x - M.wx, oz = z - M.wz, al = ox * M.dx + oz * M.dz, ac = -ox * M.dz + oz * M.dx;
    // the pit: as long as the wheel, a little wider than it, its floor under the tailwater
    const pe = Math.max(0, Math.abs(al) - M.R - 0.3) + Math.max(0, Math.abs(ac) - 0.7);
    h = Math.min(h, M.bottom - 0.45 + pe * 1.4);
    // the race
    let best = 1e9, lv = 0;
    for (let k = 1; k < M.race.length; k++) {
      const a = M.race[k - 1], b = M.race[k], vx = b.x - a.x, vz = b.z - a.z, L2 = vx * vx + vz * vz || 1, t = clamp(((x - a.x) * vx + (z - a.z) * vz) / L2, 0, 1), d = Math.hypot(x - a.x - vx * t, z - a.z - vz * t);
      if (d < best) { best = d; lv = a.lvl + (b.lvl - a.lvl) * t; }
    }
    if (best < 6) h = Math.min(h, best < 0.8 ? lv - 0.45 * (1 - (best / 0.8) ** 2) - 0.05 : lv - 0.05 + (best - 0.8) * 1.1);
  }
  for (const C of caveCuts) {
    // in cave-local coordinates: u into the hill, v across
    const dx = x - C.x, dz = z - C.z, u = dx * C.ux + dz * C.uz, v = -dx * C.uz + dz * C.ux;
    if (u < -12 || u > 30 || Math.abs(v) > 9) continue;
    if (C.shelter) {
      // rock shelter: the soft bed weathered back under its sandstone cap, a wide shallow recess
      // The cap is a bed in the hill, not a slab laid on it: around and behind the recess the hill stands up
      // to the cap's top (the drawn cap is 13 m across, reaching 8 m into the hill, its top ~5 m over the floor),
      // so the ledge only ever shows as a lip over the hollow, never as a block with daylight under it.
      const av = Math.abs(v);
      const inBed = (1 - smoothstep(6.8, 9, av)) * smoothstep(-2.6, -0.6, u) * (1 - smoothstep(10, 15, u));
      if (inBed > 0) h = Math.max(h, lerp(h, C.floor + 4.6 + Math.max(0, u - 9) * 0.3, inBed));
      // talus: blocks fallen from the lip pile below it, so the floor runs out onto a slope, not off a ledge
      if (u < -1) {
        const apron = (1 - smoothstep(4.5, 8.8, av + Math.max(0, -u - 3) * 0.3)) * smoothstep(-12, -3, u);
        h = Math.max(h, lerp(h, C.floor - 0.1 - (-1 - u) * 0.55, apron));
      }
      if (u > 6) continue;
      const across = 1 - smoothstep(4.2, 5.8, av), along = 1 - smoothstep(3.2, 5.5, u), front = smoothstep(-12, -2, u);
      h = Math.min(h, lerp(h, C.floor + Math.max(0, -u) * 0.12, across * along * front));
      continue;
    }
    // cave: a gentle approach to the mouth; above the passage the hill always stands clear of
    // its roof (the mouth itself is a hole in the ground mesh, under the rock lintel: caveHole)
    if (u < -1) {
      const across = 1 - smoothstep(2.0, 3.6, Math.abs(v));
      h = Math.min(h, lerp(h, C.floor + (-1 - u) * 0.3, across * smoothstep(-7, -2, u)));
      // the talus apron: rock fallen from the lip piles below the mouth, so it is never a ledge
      const apron = (1 - smoothstep(3, 7.5, Math.abs(v) + Math.max(0, -u - 3) * 0.25)) * smoothstep(-12, -2, u);
      if (!(C.spring && r.d < 1.5)) h = Math.max(h, lerp(h, C.floor - 0.15 - (-1 - u) * 0.5, apron)); // (the spring creek keeps its channel)
    } else if (u < 0.3) { if (Math.abs(v) < 7) { const t = 1 - smoothstep(6, 7, Math.abs(v)); h = Math.min(h, lerp(h, C.floor - 0.25, t)); h = Math.max(h, lerp(h, C.floor - 0.3, t)); } } // at the foot of the face
    else if (u < C.len + 2 && Math.abs(v) < 6) h = Math.max(h, lerp(h, C.floor + 4.8, 1 - smoothstep(4.2, 6, Math.abs(v))));
  }
  // a drift mine: the bench cut level into the hill to a highwall at the portal, and the spoil dumped off
  // its end, a flat-topped fan of gob standing at the angle of repose
  let gob = 0;
  for (let i = 0; i < mines.length; i++) {
    const M = mines[i], dx = x - M.x, dz = z - M.z;
    if (Math.abs(dx) > 60 || Math.abs(dz) > 60) continue;
    const u = dx * M.ux + dz * M.uz, v = -dx * M.uz + dz * M.ux, av = Math.abs(v);
    if (u < -16 || u > M.L + 30 || av > 26) continue;
    const y0 = M.y;
    // (over the first of the entry the hill stands clear of its roof, as it does over a cave's mouth)
    if (u < -1.7 && av < 6.5) h = Math.max(h, lerp(h, y0 + 4.2, (1 - smoothstep(4.2, 6.5, av)) * (1 - smoothstep(12.5, 15.5, -u))));
    // the cut: level at the portal, the highwall standing up behind it (steep, a little back from vertical)
    // (blasted and picked back along the joints: the sides stand steep, in buttresses and slots, with a set-back where the
    // sandstone over the seam starts)
    if (u < 7 && av < 20) { const q = smoothstep(3.2, 4.6, av), jt = q * (nC(x * 0.33 + 7, z * 0.33) * 0.9 + nC(x * 0.9, z * 0.9 + 3) * 0.35), a = Math.max(0, av - 3.2 + jt), up = a * 2.3; h = Math.min(h, y0 + Math.max(0, -u) * 2.4 + (up < 2.6 ? up : Math.max(2.6, up - 1.9))); }
    // the bench and the dump: filled up to a level top that tips gently off the end, sides at 35°
    const top = y0 - 0.12 - Math.max(0, u - 6) * 0.03, half = u < 6 ? 3.4 : 3.4 + (u - 6) * 0.32, far = 6 + M.L;
    const out2 = Math.max(0, av - half) + Math.max(0, u - far) + Math.max(0, -u);
    const fill = top - out2 * 0.72 + nC(x * 0.4, z * 0.4) * 0.12 * Math.min(1, out2);
    if (fill > h) { h = fill; gob = Math.max(gob, u > 2 ? 1 : 0.6); }
    else if (u > -0.5 && u < 7 && av < 3.4) { h = Math.max(h, top); gob = Math.max(gob, 0.6); }
  }
  for (const K of W.sinks || []) {
    const dx = x - K.x, dz = z - K.z, d2 = dx * dx + dz * dz;
    if (d2 > K.r * K.r * 1.6) continue;
    const t = Math.sqrt(d2) / (K.r * 1.25);
    h -= K.d * Math.max(0, 1 - t * t) ** 1.5; // a bowl with a soft rim
  }
  let qlake = null;
  for (const Q of quarries) {
    const dx = x - Q.x, dz = z - Q.z, d = Math.hypot(dx, dz);
    if (d > Q.r + 8) continue;
    // ragged cut faces with a bench part way up
    const re = Q.r + 2.2 * nC(x * 0.12, z * 0.12);
    const wall = 1 - smoothstep(re - 1.2, re + 2.0, d), bench = 1 - smoothstep(re + 2.5, re + 5, d);
    const cut = Math.min(lerp(h, Q.floor, wall), lerp(h, Q.floor + 4.5, bench));
    h = Math.min(h, cut + nD(x * 0.6, z * 0.6) * 0.15 * wall);
    if (Q.level !== null && h < Q.level) qlake = Q;
  }
  if (qlake) { riverD = Math.min(riverD, -1); wet = 1; }
  // A slide that came down on something (only ever one that went while you were here: game/slides.js): its
  // toe lies over the road bed, the track, the yard and the creek's channel, burying them; its chute took
  // them away with it. A slide dam's breach cuts the creek's channel back down through the toe.
  if (SLO.ovS > 0 || SLO.ovD > 0) {
    const h0 = h, ov = Math.max(SLO.ovS, SLO.ovD);
    h = SLO.ovD >= SLO.ovS ? Math.max(h, lerp(h, hSl, SLO.ovD)) : lerp(h, hSl, SLO.ovS);
    if (SLO.damW > 0) h = Math.max(h, lerp(h, SLO.damTop, SLO.damW)); // (a slide dam's ridge across the valley floor)
    const notch = SLO.notch > 0 && rD0 < 1e8 ? (1 - smoothstep(0.5, 4.5, rD0)) * SLO.notch : 0;
    if (notch > 0) h = lerp(h, Math.min(h, h0), notch);
    // (on the toe, what lies under the heap; on the chute, what went down with it)
    const cover = smoothstep(0.15, 0.6, ov) * (SLO.ovD >= SLO.ovS ? smoothstep(0.1, 0.6, h - h0 + 0.1) : 1) * (1 - notch);
    road *= 1 - cover; rail *= 1 - cover;
    if (cover > 0) { wet *= 1 - cover; bar *= 1 - cover; pond *= 1 - cover; bedrock *= 1 - cover; if (cover > 0.5) riverD = Math.max(riverD, 2 + cover); }
  }
  // what loose water has dug out and laid down since the world was made (game/loose.js)
  if (scourOn && scour.size) h += scourAt(x, z);
  if (out) {
    out.h = h; out.riverD = riverD; out.wet = wet; out.spray = spray; out.bedrock = bedrock; out.moist = m; out.rslope = r.d < 30 ? r.slope : 0; out.rw = r.d < 90 ? r.w : 0;
    out.elev = (h - lo) / (hi - lo);
    out.r = clamp(0.5 + tp / 22 + (out.elev - 0.5) * 0.4, 0, 1);
    out.road = road; out.roadD = roadD; out.lake = lid; out.bar = bar; out.pond = pond; out.rail = rail; out.railD = railD;
    out.gob = gob; out.amd = amd0;
    out.slide = SLO.in; out.slideBare = Math.max(SLO.bare, SLO.crack * 0.85); out.slideZone = SLO.zone; out.slideAge = SLO.age; out.slidePre = SLO.pre;
  }
  return h;
}
export function height(x, z) { return loose && loose.list.length ? sample(x, z, null) + looseZ(x, z) : sample(x, z, null); }
// How far loose water has dug the ground down or built it up, on the ground's own lattice: a chunk's square at a time,
// each [cx, cz, 48 × 48 heights]. Every thread is given the same (chunkWorker 'scour').
const scour = new Map(); let scourOn = true; const sk = (cx, cz) => (cx + 512) * 1024 + (cz + 512);
export function setScour(list) { scour.clear(); for (const [cx, cz, z] of list || []) scour.set(sk(cx, cz), [cx, cz, z]); forgetGround(); }
export function addScour(cx, cz, z) { const S = scour.get(sk(cx, cz)); if (S) for (let k = 0; k < z.length; k++) S[2][k] = Math.max(-1.8, Math.min(1.5, S[2][k] + z[k])); else scour.set(sk(cx, cz), [cx, cz, z]); forgetGround({ x0: cx * CHUNK - 2, x1: (cx + 1) * CHUNK + 2, z0: cz * CHUNK - 2, z1: (cz + 1) * CHUNK + 2 }); }
export function scourList() { return [...scour.values()]; }
export function useScour(on) { scourOn = on; }
export function scourNode(i, j) { const cx = Math.floor(i / SEG), cz = Math.floor(j / SEG), S = scour.get(sk(cx, cz)); return S ? S[2][(j - cz * SEG) * SEG + i - cx * SEG] : 0; }
function bilNode(f, x, z) { const gx = x * SEG / CHUNK, gz = z * SEG / CHUNK, i = Math.floor(gx), j = Math.floor(gz), a = gx - i, b = gz - j; return (f(i, j) * (1 - a) + f(i + 1, j) * a) * (1 - b) + (f(i, j + 1) * (1 - a) + f(i + 1, j + 1) * a) * b; }
export function scourAt(x, z) { return bilNode(scourNode, x, z); }
// The loose water itself (game/shallow.js), on the main thread: what it is doing to the ground now, and where it stands
let loose = null;
export function setLoose(S) { loose = S; }
function looseNode(i, j) { const cx = Math.floor(i / SEG), cz = Math.floor(j / SEG), T = loose.tile(cx, cz); return T ? T.z[(j - cz * SEG + 1) * (SEG + 2) + i - cx * SEG + 1] : 0; }
function looseZ(x, z) { return bilNode(looseNode, x, z); }
// (over a stream's own water, or on dry ground: the higher of the two is what is drawn, and what you stand in)
function looseOver(x, z, w) {
  const q = loose.at(x, z); if (!q || q.h < 0.03 || w && w.level >= q.level - 0.01) return w; const v = Math.hypot(q.vx, q.vz), l = v || 1;
  return { ...(w || {}), level: q.level, fx: q.vx / l, fz: q.vz / l, speed: 0.5 + v * 0.7, vel: v, w: w?.w ?? 4, ord: w?.ord ?? 1, ice: 0, flood: true, loose: true, lake: false, pond: false };
}
// The slides that went while you were here, on top of the world's own (every thread is given the same list:
// main.js, chunkWorker 'slides'). Each is { ...a site from W.slideSites, age, p }.
// waiting hollows whose heads have begun to crack (game/slides.js warns of them)
let cracks = [];
export function setCracks(list) { cracks = (list || []).map((S) => prepSlide({ ...S, p: 0, age: 0 })); forgetGround(); }
export function crackList() { return cracks; }
export function setSlides(list) { live = (list || []).map((S) => prepSlide({ ...S })); slideList = baked.concat(live); forgetGround(); }
export function liveSlides() { return live; }
// set how far a slide going right now has got (the main thread animates it; the workers only ever see 1)
// (how far the creek has cut back down through a heap: the ground under it is asked for afresh)
export function setBreach(S, b) { if (S.breach !== b) { S.breach = b; forgetGround(S); } }
export function setSlideProgress(i, p) { if (live[i] && live[i].p !== p) { live[i].p = p; forgetGround(live[i]); } }
export function slidesAll() { return slideList; }
// (the chunk workers lay a chunk's plants out as they stood before the slides that went while you were here,
// so nothing outside a slide moves or changes its name when the chunk is built again, then let the ground go)
export function useLiveSlides(on) { slideList = on ? baked.concat(live) : baked; }

// Water a slide has backed up (game/slides.js): a pond behind a slide dam, on the main thread only. Each is
// { x0, z0, x1, z1, res, nx, mask (cells of the basin), level }: water wherever the ground in the basin is
// below its level.
let ponds = [];
export function setPonds(list) { ponds = list || []; }
function pondAt(x, z) {
  for (let k = 0; k < ponds.length; k++) {
    const P = ponds[k];
    if (!P.mask || x < P.x0 || x >= P.x1 || z < P.z0 || z >= P.z1) continue;
    if (P.mask[Math.floor((z - P.z0) / P.res) * P.nx + Math.floor((x - P.x0) / P.res)]) return P;
  }
  return null;
}
// What each stream makes of the range's flood (game/hydrology.js): for every point of every stream how far it stands from
// W.flood: f the flash, b the flash off bare ground, s the slow swell, and e, metres of water over and above, let go
// by a dam or a jam on its way down. base: where each stream's points begin. The water shader draws the same (materials.js tLoc).
let loc = null;
export function setLocal(H) { const was = loc; loc = H; return was; }
// the rise (m) of a point of a stream, t of the way from its section i to the next, by its own coefficients
let fell = null; // (how far a creek's end has gone down with the lake it ran into: jams.js)
export function setFell(m) { fell = m && m.size ? m : null; }
export function riseAt(ri, i, t, kf, ks, kd, F = W.flood) { const k = ri * 65536 + i, v = riseUp(ri, i, t, kf, ks, kd, F); return fell && (fell.has(k) || fell.has(k + 1)) ? v - (fell.get(k) || 0) * (1 - t) - (fell.get(k + 1) || 0) * t : v; }
function riseUp(ri, i, t, kf, ks, kd, F) {
  const b = burnt ? burnOf(ri, i, t) : 0;
  if (!loc) return riseK(kf, ks, kd, F, b);
  const p = loc.base[ri] + i, q = p + 1 < loc.base[ri + 1] ? p + 1 : p, u = 1 - t, F0 = F.fast || 0, S0 = F.slow || 0;
  const f = Math.min(Math.max(0, F0 + loc.f[p] * u + loc.f[q] * t), Math.max(1.4, F0)), s = Math.min(Math.max(0, S0 + loc.s[p] * u + loc.s[q] * t), Math.max(1.2, S0));
  const bare = b > 0 ? Math.min(Math.max(f, Math.max(F0, F.bare || 0) + loc.b[p] * u + loc.b[q] * t), Math.max(1.4, f)) : f;
  return (f + (bare - f) * b) * kf + s * ks - (W.drought || 0) * kd + loc.e[p] * u + loc.e[q] * t;
}
// a stream's own flash and swell there, and the water let go into it: { fast, slow, bare, e }
export function floodAt(ri, i, F = W.flood) {
  const p = loc && ri >= 0 && W.rivers[ri] ? loc.base[ri] + i : -1, f = Math.max(0, (F.fast || 0) + (p < 0 ? 0 : loc.f[p]));
  return { fast: f, slow: Math.max(0, (F.slow || 0) + (p < 0 ? 0 : loc.s[p])), bare: Math.max(f, Math.max(F.fast || 0, F.bare || 0) + (p < 0 ? 0 : loc.b[p])), e: p < 0 ? 0 : loc.e[p] };
}
// the rise of a point of a stream, itself
export function riseOf(p, F = W.flood) { return riseAt(p.ri, p.ix, 0, p.kf || 0, p.ks || 0, p.kd || 0, F); }
// is any stream up at all, whatever the range as a whole is doing?
export function floodTop() { const F = W.flood; return (F.fast || 0) + (F.slow || 0) + (F.bare || 0) * (W.burnMax || 0) + (loc ? loc.active : 0) + (loose ? loose.list.length : 0); }
// The ground as it is drawn: the terrain lattice (CHUNK/SEG spacing) with each square split along its
// (i+1,j)-(i,j+1) diagonal, exactly as the chunk meshes are built. What you stand on, and what things
// are set on, so feet and trunks meet the drawn ground (height() has detail finer than the lattice).
const LST = CHUNK / SEG;
// The lattice's heights, kept as they are asked for: height() is the whole terrain model (the rivers, the
// slides, the pads) and the same few corners are asked for again and again, every frame (your feet, the birds,
// the animals). Kept a chunk's square at a time (48 lattice steps, 80 m), so what changes the ground can be
// forgotten where it changes it: forgetGround(box) (a slide going: only the ground under it), or all of it.
const LH = new Map(); // (chunk square -> its heights, NaN where not yet asked for)
function latticeH(i, j) {
  const ti = Math.floor(i / 48), tj = Math.floor(j / 48), tk = (ti + 512) * 1024 + (tj + 512);
  let t = LH.get(tk);
  if (t === undefined) { if (LH.size >= 400) LH.clear(); LH.set(tk, (t = new Float64Array(2304).fill(NaN))); }
  const o = (j - tj * 48) * 48 + (i - ti * 48);
  let h = t[o];
  if (h !== h) h = t[o] = sample(i * LST, j * LST, null);
  return loose && loose.list.length ? h + looseNode(i, j) : h;
}
// (box: { x0, x1, z0, z1 }: the heights under it, and the water near enough to it that its banks may cross it)
function forgetGround(box = null) {
  if (!box) { LH.clear(); WN.clear(); wnN = 0; return; }
  const sq = (M, m) => { for (let i = Math.floor((box.x0 - m) / 80); i <= Math.floor((box.x1 + m) / 80); i++) for (let j = Math.floor((box.z0 - m) / 80); j <= Math.floor((box.z1 + m) / 80); j++) { const k = (i + 512) * 1024 + (j + 512), t = M.get(k); if (t && M === WN) wnN -= t.size; M.delete(k); } };
  sq(LH, 2); sq(WN, 128);
}
export function groundAt(x, z) {
  const gx = x / LST, gz = z / LST, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const h10 = latticeH(i + 1, j), h01 = latticeH(i, j + 1);
  if (fx + fz < 1) { const h00 = latticeH(i, j); return h00 + (h10 - h00) * fx + (h01 - h00) * fz; }
  const h11 = latticeH(i + 1, j + 1);
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}
// debugging: the nearest river reach, copied out
export function roadBedDist(x, z) { return roadHash.size ? roadQuery(x, z).d : 99; } // (a road's own: not the track's)
export function roadDist(x, z) { const a = roadHash.size ? roadQuery(x, z).d : 99; return Math.min(a, railHash ? railQuery(x, z).d : 99); } // (the railroad bed counts)
export function riverAt(x, z) { return { ...riverQuery(x, z) }; }

// water surface at a point (river or lake), including the current flood rise
export function quarryPond(x, z) {
  for (const Q of quarries) if (Q.level !== null && Math.hypot(x - Q.x, z - Q.z) < Q.r + 3 && height(x, z) < Q.level) return Q;
  return null;
}
// How far (m, from the centre line) a stream's water may spread: headwater rills hardly past their
// banks, slow big rivers across their bottomland; held inside the bend radius so loops don't overlap.
// Shared by the drawn water (water.js) and waterAt(), so what you see is what you wade in.
export function ribbonReach(w, resp, steep, curv, pool) {
  const flood = (1 + 9 * resp) * Math.max(0.12, Math.min(1, 1 - steep * 10));
  const bottom = resp > 0.75 && !pool ? w * 2.2 * smoothstep(0.75, 0.95, resp) : 0;
  let hw = w * 1.15 + flood + bottom;
  if (curv) hw = Math.min(hw, Math.max(w * 1.15 + 1, 2 * w / Math.abs(curv)));
  return hw;
}
// The highest ground between a point and a channel centre point (cx, cz) of half-width w:
// water standing in the channel reaches the point only if it rises over this.
// A path that crosses ground belonging to lower water (another stream, the next loop down) is
// blocked outright: the water would run off into that instead (the drawn sheet stops there too).
export function bankCrest(x, z, cx, cz, w, lvl = 1e9) {
  const dx = cx - x, dz = cz - z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, edge = L - w * 0.85;
  let crest = -1e9;
  for (let s = 1.5; s < edge; s += s < 30 ? 1.8 : 3) {
    crest = Math.max(crest, height(x + ux * s, z + uz * s)); // (sample() leaves its nearest reach in rq)
    if (rq.d < 1e8 && rq.lvl < lvl - 0.4) return 1e9;
  }
  return crest;
}
// Where a river comes in over the edge of the map: the way in (dx, dz), square to the edge, how far out past its first
// point it is carried on (L, m), and how far its water may spread there; null for a stream that begins inside it.
export function comesIn(r) {
  const a = r[0], ax = Math.abs(a.x) > Math.abs(a.z); if (a.w <= 2 || a.spring || a.outlet || HALF - Math.max(Math.abs(a.x), Math.abs(a.z)) > 30) return null;
  return { dx: ax ? -Math.sign(a.x) : 0, dz: ax ? 0 : -Math.sign(a.z), L: 32, reach: Math.min(a.reach, a.w * 1.15 + 4) };
}
// The bank between a point behind it and the water of the stream's section p, as the point itself is flooded: where the
// bank stands lower a little way up the stream (or down it), the water comes in over it there and along behind. In
// terms of p's own water: what p must rise to for the point to be wet. (crest: straight across from p; h: the ground there)
export function overBank(x, z, h, p, crest) {
  const r = W.rivers[p.ri]; if (crest <= Math.max(h, p.lvl) + 0.005 || p.reach < 5 || h > p.lvl + (p.kf || 0) * 1.4 + (p.ks || 0) * 1.2) return crest; // (its own ground holds it out, or no flood comes so high)
  for (const way of [-1, 1]) for (let n = 1, i; (i = p.ix + way * n) >= 0 && i < r.length; n += n < 3 ? 1 : 4) {
    const q = r[i], dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz) || 1, up = q.lvl - p.lvl; if (d >= q.reach || Math.abs(up) > 0.4 || q.fall) break;
    // (bankCrest, walked from the bank's end, where it is highest: most are given up at the first step or two)
    let c = -1e9, s = 1.5; const edge = d - q.w * 0.85, top = crest + up - 0.01; while (s < edge) s += s < 30 ? 1.8 : 3;
    for (s -= s <= 30 ? 1.8 : 3; s > 1 && c < top; s -= s <= 30 ? 1.8 : 3) { c = Math.max(c, height(x + dx / d * s, z + dz / d * s)); if (rq.d < 1e8 && rq.lvl < q.lvl - 0.4) c = 1e9; }
    if (c < top) { crest = Math.max(h, c - up); if (crest <= Math.max(h, p.lvl) + 0.005) return crest; }
  }
  return crest;
}
// Water out past the banks: the highest stage of any reach whose water can get here, over the
// ground in between, within its reach. A reach never spreads over ground that belongs to a lower
// one (the next meander loop down, a lower stream): there the lower water is what you'd find.
// The drawn water (water.js) applies the same rule vertex by vertex.
// spillCands: the reaches whose water could come out to (x, z) at all, as they are whatever the flood (each
// one's crest of bank between, worked out the first time it is wanted); spillFrom: with the flood on them, the
// highest whose water gets over its bank to here.
const SPILL = [];
function spillCands(x, z, nLvl) {
  const a = segHash && segHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return null;
  const out = [];
  for (const s of a) {
    if (s.cut && (x - s.cut[0]) * s.cut[2] + (z - s.cut[1]) * s.cut[3] > 0 || s.cut0 && (x - s.cut0[0]) * s.cut0[2] + (z - s.cut0[1]) * s.cut0[3] > 0) continue; // past a lip, or behind a start
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1, L = Math.sqrt(L2);
    const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    const w = lerp(s.wa, s.wb, t), cx = s.ax + vx * t, cz = s.az + vz * t, dc = Math.hypot(x - cx, z - cz);
    if (dc >= lerp(s.ra, s.rb, t)) continue;
    // (under a fall the water is the pool's: the falling sheet itself isn't water you stand in)
    const lvl = s.fall ? s.lb : lerp(s.la, s.lb, t);
    if (nLvl < lvl - 0.4) continue; // the ground here belongs to lower water
    out.push({ s, t, L, w, cx, cz, lvl, kf: s.fall ? s.kfb : lerp(s.kfa, s.kfb, t), ks: s.fall ? s.ksb : lerp(s.ksa, s.ksb, t), kd: s.fall ? s.kdb : lerp(s.kda, s.kdb, t), along: s.along + t * L, crest: undefined });
  }
  return out;
}
function spillFrom(o, F) {
  if (!o.spill) return null;
  SPILL.length = 0;
  for (const q of o.spill) {
    const stage = q.lvl + riseAt(q.s.ri, q.s.i, q.s.fall ? 1 : q.t, q.kf, q.ks, q.kd, F);
    if (o.h >= stage - 0.03) continue;
    SPILL.push({ stage, lvl: q.lvl, cx: q.cx, cz: q.cz, w: q.w, s: q.s, L: q.L, t: q.t, q });
  }
  SPILL.sort((p, q) => q.stage - p.stage);
  for (const c of SPILL) { if (c.q.crest === undefined) c.q.crest = bankCrest(o.x, o.z, c.cx, c.cz, c.w, c.lvl); if (c.q.crest < c.stage) return c; }
  return null;
}
// The water as the things floating in it feel it (game/collapse.js, debris.js, floodwreck.js): what waterAt
// gives, on a half-metre lattice, the part of it that doesn't change with the flood (the lake or quarry, the
// nearest reach, the ground, the banks between) kept for each point once worked out, and the flood as it stands
// now put on it each time. Hundreds of pieces of a wreck ask every step, mostly of the same few places. Kept
// until the ground changes (forgetGround: a slide, a crack). What you stand in and drink from (the player,
// waterAt itself) is never taken from here.
const WN = new Map(); let wnN = 0; // (chunk square -> its points; as forgetGround keeps them)
export function waterNear(x, z) { const w = waterNearStill(x, z); return loose && loose.list.length ? looseOver(x, z, w) : w; }
function waterNearStill(x, z) {
  const qx = Math.round(x * 2), qz = Math.round(z * 2), k = (qx + 16384) * 32768 + (qz + 16384), tk = (Math.floor(qx / 160) + 512) * 1024 + (Math.floor(qz / 160) + 512);
  let t = WN.get(tk);
  if (t === undefined) { if (wnN >= 60000) { WN.clear(); wnN = 0; } WN.set(tk, (t = new Map())); }
  let o = t.get(k);
  if (o === undefined) { o = waterStatic(qx / 2, qz / 2); t.set(k, o); wnN++; }
  if (ponds.length) {
    const P = pondAt(o.x, o.z);
    if (P) { if (o.hp === undefined) o.hp = height(o.x, o.z); if (o.hp < P.level) { const w = waterFrom(o, W.flood); return w && w.level > P.level ? w : { level: P.level, fx: 0, fz: 0, speed: 0, lake: true, pond: true, beaver: P.beaver, ice: W.ice || 0 }; } }
  }
  return waterFrom(o, W.flood);
}
// (a slide dam's pond, or the creek running into it if that stands higher: in a flood the creek comes in over
// the pond's own level, and it is the creek's water that is drawn there)
export function waterAt(x, z) { const w = waterStill(x, z); return loose && loose.list.length ? looseOver(x, z, w) : w; }
function waterStill(x, z) {
  if (ponds.length) {
    const P = pondAt(x, z);
    if (P && height(x, z) < P.level) { const w = waterAtOwn(x, z); return w && w.level > P.level ? w : { level: P.level, fx: 0, fz: 0, speed: 0, lake: true, pond: true, beaver: P.beaver, ice: W.ice || 0 }; }
  }
  return waterAtOwn(x, z);
}
function waterAtOwn(x, z) { return waterFrom(waterStatic(x, z), W.flood); }
// What the water at a point is that the flood doesn't change: a quarry pond or a lake it is under, or the
// nearest reach (copied out: height() reuses the query), the ground, and the reaches that could spill to it.
function waterStatic(x, z) {
  const o = { x, z, qp: quarryPond(x, z), lake: -1, found: false };
  if (o.qp) return o;
  const lid = lakeAt(x, z);
  if (lid >= 0 && height(x, z) < W.lakes[lid].level) { o.lake = lid; return o; }
  const r = riverQuery(x, z);
  // (far out over a flooded bottomland the nearest-reach hash may find nothing: then only a spill can)
  const found = o.found = r.d < 1e8;
  const fallSeg = found && W.rivers[r.ri]?.[r.i]?.fall, fallB = fallSeg ? W.rivers[r.ri][r.i + 1] : null;
  o.d = r.d; o.w = r.w; o.lvl = !found ? 1e9 : fallB ? fallB.lvl : r.lvl; o.resp = r.resp; o.slope = r.slope; o.steepV = r.steepV; o.fx = r.fx; o.fz = r.fz; o.ord = r.ord; o.pool = r.pool; o.ri = r.ri; o.ii = r.i; o.bt = fallB ? 1 : r.t;
  o.kf = fallB ? fallB.kf : r.kf; o.ks = fallB ? fallB.ks : r.ks; o.kd = fallB ? fallB.kd : r.kd;
  o.still = found ? plungeStill(x, z) : 1;
  o.along = found ? (W.rivers[r.ri]?.[r.i]?.along ?? 0) : 0;
  if (o.d < 1.5) { o.hg = height(x, z); o.ovD = SLO.ovD; o.bar = scour.size > 0 && scourAt(x, z) > 0.05; return o; } // (SLO: what sample() just found of a slide's toe here)
  o.h = height(x, z);
  o.spill = spillCands(x, z, o.lvl);
  return o;
}
// A plunge pool takes the way off the creek: the same water in a bowl two metres deep hardly moves, for all the steep bed
// it falls to and runs out over (the share of the reach's own current at a point: a tenth in the bowl, all of it past the rim, and above the lip)
function plungeStill(x, z) {
  for (const P of plunges) { const dx = x - P.x, dz = z - P.z, R = P.R + 2; if (Math.abs(dx) < R && Math.abs(dz) < R) { const d = Math.hypot(dx, dz); if (d < R && (x - P.lx) * P.dx + (z - P.lz) * P.dz > 0) return 0.1 + 0.9 * smoothstep(P.R * 0.6, R, d); } }
  return 1;
}
// the water at a point (waterStatic's) with the flood F on it
function waterFrom(o, F) {
  const ice = W.ice || 0;
  if (o.qp) return { level: o.qp.level + F.slow * 0.3, fx: 0, fz: 0, speed: 0, lake: true, quarry: true, ice };
  if (o.lake >= 0) return { level: W.lakes[o.lake].level + F.slow * 0.8, fx: 0, fz: 0, speed: 0, lake: true, ice };
  const found = o.found, lvl = o.lvl, ri = o.ri, ii = o.ii;
  const rise = found ? riseAt(ri, ii, o.bt, o.kf, o.ks, o.kd, F) : riseK(o.kf, o.ks, o.kd, F), stage = lvl + rise;
  // (a narrow hollow's banks hold the stage down: the flash off a burn goes by in speed)
  const gush = burnt && found ? gushOf(ri, ii, o.bt, F) : 0, sp = 0.5 + o.slope * 25 + Math.max(0, rise) * 1.4 + gush;
  const rIce = ice * iceOf(o.steepV, o.resp, rise + gush);
  if (o.d < 1.5) {
    const hg = o.hg;
    if (o.pool && hg > stage) return null; // the pond's shore
    if ((o.ovD > 0.3 || o.bar) && hg > stage) return null; // (a slide's toe over the channel: dry ground, a dam)
    return { level: stage, fx: o.fx, fz: o.fz, speed: sp, w: o.w, ord: o.ord, ice: rIce, ri, i: ii, vel: o.pool ? 0.05 : o.still * currentVel(stage - hg, o.steepV, rise + gush) * (1 + gush * 0.35) };
  }
  const h = o.h;
  const c = spillFrom(o, F);
  if (!c) return null;
  // (come over the bank further up the same stream, it has run down behind it to here: it stands no higher than the
  // stream does alongside, and ground over that is dry)
  if (found && c.s.ri === ri && c.stage > stage) { if (h >= stage - 0.03) return null; c.stage = stage; c.lvl = lvl; }
  const S = c.s, own = found && S.ri === ri && Math.abs(S.i - ii) <= 6, out = !found || c.stage - lvl > 0.12 || !own || o.d > 6;
  // (the ice is the reach's own: the drawn sheet out here is that reach's, frozen or open with it)
  const cRise = c.stage - c.lvl, cSlope = lerp(S.sa, S.sb, c.t);
  return { level: c.stage, fx: (S.bx - S.ax) / c.L * 0.3, fz: (S.bz - S.az) / c.L * 0.3, speed: out ? 0.3 : sp, w: c.w, ord: S.ord, ice: ice * iceOf(cSlope, S.resp, cRise), flood: !found || c.stage - lvl > 0.12, ri: S.ri, i: S.i, vel: S.pool ? 0.05 : (o.still ?? 1) * currentVel(c.stage - h, cSlope, cRise) * (out ? 0.3 : 1) };
}
// the nearest reach, without copying (read it at once)
export function riverRaw(x, z) { return riverQuery(x, z); }
// the nearest reach found by the last sample()/height() call (no second search)
export function lastRiver() { return rq; }
// Which water freezes over (0..1 of the season's ice): slow, small water; riffles, the big river and
// a rising flood stay open. The water shader applies the same rule (speed = 0.5 + slope·25 + rise·1.4).
// How fast the water runs (m/s): Manning's equation for a wide channel, v = R^(2/3) √S / n, with the
// depth for R and a rougher bed in the steep, bouldery reaches. A flood deepens it, and so speeds it.
// (The channels are cut to bankfull; ordinary flow runs well below it and slower, a flood at it.)
export function currentVel(depth, slope, rise = 0) {
  const R = Math.max(0.03, depth), S = Math.max(0.0006, slope || 0), n = 0.04 + 0.035 * smoothstep(0.02, 0.1, S);
  return Math.min(5.5, Math.pow(R, 2 / 3) * Math.sqrt(S) / n * (0.55 + 0.45 * smoothstep(0, 1.5, rise)));
}
export function iceOf(slope, resp, rise = 0) {
  const sp = 0.5 + Math.min(3, Math.max(0, slope) * 25) + Math.max(0, rise) * 1.4;
  return (1 - smoothstep(0.55, 0.9, sp)) * (1 - smoothstep(0.7, 0.9, resp));
}
// (b: how much of the ground above here is bare, 0..1 - burned over, or a slide's raw clay. The rain runs straight off
// it, so the stream answers that much to the flash off bare ground, F.bare, instead: game/runoff.js)
export function riseK(kf, ks, kd, F = W.flood, b = 0) { const f = F.fast || 0; return (b > 0 && F.bare > f ? f + (F.bare - f) * b : f) * kf + (F.slow || 0) * ks - (W.drought || 0) * kd; }
let burnt = false; // (is any stream's?)
export function setBurn(max) { burnt = max > 0; W.burnMax = max; }
function gushOf(ri, i, t, F) { const b = burnOf(ri, i, t); return b > 0 ? b * Math.max(0, riseAt(ri, i, t, 1, 0, 0, F)) * 1.1 : 0; }
function burnOf(ri, i, t) { const r = W.rivers[ri], a = r[i]?.bg || 0, b = r[i + 1]?.bg ?? a; return a + (b - a) * t; }
// stage rise (m): headwater creeks answer the fast (flash) hydrograph, big rivers the slow flood wave
export function stageRise(resp, F = W.flood) { return (F.fast || 0) * (1 - resp) * 1.8 + (F.slow || 0) * resp * 3.0 - (W.drought || 0) * (1 - resp) * 0.14; }

// where a mouthful of water came from, and how likely it is to make you sick
export function waterSource(x, z, w) {
  const F = W.flood, near = w.lake || w.ri == null ? F : floodAt(w.ri, w.i), high = (near.fast || 0) + (near.slow || 0) + (near.e || 0), dr = W.drought || 0;
  let kind = 'creek', risk = 0.1, text = 'Cold creek water.'; const inLake = w.lake && !w.quarry && !w.pond ? lakeAt(x, z) : -1;
  if (w.quarry) { kind = 'quarry'; risk = 0.08; text = 'Deep, still quarry water. It tastes of stone.'; }
  else if (w.beaver) { kind = 'beaver'; risk = 0.45; text = 'Beaver-pond water. Old-timers called what it gives you beaver fever.'; }
  else if (inLake >= 0 && inLake === W.reservoir?.lid) { kind = 'lake'; risk = 0.15; text = 'Lake water, cold a foot down. It tastes faintly of iron and drowned leaves.'; }
  else if (w.lake) { kind = 'pond'; risk = 0.25; text = 'Pond water, warm at the top and green at the edges.'; }
  else {
    const r = riverQuery(x, z), riv = W.rivers[r.ri], head = riv && riv[0];
    if (r.pool) {
      let dam = null, bd = 1e9; for (const d of W.dams || []) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; dam = d; } }
      if (dam && dam.kind === 'beaver') { kind = 'beaver'; risk = 0.45; text = 'Beaver-pond water. Old-timers called what it gives you beaver fever.'; }
      else { kind = 'millpond'; risk = 0.22; text = 'Millpond water, slow and silty.'; }
    } else if (head && head.spring && r.i < 60) { kind = 'spring'; risk = 0.0; text = 'Spring water straight out of the hill: so cold it aches, and clean.'; }
    else if (r.w > 6) { kind = 'river'; risk = 0.2; text = 'Big-river water. It has been past every farm and camp upstream.'; }
    else if (r.w < 1.6 && r.slope > 0.03) { kind = 'brook'; risk = 0.04; text = 'A fast little brook off the high ground. Clear and cold.'; }
  }
  if (w.flood || high > 0.5) { risk += 0.25; text = 'Brown with flood silt, and whatever the flood picked up.'; kind = 'flood'; }
  // (off burned ground it runs black, and it is not fit to drink however fast the creek)
  if (burnt && !w.lake && !w.quarry) { const r = riverQuery(x, z), p = W.rivers[r.ri]?.[r.i]; if (r.d < 1e8 && p && (p.ash || 0) * (0.1 + riseAt(r.ri, r.i, 0, 1, 0, 0, F) * 1.4) > 0.2) { risk += 0.2; kind = 'ash'; text = 'Grey-black with ash off the burn. It tastes of wet char and grits in your teeth.'; } }
  if (dr > 0.4 && kind !== 'spring') { risk += 0.08; text += ' Low and warm in the dry spell.'; }
  return { kind, risk: Math.min(0.8, risk), text };
}

// standing water at normal flow, cheaply (no bank-crest walk): a channel, a lake, a quarry pond, or
// ground below the nearest reach's level within its reach. For whole-map passes (the fuel map).
export function wetAtRest(x, z) {
  if (lakeAt(x, z) >= 0 || quarryPond(x, z)) return true;
  const r = riverQuery(x, z);
  if (r.d > 1e8) return false;
  if (r.d < 1.5) return true;
  const lvl = r.lvl, reach = r.reach, dc = r.d + r.w;
  return dc < reach && height(x, z) < lvl - 0.1;
}
// The spillway of a mill's dam, all that is built, dug and drawn to it (landmarks.js, waterfalls.js, sample() above):
// a notch in the crest `sw` either side, its sill `sill` under the pond, and a plank apron from there down into the
// creek, where its own water begins (`foot` m on). at(a): how high the planks are over the tailwater, a m on from the crest.
export function spillway(f) {
  const hw = Math.max(0.35, f.w * 0.95), drop = f.top - f.bottom, sill = 0.14, z0 = 0.15, foot = Math.max(1.9, Math.hypot(f.x2 - f.x, f.z2 - f.z) + 0.35), y0 = drop - sill, y1 = -0.25;
  return { hw, sw: hw + 0.12, drop, sill, z0, foot, y0, y1, at: (a) => (a <= z0 ? y0 : y0 + (y1 - y0) * Math.min(1, (a - z0) / (foot - z0))) };
}
export function nearestWaterDist(x, z) {
  if (lakeAt(x, z) >= 0 || quarryPond(x, z)) return 0;
  return riverQuery(x, z).d;
}

export function clearing(x, z) {
  for (const P of pads) { const dx = x - P.x, dz = z - P.z, rr = P.r + 3; if (dx * dx + dz * dz < rr * rr) return 2; }
  for (const M of mines) { const dx = x - M.x, dz = z - M.z, u = dx * M.ux + dz * M.uz, v = Math.abs(-dx * M.uz + dz * M.ux); if (u > -3 && u < 7 && v < 4) return 2; if (u > -3 && u < M.L + 12 && v < 4 + Math.max(0, u - 6) * 0.32 + 4) return 1; }
  // (along a mill's dam: no rock stands through it, and no limb reaches over the walk on it)
  for (const S of spills) { const dx = x - S.x, dz = z - S.z; if (Math.abs(dx * S.dx + dz * S.dz) < 6.5 && Math.abs(-dx * S.dz + dz * S.dx) < S.span) return 2; }
  if (footHash) {
    const a = footHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
    if (a) for (const f of a) { const dx = x - f[0], dz = z - f[1], lx = dx * f[4] + dz * f[5], lz = -dx * f[5] + dz * f[4]; if (Math.abs(lx) < f[2] && Math.abs(lz) < f[3]) return 2; }
  }
  return 0;
}
// inside a building's footprint (not merely on its levelled pad)
export function inFootprint(x, z) {
  if (!footHash) return false;
  const a = footHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (a) for (const f of a) { const dx = x - f[0], dz = z - f[1], lx = dx * f[4] + dz * f[5], lz = -dx * f[5] + dz * f[4]; if (Math.abs(lx) < f[2] && Math.abs(lz) < f[3]) return true; }
  return false;
}
// Building footprints (rooms, walls, solid structures), sent once the buildings are laid out
// (landmarks.js, on the main thread): nothing grows or lies inside one, even where a building
// stands past the edge of its levelled pad. [x, z, hx, hz, cos, sin], with a margin.
let footHash = null;
export function setFootprints(list) {
  footHash = new Map(); forgetGround();
  for (const f of list) {
    const r = Math.hypot(f[2], f[3]);
    for (let cx = Math.floor((f[0] - r) / SH); cx <= Math.floor((f[0] + r) / SH); cx++)
      for (let cz = Math.floor((f[1] - r) / SH); cz <= Math.floor((f[1] + r) / SH); cz++) {
        const k = cx * 100003 + cz; let a = footHash.get(k); if (!a) footHash.set(k, (a = [])); a.push(f);
      }
  }
}

// how far off the power line's middle a point is (m), or 99: the woods under it are kept cut
export function powerDist(x, z) {
  const L = W.power?.pts; if (!L) return 99; let d = 99;
  for (let i = 0; i < L.length - 1; i++) { const a = L[i], vx = L[i + 1].x - a.x, vz = L[i + 1].z - a.z, t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz), 0, 1); d = Math.min(d, Math.hypot(x - a.x - vx * t, z - a.z - vz * t)); }
  return d;
}
export function forestDensity(x, z) {
  const k = cellIndex(x, z);
  const elev = (W.H[k] - lo) / (hi - lo);
  // stands shift from dense pole timber to open old woods across a few hundred metres
  const d = 0.8 + 0.42 * nD(x * 0.006, z * 0.006);
  const meadow = smoothstep(0.5, 0.68, nD(x * 0.003 + 50, z * 0.003 - 20)) * 0.8;
  const bald = smoothstep(0.86, 0.95, elev) * smoothstep(0, 8, W.tpi[k]);
  // the old fields round a homeplace or a camp, growing back the longer it has stood empty (fieldAt)
  const F = fieldAt(x, z), field = F.f * (1 - 0.7 * smoothstep(0.6, 1.0, F.age) * smoothstep(0.15, 0.6, F.f));
  // natural glades (old blowdowns, wet seeps, rock flats) and the open oak woods of dry ridges
  const glade = smoothstep(0.6, 0.74, nC(x * 0.011 + 7, z * 0.011 - 3)) * 0.85;
  const dryRidge = smoothstep(4, 14, W.tpi[k]) * (1 - W.moist[k]) * 0.4;
  const open = W.open ? W.open[k] / 255 : 0; // beaver meadows and heath sods
  // a rock overlook: bare ledge rock at the rim, nothing growing on it but a few stunted things (the trees
  // below the drop stand under your eye: navigation's canopy reads this too, so what you see is what is drawn)
  let ledge = 0;
  for (const P of overlookPads) { const dd = Math.hypot(x - P.x, z - P.z); if (dd < 34) ledge = Math.max(ledge, 1 - smoothstep(14, 34, dd)); }
  return clamp(d * (1 - meadow) * (1 - bald) * (1 - field * 0.85) * (1 - glade) * (1 - dryRidge) * (1 - open * 0.92) * (1 - ledge * 0.95) * (W.power ? 0.06 + 0.94 * smoothstep(7, 12, powerDist(x, z)) : 1), 0, 1);
}

// How much of a cleared field (0..1) a point lies in, and how long that field has been let go: the
// age of the homeplace or camp it belonged to (its decay, landmarks.js ageFor: 0.35 a field mown within
// living memory .. 1 one abandoned before the war). Both threads have the ages (setSiteAges) before any
// chunk is built. Old fields go back to woods in order: broomsedge and blackberry, then sumac and red
// cedar, then a crowded stand of young tulip poplar (chunkWorker).
export function fieldAt(x, z) {
  let f = 0, age = 0.6, P0 = null, dd0 = 0;
  for (const P of fieldPads) {
    if (Math.abs(x - P.x) > 140 || Math.abs(z - P.z) > 140) continue; // (no field reaches farther)
    const dd = Math.hypot(x - P.x, z - P.z);
    let v;
    if (P.kind === 'shack' || P.kind === 'schoolhouse') v = (1 - smoothstep(10, 30, dd)) * 0.6;
    else if (P.kind === 'factory') v = (1 - smoothstep(16, 42, dd)) * 0.7; // (its yard, cinders and brickbats: slow to go back)
    else { const big = P.kind !== 'homestead' && P.kind !== 'tobaccobarn'; v = (1 - smoothstep(big ? 60 : 28, big ? 140 : 70, dd)) * (P.kind === 'ghosttown' ? 0.7 : 1); }
    if (v > f) { f = v; age = P.kind === 'town' ? 0.15 : P.age ?? 0.6; P0 = P; dd0 = dd; }
  }
  _field.f = f; _field.age = age; _field.P = P0; _field.d = dd0;
  return _field;
}
const _field = { f: 0, age: 0, P: null, d: 0 };
export function setSiteAges(ages) { for (let i = 0; i < pads.length; i++) pads[i].age = ages[i] ?? 0.6; forgetGround(); }

export function rockAt(x, z, h) { return GEO.classAt(x, z, h); }
export function kindAt(x, z, h) { return GEO.kindAt(x, z, h); }
export function rockName(x, z, h = height(x, z)) { return KINDS[GEO.kindAt(x, z, h)][0]; }
// the opening of a cave: ground-mesh triangles here are left out so the passage can be seen into
export function caveHole(x, z) {
  // a tunnel's mouth: the face of the hill is open over the portal's arch
  for (const P of portals) { const dx = x - P.x, dz = z - P.z, u = dx * P.ux + dz * P.uz, v = -dx * P.uz + dz * P.ux; if (u > -1.0 && u < 3.2 && Math.abs(v) < 2.7) return true; }
  // a mine's portal, in the face its bench was cut back to
  for (const M of mines) { const dx = x - M.x, dz = z - M.z, u = -dx * M.ux - dz * M.uz, v = -dx * M.uz + dz * M.ux; if (u > -1.6 && u < 2.9 && Math.abs(v) < 2.5) return true; }
  for (const C of caveCuts) {
    if (C.shelter) continue;
    const dx = x - C.x, dz = z - C.z, u = dx * C.ux + dz * C.uz, v = -dx * C.uz + dz * C.ux;
    if (u > -1.4 && u < 6.6 && Math.abs(v) < 3.3) return true;
  }
  return false;
}
// distance to the nearest game trail (m), or 99
export function trailDist(x, z) {
  const a = trailHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return 99;
  let best = 99;
  for (const s of a) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - s.ax) * vx + (z - s.az) * vz) / L2, 0, 1);
    best = Math.min(best, Math.hypot(x - s.ax - vx * t, z - s.az - vz * t));
  }
  return best;
}
// the same, with which side of the trail it is on (its sign): it runs evenly through nought across the tread, so
// a line far narrower than the ground's lattice can be drawn from it
export function trailSide(x, z) {
  const a = trailHash.get(Math.floor(x / SH) * 100003 + Math.floor(z / SH));
  if (!a) return 99;
  let best = 99, side = 1;
  for (const s of a) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1, px = x - s.ax, pz = z - s.az;
    const t = clamp((px * vx + pz * vz) / L2, 0, 1), d = Math.hypot(px - vx * t, pz - vz * t);
    if (d < best) { best = d; side = vx * pz - vz * px < 0 ? -1 : 1; }
  }
  return best * side;
}
export function openAt(x, z) { return W.open ? W.open[cellIndex(x, z)] / 255 : 0; }
export function moistureAt(info, northness) { return clamp(info.moist + northness * 0.22, 0, 1); }
export function inWorld(x, z) { return Math.abs(x) < HALF - 10 && Math.abs(z) < HALF - 10; }
export function site(kind) { return W.sites.find((s) => s.kind === kind); }
