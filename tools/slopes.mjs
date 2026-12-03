// slope distribution of a generated world (on the 8 m grid)
import { generateWorld, GRID, CELL } from '../src/world/terrainGen.js';
const seed = +(process.argv[2] || 4242);
const t0 = Date.now();
const w = generateWorld(seed);
const H = w.H, N = GRID, sl = [];
for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
  const k = j * N + i;
  const gx = (H[k + 1] - H[k - 1]) / (2 * CELL), gz = (H[k + N] - H[k - N]) / (2 * CELL);
  sl.push(Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI);
}
sl.sort((a, b) => a - b);
const q = (p) => sl[Math.floor(sl.length * p)].toFixed(1);
let lo = 1e9, hi = -1e9; for (const h of H) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
const frac = (d) => (sl.filter((s) => s > d).length / sl.length * 100).toFixed(1) + '%';
console.log(`seed ${seed} gen ${Date.now() - t0}ms relief ${(hi - lo).toFixed(0)}m  slope° p50 ${q(0.5)} p75 ${q(0.75)} p90 ${q(0.9)} p99 ${q(0.99)} max ${q(0.9999)}  >30°:${frac(30)} >40°:${frac(40)}  rivers ${w.rivers.length} sites ${w.sites.map((s) => s.kind).join(',')}`);
