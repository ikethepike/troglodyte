// tools/propfit.mjs — do the things lying on the ground lie on it? For every drawn instance of the lying and
// rock types near a handful of spots (sloped woods, creek beds, cliff feet), the mesh as the shader places it is
// rasterised in vertical columns (0.1 m): where a column has mesh, the gap from the ground up to the mesh's
// underside is "hover" (air under it you could see through), and how much of the thing is under the ground is
// "buried" (the gap is counted over and above the same thing's own shape set down on level ground: a twig
// that rises off its branch is not hovering). Reports per type: how many hover more than 4 cm / 10 cm anywhere, the worst, and the share of its
// footprint that hovers; and how many are all but swallowed by the ground.
//   PORT=5321 SEED=9009 SPOTS=6 node tools/propfit.mjs
import { launch } from './_launch.mjs';
const SEED = process.env.SEED || 9009, SPOTS = +(process.env.SPOTS || 6), PORT = process.env.PORT || 5199, R = +(process.env.R || 45);
const TYPES = (process.env.TYPES || 'sticks,stone,log,branchfall,tornlog,bvlog,windthrow,crawstone,moss,pebbles,rock,mrock,outcrop,oldstump,stump,bvstump,wrack,logjam,hickory,acorn').split(',');
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${PORT}/?seed=${SEED}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; });
const spots = await page.evaluate((N) => {
  const W = WG.W(), out = []; let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // sloped woods, creek beds, the feet of faces: a third each
  for (let n = 0; n < 20000 && out.length < N; n++) {
    const k = out.length % 3;
    if (k === 1) { const r = W.rivers[Math.floor(rnd() * W.rivers.length)], p = r[Math.floor(rnd() * r.length)]; out.push({ x: p.x, z: p.z, k: 'creek' }); continue; }
    const x = (rnd() - 0.5) * 3000, z = (rnd() - 0.5) * 3000, e = 2, g = WG.groundAt;
    const sl = Math.hypot(g(x + e, z) - g(x - e, z), g(x, z + e) - g(x, z - e)) / (2 * e);
    if (WG.waterAt(x, z)) continue;
    if (k === 0 && sl > 0.35 && sl < 0.8) out.push({ x, z, k: 'slope' });
    if (k === 2 && sl > 1.1) out.push({ x, z, k: 'cliff' });
  }
  return out;
}, SPOTS);
const tot = {};
for (const sp of spots) {
  await page.evaluate((p) => { game.player.spawn(p.x, p.z, 0); game.chunks.update(p.x, p.z); }, sp);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(500);
  const r = await page.evaluate(({ TYPES, R }) => {
    const F = game.chunks.flora, P = game.player.pos, gA = WG.groundAt, out = {};
    const CS = 0.1;
    for (const c of game.chunks.chunks.values()) {
      const inst = c.data?.inst; if (!inst) continue;
      for (const t of TYPES) {
        const it = inst[t], geo = F.near[t]; if (!it || !geo) continue;
        const Pp = geo.attributes.position.array, I = geo.index ? geo.index.array : null, nt = I ? I.length / 3 : Pp.length / 9, nv = Pp.length / 3;
        const W = new Float32Array(nv * 3), m = it.m;
        for (let o = 0; o < m.length; o += 16) {
          if (m[o + 15] === 0) continue;
          const tx = m[o + 12], ty = m[o + 13], tz = m[o + 14];
          if (Math.hypot(tx - P.x, tz - P.z) > R) continue;
          let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, yTop = -1e9, yBot = 1e9;
          for (let v = 0; v < nv; v++) {
            const x = Pp[v * 3], y = Pp[v * 3 + 1], z = Pp[v * 3 + 2];
            const wx = m[o] * x + m[o + 4] * y + m[o + 8] * z + tx, wy = m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + ty, wz = m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + tz;
            W[v * 3] = wx; W[v * 3 + 1] = wy; W[v * 3 + 2] = wz;
            x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz); yTop = Math.max(yTop, wy); yBot = Math.min(yBot, wy);
          }
          const nx = Math.max(1, Math.ceil((x1 - x0) / CS)), nz = Math.max(1, Math.ceil((z1 - z0) / CS));
          if (nx * nz > 40000) continue;
          const lo = new Float32Array(nx * nz).fill(1e9), hi = new Float32Array(nx * nz).fill(-1e9), lf = new Float32Array(nx * nz).fill(1e9);
          // the same thing set down on level ground (its own lowest point touching): what air under it is its own shape's
          const FY = new Float32Array(nv); let fmin = 1e9;
          for (let v = 0; v < nv; v++) { FY[v] = m[o + 5] * Pp[v * 3 + 1]; fmin = Math.min(fmin, FY[v]); }
          for (let k = 0; k < nt; k++) {
            const a = I ? I[k * 3] : k * 3, b = I ? I[k * 3 + 1] : k * 3 + 1, cc = I ? I[k * 3 + 2] : k * 3 + 2;
            const ax = W[a * 3], ay = W[a * 3 + 1], az = W[a * 3 + 2], bx = W[b * 3], by = W[b * 3 + 1], bz = W[b * 3 + 2], cx = W[cc * 3], cy = W[cc * 3 + 1], cz = W[cc * 3 + 2];
            const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-9) continue;
            const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / CS)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / CS));
            const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / CS)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / CS));
            for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
              const px = x0 + (i + 0.5) * CS, pz = z0 + (j + 0.5) * CS;
              const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / den, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / den, l3 = 1 - l1 - l2;
              if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
              const y = l1 * ay + l2 * by + l3 * cy, q = j * nx + i, yf = l1 * FY[a] + l2 * FY[b] + l3 * FY[cc] - fmin;
              if (y < lo[q]) lo[q] = y; if (y > hi[q]) hi[q] = y; if (yf < lf[q]) lf[q] = yf;
            }
          }
          let cols = 0, hov = 0, worst = 0, above = 0, stand = 0;
          for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
            const q = j * nx + i; if (lo[q] > 1e8) continue;
            const g = gA(x0 + (i + 0.5) * CS, z0 + (j + 0.5) * CS); cols++;
            const h = lo[q] - g - lf[q]; if (h > 0.04) hov++; worst = Math.max(worst, h);
            if (hi[q] > g + 0.01) above++; stand = Math.max(stand, hi[q] - g);
          }
          if (!cols) continue;
          const o2 = (out[t] ||= { n: 0, h4: 0, h10: 0, worst: 0, frac: 0, gone: 0, tall: 0 });
          o2.n++; if (worst > 0.04) o2.h4++; if (worst > 0.1) o2.h10++; o2.worst = Math.max(o2.worst, worst); o2.frac += hov / cols;
          if (above / cols < 0.25) o2.gone++;
          if (worst > 0.1) (o2.bad ||= []).push([+worst.toFixed(2), +tx.toFixed(1), +tz.toFixed(1)]);
          o2.tall += stand;
        }
      }
    }
    return out;
  }, { TYPES, R });
  for (const [t, v] of Object.entries(r)) { const T = (tot[t] ||= { n: 0, h4: 0, h10: 0, worst: 0, frac: 0, gone: 0, tall: 0 }); for (const k of ['n', 'h4', 'h10', 'frac', 'gone', 'tall']) T[k] += v[k]; (T.bad ||= []).push(...(v.bad || [])); T.worst = Math.max(T.worst, v.worst); }
  console.log(`spot ${sp.k} ${sp.x.toFixed(0)},${sp.z.toFixed(0)}: ${Object.entries(r).map(([t, v]) => `${t} ${v.n}`).join(' ')}`);
}
console.log('\ntype          n   hover>4cm  hover>10cm  worst m  hovering footprint  swallowed  stands m');
for (const [t, v] of Object.entries(tot).sort((a, b) => b[1].h10 / b[1].n - a[1].h10 / a[1].n)) console.log(`${t.padEnd(10)} ${String(v.n).padStart(5)}   ${(100 * v.h4 / v.n).toFixed(0).padStart(5)}%     ${(100 * v.h10 / v.n).toFixed(0).padStart(5)}%    ${v.worst.toFixed(2).padStart(6)}   ${(100 * v.frac / v.n).toFixed(1).padStart(8)}%       ${(100 * v.gone / v.n).toFixed(0).padStart(4)}%   ${(v.tall / v.n).toFixed(2)}`);
if (process.env.WORST) for (const t of process.env.WORST.split(',')) console.log(t, 'worst:', JSON.stringify((tot[t]?.bad || []).sort((a, b) => b[0] - a[0]).slice(0, 6)));
if (errs.length) console.log('errors:', errs.slice(0, 5));
await browser.close();
