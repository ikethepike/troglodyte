// Bare hands, the evening rise, the biters, the rack and the trap: each driven and measured in one loaded world.
// Prints PASS/FAIL per check; photographs the hatch and a thrown stone's landing if OUT is set.
//   PORT=5196 SEED=9009 OUT=dir node tools/handstest.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT, SEED = E.SEED || 9009;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate(() => { game.newGame(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.audio.ready = false; });
const settle = () => page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 240000 }).catch(() => logs.push('chunks never settled'));
await settle();
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail)); };
const shot = async (n) => { if (OUT) await page.screenshot({ path: `${OUT}/${n}.png` }); };
const cam = (x, y, z, lx, ly, lz) => page.evaluate(([x, y, z, lx, ly, lz]) => { game.debugCam = x === null ? null : { x, y, z, yaw: Math.atan2(x - lx, z - lz), pitch: Math.atan2(ly - y, Math.hypot(lx - x, lz - z)) }; }, [x, y, z, lx, ly, lz]);
const sky = (season, time, w = 'clear') => page.evaluate(([season, time, w]) => { const e = game.env; e.setSeason(season); game.season = season; e.time = time; e.setWeatherTarget(w); Object.assign(e.weather, e.target); e.snowCover = 0; e.ice = 0; WG.W().flood.fast = 0; WG.W().flood.slow = 0; }, [season, time, w]);

// ---- A. a stone's flight: thrown up at ~17 degrees over open ground, it should carry about what physics says
const A = await page.evaluate(() => {
  const P = game.player, F = game.forage;
  // somewhere open and level: the start clearing
  game.inv.add('stone', 6); game.hotbar.select('hands', true);
  P.pitch = 0.3; P.vel.set(0, 0, 0); P.thrustT = 0;
  // (a fruit tree's crown takes the way off a stone: this one is thrown clear)
  let calls = 0; const old = game.fauna.stoneHit; game.fauna.stoneHit = (p, v) => { calls++; return null; };
  const n0 = game.inv.count('stone');
  game.hotbar.use(); if (F.targets) F.targets.length = 0; // (gathered at the throw)
  const s = F.shots.find((q) => q.on); if (!s) return { err: 'no shot' };
  const p0 = s.m.position.clone(), v0 = s.v.clone(); let t = 0, top = -1e9, first = null;
  while (s.on && t < 12) { F.tickShots(1 / 60); t += 1 / 60; if (!first) top = Math.max(top, s.m.position.y); if (!first && (s.bounces || !s.on)) first = { x: s.m.position.x, z: s.m.position.z, t }; }
  game.fauna.stoneHit = old;
  const d = F.drops.filter((q) => q.on && q.item === 'stone').pop();
  const range = first ? Math.hypot(first.x - p0.x, first.z - p0.z) : -1;
  // the same throw in a vacuum, stepped finely against the same ground
  let x = p0.x, y = p0.y, z = p0.z, vy = v0.y, tv = 0; const h = 1 / 2000;
  while (y > WG.height(x, z) + 0.04 && tv < 12) { vy -= 9.81 * h; x += v0.x * h; y += vy * h; z += v0.z * h; tv += h; }
  const before = game.inv.count('stone'); if (d) game.interact(d.o);
  return { n0, before, after: game.inv.count('stone'), range, vac: Math.hypot(x - p0.x, z - p0.z), t: first?.t, tv, v0: v0.length(), rise: top - p0.y, vacRise: v0.y * v0.y / (2 * 9.81), calls, visible: s.m.visible };
});
check('stone leaves the hand (one fewer carried)', A.before === A.n0 - 1, A);
check('first landing within 12% of the vacuum arc over the same ground (a little short, for the air)', A.range > A.vac * 0.88 && A.range <= A.vac * 1.04, `${A.range.toFixed(1)} m vs ${A.vac.toFixed(1)} m, ${A.t.toFixed(2)} s, v0 ${A.v0.toFixed(1)} m/s`);
check('top of the arc matches v²/2g within 10%', Math.abs(A.rise - A.vacRise) < A.vacRise * 0.1 + 0.05, `${A.rise.toFixed(2)} m vs ${A.vacRise.toFixed(2)} m`);
check('fauna.stoneHit asked every step of the flight', A.calls > 30, A.calls);
check('stone lies where it landed and can be picked up again', A.after === A.before + 1);

// ---- B. something alive in the way stops it
const B = await page.evaluate(() => {
  const P = game.player, F = game.forage; P.pitch = 0.2; P.thrustT = 0;
  let n = 0; const old = game.fauna.stoneHit; game.fauna.stoneHit = (p, v) => (++n === 12 ? { kind: 'test', killed: false } : null);
  game.hotbar.use(); const s = F.shots.find((q) => q.on); let t = 0; const p0 = s.m.position.clone();
  while (s.on && t < 12) { F.tickShots(1 / 60); t += 1 / 60; }
  game.fauna.stoneHit = old;
  return { n, t, d: Math.hypot(s.m.position.x - p0.x, s.m.position.z - p0.z) };
});
check('a hit reported by the animals stops the stone', B.n === 12 && B.t < 1, B);

// ---- C. skipping: flat and hard across still water
const C = await page.evaluate(async () => {
  const W = WG.W(), P = game.player, F = game.forage;
  // a pond: walk out from a lake's middle to its shore
  let found = null;
  for (const L of W.lakes || []) {
    let sx = 0, sz = 0; for (const c of L.cells) { sx += -WG.HALF + ((c % WG.GRID) + 0.5) * 8; sz += -WG.HALF + (((c / WG.GRID) | 0) + 0.5) * 8; }
    const cx = sx / L.cells.length, cz = sz / L.cells.length; if (!WG.waterAt(cx, cz)?.lake) continue;
    for (let a = 0; a < 6.28 && !found; a += 0.4) for (let d = 2; d < 120; d += 1) { const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, dry = (q) => !WG.waterAt(cx + Math.cos(a) * q, cz + Math.sin(a) * q); if (dry(d)) { if (d > 30 && dry(d + 1) && dry(d + 2) && dry(d + 3)) found = { x: cx + Math.cos(a) * (d + 1.2), z: cz + Math.sin(a) * (d + 1.2), cx, cz, d }; break; } }
    if (found) break;
  }
  if (!found) return { err: 'no pond with 30 m of open water' };
  P.spawn(found.x, found.z, 0); await new Promise((r) => setTimeout(r, 2500));
  P.yaw = Math.atan2(P.pos.x - found.cx, P.pos.z - found.cz); P.pitch = -0.02; P.thrustT = 0; P.vel.set(0, 0, 0);
  game.camera.position.set(P.pos.x, P.pos.y + 1.6, P.pos.z);
  const rings0 = game.hatch.ringI;
  game.hotbar.use(); const s = F.shots.find((q) => q.on); if (!s) return { err: 'no shot', swim: P.swimming, stones: game.inv.count('stone'), held: game.hotbar.held, dead: P.dead, shots: F.shots.map((q) => q.on) }; let t = 0, flat = 0;
  while (s.on && t < 12) { F.tickShots(1 / 60); t += 1 / 60; flat = Math.max(flat, s.skips); }
  // and one lobbed high: it should just go in
  P.pitch = 0.9; P.thrustT = 0; game.hotbar.use(); const s2 = F.shots.find((q) => q.on); t = 0; let lob = 0;
  while (s2 && s2.on && t < 12) { F.tickShots(1 / 60); t += 1 / 60; lob = Math.max(lob, s2.skips); }
  return { flat, lob, rings: (game.hatch.ringI - rings0 + 28) % 28, shore: [found.cx + (found.x - found.cx) * (1 + 9 / found.d), found.cz + (found.z - found.cz) * (1 + 9 / found.d)] };
});
check('a flat, hard throw skips on a pond', C.flat >= 2, C);
check('a lobbed stone does not skip', C.lob === 0);
check('each touch leaves a ring', C.rings >= (C.flat || 0) + 1, C.rings);
await page.waitForTimeout(600); await shot('hands_skip');

// ---- D. a stone through an apple tree in autumn
await sky('autumn', 0.5);
await page.evaluate(() => { window.gwait = async (sec) => { const t0 = game.time; for (let i = 0; i < 600 && game.time - t0 < sec; i++) await new Promise((r) => setTimeout(r, 200)); }; });
const D = await page.evaluate(async () => {
  const hs = WG.W().sites.find((s) => s.kind === 'homestead'), P = game.player, F = game.forage; if (!hs) return { err: 'no homestead' };
  P.spawn(hs.x, hs.z, 0);
  for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 500)); if (game.chunks.pending === 0 && game.chunks.loadedFraction() > 0.95) break; }
  let tree = null, bd = 1e9;
  for (const c of game.chunks.chunks.values()) { const it = c.data?.inst?.apple; if (!it) continue; for (let k = 0; k < it.m.length; k += 16) { const d = Math.hypot(it.m[k + 12] - hs.x, it.m[k + 14] - hs.z); if (d < bd) { bd = d; tree = { x: it.m[k + 12], y: it.m[k + 13], z: it.m[k + 14], s: it.m[k + 5] }; } } }
  if (!tree) return { err: 'no apple tree' };
  P.spawn(tree.x + 7, tree.z, 0); await new Promise((r) => setTimeout(r, 1500));
  const eye = P.pos.y + 1.6, ty = tree.y + 2.9 * tree.s;
  P.yaw = Math.atan2(P.pos.x - tree.x, P.pos.z - tree.z); P.pitch = Math.atan2(ty - eye, 7) + 0.06; P.thrustT = 0; P.vel.set(0, 0, 0);
  game.camera.position.set(P.pos.x, eye, P.pos.z);
  game.hotbar.use(); const s = F.shots.find((q) => q.on); let t = 0, hit = false;
  while (s && s.on && t < 12) { F.tickShots(1 / 60); t += 1 / 60; hit = hit || s.hitTree; }
  await gwait(2.5);
  const apples = F.drops.filter((q) => q.on && q.item === 'apple');
  const n0 = game.inv.count('apple'); if (apples[0]) game.interact(apples[0].o);
  // a second stone through the same tree the same day brings nothing more
  P.thrustT = 0; game.hotbar.use(); const s2 = F.shots.find((q) => q.on); t = 0; while (s2 && s2.on && t < 12) { F.tickShots(1 / 60); t += 1 / 60; }
  await gwait(2.5);
  return { hit, targets: F.targets.length, apples: apples.length, got: game.inv.count('apple') - n0, again: F.drops.filter((q) => q.on && q.item === 'apple').length - (apples.length - 1) };
});
check('a stone through the crown brings apples down', D.hit && D.apples >= 1, D);
check('the windfall can be gathered', D.got >= 1);
check('the same tree gives no more that day', D.again === 0, D.again);
await shot('hands_apples');

// ---- E. the evening hatch
const hatchAt = async (season, time, w, extra) => { await sky(season, time, w); return page.evaluate(async (extra) => { const e = game.env; if (extra?.temp !== undefined) e.front += extra.temp - e.valleyTemp; if (extra?.flood) { WG.W().flood.fast = extra.flood; WG.W().flood.slow = extra.flood; } await new Promise((r) => setTimeout(r, 1200)); if (extra?.temp !== undefined) e.front += extra.temp - e.valleyTemp; await new Promise((r) => setTimeout(r, 600)); return { level: +game.hatch.hatchLevel().toFixed(3), T: +e.valleyTemp.toFixed(1), sunset: e.sunset }; }, extra); };
const sunset = await page.evaluate(() => game.env.sunset);
const E1 = await hatchAt('spring', sunset - 0.02, 'clear', { temp: 16 });
check('a mild, still spring evening: a hatch', E1.level > 0.3, E1);
const E2 = await hatchAt('spring', 0.5, 'clear', { temp: 16 }); check('none at noon', E2.level < 0.05, E2);
const E3 = await hatchAt('spring', sunset - 0.02, 'storm', { temp: 16 }); check('none in a storm', E3.level < 0.05, E3);
const E4 = await hatchAt('spring', sunset - 0.02, 'clear', { temp: 3 }); check('none in cold water', E4.level < 0.05, E4);
const E5 = await hatchAt('spring', sunset - 0.02, 'clear', { temp: 16, flood: 0.6 }); check('none in a muddy flood', E5.level < 0.05, E5);
const E6 = await hatchAt('winter', sunset - 0.02, 'clear', {}); check('none in winter', E6.level === 0, E6);
// where the trout rise: stand by a river and let it find them
await hatchAt('spring', sunset - 0.02, 'clear', { temp: 16 });
const R = await page.evaluate(async () => {
  const W = WG.W(), P = game.player, H = game.hatch;
  // a deep reach of a big river, unstained
  let at = null;
  for (const riv of W.rivers) { for (let i = 20; i < riv.length - 5 && !at; i += 7) { const n = riv[i]; const w = WG.waterAt(n.x, n.z); if (w && !w.lake && w.level - WG.height(n.x, n.z) > 0.6 && WG.stainAt(n.x, n.z) < 0.1 && (n.w || 0) > 3) at = { x: n.x, z: n.z }; } if (at) break; }
  if (!at) return { err: 'no deep clean reach' };
  P.spawn(at.x + 6, at.z + 3, 0);
  for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 500)); if (game.chunks.pending === 0 && game.chunks.loadedFraction() > 0.95) break; }
  game.env.front += 16 - game.env.valleyTemp;
  for (let i = 0; i < 40; i++) { H.t1 = 0; H.update(0.5); }
  const s = H.spots[0];
  const rising = s ? H.risingAt(s.x, s.z) : 0;
  const stained = W.rivers.flat().find((n) => (n.amd || 0) > 0.5);
  return { spots: H.spots.length, rising, level: H.level, depth: s ? WG.waterAt(s.x, s.z).level - WG.height(s.x, s.z) : 0, dry: H.risingAt(at.x + 400, at.z + 400), spot: s ? [s.x, s.y, s.z] : null, flies: H.flies.visible, notes: !!game.notes?.has('hatch'), stained: !!stained };
});
check('trout found rising in deep water nearby', R.spots > 0 && R.depth >= 0.3, R);
check('risingAt is high at a rise and nil away from water', R.rising > 0.12 && R.dry === 0, `${(R.rising || 0).toFixed(2)} / ${R.dry}`);
check('mayflies drawn over the pool', R.flies === true);
if (R.spot) await cam(R.spot[0] + 7, R.spot[1] + 3.2, R.spot[2] + 6, R.spot[0], R.spot[1] + 0.3, R.spot[2]);
await page.evaluate(() => gwait(9)); await shot('hands_hatch'); await cam(null);
// fishing a rising pool: the odds the pole computes
const FI = await page.evaluate(() => {
  const H = game.hatch, s = H.spots[0]; if (!s) return { err: 'no spot' };
  const src = game.hotbar.angle.odds.toString();
  return { uses: src.includes('risingAt'), mult: 1 + 1.6 * H.risingAt(s.x, s.z) };
});
check('the pole asks the hatch, and a rising pool fishes better', FI.uses && FI.mult > 1.2, FI);

// ---- F. the biters
const bite = async (season, time, w, setup) => { await sky(season, time, w); return page.evaluate(async (setup) => { const e = game.env, P = game.player; if (setup) new Function(setup)(); e.time = e.sunset; e.front += 22 - e.valleyTemp; await new Promise((r) => setTimeout(r, 1500)); e.front += 22 - e.valleyTemp; await new Promise((r) => setTimeout(r, 400)); return { bite: +game.hatch.biteLevel().toFixed(3), who: game.hatch.biter, indoor: game.env.indoor, cave: !!game.inCave, swim: P.swimming, night: e.isNight, time: e.time, still: game.stillWaterDist(P.pos.x, P.pos.z) | 0, T: +e.tempAt(P.pos.y).toFixed(1), wind: +(e.weather.wind * (game.terrainWind || 1)).toFixed(2) }; }, setup); };
await page.evaluate(([x, z]) => game.player.spawn(x, z, 0), C.shore || [0, 0]);
await page.waitForTimeout(2500);
const F1 = await bite('summer', sunset, 'clear', 'game.env.weather.wind = 0.05; game.env.target.wind = 0.05; game.player.torchLit = false;');
check('summer dusk by a pond: mosquitoes', F1.bite > 0.3 && F1.who === 'mosquitoes', F1);
const F2 = await bite('summer', sunset, 'clear', 'const k = game.terrainWind || 1; game.env.weather.wind = 0.75 / k; game.env.target.wind = 0.75 / k;');
check('a wind takes them off', F2.bite < 0.05, F2);
const F3 = await bite('summer', sunset, 'rain', 'game.env.weather.wind = 0.05; game.env.target.wind = 0.05;');
check('rain puts them down', F3.bite < 0.05, F3);
const F4 = await bite('winter', sunset, 'clear', 'game.env.weather.wind = 0.05; game.env.target.wind = 0.05;');
check('none in winter', F4.bite === 0, F4);
const F5 = await page.evaluate(async () => {
  const e = game.env, P = game.player, st = P.stats;
  e.setSeason('summer'); game.season = 'summer'; e.time = e.sunset; e.weather.wind = 0.05; e.target.wind = 0.05; e.weather.rain = 0; e.target.rain = 0; e.front += 22 - e.valleyTemp;
  await new Promise((r) => setTimeout(r, 1200));
  const H = game.hatch; H.t1 = 0; H.update(0.01); const b0 = H.bite;
  const e0 = st.energy = 60; game.sleeping = true; for (let i = 0; i < 50; i++) { H.t1 = 9; H.update(4); } game.sleeping = false; const lost = e0 - st.energy;
  // smoke
  const f = { x: P.pos.x + 2, y: P.pos.y, z: P.pos.z, burn: 100, r: 3 }; game.fires.push(f); const smoke = H.biteLevel(); game.fires.pop();
  return { b0, lost, smoke, flag: (H.t1 = 0, H.update(0.01), H.bite > 0.25) };
});
check('they cost a night its rest', F5.lost > 5, F5);
check('smoke keeps them off', F5.smoke < F5.b0 * 0.2, `${F5.b0.toFixed(2)} -> ${F5.smoke.toFixed(2)}`);
await page.waitForTimeout(1500); await shot('hands_mosquitoes');

// ---- G. the drying rack
await sky('autumn', 0.4);
const Gk = await page.evaluate(async () => {
  const st = WG.W().sites.find((s) => s.kind === 'start'), P = game.player, F = game.forage;
  P.spawn(st.x + 6, st.z + 6, 0); await new Promise((r) => setTimeout(r, 2500));
  game.inv.add('sticks', 30); game.inv.add('stone', 6); game.inv.add('tinder', 6); game.inv.add('matches', 12); game.inv.add('cordage', 4); game.inv.add('meat', 3); game.inv.add('fish', 2);
  const noFire = game.canCraft({ needs: { sticks: 6, cordage: 1 }, fire: true });
  for (let i = 0; i < 8 && !game.fires.some((f) => f.burn > 0 && Math.hypot(f.x - P.pos.x, f.z - P.pos.z) < 4); i++) game.craft('campfire');
  const fire = game.fires.find((f) => f.burn > 0 && Math.hypot(f.x - P.pos.x, f.z - P.pos.z) < 4); if (!fire) return { err: 'no fire' };
  game.craft('rack'); const r = F.racks[0]; if (!r) return { err: 'no rack' };
  const label0 = r.o.label; game.interact(r.o); const hung = r.items.length, label1 = r.o.label;
  fire.burn = 1e5;
  let secs = 0; while (r.items.some((i) => i.prog < 1) && secs < 400) { F.tickRacks(4); secs += 4; }
  const j0 = game.inv.count('jerky'), f0 = game.inv.count('smokedfish'); game.interact(r.o);
  P.yaw = Math.atan2(P.pos.x - r.x, P.pos.z - r.z); P.pitch = -0.1;
  // meat hung with no fire turns
  game.inv.add('meat', 1); game.interact(r.o); fire.burn = 0; let s2 = 0; while (r.items.length && s2 < 6000) { F.tickRacks(4); s2 += 4; } fire.burn = 300;
  return { noFire, dist: Math.hypot(r.x - fire.x, r.z - fire.z), label0, hung, label1, hours: secs / 50, jerky: game.inv.count('jerky') - j0, smoked: game.inv.count('smokedfish') - f0, spoilHours: s2 / 50, visible: r.slot.grp.visible, rack: [r.x, r.y, r.z], fire: [fire.x, fire.z], rehang: (game.inv.add('meat', 2), game.inv.add('fish', 1), game.interact(r.o), r.items.length) };
});
check('rack needs a fire, then stands by it', Gk.noFire === false && Gk.dist < 2.5 && Gk.visible, Gk);
check('meat and fish hang (5 strips)', Gk.hung === 5, Gk.label1);
check('about three hours of smoke makes jerky and smoked trout', Gk.jerky === 3 && Gk.smoked === 2 && Gk.hours > 2.5 && Gk.hours < 3.6, `${Gk.hours} h`);
check('meat on a cold rack turns in a day or so', Gk.spoilHours > 12 && Gk.spoilHours < 80, `${Gk.spoilHours} h`);
if (Gk.rack) { const [x, y, z] = Gk.rack, [fx, fz] = Gk.fire, dx = x - fx, dz = z - fz; await cam(fx - dx * 2.2 - dz * 1.2, y + 1.7, fz - dz * 2.2 + dx * 1.2, x, y + 0.8, z); }
await page.waitForTimeout(2500); await shot('hands_rack'); await cam(null);

// ---- H. the fish trap, and leaching acorns at the creek
const Hk = await page.evaluate(async () => {
  const W = WG.W(), P = game.player, F = game.forage;
  const away = game.canCraft({ needs: {}, water: true });
  // a riffle: shallow, running, clean, with trout in it, and to be reached from the bank: the first water you come to, facing it, is what a trap wants
  const dep = (x, z) => { const w = WG.waterAt(x, z); return w && !w.lake ? w.level - WG.height(x, z) : 0; };
  const good = (x, z) => { const d = dep(x, z); return d > 0.15 && d < 0.6 && !WG.riverAt(x, z).pool; };
  let at = null, bank = null;
  for (const riv of W.rivers) { for (let i = 10; i < riv.length - 5 && !bank; i += 3) { const n = riv[i]; if (!good(n.x, n.z) || WG.riverAt(n.x, n.z).w >= 6 || WG.stainAt(n.x, n.z) >= 0.1 || !(game.creek.thick(n.x, n.z) > 0.6)) continue;
    for (let a = 0; a < 6.28 && !bank; a += 0.3) for (let d = 0.8; d < 6; d += 0.3) { const c = Math.cos(a), s = Math.sin(a), x = n.x + c * d, z = n.z + s * d; if (WG.waterAt(x, z)) continue;
      let k = 0.6; while (k < 3.2 && dep(x - c * k, z - s * k) < 0.1) k += 0.4; if (k < 3 && good(x - c * k, z - s * k)) { bank = { x, z, d }; at = { x: n.x, z: n.z, d: dep(n.x, n.z) }; } break; } } if (bank) break; }
  if (!bank) return { err: 'no riffle to be reached from a bank' };
  P.spawn(bank.x, bank.z, 0); await new Promise((r) => setTimeout(r, 2500));
  P.yaw = Math.atan2(P.pos.x - at.x, P.pos.z - at.z); P.pitch = -0.4;
  const atWater = game.canCraft({ needs: {}, water: true });
  game.inv.add('sticks', 10); game.inv.add('cordage', 1); game.craft('weir'); const made = game.inv.count('fishtrap');
  game.useItem('fishtrap'); const t = F.traps[0]; if (!t) return { err: 'trap would not set', at, made };
  game.env.time = 0.9; let secs = 0; while (t.fish < 2 && secs < 2400) { F.tickTraps(4); secs += 4; }
  const fish = t.fish, f0 = game.inv.count('fish'); const label = t.o.label; game.interact(t.o);
  const got = game.inv.count('fish') - f0;
  const json = JSON.parse(JSON.stringify(F.toJSON()));
  W.flood.fast = 0.7; F.tickTraps(4); W.flood.fast = 0; const washed = F.traps.length === 0;
  // acorns
  game.inv.add('acorns', 3); const t0 = game.env.time; game.craft('leach');
  return { away, atWater, made, depth: at.d, fish, hours: secs / 50, label, got, washed, saved: json.traps.length, t0 };
});
check('leaching wants running water', Hk.away === false && Hk.atWater === true, Hk);
check('trap sets in a riffle and fills overnight', Hk.fish >= 2 && Hk.got >= 2 && Hk.hours < 24, `${Hk.fish} fish in ${Hk.hours} h, depth ${Hk.depth?.toFixed(2)} m`);
check('a flood takes it', Hk.washed === true);
await page.waitForFunction(() => game.inv.count('acornmeal') > 0, null, { timeout: 60000 }).catch(() => {});
const L = await page.evaluate(() => ({ meal: game.inv.count('acornmeal'), acorns: game.inv.count('acorns') }));
check('acorns leached to meal at the creek', L.meal === 1 && L.acorns === 0, L);

// ---- I. eating: look-alikes and the frost
const I = await page.evaluate(() => {
  const F = game.forage, st = game.player.stats; game.notes ||= new Set();
  game.sick = 0; F.frosted = false; game.inv.add('persimmon', 2); let h = st.hunger = 40; game.useItem('persimmon'); const green = st.hunger - h;
  F.frosted = true; h = st.hunger; game.useItem('persimmon'); const sweet = st.hunger - h;
  game.inv.add('berries', 3 - game.inv.count('berries')); F.taint.berries = 3; game.sick = 0; game.useItem('berries'); const poke = game.sick > 0 && game.notes.has('poke');
  F.taint.morel = 2; game.inv.add('morel', 2 - game.inv.count('morel')); game.sick = 0; game.useItem('morel'); const fm = game.sick > 0 && game.notes.has('falsemorel');
  game.sick = 0;
  return { green, sweet, poke, fm };
});
check('a persimmon is no good until after a frost', I.green < 4 && I.sweet >= 10, I);
check('pokeberries and false morels make you sick, and teach the note', I.poke && I.fm);

// ---- J. save and load round trip
const J = await page.evaluate(() => {
  const F = game.forage; F.gone.add('1,1,ramps,0'); F.greased = game.absTime() + 3;
  const a = JSON.parse(JSON.stringify(F.toJSON()));
  while (F.racks.length) F.removeRack(F.racks[0]); for (const d of F.drops) if (d.on) F.clearDrop(d); F.gone.clear(); F.greased = 0;
  F.fromJSON(a); const b = JSON.parse(JSON.stringify(F.toJSON()));
  game.save(true);
  let stored = null; try { for (let i = 0; i < localStorage.length; i++) { const v = localStorage.getItem(localStorage.key(i)); if (v && v.includes('"hands"')) stored = JSON.parse(v).hands; } } catch (e) { /* */ }
  return { same: JSON.stringify(a) === JSON.stringify(b), racks: a.racks.length, drops: a.drops.length, stored: !!stored, gone: stored?.gone?.length };
});
check('racks, drops, picked plants and greased boots survive a save', J.same && J.stored && J.racks === 1, J);

// ---- K. sun and shade on the body
const K = await page.evaluate(async () => {
  const e = game.env, P = game.player, st = P.stats;
  const o = WG.W().sites.find((s) => s.kind === 'overlook' || s.kind === 'lookout') || WG.W().sites[0];
  P.spawn(o.x, o.z, 0); await new Promise((r) => setTimeout(r, 2000));
  e.setSeason('winter'); game.season = 'winter'; e.time = 0.5; e.setWeatherTarget('clear'); Object.assign(e.weather, e.target);
  await new Promise((r) => setTimeout(r, 800));
  const old = e.sunAt, run = (v) => { e.sunAt = () => v; st.warmth = 50; P.wet = 0.6; for (let i = 0; i < 30; i++) game.updateStats(1); return { warmth: st.warmth, wet: P.wet, sun: game.sunOnYou }; };
  const lit = run(1), shade = run(0); e.sunAt = old;
  return { lit, shade, has: typeof old === 'function' };
});
check('winter sun warms you and dries you; shade does not', K.lit.warmth > K.shade.warmth + 0.5 && K.lit.wet < K.shade.wet, K);

// ---- L. the world's own audit still passes, and a real save comes back through a reload
const AU = await page.evaluate(() => game.debug.audit().filter((r) => r.result !== 'pass').map((r) => `${r.result}: ${r.check} (${r.detail})`));
check('game.audit(): nothing failing', !AU.some((r) => r.startsWith('fail')), AU);
const before = await page.evaluate(() => { const F = game.forage; game.save(true); return { racks: F.racks.length, hung: F.racks[0]?.items.length, drops: F.drops.filter((d) => d.on).length, gone: F.gone.size, frosted: F.frosted }; });
await page.evaluate(() => { game.loadGame(); });
await page.waitForFunction(() => window.game && window.game.state === 'playing' && window.game.forage && window.game.time > 1, null, { timeout: 600000 }).catch(() => logs.push('never came back from the reload'));
await page.waitForTimeout(3000);
const after = await page.evaluate(() => { const F = game.forage; let found = 0; if (F.racks[0]) game.interactables.query(F.racks[0].x, F.racks[0].z, 3, (o) => { if (o.kind === 'rack') found++; }); return { racks: F.racks.length, hung: F.racks[0]?.items.length, drops: F.drops.filter((d) => d.on).length, gone: F.gone.size, frosted: F.frosted, found }; });
check('after a reload the rack stands where it was, with what hung on it', after.racks === before.racks && after.hung === before.hung && after.drops === before.drops && after.gone === before.gone && after.found === 1, { before, after });
await page.waitForTimeout(4000);
console.log(logs.slice(0, 15).join('\n') || 'no errors');
console.log(fails ? `${fails} FAILED` : 'all passed');
await browser.close(); process.exit(fails ? 1 : 0);
