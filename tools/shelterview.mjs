// Rock shelters from the front, from an angle off one end, and from inside looking out (the view in
// which a cap or fallen block with air under it shows worst).
//   SEED=9009 K=0,4 OUT=dir node tools/shelterview.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT, SEED = process.env.SEED || 9009, KS = (process.env.K || '0').split(',').map(Number);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=${process.env.SEASON || 'spring'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); });
for (const K of KS) for (const view of ['front', 'oblique', 'inside']) {
  await page.evaluate(([K, view]) => {
    const c = WG.W().shelters[K], vx = -c.uz, vz = c.ux;
    let x, z, y, tx, tz, ty;
    if (view === 'front') { x = c.x - c.ux * 13; z = c.z - c.uz * 13; tx = c.x; tz = c.z; ty = c.floor + 2.5; }
    else if (view === 'oblique') { x = c.x - c.ux * 9 + vx * 12; z = c.z - c.uz * 9 + vz * 12; tx = c.x; tz = c.z; ty = c.floor + 2.5; }
    else { x = c.x + c.ux * 2; z = c.z + c.uz * 2; tx = c.x - c.ux * 10; tz = c.z - c.uz * 10; ty = c.floor + 1.0; }
    game.player.spawn(x, z, 0);
    y = view === 'inside' ? c.floor + 1.7 : Math.max(WG.height(x, z) + 1.7, c.floor + 2.5);
    game.debugCam = { x, y, z, yaw: Math.atan2(-(tx - x), -(tz - z)), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) };
  }, [K, view]);
  await page.waitForTimeout(400);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/shelter_${SEED}_${K}_${view}.png` });
  console.log('shot', K, view);
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
