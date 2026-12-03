// Floating or buried buildings: for every walkable floor that isn't a creek crossing (house and
// porch floors, decks, platforms), the gap between it and the drawn ground under its corners.
//   SEEDS="9009 1001" node tools/houses.mjs
import { chromium } from 'playwright';
const seeds = (process.env.SEEDS || '9009').split(/\s+/);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  await page.goto(`http://localhost:5199/?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    const g = game, out = [];
    for (const f of g.floors) {
      if (f.cross) continue;
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([a, b]) => { const lx = a * f.hx, lz = b * f.hz; return [f.x + lx * f.ca - lz * f.sa, f.z + lx * f.sa + lz * f.ca]; });
      const gs = corners.map(([x, z]) => WG.groundAt(x, z));
      const gap = f.y - Math.min(...gs), buried = Math.max(...gs) - f.y;
      const site = WG.W().sites.map((s) => [Math.hypot(s.x - f.x, s.z - f.z), s]).sort((a, b) => a[0] - b[0])[0];
      out.push({ at: [f.x | 0, f.z | 0], size: [+(f.hx * 2).toFixed(1), +(f.hz * 2).toFixed(1)], gap: +gap.toFixed(2), buried: +buried.toFixed(2), site: `${site[1].kind}@${site[0] | 0}`, onPad: site[0] < (WG.W().pads.find((p) => p.x === site[1].x && p.z === site[1].z)?.r ?? 0) });
    }
    return out;
  });
  const bad = r.filter((f) => f.gap > 0.9).sort((a, b) => b.gap - a.gap);
  const buried = r.filter((f) => f.buried > 0.35);
  console.log(`== seed ${seed}: ${r.length} floors; ${bad.length} stand > 0.9 m above the ground at a corner; ${buried.length} have ground poking through`);
  for (const b of bad.slice(0, 12)) console.log('  high', JSON.stringify(b));
  for (const b of buried.slice(0, 6)) console.log('  buried', JSON.stringify(b));
  await page.close();
}
await browser.close();
