import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
await page.goto(`http://localhost:5199/?seed=4242&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
for (const [label, wind] of [['calm', 0.0], ['breeze', 0.4], ['gale', 1.1]]) {
  await page.evaluate((w) => { if (game.state !== 'playing') { game.newGame(); game.ui.hide(); } game.env.nextWeather = 999; Object.assign(game.env.target, { wind: w, rain: 0, storm: 0, cloud: 0.2, fog: 0 }); Object.assign(game.env.weather, game.env.target); game.player.pitch = 0.35; game.post.uniforms.uBoil && (game.post.uniforms.uBoil.value = 0); }, wind);
  await page.waitForTimeout(2500);
  // freeze the ink line-boil so only geometry motion shows up in the diff
  const a = await page.screenshot({ clip: { x: 0, y: 0, width: 800, height: 220 } });
  await page.waitForTimeout(500);
  const b = await page.screenshot({ clip: { x: 0, y: 0, width: 800, height: 220 } });
  const d = await page.evaluate(async ([a, b]) => {
    const load = (s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const c = document.createElement('canvas'); c.width = 800; c.height = 220; const x = c.getContext('2d');
    x.drawImage(ia, 0, 0); const da = x.getImageData(0, 0, 800, 220).data; x.drawImage(ib, 0, 0); const db = x.getImageData(0, 0, 800, 220).data;
    let n = 0; for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) > 40) n++;
    return (n / (800 * 220) * 100).toFixed(1);
  }, [a.toString('base64'), b.toString('base64')]);
  console.log(label, 'wind', wind, '-> canopy pixels changed', d + '%', 'windSpeed', await page.evaluate(() => game.env.windSpeed.toFixed(2)));
}
await browser.close();
