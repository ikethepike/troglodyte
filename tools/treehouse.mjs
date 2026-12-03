// Trees growing through walls: visits every building in a world, lets its chunks load, and lists tree
// trunks standing inside a building's footprint (box colliders and interiors), by site.
//   SEEDS="9009 1001" node tools/treehouse.mjs
import { chromium } from 'playwright';
const seeds = (process.env.SEEDS || '9009').split(/\s+/);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:5199/?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; });
  const sites = await page.evaluate(() => WG.W().sites.filter((s) => ['homestead', 'shack', 'mill', 'town', 'ghosttown', 'camp', 'lookout', 'still', 'start', 'beaver', 'quarry'].includes(s.kind)).map((s) => ({ kind: s.kind, x: s.x, z: s.z })));
  const bad = [];
  for (const s of sites) {
    await page.evaluate((s) => game.player.spawn(s.x + 2, s.z + 2, 0), s);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(400);
    const r = await page.evaluate((s) => {
      const g = game, trees = [], boxes = [];
      for (const a of g.colliders.map.values()) for (const c of a) {
        if (Math.hypot(c.x - s.x, c.z - s.z) > 70) continue;
        if (c.box) boxes.push(c); else if (c.nat && c.kind === 0 && !c.drowned && c.r > 0.12 && c.r < 1.3) trees.push(c);
      }
      const inBox = (b, x, z, m) => { const dx = x - b.x, dz = z - b.z, lx = dx * b.ca + dz * b.sa, lz = -dx * b.sa + dz * b.ca; return Math.abs(lx) <= b.hx + m && Math.abs(lz) <= b.hz + m; };
      const hits = [];
      for (const t of trees) {
        // a trunk inside a room, or overlapping a wall or solid structure
        const room = g.inside(g.indoors, t.x, t.z);
        const box = boxes.find((b) => b.hx > 0.3 && b.hz > 0.3 && inBox(b, t.x, t.z, t.r * 0.5));
        if (room || box) hits.push([+t.x.toFixed(1), +t.z.toFixed(1), +t.r.toFixed(2), room ? 'in room' : 'in structure']);
      }
      return { trees: trees.length, boxes: boxes.length, hits };
    }, s);
    if (r.hits.length) bad.push({ site: `${s.kind}@${s.x | 0},${s.z | 0}`, n: r.hits.length, ex: r.hits.slice(0, 3) });
  }
  console.log(`== seed ${seed}: ${sites.length} sites, ${bad.length} with trees through structures`);
  for (const b of bad) console.log('  ', JSON.stringify(b));
  if (logs.length) console.log(logs.join('\n'));
  await page.close();
}
await browser.close();
