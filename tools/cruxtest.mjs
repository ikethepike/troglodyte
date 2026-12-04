// tools/cruxtest.mjs — the river between: on every seed, is the big river between where you wake and the flag
// stop, and what are the ways over it (fords, the swinging bridge, the railroad's span, the boats)?
// SEEDS="1 2 3 4 5 6 7 8" node tools/cruxtest.mjs
import { launch } from './_launch.mjs';
const seeds = (process.env.SEEDS || '1 2 3 4 5 6 7 8').split(' ');
const browser = await launch();
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
for (const seed of seeds) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}&season=summer`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    const W = WG.W(), s = WG.site('start'), t = WG.site('town');
    // walk the straight line: does it pass through water too deep to wade on the big river?
    let deep = 0; const n = Math.ceil(Math.hypot(t.x - s.x, t.z - s.z) / 4);
    for (let i = 0; i <= n; i++) { const x = s.x + (t.x - s.x) * i / n, z = s.z + (t.z - s.z) * i / n, w = WG.waterAt(x, z); if (w && w.level - WG.height(x, z) > 1.2 && (w.width ?? w.w ?? 30) > 15) deep++; }
    // does the line cross the big river's own channel (any segment of the widest stream)?
    const big = Math.max(...W.segs.map((g) => g.wa || 0)); let cross = 0;
    const X = (ax, az, bx, bz, cx, cz, dx, dz) => { const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (!d) return false; const u = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d, v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d; return u >= 0 && u <= 1 && v >= 0 && v <= 1; };
    const tri = W.segs.reduce((b, g) => ((g.wa || 0) > (b.wa || 0) ? g : b), W.segs[0]).ri; // (the trunk: the river the widest reach belongs to)
    for (const g of W.segs) if (g.ri === tri && X(s.x, s.z, t.x, t.z, g.ax, g.az, g.bx, g.bz)) cross++;
    const kinds = {}; for (const q of W.sites) if (['ford', 'bridge'].includes(q.kind)) kinds[q.kind] = (kinds[q.kind] || 0) + 1;
    return { d: Math.hypot(t.x - s.x, t.z - s.z), deep, cross, kinds, boats: (game.boat?.boats || []).length };
  });
  ok(r.cross % 2 === 1, `seed ${seed}: ${(r.d / 1000).toFixed(1)} km to walk, the big river between (the line crosses its channel ${r.cross}×, ${r.deep} deep samples); ways over: ${JSON.stringify(r.kinds)}, boats ${r.boats}`);
  await page.close();
}
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
