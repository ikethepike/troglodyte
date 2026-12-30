// A map of the bare land, no browser: shaded relief of the height grid, or of the full ground (sample()) over a window.
//   node tools/relief.mjs 9009 out.png            the whole world, off the grid
//   node tools/relief.mjs 9009 out.png X Z SIZE     the ground itself, SIZE metres square about X, Z
//   GEN=path/to/terrainGen.js                         another version of the generator, to compare
import zlib from 'zlib';
import fs from 'fs';
import path from 'path';
const [seed, out, X, Z, SIZE] = process.argv.slice(2);
const gen = await import(path.resolve(process.env.GEN || 'src/world/terrainGen.js'));
const t0 = Date.now(), w = gen.generateWorld(+seed), ms = Date.now() - t0;
const N = X === undefined ? gen.GRID * 2 : 900, h = new Float32Array(N * N);
let cell;
if (X === undefined) { cell = 4; const G = gen.GRID; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const gx = Math.min(G - 1.001, Math.max(0, (i - 0.5) / 2)), gy = Math.min(G - 1.001, Math.max(0, (j - 0.5) / 2)), a = gx | 0, b = gy | 0, u = gx - a, v = gy - b, k = b * G + a; h[j * N + i] = (w.H[k] * (1 - u) + w.H[k + 1] * u) * (1 - v) + (w.H[k + G] * (1 - u) + w.H[k + G + 1] * u) * v; } }
else { const WG = await import(path.resolve(process.env.WG || 'src/world/worldgen.js')); WG.initWorld(w); cell = SIZE / N; const f = process.env.DRAWN ? WG.groundAt : WG.height; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = f(+X + (i - N / 2) * cell, +Z + (j - N / 2) * cell); }
const px = Buffer.alloc(N * (N * 3 + 1));
let lo = 1e9, hi = -1e9; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i, sx = (h[j * N + Math.min(N - 1, i + 1)] - h[j * N + Math.max(0, i - 1)]) / (2 * cell), sz = (h[Math.min(N - 1, j + 1) * N + i] - h[Math.max(0, j - 1) * N + i]) / (2 * cell);
  const l = Math.hypot(sx, 1, sz), sh = Math.max(0, (sx * 0.55 + 0.62 + sz * 0.55) / l), t = (h[k] - lo) / (hi - lo), o = j * (N * 3 + 1) + 1 + i * 3, b = 40 + sh * 215;
  px[o] = Math.min(255, b * (0.72 + t * 0.35)); px[o + 1] = Math.min(255, b * (0.82 + t * 0.15)); px[o + 2] = Math.min(255, b * (0.7 + t * 0.2));
}
if (X === undefined) for (const r of w.rivers) for (const p of r) { const i = Math.round(p.x / 4 + N / 2), j = Math.round(p.z / 4 + N / 2), q = Math.min(4, Math.round(p.w / 5)); for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) { const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= N || v >= N) continue; const o = v * (N * 3 + 1) + 1 + u * 3; px[o] = 50; px[o + 1] = 90; px[o + 2] = 160; } }
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); const L = Buffer.alloc(4), C = Buffer.alloc(4); L.writeUInt32BE(d.length); C.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([L, b, C]); };
const hd = Buffer.alloc(13); hd.writeUInt32BE(N, 0); hd.writeUInt32BE(N, 4); hd[8] = 8; hd[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]));
console.log(`seed ${seed} generated in ${ms} ms, ${lo.toFixed(0)}..${hi.toFixed(0)} m, rivers ${w.rivers.length}`);
