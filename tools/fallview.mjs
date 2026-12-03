// look at each waterfall from downstream, at eye height
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; });
const n = +(process.env.N || 3);
for (let i = 0; i < n; i++) {
  const ok = await page.evaluate(([i, back, up]) => {
    const f = WG.W().falls[i]; if (!f) return false;
    let dx = f.x2 - f.x, dz = f.z2 - f.z; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
    const cx = f.x + dx * back, cz = f.z + dz * back;
    game.player.spawn(cx, cz, 0);
    const cy = Math.max(WG.height(cx, cz) + 1.7, f.bottom + up);
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(dx, dz), pitch: Math.atan2((f.top + f.bottom) / 2 - cy, back) };
    return [Math.round(f.top - f.bottom), f.w.toFixed(1)];
  }, [i, +(process.env.BACK || 16), +(process.env.UP || 2.5)]);
  if (!ok) break;
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${OUT}/fall${i}.png` });
  console.log('fall', i, ok);
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
