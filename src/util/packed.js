// Corners kept in half the room, for what there is a whole country of: the water, the caves, the buildings' own corners.
// A world of 5 km has some six million corners of building and two of water, and a phone's browser kills a page that
// holds much over a gigabyte (tools/memtest.mjs).
import * as THREE from 'three';

// numbers as a half-float attribute: three figures or so of them. For rises, speeds and fractions; not for places or heights
export function half(a, n) { const h = new Uint16Array(a.length); for (let i = 0; i < h.length; i++) h[i] = THREE.DataUtils.toHalfFloat(a[i]); return new THREE.Float16BufferAttribute(h, n); }
// an attribute's numbers whole, whatever it keeps them in (a plain one's own array)
export function whole(at) {
  if (at.array instanceof Float32Array) return at.array;
  const n = at.itemSize, f = new Float32Array(at.count * n), get = [at.getX, at.getY, at.getZ, at.getW];
  for (let i = 0; i < at.count; i++) for (let k = 0; k < n; k++) f[i * n + k] = get[k].call(at, i);
  return f;
}
// places about a middle, in steps of `step` metres (a millimetre or so): read and written like any attribute, but not to be drawn
export class Steps extends THREE.BufferAttribute {
  constructor(a, step) { super(a, 3); this.step = step; }
  getX(i) { return this.array[i * 3] * this.step; }
  getY(i) { return this.array[i * 3 + 1] * this.step; }
  getZ(i) { return this.array[i * 3 + 2] * this.step; }
  setXYZ(i, x, y, z) { const a = this.array, s = this.step, q = (v) => Math.max(-32767, Math.min(32767, Math.round(v / s))); a[i * 3] = q(x); a[i * 3 + 1] = q(y); a[i * 3 + 2] = q(z); return this; }
}
// colours, 0..1, in a byte each: their roots, so that the darks keep their steps. Not to be drawn either
export const toRoot = (v) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255);
export const ROOTS = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2);
export class Roots extends THREE.BufferAttribute {
  constructor(a) { super(a, 3); }
  getX(i) { return ROOTS[this.array[i * 3]]; }
  getY(i) { return ROOTS[this.array[i * 3 + 1]]; }
  getZ(i) { return ROOTS[this.array[i * 3 + 2]]; }
  setXYZ(i, x, y, z) { const a = this.array; a[i * 3] = toRoot(x); a[i * 3 + 1] = toRoot(y); a[i * 3 + 2] = toRoot(z); return this; }
}
// a drawn geometry's normals in bytes and its colours in 16 bits, in place: nobody will see it, and it is a third of the size
export function slim(g) {
  const { normal: N, color: C } = g.attributes, n = g.attributes.position.count;
  if (N?.array instanceof Float32Array) { const a = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a[i * 4 + k] = Math.round(N.array[i * 3 + k] * 127); g.setAttribute('normal', new THREE.BufferAttribute(a, 4, true)); }
  if (C?.array instanceof Float32Array && C.itemSize === 3) { const a = new Uint16Array(n * 3); for (let i = 0; i < a.length; i++) a[i] = Math.round(Math.min(1, Math.max(0, C.array[i])) * 65535); g.setAttribute('color', new THREE.BufferAttribute(a, 3, true)); }
  return g;
}
// Corners alike in everything kept once, and drawn through an index: a smooth thing cut into loose triangles (a sculpted hand:
// render/hands.js) has each some six times over. Nothing looks different for it
export function weld(g) {
  if (g.index) return g;
  const A = Object.values(g.attributes), n = g.attributes.position.count, w = A.map((a) => new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength)), b = w.map((a) => a.length / n), like = (p, q) => { for (let k = 0; k < w.length; k++) { const W = w[k], B = b[k]; for (let i = 0; i < B; i++) if (W[p * B + i] !== W[q * B + i]) return false; } return true; };
  let size = 1; while (size < n * 2) size *= 2; const slot = new Int32Array(size).fill(-1), idx = new Uint32Array(n), first = [];
  for (let v = 0; v < n; v++) {
    let h = 0; for (let k = 0; k < w.length; k++) for (let i = v * b[k], e = i + b[k]; i < e; i++) h = Math.imul(h ^ w[k][i], 16777619);
    for (h = (h ^ (h >>> 15)) & (size - 1); ; h = (h + 1) & (size - 1)) { const s = slot[h]; if (s < 0) { slot[h] = first.length; idx[v] = first.length; first.push(v); break; } if (like(first[s], v)) { idx[v] = s; break; } }
  }
  for (const a of A) { const s = a.itemSize, o = new a.array.constructor(first.length * s); for (let i = 0; i < first.length; i++) for (let k = 0; k < s; k++) o[i * s + k] = a.array[first[i] * s + k]; a.array = o; a.count = first.length; }
  g.setIndex(new THREE.BufferAttribute(first.length > 65535 ? idx : Uint16Array.from(idx), 1)); return g;
}
