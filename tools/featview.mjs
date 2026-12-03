// framed views of the cave mouth, the inside of the cave, a rock shelter, and the player's real start
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; });
const shots = {
  start: () => { game.debugCam = null; const st = WG.site('start'); game.player.spawn(st.x + 1.6, st.z + 1.4, game.player.yaw); return 'start'; },
  caveMouth: () => { const c = WG.W().caves[0]; const x = c.x - c.ux * 7, z = c.z - c.uz * 7; game.player.spawn(x, z, 0); const y = Math.max(WG.height(x, z) + 1.8, c.floor + 3); game.debugCam = { x, y, z, yaw: Math.atan2(-c.ux, -c.uz), pitch: Math.atan2(c.floor + 1.8 - y, 11) }; return 'cave'; },
  caveSide: () => { const c = WG.W().caves[0]; const vx = -c.uz, vz = c.ux; const x = c.x - c.ux * 8 + vx * 9, z = c.z - c.uz * 8 + vz * 9; game.player.spawn(x, z, 0); const y = Math.max(WG.height(x, z) + 1.8, c.floor + 2); const tx = c.x - x, tz = c.z - z; game.debugCam = { x, y, z, yaw: Math.atan2(-tx, -tz), pitch: Math.atan2(c.floor + 2 - y, Math.hypot(tx, tz)) }; return 'side'; },
  caveTop: () => { const c = WG.W().caves[0]; const x = c.x + c.ux * 10, z = c.z + c.uz * 10; game.player.spawn(x, z, 0); const y = WG.height(x, z) + 1.8; const tx = c.x - c.ux * 6 - x, tz = c.z - c.uz * 6 - z; game.debugCam = { x, y, z, yaw: Math.atan2(-tx, -tz), pitch: Math.atan2(c.floor - y, Math.hypot(tx, tz)) }; return 'top'; },
  caveInside: () => { const c = WG.W().caves[0]; const x = c.x + c.ux * 2, z = c.z + c.uz * 2; game.debugCam = null; game.player.spawn(x, z, Math.atan2(-c.ux, -c.uz)); game.player.pos.y = c.floor; game.player.torchLit = true; game.player.stats.fuel = 100; return 'inside'; },
  shelter: () => { const c = WG.W().shelters[0]; const x = c.x - c.ux * 10, z = c.z - c.uz * 10; game.player.spawn(x, z, 0); const y = Math.max(WG.height(x, z) + 1.8, c.floor + 3.5); game.debugCam = { x, y, z, yaw: Math.atan2(-c.ux, -c.uz), pitch: Math.atan2(c.floor + 2.5 - y, 10) }; return 'shelter'; },
};
for (const name of (process.env.SHOTS || 'start,caveMouth,caveInside,shelter').split(',')) {
  const r = await page.evaluate(`(${shots[name].toString()})()`);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(name === 'caveInside' ? 1500 : 3000);
  if (name === 'caveInside') { await page.keyboard.down('KeyW'); await page.waitForTimeout(2500); await page.keyboard.up('KeyW'); await page.waitForTimeout(500); console.log('in cave', await page.evaluate(() => [!!game.inCave, game.env.underground, game.player.pos.y.toFixed(1)])); }
  await page.screenshot({ path: `${OUT}/feat_${name}.png` });
  console.log(name, r);
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
