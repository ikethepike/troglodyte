// node evalpage.mjs SEED 'code' — loads a world, starts, evals code, prints JSON
import { chromium } from 'playwright';
const [seed, code] = process.argv.slice(2);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:5199/?seed=${seed}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => window.game.newGame());
await page.waitForTimeout(1500);
const r = await page.evaluate(code).catch((e) => 'ERR ' + e.message);
console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1));
await browser.close();
