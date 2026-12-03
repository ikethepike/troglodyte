// Views along the railroad: at the flag stop, on the tallest trestle or fill, in the deepest cut,
// and a high oblique over a long stretch. Eye height beside the track, looking along it.
//   SEED=9009 SEASON=summer OUT=dir node tools/railview.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const spots = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const R = WG.W().rail, t = WG.W().sites.find((s) => s.kind === 'town');
  let si = 0, sd = 1e9, fi = 0, fv = -1e9, ci = 0, cv = 1e9;
  R.forEach((p, i) => { const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < sd) { sd = d; si = i; } if (i < 5 || i > R.length - 5) return; const g = WG.height(p.x, p.z); if (p.h - g > fv) { fv = p.h - g; fi = i; } let side = -1e9; for (const s of [-12, 12]) { const a = R[i - 1], b = R[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z), nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l; side = Math.max(side, WG.height(p.x + nx * s, p.z + nz * s) - p.h); } if (-side < cv) { cv = -side; ci = i; } });
  return { station: si, fill: fi, fillH: +fv.toFixed(1), cut: ci, cutD: +(-cv).toFixed(1), mid: (R.length * 0.3) | 0 };
});
console.log(JSON.stringify(spots));
for (const [name, idx, mode] of [['depot', spots.station, 'depot'], ['station', spots.station, 'along'], ['fill', spots.fill, 'side'], ['cut', spots.cut, 'along'], ['line', spots.mid, 'along'], ['aerial', spots.mid, 'aerial']]) {
  await page.evaluate(([idx, mode]) => {
    const R = WG.W().rail, p = R[idx], q = R[Math.min(R.length - 1, idx + 3)], l = Math.hypot(q.x - p.x, q.z - p.z), tx = (q.x - p.x) / l, tz = (q.z - p.z) / l;
    let cx, cy, cz, lx, ly, lz;
    if (mode === 'along') { cx = p.x - tx * 6 + tz * 1.8; cz = p.z - tz * 6 - tx * 1.8; cy = p.h + 1.7; lx = p.x + tx * 30; lz = p.z + tz * 30; ly = p.h + 1.0; }
    else if (mode === 'side') { cx = p.x + tz * 28 - tx * 10; cz = p.z - tx * 28 - tz * 10; cy = WG.groundAt(cx, cz) + 1.7; lx = p.x; lz = p.z; ly = p.h - 2; }
    else if (mode === 'depot') { const t = WG.W().sites.find((s) => s.kind === 'town'); const nx = t.x - p.x, nz = t.z - p.z; let sx = -tz, sz = tx; const dep = WG.W().sites.find((s) => s.kind === 'town'); cx = p.x + tz * 22 + tx * 16; cz = p.z - tx * 22 + tz * 16; cy = WG.groundAt(cx, cz) + 4; lx = p.x - tz * 9; lz = p.z + tx * 9; ly = p.h + 2; }
    else { cx = p.x + tz * 60 - tx * 40; cz = p.z - tx * 60 - tz * 40; cy = p.h + 45; lx = p.x + tx * 40; lz = p.z + tz * 40; ly = p.h; }
    game.player.spawn(cx, cz, 0);
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - lx, cz - lz), pitch: Math.atan2(ly - cy, Math.hypot(lx - cx, lz - cz)) };
  }, [idx, mode]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${E.OUT}/rail_${name}.png` });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
