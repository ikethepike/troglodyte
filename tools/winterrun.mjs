// What a winter does to the snow, by the clock: the weather left to itself for days (env.update, the real fronts), from
// bare ground, over several seeds. How deep it lies, how long it lasts, how much of the time it blows.
//   PORT=5199 DAYS=3 SEEDS=7,9009 SEASON=winter node tools/winterrun.mjs
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch();
await Promise.all((E.SEEDS || '7,9009,4242').split(',').map(async (seed) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } });
  await page.addInitScript(() => { navigator.getGamepads = () => []; });
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${seed}&season=${E.SEASON || 'winter'}`);
  await page.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 180000 });
  const r = await page.evaluate((days) => {
    game.newGame(); game.frame = () => {}; game.sleeping = true; const env = game.env; env.snowCover = 0;
    let s = 12345; Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const out = []; let bliz = 0, snow = 0, rain = 0, n = 0;
    for (let t = 0; t < days * 1200; t += 1) { env.update(1, game.player); n++; const w = env.weather, f = w.rain > 0.1; if (f && env.precipSnow) { snow++; if (w.wind > 0.7) bliz++; } else if (f) rain++; if (t % 300 === 299) { let m = 0; for (const d of env.snow.d) m += d; out.push((m / env.snow.d.length * 40).toFixed(0)); } }
    return { cm: out.join(' '), 'snowing%': (snow / n * 100).toFixed(0), 'blizzard%': (bliz / n * 100).toFixed(0), 'rain%': (rain / n * 100).toFixed(0) };
  }, +(E.DAYS || 3));
  console.log(seed, JSON.stringify(r)); await page.close();
}));
await browser.close();
