import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
await page.goto(`http://localhost:5199/?seed=4242&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.waitForTimeout(3000);
console.log(await page.evaluate(() => {
  const F = game.flora, tri = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const rows = [];
  const cnt = {};
  for (const b of game.chunks.blocks.values()) for (const m of b.meshes) { const k = m.userData.type + '|' + (m.geometry === F.near[m.userData.type] ? 'near' : m.geometry === F.lod1[m.userData.type] ? 'lod1' : 'other'); cnt[k] = (cnt[k] || 0) + m.count; }
  for (const c of game.chunks.chunks.values()) for (const m of c.detail || []) { const k = m.userData.type + '|detail'; cnt[k] = (cnt[k] || 0) + m.count; }
  let tot = 0;
  for (const k in cnt) { const [t, l] = k.split('|'); const g = l === 'lod1' ? F.lod1[t] : (F.near[t] || F.far[t]); const tr = g ? tri(g) : 0; rows.push([k, cnt[k], tr, cnt[k] * tr]); tot += cnt[k] * tr; }
  rows.sort((a, b) => b[3] - a[3]);
  return 'total loaded tris ' + (tot / 1e6).toFixed(1) + 'M\n' + rows.slice(0, 30).map((r) => r[0].padEnd(20) + String(r[1]).padStart(6) + ' x ' + String(r[2]).padStart(6) + ' = ' + (r[3] / 1e6).toFixed(2) + 'M').join('\n');
}));
await browser.close();
