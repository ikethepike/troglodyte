import * as THREE from 'three';
import { G } from './materials.js';
import { W, GRID, HALF, forestDensity } from '../world/worldgen.js';
import { sweepRows } from './sunsweep.js';

// The sun on the land. Three things stand between a place and the light:
//   - the range itself: at dawn the hollows lie in the shadow of the ridge to the east while the west walls
//     are lit, and a north-facing cove may not see the low winter sun all day. SunField marches the height
//     grid toward the light from every cell and keeps what gets through, in a map of the whole world;
//   - the clouds: one drifting field (materials.js CLOUD_GLSL), drawn in the sky and cast on the ground;
//   - the trees, rocks and buildings near you: a real shadow map round the eye (Environment.shadows()).
// The shaders read the map (materials.js sunPatch); the game reads it too (sunAt): what the sun reaches
// is warmer, dries, thaws and melts first.

const N = GRID, CELL = 8;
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
    this.dir = new THREE.Vector3(0, 1, 0); this.last = new THREE.Vector3(0, 1, 0); this.sent = new THREE.Vector3(0, 1, 0); this.ready = false;
  }
  // the canopy over every cell (it doesn't change: g), once the world is known
  init() {
    const d = this.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d[(j * N + i) * 4 + 1] = Math.round(255 * Math.min(1, forestDensity(-HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL) * 1.1));
    // the sun a place gets in a day (a): a guess from which way it faces, till the days have been watched
    const H = W.H, ins = this.ins = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1), sz = (H[j1 * N + i] - H[j0 * N + i]) / ((j1 - j0) * CELL);
      ins[k] = Math.min(1, Math.max(0, 0.55 - sz * 0.45)); d[k * 4 + 3] = Math.round(ins[k] * 255); // (the sun stands to the south, +z: ground falling that way faces it)
    }
    // the first map now, here (the world is being made); after that a worker keeps it (render/sunWorker.js)
    this.ready = true; this.sweep(this.dir, 0);
    try {
      this.worker = new Worker(new URL('./sunWorker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this.take(e.data);
      this.worker.postMessage({ type: 'init', H: H.slice(), N, CELL, hi: W.hi, ins: ins.slice() });
    } catch (e) { this.worker = null; }
  }
  // a whole pass on this thread: the light L, and each cell's daily sun moved ek of the way toward it
  sweep(L, ek) {
    const R = new Uint8Array(N * N), A = ek > 0 ? new Uint8Array(N * N) : null;
    sweepRows(W.H, N, CELL, W.hi, L, 0, N, R, this.ins, A, ek);
    this.take({ R, A, I: null, L });
  }
  // a pass done (here or in the worker): into the map's red (and alpha) channels; the map goes up once
  take({ R, A, I, L }) {
    const d = this.data;
    if (A) for (let k = 0, o = 0; k < R.length; k++, o += 4) { d[o] = R[k]; d[o + 3] = A[k]; }
    else for (let k = 0, o = 0; k < R.length; k++, o += 4) d[o] = R[k];
    if (I) this.ins = I;
    this.last.set(L.x, L.y, L.z);
    this.tex.needsUpdate = true;
  }
  // each frame: the light as it stands now, to the worker (which runs a pass whenever the light has moved
  // about a second's worth of the day: the whole map); at once when the light has jumped (a new day slept
  // through, the moon taking over at dusk, a tool setting the clock)
  // dayDt: how much of a day has gone by since the last call, while the sun (not the moon) is the light:
  // each pass over the map then moves every cell's daily sun toward what it has just now
  update(lightDir, budgetMs = 1.2, dayDt = 0) {
    if (!this.ready) return;
    this.dayAcc = (this.dayAcc || 0) + dayDt;
    const jump = this.sent.angleTo(lightDir) > 0.05;
    if (!this.worker) { // (no worker: the march here, a whole pass when the light has moved)
      if (jump || this.last.angleTo(lightDir) > 0.004) { this.dir.copy(lightDir); this.sweep(this.dir, Math.min(1, this.dayAcc / 0.3)); this.dayAcc = 0; this.sent.copy(lightDir); }
      return;
    }
    if (!jump && this.sent.angleTo(lightDir) < 0.0008 && this.dayAcc < 0.002) return;
    this.sent.copy(lightDir);
    this.worker.postMessage({ type: 'light', x: lightDir.x, y: lightDir.y, z: lightDir.z, day: this.dayAcc, now: jump });
    this.dayAcc = 0;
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
