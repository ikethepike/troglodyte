// look at specific site kinds from a debug camera: SITES=quarry,shack,overlook,spring
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, SEASON = process.env.SEASON || 'summer';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('console: ' + m.text()); });
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${SEASON}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate((t) => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = +t; }, process.env.TIME || 0.42);
const kinds = (process.env.SITES || 'quarry,shack,overlook,spring').split(',');
for (const kind of kinds) {
  const s = await page.evaluate((k) => { const [kk, ii] = k.split(':'); const s = WG.W().sites.filter((q) => q.kind === kk)[+(ii || 0)]; return s && { x: s.x, z: s.z, h: s.h }; }, kind);
  if (!s) { console.log('no', kind); continue; }
  const dist = +(process.env.DIST || 28), up = +(process.env.UP || 14);
  await page.evaluate(([s, dist, up]) => {
    game.player.spawn(s.x - dist * 0.7, s.z - dist * 0.7, 0);
    const y = WG.height(s.x - dist * 0.7, s.z - dist * 0.7) + up;
    game.debugCam = { x: s.x - dist * 0.7, y, z: s.z - dist * 0.7, yaw: Math.atan2(-(s.x - (s.x - dist * 0.7)), -(s.z - (s.z - dist * 0.7))), pitch: -Math.atan2(y - s.h, dist) };
  }, [s, dist, up]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/site_${kind.replace(':', '_')}.png` });
  console.log(kind, Math.round(s.x), Math.round(s.z));
}
console.log(logs.slice(0, 10).join('\n') || 'no errors');
await browser.close();
