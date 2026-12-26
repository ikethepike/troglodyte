// What a tree has under it, seen when it goes over: a shallow pan of earth held together by the roots, wider than it is
// deep, its rim torn ragged between one root and the next. The great roots run out level from the butt, lie in the
// underside of the pan like the ribs of a leaf, fork and fork again, and stick out past the rim where they pulled free or
// snapped, pale at the break; a few sinkers hang off the bottom, and a fringe of rootlets with the dirt still on.
// In the tree's own frame: y up the trunk, the ground it stood in at y = 0, for a trunk about 0.42 thick at the butt.
import * as THREE from 'three';
import { prep, merge } from './geometries.js';
import { mulberry32 } from '../util/noise.js';

const TOP = [0.27, 0.22, 0.14], RAW = [0.27, 0.19, 0.125], ROOT = [0.43, 0.33, 0.235], BREAK = [0.8, 0.64, 0.42], STONE = [0.5, 0.48, 0.44];
const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3();

// one skin along a line of points, thinning; closed with a point at the end
function root(pts, radii, seg, col, vary = 0.16) {
  const rings = pts.map((p, i) => {
    T.copy(pts[Math.min(pts.length - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    N.set(0, 1, 0).addScaledVector(T, -T.y); if (N.lengthSq() < 0.01) N.set(1, 0, 0); N.normalize(); B.crossVectors(T, N);
    return Array.from({ length: seg }, (_, k) => { const a = k / seg * 6.28318, c = Math.cos(a) * radii[i], s = Math.sin(a) * radii[i]; return [p.x + N.x * c + B.x * s, p.y + N.y * c + B.y * s, p.z + N.z * c + B.z * s]; });
  });
  const pos = [], tip = pts[pts.length - 1].clone().addScaledVector(T, radii[radii.length - 1] * 0.8).toArray();
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) { const a = rings[i][k], b = rings[i][(k + 1) % seg], c = rings[i + 1][k], d = rings[i + 1][(k + 1) % seg]; pos.push(...a, ...c, ...d, ...a, ...d, ...b); }
  const body = pos.length / 9, R = rings[rings.length - 1]; for (let k = 0; k < seg; k++) pos.push(...R[k], ...tip, ...R[(k + 1) % seg]);
  return skin(pos, (i) => (i >= body && radii[radii.length - 1] > 0.02 ? BREAK : col), vary);
}
function skin(pos, colour, vary) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const o = prep(g, [1, 1, 1], null, vary), c = o.attributes.color; for (let i = 0; i < c.count; i++) { const k = colour(Math.floor(i / 3)); c.setXYZ(i, c.getX(i) * k[0], c.getY(i) * k[1], c.getZ(i) * k[2]); }
  return o;
}

// R: how far the pan reaches; seed: which of them; old: years on the ground, the rain has had most of the earth off the roots (and drawn by the dozen: fewer sides, less of the fringe)
// lite: the same one seen from some way off: the pan and its great roots, and nothing finer
export function rootPlate(R = 1.35, seed = 3, old = false, lite = false) {
  const rnd = mulberry32(seed), P = [], n = 8 + Math.floor(rnd() * 3), S = lite ? 8 : old ? 16 : 26, wr = [rnd() * 6, rnd() * 6, rnd() * 6];
  const mains = Array.from({ length: n }, (_, i) => ({ a: (i + (rnd() - 0.5) * 0.75) / n * 6.28318, s: 0.75 + rnd() * 0.5 }));
  // the rim: out along each great root, torn back between them
  const rim = (a) => { let near = 0; for (const m of mains) { const d = Math.atan2(Math.sin(a - m.a), Math.cos(a - m.a)); near = Math.max(near, m.s * Math.exp(-d * d * 22)); } return R * (old ? 0.72 : 0.84) * (0.72 + 0.34 * near + 0.07 * Math.sin(a * 5 + wr[0]) + 0.05 * Math.sin(a * 11 + wr[1])); };
  const deep = (t, a) => -(0.1 + (old ? 0.2 : 0.3) * (1 - t * t)) * (R / 1.35) * (1 + 0.1 * Math.sin(a * 3 + t * 4 + wr[2]) + 0.05 * Math.sin(a * 7 - t * 5));
  const rings = lite ? [0.62, 1] : [0.3, 0.62, 0.86, 1], at = (t, k, under) => { const a = (k % S) / S * 6.28318, r = rim(a) * t; return [Math.cos(a) * r, under ? deep(t, a) : 0.05 + 0.07 * (1 - t) + 0.03 * Math.sin(a * 7 + t * 8), Math.sin(a) * r]; };
  const pos = [], tint = [];
  for (const under of [false, true]) for (let k = 0; k < S; k++) {
    const tri = (a, b, c) => { under ? pos.push(...a, ...b, ...c) : pos.push(...a, ...c, ...b); const j = 0.93 + 0.14 * rnd(), q = under ? RAW : TOP; tint.push([q[0] * j, q[1] * j, q[2] * j]); };
    tri([0, under ? deep(0, 0) : 0.12, 0], at(rings[0], k, under), at(rings[0], k + 1, under));
    for (let i = 0; i < rings.length - 1; i++) { const a = at(rings[i], k, under), b = at(rings[i], k + 1, under), c = at(rings[i + 1], k, under), d = at(rings[i + 1], k + 1, under); tri(a, c, d); tri(a, d, b); }
  }
  for (let k = 0; k < S; k++) { const a = at(1, k, false), b = at(1, k + 1, false), c = at(1, k, true), d = at(1, k + 1, true); pos.push(...a, ...d, ...c, ...a, ...b, ...d); tint.push(TOP, RAW); }
  P.push(skin(pos, (i) => tint[i], 0.06));
  // the roots. A point t of the way out to the rim, half sunk in the underside; past it they go on by themselves, and sag back
  const lie = (a, t, sink) => { const r = rim(a); return new THREE.Vector3(Math.cos(a) * r * t, (t <= 1 ? deep(t, a) : deep(1, a) - (t - 1) * 0.3 * R) - sink, Math.sin(a) * r * t); };
  if (lite) for (let i = 2 * S * (2 * rings.length - 1); i < 224; i++) rnd(); // (as many throws as the full one of its age has had, so its roots go the same ways)
  const thin = (a) => (lite ? [a[0], a[2], a[4], a[6]] : a);
  for (const m of mains) {
    const end = 1.25 + rnd() * 0.5, r0 = 0.17 * m.s * R / 1.35, bend = (rnd() - 0.5) * 0.5, wob = rnd() * 6, curl = (rnd() - 0.5) * 1.9, L = [0.08, 0.34, 0.6, 0.84, 1.02, (1.02 + end) / 2, end], path = (t) => lie(m.a + bend * t * t * 0.6 + 0.07 * Math.sin(t * 6 + wob) + Math.max(0, t - 0.8) ** 1.5 * curl, t, r0 * 0.45);
    const pts = L.map(path), drop = (rnd() - 0.35) * 0.32 * R; pts[0].y *= 0.8; pts[5].y -= drop * 0.3; pts[6].y -= drop; // (the free end hangs, or stands off, as it came out of the ground)
    const snapped = rnd() < 0.6; P.push(root(thin(pts), thin([r0 * 1.25, r0, r0 * 0.78, r0 * 0.6, r0 * 0.5, r0 * (snapped ? 0.38 : 0.28), r0 * (snapped ? 0.28 : 0.08)]), lite ? 3 : old ? 4 : 5, ROOT));
    // where it forks: one a third of the way out, one nearer the rim, to either side
    for (const [t0, sd] of [[0.42, rnd() < 0.5 ? 1 : -1], [0.72, 0]]) {
      const s = sd || (rnd() < 0.5 ? 1 : -1), a0 = m.a + bend * t0 * t0 * 0.6 + 0.07 * Math.sin(t0 * 6 + wob), w = s * (0.3 + rnd() * 0.25), e = 1.1 + rnd() * 0.45, r1 = r0 * (1 - t0 * 0.75) * 0.62;
      const hook = (rnd() - 0.4) * 0.5 * s, q = [0, 0.3, 0.55, 0.8, 1].map((f) => lie(a0 + w * Math.pow(f, 0.8) + hook * f * f * f, t0 + (e - t0) * f, r1 * 0.5)); q[4].y -= (rnd() - 0.3) * 0.25 * R; const e1 = r1 * (rnd() < 0.4 ? 0.3 : 0.12); if (!lite) P.push(root(q, [r1, r1 * 0.8, r1 * 0.6, r1 * 0.42, e1], old ? 3 : 4, ROOT));
      if (sd && !old) { const k = q[2], o = q[3].clone().sub(k), z = o.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -s * (0.6 + rnd() * 0.4)); P.push(root([k, k.clone().addScaledVector(z, 0.6), k.clone().addScaledVector(z, 1.15).add(new THREE.Vector3(0, -0.06 - rnd() * 0.1, 0))], [r1 * 0.42, r1 * 0.28, 0.006], 3, ROOT)); }
    }
  }
  if (lite) return merge(P, false);
  // sinkers, snapped off short
  for (let i = 0; i < 5; i++) { const a = rnd() * 6.28, t = 0.12 + rnd() * 0.5, p = lie(a, t, -0.05), l = (0.2 + rnd() * 0.35) * R / 1.35, r = 0.035 + rnd() * 0.035, d = new THREE.Vector3(Math.cos(a) * 0.5 + (rnd() - 0.5) * 0.6, -1, Math.sin(a) * 0.5 + (rnd() - 0.5) * 0.6).normalize(); P.push(root([p, p.clone().addScaledVector(d, l * 0.6), p.clone().addScaledVector(d, l).add(new THREE.Vector3((rnd() - 0.5) * 0.1, 0, (rnd() - 0.5) * 0.1))], [r, r * 0.8, r * 0.55], 4, ROOT)); }
  // the fringe
  for (let i = 0; i < (old ? 6 : 22); i++) {
    const a = rnd() * 6.28, p = lie(a, 0.8 + rnd() * 0.18, -0.04), l = 0.14 + rnd() * 0.3, out = new THREE.Vector3(Math.cos(a + (rnd() - 0.5)), -0.2 - rnd() * 0.9, Math.sin(a + (rnd() - 0.5))).normalize(), m = p.clone().addScaledVector(out, l * 0.6), e = m.clone().addScaledVector(out, l * 0.5).add(new THREE.Vector3((rnd() - 0.5) * 0.12, -0.08, (rnd() - 0.5) * 0.12)), w = 0.012 + rnd() * 0.008, sd = new THREE.Vector3(-Math.sin(a) * w, 0, Math.cos(a) * w), v = (o, k) => [o.x + sd.x * k, o.y, o.z + sd.z * k];
    P.push(skin([...v(p, -1), ...v(p, 1), ...v(m, 0.8), ...v(p, -1), ...v(m, 0.8), ...v(m, -0.8), ...v(m, -0.8), ...v(m, 0.8), ...e.toArray(), ...v(p, 1), ...v(p, -1), ...v(m, 0.8), ...v(m, 0.8), ...v(p, -1), ...v(m, -0.8), ...v(m, 0.8), ...v(m, -0.8), ...e.toArray()], () => ROOT, 0.2));
  }
  // and the stones it had hold of
  for (let i = 0; i < 4; i++) { const g = new THREE.IcosahedronGeometry(0.07 + rnd() * 0.08, 0), p = lie(rnd() * 6.28, 0.25 + rnd() * 0.6, 0.01); g.scale(1.2, 0.8, 1); g.translate(p.x, p.y, p.z); P.push(prep(g, STONE, null, 0.1)); }
  return merge(P, false);
}
