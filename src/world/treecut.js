// A tree with an axe in it. The wood is taken out of the model itself: every triangle of the trunk that a cut reaches is
// clipped to what is left of it, and the cut's own faces are laid in along the line it was clipped to, so a notch is
// open, has a floor and a slope and a back to it, and can be seen through from the side. The same clipping sorts what
// is left into the stump and the log: when the tree goes, they part along the faces you cut and the splinters of the
// hinge, and each keeps its own bark.
//   Two cuts, as a tree is felled: the face, opened on the side it is to fall to, its floor near level and its top
//   sloping down into it; and the back cut from the other side, a little higher. What is left between is the hinge.
// A cut is measured in (u, v): u level through the trunk's centre toward the side the face is on, v up from the floor.
import * as THREE from 'three';
import { MATS, DEPTH, G, patchSnow } from '../render/materials.js';
import { clamp } from '../util/noise.js';

export const THROUGH = 0.9; // of the thickness: cut that far, the rest tears
const FLOOR = 0.12, EPS = 1e-4;
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

// the wood: rings round the heart, the sapwood pale, the bark a dark rim; and the bites of the bit across it
let WOOD = null;
function wood() {
  if (WOOD) return WOOD;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), im = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * 2 - 1, b = (j + 0.5) / N * 2 - 1, w = Math.atan2(b, a), r = Math.hypot(a, b) * (1 + 0.018 * Math.sin(w * 3 + 1) + 0.012 * Math.sin(w * 7));
    const ring = 0.5 + 0.5 * Math.sin(r * 78 + Math.sin(r * 23) * 1.6), heart = clamp((0.56 - r) / 0.1, 0, 1), ray = hash(Math.floor(w * 26), 3) * 0.06, n = (hash(i, j) - 0.5) * 0.05;
    let k = 0.93 + 0.07 * ring - ray + n, R = 226 - heart * 34, H = 184 - heart * 44, B = 126 - heart * 42;
    if (r > 0.925) { R = 104; H = 76; B = 52; k = 0.85 + n * 3; } else if (r > 0.9) { R = 190; H = 138; B = 84; } // (the bark, and the inner bark)
    const o = (j * N + i) * 4; im.data[o] = R * k; im.data[o + 1] = H * k; im.data[o + 2] = B * k; im.data[o + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (WOOD = patchSnow(new THREE.MeshLambertMaterial({ map: t, vertexColors: true, flatShading: true, side: THREE.DoubleSide }), 'wood'));
}

// a convex polygon parted by a plane (f, a height off it, is linear over it): [where f >= 0, where f < 0]
function part(P, f) {
  const h = P.map(f), A = [], B = [];
  if (h.every((q) => q >= -EPS)) return [P, null]; if (h.every((q) => q <= EPS)) return [null, P];
  for (let i = 0; i < P.length; i++) {
    const j = (i + 1) % P.length, p = P[i], q = P[j];
    if (h[i] >= 0) A.push(p); if (h[i] <= 0) B.push(p);
    if (h[i] * h[j] < 0) { const t = h[i] / (h[i] - h[j]), m = p.map((v, k) => v + (q[k] - v) * t); A.push(m); B.push(m); }
  }
  return [A.length > 2 ? A : null, B.length > 2 ? B : null];
}

export class TreeCut {
  // geo: the tree's model; inst: its matrix (16 numbers, an instance's: the last row is not a matrix's); col: its tint;
  // y: the height it is struck at; r: about how thick it is
  constructor(scene, geo, mat, inst, col, y, r, dead = false) {
    this.scene = scene; this.geo = geo; this.mat = mat; this.y = y; this.dead = dead; this.inst = Float32Array.from(inst);
    const M = this.M = new THREE.Matrix4().fromArray(inst), e = M.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; this.Mi = M.clone().invert();
    const p = geo.attributes.position, ix = geo.index, n = ix ? ix.count : p.count, at = ix ? (i) => ix.getX(i) : (i) => i;
    const V = new Float32Array(p.count * 3), v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(M).toArray(V, i * 3);
    this.V = V;
    // where it was struck, or as near below as there is one plain stem to cut: not across a fork, or two stems side by side
    let B = null; for (let h = y; h > inst[13] + 0.12 && !B?.plain; h -= 0.07) { const q = this.section(at, n, h, r); if (q?.plain && !this.section(at, n, h + 0.12 + 0.45 * q.r, r)?.plain) q.plain = false; if (q) B = q; } // (and as far up as the cut will open)
    this.ok = !!B; if (!B) return;
    y = this.y = B.y; const X = this.x = B.x, Z = this.z = B.z, R = this.r = B.r; this.ring = B.q;
    // how far up a cut can open, and what lies within its reach
    this.gape = 0.16 + 0.5 * R; const lo = y - 0.12 * 2 * R - 0.03, hi = y + this.gape + 0.12;
    const stump = [], log = []; this.band = [];
    for (let i = 0; i < n; i += 3) {
      const I = [at(i), at(i + 1), at(i + 2)], a = I[0] * 3, b = I[1] * 3, c = I[2] * 3, d = (q) => Math.hypot(V[q] - X, V[q + 2] - Z), y0 = Math.min(V[a + 1], V[b + 1], V[c + 1]), y1 = Math.max(V[a + 1], V[b + 1], V[c + 1]);
      const far = Math.max(d(a), d(b), d(c)), near = Math.min(d(a), d(b), d(c));
      if (y1 > lo && y0 < hi && near < 1.6 * R) this.band.push(I[0], I[1], I[2], far < 2.4 * R + 0.15 ? 1 : 0);
      else (y1 <= lo && far < 3.5 * R ? stump : log).push(I[0], I[1], I[2]);
    }
    const rest = (idx) => { const g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(idx); g.userData.shared = true; return g; };
    const mk = (g) => {
      const m = new THREE.InstancedMesh(g, mat, 1); m.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16), 16); m.instanceColor = new THREE.InstancedBufferAttribute(Float32Array.from(col), 3);
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true; if (DEPTH[mat.userData.depth]) m.customDepthMaterial = DEPTH[mat.userData.depth]; return m;
    };
    const side = (idx) => { const S = new THREE.Group(), w = new THREE.Mesh(new THREE.BufferGeometry(), wood()); w.matrixAutoUpdate = false; w.frustumCulled = false; w.castShadow = w.receiveShadow = true; S.add(mk(rest(idx)), mk(new THREE.BufferGeometry()), w); scene.add(S); return S; };
    this.stump = side(stump); this.log = side(log);
    this.pose(this.stump, M); this.pose(this.log, M);
  }
  // the trunk across at height y: { x, z, r, q: its outline in pairs of points, plain: one stem and near enough round }
  section(at, n, y, r) {
    const { V, inst } = this;
    // each tube of the model is an unbroken run of triangles: the trunk is the stoutest one crossing this height near the foot
    const runs = []; let last = -99;
    for (let i = 0; i < n; i += 3) {
      const a = at(i) * 3, b = at(i + 1) * 3, c = at(i + 2) * 3, y0 = Math.min(V[a + 1], V[b + 1], V[c + 1]), y1 = Math.max(V[a + 1], V[b + 1], V[c + 1]);
      if (y0 > y || y1 < y) continue;
      if (i - last > 30) runs.push({ q: [], sx: 0, sz: 0, l: 0 }); last = i;
      const R = runs[runs.length - 1], s = [];
      for (const [f, g] of [[a, b], [b, c], [c, a]]) if (V[f + 1] > y !== V[g + 1] > y) { const t = (y - V[f + 1]) / (V[g + 1] - V[f + 1]); s.push([V[f] + (V[g] - V[f]) * t, V[f + 2] + (V[g + 2] - V[f + 2]) * t]); }
      if (s.length === 2) { const l = Math.hypot(s[0][0] - s[1][0], s[0][1] - s[1][1]); R.sx += (s[0][0] + s[1][0]) / 2 * l; R.sz += (s[0][1] + s[1][1]) / 2 * l; R.l += l; R.q.push(s[0], s[1]); }
    }
    let B = null; for (const R of runs) if (R.l) { R.x = R.sx / R.l; R.z = R.sz / R.l; if ((!B || R.l > B.l) && Math.hypot(R.x - inst[12], R.z - inst[14]) < r * 1.5 + 0.1) B = R; }
    if (!B) return null;
    const d = B.q.map((q) => Math.hypot(q[0] - B.x, q[1] - B.z)); B.r = d.reduce((a, b) => a + b, 0) / d.length; B.y = y;
    B.plain = B.r < r * 1.4 + 0.04 && B.r > r * 0.3 && Math.max(...d) < B.r * 1.45 && Math.min(...d) > B.r * 0.6 && !runs.some((R) => R !== B && R.l > B.l * 0.3 && Math.hypot(R.x - B.x, R.z - B.z) < B.r * 2.2);
    return B;
  }
  // stand one side of it, the stump or the log, by a matrix from the model to the world
  pose(S, M) {
    S.children.forEach((m, i) => {
      if (i === 2) { m.matrix.multiplyMatrices(M, this.Mi); m.matrixWorldNeedsUpdate = true; return; }
      const a = m.instanceMatrix.array; M.toArray(a); a[3] = G.uTime.value - 10; a[7] = this.inst[7]; a[11] = 0; m.instanceMatrix.needsUpdate = true; // (fully drawn: no pop-in)
    });
  }
  // where the trunk's bark is, either way along (dx, dz)
  span(dx, dz) { let a = -1e9, b = 1e9; for (const q of this.ring) { const u = (q[0] - this.x) * dx + (q[1] - this.z) * dz; a = Math.max(a, u); b = Math.min(b, u); } return [b, a]; }
  // cut it: the face opened toward (dx, dz), the back cut from behind, each so much of its thickness deep; torn, the hinge
  // has parted too, and the stump and the log each have their splinters
  cut({ dx, dz, face, back }, torn = false) {
    const { V, x: X, y: Y, z: Z, r: R, band } = this, [u0, u1] = this.span(dx, dz), D = u1 - u0;
    if (torn && face + back > 0.94) back = 0.94 - face;
    const uF = u1 - face * D, uB = back > 0 ? u0 + back * D : -1e3, v0 = back > 0 ? 0.03 + 0.1 * R : 0;
    this.uF = uF; this.uB = back > 0 ? uB : u0;
    const tF = Math.min(0.9, this.gape / Math.max(0.01, face * D)), tB = Math.min(0.75, (this.gape - v0) / Math.max(0.01, back * D));
    const cuts = [ // (each: which side of its innermost edge it is on, its floor, its slope)
      face > 0 && { in: (q) => q[0] - uF, floor: (q) => q[1] + FLOOR * (q[0] - uF), top: (q) => tF * (q[0] - uF) - q[1], u: uF, v: 0 },
      back > 0 && { in: (q) => uB - q[0], floor: (q) => q[1] - v0 + FLOOR * (uB - q[0]), top: (q) => tB * (uB - q[0]) - (q[1] - v0), u: uB, v: v0 },
    ].filter(Boolean);
    const hinge = back > 0 ? (q) => q[1] - v0 * (uF - q[0]) / (uF - uB) : (q) => q[1];
    const S = [], L = [], seams = cuts.map(() => ({ floor: [], top: [], w0: 1e9, w1: -1e9 }));
    for (let i = 0; i < band.length; i += 4) {
      // (a corner: u, v, across, and how much it is of each of the three it was cut from)
      let P = [0, 1, 2].map((k) => { const o = band[i + k] * 3, a = V[o] - X, b = V[o + 2] - Z; return [a * dx + b * dz, V[o + 1] - Y, b * dx - a * dz, k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]; });
      const bark = band[i + 3];
      for (let c = 0; c < cuts.length && P; c++) {
        const C = cuts[c], [a, rest] = part(P, C.in); P = rest; if (!a) continue;
        const [up, under] = part(a, C.floor); if (under) S.push([under, i]); if (!up) continue;
        const [gone, over] = part(up, C.top); if (over) L.push([over, i]); if (!gone || !bark) continue;
        for (let k = 0; k < gone.length; k++) {
          const p = gone[k], q = gone[(k + 1) % gone.length], sm = seams[c];
          if (Math.abs(C.floor(p)) < 1e-3 && Math.abs(C.floor(q)) < 1e-3) sm.floor.push([p, q]); if (Math.abs(C.top(p)) < 1e-3 && Math.abs(C.top(q)) < 1e-3) sm.top.push([p, q]);
          if (Math.abs(p[0] - C.u) < 2e-3) { sm.w0 = Math.min(sm.w0, p[2]); sm.w1 = Math.max(sm.w1, p[2]); }
        }
      }
      if (P) { if (!bark) L.push([P, i]); else { const [up, under] = part(P, hinge); if (up) L.push([up, i]); if (under) S.push([under, i]); } }
    }
    this.skin(this.stump.children[1], S); this.skin(this.log.children[1], L);
    // the faces, fanned out from the middle of the innermost edge; a little uneven, as a bit leaves them
    const world = (u, v, w) => [X + u * dx - w * dz, Y + v, Z + u * dz + w * dx];
    const faces = (which) => {
      const pos = [], uv = [], clr = [], tone = this.dead ? [0.78, 0.8, 0.84] : [1, 1, 1];
      const put = (q, rim, k) => { pos.push(...world(q[0], q[1], q[2])); const l = rim ? 1 / (Math.hypot(q[0], q[2]) || 1) : 1 / R; uv.push(0.5 + q[0] * l * 0.5, 0.5 + q[2] * l * 0.5); clr.push(tone[0] * k, tone[1] * k, tone[2] * k); };
      cuts.forEach((C, c) => {
        const sm = seams[c]; if (sm.w1 < sm.w0) return; const o = [C.u, C.v, (sm.w0 + sm.w1) / 2], T = [0, 0.3, 0.62, 0.86, 1];
        const amp = 0.018 * Math.min(1, R / 0.2), rough = (q, t) => { if (t > 0 && t < 1) q[1] += amp * (Math.sin(q[0] * 37 + q[2] * 23 + c * 2) * Math.sin(q[2] * 41 - q[0] * 17 + c)); return q; };
        for (const [p, q] of sm[which]) for (let t = 0; t < 4; t++) {
          const on = (e, f) => rough([o[0] + (e[0] - o[0]) * f, o[1] + (e[1] - o[1]) * f, o[2] + (e[2] - o[2]) * f], f), s = (f) => 0.6 + 0.4 * Math.min(1, f * 1.3); // (dark, down in the back of it)
          const a = on(p, T[t]), b = on(q, T[t]), d = on(q, T[t + 1]), e = on(p, T[t + 1]), rim = t === 3, k0 = s(T[t]), k1 = s(T[t + 1]);
          put(a, 0, k0); put(e, rim, k1); put(d, rim, k1); if (t) { put(a, 0, k0); put(d, rim, k1); put(b, 0, k0); }
        }
      });
      if (torn && seams[0]) { // the hinge: torn off along the grain, a ragged ridge of it standing on the stump and hanging from the log
        const F = seams[0], N = 18, lo = back > 0 && seams[1] ? seams[1] : { w0: (F.w0 + F.w1) / 2 - 0.02, w1: (F.w0 + F.w1) / 2 + 0.02 }, b = this.uB, sg = which === 'floor' ? 1 : -1, len = 0.05 + 0.25 * R;
        const P = (u, k, h) => { const f = (uF - u) / Math.max(1e-3, uF - b), a = F.w0 + (F.w1 - F.w0) * k, c = lo.w0 + (lo.w1 - lo.w0) * k; return [u, v0 * f + sg * h, a + (c - a) * f]; };
        const at = Array.from({ length: N + 1 }, (_, k) => k === 0 ? 0 : k === N ? 1 : (k + 0.7 * (hash(k, sg + 2) - 0.5)) / N); // (a few long splinters, and between them fibre broken off short)
        const top = at.map((k, i) => P(b + (uF - b) * (0.25 + 0.5 * hash(i, 9)), k, len * (0.06 + 0.12 * hash(i, sg + 7) + (hash(i, sg + 5) > 0.68 ? 0.2 + 0.45 * hash(i, sg + 6) : 0))));
        for (let k = 0; k < N; k++) for (const u of [uF, b]) {
          const p = P(u, at[k], 0), q = P(u, at[k + 1], 0), t = top[k], v = top[k + 1];
          put(p, 0, 0.9); put(q, 0, 0.9); put(v, 0, 1.2); put(p, 0, 0.9); put(v, 0, 1.2); put(t, 0, 1.2);
        }
      }
      return [pos, uv, clr];
    };
    for (const [S2, which] of [[this.stump, 'floor'], [this.log, 'top']]) {
      const [pos, uv, clr] = faces(which), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(clr, 3)); g.computeVertexNormals();
      S2.children[2].geometry.dispose(); S2.children[2].geometry = g; S2.children[2].visible = pos.length > 0;
    }
  }
  // the bark that is left of what the cut reached: every corner made up from the three of the triangle it was part of
  skin(mesh, polys) {
    const A = this.geo.attributes, names = Object.keys(A), out = Object.fromEntries(names.map((k) => [k, []]));
    for (const [P, i] of polys) for (let k = 1; k < P.length - 1; k++) for (const q of [P[0], P[k], P[k + 1]]) for (const nm of names) {
      const a = A[nm], o = out[nm]; for (let c = 0; c < a.itemSize; c++) o.push(a.getComponent(this.band[i], c) * q[3] + a.getComponent(this.band[i + 1], c) * q[4] + a.getComponent(this.band[i + 2], c) * q[5]);
    }
    const g = new THREE.BufferGeometry(); for (const nm of names) g.setAttribute(nm, new THREE.Float32BufferAttribute(out[nm], A[nm].itemSize));
    mesh.geometry.dispose(); mesh.geometry = g; mesh.visible = out.position.length > 0;
  }
  drop() {
    if (!this.ok) return;
    for (const S of [this.stump, this.log]) {
      this.scene.remove(S);
      // (what it shares with every other tree of its kind is let go of first, or it would be freed under them)
      for (const m of S.children) { if (m.geometry.userData.shared) for (const k of Object.keys(m.geometry.attributes)) m.geometry.deleteAttribute(k); m.geometry.dispose(); m.dispose?.(); }
    }
  }
}
