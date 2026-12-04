// tools/propview.mjs — close-ups of things lying on sloped ground, looked at along the contour (so the slope runs
// across the picture and any air under a stick or a log shows against the ground behind it). For each type, the
// instances on the steepest ground near a few spots; the camera a few body-lengths off at knee to eye height.
//   PORT=5321 SEED=9009 OUT=dir TYPES=sticks,log,rock N=2 node tools/propview.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT || '.', SEED = process.env.SEED || 9009, PORT = process.env.PORT || 5199, N = +(process.env.N || 2), TAG = process.env.TAG || '';
const TYPES = (process.env.TYPES || 'sticks,stone,log,branchfall,moss,rock,outcrop,stump').split(',');
const DIST = { sticks: 1.6, stone: 1.2, log: 5.5, branchfall: 2.6, moss: 3, rock: 4, mrock: 4, outcrop: 7, stump: 2.6, oldstump: 4, windthrow: 9, tornlog: 4.5, pebbles: 1.8, crawstone: 1.4 };
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${PORT}/?seed=${SEED}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); });
const spots = process.env.SPOTS ? JSON.parse(process.env.SPOTS) : [[-1500, 1262], [-512, 756], [-215, -615], [688, 98]];
for (const t of TYPES) {
  const found = [];
  for (const [sx, sz] of process.env.AT ? [] : spots) {
    await page.evaluate(([x, z]) => { game.player.spawn(x, z, 0); game.chunks.update(x, z); }, [sx, sz]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
    const c = await page.evaluate(([t, sx, sz]) => {
      const g = WG.groundAt, out = [];
      for (const c of game.chunks.chunks.values()) { const it = c.data?.inst?.[t]; if (!it) continue;
        for (let o = 0; o < it.m.length; o += 16) { const x = it.m[o + 12], z = it.m[o + 14]; if (it.m[o + 15] === 0 || Math.hypot(x - sx, z - sz) > 45 || WG.waterAt(x, z)) continue;
          const gx = (g(x + 1, z) - g(x - 1, z)) / 2, gz = (g(x, z + 1) - g(x, z - 1)) / 2, sl = Math.hypot(gx, gz); if (sl < 0.3 || sl > 1.1) continue;
          out.push({ x, z, sl, gx, gz }); } }
      return out.sort((a, b) => b.sl - a.sl).slice(0, 3);
    }, [t, sx, sz]);
    found.push(...c.map((q) => ({ ...q, sx, sz })));
  }
  found.sort((a, b) => b.sl - a.sl);
  const pick = []; if (process.env.AT) { for (const q of process.env.AT.split(';')) { const [x, z] = q.split(',').map(Number); const sl = await page.evaluate(([x, z]) => { const g = WG.groundAt, gx = (g(x + 1, z) - g(x - 1, z)) / 2, gz = (g(x, z + 1) - g(x, z - 1)) / 2; return { gx, gz, sl: Math.hypot(gx, gz) || 1 }; }, [x, z]); pick.push({ x, z, ...sl }); } found.length = 0; }
  for (const f of found) if (pick.every((p) => Math.hypot(p.x - f.x, p.z - f.z) > 20)) { pick.push(f); if (pick.length >= N) break; }
  for (let k = 0; k < pick.length; k++) {
    const f = pick[k], D = DIST[t] || 3;
    await page.evaluate(([f]) => { game.player.spawn(f.x + 3, f.z + 3, 0); game.chunks.update(f.x, f.z); }, [f]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
    await page.evaluate(([f, D]) => {
      // along the contour, from whichever side has the clearer view
      const ux = -f.gz / f.sl, uz = f.gx / f.sl;
      let best = null;
      for (const sd of [1, -1]) { const cx = f.x + ux * D * sd, cz = f.z + uz * D * sd; let blk = 0; game.colliders.query(cx, cz, 1.2, (q) => { if (q.kind === 0 && !q.rock) blk++; }); if (!best || blk < best.blk) best = { cx, cz, blk }; }
      const gy = WG.groundAt(best.cx, best.cz), ty = WG.groundAt(f.x, f.z), y = Math.max(gy, ty) + 0.25 + D * 0.12;
      game.debugCam = { x: best.cx, y, z: best.cz, yaw: Math.atan2(-(f.x - best.cx), -(f.z - best.cz)), pitch: Math.atan2(ty + 0.1 - y, D) };
      game.player.spawn(best.cx + ux * 30, best.cz + uz * 30, 0); // (out of the picture)
      game.player.pos.set(best.cx + 40, -500, best.cz + 40);
    }, [f, D]);
    await page.waitForTimeout(2200);
    await page.evaluate(() => document.querySelectorAll('body > *:not(canvas#c)').forEach((e) => (e.style.visibility = 'hidden'))); // (the picture, not the HUD)
    const name = `${OUT}/prop_${t}_${SEED}_${k}${TAG}.png`;
    await page.screenshot({ path: name });
    console.log(name, `slope ${f.sl.toFixed(2)} at ${f.x.toFixed(1)},${f.z.toFixed(1)}`);
  }
}
if (errs.length) console.log('errors:', errs.slice(0, 5));
await browser.close();
