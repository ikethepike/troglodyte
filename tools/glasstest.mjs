// tools/glasstest.mjs — the field glasses (game/glass.js): the power by the wheel, the sway and what steadies it, a sight
// taken against the real ground and laid off from where you reckon you are, sky, fog, and an animal named or hidden.
// OUT=dir photographs each power (needs frames: slow with no GPU). PORT=5199 SEED=4242 node tools/glasstest.mjs
import { open, ok, failed } from './_page.mjs';
const OUT = process.env.OUT;
const { browser, page, logs } = await open(`seed=${process.env.SEED || 4242}&season=autumn`, OUT ? { frames: true, w: 960, h: 600 } : {});
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.locked = true; game.settings.glance = false; game.env.time = 0.45; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9;
  Object.assign(game.env.weather, { fog: 0, rain: 0, storm: 0, wind: 0.2 }); game.inv.add('glasses', 1); game.toasts = []; const t = game.toast.bind(game); game.toast = (s, b) => { game.toasts.push(s); t(s, b); };
  const g = game, P = g.player; window.H = g.hotbar; window.GL = H.glass;
  window.step = (n = 1) => { for (let i = 0; i < n; i++) { g.time += 1 / 30; P.update(1 / 30, g.input); H.update(1 / 30); g.camera.updateMatrixWorld(true); } };
  H.select('glasses'); H.use(); step(40);
});
const A = await page.evaluate(() => { const o = [game.camera.fov]; GL.turn(1); step(60); o.push(game.camera.fov); GL.turn(1); o.push(GL.i); GL.turn(-1); GL.turn(-1); GL.turn(-1); step(60); o.push(game.camera.fov, GL.i); GL.turn(1); step(60); return o; });
ok('three powers, 4, 6 and 10, and no more', Math.abs(A[0] - 14.3) < 0.1 && Math.abs(A[1] - 8.6) < 0.1 && A[2] === 2 && Math.abs(A[3] - 21.3) < 0.1 && A[4] === 0, A.map((v) => v.toFixed(1)).join(' '));
const S = await page.evaluate(() => {
  const g = game, amp = () => { let m = 0; for (let i = 0; i < 150; i++) { step(); m = Math.max(m, Math.hypot(GL.swayX, GL.swayY)); } return m * 1000; };
  const P = g.player; P.stats.stamina = 100; const free = amp(); g.input.down.add('KeyC'); step(20); const low = amp(); g.input.down.delete('KeyC'); step(20);
  g.input.down.add('ShiftLeft'); step(30); let held = 0; for (let i = 0; i < 90; i++) { step(); held = Math.max(held, Math.hypot(GL.swayX, GL.swayY) * 1000); } step(90); const blown = GL.blown > 0; g.input.down.delete('ShiftLeft'); step(150);
  H.use(); step(60); const down = Math.hypot(GL.swayX, GL.swayY); H.use(); step(40); return { free, low, held, blown, down };
});
ok('crouching steadies them, a held breath more', S.low < S.free * 0.7 && S.held < S.free * 0.35, `free ${S.free.toFixed(1)}, crouched ${S.low.toFixed(1)}, breath held ${S.held.toFixed(1)} mrad`);
ok('and held to the end you are blown', S.blown); ok('no sway with them down', S.down === 0);
// from high in the air over where you stand, a sight every way round: checked against the ground it hit
const R = await page.evaluate(() => {
  const g = game, P = g.player, cam = g.camera; g.marks = []; let n = 0, worst = 0, off = 0, longest = 0;
  const y0 = cam.position.y; cam.position.y += 60; g.fixHere(); g.reck.ex = P.pos.x + 150; g.reck.ez = P.pos.z - 80;
  for (let i = 0; i < 48; i++) { cam.rotation.set(-0.1, i / 48 * 6.283, 0, 'YXZ'); cam.updateMatrixWorld(true); const h = GL.cast(); if (!h || h.d < 40) continue; const m = GL.sight(); if (!m) continue; n++; longest = Math.max(longest, h.d);
    const d = Math.hypot(m.x - g.reck.ex, m.z - g.reck.ez); if (Math.max(Math.abs(m.x), Math.abs(m.z)) < WG.HALF - 1) { worst = Math.max(worst, Math.abs(d - h.d) / h.d); off = Math.max(off, Math.hypot(m.x - h.x - 150, m.z - h.z + 80) / h.d); } }
  const said = g.toasts.at(-1), many = g.marks.length;
  cam.rotation.set(1.2, 0, 0, 'YXZ'); cam.updateMatrixWorld(true); GL.sight(); const sky = g.toasts.at(-1), after = g.marks.length;
  g.env.weather.fog = 1; const thick = GL.reach(); g.env.weather.fog = 0; cam.position.y = y0; return { n, worst, off, longest, said, many, sky, after, thick };
});
ok('sights read within a few per cent', R.n > 10 && R.worst < 0.06, `${R.n} sights to ${R.longest.toFixed(0)} m, worst ${(R.worst * 100).toFixed(1)}%`);
ok('laid off from where you reckon you are', R.off < 0.07, `"${R.said}"`); ok('never more than 40 marks', R.many <= 40);
ok('nothing to sight on in the sky', /sky/.test(R.sky) && R.after === R.many); ok('fog shuts them in', R.thick < 1000);
// the survey: from 40 m up, a slow pan right round; what is behind the skyline or out of the field stays off the map
const V = await page.evaluate(() => {
  const g = game, P = g.player, N = g.nav, eye = P.pos.y + 40, clear = () => { N.seen.fill(0); GL.run.fill(0); GL.done?.fill(0); }, km = () => N.seen.reduce((a, v) => a + v, 0) * 64 / 1e6, pan = (sec, turn = 6.283) => { const n = sec * 30, y = P.yaw; const T = []; for (let i = 0; i < n; i++) { P.yaw = y + i / n * turn; const t = performance.now(); GL.survey(1 / 30, eye); T.push(performance.now() - t); } for (let i = 0; i < 9; i++) GL.survey(1 / 30, eye); /* (the last lines run out) */ P.yaw = y; T.sort((a, b) => a - b); return { km: km(), ms: T[Math.floor(T.length * 0.9)], worst: T.at(-1) }; };
  const saved = N.seen.slice(); GL.turn(-1); GL.turn(-1); GL.turn(1); P.pitch = -0.03; clear(); let first = 0, held = 0; const y9 = P.yaw; let by = y9; for (let i = 0; i < 12; i++) { P.yaw = y9 + i * 0.524; clear(); for (let j = 0; j < 15; j++) GL.survey(1 / 30, eye); if (km() > held) { held = km(); by = P.yaw; } } P.yaw = by; clear(); GL.survey(1 / 30, eye); first = km(); for (let i = 0; i < 14; i++) GL.survey(1 / 30, eye); // (down the most open line of twelve)
  let out = 0; for (let k = 0; k < N.seen.length; k++) if (N.seen[k]) { const x = -WG.HALF + (k % WG.GRID + 0.5) * 8 - P.pos.x, z = -WG.HALF + ((k / WG.GRID | 0) + 0.5) * 8 - P.pos.z; let a = Math.atan2(x, -z) + P.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.hypot(x, z) > 150 && Math.abs(a) > GL.half + 0.08) out++; }
  clear(); const flick = pan(1.5); clear(); const slow = pan(12); let far = 0; for (let k = 0; k < N.seen.length; k++) if (N.seen[k]) far = Math.max(far, Math.hypot(-WG.HALF + 4 + k % WG.GRID * 8 - P.pos.x, -WG.HALF + 4 + (k / WG.GRID | 0) * 8 - P.pos.z)); const reach = GL.reach(); clear(); P.pitch = 1; const sky = pan(4).km; P.pitch = 0;
  // (the old way, for a measure: thirty rays a frame in a narrow cone, over the same second and a half, as fast as it could be turned before all was a blur: 0.35 rad/s)
  clear(); const y = P.yaw; for (let i = 0; i < 45; i++) N.gaze(P.pos.x, P.pos.z, eye, y + i / 45 * 0.52, 0.11, 5000, 30, 25); const old = km();
  N.seen.set(saved); return { first, held, out, flick, slow, sky, old, far, reach };
});
ok('it rolls out from you', V.first < V.held * 0.5, `${V.first.toFixed(3)} km² in the first frame, ${V.held.toFixed(2)} in half a second`);
ok('only what is in the field', V.out === 0, `${V.out} cells outside it`); ok('nothing from the sky', V.sky < 0.01);
ok('a quick pan right round takes in most of what a slow one does', V.flick.km > V.slow.km * 0.7, `${V.flick.km.toFixed(2)} km² in 1.5 s, ${V.slow.km.toFixed(2)} in 12`);
ok('and far more than the old way in the time', V.flick.km > V.old * 1.5, `${V.old.toFixed(2)} km²`);
ok('cheaply', V.flick.ms < 6, `nine frames in ten under ${V.flick.ms.toFixed(1)} ms, the worst ${V.flick.worst.toFixed(1)}`);
ok('nothing past their reach', V.far < V.reach * 1.05 + 20, `${V.far.toFixed(0)} m of ${V.reach.toFixed(0)}`);
// a deer put where they point, in the clear; then the hill between
const B = await page.evaluate(async () => {
  const g = game, P = g.player, D = g.fauna.deer[0], o = g.camera.position, N0 = (await import('/src/world/worldgen.js')).height; let best = null;
  for (let i = 0; i < 64 && !best; i++) for (const d of [70, 50, 30, 20, 12]) { const a = i / 64 * 6.283, x = P.pos.x - Math.sin(a) * d, z = P.pos.z - Math.cos(a) * d, y = N0(x, z), v = o.clone().set(x, y + 0.8, z).sub(o); if (GL.clear(o, v, v.length())) { best = { a, d, x, y, z, v }; break; } }
  if (!best) { let gr = 0, tr = 0; const rs = {}; g.colliders.query(P.pos.x, P.pos.z, 20, (c) => { if (c.kind === 2) { tr++; rs[(c.r || 0).toFixed(1)] = (rs[(c.r || 0).toFixed(1)] || 0) + 1; } }); return { said: `none in the clear: ${o.y - P.pos.y} up, ground ${N0(P.pos.x, P.pos.z) - P.pos.y}, ${tr} trunks ${JSON.stringify(rs)}`, hid: 1, d: 0 }; }
  D.pos.set(best.x, best.y, best.z); D.m.position.copy(D.pos); D.m.visible = true; D.state = 'graze'; D.t = 0;
  P.yaw = best.a; P.pitch = Math.atan2(best.v.y, best.d); step(40); const said = GL.nameEl.textContent, line = GL.lineEl.textContent;
  D.m.position.y -= 30; step(20); const hid = GL.nameEl.textContent; D.m.position.y += 30; P.yaw += 1; step(20); return { said, line, hid, away: GL.nameEl.textContent, d: best.d };
});
ok('a deer in the middle is named', !!B && /^A (doe|buck|fawn), grazing · \d+ m$/.test(B.said), B && `"${B.said}" / "${B.line}" at ${B.d} m`);
ok('not with the ground between, nor off to the side', !!B && !B.hid && !B.away);
// what they fix is drawn in on the land, at once; and they come down when you take to the air, or die
const C = await page.evaluate(() => {
  const g = game, N = g.nav, keep = N.seen.slice(), w = N.wash; N.seen.fill(0); w.born.fill(-1); w.live.length = 0; GL.ox = undefined; GL.done.fill(0);
  g.player.pitch = -0.05; for (let i = 0; i < 20; i++) { g.player.yaw += 0.314; GL.survey(1 / 30, g.player.pos.y + 14); N.updateWash(1 / 30); } for (let i = 0; i < 10; i++) N.updateWash(1 / 30); let lit = 0, blocks = w.live.length; for (const b of w.live) if (w.data[b * 2] > 20 || w.data[b * 2 + 1] > 20) lit++; N.seen.set(keep);
  const look = () => ({ fov: g.camera.fov, dark: +H.overlay.style.opacity, scale: +GL.scale.style.opacity }), up = () => { H.raised = true; step(40); return g.camera.fov; };
  const u1 = up(); g.setFly(true); const fly = look(); g.setFly(false); const u2 = up(), od = g.ui.openDeath; g.ui.openDeath = () => {}; g.onDeath('fall'); const dead = look(); g.state = 'playing'; g.ui.openDeath = od;
  return { blocks, lit, u1, fly, u2, dead };
});
ok('the country they fix is drawn in quickly', C.blocks > 20 && C.lit > C.blocks * 0.6, `${C.lit} of ${C.blocks} blocks lit, a third of a second after a look right round`);
const down = (v) => v.fov === 74 && !v.dark && !v.scale;
ok('down when you fly', C.u1 < 20 && down(C.fly), JSON.stringify(C.fly)); ok('and when you die', C.u2 < 20 && down(C.dead), JSON.stringify(C.dead));
if (OUT) { // from a rock overlook, down its most open line, at each power as the survey runs out; then the map
  await page.evaluate(async () => {
    const { W } = await import('/src/world/worldgen.js'), g = game, P = g.player, s = W.sites.find((q) => q.kind === 'lookout') || W.sites.find((q) => q.kind === 'overlook'); P.spawn(s.x + 4, s.z, 0); g.fixHere();
    const N = g.nav, keep = N.seen.slice(), eye = P.pos.y + 12; let by = 0, bn = 0; GL.i = 1;
    for (let i = 0; i < 16; i++) { P.yaw = i * 0.393; N.seen.fill(0); GL.ox = undefined; GL.done?.fill(0); let n = 0; for (let j = 0; j < 20; j++) n += GL.survey(1 / 30, eye); if (n > bn) { bn = n; by = P.yaw; } }
    N.seen.set(keep); GL.ox = undefined; P.yaw = by; P.pitch = -0.03; H.raised = true;
    const u = P.update.bind(P); P.update = (d, i) => { u(d, i); g.camera.position.y += 12; g.camera.updateMatrixWorld(true); }; // (as if from the tower)
    const v = GL.survey.bind(GL); GL.survey = (d, e) => v(d, e + 12); GL.raises = 0;
  });
  await page.waitForTimeout(9000);
  for (const [i, p] of [4, 6, 10].entries()) { await page.evaluate((i) => { GL.i = i; }, i); await page.waitForTimeout(7000); await page.evaluate(() => { game.nav.seen.fill(0); GL.ox = undefined; GL.done.fill(0); GL.cells = 0; }); await page.waitForTimeout(2500); await page.screenshot({ path: `${OUT}/glass_${p}.png` }); }
  await page.evaluate(() => { game.openBook('map'); }); await page.waitForTimeout(1500); await page.screenshot({ path: `${OUT}/glass_map.png` });
}
ok('no page errors', !logs.length, logs.slice(0, 3).join(' | '));
await browser.close(); console.log(failed() ? `${failed()} failed` : 'all passed'); process.exit(failed() ? 1 : 0);
