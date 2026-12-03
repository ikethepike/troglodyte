// Several animals posed together for a picture, in the game's own look: SCENE picks one.
//   SCENE=herd SEASON=summer TIME=0.75 OUT=dir node tools/faunascene.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const SCENES = {
  // [what, state, right, forward (m from the spot), yaw offset]; camera: [right, up, back]
  herd: { cast: [['doe', 'graze', 0, 0, 0.3], ['fawn', 'walk', 1.6, 1.2, 0.9], ['doe', 'alert', -2.2, 2.5, 2.4], ['fawn', 'graze', 2.8, -0.5, -0.4], ['buck', 'walk', -4, -1.5, 0.2]], cam: [1.0, 1.2, 5.5] },
  rut: { cast: [['buck', 'alert', 0, 0, 2.6], ['doe', 'graze', 3, 2, 0.5], ['yearling', 'walk', -2.5, 3, 1.0]], cam: [0, 1.2, 4.5] },
  bear: { cast: [['bear', 'huff', 0, 0, 3.0]], cam: [0.5, 1.1, 4.5] },
  bearwalk: { cast: [['bear', 'walk', 0, 0, 1.4]], cam: [0, 0.9, 4] },
  strut: { cast: [['tom', 'strut', 0, 0, 2.6], ['hen', 'feed', 1.8, 1.2, 0.4], ['hen', 'walk', -1.6, 1.5, 1.1], ['tom', 'walk', 3.2, -1.0, 2.0]], cam: [0.6, 0.8, 3.6] },
  small: { cast: [['squirrel', 'idle', 0, 0, 2.4], ['rabbit', 'idle', 1.2, 0.6, 1.9]], cam: [0.4, 0.45, 2.2] },
  flight: { cast: [['buck', 'flee', 0, 0, 1.7], ['doe', 'flee', -3, 2, 1.5], ['fawn', 'flee', 2, 3, 1.8]], cam: [0, 1.2, 6] },
};
const S = SCENES[E.SCENE || 'herd'];
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +(E.W || 1280), height: +(E.H || 720) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(([S, t, at, open]) => {
  game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  game.godMode = true; game.env.time = +t; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  // a gentle opening (or a forest edge) near the start
  const P = game.player.pos; let best = null, bs = 1e9;
  for (let i = 0; i < 3000; i++) {
    const a = i * 2.39996, d = 10 + Math.sqrt(i) * 8, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
    if (game.waterAt(x, z) || WG.nearestWaterDist(x, z) < 10) continue;
    let lo = 1e9, hi = -1e9; for (let k = 0; k < 12; k++) { const y = game.groundY(x + Math.cos(k) * 7, z + Math.sin(k) * 7); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    let trees = 0; game.colliders.query(x, z, 8, (c) => { if (c.kind === 0) trees++; });
    let near = 0; game.colliders.query(x, z, 30, (c) => { if (c.kind === 0) near++; });
    const s = (hi - lo) * 2 + trees * 3 + Math.abs(near - (open ? 4 : 25)) * 0.3;
    if (s < bs) { bs = s; best = { x, z }; }
  }
  const yaw0 = +at, fx = Math.sin(yaw0), fz = Math.cos(yaw0), rx = Math.cos(yaw0), rz = -Math.sin(yaw0);
  const list = S.cast.map(([what, state, r, f, dy]) => ({ what, state, x: best.x + rx * r + fx * f, z: best.z + rz * r + fz * f, yaw: yaw0 + Math.PI + dy }));
  window.__list = list;
  const F = game.fauna; F.reset(); F.herdT = F.turkeyT = 1e9; for (const b of F.birds) b.p.set(0, -999, 0);
  F.update = (dt) => { F.stage(window.__list.map((o) => ({ ...o })), dt); F.updateBirds(dt); };
  const [cr, cu, cb] = S.cam, cx = best.x + rx * cr - fx * cb, cz = best.z + rz * cr - fz * cb, gy = game.groundY(best.x, best.z), cy = Math.max(game.groundY(cx, cz) + 0.4, gy + cu);
  game.player.spawn(cx, cz, 0);
  game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - best.x, cz - best.z), pitch: Math.atan2(gy + 0.5 - cy, Math.hypot(best.x - cx, best.z - cz)) };
}, [S, E.TIME || 0.42, E.AT || 0.7, !!E.OPEN]);
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(+(E.WAIT || 2500));
console.log(await page.evaluate(() => { const c = game.camera.position; return window.__list.map((o) => Math.hypot(o.x - c.x, o.z - c.z).toFixed(1)).join(' '); }));
await page.screenshot({ path: `${E.OUT}/scene_${E.SCENE || 'herd'}_${E.SEASON || 'summer'}.png` });
console.log(logs.join('\n') || 'ok');
await browser.close();
