import * as THREE from 'three';
import { prep, merge, M, jitter } from './geometries.js';
import { W, GEO, height, groundAt, waterAt, quarryPond, nearestWaterDist as nearestRiver, tunnelPortals } from './worldgen.js';
import { G, MATS } from '../render/materials.js';
import { boxCollider } from '../util/spatial.js';
import { makeFlame } from '../render/fx.js';
import { mulberry32, lerp, smoothstep } from '../util/noise.js';
import { Structure } from './structure/structure.js';


const WOOD = [0.42, 0.31, 0.21], WOOD_D = [0.28, 0.2, 0.14], WOOD_L = [0.56, 0.44, 0.31];
const STONE = [0.5, 0.47, 0.42], WHITE = [0.78, 0.75, 0.68], HAINT = [0.22, 0.52, 0.78];
const ROOF = [0.3, 0.27, 0.24], IRON = [0.2, 0.19, 0.18], COPPER = [0.85, 0.45, 0.2];

// ------------------------------------------------------------- age
// Everything built here has stood a while, and nothing has been kept up the same: each structure gets
// an age (0 new .. 1 falling down) from what it is and chance. finish() then weathers its parts: paint
// peels off grey boards, timber silvers and darkens, iron rusts, the damp creeps up from the ground and
// moss over the roofs; boards warp, split and go missing; a ridge sags, a span sags, the whole lean.
const NOAGE = typeof location !== 'undefined' && /[?&]noage/.test(location.search); // (debug: everything new)
let AGE = null; // { decay, seed, sag, lean, span }: set around each site's building (buildLandmarks)
function ageFor(kind, rnd) {
  const R = { homestead: [0.35, 0.9], ghosttown: [0.6, 1], shack: [0.45, 0.95], mill: [0.45, 0.9], town: [0.12, 0.5], lookout: [0.2, 0.5], still: [0.3, 0.7], camp: [0.25, 0.6], start: [0.4, 0.75], quarry: [0.5, 0.9], beaver: [0, 0], spring: [0.4, 0.8] }[kind] || [0.3, 0.7];
  const u = rnd(), decay = R[0] + (R[1] - R[0]) * (u * 0.6 + rnd() * 0.4); // (skewed: most a middling age, a few far gone)
  return { decay, seed: Math.floor(rnd() * 1e9), sag: true, lean: true };
}
const GREYWOOD = [0.45, 0.43, 0.4], BAREWOOD = [0.42, 0.37, 0.31], RUSTC = [0.44, 0.25, 0.15], DAMP = [0.72, 0.78, 0.62];
function weatherParts(parts, A, keep) {
  if (!A || A.decay <= 0.02 || !parts.length) return parts;
  const d = A.decay, rnd = mulberry32(A.seed >>> 0), bb = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3();
  // the whole: its footprint and height (for the damp at the foot, the sag of the ridge)
  const all = new THREE.Box3(); for (const g of parts) { g.computeBoundingBox(); all.union(g.boundingBox); }
  const y0 = A.ground ?? all.min.y, y1 = all.max.y, long = all.max.x - all.min.x > all.max.z - all.min.z ? 'x' : 'z';
  const out = [];
  parts.forEach((g, i) => {
    if (keep?.has(i)) { out.push(g); return; }
    bb.copy(g.boundingBox); bb.getCenter(c); bb.getSize(sz);
    const col = g.attributes.color, P = g.attributes.position;
    let r = 0, gg = 0, b = 0; const m = Math.min(6, col.count); for (let k = 0; k < m; k++) { r += col.getX(k); gg += col.getY(k); b += col.getZ(k); } r /= m; gg /= m; b /= m;
    if (b > r * 1.02 || r + gg + b < 0.36) { out.push(g); return; } // (water, glass, haint-blue paint, the dark of an opening: left as they are)
    const lum = (r + gg + b) / 3, grey = Math.abs(r - b) < 0.06 + lum * 0.08;
    const metal = grey && lum < 0.3, tin = grey && lum >= 0.3 && lum < 0.4 && sz.y < 0.15 && Math.max(sz.x, sz.z) > 2, stone = grey && !metal && !tin;
    const paint = !grey && (r > 0.45 && gg < 0.26 || lum > 0.58), wood = !grey && !paint;
    const minD = Math.min(sz.x, sz.y, sz.z), maxD = Math.max(sz.x, sz.y, sz.z), thin = minD < 0.13 && maxD < 6.5;
    // (a post, a leg, a stud: upright and slender. It holds the rest up; it stays)
    const upright = sz.y >= maxD - 1e-3 && [sz.x, sz.z].every((v) => v < 0.45);
    // gone: a board, a plank, a shingle course, a rail (never anything holding the rest up)
    if (thin && !upright && (wood || paint) && rnd() < Math.pow(d, 1.6) * 0.38) {
      // (a board of a wall: where it's gone you see into the dark behind, the courses above still nailed up)
      const wall = sz.y > 0.18 && (sz.x < 0.13 || sz.z < 0.13);
      if (wall) { const cc = g.attributes.color; for (let k = 0; k < cc.count; k++) cc.setXYZ(k, cc.getX(k) * 0.22, cc.getY(k) * 0.2, cc.getZ(k) * 0.18); out.push(g); return; }
      if (rnd() < 0.6) return; // missing
      // broken off: what's left of it, still nailed at one end
      const ax = sz.x >= sz.y && sz.x >= sz.z ? 0 : sz.y >= sz.z ? 1 : 2, keepF = 0.3 + rnd() * 0.4, end = rnd() < 0.5 ? -1 : 1;
      const lo = bb.min.getComponent(ax), hi = bb.max.getComponent(ax), pivot = end < 0 ? lo : hi;
      for (let k = 0; k < P.count; k++) { const v = P.getComponent(k, ax); P.setComponent(k, ax, pivot + (v - pivot) * keepF); }
      // a rail or plank lying along: its broken end drops, hanging from the end still nailed
      if (ax !== 1) {
        const piv = new THREE.Vector3(); g.computeBoundingBox(); g.boundingBox.getCenter(piv); piv.setComponent(ax, pivot);
        const axis = ax === 0 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0), ang = (0.25 + rnd() * 0.5) * (ax === 0 ? end : -end);
        g.translate(-piv.x, -piv.y, -piv.z); g.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(axis, ang)); g.translate(piv.x, piv.y, piv.z);
      }
      g.computeBoundingBox(); g.boundingBox.getCenter(c);
    }
    // warped: boards cup and twist, posts go out of plumb (less, the bigger the piece)
    if (!stone && maxD < 8) {
      const a = d * (thin ? 0.05 : 0.018) / Math.max(1, maxD / 3);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * a, (rnd() - 0.5) * a * 0.6, (rnd() - 0.5) * a));
      g.translate(-c.x, -c.y, -c.z); g.applyQuaternion(q); g.translate(c.x, c.y, c.z);
    }
    // the colour of age
    let tgt = null, f = 0;
    if (paint) { const peel = rnd() < d * 0.75; tgt = peel ? BAREWOOD : GREYWOOD; f = peel ? 0.45 + d * 0.5 : d * 0.35; }
    else if (wood) { tgt = GREYWOOD; f = d * (0.35 + rnd() * 0.35); }
    else if (metal || tin) { if (rnd() < 0.2 + d * 0.7) { tgt = RUSTC; f = (0.3 + rnd() * 0.5) * (tin ? 1 : 0.8); } }
    // board by board: some sound, some gone dark with rot
    const dark = (1 - d * rnd() * 0.38) * ((wood || paint) && rnd() < d * 0.3 ? 0.62 : 1), mossy = (wood || paint || stone || tin) && !metal;
    for (let k = 0; k < col.count; k++) {
      let cr = col.getX(k), cg = col.getY(k), cb = col.getZ(k);
      if (tgt) { cr += (tgt[0] - cr) * f; cg += (tgt[1] - cg) * f; cb += (tgt[2] - cb) * f; }
      cr *= dark; cg *= dark; cb *= dark;
      // the damp rising from the ground, a metre or so
      const up = P.getY(k) - y0, dmp = d * Math.max(0, 1 - up / 0.9) * (mossy ? 0.55 : 0.35);
      if (dmp > 0) { cr *= 1 - (1 - DAMP[0]) * dmp; cg *= 1 - (1 - DAMP[1]) * dmp; cb *= 1 - (1 - DAMP[2]) * dmp; }
      col.setXYZ(k, cr, cg, cb);
    }
    if (mossy && d > 0.3 && (wood || tin || stone) && sz.y < 0.4 && Math.max(sz.x, sz.z) > 1.2) mossPatch(g, (d - 0.3) * 0.9, rnd);
    // a big roof sheet on a building long let go: holes where the shingles and the decking under them are gone
    if (d > 0.6 && !stone && minD < 0.16 && sz.x * sz.z > 3 && sz.y > 0.3) roofHoles(g, (d - 0.6) * 2.5, rnd);
    out.push(g);
  });
  // sag: the ridge of an old roof dips between its gable ends; a span between its abutments
  if (A.sag && d > 0.25) {
    const amt = (d - 0.25) * (A.span ? A.span.amt : 0.6);
    for (const g of out) {
      if (keep?.has(parts.indexOf(g))) continue;
      const P = g.attributes.position;
      for (let k = 0; k < P.count; k++) {
        let dy = 0;
        if (A.span) { const z = P.getZ(k); dy = Math.max(0, 1 - (z / A.span.half) ** 2); }
        else {
          const u = long === 'x' ? P.getX(k) : P.getZ(k), lo = long === 'x' ? all.min.x : all.min.z, hi = long === 'x' ? all.max.x : all.max.z, t = (u - lo) / (hi - lo || 1);
          const hy = (P.getY(k) - (y0 + (y1 - y0) * 0.55)) / ((y1 - y0) * 0.45 || 1);
          dy = hy > 0 ? Math.max(0, 1 - (2 * t - 1) ** 2) * Math.min(1, hy) : 0;
        }
        if (dy > 0) P.setY(k, P.getY(k) - amt * dy);
      }
    }
  }
  return out;
}
// a hole through a sloping roof: a ragged patch gone to the dark of the room below
function roofHoles(g, k, rnd) {
  const p = g.attributes.position, c = g.attributes.color, n = 1 + Math.floor(rnd() * 2.5 * Math.min(1, k)), hs = [];
  g.computeBoundingBox(); const bb = g.boundingBox;
  for (let i = 0; i < n; i++) hs.push([bb.min.x + (bb.max.x - bb.min.x) * (0.2 + rnd() * 0.6), bb.min.z + (bb.max.z - bb.min.z) * (0.2 + rnd() * 0.6), 0.5 + rnd() * 0.9 * Math.min(1.4, k)]);
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    let f = 0; for (const [hx, hz, r] of hs) f = Math.max(f, 1 - smoothstep(r * 0.6, r, Math.hypot(x - hx, z - hz)));
    if (f > 0) for (let j = 0; j < 3; j++) c.setXYZ(i + j, c.getX(i + j) * (1 - 0.85 * f), c.getY(i + j) * (1 - 0.85 * f), c.getZ(i + j) * (1 - 0.85 * f));
  }
}
// moss and lichen on the upper faces, in patches
function mossPatch(g, k, rnd) {
  const p = g.attributes.position, c = g.attributes.color, o = rnd() * 100;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i), ux = p.getX(i + 1) - ax, uy = p.getY(i + 1) - ay, uz = p.getZ(i + 1) - az, vx = p.getX(i + 2) - ax, vy = p.getY(i + 2) - ay, vz = p.getZ(i + 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, ny1 = ny / (Math.hypot(nx, ny, nz) || 1);
    const patch = 0.5 + 0.5 * Math.sin(ax * 1.7 + o) * Math.sin(az * 1.3 + o * 0.7), f = Math.max(0, (ny1 - 0.35) / 0.5) * Math.max(0, patch - 0.3) * 1.4 * k;
    if (f <= 0) continue;
    for (let j = 0; j < 3; j++) c.setXYZ(i + j, c.getX(i + j) + (0.25 - c.getX(i + j)) * f, c.getY(i + j) + (0.3 - c.getY(i + j)) * f, c.getZ(i + j) + (0.13 - c.getZ(i + j)) * f);
  }
}

class Build {
  constructor(game, x, y, z, yaw) {
    this.game = game; this.x = x; this.y = y; this.z = z; this.yaw = yaw;
    this.age = AGE && !NOAGE ? { ...AGE, seed: (AGE.seed + Math.floor(x * 31 + z * 17)) >>> 0 } : null;
    this.parts = []; this.partsDS = [];
    this.c = Math.cos(yaw); this.s = Math.sin(yaw);
    this.rnd = mulberry32(Math.floor(x * 13 + z * 7));
  }
  w(lx, lz) { return [this.x + lx * this.c + lz * this.s, this.z - lx * this.s + lz * this.c]; }
  box(w, h, d, x, y, z, col, rx = 0, ry = 0, rz = 0, vary = 0.12) {
    this.parts.push(prep(new THREE.BoxGeometry(w, h, d), col, M(x, y, z, rx, ry, rz), vary)); return this;
  }
  cyl(rt, rb, h, x, y, z, col, rx = 0, ry = 0, rz = 0, seg = 7) {
    this.parts.push(prep(new THREE.CylinderGeometry(rt, rb, h, seg), col, M(x, y, z, rx, ry, rz))); return this;
  }
  geom(g, col, m, vary = 0.1) { this.parts.push(prep(g, col, m, vary)); return this; }
  // a stone pier from the drawn ground under it (sunk a little) up to `top`: on a slope the downhill
  // piers stand tall and the house never hangs in the air
  pier(w, top, lx, lz, col = STONE) {
    const [wx, wz] = this.w(lx, lz), g = Math.min(0, groundAt(wx, wz) - this.y) - 0.3, h = top - g;
    (this.piers ||= new Set()).add(this.parts.length);
    return this.box(w, h, w, lx, g + h / 2, lz, col, 0, this.rnd() * 0.3);
  }
  // Wherever the drawn ground falls away under the building (more than a hand below its lowest
  // timber), stone piers are set under the corners and along the sides, so no building hangs in the air.
  underpin() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9;
    this.parts.forEach((g, i) => {
      if (this.piers?.has(i)) return;
      const P = g.attributes.position.array;
      for (let k = 0; k < P.length; k += 3) if (P[k + 1] < 1.0) { x0 = Math.min(x0, P[k]); x1 = Math.max(x1, P[k]); z0 = Math.min(z0, P[k + 2]); z1 = Math.max(z1, P[k + 2]); y0 = Math.min(y0, P[k + 1]); }
    });
    if (x0 > x1 || x1 - x0 > 30 || z1 - z0 > 30) return;
    const ix = (x1 - x0) / 2 - 0.25, iz = (z1 - z0) / 2 - 0.25, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const nx = Math.max(1, Math.round(ix * 2 / 2.6)), nz = Math.max(1, Math.round(iz * 2 / 2.6));
    for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
      if (a > 0 && a < nx && b > 0 && b < nz) continue; // round the edge only
      const lx = cx - ix + (2 * ix * a) / nx, lz = cz - iz + (2 * iz * b) / nz;
      const [wx, wz] = this.w(lx, lz);
      if (groundAt(wx, wz) - this.y < y0 - 0.25) this.pier(0.42, y0 + 0.12, lx, lz);
    }
  }
  collideBox(lx, lz, hx, hz, lrot = 0, y0, y1) {
    const [wx, wz] = this.w(lx, lz);
    const c = boxCollider(wx, wz, hx, hz, -(this.yaw + lrot), y0 ?? this.y - 2, y1 ?? this.y + 30);
    this.game.colliders.insert(c);
    return c;
  }
  collideCircle(lx, lz, r) {
    const [wx, wz] = this.w(lx, lz);
    const c = { x: wx, z: wz, r, kind: 0 };
    this.game.colliders.insert(c);
    return c;
  }
  floor(lx, lz, hx, hz, y) {
    const [wx, wz] = this.w(lx, lz);
    const f = boxCollider(wx, wz, hx, hz, -this.yaw);
    f.y = this.y + y;
    this.game.floors.push(f);
    return f;
  }
  indoor(lx, lz, hx, hz) {
    const [wx, wz] = this.w(lx, lz);
    const box = boxCollider(wx, wz, hx, hz, -this.yaw);
    box.doors = this.doors || (this.doors = []);
    this.game.indoors.push(box);
  }
  // a hinged door: lx,lz is the hinge on the doorway line, the leaf extends along +x (local)
  door(lx, ly, lz, w = 0.95, h = 1.95, col = WOOD_D, open = null) {
    const game = this.game;
    const [hx, hz] = this.w(lx, lz);
    const g = new THREE.BoxGeometry(w, h, 0.07); g.translate(w / 2, h / 2, 0);
    // a few battens so it reads as a plank door
    const parts = [prep(g, col, null, 0.12)];
    for (const by of [0.35, h - 0.35]) { const bg = new THREE.BoxGeometry(w * 0.9, 0.12, 0.05); bg.translate(w / 2, by, 0.06); parts.push(prep(bg, col.map((v) => v * 0.8), null, 0.1)); }
    const mesh = new THREE.Mesh(merge(parts), MATS.build);
    mesh.position.set(hx, this.y + ly, hz);
    const D = { mesh, yaw: this.yaw, open: open ?? this.rnd() < 0.55, angle: 0, w, swing: -1.35 };
    D.angle = D.open ? D.swing * (0.6 + this.rnd() * 0.4) : 0;
    mesh.rotation.y = this.yaw + D.angle;
    game.scene.add(mesh);
    const [cx, cz] = this.w(lx + w / 2, lz);
    D.collider = boxCollider(cx, cz, w / 2, 0.08, -this.yaw, this.y - 1, this.y + ly + h);
    if (!D.open) game.colliders.insert(D.collider);
    D.interact = { x: cx, y: this.y + ly + 1.1, z: cz, r: 1.3, kind: 'door', door: D };
    game.interactables.insert(D.interact);
    (game.doors ||= []).push(D);
    (this.doors || (this.doors = [])).push(D);
    return D;
  }
  interact(lx, ly, lz, kind, extra = {}) {
    const [wx, wz] = this.w(lx, lz);
    const o = { x: wx, y: this.y + ly, z: wz, r: 1.2, kind, ...extra };
    this.game.interactables.insert(o);
    return o;
  }
  worldPos(lx, ly, lz) { const [wx, wz] = this.w(lx, lz); return new THREE.Vector3(wx, this.y + ly, wz); }
  // The parts become the members of a structure (world/structure/structure.js): drawn as one mesh, but each
  // one able to break, fall, burn or rot out on its own, and the building's walls, floors and rooms with it.
  finish(mat = MATS.build, tilt = null) {
    if (this.autoPiers) this.underpin();
    if (this.age && mat === MATS.build) {
      this.parts = weatherParts(this.parts, { ground: 0, ...this.age }, this.piers);
      // and the oldest have settled out of true
      if (!tilt && this.age.lean && this.age.decay > 0.55) { const r = mulberry32(this.age.seed + 5), a = (this.age.decay - 0.55) * 0.16; tilt = [(r() - 0.5) * a, (r() - 0.5) * a]; }
    }
    // out of true: a timber building racks (the walls lean over, the sills stay on their stones), it doesn't
    // tip over whole, so the floor stays level under you and the doors still hang in their frames
    if (tilt) {
      const [rx, rz] = tilt, shear = (g, y0 = 0) => { const P = g.attributes.position; for (let k = 0; k < P.count; k++) { const h = Math.max(0, P.getY(k) - y0); P.setX(k, P.getX(k) - rz * h); P.setZ(k, P.getZ(k) + rx * h); } P.needsUpdate = true; };
      this.parts.forEach((g, i) => { if (!this.piers?.has(i)) shear(g); });
      for (const D of this.doors || []) {
        if (D.sheared) continue; D.sheared = true;
        const ly = D.mesh.position.y - this.y, ox = -rz * ly, oz = rx * ly;
        shear(D.mesh.geometry); // (the leaf, from its foot; the hinge moves with the wall at the door's sill)
        D.mesh.position.x += ox * this.c + oz * this.s; D.mesh.position.z += -ox * this.s + oz * this.c;
      }
    }
    const S = this.S = new Structure(this.game, this.x, this.y, this.z, this.yaw);
    this.parts.forEach((g, i) => S.add(g, { anchor: !!this.piers?.has(i) }));
    for (const D of this.doors || []) D.S = S;
    return S.finish(mat);
  }
}


// ------------------------------------------------------------- log cabin
function logCabin(b, opt = {}) {
  const W = 3, D = 2.5, FY = 0.6, WALL = 2.5;
  const logC = opt.logC || WOOD;
  // stone piers + floor
  for (const px of [-2.7, 0, 2.7]) for (const pz of [-2.2, 0, 2.2, 4.2]) b.pier(0.45, 0.55, px, pz);
  for (let i = 0; i < 13; i++) b.box(6.2, 0.1, 0.5, 0, FY - 0.05, -2.6 + i * 0.5 + 0.25, i % 2 ? WOOD_L : WOOD, 0, 0, 0, 0.18);
  for (let i = 0; i < 4; i++) b.box(6.2, 0.1, 0.5, 0, FY - 0.05, 3.9 + i * 0.5 - 1.0 + 0.25, WOOD_L, 0, 0, 0, 0.2);
  const logs = 8, lr = 0.16;
  for (let i = 0; i < logs; i++) {
    const y = FY + lr + i * (WALL / logs);
    const c = i % 2 ? logC : logC.map((v) => v * 0.85);
    b.cyl(lr, lr, 6.5, 0, y, -D, c, 0, 0, Math.PI / 2, 6);
    b.cyl(lr, lr, 5.5, -W, y + 0.08, 0, c, Math.PI / 2, 0, 0, 6);
    b.cyl(lr, lr, 5.5, W, y + 0.08, 0, c, Math.PI / 2, 0, 0, 6);
    if (i < 6) {
      b.cyl(lr, lr, 2.6, -1.85, y, D, c, 0, 0, Math.PI / 2, 6);
      b.cyl(lr, lr, 2.6, 1.85, y, D, c, 0, 0, Math.PI / 2, 6);
    } else b.cyl(lr, lr, 6.5, 0, y, D, c, 0, 0, Math.PI / 2, 6);
  }
  // door frame & door (ajar)
  const trim = opt.trim || WOOD_D;
  b.box(0.12, 2.0, 0.2, -0.6, FY + 1.0, D, trim).box(0.12, 2.0, 0.2, 0.6, FY + 1.0, D, trim).box(1.3, 0.14, 0.22, 0, FY + 2.05, D, trim);
  b.door(-0.55, FY, D, 1.1, 1.95, opt.door || WOOD_D);
  // window on side
  b.box(0.1, 0.8, 1.0, W + 0.12, FY + 1.4, -0.5, [0.05, 0.04, 0.03]);
  b.box(0.12, 0.08, 1.15, W + 0.16, FY + 1.82, -0.5, trim).box(0.12, 0.08, 1.15, W + 0.16, FY + 0.98, -0.5, trim);
  // gables + roof
  const RY = FY + WALL + 0.05;
  for (let i = 0; i < 6; i++) {
    const wdt = 6.2 - i * 1.0;
    b.box(wdt, 0.25, 0.1, 0, RY + 0.12 + i * 0.25, -D, WOOD_L).box(wdt, 0.25, 0.1, 0, RY + 0.12 + i * 0.25, D, WOOD_L);
  }
  const roofC = opt.roofC || ROOF;
  for (let i = 0; i < 12; i++) {
    const z = -D - 0.6 + i * 0.52;
    b.box(3.6, 0.08, 0.56, -1.6, RY + 0.85, z, roofC, 0, 0, 0.5, 0.2);
    b.box(3.6, 0.08, 0.56, 1.6, RY + 0.85, z, roofC, 0, 0, -0.5, 0.2);
  }
  // porch
  for (const px of [-2.9, 2.9]) b.cyl(0.09, 0.11, 2.4, px, FY + 1.2, 4.35, WOOD_D, 0, 0, 0, 5);
  b.box(6.4, 0.16, 0.18, 0, FY + 2.42, 4.35, WOOD_D);
  for (let i = 0; i < 6; i++) b.box(1.12, 0.08, 2.3, -2.8 + i * 1.12 + 0.56, FY + 2.75, 3.4, roofC, 0.22, 0, 0, 0.2);
  if (opt.haint) for (let i = 0; i < 6; i++) b.box(1.1, 0.04, 2.2, -2.8 + i * 1.12 + 0.56, FY + 2.66, 3.4, HAINT, -0.22, 0, 0, 0.05);
  b.box(1.4, 0.3, 0.6, 0, 0.15, 4.95, WOOD);
  // chimney
  for (let i = 0; i < 14; i++) b.box(1.0 - (i > 9 ? 0.25 : 0), 0.38, 0.9 - (i > 9 ? 0.2 : 0), -W - 0.55, 0.19 + i * 0.38, -0.8, STONE.map((v) => v * (0.85 + b.rnd() * 0.3)), 0, (b.rnd() - 0.5) * 0.1);
  // interior: table, bench, bed, shelf
  b.box(1.4, 0.08, 0.8, 1.4, FY + 0.78, -0.8, WOOD_L);
  for (const [lx, lz] of [[0.8, -1.1], [2.0, -1.1], [0.8, -0.5], [2.0, -0.5]]) b.box(0.07, 0.75, 0.07, lx, FY + 0.38, lz, WOOD_D);
  b.box(1.8, 0.4, 1.0, -1.9, FY + 0.2, -1.7, WOOD).box(1.6, 0.15, 0.9, -1.9, FY + 0.47, -1.7, [0.6, 0.55, 0.48]);
  b.box(1.6, 0.06, 0.35, 1.5, FY + 1.6, -2.25, WOOD_L);
  // colliders
  b.collideBox(0, -D, 3.2, 0.22);
  b.collideBox(-W, 0, 0.22, 2.7);
  b.collideBox(W, 0, 0.22, 2.7);
  b.collideBox(-1.9, D, 1.35, 0.22);
  b.collideBox(1.9, D, 1.35, 0.22);
  b.collideBox(-W - 0.55, -0.8, 0.55, 0.5);
  b.collideBox(1.4, -0.8, 0.72, 0.42, 0, b.y, b.y + FY + 0.8);
  b.collideCircle(-2.9, 4.35, 0.15); b.collideCircle(2.9, 4.35, 0.15);
  b.floor(0, 1.0, 3.15, 3.65, FY);
  b.floor(0, 4.95, 0.75, 0.35, 0.3);
  b.indoor(0, 1.0, 3.1, 3.6);
}

// --------------------------------------------------------------- granny

function buildLookout(game, L) {
  const b = new Build(game, L.x, L.h, L.z, L.yaw);
  const T = 14;
  const legs = [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]];
  for (const [x, z] of legs) {
    b.box(0.25, T, 0.25, x * 0.82, T / 2, z * 0.82, WOOD_D, z * 0.02, 0, -x * 0.012);
    b.collideCircle(x * 0.82, z * 0.82, 0.25);
  }
  for (let lv = 0; lv < 4; lv++) {
    const y = 1.5 + lv * 3.4;
    const s = 1.8 - lv * 0.08;
    b.box(s * 2, 0.15, 0.15, 0, y, -s * 0.8, WOOD).box(s * 2, 0.15, 0.15, 0, y, s * 0.8, WOOD);
    b.box(0.15, 0.15, s * 2, -s * 0.8, y, 0, WOOD).box(0.15, 0.15, s * 2, s * 0.8, y, 0, WOOD);
    b.box(0.1, 0.1, 4.4, 0, y + 1.7, -s * 0.8, WOOD_L, 0, Math.PI / 2, 0.75);
    b.box(0.1, 0.1, 4.4, -s * 0.8, y + 1.7, 0, WOOD_L, -0.75);
  }
  // ladder
  for (let i = 0; i < 30; i++) b.box(0.7, 0.06, 0.06, 0, 0.4 + i * 0.46, 1.85, WOOD_L);
  b.box(0.08, T, 0.08, -0.35, T / 2, 1.85, WOOD).box(0.08, T, 0.08, 0.35, T / 2, 1.85, WOOD);
  // cab
  b.box(4.0, 0.2, 4.0, 0, T, 0, WOOD);
  for (const [x, z] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]]) b.box(0.15, 2.5, 0.15, x, T + 1.25, z, WOOD_D);
  b.box(4.0, 0.9, 0.08, 0, T + 0.55, -1.95, WOOD_L).box(0.08, 0.9, 4.0, -1.95, T + 0.55, 0, WOOD_L).box(0.08, 0.9, 4.0, 1.95, T + 0.55, 0, WOOD_L);
  b.box(1.4, 0.9, 0.08, -1.3, T + 0.55, 1.95, WOOD_L).box(1.4, 0.9, 0.08, 1.3, T + 0.55, 1.95, WOOD_L);
  b.geom(new THREE.ConeGeometry(3.4, 1.4, 4), ROOF, M(0, T + 3.2, 0, 0, Math.PI / 4, 0));
  // fire-finder table + lamp
  b.box(0.8, 0.9, 0.8, 0, T + 0.55, 0, WOOD).cyl(0.25, 0.3, 0.3, 0, T + 1.15, 0, [0.7, 0.62, 0.45]);
  b.finish();
  b.interact(0, 1.2, 2.3, 'climb', { up: true, label: 'Climb the ladder', top: b.worldPos(0, T + 0.12, 0.8), bottom: b.worldPos(0, 0, 3.0) });
  b.interact(0, T + 1.2, 1.4, 'climb', { up: false, label: 'Climb down', top: b.worldPos(0, T + 0.12, 0.8), bottom: b.worldPos(0, 0, 3.0) });
  b.interact(0, T + 1.3, 0.1, 'survey', { label: 'Study the fire-finder map', r: 1.4 });
  b.interact(1.5, T + 0.6, -1.5, 'loot', { id: L.id + '-box', loot: L.loot, label: 'Open the ranger\'s footlocker' });
  // cab floor + rails
  const f = b.floor(0, 0, 2.0, 2.0, T + 0.1);
  f.high = true;
  b.collideBox(0, -1.95, 2, 0.1, 0, b.y + T - 0.5, b.y + T + 2);
  b.collideBox(-1.95, 0, 0.1, 2, 0, b.y + T - 0.5, b.y + T + 2);
  b.collideBox(1.95, 0, 0.1, 2, 0, b.y + T - 0.5, b.y + T + 2);
  b.collideBox(-1.3, 1.95, 0.7, 0.1, 0, b.y + T - 0.5, b.y + T + 2);
  b.collideBox(1.3, 1.95, 0.7, 0.1, 0, b.y + T - 0.5, b.y + T + 2);
}


function buildStill(game, L) {
  const b = new Build(game, L.x, L.h, L.z, L.yaw);
  // firebox
  for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; b.box(0.4, 0.5, 0.4, Math.cos(a) * 0.75, 0.25, Math.sin(a) * 0.75, STONE, 0, a); }
  const prof = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(0.05 + Math.sin(t * Math.PI) * 0.62 + (t < 0.2 ? 0.1 : 0), t * 1.4)); }
  b.geom(new THREE.LatheGeometry(prof, 12), COPPER, M(0, 0.5, 0), 0.05);
  b.cyl(0.08, 0.08, 1.4, 0.5, 2.1, 0, COPPER, 0, 0, 1.2);
  b.geom(new THREE.TorusGeometry(0.4, 0.06, 6, 12), COPPER, M(1.6, 1.1, 0, Math.PI / 2));
  b.geom(new THREE.TorusGeometry(0.4, 0.06, 6, 12), COPPER, M(1.6, 1.4, 0, Math.PI / 2));
  b.cyl(0.45, 0.45, 1.2, 1.6, 0.6, 0, WOOD, 0, 0, 0, 10);
  for (let i = 0; i < 3; i++) b.cyl(0.35, 0.38, 0.95, -1.8 + i * 0.8, 0.48, -1.8, WOOD_D, 0, 0, 0, 10);
  for (let i = 0; i < 5; i++) b.cyl(0.1, 0.13, 0.32, -1.0 + i * 0.3, 0.16, 1.5, [0.7, 0.66, 0.58], 0, 0, 0, 6);
  // lean-to
  b.box(0.15, 2.8, 0.15, -2.5, 1.4, -2.6, WOOD_D).box(0.15, 2.8, 0.15, 2.5, 1.4, -2.6, WOOD_D);
  b.box(0.15, 1.6, 0.15, -2.5, 0.8, 1.5, WOOD_D).box(0.15, 1.6, 0.15, 2.5, 0.8, 1.5, WOOD_D);
  for (let i = 0; i < 10; i++) b.box(0.55, 0.06, 4.8, -2.5 + i * 0.55 + 0.27, 2.25, -0.55, ROOF, 0.27, 0, 0, 0.25);
  b.finish();
  b.collideCircle(0, 0, 1.0); b.collideCircle(1.6, 0, 0.5);
  for (let i = 0; i < 3; i++) b.collideCircle(-1.8 + i * 0.8, -1.8, 0.4);
  b.indoor(0, -0.55, 2.6, 2.4);
  game.lightSources.push({ pos: b.worldPos(0, 0.4, 0), color: new THREE.Color(1, 0.45, 0.15), intensity: 9, flicker: 0.35, range: 16 });
  const sf = makeFlame(0.7, 0.6); sf.position.copy(b.worldPos(0, 0.05, 0)); game.scene.add(sf);
  b.interact(-1.0, 0.5, 1.5, 'loot', { id: L.id + '-jars', loot: L.loot, label: 'Search the moonshiner\'s stash' });
}


// ------------------------------------------------------------- loot (randomised per world)
function lootTables(seed, sites) {
  const rnd = mulberry32(seed + 777);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const clothes = ['coat', 'boots', 'gloves', 'cap', 'blanket'].sort(() => rnd() - 0.5);
  const homes = sites.filter((s) => s.kind === 'homestead');
  homes.forEach((s, i) => {
    const L = {};
    const n = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const it = pick(['matches', 'cloth', 'canned', 'canned', 'cordage', 'cloth', 'tincan', 'jerky', 'kerosene']);
      L[it] = (L[it] || 0) + (it === 'matches' ? 1 + Math.floor(rnd() * 3) : 1);
    }
    if (rnd() < 0.3) L.firesteel = 1; // (an old striker in a drawer, from before matches were cheap)
    if (i < clothes.length) L[clothes[i]] = 1;
    if (i === clothes.length) L.lantern = 1;
    if (i === 1) L.hatchet = 1;
    if (i === 2) L.glasses = 1;
    s.loot = L;
  });
  for (const s of sites) {
    if (s.kind === 'camp') s.loot = rnd() < 0.5 ? { jerky: 1 + Math.floor(rnd() * 2), cordage: 1 } : { matches: 2, tinder: 2 };
    if (s.kind === 'lookout') s.loot = { matches: 3, canned: 1, glasses: 1, ...(rnd() < 0.5 ? { kerosene: 1 } : { cloth: 1 }) }; // the towerman's field glasses
    if (s.kind === 'still') s.loot = { shine: 2, tincan: 1 };
    if (s.kind === 'shack') {
      const L = {};
      const n = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const it = pick(['matches', 'cloth', 'canned', 'jerky', 'cordage', 'cloth', 'tincan', 'tinder', 'bandage', 'salve', 'coffee', 'kerosene']);
        L[it] = (L[it] || 0) + (it === 'matches' ? 1 + Math.floor(rnd() * 3) : 1);
      }
      if (rnd() < 0.15) L.firesteel = 1;
      if (rnd() < 0.25) L[pick(['gloves', 'cap', 'boots', 'blanket'])] = 1;
      if (rnd() < 0.2) L.hatchet = 1;
      s.loot = L;
      s.map = rnd() < 0.45; // a pencil map of the hollows tacked to the wall
    }
    if (s.kind === 'cave') s.loot = rnd() < 0.5 ? { lantern: 1, kerosene: 1 } : { kerosene: 1, matches: 3, blanket: 1 };
    if (s.kind === 'mill') s.loot = { tincan: 1, cordage: 1, ...(rnd() < 0.5 ? { canned: 2 } : { jerky: 1, matches: 2 }) };
    if (s.kind === 'quarry') s.loot = { cordage: 2, ...(rnd() < 0.5 ? { kerosene: 1 } : { canned: 1 }), ...(rnd() < 0.4 ? { gloves: 1 } : {}) };
  }
}

// ------------------------------------------------------------- the old homeplaces
// Built the way people here built: the house faces down the hollow toward the water, the work
// buildings stand round a swept yard, a springhouse sits over the spring, a worm fence keeps the
// stock out of the garden, and the family is buried on the rise behind.
const RED = [0.46, 0.22, 0.16], GREY = [0.44, 0.41, 0.37], WHITE2 = [0.7, 0.68, 0.62];
function facingDownhill(x, z) {
  const gx = height(x + 26, z) - height(x - 26, z), gz = height(x, z + 26) - height(x, z - 26);
  return Math.abs(gx) + Math.abs(gz) < 0.3 ? null : Math.atan2(-gx, -gz);
}
// a small building set on its own patch of ground (piers make up the slope)
function place(game, L, lx, lz, fn) {
  const c = Math.cos(L.yaw), s = Math.sin(L.yaw);
  const x = L.x + lx * c + lz * s, z = L.z - lx * s + lz * c;
  const b = new Build(game, x, groundAt(x, z), z, L.yaw);
  b.autoPiers = true;
  fn(b);
  b.finish();
  return b;
}
function logPen(b, cx, w, d, h, logC, doorSide = 1) {
  const lr = 0.15, n = Math.round(h / 0.3);
  for (let i = 0; i < n; i++) {
    const y = 0.6 + lr + i * 0.3, c = i % 2 ? logC : logC.map((v) => v * 0.86);
    b.cyl(lr, lr, d + 0.6, cx - w / 2, y + 0.08, 0, c, Math.PI / 2, 0, 0, 6);
    b.cyl(lr, lr, d + 0.6, cx + w / 2, y + 0.08, 0, c, Math.PI / 2, 0, 0, 6);
    b.cyl(lr, lr, w + 0.6, cx, y, -d / 2, c, 0, 0, Math.PI / 2, 6);
    if (y < 2.5) { b.cyl(lr, lr, w / 2 - 0.45, cx - w / 4 - 0.22, y, d / 2, c, 0, 0, Math.PI / 2, 6); b.cyl(lr, lr, w / 2 - 0.45, cx + w / 4 + 0.22, y, d / 2, c, 0, 0, Math.PI / 2, 6); }
    else b.cyl(lr, lr, w + 0.6, cx, y, d / 2, c, 0, 0, Math.PI / 2, 6);
  }
  b.door(cx - 0.45, 0.6, d / 2, 0.9, 1.9, WOOD_D);
  b.collideBox(cx, -d / 2, w / 2 + 0.2, 0.2); b.collideBox(cx - w / 2, 0, 0.2, d / 2 + 0.2); b.collideBox(cx + w / 2, 0, 0.2, d / 2 + 0.2);
  b.collideBox(cx - w / 4 - 0.25, d / 2, w / 4 - 0.2, 0.2); b.collideBox(cx + w / 4 + 0.25, d / 2, w / 4 - 0.2, 0.2);
  b.floor(cx, 0, w / 2, d / 2, 0.6);
}
function gableRoof(b, w, d, y, col, rnd) {
  for (let i = 0; i < Math.ceil(d / 0.5) + 2; i++) {
    const z = -d / 2 - 0.6 + i * 0.5;
    b.box(w / 2 + 0.9, 0.08, 0.54, -w / 4 - 0.2, y + w * 0.14, z, col, 0, 0, 0.55, 0.22);
    b.box(w / 2 + 0.9, 0.08, 0.54, w / 4 + 0.2, y + w * 0.14, z, col, 0, 0, -0.55, 0.22);
  }
}
function dogtrot(b, rnd) {
  // two log pens under one roof, an open breezeway between them where folks sat in summer
  const logC = [0.4, 0.34, 0.27], pw = 4.4, d = 4.6, gap = 3.0;
  for (let i = 0; i < 12; i++) b.box(pw * 2 + gap + 0.6, 0.1, 0.42, 0, 0.55, -d / 2 + i * 0.42 + 0.2, i % 2 ? WOOD_L : WOOD, 0, 0, 0, 0.18);
  for (const px of [-1, 0, 1]) for (const pz of [-1, 1]) b.pier(0.45, 0.55, px * (pw + gap / 2), pz * d / 2);
  logPen(b, -(pw + gap) / 2, pw, d, 2.4, logC, 1); logPen(b, (pw + gap) / 2, pw, d, 2.4, logC, -1);
  gableRoof(b, pw * 2 + gap, d + 2.6, 3.25, [0.27, 0.25, 0.23], rnd);
  for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) b.box(1.0 - (i > 8 ? 0.3 : 0), 0.4, 0.8, sx * (pw + gap / 2 + 0.55), 0.2 + i * 0.4, 0, STONE.map((v) => v * (0.85 + rnd() * 0.3)));
  b.box(pw * 2 + gap, 0.1, 1.8, 0, 0.55, d / 2 + 1.0, WOOD_L);
  for (const px of [-1, -0.33, 0.33, 1]) b.cyl(0.08, 0.09, 2.3, px * (pw + gap / 2), 1.7, d / 2 + 1.75, WOOD_D, 0, 0, 0, 5);
  b.box(1.4, 0.5, 0.5, 0, 0.85, 0, WOOD_L); // a bench in the breezeway
  b.floor(0, 0, gap / 2, d / 2, 0.6); b.floor(0, d / 2 + 1, pw + gap / 2, 0.9, 0.6);
  b.indoor(-(pw + gap) / 2, 0, pw / 2 - 0.2, d / 2 - 0.2); b.indoor((pw + gap) / 2, 0, pw / 2 - 0.2, d / 2 - 0.2);
}
function chimneyRuin(b, rnd) {
  // the house burned; the chimney and the foundation stones are all that stand
  for (let i = 0; i < 16; i++) b.box(1.1 - (i > 11 ? 0.35 : 0), 0.4, 0.9 - (i > 11 ? 0.25 : 0), -3.2, 0.2 + i * 0.4, -0.8, STONE.map((v) => v * (0.8 + rnd() * 0.35)), 0, (rnd() - 0.5) * 0.06);
  for (const [px, pz] of [[-2.7, -2.2], [0, -2.2], [2.7, -2.2], [-2.7, 2.2], [0, 2.2], [2.7, 2.2]]) b.pier(0.45, 0.45, px, pz);
  for (let i = 0; i < 9; i++) b.box(0.18, 0.16, 2 + rnd() * 3, (rnd() - 0.5) * 5, 0.1, (rnd() - 0.5) * 4, [0.1, 0.09, 0.08], 0, rnd() * 3, 0);
  b.collideBox(-3.2, -0.8, 0.55, 0.5);
}
function smokehouse(b) {
  for (let i = 0; i < 7; i++) { const y = 0.2 + i * 0.3; b.box(2.6, 0.28, 0.12, 0, y, -1.2, WOOD).box(2.6, 0.28, 0.12, 0, y, 1.2, WOOD).box(0.12, 0.28, 2.4, -1.25, y, 0, WOOD).box(0.12, 0.28, 2.4, 1.25, y, 0, WOOD); }
  b.box(3.0, 0.08, 1.8, 0, 2.55, -0.6, ROOF, -0.5).box(3.0, 0.08, 1.8, 0, 2.55, 0.6, ROOF, 0.5);
  b.collideBox(0, 0, 1.35, 1.3);
}
function cornCrib(b) {
  // slatted so the air dries the ears; narrow, on stone piers
  for (const [px, pz] of [[-1.4, -0.8], [1.4, -0.8], [-1.4, 0.8], [1.4, 0.8]]) b.pier(0.3, 0.6, px, pz);
  for (let i = 0; i < 9; i++) { const y = 0.75 + i * 0.22; b.box(3.2, 0.07, 0.07, 0, y, -0.85, WOOD_L).box(3.2, 0.07, 0.07, 0, y, 0.85, WOOD_L).box(0.07, 0.07, 1.7, -1.55, y, 0, WOOD_L).box(0.07, 0.07, 1.7, 1.55, y, 0, WOOD_L); }
  b.box(3.6, 0.08, 1.4, 0, 2.95, -0.5, ROOF, -0.6).box(3.6, 0.08, 1.4, 0, 2.95, 0.5, ROOF, 0.6);
  b.box(2.8, 0.5, 1.4, 0, 0.95, 0, [0.6, 0.45, 0.22]); // last year's corn, gone grey
  b.collideBox(0, 0, 1.65, 0.95);
}
function logBarn(b, rnd) {
  const logC = [0.38, 0.32, 0.26], col = rnd() < 0.4 ? RED : [0.4, 0.35, 0.29];
  logPen(b, -2.6, 3.8, 4.2, 2.4, logC, 1); logPen(b, 2.6, 3.8, 4.2, 2.4, logC, -1);
  b.box(9.8, 0.1, 5.4, 0, 3.15, 0, WOOD); // the loft
  for (let i = 0; i < 7; i++) b.box(10.4, 0.3, 0.06, 0, 3.4 + i * 0.3, -2.7, col).box(10.4, 0.3, 0.06, 0, 3.4 + i * 0.3, 2.7, col);
  gableRoof(b, 10.4, 7.2, 5.3, [0.32, 0.22, 0.17], rnd);
}
function springhouse(b) {
  // stone lower walls over the spring run, cold enough to keep the milk
  b.box(2.6, 1.2, 0.35, 0, 0.6, -1.3, STONE).box(0.35, 1.2, 2.6, -1.3, 0.6, 0, STONE).box(0.35, 1.2, 2.6, 1.3, 0.6, 0, STONE);
  b.box(0.9, 1.2, 0.35, -0.85, 0.6, 1.3, STONE).box(0.9, 1.2, 0.35, 0.85, 0.6, 1.3, STONE);
  for (let i = 0; i < 4; i++) b.box(2.8, 0.25, 0.08, 0, 1.35 + i * 0.25, -1.3, WOOD).box(0.08, 0.25, 2.8, -1.3, 1.35 + i * 0.25, 0, WOOD).box(0.08, 0.25, 2.8, 1.3, 1.35 + i * 0.25, 0, WOOD);
  b.box(3.2, 0.08, 1.8, 0, 2.55, -0.6, ROOF, -0.5).box(3.2, 0.08, 1.8, 0, 2.55, 0.6, ROOF, 0.5);
  b.box(2.0, 0.05, 1.8, 0, 0.05, 0, [0.12, 0.16, 0.18]); // the spring pool
  b.collideBox(0, -1.3, 1.4, 0.2); b.collideBox(-1.3, 0, 0.2, 1.4); b.collideBox(1.3, 0, 0.2, 1.4);
}
function outhouse(b, rnd) {
  b.box(1.2, 2.1, 0.06, 0, 1.05, -0.6, WOOD).box(0.06, 2.1, 1.2, -0.6, 1.05, 0, WOOD).box(0.06, 2.1, 1.2, 0.6, 1.05, 0, WOOD);
  b.door(-0.48, 0, 0.62, 0.95, 1.9, WOOD_D);
  b.box(1.4, 0.06, 1.5, 0, 2.2, 0, ROOF, 0.15);
  b.collideBox(0, 0, 0.65, 0.65);
}
function coop(b) {
  b.box(2.0, 1.3, 1.6, 0, 0.95, 0, [0.42, 0.37, 0.3]).box(2.2, 0.06, 1.9, 0, 1.7, 0, ROOF, 0.2);
  for (const [px, pz] of [[-0.9, -0.7], [0.9, -0.7], [-0.9, 0.7], [0.9, 0.7]]) b.box(0.1, 0.4, 0.1, px, 0.2, pz, WOOD_D);
  b.box(0.12, 0.05, 1.2, 1.1, 0.4, 0.4, WOOD_L, 0.5);
  b.collideBox(0, 0, 1.05, 0.85);
}
// split-rail worm fence: zig-zagging rails stacked at the joints, no posts
function wormFence(game, L, x0, z0, x1, z1, rnd) {
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 3));
  place(game, L, x0, z0, (b) => {
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.12) continue; // fallen sections
      const t0 = i / n, t1 = (i + 1) / n, zig = i % 2 ? 0.5 : -0.5;
      const ax = (x1 - x0) * t0, az = (z1 - z0) * t0, bx = (x1 - x0) * t1, bz = (z1 - z0) * t1;
      const len = Math.hypot(bx - ax, bz - az) + 0.6, ang = Math.atan2(bx - ax, bz - az) + zig * 0.35;
      for (let r = 0; r < 4; r++) b.cyl(0.05, 0.06, len, (ax + bx) / 2, 0.15 + r * 0.25, (az + bz) / 2, r % 2 ? WOOD_L : WOOD, Math.PI / 2, ang, 0, 4);
    }
  });
}
function cemetery(game, L, lx, lz, rnd) {
  place(game, L, lx, lz, (b) => {
    const n = 3 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const gx = (i % 4) * 1.3 - 2, gz = Math.floor(i / 4) * 2;
      if (rnd() < 0.5) b.box(0.45, 0.6 + rnd() * 0.3, 0.1, gx, 0.3, gz, [0.6, 0.6, 0.56], (rnd() - 0.5) * 0.2, 0, (rnd() - 0.5) * 0.25);
      else b.box(0.3, 0.4, 0.15, gx, 0.2, gz, STONE, (rnd() - 0.5) * 0.3, 0, 0); // fieldstone marker, no name
      b.box(0.7, 0.12, 1.6, gx, 0.04, gz + 1.0, [0.3, 0.28, 0.22]); // the sunken grave
    }
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.28; b.box(0.06, 0.9, 0.06, Math.cos(a) * 3.6, 0.4, 1 + Math.sin(a) * 3.2, WOOD_D, (rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3); }
  });
}

function buildHomestead(game, L) {
  const rnd = mulberry32(Math.floor(L.x * 17 + L.z * 29) >>> 0);
  L.yaw = facingDownhill(L.x, L.z) ?? L.yaw;
  const kind = rnd() < 0.3 ? 'cabin' : rnd() < 0.45 ? 'dogtrot' : rnd() < 0.55 ? 'ihouse' : 'burned';
  let lootPos = [1.5, 1.8, -2.2], sleepPos = [-1.9, 1.0, -1.7], indoorShelter = kind !== 'burned';
  if (kind === 'cabin') { const b = new Build(game, L.x, L.h, L.z, L.yaw); b.autoPiers = true; logCabin(b, { logC: [0.38, 0.33, 0.28], roofC: [0.25, 0.24, 0.23] }); b.finish(); }
  else if (kind === 'dogtrot') { const b = new Build(game, L.x, L.h, L.z, L.yaw); b.autoPiers = true; dogtrot(b, rnd); b.finish(); lootPos = [-3.6, 1.4, -1.6]; sleepPos = [3.6, 1.0, -1.4]; }
  else if (kind === 'ihouse') { frameHouse(game, L.x, L.h, L.z, L.yaw, rnd, L.id, { w: 4.2, d: 2.6, h: 5.0, solid: true, endChimneys: true, paint: rnd() < 0.5 ? WHITE2 : GREY, lootA: L.loot, lootB: null }); lootPos = null; indoorShelter = false; }
  else { const b = new Build(game, L.x, L.h, L.z, L.yaw); chimneyRuin(b, rnd); b.finish(); lootPos = null; indoorShelter = false; }
  const b0 = new Build(game, L.x, L.h, L.z, L.yaw);
  if (lootPos) b0.interact(lootPos[0], lootPos[1], lootPos[2], 'loot', { id: L.id + '-shelf', loot: L.loot, label: 'Search the house' });
  if (kind === 'cabin') b0.interact(-2.45, 0.9, -0.8, 'hearth', { id: L.id + '-hearth', pos: b0.worldPos(-2.45, 0.62, -0.8) }); // (the fieldstone chimney's hearth, inside the gable wall)
  if (kind === 'burned') b0.interact(-3.2, 0.6, 0.2, 'loot', { id: L.id + '-hearth', loot: L.loot, label: 'Dig through the ashes by the hearth' });
  if (indoorShelter) { b0.interact(sleepPos[0], sleepPos[1], sleepPos[2], 'sleep', { label: 'Sleep in the old house', shelter: 2 }); game.shelters.push({ x: L.x, z: L.z, r: 3.2, level: 2 }); }
  // the yard: work buildings behind and beside the house (local -z is uphill, behind)
  const side = rnd() < 0.5 ? -1 : 1;
  place(game, L, side * 13, -9, (b) => logBarn(b, rnd));
  if (rnd() < 0.8) place(game, L, -side * 7, -6.5, (b) => smokehouse(b));
  if (rnd() < 0.6) place(game, L, side * 6, -12, (b) => cornCrib(b));
  if (rnd() < 0.7) place(game, L, -side * 9, -13, (b) => outhouse(b, rnd));
  if (rnd() < 0.5) place(game, L, side * 9, 2, (b) => coop(b));
  // the springhouse, down toward the water if it is close
  let best = null;
  for (let a = 0; a < 16; a++) for (const r of [10, 16, 22]) {
    const x = L.x + Math.cos(a / 16 * 6.283) * r, z = L.z + Math.sin(a / 16 * 6.283) * r, d = nearWater(x, z);
    if (d > 3 && d < 12 && (!best || d < best.d)) best = { x, z, d };
  }
  if (best) {
    const sb = new Build(game, best.x, groundAt(best.x, best.z), best.z, L.yaw); sb.autoPiers = true;
    springhouse(sb); sb.finish();
    sb.interact(0, 0.4, 0.6, 'spring', { label: 'Drink at the springhouse', r: 1.5 });
  }
  // worm fence round the garden in front of the house
  wormFence(game, L, -11, 7, 11, 7, rnd);
  if (rnd() < 0.6) wormFence(game, L, -11, 7, -11, 17, rnd);
  // the family plot on the rise behind
  if (rnd() < 0.65) cemetery(game, L, -side * 4, -24, rnd);
  L.note = kind === 'burned' ? 'Only the chimney stands. Charred sills, a few foundation stones, and the yard gone to briars.'
    : kind === 'dogtrot' ? 'A dogtrot house: two log pens and the open hall between them, where the breeze came through.'
    : kind === 'ihouse' ? 'A two-story farmhouse, chimneys at both ends — somebody here did well, once.'
    : rnd() < 0.5 ? 'Somebody\'s homeplace. A rusted plow in the weeds, and a path worn down to the water.' : null;
}
function nearWater(x, z) { const w = waterAt(x, z); return w ? 0 : nearestRiver(x, z); }

function buildCamp(game, L) {
  const b = new Build(game, L.x, L.h, L.z, L.yaw);
  // lean-to: ridgepole on two forked posts, boughs sloping to the ground
  b.cyl(0.07, 0.08, 2.1, -1.4, 1.0, 0, WOOD_D).cyl(0.07, 0.08, 2.1, 1.4, 1.0, 0, WOOD_D);
  b.cyl(0.06, 0.06, 3.3, 0, 2.0, 0, WOOD_D, 0, 0, Math.PI / 2);
  for (let i = 0; i < 9; i++) b.cyl(0.04, 0.05, 2.7, -1.5 + i * 0.37, 1.05, -1.1, WOOD, -0.85);
  for (let i = 0; i < 14; i++) b.geom(jitter(new THREE.IcosahedronGeometry(0.45, 0), 0.15, i), [0.18, 0.22, 0.13], M(-1.4 + (i % 7) * 0.47, 1.4 - Math.floor(i / 7) * 0.7, -0.75 - Math.floor(i / 7) * 0.55, -0.85, 0, 0, 1.2, 0.35, 1));
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; b.geom(jitter(new THREE.IcosahedronGeometry(0.17, 0), 0.06, i), [0.5, 0.47, 0.42], M(Math.cos(a) * 0.55, 0.08, 2 + Math.sin(a) * 0.55)); }
  b.box(1.4, 0.12, 0.9, 0, 0.06, -0.3, [0.36, 0.3, 0.22]);
  b.finish();
  b.collideBox(0, -1.2, 1.6, 0.3);
  b.interact(0.6, 0.5, -0.3, 'loot', { id: L.id + '-pack', loot: L.loot, label: 'Search the old pack' });
  b.interact(0, 0.6, -0.4, 'sleep', { label: 'Rest under the lean-to', shelter: 1 });
  game.shelters.push({ x: L.x, z: L.z, r: 2.4, level: 1 });
  const [fx, fz] = b.w(0, 2);
  game.fireRings.push({ x: fx, z: fz, y: L.h });
}

function buildStart(game, L) {
  const b = new Build(game, L.x, L.h, L.z, L.yaw);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; b.geom(jitter(new THREE.IcosahedronGeometry(0.17, 0), 0.06, i), [0.5, 0.47, 0.42], M(Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55)); }
  b.box(0.8, 0.03, 0.8, 0, 0.02, 0, [0.08, 0.07, 0.06]);
  b.box(0.8, 0.15, 1.9, 1.8, 0.08, 0.4, [0.38, 0.32, 0.25], 0, 0.3);
  b.cyl(0.12, 0.12, 0.8, 1.6, 0.12, -0.9, [0.34, 0.27, 0.2], 0, 0.3, Math.PI / 2);
  b.finish();
  game.fireRings.push({ x: L.x, z: L.z, y: L.h });
}

function buildTown(game, L) {
  // the depot faces the line: its platform track (local z = 9.5, along local x) is the railroad
  let ox = L.x, oz = L.z, dYaw = L.yaw;
  if (W.rail && W.rail.length > 2) {
    let bi = 0, bd = 1e9; W.rail.forEach((p, i) => { const d = Math.hypot(p.x - L.x, p.z - L.z); if (d < bd) { bd = d; bi = i; } });
    const a = W.rail[Math.max(0, bi - 2)], c2 = W.rail[Math.min(W.rail.length - 1, bi + 2)], tl = Math.hypot(c2.x - a.x, c2.z - a.z) || 1, tx = (c2.x - a.x) / tl, tz = (c2.z - a.z) / tl;
    L.yaw = Math.atan2(-tz, tx);
    const st = W.rail[bi];
    // on whichever side of the line stands clear of the water (not hanging over the river bank)
    const place = (yaw) => { const sn = Math.sin(yaw), cs = Math.cos(yaw), x = st.x - sn * 9.5, z = st.z - cs * 9.5;
      let dry = 1e9; for (const [lx, lz] of [[0, 0], [-7, -4], [7, -4], [-7, 4], [7, 4]]) { const wx = x + lx * cs + lz * sn, wz = z - lx * sn + lz * cs; dry = Math.min(dry, nearestRiver(wx, wz), L.h + 0.3 - height(wx, wz) < 2.5 ? 99 : -1); }
      return { yaw, x, z, dry }; };
    const A = place(L.yaw), B2 = place(L.yaw + Math.PI), P = B2.dry > A.dry + 2 ? B2 : A;
    ox = P.x; oz = P.z; dYaw = P.yaw;
  }
  const rnd = mulberry32(Math.floor(L.x * 3 + L.z * 7) >>> 0);
  const b = new Build(game, ox, L.h, oz, dYaw);
  // a small country depot in railroad colours: buff board-and-batten over a brown wainscot, brown
  // trim, a stone plinth, the operator's bay looking up and down the line, a deep canopy over the platform
  const BODY = [0.66, 0.55, 0.37], BAT = [0.58, 0.47, 0.31], WAIN = [0.4, 0.26, 0.16], TRIM = [0.33, 0.2, 0.12], GLASS = [0.07, 0.07, 0.08], SHINGLE = [0.27, 0.23, 0.2];
  const FY = 0.55, WH = 3.3, X0 = 6, Z0 = 3, TOP = FY + WH;
  b.box(X0 * 2 + 0.3, FY + 0.3, Z0 * 2 + 0.3, 0, FY / 2 - 0.15, 0, STONE, 0, 0, 0, 0.15);
  // walls: wainscot of lapped boards, a belt rail, then boards and battens to the eaves
  const wallRun = (len, cx, cz, alongX) => {
    const W2 = alongX ? [len, 0, 0.06] : [0.06, 0, len];
    for (let y = FY + 0.09, i = 0; y < FY + 1.05; y += 0.17, i++) b.box(W2[0] || 0.07, 0.16, W2[2] || 0.07, cx, y, cz, i % 2 ? WAIN : WAIN.map((v) => v * 0.9), 0, 0, 0, 0.1);
    b.box(alongX ? len + 0.1 : 0.12, 0.12, alongX ? 0.12 : len + 0.1, cx, FY + 1.1, cz, TRIM);
    b.box(W2[0] || 0.06, WH - 1.15, W2[2] || 0.06, cx, FY + 1.15 + (WH - 1.15) / 2, cz, BODY, 0, 0, 0, 0.06);
    for (let t = -len / 2 + 0.15; t < len / 2; t += 0.32) b.box(alongX ? 0.05 : 0.09, WH - 1.2, alongX ? 0.09 : 0.05, alongX ? cx + t : cx, FY + 1.17 + (WH - 1.2) / 2, alongX ? cz : cz + t, BAT, 0, 0, 0, 0.05);
    b.box(alongX ? len + 0.1 : 0.14, 0.22, alongX ? 0.14 : len + 0.1, cx, TOP - 0.1, cz, TRIM); // frieze board
  };
  wallRun(X0 * 2, 0, Z0, true); wallRun(X0 * 2, 0, -Z0, true); wallRun(Z0 * 2, -X0, 0, false); wallRun(Z0 * 2, X0, 0, false);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.16, WH, 0.16, sx * X0, FY + WH / 2, sz * Z0, TRIM); // corner boards
  // a sash window in a wall facing ±z (n = +1 track side), or ±x
  const win = (cx, cz, nz, nx = 0, w = 0.95, h = 1.45, y = FY + 1.95) => {
    const ax = nx ? 0 : 1, az = nx ? 1 : 0, ex = nx ? 0.07 * nx : 0, ez = nz ? 0.07 * nz : 0;
    b.box(ax ? w : 0.04, h, az ? w : 0.04, cx + ex * 0.4, y, cz + ez * 0.4, GLASS, 0, 0, 0, 0.02);
    for (const sy of [-1, 1]) b.box(ax ? w + 0.22 : 0.08, 0.11, az ? w + 0.22 : 0.08, cx + ex, y + sy * (h / 2 + 0.05), cz + ez, TRIM);
    for (const sx of [-1, 1]) b.box(ax ? 0.11 : 0.08, h + 0.2, az ? 0.11 : 0.08, cx + ex + ax * sx * (w / 2 + 0.05), y, cz + ez + az * sx * (w / 2 + 0.05), TRIM);
    b.box(ax ? 0.05 : 0.06, h, az ? 0.05 : 0.06, cx + ex, y, cz + ez, TRIM); // muntins
    b.box(ax ? w : 0.06, 0.05, az ? w : 0.06, cx + ex, y, cz + ez, TRIM);
    b.box(ax ? w + 0.3 : 0.18, 0.06, az ? w + 0.3 : 0.18, cx + ex * 1.6, y - h / 2 - 0.12, cz + ez * 1.6, TRIM); // sill
  };
  const doorway = (cx, cz, nz, w = 1.0) => {
    b.box(w, 2.15, 0.07, cx, FY + 1.075, cz + nz * 0.05, [0.3, 0.19, 0.11], 0, 0, 0, 0.08);
    for (const py of [0.55, 1.45]) b.box(w - 0.3, 0.6, 0.05, cx, FY + py, cz + nz * 0.09, [0.36, 0.23, 0.14]);
    b.box(w, 0.45, 0.05, cx, FY + 2.45, cz + nz * 0.06, GLASS); // transom
    for (const sx of [-1, 1]) b.box(0.12, 2.8, 0.09, cx + sx * (w / 2 + 0.06), FY + 1.4, cz + nz * 0.08, TRIM);
    b.box(w + 0.36, 0.14, 0.1, cx, FY + 2.76, cz + nz * 0.08, TRIM);
  };
  // track side: waiting-room door, the bay, the freight-room door; back: windows; ends: one each
  doorway(-3.6, Z0, 1); doorway(3.8, Z0, 1, 1.6); win(-1.9, Z0, 1); win(5.0, -Z0, -1);
  for (const x of [-4, -1.3, 1.3, 4]) win(x, -Z0, -1);
  win(-X0, 0, 0, -1); win(X0, 0, 0, 1);
  // the operator's bay: three windows on the line
  const BZ = Z0 + 0.95;
  b.box(1.9, FY + 0.3, 1.0, 0, FY / 2 - 0.15, Z0 + 0.5, STONE);
  b.box(1.9, 1.05, 0.06, 0, FY + 0.53, BZ, WAIN); win(0, BZ, 1, 0, 1.2, 1.5);
  for (const sx of [-1, 1]) {
    const px = sx * 1.3, pz = Z0 + 0.48;
    b.box(1.35, 1.05, 0.06, px, FY + 0.53, pz, WAIN, 0, sx * Math.PI / 4, 0);
    b.box(0.7, 1.4, 0.04, px, FY + 1.95, pz + 0.03, GLASS, 0, sx * Math.PI / 4, 0);
    b.box(1.35, 0.12, 0.12, px, FY + 1.1, pz, TRIM, 0, sx * Math.PI / 4, 0);
    b.box(1.35, 0.7, 0.06, px, TOP - 0.3, pz, BODY, 0, sx * Math.PI / 4, 0);
  }
  b.box(1.9, 0.7, 0.06, 0, TOP - 0.3, BZ, BODY);
  b.box(2.6, 0.1, 1.4, 0, TOP + 0.05, Z0 + 0.55, SHINGLE);
  // the roof: gable along the building; the track side runs out over the platform on knee braces
  const ridgeY = TOP + 2.0, frontZ = Z0 + 2.9, backZ = -Z0 - 0.8, RX = X0 + 0.7;
  const slope = (z1, y1) => { const dz = z1, dy = ridgeY - y1, Ls = Math.hypot(dz, dy), ang = Math.atan2(dy, Math.abs(dz)) * Math.sign(dz); b.box(RX * 2, 0.12, Ls, 0, (ridgeY + y1) / 2 + 0.06, dz / 2, SHINGLE, ang, 0, 0, 0.1); return ang; };
  const fA = slope(frontZ, TOP - 0.35 - (frontZ - Z0) * 0.12), bA = slope(backZ, TOP - 0.25);
  b.box(RX * 2 + 0.1, 0.16, 0.22, 0, ridgeY + 0.08, 0, [0.2, 0.17, 0.15]); // ridge cap
  b.box(RX * 2, 0.2, 0.08, 0, TOP - 0.35 - (frontZ - Z0) * 0.12 - 0.05, frontZ, TRIM); // fascia
  for (let x = -X0; x <= X0 + 0.01; x += 2) {
    // knee braces: from the wall to the canopy rafters
    const by = FY + 2.5, bz = Z0 + 1.05;
    b.box(0.12, 0.12, 1.9, x, by + 0.55, bz, TRIM, -0.55, 0, 0);
    b.box(0.12, 0.14, frontZ - Z0, x, TOP - 0.25 - (frontZ - Z0) * 0.06, (Z0 + frontZ) / 2, TRIM, fA * 0.25, 0, 0); // exposed rafter under the canopy
  }
  // gable ends
  for (const sx of [-1, 1]) {
    const sh = new THREE.Shape(); sh.moveTo(backZ + 0.8, 0); sh.lineTo(Z0 + 0.3, 0); sh.lineTo(0, ridgeY - TOP); sh.closePath();
    const gg = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: false }); gg.rotateY(Math.PI / 2);
    b.geom(gg, BODY, M(sx * X0 - 0.04, TOP, 0, 0, 0, 0), 0.06);
    b.box(0.1, 0.18, Math.hypot(ridgeY - TOP, Z0 + 1.2) + 0.4, sx * (X0 + 0.7), TOP + (ridgeY - TOP) / 2, Z0 / 2 + 0.6, TRIM, Math.atan2(ridgeY - TOP, Z0 + 1.2), 0, 0); // bargeboard
    b.box(0.1, 0.18, Math.hypot(ridgeY - TOP, Z0 + 0.8) + 0.4, sx * (X0 + 0.7), TOP + (ridgeY - TOP) / 2, -Z0 / 2 - 0.4, TRIM, -Math.atan2(ridgeY - TOP, Z0 + 0.8), 0, 0);
  }
  // brick chimney for the waiting-room stove
  b.box(0.65, 2.6, 0.65, -2.2, ridgeY - 0.6, -0.9, [0.45, 0.22, 0.16], 0, 0, 0, 0.12).box(0.8, 0.12, 0.8, -2.2, ridgeY + 0.75, -0.9, [0.3, 0.27, 0.25]);
  game.smokeAt(b.worldPos(-2.2, ridgeY + 0.9, -0.9));
  b.collideBox(0, 0, X0 + 0.15, Z0 + 0.15); b.collideBox(0, Z0 + 0.5, 1.0, 0.6);
  // the platform: planks laid across on sills, a heavy edge timber along the track
  const PZ0 = Z0 + 0.15, PZ1 = 7.75, PY = 0.32;
  for (let x = -15; x < 15; x += 0.24) b.box(0.2, 0.07, PZ1 - PZ0, x, PY - 0.035, (PZ0 + PZ1) / 2, rnd() < 0.15 ? WOOD_D : rnd() < 0.5 ? [0.45, 0.37, 0.28] : [0.4, 0.33, 0.25], 0, (rnd() - 0.5) * 0.02, 0, 0.12);
  for (const z of [PZ0 + 0.3, (PZ0 + PZ1) / 2, PZ1 - 0.25]) b.box(30, 0.25, 0.22, 0, PY - 0.2, z, WOOD_D);
  b.box(30.2, 0.3, 0.3, 0, PY - 0.1, PZ1 + 0.1, [0.3, 0.24, 0.19]);
  b.floor(0, (PZ0 + PZ1) / 2, 15, (PZ1 - PZ0) / 2, PY);
  // the train-order signal in front of the bay: two blades, a ladder, a lamp
  b.box(0.22, 7.2, 0.22, 0.9, 3.6, BZ + 0.6, [0.88, 0.86, 0.8]);
  for (const sx of [-1, 1]) b.box(1.5, 0.28, 0.05, 0.9 + sx * 0.85, 6.4, BZ + 0.6, [0.62, 0.14, 0.1], 0, 0, sx * 0.15);
  for (let y = 0.5; y < 6.2; y += 0.38) b.box(0.4, 0.04, 0.04, 0.9, y, BZ + 0.75, IRON);
  b.box(0.3, 0.35, 0.3, 0.9, 6.0, BZ + 0.6, [0.2, 0.18, 0.15]);
  b.collideCircle(0.9, BZ + 0.6, 0.2);
  // a bench under the canopy, a baggage cart, milk cans and freight waiting
  b.box(2.2, 0.06, 0.45, -1.6, FY + 0.45 - 0.2, Z0 + 0.45, WOOD).box(2.2, 0.45, 0.05, -1.6, FY + 0.75 - 0.2, Z0 + 0.22, WOOD);
  for (const sx of [-1, 1]) b.box(0.06, 0.45, 0.4, -1.6 + sx, FY + 0.22 - 0.2, Z0 + 0.45, IRON);
  b.box(2.4, 0.12, 1.1, -8.5, PY + 0.55, 5.6, [0.42, 0.33, 0.24], 0, 0.15, 0);
  for (const [wx, wz] of [[-9.5, 5.05], [-7.5, 5.05], [-9.5, 6.15], [-7.5, 6.15]]) b.cyl(0.32, 0.32, 0.08, wx, PY + 0.32, wz, IRON, Math.PI / 2, 0.15, 0, 10);
  b.box(1.2, 0.05, 0.05, -10.3, PY + 0.75, 5.6, IRON, 0, 0.15, 0.5);
  b.box(0.7, 0.5, 0.5, -8.9, PY + 0.86, 5.5, [0.48, 0.38, 0.26], 0, 0.3, 0).box(0.55, 0.4, 0.45, -8.0, PY + 0.81, 5.7, [0.44, 0.34, 0.22], 0, -0.2, 0);
  for (let i = 0; i < 4; i++) b.cyl(0.17, 0.2, 0.62, 7.2 + (i % 2) * 0.42, PY + 0.31, 4.6 + Math.floor(i / 2) * 0.42, [0.7, 0.7, 0.68], 0, 0, 0, 10).cyl(0.1, 0.1, 0.12, 7.2 + (i % 2) * 0.42, PY + 0.68, 4.6 + Math.floor(i / 2) * 0.42, [0.62, 0.62, 0.6], 0, 0, 0, 8);
  b.collideBox(-8.5, 5.6, 1.3, 0.7); b.collideBox(7.4, 4.8, 0.45, 0.45);
  // a lamp on its bracket by the waiting-room door
  b.box(0.05, 0.05, 0.5, -2.8, FY + 2.55, Z0 + 0.25, IRON).box(0.22, 0.32, 0.22, -2.8, FY + 2.35, Z0 + 0.5, [0.95, 0.78, 0.4]);
  b.finish();
  // the station's name on boards at both gable ends
  const nameCv = document.createElement('canvas'); nameCv.width = 512; nameCv.height = 96;
  { const c = nameCv.getContext('2d'); c.fillStyle = '#3a2416'; c.fillRect(0, 0, 512, 96); c.strokeStyle = '#d9c39a'; c.lineWidth = 5; c.strokeRect(8, 8, 496, 80); c.fillStyle = '#e6d3a8'; c.font = 'bold 54px "IM Fell English SC", Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(L.stationName || "TOLLIVER'S GAP").toUpperCase(), 256, 52); }
  const nameTex = new THREE.CanvasTexture(nameCv); nameTex.colorSpace = THREE.SRGBColorSpace;
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.64), new THREE.MeshLambertMaterial({ map: nameTex }));
    const p = b.worldPos(sx * (X0 + 0.12), TOP + 0.75, 0); m.position.copy(p); m.rotation.y = dYaw + sx * Math.PI / 2; m.updateMatrix(); m.matrixAutoUpdate = false;
    game.scene.add(m);
  }
  b.interact(0, 1.3, 5.2, 'flag', { label: 'Flag down the train', r: 3 });
  game.lightSources.push({ pos: b.worldPos(-2.8, FY + 2.3, Z0 + 0.6), color: new THREE.Color(1, 0.7, 0.35), intensity: 14, flicker: 0.05, range: 26 });
  // the water tank across the line: staves and iron hoops on a braced timber tower, a spout swung up
  {
    // (on the depot's side of the line instead where across it is the river)
    const tp = b.worldPos(14, 0, 14.5), TZ = wetFootprint(tp.x, tp.z, 3, 3, dYaw) ? 4.6 : 14.5;
    const t = new Build(game, ox, L.h, oz, dYaw), TX = 14, TY = 6.2, TR = 2.3;
    for (const [px, pz] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) {
      t.box(0.3, TY + 0.3, 0.3, TX + px * 1.1, TY / 2 - 0.15, TZ + pz * 1.1, WOOD_D, pz * 0.03, 0, -px * 0.03);
      t.collideCircle(TX + px * 1.1, TZ + pz * 1.1, 0.25);
    }
    for (const y of [1.6, 3.6]) for (const s2 of [-1, 1]) {
      t.box(4.2, 0.16, 0.12, TX, y, TZ + s2 * 1.9, WOOD, 0, 0, 0).box(0.12, 0.16, 4.2, TX + s2 * 1.9, y, TZ, WOOD);
      t.box(0.1, 0.12, 4.4, TX + s2 * 1.9, y + 1.0, TZ, WOOD, Math.atan2(2.0, 3.8) * s2, 0, 0).box(4.4, 0.12, 0.1, TX, y + 1.0, TZ + s2 * 1.9, WOOD, 0, 0, Math.atan2(2.0, 3.8) * s2);
    }
    t.box(5.2, 0.2, 5.2, TX, TY, TZ, WOOD_D);
    for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; t.box(0.52, 3.6, 0.12, TX + Math.cos(a) * TR, TY + 1.9, TZ + Math.sin(a) * TR, k % 3 ? WOOD : [0.36, 0.27, 0.19], 0, -a + Math.PI / 2, 0, 0.12); }
    for (const y of [0.4, 1.3, 2.2, 3.1]) t.cyl(TR + 0.1, TR + 0.1, 0.07, TX, TY + 0.2 + y, TZ, IRON, 0, 0, 0, 24);
    t.geom(new THREE.ConeGeometry(TR + 0.45, 1.3, 16), SHINGLE, M(TX, TY + 4.4, TZ));
    t.cyl(0.32, 0.32, TY, TX, TY / 2, TZ, [0.3, 0.25, 0.2], 0, 0, 0, 10); // frost box
    t.box(0.35, 0.35, 3.4, TX, TY + 1.6, TZ - 3.2, [0.25, 0.22, 0.2], 0.85, 0, 0); // spout, swung up
    t.finish();
  }
  // the houses of the place: two-storey frame houses and a store
  for (let i = 0; i < 3; i++) {
    const lx = -22 + i * 11, lz = -16 - (i % 2) * 6, p = b.worldPos(lx, 0, lz);
    if (wetFootprint(p.x, p.z, 3.6, 4.4, dYaw)) continue;
    frameHouse(game, p.x, groundAt(p.x, p.z), p.z, dYaw + Math.PI + (rnd() - 0.5) * 0.08, rnd, `${L.id || 'town'}-h${i}`, { w: 3.0 + rnd() * 0.6, d: 3.4, h: i === 1 ? 5.0 : 2.8, porch: true, paint: [[0.78, 0.75, 0.68], [0.6, 0.5, 0.38], [0.55, 0.42, 0.33]][i], lootA: townLoot(rnd, 1), lootB: null });
    game.smokeAt(b.worldPos(lx + 1.5, i === 1 ? 7.5 : 5.2, lz));
  }
  game.extraction = { x: L.x, z: L.z, r: 30 };
}


// ------------------------------------------------------------- abandoned coal camps
const COMPANY_PAINT = [[0.62, 0.58, 0.5], [0.6, 0.56, 0.5], [0.55, 0.42, 0.33], [0.5, 0.48, 0.44]];
const TOWN_POOL = ['canned', 'canned', 'canned', 'matches', 'cloth', 'cloth', 'cordage', 'tincan', 'jerky', 'kerosene', 'bandage', 'coat', 'boots', 'gloves', 'cap', 'blanket', 'coffee', 'salve'];
function townLoot(rnd, n) {
  const L = {};
  for (let k = 0; k < n; k++) {
    const it = TOWN_POOL[Math.floor(rnd() * TOWN_POOL.length)];
    L[it] = (L[it] || 0) + (it === 'matches' ? 2 + Math.floor(rnd() * 4) : 1);
  }
  if (rnd() < 0.08) L.lantern = 1;
  return L;
}

function frameHouse(game, x, y, z, yaw, rnd, id, opt = {}) {
  const b = new Build(game, x, y, z, yaw); b.autoPiers = true;
  const W2 = opt.w || 2.6 + rnd() * 0.7, D2 = opt.d || 2.3 + rnd() * 0.6, H = opt.h || 2.6;
  let paint = opt.paint || [[0.62, 0.58, 0.5], [0.55, 0.42, 0.33], [0.48, 0.46, 0.42], [0.66, 0.6, 0.48]][Math.floor(rnd() * 4)];
  if (opt.tarpaper) paint = [0.16, 0.15, 0.14];
  const collapsed = opt.collapsed ?? (!opt.solid && rnd() < 0.25);
  const FY = 0.45;
  for (const [px, pz] of [[-W2, -D2], [W2, -D2], [-W2, D2], [W2, D2], [0, 0]]) b.pier(0.3, 0.45, px * 0.9, pz * 0.9);
  b.box(W2 * 2, 0.1, D2 * 2, 0, FY, 0, WOOD);
  const boards = Math.round(H / 0.3);
  for (let i = 0; i < boards; i++) {
    const yy = FY + 0.15 + i * 0.3;
    const c = paint.map((v) => v * (0.85 + rnd() * 0.2));
    b.box(W2 * 2 + 0.1, 0.3, 0.06, 0, yy, -D2, c, -0.04);
    if (!(collapsed && i > boards * 0.5)) { b.box(0.06, 0.3, D2 * 2, -W2, yy, 0, c, 0, 0, 0.04); }
    b.box(0.06, 0.3, D2 * 2, W2, yy, 0, c, 0, 0, -0.04);
    if (yy < FY + 2.1) { b.box(W2 - 0.5, 0.3, 0.06, -W2 / 2 - 0.25, yy, D2, c, -0.04); b.box(W2 - 0.5, 0.3, 0.06, W2 / 2 + 0.25, yy, D2, c, -0.04); }
    else b.box(W2 * 2 + 0.1, 0.3, 0.06, 0, yy, D2, c, -0.04);
  }
  for (const sx of [-1, 1]) b.box(0.08, 0.8, 0.9, sx * (W2 + 0.03), FY + 1.5, -0.3, [0.04, 0.035, 0.03]);
  b.box(1.0, 0.8, 0.08, -W2 * 0.55, FY + 1.5, -D2 - 0.03, [0.04, 0.035, 0.03]);
  if (H > 4) for (const wx of [-W2 * 0.6, 0, W2 * 0.6]) b.box(0.8, 0.9, 0.08, wx, FY + 3.9, D2 + 0.03, [0.04, 0.035, 0.03]); // upper storey
  if (opt.tarpaper) for (let i = -W2; i <= W2; i += 0.9) b.box(0.07, H, 0.04, i, FY + H / 2, D2 + 0.05, [0.3, 0.27, 0.22]); // lath strips
  // roof
  const RY = FY + H + 0.1;
  if (!collapsed) {
    // (M's x-rotation lowers a plane's +z edge for a positive angle: the −z half needs a negative one
    // to rise to the ridge)
    b.box(W2 * 2 + 0.6, 0.08, D2 + 0.6, 0, RY + D2 * 0.28, -D2 / 2, ROOF, -0.55, 0, 0, 0.25);
    b.box(W2 * 2 + 0.6, 0.08, D2 + 0.6, 0, RY + D2 * 0.28, D2 / 2, ROOF, 0.55, 0, 0, 0.25);
    // the gable ends: the ridge runs the length of the house, so the triangles close its two short ends
    for (const sx of [-1, 1]) {
      const sh = new THREE.Shape(); sh.moveTo(-D2, 0); sh.lineTo(D2, 0); sh.lineTo(0, D2 * 0.52); sh.closePath();
      const gg = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: false }); gg.rotateY(Math.PI / 2);
      b.geom(gg, paint.map((v) => v * 0.92), M(sx * W2 - 0.03, RY - 0.02, 0), 0.08);
    }
  } else {
    b.box(W2 * 2 + 0.6, 0.08, D2 + 0.6, -0.3, RY - 0.6, -D2 / 2, ROOF, 0.9, 0.1, 0.25, 0.3);
    for (let i = 0; i < 6; i++) b.box(0.15, 0.1, 2 + rnd() * 2, (rnd() - 0.5) * W2 * 1.5, FY + 0.2, (rnd() - 0.5) * D2, WOOD_D, 0, rnd() * 3, 0);
  }
  if (opt.endChimneys) for (const sx of [-1, 1]) {
    // fieldstone chimneys on both gable ends, outside the wall, as on the old I-houses
    for (let i = 0; i < Math.ceil((H + 2.4) / 0.4); i++) b.box(1.0 - (i > (H + 0.6) / 0.4 ? 0.3 : 0), 0.4, 0.8 - (i > (H + 0.6) / 0.4 ? 0.2 : 0), sx * (W2 + 0.45), 0.2 + i * 0.4, 0, STONE.map((v) => v * (0.85 + rnd() * 0.3)), 0, (rnd() - 0.5) * 0.08);
  } else if (!opt.small) b.box(0.6, H + 1.6, 0.6, W2 - 0.6, (H + 1.6) / 2, -D2 + 0.6, [0.45, 0.25, 0.18]);
  else b.cyl(0.07, 0.07, 1.4, W2 - 0.5, FY + H + 0.9, -D2 * 0.4, IRON, 0, 0, 0.06, 6); // stovepipe
  if (opt.porch !== false && rnd() < 0.7) {
    b.box(W2 * 2, 0.1, 1.6, 0, FY, D2 + 0.8, WOOD_L);
    for (const sx of [-1, 1]) b.cyl(0.06, 0.07, 2.2, sx * (W2 - 0.2), FY + 1.1, D2 + 1.5, WOOD_D, 0, 0, 0, 5);
    b.box(W2 * 2 + 0.3, 0.07, 1.9, 0, FY + 2.3, D2 + 0.9, ROOF, 0.2); // (the porch roof drops away from the wall)
    b.floor(0, D2 + 0.8, W2, 0.8, FY + 0.05);
  }
  // interior bits
  b.box(1.2, 1.6, 0.4, -W2 + 0.9, FY + 0.8, -D2 + 0.3, WOOD_D);
  if (!collapsed || rnd() < 0.5) b.door(-0.5, FY + 0.05, D2, 1.0, 2.0, opt.tarpaper ? [0.2, 0.17, 0.14] : WOOD_D);
  b.box(0.9, 0.5, 0.5, W2 - 0.7, FY + 0.25, 0.4, [0.3, 0.22, 0.15]);
  if (rnd() < 0.5) b.box(1.8, 0.4, 0.9, -W2 + 1.1, FY + 0.2, 0.8, [0.42, 0.38, 0.32]);
  if (opt.facade) b.box(W2 * 2 + 0.4, 2.0, 0.1, 0, FY + H + 1.6, D2 + 0.08, [0.6, 0.55, 0.45]);
  if (opt.extra) opt.extra(b, W2, D2, FY, H);
  b.finish(MATS.build, opt.tilt || null);
  // colliders: walls with a doorway
  b.collideBox(0, -D2, W2 + 0.1, 0.12);
  if (!collapsed) b.collideBox(-W2, 0, 0.12, D2 + 0.1);
  b.collideBox(W2, 0, 0.12, D2 + 0.1);
  b.collideBox(-W2 / 2 - 0.25, D2, W2 / 2 - 0.25, 0.12);
  b.collideBox(W2 / 2 + 0.25, D2, W2 / 2 - 0.25, 0.12);
  if (!opt.small) b.collideBox(W2 - 0.6, -D2 + 0.6, 0.3, 0.3);
  b.floor(0, 0, W2, D2, FY + 0.05);
  if (!collapsed) b.indoor(0, 0, W2 - 0.1, D2 - 0.1);
  b.interact(-W2 + 0.9, FY + 1.2, -D2 + 0.6, 'loot', { id: id + '-a', loot: opt.lootA, label: 'Search the cupboard' });
  if (opt.lootB !== null) b.interact(W2 - 0.7, FY + 0.5, 0.4, 'loot', { id: id + '-b', loot: opt.lootB, label: 'Open the trunk' });
  if (!collapsed) {
    b.interact(-W2 + 1.1, FY + 0.5, 0.8, 'sleep', { label: 'Sleep here', shelter: 2 });
    game.shelters.push({ x, z, r: Math.min(W2, D2), level: 2 });
  }
  return b;
}

// would this footprint stand in water in an ordinary flood? (nobody builds where the creek comes up)
function wetFootprint(x, z, hx, hz, yaw) {
  const F = W.flood, saved = { fast: F.fast, slow: F.slow };
  F.fast = 0.6; F.slow = 0.5;
  let wet = false;
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) {
    const lx = a * hx, lz = b * hz, px = x + lx * c + lz * sn, pz = z - lx * sn + lz * c, w = waterAt(px, pz);
    if (w && w.level > groundAt(px, pz) + 0.05) { wet = true; break; }
  }
  F.fast = saved.fast; F.slow = saved.slow;
  return wet;
}
function buildGhostTown(game, L) {
  const rnd = mulberry32(Math.floor(L.x * 7 + L.z * 13) >>> 0);
  // the street follows the contour of the valley floor
  const gx = height(L.x + 6, L.z) - height(L.x - 6, L.z), gz = height(L.x, L.z + 6) - height(L.x, L.z - 6);
  let sx = -gz, sz = gx; const sl = Math.hypot(sx, sz);
  if (sl < 1e-3) { sx = Math.cos(L.yaw); sz = Math.sin(L.yaw); } else { sx /= sl; sz /= sl; }
  const nx = -sz, nz = sx;
  let n = 0;
  for (let i = -3; i <= 3; i++) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.18) continue;
      const t = i * 12 + (rnd() - 0.5) * 2, off = side * (10 + rnd() * 2);
      const x = L.x + sx * t + nx * off, z = L.z + sz * t + nz * off;
      // house front (+z local) faces the street
      const yaw = Math.atan2(-nx * side, -nz * side);
      if (wetFootprint(x, z, 3.6, 4.4, yaw)) continue; // (that lot floods: nobody built there)
      // company houses: all built to one plan, told apart only by the paint the families put on
      frameHouse(game, x, L.h, z, yaw + (rnd() - 0.5) * 0.05, rnd, `${L.id}-h${n++}`, { w: 2.7, d: 3.4, h: 2.6, porch: true, paint: COMPANY_PAINT[Math.floor(rnd() * COMPANY_PAINT.length)], lootA: townLoot(rnd, 1 + Math.floor(rnd() * 2)), lootB: townLoot(rnd, rnd() < 0.5 ? 1 : 0) });
    }
  }
  // company store with a false front, at the head of the street
  if (!wetFootprint(L.x + sx * 46, L.z + sz * 46, 5, 6, Math.atan2(-sx, -sz))) frameHouse(game, L.x + sx * 46, L.h, L.z + sz * 46, Math.atan2(-sx, -sz), rnd, `${L.id}-store`,
    { w: 4.2, d: 5, h: 3.2, solid: true, facade: true, lootA: townLoot(rnd, 3), lootB: townLoot(rnd, 2) });
  // the church at the foot of the street, steeple leaning
  if (!wetFootprint(L.x - sx * 46, L.z - sz * 46, 4.5, 7, Math.atan2(sx, sz))) frameHouse(game, L.x - sx * 46, L.h, L.z - sz * 46, Math.atan2(sx, sz), rnd, `${L.id}-church`, { w: 3.6, d: 6.0, h: 4.2, solid: true, porch: false, paint: WHITE2, lootA: { matches: 2, cloth: 1 }, lootB: null,
    extra: (b, W2, D2, FY, H) => { for (let i = 0; i < 6; i++) b.box(1.6, 0.7, 1.6, 0, FY + H + 0.9 + i * 0.7, D2 - 0.9, WHITE2, 0, 0, 0.012 * i); b.geom(new THREE.ConeGeometry(1.2, 2.8, 4), ROOF, M(0.05, FY + H + 6.4, D2 - 0.9, 0, Math.PI / 4, 0.08)); } });
  // telephone poles and a rusted-out flivver
  const deco = new Build(game, L.x, L.h, L.z, 0);
  for (let i = -4; i <= 4; i++) {
    const px = sx * i * 12 + nx * 5, pz = sz * i * 12 + nz * 5;
    deco.cyl(0.11, 0.13, 7, px, 3.5, pz, WOOD_D, (rnd() - 0.5) * 0.08, 0, (rnd() - 0.5) * 0.08);
    deco.box(1.4, 0.1, 0.1, px, 6.6, pz, WOOD_D, 0, Math.atan2(sx, sz), 0);
  }
  const cx = nx * 3 + sx * 8, cz = nz * 3 + sz * 8, cy = Math.atan2(sx, sz) + 0.3;
  deco.box(1.5, 0.7, 3.2, cx, 0.75, cz, [0.32, 0.2, 0.14], 0.05, cy, 0.08).box(1.3, 0.8, 1.3, cx, 1.4, cz, [0.28, 0.18, 0.12], 0, cy, 0);
  for (const [a, bb] of [[-0.7, -1.1], [0.7, -1.1], [-0.7, 1.1], [0.7, 1.1]]) {
    const wx = cx + Math.cos(cy) * a + Math.sin(cy) * bb, wz = cz - Math.sin(cy) * a + Math.cos(cy) * bb;
    deco.geom(new THREE.TorusGeometry(0.33, 0.06, 4, 10), [0.12, 0.1, 0.09], M(wx, 0.33, wz, 0, cy + Math.PI / 2, 0));
  }
  deco.finish();
}

// ------------------------------------------------------------- a shack in the woods
const SHACK_NOTES = [
  'Newspapers from 1931 pasted on the walls against the draft.',
  'Initials carved by the door, and a tally of days that stops at forty-one.',
  'A rocking chair faces the window. The view is mostly laurel now.',
  'Traps hang rusting from nails. Whoever trapped here never came back for them.',
  'A sang digger\'s shack: a mattock, a pile of dried roots gone to dust.',
  'A coffee pot still sits on the stove, its bottom rusted through.',
  'Somebody\'s Bible on the shelf, a pressed trillium between the pages.',
];
function buildShack(game, L) {
  const rnd = mulberry32(Math.floor(L.x * 3 + L.z * 11) >>> 0);
  L.yaw = facingDownhill(L.x, L.z) ?? L.yaw;
  const variant = ['board', 'tarpaper', 'logcabin', 'collapsed'][Math.floor(rnd() * 4)];
  const tilt = variant === 'collapsed' || rnd() < 0.4 ? [(rnd() - 0.5) * 0.07, (rnd() - 0.5) * 0.09] : null;
  if (variant === 'logcabin') {
    const b = new Build(game, L.x, L.h, L.z, L.yaw);
    logPen(b, 0, 3.6, 3.4, 2.1, [0.4, 0.33, 0.26], 1);
    gableRoof(b, 3.6, 4.4, 2.95, [0.28, 0.26, 0.24], rnd);
    b.cyl(0.07, 0.07, 1.4, 1.2, 3.6, -0.8, IRON, 0, 0, 0.06, 6);
    b.finish(MATS.build, tilt);
    b.interact(-1.0, 1.4, -1.2, 'loot', { id: L.id + '-a', loot: L.loot, label: 'Search the cabin' });
    b.interact(1.0, 1.0, -0.8, 'sleep', { label: 'Sleep here', shelter: 2 });
    b.indoor(0, 0, 1.6, 1.5);
    game.shelters.push({ x: L.x, z: L.z, r: 1.6, level: 2 });
  } else {
    frameHouse(game, L.x, L.h, L.z, L.yaw, rnd, L.id, { w: 1.7 + rnd() * 0.4, d: 1.5 + rnd() * 0.3, h: 2.2, porch: rnd() < 0.4, lootA: L.loot, lootB: rnd() < 0.4 ? { sticks: 3, tinder: 1 } : null, tilt, small: true, tarpaper: variant === 'tarpaper', collapsed: variant === 'collapsed' });
  }
  // the things around a place where somebody lived alone
  const d = new Build(game, L.x, L.h, L.z, L.yaw);
  for (let i = 0; i < 12; i++) d.cyl(0.08, 0.08, 0.7, 2.9, 0.1 + Math.floor(i / 4) * 0.17, -0.9 + (i % 4) * 0.19, WOOD, Math.PI / 2, 0, 0, 5);
  d.cyl(0.32, 0.26, 0.35, -2.6, 0.17, 1.9, IRON, 0.1, 0, 0.15, 10);
  if (rnd() < 0.5) { d.box(0.08, 1.8, 0.08, -2.5, 0.9, 3.2, WOOD_D).box(0.08, 1.8, 0.08, 2.5, 0.9, 3.4, WOOD_D).cyl(0.01, 0.01, 5.0, 0, 1.75, 3.3, IRON, 0, 0, Math.PI / 2, 3); } // clothesline
  if (rnd() < 0.35) for (let i = 0; i < 4; i++) d.box(0.12, 0.5 + rnd() * 0.3, 0.12, -1 + i * 0.4, 0.3, -2.6 - rnd(), WOOD_D, 0.2, 0, 0.3); // traps on stakes
  for (let i = 0; i < 5; i++) d.box(0.5, 0.06, 0.4, 0.3 + (rnd() - 0.5) * 0.4, 0.03, 2.4 + i * 0.8, STONE, 0, rnd() * 3);
  d.finish();
  if (rnd() < 0.55) place(game, L, -3.5, -5, (b) => outhouse(b, rnd));
  d.interact(2.9, 0.4, -0.6, 'deadwood', { id: L.id + '-woodpile', label: 'Take split wood from the pile' });
  if (L.map) d.interact(0, 1.6, -1.2, 'trappermap', { id: L.id + '-map', label: 'Study the pencil map tacked to the wall', r: 1.4 });
  L.note = SHACK_NOTES[Math.floor(rnd() * SHACK_NOTES.length)];
}

// ------------------------------------------------------------- an old stone quarry
function buildQuarry(game, L) {
  const Q = (W.quarries || []).find((q) => q.site === L);
  const rnd = mulberry32(Math.floor(L.x * 5 + L.z * 3) >>> 0);
  const b = new Build(game, L.x, L.h, L.z, 0);
  const at = (lx, lz) => height(L.x + lx, L.z + lz) - L.h;
  const GREY = [0.62, 0.6, 0.55];
  // cut blocks: on the floor, and stacked at the rim waiting for a wagon that never came
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.283, r = i < 14 ? rnd() * (Q ? Q.r - 3 : 14) : (Q ? Q.r + 5 : 20) + rnd() * 6;
    const lx = Math.cos(a) * r, lz = Math.sin(a) * r;
    if (i < 14 && Q && Q.level !== null) continue; // flooded floor: no blocks to see
    const w = 0.8 + rnd() * 1.2, h = 0.6 + rnd() * 0.6, dd = 0.7 + rnd() * 0.9;
    b.box(w, h, dd, lx, at(lx, lz) + h / 2 - 0.05, lz, GREY.map((v) => v * (0.85 + rnd() * 0.25)), 0, rnd() * 3, 0, 0.06);
    if (w > 1.2) b.collideCircle(lx, lz, Math.min(w, dd) * 0.55);
  }
  // a guy derrick on the high side: mast, boom, cables down to deadmen
  let hx = 0, hz = 0, hy = -1e9;
  for (let a = 0; a < 12; a++) { const lx = Math.cos(a / 12 * 6.283) * ((Q ? Q.r : 18) + 7), lz = Math.sin(a / 12 * 6.283) * ((Q ? Q.r : 18) + 7); const y = at(lx, lz); if (y > hy) { hy = y; hx = lx; hz = lz; } }
  b.cyl(0.2, 0.26, 13, hx, hy + 6.5, hz, WOOD_D, 0, 0, 0, 7);
  const ba = Math.atan2(-hz, -hx);
  b.cyl(0.14, 0.18, 11, hx + Math.cos(ba) * 4.6, hy + 4.5, hz + Math.sin(ba) * 4.6, WOOD_D, 0, -ba, -1.05, 6);
  for (let k = 0; k < 4; k++) {
    const a = ba + Math.PI * 0.6 + k * 0.45, gx = hx + Math.cos(a) * 14, gz = hz + Math.sin(a) * 14;
    const top = new THREE.Vector3(hx, hy + 12.8, hz), bot = new THREE.Vector3(gx, at(gx, gz), gz), dir = bot.clone().sub(top), len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    b.cyl(0.02, 0.02, len, (top.x + bot.x) / 2, (top.y + bot.y) / 2, (top.z + bot.z) / 2, IRON, e.x, e.y, e.z, 3);
  }
  b.collideCircle(hx, hz, 0.35);
  // the powder shed: low stone walls, iron door
  const sx = hx + Math.cos(ba + 1.6) * 9, sz = hz + Math.sin(ba + 1.6) * 9, sy = at(sx, sz);
  const sh = new Build(game, L.x + sx, L.h + sy, L.z + sz, ba);
  sh.box(3, 2.2, 0.4, 0, 1.1, -1.3, STONE).box(0.4, 2.2, 2.6, -1.3, 1.1, 0, STONE).box(0.4, 2.2, 2.6, 1.3, 1.1, 0, STONE);
  sh.box(1.0, 2.2, 0.4, -1.0, 1.1, 1.3, STONE).box(1.0, 2.2, 0.4, 1.0, 1.1, 1.3, STONE).box(3.2, 0.25, 3.2, 0, 2.3, 0, STONE);
  sh.door(-0.5, 0, 1.35, 1.0, 1.85, [0.3, 0.16, 0.1]);
  sh.collideBox(0, -1.3, 1.5, 0.22); sh.collideBox(-1.3, 0, 0.22, 1.3); sh.collideBox(1.3, 0, 0.22, 1.3);
  sh.collideBox(-1.0, 1.3, 0.5, 0.22); sh.collideBox(1.0, 1.3, 0.5, 0.22);
  sh.indoor(0, 0, 1.2, 1.2);
  sh.finish();
  sh.interact(0, 0.6, -0.8, 'loot', { id: L.id + '-shed', loot: L.loot, label: 'Search the powder shed' });
  sh.interact(0, 0.5, 0, 'sleep', { label: 'Sleep behind the stone walls', shelter: 2 });
  game.shelters.push({ x: L.x + sx, z: L.z + sz, r: 1.4, level: 2 });
  b.finish();
}

// ------------------------------------------------------------- rock overlook
function buildOverlook(game, L) {
  const rnd = mulberry32(Math.floor(L.x * 9 + L.z * 2) >>> 0);
  // face downhill
  const gx = height(L.x + 6, L.z) - height(L.x - 6, L.z), gz = height(L.x, L.z + 6) - height(L.x, L.z - 6);
  const yaw = Math.atan2(-gx, -gz);
  const b = new Build(game, L.x, height(L.x, L.z), L.z, yaw);
  const ROCK = [0.58, 0.56, 0.5];
  for (let i = 0; i < 7; i++) {
    const lx = (rnd() - 0.5) * 7, lz = -1 - rnd() * 4;
    const y = height(...b.w(lx, lz)) - b.y;
    b.geom(jitter(new THREE.BoxGeometry(2.5 + rnd() * 2, 0.7 + rnd() * 0.5, 2 + rnd() * 1.5, 2, 1, 2), 0.25, i), ROCK, M(lx, y + 0.15, lz, (rnd() - 0.5) * 0.15, rnd() * 3, (rnd() - 0.5) * 0.15), 0.12);
  }
  // a cairn somebody stacked to mark the spot
  for (let i = 0; i < 6; i++) b.geom(jitter(new THREE.DodecahedronGeometry(0.32 - i * 0.04, 0), 0.08, i), STONE, M(1.8 + (rnd() - 0.5) * 0.08, height(...b.w(1.8, 0.5)) - b.y + 0.2 + i * 0.32, 0.5, 0, rnd() * 3, 0, 1, 0.6, 1));
  b.finish();
  b.interact(0, 1.6, -0.5, 'survey', { label: 'Look out from the ledge', r: 3 });
}

// ------------------------------------------------------------- spring
// ------------------------------------------------------------- dams
// The crest of a dam across the valley: a line of walkable boards from bank to bank.
function damCrest(game, D, span, y, h = 0.45) {
  const ax = -D.dz, az = D.dx;
  for (let v = -span; v <= span; v += 0.8) addFloor(game, D.x + ax * v, D.z + az * v, y, h);
}
// An old gristmill: a timber-crib dam with a plank face and stone abutments, the water going over
// the middle; a two-storey frame mill on the bank below with an overshot wheel fed by a flume.
function buildMill(game, L) {
  const D = L.dam, rnd = mulberry32(Math.floor(D.x * 5 + D.z * 3) >>> 0);
  const ax = -D.dz, az = D.dx, drop = D.top - D.bottom, span = D.pw + 4;
  const yaw = Math.atan2(D.dx, D.dz);
  const b = new Build(game, D.x, D.bottom, D.z, yaw);
  // local: +x across (toward -n), +z downstream. The dam body: a sloping plank apron on cribs
  for (let v = -span; v <= span; v += 1.2) {
    const [wx, wz] = b.w(v, 0), g = height(wx, wz);
    const base = Math.min(g, D.bottom) - D.bottom - 0.3, top = drop + 0.15;
    if (top - base < 0.2) continue;
    b.box(1.25, top - base, 1.1, v, (top + base) / 2, -0.4, WOOD_D, 0, 0, 0, 0.18);              // crib
    b.box(1.25, 0.08, 2.4, v, top * 0.55, 0.9, [0.36, 0.3, 0.22], 0.75, 0, 0, 0.2);                 // apron planks
  }
  b.box(span * 2 + 1, 0.22, 0.5, 0, drop + 0.25, -0.45, WOOD, 0, 0, 0, 0.1);                       // the crest timber
  for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) b.box(1.3, 0.55, 1.6, sd * (span + 0.4), drop - 2.4 + i * 0.55, -0.4, STONE.map((c) => c * (0.85 + rnd() * 0.3)), 0, (rnd() - 0.5) * 0.2);
  b.finish();
  damCrest(game, D, span, D.top + 0.35);
  // the mill: on the bank below the dam, its wheel between it and the creek (terrainGen placed both, and
  // cut the tailrace from the wheel pit back to the creek as a stream of its own)
  const mx = D.mx, mz = D.mz, my = L.h;
  frameHouse(game, mx, my, mz, yaw, rnd, L.id, { w: 2.8, d: 3.6, h: 5.2, porch: false, solid: true, collapsed: false, paint: [0.5, 0.42, 0.34], lootA: L.loot, lootB: { sticks: 4, cordage: 1 } });
  const W0 = D.wheel || { x: mx, z: mz };
  // an overshot wheel as big as the head allows: its top just under the flume's mouth, its foot in the pit
  const R = Math.max(0.9, Math.min(2.3, (drop - 0.6) / 2)), axleY = D.bottom - 0.08 + R; // (its foot just in the water of the pit)
  {
    // the axle, from the wheel into the mill's wall
    const m = new Build(game, W0.x, axleY, W0.z, 0), ix = mx - W0.x, iz = mz - W0.z, L2 = Math.hypot(ix, iz) || 1;
    for (let t = 0.6; t < L2 - 2.6; t += 0.4) m.box(0.16, 0.16, 0.16, ix * t / L2, 0, iz * t / L2, IRON);
    m.finish();
  }
  // the flume: a plank trough on trestles from the pond, at the dam's end on the mill's side, sloping down
  // to the top of the wheel, with the water running in it and spilling onto the buckets
  const ax2 = -D.dz * D.side, az2 = D.dx * D.side, cwid = D.cw || 2;
  const s0 = { x: D.x + ax2 * (cwid + 1.5) - D.dx * 2.0, z: D.z + az2 * (cwid + 1.5) - D.dz * 2.0, y: D.top - 0.12 };
  const e0 = { x: W0.x - D.dx * 0.2, z: W0.z - D.dz * 0.2, y: Math.min(D.top - 0.3, axleY + R + 0.35) };
  {
    const fl = new Build(game, s0.x, s0.y, s0.z, 0); fl.age = null; const Lf = Math.hypot(e0.x - s0.x, e0.z - s0.z), fy = Math.atan2(e0.x - s0.x, e0.z - s0.z), pitch = Math.atan2(s0.y - e0.y, Lf);
    const at = (t) => [s0.x + (e0.x - s0.x) * t, s0.y + (e0.y - s0.y) * t, s0.z + (e0.z - s0.z) * t];
    const B = (w, h, d, x, y, z, col, rx = 0) => fl.box(w, h, d, x - fl.x, y - fl.y, z - fl.z, col, rx, fy, 0, 0.12);
    for (let t = 0; t < Lf; t += 1.0) {
      const f = Math.min(1, (t + 0.5) / Lf), [x, y, z] = at(f), l = Math.min(1.05, Lf - t + 0.05);
      B(0.9, 0.08, l, x, y - 0.18, z, WOOD, pitch);
      for (const sd2 of [-1, 1]) B(0.06, 0.38, l, x + Math.cos(fy) * 0.42 * sd2, y, z - Math.sin(fy) * 0.42 * sd2, WOOD_D, pitch);
      B(0.76, 0.05, l, x, y - 0.06, z, [0.72, 0.76, 0.78], pitch); // the water in it
      if (Math.floor(t) % 3 === 0) { const g = groundAt(x, z); if (y - g > 0.4) for (const sd2 of [-1, 1]) B(0.14, y - g, 0.14, x + Math.cos(fy) * 0.38 * sd2, (y + g) / 2 - 0.1, z - Math.sin(fy) * 0.38 * sd2, WOOD_D); }
    }
    // the spill off the end onto the wheel
    B(0.7, 0.9, 0.08, e0.x + Math.sin(fy) * 0.35, e0.y - 0.5, e0.z + Math.cos(fy) * 0.35, [0.82, 0.85, 0.86]);
    fl.finish();
  }
  const toCreek = 1;
  // the wheel turns: it's its own mesh
  const P = [];
  for (const s of [-0.42, 0.42]) {
    const rim = new THREE.TorusGeometry(R, 0.09, 4, 20); rim.rotateY(Math.PI / 2);
    P.push(prep(rim, WOOD_D, M(s, 0, 0), 0.1));
  }
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    P.push(prep(new THREE.BoxGeometry(0.95, 0.05, 0.5), WOOD, M(0, Math.cos(a) * (R - 0.2), Math.sin(a) * (R - 0.2), a, 0, 0), 0.15)); // buckets
    if (i % 2 === 0) P.push(prep(new THREE.BoxGeometry(0.08, R * 2, 0.1), WOOD_D, M(0, 0, 0, a, 0, 0), 0.1));                        // spokes
  }
  P.push(prep(new THREE.CylinderGeometry(0.14, 0.14, 1.4, 8), IRON, M(0, 0, 0, 0, 0, Math.PI / 2)));
  const wheel = new THREE.Mesh(merge(P), MATS.build);
  const holder = new THREE.Group();
  const hx = W0.x, hz = W0.z;
  holder.position.set(hx, axleY, hz); holder.rotation.y = yaw;
  holder.add(wheel); game.scene.add(holder);
  (game.spinners ||= []).push({ obj: wheel, speed: -0.55 * toCreek, x: hx, z: hz });
  game.colliders.insert({ x: hx, z: hz, r: 1.0, kind: 0 });
  L.note = rnd() < 0.5 ? 'A gristmill. The stones are still in the loft, and the wheel still turns, slow and creaking, for nobody.' : 'The millpond has silted half full. Corn was ground here for everybody up and down the creek.';
}
// A beaver dam: a long bank of sticks and mud, the pond behind it, a lodge out in the water, and
// the trees it drowned standing grey and dead.
function buildBeaver(game, L) {
  const D = L.dam, rnd = mulberry32(Math.floor(D.x * 11 + D.z * 3) >>> 0);
  const ax = -D.dz, az = D.dx, drop = D.top - D.bottom, span = D.pw + 1.5;
  const b = new Build(game, D.x, D.bottom, D.z, 0);
  const MUD = [0.25, 0.2, 0.14], STICK = [0.45, 0.38, 0.3], PEEL = [0.68, 0.6, 0.48];
  for (let v = -span; v <= span; v += 0.7) {
    const x = ax * v, z = az * v, g = height(D.x + x, D.z + z) - D.bottom;
    const top = drop + 0.2 - Math.abs(v) / span * 0.15;
    if (top - g < 0.1) continue;
    const mound = new THREE.DodecahedronGeometry(1, 0); jitter(mound, 0.25, Math.floor(rnd() * 999));
    b.geom(mound, MUD, M(x - D.dx * 0.3, (top + Math.min(0, g)) / 2, z - D.dz * 0.3, 0, rnd() * 3, 0, 0.8, (top - Math.min(0, g)) / 2 + 0.2, 1.4), 0.12);
    for (let k = 0; k < 4; k++) {
      const a = Math.atan2(D.dx, D.dz) + (rnd() - 0.5) * 1.6, L2 = 1.2 + rnd() * 1.4;
      b.cyl(0.035, 0.045, L2, x + (rnd() - 0.5) * 0.6, top - 0.1 + (rnd() - 0.5) * 0.3, z + (rnd() - 0.5) * 0.6, rnd() < 0.3 ? PEEL : STICK, Math.PI / 2 + (rnd() - 0.5) * 0.5, a, 0, 4);
    }
  }
  // the lodge: a dome of sticks and mud out in the pond
  const lu = Math.min(18, D.len * 0.4), lv = (rnd() - 0.5) * D.pw * 0.8;
  const lx = -D.dx * lu + ax * lv, lz = -D.dz * lu + az * lv, ly = drop - 0.6;
  const dome = new THREE.SphereGeometry(2.2, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2); jitter(dome, 0.3, 3);
  b.geom(dome, MUD, M(lx, ly, lz, 0, 0, 0, 1, 0.8, 1), 0.12);
  for (let k = 0; k < 40; k++) {
    const a = rnd() * 6.283, e = rnd() * 1.2;
    b.cyl(0.03, 0.04, 1.2 + rnd(), lx + Math.cos(a) * Math.cos(e) * 2.0, ly + Math.sin(e) * 1.6, lz + Math.sin(a) * Math.cos(e) * 2.0, rnd() < 0.25 ? PEEL : STICK, rnd() * 3, rnd() * 3, rnd() * 3, 4);
  }
  // drowned trees: dead grey snags standing in the water, and stumps the beavers cut
  for (let k = 0; k < 9; k++) {
    const u = 6 + rnd() * Math.min(60, D.len * 0.8), v = (rnd() - 0.5) * D.pw * 1.6;
    const x = -D.dx * u + ax * v, z = -D.dz * u + az * v, g = height(D.x + x, D.z + z) - D.bottom;
    if (g > drop + 0.4) continue;
    const H = 4 + rnd() * 6;
    b.cyl(0.08, 0.17, H, x, g + H / 2 - 0.3, z, [0.58, 0.56, 0.52], (rnd() - 0.5) * 0.1, 0, (rnd() - 0.5) * 0.1, 5);
    for (let j = 0; j < 3; j++) b.cyl(0.02, 0.05, 1 + rnd() * 1.5, x, g + H * (0.5 + rnd() * 0.4), z, [0.58, 0.56, 0.52], 0.9 + rnd() * 0.5, rnd() * 6.28, 0, 4);
    game.colliders.insert({ x: D.x + x, z: D.z + z, r: 0.25, kind: 0, drowned: true });
  }
  for (let k = 0; k < 6; k++) {
    const a = rnd() * 6.283, r = D.pw + 2 + rnd() * 6, x = Math.cos(a) * r - D.dx * 8, z = Math.sin(a) * r - D.dz * 8, g = height(D.x + x, D.z + z) - D.bottom;
    if (g < drop + 0.1) continue;
    const cone = new THREE.ConeGeometry(0.14, 0.4, 6); // a gnawed stump: the beaver's pencil point
    b.geom(cone, PEEL, M(x, g + 0.2, z), 0.1);
  }
  b.finish();
  damCrest(game, D, span - 0.5, D.top + 0.25, 0.4);
  L.note = 'Beavers. The dam is fresh mud and peeled sticks; the pond has drowned a whole stand of trees.';
}

function buildSpring(game, L) {
  const rnd = mulberry32(Math.floor(L.x * 4 + L.z * 7) >>> 0);
  const y = height(L.x, L.z);
  const b = new Build(game, L.x, y, L.z, L.yaw);
  // a stone-lined spring box with a hollow-log trough and a tin dipper on a stake
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; b.geom(jitter(new THREE.DodecahedronGeometry(0.28, 0), 0.08, i), STONE, M(Math.cos(a) * 0.75, 0.12, Math.sin(a) * 0.75, 0, rnd() * 3, 0, 1, 0.7, 1)); }
  b.cyl(0.62, 0.62, 0.05, 0, 0.06, 0, [0.12, 0.16, 0.18], 0, 0, 0, 12);
  b.cyl(0.13, 0.15, 1.6, 0, 0.12, 1.4, WOOD, Math.PI / 2 - 0.12, 0, 0, 6);
  b.cyl(0.03, 0.03, 0.9, 0.9, 0.45, -0.5, WOOD_D).cyl(0.06, 0.05, 0.08, 0.9, 0.82, -0.42, [0.6, 0.6, 0.58], Math.PI / 2, 0, 0, 7);
  b.finish();
  b.interact(0, 0.4, 0, 'spring', { label: 'Drink from the spring', r: 1.4 });
}

// ------------------------------------------------------------- caves in the cliff bands
// A passage opening from a notch at the foot of a cliff, sloping down into the hill. Inside the
// mountain it is ~12°C all year, dry, windless and pitch black.
const CAVE_NOTES = [
  'Old wooden hoppers and a trough: somebody leached saltpeter here, a long time ago.',
  'Soot on the ceiling, a ring of stones, corn cobs gone to dust. People have waited out storms here.',
  'Bats stir overhead. The floor is soft with what they leave behind.',
];
function buildCave(game, L) {
  const C = L.cave, rnd = mulberry32(Math.floor(C.x * 3 + C.z * 5) >>> 0);
  const ux = C.ux, uz = C.uz, vx = -uz, vz = ux;
  const U0 = -1.3, len = 16, S = 12, R = 12;
  const turn = rnd() < 0.5 ? -1 : 1;
  const bend = (u) => (u <= 2 ? 0 : Math.sin((u - 2) / (len - 2) * Math.PI) * 2.2 * turn);
  // a resurgence cave climbs gently into the hill (its stream runs out of it); a dry one goes down
  const floorAt = C.spring ? (u) => C.floor + Math.max(0, u - 2) * 0.045 : (u) => C.floor - Math.max(0, u - 2) * 0.06;
  const widthAt = (u) => 2.0 + Math.sin(u * 0.45) * 0.35;
  const W_ = (u, v) => [C.x + ux * u + vx * v, C.z + uz * u + vz * v];
  const yaw = Math.atan2(ux, uz); // local +z = into the hill, local -x = +v
  // --- the passage: an irregular tube in the limestone, going dark within a few metres
  const pos = [], col = [], idx = [];
  const jr = mulberry32(17);
  for (let i = 0; i <= S; i++) {
    const u = U0 + (i / S) * (len - U0), b = bend(u), fy = floorAt(u), wd = widthAt(u), ht = 2.4 + Math.cos(u * 0.3) * 0.4;
    const dark = lerp(0.6, 0.26, smoothstep(0, 5, u));
    for (let j = 0; j <= R; j++) {
      const th = (j / R) * Math.PI * 2, n = 1 + (jr() - 0.5) * 0.3;
      const a = Math.cos(th) * wd * n, up = Math.max(0, 1.15 + Math.sin(th) * ht * 0.72 * n);
      const [x, z] = W_(u, a + b);
      pos.push(x, fy + up, z);
      const t = dark * (0.85 + jr() * 0.3);
      col.push(0.58 * t, 0.56 * t, 0.52 * t);
    }
  }
  for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) { const q = i * (R + 1) + j; idx.push(q, q + 1, q + R + 1, q + 1, q + R + 2, q + R + 1); }
  const last = S * (R + 1), ce = pos.length / 3, [ex, ez] = W_(len, bend(len));
  pos.push(ex, floorAt(len) + 1.2, ez); col.push(0.02, 0.02, 0.02);
  for (let j = 0; j < R; j++) idx.push(ce, last + j, last + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const tube = new THREE.Mesh(prepColored(g), MATS.buildDS);
  tube.matrixAutoUpdate = false;
  game.scene.add(tube);
  if (C.spring) {
    // the cave stream: it comes out of the dark along one side of the floor and runs out of the mouth
    const sp = [], su = [], si = [], side = turn * 0.3;
    const SS = 24;
    for (let i = 0; i <= SS; i++) {
      const u = -6 + (i / SS) * (len - 1 + 6), b = bend(Math.max(0, u)), wd = 0.32 + Math.min(1, Math.max(0, -u) / 6) * 0.5;
      for (const e of [-1, 1]) { const [x, z] = W_(u, b + side * widthAt(Math.max(0, u)) + e * wd); sp.push(x, (u < 0 ? C.floor - 0.12 : floorAt(u)) + 0.04, z); su.push(e * 0.5 + 0.5, u); }
    }
    for (let i = 0; i < SS; i++) { const q = i * 2; si.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2)); sg.setIndex(si);
    // (lit as the cave is - by the daylight at the mouth and the torch - not glowing in the dark; the
    // flicker's lattice wrapped so a long session's clock doesn't wear the hash out)
    const sm = new THREE.ShaderMaterial({ uniforms: { uTime: G.uTime, uAmb: G.uAmb, uTorchP: G.uTorchP, uMouth: { value: new THREE.Vector3(C.x, C.floor, C.z) } }, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime, uAmb; uniform vec4 uTorchP; uniform vec3 uMouth; varying vec2 vUv; varying vec3 vW;
        float h(vec2 p){ p = mod(p, 289.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){ float e = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
          float s = h(floor(vec2(vUv.x * 6.0, vUv.y * 3.0 + mod(uTime, 1000.0) * 2.2)));
          vec3 c = mix(vec3(0.05, 0.065, 0.07), vec3(0.55, 0.6, 0.6), step(0.86, s) * e);
          vec3 dT = vW - uTorchP.xyz, dM = vW - uMouth;
          float lit = uAmb / (1.0 + dot(dM, dM) * 0.02) + uTorchP.w * 1.6 / (1.0 + dot(dT, dT) * 0.08);
          if (e < 0.05) discard; gl_FragColor = vec4(c * min(1.0, lit), 1.0); }` });
    const stream = new THREE.Mesh(sg, sm); stream.frustumCulled = false;
    game.scene.add(stream);
  }
  // --- the bluff: limestone in horizontal beds, each a ragged slab, the upper ones overhanging
  // where the softer layers under them have weathered back. The cave has opened along a
  // bedding plane, so the mouth is wide and low with a flat roof — the bed above it.
  const b = new Build(game, C.x, C.floor, C.z, yaw);
  const nB = (x, k) => Math.sin(x * 1.7 + k * 3.1) * 0.25 + Math.sin(x * 0.63 + k * 1.3) * 0.35 + (rnd() - 0.5) * 0.1;
  const slab = (x0, x1, y0, th, zf, k, col) => {
    // plan outline: a ragged front edge at local z = zf, running back into the hill
    const sh = new THREE.Shape();
    const n = Math.max(3, Math.round((x1 - x0) / 0.7));
    sh.moveTo(x0, 7);
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; sh.lineTo(x, zf + nB(x, k)); }
    sh.lineTo(x1, 7);
    sh.closePath();
    const gg = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, steps: 1 });
    gg.rotateX(Math.PI / 2); // plan (x, z) -> extrude downward from y = 0
    gg.translate(0, y0 + th, 0);
    b.parts.push(prep(gg, col.map((v) => v * (0.88 + rnd() * 0.2)), null, 0.08));
  };
  const LIME = [0.62, 0.61, 0.57], LIMED = [0.5, 0.49, 0.46];
  const mouthW = 2.4 + rnd() * 0.8, mouthH = 2.3;
  let y = -0.7, k = 0;
  while (y < 7.2) {
    const th = 0.55 + rnd() * 0.7, top = y + th;
    const half = 6.5 + rnd() * 2 - Math.max(0, y - 3) * 0.6;
    // beds above the mouth stand forward (the overhang), the soft ones around it are weathered back
    const zf = y >= mouthH - 0.1 && y < mouthH + 1.4 ? -0.6 : -0.1 + (rnd() - 0.5) * 0.5 + Math.max(0, y - 4) * 0.25;
    const col = k % 2 ? LIME : LIMED;
    if (top > 0.05 && y < mouthH) {
      const ow = mouthW * (1 - Math.max(0, (y + th / 2) - mouthH * 0.7) * 0.3);
      slab(-half, -ow, y, th, zf, k, col); slab(ow, half, y, th, zf, k + 7, col);
    } else slab(-half, half, y, th, zf, k, col);
    y = top; k++;
  }
  // fallen slabs in front of the mouth
  for (let i = 0; i < 7; i++) {
    const s2 = 0.5 + rnd() * 0.9, lx = (rnd() < 0.5 ? -1 : 1) * (1.2 + rnd() * 5), lz = -1.2 - rnd() * 4;
    const gg = new THREE.BoxGeometry(s2 * 1.6, s2 * 0.45, s2 * 1.1, 2, 1, 2); jitter(gg, s2 * 0.15, 30 + i);
    b.parts.push(prep(gg, LIME, M(lx, s2 * 0.18, lz, (rnd() - 0.5) * 0.4, rnd() * 3, (rnd() - 0.5) * 0.3), 0.1));
  }
  const bluff = merge(b.parts);
  mossify(bluff);
  const bm = new THREE.Mesh(bluff, MATS.build);
  bm.position.set(C.x, C.floor, C.z); bm.rotation.y = yaw; bm.updateMatrix(); bm.matrixAutoUpdate = false;
  game.scene.add(bm);
  // ferns and moss on the ledges, the way they hang off every damp limestone face
  const F = game.flora;
  if (F) {
    const ferns = new THREE.InstancedMesh(F.near.xfern, MATS.flora, 14);
    ferns.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(14 * 3).fill(1), 3);
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler();
    for (let i = 0; i < 14; i++) {
      const lx = (rnd() - 0.5) * 12, ly = mouthH + 0.4 + rnd() * 4, lz = -0.6 + rnd() * 0.3;
      if (Math.abs(lx) < mouthW && ly < mouthH + 1.4) continue;
      const [x, z] = W_(lz, -lx);
      e4.set((rnd() - 0.5) * 0.8, rnd() * 6, (rnd() - 0.5) * 0.8); q4.setFromEuler(e4);
      m4.compose(new THREE.Vector3(x, C.floor + ly, z), q4, new THREE.Vector3(1, 1, 1).multiplyScalar(0.7 + rnd() * 0.5));
      m4.elements[3] = -10; // already grown (pop-in time in the past)
      ferns.setMatrixAt(i, m4);
    }
    ferns.frustumCulled = false;
    game.scene.add(ferns);
  }
  for (const sd of [-1, 1]) { b.collideCircle(-sd * (mouthW + 1.2), 1.0, 1.0); b.collideCircle(-sd * (mouthW + 3.4), 1.0, 1.4); }
  // what is inside
  const deep = len * 0.75, note = Math.floor(rnd() * CAVE_NOTES.length);
  const props = new Build(game, C.x, C.floor, C.z, yaw);
  if (note === 0) for (let i = 0; i < 3; i++) props.box(1.0, 0.9, 1.0, (i - 1) * 1.1 - bend(deep - 2), floorAt(deep - 2) - C.floor + 0.45, deep - 2, WOOD_D, 0, rnd() * 0.3);
  if (note === 1) { const um = 5; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; props.geom(jitter(new THREE.IcosahedronGeometry(0.17, 0), 0.06, i), STONE, M(-bend(um) + Math.cos(a) * 0.5, floorAt(um) - C.floor + 0.08, um + Math.sin(a) * 0.5)); } }
  // flowstone: low, rounded, wet-looking mounds where seepage has laid down calcite on the floor
  const FORM = [0.6, 0.57, 0.5];
  for (let i = 0; i < 5; i++) {
    const u = 7 + rnd() * (len - 9), v = (rnd() < 0.5 ? -1 : 1) * widthAt(u) * (0.55 + rnd() * 0.25);
    const g2 = new THREE.SphereGeometry(0.5 + rnd() * 0.4, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2); jitter(g2, 0.08, 50 + i);
    props.geom(g2, FORM, M(-(bend(u) + v), floorAt(u) - C.floor, u, 0, rnd() * 3, 0, 1, 0.35, 1.3), 0.08);
  }
  if (props.parts.length) props.finish();
  // walls of the passage
  for (let i = 0; i < S; i++) {
    const u0 = U0 + (i / S) * (len - U0), u1 = U0 + ((i + 1) / S) * (len - U0), u = (u0 + u1) / 2, bb = bend(u), wd = widthAt(u);
    for (const sd of [-1, 1]) {
      const [x, z] = W_(u, bb + sd * (wd + 0.6));
      game.colliders.insert(boxCollider(x, z, 0.6, (u1 - u0) / 2 + 0.3, -yaw, C.floor - 6, C.floor + 5));
    }
  }
  { const [x, z] = W_(len + 0.8, bend(len)); game.colliders.insert(boxCollider(x, z, 3, 0.6, -yaw, C.floor - 6, C.floor + 5)); }
  game.caves.push({ x: C.x, z: C.z, ux, uz, vx, vz, len, u0: U0, bend, floorAt, widthAt, spring: !!C.spring });
  const [mx, mz] = W_(len * 0.5, bend(len * 0.5));
  game.shelters.push({ x: mx, z: mz, r: len * 0.5, level: 2 });
  const [ix, iz] = W_(deep, bend(deep));
  game.interactables.insert({ x: ix, y: floorAt(deep) + 0.8, z: iz, r: 1.6, kind: 'loot', id: L.id + '-cache', loot: L.loot, label: 'Feel around the back of the cave' });
  const us = len * 0.45, [sx, sz] = W_(us, bend(us));
  game.interactables.insert({ x: sx, y: floorAt(us) + 0.5, z: sz, r: 1.6, kind: 'sleep', label: 'Sleep in the cave (dry, out of the wind)', shelter: 2 });
  L.note = CAVE_NOTES[note];
}
function mossify(g) {
  const p = g.attributes.position, c = g.attributes.color, a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    const ny = b.clone().sub(a).cross(d.clone().sub(a)).normalize().y, f = Math.max(0, Math.min(1, (ny - 0.45) / 0.3)) * 0.8;
    for (let k = 0; k < 3; k++) c.setXYZ(i + k, c.getX(i + k) + (0.27 - c.getX(i + k)) * f, c.getY(i + k) + (0.32 - c.getY(i + k)) * f, c.getZ(i + k) + (0.14 - c.getZ(i + k)) * f);
  }
}
function prepColored(g) { g = g.toNonIndexed(); g.computeVertexNormals(); const n = g.attributes.position.count, uv = new Float32Array(n * 2); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeBoundingSphere(); return g; }

// ------------------------------------------------------------- rock shelters ("rock houses")
// Where soft shale weathers out from under a sandstone cap, the cliff overhangs: a dry room under rock.
function buildRockShelter(game, L) {
  const C = L.sh, rnd = mulberry32(Math.floor(C.x * 11 + C.z * 3) >>> 0);
  const yaw = Math.atan2(-C.ux, -C.uz); // local +z points out of the hill
  const b = new Build(game, C.x, C.floor, C.z, yaw);
  const CAP = [0.6, 0.53, 0.41], UNDER = [0.42, 0.37, 0.3];
  // the sandstone cap: runs from deep in the hill out over the recess, its underside smoke-dark
  b.geom(jitter(new THREE.BoxGeometry(13, 1.6, 10, 8, 2, 6), 0.3, 3), CAP, M(0, 4.2, -3.2, (rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.04), 0.1);
  b.geom(jitter(new THREE.BoxGeometry(12, 0.5, 6, 6, 1, 3), 0.2, 5), UNDER, M(0, 3.25, -1.0), 0.1);
  // thin bedding lines on the lip, and blocks fallen from it
  for (let i = 0; i < 3; i++) b.geom(jitter(new THREE.BoxGeometry(13.2, 0.12, 0.3, 6, 1, 1), 0.08, 7 + i), [0.48, 0.42, 0.33], M(0, 3.6 + i * 0.4, 1.85), 0.05);
  // (each settled into the talus where it came to rest: a block lies on the ground, not at the floor's height)
  for (let i = 0; i < 4; i++) {
    const s = 0.5 + rnd() * 0.7, lx = (rnd() - 0.5) * 10, lz = 2.5 + rnd() * 3, ry = rnd() * 3;
    let g = 1e9; for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const [wx, wz] = b.w(lx + ox * s, lz + oz * s); g = Math.min(g, groundAt(wx, wz)); }
    b.geom(jitter(new THREE.DodecahedronGeometry(s, 0), s * 0.3, i), CAP, M(lx, g - C.floor + s * 0.25, lz, 0, ry, 0, 1.3, 0.7, 1), 0.12);
  }
  // soot on the ceiling, an old fire ring
  b.box(3.0, 0.05, 2.2, 0.6, 2.98, -1.2, [0.08, 0.07, 0.06]);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; b.geom(jitter(new THREE.IcosahedronGeometry(0.16, 0), 0.06, i), STONE, M(0.6 + Math.cos(a) * 0.5, 0.08, -0.8 + Math.sin(a) * 0.5)); }
  b.finish();
  b.indoor(0, -1.5, 5, 2.5);
  b.interact(0.6, 0.4, -0.8, 'sleep', { label: 'Sleep under the overhang (dry)', shelter: 2 });
  const [fx, fz] = b.w(0.6, -0.8);
  game.fireRings.push({ x: fx, z: fz, y: C.floor });
  game.shelters.push({ x: fx, z: fz, r: 4, level: 2 });
  L.note = rnd() < 0.5 ? 'A rock house: the soft rock has weathered out from under a sandstone ledge. Soot on the ceiling, and initials scratched in the stone.' : 'An overhang deep enough to keep a family dry. People have.';
}

// ------------------------------------------------------------- ways across the water
// stepping stones on riffles, trunks fallen bank to bank, and an old swinging footbridge on the
// big river. Nothing marks them on a map; the stones go under when the creek comes up.
function addFloor(game, x, z, y, h = 0.42) {
  const f = boxCollider(x, z, h, h, 0);
  f.y = y; f.cross = true;
  game.floors.push(f);
}
// the water surface at a point at normal flow (or far below, if none)
function wlAt(x, z) { const w = waterAt(x, z); return w && !w.flood ? w.level : -1e9; }
function buildCrossings(game) {
  const WET = [0.36, 0.34, 0.3], MOSS = [0.28, 0.32, 0.17];
  for (const c of W.crossings || []) {
    if ((W.roadBridges || []).some((B) => Math.hypot(B.x - c.x, B.z - c.z) < B.span / 2 + 25)) continue; // (the road's bridge is the way over here)
    const rnd = mulberry32(Math.floor(c.x * 7 + c.z * 11) >>> 0);
    const ax = -c.dz, az = c.dx; // across the creek
    const b = new Build(game, c.x, 0, c.z, 0);
    if (c.kind === 'stones') {
      const span = c.w + 1.0, n = Math.max(3, Math.ceil((span * 2) / 0.85));
      for (let i = 0; i <= n; i++) {
        const v = -span + (2 * span * i) / n, along = (rnd() - 0.5) * 0.35;
        const x = c.x + ax * v + c.dx * along, z = c.z + az * v + c.dz * along;
        const top = Math.max(c.lvl + 0.14 + rnd() * 0.08, height(x, z) + 0.12, wlAt(x, z) + 0.12);
        const s = 0.42 + rnd() * 0.12;
        const gg = new THREE.DodecahedronGeometry(s, 0); jitter(gg, s * 0.25, i + 3);
        b.geom(gg, rnd() < 0.3 ? MOSS : WET, M(x - c.x, top - s * 0.5, z - c.z, 0, rnd() * 3, 0, 1.1, 0.55, 1), 0.12);
        addFloor(game, x, z, top);
      }
    } else {
      // a trunk lying bank to bank, root plate on one end, broken crown on the other
      const span = c.w + 3.2;
      const pA = [c.x - ax * span, c.z - az * span], pB = [c.x + ax * span, c.z + az * span];
      const yA = height(...pA) + 0.32, yB = height(...pB) + 0.32;
      // clear of the water all the way across, whichever water it is (on a steep creek a loop just
      // upstream can stand higher than the reach the log was laid over)
      const wl = []; for (let k = 0; k <= 12; k++) wl.push(wlAt(lerp(pA[0], pB[0], k / 12), lerp(pA[1], pB[1], k / 12)));
      const yAt = (t) => { const k = Math.min(11, Math.floor(t * 12)); return Math.max(lerp(yA, yB, t), c.lvl + 0.55, Math.max(wl[k], wl[k + 1]) + 0.45); }; // (no water is -1e9: never interpolate it)
      const segs = 6;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs;
        const a = new THREE.Vector3(lerp(pA[0], pB[0], t0) - c.x, yAt(t0), lerp(pA[1], pB[1], t0) - c.z);
        const e = new THREE.Vector3(lerp(pA[0], pB[0], t1) - c.x, yAt(t1), lerp(pA[1], pB[1], t1) - c.z);
        const d = e.clone().sub(a), L = d.length();
        const cg = new THREE.CylinderGeometry(0.3 - t1 * 0.08, 0.32 - t0 * 0.08, L, 7, 1, false);
        cg.translate(0, L / 2, 0);
        cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
        cg.translate(a.x, a.y, a.z);
        b.geom(cg, [0.4, 0.32, 0.25], null, 0.15);
      }
      const rp = new THREE.CylinderGeometry(1.4, 1.2, 0.4, 9); jitter(rp, 0.3, 5);
      b.geom(rp, [0.34, 0.26, 0.18], M(pA[0] - c.x - ax * 0.4, yA + 0.6, pA[1] - c.z - az * 0.4, 0, Math.atan2(ax, az), Math.PI / 2), 0.15);
      for (let k = 0; k <= 24; k++) { const t = 0.03 + k / 24 * 0.94; addFloor(game, lerp(pA[0], pB[0], t), lerp(pA[1], pB[1], t), yAt(t) + 0.26, 0.45); }
    }
    b.y = 0;
    const m = b.finish();
    m.position.set(c.x, 0, c.z); m.rotation.set(0, 0, 0); m.updateMatrix();
    game.crossings.push({ x: c.x, z: c.z, kind: c.kind });
  }
  // the swinging bridge: a footbridge hung over the big river, as the hollows built them. A timber tower
  // on each bank, two main cables over their tops anchored in the ground behind, wire hangers down to
  // crossbeams every metre and a half, and a plank deck on two stringers, high enough to clear a flood,
  // that sways under you. Old: planks gone, cables gone to rust.
  const B = W.bridge;
  if (B) {
    const rnd = mulberry32(99);
    const ax = -B.dz, az = B.dx, half = B.w * 1.15 + 6;
    const pA = [B.x - ax * half, B.z - az * half], pB = [B.x + ax * half, B.z + az * half];
    const gA = groundAt(...pA), gB = groundAt(...pB);
    const yA = Math.max(gA + 0.3, B.lvl + 4.2), yB = Math.max(gB + 0.3, B.lvl + 4.2), dsag = 0.8, TH = 5.4;
    const deck = (t) => lerp(yA, yB, t) - dsag * 4 * t * (1 - t);
    const cMid = lerp(yA, yB, 0.5) + TH - (deck(0.5) + 1.25), cable = (t) => lerp(yA + TH, yB + TH, t) - cMid * 4 * t * (1 - t);
    AGE = { decay: 0.55 + rnd() * 0.35, seed: Math.floor(rnd() * 1e9), sag: false, lean: false };
    const b = new Build(game, B.x, 0, B.z, 0); AGE = null; if (b.age) b.age.ground = B.lvl + 0.5;
    const at = (t, side) => [lerp(pA[0], pB[0], t) + B.dx * side - B.x, lerp(pA[1], pB[1], t) + B.dz * side - B.z];
    const yawD = Math.atan2(B.dx, B.dz), WIRE = [0.24, 0.21, 0.19];
    const seg = (a, e, r, col) => { const va = new THREE.Vector3(...a), ve = new THREE.Vector3(...e), d = ve.clone().sub(va), L = d.length(); if (L < 0.01) return; const cg = new THREE.CylinderGeometry(r, r, L, 4); cg.translate(0, L / 2, 0); cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); cg.translate(va.x, va.y, va.z); b.geom(cg, col, null, 0.05); };
    const N = Math.ceil(half * 2 / 0.42);
    for (let i = 0; i <= N; i++) {
      const t = i / N, [x, z] = at(t, 0), y = deck(t);
      if (rnd() > 0.05) b.box(1.3, 0.05, 0.3, x, y, z, [0.45, 0.37, 0.27], 0, yawD, 0, 0.25);
      addFloor(game, x + B.x, z + B.z, y + 0.04, 0.5);
      if (i % 4 === 0) {
        // a crossbeam under the planks, a hanger up to each main cable
        b.box(2.0, 0.09, 0.1, x, y - 0.09, z, WOOD_D, 0, yawD, 0, 0.2);
        for (const sd of [-1, 1]) { const [hx, hz] = at(t, sd * 0.95); seg([hx, y - 0.12, hz], [hx, cable(t), hz], 0.012, WIRE); }
      }
    }
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      for (const sd of [-1, 1]) {
        const [x0, z0] = at(t0, sd * 0.95), [x1, z1] = at(t1, sd * 0.95);
        seg([x0, cable(t0), z0], [x1, cable(t1), z1], 0.035, WIRE);                    // the main cables
        seg([x0, deck(t0) + 1.0, z0], [x1, deck(t1) + 1.0, z1], 0.015, WIRE);           // the hand cables
        const [s0x, s0z] = at(t0, sd * 0.42), [s1x, s1z] = at(t1, sd * 0.42);
        seg([s0x, deck(t0) - 0.06, s0z], [s1x, deck(t1) - 0.06, s1z], 0.05, WOOD_D);    // the stringers
      }
    }
    // the towers, the anchors behind them, and steps up where the deck stands above the bank
    for (const [t, gy, out] of [[0, gA, -1], [1, gB, 1]]) {
      const yd = deck(t), top = yd + TH;
      for (const sd of [-1, 1]) {
        const [px, pz] = at(t, sd * 1.05), base = groundAt(px + B.x, pz + B.z) - 0.4;
        b.box(0.26, top + 0.3 - base, 0.26, px, (top + 0.3 + base) / 2, pz, WOOD_D, 0, yawD, 0, 0.15);
        game.colliders.insert({ x: px + B.x, z: pz + B.z, r: 0.2, kind: 0 });
        // the backstay down to its deadman, buried in the bank behind
        const [qx, qz] = [px + ax * out * 8, pz + az * out * 8], gq = groundAt(qx + B.x, qz + B.z);
        seg([px, top, pz], [qx, gq + 0.3, qz], 0.035, WIRE);
        b.box(1.1, 0.7, 1.1, qx, gq + 0.05, qz, STONE, 0, yawD, 0, 0.2);
      }
      const [cx, cz] = at(t, 0);
      b.box(2.5, 0.24, 0.26, cx, top + 0.15, cz, WOOD_D, 0, yawD, 0, 0.15);             // the tower's cap
      b.box(2.3, 0.18, 0.2, cx, yd + 2.3, cz, WOOD, 0, yawD, 0, 0.15);                  // its portal beam
      for (const sd of [-1, 1]) { const [kx, kz] = at(t, sd * 0.8); b.box(0.12, 0.9, 0.12, kx, top - 0.45, kz, WOOD, 0, yawD, sd * 0.6, 0.15); } // knee braces
      const rise = yd - gy;
      if (rise > 0.35) {
        // a log crib landing under the deck's end, and plank steps down to the bank
        b.box(1.8, rise + 0.3, 1.6, cx, gy + (rise - 0.3) / 2, cz, WOOD_D, 0, yawD, 0, 0.25);
        const n = Math.ceil(rise / 0.24);
        for (const sd of [-0.62, 0.62]) { const [ex, ez] = [cx + ax * out * 0.85 - B.dx * sd * -1, cz + az * out * 0.85 + B.dz * sd], L2 = Math.hypot(n * 0.32, rise); seg([ex, yd - 0.05, ez], [ex + ax * out * n * 0.32, gy - 0.1, ez + az * out * n * 0.32], 0.07, WOOD_D); }
        for (let k = 1; k <= n; k++) {
          const sx = cx + ax * out * (0.8 + k * 0.32), sz2 = cz + az * out * (0.8 + k * 0.32), sy = yd - k * rise / n;
          b.box(1.2, 0.08, 0.3, sx, sy, sz2, WOOD, 0, yawD, 0, 0.2);
          addFloor(game, sx + B.x, sz2 + B.z, sy + 0.04, 0.45);
        }
      }
    }
    const m = b.finish();
    m.position.set(B.x, 0, B.z); m.rotation.set(0, 0, 0); m.updateMatrix();
  }
}

// ------------------------------------------------------------- road bridges
// Where a road crosses a creek the county didn't leave to the fords: the kind of bridge follows the
// span. Logs laid bank to bank and planked over for a short one; a timber king- or queen-post truss
// for a longer; across a wide creek a covered bridge (the roof keeps the truss dry, so it outlasts
// the road) or, later, a steel pony truss bought from a catalogue. Each stands on abutments of dry-laid
// stone or of log cribs filled with rock, and a long one on a pier in the stream.
// (and the steel I-beams the county laid over the short ones when the logs rotted, pipe rail and all)
function roadBridgeKind(B) {
  const S = B.span, h = mulberry32(Math.floor(B.hb * 1e6) + 17)();
  if (S <= 6) return h < 0.72 ? 'stringer' : 'girder';
  if (S <= 11) return h < 0.34 ? 'stringer' : h < 0.62 ? 'kingpost' : h < 0.8 ? 'girder' : S > 8 ? 'covered' : 'kingpost';
  if (S <= 17) return h < 0.3 ? 'queenpost' : h < 0.7 ? 'covered' : 'pony';
  return h < 0.5 ? 'covered' : 'pony';
}
function buildRoadBridges(game) {
  const RUST = [0.36, 0.22, 0.15], STEEL = [[0.25, 0.25, 0.26], [0.58, 0.58, 0.56], RUST];
  const PAINT = [[0.5, 0.2, 0.14], [0.47, 0.44, 0.4], [0.74, 0.71, 0.64]];
  for (const B of W.roadBridges || []) {
    const kind = roadBridgeKind(B); B.kind = kind;
    const rnd = mulberry32(Math.floor(B.x * 5 + B.z * 3) >>> 0);
    const yaw = Math.atan2(B.ux, B.uz), S = B.span, H2 = S / 2;
    // its age: a covered bridge's roof keeps it sound; logs rot in thirty years; steel only rusts
    const ar = mulberry32(Math.floor(B.x * 7 + B.z * 13) >>> 0), decay = Math.min(1, ({ stringer: 0.35, kingpost: 0.3, queenpost: 0.3, covered: 0.15, pony: 0.2, girder: 0.2 }[kind]) + ar() * 0.6);
    const sagAmt = S > 25 ? 0 : kind === 'stringer' ? 0.4 : kind === 'girder' || kind === 'pony' ? 0.08 : 0.28;
    AGE = { decay, seed: Math.floor(ar() * 1e9), sag: true, lean: false, span: { half: H2, amt: sagAmt } };
    B.age = +decay.toFixed(2);
    const sagAt = (z) => decay > 0.25 && Math.abs(z) < H2 ? (decay - 0.25) * sagAmt * (1 - (z / H2) ** 2) : 0;
    // (the worst of the log bridges have a hole rotted clean through the deck)
    const hole = kind === 'stringer' && decay > 0.78 && ar() < 0.6 ? (ar() - 0.5) * S * 0.5 : null;
    const b = new Build(game, B.x, B.deck, B.z, yaw);
    AGE = null;
    if (b.age) b.age.ground = groundAt(B.x, B.z) - B.deck + 0.4;
    const gy = (lx, lz) => { const [wx, wz] = b.w(lx, lz); return groundAt(wx, wz) - B.deck; };
    // a beam between two local points (a box w×h in section)
    const beam = (x0, y0, z0, x1, y1, z1, w, h, col) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz);
      const g = new THREE.BoxGeometry(w, h, L);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(dx / L, dy / L, dz / L)));
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      b.geom(g, col, null, 0.12);
    };
    const log = (x0, y0, z0, x1, y1, z1, r, col = WOOD_D) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz);
      const g = new THREE.CylinderGeometry(r * 0.92, r, L, 7); g.translate(0, L / 2, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / L, dy / L, dz / L)));
      g.translate(x0, y0, z0); b.geom(g, col, null, 0.15);
    };
    // abutments: from below the drawn ground at the bank up under the bearing, either side
    const crib = kind === 'stringer' || kind === 'kingpost' ? rnd() < 0.6 : kind === 'girder' ? false : rnd() < 0.15;
    const seat = kind === 'covered' ? -0.45 : -0.42;
    for (const sd of [-1, 1]) {
      const zf = sd * (H2 + 0.55), bot = Math.min(gy(-2.2, sd * (H2 - 0.2)), gy(2.2, sd * (H2 - 0.2)), gy(0, sd * (H2 - 0.2))) - 0.5;
      if (crib) {
        // a log crib: courses laid alternately along and across, rock showing between them
        for (let y = bot, k = 0; y < seat - 0.1; y += 0.3, k++) {
          if (k % 2) for (const x of [-2.4, 2.4]) log(x, y + 0.15, zf - 0.7, x, y + 0.15, zf + 0.7, 0.16);
          else for (const z of [zf - 0.6, zf + 0.6]) log(-2.7, y + 0.15, z, 2.7, y + 0.15, z, 0.16, k % 4 ? WOOD_D : WOOD);
        }
        b.box(4.6, seat - bot, 1.1, 0, (bot + seat) / 2 - 0.05, zf, [0.42, 0.4, 0.37], 0, 0, 0, 0.25); // (the rock fill)
      } else {
        // dry-laid stone in courses, each course a little in from the one below
        for (let y = bot, k = 0; y < seat - 0.05; y += 0.42, k++) {
          const hh = Math.min(0.42, seat - y), wv = 5.4 - Math.min(0.5, (y - bot) * 0.05);
          for (let x = -wv / 2, j = 0; x < wv / 2 - 0.05; j++) { const bw = Math.min(wv / 2 - x, 0.7 + rnd() * 0.8); b.box(bw - 0.03, hh - 0.03, 1.3, x + bw / 2, y + hh / 2, zf, STONE.map((v) => v * (0.85 + rnd() * 0.25)), 0, 0, 0, 0.1); x += bw; }
        }
      }
      // the wing walls hold the road's fill back from the creek
      if (!crib) for (const x of [-2.9, 2.9]) { const g0 = gy(x, sd * (H2 + 1.6)) - 0.4; b.box(0.6, seat - g0 + 0.2, 2.4, x, (seat + g0) / 2 + 0.1, sd * (H2 + 1.6), STONE, 0, 0, 0, 0.18); }
    }
    // a pier in the stream under a long span
    const piers = S > 25 ? [0] : [];
    for (const z of piers) {
      const bot = Math.min(gy(-2, z), gy(2, z), gy(0, z)) - 0.6;
      // (long in the direction the water runs, under the road: with a cutwater at either end)
      b.box(5.2, seat - bot, 1.5, 0, (bot + seat) / 2, z, STONE, 0, 0, 0, 0.15);
      for (const sd of [-1, 1]) b.box(1.06, seat - bot, 1.06, sd * 2.6, (bot + seat) / 2, z, STONE, 0, 0.785, 0, 0.15);
      b.collideBox(0, z, 3.0, 0.75, 0, bot, seat);
    }
    const deckL = S + 2.2;
    // the deck: planks across, on stringers (logs, or sawn timber on floor beams)
    const plankW = kind === 'stringer' || kind === 'girder' ? 3.6 : 4.0;
    for (let z = -deckL / 2; z < deckL / 2; z += 0.31) if (rnd() > 0.02 && !(hole !== null && Math.abs(z + 0.15 - hole) < 0.75)) b.box(plankW + (rnd() - 0.5) * 0.2, 0.08, 0.28, (rnd() - 0.5) * 0.08, -0.05, z + 0.15, rnd() < 0.3 ? WOOD_L : WOOD, 0, (rnd() - 0.5) * 0.03, 0, 0.2);
    // the runners: two lines of planks laid lengthwise where the wheels go, saving the cross planks
    if (kind !== 'covered' || rnd() < 0.7) for (const x of [-0.78, 0.78]) for (let z = -deckL / 2 + 0.2; z < deckL / 2 - 0.3;) { const l = Math.min(deckL / 2 - 0.2 - z, 2.4 + rnd() * 1.4); b.box(0.42 + rnd() * 0.12, 0.06, l - 0.04, x + (rnd() - 0.5) * 0.06, 0.02, z + l / 2, rnd() < 0.5 ? WOOD : WOOD_L, 0, (rnd() - 0.5) * 0.015, 0, 0.2); z += l; }
    // where the road comes onto it: a guard post either side at each end
    if (kind !== 'covered') for (const sd of [-1, 1]) for (const x of [-2.5, 2.5]) { const z = sd * (deckL / 2 + 0.4), g0 = gy(x, z); b.box(0.24, 1.25 - g0, 0.24, x, (1.0 + g0) / 2 - 0.1, z, WOOD_D, 0, (rnd() - 0.5) * 0.2, 0, 0.15); }
    // the banks round the abutments' feet armoured with rock the creek can't carry off
    for (const sd of [-1, 1]) for (let k = 0; k < 9; k++) {
      const x = (rnd() - 0.5) * 6.4, z = sd * (H2 - 0.1 - rnd() * 1.3), g0 = gy(x, z), r0 = 0.28 + rnd() * 0.32;
      const gg = new THREE.DodecahedronGeometry(r0, 0); jitter(gg, r0 * 0.3, k + 11);
      b.geom(gg, STONE.map((v) => v * (0.75 + rnd() * 0.3)), M(x, g0 + r0 * 0.25, z, rnd() * 3, rnd() * 3, 0, 1.2, 0.7, 1), 0.15);
    }
    if (kind === 'stringer' && rnd() < 0.55) {
      // a log rail on posts, one side or both
      for (const x of rnd() < 0.5 ? [-1.95, 1.95] : [rnd() < 0.5 ? -1.95 : 1.95]) {
        const np = Math.max(2, Math.round(S / 2.6));
        for (let k = 0; k <= np; k++) { const z = -H2 + S * k / np; b.box(0.16, 1.05, 0.16, x, 0.48, z, WOOD_D, (rnd() - 0.5) * 0.06, 0, (rnd() - 0.5) * 0.06, 0.15); }
        log(x, 0.95, -H2, x, 0.95 + (rnd() - 0.5) * 0.08, H2, 0.08, WOOD);
      }
    }
    if (kind === 'girder') {
      const col = STEEL[Math.floor(rnd() * 3)];
      for (const x of [-1.4, 0, 1.4]) { b.box(0.03 * 3, 0.42, deckL, x, -0.33, 0, col); b.box(0.24, 0.05, deckL, x, -0.12, 0, col); b.box(0.24, 0.05, deckL, x, -0.54, 0, col); } // (I-beams: web and flanges)
      for (const x of [-1.95, 1.95]) {
        for (let z = -deckL / 2 + 0.3; z <= deckL / 2 - 0.2; z += Math.max(1.6, (deckL - 0.6) / Math.round((deckL - 0.6) / 2))) b.cyl(0.035, 0.035, 1.05, x, 0.5, z, col);
        for (const y of [0.55, 1.0]) b.box(0.07, 0.07, deckL - 0.5, x, y, 0, col);
      }
    } else if (kind === 'stringer') {
      const n = S > 6 ? 4 : 3;
      for (let k = 0; k < n; k++) { const x = -1.35 + 2.7 * k / (n - 1), r = 0.22 + rnd() * 0.06; log(x, -0.09 - r, -deckL / 2, x + (rnd() - 0.5) * 0.1, -0.09 - r, deckL / 2, r); }
      for (const x of [-1.72, 1.72]) log(x, 0.1, -deckL / 2 + 0.3, x, 0.1, deckL / 2 - 0.3, 0.13, WOOD); // the wheel guards
    } else {
      for (const x of [-1.5, -0.5, 0.5, 1.5]) b.box(0.18, 0.3, deckL, x, -0.24, 0, WOOD_D);
      for (let z = -H2; z <= H2 + 0.01; z += S / Math.max(2, Math.round(S / 2.4))) b.box(5.0, 0.26, 0.24, 0, -0.52, z, WOOD_D);
    }
    const sideX = kind === 'covered' ? 2.3 : kind === 'pony' ? 2.35 : 2.15;
    if (kind === 'kingpost' || kind === 'queenpost') {
      const h = kind === 'kingpost' ? Math.max(1.7, S * 0.19) : 2.1, a = kind === 'kingpost' ? 0 : S / 5;
      for (const x of [-sideX, sideX]) {
        beam(x, -0.25, -H2 - 0.5, x, -0.25, H2 + 0.5, 0.28, 0.34, WOOD_D);            // the bottom chord
        if (a === 0) beam(x, h, 0, x, -0.1, 0, 0.26, 0.26, WOOD);                     // the king post
        else { for (const z of [-a, a]) beam(x, h, z, x, -0.1, z, 0.24, 0.24, WOOD); beam(x, h, -a - 0.12, x, h, a + 0.12, 0.26, 0.28, WOOD_D); }
        beam(x, -0.1, -H2, x, h, -a - 0.05, 0.26, 0.28, WOOD_D); beam(x, -0.1, H2, x, h, a + 0.05, 0.26, 0.28, WOOD_D); // the braces
        if (a) { beam(x, h - 0.1, -a, x, 0, 0, 0.12, 0.14, WOOD); beam(x, h - 0.1, a, x, 0, 0, 0.12, 0.14, WOOD); } // (counter-braces)
      }
    }
    if (kind === 'pony') {
      const col = STEEL[Math.floor(rnd() * 3)], spans = S > 30 ? [[-H2, 0], [0, H2]] : [[-H2, H2]];
      for (const [z0, z1] of spans) {
        const L = z1 - z0, np = Math.max(4, Math.round(L / 3.2)), p = L / np, th = 1.7;
        for (const x of [-sideX, sideX]) {
          beam(x, -0.15, z0, x, -0.15, z1, 0.22, 0.32, col);                            // bottom chord
          beam(x, th, z0 + p, x, th, z1 - p, 0.26, 0.22, col);                           // top chord
          beam(x, -0.15, z0, x, th, z0 + p, 0.24, 0.24, col); beam(x, -0.15, z1, x, th, z1 - p, 0.24, 0.24, col); // the inclined end posts
          for (let k = 1; k < np; k++) {
            const z = z0 + k * p; beam(x, -0.15, z, x, th, z, 0.14, 0.16, col);         // verticals
            // Pratt: the diagonals slope down toward the middle of the span
            if (k < np / 2) beam(x, th, z, x, -0.15, z + p, 0.06, 0.12, col); else if (k > np / 2) beam(x, th, z, x, -0.15, z - p, 0.06, 0.12, col);
            if (np % 2 === 0 && k === np / 2) { beam(x, th, z, x, -0.15, z - p, 0.05, 0.1, col); beam(x, th, z, x, -0.15, z + p, 0.05, 0.1, col); }
          }
          beam(x, 0.95, z0 + p * 0.6, x, 0.95, z1 - p * 0.6, 0.05, 0.05, col);          // the rail
        }
        // a builder's plate on an end post
        b.box(0.04, 0.3, 0.45, -sideX - 0.15, 1.0, z0 + p * 0.45, [0.6, 0.55, 0.42]);
      }
    }
    if (kind === 'covered') {
      const C = PAINT[rnd() < 0.5 ? 0 : rnd() < 0.75 ? 1 : 2], roofC = rnd() < 0.5 ? [0.36, 0.36, 0.37] : ROOF, L = S + 0.8;
      for (const x of [-sideX, sideX]) {
        b.box(0.08, 2.35, L, x, 1.17, 0, C, 0, 0, 0, 0.2);                             // the siding, up to the daylight slot
        b.box(0.08, 0.7, L, x, 3.1, 0, C, 0, 0, 0, 0.2);                               // and above it
        for (let z = -H2; z <= H2 + 0.01; z += S / Math.max(3, Math.round(S / 2.2))) b.box(0.22, 3.45, 0.22, x * 0.93, 1.72, z, WOOD_D); // the truss posts within
        // a window or two, to light the floor for teams coming in out of the sun (the dark of the inside)
        if (S > 10) for (const z of rnd() < 0.5 ? [0] : [-S / 4, S / 4]) b.box(0.1, 0.7, 1.0, x * 1.005, 1.6, z, [0.08, 0.07, 0.06], 0, 0, 0, 0.05);
        // the Burr arch: a pair of curved timbers springing from the abutments
        const na = 10; for (let k = 0; k < na; k++) { const t0 = k / na, t1 = (k + 1) / na, y = (t) => -0.6 + 3.4 * Math.sin(Math.PI * t); beam(x * 0.88, y(t0), -H2 + S * t0, x * 0.88, y(t1), -H2 + S * t1, 0.2, 0.36, WOOD_D); }
      }
      const ang = Math.atan2(1.4, 2.75), pw = Math.hypot(2.75, 1.4) + 0.35;
      for (const sd of [-1, 1]) b.box(pw, 0.08, L + 1.2, sd * 1.4, 4.12, 0, roofC, 0, 0, -sd * ang, 0.15);
      for (const sd of [-1, 1]) {
        // the gable over each portal
        for (let k = 0; k < 4; k++) { const y0 = 3.45 + k * 0.35, half = 2.75 * (1 - (k + 0.5) / 4); b.box(half * 2, 0.36, 0.08, 0, y0 + 0.18, sd * (L / 2), C, 0, 0, 0, 0.18); }
        b.box(5.0, 0.26, 0.12, 0, 3.47, sd * (L / 2 + 0.03), WOOD_D);                  // the portal beam
        b.box(2.2, 0.42, 0.06, 0, 4.0, sd * (L / 2 + 0.1), [0.74, 0.7, 0.62]);            // the sign over it (five dollars fine for driving faster than a walk)
      }
      for (const x of [-sideX, sideX]) b.collideBox(x, 0, 0.12, L / 2, 0, B.deck - 0.4, B.deck + 3.5);
    } else if (kind !== 'stringer') {
      for (const x of [kind === 'girder' ? -1.95 : -sideX, kind === 'girder' ? 1.95 : sideX]) b.collideBox(x, 0, 0.14, H2, 0, B.deck - 0.4, B.deck + 1.6);
    }
    // walked on: the deck, a metre or so at a time (a floor you can also pass under, in the creek)
    for (let z = -deckL / 2 + 0.5; z < deckL / 2; z += 1.0) { if (hole !== null && Math.abs(z - hole) < 0.6) continue; const [wx, wz] = b.w(0, z), f = boxCollider(wx, wz, plankW / 2, 0.55, -yaw); f.y = B.deck - sagAt(z); f.cross = true; game.floors.push(f); }
    b.finish();
  }
}

// ------------------------------------------------------------- the railroad
// Ties and rails along the whole line, merged a couple of hundred metres at a time; where the ground
// falls away under the bed (a creek, a hollow, the river) the line goes over on a timber trestle you can
// walk, its bents standing on the drawn ground.
// Where the line goes over water on something better than a trestle: the big river on steel through
// trusses carried on stone piers (the trestle only for the approaches over the bottomland), and a short
// crossing of a creek, now and then, on a pair of plate girders between stone abutments. Each is found
// as a stretch of the line, in metres along it.
function railSpans(R, rnd) {
  const out = []; if (!R || R.length < 2) return out;
  const pts = []; let s = 0;
  for (let i = 0; i < R.length - 1; i++) {
    const a = R[i], b = R[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.01) continue;
    for (let t = 0; t < L; t += 1) { const x = a.x + (b.x - a.x) * t / L, z = a.z + (b.z - a.z) * t / L, h = a.h + (b.h - a.h) * t / L; pts.push({ s: s + t, x, z, h, over: h - groundAt(x, z), tun: a.tun || b.tun }); }
    s += L;
  }
  const P = (s2) => pts[Math.max(0, Math.min(pts.length - 1, Math.round(s2)))];
  // the runs off the ground, and the water under each
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].over <= 0.3 || pts[i].tun) continue;
    let j = i; while (j + 1 < pts.length && pts[j + 1].over > 0.3 && !pts[j + 1].tun) j++;
    const run = pts.slice(i, j + 1); i = j;
    let w0 = -1, w1 = -1, wmax = 0;
    run.forEach((p, k) => { const w = waterAt(p.x, p.z); if (w && !w.flood && w.level > groundAt(p.x, p.z) + 0.05) { if (w0 < 0) w0 = k; w1 = k; wmax = Math.max(wmax, w.w || 0); } });
    if (w0 < 0) continue;
    const L = run.length, maxH = Math.max(...run.map((p) => p.over));
    const straight = (a, b) => { const A = P(a), B = P(b); let dev = 0; for (let q = a; q <= b; q += 2) { const C = P(q), t = (q - a) / Math.max(1, b - a); dev = Math.max(dev, Math.hypot(C.x - (A.x + (B.x - A.x) * t), C.z - (A.z + (B.z - A.z) * t))); } return dev < 1.2; };
    if (wmax > 7) {
      // the river: trusses from bank to bank over the water, on piers, in spans of up to 60 m
      const a = run[0].s + Math.max(0, w0 - 6), b = run[0].s + Math.min(L - 1, w1 + 6), n = Math.max(1, Math.ceil((b - a) / 60));
      if (!straight(a, b)) continue;
      for (let k = 0; k < n; k++) out.push({ kind: 'truss', s0: a + (b - a) * k / n, s1: a + (b - a) * (k + 1) / n, A: P(a + (b - a) * k / n), B: P(a + (b - a) * (k + 1) / n), piers: [k > 0 || true, true] });
    } else if (L <= 34 && maxH < 10 && rnd() < 0.6) {
      const a = run[0].s - 0.5, b = run[run.length - 1].s + 0.5;
      if (!straight(a, b)) continue;
      out.push({ kind: 'girder', s0: a, s1: b, A: P(a), B: P(b), mid: L > 20 });
    }
  }
  return out;
}
function buildRailSpan(game, Q) {
  const A = Q.A, Bp = Q.B, L = Math.hypot(Bp.x - A.x, Bp.z - A.z); if (L < 3) return;
  const yaw = Math.atan2(Bp.x - A.x, Bp.z - A.z), mx = (A.x + Bp.x) / 2, mz = (A.z + Bp.z) / 2, my = (A.h + Bp.h) / 2, pitch = -Math.atan2(Bp.h - A.h, L);
  AGE = { decay: 0.3 + mulberry32(Math.floor(mx * 3 + mz) >>> 0)() * 0.3, seed: Math.floor(mx * 7 + mz * 3) >>> 0, sag: false, lean: false };
  const b = new Build(game, mx, my, mz, yaw); AGE = null; if (b.age) b.age.ground = groundAt(mx, mz) - my + 0.3;
  const gy = (lx, lz) => { const [wx, wz] = b.w(lx, lz); return groundAt(wx, wz) - my; };
  const yAt = (lz) => -Math.tan(pitch) * lz; // (the bed's grade across the span)
  const beam = (x0, y0, z0, x1, y1, z1, w, h, col) => {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, l = Math.hypot(dx, dy, dz); if (l < 0.01) return;
    const g = new THREE.BoxGeometry(w, h, l); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(dx / l, dy / l, dz / l)));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); b.geom(g, col, null, 0.1);
  };
  const ASHLAR = [0.52, 0.49, 0.44], STEELC = mulberry32(Math.floor(mx) >>> 0)() < 0.5 ? [0.2, 0.2, 0.21] : [0.3, 0.24, 0.2];
  // a pier or abutment of cut stone: from below the ground (or the river bed) up to the bearings
  const pier = (lz, top, wide, long) => {
    const bot = Math.min(gy(-wide / 2, lz), gy(wide / 2, lz), gy(0, lz)) - 0.8, h = top - bot;
    for (let y = bot, k = 0; y < top - 0.05; y += 0.6, k++) { const hh = Math.min(0.6, top - y), inset = Math.min(0.5, (top - y) * 0.02); b.box(wide - inset, hh - 0.02, long - inset, 0, y + hh / 2, lz, ASHLAR.map((v) => v * (0.9 + ((k * 7) % 5) * 0.04)), 0, 0, 0, 0.08); }
    for (const sd of [-1, 1]) b.box(long * 0.72, h, long * 0.72, sd * wide / 2, bot + h / 2, lz, ASHLAR, 0, 0.785, 0, 0.1); // (the cutwaters, up- and downstream)
    b.box(wide + 0.3, 0.35, long + 0.3, 0, top + 0.17, lz, [0.6, 0.57, 0.5], 0, 0, 0, 0.06); // the coping
    b.collideBox(0, lz, wide / 2 + 0.4, long / 2, 0, my + bot, my + top);
  };
  if (Q.kind === 'girder') {
    const D = Math.max(1.0, Math.min(2.2, L / 12)), top = -0.02;
    for (const sd of [-1, 1]) {
      const x = sd * 0.95;
      beam(x, yAt(-L / 2) + top - D / 2, -L / 2, x, yAt(L / 2) + top - D / 2, L / 2, 0.05, D, STEELC);        // the web
      for (const yy of [top - 0.03, top - D + 0.03]) beam(x, yAt(-L / 2) + yy, -L / 2, x, yAt(L / 2) + yy, L / 2, 0.42, 0.06, STEELC); // the flanges
      for (let z = -L / 2 + 0.6; z < L / 2; z += 1.6) beam(x + sd * 0.1, yAt(z) + top - 0.05, z, x + sd * 0.1, yAt(z) + top - D + 0.05, z, 0.16, 0.05, STEELC); // stiffeners
    }
    for (let z = -L / 2 + 1; z < L / 2; z += 3.2) beam(-0.95, yAt(z) + top - D + 0.2, z - 1.5, 0.95, yAt(z) + top - 0.2, z + 1.5, 0.08, 0.08, STEELC); // the bracing between them
    for (const sd of [-1, 1]) pier(sd * (L / 2 + 0.6), yAt(sd * L / 2) + top - D, 3.6, 1.6);
    if (Q.mid) pier(0, yAt(0) + top - D, 3.2, 1.4);
  } else {
    // a Pratt through truss: two trusses outside the track, the floor hung between them, braced across the top
    const Ht = Math.min(8, Math.max(5.5, L / 7)), X = 2.9, np = Math.max(4, Math.round(L / 6.5)), pl = L / np, bot = -0.55;
    const node = (k, top) => [-L / 2 + k * pl, (top ? Ht : 0) + bot];
    for (const sd of [-1, 1]) {
      const x = sd * X, Y = (k, top) => yAt(-L / 2 + k * pl) + (top ? Ht : 0) + bot;
      beam(x, Y(0, 0), -L / 2, x, Y(np, 0), L / 2, 0.4, 0.5, STEELC);                                     // the bottom chord
      beam(x, Y(1, 1), -L / 2 + pl, x, Y(np - 1, 1), L / 2 - pl, 0.5, 0.45, STEELC);                     // the top chord
      beam(x, Y(0, 0), -L / 2, x, Y(1, 1), -L / 2 + pl, 0.48, 0.48, STEELC); beam(x, Y(np, 0), L / 2, x, Y(np - 1, 1), L / 2 - pl, 0.48, 0.48, STEELC); // the inclined end posts
      for (let k = 1; k < np; k++) {
        const z = -L / 2 + k * pl;
        beam(x, Y(k, 0), z, x, Y(k, 1), z, 0.3, 0.26, STEELC);                                            // verticals
        if (k < np / 2) beam(x, Y(k, 1), z, x, Y(k + 1, 0), z + pl, 0.12, 0.3, STEELC);
        else if (k > np / 2) beam(x, Y(k, 1), z, x, Y(k - 1, 0), z - pl, 0.12, 0.3, STEELC);
        else { beam(x, Y(k, 1), z, x, Y(k + 1, 0), z + pl, 0.08, 0.22, STEELC); beam(x, Y(k, 1), z, x, Y(k - 1, 0), z - pl, 0.08, 0.22, STEELC); }
      }
      b.collideBox(x, 0, 0.3, L / 2, 0, my - 1, my + Ht);
    }
    for (let k = 0; k <= np; k++) { const z = -L / 2 + k * pl; beam(-X, yAt(z) + bot - 0.1, z, X, yAt(z) + bot - 0.1, z, 0.3, 0.55, STEELC); } // floor beams
    for (const sd of [-1, 1]) beam(sd * 0.9, yAt(-L / 2) - 0.27, -L / 2, sd * 0.9, yAt(L / 2) - 0.27, L / 2, 0.3, 0.5, STEELC);     // the stringers under the rails
    for (let k = 1; k < np; k++) {
      const z = -L / 2 + k * pl, y = yAt(z) + bot + Ht;
      beam(-X, y, z, X, y, z, 0.25, 0.3, STEELC);                                                                                       // top struts
      if (k < np - 1) { beam(-X, y, z, X, yAt(z + pl) + bot + Ht, z + pl, 0.08, 0.08, STEELC); beam(X, y, z, -X, yAt(z + pl) + bot + Ht, z + pl, 0.08, 0.08, STEELC); } // and X-bracing
    }
    // the portals, braced across at each end, with the builder's plate
    for (const sd of [-1, 1]) { const z = sd * (L / 2 - pl * 0.85), y = yAt(z) + bot + Ht - 1.3; beam(-X, y, z, X, y, z, 0.2, 0.9, STEELC); b.box(1.1, 0.5, 0.05, 0, y, z - sd * 0.12, [0.62, 0.56, 0.42]); }
    for (const sd of [-1, 1]) pier(sd * (L / 2 + 0.2), yAt(sd * L / 2) + bot - 0.4, 7.2, 2.6);
  }
  b.finish();
}

function buildRailroad(game) {
  const R = W.rail; if (!R || R.length < 2) return;
  const rnd = mulberry32((W.seed ?? 1) * 31 + 7);
  const TIE_NEW = [0.24, 0.18, 0.13], TIE_OLD = [0.42, 0.38, 0.33], TIMBER = [0.36, 0.28, 0.2], TIMBER_D = [0.27, 0.21, 0.15];
  let tile = null, tileStart = -1e9, along = 0, nextTie = 0, nextBent = 0;
  const specials = railSpans(R, rnd); W.railSpans = specials;
  const special = (s2) => specials.find((Q) => s2 > Q.s0 - 0.2 && s2 < Q.s1 + 0.2);
  const flush = () => { if (tile) { tile.finish(); tile = null; } };
  const at = (i, f) => { const a = R[i], b = R[i + 1]; return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, h: a.h + (b.h - a.h) * f }; };
  // telegraph poles: every ~42 m on the uphill side, wires sagging between them
  const poles = [];
  for (let i = 0; i < R.length - 1; i++) {
    const a = R[i], b = R[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.01) continue;
    const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L, yaw = Math.atan2(tx, tz); // local z along the track
    if (!tile || along - tileStart > 200) { flush(); AGE = { decay: 0.22 + rnd() * 0.15, seed: Math.floor(rnd() * 1e9), sag: false, lean: false }; tile = new Build(game, a.x, a.h, a.z, 0); AGE = null; tileStart = along; }
    const ox = tile.x, oy = tile.y, oz = tile.z, B = (w, h, d, x, y, z, col, rx = 0, rz = 0, ry = yaw, v = 0.15) => tile.box(w, h, d, x - ox, y - oy, z - oz, col, rx, ry, rz, v);
    while (nextTie < along + L) {
      const s0 = nextTie - along, p = at(i, s0 / L), gy = groundAt(p.x, p.z), over = p.h - gy;
      nextTie += 0.55 + rnd() * 0.14;
      // ties: hewn, a little crooked, some new and creosote-dark, most weathered grey, the odd one rotted out
      const r1 = rnd();
      if (r1 > 0.025) B(2.35 + rnd() * 0.35, 0.14, 0.2 + rnd() * 0.07, p.x + (rnd() - 0.5) * 0.12 * tz, p.h + 0.06 - (over < 0.5 ? rnd() * 0.05 : 0), p.z - (rnd() - 0.5) * 0.12 * tx, r1 < 0.2 ? TIE_NEW : r1 < 0.85 ? TIE_OLD : [0.36, 0.31, 0.25], 0, (rnd() - 0.5) * 0.04, yaw + (rnd() - 0.5) * 0.07, 0.3);
      // over a small dip the ties ride on built-up ballast (crushed stone and cinders), not on air
      if (over > 0.1 && over <= 0.3) B(3.0, over + 0.06, 0.72, p.x, p.h - over / 2 - 0.02, p.z, [0.4, 0.38, 0.35], 0, 0, yaw, 0.25);
      const sp = over > 0.3 ? special(along + s0) : null;
      if (sp) { const f = boxCollider(p.x, p.z, 1.3, 0.4, -yaw); f.y = p.h + 0.14; f.cross = true; game.floors.push(f); nextBent = Math.max(nextBent, sp.s1 + 2.3); }
      else if (over > 0.3) {
        // the trestle deck (a low one over a creek is a timber culvert bridge): stringers under the ties, guard timbers along their ends; a walkable floor
        for (const sd of [-0.75, 0.75]) B(0.26, 0.4, 0.7, p.x + tz * sd, p.h - 0.2, p.z - tx * sd, TIMBER_D);
        for (const sd of [-1.25, 1.25]) B(0.16, 0.16, 0.7, p.x + tz * sd, p.h + 0.2, p.z - tx * sd, TIMBER);
        const f = boxCollider(p.x, p.z, 1.3, 0.4, -yaw); f.y = p.h + 0.14; f.cross = true; game.floors.push(f);
        if (along + s0 >= nextBent) {
          // a bent: two plumb posts and two battered outer legs on the drawn ground, a cap, X-bracing
          nextBent = along + s0 + 4.6;
          const capY = p.h - 0.45;
          B(3.4, 0.28, 0.32, p.x, capY, p.z, TIMBER);
          const legs = [[-0.7, 0], [0.7, 0], [-1.35, -0.16], [1.35, 0.16]];
          let low = capY;
          for (const [o, batter] of legs) {
            const g = groundAt(p.x + tz * o, p.z - tx * o) - 0.35, hh = capY - g; low = Math.min(low, g);
            if (hh < 0.2) continue;
            const ob = o + batter * hh * 0.5;
            B(0.28, Math.hypot(hh, batter * hh), 0.28, p.x + tz * ob, g + hh / 2, p.z - tx * ob, TIMBER_D, 0, Math.atan(batter)); // (leans in toward the cap)
          }
          // X braces in the bent's plane, a storey at a time
          for (let y = capY - 0.4; y > low + 0.8; y -= 3.2) {
            const hb = Math.min(3.0, y - low - 0.3), w = 2.6 + (capY - y) * 0.16;
            const tilt = Math.atan2(w, hb); // from upright, corner to corner of the storey
            B(0.1, Math.hypot(hb, w), 0.12, p.x, y - hb / 2, p.z, TIMBER, 0, tilt);
            B(0.1, Math.hypot(hb, w), 0.12, p.x, y - hb / 2, p.z, TIMBER, 0, -tilt);
            B(w + 0.6, 0.14, 0.12, p.x, y - hb, p.z, TIMBER); // sash
          }
        }
      }
    }
    // two rails, a segment at a time
    for (const sd of [-1, 1]) {
      const mx = (a.x + b.x) / 2 + tz * 0.72 * sd, mz = (a.z + b.z) / 2 - tx * 0.72 * sd, my = (a.h + b.h) / 2 + 0.2;
      B(0.08, 0.13, L + 0.02, mx, my, mz, [0.24, 0.22, 0.21], 0, 0, yaw, 0.05);
    }
    // a telegraph pole now and then, set back on the uphill side (none over a tunnel: the line of poles
    // stops at each portal; the wire went over the hill some other way)
    if (Math.floor((along + L) / 42) > Math.floor(along / 42) && !a.tun && !b.tun && !(R[i - 1]?.tun || R[i + 2]?.tun)) {
      const p = at(i, 0.5), sd = groundAt(p.x + tz * 6, p.z - tx * 6) > groundAt(p.x - tz * 6, p.z + tx * 6) ? 1 : -1;
      const px = p.x + tz * 5.2 * sd, pz = p.z - tx * 5.2 * sd, g = groundAt(px, pz), lean = (rnd() - 0.5) * 0.06;
      B(0.24, 8.4, 0.24, px, g + 4.0, pz, [0.3, 0.25, 0.2], lean, 0, yaw, 0.2);
      B(1.9, 0.12, 0.12, px, g + 7.6, pz, [0.3, 0.25, 0.2], 0, lean * 0.5, yaw + Math.PI / 2 * 0, 0.2);
      for (const k of [-0.8, -0.3, 0.3, 0.8]) B(0.07, 0.14, 0.07, px + tz * k, g + 7.74, pz - tx * k, [0.32, 0.45, 0.42], 0, 0, yaw, 0.1);
      poles.push({ x: px, z: pz, y: g + 7.8, tx, tz });
      game.colliders.insert({ x: px, z: pz, r: 0.18, kind: 0 });
    }
    along += L;
  }
  flush();
  for (const Q of specials) buildRailSpan(game, Q);
  // the wires: two strands from pole to pole, sagging a little in each span
  if (poles.length > 1) {
    const pts = [];
    for (let i = 0; i < poles.length - 1; i++) {
      const a = poles[i], b = poles[i + 1]; if (Math.hypot(b.x - a.x, b.z - a.z) > 80) continue;
      for (const k of [-0.55, 0.55]) {
        const ax = a.x + a.tz * k, az = a.z - a.tx * k, bx = b.x + b.tz * k, bz = b.z - b.tx * k;
        for (let s2 = 0; s2 < 8; s2++) {
          const f0 = s2 / 8, f1 = (s2 + 1) / 8, sag = (f) => -0.55 * 4 * f * (1 - f);
          pts.push(ax + (bx - ax) * f0, a.y + (b.y - a.y) * f0 + sag(f0), az + (bz - az) * f0, ax + (bx - ax) * f1, a.y + (b.y - a.y) * f1 + sag(f1), az + (bz - az) * f1);
        }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const wires = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1a1410 }));
    wires.frustumCulled = false; game.scene.add(wires);
  }
}

// Tunnels (terrainGen: where the route paid for the length of one rather than go round, or cut a
// hundred feet down). The hill stands over them untouched; at each portal its face is the plane where
// the approach cutting stops, the mouth a hole in the ground mesh (worldgen caveHole), framed by a
// masonry portal. Inside: a lined, arched bore on the track's own grade, walked like a cave passage.
function buildTunnels(game) {
  const R = W.rail; if (!R || !W.tunnels?.length) return;
  const LINING = [0.2, 0.18, 0.16], SOOT = [0.11, 0.1, 0.09], BALLAST = [0.36, 0.34, 0.31], ASHLAR = [0.5, 0.47, 0.42], DRESS = [0.62, 0.58, 0.52];
  const t0 = R[W.tunnels[0].i0]; AGE = { decay: 0.4, seed: W.seed * 3 + 1, sag: false, lean: false }; const b = new Build(game, t0.x, t0.h, t0.z, 0); AGE = null; if (b.age) b.age.ground = -1e9;
  const B = (w, h, d, x, y, z, col, rx, rz, ry, v = 0.12) => b.box(w, h, d, x - b.x, y - b.y, z - b.z, col, rx, ry, rz, v);
  for (const T of W.tunnels) {
    for (let i = Math.max(0, T.i0 - 1); i < Math.min(R.length - 1, T.i1 + 1); i++) {
      let a = R[i], c = R[i + 1];
      const L0 = Math.hypot(c.x - a.x, c.z - a.z); if (L0 < 0.05) continue;
      // (outside the portals only the first metre or so: the bore starts just in front of the face)
      if (!a.tun) { const f = Math.max(0, 1 - 1.4 / L0); a = { x: a.x + (c.x - a.x) * f, z: a.z + (c.z - a.z) * f, h: a.h + (c.h - a.h) * f }; }
      if (!c.tun) { const f = Math.min(1, 1.4 / L0); c = { x: a.x + (c.x - a.x) * f, z: a.z + (c.z - a.z) * f, h: a.h + (c.h - a.h) * f }; }
      const L = Math.hypot(c.x - a.x, c.z - a.z), tx = (c.x - a.x) / L, tz = (c.z - a.z) / L, yaw = Math.atan2(tx, tz), mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2, y = (a.h + c.h) / 2, pitch = -Math.atan2(c.h - a.h, L);
      const ax = (o) => [mx + tz * o, mz - tx * o]; // across the track
      for (const sd of [-1, 1]) {
        const [wx, wz] = ax(2.75 * sd);
        B(0.7, 5.2, L + 0.2, wx, y + 2.3, wz, LINING, pitch, 0, yaw);                         // the side walls
        const [hx, hz] = ax(1.75 * sd);
        B(1.9, 0.7, L + 0.2, hx, y + 5.15, hz, SOOT, pitch, -0.55 * sd, yaw);                    // the haunches of the arch
        game.colliders.insert(boxCollider(wx, wz, 0.35, L / 2 + 0.1, -yaw, y - 1, y + 6.2));    // (solid at track level only: over the hill they're far below you)
      }
      B(2.4, 0.6, L + 0.2, mx, y + 5.75, mz, SOOT, pitch, 0, yaw);                               // the crown, blackened by a century of smoke
      B(5.0, 0.4, L + 0.2, mx, y - 0.17, mz, BALLAST, pitch, 0, yaw);                            // the ballast floor
      // walked like a cave passage: the floor is the bed, whatever the hill above
      game.caves.push({ x: a.x, z: a.z, ux: tx, uz: tz, vx: tz, vz: -tx, len: L, u0: 0, bend: () => 0, floorAt: (u) => a.h + (c.h - a.h) * Math.min(1, Math.max(0, u / L)) + 0.12, widthAt: () => 2.35, spring: false, tunnel: true });
    }
  }
  // the portals: a dressed-stone face set into the rock, thick enough to fill the mouth of the hill
  for (const P of tunnelPortals()) {
    const yaw = Math.atan2(P.ux, P.uz), ax = (o, u) => [P.x + P.ux * u - P.uz * o, P.z + P.uz * u + P.ux * o];
    const face = Math.max(7.2, height(P.x + P.ux * 3, P.z + P.uz * 3) - P.h + 0.6), top = P.h + face, U = 0.4, D = 2.8;
    for (const sd of [-1, 1]) {
      const [px, pz] = ax(4.55 * sd, U);
      B(3.9, face + 0.8, D, px, P.h - 0.4 + (face + 0.8) / 2, pz, ASHLAR, 0, 0, yaw);            // the piers
      game.colliders.insert(boxCollider(px, pz, 1.95, D / 2, -yaw, P.h - 1, top + 0.5));
      const [cx2, cz2] = ax(2.15 * sd, U - D / 2 - 0.05);
      B(0.95, 0.95, 0.3, cx2, P.h + 4.75, cz2, DRESS, 0, 0.785, yaw);                             // the springing of the arch
    }
    const [lx, lz] = ax(0, U);
    B(5.3, Math.max(0.5, top - (P.h + 5.0)), D, lx, (P.h + 5.0 + top) / 2, lz, ASHLAR, 0, 0, yaw); // over the arch
    const [rx, rz] = ax(0, U - D / 2 - 0.08);
    B(5.6, 0.55, 0.25, rx, P.h + 5.25, rz, DRESS, 0, 0, yaw);                                      // the arch ring's crown
    B(13.4, 0.45, D + 0.4, lx, top + 0.2, lz, DRESS, 0, 0, yaw);                                  // the coping
    B(1.3, 0.6, 0.12, rx, P.h + 6.3, rz, [0.7, 0.66, 0.58], 0, 0, yaw);                           // the date stone
  }
  b.finish();
}

export function buildLandmarks(game) {
  const rnd = mulberry32(W.seed + 9);
  lootTables(W.seed, W.sites);
  buildCrossings(game);
  buildRoadBridges(game);
  buildRailroad(game);
  buildTunnels(game);
  buildMines(game);
  const arnd = mulberry32(W.seed * 13 + 77);
  // (what each homeplace, shack, camp and still is made of, kept: a slide that comes down on one wrecks what it
  // reaches of it: game/slides.js)
  game.siteParts = new Map();
  for (const s of W.sites) {
    s.yaw = rnd() * Math.PI * 2;
    AGE = ageFor(s.kind, arnd); s.age = +AGE.decay.toFixed(2);
    const before = WRECKABLE.has(s.kind) ? partsNow(game) : null;
    buildSite(game, s);
    if (before) game.siteParts.set(s, partsAdded(game, before));
    AGE = null;
  }
}
const WRECKABLE = new Set(['homestead', 'shack', 'ghosttown', 'camp', 'still']);
const allIn = (hash) => { const out = new Set(); for (const a of hash.map.values()) for (const o of a) out.add(o); return out; };
function partsNow(game) {
  return { scene: new Set(game.scene.children), cols: allIn(game.colliders), ints: allIn(game.interactables), indoors: game.indoors.length, floors: game.floors.length, doors: (game.doors || []).length, shelters: game.shelters.length, rings: game.fireRings.length, lights: game.lightSources.length };
}
function partsAdded(game, b) {
  const cols = [...allIn(game.colliders)].filter((o) => !b.cols.has(o)), ints = [...allIn(game.interactables)].filter((o) => !b.ints.has(o));
  return { meshes: game.scene.children.filter((o) => !b.scene.has(o)), cols, ints, indoors: game.indoors.slice(b.indoors), floors: game.floors.slice(b.floors), doors: (game.doors || []).slice(b.doors), shelters: game.shelters.slice(b.shelters), rings: game.fireRings.slice(b.rings), lights: game.lightSources.slice(b.lights) };
}
// ------------------------------------------------------------- drift mines (worldgen coalMines)
// The mouth of a drift driven into the seam: a set of timbers (two legs and a collar) at the face and
// another a metre in, lagging boards over them for a hood and along the sides to hold the ground back,
// the dark of the entry behind. Worked out and left: a leg kicked out and the collar sagging, roof fall
// heaped in the mouth, the track rusting out over the bench, a car tipped off it, a warning board.
function buildMines(game) {
  for (const M of W.mines || []) {
    const rnd = mulberry32(Math.floor(M.x * 7 + M.z * 13) >>> 0), yaw = Math.atan2(M.ux, M.uz), y = M.y - 0.12;
    AGE = { decay: 0.7 + rnd() * 0.25, seed: Math.floor(rnd() * 1e9), sag: false, lean: false };
    const b = new Build(game, M.x, y, M.z, yaw); AGE = null;
    if (b.age) b.age.ground = 0;
    const W2 = 1.05, Ht = 1.75, DARK = [0.02, 0.018, 0.016], RUST = [0.4, 0.23, 0.14], T = [0.36, 0.3, 0.24];
    b.box(W2 * 2, Ht, 3.4, 0, Ht / 2, -1.55, DARK, 0, 0, 0, 0.02); // the entry, going into the dark
    const broken = rnd() < 0.6;
    for (const [z, lean] of [[0.35, broken ? 0.22 : 0.04], [-0.7, 0]]) {
      b.cyl(0.11, 0.12, Ht + 0.15, -W2 - 0.05, (Ht + 0.15) / 2, z, T, 0, 0, z > 0 ? -lean : 0.02, 7);
      b.cyl(0.11, 0.12, Ht + 0.15, W2 + 0.05, (Ht + 0.15) / 2, z, T, 0, 0, -0.03, 7);
      b.cyl(0.12, 0.12, W2 * 2 + 0.5, 0, Ht + 0.12 - (z > 0 && broken ? 0.12 : 0), z, T, 0, 0, Math.PI / 2 + (z > 0 && broken ? 0.12 : 0), 7);
    }
    // the hood: lagging over the collars, and the sides boarded against the cut
    for (let i = 0; i < 9; i++) if (!(broken && i > 6 && rnd() < 0.6)) b.box(W2 * 2 + 0.6, 0.06, 0.2, 0, Ht + 0.27 + (rnd() - 0.5) * 0.04, 0.55 - i * 0.18, WOOD_D, 0, 0, (rnd() - 0.5) * 0.05);
    for (const sx of [-1, 1]) for (let j = 0; j < 7; j++) if (rnd() > 0.2) b.box(0.05, 0.22, 1.4, sx * (W2 + 0.22), 0.13 + j * 0.25, -0.15, WOOD_D, 0, 0, sx * (rnd() - 0.5) * 0.06);
    // roof fall heaped in the mouth
    for (let i = 0; i < 9; i++) b.box(0.2 + rnd() * 0.35, 0.15 + rnd() * 0.25, 0.2 + rnd() * 0.3, (rnd() - 0.5) * 1.6, 0.1 + rnd() * 0.3, -0.3 + rnd() * 0.6, rnd() < 0.5 ? [0.13, 0.12, 0.11] : STONE, rnd(), rnd() * 3, rnd());
    // the track out over the bench, ties rotted, a rail lifted; a car off the end of it
    const LT = 5 + rnd() * 2;
    for (let k = 0; k < LT / 0.6; k++) if (rnd() > 0.25) b.box(1.1, 0.08, 0.14, (rnd() - 0.5) * 0.1, 0.03, 0.4 + k * 0.6, WOOD_D, 0, (rnd() - 0.5) * 0.2, 0);
    b.box(0.05, 0.08, LT, -0.38, 0.1, 0.4 + LT / 2, RUST);
    b.box(0.05, 0.08, LT * 0.7, 0.38, 0.1 + 0.08, 0.4 + LT * 0.35, RUST, 0.03, 0.04, 0);
    const cz = 0.4 + LT + 0.8;
    b.box(1.0, 0.75, 1.5, 0.6, 0.45, cz, RUST, 0.1, 0.4, 1.2);
    for (const [wx, wz] of [[-0.45, -0.5], [0.45, -0.5], [-0.45, 0.5], [0.45, 0.5]]) b.cyl(0.18, 0.18, 0.06, 0.6 + wx * 0.4 + 0.42, 0.45 + wx * 0.75, cz + wz, RUST, 0, 0.4, Math.PI / 2 + 1.2, 8);
    // DANGER: a board on a stake by the mouth, its paint long gone grey
    b.box(0.08, 1.4, 0.08, W2 + 0.9, 0.7, 0.8, WOOD_D, 0, 0, 0.08);
    b.box(0.9, 0.45, 0.04, W2 + 0.9, 1.25, 0.84, [0.66, 0.64, 0.58], 0, -0.3, 0.08);
    for (let k = 0; k < 6; k++) b.box(0.1, 0.18, 0.045, W2 + 0.57 + k * 0.13, 1.27, 0.84, [0.32, 0.1, 0.08], 0, -0.3, 0.08, 0.05);
    b.finish();
    // (the entry is caved in a few metres back: not a way in)
    b.collideBox(0, -0.6, W2 + 0.2, 1.1);
    b.collideCircle(W2 + 0.9, 0.8, 0.1);
    b.interact(0, 1.0, 0.8, 'loot', { id: M.id, loot: rnd() < 0.5 ? { kerosene: 1 } : { matches: 3, cloth: 1 }, label: 'Search the mine mouth' });
  }
}
function buildSite(game, s) {
  {
    if (s.kind === 'homestead') buildHomestead(game, s);
    else if (s.kind === 'lookout') buildLookout(game, s);
    else if (s.kind === 'still') buildStill(game, s);
    else if (s.kind === 'camp') buildCamp(game, s);
    else if (s.kind === 'start') buildStart(game, s);
    else if (s.kind === 'town') buildTown(game, s);
    else if (s.kind === 'ghosttown') buildGhostTown(game, s);
    else if (s.kind === 'shack') buildShack(game, s);
    else if (s.kind === 'quarry') buildQuarry(game, s);
    else if (s.kind === 'overlook') buildOverlook(game, s);
    else if (s.kind === 'spring') buildSpring(game, s);
    else if (s.kind === 'cave') buildCave(game, s);
    else if (s.kind === 'shelter') buildRockShelter(game, s);
    else if (s.kind === 'mill') buildMill(game, s);
    else if (s.kind === 'beaver') buildBeaver(game, s);
  }
}
