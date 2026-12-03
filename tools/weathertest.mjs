import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
await page.goto(`http://localhost:5199/?seed=777&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
console.log(await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true;
  const env = game.env, out = [];
  let last = '';
  for (let s = 0; s < 1200 * 4; s += 4) {
    env.update(4, game.player);
    if (s % 240 === 0) {
      const hr = (env.time * 24).toFixed(0).padStart(2);
      const line = `d${env.day} ${hr}h ${(env.syn?.phase || 'event').padEnd(9)} ${env.kind.padEnd(8)} T=${env.valleyTemp.toFixed(0).padStart(3)}° wind=${env.weather.wind.toFixed(2)} from ${Math.round(((env.windAngle * 180 / Math.PI) % 360 + 360) % 360)}° rain=${env.weather.rain.toFixed(2)} cloud=${env.weather.cloud.toFixed(2)} ice=${(env.ice || 0).toFixed(1)}`;
      out.push(line);
    }
  }
  return out.join('\n');
}));
await browser.close();
