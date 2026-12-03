// Tracks: walk a few metres in snow, lay a deer trail and a bear, look back at the prints.
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=winter`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.snowCover = 1; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.hideVM = true; });
await page.waitForTimeout(1500);
await page.keyboard.down('KeyW'); await page.waitForTimeout(3500); await page.keyboard.up('KeyW');
const n = await page.evaluate(() => {
  const P = game.player, T = game.tracks, yaw = P.yaw;
  // a deer trail crossing in front, a bear's line beside it, a turkey wandering
  const fx = P.pos.x - Math.sin(yaw) * 1.5, fz = P.pos.z - Math.cos(yaw) * 1.5;
  T.trail(1, fx + Math.cos(yaw) * 5, fz - Math.sin(yaw) * 5, yaw + Math.PI / 2, 12, game.groundY.bind(game), 0);
  T.trail(2, fx + Math.cos(yaw) * 6 - Math.sin(yaw) * 2.5, fz - Math.sin(yaw) * 6 - Math.cos(yaw) * 2.5, yaw + Math.PI / 2, 10, game.groundY.bind(game), 0);
  T.trail(3, fx - Math.sin(yaw) * 1.5, fz - Math.cos(yaw) * 1.5, yaw + 0.6, 4, game.groundY.bind(game), 0);
  // look back down at your own line of prints
  const x = P.pos.x, z = P.pos.z, y = game.groundY(x, z) + 1.7;
  game.debugCam = { x, y, z, yaw: yaw + Math.PI, pitch: -0.55 };
  return T.i;
});
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/tracks_back.png` });
await page.evaluate(() => { const P = game.player; game.debugCam = { x: P.pos.x, y: game.groundY(P.pos.x, P.pos.z) + 1.7, z: P.pos.z, yaw: P.yaw, pitch: -0.75 }; });
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/tracks_front.png` });
console.log('prints', n, logs.join('\n') || 'no errors');
await browser.close();
