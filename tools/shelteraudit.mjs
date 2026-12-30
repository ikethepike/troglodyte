// Rock shelters: how the drawn cap and the boulders fallen from its lip sit on the ground. For each
// shelter, the gap between the ground and the cap's underside across its footprint (where the hill
// should hold it up), and the gap under each fallen block's lowest point.
//   SEEDS=9009,1234 node tools/shelteraudit.mjs
import { launch } from './_launch.mjs';
const SEEDS = (process.env.SEEDS || '9009,1234,777,4242').split(',');
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
for (const SEED of SEEDS) {
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    const W = WG.W(), out = [];
    for (const C of W.shelters || []) {
      const yaw = Math.atan2(-C.ux, -C.uz), c = Math.cos(yaw), s = Math.sin(yaw);
      const w = (lx, lz) => [C.x + lx * c + lz * s, C.z - lx * s + lz * c];
      const g = (lx, lz) => WG.groundAt(...w(lx, lz)) - C.floor;
      // ground along the centre line, from out front (lz +8) to deep in the hill (lz -10)
      const line = []; for (let lz = 8; lz >= -10; lz -= 2) line.push(+g(0, lz).toFixed(1));
      // the fallen-block band in front of the lip
      let lo = 1e9, hi = -1e9; for (let lx = -5; lx <= 5; lx += 1) for (let lz = 2.5; lz <= 5.5; lz += 0.5) { const v = g(lx, lz); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      // the cap's back half: does the hill reach its underside (3.4 above floor) anywhere?
      let backMax = -1e9; for (let lx = -6; lx <= 6; lx += 1) for (let lz = -8; lz <= -5; lz += 0.5) backMax = Math.max(backMax, g(lx, lz));
      // daylight: points of the cap's footprint, outside the hollow and back from the lip, where the ground
      // falls short of the cap's underside (3.4 m over the floor) — a slab with air under it
      let day = 0, tot = 0; for (let lx = -6.5; lx <= 6.5; lx += 0.5) for (let lz = -8; lz <= 0; lz += 0.5) { if (Math.abs(lx) < 5.5 && lz > -5) continue; tot++; if (g(lx, lz) < 3.0) day++; }
      // the drop in front of the lip: steepest fall (m per m) over the first 6 m out from the floor
      let drop = 0; for (let lx = -4; lx <= 4; lx += 1) for (let lz = 2; lz <= 8; lz += 1) drop = Math.max(drop, g(lx, lz - 1) - g(lx, lz));
      out.push({ x: C.x | 0, z: C.z | 0, line, blockBand: [+lo.toFixed(1), +hi.toFixed(1)], backMax: +backMax.toFixed(1), daylight: day + '/' + tot, frontDrop: +drop.toFixed(2) });
    }
    return out;
  });
  console.log('seed', SEED); for (const o of r) console.log(' ', JSON.stringify(o));
}
await browser.close();
