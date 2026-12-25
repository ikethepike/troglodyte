// The animals' bodies. Each is one skinned mesh: shaped tubes (a body swept through rings: deep chest,
// tucked belly, haunch) hung on a skeleton, every part rigidly on its bone, coloured facet by facet so
// that the markings (a deer's white throat and flag, a bear's tan muzzle, a turkey's barred wings)
// are drawn into the coat. One draw call an animal; the bones are what fauna.js moves.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sc = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export function hash3(x, y, z, s = 0) {
  let h = Math.imul(Math.round(x * 997) | 0, 73856093) ^ Math.imul(Math.round(y * 997) | 0, 19349663) ^ Math.imul(Math.round(z * 997) | 0, 83492791) ^ Math.imul(s + 1, 2654435761);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// A tube through path points {x,y,z,w,t,b,sq}: at each a ring, w across (along `ref`, made square to the
// path), t on the 'up' side and b on the other, squared off by sq (2 = an ellipse). colour(u, a, sx, c)
// colours each facet: u along the path 0..1, a its angle from the top (0) round to the bottom (π), sx the
// side (-1/+1), c its centre.  capA/capB round the ends off that far beyond the first and last ring.
export function tube(path, colour, o = {}) {
  const n = o.n || 10, N = path.length, vary = o.vary ?? 0.07, seed = o.seed || 0;
  const R = [];
  for (let i = 0; i < N; i++) {
    const p = path[i], A = path[Math.max(0, i - 1)], B = path[Math.min(N - 1, i + 1)];
    let tx = B.x - A.x, ty = B.y - A.y, tz = B.z - A.z; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    let [rx, ry, rz] = o.ref || [1, 0, 0], d = rx * tx + ry * ty + rz * tz;
    if (Math.abs(d) > 0.97) { [rx, ry, rz] = [0, 1, 0]; d = ty; }
    let Xx = rx - d * tx, Xy = ry - d * ty, Xz = rz - d * tz; const xl = Math.hypot(Xx, Xy, Xz) || 1; Xx /= xl; Xy /= xl; Xz /= xl;
    const Ux = ty * Xz - tz * Xy, Uy = tz * Xx - tx * Xz, Uz = tx * Xy - ty * Xx;
    const e = 2 / (p.sq || 2), ring = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU, s = Math.sin(a), c = Math.cos(a);
      const lx = Math.sign(s) * Math.abs(s) ** e * p.w, lu = c >= 0 ? (c ** e) * p.t : -((-c) ** e) * p.b;
      ring.push([p.x + Xx * lx + Ux * lu, p.y + Xy * lx + Uy * lu, p.z + Xz * lx + Uz * lu]);
    }
    R.push({ ring, p, T: [tx, ty, tz] });
  }
  const pos = [], col = [];
  const tri = (a, b, c, u, ang) => {
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    const k = colour(u, ang, Math.sin(ang) >= 0 ? 1 : -1, [cx, cy, cz]);
    const v = 1 + (hash3(cx, cy, cz, seed) - 0.5) * 2 * vary;
    pos.push(...a, ...b, ...c);
    for (let j = 0; j < 3; j++) col.push(k[0] * v, k[1] * v, k[2] * v);
  };
  for (let i = 0; i < N - 1; i++) {
    const A = R[i].ring, B = R[i + 1].ring, u = (i + 0.5) / (N - 1);
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n, ang = ((k + 0.5) / n) * TAU, aa = ang > Math.PI ? TAU - ang : ang;
      tri(A[k], B[k], A[k1], u, ang > Math.PI ? -aa : aa);
      tri(A[k1], B[k], B[k1], u, ang > Math.PI ? -aa : aa);
    }
  }
  const cap = (r, dir, len, u) => {
    const c = [r.p.x + r.T[0] * len * dir, r.p.y + r.T[1] * len * dir, r.p.z + r.T[2] * len * dir];
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n, ang = ((k + 0.5) / n) * TAU, aa = ang > Math.PI ? -(TAU - ang) : ang;
      if (dir < 0) tri(c, r.ring[k], r.ring[k1], u, aa); else tri(c, r.ring[k1], r.ring[k], u, aa);
    }
  };
  if (o.capA !== false) cap(R[0], -1, o.capA || 0, 0);
  if (o.capB !== false) cap(R[N - 1], 1, o.capB || 0, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
// (colour callbacks get a signed angle: negative on the -x side. These read it either way.)
const A_ = (a) => Math.abs(a);
const flat = (c) => () => c;

// an egg/ellipsoid as a tube along z
export function blob(x, y, z, rx, ry, rz, colour, o = {}) {
  const P = [], m = o.rings || 5;
  for (let i = 0; i <= m; i++) { const t = -1 + (2 * i) / m, k = Math.sqrt(Math.max(0.02, 1 - t * t)); P.push({ x, y, z: z + t * rz, w: rx * k, t: ry * k, b: ry * k }); }
  return tube(P, typeof colour === 'function' ? colour : flat(colour), { n: o.n || 8, capA: 0, capB: 0, vary: o.vary, seed: o.seed });
}

// A skeleton with parts rigidly on its bones; build() gives one SkinnedMesh.
export class Rig {
  constructor() { this.bones = []; this.parts = []; this.root = this.bone(null, 0, 0, 0); }
  bone(parent, x, y, z, rx = 0, ry = 0, rz = 0) {
    const b = new THREE.Bone(); b.position.set(x, y, z); b.rotation.set(rx, ry, rz, 'YXZ');
    b.userData.rest = [rx, ry, rz]; b.userData.i = this.bones.length; b.userData.p0 = [x, y, z];
    if (parent) parent.add(b);
    this.bones.push(b);
    return b;
  }
  // geometry in the bone's own frame (local) or already where it sits on the standing animal (model)
  add(b, g, local = true) { this.parts.push([b, g, local]); return g; }
  build(mat, extra = 1.4) {
    this.root.updateMatrixWorld(true);
    const gs = this.parts.map(([b, g, local]) => {
      g = g.index ? g.toNonIndexed() : g.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color') g.deleteAttribute(k);
      if (local) g.applyMatrix4(b.matrixWorld);
      const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = b.userData.i; sw[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      return g;
    });
    const geo = mergeGeometries(gs, false);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.add(this.root); mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(this.bones));
    // (posed, it reaches further than it stands: rearing, a neck down to the grass)
    mesh.boundingSphere = geo.boundingSphere.clone(); mesh.boundingSphere.radius *= extra;
    return mesh;
  }
}
// put a bone back to its rest angles plus (dx, dy, dz)
export function pose(b, dx = 0, dy = 0, dz = 0) { const r = b.userData.rest; b.rotation.set(r[0] + dx, r[1] + dy, r[2] + dz); }

// one segment of a limb in its bone: a tapered tube hanging down -y from the joint, a little lapped
// over the joint above (front of the limb is the 't' side, toward +z)
function segment(len, r0, r1, colour, o = {}) {
  const fx = o.fx ?? 1, ff = o.ff ?? 1, fb = o.fb ?? 1, bulge = o.bulge ?? 1.08, lap = o.lap ?? 0.5;
  return tube([
    { x: 0, y: r0 * lap, z: 0, w: r0 * 0.8 * fx, t: r0 * 0.8 * ff, b: r0 * 0.8 * fb },
    { x: 0, y: -len * 0.3, z: o.dz0 || 0, w: lerp1(r0, r1, 0.3) * bulge * fx, t: lerp1(r0, r1, 0.3) * bulge * ff, b: lerp1(r0, r1, 0.3) * bulge * fb },
    { x: 0, y: -len * 0.75, z: 0, w: lerp1(r0, r1, 0.75) * fx, t: lerp1(r0, r1, 0.75) * ff, b: lerp1(r0, r1, 0.75) * fb },
    { x: 0, y: -len - r1 * 0.3, z: 0, w: r1 * fx, t: r1 * ff, b: r1 * fb },
  ], colour, { n: o.n || 7, capA: r0 * 0.3, capB: r1 * 0.5, vary: o.vary, seed: o.seed });
}
const lerp1 = (a, b, t) => a + (b - a) * t;

// a chain of joints from (x, y, z) on `parent`: segs [{len, r0, r1, rest, col, ...}]; the foot part goes on the last
function chain(rig, parent, x, y, z, segs, foot) {
  let p = parent, at = [x, y, z]; const J = [];
  for (const s of segs) {
    const b = rig.bone(p, at[0], at[1], at[2], s.rest || 0, 0, s.rz || 0);
    rig.add(b, segment(s.len, s.r0, s.r1, s.col, s));
    J.push(b); p = b; at = [0, -s.len, 0];
  }
  if (foot) { const b = rig.bone(p, 0, at[1], 0, foot.rest || 0); rig.add(b, foot.g(b)); J.push(b); }
  return J;
}

const mat = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const MATS = {};
const matFor = (k) => MATS[k] || (MATS[k] = mat());

// ------------------------------------------------------------------ white-tailed deer
// kind: 'doe' | 'buck' | 'fawn' | 'yearling'; season decides the coat (summer red, winter grey-brown)
// and the antlers (velvet in summer, hard in autumn and winter, gone by spring).
export function makeDeer(kind, season, seed = 0) {
  const rig = new Rig(), buck = kind === 'buck', fawn = kind === 'fawn';
  const winter = season === 'winter' || season === 'autumn';
  const COAT = winter ? [0.4, 0.33, 0.26] : [0.56, 0.33, 0.18], COAT2 = winter ? [0.3, 0.25, 0.2] : [0.46, 0.27, 0.15];
  const WHITE = [0.86, 0.84, 0.78], DARK = [0.09, 0.08, 0.07], TAN = winter ? [0.5, 0.43, 0.34] : [0.62, 0.42, 0.26];
  const HY = 0.84, HZ = -0.42; // hips: the body's pivot
  const body = rig.bone(rig.root, 0, HY, HZ);
  const rel = (x, y, z) => [x, y - HY, z - HZ];
  // the barrel: rump, haunch, flank (the belly tucked up behind the ribs), deep chest, brisket
  const spot = (c) => {
    if (!fawn) return false;
    const row = Math.round((c[1] - 0.68) / 0.055), col = Math.round((c[2] + row * 0.03) / 0.07);
    return row >= 0 && row <= 4 && c[2] > -0.5 && c[2] < 0.34 && hash3(row, col, 1) < 0.62 && Math.abs(((c[2] + row * 0.03) / 0.07) - col) < 0.32;
  };
  rig.add(body, tube([
    { x: 0, y: 0.88, z: -0.66, w: 0.06, t: 0.05, b: 0.07 },
    { x: 0, y: 0.86, z: -0.6, w: 0.13, t: 0.08, b: 0.14 },
    { x: 0, y: 0.82, z: -0.48, w: 0.18, t: 0.12, b: 0.22 },
    { x: 0, y: 0.8, z: -0.32, w: 0.19, t: 0.14, b: 0.22 },
    { x: 0, y: 0.8, z: -0.14, w: 0.19, t: 0.15, b: 0.2 },
    { x: 0, y: 0.8, z: 0.04, w: 0.2, t: 0.15, b: 0.23 },
    { x: 0, y: 0.81, z: 0.2, w: 0.19, t: 0.16, b: 0.27 },
    { x: 0, y: 0.83, z: 0.34, w: 0.16, t: 0.16, b: 0.28 },
    { x: 0, y: 0.87, z: 0.45, w: 0.12, t: 0.13, b: 0.22 },
    { x: 0, y: 0.94, z: 0.52, w: 0.08, t: 0.08, b: 0.1 },
  ].map((p) => ({ ...p, sq: 2.2 })), (u, a, sx, c) => {
    const aa = A_(a);
    if (aa > 2.3 && c[2] > -0.42 && c[2] < 0.3) return WHITE;               // belly
    if (aa > 1.85 && c[2] < -0.5) return WHITE;                             // the white of the rump, under the tail
    if (aa > 2.4 && c[2] > 0.36) return mix(COAT2, WHITE, 0.25);            // brisket
    if (spot(c)) return WHITE;
    if (aa < 0.45) return COAT2;                                            // darker down the spine
    return aa > 1.9 ? mix(COAT, WHITE, 0.25) : COAT;
  }, { n: 14, capA: 0.04, capB: 0.02, seed: 1 }), false);
  // neck: deep, carried up and forward; a white patch high on the throat
  const neck = rig.bone(body, ...rel(0, 0.86, 0.4), 0);
  rig.add(neck, tube([
    { x: 0, y: -0.02, z: -0.04, w: 0.13, t: 0.14, b: 0.18 },
    { x: 0, y: 0.11, z: 0.08, w: 0.1, t: 0.095, b: buck && winter ? 0.14 : 0.12 },
    { x: 0, y: 0.22, z: 0.17, w: 0.076, t: 0.07, b: buck && winter ? 0.1 : 0.085 },
    { x: 0, y: 0.31, z: 0.25, w: 0.063, t: 0.058, b: 0.066 },
    { x: 0, y: 0.37, z: 0.31, w: 0.056, t: 0.05, b: 0.052 },
  ], (u, a) => (A_(a) > 2.1 && u > 0.7 ? WHITE : A_(a) > 2.3 ? mix(COAT, WHITE, 0.2) : A_(a) < 0.6 ? COAT2 : COAT), { n: 10, capA: 0, capB: 0.02, seed: 2 }));
  // head: long and fine, a dark nose behind a white band, white round the eye and under the chin
  const hs = fawn ? 1.22 : 1;
  const head = rig.bone(neck, 0, 0.37, 0.31, 0.7);
  const H = (v) => v * hs, EYE = [0.064 * hs, 0.022 * hs, 0.01 * hs];
  rig.add(head, tube([
    { x: 0, y: H(0.005), z: H(-0.07), w: H(0.045), t: H(0.045), b: H(0.045) },
    { x: 0, y: H(0.01), z: H(-0.035), w: H(0.068), t: H(0.065), b: H(0.06) },
    { x: 0, y: H(0.01), z: H(0.015), w: H(0.072), t: H(0.062), b: H(0.066) },
    { x: 0, y: H(-0.006), z: H(0.075), w: H(0.06), t: H(0.05), b: H(0.06) },
    { x: 0, y: H(-0.02), z: H(0.14), w: H(0.043), t: H(0.042), b: H(0.046) },
    { x: 0, y: H(-0.03), z: H(0.2), w: H(0.035), t: H(0.035), b: H(0.035) },
    { x: 0, y: H(-0.035), z: H(0.245), w: H(0.03), t: H(0.03), b: H(0.027) },
  ], (u, a, sx, c) => {
    const aa = A_(a);
    if (c[2] > H(0.222)) return DARK;                                             // nose
    if (c[2] > H(0.18) && aa > 1.0) return WHITE;                                 // muzzle band
    if (aa > 2.2 && c[2] > H(0.0)) return WHITE;                                  // chin
    const de = Math.hypot(Math.abs(c[0]) - EYE[0], c[1] - EYE[1], c[2] - EYE[2]);
    if (de < H(0.034)) return WHITE;                                              // eye ring
    if (aa < 0.7 && c[2] > H(0.02)) return buck ? COAT2 : mix(COAT2, COAT, 0.5); // brow
    return aa > 1.9 ? mix(COAT, WHITE, 0.3) : COAT;
  }, { n: 10, capA: H(0.02), capB: H(0.012), seed: 3 }));
  // big ears, set back and out: pale inside, dark-rimmed
  const ears = [];
  for (const s of [-1, 1]) {
    const e = rig.bone(head, s * H(0.045), H(0.05), H(-0.035), -0.35, s * 0.85, -s * 0.8);
    const L = H(fawn ? 0.15 : 0.16);
    rig.add(e, tube([
      { x: 0, y: 0, z: 0, w: L * 0.16, t: 0.01, b: 0.016 },
      { x: 0, y: L * 0.35, z: -0.012, w: L * 0.33, t: 0.01, b: 0.02 },
      { x: 0, y: L * 0.7, z: -0.01, w: L * 0.3, t: 0.008, b: 0.015 },
      { x: 0, y: L, z: 0, w: L * 0.06, t: 0.005, b: 0.006 },
    ], (u, a) => (u > 0.8 ? DARK : A_(a) > 2.1 ? [0.78, 0.68, 0.6] : COAT), { n: 8, capA: 0, capB: 0.01, seed: 4 + s }));
    ears.push(e);
  }
  // antlers: a main beam sweeping back, out and forward, the points standing up off it
  if (buck && season !== 'spring') {
    const velvet = season === 'summer', AC = velvet ? [0.38, 0.27, 0.19] : [0.8, 0.73, 0.6], tines = velvet ? 2 : 2 + Math.floor(hash3(seed, 7, 3) * 2.99);
    for (const s of [-1, 1]) {
      const beam = [[0, 0, 0], [0.04, 0.07, -0.05], [0.11, 0.13, -0.06], [0.18, 0.16, 0.0], [0.21, 0.17, 0.09], [0.19, 0.17, 0.18], [0.14, 0.16, 0.25]].slice(0, velvet ? 5 : 7);
      const r0 = velvet ? 0.024 : 0.017;
      const P = beam.map(([x, y, z], i) => ({ x: s * (0.035 + x), y: 0.06 + y, z: -0.02 + z, w: r0 * (1 - i * 0.1), t: r0 * (1 - i * 0.1), b: r0 * (1 - i * 0.1) }));
      rig.add(head, tube(P, flat(AC), { n: 6, capA: 0, capB: velvet ? 0.02 : 0.006, seed: 9 }));
      // brow tine, then the points off the beam
      const T = [[1, 0.06, 0.02], ...[2, 3, 4, 5].slice(0, tines).map((i, k) => [i, [0.12, 0.15, 0.13, 0.09][k] * (velvet ? 0.6 : 1), -0.01])];
      for (const [i, len, lean] of T) {
        const b = P[Math.min(i, P.length - 1)];
        rig.add(head, tube([{ x: b.x, y: b.y, z: b.z, w: r0 * 0.6, t: r0 * 0.6, b: r0 * 0.6 }, { x: b.x - s * 0.01, y: b.y + len * 0.6, z: b.z + lean + 0.01, w: r0 * 0.45, t: r0 * 0.45, b: r0 * 0.45 }, { x: b.x - s * 0.02, y: b.y + len, z: b.z + lean + 0.03, w: r0 * 0.25, t: r0 * 0.25, b: r0 * 0.25 }], flat(AC), { n: 5, capA: 0, capB: velvet ? 0.012 : 0.004, seed: 10 }));
      }
    }
  } else if (buck) {
    for (const s of [-1, 1]) rig.add(head, blob(s * 0.04, 0.065, -0.02, 0.014, 0.014, 0.014, [0.42, 0.3, 0.2], { n: 5, rings: 3 }));
  }
  // the tail: broad, brown above, white beneath and round the edge: raised, it is the flag
  const tail = rig.bone(body, ...rel(0, 0.9, -0.64), 0.3);
  rig.add(tail, tube([
    { x: 0, y: 0.02, z: 0, w: 0.035, t: 0.02, b: 0.025 },
    { x: 0, y: -0.07, z: 0, w: 0.06, t: 0.02, b: 0.03 },
    { x: 0, y: -0.17, z: 0, w: 0.065, t: 0.018, b: 0.025 },
    { x: 0, y: -0.25, z: 0, w: 0.03, t: 0.012, b: 0.015 },
  ], (u, a) => (A_(a) < 1.75 ? WHITE : u > 0.85 ? [0.2, 0.15, 0.1] : COAT2), { n: 10, capA: 0, capB: 0.02, seed: 11 }));
  // legs: shoulder, elbow, knee; hip, stifle, hock. Brown outside, white inside; slate hooves
  const legCol = (inner, lowWhite) => (u, a, sx) => (sx === inner && A_(a) > 0.9 && A_(a) < 2.4 ? WHITE : lowWhite && A_(a) > 2.2 ? mix(TAN, WHITE, 0.5) : TAN);
  const hoof = (b) => tube([{ x: 0, y: 0.01, z: 0, w: 0.022, t: 0.022, b: 0.02 }, { x: 0, y: -0.04, z: 0.012, w: 0.025, t: 0.03, b: 0.018 }, { x: 0, y: -0.058, z: 0.02, w: 0.022, t: 0.028, b: 0.012, sq: 2.6 }], flat(DARK), { n: 6, capA: 0, capB: 0.004, seed: 12 });
  const legs = [];
  for (const s of [-1, 1]) {
    const inner = -s; // (the side facing the other leg)
    legs.push(chain(rig, body, ...rel(s * 0.1, 0.8, 0.34), [
      { len: 0.26, r0: 0.075, r1: 0.05, rest: 0.35, col: (u, a) => COAT, fx: 0.9, seed: 20 },
      { len: 0.28, r0: 0.042, r1: 0.025, rest: -0.35, col: legCol(inner, true), fx: 0.75, ff: 1.1, seed: 21 },
      { len: 0.2, r0: 0.02, r1: 0.019, rest: 0, col: legCol(inner, true), fx: 0.7, ff: 1.15, bulge: 1, seed: 22 },
    ], { g: hoof }));
  }
  for (const s of [-1, 1]) {
    const inner = -s;
    legs.push(chain(rig, body, ...rel(s * 0.11, 0.84, -0.42), [
      { len: 0.3, r0: 0.105, r1: 0.06, rest: -0.55, col: (u, a, sx) => (sx === inner && A_(a) > 1.4 ? WHITE : COAT), fx: 0.75, ff: 1.2, fb: 1.25, dz0: -0.02, seed: 23 },
      { len: 0.32, r0: 0.05, r1: 0.026, rest: 1.22, col: legCol(inner, false), fx: 0.7, fb: 1.3, seed: 24 },
      { len: 0.27, r0: 0.022, r1: 0.019, rest: -0.67, col: legCol(inner, true), fx: 0.7, ff: 1.2, bulge: 1, seed: 25 },
    ], { g: hoof }));
  }
  const mesh = rig.build(matFor('deer'), 1.6);
  // eyes: their own small mesh on the head bone, for the torchlight eyeshine
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const eg = mergeGeometries([0, 1].map((i) => { const g = new THREE.SphereGeometry(0.019 * hs, 6, 4); g.translate((i ? 1 : -1) * EYE[0] * 1.08, EYE[1], EYE[2]); return g; }));
  head.add(new THREE.Mesh(eg, eyeMat));
  if (fawn) mesh.scale.setScalar(0.6); else if (kind === 'yearling') mesh.scale.setScalar(0.85); else if (buck) mesh.scale.setScalar(1.08);
  mesh.position.y = -0.018 * mesh.scale.x; // (hooves down into the leaf litter)
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, neck, head, ears, tail, legs, eyeMat, kind, L: 0.78, legLen: 0.82, fold: [[0.9, -1.8, 0.9], [-0.5, 1.2, -0.7]] };
  return root;
}

// ------------------------------------------------------------------ black bear
export function makeBear() {
  const rig = new Rig();
  const C = [0.085, 0.075, 0.068], C2 = [0.14, 0.11, 0.085], MZ = [0.5, 0.37, 0.25], NOSE = [0.03, 0.03, 0.03];
  const HY = 0.66, HZ = -0.42;
  const body = rig.bone(rig.root, 0, HY, HZ);
  const rel = (x, y, z) => [x, y - HY, z - HZ];
  // heavy and round, the rump as high as the shoulders, coarse coat catching the light in tufts
  const fur = (u, a, sx, c) => (hash3(c[0] * 3, c[1] * 3, c[2] * 3, 5) > 0.9 ? mix(C, C2, 0.6) : A_(a) < 0.6 && u > 0.2 && u < 0.85 ? mix(C, C2, 0.35) : C);
  rig.add(body, tube([
    { x: 0, y: 0.7, z: -0.68, w: 0.1, t: 0.08, b: 0.1 },
    { x: 0, y: 0.71, z: -0.6, w: 0.26, t: 0.2, b: 0.24 },
    { x: 0, y: 0.72, z: -0.44, w: 0.33, t: 0.26, b: 0.3 },
    { x: 0, y: 0.71, z: -0.22, w: 0.35, t: 0.27, b: 0.31 },
    { x: 0, y: 0.71, z: 0.0, w: 0.35, t: 0.28, b: 0.32 },
    { x: 0, y: 0.74, z: 0.18, w: 0.32, t: 0.28, b: 0.33 },
    { x: 0, y: 0.77, z: 0.32, w: 0.26, t: 0.24, b: 0.3 },
    { x: 0, y: 0.8, z: 0.42, w: 0.19, t: 0.17, b: 0.21 },
  ].map((p) => ({ ...p, sq: 2.3 })), fur, { n: 16, capA: 0.05, capB: 0, vary: 0.1, seed: 31 }), false);
  // neck short and thick, head carried low; a straight face (no dish), long tan muzzle, round ears
  const neck = rig.bone(body, ...rel(0, 0.8, 0.38), 0.15);
  rig.add(neck, tube([
    { x: 0, y: 0, z: -0.08, w: 0.2, t: 0.17, b: 0.2 },
    { x: 0, y: 0, z: 0.1, w: 0.18, t: 0.15, b: 0.17 },
    { x: 0, y: -0.01, z: 0.24, w: 0.16, t: 0.14, b: 0.14 },
  ], fur, { n: 12, capA: 0, capB: 0, vary: 0.12, seed: 32 }));
  const head = rig.bone(neck, 0, 0, 0.26, 0.12);
  rig.add(head, tube([
    { x: 0, y: 0.0, z: -0.09, w: 0.11, t: 0.1, b: 0.1 },
    { x: 0, y: 0.01, z: -0.02, w: 0.18, t: 0.15, b: 0.13 },
    { x: 0, y: 0.0, z: 0.07, w: 0.17, t: 0.135, b: 0.12 },
    { x: 0, y: -0.03, z: 0.16, w: 0.11, t: 0.095, b: 0.1 },
    { x: 0, y: -0.045, z: 0.26, w: 0.075, t: 0.072, b: 0.07 },
    { x: 0, y: -0.05, z: 0.33, w: 0.06, t: 0.056, b: 0.054 },
  ], (u, a, sx, c) => (c[2] > 0.32 && A_(a) < 1.7 ? NOSE : c[2] > 0.14 ? MZ : fur(u, a, sx, c)), { n: 12, capA: 0.03, capB: 0.015, vary: 0.1, seed: 33 }));
  for (const s of [-1, 1]) {
    rig.add(head, tube([{ x: s * 0.1, y: 0.1, z: -0.03, w: 0.05, t: 0.016, b: 0.016 }, { x: s * 0.125, y: 0.17, z: -0.04, w: 0.058, t: 0.016, b: 0.018 }, { x: s * 0.135, y: 0.22, z: -0.045, w: 0.03, t: 0.012, b: 0.012 }],
      (u, a) => (A_(a) > 2 ? C2 : C), { n: 8, capA: 0, capB: 0.015, ref: [1, 0, 0.3], seed: 34 }));
  }
  // short tail
  const tail = rig.bone(body, ...rel(0, 0.78, -0.7), 0.9);
  rig.add(tail, blob(0, -0.03, 0, 0.04, 0.06, 0.035, C));
  // legs: thick, the forepaws turned a little in; flat-footed behind (the whole sole down)
  const paw = (len) => (b) => tube([{ x: 0, y: 0.02, z: -0.04, w: 0.075, t: 0.05, b: 0.04 }, { x: 0, y: -0.02, z: len * 0.4, w: 0.08, t: 0.04, b: 0.03 }, { x: 0, y: -0.03, z: len, w: 0.07, t: 0.03, b: 0.025, sq: 2.6 }], (u, a) => (u > 0.85 && A_(a) > 1.6 ? [0.3, 0.27, 0.22] : C), { n: 8, capA: 0.02, capB: 0.02, seed: 35 });
  const legs = [];
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.19, 0.64, 0.24), [
    { len: 0.3, r0: 0.13, r1: 0.1, rest: 0.25, col: fur, seed: 36 },
    { len: 0.27, r0: 0.09, r1: 0.075, rest: -0.25, col: fur, seed: 37 },
  ], { g: paw(0.13), rest: 0 }));
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.2, 0.66, -0.46), [
    { len: 0.32, r0: 0.16, r1: 0.11, rest: -0.3, col: fur, fb: 1.15, seed: 38 },
    { len: 0.27, r0: 0.09, r1: 0.075, rest: 0.48, col: fur, seed: 39 },
  ], { g: paw(0.2), rest: -0.05 }));
  const mesh = rig.build(matFor('bear'), 1.8);
  mesh.position.y = -0.045;
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, neck, head, tail, legs, L: 0.7, legLen: 0.64, fold: [[0.8, -1.6, 0.8], [-0.5, 1.1, -0.6]] };
  return root;
}

// ------------------------------------------------------------------ wild turkey
// tom: near-black bronze, a beard, a bare red-white-and-blue head, the fan; hen: smaller, browner, plain-headed
export function makeTurkey(tom) {
  const rig = new Rig();
  const k = tom ? 1 : 0.8;
  const BR = tom ? [0.13, 0.095, 0.065] : [0.27, 0.2, 0.13], TIP = tom ? [0.34, 0.22, 0.11] : [0.5, 0.4, 0.27], EDGE = tom ? [0.05, 0.04, 0.035] : [0.18, 0.13, 0.09];
  const SKIN = tom ? [0.68, 0.16, 0.13] : [0.46, 0.46, 0.5], CROWN = tom ? [0.78, 0.82, 0.86] : [0.4, 0.4, 0.44], LEG = [0.55, 0.42, 0.4];
  const HY = 0.4 * k, HZ = -0.02 * k;
  const body = rig.bone(rig.root, 0, HY, HZ);
  const puff = rig.bone(body, 0, 0, 0);
  const rel = (x, y, z) => [x * k, (y - 0.1) * k - HY, z * k - HZ];
  const KH = (p) => ({ ...p, x: p.x * k, y: p.y * k, z: p.z * k, w: p.w * k, t: p.t * k, b: p.b * k });
  const K = (p) => ({ ...p, x: p.x * k, y: (p.y - 0.1) * k, z: p.z * k, w: p.w * k, t: p.t * k, b: p.b * k });
  // feathers in rows: bronze, a darker band, a lighter tip
  const rows = (u, a, sx, c) => { const r = (c[2] / k) * 16 + A_(a) * 1.6; const f = r - Math.floor(r); return f < 0.25 ? EDGE : f > 0.8 ? TIP : BR; };
  rig.add(puff, tube([
    { x: 0, y: 0.66, z: -0.34, w: 0.05, t: 0.04, b: 0.05 },
    { x: 0, y: 0.64, z: -0.26, w: 0.15, t: 0.11, b: 0.14 },
    { x: 0, y: 0.62, z: -0.12, w: 0.2, t: 0.15, b: 0.19 },
    { x: 0, y: 0.62, z: 0.03, w: 0.2, t: 0.16, b: 0.21 },
    { x: 0, y: 0.65, z: 0.15, w: 0.17, t: 0.15, b: 0.21 },
    { x: 0, y: 0.7, z: 0.24, w: 0.11, t: 0.11, b: 0.15 },
    { x: 0, y: 0.76, z: 0.29, w: 0.06, t: 0.06, b: 0.07 },
  ].map(K), rows, { n: 14, capA: 0.02, capB: 0, seed: 41 }), false);
  if (tom) rig.add(puff, tube([{ x: 0, y: 0.68, z: 0.27, w: 0.018, t: 0.015, b: 0.015 }, { x: 0, y: 0.58, z: 0.3, w: 0.022, t: 0.018, b: 0.018 }, { x: 0, y: 0.47, z: 0.3, w: 0.012, t: 0.01, b: 0.01 }].map(K), flat([0.06, 0.05, 0.04]), { n: 6, capA: 0, capB: 0.01 }), false);
  // wings folded along the sides: bronze coverts, then the white-barred flight feathers
  const wings = [];
  for (const s of [-1, 1]) {
    const wf = rig.bone(puff, ...rel(s * 0.17, 0.7, 0.14), 0, 0, 0), w = rig.bone(wf, 0, 0, 0);
    w.userData.flap = wf;
    rig.add(w, tube([
      { x: 0, y: 0, z: 0, w: 0.03, t: 0.06, b: 0.06 },
      { x: 0, y: -0.02, z: -0.12, w: 0.03, t: 0.07, b: 0.08 },
      { x: 0, y: -0.04, z: -0.28, w: 0.025, t: 0.06, b: 0.07 },
      { x: 0, y: -0.05, z: -0.42, w: 0.015, t: 0.04, b: 0.04 },
    ].map(K), (u, a) => (u > 0.4 && A_(a) < 1.9 ? (Math.floor(u * 14) % 2 ? [0.82, 0.8, 0.74] : [0.1, 0.08, 0.07]) : u > 0.25 && A_(a) < 1.6 ? [0.36, 0.24, 0.13] : BR), { n: 8, capA: 0.01, capB: 0.03, seed: 42 + s }));
    wings.push(w);
  }
  // the fan: each feather on its own bone so it can spread
  const tail = rig.bone(puff, ...rel(0, 0.66, -0.3), -0.4);
  const fan = [], NF = 12;
  for (let i = 0; i < NF; i++) {
    const f = rig.bone(tail, 0, 0, 0, 0, ((i - (NF - 1) / 2) / ((NF - 1) / 2)) * 0.3);
    const L = 0.36 * k * (1 - Math.abs(i - (NF - 1) / 2) * 0.025);
    rig.add(f, tube([{ x: 0, y: 0, z: 0, w: 0.02 * k, t: 0.006, b: 0.006 }, { x: 0, y: 0, z: -L * 0.5, w: 0.035 * k, t: 0.006, b: 0.006 }, { x: 0, y: 0, z: -L, w: 0.038 * k, t: 0.005, b: 0.005, sq: 3 }],
      (u) => (u > 0.92 ? (tom ? [0.6, 0.38, 0.2] : [0.62, 0.5, 0.34]) : u > 0.78 ? EDGE : Math.floor(u * 9) % 2 && !tom ? [0.36, 0.27, 0.17] : BR), { n: 6, capA: 0, capB: 0.01, seed: 50 + i }));
    fan.push(f);
  }
  // neck and head: feathered low, bare above; snood and wattle on a tom
  const neck = rig.bone(body, ...rel(0, 0.74, 0.25), 0);
  rig.add(neck, tube([{ x: 0, y: -0.04, z: -0.03, w: 0.07, t: 0.065, b: 0.075 }, { x: 0, y: 0.06, z: 0.03, w: 0.048, t: 0.045, b: 0.05 }, { x: 0, y: 0.15, z: 0.04, w: 0.035, t: 0.032, b: 0.036 }, { x: 0, y: 0.22, z: 0.035, w: 0.03, t: 0.028, b: 0.03 }].map((p) => ({ ...p, x: p.x * k, y: p.y * k, z: p.z * k, w: p.w * k, t: p.t * k, b: p.b * k })),
    (u) => (u < (tom ? 0.4 : 0.6) ? rows(0, 1, 1, [0, 0, 0.3]) : SKIN), { n: 8, capA: 0, capB: 0, seed: 43 }));
  const head = rig.bone(neck, 0, 0.23 * k, 0.04 * k, 0.1);
  rig.add(head, tube([KH({ x: 0, y: 0, z: -0.035, w: 0.022, t: 0.022, b: 0.02 }), KH({ x: 0, y: 0.004, z: 0, w: 0.028, t: 0.028, b: 0.026 }), KH({ x: 0, y: -0.004, z: 0.04, w: 0.018, t: 0.016, b: 0.016 }), KH({ x: 0, y: -0.012, z: 0.075, w: 0.008, t: 0.007, b: 0.006 })],
    (u, a) => (u > 0.6 ? [0.6, 0.55, 0.42] : A_(a) < 0.8 ? CROWN : SKIN), { n: 8, capA: 0.01, capB: 0.004, seed: 44 }));
  if (tom) {
    rig.add(head, tube([{ x: 0, y: 0.022 * k, z: 0.03 * k, w: 0.006, t: 0.006, b: 0.006 }, { x: 0.004, y: 0.0, z: 0.06 * k, w: 0.007, t: 0.007, b: 0.007 }, { x: 0.006, y: -0.04 * k, z: 0.07 * k, w: 0.005, t: 0.005, b: 0.005 }], flat([0.7, 0.14, 0.12]), { n: 5, capB: 0.005 }));
    rig.add(head, blob(0, -0.04 * k, 0.0, 0.012, 0.03 * k, 0.02, [0.72, 0.15, 0.12], { n: 6, rings: 3 }));
  }
  // legs: pinkish, scaled, three toes forward and one back
  const legs = [];
  const foot = (b) => mergeGeometries([[0, 0.07], [0.5, 0.06], [-0.5, 0.06], [Math.PI, 0.035]].map(([r, L]) => tube([{ x: 0, y: 0, z: 0, w: 0.008, t: 0.008, b: 0.008 }, { x: Math.sin(r) * L * k, y: -0.005, z: Math.cos(r) * L * k, w: 0.005, t: 0.005, b: 0.004 }], flat(LEG), { n: 5, capA: 0, capB: 0.004 })));
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.075, 0.5, -0.02), [
    { len: 0.13 * k, r0: 0.07 * k, r1: 0.04 * k, rest: -0.35, col: rows, seed: 45 },
    { len: 0.27 * k, r0: 0.016 * k, r1: 0.013 * k, rest: 0.35, col: flat(LEG), bulge: 1, seed: 46 },
  ], { g: foot }));
  const mesh = rig.build(matFor('turkey'), 2.2);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x050403 });
  head.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.SphereGeometry(0.007, 5, 3).translate(s * 0.024 * k, 0.01 * k, 0.01 * k))), eyeMat));
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, puff, neck, head, wings, tail, fan, legs, tom, k, legLen: 0.42 * k, fold: [[-0.6, 1.2, -0.6], [-0.6, 1.2, -0.6]] };
  return root;
}

// ------------------------------------------------------------------ gray squirrel, cottontail
export function makeSquirrel() {
  const rig = new Rig();
  const G = [0.47, 0.45, 0.42], RUST = [0.55, 0.42, 0.3], W = [0.85, 0.83, 0.78], D = [0.1, 0.09, 0.08];
  const body = rig.bone(rig.root, 0, 0.07, -0.06);
  const rel = (x, y, z) => [x, y - 0.07, z + 0.06];
  const coat = (u, a, sx, c) => (A_(a) > 2.2 ? W : A_(a) > 1.3 ? RUST : hash3(c[0] * 40, c[1] * 40, c[2] * 40) > 0.7 ? mix(G, W, 0.3) : G);
  rig.add(body, tube([
    { x: 0, y: 0.06, z: -0.1, w: 0.03, t: 0.03, b: 0.03 },
    { x: 0, y: 0.075, z: -0.07, w: 0.05, t: 0.05, b: 0.05 },
    { x: 0, y: 0.08, z: 0.0, w: 0.048, t: 0.05, b: 0.045 },
    { x: 0, y: 0.09, z: 0.07, w: 0.04, t: 0.04, b: 0.04 },
    { x: 0, y: 0.1, z: 0.1, w: 0.03, t: 0.03, b: 0.03 },
  ], coat, { n: 10, capA: 0.01, capB: 0, seed: 61 }), false);
  const head = rig.bone(body, ...rel(0, 0.11, 0.1), 0.1);
  rig.add(head, tube([{ x: 0, y: 0, z: -0.015, w: 0.025, t: 0.025, b: 0.025 }, { x: 0, y: 0.005, z: 0.015, w: 0.032, t: 0.03, b: 0.028 }, { x: 0, y: -0.002, z: 0.045, w: 0.02, t: 0.018, b: 0.018 }, { x: 0, y: -0.008, z: 0.065, w: 0.01, t: 0.01, b: 0.009 }],
    (u, a) => (u > 0.85 ? D : A_(a) > 2.1 ? W : G), { n: 8, capA: 0.008, capB: 0.004, seed: 62 }));
  for (const s of [-1, 1]) rig.add(head, tube([{ x: s * 0.016, y: 0.024, z: -0.002, w: 0.008, t: 0.003, b: 0.003 }, { x: s * 0.019, y: 0.045, z: -0.006, w: 0.005, t: 0.002, b: 0.002 }], flat(G), { n: 5, capA: 0, capB: 0.003 }));
  rig.add(head, mergeGeometries([-1, 1].map((s) => blob(s * 0.026, 0.01, 0.02, 0.007, 0.007, 0.007, D, { n: 5, rings: 2 }))));
  // the tail: four joints, a full brush, grey frosted white at the edge
  const tl = []; let p = rig.bone(body, ...rel(0, 0.07, -0.1), -0.5);
  for (let i = 0; i < 4; i++) {
    const L = 0.065, r = [0.035, 0.05, 0.055, 0.045][i];
    rig.add(p, tube([{ x: 0, y: 0, z: 0.01, w: r * 0.8, t: r * 0.55, b: r * 0.55 }, { x: 0, y: 0, z: -L * 0.5, w: r, t: r * 0.6, b: r * 0.6 }, { x: 0, y: 0, z: -L - 0.01, w: r * 0.85, t: r * 0.55, b: r * 0.55 }],
      (u, a) => (A_(a) > 1.2 && A_(a) < 1.95 ? W : mix(G, RUST, 0.3)), { n: 8, capA: i ? 0 : 0.01, capB: i === 3 ? 0.03 : 0, vary: 0.12, ref: [1, 0, 0], seed: 63 + i }));
    tl.push(p); if (i < 3) p = rig.bone(p, 0, 0, -L, 0.45);
  }
  const legs = [];
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.035, 0.07, 0.06), [{ len: 0.05, r0: 0.014, r1: 0.008, rest: 0.2, col: coat, n: 5 }, { len: 0.03, r0: 0.008, r1: 0.006, rest: -0.2, col: flat(G), n: 5 }]));
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.04, 0.08, -0.06), [{ len: 0.05, r0: 0.03, r1: 0.014, rest: -0.6, col: coat, n: 6 }, { len: 0.045, r0: 0.01, r1: 0.008, rest: 1.4, col: flat(G), n: 5 }], { g: () => tube([{ x: 0, y: 0, z: -0.01, w: 0.009, t: 0.005, b: 0.004 }, { x: 0, y: -0.004, z: 0.035, w: 0.008, t: 0.004, b: 0.003 }], flat(G), { n: 5 }), rest: -0.8 }));
  const mesh = rig.build(matFor('critter'), 2);
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, head, tail: tl, legs };
  return root;
}

export function makeRabbit() {
  const rig = new Rig();
  const C = [0.46, 0.38, 0.29], C2 = [0.34, 0.28, 0.21], NAPE = [0.6, 0.4, 0.24], W = [0.9, 0.88, 0.84], D = [0.08, 0.07, 0.06];
  const body = rig.bone(rig.root, 0, 0.1, -0.07);
  const rel = (x, y, z) => [x, y - 0.1, z + 0.07];
  const agouti = (u, a, sx, c) => (A_(a) > 2.3 ? mix(C, W, 0.6) : hash3(c[0] * 50, c[1] * 50, c[2] * 50, 3) > 0.6 ? C2 : C);
  rig.add(body, tube([
    { x: 0, y: 0.1, z: -0.15, w: 0.04, t: 0.04, b: 0.04 },
    { x: 0, y: 0.11, z: -0.12, w: 0.075, t: 0.08, b: 0.065 },
    { x: 0, y: 0.115, z: -0.05, w: 0.08, t: 0.085, b: 0.07 },
    { x: 0, y: 0.12, z: 0.03, w: 0.068, t: 0.07, b: 0.07 },
    { x: 0, y: 0.13, z: 0.09, w: 0.05, t: 0.05, b: 0.06 },
  ], agouti, { n: 12, capA: 0.02, capB: 0, seed: 71 }), false);
  const head = rig.bone(body, ...rel(0, 0.17, 0.1), 0.2);
  rig.add(head, tube([{ x: 0, y: 0, z: -0.03, w: 0.035, t: 0.035, b: 0.035 }, { x: 0, y: 0.005, z: 0.01, w: 0.045, t: 0.045, b: 0.042 }, { x: 0, y: -0.005, z: 0.05, w: 0.032, t: 0.03, b: 0.032 }, { x: 0, y: -0.015, z: 0.075, w: 0.016, t: 0.016, b: 0.016 }],
    (u, a, sx, c) => (u < 0.2 && A_(a) < 1 ? NAPE : agouti(u, a, sx, c)), { n: 10, capA: 0.01, capB: 0.006, seed: 72 }));
  rig.add(head, mergeGeometries([-1, 1].map((s) => blob(s * 0.035, 0.012, 0.025, 0.011, 0.012, 0.012, D, { n: 6, rings: 3 }))));
  const ears = [];
  for (const s of [-1, 1]) {
    const e = rig.bone(head, s * 0.015, 0.035, -0.01, -0.35, 0, -s * 0.15);
    rig.add(e, tube([{ x: 0, y: -0.01, z: 0, w: 0.014, t: 0.008, b: 0.008 }, { x: 0, y: 0.04, z: -0.004, w: 0.027, t: 0.008, b: 0.012 }, { x: 0, y: 0.085, z: -0.004, w: 0.02, t: 0.006, b: 0.008 }],
      (u, a) => (u > 0.85 ? D : A_(a) > 2.1 ? [0.7, 0.55, 0.48] : C), { n: 8, capA: 0, capB: 0.01, seed: 73 + s }));
    ears.push(e);
  }
  const tail = rig.bone(body, ...rel(0, 0.14, -0.16), 0);
  rig.add(tail, blob(0, 0, -0.01, 0.03, 0.03, 0.025, W, { n: 7, rings: 4 }));
  const legs = [];
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.035, 0.09, 0.07), [{ len: 0.06, r0: 0.015, r1: 0.01, rest: 0.15, col: agouti, n: 5 }, { len: 0.03, r0: 0.01, r1: 0.009, rest: -0.15, col: flat(C), n: 5 }]));
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.06, 0.1, -0.08), [{ len: 0.06, r0: 0.045, r1: 0.03, rest: -0.9, col: agouti, n: 7 }, { len: 0.05, r0: 0.014, r1: 0.01, rest: 2.0, col: flat(C), n: 5 }], { g: () => tube([{ x: 0, y: 0, z: -0.015, w: 0.014, t: 0.008, b: 0.006 }, { x: 0, y: -0.006, z: 0.07, w: 0.012, t: 0.006, b: 0.004 }], (u, a) => (A_(a) > 2 ? W : C), { n: 6 }), rest: -1.1 }));
  const mesh = rig.build(matFor('critter'), 2);
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, head, ears, tail, legs };
  return root;
}

// ------------------------------------------------------------------ coyote
// The eastern coyote: a lean grey-tan dog on long legs, grizzled dark down the back, pale at the throat
// and belly, rufous on the legs and behind the big pointed ears, the brush hung low and tipped black.
// (o: another hunter on the same frame - makeFox, makeBobcat)
export function makeCoyote(seed = 0, o = {}) {
  const rig = new Rig();
  const k = (0.94 + hash3(seed, 3, 1) * 0.14) * (o.k ?? 1);
  const C = o.C ?? [0.47, 0.41, 0.33], GRZ = o.GRZ ?? [0.24, 0.21, 0.18], PALE = o.PALE ?? [0.74, 0.69, 0.6], RUF = o.RUF ?? [0.56, 0.38, 0.24], D = [0.07, 0.06, 0.055];
  const HY = 0.55, HZ = -0.3;
  const body = rig.bone(rig.root, 0, HY, HZ);
  const rel = (x, y, z) => [x, y - HY, z - HZ];
  const coat = (u, a, sx, c) => {
    const aa = A_(a);
    if (aa > 2.35) return PALE;
    if (aa < 0.75) return hash3(c[0] * 30, c[1] * 30, c[2] * 30, seed) > 0.45 ? GRZ : C;   // the dark saddle, grizzled
    return hash3(c[0] * 30, c[1] * 30, c[2] * 30, seed + 2) > 0.8 ? GRZ : aa > 1.9 ? mix(C, PALE, 0.4) : C;
  };
  rig.add(body, tube([
    { x: 0, y: 0.57, z: -0.43, w: 0.045, t: 0.04, b: 0.05 },
    { x: 0, y: 0.56, z: -0.36, w: 0.09, t: 0.07, b: 0.1 },
    { x: 0, y: 0.55, z: -0.24, w: 0.105, t: 0.085, b: 0.125 },
    { x: 0, y: 0.545, z: -0.08, w: 0.098, t: 0.085, b: 0.105 },
    { x: 0, y: 0.545, z: 0.08, w: 0.108, t: 0.09, b: 0.14 },
    { x: 0, y: 0.55, z: 0.22, w: 0.11, t: 0.1, b: 0.17 },
    { x: 0, y: 0.57, z: 0.32, w: 0.09, t: 0.1, b: 0.15 },
    { x: 0, y: 0.6, z: 0.39, w: 0.06, t: 0.07, b: 0.09 },
  ].map((p) => ({ ...p, sq: 2.2 })), coat, { n: 12, capA: 0.03, capB: 0.01, vary: 0.09, seed: 81 }), false);
  // neck carried low and forward; a thick ruff, white at the throat
  const neck = rig.bone(body, ...rel(0, 0.6, 0.34), o.low ?? 0); // (o.low: carried lower still)
  rig.add(neck, tube([
    { x: 0, y: -0.01, z: -0.04, w: 0.085, t: 0.085, b: 0.11 },
    { x: 0, y: 0.06, z: 0.06, w: 0.07, t: 0.065, b: 0.08 },
    { x: 0, y: 0.13, z: 0.13, w: 0.058, t: 0.052, b: 0.058 },
  ], (u, a, sx, c) => (A_(a) > 2.1 ? PALE : coat(u, a, sx, c)), { n: 10, capA: 0, capB: 0.01, vary: 0.1, seed: 82 }));
  // the head: a broad skull, a long narrow muzzle, pale round the mouth, a black nose
  const head = rig.bone(neck, 0, 0.13, 0.13, 0.45);
  const EYE = [0.036, 0.018, 0.03];
  rig.add(head, tube(o.skull ?? [
    { x: 0, y: 0.0, z: -0.055, w: 0.04, t: 0.04, b: 0.04 },
    { x: 0, y: 0.008, z: -0.01, w: 0.06, t: 0.052, b: 0.046 },
    { x: 0, y: 0.004, z: 0.04, w: 0.05, t: 0.042, b: 0.042 },
    { x: 0, y: -0.012, z: 0.09, w: 0.03, t: 0.026, b: 0.03 },
    { x: 0, y: -0.018, z: 0.15, w: 0.022, t: 0.02, b: 0.022 },
    { x: 0, y: -0.02, z: 0.19, w: 0.016, t: 0.015, b: 0.014 },
  ], (u, a, sx, c) => {
    const aa = A_(a);
    if (c[2] > (o.nose ?? 0.175)) return D;
    if (aa > 1.5 && c[2] > 0.05) return PALE;
    if (aa > 2.2) return PALE;
    if (c[2] > 0.06) return RUF;
    return aa < 0.9 ? mix(C, GRZ, 0.4) : C;
  }, { n: 10, capA: 0.015, capB: 0.008, seed: 83 }));
  const ears = [];
  for (const s of [-1, 1]) {
    const e = rig.bone(head, s * 0.038, 0.04, -0.03, -0.15, s * 0.35, -s * 0.22);
    rig.add(e, tube([
      { x: 0, y: 0, z: 0, w: 0.03, t: 0.008, b: 0.012 },
      { x: 0, y: 0.05, z: -0.004, w: 0.032, t: 0.007, b: 0.014 },
      { x: 0, y: o.ear ?? 0.105, z: 0, w: 0.006, t: 0.004, b: 0.004 },
    ], (u, a) => (o.tips && u > 0.55 ? D : A_(a) > 2.0 ? PALE : RUF), { n: 8, capA: 0, capB: 0.006, seed: 84 + s }));
    ears.push(e);
  }
  // the brush: full, carried low, a black tip
  const tail = rig.bone(body, ...rel(0, 0.56, -0.43), 0.55);
  rig.add(tail, tube(o.brush ?? [
    { x: 0, y: 0.02, z: 0, w: 0.03, t: 0.03, b: 0.03 },
    { x: 0, y: -0.1, z: 0, w: 0.048, t: 0.045, b: 0.048 },
    { x: 0, y: -0.24, z: 0, w: 0.052, t: 0.048, b: 0.05 },
    { x: 0, y: -0.34, z: 0, w: 0.03, t: 0.03, b: 0.03 },
  ], (u, a, sx, c) => (u > 0.8 ? o.tip ?? D : hash3(c[0] * 30, c[1] * 30, c[2] * 30, 7) > 0.6 ? GRZ : C), { n: 8, capA: 0, capB: 0.03, vary: 0.12, seed: 86 }));
  const legCol = o.stocking ? (u) => (u > 0.25 ? D : RUF) : (u, a, sx, c) => (A_(a) > 2.2 ? PALE : o.bars && Math.sin(c[1] * 70) > 0.55 ? GRZ : RUF);
  const paw = () => tube([{ x: 0, y: 0.01, z: -0.01, w: 0.02, t: 0.02, b: 0.018 }, { x: 0, y: -0.018, z: 0.02, w: 0.024, t: 0.022, b: 0.014 }, { x: 0, y: -0.026, z: 0.045, w: 0.02, t: 0.016, b: 0.01, sq: 2.6 }], flat(mix(RUF, PALE, 0.4)), { n: 6, capA: 0, capB: 0.006, seed: 87 });
  const legs = [];
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.07, 0.52, 0.26), [
    { len: 0.2, r0: 0.052, r1: 0.034, rest: 0.25, col: coat, fx: 0.85, seed: 88 },
    { len: 0.2, r0: 0.028, r1: 0.019, rest: -0.3, col: legCol, fx: 0.8, seed: 89 },
    { len: 0.1, r0: 0.018, r1: 0.016, rest: 0.05, col: legCol, fx: 0.8, bulge: 1, seed: 90 },
  ], { g: paw }));
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.075, 0.55, -0.3), [
    { len: 0.2, r0: 0.075, r1: 0.042, rest: -0.5, col: coat, fx: 0.75, ff: 1.15, fb: 1.2, seed: 91 },
    { len: 0.21, r0: 0.036, r1: 0.02, rest: 1.1, col: legCol, fx: 0.75, fb: 1.2, seed: 92 },
    { len: 0.17, r0: 0.018, r1: 0.016, rest: -0.6, col: legCol, fx: 0.8, bulge: 1, seed: 93 },
  ], { g: paw }));
  const mesh = rig.build(matFor('deer'), 1.7); // (the deer's material: the same program draws every coat)
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  head.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.SphereGeometry(0.011, 6, 4).translate(s * EYE[0], EYE[1], EYE[2]))), eyeMat));
  mesh.scale.setScalar(k);
  mesh.position.y = -0.012 * k;
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, neck, head, ears, tail, legs, eyeMat, L: 0.56, legLen: 0.52, fold: [[0.9, -1.8, 0.9], [-0.5, 1.2, -0.7]] };
  return root;
}

// A red fox: two-thirds of the coyote, rust red, white under the jaw and at the end of a brush as long as its
// body, black to the elbow.
export const makeFox = (seed = 0) => makeCoyote(seed, { k: 0.68, C: [0.6, 0.29, 0.12], GRZ: [0.5, 0.24, 0.11], PALE: [0.85, 0.82, 0.76], RUF: [0.62, 0.3, 0.12], tip: [0.88, 0.85, 0.8], stocking: true, ear: 0.12,
  brush: [{ x: 0, y: 0.02, z: 0, w: 0.035, t: 0.035, b: 0.035 }, { x: 0, y: -0.14, z: 0, w: 0.065, t: 0.06, b: 0.065 }, { x: 0, y: -0.36, z: 0, w: 0.075, t: 0.07, b: 0.072 }, { x: 0, y: -0.52, z: 0, w: 0.035, t: 0.035, b: 0.035 }] });
// A bobcat: tawny and spotted, high behind, a short broad face in a ruff of cheek fur, ear tips black, and no
// tail to speak of.
export const makeBobcat = (seed = 0) => { const m = catFrame(seed); m.scale.set(1.4, 0.84, 0.88); m.userData.head.scale.setScalar(1.3); return m; }; // (low and thick, on heavy legs)
const catFrame = (seed) => makeCoyote(seed, { k: 0.8, low: 0.35, C: [0.52, 0.4, 0.27], GRZ: [0.3, 0.21, 0.14], PALE: [0.8, 0.74, 0.64], RUF: [0.55, 0.41, 0.27], bars: true, tips: true, ear: 0.1, nose: 0.098,
  skull: [{ x: 0, y: 0.0, z: -0.055, w: 0.05, t: 0.04, b: 0.045 }, { x: 0, y: -0.004, z: -0.015, w: 0.088, t: 0.054, b: 0.07 }, { x: 0, y: 0.002, z: 0.03, w: 0.062, t: 0.046, b: 0.052 }, { x: 0, y: -0.008, z: 0.07, w: 0.036, t: 0.032, b: 0.036 }, { x: 0, y: -0.012, z: 0.105, w: 0.02, t: 0.018, b: 0.018 }],
  brush: [{ x: 0, y: 0.02, z: 0, w: 0.03, t: 0.03, b: 0.03 }, { x: 0, y: -0.05, z: 0, w: 0.032, t: 0.03, b: 0.032 }, { x: 0, y: -0.12, z: 0, w: 0.022, t: 0.022, b: 0.022 }] });

// ------------------------------------------------------------------ raccoon
// Hunched and round-backed, grey grizzled fur, the black mask between white brows and a white muzzle,
// a ringed tail. It walks flat-footed, the back higher than the shoulders.
export function makeRaccoon() {
  const rig = new Rig();
  const G = [0.4, 0.38, 0.35], G2 = [0.22, 0.2, 0.19], W = [0.84, 0.82, 0.76], D = [0.06, 0.055, 0.05];
  const HY = 0.2, HZ = -0.12;
  const body = rig.bone(rig.root, 0, HY, HZ);
  const rel = (x, y, z) => [x, y - HY, z - HZ];
  const fur = (u, a, sx, c) => (A_(a) > 2.4 ? mix(G, W, 0.4) : hash3(c[0] * 40, c[1] * 40, c[2] * 40, 4) > 0.55 ? G2 : G);
  rig.add(body, tube([
    { x: 0, y: 0.2, z: -0.22, w: 0.06, t: 0.06, b: 0.06 },
    { x: 0, y: 0.23, z: -0.16, w: 0.11, t: 0.11, b: 0.1 },
    { x: 0, y: 0.24, z: -0.06, w: 0.12, t: 0.12, b: 0.11 },
    { x: 0, y: 0.22, z: 0.05, w: 0.105, t: 0.1, b: 0.1 },
    { x: 0, y: 0.2, z: 0.14, w: 0.08, t: 0.075, b: 0.08 },
    { x: 0, y: 0.19, z: 0.19, w: 0.055, t: 0.05, b: 0.055 },
  ], fur, { n: 12, capA: 0.02, capB: 0, vary: 0.12, seed: 101 }), false);
  const head = rig.bone(body, ...rel(0, 0.2, 0.2), 0.15);
  rig.add(head, tube([
    { x: 0, y: 0, z: -0.04, w: 0.05, t: 0.05, b: 0.05 },
    { x: 0, y: 0.005, z: 0.0, w: 0.068, t: 0.056, b: 0.05 },
    { x: 0, y: -0.005, z: 0.045, w: 0.05, t: 0.04, b: 0.04 },
    { x: 0, y: -0.018, z: 0.085, w: 0.026, t: 0.022, b: 0.024 },
    { x: 0, y: -0.022, z: 0.115, w: 0.014, t: 0.013, b: 0.012 },
  ], (u, a, sx, c) => {
    const aa = A_(a);
    if (c[2] > 0.1) return D;                                         // nose
    if (c[2] > 0.06) return W;                                        // muzzle
    if (c[2] > 0.015 && aa > 0.75 && aa < 2.0) return D;              // the mask, across the eyes
    if (c[2] > 0.0 && aa <= 0.75 && aa > 0.3) return W;               // brows
    return fur(u, a, sx, c);
  }, { n: 10, capA: 0.012, capB: 0.006, seed: 102 }));
  for (const s of [-1, 1]) rig.add(head, tube([{ x: s * 0.045, y: 0.035, z: -0.015, w: 0.022, t: 0.006, b: 0.008 }, { x: s * 0.055, y: 0.075, z: -0.02, w: 0.016, t: 0.005, b: 0.006 }], (u) => (u > 0.5 ? W : G2), { n: 6, capA: 0, capB: 0.008 }));
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  head.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.SphereGeometry(0.009, 5, 3).translate(s * 0.036, 0.012, 0.045))), eyeMat));
  // the tail: four joints, ringed dark and pale
  const tl = []; let p = rig.bone(body, ...rel(0, 0.19, -0.22), -0.35);
  for (let i = 0; i < 4; i++) {
    const L = 0.07, r = [0.04, 0.045, 0.042, 0.034][i];
    rig.add(p, tube([{ x: 0, y: 0, z: 0.005, w: r * 0.9, t: r * 0.85, b: r * 0.85 }, { x: 0, y: 0, z: -L * 0.5, w: r, t: r * 0.9, b: r * 0.9 }, { x: 0, y: 0, z: -L - 0.005, w: r * 0.9, t: r * 0.85, b: r * 0.85 }],
      (u) => ((i * 2 + (u > 0.5 ? 1 : 0)) % 2 ? D : mix(G, W, 0.35)), { n: 8, capA: i ? 0 : 0.01, capB: i === 3 ? 0.025 : 0, vary: 0.1, seed: 103 + i }));
    tl.push(p); if (i < 3) p = rig.bone(p, 0, 0, -L, 0.12);
  }
  const legs = [], hand = () => tube([{ x: 0, y: 0, z: -0.012, w: 0.016, t: 0.01, b: 0.008 }, { x: 0, y: -0.006, z: 0.04, w: 0.018, t: 0.008, b: 0.005 }], flat(D), { n: 5 });
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.06, 0.15, 0.13), [{ len: 0.075, r0: 0.03, r1: 0.02, rest: 0.2, col: fur, n: 6 }, { len: 0.065, r0: 0.018, r1: 0.013, rest: -0.2, col: flat(G2), n: 5 }], { g: hand }));
  for (const s of [-1, 1]) legs.push(chain(rig, body, ...rel(s * 0.07, 0.17, -0.13), [{ len: 0.085, r0: 0.045, r1: 0.025, rest: -0.4, col: fur, n: 7 }, { len: 0.08, r0: 0.02, r1: 0.014, rest: 0.4, col: flat(G2), n: 5 }], { g: hand }));
  const mesh = rig.build(matFor('critter'), 2);
  const root = new THREE.Group(); root.add(mesh);
  root.userData = { rig, mesh, body, head, tail: tl, legs, eyeMat, L: 0.3, legLen: 0.16 };
  return root;
}

// What is left when the meat is gone: a spine, a cage of ribs, a skull and a couple of long bones.
export function bonesGeometry() {
  const B = [0.8, 0.77, 0.68], parts = [];
  const r = (v) => ({ w: v, t: v, b: v });
  parts.push(tube([{ x: 0, y: 0.06, z: -0.45, ...r(0.02) }, { x: 0, y: 0.12, z: -0.1, ...r(0.024) }, { x: 0, y: 0.1, z: 0.3, ...r(0.022) }, { x: 0.05, y: 0.05, z: 0.5, ...r(0.018) }], flat(B), { n: 5, vary: 0.1 }));
  for (let i = 0; i < 7; i++) {
    const z = -0.02 + i * 0.055;
    parts.push(tube([{ x: 0, y: 0.11, z, ...r(0.008) }, { x: 0.12, y: 0.16, z: z + 0.01, ...r(0.008) }, { x: 0.2, y: 0.08, z: z + 0.02, ...r(0.007) }, { x: 0.19, y: 0.0, z: z + 0.02, ...r(0.006) }], flat(B), { n: 4, vary: 0.12, seed: i }));
  }
  parts.push(blob(0.1, 0.05, 0.62, 0.05, 0.045, 0.1, B, { n: 6, rings: 4, vary: 0.1 }));
  parts.push(tube([{ x: -0.1, y: 0.02, z: -0.4, ...r(0.014) }, { x: -0.3, y: 0.02, z: -0.5, ...r(0.011) }], flat(B), { n: 4 }));
  parts.push(tube([{ x: 0.08, y: 0.02, z: 0.25, ...r(0.012) }, { x: 0.32, y: 0.02, z: 0.2, ...r(0.01) }], flat(B), { n: 4 }));
  const g = mergeGeometries(parts, false);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ walking
// Legs move in a gait: each has a phase in the stride; the foot is down (sweeping back as the body
// passes over it) for `duty` of it and swings forward, lifted, for the rest. The hip's sweep is set from
// the stride length so the feet don't skate. offs: phase of [left fore, right fore, left hind, right hind].
export const GAITS = {
  deer: { walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.64, len: 1.25, top: 2.2 }, trot: { off: [0, 0.5, 0.5, 0], duty: 0.42, len: 1.9, top: 5 }, run: { off: [0.52, 0.6, 0, 0.07], duty: 0.28, len: 3.8 } },
  bird: { walk: { off: [0, 0.5, 0, 0.5], duty: 0.62, len: 0.34, top: 1.4 }, trot: { off: [0, 0.5, 0, 0.5], duty: 0.45, len: 0.8, top: 3 }, run: { off: [0, 0.5, 0, 0.5], duty: 0.36, len: 1.4 } },
  bear: { walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.66, len: 1.15, top: 1.8 }, trot: { off: [0, 0.5, 0.5, 0], duty: 0.45, len: 1.6, top: 4.5 }, run: { off: [0.45, 0.55, 0, 0.1], duty: 0.32, len: 2.6 } },
  coyote: { walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.62, len: 0.85, top: 1.9 }, trot: { off: [0, 0.5, 0.5, 0], duty: 0.44, len: 1.35, top: 5.5 }, run: { off: [0.5, 0.6, 0, 0.1], duty: 0.3, len: 2.5 } },
  raccoon: { walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.62, len: 0.3, top: 1.2 }, trot: { off: [0, 0.5, 0.5, 0], duty: 0.42, len: 0.5, top: 2.5 }, run: { off: [0.4, 0.5, 0, 0.05], duty: 0.3, len: 0.8 } },
  small: { walk: { off: [0.25, 0.75, 0, 0.5], duty: 0.6, len: 0.18, top: 0.7 }, trot: { off: [0.4, 0.5, 0, 0], duty: 0.35, len: 0.45, top: 2 }, run: { off: [0.4, 0.5, 0, 0], duty: 0.3, len: 0.9 } },
};
const wrap = (x) => x - Math.floor(x);
export function gait(A, G, spd, dt, legLen) {
  const g = spd < G.walk.top ? G.walk : spd < G.trot.top ? G.trot : G.run;
  A.gPh = wrap((A.gPh || 0) + dt * Math.max(spd, 0) / g.len);
  if (!A.gOff) A.gOff = [...g.off];
  for (let i = 0; i < 4; i++) { let d = g.off[i] - A.gOff[i]; d -= Math.round(d); A.gOff[i] = wrap(A.gOff[i] + d * Math.min(1, dt * 6)); }
  A.gDuty = lerp1(A.gDuty ?? g.duty, g.duty, Math.min(1, dt * 6));
  const amp = Math.asin(Math.min(0.9, (A.gDuty * g.len) / (2 * legLen))) * Math.min(1, spd / 0.25);
  A.gAmp = lerp1(A.gAmp ?? amp, amp, Math.min(1, dt * 8));
  A.gKind = g === G.run ? 2 : g === G.trot ? 1 : 0;
  return A;
}
// leg i at the current gait: sw from -1 (reaching forward) to +1 (back), lift 0..1 through the swing
export function stride(A, i, out) {
  const p = wrap(A.gPh + A.gOff[i]), d = A.gDuty;
  if (p < d) { out.sw = -1 + (2 * p) / d; out.lift = 0; }
  else { const s = (p - d) / (1 - d), e = s * s * (3 - 2 * s); out.sw = 1 - 2 * e; out.lift = Math.sin(s * Math.PI); }
  out.p = p;
  return out;
}
