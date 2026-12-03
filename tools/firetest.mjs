import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 4242}&season=autumn&t=${process.env.T || 0.55}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
const r0 = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = +(new URLSearchParams(location.search).get("t") || 0.55);
  const env = game.env; env.nextWeather = 9999; env.setWeatherTarget('clear'); env.target.wind = 0.7; Object.assign(env.weather, env.target);
  env.dryness = 1; env.rainAccum = 0; env.snowCover = 0;
  const P = game.player.pos; const w = game.windVec, wl = Math.hypot(w.x, w.z);
  const fx = P.x - w.x / wl * 40, fz = P.z - w.z / wl * 40;
  window.__f = { fx, fz, wx: w.x / wl, wz: w.z / wl };
  game.fire.ignite(fx, fz, true);
  game.player.yaw = Math.atan2(w.x / wl, w.z / wl); // look upwind
  return { fx, fz, wind: wl.toFixed(2), m: game.fire.moisture(WG.W ? 0 : 0) };
});
console.log('start', JSON.stringify(r0));
for (const t of [10, 25, 45]) {
  await page.waitForTimeout(t === 10 ? 10000 : t === 25 ? 15000 : 20000);
  const r = await page.evaluate(() => {
    const F = game.fire, f = __f; let down = 0, up = 0, side = 0, n = 0, maxFl = 0, crown = 0;
    for (const b of F.burning.values()) { const dx = b.x - f.fx, dz = b.z - f.fz; const a = dx * f.wx + dz * f.wz, c = -dx * f.wz + dz * f.wx; down = Math.max(down, a); up = Math.min(up, a); side = Math.max(side, Math.abs(c)); n++; maxFl = Math.max(maxFl, b.flame); if (b.crown) crown++; }
    let burnt = 0; for (const v of F.state) if (v === 2) burnt++;
    return { burning: n, burnt, downwind: down.toFixed(0), upwind: up.toFixed(0), halfWidth: side.toFixed(0), maxFlame: maxFl.toFixed(1), crown };
  });
  console.log(t + 's', JSON.stringify(r));
  await page.screenshot({ path: `${OUT}/fire${t}.png` });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
