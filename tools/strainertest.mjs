// tools/strainertest.mjs — trees down across the current (src/game/strainers.js): where they lie (rooted on the outside bank,
// the inside of the bend open, clear of the fords and bridges), and what they do: hold a swimmer who drifts onto one, let
// go of one who hauls while he has wind, all but drown one who has none; in slack water, only in the way; and the boat.
// PORT=5199 SEED=1 node tools/strainertest.mjs   (OUT=dir for a photograph of one)
import { open, ok, failed } from './_page.mjs';
const OUT = process.env.OUT, { browser, page, logs } = await open(`seed=${process.env.SEED || 1}&season=summer`, OUT ? { frames: true, w: 960, h: 600 } : {});
const R = await page.evaluate(() => {
  const g = game, S = g.strainers, P = g.player, W = WG.W(), o = {}; g.newGame(); g.ui.hide(); g.settings.glance = false; g.toast = () => {};
  g.frame = () => {}; const kinds = [...W.fords, ...W.crossings, ...W.roadBridges];
  o.n = S.list.length; o.big = S.list.filter((q) => q.L > 12).length;
  o.tooNear = S.list.filter((q) => kinds.some((k) => Math.hypot(k.x - q.mx, k.z - q.mz) < 40)).length;
  // past its end, on the way over: water still deep enough to go down
  o.open = S.list.filter((q) => { for (let u = q.L + 1; u < q.L + 14; u += 0.5) { const w = WG.waterAt(q.x + q.dx * u, q.z + q.dz * u); if (w && w.level - WG.height(q.x + q.dx * u, q.z + q.dz * u) > 0.15) return true; } return false; }).length;
  const keys = new Set(), input = { key: (k) => keys.has(k), pressed: () => false };
  const vel = (q, f) => { const x = q.x + q.dx * q.L * f - q.vx * 1.5, z = q.z + q.dz * q.L * f - q.vz * 1.5, w = WG.waterAt(x, z); return w ? { x, z, w, dv: (w.level - WG.height(x, z)) * (w.vel || 0) } : null; };
  let best = null; for (const q of S.list) for (const f of [0.5, 0.6, 0.7, 0.8]) { const a = vel(q, f); if (a && a.w.level - WG.height(a.x, a.z) > 1.35 && a.dv < 4 && a.w.vel < 2.2 && /* (strong water, not the worst in the country: that takes all you have) */ (!best || a.dv > best.a.dv)) best = { q, a, f }; }
  if (!best) return o; const { q, a } = best; o.v = a.w.vel; o.at = [Math.round(q.mx), Math.round(q.mz)]; window.Q = q;
  const put = (stam) => { P.spawn(a.x - q.vx * 2.5, a.z - q.vz * 2.5, Math.atan2(-q.vx, -q.vz)); P.pos.y = a.w.level - 1.35; Object.assign(P.stats, { health: 100, stamina: stam, energy: 90, warmth: 90 }); P.numb = 0; P.dead = false; keys.clear(); S.t = 0; S.free = 0; S.update(1); };
  const step = (secs, until) => { let t = 0; for (; t < secs; t += 1 / 60) { g.time += 1 / 60; if (stop) break; P.update(1 / 60, input); if (until && until()) break; } return t; }, stop = false;
  const across = () => (P.pos.x - q.x) * q.vx + (P.pos.z - q.z) * q.vz;
  // drifting onto it
  put(100); o.tPin = step(15, () => P.pin); o.pinned = !!P.pin; o.side = across(); const s0 = P.stats.stamina, x0 = P.pos.x; step(2); o.stay = Math.hypot(P.pos.x - x0) < 0.2 && !!P.pin; o.tires = s0 - P.stats.stamina;
  keys.add('Space'); o.tHaul = step(15, () => !P.pin); o.over = !P.pin && across() > 0.8; o.hpFresh = P.stats.health; o.left = P.stats.stamina; keys.clear(); step(1); o.gone = !P.pin && across() > 0.8;
  // with numb hands, and with no wind left
  put(100); step(15, () => P.pin); P.numb = 1; keys.add('Space'); o.tNumb = step(25, () => !P.pin);
  put(100); step(15, () => P.pin); P.stats.stamina = 0; keys.add('Space'); o.tBlown = step(40, () => !P.pin || P.dead); o.hpBlown = P.stats.health; o.lived = !P.dead;
  put(100); step(15, () => P.pin); P.stats.stamina = 0; keys.clear(); const od = g.onDeath; let cause = null; g.onDeath = (c) => { cause = c; }; step(60, () => P.dead); o.idle = cause; g.onDeath = od; P.dead = false; P.pin = null;
  // slack water: only in the way, from either side
  const ow = P.pos.clone(), slack = { ...a.w, vel: 0.1 }; S.free = 0; o.slack = [-1, 1].map((sd) => { P.pos.set(q.x + q.dx * best.f * q.L + q.vx * sd, ow.y, q.z + q.dz * best.f * q.L + q.vz * sd); const h = S.hold(P, P.pos.x - q.vx * sd * 0.6, P.pos.z - q.vz * sd * 0.6, 1 / 60, slack, 1.5, true); return !P.pin && h ? ((h.x - q.x) * q.vx + (h.z - q.z) * q.vz) * sd : -1; });
  // the boat
  const B = { x: a.x - q.vx * 0.2, z: a.z - q.vz * 0.2 }; let t = 0, r = null; for (; t < 20; t += 1 / 60) { r = S.boat(B, B.x + q.vx * a.w.vel / 60, B.z + q.vz * a.w.vel / 60, a.w.vel, 1 / 60); if (r?.roll) break; if (r) { B.x = r.x; B.z = r.z; } else { B.x += q.vx * a.w.vel / 60; B.z += q.vz * a.w.vel / 60; } } o.roll = r?.roll ? t : 0;
  { const C = { x: q.x + q.dx * (q.L - 1.5) - q.vx * 1.1, z: q.z + q.dz * (q.L - 1.5) - q.vz * 1.1 }; let k = 0; for (; k < 600; k++) { const nx = C.x + q.dx / 60 + q.vx / 60, nz = C.z + q.dz / 60 + q.vz / 60, r2 = S.boat(C, nx, nz, 1, 1 / 60); if (r2?.roll) { k = 999; break; } C.x = r2 ? r2.x : nx; C.z = r2 ? r2.z : nz; if ((C.x - q.x) * q.vx + (C.z - q.z) * q.vz > 1.3) break; } o.round = k / 60; }
  return o;
});
ok('there are some, and not everywhere', R.n >= 6 && R.n <= 60, `${R.n}, ${R.big} on the big river`);
ok('none by a ford, a crossing or a bridge', R.tooNear === 0); ok('the inside of the bend is open', R.open === R.n, `${R.open} of ${R.n}`);
ok('one to try', !!R.at, `${R.at}, ${R.v?.toFixed(1)} m/s`);
ok('drifting down, it has you', R.pinned && R.side < 0, `after ${R.tPin?.toFixed(1)} s`); ok('and holds you, and tires you', R.stay && R.tires > 4, `${R.tires?.toFixed(0)} wind in 2 s`);
ok('fresh, you haul over it unhurt', R.over && R.gone && R.hpFresh === 100, `${R.tHaul?.toFixed(1)} s, ${R.left?.toFixed(0)} wind left`);
ok('numb hands are slower at it', R.tNumb > R.tHaul * 1.3, `${R.tNumb?.toFixed(1)} s`);
ok('blown, it nearly has you, and you live', R.lived && R.hpBlown < 80 && R.hpBlown > 30, `${R.tBlown?.toFixed(1)} s, health ${R.hpBlown?.toFixed(0)}`);
ok('doing nothing, it drowns you', R.idle === 'strainer', R.idle);
ok('in slack water it is only in the way', R.slack?.every((v) => v > 0.7 && v < 0.9), R.slack?.map((v) => v.toFixed(2)).join(' '));
ok('a boat left against it rolls', R.roll > 1.5, `${R.roll?.toFixed(1)} s`); ok('and can be worked round its end', R.round < 10, `${R.round?.toFixed(1)} s`);
if (OUT) {
  await page.evaluate(async () => { const g = game, q = Q, P = g.player; g.env.time = 0.45; g.env.nextWeather = 1e9; Object.assign(g.env.weather, { rain: 0, fog: 0, cloud: 0.2, wind: 0.2 }); P.dead = false; g.state = 'playing'; document.getElementById('hud').style.display = 'none'; g.hideVM = true; delete g.frame;
    P.spawn(q.x - q.vx * 16 + q.dx * 2, q.z - q.vz * 16 + q.dz * 2); const c = g.camera; g.debugCam = { x: q.x - q.vx * 15 + q.dx * q.L * 0.9, y: q.level + 4, z: q.z - q.vz * 15 + q.dz * q.L * 0.9, pitch: -0.2, yaw: Math.atan2(-(q.vx * 15 - q.dx * q.L * 0.35), -(q.vz * 15 - q.dz * q.L * 0.35)) }; g.godMode = true; requestAnimationFrame((t) => g.frame(t)); });
  await page.waitForTimeout(18000); await page.screenshot({ path: `${OUT}/strainer.png` });
}
ok('no page errors', !logs.filter((l) => !/Pointer/.test(l)).length, logs.slice(0, 3).join(' | '));
await browser.close(); process.exit(failed() ? 1 : 0);
