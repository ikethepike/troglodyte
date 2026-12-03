// walk forward through the forest for a while and report how often the camera ends up inside foliage
import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
await page.goto((process.env.URL || 'http://localhost:5199/') + '?seed=' + (process.env.SEED || 4242) + '&season=summer');
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.env.time = 0.45; game.locked = true; });
const p0 = await page.evaluate(() => game.player.pos.toArray());
let blocked = 0;
for (let leg = 0; leg < 6; leg++) {
  await page.evaluate((l) => { game.player.yaw = 0.8 + l * 0.9; }, leg);
  await page.keyboard.down('KeyW');
  for (let s = 0; s < 8; s++) {
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => { const P = game.player; return { v: Math.hypot(P.vel.x, P.vel.z), slow: P.slow }; });
    if (r.v < 0.6) blocked++;
  }
  await page.keyboard.up('KeyW');
  await page.screenshot({ path: `${OUT}/walk${leg}.png` });
}
const p1 = await page.evaluate(() => game.player.pos.toArray());
const dw = await page.evaluate(() => game.distanceWalked);
console.log('path', dw.toFixed(1), 'm; net',  Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(1), 'm; blocked samples', blocked, '/ 48');
console.log(logs.join('\n') || 'no errors');
await browser.close();
