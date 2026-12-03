import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(`http://localhost:5199/?seed=4242&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
for (const [label, time] of [['noon', 0.52], ['dusk', 0.8]]) {
  const r = await page.evaluate((time) => {
    game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = time;
    const F = game.fauna; F.reset(); F.herdT = 999; F.spawnHerd();
    const on = F.deer.filter((d) => d.state !== 'off');
    window.__d = on;
    return on.map((d) => d.state + '@' + Math.round(Math.hypot(d.pos.x - game.player.pos.x, d.pos.z - game.player.pos.z)) + 'm').join(' ');
  }, time);
  console.log(label, 'spawned:', r);
  await page.waitForTimeout(6000);
  console.log(label, 'after 6s:', await page.evaluate(() => __d.map((d) => d.state + '@' + Math.round(Math.hypot(d.pos.x - game.player.pos.x, d.pos.z - game.player.pos.z))).join(' ')));
  // walk straight at them
  await page.evaluate(() => { const d = __d[0]; if (!d) return; const P = game.player; const a = Math.atan2(d.pos.x - P.pos.x, d.pos.z - P.pos.z); P.spawn(d.pos.x - Math.sin(a) * 22, d.pos.z - Math.cos(a) * 22, a + Math.PI); });
  await page.keyboard.down('KeyW'); await page.waitForTimeout(2500); await page.keyboard.up('KeyW');
  await page.screenshot({ path: `${OUT}/deer_${label}.png` });
  console.log(label, 'approached:', await page.evaluate(() => __d.map((d) => d.state + '@' + Math.round(Math.hypot(d.pos.x - game.player.pos.x, d.pos.z - game.player.pos.z))).join(' ')));
  await page.waitForTimeout(3000);
  console.log(label, '+3s:', await page.evaluate(() => __d.map((d) => d.state + '@' + Math.round(Math.hypot(d.pos.x - game.player.pos.x, d.pos.z - game.player.pos.z)) + (game.waterAt(d.pos.x, d.pos.z) ? '(water)' : '')).join(' ')));
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
