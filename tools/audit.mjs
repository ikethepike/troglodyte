// Runs game.audit() across several worlds and prints a pass/warn/fail table.
//   SEEDS="1 2 3" node tools/audit.mjs
import { chromium } from 'playwright';
const seeds = (process.env.SEEDS || '1001 2002 3003 4004 5005').split(/\s+/).filter(Boolean);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const tally = {};
for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(`${process.env.URL || 'http://localhost:5199/'}?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 }).catch(() => errs.push('TIMEOUT'));
  await page.evaluate(() => window.game.newGame()).catch((e) => errs.push('start: ' + e.message));
  await page.waitForTimeout(2500);
  const r = await page.evaluate(() => window.game.debug.audit()).catch((e) => [{ check: 'audit', result: 'fail', detail: e.message }]);
  console.log(`\n== seed ${seed}`);
  for (const x of r) {
    const mark = x.result === 'pass' ? '  ok ' : x.result === 'warn' ? ' WARN' : ' FAIL';
    console.log(`${mark}  ${x.check.padEnd(42)} ${x.detail}`);
    (tally[x.check] ||= { pass: 0, warn: 0, fail: 0 })[x.result]++;
  }
  if (errs.length) console.log('  errors:', errs.slice(0, 5).join(' | '));
  await page.close();
}
console.log('\n== summary');
for (const [k, v] of Object.entries(tally)) console.log(`${k.padEnd(42)} pass ${v.pass} warn ${v.warn} fail ${v.fail}`);
await browser.close();
