// Dams: from downstream looking up at the dam (and the mill), and from the pond shore.
//   SEED=4242 KIND=mill|beaver OUT=dir node tools/damview.mjs
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, KIND = process.env.KIND || 'mill';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || "summer"}&ice=${process.env.ICE || 0}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.hideVM = true; if (+(new URLSearchParams(location.search).get('ice') || 0)) { game.env.ice = 18; game.env.snowCover = 0.8; } });
const views = ['below', 'pond'];
for (let i = 0; i < +(process.env.N || 1); i++) for (const v of views) {
  const r = await page.evaluate(([k, i, v]) => {
    const D = (WG.W().dams || []).filter((d) => d.kind === k)[i]; if (!D) return null;
    let x, z, y, tx, tz, ty;
    if (v === 'below') { const off = k === 'mill' ? 26 : 14; x = D.x + D.dx * off - D.dz * 6; z = D.z + D.dz * off + D.dx * 6; tx = D.x; tz = D.z; ty = D.top; }
    else { x = D.x - D.dx * 14 - D.dz * (D.pw + 6); z = D.z - D.dz * 14 + D.dx * (D.pw + 6); tx = D.x - D.dx * 30; tz = D.z - D.dz * 30; ty = D.top; }
    game.player.spawn(x, z, 0);
    y = Math.max(WG.height(x, z), D.top) + 2.0;
    game.debugCam = { x, y, z, yaw: Math.atan2(-(tx - x), -(tz - z)), pitch: Math.atan2(ty + 1 - y, Math.hypot(tx - x, tz - z)) };
    return { top: +D.top.toFixed(1), drop: +(D.top - D.bottom).toFixed(1), pw: +D.pw.toFixed(1), len: D.len };
  }, [KIND, i, v]);
  if (r === null) break;
  await page.waitForTimeout(400);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/${KIND}${i}_${v}.png` });
  console.log(KIND, i, v, JSON.stringify(r));
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
