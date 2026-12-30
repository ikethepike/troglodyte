import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/noise.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z); _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// A box w × h × d about its middle, for prep: six faces of two flat triangles each, corner for corner as THREE.BoxGeometry with its index
// taken out (a world has some hundred thousand of them)
const BOX = (() => { const g = new THREE.BoxGeometry(2, 2, 2).toNonIndexed(); return { p: g.attributes.position.array, n: g.attributes.normal.array }; })();
export function boxOf(w, h, d) {
  const P = new Float32Array(108), S = BOX.p; for (let i = 0; i < 108; i += 3) { P[i] = S[i] * w / 2; P[i + 1] = S[i + 1] * h / 2; P[i + 2] = S[i + 2] * d / 2; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(BOX.n), 3)); return g;
}

let rseed = 1;
export const SOLID_UV = [0.9375, 0.015625]; // centre of the atlas' opaque white block
export function prep(g, color, m, vary = 0.1, keepUV = false) {
  if (g.index) g = g.toNonIndexed();
  if (m) g.applyMatrix4(m);
  if (!keepUV || !g.attributes.uv) {
    const n = g.attributes.position.count, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { uv[i * 2] = SOLID_UV[0]; uv[i * 2 + 1] = SOLID_UV[1]; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  const rnd = mulberry32(rseed++);
  for (let i = 0; i < n; i += 3) {
    const v = 1 + (rnd() - 0.5) * 2 * vary;
    for (let k = 0; k < 3 && i + k < n; k++) {
      c[(i + k) * 3] = color[0] * v; c[(i + k) * 3 + 1] = color[1] * v; c[(i + k) * 3 + 2] = color[2] * v;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function jitter(g, amt, seed = 7, yAmt = null) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const qx = Math.round(x * 100), qy = Math.round(y * 100), qz = Math.round(z * 100);
    let h = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791) ^ seed) >>> 0;
    const r = mulberry32(h);
    p.setXYZ(i, x + (r() - 0.5) * amt, y + (r() - 0.5) * (yAmt ?? amt), z + (r() - 0.5) * amt);
  }
  p.needsUpdate = true;
  return g;
}

export function merge(parts, normals = true) {
  const g = mergeGeometries(parts, false);
  if (normals) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

const BARK = [0.32, 0.24, 0.17];
const NEEDLE = [0.2, 0.25, 0.14];
const LEAF = [0.34, 0.33, 0.17];

export function conifer() {
  const P = [];
  P.push(prep(new THREE.CylinderGeometry(0.16, 0.4, 9, 6), BARK, M(0, 4.5, 0)));
  const tiers = [[3.0, 6.2, 3.2], [2.6, 8.0, 3.2], [2.2, 9.8, 3.0], [1.7, 11.5, 2.8], [1.15, 13.1, 2.5], [0.6, 14.6, 2.1]];
  const rnd = mulberry32(31);
  for (const [r, y, h] of tiers) {
    const c = new THREE.ConeGeometry(r, h, 9, 2);
    const pa = c.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const vy = pa.getY(i);
      if (vy < -h / 2 + 0.01) pa.setY(i, vy - 0.35 - ((i * 7) % 3) * 0.25); // drooping ragged rim
    }
    P.push(prep(c, NEEDLE, M(0, y, 0, 0, rnd() * 3, 0), 0.18));
  }
  return jitter(merge(P), 0.22, 3);
}

export function broadleaf() {
  const P = [];
  P.push(prep(new THREE.CylinderGeometry(0.22, 0.52, 12, 7), BARK, M(0, 6, 0)));
  P.push(prep(new THREE.CylinderGeometry(0.08, 0.16, 3.6, 5), BARK, M(0.9, 9.5, 0, 0, 0, -0.8)));
  P.push(prep(new THREE.CylinderGeometry(0.07, 0.15, 3.2, 5), BARK, M(-0.8, 10.2, 0.3, 0.3, 0, 0.9)));
  const blobs = [[0, 13.6, 0, 3.0], [1.9, 12.2, 0.6, 2.3], [-1.8, 12.6, -0.4, 2.4], [0.3, 11.8, -1.9, 2.2], [-0.4, 12.0, 1.9, 2.1], [0.4, 15.4, 0.3, 1.9]];
  for (const [x, y, z, r] of blobs) {
    P.push(prep(new THREE.IcosahedronGeometry(r, 1), LEAF, M(x, y, z, 0, 0, 0, 1, 0.78, 1), 0.2));
  }
  return jitter(merge(P), 0.35, 5);
}

export function snag() {
  const P = [];
  const C = [0.55, 0.5, 0.44];
  P.push(prep(new THREE.CylinderGeometry(0.1, 0.42, 10, 6), C, M(0, 5, 0)));
  P.push(prep(new THREE.CylinderGeometry(0.03, 0.09, 2.6, 4), C, M(0.8, 7, 0, 0, 0, -1.0)));
  P.push(prep(new THREE.CylinderGeometry(0.03, 0.1, 3.0, 4), C, M(-0.9, 5.8, 0.2, 0.2, 0, 1.1)));
  P.push(prep(new THREE.CylinderGeometry(0.02, 0.07, 1.8, 4), C, M(0.2, 8.6, -0.6, -0.9, 0, 0.2)));
  P.push(prep(new THREE.CylinderGeometry(0.02, 0.06, 2.2, 4), C, M(-0.5, 9.1, 0.4, 0.7, 0, 0.6)));
  return jitter(merge(P), 0.12, 9);
}

export function laurel() {
  const P = [];
  const C = [0.2, 0.22, 0.13];
  const rnd = mulberry32(55);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3, r = 0.7 + rnd() * 0.5;
    P.push(prep(new THREE.IcosahedronGeometry(0.75 + rnd() * 0.4, 1), C, M(Math.cos(a) * r, 0.8 + rnd() * 0.5, Math.sin(a) * r, 0, 0, 0, 1, 0.8, 1), 0.25));
  }
  return jitter(merge(P), 0.3, 11);
}

export function rock() {
  const g = prep(new THREE.IcosahedronGeometry(1, 1), [0.5, 0.48, 0.44], null, 0.15);
  return jitter(merge([g]), 0.45, 13);
}

export function fern() {
  const pos = [];
  const fronds = 8;
  const rnd = mulberry32(77);
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rnd() * 0.4;
    const L = 0.7 + rnd() * 0.35, H = 0.45 + rnd() * 0.25;
    const ca = Math.cos(a), sa = Math.sin(a);
    const segs = 6;
    const pt = (t) => [ca * t * L, Math.sin(t * Math.PI * 0.62) * H - t * t * 0.18, sa * t * L];
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const w0 = 0.16 * Math.sin(Math.max(t0, 0.05) * Math.PI) * (i % 2 ? 1 : 0.55);
      const w1 = 0.16 * Math.sin(t1 * Math.PI) * (i % 2 ? 0.55 : 1);
      const p0 = pt(t0), p1 = pt(t1);
      const l0 = [p0[0] - sa * w0, p0[1], p0[2] + ca * w0], r0 = [p0[0] + sa * w0, p0[1], p0[2] - ca * w0];
      const l1 = [p1[0] - sa * w1, p1[1], p1[2] + ca * w1], r1 = [p1[0] + sa * w1, p1[1], p1[2] - ca * w1];
      pos.push(...l0, ...r0, ...l1, ...r0, ...r1, ...l1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return merge([prep(g, [0.3, 0.34, 0.16], null, 0.25)]);
}

export function grass() {
  const pos = [];
  const rnd = mulberry32(91);
  for (let b = 0; b < 9; b++) {
    const a = rnd() * 6.28, r = rnd() * 0.25, h = 0.45 + rnd() * 0.55;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const lean = (rnd() - 0.5) * 0.5, la = rnd() * 6.28;
    const w = 0.05;
    const px = Math.cos(la + 1.57) * w, pz = Math.sin(la + 1.57) * w;
    pos.push(x - px, 0, z - pz, x + px, 0, z + pz, x + Math.cos(la) * lean, h, z + Math.sin(la) * lean);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return merge([prep(g, [0.44, 0.4, 0.22], null, 0.3)]);
}

export function log() {
  const P = [];
  const C = [0.36, 0.28, 0.2];
  P.push(prep(new THREE.CylinderGeometry(0.32, 0.36, 4.2, 7), C, M(0, 0, 0, 0, 0, Math.PI / 2)));
  P.push(prep(new THREE.CylinderGeometry(0.05, 0.1, 1.0, 4), C, M(0.8, 0.45, 0.1, 0.3, 0, -0.3)));
  P.push(prep(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 7), [0.6, 0.48, 0.34], M(2.12, 0, 0, 0, 0, Math.PI / 2)));
  return jitter(merge(P), 0.06, 17);
}

export function stump() {
  const P = [];
  P.push(prep(new THREE.CylinderGeometry(0.42, 0.55, 0.7, 8), BARK, M(0, 0.35, 0)));
  P.push(prep(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 8), [0.62, 0.5, 0.36], M(0, 0.71, 0)));
  return jitter(merge(P), 0.08, 19);
}

export function shroomDecor() {
  const P = [];
  const rnd = mulberry32(23);
  for (let i = 0; i < 4; i++) {
    const x = (rnd() - 0.5) * 0.4, z = (rnd() - 0.5) * 0.4, h = 0.06 + rnd() * 0.1, r = 0.04 + rnd() * 0.06;
    P.push(prep(new THREE.CylinderGeometry(0.012, 0.018, h, 4), [0.7, 0.66, 0.58], M(x, h / 2, z)));
    P.push(prep(new THREE.SphereGeometry(r, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), [0.78, 0.7, 0.58], M(x, h, z)));
  }
  return merge(P);
}

// ---------------------------------------------------------- pickups
export function sticks() {
  const P = [];
  const C = [0.66, 0.5, 0.33];
  P.push(prep(new THREE.CylinderGeometry(0.03, 0.035, 1.0, 4), C, M(0, 0.03, 0, 0, 0, Math.PI / 2)));
  P.push(prep(new THREE.CylinderGeometry(0.025, 0.03, 0.85, 4), C, M(0.05, 0.06, 0.06, 0, 0.6, Math.PI / 2)));
  P.push(prep(new THREE.CylinderGeometry(0.02, 0.03, 0.8, 4), C, M(-0.04, 0.05, -0.05, 0, -0.5, Math.PI / 2)));
  return merge(P);
}
export function stone() {
  return jitter(merge([prep(new THREE.DodecahedronGeometry(0.17, 0), [0.78, 0.75, 0.7], M(0, 0, 0, 0, 0, 0, 1, 0.65, 1))]), 0.05, 29);
}
export function mushroom() {
  const P = [];
  const C = [1.0, 0.68, 0.22];
  P.push(prep(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 5), [0.95, 0.8, 0.55], M(0, 0.06, 0)));
  P.push(prep(new THREE.ConeGeometry(0.11, 0.08, 7, 1, true), C, M(0, 0.15, 0, Math.PI, 0, 0)));
  P.push(prep(new THREE.CylinderGeometry(0.02, 0.03, 0.09, 5), [0.95, 0.8, 0.55], M(0.1, 0.045, 0.05)));
  P.push(prep(new THREE.ConeGeometry(0.07, 0.05, 7, 1, true), C, M(0.1, 0.1, 0.05, Math.PI, 0, 0)));
  return merge(P);
}
export function berryBush() {
  const P = [];
  const rnd = mulberry32(41);
  for (let i = 0; i < 3; i++) {
    P.push(prep(new THREE.IcosahedronGeometry(0.38, 1), [0.24, 0.27, 0.13], M((rnd() - 0.5) * 0.5, 0.35 + rnd() * 0.15, (rnd() - 0.5) * 0.5, 0, 0, 0, 1, 0.8, 1), 0.25));
  }
  for (let i = 0; i < 16; i++) {
    const a = rnd() * 6.28, e = rnd() * 1.2;
    const r = 0.42;
    P.push(prep(new THREE.IcosahedronGeometry(0.055, 0), [0.9, 0.04, 0.06], M(Math.cos(a) * Math.cos(e) * r, 0.38 + Math.sin(e) * r * 0.8, Math.sin(a) * Math.cos(e) * r), 0.1));
  }
  return jitter(merge(P), 0.04, 43);
}
export function sangPlant() {
  const P = [];
  const LC = [0.5, 0.55, 0.26];
  P.push(prep(new THREE.CylinderGeometry(0.012, 0.02, 0.45, 4), [0.5, 0.45, 0.3], M(0, 0.22, 0)));
  for (let s = 0; s < 3; s++) {
    const a = s * 2.09;
    for (let l = 0; l < 5; l++) {
      const la = a + (l - 2) * 0.35;
      P.push(prep(new THREE.SphereGeometry(0.09, 5, 3), LC, M(Math.cos(la) * 0.13, 0.44, Math.sin(la) * 0.13, 0, -la, 0, 1.3, 0.12, 0.5)));
    }
  }
  for (let i = 0; i < 6; i++) {
    P.push(prep(new THREE.IcosahedronGeometry(0.025, 0), [0.95, 0.05, 0.05], M((i % 3 - 1) * 0.03, 0.55 + Math.floor(i / 3) * 0.03, ((i * 7) % 3 - 1) * 0.03)));
  }
  return merge(P);
}

export function buildAllFoliage() {
  return {
    conifer: conifer(), broadleaf: broadleaf(), snag: snag(), laurel: laurel(), rock: rock(),
    fern: fern(), grass: grass(), log: log(), stump: stump(), shroom: shroomDecor(),
    sticks: sticks(), stone: stone(), mushroom: mushroom(), berry: berryBush(), sang: sangPlant(),
  };
}
