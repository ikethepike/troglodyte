// A fire tower (world/landmarks.js buildLookout), its ladder (game/climbswim.js) and what is set down up there. The clock
// is stepped by hand at 60 a second. Is every timber solid where it is drawn, and does nothing come down at rest? Do you go
// up the ladder and down it by your own hands, without a jerk, a hand always on a rung, turn back half way, and fall if you
// let go? Does all you set down in the cab stay in the cab, through a save? And when the legs go, does it all come down?
//   PORT=5199 SEED=4242 OUT=dir node tools/towertest.mjs      (OUT: photographs; PART=save: only the save; PART=room: only
//   the cab as a room, its roof, the rain and a fire in it; apart so they can be run side by side)
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT;
const browser = await launch(), page = await browser.newPage({ viewport: { width: +(E.W || 640), height: +(E.H || 400) } });
const errs = []; page.on('pageerror', (e) => /Pointer Lock/.test(e.message) || errs.push(e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error' && !/Pointer Lock/.test(m.text())) errs.push(m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 240000 });
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const shot = async (n) => { if (OUT) { await page.evaluate(() => step(1, true)); await page.screenshot({ path: `${OUT}/${n}.png` }); } };
const T0 = await page.evaluate(async () => {
  const g = game, P = g.player; g.newGame(); g.ui.hide(); g.env.holdYear = true; g.env.time = 0.45; g.env.nextWeather = 1e9; g.eventT = 1e9;
  Object.assign(g.env.weather, { fog: 0, rain: 0, cloud: 0.2, wind: 0.2, storm: 0 }); g.locked = true; g.settings.glance = false; g.hurtLog = [];
  const hurt = P.hurt.bind(P); P.hurt = (n, w) => { g.hurtLog.push([n, w]); if (!g.noHurt) hurt(n, w); }; g.noHurt = true;
  document.getElementById('hud')?.style.setProperty('display', 'none');
  const real = Object.getPrototypeOf(g).frame, raf = window.requestAnimationFrame.bind(window); g.frame = () => {};
  window.step = (n, draw = false, each = null) => { const post = g.post.render; for (let i = 0; i < n; i++) { g.last = 0; window.requestAnimationFrame = () => 0; g.post.render = draw && i === n - 1 ? post : () => {}; real.call(g, 1000 / 60); if (each) each(i); } g.post.render = post; window.requestAnimationFrame = raf; };
  const k0 = g.input.key.bind(g.input), p0 = g.input.pressed.bind(g.input); let codes = [], hit = null;
  g.input.key = (c) => codes.includes(c) || k0(c); g.input.pressed = (c) => c === hit || p0(c);
  window.held = (c) => { codes = c; }; window.press = (c) => { hit = c; step(1); hit = null; };
  const s = WG.site('lookout'); let io = null; g.interactables.query(s.x, s.z, 6, (o) => { if (o.ladder && o.up) io = o; });
  const D = window.D = io.ladder, S = window.S = g.structures.list.find((q) => Math.hypot(q.x - s.x, q.z - s.z) < 1 && q.members.length > 60);
  window.at = (side, out, y) => { P.spawn(D.x + D.side.x * side + D.out.x * out, D.z + D.side.z * side + D.out.z * out, Math.atan2(D.out.x, D.out.z)); if (y != null) P.pos.y = y; step(2); };
  at(0, 1.4); for (let i = 0; i < 400; i++) { step(1); await new Promise((r) => setTimeout(r, 20)); if (i > 20 && g.chunks.loadedFraction() > 0.95 && !g.chunks.pending) break; } at(0, 1.4); step(20);
  // (how far out of the tower's middle, and to the side: the cab is 2 m each way)
  window.cab = (o) => { const x = o.x - s.x, z = o.z - s.z, a = x * D.side.x + z * D.side.z, b = x * D.out.x + z * D.out.z; return Math.abs(a) < 1.9 && Math.abs(b) < 1.9 && Math.abs((o.y ?? 0) - D.y1) < 0.12; };
  const fell = S.settle('audit').length + S.settle('test').length;
  return { n: S.members.length, fell, down: S.members.filter((m) => !m.standing).length, own: S.cols.filter((c) => c.own).length, loose: S.members.filter((m) => !S.cols.some((c) => c.ms.includes(m.i))).length, h: D.y1 - D.y0 };
});
ok(!T0.fell && !T0.down, `${T0.n} timbers, all standing at rest (${T0.fell} fell)`);
ok(T0.loose <= 3, `${T0.own} colliders of their own; ${T0.loose} parts without (roof, finder, a lid)`);
await page.evaluate(() => { game.debugCam = { x: D.x + D.out.x * 13 + D.side.x * 9, y: D.y0 + 7, z: D.z + D.out.z * 13 + D.side.z * 9, yaw: Math.atan2(D.out.x * 13 + D.side.x * 9, D.out.z * 13 + D.side.z * 9), pitch: 0.06 }; }); await shot('tower'); await page.evaluate(() => { game.debugCam = null; });

if (E.PART === 'save') {
  const was = await page.evaluate(() => {
    const g = game, P = g.player, I = g.inv; at(-1.2, -0.75, D.y1); for (const [k, n] of [['sticks', 40], ['stone', 5], ['tinder', 5], ['cordage', 6], ['snare', 1]]) I.add(k, n); P.torchLit = true; P.numb = 0;
    g.craft('campfire'); g.work.stack(); g.useItem('snare'); g.forage.buildRack(); P.pitch = -1.2; P.thrustT = 0; g.focus = null; g.forage.throwStone(); step(200); g.save(true); return P.pos.toArray();
  });
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`); await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 240000 });
  const now = await page.evaluate(() => {
    const g = game; g.frame = () => {}; g.loadGame(true); const s = WG.site('lookout'), f = g.floors.find((q) => q.high && Math.hypot(q.x - s.x, q.z - s.z) < 1), on = (x, z, y) => Math.abs(y - f.y) < 0.12 && !!g.inside([f], x, z);
    return { state: g.state, you: g.player.pos.toArray(), fire: g.fires.some((q) => on(q.x, q.z, q.y)), pile: g.work.piles.some((q) => on(q.x, q.z, q.mesh.position.y)), snare: g.snares.some((q) => on(q.x, q.z, q.mesh.position.y - 0.15)), rack: g.forage.racks.some((q) => on(q.x, q.z, q.slot.grp.position.y)), stone: g.forage.drops.some((q) => q.on && on(q.o.x, q.o.z, q.o.y)), perched: g.perched.length };
  });
  ok(now.state === 'playing' && Math.hypot(...was.map((v, i) => v - now.you[i])) < 0.1, 'you wake in the cab, where you saved');
  for (const k of ['fire', 'pile', 'snare', 'rack', 'stone']) ok(now[k], `${k} still in the cab after a save`); ok(now.perched === 5, `all five will come down with it (${now.perched})`);
  ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | ')); await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
}

if (E.PART === 'room') {
  const rain = (v, snow = false) => page.evaluate(([v, snow]) => { const e = game.env; for (const o of [e.weather, e.target]) if (o) Object.assign(o, { rain: v, cloud: v ? 1 : 0.2, wind: 0.3, storm: 0, fog: 0 }); if (snow) { e.tempAt = () => -5; Object.defineProperty(e, 'precipSnow', { get: () => true, set() {}, configurable: true }); } }, [v, snow]);
  await rain(0.9);
  const spot = (y) => page.evaluate((up) => { const g = game, P = g.player; if (up) at(-1.2, -0.75, D.y1); else at(0.6, -2.1); P.wet = 0.5; step(600); const p = P.pos, e = g.env, R = e.rainU.uRoof.value; return { in: !!e.indoor, wet: P.wet, y: p.y - D.y0, cover: !!g.work.covered(p.x, p.z, p.y), rain: e.rainU.uRain.value, roof: Math.hypot(R.x - S.x, R.y - S.z) < 0.1 && R.z > 2 }; }, y);
  const low = await spot(false), high = await spot(true);
  ok(low.y < 2 && !low.in && !low.cover && low.wet > 0.5, `on the ground under it you are out in the rain (wet 0.50 to ${low.wet.toFixed(2)})`);
  ok(high.y > 10 && high.in && high.cover && high.wet < 0.5, `in the cab you are indoors and drying (wet 0.50 to ${high.wet.toFixed(2)})`);
  ok(high.rain > 0.5 && high.roof, 'you see it rain outside, and none of it falls in the cab');
  const edge = await page.evaluate(() => { const g = game, P = g.player; at(0, -2.14 + 1.95, D.y1); P.yaw = Math.atan2(D.out.x, D.out.z); step(5); const q = g.setDown(1.3, 0.3); return { in: !!g.env.indoor, far: Math.hypot(q.x - P.pos.x, q.z - P.pos.z), cab: cab(q) }; });
  ok(edge.in && edge.far > 0.4 && edge.cab, `at the head of the ladder too, and what you set down goes in ahead of you (${edge.far.toFixed(2)} m)`);
  const dry = await page.evaluate(() => { const cov = (m) => S.covered(m), hi = S.members.filter((m) => m.kind !== 'ladder' && m.obb.c.y > 14.02 && m.obb.c.y < 14.3); return { floor: hi.filter(cov).length, n: hi.length, legs: S.members.filter((m) => m.obb.c.y < 13.5 && cov(m)).length }; });
  ok(dry.n >= 8 && dry.floor === dry.n && !dry.legs, `the cab's boards stay dry, the legs under it do not (${dry.floor} of ${dry.n}, ${dry.legs})`);
  if (OUT) { await page.evaluate(() => { at(0, -1.2, D.y1); game.player.yaw += Math.PI; game.player.pitch = 0; step(60); }); await shot('cab_rain'); }
  const fire = await page.evaluate(() => {
    const g = game, P = g.player, I = g.inv, o = {}; at(-1.2, -0.75, D.y1); I.add('sticks', 20); I.add('stone', 6); I.add('tinder', 5); P.torchLit = true; P.numb = 0; g.work.wet = 0; const said = []; const t0 = g.toast.bind(g); g.toast = (m, b) => { said.push(m); t0(m, b); };
    g.work.placePile(D.x - D.out.x * 1 + D.side.x * 1, D.z - D.out.z * 1 + D.side.z * 1, 6, 0.8, D.y1); const p = g.work.piles.at(-1); g.craft('campfire'); const f = g.fires.at(-1), b0 = f.burn; o.up = cab(f);
    step(1200); o.lost = b0 - f.burn; o.pile = p.wet; o.label = g.labelFor(f.interact); g.houseFire.speed = 6; let k = 0, smoke = 0; for (; k < 60 && !g.houseFire.burning.has(S); k++) { step(60); smoke = Math.max(smoke, g.houseFire.inSmoke, g.houseFire.burning.has(S) ? 0 : g.houseFire.smokes.filter((q) => q.rate > 0).length); f.burn = Math.max(f.burn, 100); } o.caught = 20 + k * 6; o.burns = g.houseFire.burning.has(S); o.smoke = smoke; g.houseFire.speed = 1; g.houseFire.burning.clear(); f.burn = 0; o.said = said; return o;
  });
  ok(fire.up && fire.lost < 22, `twenty seconds of hard rain take nothing off a fire in the cab but what it burns (${fire.lost.toFixed(1)} s)`);
  ok(fire.pile < 0.8, `a wet woodpile dries there (0.80 to ${fire.pile.toFixed(3)})`);
  ok(fire.smoke < 0.05 && fire.burns, `its smoke goes out at the sides, and the boards under it catch, in ${fire.caught} s (${fire.label})`);
  if (OUT) { await rain(0.9, true); await page.evaluate(() => { at(0, -1.2, D.y1); game.player.yaw += Math.PI; step(90); }); await shot('cab_snow'); }
  const roof = await page.evaluate(() => { at(-1.2, -0.75, D.y1); const m = S.members.find((q) => q.kind === 'roofing'); S.fall(m, 'struck'); S.settle('struck'); step(30); return { in: !!game.env.indoor, y: game.player.pos.y - D.y1 }; });
  ok(!roof.in && Math.abs(roof.y) < 0.1, 'the roof off it, you are out in the weather again');
  ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | ')); await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
}

// ---- walked into
const walk = await page.evaluate(() => {
  const g = game, P = g.player, out = {}, go = (n, yaw) => { P.yaw = yaw; held(['KeyW']); step(n); held([]); step(20); return { o: (P.pos.x - D.x) * D.out.x + (P.pos.z - D.z) * D.out.z, s: (P.pos.x - D.x) * D.side.x + (P.pos.z - D.z) * D.side.z, y: P.pos.y - D.y1 }; }, face = Math.atan2(D.out.x, D.out.z);
  at(0, 1.4); out.ladder = go(90, face).o;
  at(0, -2.14 + 1.2, D.y1); const r = []; for (let a = 0; a < 8; a++) { at(0.9, -1.1, D.y1); r.push(go(80, face + a * Math.PI / 4)); }
  out.cab = r.every((q) => Math.abs(q.y) < 0.05 && Math.abs(q.s) < 1.9 && q.o < 0 && q.o > -4.1); out.r = r;
  at(0, -0.7, D.y1); const f = go(60, face); out.stand = f.o; // (straight at the fire-finder)
  return out;
});
ok(walk.ladder > 0.3, `the ladder stops you (${walk.ladder.toFixed(2)} m off it)`);
ok(walk.cab, 'the cab holds you in, walked into eight ways' + (walk.cab ? '' : ' ' + JSON.stringify(walk.r)));
ok(walk.stand > -1.74 + 0.25, `the fire-finder's stand stops you (${(-2.14 - walk.stand).toFixed(2)} m from the middle)`);

// ---- the ladder
const climb = (up) => page.evaluate((up) => {
  const g = game, P = g.player, cs = g.climbswim; if (up) at(0.3, 1.5); else { at(0, -0.9, D.y1); P.yaw += Math.PI; }
  P.pitch = up ? -0.1 : -0.3; g.hotbar.held = 'torch'; P.torchLit = true; step(3); const label = g.focus?.kind === 'climb' && g.labelFor(g.focus); if (!label) return { label, focus: g.focus?.kind };
  press('KeyE'); const R = []; let c = g.camera.position.clone(), y = P.pos.y, i = 0;
  for (; i < 1500 && cs.ladder; i++) step(1, false, () => { const q = g.camera.position, C = cs.ladder; if (!C) return; const mid = C.at > 1 && C.at < C.end - 1.4; R.push({ j: q.distanceTo(c), b: up ? y - P.pos.y : P.pos.y - y, mid, on: [0, 1].some((s) => cs.grip[s].visible && C.holds.some((h) => h.p.distanceTo(cs.grip[s].position) < 0.01)), stow: cs.stow }); c = q.clone(); y = P.pos.y; });
  step(30); const m = R.filter((q) => q.mid);
  return { label, s: i / 60, jerk: Math.max(...R.map((q) => q.j)), back: Math.max(...m.map((q) => q.b)), mid: m.length, off: m.filter((q) => !q.on).length, stow: m.every((q) => q.stow === 1), y: P.pos.y - (up ? D.y1 : WG.groundAt(P.pos.x, P.pos.z)), ground: P.onGround, hands: [...cs.grip, ...cs.loose].some((q) => q.visible), vm: P.vm.visible, hurt: g.hurtLog.length };
}, up);
for (const up of [true, false]) {
  const c = await climb(up), w = up ? 'up' : 'down'; ok(!!c.label, `${w}: "${c.label}"` + (c.label ? '' : JSON.stringify(c))); if (!c.label) continue;
  ok(Math.abs(c.y) < 0.1 && c.ground && !c.hurt, `${w} it in ${c.s.toFixed(1)} s and on your feet (${c.y.toFixed(2)} m off the ${up ? 'cab floor' : 'ground'})`);
  ok(c.jerk < 0.12 && c.back < 0.002, `${w}: smoothly (${(c.jerk * 100).toFixed(1)} cm a frame at most, never back)`);
  ok(c.mid > 60 && !c.off && c.stow && !c.hands && c.vm, `${w}: a hand closed on a rung in all ${c.mid} frames, what you carry put away and brought back (${c.off} without)`);
}
if (OUT) { await page.evaluate(() => { at(0, 1.4); step(3); press('KeyE'); step(100); }); for (let i = 0; i < 4; i++) { await shot('ladder_up_' + i); await page.evaluate(() => step(9)); } await page.evaluate(() => { while (game.climbswim.ladder && game.climbswim.ladder.at < game.climbswim.ladder.end - 1.9) step(1); }); for (let i = 0; i < 4; i++) { await shot('ladder_top_' + i); await page.evaluate(() => step(18)); }
  await page.evaluate(() => { while (game.climbswim.ladder) step(1); step(40); }); await shot('cab'); await page.evaluate(() => { const P = game.player; P.yaw += Math.PI; P.pitch = -0.3; step(3); press('KeyE'); step(30); }); await shot('ladder_over'); await page.evaluate(() => step(130)); await shot('ladder_down'); }
const turn = await page.evaluate(() => {
  const g = game, P = g.player, cs = g.climbswim, o = {}; cs.offLadder(); at(0, 1.4); step(3); press('KeyE'); step(330); const y = P.pos.y; press('KeyE'); step(60); o.back = y - P.pos.y; press('KeyW'); held(['KeyW']); step(60); held([]); o.again = P.pos.y - y; o.high = P.pos.y - D.y0;
  g.hurtLog.length = 0; press('Space'); o.off = !cs.ladder; let i = 0; while (!P.onGround && i++ < 300) step(1); step(5); o.fell = P.pos.y - WG.groundAt(P.pos.x, P.pos.z); o.hurt = g.hurtLog[0]; P.sprain = 0; o.hands = [...cs.grip, ...cs.loose].some((q) => q.visible);
  at(0, 1.4); step(3); press('KeyE'); step(150); g.craft('campfire'); o.craft = g.fires.length; P.spawn(D.foot.x, D.foot.z, 0); step(2); o.spawn = !cs.ladder && P.onGround; return o;
});
ok(turn.back > 0.8 && turn.again > -1, `E half way turns you back, W on up again (${JSON.stringify(turn)})`);
ok(turn.off && Math.abs(turn.fell) < 0.1 && turn.hurt?.[1] === 'fall' && !turn.hands, `letting go ${turn.high.toFixed(1)} m up, you fall, and it hurts (${turn.hurt})`);
ok(turn.spawn, 'set down elsewhere, you are off it');

// ---- set down in the cab, facing every way, from the middle of it and hard against a wall
const put = await page.evaluate(() => {
  const g = game, bad = []; let n = 0; const face = Math.atan2(D.out.x, D.out.z);
  for (const [s, o] of [[0, -0.9], [1.4, -0.7], [-1.45, -2.1], [-1.45, -3.6], [0.2, -3.5]]) for (let a = 0; a < 12; a++) { at(s, o, D.y1); for (const [d, r] of [[1.8, 0.35], [1.3, 0.4]]) { n++; const q = g.setDown(d, r, null, face + a * Math.PI / 6); if (!q.floor || !cab(q)) bad.push([s, o, a, q.x, q.y - D.y1, q.z]); } }
  return { n, bad };
});
ok(!put.bad.length, `${put.n} places to set a thing down, every one on the cab floor ${JSON.stringify(put.bad.slice(0, 3))}`);
const items = await page.evaluate(() => {
  const g = game, P = g.player, I = g.inv, o = {}, face = Math.atan2(D.out.x, D.out.z); at(-1.2, -0.75, D.y1); P.yaw = face + Math.PI; P.pitch = -0.4; // (looking out over the front wall)
  for (const [k, n] of [['sticks', 40], ['stone', 6], ['tinder', 5], ['matches', 30], ['cordage', 6], ['snare', 1]]) I.add(k, n); P.torchLit = true; P.numb = 0; g.work.wet = 0;
  const nf = g.fires.length; g.craft('campfire'); o.fire = g.fires.length > nf && cab(g.fires.at(-1));
  g.work.stack(); o.pile = g.work.piles.length === 1 && cab({ x: g.work.piles[0].x, z: g.work.piles[0].z, y: g.work.piles[0].mesh.position.y });
  g.useItem('snare'); o.snare = g.snares.length === 1 && cab({ x: P.pos.x, z: P.pos.z, y: g.snares[0].mesh.position.y - 0.15 });
  g.forage.buildRack(); const r = g.forage.racks[0]; o.rack = !!r && cab(r) && Math.hypot(r.x - g.fires.at(-1).x, r.z - g.fires.at(-1).z) < 3.5;
  const nl = (g.leantos || []).length; I.add('boughs', 20); g.craft('leanto'); o.leanto = (g.leantos || []).length === nl;
  g.hotbar.held = 'hands'; for (const [s, yaw, pitch] of [[0, 0, -1.2], [0.5, 1.5, -0.7], [0, 3, -1.1]]) { at(1.2, -0.75, D.y1); P.yaw = face + yaw; P.pitch = pitch; P.thrustT = 0; step(2); g.focus = null; g.forage.throwStone(); step(400); }
  const S2 = g.forage.drops.filter((d) => d.on && d.item === 'stone'); o.stones = S2.length === 3 && S2.every((d) => cab({ x: d.o.x, y: d.o.y, z: d.o.z })); o.st = S2.map((d) => +(d.o.y - D.y1).toFixed(2));
  return o;
});
for (const k of ['fire', 'pile', 'snare', 'rack', 'stones']) ok(items[k], `${k} in the cab` + (items[k] ? '' : ' ' + JSON.stringify(items)));
ok(items.leanto, 'no lean-to on a floor');
await page.evaluate(() => { const P = game.player; at(1.3, -0.8, D.y1); P.yaw += 0.8; P.pitch = -0.55; step(20); }); await shot('cab_items');

// ---- when its legs go
const fall = await page.evaluate(async () => {
  const g = game, P = g.player, o = {}; at(0.9, -1, D.y1); const legs = S.members.filter((m) => m.long > 13 && m.long < 15); for (const m of legs) S.fall(m, 'struck'); S.settle('struck');
  for (let i = 0; i < 500; i++) { step(1); if (i % 10 === 0) await new Promise((r) => setTimeout(r, 5)); }
  o.legs = legs.length; o.standing = S.members.filter((m) => m.standing && m.obb.c.y > 8).length; const gy = WG.groundAt(P.pos.x, P.pos.z); o.you = P.pos.y - gy;
  let high = 0; g.colliders.query(S.x, S.z, 3, (c) => { if (c.S === S && c.y0 > S.y + 4) high++; }); o.high = high;
  const low = (q) => (q.y - WG.groundAt(q.x, q.z)); const gone = (q) => low(q) < 4; o.things = [g.fires.at(-1), ...g.work.piles, ...g.snares, ...g.forage.racks, ...g.forage.drops.filter((d) => d.on).map((d) => d.o)].map((q) => +low(q).toFixed(1)); o.down = o.things.every((v) => v < 4); o.out = g.fires.at(-1).burn === 0;
  const L = []; g.interactables.query(S.x, S.z, 4, (q) => { if (q.on) L.push(q.kind, g.labelFor(q)); }); o.labels = L; return o;
});
ok(fall.legs === 4 && !fall.standing && !fall.high && fall.you < 4, `the legs struck out, the tower comes down and you with it ${JSON.stringify(fall)}`);
ok(fall.down && fall.out, 'and what was in the cab');
await shot('felled');
ok(!errs.length, 'no page errors ' + [...new Set(errs)].slice(0, 4).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
