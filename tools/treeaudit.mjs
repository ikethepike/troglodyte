// Trees as drawn, against the world they stand in. Visits SPOTS places (steep slopes, creek banks, the
// big river, homeplaces), lets the chunks load, and checks every canopy tree instance:
//   hang    the trunk's foot above the drawn ground on its downhill side (m), for the model each tier
//           draws: full detail (near), the lighter one (mid) and the far stand-in
//   wet     trunks standing in the game's water at normal flow (> 0.3 m)
//   bed     trunks on a road or the railroad bed
// and per species, how the three models compare in height and crown width (what pops at the switch).
//   SEED=9009 SPOTS=6 node tools/treeaudit.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, SPOTS = +(E.SPOTS || 6);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; });
// the models: foot depth (lowest point), trunk radius at the foot, height and crown radius
const models = await page.evaluate(() => {
  const F = game.chunks.flora, out = {};
  const info = (g) => { const p = g.attributes.position.array; let y0 = 1e9, y1 = -1e9, rFoot = 0, rC = 0; for (let i = 0; i < p.length; i += 3) { y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); rC = Math.max(rC, Math.hypot(p[i], p[i + 2])); } let t0 = 1e9; for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i], p[i + 2]) < 2.5) t0 = Math.min(t0, p[i + 1]); for (let i = 0; i < p.length; i += 3) { const r = Math.hypot(p[i], p[i + 2]); if (r < 1.2 && p[i + 1] < t0 + 0.35) rFoot = Math.max(rFoot, r); } return { y0: t0, y1, rFoot, rC }; }; // (the trunk's own foot: near the axis, not a drooping limb tip)
  for (const t of Object.keys(F.dims)) { const d = F.dims[t]; out[t] = { near: info(F.near[t]), mid: F.lod1[t] ? info(F.lod1[t]) : null, dims: d }; }
  out.__far = {}; for (const k in F.far) out.__far[k] = info(F.far[k]);
  return out;
});
const spots = await page.evaluate((N) => {
  const W = WG.W(), out = []; let s = 11; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // steep forested slopes, creek banks, the big river's bottomland, homeplaces
  for (let t = 0; t < 4000 && out.length < N; t++) {
    const x = (R() * 2 - 1) * 1800, z = (R() * 2 - 1) * 1800, k = out.length % 3;
    const h = WG.height(x, z), sl = Math.hypot(WG.height(x + 2, z) - h, WG.height(x, z + 2) - h) / 2;
    if (k === 0 && sl > 0.7 && WG.forestDensity(x, z) > 0.6) out.push([x, z, 'steep']);
    if (k === 1 && WG.nearestWaterDist(x, z) < 6 && WG.nearestWaterDist(x, z) > 2) out.push([x, z, 'creek']);
    if (k === 2) { const q = W.sites[(R() * W.sites.length) | 0]; out.push([q.x + 25, q.z + 25, q.kind]); }
  }
  return out;
}, SPOTS);
const tally = { near: [], mid: [], far: [] }, worst = [], wet = [], bed = [];
for (const [x, z, kind] of spots) {
  await page.evaluate(([x, z]) => game.player.spawn(x, z, 0), [x, z]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(500);
  const r = await page.evaluate(([M, kind]) => {
    const g = game, FAR_OF = g.chunks.flora.farOf || null, res = { near: [], mid: [], far: [], worst: [], wet: 0, bed: 0, n: 0 };
    for (const c of g.chunks.chunks.values()) {
      if (!c.data || !c.tier) continue;
      for (const [t, it] of Object.entries(c.data.inst)) {
        const md = M[t]; if (!md || !md.dims) continue;
        for (let i = 0; i < it.m.length / 16; i++) {
          const m = it.m.subarray(i * 16, i * 16 + 16), x = m[12], y = m[13], z = m[14];
          const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]);
          // which model this tier draws, and its foot
          const mod = c.tier === 'near' ? md.near : c.tier === 'mid' ? md.mid || md.near : null;
          let foot, rf;
          if (mod) { foot = y + mod.y0 * sy; rf = mod.rFoot * sx; }
          else { foot = y - 0.06 * md.dims.h * sy; rf = Math.min(1.2, 0.05 * md.dims.r * sx); } // (stand-in trunks run 6% of the height below the origin) // far stand-in: unit trunk ~0.04-0.06 of its radius, from y = 0
          let gmin = 1e9; for (let a = 0; a < 8; a++) gmin = Math.min(gmin, WG.groundAt(x + Math.cos(a * 0.785) * rf, z + Math.sin(a * 0.785) * rf));
          const hang = foot - gmin;
          res[c.tier].push(hang); res.n++;
          if (hang > 0.15 && res.worst.length < 400) res.worst.push([+hang.toFixed(2), c.tier, t, x | 0, z | 0, +(Math.hypot(WG.height(x + 1, z) - WG.height(x - 1, z), WG.height(x, z + 1) - WG.height(x, z - 1)) / 2).toFixed(2)]);
          const w = WG.waterAt(x, z); if (w && w.level > WG.groundAt(x, z) + 0.3) res.wet++;
          const inf = {}; WG.sample(x, z, inf); if (inf.road > 0.3 || inf.rail > 0.3) res.bed++;
        }
      }
    }
    return res;
  }, [models, kind]);
  for (const k of ['near', 'mid', 'far']) tally[k].push(...r[k]);
  worst.push(...r.worst); wet.push(r.wet); bed.push(r.bed);
  console.log(kind.padEnd(10), `trees ${r.n}  hanging>0.15m near ${r.near.filter((h) => h > 0.15).length}/${r.near.length} mid ${r.mid.filter((h) => h > 0.15).length}/${r.mid.length} far ${r.far.filter((h) => h > 0.15).length}/${r.far.length}  in water ${r.wet}  on a bed ${r.bed}`);
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length * p)].toFixed(2) : '-'; };
for (const k of ['near', 'mid', 'far']) console.log(`${k}: trees ${tally[k].length}, hang p50 ${q(tally[k], 0.5)} p99 ${q(tally[k], 0.99)} max ${q(tally[k], 0.9999)}, >0.15 m ${tally[k].filter((h) => h > 0.15).length}, >0.5 m ${tally[k].filter((h) => h > 0.5).length}`);
worst.sort((a, b) => b[0] - a[0]);
for (const tier of ['near', 'mid', 'far']) console.log('worst ' + tier, JSON.stringify(worst.filter((w) => w[1] === tier).slice(0, 5)));
// the three models of each species side by side: height and crown radius, mid/near and far/near
const F = models.__far;
console.log('species      near h/r      mid h/r ratio    far h/r ratio');
for (const [t, md] of Object.entries(models)) {
  if (t === '__far' || !md.dims) continue;
  const n = md.near, m = md.mid;
  console.log(t.padEnd(12), `${n.y1.toFixed(1)}/${n.rC.toFixed(1)}`.padEnd(13), m ? `${(m.y1 / n.y1).toFixed(2)}/${(m.rC / n.rC).toFixed(2)}`.padEnd(16) : '-'.padEnd(16), `dims ${md.dims.h.toFixed(1)}/${md.dims.r.toFixed(1)}`);
}
console.log('far proxies (unit):', JSON.stringify(Object.fromEntries(Object.entries(F).map(([k, v]) => [k, [+v.y1.toFixed(2), +v.rC.toFixed(2)]]))));
console.log(logs.join('\n') || 'no errors');
await browser.close();
