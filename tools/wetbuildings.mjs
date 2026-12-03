// Every building footprint (rooms and solid structures) against the water: is the game's water, or
// the drawn water, above its ground anywhere on it? At normal flow, and in a moderate flood.
//   SEEDS="9009 1001" node tools/wetbuildings.mjs
import { chromium } from 'playwright';
const seeds = (process.env.SEEDS || '9009').split(/\s+/);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  await page.goto(`http://localhost:5199/?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    const g = game, W = WG.W(), out = [];
    const feet = g.indoors.map((f) => ({ ...f, room: true }));
    for (const a of g.colliders.map.values()) for (const c of a) if (c.box && c.hx > 0.8 && c.hz > 0.8 && !c.cross && !(WG.W().falls || []).some((f) => Math.hypot(f.x - c.x, f.z - c.z) < 14)) feet.push(c); // (not the rock ledges at the falls)
    const seen = new Set();
    for (const F of [{ fast: 0, slow: 0 }, { fast: 0.6, slow: 0.5 }]) {
      W.flood = F;
      for (const f of feet) {
        const key = `${f.x | 0},${f.z | 0}`;
        for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const lx = a * f.hx * 0.9, lz = b * f.hz * 0.9, x = f.x + lx * f.ca - lz * f.sa, z = f.z + lx * f.sa + lz * f.ca;
          const w = WG.waterAt(x, z), gr = WG.groundAt(x, z);
          if (w && w.level > gr + 0.15) {
            if (seen.has(key + F.slow)) break; seen.add(key + F.slow);
            const s = W.sites.map((q) => [Math.hypot(q.x - x, q.z - z), q.kind]).sort((p, q) => p[0] - q[0])[0];
            out.push({ at: [x | 0, z | 0], deep: +(w.level - gr).toFixed(2), flood: F.slow > 0, src: w.lake ? 'lake' : w.quarry ? 'quarry' : `ri${w.ri}${w.flood ? ' spill' : ''}`, site: `${s[1]}@${s[0] | 0}`, room: !!f.room });
            break;
          }
        }
      }
    }
    W.flood = { fast: 0, slow: 0 };
    return { n: feet.length, out };
  });
  const normal = r.out.filter((o) => !o.flood), flood = r.out.filter((o) => o.flood);
  console.log(`== seed ${seed}: ${r.n} footprints; ${normal.length} wet at normal flow, ${flood.length} in a moderate flood`);
  for (const o of normal.slice(0, 12)) console.log('  normal', JSON.stringify(o));
  for (const o of flood.slice(0, 6)) console.log('  flood ', JSON.stringify(o));
  await page.close();
}
await browser.close();
