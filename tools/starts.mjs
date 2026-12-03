import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const logs = [];
for (const seed of (process.env.SEEDS || '101,2024,55555,8080,424242').split(',')) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => logs.push(seed + ' PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:5199/?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
  const info = await page.evaluate(() => { game.newGame(); game.ui.hide(); return game.season + ' ' + game.env.kind; });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/start_${seed}.png` });
  console.log(seed, info);
  await page.close();
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
