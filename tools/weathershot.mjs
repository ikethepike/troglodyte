// One view under a chosen sky: weather kind, time of day, season, torch lit or not; prints the HUD
// line, so the label can be checked against what is falling.
//   SEED=9009 KIND=storm TIME=0.15 SEASON=autumn TEMP=-2 TORCH=1 OUT=dir node tools/weathershot.mjs
import { chromium } from 'playwright';
const E = process.env, OUT = E.OUT, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(([kind, t, temp, torch]) => {
  const g = game; g.newGame(); g.ui.hide(); g.godMode = true; g.env.time = +t;
  g.env.setWeatherTarget(kind); Object.assign(g.env.weather, g.env.target);
  if (temp !== '') g.env.front = +temp - g.env.tempAt(g.player.pos.y) + g.env.front; // shift the air mass to the asked temperature
  if (torch === '1') { g.hotbar?.select?.('torch', true); g.player.torchLit = true; }
}, [E.KIND || 'storm', E.TIME || 0.15, E.TEMP ?? '', E.TORCH || '0']);
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(4000);
const hud = await page.evaluate(() => ({ hud: document.getElementById('hud-weather')?.innerText || document.querySelector('.weather, #weather, #clock')?.innerText, snow: game.env.precipSnow, storm: +game.env.weather.storm.toFixed(2), rain: +game.env.weather.rain.toFixed(2), T: +game.env.tempAt(game.player.pos.y).toFixed(1) }));
await page.screenshot({ path: `${OUT}/weather_${E.KIND || 'storm'}.png` });
console.log(JSON.stringify(hud));
console.log(logs.join('\n') || 'no errors');
await browser.close();
