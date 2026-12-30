import { launch } from './_launch.mjs';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=4242&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.waitForTimeout(3000);
console.log(await page.evaluate(() => {
  // (florapool.js: what is drawn from here, kind by kind and model by model, and what is drawn again into the shadow map)
  const tri = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3, P = game.chunks.pool, rows = [];
  let tot = 0;
  for (const [w, map] of [['', P.lists], [' shadow', P.casts]]) for (const L of map.values()) if (L.n) { const tr = tri(L.geo); rows.push([L.key + w, L.n, tr, L.n * tr]); tot += L.n * tr; }
  rows.sort((a, b) => b[3] - a[3]);
  return 'plants drawn, tris ' + (tot / 1e6).toFixed(2) + 'M\n' + rows.slice(0, 30).map((r) => r[0].padEnd(20) + String(r[1]).padStart(6) + ' x ' + String(r[2]).padStart(6) + ' = ' + (r[3] / 1e6).toFixed(2) + 'M').join('\n');
}));
await browser.close();
