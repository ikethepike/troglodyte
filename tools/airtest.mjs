// The country's wind, in the game: you feel the wind of the place you stand in, a still night drains down the hollows, storms
// lie on the windward side, and a fire runs with the wind where it burns.   SEED=7 node tools/airtest.mjs
import { open, ok, failed } from './_page.mjs';
const t0 = Date.now(), { browser, page, logs } = await open(`seed=${process.env.SEED || 7}&season=summer`);
const r = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; const W = WG.W(), env = game.env, P = game.player, out = {}; env.nextWeather = 1e9;
  const sky = (o) => { Object.assign(env.target, { wind: 0, rain: 0, storm: 0, cloud: 0, fog: 0, ...o }); Object.assign(env.weather, { wind: env.target.wind, cloud: env.target.cloud, fog: 0 }); Object.assign(env.region, { rain: env.target.rain, storm: env.target.storm }); }, put = (x, z) => { P.pos.x = x; P.pos.z = z; P.pos.y = WG.height(x, z); };
  const find = (f) => { let b = -1e9, k0 = 0; for (let j = 60; j < WG.GRID - 60; j += 3) for (let i = 60; i < WG.GRID - 60; i += 3) { const k = j * WG.GRID + i, s = f(k); if (s > b) { b = s; k0 = k; } } return [-WG.HALF + (k0 % WG.GRID + 0.5) * 8, -WG.HALF + (((k0 / WG.GRID) | 0) + 0.5) * 8]; };
  const run = (s) => { for (let t = 0; t < s; t += 0.5) env.update(0.5, P); };
  const ridge = find((k) => W.tpi[k]), cove = find((k) => -W.tpi[k]); sky({ wind: 0.8 }); env.gustTo = env.gust = 0; const mean = (q) => { put(...q); run(6); let s = 0; for (let k = 0; k < 40; k++) { run(1); s += Math.hypot(game.windVec.x, game.windVec.z) / env.windSpeed; } return s / 40; }; out.ridge = mean(ridge); out.cove = mean(cove);
  // a still night by a creek with a valley
  let best = null; for (const r of W.rivers) for (let i = 30; i < r.length - 30; i += 10) { const p = r[i]; if (p.area > 150 && p.area < 900 && Math.abs(p.x) < 1500 && Math.abs(p.z) < 1500) { const k = Math.floor((p.z + WG.HALF) / 32) * 128 + Math.floor((p.x + WG.HALF) / 32), v = Math.hypot(env.air.vx[k], env.air.vz[k]); if (!best || v > best.v) best = { p, v, d: [r[i + 15].x - r[i - 15].x, r[i + 15].z - r[i - 15].z] }; } }
  put(best.p.x, best.p.z); sky({}); const along = () => (game.windVec.x * best.d[0] + game.windVec.z * best.d[1]) / Math.hypot(...best.d); const hold = (t) => { let s = 0, n = 0; for (let k = 0; k < 160; k++) { env.time = t; run(0.5); if (k > 100) { s += along(); n++; } } return s / n; }; out.noon = hold(0.55); out.night = hold(0.05);
  // rain on the side it blows up
  const L = env.rainField.lift; out.lift = [Math.min(...L), Math.max(...L)]; out.same = L === env.air.lift;
  // a fire's draught
  const f = game.fire; env.time = 0.5; sky({ wind: 0.05 }); const c = find((k) => (f.fuelType[k] ? 1 : 0) + WG.forestDensity(-WG.HALF + (k % WG.GRID + 0.5) * 8, -WG.HALF + (((k / WG.GRID) | 0) + 0.5) * 8) - Math.abs(W.tpi[k]) * 0.2); for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) f.ignite(c[0] + i * 8, c[1] + j * 8, true); run(1); const q = env.air.at(c[0] + 110, c[1]); out.in = -q.x; out.lit = f.burning.size; const t = performance.now(); for (let k = 0; k < 20; k++) { f.tick = 1; f.update(0.01); run(0.5); } out.ms = (performance.now() - t) / 20; return out;
});
ok('you feel the wind of the place', r.ridge > r.cove * 1.35, `${r.ridge.toFixed(2)} on the ridge, ${r.cove.toFixed(2)} in the cove, of the range's`);
ok('up the hollow at noon, down it at night', r.noon < r.night - 0.1 && r.night > 0.04, `${r.noon.toFixed(2)}, ${r.night.toFixed(2)} down the creek`);
ok('more rain on the windward side', r.same && r.lift[1] > 1.3 && r.lift[0] < 0.75, r.lift.map((v) => v.toFixed(2)).join(' to '));
ok('a fire makes its own wind', r.lit > 60 && r.in > 0.2, `${r.lit} alight, ${r.in.toFixed(2)} in toward it`); ok('no cost to speak of', r.ms < 25, `${r.ms.toFixed(1)} ms a tick with it burning`);
ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`); await browser.close(); process.exit(failed() ? 1 : 0);
