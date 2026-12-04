// node evalpage.mjs SEED 'code' — loads a world, starts, evals code, prints JSON
import { launch } from './_launch.mjs';
const [seed, code] = process.argv.slice(2);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}${process.env.NOAGE ? "&noage" : ""}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => window.game.newGame());
await page.waitForTimeout(1500);
const r = await page.evaluate(code).catch((e) => 'ERR ' + e.message);
console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1));
await browser.close();
