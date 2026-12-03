// walk across a stepping-stone line, a log and the bridge; report whether feet stayed dry
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); });
for (const kind of ['stones', 'log', 'bridge']) {
  const ok = await page.evaluate((kind) => {
    const W = WG.W();
    const c = kind === 'bridge' ? W.bridge : W.crossings.find((q) => q.kind === kind && q.w > 1.2);
    if (!c) return null;
    const ax = -c.dz, az = c.dx, span = kind === 'bridge' ? c.w * 1.15 + 6 : c.w + (kind === 'log' ? 4.2 : 2.2);
    const x = c.x - ax * span, z = c.z - az * span;
    game.player.spawn(x, z, Math.atan2(-ax, -az)); game.player.wet = 0; game.debugCam = null;
    window.__cx = { maxWet: 0, inWater: 0 };
    return { w: c.w.toFixed(1), x: Math.round(c.x), z: Math.round(c.z) };
  }, kind);
  if (!ok) { console.log('no', kind); continue; }
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(kind === 'bridge' ? 450 : 250);
    await page.evaluate(() => { const P = game.player; __cx.maxWet = Math.max(__cx.maxWet, P.wet); if (P.inWater) __cx.inWater++; });
    if (i === 5) await page.screenshot({ path: `${OUT}/cross_${kind}.png` });
  }
  await page.keyboard.up('KeyW');
  console.log(kind, JSON.stringify(ok), JSON.stringify(await page.evaluate(() => __cx)));
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
