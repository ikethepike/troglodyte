// A fire built on the floor of an old house: is it on the floor (not on the ground under the house, not in
// the wall)? Does the room fill with smoke from the ceiling down, and the player cough in it? Under a roof
// that is open over the fire, does the smoke go up through the hole instead? Left to burn: do the boards
// catch, the house burn member by member, the chimney stand at the end, and the walls, floor and room go?
//   PORT=5311 SEED=9009 OUT=dir node tools/housefiretest.mjs      (OPEN=1: the roof over the fire taken off first;
//   SPEED=6: the house's fire runs that much faster; N: which cabin)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 540) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const setup = await page.evaluate(([N, OPEN, SPEED]) => {
  game.newGame(); game.ui.hide(); game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c):not(#toast):not(#toasts) { display: none !important; }'; document.head.appendChild(st);
  // a house with a sound room and a stone hearth: the best kept, in order
  const cands = [];
  for (const S of game.structures.list) { if (!S.age) continue; S.prepare(); for (const R of S.rooms) if (R.on && R.cover > 0.95 && R.f.hx > 1.4 && R.f.hz > 1.4 && S.members.some((m) => m.kind === 'chimney' && m.mat === 'stone')) cands.push({ S, R, d: S.age.decay }); }
  cands.sort((a, b) => a.d - b.d);
  const C = cands[Math.min(N, cands.length - 1)]; if (!C) return null;
  const { S, R } = C, f = R.f;
  game.houseFire.speed = SPEED;
  // stand in the room, facing across it
  const fl = game.floors.filter((q) => game.inside([q], f.x, f.z)).sort((a, b) => a.y - b.y)[0], y = fl ? fl.y : WG.groundAt(f.x, f.z);
  game.player.spawn(f.x, f.z, 0); game.player.pos.set(f.x + f.ca * 0.6, y, f.z - f.sa * 0.6); game.player.yaw = Math.atan2(f.sa, -f.ca); game.player.pitch = 0;
  if (OPEN) { // (the roof over the middle of the room, gone)
    const lc = S.toLocal(new THREE.Vector3(f.x, 0, f.z)); for (const m of S.members) if (m.state === 0 && (m.kind === 'roofing' || m.kind === 'deck' || m.kind === 'ceiling' || m.kind === 'floor' && m.obb.c.y > 1.5 || m.kind === 'ridgecap') && Math.hypot(m.obb.c.x - lc.x, m.obb.c.z - lc.z) < 1.6) S.remove(m, 'test');
    S.remesh(); S.derive();
  }
  game.inv.add('sticks', 12); game.inv.add('tinder', 3); game.inv.add('matches', 5); game.inv.add('stone', 6);
  window.__T = { S, R, y };
  return { id: S.id, decay: +S.age.decay.toFixed(2), room: [f.hx, f.hz].map((v) => +v.toFixed(1)), floorY: +y.toFixed(2), ground: +WG.groundAt(f.x, f.z).toFixed(2) };
}, [+(E.N || 0), !!E.OPEN, +(E.SPEED || 6)]);
console.log('house', JSON.stringify(setup));
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(1500);
// build the fire the way the player does
const made = await page.evaluate(() => {
  const n0 = game.fires.length; game.craft('campfire'); const f = game.fires[game.fires.length - 1];
  if (game.fires.length === n0) return { made: false };
  const T = window.__T, sur = game.surfaceInfo(f.x, f.z, f.y + 0.3);
  // (in a wall? the wall colliders round it)
  let inWall = false; game.colliders.query(f.x, f.z, 0.5, (c) => { if (c.box) { const dx = f.x - c.x, dz = f.z - c.z, lx = dx * c.ca + dz * c.sa, lz = -dx * c.sa + dz * c.ca; if (Math.abs(lx) < c.hx && Math.abs(lz) < c.hz) inWall = true; } });
  window.__F = f;
  return { made: true, fy: +f.y.toFixed(2), floor: +T.y.toFixed(2), onFloor: Math.abs(f.y - T.y) < 0.06 && sur.onFloor, inRoom: !!game.inside([T.R.f], f.x, f.z), inWall };
});
console.log('fire', JSON.stringify(made));
const look = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${OUT}/hf_${E.OPEN ? 'open_' : ''}${name}.png` }); };
const probe = () => page.evaluate(() => { const T = window.__T, st = game.houseFire.rooms.get(T.R), B = game.houseFire.burning.get(T.S); return { smoke: st ? +st.level.toFixed(2) : 0, inSmoke: +game.houseFire.inSmoke.toFixed(2), hp: Math.round(game.player.stats.health), burning: B ? B.set.size : 0, fallen: T.S.members.filter((m) => m.state === 1 || m.cause === 'fire').length, under: (window.__F.under || []).map((m) => +(m.heat || 0).toFixed(2)).slice(0, 3) }; });
await look('0');
for (const [k, t] of [[1, 5000], [2, 5000], [3, 5000]]) { await page.waitForTimeout(t); console.log('t' + k, JSON.stringify(await probe())); await look(String(k)); }
// outside, to watch it go
await page.evaluate(() => { const T = window.__T, c = T.S.center, f = T.R.f, x = c.x + f.ca * 14 + f.sa * 6, z = c.z - f.sa * 14 + f.ca * 6, y = WG.groundAt(x, z) + 2.5; game.player.pos.set(x + 30, WG.groundAt(x + 30, z), z); game.debugCam = { x, y, z, yaw: Math.atan2(x - c.x, z - c.z), pitch: Math.atan2(c.y - y, Math.hypot(x - c.x, z - c.z)) }; });
for (let k = 4; k < 10; k++) { await page.waitForTimeout(6000); console.log('t' + k, JSON.stringify(await probe())); await look(String(k)); }
const end = await page.evaluate(() => { const T = window.__T, S = T.S; return { chimneyStanding: S.members.filter((m) => m.kind === 'chimney' && m.state === 0).length, chimney: S.members.filter((m) => m.kind === 'chimney').length, standing: S.members.filter((m) => m.state === 0).length, cols: S.cols.filter((k) => k.on).length, floors: S.floorL.filter((k) => k.on).length, room: T.R.on, burning: game.houseFire.burning.has(S) }; });
console.log('end', JSON.stringify(end));
console.log(logs.join('\n') || 'no errors');
await browser.close();
