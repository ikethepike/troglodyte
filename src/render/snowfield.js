import * as THREE from 'three';
import { G } from './materials.js';
import { W, HALF, GRID } from '../world/worldgen.js';
import { clamp, smoothstep } from '../util/noise.js';

// Where the snow lies. Not a number for the whole range but a map of it, 32 m to a cell, each cell with its own
// weather: snow falls where it is cold enough at that height and rain below it; the hemlocks hold a third of it up
// in their tops; the wind scours it off the crests and lays it down in the lee; it goes by the warmth of the air,
// by the sun that place gets (its own aspect, the ridge in front of it) and by rain falling on it. So after a week
// the south slopes are brown, the north coves lie deep, and there is a line across the mountain.
// Depth is in units of 40 cm: at 1 the ground is wholly covered.
export const SNOW_M = 0.4;
const N = GRID / 4, CELL = 2 * HALF / N, TOP = 1.6, STEP = 4;

export class SnowField {
  constructor() {
    this.d = new Float32Array(N * N); this.data = new Uint8Array(N * N);
    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RedFormat); this.tex.unpackAlignment = 1;
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping; this.tex.needsUpdate = true;
    G.tSnow.value = this.tex;
    this.mean = 0; this.melt = 0; this.share = 0; this.acc = 0; this.ver = 0; this.ready = false; this.want = 0;
  }
  // the ground under it: each cell's height, and the woods over it
  init(env) {
    const m = GRID / N, y = this.y = new Float32Array(N * N), can = this.can = new Float32Array(N * N), ever = this.ever = new Float32Array(N * N), S = env.sunField.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let h = 0, c = 0, e = 0;
      for (let v = 0; v < m; v++) for (let u = 0; u < m; u++) { const k = (j * m + v) * GRID + i * m + u; h += W.H[k]; c += S[k * 4 + 1]; e += S[k * 4 + 2]; }
      const o = j * N + i, q = m * m; y[o] = h / q; can[o] = c / q / 255; ever[o] = Math.min(1, e / q / 255) * can[o];
    }
    this.env = env; this.ready = true; this.sun = new Float32Array(N * N); this.suns();
    this.seed(this.want);
  }
  suns() { const I = this.env.sunField.ins, m = GRID / N; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0; for (let v = 0; v < m; v += 2) for (let u = 0; u < m; u += 2) s += I[(j * m + v) * GRID + i * m + u]; this.sun[j * N + i] = s / (m * m / 4); } }
  // so much of the range under snow (0..1), lying as a winter leaves it: high and shaded ground first
  seed(cover) {
    this.want = cover; if (!this.ready) return;
    const d = this.d, n = N * N;
    if (cover <= 0) d.fill(0);
    else {
      const p = this.pat ||= new Float32Array(n), span = Math.max(60, W.hi - W.lo);
      for (let k = 0; k < n; k++) p[k] = (this.y[k] - W.lo) / span * 1.1 - (this.sun[k] - 0.5) * 0.9 - this.ever[k] * 0.12;
      let lo = -2.5, hi = 4;
      for (let t = 0; t < 14; t++) { const o = (lo + hi) / 2; let s = 0; for (let k = 0; k < n; k += 3) s += clamp(p[k] + o, 0, 1); if (s / Math.ceil(n / 3) < cover) lo = o; else hi = o; }
      for (let k = 0; k < n; k++) d[k] = clamp(p[k] + hi, 0, TOP * 0.8);
    }
    this.tally(); this.send();
  }
  tally() { let s = 0; for (let k = 0; k < this.d.length; k++) s += Math.min(1, this.d[k]); this.mean = s / this.d.length; }
  send() {
    const a = this.data, d = this.d; let max = 0, ch = false;
    for (let k = 0; k < a.length; k++) { const v = Math.round(clamp(d[k] / TOP, 0, 1) * 255); if (v !== a[k]) { a[k] = v; ch = true; } if (v > max) max = v; }
    if (ch) { this.tex.needsUpdate = true; this.ver++; }
    G.uSnow.value = Math.min(1, max / 255 * TOP); G.uSnowOut.value.set(this.mean, this.ready ? (W.lo + W.hi) / 2 : 0);
  }
  update(dt) {
    if (!this.ready || (this.acc += dt) < STEP) return;
    const s = this.acc; this.acc = 0; this.step(s);
  }
  step(dt) {
    const E = this.env, w = E.weather, d = this.d, n = N * N, fall = E.region ? E.region.rain : w.rain, RF = E.rainField, any = fall > 0.05;
    // the air by height (a cold night's hollow can be colder than the slope over it)
    const B = 48, span = Math.max(1, W.hi - W.lo), T = this.T ||= new Float32Array(B + 1);
    let warm = -99; for (let b = 0; b <= B; b++) { T[b] = E.tempAt(W.lo + span * b / B); warm = Math.max(warm, T[b]); }
    if (!this.mean && !(any && Math.min(...T) < 0.8)) { this.melt = 0; this.share = 0; return; }
    if (this.day !== E.day) { this.day = E.day; this.suns(); }
    const glaze = E.syn?.phase === 'warmfront' && E.season === 'winter' && (E.syn.strength ?? 0) > 0.75, sky = E.dayFactor * (1 - w.cloud * 0.75);
    let gone = 0, share = 0;
    for (let k = 0; k < n; k++) {
      const wet = !any ? 0 : RF ? fall * RF.read(RF.m, -HALF + (k % N + 0.5) * CELL, -HALF + (((k / N) | 0) + 0.5) * CELL) : fall; // (as much as falls there)
      const t = T[clamp(Math.round((this.y[k] - W.lo) / span * B), 0, B)], snows = wet > 0.03 && t < 0.8 && !(glaze && t > -3.5) && !E.icing;
      if (snows) { share++; d[k] = Math.min(TOP, d[k] + wet * dt / 160 * (1 - this.ever[k] * 0.35)); }
      if (d[k] > 0) {
        const m = (Math.max(0, t - 0.5) * (0.6 + (this.sun[k] - 0.5) * 0.8) + sky * this.sun[k] * (1 - this.can[k] * (0.35 + 0.5 * this.ever[k] / (this.can[k] + 0.01))) * Math.max(0, t + 3) * 0.45 + (snows ? 0 : wet * Math.max(0, t) * 0.6)) * dt / 2100;
        const g = Math.min(d[k], m); d[k] -= g; gone += g;
      }
    }
    if (w.wind > 0.35) this.drift(dt, w.wind);
    this.melt = gone / n / dt; this.share = share / n;
    this.tally(); if (this.mean < 1e-4) { d.fill(0); this.mean = 0; }
    if (this.env.game?.sleeping) this.ver++; else this.send(); // (nobody sees it while you sleep)
  }
  // the wind: off the open crests that face it, down in the lee
  drift(dt, wind) {
    const a = this.env.windAngle, wx = -Math.sin(a), wz = Math.cos(a), i1 = Math.round(wx), j1 = Math.round(wz), d = this.d, y = this.y, r = (wind - 0.35) * dt / 330;
    if (!i1 && !j1) return;
    const add = this.add ||= new Float32Array(N * N); add.fill(0);
    for (let j = 2; j < N - 2; j++) for (let i = 2; i < N - 2; i++) {
      const k = j * N + i; if (d[k] < 0.05) continue;
      const up = y[k] - (y[k - i1 - j1 * N] + y[k - 2 * i1 - 2 * j1 * N]) / 2, dn = y[k] - y[k + i1 + j1 * N];  // (higher than what is upwind: bare to it; and falling away beyond)
      const f = d[k] * Math.min(0.3, r * smoothstep(0, 12, up) * (0.4 + smoothstep(0, 8, dn)) * (1 - this.can[k] * 0.6));
      d[k] -= f; add[k + i1 + j1 * N] += f * 0.6; add[k + 2 * i1 + 2 * j1 * N] += f * 0.35;
    }
    for (let k = 0; k < d.length; k++) if (add[k]) d[k] = Math.min(TOP, d[k] + add[k]);
  }
  // how deep at a place (1 = 40 cm), smooth between the cells as it is drawn
  at(x, z) {
    if (!this.mean) return 0;
    const gx = clamp((x + HALF) / CELL - 0.5, 0, N - 1.001), gz = clamp((z + HALF) / CELL - 0.5, 0, N - 1.001), i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, d = this.d, k = j * N + i;
    return (d[k] * (1 - fx) + d[k + 1] * fx) * (1 - fz) + (d[k + N] * (1 - fx) + d[k + N + 1] * fx) * fz;
  }
  toJSON() { if (!this.mean) return ''; let s = ''; for (let k = 0; k < this.d.length; k++) s += String.fromCharCode(35 + Math.round(Math.min(TOP, this.d[k]) / TOP * 56)); return s.replace(/(.)\1{3,}/g, (m, c) => { let o = ''; for (let n = m.length; n > 0; n -= 90) o += '!' + String.fromCharCode(35 + Math.min(n, 90) - 1) + c; return o; }); }
  fromJSON(s) {
    let k = 0; const d = this.d; d.fill(0);
    for (let i = 0; i < s.length && k < d.length; i++) { let n = 1, c = s.charCodeAt(i); if (c === 33) { n = s.charCodeAt(i + 1) - 34; c = s.charCodeAt(i + 2); i += 2; } while (n-- > 0 && k < d.length) d[k++] = (c - 35) / 56 * TOP; }
    this.tally(); this.send();
  }
}
