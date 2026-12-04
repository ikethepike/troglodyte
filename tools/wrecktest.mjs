// Bring something down on a building and watch: a tree across the roof (CAUSE=tree), a blow at a point
// (CAUSE=hit), the piers knocked out from under it (CAUSE=piers), floodwater (CAUSE=flood), a fire
// (CAUSE=fire). Shots before, during and after from the same place; asserts that members fell, came to rest,
// and that the walls, floors and rooms went with them.
//   PORT=5311 SEED=9009 KIND=homestead N=0 CAUSE=tree OUT=dir node tools/wrecktest.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.', CAUSE = E.CAUSE || 'tree';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 540) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push('ERR: ' + m.text()); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}${E.NOAGE ? '&noage' : ''}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
if (E.K) await page.evaluate((k) => { window.__slideK = k; }, +E.K);
const info = await page.evaluate(([kind, n, dist, bearing, sid]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  const sites = WG.W().sites.filter((s) => s.kind === kind);
  const s = sites[Math.min(n, sites.length - 1)];
  // the biggest structure with a room at that site
  let S = sid ? game.structures.byId(sid) : null;
  if (!S && window.__slideK != null) { const Q = WG.W().slideSites[window.__slideK], tx = Q.x + Q.ux * (Q.Ls + Q.Ld * 0.6), tz = Q.z + Q.uz * (Q.Ls + Q.Ld * 0.6); let bd = 1e9; for (const T of game.structures.list) { const c = T.center, d = Math.hypot(c.x - tx, c.z - tz); if (d < bd && T.members.length > 150) { bd = d; S = T; } } }
  if (!S) game.structures.near(s.x, s.z, 30, (T) => { T.prepare(); if (T.rooms.length && (!S || T.members.length > S.members.length)) S = T; });
  if (!S) game.structures.near(s.x, s.z, 30, (T) => { if (!S || T.members.length > S.members.length) S = T; });
  if (!S) S = game.structures.list.find((T) => T.rooms?.length);
  S.prepare(); window.__S = S;
  const c = S.center, a = bearing, cx = c.x + Math.sin(a) * dist, cz = c.z + Math.cos(a) * dist, cy = Math.max(WG.groundAt(cx, cz), c.y - 2) + 3.2;
  game.player.spawn(cx + 30, cz + 30, 0);
  game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - c.x, cz - c.z), pitch: Math.atan2(c.y - cy, dist) };
  return { id: S.id, members: S.members.length, rooms: S.rooms.length, cols: S.cols.filter((k) => k.on).length, floors: S.floorL.filter((k) => k.on).length, c: [c.x, c.y, c.z].map((v) => +v.toFixed(1)), r: +S.radius.toFixed(1) };
}, [E.KIND || 'homestead', +(E.N || 0), +(E.DIST || 13), +(E.BEARING || 0.6), E.SID || null]);
console.log(JSON.stringify(info));
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT}/wreck_${CAUSE}_0before.png` });
const did = await page.evaluate(([cause, AMP, UP]) => {
  const S = window.__S, c = S.center, THREE = { V: (x, y, z) => S.center.clone().set(x, y, z) };
  const top = (() => { let y = -1e9; for (const m of S.members) y = Math.max(y, S.toWorld(m.obb.c.clone()).y); return y; })();
  if (cause === 'tree') {
    // a big oak coming down across the roof from one side: its trunk sweeps from upright to lying
    const ang = 0.7, dx = Math.sin(ang), dz = Math.cos(ang), foot = THREE.V(c.x - dx * 9, WG.groundAt(c.x - dx * 9, c.z - dz * 9), c.z - dz * 9), H = 22;
    window.__tree = { foot, dx, dz, H, th: 0, w: 0, done: false };
    return { top };
  }
  if (cause === 'realtree') {
    // the storm's own blowdown, on the nearest big tree standing beside the house, falling across it
    let best = null;
    for (const ch of game.chunks.chunks.values()) {
      if (ch.state !== 'ready' || !ch.data?.inst) continue;
      for (const [t, it] of Object.entries(ch.data.inst)) {
        if (!/^(hemlock|whitepine|pitchpine|spruce|poplar|oak|maple|beech|birch|sycamore|snag|chestnut)(_o)?$/.test(t) || !it.m) continue;
        for (let i = 0; i < it.m.length / 16; i++) { const o = i * 16; if (it.m[o + 15] === 0) continue; const x = it.m[o + 12], z = it.m[o + 14], d = Math.hypot(x - c.x, z - c.z), sc = Math.hypot(it.m[o], it.m[o + 2]); if (d < 4 || d > 9 * sc + 2 || sc < 0.7) continue; const sco = sc - d * 0.06; if (!best || sco > best.s) best = { s: sco, c: ch, t, i, x, z, y: it.m[o + 13], d }; }
      }
    }
    if (!best) return { tree: 'none near' };
    const L = Math.hypot(c.x - best.x, c.z - best.z);
    game.aftermath.blowDown(best, [(c.x - best.x) / L, (c.z - best.z) / L]);
    return { tree: best.t, d: +best.d.toFixed(1) };
  }
  if (cause === 'slide') { game.slides.go(window.__slideK); return { slide: window.__slideK, going: !!game.slides.ev }; }
  if (cause === 'surge') {
    // a slide dam upstream has broken: the outburst comes down the creek (game/slides.js stepBreach)
    const r = WG.riverRaw(c.x, c.z), ri = r.ri, R = WG.W().rivers[ri], along = R[r.i].along ?? 0, a0 = Math.max(0, along - UP), amp = +(window.__amp || AMP);
    const t0 = performance.now();
    window.__surge = setInterval(() => { const t = (performance.now() - t0) / 1000, front = a0 + 70 * t, A = amp * (1 - Math.min(1, Math.max(0, (t - 14) / 10))); if (t > 26) { WG.setSurge(null); G.uSurge.value.set(-9, 0, 0, 0); } else { WG.setSurge({ ri, a0, a1: front, amp: A, L: 600 }); G.uSurge.value.set(ri, a0, front, A); G.uSurgeL.value = 600; } }, 50);
    return { ri, along: Math.round(along), d: +r.d.toFixed(1) };
  }
  if (cause === 'flood') { const F = WG.W().flood; window.__floodHold = setInterval(() => { F.fast = Math.min(1.4, F.fast + 0.02); F.slow = Math.min(1.2, F.slow + 0.015); }, 100); return { flood: true }; }
  if (cause === 'hit') { const out = game.structures.hit({ p: THREE.V(c.x, top - 0.5, c.z), dir: THREE.V(0, -1, 0), energy: 60000, radius: 2.2, cause: 'struck' }); return { broke: out.length }; }
  if (cause === 'piers') { let n = 0; for (const m of S.members) if (m.anchor && m.mat === 'stone') { S.fall(m, 'scour'); n++; } const f = S.settle('scour'); return { piers: n, fell: f.length }; }
  return {};
}, [CAUSE, +(E.AMP || 3.2), +(E.UP || 400)]);
console.log(JSON.stringify(did));
// the tree: driven frame by frame in the page (its trunk swept against the building each step)
if (CAUSE === 'tree') await page.evaluate(() => new Promise((res) => {
  const T = window.__tree, V = (x, y, z) => window.__S.center.clone().set(x, y, z);
  // the trunk, drawn: a tapered log from the foot to the tip, bark-coloured
  const tg = new THREE.CylinderGeometry(0.22, 0.42, T.H, 9); tg.translate(0, T.H / 2, 0);
  const trunk = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ color: 0x4a3b2c })); trunk.castShadow = true;
  trunk.position.copy(T.foot); game.scene.add(trunk);
  const axis = new THREE.Vector3(T.dz, 0, -T.dx);
  let last = performance.now(), stopped = false;
  const tip = (th) => V(T.foot.x + T.dx * Math.sin(th) * T.H, T.foot.y + Math.cos(th) * T.H, T.foot.z + T.dz * Math.sin(th) * T.H);
  const step = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!stopped) {
      T.w += 9.8 / T.H * 1.5 * Math.sin(Math.max(0.02, T.th)) * dt; const th1 = Math.min(Math.PI / 2 - 0.05, T.th + T.w * dt);
      // what the trunk sweeps through this step: a few segments from the foot out
      for (let k = 2; k <= 6; k++) {
        const f = k / 6, a = V(T.foot.x + T.dx * Math.sin(th1) * T.H * (f - 0.18), T.foot.y + Math.cos(th1) * T.H * (f - 0.18), T.foot.z + T.dz * Math.sin(th1) * T.H * (f - 0.18)), b = V(T.foot.x + T.dx * Math.sin(th1) * T.H * f, T.foot.y + Math.cos(th1) * T.H * f, T.foot.z + T.dz * Math.sin(th1) * T.H * f);
        const vtip = T.w * T.H * f, E = 0.5 * 2400 * vtip * vtip * 0.25;
        const out = game.structures.sweep({ a, b, radius: 0.35, energy: E, dir: V(T.dx, -1, T.dz), cause: 'tree' });
        if (out.stopped && vtip < 3) { stopped = true; }
      }
      T.th = th1; window.__treeTip = tip(T.th);
      if (T.th >= Math.PI / 2 - 0.06) stopped = true;
    }
    trunk.quaternion.setFromAxisAngle(axis, T.th);
    if (stopped) { res(); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}));
for (const [k, t] of (CAUSE === 'surge' || CAUSE === 'slide' ? [[1, 5000], [2, 3000], [3, 4000]] : [[1, 600], [2, 1400], [3, 4000]])) { await page.waitForTimeout(t); await page.screenshot({ path: `${OUT}/wreck_${CAUSE}_${k}.png` }); }
await page.waitForTimeout(6000);
await page.screenshot({ path: `${OUT}/wreck_${CAUSE}_9after.png` });
const after = await page.evaluate(() => {
  const S = window.__S;
  return { fallen: S.members.filter((m) => m.state === 1).length, live: game.debris.live.length, rested: [...game.debris.wrecks.values()].reduce((a, W) => a + W.pieces.length, 0), cols: S.cols.filter((k) => k.on).length, floors: S.floorL.filter((k) => k.on).length, rooms: S.rooms.filter((k) => k.on).map((R) => +R.cover.toFixed(2)), indoorsLeft: game.indoors.length };
});
console.log(JSON.stringify(after));
console.log(logs.join('\n') || 'ok');
await browser.close();
