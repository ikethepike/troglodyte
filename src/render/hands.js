import * as THREE from 'three';
import { prep, SOLID_UV } from '../world/geometries.js';

// Your own hand and arm, as you see them holding things. One builder for every tool, so the torch, the
// hatchet, the pole, the glasses and the lantern are all held by the same hand.
//
// The hand is sculpted, not assembled. Fingers, palm, thumb and wrist are described as soft volumes
// (distance fields: tapered capsules and a rounded slab) and blended into each other the way flesh joins,
// with a wide blend where the thumb's ball runs into the palm and a narrow one between neighbouring
// fingers so that a crease is left there. The one skin over all of it is then meshed (surface nets on a
// 5 mm grid, normals from the field itself). Assembled from separate tubes and balls, every piece gets
// its own ink outline and the hand reads as bones; as one skin, the ink draws only the silhouette and
// the creases between the fingers.
//   - four fingers of three bones each, closed round the handle so that every bone lies against it (a
//     polygon standing on the handle's circle), thinner handles closing the fist tighter;
//   - the thumb locked round the near side above the first finger;
//   - colour from the same field: the skin darkens down in the creases, the knuckles are a little redder,
//     and the nails are paler ovals on the last bones;
//   - a turned-back cuff and a forearm in a wool sleeve that hangs in a few folds and leaves the picture
//     at the bottom corner, where your elbow would be.
// Model units are those of the things held (the view models are drawn at 0.33 to 0.5 scale).

const SKIN = [0.52, 0.33, 0.22], BLUSH = [0.52, 0.27, 0.19], NAIL = [0.66, 0.49, 0.41], DEEP = [0.26, 0.13, 0.09];
const SLEEVE = [0.34, 0.22, 0.13], FOLD = [0.27, 0.17, 0.1], CUFF = [0.42, 0.29, 0.18];
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// a tapered capsule from a to b as numbers, for the field
const seg = (a, b, ra, rb) => { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z; return [a.x, a.y, a.z, dx, dy, dz, 1 / Math.max(dx * dx + dy * dy + dz * dz, 1e-9), ra, rb]; };
const dseg = (s, x, y, z) => {
  const px = x - s[0], py = y - s[1], pz = z - s[2], t = Math.min(1, Math.max(0, (px * s[3] + py * s[4] + pz * s[5]) * s[6]));
  const ex = px - s[3] * t, ey = py - s[4] * t, ez = pz - s[5] * t;
  return Math.sqrt(ex * ex + ey * ey + ez * ez) - (s[7] + (s[8] - s[7]) * t); // (not Math.hypot, several times slower: this is asked some millions of times)
};

// The right hand closed round a handle of radius R along +y through the origin, the forearm leaving along
// dl: the field and what the colouring needs to know.
function sculpt(R, dl) {
  const fr0 = 0.0215, rho = Math.max(R, 0.02) + fr0 - 0.002;
  const at = (th, r, y) => V(Math.cos(th) * r, y, -Math.sin(th) * r); // (angle from +x round through the far side)
  const fingers = [], knuckles = [], joints = [], nails = [];
  [[0.063, 0.95, 1.0], [0.021, 1.0, 1.02], [-0.021, 0.94, 0.98], [-0.06, 0.79, 0.87]].forEach(([y, len, thick], i) => {
    const fr = fr0 * thick, t = [0.07 * len, 0.036 * len, 0.03 * len, 0.024 * len]; // tangent lengths: knuckle, two joints, tip
    let th = -0.8 + i * 0.06; // (the knuckle: on the right, a little toward you; the little finger's further round)
    const p = [];
    for (let k = 0; k < 4; k++) {
      if (k) th += Math.atan(t[k] / rho);
      p.push(at(th, Math.hypot(rho, t[k]) + (k === 0 ? 0.004 : 0), y * (k === 0 ? 1.04 : 1)));
      th += Math.atan(t[k] / rho);
    }
    fingers.push([seg(p[0], p[1], fr * 1.1, fr * 1.02), seg(p[1], p[2], fr * 1.02, fr * 0.95), seg(p[2], p[3], fr * 0.95, fr * 0.84)]);
    knuckles.push(p[0]); joints.push([p[0], fr * 1.5], [p[1], fr * 1.25], [p[2], fr * 1.1]);
    const rad = V(p[3].x, 0, p[3].z).normalize(), tan = p[3].clone().sub(p[2]).normalize();
    nails.push({ c: p[3].clone().addScaledVector(tan, -0.004).addScaledVector(rad, fr * 0.8), tan, rad, side: UP.clone(), l: 0.017 * thick, w: 0.0135 * thick });
  });
  const kc = knuckles[0].clone().add(knuckles[3]).multiplyScalar(0.5);
  const wrist = kc.clone().add(V(0.36, -0.3, 0.88).normalize().multiplyScalar(0.215));
  // the thumb: out of the wrist's upper side, round the near side of the handle above the first finger
  const rt = Math.max(R, 0.02) + 0.024;
  const t0 = wrist.clone().lerp(knuckles[0], 0.3).add(V(-0.012, 0.045, 0.004)), t1 = at(-1.42, rt + 0.03, 0.104), t2 = at(-2.08, rt + 0.006, 0.112), t3 = at(-2.7, rt, 0.106);
  { const rad = V(t3.x, 0, t3.z).normalize(), tan = t3.clone().sub(t2).normalize(); nails.push({ c: t3.clone().addScaledVector(tan, -0.004).addScaledVector(rad, 0.019), tan, rad, side: UP.clone(), l: 0.019, w: 0.016 }); }
  return flesh({ fingers, knuckles, joints, nails, wrist, thumb: [t0, t1, t2, t3] }, dl);
}

// The right hand open and flat, as it goes into the water: palm down (-y), the fingers together along -z and a
// little curled, the thumb lying alongside on the left; the knuckles' row through the origin.
function sculptOpen(dl) {
  const fr0 = 0.0215, fingers = [], knuckles = [], joints = [], nails = [];
  [[-0.063, 0.002, 0.95, 1.0, 0.05], [-0.021, -0.008, 1.0, 1.02, 0.012], [0.021, -0.002, 0.94, 0.98, -0.02], [0.06, 0.014, 0.79, 0.87, -0.07]].forEach(([x, z, len, thick, splay]) => {
    const fr = fr0 * thick, p = [V(x, 0, z)], T = [];
    [[0.1, 0.05], [0.064, 0.17], [0.05, 0.32]].forEach(([l, curl]) => { const d = V(-Math.sin(splay) * Math.cos(curl), -Math.sin(curl), -Math.cos(splay) * Math.cos(curl)); T.push(d); p.push(p[p.length - 1].clone().addScaledVector(d, l * len)); });
    fingers.push([seg(p[0], p[1], fr * 1.1, fr * 1.02), seg(p[1], p[2], fr * 1.02, fr * 0.95), seg(p[2], p[3], fr * 0.95, fr * 0.84)]);
    knuckles.push(p[0]); joints.push([p[0], fr * 1.5], [p[1], fr * 1.25], [p[2], fr * 1.1]);
    const tan = T[2], side = V(1, 0, 0).addScaledVector(tan, -tan.x).normalize(), rad = side.clone().cross(tan).normalize(); if (rad.y < 0) rad.negate();
    nails.push({ c: p[3].clone().addScaledVector(tan, -0.004).addScaledVector(rad, fr * 0.8), tan, rad, side, l: 0.017 * thick, w: 0.0135 * thick });
  });
  const wrist = V(0.008, -0.004, 0.217), thumb = [V(-0.038, -0.012, 0.15), V(-0.099, -0.022, 0.072), V(-0.117, -0.027, 0.014), V(-0.112, -0.031, -0.036)];
  { const tan = thumb[3].clone().sub(thumb[2]).normalize(), rad = V(-0.6, 0.8, 0).normalize(), side = tan.clone().cross(rad).normalize(); nails.push({ c: thumb[3].clone().addScaledVector(tan, -0.004).addScaledVector(rad, 0.019), tan, rad, side, l: 0.019, w: 0.016 }); }
  return flesh({ fingers, knuckles, joints, nails, wrist, thumb }, dl);
}

// The one skin over a pose: the fingers, palm, thumb and wrist as a field, and what the colouring needs to know.
function flesh({ fingers, knuckles, joints, nails, wrist, thumb: [t0, t1, t2, t3] }, dl) {
  // the palm and the back of the hand: one rounded slab from the wrist to the knuckles, narrower at the wrist
  const kc = knuckles[0].clone().add(knuckles[3]).multiplyScalar(0.5);
  const ax = kc.clone().sub(wrist).normalize(), row = knuckles[0].clone().sub(knuckles[3]), ay = row.addScaledVector(ax, -row.dot(ax)).normalize(), az = ax.clone().cross(ay);
  const pc = wrist.clone().lerp(kc, 0.5).addScaledVector(az, -0.012), hx = 0.095, hy = 0.064, hz = 0.012, rr = 0.021;
  const palm = (x, y, z) => {
    const px = x - pc.x, py = y - pc.y, pz = z - pc.z, lx = px * ax.x + py * ax.y + pz * ax.z, ly = (px * ay.x + py * ay.y + pz * ay.z) / (0.82 + 0.18 * sstep(-hx, hx, lx)), lz = px * az.x + py * az.y + pz * az.z;
    const qx = Math.abs(lx) - hx, qy = Math.abs(ly) - hy, qz = Math.abs(lz) - hz;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - rr;
  };
  const thumb = [seg(t0, t1, 0.036, 0.029), seg(t1, t2, 0.028, 0.025), seg(t2, t3, 0.025, 0.021)];
  const ball = seg(wrist.clone().lerp(t1, 0.3).add(V(-0.012, 0.004, 0)), wrist.clone().lerp(t1, 0.62).add(V(-0.01, 0.004, 0)), 0.04, 0.036); // the ball of the thumb
  joints.push([t1, 0.036], [t2, 0.03]);
  // the wrist, running into the forearm
  const arm = seg(wrist.clone().addScaledVector(ax, 0.03), wrist.clone().addScaledVector(dl, 0.12), 0.043, 0.046);
  const f = (x, y, z) => {
    let d = 1e9;
    for (const F of fingers) d = smin(d, Math.min(dseg(F[0], x, y, z), dseg(F[1], x, y, z), dseg(F[2], x, y, z)), 0.009);
    d = smin(d, palm(x, y, z), 0.024);
    d = smin(d, smin(dseg(thumb[0], x, y, z), dseg(ball, x, y, z), 0.03), 0.026);
    d = smin(d, Math.min(dseg(thumb[1], x, y, z), dseg(thumb[2], x, y, z)), 0.007);
    return smin(d, dseg(arm, x, y, z), 0.03);
  };
  const box = new THREE.Box3();
  for (const p of [...knuckles, wrist, t0, t1, t2, t3, wrist.clone().addScaledVector(dl, 0.12), ...joints.map((j) => j[0]), ...nails.map((n) => n.c)]) box.expandByPoint(p);
  box.expandByScalar(0.075);
  return { f, box, wrist, joints, nails, back: az };
}

// the skin of a field: naive surface nets (one vertex in every cell the surface crosses, at the mean of
// its crossings; a quad round every grid edge that changes sign). Returns flat triangles and normals.
function skin(f, box, h) {
  const nx = Math.ceil((box.max.x - box.min.x) / h) + 1, ny = Math.ceil((box.max.y - box.min.y) / h) + 1, nz = Math.ceil((box.max.z - box.min.z) / h) + 1;
  const D = new Float32Array(nx * ny * nz), I = (i, j, k) => i + nx * (j + ny * k);
  // (in blocks of four: a block whose middle is further from the skin than its own corner needs no closer look)
  const B = 4, far = h * B * 0.87 + h;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(box.min.x + (i + B / 2 - 0.5) * h, box.min.y + (j + B / 2 - 0.5) * h, box.min.z + (k + B / 2 - 0.5) * h), skip = Math.abs(c) > far;
    for (let w = k; w < Math.min(k + B, nz); w++) for (let v = j; v < Math.min(j + B, ny); v++) for (let u = i; u < Math.min(i + B, nx); u++) D[I(u, v, w)] = skip ? c : f(box.min.x + u * h, box.min.y + v * h, box.min.z + w * h);
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1), P = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const d8 = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let neg = 0; for (let c = 0; c < 8; c++) { d8[c] = D[I(i + C[c][0], j + C[c][1], k + C[c][2])]; if (d8[c] < 0) neg++; }
    if (neg === 0 || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) { if ((d8[a] < 0) === (d8[b] < 0)) continue; const t = d8[a] / (d8[a] - d8[b]); sx += C[a][0] + (C[b][0] - C[a][0]) * t; sy += C[a][1] + (C[b][1] - C[a][1]) * t; sz += C[a][2] + (C[b][2] - C[a][2]) * t; n++; }
    cell[I(i, j, k)] = P.length / 3; P.push(box.min.x + (i + sx / n) * h, box.min.y + (j + sy / n) * h, box.min.z + (k + sz / n) * h);
  }
  // normals: the field's own slope at each vertex, so the surface shades as the smooth thing it is
  const N = new Float32Array(P.length), e = h * 0.5;
  for (let v = 0; v < P.length; v += 3) {
    const x = P[v], y = P[v + 1], z = P[v + 2], gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1;
    N[v] = gx / l; N[v + 1] = gy / l; N[v + 2] = gz / l;
  }
  const T = [];
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    for (const [p, q, r] of [[a, b, c], [a, c, d]]) {
      const ux = P[q * 3] - P[p * 3], uy = P[q * 3 + 1] - P[p * 3 + 1], uz = P[q * 3 + 2] - P[p * 3 + 2], vx = P[r * 3] - P[p * 3], vy = P[r * 3 + 1] - P[p * 3 + 1], vz = P[r * 3 + 2] - P[p * 3 + 2];
      const out = (uy * vz - uz * vy) * N[p * 3] + (uz * vx - ux * vz) * N[p * 3 + 1] + (ux * vy - uy * vx) * N[p * 3 + 2];
      if (out >= 0) T.push(p, q, r); else T.push(p, r, q);
    }
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[I(i, j, k)] < 0;
    if (s !== (D[I(i + 1, j, k)] < 0)) quad(cell[I(i, j - 1, k - 1)], cell[I(i, j, k - 1)], cell[I(i, j, k)], cell[I(i, j - 1, k)]);
    if (s !== (D[I(i, j + 1, k)] < 0)) quad(cell[I(i - 1, j, k - 1)], cell[I(i, j, k - 1)], cell[I(i, j, k)], cell[I(i - 1, j, k)]);
    if (s !== (D[I(i, j, k + 1)] < 0)) quad(cell[I(i - 1, j - 1, k)], cell[I(i, j - 1, k)], cell[I(i, j, k)], cell[I(i - 1, j, k)]);
  }
  return { P, N, T };
}

const cache = new Map();
// the sculpted hand as a geometry (position, normal, uv, color), in the hand's own space (R: the handle's radius, or
// OPEN: nothing in it, held flat)
const OPEN = -1;
function handGeometry(R, dl) {
  const key = [R, dl.x, dl.y, dl.z].map((v) => v.toFixed(3)).join();
  if (cache.has(key)) return cache.get(key);
  const S = R === OPEN ? sculptOpen(dl) : sculpt(R, dl), { P, N, T } = skin(S.f, S.box, 0.005), n = T.length;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const vc = new Float32Array(P.length);
  for (let v = 0; v < P.length; v += 3) {
    const x = P[v], y = P[v + 1], z = P[v + 2], nx = N[v], ny = N[v + 1], nz = N[v + 2];
    // how open the skin is here: step off it along the normal and see how far the nearest skin is from there
    const open = Math.min(1, Math.max(0, S.f(x + nx * 0.02, y + ny * 0.02, z + nz * 0.02) / 0.02)), ao = open * open;
    let blush = 0; for (const [j, r] of S.joints) blush = Math.max(blush, 1 - Math.hypot(x - j.x, y - j.y, z - j.z) / r);
    blush = sstep(0, 1, blush) * 0.6 * sstep(0.5, 1, open);
    let nail = 0;
    for (const q of S.nails) {
      const px = x - q.c.x, py = y - q.c.y, pz = z - q.c.z, a = (px * q.tan.x + py * q.tan.y + pz * q.tan.z) / q.l, b = (px * q.side.x + py * q.side.y + pz * q.side.z) / q.w, up = nx * q.rad.x + ny * q.rad.y + nz * q.rad.z;
      nail = Math.max(nail, (1 - sstep(0.75, 1.0, Math.hypot(a, b))) * sstep(0.35, 0.6, up));
    }
    const palmSide = sstep(0.1, 0.7, -(nx * S.back.x + ny * S.back.y + nz * S.back.z)) * 0.08; // (the palm is paler than the back)
    for (let c = 0; c < 3; c++) {
      let k = SKIN[c] + (BLUSH[c] - SKIN[c]) * blush; k *= 1 + palmSide;
      k = k + (NAIL[c] - k) * nail;
      vc[v + c] = DEEP[c] + (k - DEEP[c]) * (0.25 + 0.75 * ao);
    }
  }
  for (let i = 0; i < n; i++) {
    const v = T[i] * 3;
    pos[i * 3] = P[v]; pos[i * 3 + 1] = P[v + 1]; pos[i * 3 + 2] = P[v + 2]; nor[i * 3] = N[v]; nor[i * 3 + 1] = N[v + 1]; nor[i * 3 + 2] = N[v + 2];
    col[i * 3] = vc[v]; col[i * 3 + 1] = vc[v + 1]; col[i * 3 + 2] = vc[v + 2]; uv[i * 2] = SOLID_UV[0]; uv[i * 2 + 1] = SOLID_UV[1];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const r = { g, wrist: S.wrist };
  cache.set(key, r); if (cache.size > 2) cache.delete(cache.keys().next().value); // (a right hand and its left are asked for together; a megabyte each, not to be kept)
  return r;
}
// a mirrored geometry's triangles face the wrong way: turn each one over
function turn(g) {
  for (const a of Object.values(g.attributes)) { const s = a.itemSize, A = a.array; for (let i = 0; i < a.count; i += 3) for (let c = 0; c < s; c++) { const t = A[(i + 1) * s + c]; A[(i + 1) * s + c] = A[(i + 2) * s + c]; A[(i + 2) * s + c] = t; } }
  return g;
}

// a limb from a to b, tapering r0 to r1 (for the sleeve)
function limb(out, a, b, r0, r1, col, sides = 12, capped = false) {
  const d = b.clone().sub(a), len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().divideScalar(len || 1));
  out.push(prep(new THREE.CylinderGeometry(r1, r0, len, sides, 1, !capped), col, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, ONE), 0.03));
}

// A right hand closed round a handle of radius R running along +y through the origin, as its owner sees it:
// back of the hand to the right, fingers going round the far side and coming back on the left, thumb across
// the near side. o.xf: a matrix applied to the hand (to turn it onto another axis, or mirror it for the
// left); o.elbow: which way the forearm leaves, in the space after xf; o.arm: false for the hand alone.
// Returns geometries ready for merge(…, false): the normals are the hand's own.
export function gripHand(R = 0.034, o = {}) {
  const xf = o.xf || new THREE.Matrix4(), inv = xf.clone().invert(), mirrored = xf.determinant() < 0;
  const dir = (o.elbow || V(0.3, -0.62, 0.72)).clone().normalize(), dl = dir.clone().transformDirection(inv);
  const H = handGeometry(R, dl), g = H.g.clone().applyMatrix4(xf);
  if (mirrored) turn(g);
  const out = [g];
  if (o.arm === false) return out;
  const w = H.wrist.clone().applyMatrix4(xf), s = new THREE.Vector3().setFromMatrixScale(xf).y, along = (d) => w.clone().addScaledVector(dir, d * s);
  limb(out, along(0.055), along(0.118), 0.066 * s, 0.07 * s, CUFF, 12, true);          // the cuff, turned back
  limb(out, along(0.1), along(0.9), 0.062 * s, 0.1 * s, SLEEVE);                        // the sleeve, fuller toward the elbow
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
  for (const [d, r, tilt] of [[0.24, 0.07, 0.25], [0.38, 0.077, -0.2], [0.54, 0.085, 0.3], [0.72, 0.094, -0.15]]) { // folds where it hangs
    const qt = q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + tilt, 0, tilt * 0.6)));
    out.push(prep(new THREE.TorusGeometry(r * s, 0.007 * s, 5, 14), FOLD, new THREE.Matrix4().compose(along(d), qt, ONE), 0.03));
  }
  return out;
}
// the same hand, the left one
export function leftHand(R, o = {}) {
  const mir = new THREE.Matrix4().makeScale(-1, 1, 1);
  return gripHand(R, { ...o, xf: o.xf ? mir.clone().premultiply(o.xf) : mir, elbow: o.elbow || V(-0.3, -0.62, 0.72) });
}

// the hands open and flat, palm down, fingers away from you along -z (sculptOpen): right, and left
export function openHand(o = {}) { return gripHand(OPEN, { ...o, elbow: o.elbow || V(0.24, -0.08, 0.97) }); }
export function openLeft(o = {}) { return leftHand(OPEN, { ...o, elbow: o.elbow || V(-0.24, -0.08, 0.97) }); }

// What a hand and the thing in it are drawn with. A flame held a hand's width from your own knuckles would
// burn them out to white: what is held never gets brighter than a fixed multiple of its own colour, so
// skin stays skin by torchlight.
export function heldMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, diffuseColor.rgb * 1.1 + totalEmissiveRadiance);\n#include <opaque_fragment>'); };
  m.customProgramCacheKey = () => 'held2';
  return m;
}
