// Fire over time (game/wildfire.js, housefire.js): does one take hold however long the woods have been quiet? Does it run
// no faster in the long steps of a sleep? Does warmed ground cool? Does a very big one still spread, with no one frame doing all
// of it? Does the scorch run on over a chunk's edge? Does burning timber fall burning? Does cured blowdown take a torch? Are the woods and a house still alight after a save and
// a reload? Does a fire on a cabin floor go on while you sleep, and wake you?
//   PORT=5199 SEED=4242 node tools/firekepttest.mjs
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(), page = await browser.newPage({ viewport: { width: 320, height: 200 } });
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
page.on('pageerror', (e) => { ok(false, 'page error: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')); });
const open = async () => {
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=autumn`);
  await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 180000 });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; }); // (every step here is taken by hand: nothing need be drawn)
};
await open();
await page.evaluate(() => {
  const g = game, F = g.fire, N = WG.GRID, C = 8, H = N * C / 2;
  g.newGame(); g.ui.hide(); g.state = 'paused';
  window.dry = () => { const e = g.env; e.time = 0.55; e.nextWeather = 1e9; Object.assign(e.weather, { rain: 0, storm: 0, fog: 0, cloud: 0.1, wind: 0.7 }); e.dryness = 1; e.rainAccum = 0; e.snowCover = 0; };
  dry();
  window.pos = (k) => [-H + (k % N + 0.5) * C, -H + ((k / N | 0) + 0.5) * C];
  g.env.air.at = (x, z, o = {}) => Object.assign(o, { x: 0.9, z: 0, k: 1, fx: 0, fz: 0 }); // (one steady wind, 5 m/s, or no two runs would agree)
  // old grass, and not a scrap of it in the leaves, with fuel all round it, the driest there is (a fire in the leaves goes the same way, at a metre a minute)
  let best = null; for (let j = 150; j < N - 150; j += 7) for (let i = 150; i < N - 150; i += 7) { const k = j * N + i, t = F.fuel(k); if (t !== 1) continue; let n = 0; for (let a = -12; a <= 12; a += 3) for (let c = -12; c <= 12; c += 3) if (F.fuel(k + a + c * N)) n++; if (n < 70) continue; for (let a = -4; a <= 4; a++) for (let c = -4; c <= 4; c++) if (F.fuel(k + a + c * N) === 1) n++; const s = n - F.moisture(k) * 50; if (!best || s > best.s) best = { s, k }; }
  window.site = best.k; window.area = () => F.state.reduce((n, v) => n + (v === 1 || v === 2), 0);
  window.run = (secs, dt) => { for (let t = 0; t < secs - 1e-6; t += dt) F.update(dt); };
  window.real = Math.random; window.seeded = () => { let a = 7; Math.random = () => (a = (a * 16807) % 2147483647) / 2147483647; };
});
const quiet = await page.evaluate(() => [1, 300].map((s) => { game.fire.reset(); seeded(); run(s, 1 / 30); game.fire.ignite(...pos(site)); run(90, 1 / 30); return area(); }));
ok(quiet[0] > 8 && Math.abs(quiet[1] / quiet[0] - 1) < 0.1, `it takes hold after a second's quiet or five minutes' (${quiet} cells in 90 s)`);
const steps = await page.evaluate(() => [1 / 30, 4].map((dt) => { game.fire.reset(); seeded(); game.fire.ignite(...pos(site)); run(180, dt); return area(); }));
ok(steps[0] > 40 && Math.abs(steps[1] / steps[0] - 1) < 0.1, `and runs as fast awake as asleep (${steps} cells in 180 s)`);
const cool = await page.evaluate(() => { const F = game.fire, warm = () => F.prog.reduce((n, v) => n + (v > 0), 0); F.reset(); seeded(); F.ignite(...pos(site)); run(60, 0.5); for (const k of F.burning.keys()) F.state[k] = 2; F.burning.clear(); const a = warm(); run(60, 0.5); const b = warm(); run(400, 0.5); return [a, b, warm()]; });
ok(cool[0] > 6 && cool[2] === 0, `ground it was warming cools when it is gone (${cool} cells warm at once, after 1 min, after 8)`);

const big = await page.evaluate(() => {
  const F = game.fire, N = WG.GRID; F.reset(); seeded(); dry(); let n = 0;
  for (let r = 0; n < 5000; r++) for (let a = -r; a <= r; a++) for (let c = -r; c <= r; c++) if (Math.max(Math.abs(a), Math.abs(c)) === r) { const i = site % N + a, j = (site / N | 0) + c; if (i > 0 && j > 0 && i < N && j < N && F.ignite(...pos(j * N + i))) n++; }
  const a = area(), cc = game.chunks.charCell; game.chunks.charCell = () => {}; const ms = [];
  for (let i = 0; i < 1800; i++) { F.renderT = 9; const t = performance.now(); F.update(1 / 60); ms.push(performance.now() - t); }
  game.chunks.charCell = cc; ms.sort((x, y) => y - x); const b = area(); F.reset(); return { n, more: b - a, worst: +ms[4].toFixed(1) };
});
ok(big.more > 15, `a very big fire still spreads (${big.n} cells alight, ${big.more} more in 30 s; the slow frames ${big.worst} ms of it)`);
ok(big.worst < 8, 'and no frame has all of it to do');
const seam = await page.evaluate(() => {
  const g = game, F = g.fire, L = [...g.chunks.chunks.values()].filter((c) => c.state === 'ready'); let n = 0, off = 0, most = 0;
  for (const c of L) { const e = L.find((q) => q.cx === c.cx + 1 && q.cz === c.cz); if (!e) continue;
    const X = e.cx * 80, k = WG.cellIndex(X - 4, c.cz * 80 + 28); if (F.state[k]) continue; F.state[k] = 2; g.chunks.charCell(k);
    const at = (q) => { const p = q.terrain.geometry.attributes.position, o = new Map(); for (let v = 0; v < p.count; v++) if (Math.abs(p.getX(v) - X) < 0.01) o.set(p.getZ(v).toFixed(2), q.charred?.[v] || 0); return o; }, A = at(c), B = at(e);
    for (const [z, v] of A) if (B.has(z)) { n++; if (v > 0.02 || B.get(z) > 0.02) { most = Math.max(most, v); if (Math.abs(v - B.get(z)) > 0.02) off++; } }
    if (n > 200) break; }
  F.reset(); return { n, off, most };
});
ok(seam.n > 20 && seam.most > 0.3 && seam.off === 0, `a scar runs on over a chunk's edge (${seam.off} of ${seam.n} corners on it out of step, scorched to ${seam.most.toFixed(2)})`);
const brand = await page.evaluate(() => {
  const g = game, H = g.houseFire; let S, r, fl;
  for (const s of g.structures.list) { s.prepare(); r = s.members.find((m) => m.state === 0 && m.kind === 'rafter' && m.cond > 0.55 && m.mass > 15); fl = s.members.filter((m) => m.state === 0 && m.kind === 'floor' && !(m.wet > 0.3)); if (r && fl.length > 6) { S = s; break; } }
  if (!S) return null; const f = fl[fl.length >> 1];
  H.ignite(S, r); for (let i = 0; i < 4; i++) H.step(0.5); S.fall(r, 'test'); S.flush(); while (g.debris.live.length) g.debris.settleNow(g.debris.live.pop());
  const top = S.toWorld(f.obb.c.clone()); top.y += f.obb.h[1] + Math.min(...r.obb.h); r.rest = { p: top.toArray(), q: [0, 0, 0, 1] }; r.lies = null; // (down on the middle of the floor)
  H.step(0.5); const alight = r.burn > 0; let t = 0; while (t < 120 && !fl.some((m) => m.burn > 0)) { H.step(0.5); t += 0.5; }
  const took = fl.some((m) => m.burn > 0); for (const m of S.members) m.burn = 0; H.burning.clear(); H.lights.length = 0; return { alight, took, t };
});
ok(brand?.alight && brand.took, `a burning rafter falls burning, and the floor under it takes (${JSON.stringify(brand)})`);
const torch = await page.evaluate(() => {
  const g = game, F = g.fire, B = g.blowdown, T = g.tools, said = [], toast = g.toast; F.reset(); const k = site, [x, z] = pos(k); B.down[k] = 1; B.day[k] = B.now - 24;
  g.env.dryness = 0.05; const W = g.env.weather; W.rain = 0.4; for (W.fog = 0; W.fog < 3; W.fog += 0.05) if (F.moisture(k) > 0.3 * 1.05 * 1.02) break; // (too damp for leaves, not for cured tops)
  const aim = T.torchAim; T.torchAim = () => ({ ground: true, x, y: 0, z }); g.toast = (s) => said.push(s); g.player.torchLit = true; g.focus = null; T.spots = []; T.touch(); const s = T.spots[0];
  const r = { moist: +F.moisture(k).toFixed(3), leaves: F.constructor.MODELS[F.fuel(k)].Mx, here: +F.model(k).Mx.toFixed(2), damp: s?.damp }; s?.mesh.drop(); T.spots = []; T.torchAim = aim; g.toast = toast; g.player.torchLit = false; B.down[k] = 0; dry(); return r;
});
ok(torch.damp === false && torch.moist > torch.leaves * 1.05, `cured blowdown takes the torch when leaves would not (${JSON.stringify(torch)})`);
const under = await page.evaluate(() => { // (a spark every time it is asked, in the open and under a roof)
  const g = game, F = g.fire, R = Math.random, [x, z] = pos(site), T = g.structures.list.flatMap((S) => S.rooms || []).find((q) => q.on && g.roofedAt(q.f.x, q.f.z)).f; dry(); Math.random = () => 1e-9;
  const n = [[x, z], [T.x, T.z]].map(([fx, fz]) => { F.reset(); const was = F.fuelType; F.fuelType = was.slice().fill(2); g.sparks({ x: fx, z: fz, y: g.groundY(fx, fz), burn: 100 }, 1); F.fuelType = was; return F.burning.size; }); Math.random = R; F.reset(); return n;
});
ok(under[0] === 1 && under[1] === 0, `a fire in the open throws sparks, one under a roof none (${under})`);

// kept: the woods alight and a house alight, through a save and a reload
const saved = await page.evaluate(() => {
  const g = game, F = g.fire, H = g.houseFire; Math.random = real;
  F.reset(); F.ignite(...pos(site)); run(60, 0.5);
  const S = g.structures.list.find((s) => { s.prepare(); return s.members.filter((m) => m.state === 0 && m.kind === 'floor').length > 6 && Math.hypot(s.center.x - pos(site)[0], s.center.z - pos(site)[1]) > 300; });
  for (const m of S.members.filter((q) => q.state === 0 && q.kind === 'floor').slice(0, 6)) H.ignite(S, m); for (let i = 0; i < 20; i++) H.step(0.5);
  g.state = 'playing'; g.save(true); g.state = 'paused';
  return { woods: [...F.burning.keys()].sort(), burnt: F.state.reduce((n, v) => n + (v === 2), 0), warm: F.warm.size, house: S.id, boards: [...H.burning.get(S).set].map((m) => m.i).sort(), cond: Math.min(...[...H.burning.get(S).set].map((m) => m.cond)) };
});
await open();
const back = await page.evaluate((id) => {
  const g = game; g.fire.update = () => {}; g.houseFire.update = () => {}; // (as it comes back, before it burns on)
  g.loadGame(true); g.state = 'paused'; const F = g.fire, S = g.structures.byId(id), B = g.houseFire.burning.get(S);
  const r = { woods: [...F.burning.keys()].sort(), burnt: F.state.reduce((n, v) => n + (v === 2), 0), warm: F.warm?.size, boards: B ? [...B.set].map((m) => m.i).sort() : [], cond: B ? Math.min(...[...B.set].map((m) => m.cond)) : 0 };
  delete F.update; delete g.houseFire.update; Object.assign(g.env.weather, { rain: 0 }); const n0 = r.woods.length + r.burnt; for (let i = 0; i < 120; i++) F.update(0.5); r.ran = F.burning.size + F.state.reduce((n, v) => n + (v === 2), 0) - n0; return r;
}, saved.house);
ok(saved.woods.length > 4 && String(back.woods) === String(saved.woods) && back.burnt === saved.burnt && back.warm === saved.warm, `the woods are still alight after a reload (${back.woods.length} of ${saved.woods.length} cells)`);
ok(back.ran > 0, `and burn on (${back.ran} more cells in a minute)`);
ok(saved.boards.length > 5 && String(back.boards) === String(saved.boards) && Math.abs(back.cond - saved.cond) < 0.01, `and so is the house (${back.boards.length} of ${saved.boards.length} members)`);

// asleep on a cabin floor beside a fire built on the boards
const abed = await page.evaluate(async () => {
  const g = game, H = g.houseFire; g.fire.reset(); H.burning.clear(); H.lights.length = 0; g.fires.forEach((f) => { f.burn = 0; });
  let T = null; for (const S of g.structures.list) { if (!S.age) continue; S.prepare(); for (const R of S.rooms) if (R.on && R.cover > 0.95 && R.f.hx > 1.4 && R.f.hz > 1.4 && (!T || S.age.decay < T.S.age.decay)) T = { S, R }; }
  const f = T.R.f, fl = g.floors.filter((q) => g.inside([q], f.x, f.z)).sort((a, b) => a.y - b.y)[0];
  g.player.spawn(f.x, f.z, 0); if (fl) g.player.pos.y = fl.y; Object.assign(g.player.stats, { health: 100, warmth: 100, hunger: 100, thirst: 100 });
  for (const D of g.doors) if (D.S === T.S) D.open = false;
  g.fires.push({ x: f.x + 0.8, y: g.player.pos.y, z: f.z, r: 7, burn: 400, flame: { userData: { u: { uPower: {} } }, scale: { setScalar() {} } }, light: { pos: g.player.pos.clone(), color: g.titleFire.light.color, intensity: 0, flicker: 0, range: 1 }, smoke: {} });
  g.fadeTo = (fn) => fn(); let said = []; const toast = g.toast; g.toast = (s) => { said.push(s); }; const t0 = g.env.time;
  g.state = 'playing'; g.sleep(6); g.state = 'paused'; g.toast = toast;
  return { woke: said.filter((s) => /wake/i.test(s)).pop(), hours: +(((g.env.time - t0 + 1) % 1) * 24).toFixed(1), smoke: H.rooms.get(T.R)?.level || 0, boards: H.burning.get(T.S)?.set.size || 0 };
});
ok(/burning|smoke|choking/i.test(abed.woke || '') && abed.hours < 6, `asleep by a fire on the boards: "${abed.woke}" after ${abed.hours} h (smoke ${abed.smoke.toFixed(2)}, ${abed.boards} boards alight)`);
console.log(bad ? `${bad} FAILED` : 'all well');
await browser.close(); process.exit(bad ? 1 : 0);
