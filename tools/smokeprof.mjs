// GPU cost of the volumetric wildfire smoke (render/volsmoke.js). Lights a fire on a dry ridge, then
// for three views (a column seen from 160 m, standing inside the plume, a far view) and a few quality
// settings, reads the hardware GPU timer around the smoke pass alone, and the whole frame with the
// smoke on and off. Resolution scaling is held at 1 so the numbers compare.
//   W=1280 H=720 SEED=9009 node tools/smokeprof.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: +(E.W || 1280), height: +(E.H || 720) }, deviceScaleFactor: 1 });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const setup = await page.evaluate(() => new Promise((res) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.6;
  game.adaptResolution = () => {}; game.post.setScale(1);
  const Wd = WG.W(); let best = null, s = 7;
  const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 800; t++) { const x = (R() * 2 - 1) * 1500, z = (R() * 2 - 1) * 1500, k = WG.cellIndex(x, z); if (Wd.tpi[k] > 5 && Wd.moist[k] < 0.45 && WG.forestDensity(x, z) > 0.5 && !WG.waterAt(x, z) && (!best || Wd.tpi[k] > best.t)) best = { x, z, t: Wd.tpi[k] }; }
  game.fire.moisture = () => 0.05; game.player.spawn(best.x + 40, best.z + 30, 0);
  setTimeout(() => { game.fire.ignite(best.x, best.z, true); for (let i = 0; i < 120; i++) game.fire.update(0.5); game.fire.update = () => {}; game.fire.draw(); res({ burning: game.fire.burning.size, x: best.x, z: best.z, timer: !!game.post.timer }); }, 5000);
}));
console.log('fire', JSON.stringify(setup));
const views = {
  column: (c) => { const ux = c.ux, uz = c.uz, D = 160, cx = c.fx - ux * D, cz = c.fz - uz * D, cy = WG.groundAt(cx, cz) + 1.7; return { x: cx, y: cy, z: cz, yaw: Math.atan2(-ux, -uz), pitch: Math.atan2(c.fy + 70 - cy, D) }; },
  inPlume: (c) => { const cx = c.fx + c.wx * 70, cz = c.fz + c.wz * 70, cy = WG.groundAt(cx, cz) + 35; return { x: cx, y: cy, z: cz, yaw: Math.atan2(c.wx, c.wz), pitch: -0.15 }; },
  far: (c) => { const ux = c.ux, uz = c.uz, D = 650, cx = c.fx - ux * D, cz = c.fz - uz * D, cy = WG.groundAt(cx, cz) + 30; return { x: cx, y: cy, z: cz, yaw: Math.atan2(-ux, -uz), pitch: Math.atan2(c.fy + 120 - cy, D) }; },
};
const settings = (E.SETTINGS || '0.5x48 0.5x32 0.35x40 0.25x48').split(' ').map((s) => s.split('x').map(Number));
const rows = [];
for (const [name, fn] of Object.entries(views)) {
  const cam = await page.evaluate((src) => {
    const f = eval(src);
    let fx = 0, fz = 0, fy = 0, n = 0; for (const b of game.fire.burning.values()) { fx += b.x; fz += b.z; fy += b.y; n++; } fx /= n; fz /= n; fy /= n;
    const w = __G.uWind.value, wl = Math.hypot(w.x, w.y) || 1, wx = w.x / wl, wz = w.y / wl;
    const c = f({ fx, fz, fy, ux: wx, uz: wz, wx, wz });
    // (the camera's yaw points where it looks: from the debug camera's convention, looking at -sin/-cos)
    game.player.spawn(c.x, c.z, 0); game.debugCam = c; return c;
  }, fn.toString());
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => game.fire.draw());
  const measure = async (mode) => { await page.evaluate((m) => { game.post.timeSmoke = m === 'smoke'; game.post.gpuMs = -1; }, mode); await page.waitForTimeout(2500); return page.evaluate(() => game.post.gpuMs); };
  for (const [res, steps] of settings) {
    await page.evaluate(([r, s]) => { const v = game.post.smoke; v.res = r; v.steps = s; v.enabled = true; game.post.resize(); game.fire.draw(); }, [res, steps]);
    const smoke = await measure('smoke'), on = await measure('frame');
    // a synchronous benchmark (the timer query is coarse on tile-based GPUs): the pass K times, then a
    // pixel read to wait for the GPU; the same for the whole frame (scene + smoke + ink)
    const bench = await page.evaluate(() => {
      const r = game.renderer, P = game.post, v = P.smoke, px = new Uint16Array(4), K = 60;
      const sync = () => r.readRenderTargetPixels(v.rt, 0, 0, 1, 1, px);
      v.render(r, P.cam, 1); sync();
      let t0 = performance.now(); for (let i = 0; i < K; i++) v.render(r, P.cam, i * 0.016); sync(); const sm = (performance.now() - t0) / K;
      // an empty pass (nothing to march): the fixed cost of a full-screen pass at this size
      const bmin = v.u.uBoxMin.value.clone(), bmax = v.u.uBoxMax.value.clone(); v.u.uBoxMin.value.set(1e6, 1e6, 1e6); v.u.uBoxMax.value.set(1e6 + 1, 1e6 + 1, 1e6 + 1);
      t0 = performance.now(); for (let i = 0; i < K; i++) v.render(r, P.cam, i * 0.016); sync(); const empty = (performance.now() - t0) / K;
      v.u.uBoxMin.value.copy(bmin); v.u.uBoxMax.value.copy(bmax);
      const sc = game.scene, cam = game.camera;
      P.render(sc, cam); sync();
      t0 = performance.now(); for (let i = 0; i < 20; i++) P.render(sc, cam); sync(); const fr = (performance.now() - t0) / 20;
      return { sm, empty, fr };
    });
    const cov = await page.evaluate(() => { const v = game.post.smoke, rt = v.rt, w = rt.width, h = rt.height, buf = new Uint16Array(w * h * 4); game.renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf); let c = 0; for (let i = 0; i < w * h; i++) { const x = buf[i * 4 + 3], e = (x >> 10) & 31; if (e >= 12) c++; } return [c / (w * h), w, h]; });
    rows.push({ view: name, res, steps, timerSmoke: +smoke.toFixed(2), benchSmoke: +bench.sm.toFixed(2), benchEmpty: +bench.empty.toFixed(2), benchFrame: +bench.fr.toFixed(2), cover: +(cov[0] * 100).toFixed(0) + '%', rt: `${cov[1]}x${cov[2]}` });
  }
  // A/B: whole frames with the smoke on and off, alternated so clocks and thermals hit both alike
  const ab = await page.evaluate(([r0, s0]) => {
    const r = game.renderer, P = game.post, v = P.smoke, px = new Uint16Array(4), sync = () => r.readRenderTargetPixels(P.rt, 0, 0, 1, 1, px);
    v.res = r0; v.steps = s0; P.resize();
    const run = (on) => { v.enabled = on; if (on) game.fire.draw(); else v.active = false; P.render(game.scene, game.camera); sync(); const t0 = performance.now(); for (let i = 0; i < 30; i++) P.render(game.scene, game.camera); sync(); return (performance.now() - t0) / 30; };
    const A = [], B = []; for (let k = 0; k < 7; k++) { A.push(run(true)); B.push(run(false)); }
    const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
    return { on: med(A), off: med(B) };
  }, settings[0]);
  rows.push({ view: name, res: settings[0][0], steps: 'A/B', benchFrame: +ab.on.toFixed(2), benchSmoke: +(ab.on - ab.off).toFixed(2), benchEmpty: +ab.off.toFixed(2) });
  await page.evaluate(() => { game.post.smoke.enabled = false; game.post.smoke.active = false; });
  const offB = await page.evaluate(() => { const r = game.renderer, P = game.post, px = new Uint16Array(4), sync = () => r.readRenderTargetPixels(P.smoke.rt, 0, 0, 1, 1, px); P.render(game.scene, game.camera); sync(); const t0 = performance.now(); for (let i = 0; i < 20; i++) P.render(game.scene, game.camera); sync(); return (performance.now() - t0) / 20; });
  rows.push({ view: name, res: '-', steps: 'off', benchFrame: +offB.toFixed(2) });
  if (E.OUT) { await page.evaluate(() => { game.post.smoke.enabled = true; game.fire.draw(); }); await page.waitForTimeout(800); await page.screenshot({ path: `${E.OUT}/smokeprof_${name}.png` }); }
}
console.table(rows);
console.log(logs.join('\n') || 'no errors');
await browser.close();
