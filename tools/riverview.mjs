// River form: an aerial view over the tightest bend of a big river, a view from its point bar,
// and sinuosity / bar statistics.   SEED=4242 OUT=dir node tools/riverview.mjs
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const stats = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const W = WG.W(), out = { rivers: [] };
  let best = null;
  for (const r of W.rivers) {
    const wmax = Math.max(...r.map((p) => p.w));
    if (wmax < 2) continue;
    let L = 0, maxC = 0; for (let i = 1; i < r.length; i++) L += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    const D = Math.hypot(r[r.length - 1].x - r[0].x, r[r.length - 1].z - r[0].z);
    for (let i = 10; i < r.length - 10; i++) {
      const c = Math.abs(r[i].curv); maxC = Math.max(maxC, c);
      if (r[i].w > 3 && Math.abs(r[i].x) < 1700 && Math.abs(r[i].z) < 1700 && (!best || c * r[i].w > best.s)) best = { s: c * r[i].w, p: r[i], r, i };
    }
    out.rivers.push({ w: +wmax.toFixed(1), len: L | 0, sinuosity: +(L / Math.max(1, D)).toFixed(2), maxCurv: +maxC.toFixed(2) });
  }
  out.rivers.sort((a, b) => b.w - a.w); out.rivers = out.rivers.slice(0, 8);
  if (best) {
    const { r, i, p } = best, a = r[i - 3], b = r[i + 3], tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz);
    const side = Math.sign(p.curv); // inside of the bend: + normal side
    const nx = -tz / tl * side, nz = tx / tl * side;
    window.__bend = { x: p.x, z: p.z, nx, nz, w: p.w, lvl: p.lvl, curv: p.curv };
    out.bend = { x: p.x | 0, z: p.z | 0, w: +p.w.toFixed(1), curv: +p.curv.toFixed(2) };
  }
  return out;
});
console.log(JSON.stringify(stats, null, 1));
const shots = {
  aerial: () => { const B = __bend; game.player.spawn(B.x, B.z, 0); game.debugCam = { x: B.x + B.nx * 40, y: B.lvl + 160, z: B.z + B.nz * 60, yaw: Math.atan2(B.nx, B.nz), pitch: -1.2 }; },
  bar: () => { const B = __bend; const x = B.x + B.nx * (B.w * 1.6), z = B.z + B.nz * (B.w * 1.6); game.debugCam = null; game.player.spawn(x, z, Math.atan2(B.nx, B.nz)); },
  levee: () => { const B = __bend; const x = B.x - B.nx * (B.w * 3.5), z = B.z - B.nz * (B.w * 3.5); game.debugCam = { x, y: WG.height(x, z) + 2.2, z, yaw: Math.atan2(-B.nx, -B.nz) + 1.2, pitch: -0.12 }; },
};
for (const [name, fn] of Object.entries(shots)) {
  await page.evaluate(`(${fn.toString()})()`);
  await page.waitForTimeout(500);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/river_${name}.png` });
}
console.log(logs.join('\n'));
await browser.close();
