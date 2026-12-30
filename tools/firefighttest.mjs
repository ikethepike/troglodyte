// Smoke, and putting fires out (game/firefight.js). Does the smoke go down the wind and not up it? Does it take your wind, then
// your life? Do crouching and a wet kerchief help? Does it wake you? Can a small fire be beaten out by one person, and a high flame not?
// Does a raked break hold a ground fire, straight or cornerwise, and is it kept? What does a bucket put out?
//   PORT=5199 SEED=4242 node tools/firefighttest.mjs        (OUT=dir also photographs it)
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(), page = await browser.newPage({ viewport: E.OUT ? { width: 960, height: 540 } : { width: 320, height: 200 } });
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
page.on('pageerror', (e) => ok(false, 'page error: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=autumn`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 180000 });
await page.evaluate(async () => {
  window.wv = (await import('/src/render/materials.js')).G.uWind.value;
  window.raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; // (every step here is taken by hand)
  const g = game, F = g.fire, N = WG.GRID, C = 8, H = N * C / 2, P = g.player;
  g.newGame(); g.ui.hide(); g.state = 'paused';
  window.dry = (w = 0.3) => { const e = g.env; e.time = 0.55; e.nextWeather = 1e9; Object.assign(e.weather, { rain: 0, storm: 0, fog: 0, cloud: 0.1, wind: w }); e.dryness = 1; e.rainAccum = 0; e.snowCover = 0; };
  dry(); window.pos = (k) => [-H + (k % N + 0.5) * C, -H + ((k / N | 0) + 0.5) * C];
  // leaf litter, gently sloped, with fuel all round it, near where you stand (so its ground is loaded)
  const here = WG.cellIndex(P.pos.x, P.pos.z); let best = null;
  for (let a = -9; a <= 9; a++) for (let c = -9; c <= 9; c++) { const k = here + a * N + c; if (F.fuel(k) !== 2 && F.fuel(k) !== 3) continue; let n = 0; for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) n += F.fuel(k + i * N + j) > 0; const q = pos(k), s = Math.abs(WG.height(q[0] + 8, q[1]) - WG.height(q[0] - 8, q[1])) + Math.abs(WG.height(q[0], q[1] + 8) - WG.height(q[0], q[1] - 8)); if (!best || n - 6 * s > best.v) best = { k, v: n - 6 * s, n }; }
  window.site = best.k; window.area = () => F.state.reduce((n, v) => n + (v === 1 || v === 2), 0); window.real = Math.random; window.seeded = () => { let a = 7; Math.random = () => (a = (a * 16807) % 2147483647) / 2147483647; };
  window.burn = (s) => { for (let t = 0; t < s; t += 0.5) F.update(0.5); };
  window.fit = () => { Object.assign(P.stats, { health: 100, stamina: 100, warmth: 90, hunger: 90, thirst: 90 }); P.dead = false; P.bleeding = 0; P.wet = 0; P.crouch = false; g.worn.delete('kerchief'); g.firefight.reset(); g.sick = 0; g.env.indoor = null; };
  // stand off a cell and look at a point on the ground
  window.stand = (x, z, tx, tz) => { P.pos.set(x, WG.groundAt(x, z), z); const c = g.camera; c.position.set(x, P.pos.y + 1.6, z); c.lookAt(tx, WG.groundAt(tx, tz), tz); c.updateMatrixWorld(true); };
  window.dead = g.onDeath; g.onDeath = (c) => { window.why = c; };
  window.said = []; g.toast = (s) => said.push(s);
});
const S = await page.evaluate(() => {
  const g = game, F = g.fire, Q = g.firefight; F.reset(); fit(); g.env.air.at = (x, z, o = {}) => Object.assign(o, { x: 1, z: 0, k: 1, fx: 0, fz: 0 });
  const [x, z] = pos(site); for (let j = -3; j <= 3; j++) F.kindle(site + j * WG.GRID, 2);
  const y = WG.height(x, z); for (const b of F.burning.values()) b.y = y; const at = (dx, dz, dy = 1.6) => +Q.smokeAt(x + dx, z + dz, y + dy).toFixed(2), r = { near: at(15, 0), down: at(100, 0), far: at(350, 0), up: at(-40, 0), side: at(60, 90), under: at(60, 0, -25), over: at(60, 0, 15) };
  F.reset(); F.kindle(site, 2).y = y; r.one = at(30, 0); F.reset(); r.none = at(15, 0); delete g.env.air.at; return r;
});
ok(S.near > 0.5 && S.down > 0.2 && S.down < S.near && S.far < 0.15 && S.up < 0.03 && S.side < 0.05, `smoke goes down the wind (56 m of fire: ${S.near} at 15 m, ${S.down} at 100, ${S.far} at 350; upwind ${S.up}, to the side ${S.side})`);
ok(S.under < S.down && S.over >= S.under * 2 && S.one < 0.3 && S.none === 0, `and up the hill, not down it (${S.over} above, ${S.under} below; one cell's ${S.one} at 30 m; no fire ${S.none})`);
const D = await page.evaluate(() => { // (a big fire on a quiet day draws the wind on the ground in toward it: the smoke still goes the way the range's wind does)
  const g = game, F = g.fire, e = g.env, P = g.player, x = P.pos.x, z = P.pos.z, k = WG.cellIndex(x, z), up = F.update; F.reset(); dry(0.5); Object.assign(e.target, { rain: 0, storm: 0, wind: 0.5 });
  for (let i = 0; i < 400; i++) F.kindle(k + i % 20 - 10 + ((i / 20 | 0) - 10) * WG.GRID, 2); F.update = () => {}; for (let i = 0; i < 40; i++) e.update(0.5, P); F.update = up;
  const a = e.airWind, U = a.length(), at = (d) => { const X = x + a.x / U * d, Z = z + a.y / U * d, L = e.air.at(X, Z); return { s: +g.firefight.smokeAt(X, Z, WG.height(x, z) + 6).toFixed(2), in: +((L.fx * a.x + L.fz * a.y) / U).toFixed(2) }; }, r = { down: at(140), up: at(-140) }; F.reset(); return r;
});
ok(D.down.s > 0.5 && D.up.s < 0.1 && D.down.in < -0.3, `the draught of a big fire does not turn its smoke round (${D.down.s} 140 m down the wind, ${D.up.s} up it; it draws ${-D.down.in} against)`);
const B = await page.evaluate(() => {
  const g = game, Q = g.firefight, P = g.player, go = (lv, set) => { fit(); set?.(); Q.smokeAt = () => lv; g.fire.reset(); g.fire.kindle(site, 2); let t = 0, wind = null; for (; t < 600 && !P.dead; t += 0.25) { P.stats.stamina = Math.min(100, P.stats.stamina + 4); Q.breathe(0.25, false); if (wind === null && P.stats.stamina < 60) wind = t; } const r = { t, wind, why: window.why, hp: Math.round(P.stats.health) }; window.why = null; return r; };
  const r = { thick: go(0.8), low: go(0.8, () => { P.crouch = true; }), rag: go(0.8, () => { g.worn.add('kerchief'); }), thin: go(0.1) };
  // out of it again, and a wet rag
  fit(); Q.smokeAt = () => 0.8; for (let i = 0; i < 80; i++) Q.breathe(0.25, false); const full = Q.lungs; Q.smokeAt = () => 0; for (let i = 0; i < 200; i++) Q.breathe(0.25, false); r.clears = [+full.toFixed(2), +Q.lungs.toFixed(2)];
  g.worn.add('kerchief'); const dryK = Q.strain(); Q.dip(); r.rag2 = [dryK, Q.strain()]; delete Q.smokeAt; fit(); g.fire.reset(); return r;
});
ok(B.thick.why === 'smoke' && B.thick.t > 40 && B.thick.t < 150 && B.thick.wind < B.thick.t / 2, `thick smoke takes your wind at ${B.thick.wind} s and your life at ${B.thick.t} s`);
ok(B.low.t > B.thick.t * 1.4 && B.rag.t > B.thick.t && B.rag2[1] < B.rag2[0] * 0.6, `low down it is ${B.low.t} s, with a dry rag ${B.rag.t} s, and a wet one keeps out more (${B.rag2.map((v) => v.toFixed(2))})`);
ok(B.thin.hp === 100 && B.thin.t >= 600 && B.clears[0] > 0.3 && B.clears[1] === 0, `a thin haze does no harm, and in clean air you get over it (${B.clears})`);
const W = await page.evaluate(() => {
  const g = game, Q = g.firefight; fit(); dry(0.5); g.fire.reset(); g.fire.kindle(site, 2); const [x, z] = pos(site); g.player.spawn(x + 90, z, 0); Q.smokeAt = () => 0.6; g.fire.update = () => {}; g.fire.nearest = 90; g.fadeTo = (fn) => fn();
  const t0 = g.env.time; said.length = 0; g.state = 'playing'; g.sleep(6); g.state = 'paused'; delete Q.smokeAt; delete g.fire.update; const r = { woke: said.filter((s) => /wake/i.test(s)).pop(), h: ((g.env.time - t0 + 1) % 1) * 24 }; g.fire.reset(); g.fire.nearest = 1e9; return r;
});
ok(/smoke/i.test(W.woke || '') && W.h < 1, `smoke from a fire 90 m off wakes you ("${W.woke}")`);

// one person against a small fire: always the nearest cell that burns low, from the side the wind comes from, resting when blown
const fight = (n, tool, wind, dryness, fuel = 2) => page.evaluate(([n, tool, wind, dryness, fuel]) => {
  const g = game, F = g.fire, Q = g.firefight, P = g.player, inv = g.inv; fit(); dry(wind); wv.set(wind, 0); F.fuel(0); const was = F.fuelType; if (fuel !== 2) F.fuelType = was.slice().fill(fuel); g.env.air.at = (x, z, o = {}) => { o.x = wind; o.z = 0; o.k = 1; return o; }; g.env.dryness = dryness; F.reset(); seeded(); for (let i = 0; i < n; i++) F.kindle(site + i % 3 + (i / 3 | 0) * WG.GRID, fuel); for (let i = 0; i < (fuel === 4 ? 60 : 20); i++) F.update(0.5); g.hotbar.held = 'hands';
  inv.remove('bucketful', inv.count('bucketful')); inv.remove('boughs', inv.count('boughs')); if (tool === 'boughs') inv.add('boughs', 20); if (tool === 'none') Q.strike = () => false;
  const from = F.burning.size, flames = [...F.burning.values()].map((b) => b.flame).sort((a, b) => a - b); let t = 0, [px, pz] = pos(site - 3), top = 0, at = -1, hits = 0, lungs = 0;
  for (; t < 900 && F.burning.size && F.burning.size < 150 && !P.dead; t += 0.1) {
    F.update(0.1); const L = [...F.burning].filter(([, b]) => b.flame < (tool === 'boughs' ? 2.8 : 1.5)).sort((a, b) => Math.hypot(a[1].x - px, a[1].z - pz) - Math.hypot(b[1].x - px, b[1].z - pz)); top = Math.max(top, F.burning.size);
    P.stats.stamina = Math.min(100, P.stats.stamina + 1.6); Q.cool = Math.max(0, Q.cool - 0.1); Q.breathe(0.1, false);
    if (!L.length) continue; if (!F.burning.has(at)) at = L[0][0]; const b = F.burning.get(at), u = Math.hypot(wv.x, wv.y) || 1, mx = b.x - wv.x / u * 5 - px, mz = b.z - wv.y / u * 5 - pz, m = Math.hypot(mx, mz), v = Math.min(0.35, m); if (m > 0.01) { px += mx / m * v; pz += mz / m * v; } // (3.5 m/s)
    const dx = b.x - px, dz = b.z - pz, d = Math.hypot(dx, dz) || 1; stand(px, pz, px + dx / d * 2, pz + dz / d * 2); lungs = Math.max(lungs, Q.lungs); if (d <= 5.4 && Q.cool <= 0 && P.stats.stamina > 13) { Q.strike(); hits++; } g.time += 0.1;
  }
  delete Q.strike; delete g.env.air.at; F.fuelType = was; const r = { from, t: Math.round(t), left: F.burning.size, black: F.state.reduce((a, v) => a + (v === 2), 0), hits, lungs: +lungs.toFixed(2), mid: +flames[flames.length >> 1].toFixed(2), top, hp: Math.round(P.stats.health), boughs: inv.count('boughs') }; F.reset(); Math.random = real; return r;
}, [n, tool, wind, dryness, fuel]);
const f0 = await fight(4, 'none', 0.3, 0.7), f1 = await fight(4, 'boughs', 0.3, 0.7), f2 = await fight(9, 'boughs', 1.6, 1, 4);
ok(f1.left === 0 && f1.hp > 50 && f1.boughs < 20 && f0.left >= 4, `one person with boughs puts out four cells on a dry day in a light wind (in ${f1.t} s, ${f1.black} black, health ${f1.hp}; let alone, ${f0.left} are burning still after ${f0.t} s)`);
if (E.V) console.log(JSON.stringify([f0, f1, f2]));
ok(f2.left > 20, `and can't put out a laurel hell with a wind on it (${f2.left} alight after ${f2.t} s)`);
const T = await page.evaluate(() => {
  const g = game, F = g.fire, Q = g.firefight; F.reset(); fit(); dry(); g.inv.remove('boughs', 99); g.inv.add('boughs', 3); const [x, z] = pos(site), b = F.kindle(site, 2); stand(x - 5, z, x - 3, z);
  b.flame = 4; for (let i = 0; i < 9; i++) { Q.cool = 0; g.player.stats.stamina = 100; Q.strike(); } const high = [b.out || 0, F.burning.has(site)]; b.flame = 0.6; let n = 0; while (F.burning.has(site) && n < 50) { Q.cool = 0; g.player.stats.stamina = 100; Q.strike(); n++; } const r = { high, n, state: F.state[site] };
  // held away from the fire, the same hands throw a stone as they always did
  F.reset(); r.idle = Q.strike(); g.player.stats.stamina = 5; F.kindle(site, 2).flame = 0.6; Q.cool = 0; Q.strike(); r.tired = F.burning.get(site).out || 0; F.reset(); return r;
});
ok(T.high[0] === 0 && T.high[1] && T.n > 2 && T.n < 12 && T.state === 2, `a 4 m flame can't be beaten; one of 0.6 m takes ${T.n} strokes`);
ok(T.idle === false && T.tired === 0, 'nothing to beat, hands do what they did; blown, you can\'t');
const spot = await page.evaluate(() => {
  const g = game, F = g.fire, X = g.tools; F.reset(); fit(); dry(); const [x, z] = pos(site), aim = X.torchAim; stand(x - 2, z, x, z); X.torchAim = () => ({ ground: true, x, y: WG.height(x, z), z }); g.player.torchLit = true; g.focus = null; X.spots = []; X.touch(); X.torchAim = aim; g.player.torchLit = false;
  const lit = X.spots.length; X.update(1); g.firefight.cool = 0; g.firefight.strike(); for (let i = 0; i < 20; i++) X.update(0.5); return { lit, left: X.spots.length, burning: F.burning.size };
});
ok(spot.lit === 1 && !spot.left && !spot.burning, 'a flame just set can be stamped out before it runs');

// the break: rake a cell by hand, then fires against lines of them
const R = await page.evaluate(() => {
  const g = game, F = g.fire, Q = g.firefight, N = WG.GRID; F.reset(); fit(); dry(); const [x, z] = pos(site); stand(x - 1.5, z, x, z); g.hotbar.held = 'hatchet'; let n = 0; while (!F.bare[site] && n < 60 && Q.rake()) { n++; g.player.stats.stamina = 100; }
  const c = [...g.chunks.chunks.values()].find((q) => q.state === 'ready' && g.chunks.cellsOf(q).includes(site)), tp = c?.terrain.geometry.attributes.position, tc = c?.terrain.geometry.attributes.color; let brown = 0, tot = 0; if (c) for (let v = 0; v < tp.count; v++) if (Math.abs(tp.getX(v) - x) < 3 && Math.abs(tp.getZ(v) - z) < 3) { tot++; brown += tc.getX(v) > tc.getY(v) * 1.5; }
  const r = { n, fuel: F.fuel(site), lit: F.ignite(x, z), brown, tot };
  g.env.air.at = (x, z, o = {}) => Object.assign(o, { x: 0.3, z: 0, k: 1, fx: 0, fz: 0 }); // (a light wind: no embers over it)
  // rings of break round a fire, square and cornerwise (a diamond), and one with a gap
  const fuel = F.fuelType; F.fuelType = fuel.slice().fill(1); const ring = (on, gap) => { F.reset(); dry(0.3); seeded(); let m = 0; for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) if (on(a, b) && !(gap && b > 0 && Math.abs(a) < 2)) { F.clear(site + a * N + b); m++; } for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) F.kindle(site + a * N + b, 1); burn(1800); const all = area(); let out = 0; F.state.forEach((v, k) => { if (v === 1 || v === 2) { const b = k % N - site % N, a = (k / N | 0) - (site / N | 0); if (Math.max(Math.abs(a), Math.abs(b)) > 6 || Math.abs(a) + Math.abs(b) > 6 && on(6, 0) && !on(6, 6)) out++; } }); return [m, out, all - out]; };
  const sq = (a, b) => Math.max(Math.abs(a), Math.abs(b)) === 5, di = (a, b) => Math.abs(a) + Math.abs(b) === 6;
  r.square = ring(sq); r.diamond = ring(di); r.gap = ring(sq, true); F.fuelType = fuel; delete g.env.air.at;
  F.reset(); F.clear(site); const J = JSON.parse(JSON.stringify(F.toJSON())); F.reset(); F.fromJSON(J); r.kept = F.bare[site]; r.fall = F.leafFall(); r.again = F.fuel(site) > 0; F.reset(); Math.random = real; return r;
});
ok(R.n > 4 && R.n < 15 && R.fuel === 0 && !R.lit && R.tot > 0 && R.brown === R.tot, `${R.n} strokes rake a cell to bare earth, and it won't burn (${R.brown} of ${R.tot} points of ground gone brown)`);
ok(R.square[1] === 0 && R.diamond[1] === 0 && R.gap[1] > 10 && R.square[2] > 60 && R.diamond[2] > 45, `a ring of break holds a ground fire, square (${R.square[1]} cells over it, ${R.square[2]} of 81 burnt inside) or cornerwise (${R.diamond[1]}, ${R.diamond[2]} of 61); with a gap it doesn't (${R.gap[1]})`);
ok(R.kept === 1 && R.fall === 1 && R.again, 'it is in the save, and the next leaf fall covers it');

const A = await page.evaluate(() => {
  const g = game, F = g.fire, Q = g.firefight, inv = g.inv, H = g.houseFire; F.reset(); fit(); dry(0.3); seeded(); const r = {}, [x, z] = pos(site); inv.remove('sapbucket', 9);
  inv.add('sapbucket'); const run = g.forage.atRunningWater; g.forage.atRunningWater = () => true; g.craft('bucketful'); g.forage.atRunningWater = run; r.filled = [inv.count('bucketful'), inv.count('sapbucket')];
  F.kindle(site, 2).flame = 2.5; stand(x - 5, z, x - 2, z); Q.cool = 0; Q.strike(); r.out = !F.burning.has(site); r.empty = [inv.count('bucketful'), inv.count('sapbucket')];
  F.kindle(site + 2, 2); burn(30); r.wetHeld = F.state[site + 1]; const [ax, az] = pos(site + 1); r.ember = F.ignite(ax, az, true); F.burning.clear(); F.warm.clear(); burn(130); r.dries = F.damp.size; r.takes = F.ignite(ax, az, true); F.reset();
  // your own fire
  const f = { x, z, y: WG.height(x, z), burn: 100 }; g.fires.push(f); inv.add('bucketful'); Q.cool = 0; stand(x - 2, z, x, z); Q.strike(); r.camp = f.burn; g.fires.splice(g.fires.indexOf(f), 1);
  // boards
  const S = g.structures.list.find((s) => { s.prepare(); return s.members.filter((m) => m.state === 0 && m.mat !== 'stone').length > 20; }) || g.structures.list.find((s) => s.members.length > 20), m = S.members.find((q) => q.state === 0 && H.ignite(S, q));
  const p = S.toWorld(m.obb.c.clone()), c = S.center, d = Math.hypot(p.x - c.x, p.z - c.z) || 1, ox = (p.x - c.x) / d, oz = (p.z - c.z) / d; g.camera.position.set(p.x + ox * 2, p.y + 0.3, p.z + oz * 2); g.camera.lookAt(p); g.camera.updateMatrixWorld(true); g.player.pos.set(p.x + ox * 2, p.y - 1.3, p.z + oz * 2);
  inv.add('bucketful'); Q.cool = 0; { const t = Q.aim(); if (t?.m) t.m.burn > 0 && (r.hit = Q.strike()); } r.board = m.burn; r.left = H.burning.get(S)?.set.size; H.step(0.5); r.over = !H.burning.has(S); Math.random = real; return r;
});
ok(String(A.filled) === '1,0' && A.out && String(A.empty) === '0,1', 'a bucket filled at a creek puts out a 2.5 m flame, and you have the bucket back');
ok(A.wetHeld === 0 && !A.ember, 'the leaves it wetted do not take from the fire beside them, or from an ember');
ok(A.dries === 0 && A.takes, 'and are dry again in two minutes, fire or no fire');
const hold = await page.evaluate(() => { // (the button held down through the game's own frames, on the last flame: no stone goes after it)
  const g = game, F = g.fire, Q = g.firefight, I = g.input, P = g.player; F.reset(); fit(); dry(); g.inv.add('stone', 3); g.inv.add('boughs', 3); g.hotbar.held = 'hands'; const [x, z] = pos(site);
  P.spawn(x - 5, z, -Math.PI / 2); P.pitch = -0.5; F.kindle(site, 2); const n = g.inv.count('stone'), locked = g.locked; let had = false, t = 0; g.ui.mode = null; g.state = 'playing'; g.locked = true;
  for (; t < 40 && !(had && !F.burning.size && (t > 39 || !Q.target)); t += 0.05) { if (t > 0.5) I.mouse[0] = true; I.mouseHit[0] = false; g.time += 0.05; const b = F.burning.get(site); if (b) { b.t = 1; b.flame = 0.6; } g.updatePlaying(0.05); had ||= !!Q.target; }
  for (let i = 0; i < 40; i++) { g.time += 0.05; g.updatePlaying(0.05); } I.mouse[0] = false; g.state = 'paused'; g.locked = locked; return { had, out: F.state[site] === 2, kept: g.inv.count('stone') === n, t: +t.toFixed(1) };
});
ok(hold.had && hold.out && hold.kept, `the button held beats it out, and does not throw a stone after it (${JSON.stringify(hold)})`);
ok(A.camp === 0 && A.hit && A.board === 0 && A.over, `it drowns a campfire, and a burning board (${JSON.stringify([A.camp, A.hit, A.board, A.left, A.over])})`);
if (E.OUT) {
  const shot = async (name, fn) => { await page.evaluate(fn); await page.evaluate(() => { window.requestAnimationFrame = raf; raf((t) => game.frame(t)); }).catch(() => {}); await page.waitForTimeout(+E.WAIT || 6000); await page.screenshot({ path: `${E.OUT}/${name}.png`, timeout: 120000 }); };
  await shot('fight', () => { const g = game; g.onDeath = dead; delete g.toast; const F = g.fire; F.reset(); fit(); dry(0.2); const [x, z] = pos(site); g.player.spawn(x - 7, z, -Math.PI / 2); g.player.pitch = -0.35; F.kindle(site, 2); F.kindle(site + 1, 2); for (let i = 0; i < 4; i++) for (let j = 0; j < 1; j++) { F.clear(site + WG.GRID + i - 1); g.chunks.rakeCell(site + WG.GRID + i - 1); } g.inv.add('boughs', 5); g.hotbar.held = 'hands'; g.state = 'playing'; });
}
console.log(bad ? `${bad} FAILED` : 'all well'); await browser.close(); process.exit(bad ? 1 : 0);
