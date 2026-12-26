// Birds and small life as signs (src/game/birds.js): each sign is put in the conditions that should turn it
// on, then in those that should turn it off, and what is in the air is counted.
//   PORT=5199 SEED=4242 node tools/birdtest.mjs
// The season is held (env.holdYear), the hour, the weather and the front are set by hand, and the birds are
// stepped in the page, so nothing waits on the frame rate. Last, the count of shader programs before and
// after: nothing here may compile while you walk.
import { launch } from './_launch.mjs';
const E = process.env;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
const progs0 = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.holdYear = true;
  const B = game.birds, P = game.player.pos;
  // the hour, the season (and how far into it), the weather and the front, all at once
  window.cond = (season, frac, time, w = 'clear', phase = 'fair') => { const e = game.env; e.setSeason(season, frac); game.season = season; e.time = time; e.setWeatherTarget(w); Object.assign(e.weather, e.target); e.syn = { phase, t: 0, dur: 1e9, strength: 0.8 }; e.snowCover = season === 'winter' ? 0.8 : 0; e.ice = season === 'winter' ? 12 : 0; };
  window.bstep = (sec, dt = 0.1) => { for (let t = 0; t < sec; t += dt) B.update(dt); return B.report(); };
  window.find = (ok, r1 = 1500) => { const s = window.__start; for (let r = 0; r < r1; r += 25) for (let a = 0; a < 6.28; a += 0.3) { const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; if (ok(x, z)) return [x, z]; } return null; };
  window.go = (p) => { game.player.spawn(p[0], p[1], 0); B.lx = B.lz = undefined; };
  window.__start = { x: P.x, z: P.z };
  window.__progs = new Set(game.renderer.info.programs.map((p) => p.cacheKey));
  return game.renderer.info.programs.length;
});
const fails = [];
const check = (name, ok, detail) => { console.log(`${ok ? ' ok ' : 'FAIL'}  ${name}  ${detail ?? ''}`); if (!ok) fails.push(name); };
// conditions are set, the game runs a moment (the sun, the bloom, the hatch follow), then the birds are stepped
const at = async (c, sec, pre) => { await page.evaluate(([c, pre]) => { cond(...c); if (pre) new Function(pre)(); }, [c, pre]); await page.waitForTimeout(900); return page.evaluate((s) => bstep(s), sec); };

// ---- swallows, and the bats after them
await page.evaluate(() => go(find((x, z) => WG.forestDensity(x, z) < 0.08 && !game.waterAt(x, z))));
let r = await at(['summer', 0.5, 0.5], 40);
check('swallows up on a fair summer noon', r.swallows >= 5 && r.bats === 0, `n=${r.swallows} height ${r.swallowH} m`);
check('  and high', r.swallowH > 14, `${r.swallowH} m`);
const hiH = r.swallowH;
r = await at(['summer', 0.5, 0.5, 'clear', 'prefront'], 40);
check('swallows low ahead of a front', r.swallows >= 5 && r.swallowH < 7, `${hiH} m -> ${r.swallowH} m`);
r = await at(['summer', 0.5, 0.5], 1, 'game.env.time = game.env.sunset + 0.015');
r = await page.evaluate(() => bstep(30));
check('bats take the air after sunset', r.bats >= 2 && r.swallows === 0, `bats=${r.bats}`);
r = await at(['winter', 0.5, 0.5], 40);
check('neither in winter', r.swallows === 0 && r.bats === 0, `swallows=${r.swallows} bats=${r.bats}`);

if (process.env.PROGS) console.log('   programs:', await page.evaluate(() => game.renderer.info.programs.length));
// ---- hawks on the lift
r = await at(['summer', 0.5, 0.52], 60);
const sun = await page.evaluate(() => { const H = game.birds.hk, P = game.player.pos; let s = 0; for (let i = 0; i < 200; i++) { const a = i * 2.4, q = 120 + (i * 37) % 380; s += game.env.sunAt(P.x + Math.cos(a) * q, P.z + Math.sin(a) * q); } return { hawk: +game.env.sunAt(H.x, H.z).toFixed(2), mean: +(s / 200).toFixed(2), forest: +WG.forestDensity(H.x, H.z).toFixed(2) }; });
check('hawks circling at midday in clear settled air', r.hawks === 2 && r.lift > 0.5, `lift ${r.lift} height ${r.hawkH} m over ground, sun there ${sun.hawk} (country round: ${sun.mean})`);
check('  over ground the sun is on', sun.hawk >= sun.mean - 0.02, `${sun.hawk} vs ${sun.mean}`);
r = await at(['summer', 0.5, 0.52, 'clear', 'prefront'], 90);
check('no hawks ahead of a front', r.hawks === 0 && r.lift < 0.25, `hawks ${r.hawks} lift ${r.lift}`);
r = await at(['summer', 0.5, 0.52, 'overcast'], 90);
check('none under a lid of cloud', r.hawks === 0, `lift ${r.lift} cloud ${await page.evaluate(() => game.env.weather.cloud.toFixed(2))}`);
r = await at(['summer', 0.5, 0.3], 90);
check('none in the early morning', r.hawks === 0, `lift ${r.lift}`);

if (process.env.PROGS) console.log('   programs:', await page.evaluate(() => game.renderer.info.programs.length));
// ---- butterflies
r = await at(['summer', 0.5, 0.5], 30);
check('butterflies over an open meadow in the sun', r.butterflies > 0.2, `${r.butterflies}`);
r = await at(['summer', 0.5, 0.5, 'rain'], 30);
check('none in rain', r.butterflies < 0.05, `${r.butterflies}`);
await page.evaluate(() => go(find((x, z) => WG.forestDensity(x, z) > 0.6 && WG.openAt(x, z) < 0.05)));
r = await at(['summer', 0.5, 0.5], 30);
check('none under the trees', r.butterflies < 0.05, `${r.butterflies}`);

if (process.env.PROGS) console.log('   programs:', await page.evaluate(() => game.renderer.info.programs.length));
// ---- a flush over what walks: a herd made to travel through the woods 200 m off
const fl = await page.evaluate(() => {
  cond('summer', 0.5, 0.45);
  const B = game.birds, P = game.player.pos, eco = game.eco, Gp = eco.groups.find((g) => g.k === 'deer' && g.n > 0);
  const p = find((x, z) => Math.hypot(x - P.x, z - P.z) > 150 && Math.hypot(x - P.x, z - P.z) < 260 && WG.forestDensity(x, z) > 0.5);
  const run = (move, ticks) => { const f0 = B.flushes; B.flushT = 0; B.seen.clear(); let x = p[0], z = p[1]; for (let i = 0; i < ticks && B.flushes === f0; i++) { x += move; Gp.x = x; Gp.z = z; B.flushT = Math.min(B.flushT, 0); B.decide(); } return B.flushes - f0; };
  const out = {};
  out.moving = run(1.2, 400); out.last = B.lastFlush; out.gx = Gp.x; out.gz = Gp.z; out.d = Math.hypot(Gp.x - P.x, Gp.z - P.z); out.flying = bstep(1).flying;
  bstep(12); out.down = B.report().flying;
  out.still = run(0, 400);
  out.shift = (() => { const f0 = B.flushes; B.seen.clear(); let x = p[0]; for (let i = 0; i < 400; i++) { if (i % 60 === 0) x += 8; Gp.x = x; Gp.z = p[1]; B.flushT = 0; B.decide(); } return B.flushes - f0; })(); // (one jump a minute: feeding, not going anywhere)
  cond('summer', 0.5, 0.02); out.night = run(1.2, 400);
  cond('summer', 0.5, 0.45);
  // and you, walking fast through the woods
  const f0 = B.flushes, hush0 = eco.hush; eco.hush = 0; B.flushT = 0; B.walk = 0;
  for (let i = 0; i < 1500 && B.flushes === f0; i++) { P.x += 0.45; if (WG.forestDensity(P.x, P.z) < 0.35) { const q = find((x, z) => WG.forestDensity(x, z) > 0.6); P.x = q[0]; P.z = q[1]; B.lx = P.x; B.lz = P.z; } B.flushT = Math.min(B.flushT, 0); B.update(0.1); }
  out.you = B.flushes - f0; out.youBy = B.lastFlush?.by; out.hush = +eco.hush.toFixed(2);
  return out;
});
check('small birds go up over a travelling herd', fl.moving === 1 && fl.last?.by === 'deer' && fl.flying === 10, `${fl.flying} birds, ${Math.round(fl.d)} m off, ${Math.round(Math.hypot(fl.last.x - fl.gx, fl.last.z - fl.gz))} m ahead of the herd`);
check('  and are down again in the trees', fl.down === 0, `flying after 13 s: ${fl.down}`);
check('none over a herd standing still', fl.still === 0, `${fl.still}`);
check('nor over one that only shifts its ground as it feeds', fl.shift === 0, `${fl.shift}`);
check('none at night', fl.night === 0, `${fl.night}`);
check('they go up ahead of you walking fast, and the woods hush', fl.you === 1 && fl.youBy === 'you' && fl.hush > 0.3, `hush ${fl.hush}`);

// ---- the bunch flies as one thing, and can be seen for what it is from far off
const bunch = await page.evaluate(() => {
  const B = game.birds, P = game.player.pos, C = game.camera.position, out = {};
  const one = (d) => {
    B.fl[0].on = B.fl[1].on = false; C.set(P.x, WG.height(P.x, P.z) + 1.7, P.z); B.flush(P.x + d, P.z, 0, 1, 'test');
    for (let t = 0; t < 3.5; t += 0.05) { C.set(P.x, WG.height(P.x, P.z) + 1.7, P.z); B.update(0.05); }
    const bs = B.b.slice(0, 10); let wide = 0, cos = 1, low = 1e9;
    for (const a of bs) { low = Math.min(low, a.p.y - WG.height(a.p.x, a.p.z)); for (const b of bs) { wide = Math.max(wide, a.p.distanceTo(b.p)); const la = Math.hypot(a.v.x, a.v.z), lb = Math.hypot(b.v.x, b.v.z); cos = Math.min(cos, (a.v.x * b.v.x + a.v.z * b.v.z) / (la * lb || 1)); } }
    return { wide: +wide.toFixed(1), cos: +cos.toFixed(2), low: +low.toFixed(1), px: +(B.aR.array[0]).toFixed(1) };
  };
  out.near = one(30); out.far = one(220); B.fl[0].on = B.fl[1].on = false; for (let i = 0; i < 20; i++) B.off(i);
  return out;
});
check('a flushed bunch holds together and turns together', bunch.near.cos > 0.5 && bunch.far.cos > 0.5 && bunch.near.wide < 30, `near: ${bunch.near.wide} m across, headings within ${Math.round(Math.acos(bunch.near.cos) * 57.3)}°`);
check('  drawn looser from far off, and clear of the tops', bunch.far.wide > bunch.near.wide * 2 && bunch.far.low > 24, `far: ${bunch.far.wide} m across, lowest ${bunch.far.low} m up; a small bird stops shrinking at ${bunch.near.px} m`);

if (process.env.PROGS) console.log('   programs:', await page.evaluate(() => game.renderer.info.programs.length));
// ---- the heron
const hr = await page.evaluate(() => {
  cond('summer', 0.5, 0.45);
  const B = game.birds, P = game.player.pos, R = B.hr, out = {};
  // where there is the most slow shallow water about (the first there is may be one pool in a brook, that a heron finds once in an hour)
  const fit = (x, z) => { const w = game.waterAt(x, z), d = w ? w.level - WG.groundAt(x, z) : 0; return d > 0.08 && d < 0.4 && (w.lake ? 0 : w.vel ?? w.speed - 0.5) < 0.6; };
  const slow = (x, z) => { const w = game.waterAt(x, z); return w && (w.lake ? 0 : w.vel ?? w.speed - 0.5) < 0.4 && w.level - WG.groundAt(x, z) < 0.5; };
  const seen = []; let p = null, most = 0;
  find((x, z) => { if (!slow(x, z) || seen.some((q) => Math.hypot(q[0] - x, q[1] - z) < 200)) return false; seen.push([x, z]); let n = 0; for (let i = 0; i < 2500; i++) { const a = i * 2.39996, r = 80 + 160 * ((i * 0.41421) % 1); if (fit(x + 100 + Math.cos(a) * r, z + Math.sin(a) * r)) n++; } if (n > most) { most = n; p = [x, z]; } return false; }, 4000);
  if (!p) return { state: 'no slow shallow water within 4 km' };
  go([p[0] + 100, p[1]]);
  R.state = 'none'; R.t = 0; for (let i = 0; i < 200 && R.state === 'none'; i++) { R.t = 0; B.decide(); }
  out.state = R.state; if (R.state !== 'stand') return out;
  const w = game.waterAt(R.x, R.z); out.depth = +(w.level - WG.groundAt(R.x, R.z)).toFixed(2); out.speed = +(w.lake ? 0 : w.vel ?? w.speed - 0.5).toFixed(2); out.d0 = Math.round(Math.hypot(R.x - P.x, R.z - P.z));
  bstep(0.2); out.standing = B.heronMesh.visible;
  // walk up on it
  const sx = R.x, sz = R.z; let d = out.d0; const ux = (P.x - R.x) / d, uz = (P.z - R.z) / d;
  for (; d > 5 && R.state === 'stand'; d -= 4) { P.x = sx + ux * d; P.z = sz + uz * d; B.decide(); }
  out.flushAt = d; out.state2 = R.state; const r1 = bstep(6); const b = B.b[B.b.length - 1];
  out.gone = Math.round(Math.hypot(b.p.x - sx, b.p.z - sz)); out.fromYou = Math.round(Math.hypot(b.p.x - P.x, b.p.z - P.z)); out.up = +(b.p.y - R.y).toFixed(1); out.mesh = B.heronMesh.visible;
  bstep(25); out.state3 = R.state;
  cond('winter', 0.5, 0.45); R.t = 0; for (let i = 0; i < 80; i++) { R.t = 0; B.decide(); } out.winter = R.state;
  return out;
});
check('a heron stands in slow shallow water', hr.state === 'stand' && hr.standing && hr.depth > 0.05 && hr.depth < 0.45 && hr.speed < 0.7, `${hr.state}, depth ${hr.depth} m, current ${hr.speed} m/s, ${hr.d0} m off`);
check('it goes up before you are near', hr.state2 === 'fly' && hr.flushAt > 30 && !hr.mesh, `at ${hr.flushAt} m`);
check('  away from you, climbing', hr.gone > 25 && hr.fromYou > hr.flushAt && hr.up > 3, `${hr.gone} m from its stand after 6 s, ${hr.up} m up`);
check('  and is gone', hr.state3 === 'none', hr.state3);
check('no heron on winter water', hr.winter === 'none', hr.winter);

if (process.env.PROGS) console.log('   programs:', await page.evaluate(() => game.renderer.info.programs.length));
// ---- geese in passage
const gs = await page.evaluate(() => {
  const B = game.birds, Gs = B.gs, out = { valley: [+B.valley.x.toFixed(2), +B.valley.z.toFixed(2)] };
  const pass = (season, frac) => { cond(season, frac, 0.5); Gs.on = false; for (let i = 30; i < 43; i++) B.off(i); Gs.next = 0; B.decide(); const r = bstep(20); const o = { passage: r.passage, n: r.geese, heading: r.heading }; if (Gs.on) { let c = 1e9; for (let t = 0; t < 200 && Gs.on; t += 1) { bstep(1); const b = B.b[B.b.length - 2]; c = Math.min(c, Math.hypot(b.p.x - game.player.pos.x, b.p.z - game.player.pos.z)); o.alt = Math.round(b.p.y - game.groundY(game.player.pos.x, game.player.pos.z)); } o.closest = Math.round(c); o.after = B.report().geese; } return o; };
  out.autumn = pass('autumn', 0.6); out.spring = pass('spring', 0.1); out.summer = pass('summer', 0.5);
  cond('summer', 0.5, 0.5);
  const j = JSON.parse(JSON.stringify(B.toJSON())); Gs.next = 9; B.fromJSON(j); out.save = [j.goose, Gs.next];
  return out;
});
check('a skein of 13 in autumn, heading south (+z)', gs.autumn.n === 13 && gs.autumn.passage === 1 && gs.autumn.heading[1] > 0, JSON.stringify(gs.autumn));
check('  north again in early spring', gs.spring.n === 13 && gs.spring.passage === -1 && gs.spring.heading[1] < 0, JSON.stringify(gs.spring));
check('  they pass, and are gone', gs.autumn.after === 0 && gs.spring.after === 0, `closest ${gs.autumn.closest} m, ${gs.autumn.alt} m over you`);
check('no geese in summer', gs.summer.n === 0 && gs.summer.passage === 0, JSON.stringify(gs.summer));
check('the next skein is saved', gs.save[0] === gs.save[1], JSON.stringify(gs.save));
console.log('   the valley runs', JSON.stringify(gs.valley));

if (process.env.PROGS) console.log('   programs:', await page.evaluate(() => game.renderer.info.programs.length));
// ---- nothing compiled on the way: every kind put up in front of the camera for a few frames
await page.evaluate(() => { const B = game.birds; go([__start.x, __start.z]); cond('summer', 0.5, 0.5); B.flush(game.player.pos.x, game.player.pos.z - 20, 0, -1, 'test'); B.gs.next = 0; cond('autumn', 0.6, 0.5); B.decide(); B.bfU.uOn.value = 1; B.hr.state = 'stand'; B.hr.x = game.player.pos.x; B.hr.z = game.player.pos.z - 12; B.hr.y = game.groundY(B.hr.x, B.hr.z); });
await page.waitForTimeout(4000);
const progs1 = await page.evaluate(() => game.renderer.info.programs.length);
const fresh = await page.evaluate(() => game.renderer.info.programs.filter((p) => !__progs.has(p.cacheKey)).map((p) => (p.name || '?') + ' ' + p.cacheKey.slice(0, 400)));
if (fresh.length) console.log('   new programs:\n   ' + fresh.join('\n   '));
// (walking to new country can still compile a variant of the world's own: those are named and not counted here)
const mine = fresh.filter((k) => !/depth2|inst3|snow2/.test(k));
check('nothing of the birds compiled after the title', mine.length === 0, `${progs0} -> ${progs1} programs` + (fresh.length ? `, ${fresh.length - mine.length} of the vegetation's own` : ''));

console.log(logs.slice(0, 12).join('\n') || 'no page errors');
console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join('; ')}` : '\nall passed');
await browser.close();
process.exit(fails.length || logs.length ? 1 : 0);
