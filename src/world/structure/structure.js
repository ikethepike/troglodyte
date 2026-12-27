import * as THREE from 'three';
import { groundAt } from '../worldgen.js';
import { obbOfGeometry, obbAabb, obbTouch, obbVolume, obbContainsXZ, obbCorners, obbDist } from './obb.js';

// ------------------------------------------------------------------ a structure, member by member
// Everything built in the hills is made of members: a sill, a stud, a log, the daub between two logs, a
// course of clapboard on one wall, a course of shakes on one side of the roof, a rafter, a stone course of a
// chimney, a sash, a bed. Each keeps what it is made of, how sound it is (cond), how weathered its surface
// is (wx), and whether it still stands. What touches what (the contact graph, found from the members' own
// boxes) carries the load down to what sits on the ground; take members out (a tree through the roof, the
// creek under the sills, the rot, a fire, a man with a pry bar) and whatever no longer has a way down to the
// ground, or has lost the end it rested on, comes down after them. The drawn building is the members still
// standing, merged into one mesh again when they change; its walls, floors and rooms (what you bump into,
// stand on, shelter in) are found from the members that make them, so the building you see and the one you
// walk in are the same building however much of it is left.

export const STANDING = 0, FALLEN = 1, GONE = 2;
const BRACE = { siding: 1, sheathing: 1, batten: 1, blocking: 1, gable: 1, slat: 1, lath: 1, daub: 1, log: 1, facade: 1 };
const COVERS = { roofing: 1, deck: 1, ceiling: 1, floor: 1, ridgecap: 1, facade: 0 };
// what each material weighs (kg/m³, of the member's box: a board or a log fills most of its box) and how it burns
export const MATS = {
  log: { rho: 520, fuel: 1, char: 0.7 }, hewn: { rho: 560, fuel: 1, char: 0.7 }, board: { rho: 450, fuel: 1, char: 0.9 },
  paint: { rho: 450, fuel: 1, char: 0.9 }, shake: { rho: 420, fuel: 1.15, char: 1 }, daub: { rho: 1500, fuel: 0.05, char: 0 },
  stone: { rho: 2300, fuel: 0, char: 0 }, brick: { rho: 1900, fuel: 0, char: 0 }, tin: { rho: 600, fuel: 0, char: 0 },
  iron: { rho: 3000, fuel: 0, char: 0 }, glass: { rho: 2500, fuel: 0, char: 0 }, cloth: { rho: 250, fuel: 1.3, char: 1 },
  paper: { rho: 300, fuel: 1.4, char: 1 }, earth: { rho: 1600, fuel: 0, char: 0 }, dark: { rho: 0, fuel: 0, char: 0 },
};
// what a part is made of, read from its colour and shape (for the builders that only say a colour)
export function guessMat(g) {
  const col = g.attributes.color; if (!col) return 'board';
  let r = 0, gg = 0, b = 0; const m = Math.min(6, col.count); for (let k = 0; k < m; k++) { r += col.getX(k); gg += col.getY(k); b += col.getZ(k); } r /= m; gg /= m; b /= m;
  if (r + gg + b < 0.2) return 'dark';
  if (b > r * 1.02) return b > 0.5 ? 'paint' : 'glass';
  const lum = (r + gg + b) / 3, grey = Math.abs(r - b) < 0.06 + lum * 0.08;
  g.computeBoundingBox(); const s = new THREE.Vector3(); g.boundingBox.getSize(s);
  if (grey && lum < 0.3) return 'iron';
  if (grey && lum < 0.4 && s.y < 0.15 && Math.max(s.x, s.z) > 2) return 'tin';
  if (grey) return 'stone';
  if (r > 0.45 && gg < 0.26 || lum > 0.58) return 'paint';
  return 'board';
}

// A world has some ninety thousand members. A geometry each (four arrays, their buffers, the objects round them) came
// to the better part of a gigabyte, more than a phone will give a page: it was killed and loaded again. So a structure keeps
// its members' corners end to end in one array and their colours in another (16 bits a channel), and a member only
// where its own begin (o) and how many there are (n). A member's normals follow from its corners and its uv is the one
// plain texel, so neither is kept. What is asked for is made on the spot:
//   m.view   its corners and colours where they lie: written to, they change (read colours with getX, not the array)
//   m.geo    a geometry of its own, whole, to clone, merge or draw: a copy, but for its corners
export class Member {
  constructor(i, geo, o = {}) {
    this.i = i; this.raw = geo; this.pack = null; this.o = 0; this.n = geo.attributes.position.count; this.uv = null;
    this.mat = o.mat || guessMat(geo);
    this.kind = o.kind || 'part';
    this.obb = o.obb || obbOfGeometry(geo);
    this.vol = obbVolume(this.obb);
    this.mass = Math.max(0.5, this.vol * (MATS[this.mat]?.rho ?? 500) * (o.fill ?? (this.mat === 'log' ? 0.75 : 1)));
    this.state = STANDING;
    this.cond = o.cond ?? 1;          // how sound it is: 1 new .. 0 rotted through
    this.wx = o.wx ?? 0;              // how weathered its face is
    this.char = 0;                    // how burnt
    this.heat = 0; this.burn = 0;     // (game/housefire.js)
    this.anchor = !!o.anchor;         // set on or into the ground (a pier, a post set in the earth, a sill on a stone)
    this.layer = o.layer || 'frame';  // outer (siding, roofing), inner (sheathing, daub), frame, content
    this.strength = o.strength ?? (this.mat === 'stone' || this.mat === 'brick' ? 3 : this.mat === 'iron' ? 4 : 1);
    this.links = null;                // the members it touches (prepare)
    this.sides0 = 0;                  // which ends it rested on when sound (bit 1: −, bit 2: +)
    this.salvage = !!o.salvage;
    this.group = o.group || null; // (the assembly it belongs to: a wall, one side of a roof: world/structure/kit.js)
  }
  // (its corners: an array, and from where to where in it)
  get span() { return this.raw ? [this.raw.attributes.position.array, 0, this.n * 3] : [this.pack.pos, this.o * 3, (this.o + this.n) * 3]; }
  get view() {
    if (this.raw) return this.raw;
    const g = new THREE.BufferGeometry(), a = this.o * 3, b = a + this.n * 3;
    g.setAttribute('position', new THREE.BufferAttribute(this.pack.pos.subarray(a, b), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.pack.col.subarray(a, b), 3, true));
    return g;
  }
  get geo() {
    if (this.raw) return this.raw;
    const g = this.view, q = g.attributes.color.array, c = new Float32Array(q.length), uv = new Float32Array(this.n * 2);
    for (let i = 0; i < c.length; i++) c[i] = q[i] / 65535;
    for (let i = 0; i < uv.length; i += 2) { uv[i] = this.uv[0]; uv[i + 1] = this.uv[1]; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals(); return g;
  }
  get standing() { return this.state === STANDING; }
  get long() { return 2 * Math.max(this.obb.h[0], this.obb.h[1], this.obb.h[2]); }
}

// a colour attribute's values, 0..1, copied out
export function colours(c) { const a = new Float32Array(c.count * 3); for (let i = 0; i < c.count; i++) { a[i * 3] = c.getX(i); a[i * 3 + 1] = c.getY(i); a[i * 3 + 2] = c.getZ(i); } return a; }
function letGo() { this.array = null; }
// Pieces ({ g: a geometry, uv: its one uv if g has none, cov: under a roof?, m: where it lies }) as one geometry, 28 bytes
// a corner: flat normals in bytes, colours in 16 bits with, in their fourth place, whether the face is under the roof: no
// snow, rain or frost on it (render/materials.js patchSnow). The arrays are let go once the graphics card has them (after
// a lost context they are made again: game/structures.js restored).
export function compact(parts) {
  let n = 0; for (const p of parts) { if (p.g.index) p.g = p.g.toNonIndexed(); n += p.g.attributes.position.count; }
  const N = Math.max(3, n), pos = new Float32Array(N * 3), nrm = new Int8Array(N * 4), col = new Uint16Array(N * 4), uv = new Uint16Array(N * 2); let o = 0;
  for (const p of parts) {
    const A = p.g.attributes, P = A.position.array, C = A.color.array, U = A.uv?.array, q = C instanceof Uint16Array ? 1 : 65535, L = A.position.count, cov = p.cov ? 65535 : 0, e = p.m?.elements;
    if (e) for (let k = 0, a = o * 3; k < L * 3; k += 3, a += 3) { const x = P[k], y = P[k + 1], z = P[k + 2]; pos[a] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[a + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[a + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
    else pos.set(P, o * 3);
    for (let k = 0; k < L; k++) {
      const c = (o + k) * 4, t = (o + k) * 2;
      for (let i = 0; i < 3; i++) col[c + i] = Math.min(65535, C[k * 3 + i] * q);
      col[c + 3] = cov; uv[t] = (U ? U[k * 2] : p.uv[0]) * 65535; uv[t + 1] = (U ? U[k * 2 + 1] : p.uv[1]) * 65535;
    }
    o += L;
  }
  for (let k = 0; k < n; k += 3) {
    const a = k * 3, ux = pos[a + 3] - pos[a], uy = pos[a + 4] - pos[a + 1], uz = pos[a + 5] - pos[a + 2], vx = pos[a + 6] - pos[a], vy = pos[a + 7] - pos[a + 1], vz = pos[a + 8] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = 127 / (Math.sqrt(x * x + y * y + z * z) || 1);
    for (let q = k * 4; q < k * 4 + 12; q += 4) { nrm[q] = Math.round(x * l); nrm[q + 1] = Math.round(y * l); nrm[q + 2] = Math.round(z * l); }
  }
  const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(col, 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).onUpload(letGo)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true).onUpload(letGo));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true).onUpload(letGo)); ib.onUpload(letGo);
  g.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 3, 0, true)); g.setAttribute('aCover', new THREE.InterleavedBufferAttribute(ib, 1, 3, true));
  return g;
}
// (every part is painted from one plain texel of the atlas; one that ever isn't keeps its own geometry)
function flatUv(g) { const u = g.attributes.uv?.array; if (!u || g.index || !g.attributes.color) return false; for (let k = 2; k < u.length; k++) if (u[k] !== u[k & 1]) return false; return true; }
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const FOOT = { sill: 1, pier: 1, foundation: 1, log: 1, beam: 1 }; // (what a wall stands on)
let SID = 0;
export class Structure {
  constructor(game, x, y, z, yaw, o = {}) {
    this.game = game; this.x = x; this.y = y; this.z = z; this.yaw = yaw;
    this.id = o.id || `s${SID++}`; this.kind = o.kind || 'building'; this.site = o.site || null;
    this.members = []; this.mesh = null; this.dirty = false; this.rev = 0;
    this.prepared = false; this.mat = null;
  }
  add(geo, o) { const m = new Member(this.members.length, geo, o); this.members.push(m); return m; }
  // the members as one mesh, placed in the world
  finish(mat) {
    this.mat = mat; this.repack(); this.built = false;
    const m = new THREE.Mesh(this.bounds(), mat);
    m.position.set(this.x, this.y, this.z); m.rotation.set(0, this.yaw, 0);
    m.updateMatrix(); m.matrixAutoUpdate = false;
    m.userData.structure = this;
    this.mesh = m;
    this.game.scene.add(m);
    this.game.structures?.add(this);
    return m;
  }
  // The members' corners and colours into one array each (Member, above). Done again once the years have been lived
  // through (age.js), to let go of what rotted away to nothing in them.
  repack() {
    const keep = this.members.filter((m) => m.state !== GONE && (!m.raw || flatUv(m.raw)));
    let n = 0; for (const m of keep) n += m.n;
    const pack = { pos: new Float32Array(n * 3), col: new Uint16Array(n * 3) }; let o = 0;
    for (const m of keep) {
      if (m.raw) {
        const c = m.raw.attributes.color.array, u = m.raw.attributes.uv.array;
        pack.pos.set(m.raw.attributes.position.array, o * 3);
        for (let k = 0; k < c.length; k++) pack.col[o * 3 + k] = Math.round(Math.min(1, Math.max(0, c[k])) * 65535);
        if (!this.uv || this.uv[0] !== u[0] || this.uv[1] !== u[1]) this.uv = [u[0], u[1]];
        m.uv = this.uv; m.raw = null;
      } else { const a = m.o * 3, b = a + m.n * 3; pack.pos.set(m.pack.pos.subarray(a, b), o * 3); pack.col.set(m.pack.col.subarray(a, b), o * 3); }
      m.pack = pack; m.o = o; o += m.n;
    }
    for (const m of this.members) if (m.state === GONE) { m.raw = null; m.pack = pack; m.o = m.n = 0; m.uv ||= [0, 0]; }
  }
  get up() { return this.members.filter((m) => m.state === STANDING && m.n); }
  // Where a structure is too far off to be seen (render/farland.js) its mesh is only its bounds, with nothing to draw:
  // build() makes the rest as you come near it, and unbuild() lets it go again.
  bounds(list = this.up) {
    const g = new THREE.BufferGeometry(), s = g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9, r = 0;
    if (!list.length) return g;
    for (const m of list) { const [P, a, b] = m.span; for (let k = a; k < b; k += 3) { const x = P[k], y = P[k + 1], z = P[k + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; } }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    for (const m of list) { const [P, a, b] = m.span; for (let k = a; k < b; k += 3) { const d = (P[k] - cx) ** 2 + (P[k + 1] - cy) ** 2 + (P[k + 2] - cz) ** 2; if (d > r) r = d; } }
    s.center.set(cx, cy, cz); s.radius = Math.sqrt(r);
    return g;
  }
  build() {
    if (this.built || !this.mesh) return; this.built = true;
    const old = this.mesh.geometry; this.mesh.geometry = this.mergedOf(this.up, old.boundingSphere); old.dispose();
  }
  unbuild() {
    if (!this.built) return; this.built = false;
    const old = this.mesh.geometry, g = new THREE.BufferGeometry(); g.boundingSphere = old.boundingSphere; this.mesh.geometry = g; old.dispose();
  }
  mergedOf(list, sphere = null) {
    const g = compact(list.map((m) => ({ g: m.view, uv: m.uv, cov: (m.cov ??= this.covered(m)) })));
    g.boundingSphere = sphere || this.bounds(list).boundingSphere; return g;
  }
  // is there roof over a point (structure space) above height top?
  coveredAt(lp, top) {
    for (const i of this.restCell2(lp.x, lp.z)) { const r = this.members[i]; if (r.state !== STANDING || !COVERS[r.kind]) continue; if (obbAabb(r.obb).y0 > top - 0.05 && obbContainsXZ(r.obb, lp.x, lp.z, 0.05)) return true; }
    return false;
  }
  // is there roof (or a ceiling, a loft floor) over a member, still standing?
  covered(m) {
    if (m.layer === 'outer' || m.kind === 'roofing' || m.kind === 'ridgecap' || !this.restCells && !this.age) return false;
    const c = m.obb.c, top = obbAabb(m.obb).y1;
    for (const i of this.restCell2(c.x, c.z)) { const r = this.members[i]; if (r === m || r.state !== STANDING || !COVERS[r.kind]) continue; if (obbAabb(r.obb).y0 > top - 0.05 && obbContainsXZ(r.obb, c.x, c.z, 0.05)) return true; }
    return false;
  }
  remesh() {
    if (!this.mesh) return;
    for (const m of this.members) m.cov = undefined; // (what is under the roof may have changed with it)
    const old = this.mesh.geometry, was = this.built; this.mesh.geometry = this.bounds(); old.dispose();
    this.built = false; if (was) this.build();
    this.dirty = false; this.rev++;
  }
  // structure space <-> the world (the mesh's own matrix: some builders move their mesh after finishing it)
  get M() { if (this.mesh.matrixAutoUpdate) this.mesh.updateMatrix(); return this.mesh.matrix; }
  toWorld(v, out = new THREE.Vector3()) { return out.copy(v).applyMatrix4(this.M); }
  toLocal(v, out = new THREE.Vector3()) { return out.copy(v).applyMatrix4(this.Mi); }
  get Mi() { const M = this.M, e = M.elements; if (!this._mi || this._mk !== e[12] + e[13] * 7 + e[14] * 13 + e[0] * 3 + e[2] * 5) { this._mi = (this._mi || new THREE.Matrix4()).copy(M).invert(); this._mk = e[12] + e[13] * 7 + e[14] * 13 + e[0] * 3 + e[2] * 5; } return this._mi; }
  get radius() { const g = this.mesh?.geometry; if (!g) return 1; if (!g.boundingSphere) g.computeBoundingSphere(); return g.boundingSphere.radius; }
  get center() { const g = this.mesh.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); return this.toWorld(g.boundingSphere.center); }

  // ---------------------------------------------------------------- what touches what (first time it's needed)
  prepare() {
    if (this.prepared) return; this.prepared = true;
    const PT = (this.game.prepT ||= { contact: 0, ground: 0, sides: 0, link: 0 }); let t0 = performance.now();
    const ms = this.members, n = ms.length;
    // broad phase: a half-metre grid of the members' bounds (a board running the width of the house is in a
    // row of cells, not in every pair), then the boxes themselves
    const bb = ms.map((m) => obbAabb(m.obb)), Cs = 0.5, eps = 0.035, cells = new Map(), stamp = new Int32Array(n).fill(-1);
    for (const m of ms) m.links = [];
    for (let i = 0; i < n; i++) {
      const A = bb[i];
      for (let a = Math.floor((A.x0 - eps) / Cs); a <= Math.floor((A.x1 + eps) / Cs); a++) for (let c = Math.floor((A.y0 - eps) / Cs); c <= Math.floor((A.y1 + eps) / Cs); c++) for (let d = Math.floor((A.z0 - eps) / Cs); d <= Math.floor((A.z1 + eps) / Cs); d++) {
        const k = (a * 73856093) ^ (c * 19349663) ^ (d * 83492791); let L = cells.get(k); if (!L) cells.set(k, L = []);
        for (const j of L) {
          if (stamp[j] === i) continue; stamp[j] = i;
          const B = bb[j];
          if (B.x0 > A.x1 + eps || A.x0 > B.x1 + eps || B.y0 > A.y1 + eps || A.y0 > B.y1 + eps || B.z0 > A.z1 + eps || A.z0 > B.z1 + eps) continue;
          if (!obbTouch(ms[i].obb, ms[j].obb, eps)) continue;
          ms[i].links.push(j); ms[j].links.push(i);
        }
        L.push(i);
      }
    }
    PT.contact += performance.now() - t0; t0 = performance.now();
    // on the ground: the lowest corners at or under the ground as drawn
    const M = this.M, cs = [];
    // (only what reaches down to the highest ground under the building can be on the ground: five samples)
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const A of bb) { x0 = Math.min(x0, A.x0); x1 = Math.max(x1, A.x1); z0 = Math.min(z0, A.z0); z1 = Math.max(z1, A.z1); }
    let gMax = -1e9; for (const [a, c] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) { const w = this.toWorld(_v.set(a, 0, c)); gMax = Math.max(gMax, this.toLocal(_v.set(w.x, groundAt(w.x, w.z), w.z)).y); }
    // (the ground under a corner, remembered: the boards of a course share their corners)
    const gmemo = new Map(), gAt = (x, z) => { const k = Math.round(x * 50) * 1048576 + Math.round(z * 50); let h = gmemo.get(k); if (h === undefined) gmemo.set(k, h = groundAt(x, z)); return h; };
    for (const m of ms) {
      if (m.anchor || bb[m.i].y0 > gMax + 0.2) continue;
      obbCorners(m.obb, cs); let lo = 1e9; for (const c of cs) { c.applyMatrix4(M); lo = Math.min(lo, c.y); }
      for (const c of cs) if (c.y < lo + 0.06 && c.y <= gAt(c.x, c.z) + 0.14) { m.anchor = true; break; }
    }
    PT.ground += performance.now() - t0; t0 = performance.now();
    // (what it was when the world was made: a save keeps only what has changed since; age.js sets it after the years)
    if (!this.age && !this.gen) this.gen = Uint8Array.from(ms, (m) => m.state);
    // the ends each long member rests on, sound; and whether anything rests on it
    for (const m of ms) m.sides0 = this.sides(m);
    for (const m of ms) m.carries = m.links.some((j) => ms[j].obb.c.y > m.obb.c.y + 0.12);
    for (const m of ms) m.y0 = obbAabb(m.obb).y0;
    for (const m of ms) { const o = m.obb, k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2; m.upright = Math.abs(o.u[k].y) > 0.85 && o.h[k] > 0.5 && m.layer !== 'content'; }
    if (this.hung) { // (a bridge on its cables: what the ground does not reach through what it touches hangs, and is given as held)
      const seen = new Set(ms.filter((m) => m.anchor)), q = [...seen];
      const spread = () => { while (q.length) { const a = q.pop(); for (const j of a.links) { const m = ms[j]; if (!seen.has(m) && (m.obb.c.y >= a.y0 - 0.02)) { seen.add(m); q.push(m); } } } };
      spread(); for (const m of ms) if (!seen.has(m)) { m.anchor = true; seen.add(m); q.push(m); spread(); }
    }
    PT.sides += performance.now() - t0; t0 = performance.now();
    this.linkWorld();
    PT.link += performance.now() - t0;
  }
  // which ends of a long lying member are held: by a member below it or beside it at that end
  sides(m) {
    const o = m.obb, k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2, ax = o.u[k];
    if (Math.abs(ax.y) > 0.75 || o.h[k] < 0.6) return 0; // (upright, or short: not a span)
    let s = 0;
    for (const j of m.links) {
      const n = this.members[j]; if (n.state !== STANDING) continue;
      if (n.obb.c.y > o.c.y + o.h[1] * 0.5 + 0.25 && !n.anchor) continue; // (what lies on it does not hold it up)
      const t = _v.subVectors(n.obb.c, o.c).dot(ax), tt = Math.max(-o.h[k], Math.min(o.h[k], t));
      if (tt < -o.h[k] * 0.3) s |= 1; else if (tt > o.h[k] * 0.3) s |= 2; else s |= 4;
    }
    return s;
  }
  // ---------------------------------------------------------------- what stands and what comes down
  // From the members on the ground, through what still stands, to everything held; then each long lying
  // member that has lost an end it rested on. Returns the members that came down this time.
  settle(cause = 'settle') {
    this.prepare();
    const ms = this.members, fell = [];
    for (let round = 0; round < 5; round++) {
      let n0 = fell.length;
      for (let pass = 0; pass < 12; pass++) {
        // the load goes down: support passes from a member to what stands on it or beside it, not to what hangs
        // under it, except a light piece nailed on below (a ceiling board, a sash, a shutter), which holds
        // nothing up itself
        const held = new Uint8Array(ms.length), depth = new Int32Array(ms.length).fill(1 << 30), q = [];
        for (const m of ms) if (m.state === STANDING && m.anchor && m.cond > 0.04) { held[m.i] = 1; depth[m.i] = 0; q.push(m.i); }
        for (let qi = 0; qi < q.length; qi++) {
          const i = q[qi], a = ms[i], ay = a.obb.c.y;
          for (const j of a.links) {
            const b = ms[j]; if (held[j] === 1 || b.state !== STANDING || b.cond <= 0.04) continue; // (met first as hanging, it may yet stand on something)
            if (a.kind === 'chimney' && b.kind !== 'chimney' && b.kind !== 'lintel') continue; // (a chimney stands on its own: it holds up no framing)
            if (b.obb.c.y >= a.y0 - 0.02 || b.anchor) { held[j] = 1; depth[j] = depth[i] + 1; q.push(j); } // (not under it: a long sloped rafter holds a deck board at its foot)
            else if (!held[j] && (b.layer === 'content' || b.mass < 45 && !b.carries)) held[j] = 2; // (hangs from it: held, but holds nothing; what hangs on a wall, papers, pegs, a shelf)
          }
        }
        // the load on each, from the top down: its own weight and what rests on it, passed on to what holds it
        // nearer the ground (those of its neighbours fewer steps from the ground, shared evenly); what carries
        // more than it can bear gives way (four porch posts under the roof of a house whose walls have gone)
        const over = this.overloaded(held, depth, cause);
        let any = false;
        for (const m of ms) {
          if (m.state !== STANDING) continue;
          let down = !held[m.i] || m.cond <= 0.04 || over.has(m.i);
          if (!down && m.sides0) { const s = this.sides(m); if ((m.sides0 & 3) === 3 && (s & 3) !== 3 && !(s & 4) && m.long > 1.4) down = true; else if (!s) down = true; }
          if (down) { this.fall(m, cause); fell.push(m); any = true; }
        }
        if (!any) break;
      }
      // and the assemblies: a stud wall stripped of its bracing (the boards nailed across it) or of most of its
      // studs racks and goes over; a log wall that has lost half its logs goes; a roof side that has lost most
      // of its rafters comes down as a slab. Then what they held is looked at again.
      if (cause !== 'audit' && cause !== 'load') this.rack(cause, fell);
      if (fell.length === n0) break;
    }
    if (fell.length || this.dirty) { this.dirty = true; this.derive(); } // (a board pried off changes the wall though nothing falls)
    this.flush();
    return fell;
  }
  overloaded(held, depth, cause) {
    const out = new Set(); if (cause === 'audit') return out;
    const ms = this.members, order = [...q2(held)].sort((a, b) => ms[b].obb.c.y - ms[a].obb.c.y), load = new Float32Array(ms.length); // (from the top down)
    function* q2(h) { for (let i = 0; i < h.length; i++) if (h[i] === 1) yield i; }
    for (const i of order) {
      const m = ms[i]; load[i] += m.mass + (m.extLoad || 0); // (and what lies on it from outside: a tree)
      // (shared by what holds it, each as much as it can bear: the stiff members take the load, not the trim;
      // what is on the ground takes it straight down; a chimney's weight goes down the chimney)
      const sup = []; let W = 0;
      for (const j of m.links) {
        if (held[j] !== 1) continue;
        const n = ms[j]; if (!(n.anchor || n.obb.c.y < m.obb.c.y - 0.05)) continue; // (what is under it) if ((m.kind === 'chimney') !== (n.kind === 'chimney') && n.kind !== 'lintel' && m.kind !== 'lintel') continue;
        const w = n.anchor ? 1e9 : this.capacity(n); sup.push([j, w]); W += w;
      }
      if (!sup.length) continue;
      for (const [j, w] of sup) load[j] += load[i] * w / W;
    }
    // (only the uprights are judged so: a post, a stud, a leg; what lies along on many supports has its span rule)
    for (const i of order) { const m = ms[i]; if (m.anchor || m.mat === 'stone' || m.mat === 'brick' || !m.upright) continue; if (load[i] * 9.8 > this.columnCapacity(m)) out.add(i); }
    return out;
  }
  // what an upright (a post, a stud, a leg) bears before it buckles or crushes (N): Euler's load for a column
  // of its section and length, π²EI/L², where the length that counts is shortened by every board still
  // nailed across it (a stud in a sheathed wall can't bow; a bare one five metres tall goes at a few kN);
  // crushing (about 20 MPa on its section) the most it ever takes; rot weakens both
  columnCapacity(m) {
    const o = m.obb, k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2, d = [0, 1, 2].filter((j) => j !== k).map((j) => 2 * o.h[j]).sort((a, b) => a - b);
    const L = 2 * o.h[k], I = d[1] * d[0] ** 3 / 12, area = d[0] * d[1];
    let braces = 0; for (const j of m.links) { const n = this.members[j]; if (n.state === STANDING && BRACE[n.kind]) braces++; }
    const Le = L / (1 + braces), E = 1e10 * m.strength;
    const sound = Math.max(0.05, m.cond) ** 1.3;
    return Math.min(Math.PI * Math.PI * E * I / (Le * Le), 2e7 * area * m.strength) * sound;
  }
  // what a member bears before it gives (N): by what it is, how big, how sound
  capacity(m) { return 30000 * m.strength * Math.max(0.08, m.cond) ** 1.3 * Math.sqrt(Math.max(1, m.mass) / 20); }
  groups() {
    if (this._groups) return this._groups;
    const G = new Map();
    for (const m of this.members) if (m.group) { let g = G.get(m.group); if (!g) G.set(m.group, g = []); g.push(m); }
    return (this._groups = G);
  }
  rack(cause, fell) {
    const share = (L, test) => { const all = L.filter(test); return all.length ? all.filter((m) => m.state === STANDING).length / all.length : 1; };
    for (const [id, L] of this.groups()) {
      if (!L.some((m) => m.state === STANDING)) continue;
      if (L.some((m) => m.held) && cause !== 'tree' && cause !== 'struck' && cause !== 'flood' && cause !== 'slide' && cause !== 'wind') continue; // (it stood when it was let go: held by what it is nailed to)
      let go = false;
      if (id[0] === 'w') {
        const logs = L.some((m) => m.kind === 'log');
        if (logs) go = share(L, (m) => m.kind === 'log') < 0.5;
        else go = share(L, (m) => m.kind === 'siding' || m.kind === 'sheathing' || m.kind === 'batten') < 0.3 || share(L, (m) => m.kind === 'stud') < 0.45;
        if (!go && cause === 'rot') go = this.footless(L);
      } else if (id[0] === 'r' || id[0] === 's') go = share(L, (m) => m.kind === 'rafter') < 0.5;
      if (!go) continue;
      for (const m of L) if (m.state === STANDING && !m.anchor) { m._rack = true; this.fall(m, cause); fell.push(m); }
    }
    if (cause === 'rot') this.lofts(cause, fell);
    if (cause !== 'audit') this.roofs(cause, fell);
  }
  // what bears a roof or an upper floor: the posts and studs, the logs, the stone
  bearers() { return (this._bears ||= this.members.filter((m) => (m.upright || m.kind === 'log' || m.mat === 'stone' && m.kind !== 'chimney' && m.kind !== 'hearth' && m.kind !== 'lintel') && m.layer !== 'content' && !/^[rs]/.test(m.group || ''))); }
  // An upper floor (or a ceiling's joists) needs a wall under both ends of each joist: nailed to everything round it, the
  // whole of one hung on a strip of sheathing and one stud, or on the stovepipe.
  lofts(cause, fell) {
    const ms = this.members, up = (m) => m.state === STANDING;
    if (!this._lofts) {
      this._lofts = []; const B = this.bearers().map((m) => { const o = m.obb, k = m.upright ? 1 : o.h[0] >= o.h[2] ? 0 : 2, A = obbAabb(o); return { m, y1: A.y1, x: o.c.x, z: o.c.z, ux: m.upright ? 0 : o.u[k].x, uz: m.upright ? 0 : o.u[k].z, h: o.h[k] }; });
      for (const m of ms) {
        if (m.kind !== 'joist' || m.long < 1.4 || m.y0 < 1.6) continue;
        const o = m.obb, k = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2; if (Math.abs(o.u[k].y) > 0.3) continue;
        const ends = [-1, 1].map((s) => { const x = o.c.x + o.u[k].x * o.h[k] * s, z = o.c.z + o.u[k].z * o.h[k] * s; return B.filter((b) => { if (b.y1 < m.y0 - 0.5 || b.m.y0 > m.y0) return false; const t = Math.max(-b.h, Math.min(b.h, (x - b.x) * b.ux + (z - b.z) * b.uz)); return Math.hypot(x - b.x - b.ux * t, z - b.z - b.uz * t) < 1.5; }).map((b) => b.m); });
        if (ends[0].length && ends[1].length) this._lofts.push([m, ends]); // (only what was built so)
      }
    }
    for (const [m, ends] of this._lofts) if (up(m) && !m.anchor && !ends.every((L) => L.some(up))) { this.fall(m, cause); fell.push(m); }
  }
  gablesOf(k, sides) {
    const G = (this._gables ||= new Map()); if (G.has(k)) return G.get(k);
    const A = sides.flat().filter((m) => m.kind === 'rafter').map((m) => obbAabb(m.obb)), x0 = Math.min(...A.map((a) => a.x0)) - 0.5, x1 = Math.max(...A.map((a) => a.x1)) + 0.5, z0 = Math.min(...A.map((a) => a.z0)), z1 = Math.max(...A.map((a) => a.z1)), y0 = Math.min(...A.map((a) => a.y0)) - 0.6;
    const L = this.members.filter((m) => m.kind === 'gable' && m.obb.c.x > x0 && m.obb.c.x < x1 && m.obb.c.z > z0 && m.obb.c.z < z1 && m.obb.c.y > y0); G.set(k, L); return L;
  }
  // A wall whose sill has rotted from under it: the boards nailed over it carry it a while, reaching the ground as they do,
  // and it comes down when they and the studs have gone soft too (the less that is left under its foot, the sooner).
  footless(L) {
    const ms = this.members, up = L.filter((m) => m.state === STANDING && m.kind !== 'glass' && m.kind !== 'daub'), frame = L.filter((m) => m.kind === 'stud' || m.kind === 'log'); if (!frame.length || !up.length) return false;
    const y = Math.min(...frame.map((m) => m.y0)), foot = frame.filter((m) => m.y0 < y + 0.15);
    const on = (m) => { let had = false; for (const j of m.links) { const n = ms[j]; if (!FOOT[n.kind] || n.obb.c.y > m.obb.c.y - 0.05) continue; if (n.state === STANDING) return 1; had = true; } return m.anchor ? (had ? 0.5 : 1) : 0; }; // (its sill gone, a stud's end in the dirt is half a footing)
    const borne = foot.reduce((a, m) => a + (m.state === STANDING ? on(m) : 0), 0) / foot.length;
    return borne < 0.6 && up.reduce((a, m) => a + m.cond, 0) / L.length < 0.62 - 0.4 * borne;
  }
  // A roof has to have something under it on more than one side. Everything in it is nailed to everything else, so what
  // holds any of it held all of it: a whole roof stood on one post. It comes down if its weight is not over what bears it
  // (the posts, studs and logs that reach up to it), or if those stand all in a line; and a side of it comes down where
  // its eave runs more than six and a half metres over nothing. Returns what is wrong with them, if only asked (cause null).
  roofs(cause, fell) {
    const ms = this.members, up = (m) => m.state === STANDING, bad = [];
    this.bearers();
    if (!this._roofs) { this._roofs = new Map(); for (const [id, L] of this.groups()) if (/^[rs]/.test(id) && L.some((m) => m.kind === 'rafter')) { const k = id.replace(/[+-]$/, ''); if (!this._roofs.has(k)) this._roofs.set(k, []); this._roofs.get(k).push(L); } }
    if (!this._roofs.size) return bad;
    const sig = this._bears.reduce((n, m) => n + up(m), 0);
    for (const [k, sides] of this._roofs) {
      const all = sides.flat().filter(up), raf = all.filter((m) => m.kind === 'rafter');
      if (!raf.length) { if (cause === 'rot') for (const m of this.gablesOf(k, sides)) if (up(m) && !m.anchor) { this.fall(m, cause); fell.push(m); } continue; } // (a gable's boards are nailed to its rafters)
      const soft = cause === 'rot' ? 1 - raf.reduce((n, m) => n + m.cond, 0) / raf.length : 0, key = sig * 10000 + all.length + Math.floor(soft * 10) / 20 + (cause === 'rot' ? 0.01 : 0); // (rotten, it bears less: it can't hang out past what is under it, nor span as far)
      if ((this._roofOk ||= new Map()).get(k) === key) continue; // (looked at, and nothing has gone since)
      // (each rafter as a line in plan, along z: where it is and how high its underside is)
      const line = raf.map((m) => { const o = m.obb, i = o.h[0] >= o.h[1] && o.h[0] >= o.h[2] ? 0 : o.h[1] >= o.h[2] ? 1 : 2, u = o.u[i], h = o.h[i], s = u.z < 0 ? -1 : 1; return { m, x: o.c.x, z0: o.c.z - Math.abs(u.z) * h, z1: o.c.z + Math.abs(u.z) * h, y: o.c.y, zc: o.c.z, p: u.y * s / (Math.abs(u.z) || 1e-3) }; });
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const r of line) { x0 = Math.min(x0, r.x); x1 = Math.max(x1, r.x); z0 = Math.min(z0, r.z0); z1 = Math.max(z1, r.z1); }
      const under = (z) => { let y = 1e9; for (const r of line) if (z > r.z0 - 0.3 && z < r.z1 + 0.3) y = Math.min(y, r.y + (z - r.zc) * r.p); return y; };
      const pts = [], B = (x, z, top) => { if (x > x0 - 0.5 && x < x1 + 0.5 && z > z0 - 0.4 && z < z1 + 0.4) { const u = under(z); if (u < 1e8 && top > u - 0.75) pts.push([x, z]); } };
      for (const m of this._bears) {
        if (!up(m) || !m.anchor && !m.links.some((j) => up(ms[j]) && ms[j].obb.c.y < m.obb.c.y - 0.1)) continue;
        const o = m.obb, A = obbAabb(o); if (m.upright) { B(o.c.x, o.c.z, A.y1); continue; }
        const i = o.h[0] >= o.h[2] ? 0 : 2, n = Math.max(1, Math.round(o.h[i] / 0.4)); for (let q = -n; q <= n; q++) B(o.c.x + o.u[i].x * o.h[i] * q / n, o.c.z + o.u[i].z * o.h[i] * q / n, A.y1);
      }
      let cx = 0, cz = 0, w = 0; for (const m of all) { cx += m.obb.c.x * m.mass; cz += m.obb.c.z * m.mass; w += m.mass; } cx /= w; cz /= w;
      let go = !pts.length; const lap = cause === 'rot' ? 0.35 - soft * 2 : 0.35;
      for (let a = 0; a < 12 && !go; a++) { const c = Math.cos(a * Math.PI / 12), s = Math.sin(a * Math.PI / 12); let lo = 1e9, hi = -1e9; for (const [x, z] of pts) { const d = x * c + z * s; lo = Math.min(lo, d); hi = Math.max(hi, d); } const d = cx * c + cz * s; go = hi - lo < 0.8 || d > hi + lap || d < lo - lap; }
      const down = new Set(go ? all : []);
      if (!go) for (const L of sides) {
        const R = line.filter((r) => L.includes(r.m)); if (!R.length) continue;
        const eave = R[0].p > 0 ? Math.min(...R.map((r) => r.z0)) : Math.max(...R.map((r) => r.z1)), a = Math.min(...R.map((r) => r.x)), e = Math.max(...R.map((r) => r.x));
        const near = Math.max(1.1, 0.45 * Math.max(...R.map((r) => r.z1 - r.z0))); // (a deep overhang's wall stands well in from it)
        const xs = pts.filter((p) => Math.abs(p[1] - eave) < near).map((p) => p[0]).sort((p, q) => p - q); let gap = xs.length ? Math.max((xs[0] - a) * 2, (e - xs[xs.length - 1]) * 2) : 99;
        for (let i = 1; i < xs.length; i++) gap = Math.max(gap, xs[i] - xs[i - 1]);
        if (gap > 6.5 - soft * 4) for (const m of L) if (up(m)) down.add(m);
      }
      if (!down.size) { this._roofOk.set(k, key); continue; }
      bad.push([k, go ? 'over nothing' : 'eave', pts.length, down.size]); if (cause === null) continue;
      if (go) for (const m of ms) if (up(m) && !m.group && /^(ridge|ridgecap|blocking)$/.test(m.kind) && m.obb.c.x > x0 - 1 && m.obb.c.x < x1 + 1 && m.obb.c.z > z0 && m.obb.c.z < z1 && m.obb.c.y > under(m.obb.c.z) - 0.5) down.add(m);
      for (const m of down) if (!m.anchor) { this.fall(m, cause); fell.push(m); }
    }
    return bad;
  }
  // a member comes away (to the debris: game/debris.js), with what it was given. Struck (given a velocity) it
  // goes at once; let go (its support gone) it waits for the rest of what goes with it, to fall as one
  fall(m, cause, vel = null, spin = null) {
    if (m.state !== STANDING) return;
    m.state = FALLEN; m.cause = cause; this.dirty = true;
    if (this.quiet) { (this.quietFell ||= []).push(m); return; } // (world/structure/age.js lays these down afterwards)
    if (vel) { for (const k of this.members) k.held = false; this.shock = new THREE.Vector3(vel.x, 0, vel.z); m._vel = vel; m._spin = spin; if (!this.game.collapse?.ready) { this.game.debris?.spawn(this, m, vel, spin); return; } } // (struck: it goes with what goes with it, joined as built: game/collapse.js)
    (this.pend ||= []).push(m);
  }
  // what let go together, connected, falls together: one body, tipping about its foot
  flush() {
    const P = this.pend; if (!P || !P.length) return; this.pend = [];
    const inP = new Set(P), seen = new Set(), dbr = this.game.debris; if (!dbr) return;
    const c = this.center, sh = this.shock && this.shock.lengthSq() > 1e-4 ? this.shock.clone().normalize() : null;
    for (const m of P) {
      if (seen.has(m)) continue;
      const comp = [], q = [m]; seen.add(m);
      while (q.length) { const a = q.pop(); comp.push(a); for (const j of a.links || []) { const b = this.members[j]; if (inP.has(b) && !seen.has(b) && (b.group === a.group || !a.group || !b.group)) { seen.add(b); q.push(b); } } }
      // (physics, joined as built: game/collapse.js; the old way if it isn't ready)
      if (this.game.collapse?.add(this, comp, comp.some((k) => k._rack) ? 'rack' : 'loose')) continue;
      if (comp.length === 1) { dbr.spawn(this, m, null, null); continue; }
      // (which way it goes over: the way it was pushed, else outward from the middle of the house)
      let cx = 0, cz = 0; for (const k of comp) { const w = this.toWorld(_v.copy(k.obb.c)); cx += w.x; cz += w.z; } cx /= comp.length; cz /= comp.length;
      const out = sh || new THREE.Vector3(cx - c.x, 0, cz - c.z); if (out.lengthSq() < 1e-4) out.set(Math.random() - 0.5, 0, Math.random() - 0.5); out.normalize();
      dbr.spawnCluster(this, comp, out);
    }
  }
  // burnt: the char in its colours
  charMember(m) {
    const c = m.view.attributes.color, k = Math.min(1, m.char) * 0.6; if (!c) return;
    m.col0 ||= colours(c);
    for (let i = 0; i < c.count; i++) c.setXYZ(i, m.col0[i * 3] + (0.07 - m.col0[i * 3]) * k, m.col0[i * 3 + 1] + (0.065 - m.col0[i * 3 + 1]) * k, m.col0[i * 3 + 2] + (0.06 - m.col0[i * 3 + 2]) * k);
    c.needsUpdate = true; this.dirty = true;
  }
  // gone for good (salvaged, burnt to nothing)
  remove(m, cause) { if (m.state === STANDING) { m.state = GONE; m.cause = cause; this.dirty = true; } }

  // ---------------------------------------------------------------- the gameplay building, from the members
  // Every wall collider, floor, room, door, shelter and sleeping place near the building is tied, the first
  // time the building is touched, to the members that make it (by where they are, whoever built them), and
  // from then on stands only as long as enough of them do.
  linkWorld() {
    const g = this.game, c = this.center, r = this.radius + 2, Mi = this.Mi;
    const ms = this.members;
    const loc = (x, y, z) => _w.set(x, y, z).applyMatrix4(Mi);
    const inRect = (f, fn, step = 0.35) => { // sample points over a rotated rectangle (boxCollider form)
      const nx = Math.max(1, Math.ceil(f.hx * 2 / step)), nz = Math.max(1, Math.ceil(f.hz * 2 / step));
      for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
        const lx = -f.hx + (2 * f.hx * a) / nx, lz = -f.hz + (2 * f.hz * b) / nz;
        fn(f.x + lx * f.ca - lz * f.sa, f.z + lx * f.sa + lz * f.ca);
      }
    };
    this.cols = []; this.floorL = []; this.rooms = [];
    if (!this.restCells) this.restGrid();
    const cand = (lx, lz) => this.restCells.get(Math.floor(lx / 0.5) * 4099 + Math.floor(lz / 0.5)) || [];
    // walls: the members inside the collider's box, up to head height
    const seen = new Set();
    g.colliders.query(c.x, c.z, r, (col) => {
      if (seen.has(col) || col.kind === 2) return; seen.add(col);
      const y0 = Math.max(col.y0 ?? -1e9, -1e8), y1 = Math.min(col.y1 ?? 1e9, 1e8);
      const hit = new Set();
      const test = (x, z) => {
        const p0 = loc(x, 0, z), px = p0.x, pz = p0.z;
        for (const i of cand(px, pz)) {
          const m = ms[i];
          if (m.state !== STANDING || m.layer === 'content' || hit.has(m.i)) continue;
          const p = _w.set(px, 0, pz);
          if (!obbContainsXZ(m.obb, p.x, p.z, 0.04)) continue;
          const wy = this.toWorld(m.obb.c, _v).y, hy = Math.max(m.obb.h[0] * Math.abs(m.obb.u[0].y), m.obb.h[1] * Math.abs(m.obb.u[1].y), m.obb.h[2] * Math.abs(m.obb.u[2].y));
          if (wy + hy < y0 || wy - hy > y1) continue;
          hit.add(m.i);
        }
      };
      if (col.box) inRect(col, test, 0.3); else test(col.x, col.z);
      if (!hit.size) return;
      // (only what stands from the floor to head height makes a wall: a roof over a collider's box doesn't)
      const lo = this.toLocal(_v.set(col.x, 0, col.z)), base = this.baseY(lo.x, lo.z);
      const wall = [...hit].filter((i) => { const o = ms[i].obb, A = obbAabb(o); return A.y0 < base + 1.8 && A.y1 > base + 0.3; });
      if (!wall.length) return;
      this.cols.push({ col, ms: wall, v0: wall.reduce((s, i) => s + ms[i].vol, 0), y10: col.y1, on: true });
    });
    // floors: the boards (or the stones) whose top is at the floor's height
    for (const f of g.floors) {
      if (Math.hypot(f.x - c.x, f.z - c.z) > r + f.br) continue;
      const hit = new Set(); let pts = 0;
      inRect(f, (x, z) => {
        pts++;
        const p0 = loc(x, f.y, z), px = p0.x, py = p0.y, pz = p0.z;
        for (const i of cand(px, pz)) {
          const m = ms[i];
          if (m.state !== STANDING || hit.has(m.i)) continue;
          const p = _w.set(px, py, pz), A = obbAabb(m.obb);
          if (A.y1 < p.y - 0.3 || A.y1 > p.y + 0.12 || A.y1 - A.y0 > 1.5) continue;
          if (obbContainsXZ(m.obb, p.x, p.z, 0.02)) hit.add(m.i);
        }
      }, 0.5);
      if (hit.size) { const L = { f, ms: [...hit], on: true, pts }; this.floorL.push(L); f.solid = (x, z) => this.floorSolid(L, x, z); }
    }
    // rooms: what is over them (the roof, a ceiling, a loft floor), sampled on a grid
    for (const f of g.indoors) {
      if (Math.hypot(f.x - c.x, f.z - c.z) > r + f.br) continue;
      const lo = this.toLocal(_v.set(f.x, 0, f.z)), floorY = this.baseY(lo.x, lo.z);
      const cells = [];
      inRect(f, (x, z) => {
        const p = loc(x, 0, z), over = []; p.y = floorY + 1.9; // (structure space: the plan point, at head height over the floor)
        for (const i of cand(p.x, p.z)) { const m = ms[i], A = obbAabb(m.obb); if (A.y0 < p.y || A.y0 > p.y + 9 || m.layer === 'content') continue; if (obbContainsXZ(m.obb, p.x, p.z, 0.0) && Math.max(A.x1 - A.x0, A.z1 - A.z0) > 0.3) over.push(m.i); }
        cells.push({ x, z, over });
      }, 0.5);
      const cov0 = cells.filter((k) => k.over.length).length / Math.max(1, cells.length);
      if (cov0 < 0.3) continue; // (not this building's room)
      this.rooms.push({ f, cells, cov0, on: true, cover: 1 });
    }
  }
  // is there still a board of this floor under a point (world)?
  floorSolid(L, x, z) {
    if (L.ms.every((i) => this.members[i].state === STANDING)) return true;
    const lp = this.toLocal(_w.set(x, L.f.y, z));
    for (const i of this.restCell2(lp.x, lp.z)) { const m = this.members[i]; if (m.state !== STANDING) continue; const A = obbAabb(m.obb); if (Math.abs(A.y1 - lp.y) < 0.12 && A.y1 - A.y0 < 0.6 && obbContainsXZ(m.obb, lp.x, lp.z, 0.1)) return true; }
    return false;
  }
  // the floor (structure space) at a point: the highest floor member a body would stand on near ground level
  // the floor (structure space) at a point: the lowest floorboard over the ground there (a house on a slope
  // stands on tall piers: its floor can be well above its own origin); else the ground
  baseY(lx, lz) {
    const w = this.toWorld(_v.set(lx, 0, lz)), gl = this.toLocal(_v.set(w.x, groundAt(w.x, w.z), w.z)).y;
    let y = 1e9, any = -1e9;
    for (const i of this.restCell2(lx, lz)) {
      const m = this.members[i], A = obbAabb(m.obb); if (A.y1 < gl - 0.2 || A.y1 - A.y0 > 1.2 || !obbContainsXZ(m.obb, lx, lz, 0.1)) continue;
      if (m.kind === 'floor') y = Math.min(y, A.y1); else if (m.kind === 'sill' || m.kind === 'hearth' || m.kind === 'joist') any = Math.max(any, A.y1);
    }
    return y < 1e8 ? y : any > -1e8 ? any : gl;
  }
  derive() {
    if (!this.prepared) return;
    const g = this.game, ms = this.members, standing = (i) => ms[i].state === STANDING;
    for (const L of this.cols) {
      if (!L.on) continue;
      const v = L.ms.reduce((s, i) => s + (standing(i) ? ms[i].vol : 0), 0) / (L.v0 || 1);
      if (v < 0.35) { this.uncol(L); L.on = false; }
      else if (L.wall ??= L.col.box && !g.doors?.some((D) => D.collider === L.col) && Math.min(L.col.hx, L.col.hz) < 0.35 && Math.max(L.col.hx, L.col.hz) > 0.4) this.holes(L);
      else if (v < 0.75) { // (half down: what's left is rubble and a broken wall you can step over in places)
        let top = -1e9; for (const i of L.ms) if (standing(i)) top = Math.max(top, this.toWorld(_v.copy(ms[i].obb.c), _v).y + 0.3);
        if (top < (L.col.y1 ?? 1e9)) { g.colliders.remove(L.col); L.col.y1 = top; g.colliders.insert(L.col); }
      }
    }
    for (const L of this.floorL) {
      if (!L.on) continue;
      // (a floor stays: you stand where a board still is, floorSolid, and fall through where none is)
    }
    for (const R of this.rooms) {
      if (!R.on) continue;
      R.cover = R.cells.filter((k) => k.over.some(standing)).length / Math.max(1, R.cells.length) / Math.max(0.01, R.cov0);
      if (R.cover < 0.55) {
        R.on = false; const i = g.indoors.indexOf(R.f); if (i >= 0) g.indoors.splice(i, 1);
        const inR = (x, z) => g.inside([R.f], x, z);
        for (let k = g.shelters.length - 1; k >= 0; k--) if (inR(g.shelters[k].x, g.shelters[k].z)) g.shelters.splice(k, 1);
        g.interactables.query(R.f.x, R.f.z, R.f.br + 0.5, (o) => { if (o.kind === 'sleep' && inR(o.x, o.z)) g.interactables.remove(o); });
      }
    }
    // a door whose wall has gone comes off its hinges
    for (const D of g.doors || []) {
      if (D.gone || D.S && D.S !== this) continue;
      const L = this.cols.find((k) => !k.on && Math.hypot(k.col.x - D.interact.x, k.col.z - D.interact.z) < (k.col.br ?? 1) + 0.6);
      if (L) g.debris?.dropDoor?.(D, this.ageRnd || null);
    }
  }
  // a wall is there to bump into only where there is wall: its collider off, and the pieces it was cut into
  uncol(L) { const g = this.game; g.colliders.remove(L.col); for (const c of L.cut || []) g.colliders.remove(c); L.cut = null; L.gaps = null; }
  // The holes in a wall: where enough of it is gone, from the outer boards through to the inner, that a body fits
  // (0.7 m high and 0.4 m wide, its foot no higher than your chest). The studs don't count: you turn a shoulder between
  // them. The wall's one collider is cut round the holes, up to the foot of each; how you get through one
  // that doesn't reach the floor, or your ducking under the head of one, is the player's (game/player.js, gapNear).
  holes(L) {
    const ms = this.members, up = L.ms.filter((i) => ms[i].state === STANDING);
    if (up.length === (L.was ?? L.ms.length)) return; L.was = up.length;
    const c = L.col, long = c.hx >= c.hz, H = long ? c.hx : c.hz, T = long ? c.hz : c.hx, g = this.game;
    const at = (t, o = 0) => { const lx = long ? t : o, lz = long ? o : t; return [c.x + lx * c.ca - lz * c.sa, c.z + lx * c.sa + lz * c.ca]; };
    const [ax, az] = at(-H), [bx, bz] = at(H), tx = (bx - ax) / (2 * H), tz = (bz - az) / (2 * H);
    const mid = this.toLocal(_v.set(c.x, 0, c.z)), base = this.toWorld(_v.set(mid.x, this.baseY(mid.x, mid.z), mid.z)).y;
    // what each standing piece shuts, along the wall and up it
    const st = 0.1, n = Math.max(1, Math.round(2 * H / st)), shut = Array.from({ length: n }, () => []), cs = [];
    for (const i of up) {
      const m = ms[i]; obbCorners(m.obb, cs); let t0 = 1e9, t1 = -1e9, y0 = 1e9, y1 = -1e9, o0 = 1e9, o1 = -1e9;
      for (const q of cs) { this.toWorld(q, q); const dx = q.x - c.x, dz = q.z - c.z, t = dx * tx + dz * tz, o = dx * -tz + dz * tx; t0 = Math.min(t0, t); t1 = Math.max(t1, t); o0 = Math.min(o0, o); o1 = Math.max(o1, o); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      if (o1 < -T || o0 > T || y1 < base + 0.05 || t1 - t0 < 0.13 && y1 - y0 > 0.4) continue; // (beside the wall; under the floor; a stud, a jamb, a batten)
      const a = Math.max(0, Math.ceil((t0 + H) / st - 0.7)), e = Math.min(n - 1, Math.floor((t1 + H) / st - 0.3));
      for (let k = a; k <= e; k++) shut[k].push([y0, y1]);
    }
    // the best way through each length of it: [foot, head]
    const free = shut.map((S) => {
      S.sort((p, q) => p[0] - q[0]); let y = base, best = null; const TOP = base + 2.2;
      for (const [y0, y1] of [...S, [TOP, TOP]]) { const h = Math.min(y0, TOP); if (h - y >= 0.7 && y <= base + 1.3 && (!best || h - y > best[1] - best[0])) best = [y, h]; y = Math.max(y, y1); }
      return best;
    });
    const gaps = [];
    for (let k = 0; k < n; k++) {
      if (!free[k]) continue; let [lo, hi] = free[k], e = k + 1;
      while (e < n && free[e] && Math.min(hi, free[e][1]) - Math.max(lo, free[e][0]) >= 0.7 && Math.max(lo, free[e][0]) - Math.min(lo, free[e][0]) < 0.45) { lo = Math.max(lo, free[e][0]); hi = Math.min(hi, free[e][1]); e++; }
      if ((e - k) * st >= 0.39) { const a = -H + k * st, b = -H + e * st; gaps.push({ a, b, y0: lo, y1: hi >= base + 2.15 ? hi + 9 : hi }); k = e - 1; }
    }
    this.uncol(L);
    if (!gaps.length) { g.colliders.insert(c); return; }
    // (never narrower to walk than your shoulders: the ends of the boards give a little)
    L.cut = []; let t = -H;
    const piece = (a, b, y1) => { if (b - a < 0.03) return; const [x, z] = at((a + b) / 2), h = (b - a) / 2, q = { ...c, x, z, hx: long ? h : c.hx, hz: long ? c.hz : h, y1, _cells: null, _st: 0 }; q.br = Math.hypot(q.hx, q.hz); g.colliders.insert(q); L.cut.push(q); };
    for (const G of gaps) {
      const w = Math.max(0, 0.86 - (G.b - G.a)) / 2, a = Math.max(t, G.a - w), b = Math.min(H, G.b + w);
      piece(t, a, c.y1); if (G.y0 > base + 0.12) piece(a, b, G.y0); t = b;
      const [x, z] = at((a + b) / 2); Object.assign(G, { x, z, half: (b - a) / 2, tx, tz, T });
    }
    piece(t, H, c.y1); L.gaps = gaps;
  }
  // how far over a point (world) the next thing over your head is, a deck, a ceiling, a loft's floor: up to 3 m
  headroom(x, y, z) {
    const lp = this.toLocal(_w.set(x, y, z)), px = lp.x, py = lp.y, pz = lp.z; let h = 3;
    for (const i of this.restCell2(px, pz)) { const m = this.members[i]; if (m.state !== STANDING || !COVERS[m.kind]) continue; const y0 = (m.y0 ??= obbAabb(m.obb).y0) - py; if (y0 > 0.6 && y0 < h && obbContainsXZ(m.obb, px, pz, 0.05)) h = y0; }
    return h;
  }
  // a hole in one of its walls within reach of a point (world): { x, z, tx, tz (along the wall), half, y0, y1, T }
  gapNear(x, z, r, fn) { for (const L of this.cols || []) if (L.on && L.gaps) for (const G of L.gaps) { const dx = x - G.x, dz = z - G.z; if (Math.abs(dx * G.tx + dz * G.tz) < G.half + 0.1 && Math.abs(dx * -G.tz + dz * G.tx) < G.T + r) fn(G); } }
  // how much roof is over a point (0..1): for the rain, the snow, the shelter, the smoke
  roofAt(x, z) {
    for (const R of this.rooms || []) {
      if (!this.game.inside([R.f], x, z)) continue;
      let best = null, bd = 1e9; for (const k of R.cells) { const d = (k.x - x) ** 2 + (k.z - z) ** 2; if (d < bd) { bd = d; best = k; } }
      return best && best.over.some((i) => this.members[i].state === STANDING) ? 1 : 0;
    }
    return null;
  }
  // a plan grid of which members lie over each half-metre cell (what a falling piece can come to rest on)
  restGrid() {
    const C = 0.5, cells = new Map();
    for (const m of this.members) {
      const A = obbAabb(m.obb);
      for (let i = Math.floor(A.x0 / C); i <= Math.floor(A.x1 / C); i++) for (let j = Math.floor(A.z0 / C); j <= Math.floor(A.z1 / C); j++) {
        const k = i * 4099 + j; let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(m.i);
      }
    }
    this.restCells = cells;
  }
  restCell2(lx, lz) { if (!this.restCells) this.restGrid(); return this.restCells.get(Math.floor(lx / 0.5) * 4099 + Math.floor(lz / 0.5)) || []; }
  restCell(x, z) {
    if (!this.restCells) this.restGrid();
    const l = this.toLocal(_w.set(x, 0, z)); return this.restCells.get(Math.floor(l.x / 0.5) * 4099 + Math.floor(l.z / 0.5));
  }
  // the members a point in the world is in or near (for a strike)
  near(p, r, out = []) {
    const lp = this.toLocal(p, new THREE.Vector3());
    for (const m of this.members) if (m.state === STANDING && obbDist(m.obb, lp) < r) out.push(m);
    return out;
  }
}
