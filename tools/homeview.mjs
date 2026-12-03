// eye-level views of buildings from in front: KIND=homestead N=4
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, KIND = process.env.KIND || 'homestead';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; });
for (let i = 0; i < +(process.env.N || 4); i++) {
  const r = await page.evaluate(([k, i, dist]) => {
    const s = WG.W().sites.filter((q) => q.kind === k)[i]; if (!s) return null;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), x = s.x + fx * dist + fz * 4, z = s.z + fz * dist - fx * 4;
    game.player.spawn(x, z, 0);
    const y = WG.height(x, z) + 1.8, tx = s.x - x, tz = s.z - z;
    game.debugCam = { x, y, z, yaw: Math.atan2(-tx, -tz), pitch: Math.atan2(s.h + 2 - y, Math.hypot(tx, tz)) };
    return s.note || '';
  }, [KIND, i, +(process.env.DIST || 17)]);
  if (r === null) break;
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/${KIND}${i}.png` });
  console.log(KIND, i, r.slice(0, 60));
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
