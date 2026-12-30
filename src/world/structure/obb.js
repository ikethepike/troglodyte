import * as THREE from 'three';

// Oriented boxes for the members of a structure: what touches what (the contact graph that carries the
// load to the ground), what a falling trunk or a piece of wreckage strikes, what lies over a room.
// An OBB is { c: Vector3 centre, u: [Vector3 ×3] unit axes, h: [3] half extents } in structure space.

export function obbFromMatrix(w, h, d, m) {
  const c = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(c, q, s);
  const u = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((v) => v.applyQuaternion(q));
  return { c, u, h: [Math.abs(w * s.x) / 2, Math.abs(h * s.y) / 2, Math.abs(d * s.z) / 2] };
}
// for any geometry: its principal box, found from the spread of its vertices (good for the beams, posts and
// boards built along an arbitrary direction; an axis-aligned box when there is no clear long direction)
const _v = new THREE.Vector3();
export function obbOfGeometry(g) {
  const P = g.attributes.position, n = P.count;
  const c = new THREE.Vector3();
  for (let i = 0; i < n; i++) c.add(_v.fromBufferAttribute(P, i));
  c.multiplyScalar(1 / Math.max(1, n));
  // covariance → the long axis by power iteration; the other two from the plane across it
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (let i = 0; i < n; i++) { _v.fromBufferAttribute(P, i).sub(c); xx += _v.x * _v.x; xy += _v.x * _v.y; xz += _v.x * _v.z; yy += _v.y * _v.y; yz += _v.y * _v.z; zz += _v.z * _v.z; }
  const a = new THREE.Vector3(1, 0.3, 0.2).normalize();
  for (let k = 0; k < 24; k++) { a.set(xx * a.x + xy * a.y + xz * a.z, xy * a.x + yy * a.y + yz * a.z, xz * a.x + yz * a.y + zz * a.z); const l = a.length(); if (l < 1e-9) { a.set(1, 0, 0); break; } a.multiplyScalar(1 / l); }
  const tr = xx + yy + zz, lam = xx * a.x * a.x + yy * a.y * a.y + zz * a.z * a.z + 2 * (xy * a.x * a.y + xz * a.x * a.z + yz * a.y * a.z);
  let u0, u1, u2;
  if (lam < tr * 0.45) { u0 = new THREE.Vector3(1, 0, 0); u1 = new THREE.Vector3(0, 1, 0); u2 = new THREE.Vector3(0, 0, 1); } // (no long direction: a stone, a stove)
  else {
    u0 = a.clone();
    // the second axis: the most spread across the first (a sloped roof board's width, not the vertical), by the
    // same iteration on what is left of the spread once the first is taken out
    const C = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]], b = new THREE.Vector3(0.3, 1, 0.2);
    for (let k = 0; k < 24; k++) {
      b.sub(u0.clone().multiplyScalar(b.dot(u0)));
      const l0 = b.length(); if (l0 < 1e-9) { b.set(0, 1, 0).sub(u0.clone().multiplyScalar(u0.y)); break; } b.multiplyScalar(1 / l0);
      b.set(C[0][0] * b.x + C[0][1] * b.y + C[0][2] * b.z, C[1][0] * b.x + C[1][1] * b.y + C[1][2] * b.z, C[2][0] * b.x + C[2][1] * b.y + C[2][2] * b.z);
    }
    b.sub(u0.clone().multiplyScalar(b.dot(u0)));
    if (b.lengthSq() < 1e-12) { const up = Math.abs(u0.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0); b.copy(up).sub(u0.clone().multiplyScalar(up.dot(u0))); }
    u1 = b.normalize().clone();
    u2 = new THREE.Vector3().crossVectors(u0, u1);
  }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], U = [u0, u1, u2];
  for (let i = 0; i < n; i++) { _v.fromBufferAttribute(P, i).sub(c); for (let k = 0; k < 3; k++) { const d = _v.dot(U[k]); if (d < lo[k]) lo[k] = d; if (d > hi[k]) hi[k] = d; } }
  for (let k = 0; k < 3; k++) c.addScaledVector(U[k], (lo[k] + hi[k]) / 2);
  return { c, u: U, h: [0, 1, 2].map((k) => Math.max(0.005, (hi[k] - lo[k]) / 2)) };
}
// axis-aligned bounds of an OBB
export function obbAabb(o) {
  const [a, b, d] = o.u, [p, q, r] = o.h, c = o.c;
  const x = p * Math.abs(a.x) + q * Math.abs(b.x) + r * Math.abs(d.x), y = p * Math.abs(a.y) + q * Math.abs(b.y) + r * Math.abs(d.y), z = p * Math.abs(a.z) + q * Math.abs(b.z) + r * Math.abs(d.z);
  return { x0: c.x - x, x1: c.x + x, y0: c.y - y, y1: c.y + y, z0: c.z - z, z1: c.z + z };
}
export function obbCorners(o, out = []) {
  let k = 0;
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) {
    const v = out[k] || (out[k] = new THREE.Vector3());
    v.copy(o.c).addScaledVector(o.u[0], a * o.h[0]).addScaledVector(o.u[1], b * o.h[1]).addScaledVector(o.u[2], d * o.h[2]); k++;
  }
  return out;
}
// do two boxes touch (within eps)? The separating-axis test over the 15 axes
const _t = new THREE.Vector3(), _ax = new THREE.Vector3();
const R = new Float64Array(9), AR = new Float64Array(9), T3 = new Float64Array(3); // (scratch: this is asked some hundreds of thousands of times as a world is made)
export function obbTouch(A, B, eps = 0.02) {
  _t.subVectors(B.c, A.c);
  const a = A.h, b = B.h;
  for (let i = 0; i < 3; i++) {
    const u = A.u[i]; for (let j = 0; j < 3; j++) { const r = u.dot(B.u[j]); R[i * 3 + j] = r; AR[i * 3 + j] = Math.abs(r) + 1e-6; }
    T3[i] = _t.dot(u);
    if (Math.abs(T3[i]) > a[i] + b[0] * AR[i * 3] + b[1] * AR[i * 3 + 1] + b[2] * AR[i * 3 + 2] + eps) return false;
  }
  for (let j = 0; j < 3; j++) if (Math.abs(T3[0] * R[j] + T3[1] * R[3 + j] + T3[2] * R[6 + j]) > a[0] * AR[j] + a[1] * AR[3 + j] + a[2] * AR[6 + j] + b[j] + eps) return false;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
    const ra = a[i1] * AR[i2 * 3 + j] + a[i2] * AR[i1 * 3 + j], rb = b[j1] * AR[i * 3 + j2] + b[j2] * AR[i * 3 + j1];
    if (Math.abs(T3[i2] * R[i1 * 3 + j] - T3[i1] * R[i2 * 3 + j]) > ra + rb + eps) return false;
  }
  return true;
}
// distance from a point to a box (0 inside)
export function obbDist(o, p) {
  _t.subVectors(p, o.c); let d2 = 0;
  for (let k = 0; k < 3; k++) { const d = Math.abs(_t.dot(o.u[k])) - o.h[k]; if (d > 0) d2 += d * d; }
  return Math.sqrt(d2);
}
// a segment against a box: the parameter (0..1) where it first enters, or -1
export function segObb(o, a, b, pad = 0) {
  let t0 = 0, t1 = 1;
  _t.subVectors(a, o.c); _ax.subVectors(b, a);
  for (let k = 0; k < 3; k++) {
    const p = _t.dot(o.u[k]), d = _ax.dot(o.u[k]), h = o.h[k] + pad;
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return -1; continue; }
    let ta = (-h - p) / d, tb = (h - p) / d; if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return -1;
  }
  return t0;
}
export function obbVolume(o) { return 8 * o.h[0] * o.h[1] * o.h[2]; }
// is a point in plan under (or over) the box: the box's shadow seen from straight above, tested along each of
// its axes as they lie in plan (exact for a box standing square, a close bound for a tilted one)
export function obbContainsXZ(o, x, z, pad = 0) {
  const dx = x - o.c.x, dz = z - o.c.z;
  for (let k = 0; k < 3; k++) {
    const ux = o.u[k].x, uz = o.u[k].z, l = Math.hypot(ux, uz);
    if (l < 1e-3) continue;
    const nx = ux / l, nz = uz / l;
    let ext = 0; for (let j = 0; j < 3; j++) ext += o.h[j] * Math.abs(o.u[j].x * nx + o.u[j].z * nz);
    if (Math.abs(dx * nx + dz * nz) > ext + pad) return false;
  }
  return true;
}
