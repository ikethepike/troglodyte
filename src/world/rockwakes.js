// What a rock in the river does to the water over it: heaped up on its upstream side, a hollow behind it, and broken water
// drawn off it downstream, along the current as it bends. A rock only awash shows no other way, and it is what splits a
// boat (game/boat.js): so they come from the very circles she strikes (chunks.js rockColliders), at the river's own stage and
// speed where each one stands. In still water there is no wake to draw off one: the water shoals over it and laps, if its
// top is about at the surface (a poled boat splits on it there too). One well down shows nothing.
// Nothing is laid on the river: this is only a map of where it is troubled and how (r: how broken, gb: how it tilts, a: how
// near a rock in still water), and the water's own shader (materials.js makeWaterMaterial) breaks its own foam there, on its own current.
import * as THREE from 'three';
import { waterAt } from './worldgen.js';
import { G } from '../render/materials.js';
import { clamp, smoothstep } from '../util/noise.js';

const N = 512, CELL = 0.2, SIZE = N * CELL, NEAR = SIZE / 2 - 5; // the map: texels a side, metres to one
const MAX = 90, SLACK = 0.35, SUNK = 0.5, LAP = 0.9; // how many rocks, the least current that draws a wake (m/s), how far under one still does (m), how far lapping goes (m)

export class RockWakes {
  constructor(game) {
    this.game = game; this.t = 0; this.n = 0; this.rocks = []; this.sig = ''; this.lines = new Map();
    this.px = new Uint8Array(N * N * 4); this.h = new Float32Array(N * N); this.w = new Float32Array(N * N); this.a = new Float32Array(N * N);
    const T = this.tex = new THREE.DataTexture(this.px, N, N, THREE.RGBAFormat); T.magFilter = T.minFilter = THREE.LinearFilter; G.tWake.value = T; G.uWake.value.set(0, 0, 1 / SIZE, 0); this.G = G; // (tools/falltest.mjs)
  }
  // the rocks standing in the water about a place: each one's circles taken together
  about(x, z, far = NEAR) {
    const by = new Map(), now = this.game.time;
    this.game.colliders.query(x, z, far, (c) => {
      if (!c.rock || c.y1 === undefined || (c.dryT > now && c.dryT < now + 40) || Math.hypot(c.x - x, c.z - z) > far) return;
      const w = waterAt(c.x, c.z);
      if (!w || w.level < c.y0 + 0.2) { c.dryT = now + 15 + Math.random() * 15; return; } // (on the bank: not asked again for a while)
      const v = w.vel ?? 0, h = c.y1 - w.level; if (h < -SUNK || w.ice >= 1.5 || (v < SLACK && (h < -0.3 || h > 0.5))) return;
      const k = (c.rx ?? c.x) + ',' + (c.rz ?? c.z), q = by.get(k); if (!q) { by.set(k, { k, x: c.x, z: c.z, r: c.r, h, v, y: w.level, fx: w.fx || 0, fz: w.fz || 1 }); return; }
      const d = Math.hypot(c.x - q.x, c.z - q.z), R = Math.max(q.r, c.r, (d + q.r + c.r) / 2), f = d > 1e-3 ? clamp((R - q.r) / d, 0, 1) : 0; q.x += (c.x - q.x) * f; q.z += (c.z - q.z) * f; q.r = R; q.h = Math.max(q.h, h); q.v = Math.max(q.v, v);
    });
    return [...by.values()];
  }
  update(dt) {
    if ((this.t -= dt) > 0) return; this.t = 0.6;
    const P = this.game.player.pos; let L = this.about(P.x, P.z); const far = (q) => Math.hypot(q.x - P.x, q.z - P.z); if (L.length > MAX) L = L.sort((a, b) => far(a) - far(b)).slice(0, MAX);
    this.rocks = L; this.n = L.length; G.uWake.value.w = this.n ? 1 : 0; if (!this.n) return;
    const ox = Math.round(P.x / 6) * 6 - SIZE / 2, oz = Math.round(P.z / 6) * 6 - SIZE / 2, sig = ox + ' ' + oz + ' ' + L.map((q) => `${q.k}:${q.h.toFixed(1)}:${q.v.toFixed(1)}`).sort().join();
    if (sig !== this.sig) { this.sig = sig; this.draw(L, ox, oz); }
  }
  // the way the current goes on from a rock: a point every 0.7 m
  line(q, len) {
    const key = q.k + ':' + Math.round(len), was = this.lines.get(key); if (was) return was;
    const l = Math.hypot(q.fx, q.fz) || 1; let x = q.x, z = q.z, dx = q.fx / l, dz = q.fz / l; const out = [[x, z, dx, dz]];
    for (let s = 0; s < len; s += 0.7) { x += dx * 0.7; z += dz * 0.7; const w = waterAt(x, z), m = w ? Math.hypot(w.fx || 0, w.fz || 0) : 0; if (m > 1e-3) { const a = dx * 0.6 + w.fx / m * 0.4, b = dz * 0.6 + w.fz / m * 0.4, n = Math.hypot(a, b) || 1; dx = a / n; dz = b / n; } out.push([x, z, dx, dz]); }
    if (this.lines.size > 600) this.lines.clear(); this.lines.set(key, out); return out;
  }
  draw(L, ox, oz) {
    const { h: H, w: W, a: A, px } = this; H.fill(0); W.fill(0); A.fill(0); new Uint32Array(px.buffer).fill(0x00808000); const boxes = []; // (nothing: level)
    for (const q of L) {
      const r = q.r, k = smoothstep(0.25, 0.7, q.v) * (1 - smoothstep(0.08, SUNK, -q.h)), lap = (1 - smoothstep(0.5, 0.95, q.v)) * (1 - smoothstep(0.14, 0.3, -q.h)) * (1 - smoothstep(0.3, 0.5, q.h)); // (the one well in before the other is out: no speed at which neither shows)
      const len = r * 2 + 1 + Math.min(q.v, 3) * 2.2, line = k > 0.02 ? this.line(q, len) : [[q.x, q.z, 0, 1]], pad = r * 2 + 1.6, bump = 0.1 * Math.min(q.v, 2) * k, awash = 1 - smoothstep(0.02, 0.2, q.h);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of line) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      const i0 = Math.max(1, Math.floor((x0 - pad - ox) / CELL)), i1 = Math.min(N - 2, Math.ceil((x1 + pad - ox) / CELL)), j0 = Math.max(1, Math.floor((z0 - pad - oz) / CELL)), j1 = Math.min(N - 2, Math.ceil((z1 + pad - oz) / CELL));
      if (i1 < i0 || j1 < j0) continue; boxes.push([i0, i1, j0, j1]);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = ox + (i + 0.5) * CELL, z = oz + (j + 0.5) * CELL, c = j * N + i, d = Math.hypot(x - q.x, z - q.z);
        if (lap > 0) A[c] = Math.max(A[c], lap * clamp(1 - (d - r * 0.8) / LAP, 0, 1));
        if (k <= 0.02) continue;
        let b = 0, bd = 1e9; for (let m = 0; m < line.length; m++) { const e = (x - line[m][0]) ** 2 + (z - line[m][1]) ** 2; if (e < bd) { bd = e; b = m; } }
        const p = line[b], ex = x - p[0], ez = z - p[1], s = b * 0.7 + ex * p[2] + ez * p[3], t = Math.abs(ex * p[3] - ez * p[2]), run = clamp(s / len, 0, 1), fade = (1 - run) * (1 - run), wide = r * 0.85 + Math.max(s, 0) * 0.16;
        const tail = smoothstep(-0.2, 0.5, s) * fade * (1 - smoothstep(wide * 0.55, wide + 0.35, t)); // the broken water behind it
        const arm = smoothstep(-r * 0.6, 0.3, s) * (1 - run) * Math.exp(-(((t - wide) / 0.3) ** 2)); // the line on either side, where the fast water shears past the slack
        const nose = Math.exp(-(((d - r - 0.1) / 0.32) ** 2)) * smoothstep(0.3 * r, -0.7 * r, s); // piled against its upstream side
        const top = awash * (1 - smoothstep(r * 0.4, r + 0.15, d)) * 0.5; // running thin over the top
        W[c] = Math.max(W[c], k * Math.min(1, Math.max(tail, arm * 0.7, nose * 0.62, top)));
        H[c] += bump * (Math.exp(-(((s + r * 0.9) ** 2 + t * t * 0.7) / (r * r * 0.7 + 0.15))) * 1.3 - tail * 0.7 + arm * 0.6);
      }
    }
    for (const [i0, i1, j0, j1] of boxes) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * N + i, o = c * 4, lp = A[c] > 0 ? 1 : 0, F = lp ? A : H, g = lp ? 0.45 : 2.2, e = Math.min(i, j, N - 1 - i, N - 1 - j) / 20, f = e < 1 ? e : 1;
      px[o] = W[c] * f * 255; px[o + 1] = clamp(0.5 + (F[c + 1] - F[c - 1]) / (2 * CELL) * g * 0.5 * f, 0, 1) * 255; px[o + 2] = clamp(0.5 + (F[c + N] - F[c - N]) / (2 * CELL) * g * 0.5 * f, 0, 1) * 255; px[o + 3] = A[c] * f * 255;
    }
    G.uWake.value.set(ox, oz, 1 / SIZE, 1); this.tex.needsUpdate = true;
  }
}
