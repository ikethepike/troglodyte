// Rivers over their banks (game/freshet.js), in the game: a flood goes out over the bottomland, far past the river's own sheet, and comes
// home again; the crest of a flash flood comes down the creek to you and is heard before it is there; the timber in it hurts a
// wader and bears up a swimmer; asleep too low, it wakes you.
//   PART=spread|front|timber|storm|after node tools/freshettest.mjs      (none: all; they may be run side by side. SHOT=dir: pictures)
import { open, ok, failed } from './_page.mjs';
const t0 = Date.now(), SHOT = process.env.SHOT, PART = process.env.PART, on = (p) => !PART || PART === p, { browser, page, logs } = await open(`seed=${process.env.SEED || 7}&season=summer`, SHOT ? { w: 640, h: 400 } : { w: 240, h: 150 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.env.nextWeather = 1e9; game.env.time = 0.5; const W = window.WW = WG.W();
  window.flood = (fast, slow) => { W.flood.fast = fast; W.flood.slow = slow; W.flood.bare = fast; game.env.left = null; game.runoff.hydro.calm(); };
  // (the water alone, by the clock: none of the rest of the game)
  window.run = (secs, each, dt = 0.05) => { let ms = 0, n = 0, worst = 0; for (let t = 0; t < secs; t += dt) { game.time += dt; const a = performance.now(); game.freshet.update(dt); game.loose.update(dt); const d = performance.now() - a; ms += d; n++; worst = Math.max(worst, d); each?.(t); } return { ms: ms / n, worst }; };
  window.out = () => { let a = 0, deep = 0; for (const T of game.loose.S.list) for (let j = 1; j <= 48; j++) for (let i = 1; i <= 48; i++) { const k = j * 50 + i; if (T.h[k] > 0.1 && T.w[k] < -1e3) { a += 2.78; deep = Math.max(deep, T.h[k]); } } return { a, deep }; };
  window.put = (p, off = 0) => { const r = W.rivers[p.ri], q = r[p.ix + 1], l = Math.hypot(q.x - p.x, q.z - p.z) || 1, x = p.x - (q.z - p.z) / l * off, z = p.z + (q.x - p.x) / l * off; game.player.spawn(x, z, 0); const s = 26, bx = p.x - (q.x - p.x) / l * -s, bz = p.z - (q.z - p.z) / l * -s; game.debugCam = { x: bx, y: game.groundY(bx, bz) + 9, z: bz, yaw: Math.atan2(bx - p.x, bz - p.z), pitch: -0.28 }; window.__p = p; };
});
if (SHOT) await page.addStyleTag({ content: 'body > *:not(canvas):not(:has(canvas)) { display: none !important } #ui, #hud { display: none !important }' });
const frames = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) { game.last = 0; game.frame(performance.now()); await new Promise((r) => setTimeout(r, 30)); } }, n);
const here = async () => { for (let k = 0; k < 40; k++) { await frames(2); if (await page.evaluate(() => { for (const u of [-160, -80, 0, 80, 160]) for (const v of [-160, -80, 0, 80, 160]) { const c = game.loose.chunk(Math.floor((__p.x + u) / 80), Math.floor((__p.z + v) / 80)); if (!c || c.next || c.refresh) return false; } return true; })) return true; } return false; };
const shot = async (n) => { if (SHOT) { await frames(2); await page.screenshot({ path: `${SHOT}/${n}.png` }); } };
const pick = (lo, hi) => page.evaluate(([lo, hi]) => { const c = []; for (const r of WW.rivers) for (let i = 70; i < r.length - 40; i += 5) { const p = r[i]; if (p.w > lo && p.w < hi && !p.pool && Math.max(Math.abs(p.x), Math.abs(p.z)) < 1500 && p.hf + p.hs > 0.6 && !r.slice(i - 45, i + 15).some((q) => q.pool || q.fall)) c.push(p); } c.sort((a, b) => (b.hf + b.hs) - (a.hf + a.hs)); put(c[c.length >> 2]); }, [lo, hi]);

if (on('spread')) {
  // (the lowest-lying bottom there is: the most ground within 130 m that is hardly over the water)
  await page.evaluate(() => {
    const c = []; for (const r of WW.rivers) for (let i = 20; i < r.length - 20; i += 6) { const p = r[i], q = r[i + 1]; if (p.w < 3 || p.pool || p.hf + p.hs < 1.2 || Math.max(Math.abs(p.x), Math.abs(p.z)) > 1700) continue; const l = Math.hypot(q.x - p.x, q.z - p.z) || 1, nx = -(q.z - p.z) / l, nz = (q.x - p.x) / l; let n = 0; for (const s of [-1, 1]) for (let d = p.w + 10; d <= p.w + 130; d += 10) if (WG.height(p.x + nx * d * s, p.z + nz * d * s) < p.lvl + 1.2) n++; c.push([n, p]); }
    put(c.sort((a, b) => b[0] - a[0])[0][1]); const p = __p, q = WW.rivers[p.ri][p.ix + 1]; Object.assign(game.debugCam, { x: p.x, z: p.z, y: p.lvl + 9, yaw: Math.atan2(p.x - q.x, p.z - q.z) + 0.5, pitch: -0.3 });
    window.wet = () => { let a = 0, deep = 0; for (let x = -150; x < 150; x += 5) for (let z = -150; z < 150; z += 5) { const w = WG.waterAt(p.x + x, p.z + z), d = w ? w.level - WG.height(p.x + x, p.z + z) : 0; if (d > 0.05) a += 25e-4; if (d > 1.2) deep += 25e-4; } return { a, deep }; };
  });
  ok('the big river: the ground is there', await here()); await shot('s0');
  const a = await page.evaluate(() => { game.godMode = true; flood(0, 0); const z = run(5), none = out().a + game.loose.S.list.length, rest = wet(); flood(0.9, 0.7); const sheet = wet(), m = run(75, null, 0.1), S = game.loose.S; let odd = 0, top = 0, dug = 0; for (const T of S.list) { for (const h of T.h) { if (!(h >= 0 && h < 12)) odd++; top = Math.max(top, h); } for (const v of T.z) dug = Math.min(dug, v); }
    return { none, idle: z.ms, ...m, rest, sheet, now: wet(), tiles: S.list.length, odd, top, dug, vmax: S.vmax }; });
  ok('at its ordinary stage nothing is out', a.none === 0, `${a.idle.toFixed(3)} ms a frame`);
  ok('in flood it takes the bottomland', a.now.a - a.rest.a > (a.sheet.a - a.rest.a) * 2.5, `${a.rest.a.toFixed(2)} ha of water at rest, ${a.sheet.a.toFixed(2)} by its own sheet in flood, ${a.now.a.toFixed(2)} over its banks in 75 s; over your head on ${a.rest.deep.toFixed(2)}, ${a.sheet.deep.toFixed(2)}, ${a.now.deep.toFixed(2)}`);
  ok('and stays water', !a.odd && a.top < 7 && a.vmax < 20, `${a.odd} bad cells, ${a.top.toFixed(1)} m at the most`); ok('and does not dig the valley up', a.dug > -0.7, `${a.dug.toFixed(2)} m`);
  ok('cheap enough to stand for an hour', a.ms < 8, `${a.ms.toFixed(1)} ms to a tenth of a second of it, at worst ${a.worst.toFixed(0)}, ${a.tiles} squares`); await shot('s1');
  const b = await page.evaluate(() => { const H = game.runoff.hydro; let m = 0; const o = H.pour; H.pour = (r, i, v) => { m += v; }; flood(0, 0); run(150, null, 0.1); H.pour = o; return { ...wet(), m }; });
  ok('it goes home again', b.a - a.rest.a < (a.now.a - a.rest.a) * 0.5, `${b.a.toFixed(2)} ha two and a half minutes after`); ok('and is not counted twice', b.m === 0, `${b.m.toFixed(0)} m³ handed to the reaches`); await shot('s2');
}
if (on('front')) {
  await page.evaluate(() => { game.fly = null; }); await pick(1.4, 4); ok('a creek: the ground is there', await here());
  const a = await page.evaluate(() => {
    game.godMode = true; flood(0.6, 0.15); run(25); const p = __p, l0 = WG.waterAt(p.x, p.z)?.level ?? p.lvl, sent = game.freshet.send(p.ri, p.ix, 1), F = game.freshet.fronts[0], L = []; let first = 0;
    run(150, (t) => { if (t % 1 < 0.05) L.push([t, (WG.waterAt(p.x, p.z)?.level ?? p.lvl) - l0]); if (!first && game.freshet.sound > 0.3) first = t; }); const top = L.reduce((b, q) => (q[1] > b[1] ? q : b)), at = L.find((q) => q[1] > top[1] * 0.5), before = Math.max(...L.filter((q) => q[0] < at[0] - 6).map((q) => q[1])); let i = L.indexOf(at); const rise = L[Math.min(L.length - 1, i + 3)][1] - L[Math.max(0, i - 3)][1];
    return { sent, top, at: at[0], before, first, rise, said: F.said, again: game.freshet.send(p.ri, p.ix, 1), w: p.w };
  });
  ok('it is sent', a.sent && !a.again, `down a creek ${(a.w * 2).toFixed(1)} m wide`); ok('you hear it well before', a.first > 0 && a.at - a.first > 12, `heard at ${a.first.toFixed(0)} s, there at ${a.at.toFixed(0)} s`);
  ok('it comes as a wall', a.top[1] > 0.35 && a.rise > a.top[1] * 0.4 && a.before < a.top[1] * 0.4, `${a.top[1].toFixed(2)} m at the top, ${a.rise.toFixed(2)} m of it in six seconds, ${a.before.toFixed(2)} before`);
  if (SHOT) { await page.evaluate(() => { game.freshet.sent.clear(); game.freshet.fronts = []; game.freshet.send(__p.ri, __p.ix, 1); const F = game.freshet.fronts[0]; for (let t = 0; t < 200 && F.s < F.by - 12; t += 0.05) run(0.05); }); await shot('f1'); await page.evaluate(() => run(8)); await shot('f2'); }
}
if (on('timber')) {
  await pick(8, 30); ok('the ground is there', await here());
  const a = await page.evaluate(() => {
    const g = game, P = g.player, Fr = g.freshet; g.godMode = true; flood(1, 0.8); run(60); const n = Fr.logs.length, moved = Fr.logs.map((l) => Math.hypot(l.vx, l.vz)).sort((a, b) => b - a)[0] || 0; let sunk = 0; for (const l of Fr.logs) if (l.y < WG.groundAt(l.x, l.z) - 1.5 || !Number.isFinite(l.x + l.y + l.z)) sunk++;
    // a log put to a wader, and one beside a swimmer
    g.godMode = false; const G = Fr.shapes(), p = __p, mesh = () => { const m = new (g.scene.children.find((o) => o.isMesh).constructor)(G[0].geo); g.scene.add(m); return m; }, w = WG.waterAt(p.x, p.z);
    for (const l of Fr.logs) g.scene.remove(l.mesh); const lay = (d, v) => { const f = Math.hypot(w.fx, w.fz) || 1, dx = w.fx / f, dz = w.fz / f; Fr.logs = [{ s: G[0], mesh: mesh(), x: P.pos.x - dx * d, z: P.pos.z - dz * d, y: w.level, vx: dx * v, vz: dz * v, yaw: Math.atan2(dz, -dx), turn: 0, roll: 0, t: 1, still: 0, hit: 0 }]; };
    P.stats.health = 100; P.pos.set(p.x, w.level - 1, p.z); P.vel.set(0, 0, 0); P.swimming = false; P.drift = 0; lay(0.8, 3); Fr.you(0.05); const hurt = 100 - P.stats.health, cause = P.lastCause;
    P.stats.health = 100; P.vel.set(0, 0, 0); P.swimming = true; lay(0.5, 0.2); Fr.you(0.05); const held = !!P.log, safe = P.stats.health; Fr.logs = []; Fr.you(0.05); const free = !P.log;
    // asleep on the bottom, and up the hill
    P.swimming = false; const e = Fr.pts.filter((q) => q.H.over > 0.5)[0]; let low = null, high = null; for (let d = 2; d < 90 && !low; d += 2) for (const s of [-1, 1]) { const x = e.p.x - e.dz * d * s, z = e.p.z + e.dx * d * s, y = WG.groundAt(x, z); if (!low && y < e.p.lvl + 0.4 && y > e.p.lvl) { P.pos.set(x, y, z); low = Fr.sleepTick(); } }
    P.pos.y += 15; high = Fr.sleepTick(); g.godMode = true; return { n, moved, sunk, hurt, cause, held, safe, free, low, high };
  });
  ok('there is timber in it, going down', a.n > 4 && a.moved > 0.8 && !a.sunk, `${a.n} pieces, the fastest at ${a.moved.toFixed(1)} m/s`); ok('one breaks a wader', a.hurt > 5 && a.hurt < 30 && a.cause === 'drift', `${a.hurt.toFixed(0)} off 100`);
  ok('and bears up a swimmer', a.held && a.safe === 100 && a.free); ok('it wakes you, asleep too low', !!a.low && !a.high, a.low || 'it did not');
}
if (on('after')) {
  // (what goes wrong only in company: a dam's wave on a flood, a crest on water already up, a long walk, the beds after)
  await pick(1.4, 4); ok('the ground is there', await here());
  const a = await page.evaluate(() => {
    const g = game, S = g.loose.S, p = __p, r = WW.rivers[p.ri], lv = () => WG.waterAt(p.x, p.z)?.level ?? p.lvl, o = {}; g.godMode = true; flood(0.8, 0.3); o.fill = run(40);
    let n = 0; const d = g.loose.draw; g.loose.draw = function () { n++; d.call(this); }; run(5, null, 1 / 60); g.loose.draw = d; o.drawn = n / 5;
    g.jams.crest.clear(); g.jams.bed(); o.beds = g.jams.crest.size; o.any = g.loose.any;
    g.freshet.fronts = []; g.freshet.sent.clear(); /* (one was sent down here just now) */ const l0 = lv(); o.sent = g.freshet.send(p.ri, p.ix, 0.8); let low = 0; run(20, () => (low = Math.min(low, lv() - l0))); o.low = low; g.freshet.fronts = []; run(30);
    const l1 = lv(); let u = p.ix; while (u > 0 && Math.hypot(r[u].x - p.x, r[u].z - p.z) < 60) u--; let top = 0; g.loose.release(p.ri, u, r[u].x, r[u].z, 6, 6000, 0); run(40, () => (top = Math.max(top, lv() - l1))); o.wave = top;
    S.free = 0; const was = S.list.length; g.player.pos.x += p.x > 0 ? -700 : 700; run(12); o.was = was; o.left = S.list.filter((T) => T.wet && Math.hypot(S.mid(T)[0] - p.x, S.mid(T)[1] - p.z) < 300).length; return o;
  });
  ok('it is drawn as it moves', a.drawn > 9, `${a.drawn.toFixed(0)} times a second`); ok('no one frame has it all to make', a.fill.worst < 60, `${a.fill.ms.toFixed(1)} ms a frame, at worst ${a.fill.worst.toFixed(0)}`);
  ok('the beds are kept count of under it', a.any && a.beds > 0, `${a.beds} reaches`); ok('a crest does not draw the river down before it', a.sent && a.low > -0.12, `${a.low.toFixed(2)} m`);
  ok('a dam\'s wave goes through a flood', a.wave > 0.4, `${a.wave.toFixed(2)} m over it, 60 m down`); ok('what you leave behind is let go', a.was > 3 && a.left === 0, `${a.was} squares, then ${a.left}`);
}
if (on('storm')) {
  // (nothing forced: the weather's own fronts, a day's rain and the squall line, on every creek; then the squall over six, and the watch kept on them as you play)
  const a = await page.evaluate(() => {
    const g = game, P = g.player, c = []; g.godMode = true; for (const r of WW.rivers) for (let i = 70; i < r.length - 40; i += 9) { const p = r[i]; if (p.w > 1.2 && p.w < 4 && p.area < 110 && /* (a creek that answers a squall: a river takes longer than one lasts) */ !p.pool && Math.max(Math.abs(p.x), Math.abs(p.z)) < 1400) c.push(p); }
    const go = (p, dur, secs, strength) => { P.pos.set(p.x, p.lvl + 1, p.z); flood(0, 0); g.freshet.fronts = []; g.freshet.sent.clear(); g.env.rainAccum = 0.3; g.dir = null; g.env.nextWeather = 0; g.env.syn = { phase: 'warmfront', t: 0, dur, strength }; let sent = 0, over = 0; for (let t = 0; t < secs; t += 0.5) { g.time += 0.5; g.env.update(0.5, P); g.runoff.update(0.5); g.direct(0.5); if (t % 5 === 0) over = Math.max(over, g.freshet.over(p)); if (!sent && g.freshet.sent.size) sent = t; } return { sent, over }; };
    const L = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5].map((n) => c[Math.floor(n / 6 * c.length)]); 
    // (on a wet day it rains alike everywhere: every creek asked at once whether it comes up fast enough to send one, by watchFlood's rule)
    const H = g.runoff.hydro, C = H.nodes.filter((q) => q.q.w > 1.2 && q.q.w < 4 && q.area < 110 && !q.q.pool), share = (dur, secs, strength) => { flood(0, 0); g.env.rainAccum = 0.3; g.env.nextWeather = 0; g.env.syn = { phase: 'warmfront', t: 0, dur, strength }; const last = new Map(), hit = new Set(); for (let t = 0; t < secs; t += 0.5) { g.env.update(0.5, P); g.runoff.update(0.5); if (t % 10 === 0) for (const q of C) { const f = g.runoff.at(q.ri, q.m).fast; if (f > 0.33 && f - (last.get(q) || 0) > 0.022) hit.add(q); last.set(q, f); } } return hit.size / C.length; };
    return { wet: share(900, 500, 0.4), hard: share(500, 900, 0.9), storm: L.map((p) => go(p, 500, 900, 0.9)) };
  });
  const cm = (L) => L.map((q) => (q.over * 100).toFixed(0)).join(', ');
  ok('a wet day sends a crest down few creeks, a hard front down most', a.wet < 0.4 && a.hard > 0.45 && a.hard > a.wet * 1.6, `${(a.wet * 100).toFixed(0)}% against ${(a.hard * 100).toFixed(0)}%`); ok('a hard front does, down some creeks', a.storm.some((q) => q.sent) , `${a.storm.filter((q) => q.sent).length} of 6, ${a.storm.map((q) => q.sent | 0).join(', ')} s on`); ok('and puts them over their banks', a.storm.some((q) => q.over > 0.25), `${cm(a.storm)} cm`);
}
await frames(3); ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`); await browser.close(); process.exit(failed() ? 1 : 0);
