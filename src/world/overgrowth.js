// What the woods do to a building once nobody is there to stop them. Creeper, poison ivy, grape and greenbrier start
// where a wall meets the ground and climb it, feeling their way over the members themselves (rays cast on their
// boxes: structure/obb.js), round what sticks out, up under the eaves and over onto the roof, where the grape hangs
// down again in curtains. Moss thickens on whatever faces the sky, ferns and seedlings root in it wherever there is
// stone, earth or rot to hold them, and briars, fern and saplings crowd the foot of the walls.
// Nothing is placed by hand or drawn from a stock of shapes. How much there is depends on how long the place has stood
// empty, how damp it lies and how high; which vine has it, on the light and the water there; which wall, on which way
// it faces; the moss is thickest on what looks north, in the shade. The clusters of leaves, the strands and the pads of moss are themselves made
// from the world's seed. And every vine and plant draws on its own stream of chance over the building as the world
// made it, so the same vine is on the same wall every time, whatever has been knocked down since. Each piece holds to one member, and goes when that member does: pull
// a wall down, or burn it, and its ivy goes with it.
// It is worked out for a building when you first come near (a little each frame) and drawn from a few instanced
// meshes with the woods' own leaf shader: scarlet and gold in autumn, bare stems in winter, snow on the moss.
import * as THREE from 'three';
import { MATS } from '../render/materials.js';
import { W, groundAt, wetAtRest, cellIndex, sample, forestDensity } from './worldgen.js';
import { REG } from './flora.js';
import { SEASONAL, MAT_OF } from './floraDefs.js';
import { STANDING } from './structure/structure.js';
import { obbAabb, segObb } from './structure/obb.js';
import { mulberry32, clamp, lerp, smoothstep } from '../util/noise.js';

const NEAR = 135, STEP = 0.24, V3 = THREE.Vector3;
// --- the pieces
function cards(list) {
  const pos = [], nor = [], uv = [], col = [], t = new V3(), a = new V3(), b = new V3(), n = new V3();
  for (const c of list) {
    n.copy(c.n).normalize(); t.set(0, 1, 0); if (Math.abs(n.y) > 0.9) t.set(1, 0, 0); a.crossVectors(t, n).normalize(); b.crossVectors(n, a);
    const cr = Math.cos(c.roll), sr = Math.sin(c.roll), q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const x = (u * cr - v * sr) * c.w / 2, y = (u * sr + v * cr) * c.w / 2; return [c.p.x + a.x * x + b.x * y, c.p.y + a.y * x + b.y * y, c.p.z + a.z * x + b.z * y, u, v]; });
    for (const i of [0, 1, 2, 0, 2, 3]) { const k = q[i]; pos.push(k[0], k[1], k[2]); nor.push(n.x * 0.5, n.y * 0.5 + 0.35, n.z * 0.5 + 0.5); uv.push(lerp(c.reg[0], c.reg[2], (k[3] + 1) / 2), lerp(c.reg[1], c.reg[3], (k[4] + 1) / 2)); col.push(...c.col); }
  }
  const g = new THREE.BufferGeometry(); for (const [k, v, s] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, s));
  g.computeBoundingSphere(); return g;
}
const LEAF = [0.3, 0.37, 0.15];
// a hand of leaves lying on a face: the face is the xy plane, +z out of it, +y up it
function hand(reg, n, w, r, seed) {
  const rnd = mulberry32(seed), L = [];
  for (let k = 0; k < n; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r, s = 0.75 + rnd() * 0.4; L.push({ p: new V3(Math.cos(a) * d, Math.sin(a) * d, 0.04 + rnd() * 0.1), n: new V3((rnd() - 0.5) * 0.9, 0.15 + rnd() * 0.5, 1), roll: rnd() * 6.283, w: w * (0.75 + rnd() * 0.5), reg, col: LEAF.map((v) => v * s) }); }
  return cards(L);
}
// what hangs from an edge: a strand a metre long, down from the origin
function strand(reg, seed, n = 7) {
  const rnd = mulberry32(seed), L = [];
  for (let k = 0; k < n; k++) { const t = k / n, s = 0.7 + rnd() * 0.45; L.push({ p: new V3((rnd() - 0.5) * 0.16 * (1 - t), -0.05 - t * 0.95, (rnd() - 0.5) * 0.14), n: new V3(rnd() - 0.5, 0.3, 1 - rnd() * 1.6), roll: rnd() * 6.283, w: 0.36 * (1 - t * 0.45), reg, col: LEAF.map((v) => v * s) }); }
  return cards(L);
}
function solid(g, col) { const n = (g = g.index ? g.toNonIndexed() : g).attributes.position.count, u = new Float32Array(n * 2), c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { u[i * 2] = 0.9375; u[i * 2 + 1] = 0.015625; c.set(col, i * 3); } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
// a pad of moss, half a metre across and a finger thick, its edge ragged; +z out of what it grows on
function pad(seed) {
  const rnd = mulberry32(seed), P = [], n = 9, e = [], m = []; for (let k = 0; k < n; k++) { const a = k / n * 6.283, r = 0.17 + rnd() * 0.12; e.push([Math.cos(a) * r, Math.sin(a) * r, -0.005]); m.push([Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, 0.022 + rnd() * 0.022]); }
  for (let k = 0; k < n; k++) { const j = (k + 1) % n; P.push(...e[k], ...e[j], ...m[j], ...e[k], ...m[j], ...m[k], ...m[k], ...m[j], 0, 0, 0.045); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return solid(g, [1, 1, 1]);
}
// each vine its leaf, the size of it, its colour, the shade it turns (a range of the shader's own luck), how high it goes; and the
// light and the water it does best with (0 deep shade, dry .. 1 open sun, wet)
const VINES = [
  { id: 'creeper', reg: 'maple', col: [0.95, 1.0, 0.9], turn: [0.02, 0.26], high: 6.5, s: 0.95, w: 4, sun: 0.35, wet: 0.6 },
  { id: 'ivy', reg: 'ovate', col: [1.05, 1.0, 0.8], turn: [0.05, 0.6], high: 4.5, s: 0.85, w: 3, sun: 0.5, wet: 0.5 },
  { id: 'grape', reg: 'tulip', col: [1.1, 1.12, 0.85], turn: [0.3, 0.6], high: 8, s: 1.25, w: 3, sun: 0.9, wet: 0.7, hangs: true },
  { id: 'brier', reg: 'ovate', col: [0.85, 1.0, 0.75], turn: [0.62, 0.84], high: 2.6, s: 0.7, w: 2.2, sun: 0.65, wet: 0.2 },
];
const HANDS = 3, STRANDS = 2, PADS = 3; // (how many of each shape a world has)
const stream = (seed, i) => mulberry32((seed ^ Math.imul(i + 1, 0x9E3779B1)) >>> 0);
const SKIP = { cable: 1, water: 1, rail: 1, jar: 1, snag: 1, leaf: 1, fence: 0 };

export class Overgrowth {
  constructor(game) { this.game = game; this.on = !(typeof location !== 'undefined' && /[?&]nogrowth/.test(location.search)); this.grown = new Map(); this.pools = new Map(); this.at = new V3(1e9, 0, 0); this.job = null; this.revs = 0; this.count = 0; }
  init() { for (const P of this.pools.values()) { this.game.scene.remove(P.mesh); P.mesh.dispose(); } for (const k in this.own || {}) this.own[k].dispose(); this.own = null; this.pools.clear(); this.grown.clear(); this.job = null; this.at.set(1e9, 0, 0);
    this.ways = new Map(); for (const D of this.game.doors || []) if (D.S) { if (!this.ways.has(D.S)) this.ways.set(D.S, []); this.ways.get(D.S).push({ x: D.interact.x, y: D.interact.y, z: D.interact.z }); } } // (the doorways, while every door still hangs)
  // what it is to grow there: the water, the shade of the woods, the height of the country (each 0..1)
  site(S) { const c = S.center, I = {}; sample(c.x, c.z, I); return { wet: clamp(I.moist ?? 0.5, 0, 1), shade: clamp(forestDensity(c.x, c.z), 0, 1), high: smoothstep(0.62, 0.92, I.elev ?? 0) }; }
  seed(S) { return (Math.imul(W.seed | 0, 2654435761) ^ Math.imul(Math.round(S.x * 10), 374761393) ^ Math.imul(Math.round(S.z * 10), 668265263) ^ S.members.length) >>> 0; }
  // how far gone: 0 (kept up, or new) .. 1 (you would walk past it)
  amount(S, E = this.site(S)) {
    const d = S.green ?? S.years; if (d == null || S.radius > 75 && S.green == null) return 0;
    return clamp(smoothstep(0.12, 0.85, d) * (0.5 + stream(this.seed(S), 0)() * 0.8) * (0.7 + E.wet * 0.6) * (1 - E.high * 0.45), 0, 1);
  }
  update(budget = 1.4) {
    if (!this.on) return;
    const g = this.game, P = g.debugCam || g.player.pos, t0 = performance.now();
    this.tick = (this.tick || 0) + 1;
    if (!this.job && this.tick % 12 === 0) { // the nearest building not yet gone over
      let best = null, bd = NEAR; g.structures.near(P.x, P.z, NEAR, (S) => { if (this.grown.has(S)) return; const d = Math.hypot(S.center.x - P.x, S.center.z - P.z) - S.radius; if (d < bd) { bd = d; best = S; } });
      if (best) { const k = this.amount(best), list = []; this.grown.set(best, { S: best, list, rev: best.rev, ready: false }); if (k > 0.03 && best.members.length) this.job = { it: this.grow(best, k, list), e: this.grown.get(best) }; }
    }
    while (this.job && performance.now() - t0 < budget) if (this.job.it.next().done) { this.job.e.ready = true; this.job = null; this.stale = true; }
    if (this.tick % 10 === 0) for (const E of this.grown.values()) if (E.rev !== E.S.rev) { E.rev = E.S.rev; this.stale = true; }
    if (this.tick % 60 === 0 && g.fire && g.fire.ver !== this.fv) this.stale = true;
    if (this.stale || g.season !== this.season || Math.hypot(P.x - this.at.x, P.z - this.at.z) > 9) this.fill(P);
  }
  geo(kind) {
    const F = this.game.flora, winter = this.game.season === 'winter';
    if (F.near[kind]) { if (SEASONAL[kind] && !SEASONAL[kind].includes(this.game.season)) return null; return { g: winter && F.bare0[kind] || F.near[kind], m: MATS[MAT_OF[kind]] || MATS.static }; }
    this.own ||= this.shapes();
    return { g: this.own[kind], m: kind === 'stem' || kind.startsWith('pad') ? MATS.static : MATS.vine };
  }
  // all of its own shapes, made now and not at the first house with a vine on it (chunks.js, warmGroup)
  warm() { if (!this.on) return []; this.own ||= this.shapes(); return Object.keys(this.own).map((k) => this.geo(k)); }
  // this world's own shapes: how many leaves to a cluster, how big, how spread
  shapes() {
    const O = { stem: solid(new THREE.CylinderGeometry(0.75, 1, 1, 5, 1, true).translate(0, 0.5, 0), [1, 1, 1]) }; let n = 0; const s = () => stream(W.seed | 0, 7000 + n++);
    for (const v of VINES) {
      for (let k = 0; k < HANDS; k++) { const r = s(); O[v.id + k] = hand(REG[v.reg], 4 + Math.floor(r() * 4), (0.32 + r() * 0.1) * v.s, 0.2 + r() * 0.12, r() * 4294967296 >>> 0); }
      for (let k = 0; k < STRANDS; k++) { const r = s(); O[v.id + 'H' + k] = strand(REG[v.reg], r() * 4294967296 >>> 0, 6 + Math.floor(r() * 4)); }
    }
    for (let k = 0; k < PADS; k++) O['pad' + k] = pad(s()() * 4294967296 >>> 0);
    return O;
  }
  // into the meshes: what is near, and still has what it holds to
  fill(P) {
    this.stale = false; this.at.set(P.x, 0, P.z); this.season = this.game.season;
    for (const Q of this.pools.values()) Q.n = 0;
    this.count = 0; const burnt = this.game.fire?.state; this.fv = this.game.fire?.ver;
    for (const E of this.grown.values()) {
      const S = E.S; if (!E.ready || !E.list.length || S.floating || S.moved || S.gone || Math.hypot(S.center.x - P.x, S.center.z - P.z) - S.radius > NEAR + 9) continue;
      for (const o of E.list) {
        if (o.host ? o.host.state !== STANDING || o.host.char > (S.genChar?.[o.host.i] ?? 0) + 0.25 : burnt?.[cellIndex(o.m[12], o.m[14])] === 2) continue; // (burnt since: a place that burned long ago has grown over. What stands in the ground goes when the ground burns)
        let Q = this.pools.get(o.kind); if (!Q) this.pools.set(o.kind, Q = { n: 0, cap: 0, m: null, c: null, mesh: null });
        if (Q.n >= Q.cap) { const cap = Math.max(64, Q.cap * 2), m = new Float32Array(cap * 16), c = new Float32Array(cap * 3); if (Q.m) { m.set(Q.m); c.set(Q.c); } Q.m = m; Q.c = c; Q.cap = cap; Q.grew = true; }
        Q.m.set(o.m, Q.n * 16); Q.c.set(o.c, Q.n * 3); Q.n++; this.count++;
      }
    }
    for (const [kind, Q] of this.pools) {
      const G = this.geo(kind); if (!G) { if (Q.mesh) Q.mesh.visible = false; continue; }
      if (Q.grew || !Q.mesh) {
        if (Q.mesh) { this.game.scene.remove(Q.mesh); Q.mesh.dispose(); }
        const M = Q.mesh = new THREE.InstancedMesh(G.g, G.m, 0); M.instanceMatrix = new THREE.InstancedBufferAttribute(Q.m, 16).setUsage(THREE.DynamicDrawUsage); M.instanceColor = new THREE.InstancedBufferAttribute(Q.c, 3).setUsage(THREE.DynamicDrawUsage);
        M.frustumCulled = false; M.matrixAutoUpdate = false; M.receiveShadow = true; M.userData.overgrowth = kind; this.game.scene.add(M); Q.grew = false;
      }
      const M = Q.mesh; M.geometry = G.g; M.material = G.m; M.count = Q.n; M.visible = Q.n > 0; M.instanceMatrix.needsUpdate = true; M.instanceColor.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- growing
  // the first member a ray (structure space, a to e) meets: where, facing which way. (Of what stood when the world
  // was made, not what stands now: fill leaves out what has lost its hold)
  stood(S, m) { return (S.gen ? S.gen[m.i] : m.state) === STANDING; }
  hit(S, a, e) {
    const L = Math.hypot(e.x - a.x, e.z - a.z), n = Math.max(1, Math.ceil(L / 0.45)), seen = this.seen ||= new Set(); seen.clear();
    let best = 2, m = null;
    for (let k = 0; k <= n; k++) {
      if (m && k / n > best + 1.2 / n) break; // (nothing further on can be nearer)
      for (const i of S.restCell2(lerp(a.x, e.x, k / n), lerp(a.z, e.z, k / n))) {
        if (seen.has(i)) continue; seen.add(i); const q = S.members[i];
        if (!this.stood(S, q) || q.layer === 'content' || SKIP[q.kind] || q.mat === 'glass' || q.mat === 'dark' || q.mat === 'cloth' || q.mat === 'paper') continue;
        const t = segObb(q.obb, a, e); if (t > 0 && t < best) { best = t; m = q; }
      }
    }
    if (!m) return null;
    const p = a.clone().lerp(e, best), o = m.obb, d = p.clone().sub(o.c); let ax = 0, bv = -1, sg = 1;
    for (let k = 0; k < 3; k++) { const v = d.dot(o.u[k]), f = Math.abs(v) - o.h[k]; if (bv === -1 || f > bv) { bv = f; ax = k; sg = Math.sign(v) || 1; } }
    return { p, n: o.u[ax].clone().multiplyScalar(sg), m, t: best };
  }
  * grow(S, k, out, E = this.site(S)) {
    const seed = this.seed(S), g = this.game; let rnd = stream(seed, 1); // (then each vine, each plant, on a stream of its own)
    const Mw = S.M.clone(), q0 = new THREE.Quaternion().setFromRotationMatrix(Mw);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y1 = -1e9;
    for (const m of S.members) { if (!this.stood(S, m) || m.layer === 'content' || SKIP[m.kind]) continue; const A = obbAabb(m.obb); x0 = Math.min(x0, A.x0); x1 = Math.max(x1, A.x1); z0 = Math.min(z0, A.z0); z1 = Math.max(z1, A.z1); y1 = Math.max(y1, A.y1); }
    if (x0 > x1) return;
    const w = new V3(), gl = (x, z) => { S.toWorld(w.set(x, 0, z), w); return groundAt(w.x, w.z); }, ly = (x, z) => { const h = gl(x, z); return S.toLocal(new V3(w.x, h, w.z)).y; }, wet = (x, z) => { S.toWorld(w.set(x, 0, z), w); return wetAtRest(w.x, w.z); };
    const doors = (this.ways?.get(S) || []).map((D) => S.toLocal(new V3(D.x, D.y, D.z)));
    const byDoor = (p, r = 0.75) => doors.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < r && p.y < d.y + 1.3);
    // one piece: where (structure space), +z along n, +y as near up as it can be, turned by roll, so big, seen so far off
    const mt = new THREE.Matrix4(), X = new V3(), Y = new V3(), Z = new V3(), q = new THREE.Quaternion(), wp = new V3();
    const put = (kind, host, p, n, s, far, col, rand, roll = 0, up = null) => {
      Z.copy(n).normalize(); Y.copy(up || (Math.abs(Z.y) > 0.92 ? V3X : V3Y)); X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X);
      mt.makeBasis(X, Y, Z); q.setFromRotationMatrix(mt); if (roll) q.multiply(qz.setFromAxisAngle(V3Z, roll)); q.premultiply(q0);
      wp.copy(p).applyMatrix4(Mw); mt.compose(wp, q, sc.set(s, s, s));
      const e = Float32Array.from(mt.elements); e[3] = 0; e[7] = rand; e[11] = 1000 + far * (0.85 + rand * 0.3); out.push({ kind, host, m: e, c: col });
    };
    // a stem between two points, so thick
    const stem = (host, a, e, r, col) => { const d = e.clone().sub(a), L = d.length(); if (L < 0.02 || L > 1.4) return; q.setFromUnitVectors(V3Y, d.multiplyScalar(1 / L)).premultiply(q0); wp.copy(a).applyMatrix4(Mw); mt.compose(wp, q, sc.set(r, L * 1.04, r)); const o = Float32Array.from(mt.elements); o[3] = 0; o[7] = 0.5; o[11] = 1055; out.push({ kind: 'stem', host, m: o, c: col }); };
    // standing up out of what it grows on: +y up
    const plant = (kind, host, p, s, far, col) => { q.setFromAxisAngle(V3Y, rnd() * 6.283); wp.copy(p).applyMatrix4(Mw); mt.compose(wp, q, sc.set(s, s * (0.8 + rnd() * 0.4), s)); const r = rnd(), o = Float32Array.from(mt.elements); o[3] = 0; o[7] = r; o[11] = 1000 + far; out.push({ kind, host, m: o, c: col || [0.9 + rnd() * 0.2, 0.9 + rnd() * 0.2, 0.9 + rnd() * 0.2] }); };

    // ---- the climbers
    const LX = x1 - x0, LZ = z1 - z0, SIDES = [{ l: LX, o: (t, y) => new V3(x0 + t, y, z1 + 0.7), d: new V3(0, 0, -1) }, { l: LX, o: (t, y) => new V3(x0 + t, y, z0 - 0.7), d: new V3(0, 0, 1) }, { l: LZ, o: (t, y) => new V3(x1 + 0.7, y, z0 + t), d: new V3(-1, 0, 0) }, { l: LZ, o: (t, y) => new V3(x0 - 0.7, y, z0 + t), d: new V3(1, 0, 0) }];
    const total = Math.min(160, 2 * (LX + LZ)), nV = Math.round(total * k * 0.95 * (0.7 + rnd() * 0.6)); let budget = 4200;
    const light = 1 - E.shade * 0.65, north = (x, y, z) => -w.set(x, y, z).applyQuaternion(q0).z; // (how much a face looks north: -1..1)
    const likes = VINES.map((v) => v.w * Math.exp(-(((v.sun - light) / 0.42) ** 2) - (((v.wet - E.wet) / 0.5) ** 2)) * (v.id === 'grape' ? 1 - E.high * 0.8 : 1)), sum = likes.reduce((a, b) => a + b, 0);
    const pickV = () => { let u = rnd() * sum; for (let i = 0; i < VINES.length; i++) if ((u -= likes[i]) <= 0) return VINES[i]; return VINES[0]; };
    const main = pickV(), lush = SIDES.map((q2) => (0.35 + rnd() * 0.75) * Math.max(0.25, 1 - north(-q2.d.x, 0, -q2.d.z) * (main.sun - 0.4) * 1.7)), LS = SIDES.reduce((s, q2, i) => s + q2.l * lush[i], 0); // (one kind has most of a building, and one side of it more than the rest: the sunny side if it is a vine that wants sun)
    const face = (sd, t, y) => { const a = sd.o(t, y), e = a.clone().addScaledVector(sd.d, 0.7 + (sd.l === LX ? LZ : LX) * 0.62); return this.hit(S, a, e); };
    for (let v = 0; v < nV && budget > 0; v++) {
      rnd = stream(seed, 1000 + v);
      let u = rnd() * LS, si = 0; while (si < 3 && (u -= SIDES[si].l * lush[si]) > 0) si++;
      const sd = SIDES[si], kind = rnd() < 0.7 ? main : pickV(), t0 = rnd() * sd.l;
      let h = null, y0 = 0; { const f = sd.o(t0, 0); let gr = ly(f.x, f.z); for (let j = 0; j < 4 && !h; j++) { h = face(sd, t0, gr + 0.2 + j * 0.3); if (h && j === 0) { gr = ly(h.p.x, h.p.z); } } if (!h || h.p.y - ly(h.p.x + h.n.x * 0.15, h.p.z + h.n.z * 0.15) > 1.3) { yield; continue; } y0 = ly(h.p.x + h.n.x * 0.12, h.p.z + h.n.z * 0.12); }
      if (wet(h.p.x + h.n.x * 0.2, h.p.z + h.n.z * 0.2) || byDoor(h.p, 0.6)) { yield; continue; }
      const wood = [0.2, 0.15, 0.11].map((c) => c * (0.8 + rnd() * 0.6)), reach = kind.high * (0.25 + 0.75 * Math.pow(rnd(), 0.8)) * (0.45 + k * 0.75), cc = kind.col.map((c) => c * (0.85 + rnd() * 0.3)), turn = lerp(kind.turn[0], kind.turn[1], rnd());
      const walkers = [{ t: t0, y: h.p.y, a: (rnd() - 0.5) * 0.7, left: reach, r: 0.012 + 0.02 * rnd() * k + reach * 0.0022, prev: new V3(h.p.x + h.n.x * 0.05, y0 - 0.05, h.p.z + h.n.z * 0.05), at: h }];
      let arms = 1 + Math.round(k * 5);
      while (walkers.length && budget > 0) {
        const c = walkers.pop(); let miss = 0, over = null, len = 0;
        while (c.left > 0 && budget-- > 0) {
          let H2;
          if (over) { // onto the roof, and up it
            over.s += STEP; const x = over.p.x + sd.d.x * over.s + over.sx * over.s, z = over.p.z + sd.d.z * over.s + over.sz * over.s; H2 = this.hit(S, new V3(x, y1 + 0.5, z), new V3(x + 0.001, y0, z)); if (H2 && Math.abs(H2.p.y - c.prev.y) > 0.55) H2 = null;
          } else {
            c.a += (rnd() - 0.5) * 0.55; c.a *= 0.94; c.t += Math.sin(c.a) * STEP; c.y += Math.cos(c.a) * STEP; if (c.t < 0 || c.t > sd.l) break;
            H2 = face(sd, c.t, c.y); if (H2 && c.at && Math.abs(H2.t - c.at.t) * (0.7 + (sd.l === LX ? LZ : LX) * 0.62) > 0.6) H2 = null; // (too far to reach across)
          }
          c.left -= STEP; len += STEP;
          if (!H2) {
            if (!over && c.at && c.y > c.at.p.y) { // is there a top here to go over onto?
              const T = this.hit(S, new V3(c.at.p.x + sd.d.x * 0.15, c.at.p.y + 0.6, c.at.p.z + sd.d.z * 0.15), new V3(c.at.p.x + sd.d.x * 0.15 + 0.001, c.at.p.y - 0.3, c.at.p.z + sd.d.z * 0.15));
              if (T && T.n.y > 0.4) { const l = (rnd() - 0.5) * 0.7; over = { p: c.at.p.clone(), s: 0, sx: sd.d.z * l, sz: sd.d.x * l }; c.left = Math.min(c.left, 0.6 + k * 3.2 * rnd()); if (kind.hangs || rnd() < 0.25) for (let j = 0; j < 1 + k * 3; j++) { const p = c.at.p.clone().addScaledVector(sd.d, -0.06); p.x += sd.d.z * (rnd() - 0.5) * 1.3; p.z += sd.d.x * (rnd() - 0.5) * 1.3; if (!byDoor(p, 1)) put(kind.id + 'H' + Math.floor(rnd() * STRANDS), c.at.m, p, sd.d.clone().negate(), 0.5 + rnd() * 0.9 * k, 95, cc, turn); } continue; }
            }
            if (++miss > 2) break; continue;
          }
          miss = 0; if (byDoor(H2.p)) break;
          const p = H2.p.clone().addScaledVector(H2.n, 0.02), thin = clamp(c.left / 2.5, 0.25, 1); stem(H2.m, c.prev, p, c.r * thin, wood); c.prev = p; if (!over) c.at = H2;
          // its leaves: few on the old wood at the foot, thick toward the light
          const thick = (len < 0.5 && c === walkers[0] ? 0.4 : 1) * (0.8 + k * 1.5);
          for (let j = thick + rnd(); j >= 1; j--) {
            const lx = (rnd() - 0.5) * 0.8 * (0.5 + k); let L = H2; if (!over && Math.abs(lx) > 0.09) { L = face(sd, clamp(c.t + lx, 0, sd.l), c.y + (rnd() - 0.5) * 0.2); if (!L || Math.abs(L.p.distanceTo(p)) > 0.75) continue; }
            if (byDoor(L.p, 0.7)) continue;
            put(kind.id + Math.floor(rnd() * HANDS), L.m, L.p.clone().addScaledVector(L.n, 0.015), L.n, (0.65 + rnd() * 0.6) * lerp(0.75, 1.1, k), NEAR - 12, cc.map((q2) => q2 * (0.85 + rnd() * 0.3)), clamp(turn + (rnd() - 0.5) * 0.06, 0.01, 0.99), (rnd() - 0.5) * 1.2);
          }
          if (!over && arms > 0 && len > 0.4 && rnd() < 0.2) { arms--; walkers.push({ t: c.t, y: c.y, a: (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.7), left: c.left * (0.35 + rnd() * 0.5), r: c.r * 0.65, prev: p, at: H2 }); }
        }
        yield;
      }
      yield;
    }

    // ---- what grows on top of it
    const area = LX * LZ, nT = Math.round(Math.min(1400, area * 4.5 * (0.3 + k))), nx = (i, b2) => { let f = 0, v = i + 1; for (let d = 1 / b2; v > 0; d /= b2) { f += (v % b2) * d; v = Math.floor(v / b2); } return f; };
    for (let i = 0; i < nT; i++) {
      if (i % 6 === 5) yield;
      rnd = stream(seed, 100000 + i);
      const x = lerp(x0, x1, nx(i, 2)), z = lerp(z0, z1, nx(i, 3)), patch = 0.5 + 0.5 * Math.sin(x * 0.9 + S.x) * Math.sin(z * 1.1 + S.z * 0.7); if (rnd() > k * (0.25 + patch * 1.1)) continue;
      const H2 = this.hit(S, new V3(x, y1 + 0.5, z), new V3(x + 0.001, y1 - 30, z)); if (!H2 || H2.n.y < 0.45 || H2.p.y < ly(x, z) - 0.05) continue;
      const damp = clamp((0.4 + E.wet * 0.6) * (0.75 + E.shade * 0.35) * (1 + 0.75 * north(H2.n.x, H2.n.y, H2.n.z)), 0.1, 1.5); // (moss and fern: the north slope of a roof is green when the south one is bare)
      const m = H2.m, holds = m.mat === 'stone' || m.mat === 'brick' || m.mat === 'earth' || m.mat === 'log' || m.mat === 'hewn', flat = H2.n.y > 0.85, green = [0.21, 0.255, 0.1].map((c) => c * (0.8 + rnd() * 0.5)), u = rnd();
      if (m.mat === 'earth' && flat || m.mat === 'earth' && u < 0.6) { plant(u < 0.55 ? 'grass' : u < 0.85 ? 'fern' : 'bramble', m, H2.p, 0.5 + rnd() * 0.6, 95); if (u > 0.93 && k > 0.35) plant('sapling', m, H2.p, 0.3 + rnd() * 0.4 * k, 130); continue; }
      if (m.mat !== 'tin' && m.mat !== 'iron' && m.mat !== 'paint' || u < 0.25) { const n = Math.round((1.4 + rnd() * 5 * k) * damp); for (let j = 0; j < n; j++) { const p = H2.p.clone(); let N = H2; if (j) { p.x += (rnd() - 0.5) * 0.5; p.z += (rnd() - 0.5) * 0.5; N = this.hit(S, new V3(p.x, H2.p.y + 0.4, p.z), new V3(p.x + 0.001, H2.p.y - 0.4, p.z)); if (!N || N.n.y < 0.45) continue; } put('pad' + Math.floor(rnd() * PADS), N.m, N.p, N.n, 0.28 + rnd() * rnd() * 0.8, 62, green.map((c) => c * (0.75 + rnd() * 0.5)), rnd(), rnd() * 6.283); } }
      if (holds && flat && u < 0.3 + k * 0.3) plant(rnd() < damp * 0.65 ? (u < 0.14 ? 'xfern' : 'fern') : 'grass', m, H2.p, 0.3 + rnd() * 0.4, 80);
      else if (!holds && m.kind === 'roofing' && H2.n.y > 0.55 && m.mat === 'shake' && k > 0.45 && u < 0.1 * damp) plant('xfern', m, H2.p, 0.3 + rnd() * 0.25, 70);
      if (holds && flat && m.anchor && k > 0.4 && u > 0.965) plant('sapling', m, H2.p, 0.25 + rnd() * 0.45 * k, 130);
    }

    // ---- and what crowds its foot
    const nF = Math.round(total * k * 5), mine = [...(S.rooms || []), ...(S.floorL || [])].map((L) => L.f).filter(Boolean), own = (x, z) => g.inside(mine, x, z); // (its own floors, whether or not they have fallen in)
    const FW = [['fern', 0.25 + E.shade * 0.5 * (0.4 + E.wet)], ['cfern', E.wet * E.shade * 0.25], ['grass', 0.16 + light * 0.32], ['bramble', 0.07 + light * 0.17], ['goldenrod', light * light * 0.22], ['sapling', 0.07]], fw = FW.reduce((a, f) => a + f[1], 0);
    for (let i = 0; i < nF; i++) {
      if (i % 4 === 3) yield;
      rnd = stream(seed, 200000 + i);
      let u = rnd() * LS, si = 0; while (si < 3 && (u -= SIDES[si].l * lush[si]) > 0) si++;
      const sd = SIDES[si], t = rnd() * sd.l, f = sd.o(t, 0), gr = ly(f.x, f.z), H2 = face(sd, t, gr + 0.45) || face(sd, t, gr + 0.85); if (!H2) continue;
      const off = 0.15 + rnd() * rnd() * 3.4, p = new V3(H2.p.x - sd.d.x * off, 0, H2.p.z - sd.d.z * off); p.y = ly(p.x, p.z);
      if (H2.p.y - p.y > 2 || wet(p.x, p.z) || byDoor(new V3(p.x, p.y + 0.5, p.z), 1.5) || own(w.x, w.z) || g.inside(g.indoors, w.x, w.z) || g.floors.some((q2) => Math.abs(q2.x - w.x) < q2.br && Math.abs(q2.z - w.z) < q2.br && Math.abs(q2.y - gl(p.x, p.z)) < 0.5 && g.inside([q2], w.x, w.z))) continue;
      let r = rnd() * fw, f0 = 0; while (f0 < FW.length - 1 && (r -= FW[f0][1]) > 0) f0++; const what = FW[f0][0], big = rnd();
      plant(what, null, p, what === 'sapling' || what === 'goldenrod' ? 0.35 + big * 0.4 * (what === 'sapling' ? k : 1) : what === 'bramble' ? 0.45 + big * 0.45 : 0.6 + big * 0.5, what === 'sapling' ? 130 : 95);
    }
  }
}
const V3X = new V3(1, 0, 0), V3Y = new V3(0, 1, 0), V3Z = new V3(0, 0, 1), qz = new THREE.Quaternion(), sc = new V3();
