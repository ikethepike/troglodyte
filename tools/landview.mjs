// Photograph landforms at eye height: KIND=cliff (the steepest layered-rock faces), gorge (where the
// big river runs deepest below its valley sides), shoal (the big river's ledge rapids). Reports how
// steep and how high the drawn ground stands at each.
//   SEED=9009 KIND=cliff N=3 OUT=dir TAG=before node tools/landview.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, KIND = E.KIND || 'cliff', N = +(E.N || 3), TAG = E.TAG || '';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
if (E.HIDE) await page.addInitScript((h) => { window.__HIDE = h; }, E.HIDE);
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const spots = await page.evaluate(([KIND, N]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget?.('clear'); Object.assign(game.env.weather, game.env.target);
  const W = WG.W(), out = []; let s = 5; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const far = (x, z) => out.every((o) => Math.hypot(o.x - x, o.z - z) > 400);
  if (KIND === 'cliff') {
    // the biggest rise over 6 m in layered rock, away from water and settlements
    const c = [];
    for (let t = 0; t < 20000; t++) {
      const x = (R() * 2 - 1) * 1900, z = (R() * 2 - 1) * 1900;
      if (WG.rockAt(x, z, WG.height(x, z)) === 3 || WG.nearestWaterDist(x, z) < 30 || W.sites.some((q) => Math.hypot(q.x - x, q.z - z) < 90)) continue;
      const a = R() * 6.283, h0 = WG.height(x, z), h1 = WG.height(x + Math.cos(a) * 6, z + Math.sin(a) * 6);
      c.push({ x, z, a: h1 > h0 ? a : a + Math.PI, rise: Math.abs(h1 - h0) });
    }
    c.sort((p, q) => q.rise - p.rise);
    for (const p of c) { if (out.length >= N) break; if (far(p.x, p.z)) out.push(p); }
  } else {
    const wid = (r) => Math.max(...r.map((p) => p.w)), trunk = W.rivers.reduce((b, r) => (!b || wid(r) > wid(b) ? r : b), null); // (the big river: the widest)
    const c = [];
    for (let i = 20; i < trunk.length - 20; i += 4) {
      const p = trunk[i], q = trunk[i + 2], tl = Math.hypot(q.x - p.x, q.z - p.z) || 1, nx = -(q.z - p.z) / tl, nz = (q.x - p.x) / tl;
      if (Math.abs(p.x) > 1900 || Math.abs(p.z) > 1900) continue;
      if (KIND === 'shoal') { if (p.shoal) c.push({ x: p.x, z: p.z, nx, nz, w: p.w, v: 1, a: Math.atan2(q.z - p.z, q.x - p.x) }); continue; }
      const wall = Math.min(WG.height(p.x + nx * (p.w + 40), p.z + nz * (p.w + 40)), WG.height(p.x - nx * (p.w + 40), p.z - nz * (p.w + 40))) - p.lvl;
      c.push({ x: p.x, z: p.z, nx, nz, w: p.w, v: wall });
    }
    // (and every stream's gorges: below each fall, in the water gap)
    if (KIND === 'gorge') { c.length = 0; for (const r of W.rivers) for (let i = 2; i < r.length - 2; i += 3) { const p = r[i], q = r[i + 2]; if ((p.gorge || 0) < 0.5 || (W.plunges || []).some((P) => Math.hypot(P.x - p.x, P.z - p.z) < 45)) continue; const tl = Math.hypot(q.x - p.x, q.z - p.z) || 1; c.push({ x: p.x, z: p.z, nx: -(q.z - p.z) / tl, nz: (q.x - p.x) / tl, tx: (q.x - p.x) / tl, tz: (q.z - p.z) / tl, w: p.w, v: (p.gorge || 0) * 2 + Math.min(30, Math.max(WG.height(p.x + -(q.z - p.z) / tl * (p.w + 12), p.z + (q.x - p.x) / tl * (p.w + 12)), 0) - p.lvl) }); }
    }
    c.sort((p, q) => q.v - p.v);
    for (const p of c) { if (out.length >= N) break; if (far(p.x, p.z)) out.push(p); }
  }
  return out;
}, [KIND, N]);
let k = 0;
for (const p of spots) {
  const info = await page.evaluate(([KIND, p]) => {
    let cx, cz, cy, tx, tz, ty;
    if (KIND === 'cliff') { const D = +(window.__CD || 90), H = (x, z) => WG.height(x, z), gx = H(p.x + 8, p.z) - H(p.x - 8, p.z), gz = H(p.x, p.z + 8) - H(p.x, p.z - 8), gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl; // (square to the face: up its slope)
      cx = p.x - ux * D; cz = p.z - uz * D; tx = p.x + ux * 3; tz = p.z + uz * 3; cy = Math.max(WG.groundAt(cx, cz) + 1.7, WG.height(p.x, p.z) - 4); ty = WG.height(p.x, p.z); }
    else if (KIND === 'gorge') { cx = p.x + p.nx * (p.w * 0.5 + 0.8); cz = p.z + p.nz * (p.w * 0.5 + 0.8); cy = Math.max(WG.groundAt(cx, cz), WG.waterAt(cx, cz)?.level ?? -1e9) + 1.7; tx = p.x - p.tx * 40; tz = p.z - p.tz * 40; ty = cy + 9; }
    else { cx = p.x + p.nx * (p.w + 6); cz = p.z + p.nz * (p.w + 6); cy = WG.groundAt(cx, cz) + 1.7; tx = p.x - p.nx * 4; tz = p.z - p.nz * 4; ty = WG.waterAt(p.x, p.z)?.level ?? cy - 2; }
    game.player.spawn(cx, cz, 0); __G.uHideR.value = KIND === 'gorge' ? 20 : KIND === 'cliff' ? +(window.__HIDE || 50) : 12;
    const d = Math.hypot(tx - cx, tz - cz);
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - tx, cz - tz), pitch: Math.atan2(ty - cy, d) };
    // the drawn ground's steepest pitch along the view line near the target, and the rise it makes
    let steep = 0; for (let t = 0.6; t < 1.25; t += 0.02) { const ax = cx + (tx - cx) * t, az = cz + (tz - cz) * t, bx = cx + (tx - cx) * (t + 0.02), bz = cz + (tz - cz) * (t + 0.02); steep = Math.max(steep, Math.abs(WG.groundAt(bx, bz) - WG.groundAt(ax, az)) / (d * 0.02)); }
    return { at: `${p.x | 0},${p.z | 0}`, steepestDeg: +(Math.atan(steep) * 57.3).toFixed(0), rock: ['sandstone', 'shale', 'limestone', 'crystalline'][WG.rockAt(p.x, p.z, WG.height(p.x, p.z))] };
  }, [KIND, p]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (E.OUT) await page.screenshot({ path: `${E.OUT}/land_${KIND}${TAG}_${k}.png` });
  console.log(KIND, k, JSON.stringify(info)); k++;
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
