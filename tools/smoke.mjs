import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
await page.goto(process.env.URL || 'http://localhost:5199/');
const t0 = Date.now();
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 90000 }).catch(() => logs.push('TIMEOUT waiting for title'));
console.log('ready ms', Date.now() - t0);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/t_title.png` });
for (const s of process.argv.slice(2)) {
  const [name, code, wait] = s.split('|');
  try { const r = await page.evaluate(code); if (r !== undefined) console.log(name, '=>', typeof r === 'string' ? r : JSON.stringify(r)); } catch (e) { console.log(name, 'EVAL ERROR', e.message); }
  await page.waitForTimeout(+(wait || 2500));
  await page.screenshot({ path: `${OUT}/${name}.png` });
  const info = await page.evaluate(() => { const g = window.game; return { gpu: g.post.gpuMs?.toFixed(2), calls: g.post.stats?.calls, tris: g.post.stats?.tris, chunks: g.chunks.chunks.size, pos: g.player.pos.toArray().map((v) => +v.toFixed(1)), state: g.state }; });
  console.log(name, JSON.stringify(info));
}
console.log(logs.slice(0, 25).join('\n'));
await browser.close();
