// long soak: teleport around, run weather/fire/fauna, sleep, save/load; report errors and timing
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' | ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('console: ' + m.text().slice(0, 200)); });
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 31337}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.dryness = 1; });
for (let i = 0; i < 14; i++) {
  await page.evaluate((i) => {
    const P = game.player, a = i * 2.1, r = 300 + i * 90;
    P.spawn(Math.cos(a) * r, Math.sin(a) * r, a);
    if (i === 3) game.fire.ignite(P.pos.x + 30, P.pos.z, true);
    if (i === 5) { game.env.setWeatherTarget('storm'); game.env.nextWeather = 60; }
    if (i === 7) game.fauna.spawnBear(true);
    if (i === 9) game.save(true);
    for (let k = 0; k < 30; k++) { game.env.update(2, P); game.fire.update(2); }
    game.lookOut();
  }, i);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1600); await page.keyboard.up('KeyW');
}
const r = await page.evaluate(() => ({ day: game.env.day, phase: game.env.syn?.phase, kind: game.env.kind, fireBurning: game.fire.burning.size, chunks: game.chunks.chunks.size, blocks: game.chunks.blocks.size, doors: game.doors.length, calls: game.post.stats.calls, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) + 'MB' : '?' }));
console.log(JSON.stringify(r));
console.log(logs.slice(0, 12).join('\n') || 'no errors');
await browser.close();
