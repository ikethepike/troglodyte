// The water up close: a steep creek (riffles and rapids), the big river from its bank, a slow pool,
// a confluence. Eye height on the bank, looking along the water.
//   SEED=9009 SEASON=summer OUT=dir node tools/waterview.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const spots = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const W = WG.W(), out = {};
  const ok = (p) => Math.abs(p.x) < 1800 && Math.abs(p.z) < 1800 && !p.fall && !p.pool;
  let best = null;
  for (const [ri, r] of W.rivers.entries()) for (let i = 3; i < r.length - 3; i++) { const p = r[i]; if (!ok(p) || p.w < 2 || p.w > 6 || p.steep > 0.12 || r[i + 1].fall || r[i - 1].fall) continue; if (!best || p.steep > best.p.steep) best = { ri, i, p }; }
  out.rapids = best;
  const trunk = W.rivers.reduce((b, r) => (Math.max(...r.map((p) => p.w)) > (b ? Math.max(...b.map((p) => p.w)) : 0) ? r : b), null);
  const ti = W.rivers.indexOf(trunk); out.river = { ri: ti, i: (trunk.length * 0.45) | 0 };
  let conf = null; for (const [ri, r] of W.rivers.entries()) { if (r === trunk) continue; const e = r[r.length - 1]; if (r.length > 40 && Math.max(...r.map((p) => p.w)) > 3 && Math.abs(e.x) < 1800 && Math.abs(e.z) < 1800) { conf = { ri, i: r.length - 1 }; break; } }
  out.confluence = conf;
  return out;
});
console.log(JSON.stringify({ rapids: spots.rapids && { steep: +spots.rapids.p.steep.toFixed(3), w: +spots.rapids.p.w.toFixed(1) }, river: spots.river, confluence: spots.confluence }));
for (const name of ['rapids', 'river', 'confluence']) {
  const s = spots[name]; if (!s) continue;
  await page.evaluate(([ri, i, name]) => {
    const r = WG.W().rivers[ri], p = r[i], q = r[Math.max(0, i - 4)], l = Math.hypot(p.x - q.x, p.z - q.z) || 1, tx = (p.x - q.x) / l, tz = (p.z - q.z) / l;
    const off = p.w + (name === 'confluence' ? 20 : 4), back = name === 'confluence' ? 26 : 10;
    const cx = q.x - tz * off - tx * back, cz = q.z + tx * off - tz * back;
    const lx = p.x + tx * 10, lz = p.z + tz * 10;
    game.player.spawn(cx, cz, 0);
    const cy = Math.max(WG.groundAt(cx, cz), p.lvl) + (name === 'confluence' ? 16 : 4.5);
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - lx, cz - lz), pitch: Math.atan2(p.lvl - cy, Math.hypot(lx - cx, lz - cz)) * 0.9 };
  }, [s.ri, s.i, name]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  // (an inspection shot: the trees between the camera and the water are left out)
  if (E.NOTREES !== '0') await page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); });
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${E.OUT}/water_${name}.png` });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
