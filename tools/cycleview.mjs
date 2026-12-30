// The food web where you can see it, run live (no posing): a summer herd given its bodies from what the map
// says it raised (fawns at heel), and a starving pack out by day that peels off after a rabbit.
//   PORT=5199 SEED=4242 OUT=dir node tools/cycleview.mjs          (ONLY=fawns,chase)
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.', only = (n) => !E.ONLY || E.ONLY.split(',').includes(n);
const browser = await launch();
const logs = [];
const open = async (season) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=${season}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
  await page.evaluate(() => {
    game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9;
    const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
    game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.env.holdYear = true;
    // open, gentle ground with a little cover: a field edge
    window.spot = (near) => {
      const P = near || game.player.pos; let best = null, bs = 1e9;
      for (let i = 0; i < 5000; i++) {
        const a = i * 2.39996, d = 20 + Math.sqrt(i) * 14, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
        if (Math.abs(x) > WG.HALF - 248 || Math.abs(z) > WG.HALF - 248 || game.waterAt(x, z) || WG.nearestWaterDist(x, z) < 15) continue;
        let lo = 1e9, hi = -1e9; for (let k = 0; k < 12; k++) { const y = game.groundY(x + Math.cos(k) * 14, z + Math.sin(k) * 14); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        let trees = 0; game.colliders.query(x, z, 16, (c) => { if (c.kind === 0) trees++; });
        const s = (hi - lo) * 2 + trees * 2 + Math.abs(WG.forestDensity(x, z) - 0.3) * 4;
        if (s < bs) { bs = s; best = { x, z }; }
      }
      return best;
    };
    // a camera dist off from `at`, on whichever side has the clearest line of sight (fewest trunks along it)
    window.view = (at, dist, up) => {
      let ba = 0, bs = -1e9;
      for (let k = 0; k < 16; k++) {
        const q = k * 0.3927; let n = 0;
        for (let t = 0.15; t <= 1; t += 0.12) game.colliders.query(at.x + Math.sin(q) * dist * t, at.z + Math.cos(q) * dist * t, 1.6, (c) => { if (c.kind === 0 || c.kind === 2) n++; });
        const s = -n + (game.groundY(at.x + Math.sin(q) * dist, at.z + Math.cos(q) * dist) - game.groundY(at.x, at.z)) * 0.3;
        if (s > bs) { bs = s; ba = q; }
      }
      look({ x: at.x + Math.sin(ba) * dist, z: at.z + Math.cos(ba) * dist }, at, up);
    };
    window.look = (from, at, up = 1.6) => { const fy = game.groundY(from.x, from.z) + up, ty = game.groundY(at.x, at.z) + 0.6; game.debugCam = { x: from.x, y: fy, z: from.z, yaw: Math.atan2(from.x - at.x, from.z - at.z), pitch: Math.atan2(ty - fy, Math.hypot(from.x - at.x, from.z - at.z)) }; game.hideVM = true; };
  });
  return page;
};
const settle = async (page) => { await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 60000 }).catch(() => {}); };

if (only('fawns')) {
  const page = await open('summer');
  const info = await page.evaluate(() => {
    const g = game, eco = g.eco, F = g.fauna, s = spot();
    g.env.time = 0.3; g.player.spawn(s.x - 70, s.z - 70, 0); g.player.crouch = true; g.player.noise = 0;
    // the nearest herd that raised fawns this year, walked onto this ground
    const G = eco.groups.filter((G) => G.k === 'deer' && G.n > 2 && G.young > 0).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
    G.x = s.x; G.z = s.z; G.live = false; G.cool = 0;
    F.reset(); F.herdT = 1e9; F.spawnHerd(false);
    const D = F.deer.filter((d) => d.state !== 'off');
    for (const d of D) { d.state = 'graze'; d.pos.set(s.x + (Math.random() - 0.5) * 9, 0, s.z + (Math.random() - 0.5) * 9); d.pos.y = g.groundY(d.pos.x, d.pos.z); }
    window.__h = G;
    return { herd: G.n, fawnsRaised: G.young, fat: +G.fat.toFixed(2), shown: D.map((d) => d.m.userData.kind) };
  });
  await settle(page); await page.waitForTimeout(3000);
  await page.evaluate(() => { const D = game.fauna.deer.filter((d) => d.state !== 'off'); const c = D.reduce((a, d) => ({ x: a.x + d.pos.x / D.length, z: a.z + d.pos.z / D.length }), { x: 0, z: 0 }); view(c, 9, 3); });   // (from the higher, clearer side)
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/cycle_fawns.png` });
  info.at = await page.evaluate(() => game.fauna.deer.filter((d) => d.state !== 'off').map((d) => `${d.m.userData.kind} ${d.state} ${Math.round(Math.hypot(d.pos.x - game.debugCam.x, d.pos.z - game.debugCam.z))}m`).join(', '));
  console.log('fawns:', JSON.stringify(info));
  await page.close();
}

if (only('chase')) {
  const page = await open('autumn');
  const info = await page.evaluate(() => {
    const g = game, eco = g.eco, F = g.fauna, P0 = g.player.pos;
    // a field: where a coyote catches what it runs (in the brush the rabbit is gone)
    let s = null; for (let i = 0; i < 8000 && !s; i++) { const a = i * 2.39996, d = 20 + Math.sqrt(i) * 20, x = P0.x + Math.cos(a) * d, z = P0.z + Math.sin(a) * d; if (Math.abs(x) < 1700 && Math.abs(z) < 1700 && !g.waterAt(x, z) && [[0, 0], [40, 0], [-40, 0], [0, 40], [0, -40]].every(([u, v]) => WG.forestDensity(x + u, z + v) < 0.2)) s = { x, z }; }
    g.env.time = 0.42; g.player.spawn(s.x + 10, s.z - 28, 0); g.player.crouch = true;
    // the pack, starving after a rabbit crash: out by day, and walked onto this ground
    for (const q of [...eco.carcasses]) eco.drop(q); F.syncCarcasses();
    const K = eco.pack; K.n = Math.max(K.n, 3); K.fat = 0.1; K.x = s.x + 60; K.z = s.z; K.live = false; K.cool = 0; K.tx = s.x - 200; K.tz = s.z;
    F.reset(); F.pack.t = 0; F.updateCoyotes(0.1);
    // a rabbit sitting out in front of them
    const r = F.critters.find((c) => c.kind === 'rabbit'), C1 = F.coyotes[1], rx = C1.pos.x - 13, rz = C1.pos.z + 4; r.pos.set(rx, g.groundY(rx, rz), rz); r.state = 'idle'; r.t = 0; r.m.visible = true;
    window.__s = s; window.__r = r;
    return { pack: F.pack.mode, n: K.n, fat: K.fat };
  });
  // watch it: frame the chase while it lasts
  let res = null;
  for (let i = 0; i < 80 && !res; i++) {
    await page.waitForTimeout(250);
    res = await page.evaluate(() => {
      const F = game.fauna, r = __r, C = F.coyotes.find((c) => c.prey === r);
      if (C && Math.hypot(C.pos.x - r.pos.x, C.pos.z - r.pos.z) < 5 && !window.__shot) { window.__shot = 1; const m = { x: (C.pos.x + r.pos.x) / 2, z: (C.pos.z + r.pos.z) / 2 }; view(m, 6.5, 3); return 'framed'; }
      if (r.state === 'off' && F.coyotes.some((c) => c.eatT > 0)) return 'caught';
      (window.__tr ||= []).push(`${F.pack.mode} r:${r.state}${r.chased ? '*' : ''} ` + F.coyotes.filter((c) => c.state !== 'off').map((c) => `${Math.round(Math.hypot(c.pos.x - r.pos.x, c.pos.z - r.pos.z))}${c.prey ? 'P' : ''}`).join(','));
      return null;
    });
    if (res === 'framed') { await page.waitForTimeout(120); await page.screenshot({ path: `${OUT}/cycle_chase.png` }); res = null; }
  }
  const end = await page.evaluate(() => ({ tr: (window.__tr || []).filter((_, i) => i % 4 === 0).join(' | '), rabbit: __r.state, eating: game.fauna.coyotes.filter((c) => c.eatT > 0).length, mode: game.fauna.pack.mode, notes: game.notes?.has('cycle') }));
  console.log('chase:', JSON.stringify(info), '->', res || 'no catch', JSON.stringify(end));
  await page.close();
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
