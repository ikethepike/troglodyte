// tools/farview.mjs — the far range as you see it: from a fire tower or a rock overlook, down its longest view, to the bare
// eye and through each power of the field glasses, with nothing else on the screen. For judging render/farland.js.
// RAIN=0..1, FOG=0..1; BURN=1: the hillside in the middle of the view burnt over.
// PORT=5199 SEED=4242 SEASON=autumn TIME=0.4 ZOOMS=1,4,10 W=720 H=450 OUT=dir TAG=name node tools/farview.mjs
import { open } from './_page.mjs';
const E = process.env, OUT = E.OUT || '.', TAG = E.TAG || 'far';
const { browser, page, logs } = await open(`seed=${E.SEED || 4242}&season=${E.SEASON || 'autumn'}`, { frames: true, w: +(E.W || 720), h: +(E.H || 450) });
await page.addStyleTag({ content: '#hud, #clickToPlay, #panel, .screen { display: none !important; }' });
const at = await page.evaluate(async ([time, rain, fog, burn]) => {
  const { W, height } = await import('/src/world/worldgen.js'), g = game, P = g.player;
  g.newGame(); g.ui.hide(); g.locked = true; g.settings.glance = false; g.env.time = time; g.env.holdYear = true; g.env.nextWeather = 1e9; g.eventT = 1e9; Object.assign(g.env.weather, { fog, rain, storm: 0, wind: 0.2 });
  // the high place and the way with the most far ground in plain sight
  let best = null;
  for (const s of W.sites) if (s.kind === 'lookout' || s.kind === 'overlook') for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2; let n = 0, top = -1e9; const ey = height(s.x, s.z) + 14;
    for (let d = 40; d < 4000; d += 16) { const x = s.x - Math.sin(a) * d, z = s.z - Math.cos(a) * d; if (Math.max(Math.abs(x), Math.abs(z)) > WG.HALF - 8) break; const t = (height(x, z) + 14 - ey) / d; if (t > top) { top = t; if (d > 500) n++; } }
    if (!best || n > best.n) best = { x: s.x, z: s.z, a, n, kind: s.kind };
  }
  P.spawn(best.x, best.z, best.a); P.pitch = -0.05; g.hideVM = true;
  const u = P.update.bind(P); P.update = (d, i) => { u(d, i); P.pos.x = best.x; P.pos.z = best.z; g.camera.position.y += 14; g.camera.rotation.set(-0.05, best.a, 0, 'YXZ'); g.camera.updateMatrixWorld(true); };
  g.zoomTo = 1; g.hotbar.update = () => { g.camera.fov = 2 * Math.atan(Math.tan(37 * Math.PI / 180) / g.zoomTo) * 180 / Math.PI; g.camera.updateProjectionMatrix(); };
  g.adaptResolution = () => {}; g.post.scale = 1; g.post.resize?.(innerWidth, innerHeight, 1); // (drawn whole, however slow)
  // (written into the far range's own map of the land, a disc 200 m across)
  if (burn) { const d = 700, cx = best.x - Math.sin(best.a) * d, cz = best.z - Math.cos(best.a) * d, L = g.far.land; for (let j = 0; j < WG.GRID; j++) for (let i = 0; i < WG.GRID; i++) if (Math.hypot(i * 8 - 2044 - cx, j * 8 - 2044 - cz) < 100) L[(j * WG.GRID + i) * 4 + 3] = 128; g.far.landTex.needsUpdate = true; g.far.woods.dirty = true; g.far.fireVer = g.fire?.ver; }
  return best;
}, [+(E.TIME || 0.4), +(E.RAIN || 0), +(E.FOG || 0), !!E.BURN]);
console.log(`from a ${at.kind} at ${at.x | 0}, ${at.z | 0}`);
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95, null, { timeout: 25000 }).catch(() => {});
const frames = (n) => page.evaluate((n) => new Promise((ok) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : ok()); f(); }), n); // (frames, not seconds: with no GPU one can take a second)
for (const z of (E.ZOOMS || '1,4,10').split(',')) { await page.evaluate((z) => { game.zoomTo = +z; }, z); await frames(5); console.log(`×${z}: ${await page.evaluate(() => `${game.far.woods.n} trees out to ${game.far.woods.U.uReach.value | 0} m, chunks to ${game.far.U.uFarR.value | 0}`)}`); await page.screenshot({ path: `${OUT}/${TAG}_${z}.png` }); }
// what looking for the trees costs, turning right round; and a frame with them and without
console.log(await page.evaluate(async () => {
  const w = game.far.woods, px = game.far.U.uPx.value, T = []; for (let i = 0; i < 40; i++) { w.dirty = true; const t = performance.now(); w.update(px, true); T.push(performance.now() - t); } T.sort((a, b) => a - b);
  const time = async (on) => { const u = w.update; if (!on) w.update = () => { w.mesh.visible = false; }; const f = () => new Promise(requestAnimationFrame); await f(); await f(); const t = performance.now(); for (let i = 0; i < 6; i++) await f(); const ms = (performance.now() - t) / 6; w.update = u; return ms; };
  const a = await time(true), b = await time(false); return `placing them: ${T[20].toFixed(1)} ms (worst ${T[39].toFixed(1)}); a frame with ${a.toFixed(0)} ms, without ${b.toFixed(0)}`;
}));
if (logs.length) console.log(logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(logs.length ? 1 : 0);
