// Web Worker: builds terrain + an ecologically placed forest for each chunk, off the main thread.
// Every plant's position comes from site conditions — moisture, slope, aspect, elevation, light gaps —
// so species sort themselves into coves, flanks, ridgetops and creek banks the way a real forest does.
import { setCracks } from './worldgen.js';
import { W as WORLD, CHUNK, SEG, setFootprints, setSiteAges, setSlides, setScour, useScour, scourNode, scourAt, slidesAll, liveSlides, useLiveSlides, fieldAt, sample, clearing, forestDensity, powerDist, noiseD, noiseC, HALF, moistureAt, initWorld, openAt, rockAt, ROCK, GEO as STRATA, kindAt, KIND, KINDS, caveHole, trailDist, trailSide, drainDist, coalAt, inFootprint } from './worldgen.js';
import { mulberry32, smoothstep, clamp } from '../util/noise.js';
import { ALL_TYPES, CANOPY, TREES, ROCKS, TRUNK_R } from './floraDefs.js';
import { waterAt as forageWater, riverRaw as forageReach, groundAt } from './worldgen.js';
import { SETTLE, settle } from './settle.js';
import { TOPPED, WOODEN, rockTop } from './rocktops.js';
import { layWater } from './waterlay.js';
let GEO = null; // (the models whose tops are ground: chunks.js sends them)

const info = {};

// the colour of each kind of rock (geology.js), and what it does to the grey a loose stone is modelled in
const ROCK_COL = KINDS.map((k) => k[1]), ROCK_TINT = KINDS.map(([, c]) => c.map((v) => Math.min(1.35, v / 0.62 + 0.03)));
// how a rock breaks is what its boulders look like: beds part into slabs; the old core, with no beds in it, weathers
// round from its joints inward (corestones); sandstone and conglomerate come away in blocks
const SLABBY = new Set([KIND.SHALE, KIND.MUDSTONE, KIND.LIMESTONE, KIND.DOLOMITE]), ROUND = new Set([KIND.GRANITE, KIND.GNEISS, KIND.GREENSTONE]);
const stoneOf = (kind, mossy) => (ROUND.has(kind) ? 'roundrock' : SLABBY.has(kind) && !mossy ? 'slabrock' : mossy ? 'mrock' : 'rock');
// (a creek carries down stones of everything it runs over: some of these are strangers here)
const TOUGH = { [KIND.SHALE]: KIND.SANDSTONE, [KIND.MUDSTONE]: KIND.SANDSTONE, [KIND.COAL]: KIND.CONGLOMERATE };
// (r, 0..1: from how far up the side of the valley. What is soft never gets this far as a boulder)
const carried = (x, z, h, r) => { const k = kindAt(x, z, h + 6 + r * 80); return TOUGH[k] ?? k; };
// A ledge is still part of the hill: it stands square to the joints, which run with the folds and across them. Its three
// colours are not colours but where it is in the rock (materials.js bedrock draws it from that)
const jointed = (r) => -STRATA.strike + Math.floor(r * 4) * Math.PI / 2 + ((r * 4) % 1 - 0.5) * 0.22;
// (would a rock so far across stand in the water coming down at a waterfall? The fall has long since had it away)
const inFall = (x, z, r) => (WORLD.plunges || []).some((P) => { const dx = x - P.lx, dz = z - P.lz, u = dx * P.dx + dz * P.dz, v = Math.abs(dz * P.dx - dx * P.dz); return u > -r && u < P.land + 2 + r && v < P.w + 0.6 + r; });
const ledge = (B, x, y, z, r, sx, sy, sz, h) => { if (inFall(x, z, sx * 2.2)) return; const c = STRATA.contact(x, z, h); B.outcrop.push(x, y, z, jointed(r), sx, sy, sz, 0, 0, STRATA.fold(x, z), c, c > 0 ? STRATA.mudAt(x, z) : STRATA.coreAt(x, z, h)); };
// (moss greens a round boulder by its tint: it has the one model)
const greened = (tc, mossy) => (mossy ? [tc[0] * 0.72, tc[1] * 0.88, tc[2] * 0.6] : tc);
function terrainColor(x, z, nx, ny, nz, inf, out) {
  const north = -nz;
  const m = moistureAt(inf, north);
  const n1 = noiseD(x * 0.05, z * 0.05), n2 = noiseC(x * 0.21, z * 0.21);
  // leaf litter base: browner when dry, darker and mossier when moist
  let r = 0.44 + n1 * 0.06 + n2 * 0.04 - m * 0.12, g = 0.34 + n1 * 0.05 - m * 0.04, b = 0.22 - m * 0.06;
  const meadow = 1 - forestDensity(x, z);
  r += meadow * 0.06; g += meadow * 0.11; b += meadow * 0.03;
  // bare rock on steep ground, coloured by the bed it belongs to
  const steep = smoothstep(0.82, 0.6, ny);
  if (steep > 0) {
    const rc = ROCK_COL[kindAt(x, z, inf.h)];
    r += (rc[0] - r) * steep; g += (rc[1] - g) * steep; b += (rc[2] - b) * steep;
  }
  // a fresh landslide: the raw subsoil the sheet slid off, the colour of what it weathered from (olive-brown
  // on shale, the red-orange clay of the old crystalline rock and of limestone), streaked where it
  // gullied; the scarp a cut bank of the same. It greens and browns over in ten years or so
  const sb = inf.slideBare || 0;
  if (sb > 0) {
    const rk = rockAt(x, z, inf.h - 1.5), streak = noiseD(x * 0.4 + z * 0.08, z * 0.4 - x * 0.08) * 0.05;
    const cc = rk === ROCK.SHALE ? [0.5, 0.39, 0.27] : rk === ROCK.SANDSTONE ? [0.66, 0.5, 0.32] : [0.64, 0.38, 0.22];
    const t = sb * 0.9;
    r += (cc[0] + streak + n2 * 0.04 - r) * t; g += (cc[1] + streak * 0.8 + n2 * 0.03 - g) * t; b += (cc[2] + streak * 0.5 - b) * t;
  }
  // old road: two worn ruts with grass growing down the middle
  // the railroad: grey crushed-stone ballast, darker where cinders from a century of engines lie in it
  const rl = inf.rail || 0;
  if (rl > 0) { const cind = smoothstep(-0.1, 0.5, noiseC(x * 0.21, z * 0.21)) * 0.6, gv = 0.44 + noiseD(x * 2.1, z * 2.1) * 0.05 - cind * 0.14; r += (gv * 1.02 - r) * rl * 0.9; g += (gv * 0.96 - g) * rl * 0.9; b += (gv * 0.88 - b) * rl * 0.9; }
  const rd = inf.road * (1 - rl);
  if (rd > 0) { const rut = 1 - 0.35 * Math.exp(-(((inf.roadD - 0.9) / 0.32) ** 2)) + 0.12 * (1 - smoothstep(0, 0.5, inf.roadD)); r += (0.52 * rut - r) * rd * 0.8; g += (0.42 * rut - g) * rd * 0.8; b += (0.28 * rut - b) * rd * 0.8; }
  // game trails: a narrow tread of packed, bare earth (the line of it is the shader's: materials.js; this is the scuffed ground by it)
  const td = trailDist(x, z);
  if (td < 1.4) { const t = (1 - smoothstep(0.3, 1.4, td)) * 0.3; r += (0.5 - r) * t; g += (0.38 - g) * t; b += (0.26 - b) * t; }
  // the spray of a waterfall keeps the rock and soil round its pool dark and wet
  const sp = inf.spray || 0;
  if (sp > 0) { r += (0.16 - r) * sp * 0.75; g += (0.14 - g) * sp * 0.7; b += (0.11 - b) * sp * 0.7; }
  const w = inf.wet * (1 - (inf.bar || 0) * 0.8) * (1 - (inf.bedrock || 0) * 0.7);
  // a shoal's ledges standing out of the water: wet rock of the bed they belong to
  const bk = inf.bedrock || 0;
  if (bk > 0) { const rc = ROCK_COL[kindAt(x, z, inf.h)]; r += (rc[0] * 0.62 - r) * bk; g += (rc[1] * 0.62 - g) * bk; b += (rc[2] * 0.62 - b) * bk; }
  r += (0.2 - r) * w; g += (0.16 - g) * w; b += (0.12 - b) * w;
  // point bars: washed gravel and sand on the inside of the bends, pale against the dark banks
  const bar = inf.bar || 0;
  if (bar > 0) { const gv = 0.62 + n2 * 0.1 + noiseC(x * 1.3, z * 1.3) * 0.06, t = bar * 0.85; r += (gv - r) * t; g += (gv * 0.93 - g) * t; b += (gv * 0.8 - b) * t; }
  // the coal: where the ground breaks to bare rock, the seam shows as a black band under the sandstone
  if (steep > 0.15) { const dc = coalAt(x, z, inf.h); if (dc < 0.8) { const t = steep * (1 - dc / 0.8) * 0.9; r += (0.07 - r) * t; g += (0.065 - g) * t; b += (0.06 - b) * t; } }
  // a mine's bench and gob pile: slate and bony coal, near black; the red dog where the pile smouldered for years
  const gb = inf.gob || 0;
  if (gb > 0) {
    const red = smoothstep(0.15, 0.45, noiseC(x * 0.09 + 5, z * 0.09 - 3)) * smoothstep(0.7, 1, gb), gv = 0.1 + noiseD(x * 1.7, z * 1.7) * 0.03;
    const cr = gv + red * 0.38, cg = gv * 0.95 + red * 0.12, cb = gv * 0.9 + red * 0.05, t = Math.min(1, gb * 1.2);
    r += (cr - r) * t; g += (cg - g) * t; b += (cb - b) * t;
  }
  // its water, coming out of the hill with iron in it: an orange-stained runnel down to the creek
  const dd = drainDist(x, z);
  if (dd < 1.0) { const t = (1 - smoothstep(0.2, 1.0, dd)) * 0.95; r += (0.6 - r) * t; g += (0.3 - g) * t; b += (0.09 - b) * t; }
  // and the creek below it, its bed coated orange with the iron that settles out
  const am = inf.amd || 0;
  if (am > 0.02 && inf.riverD < 1.0) { const t = Math.min(0.9, am * 1.1) * (1 - smoothstep(-0.2, 1.0, inf.riverD)) ; r += (0.58 - r) * t; g += (0.29 - g) * t; b += (0.1 - b) * t; }
  out[0] = r; out[1] = g; out[2] = b;
}

// how much of a fall of snow can stand on the ground here, 0..1 (game/snowground.js): none in the water or under a roof, nor
// at a cave's mouth; packed down where there is traffic; and it slides off what is steep
function snowHolds(x, z, f, ny, trail) {
  let k = smoothstep(0.4, 3.2, f.riverD) * smoothstep(0.55, 0.82, ny);
  if (k <= 0) return 0;
  k *= (1 - 0.3 * clamp(f.road || 0, 0, 1)) * (0.5 + 0.5 * smoothstep(0.4, 2.2, trail)) * (0.1 + 0.9 * smoothstep(1.6, 4.5, f.railD ?? 99));
  if (inFootprint(x, z)) return 0;
  for (let a = 0; a < 8; a++) {
    const c = Math.cos(a * 0.7854), s = Math.sin(a * 0.7854);
    if (inFootprint(x + c * 1.7, z + s * 1.7) || inFootprint(x + c * 2.5, z + s * 2.5) || caveHole(x + c * 2.4, z + s * 2.4)) return 0; // (the corner past the wall too, or the slope of it would come in through the boards)
  }
  return k;
}

function buildTerrain(cx, cz) {
  const N = SEG + 1;
  const step = CHUNK / SEG;
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const Mx = N + 2;
  const hs = new Float32Array(Mx * Mx);
  const infos = new Array(Mx * Mx);
  for (let j = 0; j < Mx; j++) for (let i = 0; i < Mx; i++) {
    const o = {};
    sample(x0 + (i - 1) * step, z0 + (j - 1) * step, o);
    hs[j * Mx + i] = o.h; infos[j * Mx + i] = o;
  }
  const pos = new Float32Array(N * N * 3), nrm = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), trl = new Float32Array(N * N), way = new Int8Array(N * N * 4), geo = new Float32Array(N * N * 4), snw = new Uint8Array(N * N);
  const c3 = [0, 0, 0];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = (j + 1) * Mx + (i + 1), o = (j * N + i) * 3;
    const x = x0 + i * step, z = z0 + j * step;
    pos[o] = x; pos[o + 1] = hs[k]; pos[o + 2] = z;
    let nx = hs[k - 1] - hs[k + 1], ny = 2 * step, nz = hs[k - Mx] - hs[k + Mx];
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz;
    terrainColor(x, z, nx, ny, nz, infos[k], c3);
    col[o] = c3[0]; col[o + 1] = c3[1]; col[o + 2] = c3[2];
    const td = trailSide(x, z), wo = (j * N + i) * 4;
    snw[j * N + i] = Math.round(snowHolds(x, z, infos[k], ny, Math.abs(td)) * 255);
    trl[j * N + i] = Math.max(infos[k].road || 0, 1 - smoothstep(0.3, 1.3, Math.abs(td)));
    // (for the tread and the wet: how far off the trail and on which side, 4 m full scale; the trees overhead)
    way[wo] = clamp(td / 4, -1, 1) * 127; way[wo + 1] = Math.min(1, Math.abs(td) / 4) * 127; way[wo + 2] = clamp(forestDensity(x, z), 0, 1) * 127;
    // (what lies over the rock, so a bare face there is not drawn as clean stone: spray, raw slide, spoil, ballast, rust)
    const f = infos[k]; way[wo + 3] = clamp(Math.max((f.spray || 0) * 0.75, f.slideBare || 0, f.gob || 0, f.rail || 0, f.road || 0, f.amd || 0, (f.wet || 0) * 0.6), 0, 1) * 127;
    // (the beds under it, all of them broad: the shader finds the one at each pixel's own height, so a contact between two is a line)
    geo[wo] = STRATA.fold(x, z); geo[wo + 1] = STRATA.contact(x, z, hs[k]); geo[wo + 2] = STRATA.mudAt(x, z); geo[wo + 3] = STRATA.coreAt(x, z, hs[k]);
  }
  // leave the ground open over cave mouths
  let hole = null;
  for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
    if (caveHole(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step)) { (hole ||= new Uint8Array(SEG * SEG))[j * SEG + i] = 1; }
  }
  return { pos, nrm, col, hole, trl, way, geo, snw };
}

class Bucket {
  constructor() { this.m = []; this.c = []; this.done = new Set(); } // (done: instances already set to the ground: see settle)
  push(x, y, z, yaw, sx, sy, sz, tx, tz, r, g, b) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.m.push(c * sx, 0, -s * sx, 0, tx * sy, sy, tz * sy, 0, s * sz, 0, c * sz, 0, x, y, z, 1);
    this.c.push(r, g, b);
  }
}

const TREES_SET = new Set(TREES), ROCKS_SET = new Set(ROCKS);
const SPECIES = CANOPY;

// site conditions -> relative suitability of each canopy species.
// Southern Appalachian zonation: cove hardwoods (poplar, beech, hemlock) in sheltered moist hollows,
// oak and pine on dry ridges and south faces, northern hardwoods (birch, beech, maple) up high,
// and red spruce on the highest summits.
function weights(e, x, z, W) {
  const m = e.m, r = e.r, n = e.north, rd = e.riverD, el = e.elev;
  const high = smoothstep(0.68, 0.86, el), north = smoothstep(0.45, 0.75, el) * (1 - high);
  const low = 1 - high;
  W.hemlock = Math.max(0, m * 1.3 + n * 0.6 - r * 0.4 - 0.2) * low;
  W.whitepine = (0.35 + 0.35 * (1 - Math.abs(r - 0.45) * 2)) * (1 - high * 0.8) * (1 - north * 0.5);
  W.pitchpine = (Math.max(0, (r - 0.5) * 3.2) * (1 - m) + (e.slope > 0.8 ? 0.3 : 0)) * low;
  W.poplar = Math.max(0, m * (1 - r) * 1.6 - 0.1) * (1 - smoothstep(0.5, 0.75, el));
  W.oak = (0.45 + 0.7 * (1 - m) * (1 - Math.abs(r - 0.5))) * (1 - high * 0.85);
  W.maple = (0.25 + 0.5 * m * (1 - r * 0.5)) * (1 + north * 0.8);
  W.beech = (Math.max(0, m - 0.3) * 0.9 + Math.max(0, n) * 0.4) * (0.5 + north * 1.5) * (1 - high * 0.6);
  W.birch = (Math.max(0, n) * r * 0.9 + 0.06 + north * 0.7 + high * 0.5);
  W.spruce = high * 3.2 + north * Math.max(0, n) * 0.6;
  W.sycamore = rd < 22 ? 2.2 * (1 - rd / 22) * low : 0;
  // floodplain forest on the flat bottoms of the bigger streams: sycamore, river birch and silver
  // maple; oak and pine give way, hemlock keeps to the ravines
  const fp = e.fp;
  if (fp > 0) {
    W.sycamore += 1.6 * fp; W.birch += 1.0 * fp; W.maple += 0.8 * fp;
    W.oak *= 1 - fp * 0.8; W.pitchpine *= 1 - fp; W.whitepine *= 1 - fp * 0.6; W.hemlock *= 1 - fp * 0.5; W.spruce *= 1 - fp;
  }
  let k = 0;
  for (const s of SPECIES) {
    // groves: each species clumps in its own noise patches
    const g = 0.3 + 1.4 * smoothstep(-0.35, 0.55, noiseD(x * 0.011 + k * 37.1, z * 0.011 - k * 19.3));
    W[s] *= g; k++;
  }
}

function buildChunk(cx, cz) { useScour(false); try { return layChunk(cx, cz); } finally { useScour(true); } } // (laid out as it stood before loose water had been over it, so nothing else moves)
function layChunk(cx, cz) {
  const seed = (cx * 73856093) ^ (cz * 19349663) ^ 0x5bd1e995;
  const rnd = mulberry32(seed);
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const B = {};
  for (const t of ALL_TYPES) B[t] = new Bucket();
  const colliders = [];
  // [x, z, r, kind, y0, y1] — kind 0 solid, 1 slows you; y-range lets you hop low things
  const col = (x, z, r, y0 = NaN, y1 = NaN) => colliders.push(x, z, r, 0, y0, y1);
  const colTop = (x, z, r, y0, y1) => col(x, z, -r, y0, y1); // (of a thing with a top as drawn, rocktops.js: marked by the sign of r, read in chunks.js finalize)
  // a slide that went while you were here: the plants are laid out on the ground as it was (so every one
  // outside the slide keeps its place and its name), then the ground goes and what stood on it with it
  const overlaps = (S) => !(S.x1 < x0 - 12 || S.x0 > x0 + CHUNK + 12 || S.z1 < z0 - 12 || S.z0 > z0 + CHUNK + 12);
  const liveHere = liveSlides().filter(overlaps);
  if (liveHere.length) useLiveSlides(false);
  let terr = buildTerrain(cx, cz);
  const inBounds = (x, z) => Math.abs(x) < HALF + 30 && Math.abs(z) < HALF + 30;

  // the drawn ground (this chunk's lattice): things are set on it, so trunks and stones meet it
  let LP = terr.pos; const NL = SEG + 1, LSP = CHUNK / SEG;
  const latH = (x, z, h) => {
    const gx = (x - x0) / LSP, gz = (z - z0) / LSP, i = Math.floor(gx), j = Math.floor(gz);
    if (i < 0 || j < 0 || i >= SEG || j >= SEG) return h;
    const fx = gx - i, fz = gz - j, Y = (a, b) => LP[((j + b) * NL + i + a) * 3 + 1];
    if (fx + fz < 1) return Y(0, 0) + (Y(1, 0) - Y(0, 0)) * fx + (Y(0, 1) - Y(0, 0)) * fz;
    return Y(1, 1) + (Y(0, 1) - Y(1, 1)) * (1 - fx) + (Y(1, 0) - Y(1, 1)) * (1 - fz);
  };
  const Gd = (xx, zz) => { const g = latH(xx, zz, NaN); return Number.isNaN(g) ? groundAt(xx, zz) : g; }; // (past this chunk: the next one's drawn ground)
  const e = {};
  const eco = (x, z) => {
    const h = sample(x, z, info);
    const hx = sample(x + 1.5, z, null), hz = sample(x, z + 1.5, null);
    const gx = (hx - h) / 1.5, gz = (hz - h) / 1.5;
    const nl = Math.sqrt(gx * gx + gz * gz + 1);
    e.h = latH(x, z, h); e.slope = Math.hypot(gx, gz); e.north = gz / nl; e.gx = gx; e.gz = gz;
    e.fp = info.rw > 2.2 ? (1 - smoothstep(8, 70, info.riverD)) * (1 - smoothstep(0.06, 0.18, Math.hypot(gx, gz))) : 0;
    e.r = info.r; e.riverD = info.riverD; e.road = info.road; e.railD = info.railD ?? 99; e.elev = info.elev; e.rslope = info.rslope || 0; e.rw = info.rw || 0; e.lake = info.lake; e.trail = trailDist(x, z); e.bar = info.bar || 0; e.spray = info.spray || 0;
    e.m = moistureAt(info, e.north);
    e.dens = forestDensity(x, z);
    e.cl = clearing(x, z, info);
    const F = fieldAt(x, z); e.ff = F.f; e.fage = F.age; e.fkind = F.P?.kind;
    // a landslide's chute grows back the way an old field does (raw ground; broomsedge and blackberry;
    // then a crowded stand of tulip poplar and pine, every stem the same age), as long as it has been open
    e.slide = info.slide || 0; e.slideBare = info.slideBare || 0; e.slideZone = info.slideZone || 0; e.slideAge = info.slideAge || 0; e.slideField = false; e.slidePre = info.slidePre || 0;
    if (e.slide > 0.25 && e.slideZone === 1 && e.slideAge < 90) {
      const k = e.slide * (1 - smoothstep(50, 90, e.slideAge));
      if (k > e.ff) { e.ff = k; e.fage = clamp(0.3 + e.slideAge / 100, 0, 1); e.fkind = 'slide'; e.slideField = true; e.dens = Math.min(e.dens, 0.55); }
    }
    return e;
  };
  const W = {};
  // rock occupancy: nothing grows out of the middle of a boulder or a ledge
  const occ = new Map(), OC = 4;
  const occupy = (x, z, r) => {
    for (let i = Math.floor((x - r) / OC); i <= Math.floor((x + r) / OC); i++) for (let j = Math.floor((z - r) / OC); j <= Math.floor((z + r) / OC); j++) {
      const k = i * 7919 + j; let a = occ.get(k); if (!a) occ.set(k, (a = [])); a.push(x, z, r);
    }
  };
  const blocked = (x, z, pad) => {
    const a = occ.get(Math.floor(x / OC) * 7919 + Math.floor(z / OC)); if (!a) return false;
    for (let i = 0; i < a.length; i += 3) { const dx = x - a[i], dz = z - a[i + 1], r = a[i + 2] + pad; if (dx * dx + dz * dz < r * r) return true; }
    return false;
  };

  // (nor through a mill's dam, its apron and its walls)
  for (const D of WORLD.dams || []) {
    if (D.kind !== 'mill' || Math.abs(D.x - x0 - CHUNK / 2) > CHUNK / 2 + 40 || Math.abs(D.z - z0 - CHUNK / 2) > CHUNK / 2 + 40) continue;
    const S = D.w * 0.95 + 1; for (let v = -D.pw - 5; v <= D.pw + 5; v += 0.9) { occupy(D.x - D.dz * v - D.dx * 0.3, D.z + D.dx * v - D.dz * 0.3, 1.1); if (Math.abs(v) < S) for (let a = 1; a < 4.5; a += 0.9) occupy(D.x - D.dz * v + D.dx * a, D.z + D.dx * v + D.dz * a, 0.9); }
  }

  // ---- thickets and rocks.
  // Rhododendron hells choke the creeks of sheltered north-facing coves; mountain laurel
  // (and blueberry) forms the heath of dry ridges and south faces. Moss grows on cove rocks.
  const LS = 3.0;
  const ln = Math.floor(CHUNK / LS);
  for (let j = 0; j < ln; j++) for (let i = 0; i < ln; i++) {
    const x = x0 + (i + rnd()) * LS, z = z0 + (j + rnd()) * LS;
    const rA = rnd(), rB = rnd(), rC = rnd();
    if (!inBounds(x, z)) continue;
    const th = noiseD(x * 0.018 + 11, z * 0.018 - 7);
    const rockiness = noiseC(x * 0.02 - 3, z * 0.02 + 9);
    eco(x, z);
    if (e.road > 0.05 || e.railD < 7.5 || WORLD.power && powerDist(x, z) < 8.5) continue; // (nothing overhangs the railroad: the section gang saw to that)
    // cliff bands: the ground itself is the face wherever it breaks steeper than ~45° (the strata, at
    // full resolution: worldgen sample()), bare rock coloured by its bed; here and there a block juts
    // from it (a fall's amphitheatre is cliff too, though its site is kept clear of everything else)
    // (a slide's scarp is a cut bank in the soil, not a ledge: nothing juts from it)
    if (e.slope > 1.0 && (!e.cl || e.spray > 0.05) && e.riverD > 1 && !(e.slide > 0.1 && e.slideAge < 90) && rC < 0.06 + (e.slope - 1) * 0.07) {
      const sc = 1.3 + rnd() * 1.4;
      rnd(); // (kept: what comes after is drawn from the same run of numbers)
      ledge(B, x, e.h - sc * 0.55, z, rnd(), sc * 1.2, sc * (1.1 + rnd() * 0.6), sc, e.h);
      occupy(x, z, sc * 2.2); // (solid where drawn: chunks.js rockColliders)
      continue;
    }
    // talus: blocks fallen from a cliff lie at its foot (where the ground eases off under a face)
    if (e.slope < 1.0 && e.slope > 0.04 && !e.cl && e.riverD > 1 && rA < 0.4 && !blocked(x, z, 0.6)) {
      const gl = Math.hypot(e.gx, e.gz), up = sample(x + e.gx / gl * 5, z + e.gz / gl * 5, null) - e.h;
      if (up > 5.5) {
        const sc = 0.45 + rnd() * 1.1 * Math.min(1, (up - 5) / 4);
        const rk = kindAt(x, z, e.h + up), wetHere = e.m > 0.5, tc = ROUND.has(rk) ? greened(ROCK_TINT[rk], wetHere) : ROCK_TINT[rk];
        B[stoneOf(rk, wetHere)].push(x, e.h - sc * 0.3, z, rnd() * 6.28, sc * (0.9 + rnd() * 0.4), sc * (0.6 + rnd() * 0.4), sc, 0, 0, tc[0], tc[1], tc[2]);
        occupy(x, z, sc * 1.05);
        continue;
      }
    }
    // creek beds: boulders, more of them where the water runs steep (riffles and cascades)
    if (e.riverD < -0.2 && e.lake < 0 && !blocked(x, z, 0.15) && (!e.cl || e.spray > 0.05) && (e.rw < 6 || e.rslope > 0.02 || e.spray > 0.3) && rA < 0.12 + Math.min(0.5, e.rslope * 18) + e.spray * 0.25) { // (a big river's shoals too; blocks fallen from a fall's ledge)
      const sc = 0.45 + rnd() * (0.6 + Math.min(1, e.rslope * 25));
      const st = Math.min(1, (info.amd || 0) * 1.3); // (coated orange below a mine)
      // (rolled round on the way down, all but the biggest, which the creek has only uncovered)
      const rk = rC < 0.45 ? carried(x, z, e.h, rC / 0.45) : kindAt(x, z, e.h), ms = rB < 0.5 && st < 0.3, tc = ROCK_TINT[rk], g0 = sc < 0.95 || ROUND.has(rk), gt = g0 ? greened(tc, ms) : tc;
      B[g0 ? 'roundrock' : stoneOf(rk, ms)].push(x, e.h - sc * 0.35, z, rnd() * 6.28, sc * (0.9 + rnd() * 0.4), sc * (0.55 + rnd() * 0.3), sc, 0, 0, gt[0] * 0.9 * (1 - st) + st * 1.27, gt[1] * 0.9 * (1 - st) + st * 0.65, gt[2] * 0.9 * (1 - st) + st * 0.31);
      occupy(x, z, sc);
      continue;
    }
    if (e.trail < 2.2) continue; // the animals have broken a way through
    if (th > -0.1) {
      if (e.riverD < 2 || e.cl || e.bar > 0.3) continue;
      if (Math.hypot(latH(x + 0.6, z, e.h) - latH(x - 0.6, z, e.h), latH(x, z + 0.6, e.h) - latH(x, z - 0.6, e.h)) / 1.2 > 1.1) continue; // (not out of a rock face)
      const rhHab = smoothstep(0.42, 0.7, e.m) * (e.riverD < 40 ? 1 : 0.35) * (0.6 + Math.max(0, e.north) * 0.8) * (1 - smoothstep(0.75, 0.9, e.elev) * 0.5);
      const laHab = smoothstep(0.5, 0.72, e.r) * (1 - smoothstep(0.35, 0.6, e.m)) + smoothstep(0.86, 0.95, e.elev) * 0.6; // heath balds up top
      const hab = Math.max(rhHab, laHab);
      if (rA < (th + 0.1) * 2.0 * hab) {
        const rh = rhHab >= laHab;
        const sc = (rh ? 0.9 : 0.75) + rB * 0.7;
        B[rh ? 'rhodo' : 'laurel'].push(x, e.h - 0.2, z, rnd() * 6.28, sc, sc * (0.8 + rnd() * 0.4), sc, 0, 0, 0.88 + rnd() * 0.24, 0.9, 0.82);
        // a woody core you have to go around, and a springy fringe that drags at you
        // a woody core you have to go around (slim, so two shrubs and a trunk don't make a trap),
        // and a springy fringe that drags at you
        // (the core stands as high as the woody stems do: a knee-high laurel is pushed through, not walked round)
        const tall = (rh ? 1.8 : 1.1) * sc;
        if (tall > 1.0) col(x, z, (rh ? 0.7 : 0.55) * sc, e.h - 0.5, e.h + tall * 0.7);
        colliders.push(x, z, (rh ? 1.5 : 1.25) * sc, 1, rh ? 0.6 : 0.4, NaN); // (y0 slot: how hard it drags)
        continue;
      }
    }
    if (rB < 0.04 + Math.max(0, rockiness) * 0.2) {
      if (e.cl === 2 || e.riverD < 0.5 || e.bar > 0.3 || blocked(x, z, 0.3)) continue;
      if (e.slope > 0.75 && rockiness > 0.05 && rC < 0.45 && !e.cl && !(e.slide > 0.1 && e.slideAge < 90)) {
        const sc = 1.1 + rnd() * 1.6;
        // (bedded in the slope across its own width, so the downhill side doesn't float: settle)
        ledge(B, x, e.h - sc * 0.35, z, rnd(), sc, sc * (0.8 + rnd() * 0.5), sc, e.h); rnd();
        occupy(x, z, sc * 2.3);
      } else {
        const big = !e.cl && rnd() < 0.18;
        const sc = big ? 1.5 + rnd() * 2 : 0.3 + rnd() * 0.65;
        const ms = e.m > 0.5 && e.riverD > 1.5, rk = kindAt(x, z, e.h), tc = ROUND.has(rk) ? greened(ROCK_TINT[rk], ms) : ROCK_TINT[rk];
        B[stoneOf(rk, ms)].push(x, e.h - sc * 0.25, z, rnd() * 6.28, sc, sc * (0.6 + rnd() * 0.5), sc * (0.8 + rnd() * 0.4), 0, 0, tc[0] * (0.92 + rnd() * 0.18), tc[1] * 0.98, tc[2] * 0.98);
        occupy(x, z, sc * 1.05);
      }
    }
  }

  // ---- what a slide brought down: trunks with their root plates torn up lying jumbled down the chute and in
  // the toe (grey and rotten as the years go, then gone into the ground), and blocks of the rock it broke out
  const slideDebris = (list) => { for (const S of list) {
    if (S.x1 < x0 - 2 || S.x0 > x0 + CHUNK + 2 || S.z1 < z0 - 2 || S.z0 > z0 + CHUNK + 2 || S.p < 1) continue;
    if (S.age > 70) continue;
    const sr = mulberry32(((S.x * 31 + S.z * 17) | 0) ^ 0x51d3), fresh = 1 - smoothstep(4, 30, S.age);
    const n = Math.round((S.Ls + S.Ld) * S.w / 110);
    for (let q = 0; q < n * 2; q++) {
      // along the fall line, mostly in the toe and the lower chute; across it, within the slide
      const u = S.Ls * 0.45 + sr() * (S.Ls * 0.55 + S.Ld * 0.85), v = (sr() - 0.5) * (u > S.Ls ? S.hwd : S.hw) * 1.5;
      const x = S.x + S.ux * u - S.uz * v, z = S.z + S.uz * u + S.ux * v, ra = sr(), rb = sr(), rc = sr();
      if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK || !inBounds(x, z)) continue;
      const h = latH(x, z, sample(x, z, info));
      if ((info.slide || 0) < 0.4 || info.riverD < 1.5 || blocked(x, z, 0.6)) continue;
      // stone: what broke out of the ledge at the head
      if (ra < 0.35) {
        const sc = 0.4 + rb * 0.9, tc = ROCK_TINT[kindAt(x, z, h + 4)];
        B[S.age > 15 ? 'mrock' : 'rock'].push(x, h - sc * 0.35, z, rc * 6.28, sc * (0.9 + rc * 0.4), sc * (0.6 + rb * 0.3), sc, 0, 0, tc[0], tc[1], tc[2]);
        occupy(x, z, sc * 1.05);
        continue;
      }
      if (q >= n) continue; // (as many trunks as stones and no more)
      // a trunk: pointing on down the slide, give or take, the root plate up the hill. It lies along the fall
      // of the ground under it (sheared to it: the slide's floor is no level place)
      const sc = 0.75 + rc * 0.45, down = Math.atan2(-S.uz, S.ux);
      // the line it lies along: through the ground at its two ends, let down to the lowest of the ground
      // between (half buried in what came down with it in places, rather than bridging a hollow in the air)
      const G = (xx, zz) => { const g = latH(xx, zz, NaN); return Number.isNaN(g) ? groundAt(xx, zz) : g; }; // (past this chunk: the next one's drawn ground)
      const fit = (yaw, l0, l1, rough) => {
        const c = Math.cos(yaw), sn = Math.sin(yaw), ga = G(x + c * l0, z - sn * l0), gb = G(x + c * l1, z - sn * l1), k = (gb - ga) / (l1 - l0);
        if (Math.abs(k) > 0.85) return null;
        let lo = 1e9, hi = -1e9;
        for (let t = 0; t <= 1; t += 0.1) { const l = l0 + (l1 - l0) * t, xx = x + c * l, zz = z - sn * l; if (t > 0.05 && blocked(xx, zz, 0.2)) return null; const d = G(xx, zz) - (ga + k * (l - l0)); lo = Math.min(lo, d); hi = Math.max(hi, d); }
        if (hi - lo > rough) return null; // (too broken for one straight trunk)
        return { c, sn, k, y: ga - k * l0 + lo + 0.15 - h };
      };
      const put = (bk, f, y, r, g, b) => { bk.m.push(f.c * sc, f.k * sc, -f.sn * sc, 0, 0, sc, 0, 0, f.sn * sc, 0, f.c * sc, 0, x, y + f.y, z, 1); bk.c.push(r, g, b); bk.done.add(bk.m.length / 16 - 1); }; // (set to the ground already)
      let f = null;
      if (fresh > 0.3 && ra < 0.35 + 0.4 * fresh) {
        for (let tr = 0; tr < 4 && !f; tr++) f = fit(down + (rb - 0.5) * 1.6 + tr * 0.5 * (tr % 2 ? 1 : -1), 0, 10 * sc, 1.8);
        if (!f) continue;
        put(B.windthrow, f, h - 0.25, 0.9 - S.age * 0.01, 0.86 - S.age * 0.008, 0.82);
        colTop(x, z, 1.5 * sc); occupy(x, z, 1.6 * sc);
        for (let lx = 1.6; lx < 10; lx += 1.1) { const xx = x + f.c * lx * sc, zz = z - f.sn * lx * sc, gy = h + f.y + f.k * lx * sc; colTop(xx, zz, 0.45 * sc, gy - 1, gy + 0.5 + 0.45 * sc); occupy(xx, zz, 0.5 * sc); }
      } else {
        for (let tr = 0; tr < 3 && !f; tr++) f = fit(down + (rb - 0.5) * 2.4 + tr * 0.7, -2.4 * sc, 2.4 * sc, 1.0);
        if (!f) continue;
        put(B.log, f, h + 0.1, 0.78 + fresh * 0.1, 0.8, 0.78);
        for (const lx of [-1.6, -0.55, 0.55, 1.6]) { const gy = h + f.y + f.k * lx * sc; colTop(x + f.c * lx * sc, z - f.sn * lx * sc, 0.4 * sc, gy - 1, gy + 0.15 + 0.36 * sc); }
        occupy(x, z, 1.2 * sc);
      }
    }
  } };
  slideDebris(slidesAll());

  // ---- canopy trees
  const TS = 4.5;
  const tn = Math.floor(CHUNK / TS);
  for (let j = 0; j < tn; j++) for (let i = 0; i < tn; i++) {
    const x = x0 + (i + rnd()) * TS, z = z0 + (j + rnd()) * TS;
    const rA = rnd(), rB = rnd(), rC = rnd(), rD = rnd(), rE = rnd();
    if (!inBounds(x, z)) continue;
    eco(x, z);
    if (e.riverD < 1.2 || e.cl || e.bar > 0.3) continue;
    if (blocked(x, z, 0.8) || e.trail < 1.6 || e.road > 0.05 || e.railD < 8 || WORLD.power && powerDist(x, z) < 8.5) continue; // (the railroad's right-of-way is kept cut back, and the power line's)
    // a fresh toe: half of what rode down on it is flat (slide debris, below), the rest stands askew
    if (e.slideZone === 2 && e.slideBare > 0.2 && noiseD(x * 2.3 + 17, z * 2.3 - 5) < -0.4 + e.slideBare * 1.3) continue;
    const gap = smoothstep(0.55, 0.7, noiseC(x * 0.025 + 11, z * 0.025 - 4)) * 0.85; // treefall gaps
    // beaver meadows: the old pond drowned the trees, which still stand grey and bare
    if (openAt(x, z) > 0.5 && e.riverD < 40 && rA < 0.06) {
      const sc = 0.6 + rE * 0.5;
      B.snag.push(x, e.h - 0.1, z, rnd() * 6.28, sc, sc * (0.8 + rnd() * 0.4), sc, 0, 0, 0.8, 0.78, 0.76);
      col(x, z, 0.45 * sc);
      continue;
    }
    // nothing roots in a bare rock face; ledges and benches above and below it are wooded as usual
    const rocky = e.slope > 1.25 ? 1 : e.slope > 0.95 ? 0.65 : 0;
    // stand age: young pole stands are crowded, old woods are big trees with room between them
    const age = smoothstep(-0.45, 0.45, noiseD(x * 0.007 + 3.3, z * 0.007 + 9.1));
    if (rA > e.dens * (1 - gap) * (1 - rocky) * (1.0 - age * 0.3)) continue;
    let type;
    // an old field: nothing yet in one let go within memory; then pine and young poplar seed in; long
    // abandoned, a crowded pole stand of tulip poplar, every tree the same age
    const old = e.ff > 0.3 ? smoothstep(0.55, 0.8, e.fage) : 1;
    if (e.ff > 0.3 && rA > old * 1.1) continue;
    if (e.ff > 0.3) {
      type = rB < 0.25 + e.fage * 0.5 ? 'poplar' : rB < 0.85 ? 'pitchpine' : 'oak';
      const sc = (0.38 + rE * 0.22) * (0.75 + (e.fage - 0.55) * 1.4);
      const fr = TRUNK_R[type] * sc * 1.35 + 0.1, hc = e.h;
      let gmin = hc; for (let a = 0; a < 6; a++) gmin = Math.min(gmin, latH(x + Math.cos(a * 1.047) * fr, z + Math.sin(a * 1.047) * fr, hc));
      B[type].push(x, Math.min(hc - 0.1, gmin + 0.4 * sc - 0.12), z, rnd() * 6.283, sc, sc * (1.05 + rC * 0.15), sc, 0, 0, 0.95, 0.95, 0.9);
      col(x, z, TRUNK_R[type] * sc * 0.95 + 0.05); occupy(x, z, TRUNK_R[type] * sc * 1.1 + 0.1);
      continue;
    }
    // dead spruce-fir snags stand thick on the highest summits
    if (rD < 0.035 + smoothstep(0.75, 0.9, e.elev) * 0.12) type = 'snag';
    else {
      weights(e, x, z, W);
      let tot = 0; for (const s of SPECIES) tot += W[s];
      let pick = rB * tot;
      type = 'oak';
      for (const s of SPECIES) { pick -= W[s]; if (pick <= 0) { type = s; break; } }
    }
    // the grey ghosts: American chestnut was a quarter of these oak woods till the blight, ninety years
    // gone. A few of the dead stems still stand, silvered, and the roots still send up sprouts
    if (type === 'oak' && rD > 0.975 && e.elev < 0.8 && e.m < 0.6) type = 'chestnut';
    let sc = (rC < 0.13 ? 0.42 + rE * 0.2 : rC > 0.95 - age * 0.15 ? 1.2 + rE * 0.28 : 0.66 + rE * 0.4) * (0.78 + age * 0.34);
    if (type === 'snag') sc = 0.7 + rE * 0.5;
    if (type === 'chestnut') sc = 0.8 + rE * 0.35;
    // wind and thin soil keep trees short on high, exposed ridges
    sc *= 1 - 0.32 * smoothstep(0.62, 0.95, e.elev) * smoothstep(0.45, 0.8, e.r);
    // growth form from the light the tree grew up in: open ground, edges and creek banks
    // grow wide low-limbed trees; closed forest grows tall clear boles
    const base = type;
    const light = (1 - e.dens) * 1.6 + gap * 0.8 + (e.riverD < 12 ? 0.35 : 0) + (sc < 0.6 ? -0.3 : 0);
    if (type !== 'snag' && type !== 'chestnut' && rnd() < light) type += '_o';
    const yaw = rnd() * 6.283;
    let tx = (rnd() - 0.5) * 0.07, tz = (rnd() - 0.5) * 0.07;
    // the drunken forest: trees that rode a slide's toe down stand at all angles, and straighten only as
    // they grow on (the lean stays in the butt for a century)
    if (e.slideZone === 2 && e.slide > 0.3) {
      const lean = (0.26 - 0.18 * smoothstep(10, 120, e.slideAge)) * e.slide, a = noiseD(x * 1.7 - 3, z * 1.7 + 11) * 6.28;
      tx += Math.cos(a) * lean; tz += Math.sin(a) * lean;
    }
    // a hollow about to go: the trees on the sheet lean out downhill, the roots starting to let go
    if (e.slidePre > 0.2) { const gl = Math.hypot(e.gx || 0, e.gz || 0) || 1, lean = 0.11 * e.slidePre * (0.7 + 0.6 * rnd()); tx += -(e.gx || 0) / gl * lean; tz += -(e.gz || 0) / gl * lean; }
    // tints: a late-summer canopy just starting to turn
    const br = 0.86 + rnd() * 0.28;
    let cr = br, cg = br, cb = br * 0.95;
    if (base === 'maple' && rnd() < 0.3) { cr *= 1.3; cg *= 1.05; cb *= 0.8; }
    if ((base === 'poplar' || base === 'birch' || base === 'beech') && rnd() < 0.4) { cr *= 1.18; cg *= 1.12; cb *= 0.75; }
    if (base === 'hemlock' || base === 'whitepine' || base === 'spruce') { cr *= 0.92; cg *= 0.95; }
    const sy = sc * (0.92 + rnd() * 0.18);
    // crowns are not all the same width
    const sx = sc * (0.88 + rnd() * 0.24), sz = sc * (0.88 + rnd() * 0.24);
    // set down so the foot of the trunk (0.4 below the model's origin) meets the lowest drawn ground
    // under it: on a slope the downhill side doesn't stand off the ground (the uphill side is buried)
    const fr = TRUNK_R[base] * sc * 1.35 + 0.1, hc = e.h;
    let gmin = hc; for (let a = 0; a < 6; a++) gmin = Math.min(gmin, latH(x + Math.cos(a * 1.047) * fr, z + Math.sin(a * 1.047) * fr, hc));
    B[type].push(x, Math.min(hc - 0.1, gmin + 0.4 * sy - 0.12), z, yaw, sx, sy, sz, tx, tz, cr, cg, cb);
    // a bear has climbed this beech for the nuts, and the scars of its claws have grown dark into the bark
    if (base === 'beech' && sc > 0.7 && noiseD(x * 0.004 + 61, z * 0.004 - 23) > -0.1 && rnd() < 0.16) B[type === 'beech_o' ? 'claws_o' : 'claws'].push(x, Math.min(hc - 0.1, gmin + 0.4 * sy - 0.12), z, yaw, sx, sy, sz, tx, tz, 1, 1, 1);
    if (base === 'chestnut') for (let k = 0; k < 4; k++) { const a = rnd() * 6.28, r = 1.0 + rnd() * 1.4, ss = 0.45 + rnd() * 0.4; B.sapling.push(x + Math.cos(a) * r, latH(x + Math.cos(a) * r, z + Math.sin(a) * r, hc) - 0.1, z + Math.sin(a) * r, rnd() * 6.28, ss, ss * 1.1, ss, 0, 0, 1, 1, 0.92); }
    col(x, z, TRUNK_R[base] * sc * 0.95 + 0.05);
    occupy(x, z, TRUNK_R[base] * sc * 1.1 + 0.1); // (a trunk: nothing lies through it)
  }

  // ---- understory and herb layer
  const DS = 1.6;
  const dn = Math.floor(CHUNK / DS);
  for (let j = 0; j < dn; j++) for (let i = 0; i < dn; i++) {
    const x = x0 + (i + rnd()) * DS, z = z0 + (j + rnd()) * DS;
    const rA = rnd(), rB = rnd(), rC = rnd();
    if (!inBounds(x, z)) continue;
    eco(x, z);
    // (nothing roots in a bare rock face, and the section gang keeps the track bed clear: the crib weeds are
    // their own rule, buildRailroad)
    if (e.riverD < 0.3 || e.cl === 2 || e.road > 0.35 || e.bar > 0.3 || e.slope > 1.1 || e.railD < 3.2) continue;
    if (e.slideBare > 0.3 && rA < e.slideBare * 1.05) { // (a fresh slide: raw earth, the odd stone and broken limb)
      if (rB < 0.04) B.pebbles.push(x, e.h, z, rnd() * 6.28, 0.8 + rC, 1, 0.8 + rC, 0, 0, 1, 0.95, 0.9);
      else if (rB < 0.07 && e.slideZone === 2) B.branchfall.push(x, e.h, z, rnd() * 6.28, 0.8 + rC * 0.6, 1, 0.8 + rC * 0.6, 0, 0, 1, 1, 1);
      continue;
    }
    if (info.gob > 0.3) { // (a gob pile: bare, a scrub birch or a sumac here and there, broomsedge in its gullies)
      if (rA < 0.03) B.sapling.push(x, e.h - 0.1, z, rnd() * 6.28, 0.6 + rB * 0.6, 0.7 + rB * 0.8, 0.6 + rB * 0.6, 0, 0, 1, 1, 0.9);
      else if (rA < 0.05) B.sumac.push(x, e.h - 0.05, z, rnd() * 6.28, 0.7, 0.7, 0.7, 0, 0, 1, 1, 1);
      else if (rA < 0.1) B.broomsedge.push(x, e.h - 0.04, z, rnd() * 6.28, 0.8, 0.7, 0.8, 0, 0, 1, 1, 1);
      continue;
    }
    { const hc = e.h, fs = Math.hypot(latH(x + 0.6, z, hc) - latH(x - 0.6, z, hc), latH(x, z + 0.6, hc) - latH(x, z - 0.6, hc)) / 1.2; if (fs > 1.1) continue; } // (the drawn ground's own slope here: what it would stand out of)
    const h = e.h, yaw = rnd() * 6.28;
    // a buck's rub line along a trail at the edge of the woods, and his scrapes on the trail itself (the
    // rut: a scrape is kept open through autumn and winter; rubs stand for years)
    const rubLine = noiseD(x * 0.02 + 211, z * 0.02 - 97);
    if (rubLine > 0.3 && e.dens > 0.3 && e.dens < 0.9 && !e.cl && e.ff < 0.5 && !blocked(x, z, 0.3)) {
      if (e.trail > 1.1 && e.trail < 3.6 && rA < 0.06) { const ss = 0.85 + rB * 0.35; B.rub.push(x, h - 0.03, z, yaw, ss, ss, ss, 0, 0, 1, 1, 1); continue; }
      if (e.trail < 1.2 && rA < 0.012) { B.scrape.push(x, h, z, yaw, 1, 1, 1, 0, 0, 1, 1, 1); continue; }
    }
    if (blocked(x, z, 0.1) || e.trail < 0.9) continue; // nothing grows in the tread
    // where a flock of turkeys has worked the leaves for acorns (dry oak woods)
    if (e.r > 0.42 && e.m < 0.6 && e.dens > 0.4 && e.ff < 0.3 && noiseD(x * 0.012 - 41, z * 0.012 + 77) > 0.25 && rA < 0.006 && e.slope < 0.5) { B.scratching.push(x, h, z, yaw, 1, 1, 1, 0, 0, 1, 1, 1); continue; }
    const tint = 0.85 + rC * 0.3;
    const s1 = 0.75 + rB * 0.5;
    if (e.riverD < 2.8) {
      if (rA < 0.5) B.reeds.push(x, h - 0.05, z, yaw, 0.8 + rB * 0.6, 0.7 + rB * 0.7, 0.8 + rB * 0.6, 0, 0, tint, tint, tint * 0.9);
      else if (rA < 0.7) B.pebbles.push(x, h, z, yaw, 0.8 + rB, 1, 0.8 + rB, 0, 0, tint, tint, tint);
      else if (rA < 0.85) B.grass.push(x, h - 0.05, z, yaw, s1, s1, s1, 0, 0, tint, tint, tint * 0.9);
      continue;
    }
    // light on the floor: treefall gaps and edges grow brambles and saplings
    const gap = smoothstep(0.5, 0.7, noiseC(x * 0.025 + 11, z * 0.025 - 4));
    // canebrakes on the bottomlands and the banks of the bigger streams
    if (e.fp > 0.35 && noiseD(x * 0.03 + 71, z * 0.03 - 13) > -0.05 && rA < e.fp * 0.55) {
      const cs = 0.8 + rB * 0.5;
      B.cane.push(x, h - 0.05, z, yaw, cs, cs, cs, 0, 0, tint, tint, tint * 0.9);
      if (rB < 0.4) colliders.push(x, z, 1.0, 1, 0.45, NaN); // (a cane brake)
      continue;
    }
    const om = openAt(x, z);
    if (om > 0.35 && e.m > 0.45) {
      // beaver meadow / wet sod: sedge, rushes, blueberry, a few young spruce
      if (rA < 0.45) B.grass.push(x, h - 0.05, z, yaw, s1, 0.9 + rB * 0.7, s1, 0, 0, tint, tint, tint * 0.9);
      else if (rA < 0.62 && e.riverD < 25) B.reeds.push(x, h - 0.05, z, yaw, 0.8 + rB * 0.6, 0.7 + rB * 0.6, 0.8 + rB * 0.6, 0, 0, tint, tint, tint * 0.9);
      else if (rA < 0.76) B.blueberry.push(x, h - 0.05, z, yaw, 0.8 + rB * 0.6, 0.7 + rB * 0.5, 0.8 + rB * 0.6, 0, 0, tint, tint, tint);
      else if (rA < 0.8) B.moss.push(x, h - 0.02, z, yaw, 0.8 + rB, 1, 0.8 + rB, 0, 0, tint, tint, tint);
      continue;
    }
    if (e.ff > 0.3 && e.dens < 0.6) {
      // an old field going back to woods, by how long it has stood: broomsedge and blackberry first,
      // then red cedar and clonal thickets of sumac, then saplings (and the poplar poles: canopy)
      const A = e.fage, early = 1 - smoothstep(0.45, 0.65, A), mid = smoothstep(0.45, 0.65, A) * (1 - smoothstep(0.8, 0.95, A)), late = smoothstep(0.8, 0.95, A);
      const clone = smoothstep(0.1, 0.4, noiseD(x * 0.06 + 13, z * 0.06 - 51));
      let t = rA;
      if ((t -= mid * clone * 0.55 + late * clone * 0.15) < 0) { const ss = 0.75 + rB * 0.5; B.sumac.push(x, h - 0.05, z, yaw, ss, ss * (0.85 + rC * 0.4), ss, 0, 0, tint, tint, tint); colliders.push(x, z, 0.9 * ss, 1, 0.2, NaN); continue; }
      if ((t -= early * 0.012 + mid * 0.06 + late * 0.02) < 0) { const ss = 0.5 + rB * 0.9; B.cedar.push(x, h - 0.1, z, yaw, ss, ss * (0.9 + rC * 0.3), ss, 0, 0, tint, tint, tint); col(x, z, 0.16 * ss + 0.05); continue; }
      if ((t -= early * 0.1 + mid * 0.07 + late * 0.04) < 0) { B.bramble.push(x, h - 0.05, z, yaw, s1, s1, s1, 0, 0, tint, tint, tint); colliders.push(x, z, 1.4 * s1, 1, 0.3, NaN); continue; }
      if ((t -= early * 0.45 + mid * 0.25 + late * 0.05) < 0) { B.broomsedge.push(x, h - 0.04, z, yaw, s1, 0.8 + rB * 0.5, s1, 0, 0, tint, tint, tint); continue; }
      if ((t -= late * 0.18 + mid * 0.03) < 0) { B.sapling.push(x, h - 0.1, z, yaw, 0.7 + rB * 0.8, 0.7 + rB, 0.7 + rB * 0.8, 0, 0, tint, tint, tint); continue; }
      if ((t -= 0.08) < 0) { B.goldenrod.push(x, h - 0.05, z, yaw, 0.8 + rB * 0.5, 0.75 + rB * 0.6, 0.8 + rB * 0.5, 0, 0, tint, tint, tint); continue; }
      if ((t -= 0.04) < 0) { B.aster.push(x, h - 0.03, z, yaw, 0.8, 0.8 + rB * 0.4, 0.8, 0, 0, tint, tint, tint); continue; }
      if ((t -= 0.2 - late * 0.1) < 0) B.grass.push(x, h - 0.05, z, yaw, s1, 0.8 + rB * 0.9, s1, 0, 0, tint, tint, tint * 0.9);
      continue;
    }
    if (e.dens < 0.45) {
      // meadows & old fields, closing in with brambles and young trees at the edges
      const edge = smoothstep(0.15, 0.45, e.dens);
      if (rA < 0.5) B.grass.push(x, h - 0.05, z, yaw, s1, 0.8 + rB * 0.9, s1, 0, 0, tint, tint, tint * 0.9);
      else if (rA < 0.62) B.goldenrod.push(x, h - 0.05, z, yaw, 0.8 + rB * 0.5, 0.75 + rB * 0.6, 0.8 + rB * 0.5, 0, 0, tint, tint, tint);
      else if (rA < 0.7) B.aster.push(x, h - 0.03, z, yaw, 0.8 + rB * 0.6, 0.8 + rB * 0.5, 0.8 + rB * 0.6, 0, 0, tint, tint, tint);
      else if (rA < 0.7 + 0.08 * edge + 0.02) { B.bramble.push(x, h - 0.05, z, yaw, s1, s1, s1, 0, 0, tint, tint, tint); colliders.push(x, z, 1.4 * s1, 1, 0.3, NaN); }
      else if (rA < 0.8) B.blueberry.push(x, h - 0.05, z, yaw, 0.7 + rB * 0.6, 0.7 + rB * 0.5, 0.7 + rB * 0.6, 0, 0, tint, tint, tint);
      else if (rA < 0.8 + 0.06 * edge + 0.01) B.sapling.push(x, h - 0.1, z, yaw, 0.7 + rB * 0.8, 0.6 + rB * 0.9, 0.7 + rB * 0.8, 0, 0, tint, tint, tint);
      continue;
    }
    if (gap > 0.3 && rA < gap * 0.22) {
      if (rB < 0.6) { B.bramble.push(x, h - 0.05, z, yaw, s1, s1, s1, 0, 0, tint, tint, tint); colliders.push(x, z, 1.4 * s1, 1, 0.3, NaN); }
      else B.sapling.push(x, h - 0.1, z, yaw, 0.7 + rB * 0.8, 0.7 + rB, 0.7 + rB * 0.8, 0, 0, tint, tint, tint);
      continue;
    }
    // dry ridge heath: blueberry and huckleberry under the oaks and pines
    if (e.r > 0.55 && e.m < 0.45 && noiseD(x * 0.04 - 9, z * 0.04 + 5) > 0.0 && rA < 0.4) {
      B.blueberry.push(x, h - 0.05, z, yaw, 0.7 + rB * 0.7, 0.7 + rB * 0.5, 0.7 + rB * 0.7, 0, 0, tint, tint, tint);
      continue;
    }
    const m = e.m;
    // herb colonies: mayapple and trillium carpet rich coves, fern glades fill moist flats
    const colony = noiseD(x * 0.05 + 31, z * 0.05 - 17);
    if (m > 0.5 && e.r < 0.5 && colony > 0.4) {
      const ms = 0.6 + rB * 0.35;
      if (rA < 0.28) { B.mayapple.push(x, h - 0.02, z, yaw, ms, ms, ms, 0, 0, tint, tint, tint); continue; }
      if (rA < 0.6) { B.trillium.push(x, h - 0.02, z, yaw, s1, s1, s1, 0, 0, tint, tint, tint); continue; }
    }
    const fernGlade = smoothstep(0.1, 0.45, noiseD(x * 0.03 - 51, z * 0.03 + 23)) * smoothstep(0.35, 0.6, m);
    let t = rA - fernGlade * 0.55;
    if ((t -= 0.13 * m) < 0) B.cfern.push(x, h - 0.05, z, yaw, 0.8 + rB * 0.5, 0.8 + rB * 0.6, 0.8 + rB * 0.5, 0, 0, tint, tint, tint * 0.9);
    else if ((t -= 0.12 + 0.18 * m) < 0) B.fern.push(x, h - 0.05, z, yaw, 0.6 + rB * 0.8, 0.6 + rB * 0.8, 0.6 + rB * 0.8, 0, 0, tint, tint, tint * 0.9);
    else if ((t -= 0.05 + 0.08 * (e.slope > 0.4 ? 1 : 0)) < 0) B.xfern.push(x, h - 0.05, z, yaw, 0.7 + rB * 0.6, 0.7 + rB * 0.6, 0.7 + rB * 0.6, 0, 0, tint, tint, tint);
    else if ((t -= 0.16 * m) < 0) B.moss.push(x, h - 0.02, z, yaw, 0.6 + rB * 1.0, 1, 0.5 + rB * 0.9, 0, 0, tint, tint, tint);
    else if ((t -= 0.03) < 0) B.sapling.push(x, h - 0.1, z, yaw, 0.6 + rB * 0.9, 0.5 + rB * 1.0, 0.6 + rB * 0.9, 0, 0, tint, tint, tint);
    else if ((t -= 0.04) < 0) B.branchfall.push(x, h, z, yaw, 0.8 + rB * 0.6, 1, 0.8 + rB * 0.6, 0, 0, tint, tint, tint);
    else if ((t -= 0.012 * (1 - Math.abs(m - 0.5))) < 0) {
      B.dogwood.push(x, h - 0.1, z, yaw, 0.8 + rB * 0.5, 0.8 + rB * 0.5, 0.8 + rB * 0.5, 0, 0, tint * 1.05, tint, tint * 0.95);
      col(x, z, 0.14);
    } else if ((t -= 0.05) < 0) B.grass.push(x, h - 0.05, z, yaw, 0.5 + rB * 0.5, 0.5 + rB * 0.6, 0.5 + rB * 0.5, 0, 0, tint, tint, tint * 0.9);
  }

  // ---- scattered decor + pickups
  const scatter = (count, fn) => {
    for (let n = 0; n < count; n++) {
      const x = x0 + rnd() * CHUNK, z = z0 + rnd() * CHUNK;
      const ra = rnd(), rb = rnd();
      if (!inBounds(x, z)) continue;
      const h = latH(x, z, sample(x, z, info));
      if (info.riverD < 0.6 || blocked(x, z, 0.4) || trailDist(x, z) < 1.2 || info.road > 0.3 || (info.railD ?? 99) < 3.5) continue;
      if (Math.hypot(latH(x + 0.6, z, h) - latH(x - 0.6, z, h), latH(x, z + 0.6, h) - latH(x, z - 0.6, h)) / 1.2 > 1.0) continue; // (nothing lies on a rock face)
      fn(x, h, z, ra, rb);
    }
  };
  // a trunk lying on the ground: the ground stays under it along its length (not off a ledge or across
  // a gorge, where it would hang in the air)
  // (it lies along the slope as well as across it, settled to it: a straight line from the ground here to the
  // ground at its end, which the ground between keeps close to, and no steeper than a log will lie)
  const lies = (x, z, h, yaw, len) => { const c = Math.cos(yaw), s = Math.sin(yaw), k = (Gd(x + c * len, z - s * len) - h) / len; if (Math.abs(k) > 0.8) return false;
    for (let t = 0.25; t <= 1; t += 0.25) { if (blocked(x + c * len * t, z - s * len * t, 0.3)) return false; // (not through a trunk or a rock)
      if (Math.abs(Gd(x + c * len * t, z - s * len * t) - (h + k * len * t)) > 0.45 + len * t * 0.06) return false; } return true; };
  scatter(7, (x, h, z, a, b) => {
    if ((info.slide || 0) > 0.2) return; // (a slide's own trunks lie on it: slideDebris)
    if (clearing(x, z, info) || forestDensity(x, z) < 0.35) return;
    const sc = 0.7 + a * 0.9;
    const yaw = b * 6.28;
    if (!lies(x, z, h, yaw, 2.4 * sc) || !lies(x, z, h, yaw + Math.PI, 2.4 * sc)) return; // (it lies centred on its spot)
    B.log.push(x, h + 0.15, z, yaw, sc, sc, sc, 0, 0, 0.85 + a * 0.2, 0.85, 0.8);
    const L = settle(B.log, 'log', B.log.m.length / 16 - 1, Gd) || { dy: 0, kx: 0 }; // (along the ground: settle)
    // a fallen trunk blocks your way unless you hop over it
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const lx of [-1.6, -0.55, 0.55, 1.6]) { const y = h + L.dy + L.kx * lx; colTop(x + c * lx * sc, z - s * lx * sc, 0.4 * sc, y - 1, y + 0.15 + 0.36 * sc); }
  });
  // windthrow: an uprooted tree, its root plate stood on edge, the trunk lying downhill
  scatter(2, (x, h, z, a, b) => {
    if (a > 0.6 || (info.slide || 0) > 0.2 || clearing(x, z, info) || forestDensity(x, z) < 0.55) return;
    const sc = 0.8 + a * 0.5, yaw = b * 6.28;
    if (!lies(x, z, h, yaw, 11 * sc)) return;
    B.windthrow.push(x, h - 0.2, z, yaw, sc, sc, sc, 0, 0, 0.9 + a * 0.2, 0.88, 0.84);
    const L = settle(B.windthrow, 'windthrow', B.windthrow.m.length / 16 - 1, Gd) || { dy: 0, kx: 0 };
    const c = Math.cos(yaw), s = Math.sin(yaw);
    colTop(x, z, 1.5 * sc);
    for (let lx = 1.6; lx < 11; lx += 1.1) { const y = h + L.dy + L.kx * lx; colTop(x + c * lx * sc, z - s * lx * sc, 0.45 * sc, y - 1, y + 0.5 + 0.45 * sc - lx * 0.03 * sc); }
  });
  scatter(5, (x, h, z, a, b) => {
    if (clearing(x, z, info)) return;
    B.stump.push(x, h - 0.05, z, b * 6.28, 0.8 + a * 0.6, 0.7 + a, 0.8 + a * 0.6, 0, 0, 0.9, 0.85, 0.8);
    const dy = settle(B.stump, 'stump', B.stump.m.length / 16 - 1, Gd)?.dy || 0; // (its downhill side on the ground)
    colTop(x, z, 0.5 * (0.8 + a * 0.6), h + dy - 1, h + dy + 0.7 * (0.7 + a));
  });
  // the big trees were cut ninety years ago: where a young stand stands now, their sawn stumps are still
  // there, wider than anything growing round them, with the fallers' springboard notches in their sides
  scatter(3, (x, h, z, a, b) => {
    const age = smoothstep(-0.45, 0.45, noiseD(x * 0.007 + 3.3, z * 0.007 + 9.1));
    if (age > 0.4 || a > 0.75 || clearing(x, z, info) || forestDensity(x, z) < 0.5 || fieldAt(x, z).f > 0.2 || blocked(x, z, 1.2)) return;
    const sc = 0.8 + b * 0.5;
    B.oldstump.push(x, h - 0.25 * sc, z, b * 6.28, sc, sc * (0.8 + a * 0.4), sc, 0, 0, 1, 1, 1);
    const dy = settle(B.oldstump, 'oldstump', B.oldstump.m.length / 16 - 1, Gd)?.dy || 0;
    colTop(x, z, 0.85 * sc, h + dy - 1, h + dy + 0.75 * sc); occupy(x, z, 1.0 * sc);
  });
  // a rotten log a bear has ripped open for grubs: summer forage at the edges and in the coves
  scatter(1, (x, h, z, a, b) => {
    if (a > 0.3 || clearing(x, z, info) || forestDensity(x, z) < 0.4 || fieldAt(x, z).f > 0.3) return;
    const yaw = b * 6.28;
    if (!lies(x, z, h, yaw, 2.0) || !lies(x, z, h, yaw + Math.PI, 2.0)) return;
    B.tornlog.push(x, h - 0.05, z, yaw, 1, 1, 1, 0, 0, 1, 1, 1);
    occupy(x, z, 1.6);
  });
  // fallen chestnut: the wood hardly rots, so the grey trunks lie on in the oak woods
  scatter(2, (x, h, z, a, b) => {
    if (a > 0.35 || clearing(x, z, info) || forestDensity(x, z) < 0.4) return;
    sample(x, z, info); if (info.r < 0.4 || info.moist > 0.6) return;
    const sc = 0.9 + a, yaw = b * 6.28;
    if (!lies(x, z, h, yaw, 2.4 * sc) || !lies(x, z, h, yaw + Math.PI, 2.4 * sc)) return;
    B.log.push(x, h + 0.12, z, yaw, sc, sc, sc, 0, 0, 1.5, 1.85, 2.4); // (silvered)
    const L = settle(B.log, 'log', B.log.m.length / 16 - 1, Gd) || { dy: 0, kx: 0 };
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const lx of [-1.6, -0.55, 0.55, 1.6]) { const y = h + L.dy + L.kx * lx; colTop(x + c * lx * sc, z - s * lx * sc, 0.4 * sc, y - 1, y + 0.15 + 0.36 * sc); }
  });
  // beaver work round a pond: gnawed stumps, saplings felled toward the water
  for (const D of WORLD.dams || []) {
    if (D.kind !== 'beaver' || Math.abs(D.x - (x0 + CHUNK / 2)) > CHUNK / 2 + 70 || Math.abs(D.z - (z0 + CHUNK / 2)) > CHUNK / 2 + 70) continue;
    for (let n = 0; n < 60; n++) {
      const x = x0 + rnd() * CHUNK, z = z0 + rnd() * CHUNK, ra = rnd(), rb = rnd();
      if (Math.hypot(x - D.x, z - D.z) > 70 || !inBounds(x, z)) continue;
      const h = latH(x, z, sample(x, z, info));
      if (info.riverD < 0.6 || info.riverD > 14 || blocked(x, z, 0.4) || info.road > 0.3) continue;
      if (ra < 0.5) { const sc = 0.7 + rb * 0.7; B.bvstump.push(x, h - 0.02, z, rb * 6.28, sc, sc, sc, 0, 0, 1, 1, 1); occupy(x, z, 0.3); }
      else if (ra < 0.62) {
        // felled toward the water (down the bank)
        const gx = sample(x + 1, z, null) - sample(x - 1, z, null), gz = sample(x, z + 1, null) - sample(x, z - 1, null), yaw = Math.atan2(gz, -gx) + (rb - 0.5) * 0.6;
        if (lies(x, z, h, yaw, 3.4)) { B.bvlog.push(x, h - 0.03, z, yaw, 1, 1, 1, 0, 0, 1, 1, 1); occupy(x, z, 0.4); }
      }
    }
  }
  // an old homeplace's orchard (a few apple trees left of the rows) and its fields' barbed wire, down in
  // places and grown into the trees, the stones picked off the fields heaped along it
  for (const P of WORLD.pads || []) {
    if (P.kind !== 'homestead' && P.kind !== 'shack') continue;
    const R = P.kind === 'homestead' ? 40 : 22;
    if (Math.abs(P.x - (x0 + CHUNK / 2)) > CHUNK / 2 + R + 10 || Math.abs(P.z - (z0 + CHUNK / 2)) > CHUNK / 2 + R + 10) continue;
    const pr = mulberry32(Math.floor(P.x * 31 + P.z * 17) >>> 0), age = P.age ?? 0.6;
    if (P.kind === 'homestead') {
      const oa = pr() * 6.28, ox = P.x + Math.cos(oa) * (P.r + 12), oz = P.z + Math.sin(oa) * (P.r + 12), ca = Math.cos(oa + 0.3), sa = Math.sin(oa + 0.3);
      for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
        const kr = pr(), ks = pr();
        if (kr < 0.35 + age * 0.35) continue; // (gone: died, fell, shaded out)
        const x = ox + ca * i * 8 - sa * j * 8 + (ks - 0.5), z = oz + sa * i * 8 + ca * j * 8 + (kr - 0.5);
        if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK || !inBounds(x, z)) continue;
        const h = latH(x, z, sample(x, z, info));
        if (info.riverD < 2 || clearing(x, z, info) === 2 || blocked(x, z, 1.0) || info.road > 0.2) continue;
        const sc = 0.85 + ks * 0.4;
        B.apple.push(x, h - 0.1, z, ks * 6.28, sc, sc * (0.9 + kr * 0.2), sc, 0, 0, 1, 1, 1);
        col(x, z, 0.22 * sc + 0.05); occupy(x, z, 0.5);
      }
    }
    // the old shade trees: an oak or a maple left in the yard when the place was cleared, or a poplar come up by
    // the house since nobody kept it cut; big, near, and over the roof (a storm brings them down on it:
    // world/aftermath.js). Their draws come before the fence's, whose count depends on the chunk.
    const nY = P.kind === 'homestead' ? 1 + Math.floor(pr() * 2.2) : pr() < 0.75 ? 1 : 2, yard = [];
    for (let k = 0; k < nY; k++) yard.push([pr() * 6.28, P.kind === 'homestead' ? 8.5 + pr() * 5 : 5.5 + pr() * 2.5, pr(), pr()]);
    for (const [a, dist, ks, kr] of yard) {
      const x = P.x + Math.cos(a) * dist, z = P.z + Math.sin(a) * dist;
      if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK || !inBounds(x, z)) continue;
      const hc = latH(x, z, sample(x, z, info));
      if (info.riverD < 2 || info.road > 0.2 || inFootprint(x, z) || inFootprint(x + 1.2, z) || inFootprint(x - 1.2, z) || inFootprint(x, z + 1.2) || inFootprint(x, z - 1.2) || blocked(x, z, 1.2)) continue;
      const type = ks < 0.45 ? 'oak_o' : ks < 0.75 ? 'maple_o' : 'poplar', base = type.replace('_o', ''), sc = 1.12 + kr * 0.38;
      const fr = TRUNK_R[base] * sc * 1.35 + 0.1; let gmin = hc; for (let q = 0; q < 6; q++) gmin = Math.min(gmin, latH(x + Math.cos(q * 1.047) * fr, z + Math.sin(q * 1.047) * fr, hc));
      B[type].push(x, Math.min(hc - 0.1, gmin + 0.4 * sc - 0.12), z, kr * 6.28, sc, sc, sc, 0, 0, 1, 1, 1);
      col(x, z, TRUNK_R[base] * sc * 0.95 + 0.05); occupy(x, z, TRUNK_R[base] * sc * 1.1 + 0.1);
    }
    // the fence round the fields: posts every 3 m, the wire to the next; whole runs down, here and there
    const Rf = R + 4 + pr() * 8, n = Math.floor((Rf * 6.283) / 3), a0 = pr() * 6.28;
    let prevOk = false;
    for (let k = 0; k <= n; k++) {
      const a = a0 + (k * 3) / Rf, x = P.x + Math.cos(a) * Rf, z = P.z + Math.sin(a) * Rf, kr = pr(), ks = pr();
      const run = noiseD(P.x * 0.1 + k * 0.08, P.z * 0.1) > -0.15 - (1 - age) * 0.4; // (a run still standing)
      if (!run || kr < 0.08) { prevOk = false; continue; }
      if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK || !inBounds(x, z)) { prevOk = true; continue; }
      const h = latH(x, z, sample(x, z, info));
      if (info.riverD < 1.5 || info.road > 0.15 || (info.railD ?? 99) < 5 || clearing(x, z, info) === 2 || blocked(x, z, 0.2)) { prevOk = false; continue; }
      // the next post: is it standing? (the wire runs to it)
      const a2 = a0 + ((k + 1) * 3) / Rf, x2 = P.x + Math.cos(a2) * Rf, z2 = P.z + Math.sin(a2) * Rf;
      const nextOk = noiseD(P.x * 0.1 + (k + 1) * 0.08, P.z * 0.1) > -0.15 - (1 - age) * 0.4 && Math.abs(sample(x2, z2, null) - h) < 1.5;
      const yaw = Math.atan2(-(z2 - z), x2 - x), lean = (ks - 0.5) * 0.25;
      B[nextOk && ks > 0.12 ? 'fencewire' : 'fencepost'].push(x, h - 0.05, z, yaw, 1, 1 + (kr - 0.5) * 0.2, 1, lean, (kr - 0.5) * 0.15, 1, 1, 1);
      col(x, z, 0.1, h - 1, h + 1.3);
      // stones carried off the field and dropped along the fence
      if (kr > 0.9) for (let q = 0; q < 6; q++) { const sx = x + (pr() - 0.5) * 2.2, sz = z + (pr() - 0.5) * 2.2, sc = 0.25 + pr() * 0.3; if (blocked(sx, sz, sc * 0.9)) continue; B.rock.push(sx, latH(sx, sz, h) - sc * 0.25, sz, pr() * 6.28, sc, sc * 0.7, sc, 0, 0, 0.9, 0.88, 0.84); occupy(sx, sz, sc); }
      prevOk = true;
    }
  }
  scatter(16, (x, h, z, a, b) => {
    if (forestDensity(x, z) < 0.4 || clearing(x, z, info) === 2) return;
    B.shroom.push(x, h, z, b * 6.28, 0.7 + a, 0.7 + a, 0.7 + a, 0, 0, 1, 0.95, 0.85);
  });
  // weeds in the ballast: grass in the cribs between the ties, goldenrod and asters on the shoulders,
  // in patches where the section gang hasn't been through in years; sumac and briars at the toe
  if (WORLD.rail) {
    // candidates along the line itself (WORLD: buildChunk has a local W of species weights), a couple to the metre, scattered across the bed and shoulders
    const cand = [];
    for (let i = 0; i < WORLD.rail.length - 1; i++) {
      const a = WORLD.rail[i], b = WORLD.rail[i + 1];
      if (Math.max(a.x, b.x) < x0 - 6 || Math.min(a.x, b.x) > x0 + CHUNK + 6 || Math.max(a.z, b.z) < z0 - 6 || Math.min(a.z, b.z) > z0 + CHUNK + 6) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / L, tz = (b.z - a.z) / L;
      for (let s2 = rnd() * 0.5; s2 < L; s2 += 0.45) { const o = (rnd() * 2 - 1) * 5.5; const x = a.x + tx * s2 + tz * o, z = a.z + tz * s2 - tx * o; if (x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK) cand.push(x, z); }
    }
    for (let n = 0; n < cand.length; n += 2) {
      const x = cand[n], z = cand[n + 1], ra = rnd(), rb = rnd();
      if (!inBounds(x, z)) continue;
      const h0 = sample(x, z, info);
      if (!(info.railD < 5.5) || info.riverD < 1) continue;
      const patch = smoothstep(-0.3, 0.4, noiseD(x * 0.09 + 31, z * 0.09 - 17));
      if (ra > patch * 0.75 + 0.06) continue;
      const h = latH(x, z, h0), yaw = rb * 6.28, tint = 0.86 + rb * 0.28, d = info.railD;
      if (Math.hypot(latH(x + 0.6, z, h) - latH(x - 0.6, z, h), latH(x, z + 0.6, h) - latH(x, z - 0.6, h)) / 1.2 > 1.1) continue; // (not out of a cutting's face)
      // in the cribs, up between the ties: slender tufts that fit the gap, never on a rail
      if (d < 1.9) { if (Math.abs(d - 0.72) > 0.2 && rb < 0.7) B.grass.push(x, h + 0.04, z, yaw, 0.42 + rb * 0.2, 0.7 + rb * 0.8, 0.42 + rb * 0.2, 0, 0, tint, tint * 1.02, tint * 0.85); }
      else if (d < 3.2) { if (rb < 0.55) B.grass.push(x, h - 0.04, z, yaw, 0.9 + rb * 0.5, 1.0 + rb * 0.9, 0.9 + rb * 0.5, 0, 0, tint, tint, tint * 0.9); else if (rb < 0.8) B.goldenrod.push(x, h - 0.05, z, yaw, 0.75, 0.7 + rb * 0.5, 0.75, 0, 0, tint, tint, tint); else B.aster.push(x, h - 0.03, z, yaw, 0.8, 0.8, 0.8, 0, 0, tint, tint, tint); }
      else if (rb < 0.3) { B.bramble.push(x, h - 0.05, z, yaw, 0.8 + rb, 0.8 + rb, 0.8 + rb, 0, 0, tint, tint, tint); colliders.push(x, z, 1.2 * (0.8 + rb), 1, 0.3, NaN); }
      else if (rb < 0.42) B.sapling.push(x, h - 0.05, z, yaw, 0.7 + rb, 0.7 + rb * 1.2, 0.7 + rb, 0, 0, tint, tint * 0.95, tint * 0.8);
      else B.grass.push(x, h - 0.05, z, yaw, 0.9, 0.9 + rb * 0.8, 0.9, 0, 0, tint, tint, tint * 0.9);
    }
  }
  scatter(12, (x, h, z, a, b) => { if (clearing(x, z, info) === 2) return; B.sticks.push(x, h + 0.04, z, b * 6.28, 1, 1, 1, 0, 0, 1, 1, 1); });
  scatter(7, (x, h, z, a, b) => { if (clearing(x, z, info) === 2) return; B.stone.push(x, h + 0.08, z, b * 6.28, 1, 1, 1, 0, 0, 1, 1, 1); });
  scatter(5, (x, h, z, a, b) => {
    if (forestDensity(x, z) < 0.45 || clearing(x, z, info) === 2) return;
    B.mushroom.push(x, h, z, b * 6.28, 1, 1, 1, 0, 0, 1, 1, 1);
  });
  scatter(4, (x, h, z, a, b) => {
    if (clearing(x, z, info) === 2) return;
    B.berry.push(x, h - 0.05, z, b * 6.28, 1, 1, 1, 0, 0, 1, 1, 1);
    colliders.push(x, z, 0.6, 1, 0.2, NaN);
  });
  scatter(1, (x, h, z, a, b) => {
    if (a > 0.32 || clearing(x, z, info) || forestDensity(x, z) < 0.55) return;
    B.sang.push(x, h, z, b * 6.28, 1, 1, 1, 0, 0, 1, 1, 1);
  });

  // ---- forage (game/forage.js): each thing set where it would grow. Habitat only: the calendar, and the
  // burns that bring morels up thick, are the main thread's to apply (chunks.buildDetail). Kept last, so it
  // draws no random number anything above depends on.
  {
    const put = (t, x, y, z, yaw, s = 1) => B[t].push(x, y, z, yaw, s, s, s, 0, 0, 1, 1, 1);
    // dry ground beside (x, z) to drop something on, or null
    const beside = (x, z, d0, d1) => {
      const a = rnd() * 6.28, d = d0 + rnd() * (d1 - d0), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (px < x0 || px >= x0 + CHUNK || pz < z0 || pz >= z0 + CHUNK) return null;
      const h = sample(px, pz, info);
      if (info.riverD < 0.6 || info.road > 0.3 || blocked(px, pz, 0.3)) return null;
      return [px, latH(px, pz, h), pz];
    };
    // ramps: colonies on the rich, damp, north-facing floors of the coves, under hardwoods
    scatter(30, (x, h, z, a, b) => {
      eco(x, z);
      if (e.cl || e.ff > 0.15 || e.m < 0.55 || e.r > 0.45 || e.dens < 0.5 || e.north < -0.15 || e.slope > 0.7) return;
      if (noiseD(x * 0.03 + 70, z * 0.03 - 20) < 0.12 || a > 0.6) return;
      put('ramps', x, h, z, b * 6.28, 0.85 + b * 0.5);
    });
    // morels: anywhere in the woods, thinly (most of these are thinned away again unless the ground has burned);
    // and at the feet of dead trees and old apple trees
    scatter(10, (x, h, z, a, b) => {
      if (a > 0.6 || forestDensity(x, z) < 0.45 || clearing(x, z, info)) return;
      put('morel', x, h, z, b * 6.28, 0.9 + b * 0.4);
    });
    for (const t of ['apple', 'snag', 'chestnut']) {
      const m = B[t].m;
      for (let k = 0; k < m.length; k += 16) {
        if (rnd() > (t === 'apple' ? 0.55 : 0.3)) continue;
        const q = beside(m[k + 12], m[k + 14], 0.8, 2.6);
        if (q) put('morel', q[0], q[1], q[2], rnd() * 6.28, 1.1);
      }
    }
    // blackberries: where the light gets in (treefall gaps, old fields going back to brush)
    scatter(12, (x, h, z, a, b) => {
      eco(x, z);
      if (e.cl === 2 || e.slope > 0.6 || e.m > 0.85) return;
      const gap = noiseC(x * 0.025 + 11, z * 0.025 - 4), field = e.ff > 0.3 && e.fage > 0.25;
      if (!(field ? a < 0.35 : gap > 0.55 && e.dens > 0.3 && a < 0.6)) return;
      const s = 0.85 + b * 0.4;
      put('bramble', x, h - 0.05, z, b * 6.28, s);
      put('blackberry', x, h, z, b * 6.28 + 1, s);
      colliders.push(x, z, 1.1 * s, 1, 0.3, NaN);
    });
    // pawpaws: clonal patches of slim trees on the river bottoms; fruit under some
    scatter(34, (x, h, z, a, b) => {
      eco(x, z);
      if (e.fp < 0.25 || e.riverD < 3 || e.cl || e.ff > 0.3) return;
      if (noiseD(x * 0.02 + 90, z * 0.02 + 13) < 0.18 || a > 0.75) return;
      const s = 0.8 + b * 0.6;
      put('pawpawtree', x, h - 0.08, z, b * 6.28, s);
      col(x, z, 0.1);
      if (a < 0.3) { const q = beside(x, z, 0.4, 1.2); if (q) put('pawpaw', q[0], q[1], q[2], a * 20); }
    });
    // persimmons: old fields and the thin dry woods at their edges; the fruit lies under the tree
    scatter(9, (x, h, z, a, b) => {
      eco(x, z);
      if (e.cl === 2 || e.slope > 0.55 || e.m > 0.75) return;
      if (e.slideField || !(e.ff > 0.25 ? a < 0.3 : e.dens > 0.15 && e.dens < 0.45 && e.r > 0.3 && a < 0.12)) return;
      const s = 0.85 + b * 0.5;
      put('persimmontree', x, h - 0.1, z, b * 6.28, s);
      col(x, z, 0.13 * s); occupy(x, z, 0.4);
      const q = beside(x, z, 0.5, 1.6); if (q) put('persimmon', q[0], q[1], q[2], a * 20);
    });
    // pokeweed: rank ground (old fields, gaps): the berries pass for the good ones until you know better
    scatter(7, (x, h, z, a, b) => {
      eco(x, z);
      if (e.cl === 2 || e.slope > 0.6) return;
      if (!(e.ff > 0.3 ? a < 0.3 : noiseC(x * 0.025 + 11, z * 0.025 - 4) > 0.55 && a < 0.3)) return;
      put('poke', x, h - 0.03, z, b * 6.28, 0.85 + b * 0.4);
    });
    // hickory nuts: the dry oak-hickory woods of the mid slopes, in patches (a hickory here and there)
    scatter(9, (x, h, z, a, b) => {
      eco(x, z);
      if (e.cl || e.r < 0.38 || e.m > 0.6 || e.dens < 0.4 || a > 0.5) return;
      if (noiseD(x * 0.016 + 55, z * 0.016 - 61) < 0.1) return;
      put('hickory', x, h + 0.01, z, b * 6.28);
    });
    // acorns: under the oaks themselves
    for (const t of ['oak', 'oak_o']) {
      const m = B[t].m;
      for (let k = 0; k < m.length; k += 16) {
        if (rnd() > 0.08) continue;
        const q = beside(m[k + 12], m[k + 14], 1.4, 4.0);
        if (q) put('acorn', q[0], q[1] + 0.01, q[2], rnd() * 6.28);
      }
    }
    // teaberry: the dry, acid heath of the ridges, under pine and oak
    scatter(16, (x, h, z, a, b) => {
      eco(x, z);
      if (e.cl || e.r < 0.55 || e.m > 0.45 || e.dens < 0.3 || a > 0.55) return;
      put('teaberry', x, h, z, b * 6.28, 0.9 + b * 0.4);
    });
    // in the water: cattails in the shallow margins of ponds and slow reaches; flat stones in the riffles
    for (let n = 0; n < 170; n++) {
      const x = x0 + rnd() * CHUNK, z = z0 + rnd() * CHUNK, ra = rnd(), rb = rnd();
      if (!inBounds(x, z)) continue;
      const hb = sample(x, z, info);
      if (info.riverD > 1.5 || info.road > 0.2 || (info.railD ?? 99) < 3) continue;
      const amd = info.amd || 0, bar = info.bar || 0;
      const w = forageWater(x, z);
      if (!w || w.quarry) continue;
      const depth = w.level - hb, R = forageReach(x, z), still = w.lake || R.pool, slope = R.slope || 0;
      if (blocked(x, z, 0.3)) continue;
      if (depth > -0.05 && depth < 0.3 && (still || slope < 0.012) && amd < 0.3 && ra < (still ? 0.8 : 0.4)) {
        put('cattail', x, latH(x, z, hb) - 0.05, z, rb * 6.28, 0.85 + rb * 0.4);
      } else if (!still && depth > 0.06 && depth < 0.45 && slope > 0.008 && R.w > 1.1 && R.w < 10 && bar < 0.5 && ra < 0.7) {
        put('crawstone', x, latH(x, z, hb) + 0.03, z, rb * 6.28, 0.8 + rb * 0.5);
      }
    }
  }

  if (liveHere.length) {
    // ---- the slides that went while you were here: the ground let go under what was laid out above
    useLiveSlides(true);
    const before = LP, after = buildTerrain(cx, cz), afterP = after.pos;
    const lat = (P, x, z) => { const gx = (x - x0) / LSP, gz = (z - z0) / LSP, i = Math.min(SEG - 1, Math.max(0, Math.floor(gx))), j = Math.min(SEG - 1, Math.max(0, Math.floor(gz))), fx = gx - i, fz = gz - j, Y = (a, b) => P[((j + b) * NL + i + a) * 3 + 1]; return fx + fz < 1 ? Y(0, 0) + (Y(1, 0) - Y(0, 0)) * fx + (Y(0, 1) - Y(0, 0)) * fz : Y(1, 1) + (Y(0, 1) - Y(1, 1)) * (1 - fx) + (Y(1, 0) - Y(1, 1)) * (1 - fz); };
    const inAny = (x, z) => liveHere.some((S) => x >= S.x0 && x <= S.x1 && z >= S.z0 && z <= S.z1);
    const gone = [];
    const LONG = new Set(['log', 'windthrow', 'tornlog', 'branchfall']);
    for (const t of ALL_TYPES) {
      const m = B[t].m, tree = TREES_SET.has(t);
      for (let o = 0; o < m.length; o += 16) {
        if (m[o + 15] === 0) continue;
        const x = m[o + 12], z = m[o + 14];
        if (!inAny(x, z)) continue;
        sample(x, z, info);
        const sl = info.slide || 0, zone = info.slideZone, bare = info.slideBare || 0;
        // the chute: everything on it went down with it. The toe: what rode it down stands askew or lies
        // flat, and the raw earth is bare of what grew there
        const k = noiseD(x * 2.3 + 17, z * 2.3 - 5);
        let drop = sl > 0.3 && (zone === 1 || (zone === 2 && (tree ? k < -0.4 + bare * 1.3 : !LONG.has(t) && !ROCKS_SET.has(t) && k * 0.5 + 0.5 < bare * 1.05)));
        if (drop) { m.fill(0, o, o + 16); gone.push(x, z); continue; }
        const dy0 = lat(afterP, x, z) - lat(before, x, z);
        if (tree && Math.abs(dy0) > 0.01) {
          // (a tree set down again as one is placed: the foot of the trunk on the lowest ground round it)
          const sy = m[o + 5], fr = (TRUNK_R[t.replace('_o', '')] || 0.5) * sy * 1.35 + 0.1, hc = lat(afterP, x, z);
          let gmin = hc; for (let a = 0; a < 6; a++) gmin = Math.min(gmin, lat(afterP, x + Math.cos(a * 1.047) * fr, z + Math.sin(a * 1.047) * fr));
          m[o + 13] = Math.min(hc - 0.1, gmin + 0.4 * sy - 0.12);
        } else m[o + 13] += dy0;
        if (tree && zone === 2 && sl > 0.3) { const lean = 0.26 * sl, a = noiseD(x * 1.7 - 3, z * 1.7 + 11) * 6.28, sy = m[o + 5]; m[o + 4] += Math.cos(a) * lean * sy; m[o + 6] += Math.sin(a) * lean * sy; }
      }
    }
    // what stood in the way goes with what it belonged to; the rest rides the ground
    const kept = [];
    for (let q = 0; q < colliders.length; q += 6) {
      const x = colliders[q], z = colliders[q + 1];
      if (inAny(x, z)) {
        sample(x, z, info);
        if ((info.slide || 0) > 0.3 && info.slideZone === 1) continue;
        let near = false; for (let g = 0; g < gone.length && !near; g += 2) near = Math.abs(gone[g] - x) < 0.35 && Math.abs(gone[g + 1] - z) < 0.35;
        if (near) continue;
        const dy = lat(afterP, x, z) - lat(before, x, z);
        const solid = colliders[q + 3] === 0; // (brush keeps how hard it drags in the height slot)
        kept.push(x, z, colliders[q + 2], colliders[q + 3], solid ? colliders[q + 4] + dy : colliders[q + 4], solid ? colliders[q + 5] + dy : colliders[q + 5]);
      } else for (let k = 0; k < 6; k++) kept.push(colliders[q + k]);
    }
    colliders.length = 0; colliders.push(...kept);
    terr = after; LP = after.pos;
    slideDebris(liveHere);
  }

  { // ---- what loose water has dug out and laid down (game/loose.js): the ground moved under all that, and what grew where it dug gone with it
    const NS = SEG + 1, P = terr.pos, C = terr.col, Q = terr.nrm, D = new Float32Array(NS * NS); let any = false;
    for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) if ((D[j * NS + i] = scourNode(cx * SEG + i, cz * SEG + j))) any = true;
    if (any) {
      for (let q = 0; q < NS * NS; q++) { const d = D[q]; if (!d) continue; P[q * 3 + 1] += d; const k = Math.min(0.8, Math.abs(d) * 2.2), G3 = d > 0 ? [0.5, 0.46, 0.39] : [0.33, 0.27, 0.2]; for (let n = 0; n < 3; n++) C[q * 3 + n] = C[q * 3 + n] * (1 - k) + G3[n] * k; }
      const yy = (i, j) => P[(Math.max(0, Math.min(SEG, j)) * NS + Math.max(0, Math.min(SEG, i))) * 3 + 1];
      for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) { if (![0, -1, 1, -NS, NS].some((o) => D[j * NS + i + o])) continue; const w = i > 0 && i < SEG ? 2 : 1, v = j > 0 && j < SEG ? 2 : 1, a = (yy(i - 1, j) - yy(i + 1, j)) / w, b = (yy(i, j - 1) - yy(i, j + 1)) / v, l = Math.hypot(a, LSP, b), q = (j * NS + i) * 3; Q[q] = a / l; Q[q + 1] = LSP / l; Q[q + 2] = b / l; }
      for (const t of ALL_TYPES) { const m = B[t].m, tree = TREES_SET.has(t); for (let o = 0; o < m.length; o += 16) { if (m[o + 15] === 0) continue; const d = scourAt(m[o + 12], m[o + 14]); if (!d) continue; if (!tree && !ROCKS_SET.has(t) && Math.abs(d) > 0.18) m.fill(0, o, o + 16); else if (!tree || d < 0) m[o + 13] += d; } }
      for (let q = 0; q < colliders.length; q += 6) if (colliders[q + 3] === 0) { const d = scourAt(colliders[q], colliders[q + 1]); if (d) { colliders[q + 4] += d; colliders[q + 5] += d; } }
    }
  }

  // ---- everything on the ground set to it: tilted with it, let down onto it (settle.js; what has colliders was set as it was laid)
  for (const t in SETTLE) { const Bk = B[t]; if (!Bk) continue; for (let n = 0, N = Bk.m.length / 16; n < N; n++) settle(Bk, t, n, Gd); }

  const inst = {};
  const transfer = [terr.pos.buffer, terr.nrm.buffer, terr.col.buffer, terr.trl.buffer, terr.way.buffer, terr.geo.buffer, terr.snw.buffer];
  // ---- the tops of rocks, stumps and fallen trunks, as they now lie: ground to stand on (rocktops.js)
  const caps = [];
  if (GEO) for (const t of TOPPED) {
    const g = GEO[t], m = B[t]?.m; if (!g || !m) continue;
    for (let o = 0; o < m.length; o += 16) { if (m[o + 15] === 0) continue; const cp = rockTop(g, m, o, Gd, WOODEN.has(t)); if (cp) { caps.push(cp); transfer.push(cp.s.buffer, cp.t.buffer, cp.b.buffer); } }
  }
  for (const t of ALL_TYPES) {
    if (!B[t].c.length) continue;
    const m = new Float32Array(B[t].m), c = new Float32Array(B[t].c);
    inst[t] = { m, c };
    transfer.push(m.buffer, c.buffer);
  }
  const colArr = new Float32Array(colliders);
  transfer.push(colArr.buffer);
  return { msg: { cx, cz, terr, inst, colliders: colArr, caps }, transfer };
}

function buildMap(res) {
  const hm = new Float32Array(res * res);
  const wet = new Uint8Array(res * res);
  const span = HALF * 2;
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = -HALF + (i + 0.5) / res * span, z = -HALF + (j + 0.5) / res * span;
    sample(x, z, info);
    hm[j * res + i] = info.h;
    wet[j * res + i] = info.riverD < 0 ? 2 : info.road > 0.5 ? 1 : 0;
  }
  return { hm, wet };
}

self.onmessage = (ev) => {
  const d = ev.data;
  if (d.type === 'init') { initWorld(d.world); return; }
  if (d.type === 'water') { const tiles = layWater(d.from, d.to, d.lakes), hand = []; for (const t of tiles) for (const a of Object.values(t)) if (ArrayBuffer.isView(a)) hand.push(a.buffer); self.postMessage({ type: 'water', part: d.part, tiles }, hand); return; }
  if (d.type === 'geo') { GEO = d.geo; return; }
  if (d.type === 'foot') { setFootprints(d.list); if (d.ages) setSiteAges(d.ages); return; }
  if (d.type === 'slides') { setSlides(d.list); return; }
  if (d.type === 'scour') { setScour(d.list); return; }
  if (d.type === 'lake') { const L = WORLD.lakes[d.lid]; L.full = d.full; L.level = d.level; return; } // (the company's, gone: game/jams.js)
  if (d.type === 'cracks') { setCracks(d.list); return; }
  if (d.type === 'chunk') {
    const { msg, transfer } = buildChunk(d.cx, d.cz);
    msg.type = 'chunk'; msg.gen = d.gen;
    self.postMessage(msg, transfer);
  } else if (d.type === 'map') {
    const { hm, wet } = buildMap(d.res);
    self.postMessage({ type: 'map', res: d.res, hm, wet }, [hm.buffer, wet.buffer]);
  }
};
