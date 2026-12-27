// Procedurally grown plant geometry: species with real silhouettes, each grown in two forms
// (forest-grown: a tall clear bole that self-pruned in the shade; open-grown: short trunk, low
// spreading limbs) and two levels of detail (beyond them a tree is a picture: render/impostors.js), and the understory / ground layers.
// Every limb thick enough to stop a person is also recorded as a capsule for branch collision.
import * as THREE from 'three';
import { prep, merge, M, jitter, log, stump, shroomDecor, sticks, stone, mushroom, sangPlant } from './geometries.js';
import { mulberry32 } from '../util/noise.js';
import { rootPlate } from './roots.js';
import { MAT_OF } from './floraDefs.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
  // a leafy spray, a branch end's worth: forked twigs reaching out raggedly on every side, leaves alternating along
  // them, the ones behind drawn first and darker, so it reads as a mass with depth in it and sky through its edges
  const cluster = (cx, cy, shape, L, count) => {
    const tw = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 6.283 + (rnd() - 0.5) * 0.7, len = 62 + rnd() * 44, x1 = cx + Math.cos(a) * len, y1 = cy + Math.sin(a) * len;
      tw.push([cx, cy, x1, y1, a]);
      for (let j = 0; j < 2; j++) { const f = 0.35 + j * 0.25 + rnd() * 0.1, b = a + (j % 2 ? 1 : -1) * (0.6 + rnd() * 0.4), l = len * (0.36 + rnd() * 0.2), x = cx + (x1 - cx) * f, y = cy + (y1 - cy) * f; tw.push([x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, b]); }
    }
    c.lineCap = 'round';
    const m = 126 - L * 0.9, keepIn = (x, y) => { const d = Math.hypot(x - cx, y - cy), k = d > m ? m / d : 1; return [cx + (x - cx) * k, cy + (y - cy) * k]; };
    for (const back of [1, 0]) {
      for (const t of tw) { c.strokeStyle = grey(back ? 60 : 85); c.lineWidth = 1.7; c.beginPath(); c.moveTo(t[0], t[1]); c.lineTo(t[2], t[3]); c.stroke(); }
      for (let i = 0; i < count; i++) {
        const t = tw[i % tw.length], f = Math.sqrt(rnd()), [x, y] = keepIn(t[0] + (t[2] - t[0]) * f + (rnd() - 0.5) * 9, t[1] + (t[3] - t[1]) * f + (rnd() - 0.5) * 9);
        leaf(x, y, t[4] + (i % 2 ? 1 : -1) * (0.4 + rnd() * 0.75), L * (0.7 + rnd() * 0.5), shape, back ? 105 + rnd() * 55 : 160 + rnd() * 90);
      }
      for (const t of tw) { const [x, y] = keepIn(t[2], t[3]); leaf(x, y, t[4] + (rnd() - 0.5) * 0.4, L, shape, back ? 120 : 185 + rnd() * 65); }
    }
  };
  cluster(128, 128, 'oak', 25, 120);
  cluster(384, 128, 'maple', 21, 125);
  cluster(640, 128, 'tulip', 21, 125);
  cluster(896, 128, 'ovate', 21, 150);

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
  // (a flat branch: a leading twig left to right, side twigs angled forward off it, packed with needles)
  for (let k = -1; k < 18; k++) {
    const t0 = Math.max(0, k) / 18, sd = k % 2 ? 1 : -1, x0 = k < 0 ? 772 : 776 + t0 * 200, y0 = 320, L = (62 - t0 * 26) * (0.8 + rnd() * 0.3);
    const x1 = k < 0 ? 1016 : x0 + L * 0.62, y1 = k < 0 ? 321 : y0 + sd * Math.min(56, L * 0.95);
    c.strokeStyle = grey(85); c.lineWidth = 2.2; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    for (let i = 0, ni = k < 0 ? 150 : 52; i < ni; i++) {
      const t = i / ni, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, b = rnd() * 6.283, l = 5.5 + rnd() * 3;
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
let WOOD = null; // and every limb, however thin, for the hatchet: { b, from, to: which of the capsules in LIMBS are its }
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

// A limb as wood grows it: one skin from its collar to its tip, bending through every point of its line (pts), each
// ring of vertices shared by the lengths either side of it, so it turns and tapers without a joint. lobe(ring, angle)
// swells it unevenly round (the root flare). The bark runs on up it, back and forth over its patch of the atlas.
const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vT = new THREE.Vector3(), vN = new THREE.Vector3(), vBi = new THREE.Vector3();
function tube(pts, radii, seg, col, reg = REG.bark, vary = 0.14, lobe = null) {
  const n = pts.length, ring = [], pos = [], nor = [], uv = [], clr = [];
  let along = 0; const rMax = Math.max(...radii), wu = Math.min(1, rMax * 3.2 * 2);
  for (let i = 0; i < n; i++) {
    vT.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    // (the frame is carried along the limb, turned no more than the limb turns: the skin doesn't twist)
    if (i === 0) { vN.set(1, 0, 0); if (Math.abs(vT.x) > 0.8) vN.set(0, 0, 1); }
    vN.addScaledVector(vT, -vN.dot(vT)).normalize(); vBi.crossVectors(vT, vN);
    if (i > 0) along += pts[i].distanceTo(pts[i - 1]);
    let v = along / 7; v = v % 2; if (v > 1) v = 2 - v;
    const taper = (radii[Math.max(0, i - 1)] - radii[Math.min(n - 1, i + 1)]) / Math.max(0.01, pts[Math.min(n - 1, i + 1)].distanceTo(pts[Math.max(0, i - 1)]));
    const R = [];
    for (let k = 0; k <= seg; k++) {
      const th = (k % seg) / seg * 6.28318, c = Math.cos(th), q = Math.sin(th), r = radii[i] * (lobe ? lobe(i, th) : 1);
      const nx = vN.x * c + vBi.x * q, ny = vN.y * c + vBi.y * q, nz = vN.z * c + vBi.z * q, l = Math.hypot(1, taper);
      const w = 1 + vary * Math.sin(i * 2.7 + (k % seg) * 2.1 + rMax * 90) * (0.6 + 0.4 * Math.sin(along * 1.9 + k % seg));
      R.push([pts[i].x + nx * r, pts[i].y + ny * r, pts[i].z + nz * r, (nx + vT.x * taper) / l, (ny + vT.y * taper) / l, (nz + vT.z * taper) / l, reg[0] + (k / seg) * wu * (reg[2] - reg[0]), reg[1] + v * (reg[3] - reg[1]), w]);
    }
    ring.push(R);
  }
  const put = (q) => { pos.push(q[0], q[1], q[2]); nor.push(q[3], q[4], q[5]); uv.push(q[6], q[7]); clr.push(col[0] * q[8], col[1] * q[8], col[2] * q[8]); };
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) {
    const A = ring[i][k], B = ring[i][k + 1], C = ring[i + 1][k], D = ring[i + 1][k + 1];
    put(A); put(B); put(D); put(A); put(D); put(C);
  }
  return raw(pos, nor, uv, clr);
}
// a twig, or a limb far off: one long thin triangle (two, if it doesn't come to a point), turned any way
function sliver(p, q, r0, r1, col, spin = 0, reg = REG.bark) {
  vT.copy(q).sub(p).normalize(); vN.set(Math.cos(spin), 0.3, Math.sin(spin)); vN.addScaledVector(vT, -vN.dot(vT)).normalize(); vBi.crossVectors(vT, vN);
  const u = reg[0] + (reg[2] - reg[0]) * 0.1, u1 = reg[0] + (reg[2] - reg[0]) * 0.4, V = (o, s, w) => [o.x + vN.x * s * w, o.y + vN.y * s * w, o.z + vN.z * s * w], A = V(p, -1, r0), B = V(p, 1, r0), C = V(q, 1, r1), D = V(q, -1, r1);
  const P = r1 > 0.012 ? [A, B, C, A, C, D] : [A, B, V(q, 0, 0)], U = r1 > 0.012 ? [u, u1, u1, u, u1, u] : [u, u1, u], S = r1 > 0.012 ? [0, 0, 1, 0, 1, 1] : [0, 0, 1], up = vBi.y < 0 ? -1 : 1;
  return raw(P.flat(), P.flatMap(() => [vBi.x * up, vBi.y * up + 0.4, vBi.z * up]), P.flatMap((_, i) => [U[i], reg[1] + S[i] * (reg[3] - reg[1]) * 0.5]), P.flatMap(() => col));
}
// a twig near by: two lengths, bowed, coming to a point
function bow(p, m, q, r0, r1, col, spin, reg = REG.bark) {
  vT.copy(q).sub(p).normalize(); vN.set(Math.cos(spin), 0.3, Math.sin(spin)); vN.addScaledVector(vT, -vN.dot(vT)).normalize(); vBi.crossVectors(vT, vN);
  const u0 = reg[0] + (reg[2] - reg[0]) * 0.1, u1 = reg[0] + (reg[2] - reg[0]) * 0.4, h = (reg[3] - reg[1]) * 0.25, V = (o, w) => [o.x + vN.x * w, o.y + vN.y * w, o.z + vN.z * w], up = vBi.y < 0 ? -1 : 1;
  const A = V(p, -r0), B = V(p, r0), C = V(m, r1), D = V(m, -r1), E = V(q, 0), P = [A, B, C, A, C, D, D, C, E];
  return raw(P.flat(), P.flatMap(() => [vBi.x * up, vBi.y * up + 0.4, vBi.z * up]), [u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1, u0, 1, u1, 1, u0, 2].map((v, i) => (i % 2 ? reg[1] + v * h : v)), P.flatMap(() => col));
}
function raw(pos, nor, uv, clr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(clr, 3));
  return g;
}

// Leaf sprays: each one flat card with a twig's worth of leaves, turned its own way. cards: [{ p, n (which way it faces), w,
// h (its size), roll, col }]. Every corner is lit as the crown's surface there would be (out: from the point the
// foliage stands round), so a crown shades as one soft body, and each spray has a shade of its own.
const CARD = 6; // (its corners, as laid out)
function leafCards(cards, reg, out) {
  const pos = [], nor = [], uv = [], clr = [];
  for (const c of cards) {
    vT.copy(c.n).normalize(); vA.set(0, 1, 0); if (Math.abs(vT.y) > 0.9) vA.set(1, 0, 0);
    vN.crossVectors(vA, vT).normalize(); vBi.crossVectors(vT, vN);
    const cr = Math.cos(c.roll), sr = Math.sin(c.roll), q = [];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = (u * cr - v * sr) * c.w / 2, b = (u * sr + v * cr) * c.h / 2;
      const x = c.p.x + vN.x * a + vBi.x * b, y = c.p.y + vN.y * a + vBi.y * b, z = c.p.z + vN.z * a + vBi.z * b;
      vB.set(x - out.x, (y - out.y) * 1.15 + 0.2, z - out.z).normalize(); vB.y += 0.25; vB.addScaledVector(vT, vT.dot(vB) < 0 ? -0.3 : 0.3).normalize();
      q.push([x, y, z, vB.x, vB.y, vB.z, reg[0] + (u + 1) / 2 * (reg[2] - reg[0]), reg[1] + (v + 1) / 2 * (reg[3] - reg[1])]);
    }
    for (const i of [0, 1, 2, 0, 2, 3]) { const k = q[i]; pos.push(k[0], k[1], k[2]); nor.push(k[3], k[4], k[5]); uv.push(k[6], k[7]); clr.push(c.col[0], c.col[1], c.col[2]); }
  }
  return raw(pos, nor, uv, clr);
}
// a shade of its own: lighter or darker, a little yellower or bluer
const shade = (col, rnd, vary, k = 1) => { const v = k * (1 + (rnd() - 0.5) * 2 * vary), h = (rnd() - 0.5) * vary * 0.7; return [col[0] * v * (1 + h), col[1] * v, col[2] * v * (1 - h)]; };

// a shrub's stem: one bent skin; LIGHTER: slivers
let LIGHTER = false; // when set, a shrub is being made as it is drawn from further off: two sprays in five, each standing for more
const stem = (pts, radii, col) => (LIGHTER ? pts.slice(1).map((q, i) => sliver(pts[i], q, radii[i], radii[i + 1], col, i * 1.3 + q.x * 9)) : [tube(pts, radii, 3, col)]);

// a tuft of foliage: small cards standing every way round a point, flattened as the plant holds its leaves
function clump(p, r, col, flat, rnd, reg, vary = 0.12, n = 5) {
  const cards = [], bloom = col[0] > 0.93;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.283 + rnd() * 1.2, e = (rnd() - 0.35) * 1.5, off = r * (0.32 + rnd() * 0.3);
    const d = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), w = r * (1.35 + rnd() * 0.4);
    cards.push({ p: new THREE.Vector3(p.x + d.x * off, p.y + d.y * off * Math.max(0.5, flat), p.z + d.z * off), n: d.clone().add(new THREE.Vector3(0, (1 - flat) * 1.6 + 0.2, 0)), w, h: w, roll: rnd() * 6.283, col: bloom ? col : shade(col, rnd, vary, 0.86 + 0.24 * (d.y * 0.5 + 0.5)) });
  }
  const drawn = LIGHTER ? cards.filter((c, k) => k % 5 === 0 || k % 5 === 2).map((c) => ({ ...c, w: c.w * 1.45, h: c.h * 1.45 })) : cards;
  return leafCards(drawn, reg, new THREE.Vector3(p.x, p.y - r * 0.4, p.z));
}

// a flat drooping needle spray (hemlock): a card anchored at its base on the branch
function spray(s, ang, len, wid, droop, roll, col, reg) {
  const g = new THREE.PlaneGeometry(len, wid, len > 1.6 ? 2 : 1, 1);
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

// an arching strip textured with a fern frond (or anything long and flat), folded a little along its rib, darker
// down in the heart of the plant
function frond(bx, by, bz, a, len, reach, rise, tip, w, col, reg, vary = 0.18, S = 4) {
  const pos = [], nor = [], uv = [], clr = [], ca = Math.cos(a), sa = Math.sin(a), fold = w * 0.16;
  const h1 = Math.abs(Math.sin(a * 12.9898 + len * 78.233) * 43758.5453) % 1, v0 = 1 + (h1 - 0.5) * 2 * vary;
  const pt = (t, q) => { const h = reach * len * t; return [bx + ca * h - sa * w / 2 * q, by + rise * len * Math.sin(t * Math.PI * 0.55) - tip * len * t * t - Math.abs(q) * fold, bz + sa * h + ca * w / 2 * q]; };
  const put = (t, q) => { const p = pt(t, q), l = Math.hypot(0.3, 1, 0.35 * q), k = v0 * (0.58 + 0.42 * Math.min(1, t * 2.2)); pos.push(...p); nor.push((ca * 0.3 - sa * 0.35 * q) / l, 1 / l, (sa * 0.3 + ca * 0.35 * q) / l); uv.push(reg[0] + t * (reg[2] - reg[0]), reg[1] + (q + 1) / 2 * (reg[3] - reg[1])); clr.push(col[0] * k, col[1] * k, col[2] * k); };
  for (let i = 0; i < S; i++) for (const q of [-1, 0]) { const t0 = i / S, t1 = (i + 1) / S; put(t0, q); put(t0, q + 1); put(t1, q); put(t0, q + 1); put(t1, q + 1); put(t1, q); }
  return raw(pos, nor, uv, clr);
}

// the same in little: one bend, for the leaves along a stem and the sprays of a flower head
function sprig(bx, by, bz, a, len, reach, rise, tip, w, col, reg, vary = 0.18) {
  return frond(bx, by, bz, a, len, reach, rise, tip, w, col, reg, vary, 2);
}

// recolour what looks up (moss on rocks and logs), corner by corner, so it creeps over an edge and thins out in patches
function mossify(g, amt, moss = [0.27, 0.33, 0.13], seed = 3) {
  const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = 0.5 + 0.5 * Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 - seed) + 0.25 * Math.sin(x * 7.3 + z * 8.1 + y * 5);
    const f = clampT((n.getY(i) - 0.15 + r * 0.25) / 0.6) * amt * clampT(0.45 + r * 0.75), v = 0.86 + 0.28 * r;
    c.setXYZ(i, c.getX(i) + (moss[0] * v - c.getX(i)) * f, c.getY(i) + (moss[1] * v - c.getY(i)) * f, c.getZ(i) + (moss[2] * v - c.getZ(i)) * f);
  }
  return g;
}

// A boulder as frost and a long creep downhill leave one: a lump split along a few flat faces, their edges worn round.
// A ball of points is cut back to each plane in turn (cuts: how many; how deep they go), then lit smoothly over its
// corners, so the faces read as faces and the edges as edges, not as the triangles it is made of.
// (sq: how far off square its joints may stand)
function boulder(seed, detail, col, cuts = 11, deep = 0.72, sq = 0.55) {
  const rnd = mulberry32(seed), g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, planes = [], N = new Float32Array(p.count * 3), c = new Float32Array(p.count * 3), acc = new Map();
  // (a bed's top and its underside, the joints it broke along between them, standing near upright, and a corner or two
  // knocked off: out from its middle, a point of the stone lies on whichever of those planes is met first)
  planes.push([0.1 * (rnd() - 0.5), 1, 0.1 * (rnd() - 0.5), deep + 0.16 * rnd()], [0, -1, 0.08, 0.85]);
  const sides = cuts >> 1;
  for (let i = 0; i < cuts - 2; i++) {
    const side = i < sides, a = (side ? (i + (rnd() - 0.5) * sq) / sides : rnd()) * 6.283, y = side ? (rnd() - 0.42) * 0.5 : 0.45 + rnd() * 0.5, l = Math.hypot(1, y);
    planes.push([Math.cos(a) / l, y / l, Math.sin(a) / l, side ? deep + rnd() * (0.95 - deep) : 0.9 + rnd() * 0.1]);
  }
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); let t = 1.08;
    for (const [a, b, d, h] of planes) { const f = x * a + y * b + z * d; if (f > 1e-3) t = Math.min(t, h / f); }
    t *= 1 + 0.018 * Math.sin(x * 7.3 + seed) * Math.cos(z * 6.1 - seed + y * 5); // (weathered: no face quite flat)
    p.setXYZ(i, x * t, y * t, z * t);
  }
  const key = (i) => Math.round(p.getX(i) * 1e4) + ',' + Math.round(p.getY(i) * 1e4) + ',' + Math.round(p.getZ(i) * 1e4);
  for (let i = 0; i < p.count; i += 3) {
    vA.fromBufferAttribute(p, i); vB.fromBufferAttribute(p, i + 1).sub(vA); vT.fromBufferAttribute(p, i + 2).sub(vA); vN.crossVectors(vB, vT);
    const f = [vN.x, vN.y, vN.z, vN.length() || 1e-9]; for (let k = 0; k < 3; k++) { const q = key(i + k); let a = acc.get(q); if (!a) acc.set(q, (a = [])); a.push(f); }
  }
  for (let i = 0; i < p.count; i++) {
    // (only the faces that lie near enough this one's own plane share a corner's light: a real edge stays an edge)
    const at = acc.get(key(i)), t = (i / 3 | 0) * 3; vA.fromBufferAttribute(p, t); vB.fromBufferAttribute(p, t + 1).sub(vA); vT.fromBufferAttribute(p, t + 2).sub(vA); vN.crossVectors(vB, vT).normalize();
    const a = [0, 0, 0]; for (const f of at) if ((f[0] * vN.x + f[1] * vN.y + f[2] * vN.z) / f[3] > 0.86) { a[0] += f[0]; a[1] += f[1]; a[2] += f[2]; }
    const l = Math.hypot(a[0], a[1], a[2]) || 1, x = p.getX(i), y = p.getY(i), z = p.getZ(i); N[i * 3] = a[0] / l; N[i * 3 + 1] = a[1] / l; N[i * 3 + 2] = a[2] / l;
    // (weathered in blotches, darker toward the damp ground)
    const v = (1 + 0.1 * Math.sin(x * 4.1 + seed) * Math.cos(z * 3.7) + 0.07 * Math.sin(y * 9 + x * 3)) * (0.86 + 0.14 * clampT(y + 0.9)); c[i * 3] = col[0] * v; c[i * 3 + 1] = col[1] * v; c[i * 3 + 2] = col[2] * v;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  const out = prep(g, col, null, 0); out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return out;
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

// ------------------------------------------------------------------ the skeleton
// A branch, laid out before it is given a skin: it leaves its parent's middle nearly along the parent's own line and
// swings out to its own (dir), wandering, sagging or reaching up as its kind does. It wanders with a memory: a long
// sweep to one side and back (sweep) under the small crooks, so it curves as a branch does and doesn't zigzag; and its
// weight bows it down along its middle while its end turns up to the light (lift). pts[1] stands just clear of the
// parent's bark, where the collar is.
function lay(start, along, dir, len, r0, r1, n, sp, rnd, rP = 0) {
  const pts = [start.clone()], radii = [Math.min(r0 * 1.3, rP * 0.92 || r0)], d = along.clone().lerp(dir, rP ? 0.62 : 1).normalize();
  if (rP) { pts.push(start.clone().addScaledVector(d, rP * 1.15 + 0.02)); radii.push(r0 * 1.14); }
  const step = len / n, ph = (Math.abs(Math.sin(dir.x * 127.1 + dir.y * 311.7 + dir.z * 74.7 + len * 3.3)) * 437.58 % 1) * 6.283, side = new THREE.Vector3(-dir.z, 0, dir.x).normalize(), sweep = sp.sweep || 0;
  for (let i = 0; i < n; i++) {
    d.lerp(dir, 0.5); d.addScaledVector(side, sweep * Math.sin(ph + 3.6 * (i + 0.5) / n));
    d.x += (rnd() - 0.5) * sp.wobble * 1.5; d.y += (rnd() - 0.5) * sp.wobble - sp.droop * (0.4 + i / n) + (sp.lift || 0) * Math.pow((i + 0.5) / n, 1.5) * 1.3; d.z += (rnd() - 0.5) * sp.wobble * 1.5;
    d.normalize(); dir = dir.clone().lerp(d, 0.5).normalize();
    pts.push(pts[pts.length - 1].clone().addScaledVector(d, step));
    radii.push(r0 + (r1 - r0) * Math.pow((i + 1) / n, 0.85));
  }
  return { pts, radii, end: d };
}
// a point a share t of the way along a laid-out limb, the way it runs there, and how thick it is
function at(b, t) {
  const f = t * (b.pts.length - 1), i = Math.min(b.pts.length - 2, f | 0), u = f - i;
  return { p: b.pts[i].clone().lerp(b.pts[i + 1], u), d: b.pts[i + 1].clone().sub(b.pts[i]).normalize(), r: b.radii[i] + (b.radii[i + 1] - b.radii[i]) * u };
}
// the same line with a point more between each two, on the curve that runs through them all: for the limbs near enough
// and thick enough that their corners would show
function smoothed(b) {
  const P = b.pts, n = P.length, p = [P[0]], r = [b.radii[0]];
  for (let i = 0; i < n - 1; i++) {
    // (the collar is short, and straight)
    if (i > 0) { const a = P[Math.max(0, i - 1)], d = P[Math.min(n - 1, i + 2)]; p.push(P[i].clone().add(P[i + 1]).multiplyScalar(0.5625).addScaledVector(a, -0.0625).addScaledVector(d, -0.0625)); r.push((b.radii[i] + b.radii[i + 1]) / 2); }
    p.push(P[i + 1]); r.push(b.radii[i + 1]);
  }
  return [p, r];
}

// ------------------------------------------------------------------ how it gives
// A limb bends from where it joins, hardly at all in its thick butt and more and more toward its end. Each corner of a
// tree carries the joints it hangs from and how far it turns about each (radians, in a wind of 1): aLimb1 the great
// limb's, off the trunk; aLimb2 the branch's, off that limb; and aSwing where in its swing each of the two is, which the
// full and the light model of a tree must share, or they would part where one gives way to the other. What grows on a limb goes round with the piece of it that
// it grows from, so nothing comes apart, and a turn about a joint keeps every length. The wind is materials.js FLEX.
const GIVE1 = [0.0008, 0.014, 0.038], GIVE2 = [0.0008, 0.012, 0.028];
const giveOf = (b, [k, lo, hi]) => { let L = 0; for (let i = 1; i < b.pts.length; i++) L += b.pts[i].distanceTo(b.pts[i - 1]); return Math.min(hi, Math.max(lo, k * L / b.radii[1])); };
// par: the limb it grows from (none: the trunk). stiff: how much of its kind's give it has
function hang(b, par = null, stiff = 1) {
  const n = b.pts.length, cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + b.pts[i].distanceTo(b.pts[i - 1]));
  const curve = (k, w0) => cum.map((s) => w0 + k * stiff * Math.pow(s / cum[n - 1], 1.6));
  if (!par) { b.p1 = b.p2 = b.pts[0]; b.w1 = curve(giveOf(b, GIVE1), 0); b.w2 = cum.map(() => 0); return b; }
  const [w1, w2] = giveAt(par, b.pts[0]);
  b.p1 = par.p1; b.w1 = cum.map(() => w1); const own = par.p2 === par.p1; b.p2 = own ? b.pts[0] : par.p2; b.w2 = curve(giveOf(b, GIVE2) * (own ? 1 : 0.4), w2); // (a fork of a branch adds a little to that branch's turn)
  return b;
}
const swingOf = (p) => (Math.abs(Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 37.719)) * 43758.5453) % 1; // (from the joint as it was laid out)
// how far the piece of a limb nearest a point turns
function giveAt(b, q) {
  let best = 1e9, i0 = 0, u0 = 0;
  for (let i = 0; i < b.pts.length - 1; i++) {
    vA.copy(b.pts[i + 1]).sub(b.pts[i]); const u = clampT(vB.copy(q).sub(b.pts[i]).dot(vA) / Math.max(1e-9, vA.lengthSq())), d = vA.multiplyScalar(u).add(b.pts[i]).distanceToSquared(q);
    if (d < best) { best = d; i0 = i; u0 = u; }
  }
  return [b.w1[i0] + (b.w1[i0 + 1] - b.w1[i0]) * u0, b.w2[i0] + (b.w2[i0 + 1] - b.w2[i0]) * u0];
}
// give a piece of the tree (its skin, its twigs, its leaves) the limb it grows on; no limb: it stands on the trunk
export const LIMB_SPAN = 40; // (metres: the joints are packed as shares of it)
// (stiff: so many corners at a time turn as one, as a leaf spray does, by what its middle turns)
function onLimb(g, b = null, stiff = 1) {
  const p = g.attributes.position, A = new Float32Array(p.count * 4), B = new Float32Array(p.count * 4), C = new Float32Array(p.count * 2), q = new THREE.Vector3();
  if (b && b.w1) for (let i = 0; i < p.count; i += stiff) {
    q.set(0, 0, 0); for (let k = 0; k < stiff; k++) q.add(vN.fromBufferAttribute(p, i + k)); q.multiplyScalar(1 / stiff);
    const [w1, w2] = giveAt(b, q), S = LIMB_SPAN, sw = [swingOf(b.p1), swingOf(b.p2)];
    for (let k = i; k < i + stiff; k++) { A.set([b.p1.x / S, b.p1.y / S, b.p1.z / S, w1], k * 4); B.set([b.p2.x / S, b.p2.y / S, b.p2.z / S, w2], k * 4); C.set(sw, k * 2); }
  }
  g.setAttribute('aLimb1', new THREE.BufferAttribute(A, 4)); g.setAttribute('aLimb2', new THREE.BufferAttribute(B, 4)); g.setAttribute('aSwing', new THREE.BufferAttribute(C, 2));
  return g;
}
// the holds you climb a tree by (game/climbswim.js): short dead limbs broken off, each from a to b in the tree's own space
export const climbHolds = (list) => {
  const g = mergeTree(list.map(({ a, b, r }) => { const m = a.clone().lerp(b, 0.55); m.y -= a.distanceTo(b) * 0.03; return tube([a, m, b, b.clone().lerp(m, -0.06)], [r * 1.35, r, r * 0.8, r * 0.12], 6, [0.36, 0.3, 0.24]); }));
  g.computeBoundingSphere(); return g;
};
const mergeTree = (P) => merge(P.map((g) => (g.attributes.aLimb1 ? g : onLimb(g))), false);

// what a limb stops: capsules along it, as far out as it is thick enough to feel (every other length: the bends are slight)
function collide(b) {
  if (!LIMBS) return;
  const W = { b, from: LIMBS.length / 7 }; WOOD.push(W); capsules(b); W.to = LIMBS.length / 7;
}
function capsules(b) {
  const n = b.pts.length;
  for (let i = 0; i < n - 1;) { const j = Math.min(n - 1, i + 2), p = b.pts[i], q = b.pts[j]; if (b.radii[i] < 0.05) break; LIMBS.push(p.x, p.y, p.z, q.x, q.y, q.z, (b.radii[i] + b.radii[j]) / 2); i = j; }
}
// what a limb is called: the joint it hangs from, as the graphics card has it (pack, below). A branch goes by its own and by its limb's
const jointName = (p) => [p.x, p.y, p.z].map((v) => Math.round(Math.min(1, Math.max(-1, Math.fround(v / LIMB_SPAN))) * 32767) || 0).join(',');
const namesOf = (b) => (b.p2 === b.p1 ? [jointName(b.p1)] : [jointName(b.p2), jointName(b.p1)]);
// the bole's own foot: it spreads into roots, more on some sides than others
function foot(pts, radii, R, rnd, k = 1) {
  const ph = rnd() * 6.28, m = 3 + Math.floor(rnd() * 3);
  return (i, th) => { const y = pts[i].y; if (y > 1.6) return 1; const e = Math.exp(-Math.max(0, y) / (R * 0.75)); return 1 + k * e * (0.28 + 0.5 * Math.pow(0.5 + 0.5 * Math.cos(th * m + ph), 1.5) + 0.12 * Math.cos(th * 2 - ph)); };
}
// the bole: rings close together at the foot, where it flares, wider apart above
function bole(H, R, top, lean, rnd, steps) {
  const ys = [-0.4, 0, R * 0.5, R * 1.3, R * 2.8], y0 = ys[ys.length - 1];
  for (let i = 1; i <= steps; i++) ys.push(y0 + (H - y0) * i / steps);
  const a = rnd() * 6.28, bow = lean * H * 0.5 + 0.12, w1 = rnd() * 6.28, w2 = rnd() * 6.28, sway = 0.1 + R * 0.25;
  const pts = ys.map((y) => { const t = Math.max(0, y) / H; return new THREE.Vector3(Math.cos(a) * bow * t * (1.6 - 0.6 * t) + sway * Math.sin(t * 5 + w1) * t, y, Math.sin(a) * bow * t * (1.6 - 0.6 * t) + sway * Math.sin(t * 4.2 + w2) * t); });
  return { pts, radii: ys.map((y) => R + (top - R) * Math.pow(Math.max(0, y) / H, 1.15)), foot: 4 };
}
const trunkOf = (b) => { const o = []; for (let i = 0; i < b.pts.length - 1; i = i < b.foot ? b.foot : i + 1) { const j = i < b.foot ? b.foot : i + 1; o.push([b.pts[i].clone(), b.pts[j].clone(), b.radii[i], b.radii[j]]); } return o; };
// fewer rings, for the light model: the ends, and every kth between (the foot's are left out)
const thin = (b, k) => { const p = [], r = []; for (let i = 0; i < b.pts.length; i++) if (i === 0 || i === b.pts.length - 1 || (i >= (b.foot || 1) && (i - (b.foot || 1)) % k === 0)) { p.push(b.pts[i]); r.push(b.radii[i]); } return [p, r]; };

// ------------------------------------------------------------------ broadleaf species
// Both models of a tree, and its bare one, are given their skins from this one skeleton: nothing jumps where the detail changes
function skeleton(sp, seed) {
  sp = { sweep: 0.3, lift: 0.2, ...sp };
  const rnd = mulberry32(seed), limbs = [], tips = [];
  const lead = sp.leader || sp.limbLen * 0.5 * (sp.depth ? 1 : 0.6);
  const T = bole(sp.trunkH + lead, sp.trunkR, Math.max(0.015, sp.trunkR * 0.12), sp.lean || 0.03, rnd, sp.trunkH > 9 ? 7 : sp.trunkR < 0.15 ? 3 : 5);
  const yT = (y) => { let i = 0; while (i < T.pts.length - 2 && T.pts[i + 1].y < y) i++; const u = clampT((y - T.pts[i].y) / (T.pts[i + 1].y - T.pts[i].y)); return { p: T.pts[i].clone().lerp(T.pts[i + 1], u), d: T.pts[i + 1].clone().sub(T.pts[i]).normalize(), r: T.radii[i] + (T.radii[i + 1] - T.radii[i]) * u }; };
  const fork = (par, len, depth) => {
    if (depth === 0) { tips.push({ b: par, s: len }); return; }
    const n = sp.kids[sp.kids.length - depth], az = rnd() * 6.28;
    for (let i = 0; i < n; i++) {
      const o = at(par, sp.kidT + (1 - sp.kidT) * (i + 0.3 + rnd() * 0.4) / n * 0.95), l = len * sp.kidLen * (0.75 + rnd() * 0.5), r = Math.min(o.r * 0.78, par.radii[1] * sp.kidR);
      const b = lay(o.p, o.d, tilt(o.d, sp.kidAngle * (0.8 + rnd() * 0.6), az + i * 2.39996 + rnd() * 0.7), l, r, r * 0.35, depth > 1 ? 3 : 2, sp, rnd, o.r);
      b.depth = depth - 1; hang(b, par); limbs.push(b); fork(b, l, depth - 1);
    }
    // (the limb itself goes on past its last fork, to a leafy end of its own)
    tips.push({ b: par, s: len * 0.5 });
  };
  const nl = sp.limbs;
  for (let i = 0; i < nl; i++) {
    const t = sp.limbT + (1 - sp.limbT) * (i / Math.max(1, nl - 1)) * (0.85 + rnd() * 0.15), y = sp.trunkH * t + (i === nl - 1 ? 0 : (rnd() - 0.5) * 0.5), o = yT(y);
    const len = sp.limbLen * (0.75 + rnd() * 0.5) * (sp.leader ? 1 - t * 0.35 : 1), r = Math.min(o.r * 0.72, sp.trunkR * 0.5);
    const b = lay(o.p, o.d, tilt(UP, sp.limbAngle * (0.78 + rnd() * 0.45), i * 2.39996 + rnd() * 0.6), len, r, r * 0.3, 4, sp, rnd, o.r);
    b.depth = sp.depth; hang(b); limbs.push(b); fork(b, len, sp.depth);
  }
  // the leader forks too, near its top
  const kl = sp.depth ? Math.max(2, Math.round(sp.limbs / 2)) : 1;
  for (let i = 0; i < kl; i++) {
    const o = yT(sp.trunkH + lead * (0.35 + 0.5 * i / kl)), len = Math.max(lead * 0.6, sp.limbLen * 0.4) * (0.8 + rnd() * 0.4) * (1 - 0.3 * i / kl);
    const b = lay(o.p, o.d, tilt(UP, sp.limbAngle * 0.75 * (0.8 + rnd() * 0.4), i * 2.39996 + 1), len, o.r * 0.6, 0.02, 3, sp, rnd, o.r);
    b.depth = 0; hang(b); limbs.push(b); tips.push({ b, s: len });
  }
  tips.push({ b: { pts: T.pts.slice(-3), radii: T.radii.slice(-3) }, s: lead * 0.6 });
  return { T, limbs, tips, seed };
}
const clampT = (t) => Math.min(1, Math.max(0, t));

const B = REG.bark;
const SPECIES = {
  oak: { trunkH: 5.5, trunkR: 0.6, limbs: 5, limbT: 0.55, limbAngle: 0.95, limbLen: 7, depth: 2, kids: [3, 2], kidT: 0.35, kidAngle: 0.6, kidLen: 0.62, kidR: 0.55, taper: 0.6, droop: 0.12, wobble: 0.28, clump: 1.45, flat: 0.68, clumpsPerEnd: 2, bark: [0.4, 0.33, 0.25], leaf: [0.42, 0.37, 0.18], reg: REG.oak },
  maple: { trunkH: 4.2, trunkR: 0.45, limbs: 6, limbT: 0.6, limbAngle: 0.6, limbLen: 6.2, depth: 2, kids: [3, 2], kidT: 0.35, kidAngle: 0.55, kidLen: 0.6, kidR: 0.55, taper: 0.6, droop: 0.04, wobble: 0.2, clump: 1.3, flat: 0.85, clumpsPerEnd: 2, bark: [0.44, 0.38, 0.31], leaf: [0.5, 0.4, 0.19], reg: REG.maple },
  poplar: { trunkH: 17, trunkR: 0.55, limbs: 7, limbT: 0.72, limbAngle: 0.5, limbLen: 4.6, depth: 2, kids: [2, 2], kidT: 0.4, kidAngle: 0.5, kidLen: 0.6, kidR: 0.5, taper: 0.55, droop: 0.05, wobble: 0.18, clump: 1.25, flat: 0.8, clumpsPerEnd: 2, leader: 6, fH: 1.25, bark: [0.46, 0.41, 0.33], leaf: [0.56, 0.5, 0.25], reg: REG.tulip },
  sycamore: { trunkH: 6.5, trunkR: 0.55, limbs: 4, limbT: 0.6, limbAngle: 0.8, limbLen: 8, depth: 2, kids: [3, 2], kidT: 0.3, kidAngle: 0.6, kidLen: 0.6, kidR: 0.5, taper: 0.55, droop: 0.06, wobble: 0.38, clump: 1.35, flat: 0.75, clumpsPerEnd: 2, bark: [0.86, 0.82, 0.74], leaf: [0.4, 0.39, 0.2], reg: REG.maple, barkReg: REG.birch },
  beech: { trunkH: 5, trunkR: 0.5, limbs: 7, limbT: 0.5, limbAngle: 0.9, limbLen: 6, depth: 2, kids: [3, 2], kidT: 0.3, kidAngle: 0.55, kidLen: 0.62, kidR: 0.55, taper: 0.55, droop: 0.1, wobble: 0.16, clump: 1.2, flat: 0.5, clumpsPerEnd: 2, marcescent: true, bark: [0.62, 0.62, 0.58], leaf: [0.46, 0.43, 0.2], reg: REG.ovate },
  birch: { trunkH: 8, trunkR: 0.2, limbs: 6, limbT: 0.5, limbAngle: 0.65, limbLen: 3.6, depth: 1, kids: [2], kidT: 0.4, kidAngle: 0.5, kidLen: 0.6, kidR: 0.6, taper: 0.5, droop: 0.15, wobble: 0.22, clump: 0.85, flat: 0.8, clumpsPerEnd: 3, lean: 0.12, lift: -0.06, bark: [0.92, 0.9, 0.84], leaf: [0.6, 0.55, 0.26], reg: REG.ovate, barkReg: REG.birch },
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
  const sp = formOf(sp0, form), K = skeleton(sp, seed), rnd = mulberry32(seed + 99), P = [], reg = sp.barkReg;
  // the wood
  {
    const f = foot(K.T.pts, K.T.radii, sp.trunkR, mulberry32(seed + 3), sp.trunkR > 0.25 ? 1 : 0.5);
    if (lod) { const [p, r] = thin(K.T, 3); P.push(tube(p, r, 5, sp.bark, reg, 0.14)); } else P.push(tube(K.T.pts, K.T.radii, sp.trunkR > 0.25 ? 9 : 5, sp.bark, reg, 0.14, f));
  }
  for (const [q, w, r0, r1] of trunkOf(K.T)) if (LIMBS && r0 >= 0.05) LIMBS.push(q.x, q.y, q.z, w.x, w.y, w.z, (r0 + r1) * 0.5);
  for (const b of K.limbs) {
    collide(b);
    const r = b.radii[1];
    const e = b.pts.length - 1, m = e >> 1;
    if (!lod) { const [p, q] = r > 0.16 ? smoothed(b) : r > 0.05 ? [b.pts, b.radii] : thin(b, 2); P.push(onLimb(tube(p, q, r > 0.16 ? 6 : r > 0.09 ? 4 : 3, sp.bark, reg), b)); }
    else if (r > 0.13) P.push(onLimb(tube([b.pts[0], b.pts[m], b.pts[e]], [b.radii[1], b.radii[m], b.radii[e]], 3, sp.bark, reg), b));
    else if (r > (bare ? 0.015 : 0.045)) { P.push(onLimb(sliver(b.pts[0], b.pts[m], b.radii[1], b.radii[m], sp.bark, r * 99, reg), b), onLimb(sliver(b.pts[m], b.pts[e], b.radii[m], b.radii[e], sp.bark, r * 99, reg), b)); }
  }
  const crown = new THREE.Vector3(); let lo = 1e9, hi = -1e9, R = 0.5;
  for (const t of K.tips) { const e = t.b.pts[t.b.pts.length - 1]; crown.add(e); lo = Math.min(lo, e.y); hi = Math.max(hi, e.y); }
  crown.multiplyScalar(1 / K.tips.length); crown.y = lo + (hi - lo) * 0.4;
  for (const t of K.tips) { const e = t.b.pts[t.b.pts.length - 1]; R = Math.max(R, Math.hypot(e.x - crown.x, e.z - crown.z)); }
  const depthOf = (p) => clampT(Math.hypot((p.x - crown.x) / R, (p.y - crown.y) / Math.max(1, hi - crown.y), (p.z - crown.z) / R));
  if (bare) {
    // the fine twigs every limb ends in: they fan out and turn up at their ends
    for (const t of K.tips) for (let i = 0, n = lod ? 4 : 7; i < n; i++) {
      const o = at(t.b, 0.35 + 0.65 * (i + 1) / n), l = sp.clump * (0.7 + rnd() * 0.6), d = tilt(o.d, 0.25 + rnd() * 0.6, i * 2.39996 + rnd());
      const e = o.p.clone().addScaledVector(d, l); e.y += l * 0.16;
      if (lod || i % 2) { P.push(onLimb(sliver(o.p, e, lod ? 0.026 : 0.013, 0, sp.bark, i * 1.9, reg), t.b)); continue; }
      // (near by, every other one is a bow and not a rod: out along its branch, then up)
      const m = o.p.clone().lerp(e, 0.5).addScaledVector(o.d, l * 0.1); m.y -= l * 0.07;
      P.push(onLimb(bow(o.p, m, e, 0.014, 0.009, sp.bark, i * 1.9, reg), t.b));
    }
    // beech keeps its papery dead leaves on the lower crown all winter
    if (sp.marcescent) for (const t of K.tips) { const e = t.b.pts[t.b.pts.length - 1]; if (e.y < crown.y + 1 && rnd() < 0.7) P.push(onLimb(clump(e, sp.clump * 0.75, [0.66, 0.53, 0.33], 0.5, rnd, sp.reg), t.b, CARD)); }
    const g = mergeTree(P); g.userData.trunk = trunkOf(K.T); return g;
  }
  // the leaves: sprays along the outer half of every branch's end, held as flat as its kind holds them
  const want = sp.cards || 210, light = lod ? 1.9 : 1; let nth = 0; const per = Math.max(3, Math.min(14, Math.round(want / K.tips.length))), W = sp.clump * 1.42;
  for (const t of K.tips) {
   const cards = [], blooms = [];
   for (let i = 0; i < per; i++) {
    const o = at(t.b, 0.42 + 0.58 * Math.sqrt((i + 0.5) / per)), a = i * 2.39996 + rnd(), off = sp.clump * (0.15 + rnd() * 0.75);
    const p = o.p.clone().add(new THREE.Vector3(Math.cos(a) * off, (rnd() - 0.35) * off * (0.4 + sp.flat * 0.6), Math.sin(a) * off)), w = W * (0.75 + rnd() * 0.5), roll = rnd() * 6.283;
    const n = new THREE.Vector3(rnd() - 0.5, (rnd() - 0.3) * 0.8, rnd() - 0.5).normalize(); n.y += (1 - sp.flat) * 1.8 + 0.25; n.addScaledVector(p.clone().sub(crown).normalize(), 0.5);
    const col = shade(sp.leaf, rnd, 0.13, 0.66 + 0.42 * depthOf(p)), keep = nth++ % 4 === 0;
    // (the light model keeps one in four of the same sprays, each standing for four)
    if (!lod || keep) cards.push({ p, n, w: w * light, h: w * light, roll, col });
    if (sp.bloom && !lod && i % 3 === 1) blooms.push({ p: p.clone().add(new THREE.Vector3(0, w * 0.18, 0)), n, w: w * 0.75, h: w * 0.75, roll, col: sp.bloom });
   }
   if (cards.length) P.push(onLimb(leafCards(cards, sp.reg, crown), t.b, CARD)); if (blooms.length) P.push(onLimb(leafCards(blooms, sp.reg, crown), t.b, CARD));
  }
  const out = mergeTree(P);
  out.userData.trunk = trunkOf(K.T); // (the bole, length by length: [from, to, r0, r1], for what is fitted to it)
  return out;
}

// ------------------------------------------------------------------ conifers
// As the hardwoods: every branch is laid out whichever model is being made (the same draws of the dice), and the
// light one gives some of them a plainer skin and lets each spray stand for two or three.
const conSp = (droop, wobble, lift = 0, sweep = 0.12) => ({ droop, wobble, lift, sweep });
function conBole(H, R, seed, lod, BARK, lean = 0.012) {
  const rnd = mulberry32(seed + 1), T = bole(H, R, 0.03, lean, rnd, 7);
  for (const [q, w, r0, r1] of trunkOf(T)) if (LIMBS && r0 >= 0.05) LIMBS.push(q.x, q.y, q.z, w.x, w.y, w.z, (r0 + r1) * 0.5);
  const on = (y) => { let i = 0; while (i < T.pts.length - 2 && T.pts[i + 1].y < y) i++; const u = clampT((y - T.pts[i].y) / (T.pts[i + 1].y - T.pts[i].y)); return { p: T.pts[i].clone().lerp(T.pts[i + 1], u), r: T.radii[i] + (T.radii[i + 1] - T.radii[i]) * u }; };
  const [p, r] = thin(T, 3);
  return { T, on, skin: lod ? tube(p, r, 5, BARK) : tube(T.pts, T.radii, 9, BARK, REG.bark, 0.14, foot(T.pts, T.radii, R, rnd, 0.8)) };
}
// a conifer's branch: a thin skin near by, a sliver far off
// (its rings where it curves: the collar is lost in the needles). short: the last length is needles alone
const twig = (b, lod, BARK, short = 0) => { const n = b.pts.length - 1 - short; if (lod) return sliver(b.pts[0], b.pts[n], b.radii[1], 0.013, BARK, b.radii[1] * 99); const k = b.pts.map((_, i) => i).filter((i) => i !== 1 && i <= n); return tube(k.map((i) => b.pts[i]), k.map((i) => (i === n ? 0.008 : b.radii[i])), 3, BARK); };
// hemlock: flat drooping sprays in tiers, dark and dense, a nodding leader
function hemlock(seed, lod, form) {
  const rnd = mulberry32(seed), BARK = [0.38, 0.3, 0.24], NEED = [0.17, 0.21, 0.12], P = [], H = form === 'open' ? 16 : 20;
  const K = conBole(H, 0.55, seed, lod, BARK); P.push(K.skin);
  const y0 = form === 'open' ? 1.5 : 6.5, sp = conSp(0.24, 0.1); // (bowed over, so the wood stays under its needles)
  let row = 0;
  for (let y = y0; y < H - 0.6; y += 0.92 * (0.8 + rnd() * 0.4), row++) {
    const k = (y - y0) / (H - y0), Rk = ((form === 'open' ? 4.6 : 3.6) * Math.pow(1 - k, 0.85) + 0.5), n = 4 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.9 + y * 1.3, R = Rk * (0.72 + rnd() * 0.42), up = 0.18 - k * 0.1 + rnd() * 0.12, yy = y + (rnd() - 0.5) * 0.5, o = K.on(yy);
      const dir = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize(), r = 0.03 + 0.05 * (1 - k), b = lay(o.p, dir, dir, R, r, 0.012, 3, sp, rnd, o.r), tw = rnd() - 0.5, v = rnd(), v2 = rnd(), v3 = rnd();
      if (lod && (i + row) % 2) continue;
      collide(b);
      hang(b); P.push(onLimb(twig(b, lod, BARK, 1), b));
      const ink = (z) => shade(NEED, () => z, 0.18, 0.8 + 0.3 * k);
      const put = (t, len, da, dr, z) => { const s0 = at(b, t), ang = Math.atan2(s0.d.z, s0.d.x) + da; P.push(onLimb(spray(s0.p, ang, len, len * 0.8, Math.max(-0.2, -Math.asin(s0.d.y)) + dr, (z - 0.5) * 0.5 + (da > 0 ? 0.45 : da < 0 ? -0.45 : tw), ink(z), REG.hemlock), b)); };
      if (lod) { put(0.1, R * 1.12, i % 2 ? 0.12 : -0.12, 0.16, v); }
      else { put(0.08, R * 0.7, 0.32, 0.14, v); put(0.25, R * 0.72, -0.36, 0.2, v2); put(0.5, R * 0.62, 0.04, 0.3, v3); }
    }
  }
  const top = K.T.pts[K.T.pts.length - 1];
  P.push(clump(top.clone().add(new THREE.Vector3(0, -0.3, 0)), 0.6, NEED, 0.8, rnd, REG.hemlock, 0.12, lod ? 3 : 5));
  const g = mergeTree(P); g.userData.trunk = trunkOf(K.T); return g;
}

// white pine: tall, sparse, horizontal whorls with tufted ends — the forest's skyline
function whitePine(seed, lod, form) {
  const rnd = mulberry32(seed), BARK = [0.36, 0.3, 0.24], NEED = [0.26, 0.3, 0.18], P = [], H = 26;
  const K = conBole(H, 0.6, seed, lod, BARK); P.push(K.skin);
  const y0 = form === 'open' ? 2.8 : 11, whorls = form === 'open' ? 12 : 9, sp = conSp(0.05, 0.16, 0.22);
  for (let w = 0; w < whorls; w++) {
    const y = y0 + (w / whorls) * (H - y0 - 0.8) + rnd() * 0.6, k = (y - y0) / (H - y0), L0 = (form === 'open' ? 6.2 : 4.8) * (1 - k * 0.8) * (0.75 + 0.25 * Math.min(1, k * 5 + 0.3)) + 0.7, n = 4 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const gone = rnd() < 0.16, a = (i / n) * 6.283 + rnd() * 0.9 + w * 1.1, L = L0 * (0.65 + rnd() * 0.5), o = K.on(y + (rnd() - 0.5) * 0.25); // (missing limbs: wind damage)
      const dir = new THREE.Vector3(Math.cos(a), 0.06 + k * 0.35 + rnd() * 0.12, Math.sin(a)).normalize(), b = lay(o.p, dir, dir, L, 0.045 + 0.075 * (1 - k), 0.018, 4, sp, rnd, o.r), tr = mulberry32(seed + w * 31 + i);
      if (gone) continue;
      collide(b);
      hang(b); P.push(onLimb(twig(b, lod, BARK), b));
      const nt = lod ? 1 : 4;
      for (let t = 0; t < nt; t++) {
        const f = lod ? 0.78 : 0.45 + t * 0.183, e = at(b, f), s = (0.55 + tr() * 0.25) * (0.75 + L / 9) * (lod ? 2.1 : 1), off = (t % 2 ? 1 : -1) * s * 0.55 * (f < 0.95 ? 1 : 0);
        P.push(onLimb(clump(e.p.clone().add(new THREE.Vector3(-Math.sin(a) * off, s * 0.12, Math.cos(a) * off)), s, NEED, 0.4, tr, REG.pine, 0.14, lod ? 3 : 4), b, CARD));
      }
    }
  }
  P.push(clump(K.T.pts[K.T.pts.length - 1], 0.8, NEED, 0.9, rnd, REG.pine));
  const g = mergeTree(P); g.userData.trunk = trunkOf(K.T); return g;
}

// pitch pine: crooked dry-ridge pine with clumpy tufts and trunk sprouts
function pitchPine(seed, lod, form) {
  const rnd = mulberry32(seed), BARK = [0.38, 0.3, 0.23], NEED = [0.3, 0.32, 0.17], P = [], H = form === 'open' ? 10.5 : 14.5;
  const K = conBole(H, 0.36, seed, lod, BARK, 0.16); P.push(K.skin);
  const n = 13, y0 = H * (form === 'open' ? 0.28 : 0.48), sp = conSp(-0.02, 0.5, 0.25);
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), o = K.on(y0 + (H * 0.97 - y0) * k), a = i * 2.39996 + rnd(), L = (2.6 + rnd() * 1.8) * (1 - k * 0.55), dir = new THREE.Vector3(Math.cos(a), 0.15 + k * 0.6, Math.sin(a)).normalize();
    const b = lay(o.p, dir, dir, L, Math.min(o.r * 0.7, 0.13), 0.03, 4, sp, rnd, o.r), tr = mulberry32(seed + i * 17);
    collide(b);
    const [q, u] = thin(b, 2); hang(b); P.push(onLimb(tube(lod ? q : b.pts, lod ? u : b.radii, lod ? 3 : 5, BARK), b));
    for (const f of lod ? [0.85] : [0.5, 0.75, 1]) { const e = at(b, f), s = 0.62 + tr() * 0.3; P.push(onLimb(clump(e.p.clone().add(new THREE.Vector3((tr() - 0.5) * 0.5, 0.15, (tr() - 0.5) * 0.5)), s * (lod ? 1.7 : 1), NEED, 0.62, tr, REG.pine, 0.14, lod ? 4 : 5), b, CARD)); }
  }
  P.push(clump(K.T.pts[K.T.pts.length - 1].clone().add(new THREE.Vector3(0, 0.2, 0)), 0.9, NEED, 0.7, rnd, REG.pine));
  if (!lod) for (let i = 0; i < 5; i++) { const o = K.on(2 + rnd() * 5), a = rnd() * 6.28; P.push(clump(new THREE.Vector3(o.p.x + Math.cos(a) * o.r, o.p.y, o.p.z + Math.sin(a) * o.r), 0.3, NEED, 0.8, rnd, REG.pine, 0.14, 3)); }
  const g = mergeTree(P); g.userData.trunk = trunkOf(K.T); return g;
}

// red spruce: a dark narrow spire of bottlebrush branches — the high-summit forest
function spruce(seed, lod, form) {
  const rnd = mulberry32(seed), BARK = [0.36, 0.28, 0.22], NEED = [0.13, 0.17, 0.11], P = [], H = form === 'open' ? 14 : 18;
  const K = conBole(H, 0.4, seed, lod, BARK, 0.008); P.push(K.skin);
  const y0 = form === 'open' ? 0.9 : 4.5, sp = conSp(0.1, 0.08, 0.22);
  let row = 0;
  for (let y = y0; y < H - 0.7; y += 0.8 * (0.8 + rnd() * 0.4), row++) {
    const k = (y - y0) / (H - y0), Rk = (form === 'open' ? 3.0 : 2.4) * Math.pow(1 - k, 0.85) + 0.3, n = 4 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.8 + y * 1.7, R = Rk * (0.75 + rnd() * 0.4), o = K.on(y + (rnd() - 0.5) * 0.4), dir = new THREE.Vector3(Math.cos(a), 0.12 - (1 - k) * 0.25, Math.sin(a)).normalize();
      const b = lay(o.p, dir, dir, R, 0.025 + 0.04 * (1 - k), 0.012, 3, sp, rnd, o.r), tr = mulberry32(seed + row * 29 + i);
      if (lod && (i + row) % 2) continue;
      collide(b);
      hang(b); P.push(onLimb(twig(b, lod, BARK), b));
      // each branch a long bottlebrush: cards along it, tipped to either side
      const m = lod ? 1 : R > 1.2 ? 4 : 2;
      const cards = [];
      for (let j = 0; j < m; j++) { const e = at(b, 0.3 + 0.7 * (j + 0.6) / m), w = (0.62 + R * 0.3) * (0.85 + tr() * 0.3) * (lod ? 1.75 : 1), s = j % 2 ? 1 : -1; cards.push({ p: e.p.clone().add(new THREE.Vector3(-Math.sin(a) * 0.12 * s, 0.02, Math.cos(a) * 0.12 * s)), n: new THREE.Vector3(-Math.sin(a) * 0.95 * s + Math.cos(a) * 0.25, 1, Math.cos(a) * 0.95 * s + Math.sin(a) * 0.25), w: w * 1.3, h: w * 0.85, roll: 1.571 - a + (tr() - 0.5) * 0.5, col: shade(NEED, tr, 0.15, 0.8 + 0.3 * k) }); }
      P.push(onLimb(leafCards(cards, REG.spruce, new THREE.Vector3(0, y - 1, 0)), b, CARD));
    }
  }
  P.push(clump(K.T.pts[K.T.pts.length - 1].clone().add(new THREE.Vector3(0, -0.35, 0)), 0.42, NEED, 1.0, rnd, REG.spruce));
  const g = mergeTree(P); g.userData.trunk = trunkOf(K.T); return g;
}

function snagTree(seed, lod) {
  const rnd = mulberry32(seed), C = [0.6, 0.55, 0.48], P = [], H = 9 + rnd() * 4;
  const T = bole(H, 0.42, 0.11, 0.05, rnd, 5), [p, r] = thin(T, 2);
  for (const [q, w, r0, r1] of trunkOf(T)) if (LIMBS) LIMBS.push(q.x, q.y, q.z, w.x, w.y, w.z, (r0 + r1) * 0.5);
  const f = foot(T.pts, T.radii, 0.42, rnd);
  P.push(lod ? tube(p, r, 5, C) : tube(T.pts, T.radii, 8, C, REG.bark, 0.14, f));
  // broken off at the top: a splintered end
  const e = T.pts[T.pts.length - 1];
  for (let i = 0; i < 4; i++) { const g = tube([e.clone().add(new THREE.Vector3(Math.cos(i * 1.6) * 0.05, -0.15, Math.sin(i * 1.6) * 0.05)), e.clone().add(new THREE.Vector3(Math.cos(i * 1.6) * 0.09, 0.25 + rnd() * 0.45, Math.sin(i * 1.6) * 0.09))], [0.06, 0.008], 3, C); if (!lod || i < 1) P.push(g); } // (the same draws of the dice for both models)
  for (let i = 0; i < 7; i++) {
    const o = at({ pts: T.pts.slice(T.foot), radii: T.radii.slice(T.foot) }, 0.2 + rnd() * 0.75), d = tilt(UP, 0.8 + rnd() * 0.7, i * 2.39996 + rnd());
    const b = lay(o.p, o.d, d, 0.7 + rnd() * rnd() * 3, 0.08, 0.022, 3, conSp(0.05, 0.5), rnd, o.r);
    if (lod && i > 3) continue;
    collide(b); const [q, u] = thin(b, 2); hang(b, null, 0.35); P.push(onLimb(tube(lod ? q : b.pts, lod ? u : b.radii, lod ? 3 : 5, C), b)); // (dead wood: stiff)
  }
  if (!lod) for (let i = 0; i < 3; i++) P.push(prep(new THREE.CylinderGeometry(0.28, 0.12, 0.08, 6), [0.7, 0.6, 0.45], M(T.pts[5].x * 0.4 + Math.cos(i) * 0.25, 1.5 + i * 1.1, T.pts[5].z * 0.4 + Math.sin(i) * 0.25)));
  const g = mergeTree(P); g.userData.trunk = trunkOf(T); return g;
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
    P.push(...stem([new THREE.Vector3(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15), mid, top], [0.06, 0.045, 0.025], [0.36, 0.29, 0.22]));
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
    P.push(...stem([new THREE.Vector3(0, 0, 0), mid, top], [0.045, 0.035, 0.02], [0.4, 0.32, 0.24]));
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
    P.push(...stem([p0, p1, p2, p3], [0.016, 0.013, 0.01, 0.007], CANE));
    for (const q of [p1.clone().lerp(p2, 0.3), p2, p1.clone().lerp(p0, 0.3)]) P.push(clump(q, 0.3 + rnd() * 0.1, LEAF, 0.6, rnd, REG.maple));
  }
  return merge(P, false);
}

// --------------------------------------------------------------- herb layer
function fernRosette(seed, n, len, reach, rise, tip, w, col) {
  const rnd = mulberry32(seed);
  const P = [];
  // (two rounds: the old fronds lying out low, the young ones standing in the middle of them)
  for (let f = 0; f < n; f++) {
    const young = f % 3 === 0, a = f * 2.39996 + rnd() * 0.5, l = len * (young ? 0.6 + rnd() * 0.25 : 0.8 + rnd() * 0.4);
    P.push(frond((rnd() - 0.5) * 0.08, 0, (rnd() - 0.5) * 0.08, a, l, reach * (young ? 0.65 : 1), 1.35 * rise * (young ? 1.35 : 0.75 + rnd() * 0.4), tip * (0.8 + rnd() * 0.5), w * l, col, REG.fern));
  }
  return merge(P, false);
}
// (the light doesn't get down among the stems: a plant is darkest at its foot)
function rooted(g, h) { const p = g.attributes.position, c = g.attributes.color; for (let i = 0; i < p.count; i++) { const k = 0.55 + 0.45 * clampT(p.getY(i) / h); c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); } return g; }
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
    P.push(rooted(prep(g, [0.46, 0.43, 0.22], null, 0.12, true), 0.45));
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
// goldenrod: wands leafed all the way up, each ending in a plume of small arching sprays that all lean the one way
function goldenrod() {
  const rnd = mulberry32(91), P = [], STEM = [0.4, 0.42, 0.2], LEAF = [0.3, 0.37, 0.15], GOLD = [0.88, 0.68, 0.16];
  for (let i = 0; i < 6; i++) {
    const x = (rnd() - 0.5) * 0.5, z = (rnd() - 0.5) * 0.5, h = 0.75 + rnd() * 0.45, a = rnd() * 6.28, L = 0.1 + rnd() * 0.12, ca = Math.cos(a), sa = Math.sin(a);
    const on = (t) => new THREE.Vector3(x + ca * L * t * t, h * t, z + sa * L * t * t);
    P.push(tube([on(0), on(0.55), on(1)], [0.011, 0.009, 0.005], 3, STEM));
    for (let k = 0; k < 7; k++) { const q = on(0.18 + k * 0.09); P.push(sprig(q.x, q.y, q.z, k * 2.39996 + rnd(), 0.2 - k * 0.012, 0.9, 0.35, 0.45, 0.05, LEAF, REG.grass)); }
    for (let k = 0; k < 6; k++) { const q = on(0.78 + k * 0.045), l = 0.24 - k * 0.026; P.push(sprig(q.x, q.y, q.z, a + (k % 2 ? 1 : -1) * (1.25 - k * 0.2) + (rnd() - 0.5) * 0.3, l, 0.85, 0.75, 0.75, 0.095, GOLD, REG.spruce, 0.1)); }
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
  const rnd = mulberry32(113), P = [], C = [0.42, 0.34, 0.26], sp = conSp(0, 0.35);
  for (let i = 0; i < 3; i++) {
    const a = rnd() * 6.28, L = 0.9 + rnd() * 1.5, d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), b = lay(new THREE.Vector3((rnd() - 0.5) * 0.7, 0.04, (rnd() - 0.5) * 0.7), d, d, L, 0.022 + rnd() * 0.026, 0.008, 4, sp, rnd);
    const lie = (q) => { for (const p of q.pts) p.y = 0.03 + Math.abs(p.y - 0.03) * 0.45; return q; }; // (it lies on the ground, propped on its forks)
    P.push(tube(lie(b).pts, b.radii, 4, C));
    for (let k = 0; k < 3; k++) { const o = at(b, 0.3 + k * 0.22), e = tilt(o.d, 0.75, k * 3.1 + rnd()), t = lay(o.p, o.d, e, L * (0.32 - k * 0.06), o.r * 0.6, 0.004, 2, sp, rnd, o.r); P.push(tube(lie(t).pts, t.radii, 3, C)); }
  }
  return merge(P, false);
}
function pebbles() {
  const rnd = mulberry32(127), P = [];
  for (let i = 0; i < 8; i++) { const r = 0.07 + rnd() * rnd() * 0.15, v = 0.85 + rnd() * 0.3; P.push(boulder(i + 3, 0, [0.55 * v, 0.52 * v, 0.48 * v], 5, 0.8).applyMatrix4(M((rnd() - 0.5) * 1.2, r * 0.25, (rnd() - 0.5) * 1.2, rnd() * 0.4, rnd() * 3, 0, r * 1.25, r * 0.65, r))); }
  return merge(P, false);
}
function rockG(mossy) {
  const g = boulder(13, 2, [0.5, 0.48, 0.44]);
  if (mossy) mossify(g, 1, [0.26, 0.31, 0.13], 5);
  return merge([g], false);
}
// two leaves of one bed, broken off together: wide, low, square-edged (shale and limestone part like this)
function slabrock() {
  const P = [boulder(61, 2, [0.5, 0.48, 0.44], 9, 0.74).applyMatrix4(M(0, -0.22, 0, 0, 0, 0, 1.12, 0.62, 0.95)), boulder(64, 2, [0.54, 0.52, 0.47], 9, 0.7).applyMatrix4(M(0.12, 0.34, -0.06, 0.05, 0.5, -0.04, 0.88, 0.4, 0.74))].map((g) => mergeVertices(g));
  const g = merge(P, false); g.userData.parts = P.map((q) => q.attributes.position.count);
  return g;
}
// a corestone: rock with no beds in it rots inward from its joints and what is left in the middle is round; so is
// what a creek has rolled
function roundrock() {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = 0.97 + 0.07 * Math.sin(x * 2.3 + 1.1) * Math.cos(z * 2.1 - 0.4) + 0.05 * Math.sin(y * 3.1 + x * 1.7) + 0.02 * Math.sin(z * 7.1 + y * 5.3), sq = 1 / Math.pow(x ** 4 + y ** 4 + z ** 4, 0.09); // (a little square yet)
    p.setXYZ(i, x * t * sq * 0.92, y * t * sq * 0.84, z * t * sq * 0.88);
  }
  return merge([prep(g, [0.5, 0.48, 0.44], null, 0.1)]);
}
function outcrop() {
  const rnd = mulberry32(131);
  const P = [];
  // (four beds, one on another, each broken back along the same two sets of joints: square to them, and a little further
  // back the higher it lies)
  for (let i = 0; i < 4; i++) P.push(mergeVertices(boulder(40 + i, 2, [0.52, 0.5, 0.45], 8, 0.72, 0.16).applyMatrix4(M((rnd() - 0.5) * 1.3, 0.3 + i * 0.35, (rnd() - 0.5) * 1.3, (rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.14, (rnd() - 0.5) * 0.05, 2.05 - i * 0.17 + rnd() * 0.35, 0.55, 1.6 - i * 0.14 + rnd() * 0.3)), 1e-5));
  const g = merge(P, false); g.userData.parts = P.map((q) => q.attributes.position.count); // (chunks.js rockColliders takes each slab's own edges)
  mossify(g, 0.55, [0.36, 0.38, 0.22], 7); // lichen and moss on the ledges
  return g;
}
function mossyLog() {
  const rnd = mulberry32(17), C = [0.36, 0.28, 0.2], P = [], pts = [], radii = [];
  for (let i = 0; i <= 7; i++) { const t = i / 7; pts.push(new THREE.Vector3(-2.1 + t * 4.2, 0.05 * Math.sin(t * 5.1), 0.07 * Math.sin(t * 4 + 1))); radii.push((0.36 - 0.06 * t) * (1 + 0.05 * Math.sin(t * 17))); }
  P.push(tube(pts, radii, 9, C, REG.bark, 0.14, (i, th) => 1 + 0.06 * Math.sin(th * 3 + i * 1.7)));
  const b = lay(new THREE.Vector3(0.75, 0.1, 0.05), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0.45, 0.85, 0.2).normalize(), 0.75, 0.08, 0.03, 3, conSp(0, 0.4), rnd, 0.3); P.push(tube(b.pts, b.radii, 5, C));
  // (its broken ends: pale wood, not cut square)
  for (const s of [0, 1]) { const q = pts[s * 7], e = new THREE.CircleGeometry(radii[s * 7] * 0.97, 9); e.rotateY(s ? Math.PI / 2 : -Math.PI / 2); const a = e.attributes.position; a.setX(0, (s ? -1 : 1) * 0.14); P.push(prep(e, [0.55, 0.44, 0.31], M(q.x, q.y, q.z), 0.12)); }
  const g = merge(P, false); mossify(g, 0.9, [0.26, 0.31, 0.13], 11);
  return g;
}
// a windthrown tree: the root plate stood on edge with its soil, the trunk lying out along +x
function windthrow(lite = false) { // (lite: the same tree from some way off, world/florapool.js)
  const rnd = mulberry32(161);
  const P = [];
  const BARK = [0.4, 0.32, 0.24];
  P.push(rootPlate(1.5, 161, true, lite).applyMatrix4(M(0, 1.0, 0, 0, 0, -Math.PI / 2))); // (up its trunk is +x now)
  // the trunk, broken off at the top, with a few snapped limbs
  P.push(tube([new THREE.Vector3(-0.15, 1.0, 0), new THREE.Vector3(0.3, 0.98, 0), new THREE.Vector3(1.0, 0.94, 0.02), new THREE.Vector3(5.5, 0.7, 0.15), new THREE.Vector3(11, 0.45, 0.3)], [0.66, 0.54, 0.43, 0.36, 0.28], lite ? 5 : 9, BARK)); // (flaring into its roots)
  for (let i = 0; i < 4; i++) {
    const x = 4 + i * 1.8, a = rnd() * 6.28;
    P.push(limb(new THREE.Vector3(x, 0.75 - x * 0.03, 0.1), new THREE.Vector3(x + 0.6, 0.75 + Math.sin(a) * 0.9 + 0.5, Math.cos(a) * 1.1), 0.08, 0.04, lite ? 3 : 4, BARK));
  }
  const g = merge(P, false); g.userData.solid = [P[0], P[1]].reduce((n, q) => n + (q.index || q.attributes.position).count / 3, 0); // (its first so many triangles: rocktops.js solidOf)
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
    P.push(rooted(prep(g, [0.64, 0.43, 0.31], null, 0.1, true), 0.5)); // (tawny: kept out of the leaf tint, which would turn it scarlet in autumn)
  }
  return merge(P, false);
}
// staghorn sumac: a clonal thicket of crooked stems forking at the top into spreading compound leaves,
// the upright dark-red fruit cones standing on into winter
function sumac(bare) {
  const rnd = mulberry32(103);
  const P = [], STEM = [0.42, 0.35, 0.27], LEAF = [0.36, 0.38, 0.15], FRUIT = [0.46, 0.11, 0.08];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + rnd() * 0.6, r = 0.2 + rnd() * 0.9, H = 1.3 + rnd() * 1.4, base = new THREE.Vector3(Math.cos(a) * r, -0.1, Math.sin(a) * r);
    const mid = base.clone().add(new THREE.Vector3((rnd() - 0.4) * 0.5 * Math.cos(a), H * 0.6, (rnd() - 0.4) * 0.5 * Math.sin(a))), bow = base.clone().lerp(mid, 0.5); bow.x += (rnd() - 0.5) * 0.16; bow.z += (rnd() - 0.5) * 0.16;
    P.push(tube([base, bow, mid], [0.045, 0.036, 0.03], 5, STEM));
    for (let k = 0; k < 3; k++) {
      // (an antler's fork: out, then up; the long leaves stand in a wheel round the end of it and hang at their tips)
      const d = tilt(UP, 0.6 + rnd() * 0.35, k * 2.1 + rnd()), L = H * 0.32 + rnd() * 0.3, el = mid.clone().addScaledVector(d, L * 0.55), tip = el.clone().add(new THREE.Vector3(d.x * L * 0.25, L * 0.5, d.z * L * 0.25));
      P.push(tube([mid.clone().addScaledVector(d, -0.03), el, tip], [0.028, 0.02, 0.013], 4, STEM));
      if (!bare) for (let f = 0; f < 6; f++) { const q = el.clone().lerp(tip, 0.35 + f * 0.13); P.push(frond(q.x, q.y, q.z, f * 2.39996 + k, 0.62 + rnd() * 0.22, 0.95, 0.42, 0.62, 0.26, LEAF, REG.fern, 0.16, 3)); }
      if (k === 0 || rnd() < 0.4) P.push(tube([tip, tip.clone().add(new THREE.Vector3(0.005, 0.05, 0)), tip.clone().add(new THREE.Vector3(0.012, 0.13, 0.004)), tip.clone().add(new THREE.Vector3(0.02, 0.21, 0.008))], [0.014, 0.045, 0.036, 0.004], 6, FRUIT)); // (the fruit: a tight red spindle)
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
  const rnd = mulberry32(seed), C = [0.66, 0.64, 0.6], P = [], H = 11 + rnd() * 3, T = bole(H, 0.58, 0.2, 0.02, rnd, 5), [p, r] = thin(T, 2);
  for (const [q, w, r0, r1] of trunkOf(T)) if (LIMBS) LIMBS.push(q.x, q.y, q.z, w.x, w.y, w.z, (r0 + r1) * 0.5);
  P.push(lod ? tube(p, r, 5, C, REG.bark, 0.12) : tube(T.pts, T.radii, 9, C, REG.bark, 0.12, foot(T.pts, T.radii, 0.58, rnd)));
  for (let i = 0; i < 6; i++) {
    const o = at({ pts: T.pts.slice(T.foot), radii: T.radii.slice(T.foot) }, 0.25 + rnd() * 0.7), b = lay(o.p, o.d, tilt(UP, 0.9 + rnd() * 0.5, i * 2.39996 + rnd()), 0.6 + rnd() * 2.2, 0.13, 0.045, 3, conSp(0.02, 0.45), rnd, o.r);
    if (lod && i > 2) continue;
    collide(b); const [q, u] = thin(b, 2); hang(b, null, 0); P.push(onLimb(tube(lod ? q : b.pts, lod ? u : b.radii, lod ? 3 : 5, C, REG.bark, 0.12), b)); // (too stiff to stir)
  }
  const e = T.pts[T.pts.length - 1]; // the splintered top
  for (let k = 0; k < (lod ? 1 : 5); k++) { const a = k * 1.3; P.push(tube([new THREE.Vector3(e.x + Math.cos(a) * 0.1, H - 0.25, e.z + Math.sin(a) * 0.1), new THREE.Vector3(e.x + Math.cos(a) * 0.16, H + 0.35 + rnd() * 0.9, e.z + Math.sin(a) * 0.16)], [0.09, 0.01], 3, [0.72, 0.68, 0.6])); }
  const g = mergeTree(P); g.userData.trunk = trunkOf(T); return g;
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
  // the bole at height y: its centre and radius (the length it falls in; the bole's skin has nine
  // sides, so between its corners it lies at r·cos(π/9), and it still spreads a little toward its foot)
  const at = (y) => { for (const [a, b, r0, r1] of T) if (y >= a.y && y <= b.y) { const f = (y - a.y) / (b.y - a.y); return { cx: a.x + (b.x - a.x) * f, cz: a.z + (b.z - a.z) * f, r: r0 + (r1 - r0) * f }; } const [a, b, , r1] = T[T.length - 1]; return { cx: b.x, cz: b.z, r: r1 }; };
  for (let g = 0; g < 6; g++) {
    const a0 = rnd() * 6.28, y0 = 1.2 + rnd() * 2.0, len = 0.25 + rnd() * 0.2;
    for (let k = 0; k < 4; k++) {
      const pts = [];
      const R0 = T[0][2], face = (a, r, y) => { const S = 2 * Math.PI / 9, psi = ((a % S) + S) % S; return r * (1 + 0.9 * Math.exp(-y / (R0 * 0.75))) * Math.cos(Math.PI / 9) / Math.cos(psi - Math.PI / 9); };
      for (let t = 0; t <= 4; t++) { const f = t / 4, y = y0 + f * len, B = at(y), a = a0 + (k - 1.5) * 0.07 / Math.max(0.2, B.r) + f * 0.05, r = face(a, B.r, y) * 1.01 + 0.004; pts.push(new THREE.Vector3(B.cx + Math.cos(a) * r, y, B.cz + Math.sin(a) * r)); }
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
  P.push(rootPlate(0.95, 7, true).applyMatrix4(M(-2.4, 0.9, 0.6, 0, 0, -Math.PI / 2 + 0.3))); // (washed: more root than earth)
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
  return mergeTree(P);
}

export const CANOPY = ['hemlock', 'whitepine', 'pitchpine', 'spruce', 'poplar', 'oak', 'maple', 'beech', 'birch', 'sycamore'];
const BROAD = ['poplar', 'oak', 'maple', 'beech', 'birch', 'sycamore'];
const CONIFER = { hemlock, whitepine: whitePine, pitchpine: pitchPine, spruce };
const SEEDS = { hemlock: 21, whitepine: 33, pitchpine: 45, spruce: 53, poplar: 1102, oak: 1051, maple: 1085, beech: 1093, birch: 1085, sycamore: 1136 };

export function buildFlora() {
  const lod0 = {}, lod1 = {}, bare0 = {}, bare1 = {}, limbs = {}, limbNames = {}, wood = {};
  const grown = (type, fn) => {
    LIMBS = []; WOOD = [];
    lod0[type] = fn(false);
    limbs[type] = new Float32Array(LIMBS);
    // (the names of the limb each capsule belongs to, none for the bole; and each limb's line, for the hatchet)
    limbNames[type] = []; wood[type] = WOOD.map(({ b, from, to }) => { const names = namesOf(b); for (let k = from; k < to; k++) limbNames[type][k] = names; return { names, pts: b.pts, radii: b.radii }; });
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
    // (and the joints its limbs turn about, by the same stretch)
    for (const n of ['aLimb1', 'aLimb2']) { const q = g.attributes[n].array; for (let i = 0; i < q.length; i += 4) { const k = 1 + (kr - 1) * smooth(0.6, 2.5, Math.hypot(q[i], q[i + 2]) * LIMB_SPAN); q[i] *= k; q[i + 2] *= k; q[i + 1] *= ky; } }
    g.attributes.position.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
  };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (const k in lod1) if (lod0[k]) fit(lod1[k], lod0[k]);
  for (const k in bare1) if (bare0[k]) fit(bare1[k], bare0[k]);
  // the shrubs that fill the woods have a light model too (world/florapool.js: past some 24 m)
  LIGHTER = true; for (const [k, fn] of [['rhodo', rhodo], ['laurel', laurelShrub], ['blueberry', blueberry], ['bramble', bramble]]) lod1[k] = fn(); LIGHTER = false;
  lod1.windthrow = windthrow(true);
  // how tall each species stands (up its trunk: climbing), and how far its limbs reach (for collision queries)
  const dims = {}, reach = {};
  for (const k in lod0) {
    const e = ext(lod0[k]); dims[k] = { h: e.y1 * 0.95, r: e.rC }; // (the very leader bends under you)
    const L = limbs[k];
    let R = 0;
    for (let i = 0; i < L.length; i += 7) R = Math.max(R, Math.hypot(L[i], L[i + 2]) + L[i + 6], Math.hypot(L[i + 3], L[i + 5]) + L[i + 6]);
    reach[k] = R;
  }
  const near = {
    ...lod0,
    rhodo: rhodo(), laurel: laurelShrub(), blueberry: blueberry(), sapling: broadleafTree(SPECIES.sapling, 77, true), bramble: bramble(), cane: cane(),
    fern: fernRosette(83, 9, 0.8, 0.85, 0.55, 0.5, 0.42, [0.4, 0.45, 0.19]),
    cfern: fernRosette(87, 11, 1.05, 0.55, 0.78, 0.3, 0.32, [0.38, 0.42, 0.18]),
    xfern: fernRosette(89, 13, 0.55, 0.9, 0.4, 0.45, 0.34, [0.2, 0.27, 0.13]),
    grass: grassTuft(), goldenrod: goldenrod(), aster: aster(), reeds: reeds(), moss: moss(), mayapple: mayapple(), trillium: trillium(),
    branchfall: branchfall(), log: mossyLog(), stump: stump(), shroom: shroomDecor(), pebbles: pebbles(),
    rock: rockG(false), mrock: rockG(true), slabrock: slabrock(), roundrock: roundrock(), outcrop: outcrop(), windthrow: windthrow(), rootplate: rootPlate(1.35, 5), // (a tree the storm has just put over: aftermath.js)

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
  // every corner shared by the faces that meet there: a tube's skin and a leaf card take a third to a quarter of the
  // vertices they were laid out with, and the card works out each corner once
  // and each corner is packed small for the graphics card: normal, colour and place in the atlas in four bytes apiece
  // (24 bytes a corner instead of 44, and 20 more where there are limbs to bend; the positions stay whole, the game reads them)
  const pack = (g) => {
    const A = g.attributes, n = A.position.count, put = (name, T, size, k, lo) => { const a = A[name]; if (!a || !(a.array instanceof Float32Array)) return; const o = new T(n * size); for (let i = 0; i < n; i++) for (let c = 0; c < a.itemSize; c++) o[i * size + c] = Math.round(Math.min(1, Math.max(lo, a.array[i * a.itemSize + c])) * k); g.setAttribute(name, new THREE.BufferAttribute(o, size, true)); };
    put('normal', Int8Array, 4, 127, -1); put('uv', Uint16Array, 2, 65535, 0); put('aLimb1', Int16Array, 4, 32767, -1); put('aLimb2', Int16Array, 4, 32767, -1); put('aSwing', Uint8Array, 4, 255, 0);
    // (three bytes of colour and one to spare; told to three.js as three, or every material here would be compiled twice over)
    if (A.color) { put('color', Uint8Array, 4, 255, 0); g.setAttribute('color', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(g.attributes.color.array, 4), 3, 0, true)); }
  };
  const weld = (set) => { for (const k in set) { const g = set[k]; if (g.index) { g.computeBoundingBox(); continue; } const w = mergeVertices(g, 1e-5); w.userData = g.userData; w.computeBoundingBox(); w.computeBoundingSphere(); set[k] = w; } };
  // (one material draws the trees, one the young ones and orchard: a plant of either with no limbs of its own says so)
  for (const set of [near, lod1, bare0, bare1]) for (const k in set) if ((MAT_OF[k] === 'tree' || MAT_OF[k] === 'young') && !set[k].attributes.aLimb1) onLimb(set[k]);
  weld(near); weld(lod1); weld(bare0); weld(bare1);
  for (const set of [near, lod1, bare0, bare1]) for (const k in set) pack(set[k]);
  return { near, lod1, dims, bare0, bare1, limbs, limbNames, wood, reach };
}
