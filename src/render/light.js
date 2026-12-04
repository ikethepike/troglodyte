import * as THREE from 'three';
import { G } from './materials.js';
import { W, HALF, forestDensity } from '../world/worldgen.js';

// The sun on the land. Three things stand between a place and the light:
//   - the range itself: at dawn the hollows lie in the shadow of the ridge to the east while the west walls
//     are lit, and a north-facing cove may not see the low winter sun all day. SunField marches the height
//     grid toward the light from every cell and keeps what gets through, in a map of the whole world;
//   - the clouds: one drifting field (materials.js CLOUD_GLSL), drawn in the sky and cast on the ground;
//   - the trees, rocks and buildings near you: a real shadow map round the eye (Environment.shadows()).
// The shaders read the map (materials.js sunPatch); the game reads it too (sunAt): what the sun reaches
// is warmer, dries, thaws and melts first.

const N = 512, CELL = 8;
const _h = (x, y) => { x = ((x % 289) + 289) % 289; y = ((y % 289) + 289) % 289; let a = (x * 123.34) % 1, b = (y * 456.21) % 1; const d = a * (a + 45.32) + b * (b + 45.32); a += d; b += d; return (a * b) % 1; };
const _n = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let fx = x - i, fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = _h(i, j), b = _h(i + 1, j), c = _h(i, j + 1), d = _h(i + 1, j + 1); return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy; };
// the cloud field as the shaders have it (materials.js hCloud, hCover)
export function cloudField(x, z) { x *= 0.0006; z *= 0.0006; return _n(x, z) * 0.5 + _n(x * 2.3 + 11, z * 2.3 + 11) * 0.28 + _n(x * 5.1 + 3, z * 5.1 + 3) * 0.14 + _n(x * 11.3 + 7, z * 11.3 + 7) * 0.08; }
export function cloudCover(n, c) { const a = 0.66 - c * 0.5, b = 0.9 - c * 0.42, t = Math.min(1, Math.max(0, (n - a) / (b - a))); return t * t * (3 - 2 * t); }

export class SunField {
  constructor() {
    this.data = new Uint8Array(N * N * 4).fill(255);
    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.needsUpdate = true;
    G.tSunMap.value = this.tex;
    G.uWorldK.value = 1 / (2 * HALF);
    this.row = 0; this.dir = new THREE.Vector3(0, 1, 0); this.last = new THREE.Vector3(0, 1, 0); this.ready = false;
  }
  // the canopy over every cell (it doesn't change: g), once the world is known
  init() {
    const d = this.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d[(j * N + i) * 4 + 1] = Math.round(255 * Math.min(1, forestDensity(-HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL) * 1.1));
    // the sun a place gets in a day (a): a guess from which way it faces, till the days have been watched
    const H = W.H, ins = this.ins = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1), sz = (H[j1 * N + i] - H[j0 * N + i]) / ((j1 - j0) * CELL);
      ins[k] = Math.min(1, Math.max(0, 0.55 + sz * 0.45)); d[k * 4 + 3] = Math.round(ins[k] * 255); // (the sun stands to the south, +z: ground falling that way faces it)
    }
    this.ready = true; this.row = 0; this.sweep(N);
  }
  // rows [row, row + n): for each cell, a ray toward the light over the height grid. What is kept is how
  // far the ray clears the highest ground under it, as an angle: a cell just past the edge of a ridge's
  // shadow is in its penumbra, so the shadow's edge is soft and doesn't crawl in steps as the sun moves
  sweep(n) {
    const H = W.H, d = this.data, L = this.dir, hi = W.hi, ins = this.ins, ek = this.ek || 0;
    const hl = Math.hypot(L.x, L.z);
    if (L.y <= 0.004) { for (let k = this.row * N; k < Math.min(N, this.row + n) * N; k++) d[k * 4] = 0; this.row = (this.row + n) % N; this.tex.needsUpdate = true; return; }
    const ux = hl > 1e-4 ? L.x / hl : 0, uz = hl > 1e-4 ? L.z / hl : 0, rise = hl > 1e-4 ? L.y / hl * CELL : 1e6; // (per cell of travel)
    const end = Math.min(N, this.row + n);
    for (let j = this.row; j < end; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, h0 = H[k] + 1.2;
      let m = 1, t = 1.3;
      if (hl > 0.02) for (let s = 0; s < 64; s++) {
        const x = i + ux * t, z = j + uz * t, y = h0 + rise * t;
        if (y > hi || x < 0 || z < 0 || x > N - 1 || z > N - 1) break;
        const xi = x | 0, zi = z | 0, fx = x - xi, fz = z - zi, o = zi * N + xi, x1 = xi < N - 1 ? 1 : 0, z1 = zi < N - 1 ? N : 0;
        const g = (H[o] * (1 - fx) + H[o + x1] * fx) * (1 - fz) + (H[o + z1] * (1 - fx) + H[o + z1 + x1] * fx) * fz;
        const c = (y - g) / (t * CELL); // clearance over the ground, as a slope
        if (c < m) { m = c; if (m < -0.03) break; }
        t += 1 + t * 0.09;
      }
      d[k * 4] = m >= 0.045 ? 255 : m <= -0.03 ? 0 : Math.round((m + 0.03) / 0.075 * 255);
      if (ek > 0) { const v = ins[k] += (d[k * 4] / 255 - ins[k]) * ek; d[k * 4 + 3] = Math.round(v * 255); }
    }
    this.row = end % N;
    this.tex.needsUpdate = true;
  }
  // each frame: a few rows toward the light as it stands now (the whole map every second or so); at once
  // when the light has jumped (a new day slept through, a tool setting the clock)
  // dayDt: how much of a day has gone by since the last call, while the sun (not the moon) is the light:
  // each pass over the map then moves every cell's daily sun toward what it has just now
  update(lightDir, budgetMs = 1.2, dayDt = 0) {
    if (!this.ready) return;
    this.dayAcc = (this.dayAcc || 0) + dayDt;

    this.dir.copy(lightDir);
    if (this.last.angleTo(lightDir) > 0.05) { this.row = 0; this.sweep(N); this.last.copy(lightDir); return; }
    const t0 = performance.now();
    do { const r0 = this.row; this.sweep(8); if (this.row < r0 || this.row === 0) { this.last.copy(lightDir); this.ek = Math.min(1, this.dayAcc / 0.3); this.dayAcc = 0; } } while (performance.now() - t0 < budgetMs);
  }
  // direct light reaching the ground at a place, 0..1: past the ridges and the clouds
  // the share of a clear day's sun a place gets, 0..1 (its aspect and the ridges round it; no clouds, no trees)
  daily(x, z) {
    if (!this.ready) return 0.5;
    const i = Math.min(N - 1, Math.max(0, Math.floor((x + HALF) / CELL))), j = Math.min(N - 1, Math.max(0, Math.floor((z + HALF) / CELL)));
    return this.ins[j * N + i];
  }
  at(x, z, y = 0) {
    if (!this.ready) return 1;
    const gx = Math.min(N - 1.001, Math.max(0, (x + HALF) / CELL - 0.5)), gz = Math.min(N - 1.001, Math.max(0, (z + HALF) / CELL - 0.5));
    const xi = gx | 0, zi = gz | 0, fx = gx - xi, fz = gz - zi, d = this.data, o = (zi * N + xi) * 4;
    const v = ((d[o] * (1 - fx) + d[o + 4] * fx) * (1 - fz) + (d[o + N * 4] * (1 - fx) + d[o + N * 4 + 4] * fx) * fz) / 255;
    const L = G.uSunDirW.value, K = G.uCloudK.value, k = (G.uCloudAlt.value - y) / Math.max(L.y, 0.12);
    return v * (1 - cloudCover(cloudField(x + L.x * k + K.x, z + L.z * k + K.y), K.z) * K.w);
  }
}
