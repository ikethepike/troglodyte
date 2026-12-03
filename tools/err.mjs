import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type()==='warning') console.log(m.type(), m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 6).join('\n')));
await page.goto('http://localhost:5199/');
await page.waitForTimeout(8000);
console.log(await page.evaluate(() => window.game ? window.game.state : 'no game'));
await browser.close();
