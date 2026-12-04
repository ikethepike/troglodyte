// What the buildings cost to draw: from over a ghost town and beside a homestead, the frame time, draw
// calls and triangles (renderer.info), averaged over a few seconds.   PORT=5311 SEED=9009 node tools/buildperf.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009;
const browser = await launch(['--disable-gpu-vsync', '--disable-frame-rate-limit']);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; });
for (const [kind, dist, h] of [['ghosttown', 30, 14], ['homestead', 14, 1.7], ['town', 30, 10]]) {
  await page.evaluate(([kind, dist, h]) => {
    const s = WG.W().sites.find((q) => q.kind === kind), x = s.x + dist, z = s.z + dist * 0.6;
    game.player.spawn(x, z, 0);
    const y = WG.groundAt(x, z) + h;
    game.debugCam = { x, y, z, yaw: Math.atan2(x - s.x, z - s.z), pitch: Math.atan2(s.h + 1 - y, Math.hypot(x - s.x, z - s.z)) };
  }, [kind, dist, h]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => new Promise((res) => {
    const t0 = performance.now(); let n = 0, tri = 0, calls = 0;
    const R = game.renderer; R.info.autoReset = true;
    const step = () => { n++; tri += R.info.render.triangles; calls += R.info.render.calls; if (performance.now() - t0 < 3000) requestAnimationFrame(step); else res({ ms: +((performance.now() - t0) / n).toFixed(2), tri: Math.round(tri / n), calls: Math.round(calls / n) }); };
    requestAnimationFrame(step);
  }));
  console.log(kind.padEnd(10), JSON.stringify(r));
}
console.log(logs.join('\n') || 'ok');
await browser.close();
