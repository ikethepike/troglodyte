// stand at a site, look out (Q), print what was learned, screenshot the map
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; });
await page.waitForTimeout(1500);
for (const kind of (process.env.SITES || 'start,overlook,lookout').split(',')) {
  const r = await page.evaluate(async (k) => {
    const s = WG.W().sites.find((q) => q.kind === k); if (!s) return 'no ' + k;
    game.player.spawn(s.x + 1, s.z + 1, 0);
    const t0 = performance.now();
    const v = game.nav.survey(WG.height(s.x, s.z) + (k === 'lookout' ? 15.7 : 1.7));
    return k + ': ' + (performance.now() - t0).toFixed(0) + 'ms, ' + v.area.toFixed(2) + ' km² new, found ' + v.found.map((f) => f.kind).join(',') + ' | ' + v.lines.join(' / ');
  }, kind);
  console.log(r);
}
await page.evaluate(() => { game.unlock?.(); game.ui.openMap(); });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/map.png` });
console.log(logs.join('\n') || 'no errors');
await browser.close();
