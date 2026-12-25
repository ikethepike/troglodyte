// Under the ground: walks (by teleport) into each cave and mine of a world and photographs it by torchlight, at low
// water or with a flood on (FLOOD=1), and draws the plan of each. Prints what each is: length, side ways, triangles, ms.
// AT: metres in, or e0, e1 .. the ends of the side ways, r0 .. the rooms, w the water's edge.
//   SEED=9009 OUT=dir ONLY=cave|mine FLOOD=0 AT=-7,1,8,20,35 node tools/underview.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.', AT = (E.AT || '-7,1,8,20,35').split(',').map((a) => (a >= '-' && !isNaN(a) ? +a : a)), FL = +(E.FLOOD || 0), PLAN = E.PLAN !== '0';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 720, height: 405 } });
const logs = { n: 0, push(t) { if (this.n++ < 6) console.log(t); } }; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n').slice(1, 4).join('|'))); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 1800)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 }).catch(() => logs.push('never loaded'));
const list = await page.evaluate(([only, FL]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget?.('clear'); Object.assign(game.env.weather, game.env.target);
  document.head.insertAdjacentHTML('beforeend', '<style>body > *:not(#c), body > *:not(#c) * { visibility: hidden !important }</style>');
  window.keepFlood = () => { const F = WG.W().flood; F.fast = FL; F.slow = FL * 0.8; }; setInterval(keepFlood, 50);
  return game.unders.map((U, i) => ({ i, kind: U.kind, stream: U.stream, len: Math.round(U.len), segs: U.segs.length, ends: U.ends.length, rooms: U.rooms?.length, wet: U.g.lv.reduce((n, l, k) => n + (U.g.wd[k] > 0.3 && l > U.g.F[k] + 0.05), 0) * 0.16 | 0, area: U.g.wd.reduce((n, w) => n + (w > 0), 0) * 0.16 | 0, bad: U.ends.filter((e) => e.bad).length, tris: U.mesh3.geometry.index.count / 3 | 0, fromOut: U.near0 / 3 | 0, ms: U.ms })).filter((u) => !only || u.kind === only);
}, [E.ONLY, FL]);
console.log(list.map((l) => JSON.stringify(l)).join('\n'));
for (const L of list) {
  if (PLAN) {
    const url = await page.evaluate((i) => { const U = game.unders[i], g = U.g, c = document.createElement('canvas'); c.width = g.nx * 3; c.height = g.nz * 3; const x = c.getContext('2d'); x.fillStyle = '#eadfc4'; x.fillRect(0, 0, 9999, 9999); for (let k = 0; k < g.wd.length; k++) if (g.wd[k] > 0) { const d = g.lv[k] + U.rise - g.F[k]; x.fillStyle = g.bad[k] > 0.5 ? '#a33' : d > 1.3 ? '#124' : d > 0 ? '#48a' : '#443'; x.fillRect((k % g.nx) * 3, ((k / g.nx) | 0) * 3, 3, 3); } return c.toDataURL(); }, L.i);
    (await import('fs')).writeFileSync(`${OUT}/plan_${SEED}_${L.kind}${L.i}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  await page.evaluate(() => { game.chunks.enabled = true; });
  for (const u of AT) {
    if (u > L.len - 2) continue;
    const st = await page.evaluate(([i, u]) => {
      const U = game.unders[i], P = game.player; P.stats.fuel = 100; P.torchLit = !(u < 0); game.debugCam = null;
      if (u < 0) { const [x, z] = U.P(u, 1); P.spawn(x, z, 0); const y = WG.groundAt(x, z) + 1.8; game.debugCam = { x, y, z, yaw: Math.atan2(-U.ux, -U.uz), pitch: Math.atan2(U.y + 1.8 - y, -u) }; return 'outside'; }
      let p, q;
      if (typeof u === 'number') { p = U.at(u); q = U.at(u + 2.5); }
      else if (u === 'w') { let b = 0; while (b < U.len - 1 && !U.water(U.at(b).x, U.at(b).z)) b += 0.5; p = U.at(b - 2.5); q = U.at(b + 1); if (U.kind === 'mine') { const g = U.g, D = {}; let bk = -1, bd = 1e9; for (let k = 0; k < g.wd.length; k++) if (g.wd[k] > 1.2 && g.lv[k] - g.F[k] > 0.02 && g.lv[k] - g.F[k] < 0.08 && g.al[k] < bd) { bd = g.al[k]; bk = k; } if (bk < 0) return 'dry'; const x = g.x0 + (bk % g.nx) * 0.4, z = g.z0 + ((bk / g.nx) | 0) * 0.4, s = Math.sign((g.F[bk + 4] - g.F[bk - 4])) || 1; let bx = 0, bz = 0; for (let a = 0, m = 9; a < 6.28; a += 0.2) { const X = x + Math.cos(a) * 4, Z = z + Math.sin(a) * 4, f = U.read(g.F, X, Z); if (U.read(g.wd, X, Z) > 0.8 && f < m + 0 * s && f < 1e9) { if (!bx || f < m) { m = f; bx = X; bz = Z; } } } p = { x, z, f: g.F[bk] }; q = bx ? { x: bx, z: bz } : { x: x + 1, z }; } }
      else { const e = (u[0] === 'e' ? U.ends : U.rooms || [])[+u.slice(1)]; if (!e) return 'none'; p = { x: e.x, z: e.z, f: e.f }; const g = U.g; let m = -1; for (let a = 0; a < 6.28; a += 0.2) { let r = 0; while (r < 14 && U.read(g.wd, e.x + Math.cos(a) * r, e.z + Math.sin(a) * r) > 0.4) r += 0.4; if (r > m) { m = r; q = { x: e.x + Math.cos(a), z: e.z + Math.sin(a) }; } } } P.spawn(p.x, p.z, Math.atan2(p.x - q.x, p.z - q.z)); P.pos.y = Math.max(p.f + 0.05, WG.groundAt ? p.f : 0); P.pitch = -0.04; game.chunks.enabled = false; return 'in';
    }, [L.i, u]);
    await page.evaluate(() => new Promise((ok) => { const t = game.time + (game.debugCam ? 1.3 : 0.35), f = () => (game.time > t ? ok() : setTimeout(f, 50)); f(); }));
    const at = await page.evaluate(() => ({ u: game.inUnder?.u?.toFixed(1), y: game.player.pos.y.toFixed(1), day: game.env.dayIn?.toFixed(2), swim: game.player.swimming, rise: game.inUnder?.cave.rise.toFixed(2) }));
    await page.screenshot({ path: `${OUT}/under_${SEED}_${L.kind}${L.i}_${u}${FL ? '_flood' : ''}.png` });
    console.log(L.kind + L.i, u, st, JSON.stringify(at));
  }
}
console.log(logs.n ? `${logs.n} errors` : 'no errors');
await browser.close();
