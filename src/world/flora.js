// Procedurally grown plant geometry: species with real silhouettes, each grown in two forms
// (forest-grown: a tall clear bole that self-pruned in the shade; open-grown: short trunk, low
// spreading limbs) and two LODs, plus low-poly far-forest proxies and the understory / ground layers.
// Every limb thick enough to stop a person is also recorded as a capsule for branch collision.
import * as THREE from 'three';
import { FAR_OF } from './floraDefs.js';
import { prep, merge, M, jitter, log, stump, shroomDecor, sticks, stone, mushroom, sangPlant } from './geometries.js';
import { mulberry32 } from '../util/noise.js';

// ------------------------------------------------------------------ texture atlas
// 1024×512: four broadleaf clusters on top; hemlock sprays, pine tufts, fern fronds, grass,
// spruce twigs, bark and birch bark below; an opaque white block (SOLID_UV) for untextured parts.
const AW = 1024, AH = 512;
const rect = (x, y, w, h) => [x / AW, 1 - (y + h) / AH, (x + w) / AW, 1 - y / AH]; // u0 v0 u1 v1
export const REG = {
  oak: rect(0, 0, 256, 256), maple: rect(256, 0, 256, 256), tulip: rect(512, 0, 256, 256), ovate: rect(768, 0, 256, 256),
  hemlock: rect(0, 256, 256, 256), pine: rect(256, 256, 256, 256),
  fern: rect(512, 256, 256, 128), grass: rect(512, 384, 256, 128), spruce: rect(768, 256, 256, 128),
  bark: rect(778, 394, 108, 108), birch: rect(900, 388, 120, 104),
};
// blossoms are keyed by vertex colour; the shader shows them only in their season
export const BLOOM_SPRING = [1.0, 0.5, 0.75], BLOOM_SUMMER = [1.0, 0.5, 0.95];

export function makeLeafAtlas() {
  const cv = document.createElement('canvas'); cv.width = AW; cv.height = AH;
  const c = cv.getContext('2d');
  const rnd = mulberry32(4242);
  const grey = (v) => { v = Math.max(0, Math.min(255, Math.round(v))); return `rgb(${v},${v},${v})`; };
  const env = (t) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.7);
  // leaf outlines pointing +x from the petiole at the origin
  const SHAPE = {
    ovate(L) { c.moveTo(0, 0); c.quadraticCurveTo(L * 0.3, -L * 0.46, L, 0); c.quadraticCurveTo(L * 0.3, L * 0.46, 0, 0); },
    oak(L) {
      const n = 4;
      c.moveTo(0, 0);
      for (let k = 0; k < n; k++) c.quadraticCurveTo(L * (k + 0.5) / n, -L * 0.5 * env((k + 0.5) / n + 0.1), L * (k + 1) / n, -L * 0.1 * env((k + 1) / n));
      for (let k = n - 1; k >= 0; k--) c.quadraticCurveTo(L * (k + 0.5) / n, L * 0.5 * env((k + 0.5) / n + 0.1), L * k / n, L * 0.1 * env(k / n));
    },
    maple(L) {
      const A = [-1.3, -0.65, 0, 0.65, 1.3], R = [0.62, 0.88, 1, 0.88, 0.62];
      c.moveTo(0, 0);
      for (let i = 0; i < 5; i++) {
        const s = A[i] - 0.33;
        c.lineTo(Math.cos(s) * L * 0.34, Math.sin(s) * L * 0.34);
        c.lineTo(Math.cos(A[i] - 0.12) * L * R[i] * 0.75, Math.sin(A[i] - 0.12) * L * R[i] * 0.75);
        c.lineTo(Math.cos(A[i]) * L * R[i], Math.sin(A[i]) * L * R[i]);
        c.lineTo(Math.cos(A[i] + 0.12) * L * R[i] * 0.75, Math.sin(A[i] + 0.12) * L * R[i] * 0.75);
      }
      c.lineTo(Math.cos(1.63) * L * 0.34, Math.sin(1.63) * L * 0.34);
      c.closePath();
    },
    tulip(L) {
      c.moveTo(0, 0); c.lineTo(L * 0.22, -L * 0.4); c.lineTo(L * 0.62, -L * 0.52); c.lineTo(L * 0.98, -L * 0.34);
      c.lineTo(L * 0.8, 0); c.lineTo(L * 0.98, L * 0.34); c.lineTo(L * 0.62, L * 0.52); c.lineTo(L * 0.22, L * 0.4); c.closePath();
    },
  };
  const leaf = (x, y, ang, L, shape, v) => {
    c.save(); c.translate(x, y); c.rotate(ang);
    c.beginPath(); SHAPE[shape](L); c.fillStyle = grey(v); c.fill();
    c.strokeStyle = grey(v - 70); c.lineWidth = 1; c.beginPath(); c.moveTo(0, 0); c.lineTo(L * 0.8, 0); c.stroke();
    c.restore();
  };
  // a leafy spray: twigs fanning from the centre with leaves alternating along them
  const cluster = (cx, cy, shape, L, count) => {
    const twigs = 6;
    const tw = [];
    for (let k = 0; k < twigs; k++) tw.push({ a: (k / twigs) * 6.283 + rnd() * 0.6, len: 80 + rnd() * 30 });
    c.lineCap = 'round';
    for (const t of tw) { c.strokeStyle = grey(85); c.lineWidth = 2.2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(t.a) * t.len, cy + Math.sin(t.a) * t.len); c.stroke(); }
    for (let i = 0; i < count; i++) {
      const t = tw[i % twigs], f = 0.15 + rnd() * 0.85;
      const x = cx + Math.cos(t.a) * t.len * f + (rnd() - 0.5) * 6, y = cy + Math.sin(t.a) * t.len * f + (rnd() - 0.5) * 6;
      const side = i % 2 ? 1 : -1;
      leaf(x, y, t.a + side * (0.55 + rnd() * 0.6), L * (0.75 + rnd() * 0.45) * (1.1 - f * 0.25), shape, 150 + rnd() * 100);
    }
    // a terminal leaf on each twig
    for (const t of tw) leaf(cx + Math.cos(t.a) * t.len, cy + Math.sin(t.a) * t.len, t.a + (rnd() - 0.5) * 0.3, L * 1.05, shape, 170 + rnd() * 80);
  };
  cluster(128, 128, 'oak', 34, 78);
  cluster(384, 128, 'maple', 30, 80);
  cluster(640, 128, 'tulip', 28, 84);
  cluster(896, 128, 'ovate', 24, 110);

  // hemlock: flat sprays, short needles in two ranks; the spray grows from the left edge
  const needles2 = (x0, y0, x1, y1, n, len, v) => {
    const a = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      for (const s of [-1, 1]) {
        const b = a + s * (1.25 + rnd() * 0.25), l = len * (1 - t * 0.35);
        c.strokeStyle = grey(v + (rnd() - 0.5) * 50); c.lineWidth = 2.4;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); c.stroke();
      }
    }
  };
  c.lineCap = 'round';
  {
    const y0 = 384;
    c.strokeStyle = grey(90); c.lineWidth = 3; c.beginPath(); c.moveTo(2, y0); c.lineTo(252, y0 + 6); c.stroke();
    needles2(2, y0, 252, y0 + 6, 90, 8, 200);
    for (let k = 0; k < 9; k++) {
      const t = 0.06 + k * 0.105, x = 2 + t * 250, y = y0 + t * 6;
      for (const s of [-1, 1]) {
        const L = (95 - k * 9) * (0.8 + rnd() * 0.3), a = s * (0.75 + rnd() * 0.2) + 0.05;
        const x1 = x + Math.cos(a) * L, y1 = y + Math.sin(a) * L;
        c.strokeStyle = grey(95); c.lineWidth = 1.8; c.beginPath(); c.moveTo(x, y); c.lineTo(x1, y1); c.stroke();
        needles2(x, y, x1, y1, Math.floor(L / 3), 7, 190);
        // second-order branchlets
        for (let j = 1; j < 3; j++) {
          const f = j / 3, bx = x + (x1 - x) * f, by = y + (y1 - y) * f, b = a + s * 0.7, l2 = L * 0.35;
          needles2(bx, by, bx + Math.cos(b) * l2, by + Math.sin(b) * l2, Math.floor(l2 / 3), 6, 185);
        }
      }
    }
  }
  // pine: bundles of long needles
  for (let s = 0; s < 24; s++) {
    const a = rnd() * 6.28, r = Math.pow(rnd(), 0.7) * 80;
    const x0 = 384 + Math.cos(a) * r, y0 = 384 + Math.sin(a) * r;
    const dir = a + (rnd() - 0.5) * 0.8;
    const v = 150 + rnd() * 90;
    c.strokeStyle = grey(90); c.lineWidth = 3; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + Math.cos(dir) * 14, y0 + Math.sin(dir) * 14); c.stroke();
    for (let n = 0; n < 26; n++) {
      const d2 = dir + (rnd() - 0.5) * 1.3, l = 30 + rnd() * 24, bx = x0 + Math.cos(dir) * 10 * rnd(), by = y0 + Math.sin(dir) * 10 * rnd();
      c.strokeStyle = grey(v + (rnd() - 0.5) * 40); c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(bx, by); c.quadraticCurveTo(bx + Math.cos(d2) * l * 0.6, by + Math.sin(d2) * l * 0.6 - 4, bx + Math.cos(d2) * l, by + Math.sin(d2) * l); c.stroke();
    }
  }
  // fern frond: rachis left→right, lacy pinnae
  {
    const y0 = 320;
    c.strokeStyle = grey(100); c.lineWidth = 2.5; c.beginPath(); c.moveTo(514, y0); c.lineTo(766, y0); c.stroke();
    for (let i = 0; i < 30; i++) {
      const t = i / 30, x = 516 + t * 246;
      const L = 58 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.1)), 0.8) * (1 - t * 0.25);
      for (const s of [-1, 1]) {
        const a = s * 1.15 + 0.0, ca = Math.cos(a), sa = Math.sin(a);
        const v = 160 + rnd() * 80;
        c.strokeStyle = grey(110); c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, y0); c.lineTo(x + ca * L * 0.3 + L * 0.25, y0 + sa * L); c.stroke();
        const n = Math.max(2, Math.floor(L / 7));
        for (let j = 0; j < n; j++) {
          const f = (j + 0.5) / n, px = x + (ca * L * 0.3 + L * 0.25) * f, py = y0 + sa * L * f, w = 5.5 * (1 - f * 0.6);
          c.fillStyle = grey(v); c.beginPath(); c.ellipse(px, py, w, w * 0.55, 0.35 * s, 0, 6.283); c.fill();
        }
      }
    }
  }
  // grass tuft: blades fanning up from the bottom centre
  for (let b = 0; b < 52; b++) {
    const bx = 640 + (rnd() - 0.5) * 70, tx = bx + (rnd() - 0.5) * 210, ty = 388 + rnd() * 70, v = 150 + rnd() * 100;
    const w = 2 + rnd() * 2.5;
    c.fillStyle = grey(v);
    c.beginPath(); c.moveTo(bx - w, 511); c.quadraticCurveTo((bx + tx) / 2 - w, (511 + ty) / 2 - 10, tx, ty); c.quadraticCurveTo((bx + tx) / 2 + w, (511 + ty) / 2 - 8, bx + w, 511); c.fill();
  }
  // spruce: bottlebrush twigs
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * 6.283 + rnd() * 0.5, L = 55 + rnd() * 20, x0 = 896, y0 = 320;
    const x1 = x0 + Math.cos(a) * L * 1.8, y1 = y0 + Math.sin(a) * L * 0.95;
    c.strokeStyle = grey(85); c.lineWidth = 2.2; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    for (let i = 0; i < 60; i++) {
      const t = i / 60, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, b = rnd() * 6.283, l = 5 + rnd() * 3;
      c.strokeStyle = grey(150 + rnd() * 90); c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); c.stroke();
    }
  }
  // bark: furrowed ridges (opaque block 768..1024 × 384..512)
  c.fillStyle = grey(205); c.fillRect(768, 384, 128, 128);
  for (let k = 0; k < 34; k++) {
    let x = 768 + rnd() * 128;
    const v = 105 + rnd() * 45, w = 1.4 + rnd() * 2.2;
    c.strokeStyle = grey(v); c.lineWidth = w; c.beginPath(); c.moveTo(x, 384);
    for (let y = 384; y <= 512; y += 6) { x += (rnd() - 0.5) * 4; c.lineTo(x, y); }
    c.stroke();
  }
  for (let k = 0; k < 40; k++) { const x = 768 + rnd() * 128, y = 384 + rnd() * 128; c.strokeStyle = grey(130); c.lineWidth = 1; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 3 + rnd() * 6, y + (rnd() - 0.5) * 2); c.stroke(); }
  // birch: chalky white with dark lenticels and scars
  c.fillStyle = grey(246); c.fillRect(896, 384, 128, 112);
  for (let k = 0; k < 220; k++) { c.fillStyle = grey(70 + rnd() * 70); c.fillRect(896 + rnd() * 124, 384 + rnd() * 110, 3 + rnd() * 9, 0.6 + rnd() * 0.8); }
  for (let k = 0; k < 10; k++) { c.fillStyle = grey(80); c.beginPath(); c.ellipse(900 + rnd() * 120, 388 + rnd() * 100, 1.5 + rnd() * 3, 1 + rnd() * 1.5, 0, 0, 6.283); c.fill(); }
  // solid white for everything untextured (SOLID_UV)
  c.fillStyle = '#fff'; c.fillRect(896, 496, 128, 16);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ------------------------------------------------------------------ building blocks
const UP = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();
let LIMBS = null; // when set, every limb thick enough to block a person is recorded here

function remapUV(g, reg, su = 1, sv = 1) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, reg[0] + uv.getX(i) * su * (reg[2] - reg[0]), reg[1] + uv.getY(i) * sv * (reg[3] - reg[1]));
}

function limb(a, b, r0, r1, seg, col, vary = 0.14, reg = REG.bark) {
  const d = b.clone().sub(a);
  const L = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, L, seg, 1, true);
  // bark furrows scaled to the limb: thin limbs use a slice of the bark texture
  remapUV(g, reg, Math.min(1, (r0 + r1) * 3.2), Math.min(1, L / 7));
  g.translate(0, L / 2, 0);
  tmpQ.setFromUnitVectors(UP, d.normalize());
  const m = new THREE.Matrix4().compose(a, tmpQ, new THREE.Vector3(1, 1, 1));
  if (LIMBS && r0 >= 0.05) LIMBS.push(a.x, a.y, a.z, b.x, b.y, b.z, (r0 + r1) * 0.5);
  return prep(g, col, m, vary, true);
}

// a foliage clump: three crossed alpha-tested cards with normals pointing out of the clump,
// so the crown shades like a soft volume while its edges read as individual leaves
function clump(p, r, col, flat, rnd, reg, vary = 0.12) {
  const parts = [];
  const yaw = rnd() * 6.28;
  for (let k = 0; k < 3; k++) {
    const g = new THREE.PlaneGeometry(r * 2.3, r * 2.3 * Math.max(0.55, flat), 1, 1);
    remapUV(g, reg);
    if (k === 2) g.rotateX(-Math.PI / 2 + (rnd() - 0.5) * 0.4);
    else g.rotateY(k * Math.PI / 2.6);
    g.rotateY(yaw);
    g.translate(p.x, p.y, p.z);
    const pa = g.attributes.position, na = g.attributes.normal;
    for (let i = 0; i < pa.count; i++) {
      const nx = pa.getX(i) - p.x, ny = (pa.getY(i) - p.y) + r * 0.35, nz = pa.getZ(i) - p.z;
      const l = Math.hypot(nx, ny, nz) || 1;
      na.setXYZ(i, nx / l, ny / l, nz / l);
    }
    parts.push(prep(g, col, null, vary, true));
  }
  return merge(parts, false);
}

// a flat drooping needle spray (hemlock): a card anchored at its base on the branch
function spray(s, ang, len, wid, droop, roll, col, reg) {
  const g = new THREE.PlaneGeometry(len, wid, 2, 1);
  remapUV(g, reg);
  g.translate(len / 2, 0, 0);
  g.rotateX(-Math.PI / 2 + roll);
  // bend the outer half further down
  const pa = g.attributes.position;
  for (let i = 0; i < pa.count; i++) { const x = pa.getX(i); pa.setY(i, pa.getY(i) - (x / len) * (x / len) * len * 0.18); }
  g.rotateZ(-droop);
  g.rotateY(-ang);
  g.translate(s.x, s.y, s.z);
  const na = g.attributes.normal, ca = Math.cos(ang), sa = Math.sin(ang);
  for (let i = 0; i < na.count; i++) { const l = Math.hypot(ca * 0.35, 1, sa * 0.35); na.setXYZ(i, ca * 0.35 / l, 1 / l, sa * 0.35 / l); }
  return prep(g, col, null, 0.16, true);
}

// an arching strip textured with a fern frond (or anything long and flat)
function frond(bx, by, bz, a, len, reach, rise, tip, w, col, reg, vary = 0.18) {
  const S = 5, pos = [], uv = [];
  const ca = Math.cos(a), sa = Math.sin(a), qx = -sa * w / 2, qz = ca * w / 2;
  const pt = (t) => { const h = reach * len * t; return [bx + ca * h, by + rise * len * Math.sin(t * Math.PI * 0.55) - tip * len * t * t, bz + sa * h]; };
  const U = (t) => reg[0] + t * (reg[2] - reg[0]);
  for (let i = 0; i < S; i++) {
    const t0 = i / S, t1 = (i + 1) / S, p0 = pt(t0), p1 = pt(t1);
    const A = [p0[0] - qx, p0[1], p0[2] - qz], B = [p0[0] + qx, p0[1], p0[2] + qz], C = [p1[0] - qx, p1[1], p1[2] - qz], D = [p1[0] + qx, p1[1], p1[2] + qz];
    pos.push(...A, ...B, ...C, ...B, ...D, ...C);
    uv.push(U(t0), reg[1], U(t0), reg[3], U(t1), reg[1], U(t0), reg[3], U(t1), reg[3], U(t1), reg[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const n = new Float32Array(pos.length), l = Math.hypot(ca * 0.3, 1, sa * 0.3);
  for (let i = 0; i < n.length; i += 3) { n[i] = ca * 0.3 / l; n[i + 1] = 1 / l; n[i + 2] = sa * 0.3 / l; }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return prep(g, col, null, vary, true);
}

// recolour faces that look up (moss on rocks and logs)
function mossify(g, amt, moss = [0.27, 0.33, 0.13], seed = 3) {
  const p = g.attributes.position, c = g.attributes.color;
  const rnd = mulberry32(seed);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    const f = Math.min(1, Math.max(0, (n.y - 0.25) / 0.45)) * amt * (0.7 + rnd() * 0.5);
    for (let k = 0; k < 3; k++) {
      const j = i + k, v = 0.85 + rnd() * 0.3;
      c.setXYZ(j, c.getX(j) + (moss[0] * v - c.getX(j)) * f, c.getY(j) + (moss[1] * v - c.getY(j)) * f, c.getZ(j) + (moss[2] * v - c.getZ(j)) * f);
    }
  }
  return g;
}

function perp(dir) {
  const a = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const p1 = new THREE.Vector3().crossVectors(dir, a).normalize();
  const p2 = new THREE.Vector3().crossVectors(dir, p1).normalize();
  return [p1, p2];
}
function tilt(dir, ang, az) {
  const [p1, p2] = perp(dir);
  return dir.clone().multiplyScalar(Math.cos(ang))
    .addScaledVector(p1, Math.sin(ang) * Math.cos(az))
    .addScaledVector(p2, Math.sin(ang) * Math.sin(az)).normalize();
}

// ------------------------------------------------------------------ broadleaf species
function grow(P, ends, start, dir, len, r, depth, sp, rnd, lod) {
  const wob = new THREE.Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.5, rnd() - 0.5).multiplyScalar(sp.wobble * len);
  const mid = start.clone().addScaledVector(dir, len * 0.5).add(wob);
  const d2 = dir.clone().add(new THREE.Vector3(0, -sp.droop, 0)).add(wob.clone().multiplyScalar(0.3 / len)).normalize();
  const end = mid.clone().addScaledVector(d2, len * 0.5);
  const seg = lod ? 4 : (r > 0.25 ? 6 : r > 0.1 ? 5 : 4);
  if ((lod || r < 0.08) && depth === 0) P.push(limb(start, end, r, r * sp.taper, seg, sp.bark, 0.14, sp.barkReg));
  else { P.push(limb(start, mid, r, r * 0.82, seg, sp.bark, 0.14, sp.barkReg)); P.push(limb(mid, end, r * 0.82, r * sp.taper, seg, sp.bark, 0.14, sp.barkReg)); }
  if (depth === 0) { ends.push({ p: end, d: d2, s: len }); return; }
  const n = sp.kids[sp.kids.length - depth] - (lod ? 1 : 0);
  for (let i = 0; i < Math.max(1, n); i++) {
    const t = sp.kidT + rnd() * (1 - sp.kidT);
    const pos = t < 0.5 ? start.clone().lerp(mid, t * 2) : mid.clone().lerp(end, (t - 0.5) * 2);
    const cd = tilt(t < 0.5 ? dir : d2, sp.kidAngle * (0.7 + rnd() * 0.6), i * 2.39996 + rnd());
    grow(P, ends, pos, cd, len * sp.kidLen * (0.75 + rnd() * 0.5), r * sp.kidR, depth - 1, sp, rnd, lod);
  }
}

const B = REG.bark;
const SPECIES = {
  oak: { trunkH: 5.5, trunkR: 0.6, limbs: 5, limbT: 0.55, limbAngle: 0.95, limbLen: 7, depth: 2, kids: [3, 2], kidT: 0.35, kidAngle: 0.6, kidLen: 0.62, kidR: 0.55, taper: 0.6, droop: 0.12, wobble: 0.28, clump: 1.45, flat: 0.68, clumpsPerEnd: 2, bark: [0.4, 0.33, 0.25], leaf: [0.42, 0.37, 0.18], reg: REG.oak },
  maple: { trunkH: 4.2, trunkR: 0.45, limbs: 6, limbT: 0.6, limbAngle: 0.6, limbLen: 6.2, depth: 2, kids: [3, 2], kidT: 0.35, kidAngle: 0.55, kidLen: 0.6, kidR: 0.55, taper: 0.6, droop: 0.04, wobble: 0.2, clump: 1.3, flat: 0.85, clumpsPerEnd: 2, bark: [0.44, 0.38, 0.31], leaf: [0.5, 0.4, 0.19], reg: REG.maple },
  poplar: { trunkH: 17, trunkR: 0.55, limbs: 7, limbT: 0.72, limbAngle: 0.5, limbLen: 4.6, depth: 2, kids: [2, 2], kidT: 0.4, kidAngle: 0.5, kidLen: 0.6, kidR: 0.5, taper: 0.55, droop: 0.05, wobble: 0.18, clump: 1.25, flat: 0.8, clumpsPerEnd: 2, leader: 6, fH: 1.25, bark: [0.46, 0.41, 0.33], leaf: [0.56, 0.5, 0.25], reg: REG.tulip },
  sycamore: { trunkH: 6.5, trunkR: 0.55, limbs: 4, limbT: 0.6, limbAngle: 0.8, limbLen: 8, depth: 2, kids: [3, 2], kidT: 0.3, kidAngle: 0.6, kidLen: 0.6, kidR: 0.5, taper: 0.55, droop: 0.06, wobble: 0.38, clump: 1.35, flat: 0.75, clumpsPerEnd: 2, bark: [0.86, 0.82, 0.74], leaf: [0.4, 0.39, 0.2], reg: REG.maple, barkReg: REG.birch },
  beech: { trunkH: 5, trunkR: 0.5, limbs: 7, limbT: 0.5, limbAngle: 0.9, limbLen: 6, depth: 2, kids: [3, 2], kidT: 0.3, kidAngle: 0.55, kidLen: 0.62, kidR: 0.55, taper: 0.55, droop: 0.1, wobble: 0.16, clump: 1.2, flat: 0.5, clumpsPerEnd: 2, marcescent: true, bark: [0.62, 0.62, 0.58], leaf: [0.46, 0.43, 0.2], reg: REG.ovate },
  birch: { trunkH: 8, trunkR: 0.2, limbs: 6, limbT: 0.5, limbAngle: 0.65, limbLen: 3.6, depth: 1, kids: [2], kidT: 0.4, kidAngle: 0.5, kidLen: 0.6, kidR: 0.6, taper: 0.5, droop: 0.15, wobble: 0.22, clump: 0.85, flat: 0.8, clumpsPerEnd: 3, lean: 0.12, bark: [0.92, 0.9, 0.84], leaf: [0.6, 0.55, 0.26], reg: REG.ovate, barkReg: REG.birch },
  dogwood: { trunkH: 1.5, trunkR: 0.12, limbs: 5, limbT: 0.7, limbAngle: 1.2, limbLen: 2.6, depth: 1, kids: [2], kidT: 0.4, kidAngle: 0.35, kidLen: 0.6, kidR: 0.6, taper: 0.5, droop: 0.02, wobble: 0.15, clump: 0.75, flat: 0.42, clumpsPerEnd: 2, bloom: BLOOM_SPRING, bark: [0.36, 0.3, 0.24], leaf: [0.48, 0.3, 0.2], reg: REG.ovate },
  // an old orchard apple: short, leaning, gnarled, a wide low crown, blossom in spring
  apple: { trunkH: 1.5, trunkR: 0.2, limbs: 5, limbT: 0.6, limbAngle: 1.05, limbLen: 3.0, depth: 2, kids: [2, 2], kidT: 0.35, kidAngle: 0.75, kidLen: 0.62, kidR: 0.55, taper: 0.6, droop: 0.28, wobble: 0.5, clump: 0.85, flat: 0.6, clumpsPerEnd: 2, lean: 0.35, bloom: [1.0, 0.5, 0.75], bark: [0.34, 0.29, 0.23], leaf: [0.4, 0.42, 0.19], reg: REG.ovate },
  // pawpaw: a slim understory tree of the river bottoms, big drooping leaves, in clonal patches
  pawpaw: { trunkH: 1.9, trunkR: 0.06, limbs: 4, limbT: 0.55, limbAngle: 0.95, limbLen: 1.3, depth: 1, kids: [2], kidT: 0.4, kidAngle: 0.6, kidLen: 0.6, kidR: 0.6, taper: 0.55, droop: 0.3, wobble: 0.25, clump: 0.75, flat: 0.55, clumpsPerEnd: 2, bark: [0.36, 0.33, 0.29], leaf: [0.36, 0.43, 0.16], reg: REG.ovate },
  // persimmon: a small, upright tree of old fields and edges, dark bark broken into square blocks
  persimmon: { trunkH: 2.6, trunkR: 0.11, limbs: 5, limbT: 0.5, limbAngle: 0.8, limbLen: 2.0, depth: 2, kids: [2, 2], kidT: 0.4, kidAngle: 0.65, kidLen: 0.6, kidR: 0.55, taper: 0.6, droop: 0.15, wobble: 0.35, clump: 0.6, flat: 0.7, clumpsPerEnd: 2, bark: [0.2, 0.18, 0.16], leaf: [0.34, 0.4, 0.17], reg: REG.ovate },
  sapling: { trunkH: 2.6, trunkR: 0.05, limbs: 3, limbT: 0.6, limbAngle: 0.6, limbLen: 1.1, depth: 0, kids: [], kidT: 0.5, kidAngle: 0.4, kidLen: 0.6, kidR: 0.6, taper: 0.5, droop: 0.05, wobble: 0.2, clump: 0.5, flat: 0.8, clumpsPerEnd: 2, bark: [0.4, 0.33, 0.24], leaf: [0.42, 0.42, 0.2], reg: REG.ovate },
};
// forest-grown trees reach for the light: long clear boles, narrow crowns held high.
// open-grown trees (field edges, creek banks, gaps) keep their low limbs and spread wide.
function formOf(sp, form) {
  if (form === 'forest') return { ...sp, trunkH: sp.trunkH * (sp.fH ?? 1.8), limbT: Math.max(sp.limbT, 0.66), limbAngle: sp.limbAngle * 0.8, limbLen: sp.limbLen * 0.82, limbs: sp.limbs + 1 };
  if (form === 'open') return { ...sp, trunkH: sp.trunkH * (sp.fH ? 0.7 : 0.85), limbT: Math.min(sp.limbT, 0.42), limbAngle: sp.limbAngle * 1.1, limbLen: sp.limbLen * 1.12, droop: sp.droop * 1.5 + 0.04 };
  return sp;
}

function broadleafTree(sp0, seed, lod, bare = false, form = null) {
  const sp = formOf(sp0, form);
  const rnd = mulberry32(seed);
  const P = [];
  const ends = [];
  const segs = lod ? 2 : 3 + (sp.trunkH > 9 ? 1 : 0);
  let p = new THREE.Vector3(0, -0.4, 0);
  let dir = new THREE.Vector3((rnd() - 0.5) * (sp.lean || 0.06), 1, (rnd() - 0.5) * (sp.lean || 0.06)).normalize();
  const trunkPts = [p.clone()], trunk = [];
  for (let i = 0; i < segs; i++) {
    const q = p.clone().addScaledVector(dir, (sp.trunkH + 0.4) / segs);
    q.x += (rnd() - 0.5) * 0.25; q.z += (rnd() - 0.5) * 0.25;
    const r0 = sp.trunkR * (1 - i / segs * 0.35) * (i === 0 ? 1.25 : 1), r1 = sp.trunkR * (1 - (i + 1) / segs * 0.35);
    P.push(limb(p, q, r0, r1, lod ? 5 : 7, sp.bark, 0.14, sp.barkReg));
    trunk.push([p.clone(), q.clone(), r0, r1]);
    trunkPts.push(q.clone());
    p = q;
  }
  if (!lod && sp.trunkR > 0.3) {
    const save = LIMBS; LIMBS = null; // root flare is under foot, not a wall
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + rnd() * 0.5;
      P.push(limb(new THREE.Vector3(Math.cos(a) * sp.trunkR * 1.6, -0.3, Math.sin(a) * sp.trunkR * 1.6), new THREE.Vector3(0, 1.2, 0), sp.trunkR * 0.35, sp.trunkR * 0.2, 4, sp.bark, 0.14, sp.barkReg));
    }
    LIMBS = save;
  }
  const top = p.clone();
  const tl = top.y + 0.4;
  if (sp.leader) {
    const lt = top.clone().add(new THREE.Vector3(0, sp.leader, 0));
    P.push(limb(top, lt, sp.trunkR * 0.65, sp.trunkR * 0.2, lod ? 4 : 6, sp.bark, 0.14, sp.barkReg));
    ends.push({ p: lt, d: UP.clone(), s: 2 });
  }
  const nl = sp.limbs - (lod ? 1 : 0);
  for (let i = 0; i < nl; i++) {
    const t = sp.limbT + (1 - sp.limbT) * (i / Math.max(1, nl - 1)) * (0.8 + rnd() * 0.2);
    const h = -0.4 + tl * t;
    const k = Math.min(trunkPts.length - 2, Math.floor(((h + 0.4) / tl) * segs));
    const f = ((h + 0.4) / tl) * segs - k;
    const base = trunkPts[k].clone().lerp(trunkPts[k + 1], Math.min(1, f));
    const d0 = tilt(UP, sp.limbAngle * (0.75 + rnd() * 0.5), i * 2.39996 + rnd() * 0.6);
    const len = sp.limbLen * (0.75 + rnd() * 0.5) * (sp.leader ? 1 - t * 0.35 : 1);
    grow(P, ends, base, d0, len, sp.trunkR * 0.5, sp.depth - (lod && sp.depth > 1 ? 1 : 0), sp, rnd, lod);
  }
  const save = LIMBS; LIMBS = null; // twigs and leaves are soft
  if (bare) {
    for (const e of ends) P.push(limb(e.p, e.p.clone().addScaledVector(e.d, sp.clump * 1.1).add(new THREE.Vector3(0, sp.clump * 0.5, 0)), 0.03, 0.01, 3, sp.bark, 0.14, sp.barkReg));
    // beech keeps its papery dead leaves on the lower crown all winter
    if (sp.marcescent) for (const e of ends) if (e.p.y < top.y + 1 && rnd() < 0.7) P.push(clump(e.p, sp.clump * 0.7, [0.66, 0.53, 0.33], 0.5, rnd, sp.reg));
    LIMBS = save;
    return merge(P, false);
  }
  for (const e of ends) {
    const n = lod ? 1 : sp.clumpsPerEnd;
    for (let i = 0; i < n; i++) {
      const pp = e.p.clone().add(new THREE.Vector3((rnd() - 0.5) * sp.clump * 1.4, (rnd() - 0.25) * sp.clump * 0.7, (rnd() - 0.5) * sp.clump * 1.4));
      P.push(clump(pp, sp.clump * (0.8 + rnd() * 0.45) * (lod ? 1.5 : 1), sp.leaf, sp.flat, rnd, sp.reg));
    }
    if (sp.bloom && !lod) P.push(clump(e.p.clone().add(new THREE.Vector3(0, 0.15, 0)), sp.clump * 0.55, sp.bloom, 0.45, rnd, sp.reg, 0.02));
  }
  LIMBS = save;
  const out = merge(P, false);
  out.userData.trunk = trunk; // (the bole, segment by segment: [from, to, r0, r1], for what is fitted to it)
  return out;
}

// ------------------------------------------------------------------ conifers
// hemlock: flat drooping sprays in tiers, dark and dense, a nodding leader
function hemlock(seed, lod, form) {
  const rnd = mulberry32(seed);
  const BARK = [0.38, 0.3, 0.24], NEED = [0.17, 0.21, 0.12];
  const P = [];
  const H = form === 'open' ? 16 : 20;
  P.push(limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0.1, H * 0.55, 0.05), 0.55, 0.34, lod ? 5 : 7, BARK));
  P.push(limb(new THREE.Vector3(0.1, H * 0.55, 0.05), new THREE.Vector3(0, H, 0), 0.34, 0.06, lod ? 4 : 6, BARK));
  const y0 = form === 'open' ? 1.5 : 6.5;
  const step = lod ? 2.2 : 1.15;
  for (let y = y0; y < H - 0.8; y += step * (0.85 + rnd() * 0.3)) {
    const k = (y - y0) / (H - y0);
    const R = (form === 'open' ? 4.6 : 3.6) * Math.pow(1 - k, 0.85) + 0.6;
    const n = lod ? 4 : 5 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.7 + y;
      const droop = 0.22 + rnd() * 0.18 + (1 - k) * 0.1;
      const ca = Math.cos(a), sa = Math.sin(a);
      const s = new THREE.Vector3(ca * 0.25, y, sa * 0.25);
      const e = new THREE.Vector3(ca * R, y - Math.sin(droop) * R, sa * R);
      P.push(limb(s, e, 0.09 * (0.6 + (1 - k) * 0.6), 0.025, 3, BARK));
      const ns = lod ? 1 : 2;
      for (let j = 0; j < ns; j++) {
        const f = lod ? 0.15 : 0.12 + j * 0.42, sp = s.clone().lerp(e, f);
        const len = R * (lod ? 0.95 : 0.6), wid = len * 0.75;
        P.push(spray(sp, a, len, wid, droop + 0.1, (rnd() - 0.5) * 0.5, NEED, REG.hemlock));
        if (!lod) P.push(spray(sp.clone().add(new THREE.Vector3(0, 0.12, 0)), a + 0.35, len * 0.8, wid * 0.8, droop + 0.2, (rnd() - 0.5) * 0.8, NEED, REG.hemlock));
      }
    }
  }
  const save = LIMBS; LIMBS = null;
  P.push(clump(new THREE.Vector3(0.1, H - 0.2, 0), 0.9, NEED, 0.8, rnd, REG.hemlock));
  LIMBS = save;
  return merge(P, false);
}

// white pine: tall, sparse, horizontal whorls with tufted ends — the forest's skyline
function whitePine(seed, lod, form) {
  const rnd = mulberry32(seed);
  const BARK = [0.36, 0.3, 0.24], NEED = [0.26, 0.3, 0.18];
  const P = [];
  const H = 26;
  P.push(limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0, H * 0.6, 0), 0.6, 0.38, lod ? 5 : 8, BARK));
  P.push(limb(new THREE.Vector3(0, H * 0.6, 0), new THREE.Vector3(0.2, H, 0.1), 0.38, 0.08, lod ? 4 : 6, BARK));
  const y0 = form === 'open' ? 2.8 : 11;
  const whorls = lod ? 4 : (form === 'open' ? 9 : 6);
  for (let w = 0; w < whorls; w++) {
    const y = y0 + (w / whorls) * (H - y0 - 1) + rnd() * 1.2;
    const k = (y - y0) / (H - y0);
    const L = (form === 'open' ? 6.2 : 4.8) * (1 - k * 0.8) + 1.0;
    const n = lod ? 3 : 4 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      if (!lod && rnd() < 0.18) continue; // missing limbs, wind damage
      const a = (i / n) * 6.283 + rnd() * 0.9 + w;
      const dir = new THREE.Vector3(Math.cos(a), 0.12 + rnd() * 0.12, Math.sin(a)).normalize();
      const s = new THREE.Vector3(0, y, 0), e = s.clone().addScaledVector(dir, L);
      e.y += 0.5;
      P.push(limb(s, e, 0.14, 0.05, 4, BARK));
      const save = LIMBS; LIMBS = null;
      const tufts = lod ? 1 : 3;
      for (let t = 0; t < tufts; t++) {
        const pp = s.clone().lerp(e, lod ? 0.75 : 0.45 + t * 0.28);
        P.push(clump(pp, (0.95 + rnd() * 0.4) * (lod ? 1.7 : 1), NEED, 0.42, rnd, REG.pine));
      }
      LIMBS = save;
    }
  }
  const save = LIMBS; LIMBS = null;
  P.push(clump(new THREE.Vector3(0.2, H, 0.1), 1.2, NEED, 0.8, rnd, REG.pine));
  LIMBS = save;
  return merge(P, false);
}

// pitch pine: crooked dry-ridge pine with clumpy tufts and trunk sprouts
function pitchPine(seed, lod, form) {
  const rnd = mulberry32(seed);
  const BARK = [0.38, 0.3, 0.23], NEED = [0.3, 0.32, 0.17];
  const P = [];
  let p = new THREE.Vector3(0, -0.4, 0);
  const pts = [p.clone()];
  const segH = form === 'open' ? 3.2 : 4.6;
  for (let i = 0; i < 3; i++) {
    const q = p.clone().add(new THREE.Vector3((rnd() - 0.5) * 1.6, segH, (rnd() - 0.5) * 1.6));
    P.push(limb(p, q, 0.42 - i * 0.1, 0.32 - i * 0.1, lod ? 5 : 7, BARK));
    p = q; pts.push(q.clone());
  }
  const n = lod ? 4 : 8;
  const lo = form === 'open' ? 1 : 2;
  for (let i = 0; i < n; i++) {
    const base = pts[lo + Math.floor(rnd() * (4 - lo))].clone();
    const d = tilt(UP, 0.7 + rnd() * 0.5, rnd() * 6.28);
    const e = base.clone().addScaledVector(d, 2.5 + rnd() * 2);
    P.push(limb(base, e, 0.14, 0.06, 4, BARK));
    const save = LIMBS; LIMBS = null;
    P.push(clump(e, (1.1 + rnd() * 0.4) * (lod ? 1.3 : 1), NEED, 0.6, rnd, REG.pine));
    if (!lod) P.push(clump(base.clone().lerp(e, 0.55), 0.8, NEED, 0.6, rnd, REG.pine));
    LIMBS = save;
  }
  const save = LIMBS; LIMBS = null;
  P.push(clump(p.clone().add(new THREE.Vector3(0, 0.6, 0)), 1.4, NEED, 0.7, rnd, REG.pine));
  if (!lod) for (let i = 0; i < 4; i++) P.push(clump(new THREE.Vector3((rnd() - 0.5) * 0.5, 2 + rnd() * 5, (rnd() - 0.5) * 0.5), 0.45, NEED, 0.8, rnd, REG.pine));
  LIMBS = save;
  return merge(P, false);
}

// red spruce: a dark narrow spire of bottlebrush branches — the high-summit forest
function spruce(seed, lod, form) {
  const rnd = mulberry32(seed);
  const BARK = [0.36, 0.28, 0.22], NEED = [0.13, 0.17, 0.11];
  const P = [];
  const H = form === 'open' ? 14 : 18;
  P.push(limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0.05, H, 0.05), 0.4, 0.05, lod ? 5 : 7, BARK));
  const y0 = form === 'open' ? 0.9 : 4.5;
  const step = lod ? 1.9 : 0.95;
  for (let y = y0; y < H - 1; y += step * (0.85 + rnd() * 0.3)) {
    const k = (y - y0) / (H - y0);
    const R = (form === 'open' ? 3.0 : 2.4) * Math.pow(1 - k, 0.9) + 0.35;
    const n = lod ? 4 : 5 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.8 + y * 1.7;
      const ca = Math.cos(a), sa = Math.sin(a);
      const s = new THREE.Vector3(ca * 0.15, y, sa * 0.15);
      const e = new THREE.Vector3(ca * R, y - R * 0.12 + 0.15, sa * R);
      P.push(limb(s, e, 0.075 * (0.6 + (1 - k) * 0.6), 0.02, 3, BARK));
      const save = LIMBS; LIMBS = null;
      const nc = lod ? 1 : 2;
      for (let j = 0; j < nc; j++) P.push(clump(s.clone().lerp(e, lod ? 0.6 : 0.4 + j * 0.45), (0.55 + R * 0.12) * (lod ? 1.5 : 1), NEED, 0.6, rnd, REG.spruce));
      LIMBS = save;
    }
  }
  const save = LIMBS; LIMBS = null;
  P.push(clump(new THREE.Vector3(0.05, H - 0.3, 0.05), 0.6, NEED, 1.0, rnd, REG.spruce));
  LIMBS = save;
  return merge(P, false);
}

function snagTree(seed, lod) {
  const rnd = mulberry32(seed);
  const C = [0.6, 0.55, 0.48];
  const P = [];
  const H = 9 + rnd() * 4;
  P.push(limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0.3, H * 0.6, 0), 0.45, 0.3, lod ? 4 : 6, C));
  P.push(limb(new THREE.Vector3(0.3, H * 0.6, 0), new THREE.Vector3(0.1, H, 0.2), 0.3, 0.14, lod ? 4 : 6, C));
  for (let i = 0; i < (lod ? 2 : 6); i++) {
    const y = 3 + rnd() * (H - 4);
    const d = tilt(UP, 0.8 + rnd() * 0.7, rnd() * 6.28);
    const s = new THREE.Vector3(0.15, y, 0);
    P.push(limb(s, s.clone().addScaledVector(d, 1 + rnd() * 2.5), 0.08, 0.02, 4, C));
  }
  if (!lod) for (let i = 0; i < 3; i++) P.push(prep(new THREE.CylinderGeometry(0.28, 0.12, 0.08, 6), [0.7, 0.6, 0.45], M(0.3 + Math.cos(i) * 0.25, 1.5 + i * 1.1, Math.sin(i) * 0.25)));
  return merge(P, false);
}

// --------------------------------------------------------------- far proxies (unit height & radius)
function farProxies() {
  const LEAF = [0.36, 0.33, 0.18], NEED = [0.2, 0.23, 0.14], BARK = [0.32, 0.26, 0.2];
  const out = {};
  // (every trunk runs down below 0, into the slope: the instance stands at the ground at its centre)
  out.farCon = merge([
    prep(new THREE.CylinderGeometry(0.02, 0.04, 0.36, 4), BARK, M(0, 0.07, 0)),
    prep(new THREE.ConeGeometry(1, 0.9, 6), NEED, M(0, 0.6, 0)),
  ]);
  out.farSpire = merge([
    prep(new THREE.CylinderGeometry(0.02, 0.04, 0.36, 4), BARK, M(0, 0.07, 0)),
    prep(new THREE.ConeGeometry(0.85, 0.95, 6), [0.15, 0.18, 0.12], M(0, 0.55, 0)),
  ]);
  out.farPine = merge([
    prep(new THREE.CylinderGeometry(0.015, 0.03, 1.06, 4), BARK, M(0, 0.42, 0)),
    prep(new THREE.IcosahedronGeometry(0.55, 0), NEED, M(0.2, 0.55, 0, 0, 0, 0, 1, 0.35, 1)),
    prep(new THREE.IcosahedronGeometry(0.45, 0), NEED, M(-0.2, 0.75, 0.1, 0, 0, 0, 1, 0.35, 1)),
    prep(new THREE.IcosahedronGeometry(0.3, 0), NEED, M(0, 0.95, 0, 0, 0, 0, 1, 0.5, 1)),
  ]);
  out.farBroad = merge([
    prep(new THREE.CylinderGeometry(0.03, 0.05, 0.56, 4), BARK, M(0, 0.22, 0)),
    prep(jitter(new THREE.IcosahedronGeometry(0.75, 0), 0.25, 3), LEAF, M(0, 0.7, 0, 0, 0, 0, 1.1, 0.55, 1.1)),
    prep(jitter(new THREE.IcosahedronGeometry(0.45, 0), 0.2, 4), LEAF, M(0.3, 0.88, -0.2, 0, 0, 0, 1, 0.6, 1)),
  ]);
  out.farTall = merge([
    prep(new THREE.CylinderGeometry(0.02, 0.04, 0.81, 4), BARK, M(0, 0.345, 0)),
    prep(jitter(new THREE.IcosahedronGeometry(0.6, 0), 0.2, 5), LEAF, M(0, 0.78, 0, 0, 0, 0, 1, 0.45, 1)),
  ]);
  out.farSnag = merge([prep(new THREE.CylinderGeometry(0.03, 0.06, 1.06, 4), [0.55, 0.5, 0.44], M(0, 0.47, 0))]);
  // a bare hardwood at a distance: not a pole but a grey-brown haze of twigs round its limbs
  const TWIG = [0.3, 0.26, 0.22];
  out.farTwig = merge([
    prep(new THREE.CylinderGeometry(0.025, 0.05, 0.62, 4), BARK, M(0, 0.25, 0)),
    prep(jitter(new THREE.IcosahedronGeometry(0.7, 0), 0.28, 8), TWIG, M(0, 0.68, 0, 0, 0, 0, 1.05, 0.6, 1.05)),
    prep(jitter(new THREE.IcosahedronGeometry(0.4, 0), 0.2, 9), TWIG, M(-0.25, 0.9, 0.15, 0, 0, 0, 1, 0.55, 1)),
  ]);
  return out;
}

// --------------------------------------------------------------- understory
function rhodo() {
  const rnd = mulberry32(61);
  const P = [];
  const C = [0.14, 0.19, 0.1];
  for (let i = 0; i < 9; i++) {
    const a = i * 0.9 + rnd(), r = 0.3 + rnd() * 1.2;
    const top = new THREE.Vector3(Math.cos(a) * r, 1.0 + rnd() * 1.6, Math.sin(a) * r);
    const mid = new THREE.Vector3(Math.cos(a + 0.4) * r * 0.5, top.y * 0.45, Math.sin(a + 0.4) * r * 0.5);
    P.push(limb(new THREE.Vector3(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15), mid, 0.06, 0.045, 3, [0.36, 0.29, 0.22]));
    P.push(limb(mid, top, 0.045, 0.025, 3, [0.36, 0.29, 0.22]));
    P.push(clump(top, 0.62 + rnd() * 0.25, C, 0.45, rnd, REG.ovate));
    P.push(clump(mid.clone().lerp(top, 0.6).add(new THREE.Vector3(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3)), 0.45, C, 0.45, rnd, REG.ovate));
    if (i % 2 === 0) P.push(clump(top.clone().add(new THREE.Vector3(0, 0.25, 0)), 0.26, BLOOM_SUMMER, 0.8, rnd, REG.ovate, 0.02));
  }
  return merge(P, false);
}
// mountain laurel: a dense, rounded, small-leaved evergreen shrub on twisting stems
function laurelShrub() {
  const rnd = mulberry32(67);
  const P = [];
  for (let i = 0; i < 10; i++) {
    const a = i * 0.7 + rnd(), r = 0.2 + rnd() * 0.75;
    const top = new THREE.Vector3(Math.cos(a) * r, 0.7 + rnd() * 0.8, Math.sin(a) * r);
    const mid = new THREE.Vector3(Math.cos(a + 0.6) * r * 0.4, top.y * 0.5, Math.sin(a + 0.6) * r * 0.4);
    P.push(limb(new THREE.Vector3(0, 0, 0), mid, 0.045, 0.035, 3, [0.4, 0.32, 0.24]));
    P.push(limb(mid, top, 0.035, 0.02, 3, [0.4, 0.32, 0.24]));
    P.push(clump(top, 0.42 + rnd() * 0.2, [0.24, 0.27, 0.15], 0.75, rnd, REG.ovate));
    if (i % 2 === 1) P.push(clump(top.clone().add(new THREE.Vector3(0, 0.18, 0)), 0.22, BLOOM_SPRING, 0.8, rnd, REG.ovate, 0.02));
  }
  return merge(P, false);
}
function blueberry() {
  const rnd = mulberry32(71);
  const P = [];
  for (let i = 0; i < 9; i++) {
    const a = rnd() * 6.28, r = rnd() * 0.7;
    P.push(clump(new THREE.Vector3(Math.cos(a) * r, 0.25 + rnd() * 0.25, Math.sin(a) * r), 0.24 + rnd() * 0.12, [0.45, 0.24, 0.15], 0.7, rnd, REG.ovate));
  }
  return merge(P, false);
}
// a huckleberry / blackcap bush you can pick from: twiggy stems, small leaves, clusters of dark fruit
function berryShrub() {
  const rnd = mulberry32(79);
  const P = [];
  const STEM = [0.4, 0.27, 0.22], LEAF = [0.33, 0.37, 0.17], FRUIT = [0.32, 0.07, 0.14], RIPE = [0.62, 0.1, 0.12];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.283 + rnd() * 0.5, out = 0.25 + rnd() * 0.45, hgt = 0.55 + rnd() * 0.45;
    const base = new THREE.Vector3(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08);
    const mid = new THREE.Vector3(Math.cos(a) * out * 0.5, hgt * 0.6, Math.sin(a) * out * 0.5);
    const tip = new THREE.Vector3(Math.cos(a) * out, hgt, Math.sin(a) * out);
    P.push(limb(base, mid, 0.014, 0.01, 3, STEM), limb(mid, tip, 0.01, 0.006, 3, STEM));
    P.push(clump(tip, 0.24 + rnd() * 0.08, LEAF, 0.7, rnd, REG.ovate));
    P.push(clump(mid.clone().lerp(tip, 0.4), 0.2, LEAF, 0.7, rnd, REG.ovate));
    // fruit hangs in little clusters below the leaves at the outer edge
    for (let k = 0; k < 4; k++) {
      const q = tip.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.22, -0.08 - rnd() * 0.12, (rnd() - 0.5) * 0.22));
      P.push(prep(new THREE.IcosahedronGeometry(0.026 + rnd() * 0.01, 0), rnd() < 0.7 ? FRUIT : RIPE, M(q.x, q.y, q.z), 0.1));
    }
  }
  return merge(P, false);
}

// river cane (Arundinaria): a native bamboo that once grew in brakes miles long on the bottomlands
function cane() {
  const rnd = mulberry32(181);
  const P = [];
  const STEM = [0.5, 0.48, 0.3], LEAF = [0.32, 0.38, 0.17];
  for (let i = 0; i < 14; i++) {
    const x = (rnd() - 0.5) * 1.2, z = (rnd() - 0.5) * 1.2, h = 1.7 + rnd() * 1.1, lean = (rnd() - 0.5) * 0.35;
    const top = new THREE.Vector3(x + lean, h, z + (rnd() - 0.5) * 0.3);
    P.push(limb(new THREE.Vector3(x, 0, z), top, 0.014, 0.008, 3, STEM));
    for (let k = 0; k < 3; k++) {
      const t = 0.55 + k * 0.17, q = new THREE.Vector3(x, 0, z).lerp(top, t);
      P.push(frond(q.x, q.y, q.z, rnd() * 6.28, 0.45 + rnd() * 0.2, 0.9, 0.15, 0.5, 0.25, LEAF, REG.grass, 0.15));
    }
  }
  return merge(P, false);
}

// blackberry brambles: arching canes that colonise every gap and field edge
function bramble() {
  const rnd = mulberry32(73);
  const P = [];
  const CANE = [0.42, 0.24, 0.2], LEAF = [0.32, 0.35, 0.16];
  for (let i = 0; i < 9; i++) {
    const a = rnd() * 6.28, out = 1.0 + rnd() * 0.9, hgt = 0.8 + rnd() * 0.6;
    const p0 = new THREE.Vector3(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2);
    const p1 = new THREE.Vector3(Math.cos(a) * out * 0.4, hgt, Math.sin(a) * out * 0.4);
    const p2 = new THREE.Vector3(Math.cos(a) * out, hgt * 0.75, Math.sin(a) * out);
    const p3 = new THREE.Vector3(Math.cos(a) * out * 1.3, 0.15, Math.sin(a) * out * 1.3);
    P.push(limb(p0, p1, 0.016, 0.013, 3, CANE), limb(p1, p2, 0.013, 0.01, 3, CANE), limb(p2, p3, 0.01, 0.007, 3, CANE));
    for (const q of [p1.clone().lerp(p2, 0.3), p2, p1.clone().lerp(p0, 0.3)]) P.push(clump(q, 0.3 + rnd() * 0.1, LEAF, 0.6, rnd, REG.maple));
  }
  return merge(P, false);
}

// --------------------------------------------------------------- herb layer
function fernRosette(seed, n, len, reach, rise, tip, w, col) {
  const rnd = mulberry32(seed);
  const P = [];
  for (let f = 0; f < n; f++) {
    const a = (f / n) * 6.283 + rnd() * 0.4, l = len * (0.75 + rnd() * 0.4);
    P.push(frond((rnd() - 0.5) * 0.08, 0, (rnd() - 0.5) * 0.08, a, l, reach, rise * (0.8 + rnd() * 0.4), tip, w * l, col, REG.fern));
  }
  return merge(P, false);
}
function grassTuft() {
  const rnd = mulberry32(91);
  const P = [];
  for (let k = 0; k < 4; k++) {
    const g = new THREE.PlaneGeometry(1.0, 0.75, 1, 2);
    remapUV(g, REG.grass);
    g.translate(0, 0.37, 0);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) if (pa.getY(i) > 0.5) pa.setX(i, pa.getX(i) * 1.25);
    g.rotateX((rnd() - 0.5) * 0.35);
    g.rotateY(k * 0.8 + rnd() * 0.3);
    g.translate((rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3);
    const na = g.attributes.normal;
    for (let i = 0; i < na.count; i++) na.setXYZ(i, 0, 1, 0);
    P.push(prep(g, [0.46, 0.43, 0.22], null, 0.2, true));
  }
  return merge(P, false);
}
// mayapple: colonies of green umbrellas on the cove floor
function mayapple() {
  const rnd = mulberry32(141);
  const P = [];
  const LEAF = [0.36, 0.42, 0.17];
  for (let i = 0; i < 9; i++) {
    const x = (rnd() - 0.5) * 1.6, z = (rnd() - 0.5) * 1.6, h = 0.28 + rnd() * 0.18, R = 0.17 + rnd() * 0.07;
    P.push(prep(new THREE.CylinderGeometry(0.008, 0.011, h, 3), [0.45, 0.45, 0.25], M(x, h / 2, z)));
    const pos = [], n = 10, rot = rnd() * 6.28;
    for (let k = 0; k < n; k++) {
      const t0 = rot + (k / n) * 6.283, t1 = rot + ((k + 1) / n) * 6.283;
      const r0 = R * (0.62 + 0.38 * Math.abs(Math.cos(t0 * 2.5))), r1 = R * (0.62 + 0.38 * Math.abs(Math.cos(t1 * 2.5)));
      pos.push(x, h + 0.02, z, x + Math.cos(t1) * r1, h - r1 * 0.35, z + Math.sin(t1) * r1, x + Math.cos(t0) * r0, h - r0 * 0.35, z + Math.sin(t0) * r0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    P.push(prep(g, LEAF, null, 0.12));
  }
  return merge(P, false);
}
// trillium: three leaves, three white petals — the cove floor in April
function trillium() {
  const rnd = mulberry32(151);
  const P = [];
  for (let i = 0; i < 6; i++) {
    const x = (rnd() - 0.5) * 0.9, z = (rnd() - 0.5) * 0.9, h = 0.2 + rnd() * 0.1, yaw = rnd() * 6.28;
    P.push(prep(new THREE.CylinderGeometry(0.006, 0.008, h, 3), [0.4, 0.42, 0.24], M(x, h / 2, z)));
    for (let k = 0; k < 3; k++) {
      const a = yaw + k * 2.094;
      P.push(prep(new THREE.SphereGeometry(0.075, 6, 3), [0.3, 0.38, 0.16], M(x + Math.cos(a) * 0.08, h, z + Math.sin(a) * 0.08, 0, -a, -0.15, 1.5, 0.12, 0.75), 0.08));
      const b = a + 1.047;
      P.push(prep(new THREE.SphereGeometry(0.035, 5, 3), [0.96, 0.95, 0.9], M(x + Math.cos(b) * 0.035, h + 0.06, z + Math.sin(b) * 0.035, 0, -b, 0.5, 1.4, 0.2, 0.7), 0.04));
    }
  }
  return merge(P, false);
}
function goldenrod() {
  const rnd = mulberry32(91);
  const P = [];
  for (let i = 0; i < 6; i++) {
    const x = (rnd() - 0.5) * 0.5, z = (rnd() - 0.5) * 0.5, h = 0.8 + rnd() * 0.5;
    P.push(limb(new THREE.Vector3(x, 0, z), new THREE.Vector3(x + (rnd() - 0.5) * 0.15, h, z), 0.015, 0.01, 3, [0.4, 0.42, 0.2]));
    const pl = new THREE.ConeGeometry(0.09, 0.32, 5); pl.translate(0, 0.16, 0);
    P.push(prep(pl, [0.95, 0.78, 0.28], M(x, h - 0.05, z, (rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6), 0.15));
  }
  return merge(P, false);
}
function aster() {
  const rnd = mulberry32(97);
  const P = [];
  P.push(clump(new THREE.Vector3(0, 0.15, 0), 0.28, [0.34, 0.36, 0.18], 0.7, rnd, REG.ovate));
  for (let i = 0; i < 12; i++) {
    const a = rnd() * 6.28, r = rnd() * 0.3;
    P.push(prep(new THREE.IcosahedronGeometry(0.04, 0), [0.92, 0.88, 0.8], M(Math.cos(a) * r, 0.3 + rnd() * 0.12, Math.sin(a) * r)));
  }
  return merge(P, false);
}
function reeds() {
  const rnd = mulberry32(101);
  const pos = [];
  for (let b = 0; b < 14; b++) {
    const a = rnd() * 6.28, r = rnd() * 0.45, h = 1.1 + rnd() * 0.8;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, la = rnd() * 6.28, lean = rnd() * 0.3, w = 0.035;
    const px = Math.cos(la + 1.57) * w, pz = Math.sin(la + 1.57) * w;
    pos.push(x - px, 0, z - pz, x + px, 0, z + pz, x + Math.cos(la) * lean, h, z + Math.sin(la) * lean);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const P = [prep(g, [0.46, 0.44, 0.24], null, 0.25)];
  for (let i = 0; i < 3; i++) {
    const x = (rnd() - 0.5) * 0.6, z = (rnd() - 0.5) * 0.6, h = 1.3 + rnd() * 0.4;
    P.push(prep(new THREE.CylinderGeometry(0.01, 0.01, h, 3), [0.4, 0.4, 0.22], M(x, h / 2, z)));
    P.push(prep(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 5), [0.26, 0.17, 0.1], M(x, h - 0.12, z)));
  }
  return merge(P, false);
}
function moss() {
  const g = new THREE.CircleGeometry(1, 9);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); const d = Math.hypot(x, z); p.setY(i, (1 - d) * 0.08); }
  jitter(g, 0.25, 9, 0.02);
  return merge([prep(g, [0.24, 0.28, 0.13], null, 0.2)]);
}
function branchfall() {
  const rnd = mulberry32(113);
  const P = [];
  for (let i = 0; i < 3; i++) {
    const a = rnd() * 6.28, L = 0.8 + rnd() * 1.4;
    const s = new THREE.Vector3((rnd() - 0.5) * 0.6, 0.05, (rnd() - 0.5) * 0.6);
    const e = s.clone().add(new THREE.Vector3(Math.cos(a) * L, 0.02, Math.sin(a) * L));
    P.push(limb(s, e, 0.05, 0.02, 4, [0.46, 0.37, 0.28]));
    const m = s.clone().lerp(e, 0.5);
    P.push(limb(m, m.clone().add(new THREE.Vector3(Math.cos(a + 0.8) * 0.4, 0.15, Math.sin(a + 0.8) * 0.4)), 0.02, 0.01, 3, [0.46, 0.37, 0.28]));
  }
  return merge(P, false);
}
function pebbles() {
  const rnd = mulberry32(127);
  const P = [];
  for (let i = 0; i < 7; i++) {
    P.push(prep(jitter(new THREE.DodecahedronGeometry(0.08 + rnd() * 0.12, 0), 0.04, i), [0.55, 0.52, 0.48], M((rnd() - 0.5) * 1.2, 0.03, (rnd() - 0.5) * 1.2, 0, rnd() * 3, 0, 1, 0.6, 1), 0.2));
  }
  return merge(P, false);
}
function rockG(mossy) {
  const g = prep(new THREE.IcosahedronGeometry(1, 1), [0.5, 0.48, 0.44], null, 0.15);
  jitter(g, 0.45, 13);
  if (mossy) mossify(g, 1, [0.26, 0.31, 0.13], 5);
  return merge([g]);
}
function outcrop() {
  const rnd = mulberry32(131);
  const P = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.DodecahedronGeometry(1, 0);
    jitter(g, 0.35, 40 + i);
    P.push(prep(g, [0.52, 0.5, 0.45], M((rnd() - 0.5) * 1.6, 0.3 + i * 0.35, (rnd() - 0.5) * 1.6, (rnd() - 0.5) * 0.4, rnd() * 3, (rnd() - 0.5) * 0.3, 1.6 + rnd() * 0.6, 0.55, 1.2 + rnd() * 0.4), 0.18));
  }
  const g = merge(P, false);
  mossify(g, 0.55, [0.36, 0.38, 0.22], 7); // lichen and moss on the ledges
  return g;
}
function mossyLog() {
  const g = log();
  const n = g.toNonIndexed ? (g.index ? g.toNonIndexed() : g) : g;
  mossify(n, 0.9, [0.26, 0.31, 0.13], 11);
  return n;
}
// a windthrown tree: the root plate stood on edge with its soil, the trunk lying out along +x
function windthrow() {
  const rnd = mulberry32(161);
  const P = [];
  const SOIL = [0.34, 0.26, 0.18], ROOT = [0.42, 0.33, 0.24], BARK = [0.4, 0.32, 0.24];
  const plate = new THREE.CylinderGeometry(1.7, 1.5, 0.5, 11, 1);
  jitter(plate, 0.35, 17);
  P.push(prep(plate, SOIL, M(0, 1.25, 0, 0, 0, Math.PI / 2), 0.15));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.283 + rnd() * 0.4;
    const s = new THREE.Vector3(-0.2, 1.25 + Math.sin(a) * 1.2, Math.cos(a) * 1.2);
    const e = s.clone().add(new THREE.Vector3(-0.3 - rnd() * 0.6, Math.sin(a) * (0.5 + rnd() * 0.7), Math.cos(a) * (0.5 + rnd() * 0.7)));
    P.push(limb(s, e, 0.07, 0.02, 3, ROOT));
  }
  // the trunk, broken off at the top, with a few snapped limbs
  P.push(limb(new THREE.Vector3(0.1, 0.9, 0), new THREE.Vector3(11, 0.45, 0.3), 0.42, 0.28, 8, BARK));
  for (let i = 0; i < 4; i++) {
    const x = 4 + i * 1.8, a = rnd() * 6.28;
    P.push(limb(new THREE.Vector3(x, 0.75 - x * 0.03, 0.1), new THREE.Vector3(x + 0.6, 0.75 + Math.sin(a) * 0.9 + 0.5, Math.cos(a) * 1.1), 0.08, 0.04, 4, BARK));
  }
  const g = merge(P, false);
  mossify(g, 0.75, [0.26, 0.31, 0.13], 19);
  return g;
}

// ------------------------------------------------------------------ the land's history
// broomsedge: the tawny bunchgrass of worn-out fields, knee to waist high
function broomsedge() {
  const rnd = mulberry32(97);
  const P = [];
  for (let k = 0; k < 6; k++) {
    const g = new THREE.PlaneGeometry(0.55, 1.05, 1, 3);
    remapUV(g, REG.grass);
    g.translate(0, 0.52, 0);
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); pa.setX(i, pa.getX(i) * (0.35 + y * 0.6)); pa.setZ(i, pa.getZ(i) + y * y * 0.12); }
    g.rotateY(k * 1.05 + rnd() * 0.4);
    g.translate((rnd() - 0.5) * 0.18, 0, (rnd() - 0.5) * 0.18);
    const na = g.attributes.normal; for (let i = 0; i < na.count; i++) na.setXYZ(i, 0, 1, 0);
    P.push(prep(g, [0.64, 0.43, 0.31], null, 0.15, true)); // (tawny: kept out of the leaf tint, which would turn it scarlet in autumn)
  }
  return merge(P, false);
}
// staghorn sumac: a clonal thicket of crooked stems forking at the top into spreading compound leaves,
// the upright dark-red fruit cones standing on into winter
function sumac(bare) {
  const rnd = mulberry32(103);
  const P = [], STEM = [0.42, 0.35, 0.27], LEAF = [0.4, 0.4, 0.17], FRUIT = [0.5, 0.13, 0.09];
  for (let i = 0; i < 6; i++) {
    const a = rnd() * 6.28, r = 0.2 + rnd() * 1.1, H = 1.4 + rnd() * 1.6;
    const base = new THREE.Vector3(Math.cos(a) * r, -0.1, Math.sin(a) * r);
    const mid = base.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.4, H * 0.6, (rnd() - 0.5) * 0.4));
    P.push(limb(base, mid, 0.05, 0.04, 4, STEM));
    for (let k = 0; k < 3; k++) {
      const d = tilt(UP, 0.7 + rnd() * 0.4, k * 2.1 + rnd());
      const tip = mid.clone().addScaledVector(d, H * 0.4 + rnd() * 0.3);
      P.push(limb(mid, tip, 0.035, 0.018, 3, STEM));
      if (!bare) for (let f = 0; f < 3; f++) P.push(spray(tip, k * 2.1 + f * 2.1 + rnd(), 0.75, 0.32, 0.25, 0.2, LEAF, REG.fern));
      if (k === 0 || rnd() < 0.4) P.push(prep(new THREE.ConeGeometry(0.06, 0.2, 5), FRUIT, M(tip.x, tip.y + 0.1, tip.z), 0.1));
    }
  }
  return merge(P, false);
}
// eastern red cedar: the first tree into an old field: a dense dark spire, shreddy red-brown bark
function cedar() {
  const rnd = mulberry32(107);
  const P = [], N = [0.16, 0.19, 0.13];
  P.push(limb(new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0.05, 4.8, 0.02), 0.13, 0.04, 5, [0.42, 0.26, 0.18]));
  for (let i = 0; i < 16; i++) {
    const t = i / 15, y = 0.5 + t * 4.6, r = (1 - t) * 0.95 + 0.18, a = i * 2.39996;
    P.push(clump(new THREE.Vector3(Math.cos(a) * r * 0.45, y, Math.sin(a) * r * 0.45), r * 0.8 + 0.2, N, 1.0, rnd, REG.hemlock, 0.1));
  }
  return merge(P, false);
}
// a barbed-wire fence gone to ruin: a leaning locust post, and (fencewire) its three strands sagging
// away 3 m along +x to the next post
function fencePost(wire) {
  const rnd = mulberry32(wire ? 109 : 113);
  const P = [], POST = [0.5, 0.47, 0.42], WIRE = [0.24, 0.2, 0.17];
  P.push(limb(new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0.05, 1.25, 0.04), 0.075, 0.06, 5, POST, 0.2));
  if (wire) for (const h of [0.45, 0.8, 1.1]) {
    const sag = 0.08 + rnd() * 0.12, pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push(new THREE.Vector3(t * 3, h - Math.sin(t * Math.PI) * sag - t * 0.05, 0.07 + (rnd() - 0.5) * 0.02)); }
    for (let k = 0; k < 6; k++) P.push(limb(pts[k], pts[k + 1], 0.006, 0.006, 3, WIRE, 0.1));
  }
  return merge(P, false);
}
// a big stump from the logging, ninety years on: sawn flat, the notches where the fallers' springboards
// went, the heart rotted out, moss over the top
function oldStump() {
  const P = [], BARK = [0.33, 0.27, 0.2], WOOD = [0.48, 0.38, 0.27], ROT = [0.36, 0.25, 0.16];
  const g = new THREE.CylinderGeometry(0.78, 1.0, 1.1, 11, 2);
  P.push(prep(g, BARK, M(0, 0.4, 0), 0.18));
  P.push(prep(new THREE.CylinderGeometry(0.72, 0.76, 0.06, 11), WOOD, M(0, 0.97, 0), 0.25));
  P.push(prep(new THREE.CylinderGeometry(0.34, 0.24, 0.18, 8, 1, true), ROT, M(0, 0.95, 0), 0.2));
  for (const a of [0.3, 2.9]) P.push(prep(new THREE.BoxGeometry(0.22, 0.1, 0.3), [0.12, 0.1, 0.08], M(Math.cos(a) * 0.8, 0.55, Math.sin(a) * 0.8, 0, -a, 0), 0.05));
  for (let i = 0; i < 5; i++) { const a = i * 1.3; P.push(limb(new THREE.Vector3(Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9), new THREE.Vector3(Math.cos(a) * 1.55, -0.25, Math.sin(a) * 1.55), 0.14, 0.06, 4, BARK)); }
  const m = merge(P, false);
  jitter(m, 0.07, 29);
  mossify(m, 0.55, [0.26, 0.31, 0.13], 31);
  return m;
}
// American chestnut, killed by the blight: a tall silvered stem with its top broken out, a few stubs
function chestnutSnag(seed, lod) {
  const rnd = mulberry32(seed);
  const C = [0.66, 0.64, 0.6], P = [];
  const H = 11 + rnd() * 3;
  let a = new THREE.Vector3(0, -0.4, 0);
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Vector3((rnd() - 0.5) * 0.4, H * (i + 1) / 3, (rnd() - 0.5) * 0.4);
    P.push(limb(a, b, 0.62 - i * 0.14, 0.48 - i * 0.14, lod ? 5 : 7, C, 0.12));
    a = b;
  }
  for (let i = 0; i < (lod ? 2 : 5); i++) {
    const y = 4 + rnd() * (H - 5), d = tilt(UP, 0.9 + rnd() * 0.5, rnd() * 6.28), s = new THREE.Vector3(0, y, 0);
    P.push(limb(s, s.clone().addScaledVector(d, 0.8 + rnd() * 2.2), 0.14, 0.06, 4, C, 0.12));
  }
  if (!lod) { // the splintered top
    for (let k = 0; k < 4; k++) { const ang = k * 1.6; P.push(limb(new THREE.Vector3(Math.cos(ang) * 0.12, H - 0.1, Math.sin(ang) * 0.12), new THREE.Vector3(Math.cos(ang) * 0.18, H + 0.6 + rnd() * 0.8, Math.sin(ang) * 0.18), 0.08, 0.01, 3, [0.72, 0.68, 0.6])); }
  }
  return merge(P, false);
}

// ------------------------------------------------------------------ animal sign
// a buck rub: a sapling with its bark scraped off from knee to chest height, shreds hanging, the top broken
function buckRub() {
  const rnd = mulberry32(127);
  const P = [], BARK = [0.38, 0.31, 0.23], RAW = [0.86, 0.74, 0.5];
  const pts = [0, 0.35, 0.7, 1.05, 1.5, 2.0].map((y, i) => new THREE.Vector3(i * 0.02, y - 0.1, i * 0.015));
  for (let i = 0; i < pts.length - 1; i++) P.push(limb(pts[i], pts[i + 1], 0.04 - i * 0.004, 0.036 - i * 0.004, 5, i >= 1 && i <= 2 ? RAW : BARK, 0.08));
  for (let k = 0; k < 7; k++) { const y = 0.3 + rnd() * 0.75, a = rnd() * 6.28, s = new THREE.Vector3(Math.cos(a) * 0.04, y, Math.sin(a) * 0.04); P.push(limb(s, s.clone().add(new THREE.Vector3(Math.cos(a) * 0.05, -0.12 - rnd() * 0.1, Math.sin(a) * 0.05)), 0.01, 0.003, 3, BARK)); }
  const top = pts[5], br = top.clone().add(new THREE.Vector3(0.45, -0.25, 0.1));
  P.push(limb(top, br, 0.02, 0.012, 3, BARK));
  P.push(clump(br, 0.28, [0.42, 0.42, 0.2], 0.6, rnd, REG.ovate));
  P.push(clump(top.clone().add(new THREE.Vector3(-0.05, -0.2, 0)), 0.22, [0.42, 0.42, 0.2], 0.6, rnd, REG.ovate));
  return merge(P, false);
}
// a scrape: a pawed oval of bare dark earth, leaves kicked back off it, a licking branch arched over it
function scrape() {
  const rnd = mulberry32(131);
  const P = [], SOIL = [0.24, 0.17, 0.11], LEAF = [0.52, 0.38, 0.22];
  const d = new THREE.CircleGeometry(0.55, 12); d.rotateX(-Math.PI / 2); d.scale(1.4, 1, 1);
  P.push(prep(d, SOIL, M(0, 0.03, 0), 0.12));
  for (let i = 0; i < 18; i++) { const a = rnd() * 6.28, r = 0.75 + rnd() * 0.3; const q = new THREE.PlaneGeometry(0.1, 0.07); q.rotateX(-Math.PI / 2 + (rnd() - 0.5) * 0.5); q.rotateY(rnd() * 6.28); P.push(prep(q, LEAF, M(Math.cos(a) * r * 1.3, 0.05 + rnd() * 0.05, Math.sin(a) * r), 0.2)); }
  const b0 = new THREE.Vector3(-1.4, 0, 0.2), b1 = new THREE.Vector3(-0.7, 1.6, 0.1), b2 = new THREE.Vector3(0.15, 1.35, 0);
  P.push(limb(b0, b1, 0.04, 0.025, 4, [0.38, 0.31, 0.23]), limb(b1, b2, 0.025, 0.01, 3, [0.62, 0.5, 0.36]));
  return merge(P, false);
}
// a turkey flock's scratchings: the leaves thrown back in heaps behind V-shaped bare spots, across a few metres
function scratching() {
  const rnd = mulberry32(137);
  const P = [], SOIL = [0.27, 0.19, 0.12], LEAF = [0.54, 0.4, 0.24];
  for (let i = 0; i < 9; i++) {
    const x = (rnd() - 0.5) * 3.2, z = (rnd() - 0.5) * 3.2, a = rnd() * 6.28;
    const d = new THREE.CircleGeometry(0.22, 7); d.rotateX(-Math.PI / 2); d.scale(1.5, 1, 0.8); d.rotateY(a);
    P.push(prep(d, SOIL, M(x, 0.03, z), 0.15));
    const heap = new THREE.SphereGeometry(0.18, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2); heap.scale(1.3, 0.35, 0.8); heap.rotateY(a);
    P.push(prep(heap, LEAF, M(x - Math.cos(a) * 0.38, 0, z + Math.sin(a) * 0.38), 0.2));
  }
  return merge(P, false);
}
// a rotten log a bear has torn open for grubs: split, rolled apart, punky red-brown heart and chunks about
function tornLog() {
  const rnd = mulberry32(139);
  const P = [], BARK = [0.3, 0.24, 0.18], PUNK = [0.58, 0.36, 0.2];
  for (const [s, rot] of [[-1, 0.5], [1, -0.4]]) {
    const g = new THREE.CylinderGeometry(0.34, 0.37, 3.6, 9, 1, true, 0, Math.PI); g.rotateZ(Math.PI / 2);
    P.push(prep(g, BARK, M(0.1 * s, 0.25, s * 0.45, rot, s * 0.12, 0), 0.15));
    const f = new THREE.PlaneGeometry(3.5, 0.62); f.rotateX(-Math.PI / 2);
    P.push(prep(f, PUNK, M(0.1 * s, 0.25, s * 0.45, rot, s * 0.12, 0), 0.25));
  }
  for (let i = 0; i < 10; i++) P.push(prep(new THREE.BoxGeometry(0.15 + rnd() * 0.2, 0.08 + rnd() * 0.1, 0.12 + rnd() * 0.15), rnd() < 0.5 ? PUNK : BARK, M((rnd() - 0.5) * 4, 0.05, (rnd() - 0.5) * 2.6, rnd(), rnd() * 3, rnd()), 0.2));
  const m = merge(P, false); jitter(m, 0.05, 41);
  return m;
}
// beaver work: a stump gnawed to a point, pale and fresh, chips scattered round it
function beaverStump() {
  const rnd = mulberry32(149);
  const P = [], BARK = [0.34, 0.28, 0.21], RAW = [0.82, 0.7, 0.48];
  P.push(prep(new THREE.CylinderGeometry(0.15, 0.17, 0.3, 8), BARK, M(0, 0.15, 0), 0.12));
  P.push(prep(new THREE.ConeGeometry(0.15, 0.24, 8), RAW, M(0.02, 0.42, 0), 0.1));
  for (let i = 0; i < 24; i++) { const a = rnd() * 6.28, r = 0.2 + rnd() * 0.7; P.push(prep(new THREE.BoxGeometry(0.05, 0.012, 0.035), RAW, M(Math.cos(a) * r, 0.02, Math.sin(a) * r, 0, rnd() * 3, 0), 0.15)); }
  return merge(P, false);
}
// a sapling a beaver has felled toward the water: its gnawed point, a few limbs peeled white
function beaverLog() {
  const rnd = mulberry32(151);
  const P = [], BARK = [0.38, 0.32, 0.25], RAW = [0.86, 0.76, 0.56];
  P.push(limb(new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(3.4, 0.1, 0.1), 0.12, 0.06, 6, BARK));
  const pt = new THREE.ConeGeometry(0.12, 0.22, 7); pt.rotateZ(Math.PI / 2);
  P.push(prep(pt, RAW, M(-0.11, 0.12, 0), 0.1));
  for (let i = 0; i < 4; i++) { const x = 1.2 + i * 0.6, a = rnd() * 6.28; P.push(limb(new THREE.Vector3(x, 0.14, 0), new THREE.Vector3(x + 0.6, 0.14 + Math.sin(a) * 0.4 + 0.2, Math.cos(a) * 0.6), 0.03, 0.015, 3, rnd() < 0.5 ? RAW : BARK)); }
  return merge(P, false);
}
// claw marks: a black bear's climbing scars, healed dark into the smooth grey bark of a beech. Built onto
// the beech's own trunk (its surface measured from the tree model), so they sit on it at any size.
function bearClaws(tree) {
  const T = tree.userData.trunk, rnd = mulberry32(157), P = [], DARK = [0.07, 0.065, 0.06];
  // the bole at height y: its centre and radius (the cylinder of the segment it falls in; a limb() is
  // a 7-sided prism, so the flats lie at r·cos(π/7) and the scars stand just off the corners' circle)
  const at = (y) => { for (const [a, b, r0, r1] of T) if (y >= a.y && y <= b.y) { const f = (y - a.y) / (b.y - a.y); return { cx: a.x + (b.x - a.x) * f, cz: a.z + (b.z - a.z) * f, r: r0 + (r1 - r0) * f }; } const [a, b, , r1] = T[T.length - 1]; return { cx: b.x, cz: b.z, r: r1 }; };
  for (let g = 0; g < 6; g++) {
    const a0 = rnd() * 6.28, y0 = 1.2 + rnd() * 2.0, len = 0.25 + rnd() * 0.2;
    for (let k = 0; k < 4; k++) {
      const pts = [];
      // (on the prism's face: CylinderGeometry puts its corners at x = r·sin θ, z = r·cos θ, θ = k·2π/7)
      const face = (a, r) => { const S = 2 * Math.PI / 7, psi = (((Math.PI / 2 - a) % S) + S) % S; return r * Math.cos(Math.PI / 7) / Math.cos(psi - Math.PI / 7); };
      for (let t = 0; t <= 4; t++) { const f = t / 4, y = y0 + f * len, B = at(y), a = a0 + (k - 1.5) * 0.07 / Math.max(0.2, B.r) + f * 0.05, r = face(a, B.r) * 1.01 + 0.004; pts.push(new THREE.Vector3(B.cx + Math.cos(a) * r, y, B.cz + Math.sin(a) * r)); }
      for (let t = 0; t < 4; t++) {
        const q0 = pts[t], q1 = pts[t + 1], a = Math.atan2(q0.z, q0.x), side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.01);
        const g2 = new THREE.BufferGeometry();
        g2.setAttribute('position', new THREE.Float32BufferAttribute([q0.x - side.x, q0.y, q0.z - side.z, q1.x + side.x, q1.y, q1.z + side.z, q0.x + side.x, q0.y, q0.z + side.z, q0.x - side.x, q0.y, q0.z - side.z, q1.x - side.x, q1.y, q1.z - side.z, q1.x + side.x, q1.y, q1.z + side.z], 3));
        P.push(prep(g2, DARK, null, 0.1));
      }
    }
  }
  return merge(P, false);
}

// ------------------------------------------------------------------ after a flood
// a wrack line: the drift a flood leaves along its highest reach: sticks, leaves and grass in a tangle, 3 m along +x
function wrack() {
  const rnd = mulberry32(163);
  const P = [], MAT = [0.24, 0.18, 0.12], STICK = [0.52, 0.46, 0.38], GRASS = [0.6, 0.52, 0.36];
  const m = new THREE.PlaneGeometry(3.2, 0.8, 6, 1); m.rotateX(-Math.PI / 2);
  const pa = m.attributes.position; for (let i = 0; i < pa.count; i++) pa.setZ(i, pa.getZ(i) * (0.4 + rnd()) + Math.sin(pa.getX(i) * 1.3) * 0.12);
  P.push(prep(m, MAT, M(0, 0.04, 0), 0.25));
  for (let i = 0; i < 28; i++) { const x = (rnd() - 0.5) * 3, z = (rnd() - 0.5) * 0.6, a = (rnd() - 0.5) * 0.9; P.push(limb(new THREE.Vector3(x, 0.05, z), new THREE.Vector3(x + Math.cos(a) * (0.3 + rnd() * 0.9), 0.07 + rnd() * 0.12, z + Math.sin(a) * 0.5), 0.022, 0.009, 3, STICK)); }
  // dead grass and leaves combed flat in the direction the water ran
  for (let i = 0; i < 8; i++) { const h = new THREE.SphereGeometry(0.22, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2); h.scale(2.2, 0.35, 0.8); P.push(prep(h, rnd() < 0.5 ? GRASS : MAT, M((rnd() - 0.5) * 2.8, 0, (rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.3, 0), 0.25)); }
  return merge(P, false);
}
// a logjam: trunks a flood brought down, piled crosswise on a bar or against a snag, a root wad among them
function logjam() {
  const rnd = mulberry32(167);
  const P = [], WOOD = [0.52, 0.46, 0.38], BARK = [0.34, 0.28, 0.21];
  for (let i = 0; i < 8; i++) {
    const a = (rnd() - 0.5) * 1.4 + (i % 2) * 0.5, L = 3 + rnd() * 4, x = (rnd() - 0.5) * 3, z = (rnd() - 0.5) * 2.2, y = 0.2 + i * 0.13;
    P.push(limb(new THREE.Vector3(x - Math.cos(a) * L / 2, y + (rnd() - 0.5) * 0.4, z - Math.sin(a) * L / 2), new THREE.Vector3(x + Math.cos(a) * L / 2, y + (rnd() - 0.5) * 0.4, z + Math.sin(a) * L / 2), 0.2 + rnd() * 0.12, 0.12, 6, i % 3 ? WOOD : BARK));
  }
  const plate = new THREE.CylinderGeometry(0.9, 0.8, 0.35, 9); jitter(plate, 0.25, 7);
  P.push(prep(plate, [0.36, 0.28, 0.2], M(-2.4, 0.9, 0.6, 0, 0, Math.PI / 2 - 0.3), 0.15));
  for (let i = 0; i < 14; i++) { const x = (rnd() - 0.5) * 5, z = (rnd() - 0.5) * 2.6; P.push(limb(new THREE.Vector3(x, 0.3 + rnd() * 0.8, z), new THREE.Vector3(x + (rnd() - 0.5) * 1.6, 0.4 + rnd() * 1.1, z + (rnd() - 0.5) * 1.2), 0.04, 0.015, 3, WOOD)); }
  return merge(P, false);
}

// ------------------------------------------------------------------ assembly
// ------------------------------------------------------------------ forage (game/forage.js)
// Things to gather, each modelled as what you would actually see. No vertex colour here may read as a
// blossom key (r > 0.93 with g near 0.5), or the shader would fold it away out of season.
const ball = (r, col, x, y, z, sx = 1, sy = 1, sz = 1, vary = 0.08) => prep(new THREE.IcosahedronGeometry(r, 0), col, M(x, y, z, 0, 0, 0, sx, sy, sz), vary);
// a leaf blade: a flattened ball laid out from (x, y, z) at bearing a, tipped up by `rise`
const _bq = new THREE.Quaternion(), _be = new THREE.Euler();
function blade(x, y, z, a, len, wid, rise, col) {
  _be.set(0, -a, rise, 'YZX'); _bq.setFromEuler(_be);
  const c = Math.cos(rise) * len * 0.5;
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x + Math.cos(a) * c, y + Math.sin(rise) * len * 0.5, z + Math.sin(a) * c), _bq, new THREE.Vector3(len, 0.02, wid));
  return prep(new THREE.SphereGeometry(0.5, 6, 3), col, m, 0.1);
}
// ramps: two (or three) broad smooth leaves to a bulb, wine-red at the base, in a crowded clump
function ramps() {
  const rnd = mulberry32(301), P = [];
  for (let i = 0; i < 9; i++) {
    const x = (rnd() - 0.5) * 0.7, z = (rnd() - 0.5) * 0.7, a = rnd() * 6.28;
    P.push(prep(new THREE.CylinderGeometry(0.008, 0.012, 0.07, 4), [0.5, 0.16, 0.2], M(x, 0.035, z)));
    const n = 2 + (rnd() < 0.3 ? 1 : 0);
    for (let k = 0; k < n; k++) P.push(blade(x, 0.06, z, a + k * 2.6 + rnd() * 0.5, 0.24 + rnd() * 0.08, 0.075, 0.9 + rnd() * 0.3, [0.3, 0.5, 0.17]));
  }
  return merge(P);
}
// morels: pitted, honeycombed cones the colour of dead leaves (which is why they are hard to see)
function morel() {
  const rnd = mulberry32(307), P = [];
  for (let i = 0; i < 4; i++) {
    const x = (rnd() - 0.5) * 0.4, z = (rnd() - 0.5) * 0.4, h = 0.07 + rnd() * 0.05, lean = (rnd() - 0.5) * 0.3;
    P.push(prep(new THREE.CylinderGeometry(0.014, 0.018, h, 5), [0.86, 0.8, 0.66], M(x, h / 2, z, lean, 0, 0)));
    P.push(prep(jitter(new THREE.SphereGeometry(0.03, 6, 5), 0.012, 31 + i), [0.52, 0.4, 0.24], M(x, h + 0.035, z + lean * 0.05, lean, 0, 0, 1, 1.7, 1), 0.3));
  }
  return merge(P);
}
// the fruiting canes of a bramble patch: last year's canes arching out, hung with black and red berries
function blackberry() {
  const rnd = mulberry32(311), P = [];
  const CANE = [0.42, 0.24, 0.2], LEAF = [0.3, 0.36, 0.15], RIPE = [0.07, 0.05, 0.1], RED = [0.6, 0.1, 0.14];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283 + rnd() * 0.6, out = 0.9 + rnd() * 0.7, hgt = 0.9 + rnd() * 0.45;
    const p0 = new THREE.Vector3(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15), p1 = new THREE.Vector3(Math.cos(a) * out * 0.5, hgt, Math.sin(a) * out * 0.5), p2 = new THREE.Vector3(Math.cos(a) * out, hgt * 0.85, Math.sin(a) * out);
    P.push(limb(p0, p1, 0.014, 0.011, 3, CANE), limb(p1, p2, 0.011, 0.007, 3, CANE));
    P.push(clump(p2, 0.2, LEAF, 0.6, rnd, REG.maple));
    for (let k = 0; k < 7; k++) {
      const q = p1.clone().lerp(p2, 0.3 + rnd() * 0.75).add(new THREE.Vector3((rnd() - 0.5) * 0.2, -0.04 - rnd() * 0.1, (rnd() - 0.5) * 0.2));
      P.push(ball(0.028 + rnd() * 0.01, rnd() < 0.75 ? RIPE : RED, q.x, q.y, q.z, 1, 1.15, 1));
    }
  }
  return merge(P, false);
}
// pawpaws lying where they dropped: fat green-yellow fruit, bruising brown
function pawpawFruit() {
  const rnd = mulberry32(313), P = [];
  for (let i = 0; i < 4; i++) P.push(ball(0.05, rnd() < 0.3 ? [0.4, 0.33, 0.14] : [0.56, 0.6, 0.24], (rnd() - 0.5) * 0.5, 0.04, (rnd() - 0.5) * 0.5, 1.7, 0.95, 1, 0.12));
  P.push(blade(0.1, 0.01, 0.05, 1.2, 0.3, 0.11, 0.05, [0.5, 0.45, 0.2]));
  return merge(P);
}
function persimmonFruit() {
  const rnd = mulberry32(317), P = [];
  for (let i = 0; i < 6; i++) { const x = (rnd() - 0.5) * 0.6, z = (rnd() - 0.5) * 0.6; P.push(ball(0.032, [0.86, 0.42 - rnd() * 0.08, 0.12], x, 0.03, z, 1, 0.85, 1)); P.push(ball(0.014, [0.3, 0.24, 0.14], x, 0.058, z, 1.6, 0.4, 1.6)); }
  return merge(P);
}
// hickory nuts in their split four-part husks
function hickoryNuts() {
  const rnd = mulberry32(331), P = [];
  for (let i = 0; i < 6; i++) {
    const x = (rnd() - 0.5) * 0.5, z = (rnd() - 0.5) * 0.5;
    P.push(ball(0.028, [0.72, 0.62, 0.44], x, 0.028, z, 1, 0.9, 1));
    if (rnd() < 0.7) for (let k = 0; k < 2; k++) P.push(prep(new THREE.SphereGeometry(0.04, 5, 3, 0, 1.4), [0.26, 0.2, 0.12], M(x + (rnd() - 0.5) * 0.12, 0.02, z + (rnd() - 0.5) * 0.12, rnd() * 3, rnd() * 6, 0), 0.15));
  }
  return merge(P);
}
function acorns() {
  const rnd = mulberry32(337), P = [];
  for (let i = 0; i < 9; i++) {
    const x = (rnd() - 0.5) * 0.6, z = (rnd() - 0.5) * 0.6, a = rnd() * 6.28;
    P.push(prep(new THREE.IcosahedronGeometry(0.018, 0), [0.56, 0.38, 0.17], M(x, 0.016, z, 0, a, 1.3, 1, 1.5, 1), 0.12));
    if (rnd() < 0.6) P.push(prep(new THREE.IcosahedronGeometry(0.019, 0), [0.36, 0.29, 0.2], M(x + (rnd() - 0.5) * 0.08, 0.012, z + (rnd() - 0.5) * 0.08, 0, a, 0, 1, 0.6, 1), 0.1));
  }
  return merge(P);
}
// cattails at the water's edge: strap leaves and the brown seed heads everybody knows
function cattail() {
  const rnd = mulberry32(347), pos = [];
  for (let b = 0; b < 12; b++) {
    const a = rnd() * 6.28, r = rnd() * 0.35, h = 1.3 + rnd() * 0.7, x = Math.cos(a) * r, z = Math.sin(a) * r, la = rnd() * 6.28, lean = rnd() * 0.35, w = 0.03;
    const px = Math.cos(la + 1.57) * w, pz = Math.sin(la + 1.57) * w;
    pos.push(x - px, 0, z - pz, x + px, 0, z + pz, x + Math.cos(la) * lean, h, z + Math.sin(la) * lean);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const P = [prep(g, [0.4, 0.46, 0.22], null, 0.2)];
  for (let i = 0; i < 5; i++) {
    const x = (rnd() - 0.5) * 0.5, z = (rnd() - 0.5) * 0.5, h = 1.5 + rnd() * 0.5;
    P.push(prep(new THREE.CylinderGeometry(0.009, 0.011, h, 3), [0.44, 0.44, 0.24], M(x, h / 2, z)));
    P.push(prep(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6), [0.3, 0.17, 0.09], M(x, h - 0.16, z)));
  }
  return merge(P, false);
}
// teaberry (wintergreen): a hand-high creeper, leathery dark leaves, red berries under them
function teaberry() {
  const rnd = mulberry32(349), P = [];
  for (let i = 0; i < 12; i++) {
    const x = (rnd() - 0.5) * 0.8, z = (rnd() - 0.5) * 0.8, h = 0.06 + rnd() * 0.05, a0 = rnd() * 6.28;
    P.push(prep(new THREE.CylinderGeometry(0.004, 0.005, h, 3), [0.4, 0.2, 0.16], M(x, h / 2, z)));
    for (let k = 0; k < 3; k++) P.push(blade(x, h, z, a0 + k * 2.1, 0.07, 0.045, 0.15, [0.14, 0.26, 0.11]));
    if (rnd() < 0.6) P.push(ball(0.013, [0.8, 0.08, 0.1], x + 0.02, h - 0.015, z + 0.015));
  }
  return merge(P);
}
// a flat creek stone, the kind a crawfish backs under
function crawStone() {
  return merge([jitter(prep(new THREE.DodecahedronGeometry(0.2, 0), [0.5, 0.47, 0.42], M(0, 0.02, 0, 0, 0.4, 0, 1.25, 0.3, 0.95), 0.12), 0.03, 53)]);
}
// pokeweed: a rank, red-stalked weed as tall as your chest, drooping strings of purple-black berries
function pokeweed() {
  const rnd = mulberry32(353), P = [];
  const STALK = [0.75, 0.2, 0.36], LEAF = [0.34, 0.44, 0.17], BERRY = [0.16, 0.05, 0.2];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + rnd(), out = 0.3 + rnd() * 0.4, h = 1.0 + rnd() * 0.5;
    const p0 = new THREE.Vector3(0, 0, 0), p1 = new THREE.Vector3(Math.cos(a) * out * 0.4, h * 0.6, Math.sin(a) * out * 0.4), p2 = new THREE.Vector3(Math.cos(a) * out, h, Math.sin(a) * out);
    P.push(limb(p0, p1, 0.022, 0.016, 4, STALK), limb(p1, p2, 0.016, 0.008, 4, STALK));
    for (let k = 0; k < 4; k++) { const q = p1.clone().lerp(p2, k / 3.5); P.push(blade(q.x, q.y, q.z, a + (k % 2 ? 1.3 : -1.3) + rnd() * 0.4, 0.3, 0.12, -0.2, LEAF)); }
    // a raceme: a drooping string of berries
    for (let k = 0; k < 9; k++) P.push(ball(0.02, BERRY, p2.x + Math.cos(a) * (0.05 + k * 0.012), p2.y - 0.03 - k * 0.028, p2.z + Math.sin(a) * (0.05 + k * 0.012)));
  }
  return merge(P, false);
}
// the bare persimmon in winter still carries its fruit: orange beads on black twigs
function persimmonBare() {
  const g = broadleafTree(SPECIES.persimmon, 223, true, true), rnd = mulberry32(359), p = g.attributes.position.array, P = [g];
  for (let i = 0; i < 60; i++) {
    const k = Math.floor(rnd() * (p.length / 3)) * 3;
    if (p[k + 1] < 2.8) continue;
    P.push(ball(0.035, [0.86, 0.4, 0.1], p[k], p[k + 1] - 0.05, p[k + 2]));
  }
  return merge(P, false);
}

export const CANOPY = ['hemlock', 'whitepine', 'pitchpine', 'spruce', 'poplar', 'oak', 'maple', 'beech', 'birch', 'sycamore'];
const BROAD = ['poplar', 'oak', 'maple', 'beech', 'birch', 'sycamore'];
const CONIFER = { hemlock, whitepine: whitePine, pitchpine: pitchPine, spruce };
const SEEDS = { hemlock: 21, whitepine: 33, pitchpine: 45, spruce: 53, poplar: 1102, oak: 1051, maple: 1085, beech: 1093, birch: 1085, sycamore: 1136 };

export function buildFlora() {
  const lod0 = {}, lod1 = {}, bare0 = {}, bare1 = {}, limbs = {};
  const grown = (type, fn) => {
    LIMBS = [];
    lod0[type] = fn(false);
    limbs[type] = new Float32Array(LIMBS);
    LIMBS = null;
    lod1[type] = fn(true);
  };
  for (const name of CANOPY) for (const form of ['forest', 'open']) {
    const type = form === 'open' ? name + '_o' : name, seed = SEEDS[name] + (form === 'open' ? 7 : 0);
    if (CONIFER[name]) grown(type, (lod) => CONIFER[name](seed, lod, form));
    else {
      grown(type, (lod) => broadleafTree(SPECIES[name], seed, lod, false, form));
      bare0[type] = broadleafTree(SPECIES[name], seed, false, true, form);
      bare1[type] = broadleafTree(SPECIES[name], seed, true, true, form);
    }
  }
  grown('dogwood', (lod) => broadleafTree(SPECIES.dogwood, 1119, lod));
  bare0.dogwood = broadleafTree(SPECIES.dogwood, 1119, false, true); bare1.dogwood = broadleafTree(SPECIES.dogwood, 1119, true, true);
  grown('snag', (lod) => snagTree(57, lod));
  grown('chestnut', (lod) => chestnutSnag(59, lod));
  bare0.sapling = broadleafTree(SPECIES.sapling, 77, true, true);
  bare0.sumac = sumac(true); bare0.apple = broadleafTree(SPECIES.apple, 211, true, true);
  bare0.pawpawtree = broadleafTree(SPECIES.pawpaw, 219, true, true); bare0.persimmontree = persimmonBare();
  // the lighter model of each tree stands as tall and spreads as wide as the full one, so nothing grows
  // or shrinks where the detail changes (~100 m): its crown is stretched to the full one's height and
  // reach; the trunk (near the axis) keeps its girth
  const ext = (g) => { const p = g.attributes.position.array; let y1 = -1e9, rC = 0; for (let i = 0; i < p.length; i += 3) { y1 = Math.max(y1, p[i + 1]); rC = Math.max(rC, Math.hypot(p[i], p[i + 2])); } return { y1, rC }; };
  const fit = (g, ref) => {
    const a = ext(ref), b = ext(g), ky = a.y1 / b.y1, kr = Math.min(1.5, Math.max(0.67, a.rC / b.rC)), p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) { const r = Math.hypot(p[i], p[i + 2]), k = 1 + (kr - 1) * smooth(0.6, 2.5, r); p[i] *= k; p[i + 2] *= k; p[i + 1] *= ky; }
    g.attributes.position.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
  };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const k in lod1) if (lod0[k]) fit(lod1[k], lod0[k]);
  for (const k in bare1) if (bare0[k]) fit(bare1[k], bare0[k]);
  const far = farProxies();
  far.farBare = far.farTwig;
  // species dimensions for far proxies (each species' height and crown, over its stand-in's own, so the
  // stand-in matches the tree it replaces); how far each tree's limbs reach (for collision queries)
  const dims = {}, reach = {};
  for (const k in lod0) {
    const e = ext(lod0[k]), fg = far[FAR_OF[k]], fe = fg ? ext(fg) : { y1: 1, rC: 1 };
    let r = e.rC * 0.92 / fe.rC; // (a little in: the full crown's outermost leaf cards are sparse)
    if (FAR_OF[k] === 'farSnag') { const p = lod0[k].attributes.position.array; let tr = 0; for (let i = 0; i < p.length; i += 3) if (p[i + 1] < 1 && Math.hypot(p[i], p[i + 2]) < 1.5) tr = Math.max(tr, Math.hypot(p[i], p[i + 2])); r = tr / 0.06; } // (a dead stem: as thick as its trunk)
    dims[k] = { h: e.y1 / fe.y1, r };
    const L = limbs[k];
    let R = 0;
    for (let i = 0; i < L.length; i += 7) R = Math.max(R, Math.hypot(L[i], L[i + 2]) + L[i + 6], Math.hypot(L[i + 3], L[i + 5]) + L[i + 6]);
    reach[k] = R;
  }
  const near = {
    ...lod0,
    rhodo: rhodo(), laurel: laurelShrub(), blueberry: blueberry(), sapling: broadleafTree(SPECIES.sapling, 77, true), bramble: bramble(), cane: cane(),
    fern: fernRosette(83, 9, 0.8, 0.85, 0.55, 0.5, 0.42, [0.4, 0.45, 0.19]),
    cfern: fernRosette(87, 10, 1.15, 0.32, 0.95, 0.12, 0.34, [0.38, 0.42, 0.18]),
    xfern: fernRosette(89, 13, 0.55, 0.9, 0.4, 0.45, 0.34, [0.2, 0.27, 0.13]),
    grass: grassTuft(), goldenrod: goldenrod(), aster: aster(), reeds: reeds(), moss: moss(), mayapple: mayapple(), trillium: trillium(),
    branchfall: branchfall(), log: mossyLog(), stump: stump(), shroom: shroomDecor(), pebbles: pebbles(),
    rock: rockG(false), mrock: rockG(true), outcrop: outcrop(), windthrow: windthrow(),
    sticks: sticks(), stone: stone(), mushroom: mushroom(), berry: berryShrub(), sang: sangPlant(),
    broomsedge: broomsedge(), sumac: sumac(false), cedar: cedar(), apple: broadleafTree(SPECIES.apple, 211, false),
    fencepost: fencePost(false), fencewire: fencePost(true), oldstump: oldStump(),
    rub: buckRub(), scrape: scrape(), scratching: scratching(), tornlog: tornLog(), bvstump: beaverStump(), bvlog: beaverLog(),
    claws: bearClaws(lod0.beech), claws_o: bearClaws(lod0.beech_o), wrack: wrack(), logjam: logjam(),
    // forage (game/forage.js)
    ramps: ramps(), morel: morel(), blackberry: blackberry(), pawpaw: pawpawFruit(), persimmon: persimmonFruit(), hickory: hickoryNuts(), acorn: acorns(),
    cattail: cattail(), teaberry: teaberry(), crawstone: crawStone(), poke: pokeweed(),
    pawpawtree: broadleafTree(SPECIES.pawpaw, 219, false), persimmontree: broadleafTree(SPECIES.persimmon, 223, false),
  };
  return { near, lod1, far, dims, bare0, bare1, limbs, reach };
}
