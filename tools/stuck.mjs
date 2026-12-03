import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.player.yaw = +(new URLSearchParams(location.search).get('yaw') || 0.8); });
await page.evaluate((y) => { game.player.yaw = y; }, +(process.env.YAW || 0.8));
await page.keyboard.down('KeyW');
for (let i = 0; i < 16; i++) {
  await page.waitForTimeout(500);
  console.log(await page.evaluate(() => {
    const P = game.player, p = P.pos;
    const ahead = [-Math.sin(P.yaw), -Math.cos(P.yaw)];
    const g0 = WG.height(p.x, p.z), g1 = WG.height(p.x + ahead[0] * 0.8, p.z + ahead[1] * 0.8);
    const near = [];
    game.colliders.query(p.x, p.z, 2.5, (c) => { const d = Math.hypot(c.x - p.x, c.z - p.z); if (c.kind !== 2 && d < c.r + 0.6) near.push((c.box ? 'box' : 'k' + c.kind) + ':' + d.toFixed(1) + '/' + (c.r || 0).toFixed(1) + (c.y0 !== undefined ? 'y' : '')); });
    return `pos ${p.x.toFixed(1)},${p.z.toFixed(1)} v ${Math.hypot(P.vel.x, P.vel.z).toFixed(2)} slow ${P.slow?.toFixed(2)} climb ${((g1 - g0) / 0.8).toFixed(2)} near ${near.join(' ')}`;
  }));
}
console.log(logs.join('\n') || 'ok');
await browser.close();
