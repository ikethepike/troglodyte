// A look at what is built in a world, close to and from several sides, trees left out: the lean-to you make, the camps,
// the swinging bridges with their steps, one road bridge of each kind, the lookout ... and the rain.
//   SEED=9009 OUT=dir [ONLY=leanto,camp,bridge,steps,road,fallenbridge,lookout,rain] node tools/creationview.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, ONLY = E.ONLY ? E.ONLY.split(',') : null;
const browser = await launch(), page = await browser.newPage({ viewport: { width: 960, height: 600 } }), logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
const list = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  const W = WG.W(), L = [], g = WG.groundAt, P = game.player.pos;
  // (x, z looked at, height over the ground there or y, yaw of its front, distances and angles to look from, eye height over the thing)
  const add = (n, x, z, y, yaw, D, angs, up = 0.35) => angs.forEach((a, i) => L.push({ n, i, x, z, y, a: yaw + a, D, up }));
  { const x = P.x - 6, z = P.z + 5, yaw = 0.6; game.buildLeanTo(x, z, yaw); add('leanto', x, z, g(x, z) + 0.7, yaw, 5, [0, 0.8, 1.57, 3.14, 4.2], 0.2); }
  const kinds = { camp: [7, [0, 0.8, 1.57, 3.14], 0.2, 1], lookout: [22, [0.5, 1.57], 0.3, 7], still: [9, [0.4, 2.4], 0.3, 1], beaver: [16, [0.5], 0.5, 1], quarry: [30, [0.5], 0.5, 2], spring: [6, [0.5], 0.4, 0.5], fallenbridge: [26, [0.5, 2.4], 0.4, 1], cablecar: [22, [0.5, 2.4], 0.4, 1], shack: [11, [0.5, 2.6], 0.35, 1.5], mill: [17, [0.5, 2.6], 0.35, 2], homestead: [20, [0.5, 2.6], 0.4, 1.5], town: [32, [0.5, 2.6], 0.35, 2], schoolhouse: [18, [0.5, 2.6], 0.35, 2], tobaccobarn: [18, [0.5, 2.6], 0.35, 2] }, seen = {};
  for (const s of W.sites) { const k = kinds[s.kind]; if (!k || seen[s.kind]) continue; seen[s.kind] = 1; add(s.kind, s.x, s.z, (s.kind === 'fallenbridge' ? s.h : g(s.x, s.z)) + k[3], s.yaw || 0, k[0], k[1], k[2]); }
  const B = W.bridge;
  if (B) {
    const ax = -B.dz, az = B.dx, half = B.w * 1.15 + 6, yaw = Math.atan2(ax, az), d = Math.max(B.lvl + 4.2, 0);
    add('bridge', B.x, B.z, d + 1, yaw, half * 1.6, [0.5, 1.57], 0.25);
    for (const s of [-1, 1]) { const x = B.x + ax * s * (half + 1.5), z = B.z + az * s * (half + 1.5); add('steps' + (s > 0 ? 'B' : 'A'), x, z, Math.max(g(x, z) + 1, d - 1), yaw + (s > 0 ? 0 : Math.PI), 6.5, [0, 0.7, 1.4], 0.25); }
    L.push({ n: 'bridgedeck', i: 0, x: B.x, z: B.z, y: d - 0.2, a: yaw, D: half * 0.9, eye: d + 1.7 });
  }
  const rk = {}; (W.roadBridges || []).forEach((R) => { const k = R.out ? 'out' : R.kind; if (rk[k]) return; rk[k] = 1; const D = Math.max(10, R.span * 1.1), yaw = Math.atan2(R.ux, R.uz); add('road-' + k, R.x, R.z, R.deck, yaw, D, [0.25, 1.1, 1.57], 0.3); });
  L.push({ n: 'rain', i: 0, rain: 'rain', x: P.x, z: P.z, y: g(P.x, P.z) + 1.7, a: 0.4, D: 12, up: 0 }, { n: 'rain', i: 1, rain: 'storm', x: P.x, z: P.z, y: g(P.x, P.z) + 1.7, a: 2.4, D: 12, up: 0 }, { n: 'rain', i: 2, rain: 'storm', night: 1, x: P.x, z: P.z, y: g(P.x, P.z) + 1.7, a: 2.4, D: 12, up: 0 });
  return L;
});
console.log('seed', SEED, [...new Set(list.map((l) => l.n))].join(' '));
for (const s of list) {
  if (ONLY && !ONLY.some((o) => s.n.startsWith(o))) continue;
  await page.evaluate((s) => {
    const x = s.x + Math.sin(s.a) * s.D, z = s.z + Math.cos(s.a) * s.D, y = Math.max(s.eye ?? s.y + s.D * s.up, WG.groundAt(x, z) + 1.6), E = game.env;
    E.setWeatherTarget(s.rain || 'clear'); Object.assign(E.weather, E.target); E.here.rain = 1; E.time = s.night ? 0.02 : 0.45;
    if (s.night) { game.player.torchLit = true; game.hotbar?.select?.('torch', true); }
    game.player.spawn(x, z, 0); game.debugCam = { x, y, z, yaw: Math.atan2(x - s.x, z - s.z), pitch: Math.atan2(s.y - y, s.D) };
    game.chunks.pool.without = s.rain ? null : /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|chestnut|dogwood|rhodo|laurel|sapling|cedar|sumac|fern|grass|brush|briar|willow|alder|cane/; game.chunks.pool.touch();
  }, s);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.evaluate(() => game.chunks.pool.touch());
  await page.waitForTimeout(s.rain ? 4000 : 1500);
  await page.screenshot({ path: `${E.OUT}/${s.n}_${SEED}_${s.i}.png` });
}
console.log(logs.slice(0, 8).join('\n') || 'no errors');
await browser.close();
