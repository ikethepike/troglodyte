// A wildfire set on a dry, windy fall day: how far it gets, down the wind and against it, what it leaves behind it, that it
// keeps to what will burn; and the same spark in a hard rain. Run by the game's clock, not the wall's: the first litter takes
// minutes to hand it on, and on a machine that draws slowly that is many minutes of watching.
//   SEED=4242 T=0.55 node tools/firetest.mjs      (OUT=dir: photographs of it as it goes)
import { open, ok, failed } from './_page.mjs';
const E = process.env, OUT = E.OUT, t0 = Date.now(), { browser, page, logs } = await open(`seed=${E.SEED || 4242}&season=autumn&t=${E.T || 0.55}`, OUT ? { w: 960, h: 540 } : {});
await page.evaluate((T) => {
  game.newGame(); game.ui.hide(); game.godMode = true; const env = game.env, F = game.fire, P = game.player.pos;
  env.time = T; env.nextWeather = 1e9; env.setWeatherTarget('clear'); Object.assign(env.weather, env.target);
  // the nearest open run of fuel to where you woke: 200 m of it on every side, near enough
  let at = null; const N = WG.GRID, k0 = WG.cellIndex(P.x, P.z), i0 = k0 % N, j0 = (k0 / N) | 0; F.fuel(k0);
  for (let r = 0; r < 200 && !at; r += 4) for (let a = 0; a < 16 && !at; a++) {
    const i = Math.round(i0 + Math.cos(a / 16 * 6.283) * r), j = Math.round(j0 + Math.sin(a / 16 * 6.283) * r); if (i < 45 || j < 45 || i > N - 46 || j > N - 46 || !F.fuel(j * N + i)) continue;
    let n = 0, c = 0; for (let v = -25; v <= 25; v += 2) for (let u = -25; u <= 25; u += 2) { c++; if (F.fuel((j + v) * N + i + u)) n++; } if (n > c * 0.93) at = [i, j];
  }
  const x = -WG.HALF + (at[0] + 0.5) * 8, z = -WG.HALF + (at[1] + 0.5) * 8; let wx = x - 0, wz = z - 0; const l = Math.hypot(wx, wz) || 1; wx /= -l; wz /= -l; // (blowing in toward the middle of the map)
  window.__f = { x, z, wx, wz, k: at[1] * N + at[0], t: 0 };
  window.__set = (rain, way = 1) => { __f.way = way; let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; F.reset(); __f.t = 0; env.dryness = 1; env.rainAccum = 0; env.snowCover = 0; env.region.rain = rain; env.rainField.patch = 0; env.rainField.fill(); Object.assign(env.weather, { fog: 0, cloud: 0.1 }); return F.ignite(x, z, true); };
  window.__burn = (to) => {
    for (; __f.t < to && F.burning.size; __f.t += 0.5) { env.air.update(0.5, wx * __f.way, wz * __f.way, 1.2, 0, 0, 0, F.burning); F.update(0.5); }
    const o = { t: __f.t, burning: F.burning.size, burnt: 0, down: 0, up: 0, side: 0, flame: 0, bare: 0 };
    F.state.forEach((v, k) => { if (!v) return; const dx = -WG.HALF + (k % N + 0.5) * 8 - x, dz = -WG.HALF + (((k / N) | 0) + 0.5) * 8 - z, a = dx * wx + dz * wz; if (v === 2) o.burnt++; o.down = Math.max(o.down, a); o.up = Math.max(o.up, -a); o.side = Math.max(o.side, Math.abs(dx * wz - dz * wx)); if (!F.fuelType[k]) o.bare++; });
    for (const b of F.burning.values()) o.flame = Math.max(o.flame, b.flame); return o;
  };
}, +(E.T || 0.55));
if (OUT) await page.evaluate(() => { const f = __f, x = f.x - f.wz * 70, z = f.z + f.wx * 70; game.player.spawn(x, z, 0); game.debugCam = { x, y: game.groundY(x, z) + 30, z, yaw: Math.atan2(x - f.x, z - f.z), pitch: -0.4 }; });
const lit = await page.evaluate(() => __set(0)), R = [];
for (const t of [150, 300, 600, 900]) {
  const r = await page.evaluate((t) => __burn(t), t); R.push(r); console.log(`${r.t} s  ${r.burning} burning, ${r.burnt} burnt; ${r.down.toFixed(0)} m down the wind, ${r.up.toFixed(0)} against it, ${r.side.toFixed(0)} to the side; flames ${r.flame.toFixed(1)} m`);
  if (OUT) { await page.evaluate(async () => { for (let i = 0; i < 12; i++) { game.last = 0; game.frame(performance.now()); await new Promise((r) => setTimeout(r, 30)); } }); await page.screenshot({ path: `${OUT}/fire${t}.png` }); }
}
const n = (r) => r.burning + r.burnt, end = R.at(-1);
ok('it takes', lit && n(R[0]) > 1, `${n(R[0])} places in two and a half minutes`);
ok('and spreads', R.every((r, i) => !i || n(r) > n(R[i - 1])) && n(end) > 40, R.map(n).join(', '));
const back = await page.evaluate(() => { __set(0, -1); return __burn(900); }); // (the lie of the land counts for as much as the wind in the woods, so: the same fire on the same ground, with the wind turned about)
ok('further down the wind than the same fire goes with the wind the other way', end.down > 20 && end.down - end.up > back.down - back.up, `${end.down.toFixed(0)} m, against ${back.down.toFixed(0)}`);
ok('at the pace of a real one: metres a minute, not a second', Math.max(end.down, end.side) / 900 < 1.2, `${(Math.max(end.down, end.side) / 15).toFixed(1)} m a minute`);
ok('it burns out behind the front', end.burnt > 5, `${end.burnt} places black`);
ok('and keeps to what will burn', end.bare === 0);
const wet = await page.evaluate(() => { __set(0.9); return __burn(240); });
ok('in a hard rain the same spark comes to nothing', wet.burning + wet.burnt <= 2 && !wet.burning, `${wet.burning + wet.burnt} place burnt, out after ${wet.t} s`);
ok('no errors', !logs.length, logs.slice(0, 3).join('\n'));
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`); await browser.close(); process.exit(failed() ? 1 : 0);
