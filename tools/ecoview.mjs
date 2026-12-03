// Photographs of what the food web leaves lying about: a fresh carcass (with the crows on it), bones, a rabbit
// brought down with a stone.   PORT=5199 SEED=4242 OUT=dir node tools/ecoview.mjs      (ONLY=carcass,bones,rabbit)
// (The living animals - coyote, raccoon and the rest - are photographed by tools/faunaview.mjs.)
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.', only = (n) => !E.ONLY || E.ONLY.split(',').includes(n);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9;
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  // open, nearly level ground not far from the start
  const P = game.player.pos; let best = null, bs = 1e9;
  for (let i = 0; i < 4000; i++) {
    const a = i * 2.39996, d = 10 + Math.sqrt(i) * 9, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
    if (game.waterAt(x, z) || WG.nearestWaterDist(x, z) < 12) continue;
    let lo = 1e9, hi = -1e9; for (let k = 0; k < 16; k++) { const y = game.groundY(x + Math.cos(k) * 9 * (k % 2 + 1), z + Math.sin(k) * 9 * (k % 2 + 1)); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    let trees = 0; game.colliders.query(x, z, 14, (c) => { if (c.kind === 0) trees++; });
    const s = (hi - lo) * 3 + trees * 2 + WG.forestDensity(x, z) * 3;
    if (s < bs) { bs = s; best = [x, z]; }
  }
  window.__spot = best;
  game.player.spawn(__spot[0] + 12, __spot[1] + 12, 0);
  game.fauna._real = game.fauna.update.bind(game.fauna);
  game.eco.update(1.1);
});
await page.waitForTimeout(4000);
// what lies dead: a deer a few hours gone, and beside it one the weather and the birds have finished with
const shot = async (name, extra, dist, time = 0.42) => {
  if (!only(name)) return;
  const info = await page.evaluate(([extra, dist, time]) => {
    const [x, z] = __spot, eco = game.eco;
    game.env.time = time; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.fauna.reset();
    for (const c of [...eco.carcasses]) eco.drop(c);
    game.fauna.syncCarcasses();
    new Function('x', 'z', extra)(x, z);
    game.fauna.syncCarcasses(); game.fauna.update = (dt) => { game.fauna.syncCarcasses(); game.fauna.updateBirds(dt); };
    // look from whichever side has no trunk in the way
    let ba = 0, bn = 1e9;
    for (let k = 0; k < 16; k++) { const a = k * 0.3927; let n = 0; game.colliders.query(x + Math.sin(a) * dist * 0.7, z + Math.cos(a) * dist * 0.7, dist * 0.9 + 1, () => n++); if (n < bn) { bn = n; ba = a; } }
    const cx = x + Math.sin(ba) * dist * 1.2, cz = z + Math.cos(ba) * dist * 1.2, cy = game.groundY(cx, cz) + dist * 0.9, ty = game.groundY(x, z) + 0.2;
    game.player.spawn(cx + 2, cz + 2, 0);
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - x, cz - z), pitch: Math.atan2(ty - cy, Math.hypot(cx - x, cz - z)) };
    game.hideVM = true;
    return eco.carcasses.map((c) => [c.k, c.x | 0, c.y.toFixed(1), c.z | 0, !!c.vis, c.vis && c.vis.m.visible, c.vis && c.vis.m.position.toArray().map((v) => v.toFixed(1)).join(' ')].join(' ')).join(' | ');
  }, [extra, dist, time]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/eco_${name}.png` }); console.log(name, info);
};
await shot('carcass', `const eco = game.eco; const a = eco.addCarcass('deer', x, z, 'coyote'); a.rot = 0.4; game.fauna.carrT = 0;`, 3.5);
await shot('bones', `const eco = game.eco; const b = eco.addCarcass('deer', x, z, 'winter'); b.rot = 5; b.meat = 0;`, 2.2);
await shot('rabbit', `const eco = game.eco; eco.addCarcass('rabbit', x, z, 'stone');`, 1.0);
console.log(logs.join('\n') || 'no errors');
await browser.close();
