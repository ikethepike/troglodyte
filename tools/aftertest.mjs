// The forest changing: a gale is forced and a tree is photographed going over (frames along its fall);
// then a flood is forced up and let down, and the drift it leaves is found and photographed.
//   SEED=9009 OUT=dir node tools/aftertest.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate((top) => { window.__TOP = top; game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); game.godMode = true; game.env.time = 0.45; }, !!E.TOP);
const settle = async () => { await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {}); await page.waitForTimeout(800); };
await settle();
// ---- a tree blown down, seen from the side
const ev = await page.evaluate(() => {
  const A = game.aftermath; game.env.weather.wind = 1.2;
  A.blowDown();
  const e = A.fallen.at(-1); if (!e) return null;
  // (from whichever side has the clearest view of the fall)
  let sd = 1, bs = 1e9; for (const s of [-1, 1]) { let n = 0; for (let t = 2; t < 18; t += 1) game.colliders.query(e.x + e.fx * 5 - e.fz * t * s, e.z + e.fz * 5 + e.fx * t * s, 0.8, (c) => { if (c.kind === 0) n++; }); if (n < bs) { bs = n; sd = s; } }
  const sx = e.x + e.fx * 5 - e.fz * 18 * sd, sz = e.z + e.fz * 5 + e.fx * 18 * sd, cy = game.groundY(sx, sz) + (window.__TOP ? 26 : 3);
  game.player.spawn(sx + 2, sz, 0);
  game.debugCam = { x: sx, y: cy, z: sz, yaw: Math.atan2(sx - (e.x + e.fx * 6), sz - (e.z + e.fz * 6)), pitch: Math.atan2(e.y + 3 - cy, 22) };
  return { t: e.t, x: e.x | 0, z: e.z | 0, th: +e.th.toFixed(2) };
});
console.log('fell', JSON.stringify(ev));
if (E.SOLO) await page.evaluate(() => { game.chunks.pool.without = /^(?!wrack|logjam)/; game.chunks.pool.touch(); });
for (let k = 0; k < 6; k++) { await page.screenshot({ path: `${E.OUT}/fall_${k}.png` }); await page.waitForTimeout(420); }
await page.waitForTimeout(1500); await page.screenshot({ path: `${E.OUT}/fall_9.png` });
// ---- a flood up and down, then the drift found on a bank nearby
await page.evaluate(() => { game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); const W = WG.W(); game.env.moved = { fast: 1.4 - W.flood.fast, slow: 1.1 - W.flood.slow, bare: 0 }; W.flood.fast = 1.4; W.flood.slow = 1.1; for (let k = 0; k < 4; k++) { game.runoff.route(0.5); game.aftermath.crests(); } });
await page.waitForTimeout(600);
const fl = await page.evaluate(async () => {
  const W = WG.W(); game.env.moved = { fast: -W.flood.fast, slow: 0.1 - W.flood.slow, bare: 0 }; W.flood.fast = 0; W.flood.slow = 0.1; const A0 = game.aftermath; for (let k = 0; k < 400 && !A0.ebb.length || k < 60; k++) { W.flood.fast = 0; W.flood.slow = 0.1; game.runoff.route(1); A0.crests(); } A0.ebbT = 0; A0.update(0.01); while (A0.driftQ?.length) A0.update(0.01);
  await new Promise((r) => setTimeout(r, 400));
  const A = game.aftermath, P = game.player.pos;
  let best = null;
  for (const c of game.chunks.chunks.values()) for (const t of ['wrack', 'logjam']) { const it = c.data?.inst?.[t]; if (!it) continue; for (let i = 0; i < it.m.length; i += 16) { const d = Math.hypot(it.m[i + 12] - P.x, it.m[i + 14] - P.z); if (!best || (t === 'logjam' && best.t !== 'logjam') || d < best.d && t === best.t) best = { t, x: it.m[i + 12], y: it.m[i + 13], z: it.m[i + 14], d }; } }
  W.flood.fast = 0; W.flood.slow = 0;
  return { floods: A.floods.length, best, n: [...game.chunks.chunks.values()].reduce((a, c) => a + (c.data?.inst?.wrack?.m.length || 0) / 16, 0) };
});
console.log('flood', JSON.stringify(fl));
// (go where a logjam will have been left: a bend on a creek, by the same rule aftermath.js uses)
await page.evaluate(() => {
  const W = WG.W(), f = game.aftermath.floods.at(-1), hashf = (a, b, c = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };
  for (let ri = 0; ri < W.rivers.length; ri++) { const r = W.rivers[ri]; for (let i = 2; i < r.length - 2; i += 3) { const p = r[i]; if (p.pool || p.fall || p.w < 1 || p.w > 7 || Math.abs(p.curv || 0) <= 0.15 || hashf(ri * 7, i, f.id) >= 0.1 * Math.min(1.5, f.fast + f.slow)) continue; game.player.spawn(p.x + 12, p.z + 12, 0); window.__jam = p; return; } }
});
await settle(); await page.waitForTimeout(1500);
for (const [k, t] of [[0, 'wrack'], [1, 'logjam']]) {
  const ok = await page.evaluate((t) => {
    const P = game.player.pos; let best = null;
    for (const c of game.chunks.chunks.values()) { const it = c.data?.inst?.[t]; if (!it) continue; for (let i = 0; i < it.m.length; i += 16) { const d = Math.hypot(it.m[i + 12] - P.x, it.m[i + 14] - P.z); if (!best || d < best.d) best = { x: it.m[i + 12], y: it.m[i + 13], z: it.m[i + 14], d }; } }
    if (!best) return false;
    const cx = best.x + 3, cz = best.z + 2, cy = game.groundY(cx, cz) + 3.5;
    game.player.spawn(cx, cz, 0);
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - best.x, cz - best.z), pitch: Math.atan2(best.y - cy, Math.hypot(3, 2)) };
    return true;
  }, t);
  if (!ok) { console.log('no', t); continue; }
  await settle();
  await page.screenshot({ path: `${E.OUT}/drift_${t}.png` });
}
console.log(logs.slice(0, 8).join('\n') || 'ok');
await browser.close();
