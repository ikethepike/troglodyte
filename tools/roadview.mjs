import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 4242}&season=${process.env.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
for (let i = 0; i < 3; i++) {
  const ok = await page.evaluate((i) => {
    if (i === 0) { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; }
    const R = WG.W().roads[i]; if (!R) return false;
    const k = Math.floor(R.length * 0.45), p = R[k], q = R[k + 6];
    game.player.spawn(p.x, p.z, Math.atan2(-(q.x - p.x), -(q.z - p.z)));
    game.debugCam = null; game.player.pitch = -0.08;
    return true;
  }, i);
  if (!ok) break;
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/road${i}.png` });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
