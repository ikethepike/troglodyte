// Bare ground and the creeks (game/runoff.js): one small hollow burned over, its neighbour left in woods, and the
// same shower on both. How far each comes up and how fast; whether the drawn water still agrees with the
// water you wade in; the ash in it; the green year after.   SEED=7 node tools/runofftest.mjs
// (OUT=dir: only the two creeks photographed, in the same shower)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 720, height: 450 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
const r = await page.evaluate((shots) => {
  game.newGame(); game.ui.hide(); game.godMode = true;
  const W = WG.W(), R = game.runoff, F = game.fire, out = {};
  // two creeks of a size: a point low on each, its whole catchment on the map
  const C = []; W.rivers.forEach((r, ri) => { let b = null; r.forEach((p, i) => { if (p.w > 0.9 && p.w < 3 && !p.pool && !p.fall && p.kf > 0.06 && p.area > 20 && p.area < 160 && i > 8 && i < r.length - 12) b = { ri, i, p }; }); if (b) C.push(b); });
  C.sort((a, b) => b.p.kf * Math.sqrt(b.p.area) - a.p.kf * Math.sqrt(a.p.area)); const A = C[0], B = C.find((q) => q.ri !== A.ri && Math.hypot(q.p.x - A.p.x, q.p.z - A.p.z) > 300);
  window.__A = A; window.__B = B; if (!A || !B) return { C: C.length };
  const into = new Uint8Array(WG.GRID * WG.GRID); into[A.p.dk] = 1; for (let i = R.n - 1; i >= 0; i--) { const k = R.order[i], q = R.recv[k]; if (q >= 0 && into[q]) into[k] = 1; }
  let n = 0; for (let k = 0; k < into.length; k++) if (into[k] && F.fuelType[k]) { F.state[k] = 2; n++; } F.ver++; window.__into = into;
  const t0 = performance.now(); R.work(); out.ms = +(performance.now() - t0).toFixed(1);
  out.burned = n * 64 / 1e4; out.area = [A.p.area, B.p.area]; out.g = [A.p.bg, B.p.bg]; out.ash = [A.p.ash, B.p.ash];
  if (shots) return out;
  // a shower on dry ground
  const env = game.env; env.nextWeather = 1e9; env.rainAccum = 0; W.flood.fast = W.flood.slow = W.flood.bare = 0; Object.assign(env.weather, { rain: 0.55, storm: 0, wind: 0.2 }); Object.assign(env.target, env.weather);
  const vel = (q) => +(WG.waterAt(q.p.x, q.p.z)?.vel || 0).toFixed(2); out.v0 = [vel(A), vel(B)]; const lvl = (q) => WG.riseK(q.p.kf, q.p.ks, q.p.kd, W.flood, q.p.bg);
  out.kf = A.p.kf; out.t = []; for (let t = 0; t <= 240; t++) { if (t % 60 === 0) out.t.push([t, +lvl(A).toFixed(2), +lvl(B).toFixed(2)]); if (t === 120) { Object.assign(env.weather, { rain: 0 }); Object.assign(env.target, { rain: 0 }); } env.update(1, game.player); if (t === 110) out.peak = [lvl(A), lvl(B), R.at(A.ri, A.i).ash, W.flood.bare, W.flood.fast, vel(A), vel(B)]; }
  const g = game.waterAt; const FL = { fast: 0.15, slow: 0.1, bare: 1.3 };
  out.mis0 = game.debug.waterMismatch({ fast: 1, slow: 1 }); out.mis = game.debug.waterMismatch(FL); out.inv0 = game.debug.waterInvisible({ fast: 1, slow: 1 }); out.inv = game.debug.waterInvisible(FL);
  for (let k = 0; k < into.length; k++) if (F.state[k] === 2) F.state[k] = 3; R.work(); out.green = [A.p.bg, A.p.ash];
  for (let k = 0; k < into.length; k++) if (F.state[k] === 3) F.state[k] = 2; F.ver++; R.work();
  return out;
}, !!E.OUT);
console.log(JSON.stringify(r)); if (!r.g) { console.log('no creek to burn on this seed'); process.exit(1); }
ok('the burn is on its own creek and no other', r.g[0] > 0.6 && r.g[1] < 0.05, `answers ${r.g.map((v) => v.toFixed(2))}, worked out in ${r.ms} ms`);
if (!E.OUT) {
ok('a shower brings the burned one up, not its neighbour', r.peak[0] - r.t[0][1] > r.kf * 0.4 && r.peak[0] > r.peak[1] * 3, `of ${(r.kf * 100).toFixed(1)} cm it can come up in a flash, ${(r.peak[0] * 100).toFixed(0)} cm against ${(r.peak[1] * 100).toFixed(0)} cm`);
ok('and running hard', r.peak[5] > r.v0[0] * 1.6 && r.peak[6] < r.v0[1] * 1.3, `${r.v0[0]} → ${r.peak[5]} m/s against ${r.v0[1]} → ${r.peak[6]}`);
ok('black with ash', r.peak[2] > 0.4);
ok('the drawn water agrees with the water you wade in', r.mis.bad <= r.mis0.bad + 60 && r.inv.bad <= r.inv0.bad + 10, `${r.mis.bad} float (a full flood: ${r.mis0.bad}), ${r.inv.bad} undrawn (${r.inv0.bad})`);
ok('green again, it is half mended', r.green[0] < r.g[0] * 0.8 && r.green[1] < 0.3, r.green.map((v) => v.toFixed(2)).join(' '));
}
if (E.OUT) for (const [n, q] of [['burned', '__A'], ['woods', '__B']]) {
  await page.evaluate((q) => { const p = window[q].p, r = WG.W().rivers[window[q].ri], a = r[window[q].i + 4]; const W = WG.W(); game.env.nextWeather = 1e9; game.env.time = 0.5; game.player.spawn(p.x + 4, p.z + 4, 0); game.debugCam = { x: a.x, y: game.groundY(a.x, a.z) + 4, z: a.z, yaw: Math.atan2(a.x - p.x, a.z - p.z), pitch: -0.35 }; Object.defineProperty(W.flood, 'bare', { get: () => 1.2, set() {}, configurable: true }); }, q);
  await page.waitForTimeout(400); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {}); await page.waitForTimeout(700);
  await page.screenshot({ path: `${E.OUT}/runoff_${n}.png` });
}
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
