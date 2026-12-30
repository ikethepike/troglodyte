// The railroad (game/train.js), stepped by the clock: a day's trains against the timetable, the flag, climbing on,
// asleep on the platform, a hillside across the track, being on it when it comes, the save.
//   SEED=7 node tools/traintest.mjs     (OUT=dir: photographs it instead, by day at the platform and by night down the line)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 900, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; const e = game.env; Object.assign(e.weather, { rain: 0, cloud: 0.1, fog: 0, wind: 0.15, storm: 0 }); Object.assign(e.target, e.weather); e.nextWeather = 1e9; });
if (E.OUT) {
  for (const [name, time, ds, off, up, back] of [['day', 0.45, 8, 13, 3.2, 10], ['night', 0.9, 60, 3, 1.8, 20], ['rails', 0.5, 70, -0.2, 1.1, -160]]) {
    await page.evaluate(([time, ds, off, up, back]) => { const T = game.train; game.env.time = time; T.run = { T: { dir: 1, says: '' }, dir: 1, s: T.sD + 30, v: 0, back: false, t: -1e9, blew: [], stopped: true, turn: null }; T.go = () => null;
      const a = T.at(T.sD + 30 + ds, {}), b = T.at(T.sD + 30 + ds - 4, {}), ux = (a.x - b.x) / 4, uz = (a.z - b.z) / 4, f = T.flag, sd = Math.sign((f.x - a.x) * uz - (f.z - a.z) * ux) || 1, x = a.x + uz * off * sd, z = a.z - ux * off * sd, q = T.at(T.sD + 30 - back, {}); game.player.spawn(x, z, 0);
      const y = Math.max(WG.groundAt(x, z) + 1.7, a.h + up); game.debugCam = { x, y, z, yaw: Math.atan2(x - q.x, z - q.z), pitch: Math.atan2(q.h + 2.2 - y, Math.hypot(q.x - x, q.z - z)) };
      document.querySelectorAll('body *').forEach((e) => { if (e.tagName !== 'CANVAS' && !e.querySelector('canvas')) e.style.visibility = 'hidden'; }); }, [time, ds, off, up, back]);
    await page.waitForTimeout(1500); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => { game.train.run.stopped = false; game.train.run.pull = 1; for (let i = 0; i < 40; i++) { game.train.puffT = 0; game.train.show(0.25); game.train.pt.array[game.train.pi * 2] = game.time - i * 0.5; } });
    await page.waitForTimeout(2500); await page.screenshot({ path: `${E.OUT}/train_${name}.png` });
  }
} else {
  const r = await page.evaluate(() => {
    game.state = 'paused'; const T = game.train, env = game.env, P = game.player, out = {}, D = 1200, blown = []; game.audio.steamWhistle = (p, f, h) => blown.push(h); game.audio.chuff = () => { out.chuffs = (out.chuffs || 0) + 1; };
    const tick = (dt) => { env.time += dt / D; if (env.time >= 1) { env.time -= 1; env.day++; } game.time += dt; return T.update(dt); };
    const at = (s, side = 0) => { const q = T.at(s, {}), k = T.at(s + 1, {}); P.pos.set(q.x + (k.z - q.z) * side, q.h + 0.3, q.z - (k.x - q.x) * side); };
    out.line = [T.len | 0, T.sD | 0, T.crossS.length, !!T.flag]; at(T.sD, 6);
    // the ground nowhere over the rails
    { const R = WG.W().rail; let w = -9; for (let i = 0; i < R.length - 1; i++) { const a = R[i], b = R[i + 1]; if (a.tun || b.tun) continue; const L = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / L, tz = (b.z - a.z) / L; for (let s = 0; s < L; s++) for (const sd of [-0.72, 0.72]) w = Math.max(w, WG.groundAt(a.x + tx * s + tz * sd, a.z + tz * s - tx * sd) - (a.h + (b.h - a.h) * s / L + 0.2)); } out.over = +w.toFixed(3); }
    // two days left alone: when each goes by the stop
    const by = []; let stops = 0, ps = null, seen = 0, off = 0, nan = 0; for (let t = 0; t < 2 * D; t += 0.25) { tick(0.25); const r = T.run; if (r) { if (r.stopped) stops++; if (ps !== null && (ps - T.sD) * (r.s - T.sD) <= 0 && ps !== r.s) by.push([+(env.time * 24).toFixed(2), r.dir]); ps = r.s; const c = T.cars[0]; if (c.visible) { seen++; if (![c.position.x, c.position.y, c.rotation.y].every(Number.isFinite)) nan++; const q = T.at(r.s - r.dir * 5.5, {}); off = Math.max(off, Math.hypot(c.position.x - q.x, c.position.z - q.z), Math.abs(c.position.y - q.h - 0.27)); } } else ps = null; }
    out.by = by; out.stops = stops; out.seen = seen; out.nan = nan; out.off = +off.toFixed(2); out.blown = blown.length;
    // the flag out
    const toast = []; const T0 = game.toast; game.toast = (s) => toast.push(s); const wait = (c, lim) => { let t = 0, w = null; while (t < lim && !c(w)) { w = tick(0.25); t += 0.25; } return t; };
    wait(() => !T.run, 900); T.putOut(); out.said = toast.at(-1); out.waited = wait(() => T.run?.stopped, 1300); const co = T.cars[4].position; out.stand = [+Math.hypot(co.x - T.flag.x, co.z - T.flag.z).toFixed(1), T.ioIn, T.flag.label === '', T.run?.v];
    let won = 0; const w0 = game.win; game.win = () => { won++; }; T.board(); out.won = won; game.win = w0; out.left = wait(() => !T.run, 900); out.again = [T.flagged, T.flag.label];
    // asleep by the line with the flag out
    T.putOut(); game.sleeping = true; let w = null; for (let t = 0; t < 1300 && !w; t += 4) w = tick(4); game.sleeping = false; out.woke = [w, !!T.run?.stopped]; const j = JSON.stringify(T.toJSON()); T.fromJSON(JSON.parse(j)); out.save = [j.length, !!T.run?.stopped, T.ioIn, JSON.stringify(T.toJSON()) === j];
    wait(() => !T.run, 900); T.flagged = false;
    // a slide on the long side of the stop: every train works to one side of it and none crosses; one can still be got
    const keep = T.survey; T.survey = () => {}; const far = T.sD < T.len / 2 ? T.sD + 900 : T.sD - 900; T.blocks = [far, far + 20]; T.putOut(); out.slideSaid = toast.at(-1); let cross = 0, st = [], prev = false; for (let t = 0; t < D; t += 0.25) { tick(0.25); const r = T.run; if (r && r.s * r.dir < far * r.dir - 1 && r.side === undefined) r.side = 1; if (r?.side && (r.s - far) * r.dir > 0) cross++; if (r?.stopped && !prev) st.push(Math.round(r.s - T.sD)); prev = !!r?.stopped; } out.slide = [cross, st]; T.blocks = []; T.survey = keep; T.flagged = false; wait(() => !T.run, 900);
    // on the track when it comes
    let hurt = 0; const h0 = P.hurt; P.hurt = (a, c) => { if (c === 'train') hurt += a; }; at(T.sD < T.len / 2 ? T.sD + 300 : T.sD - 300, 0); const x0 = P.pos.x, z0 = P.pos.z, n0 = blown.length; wait(() => hurt > 0, 1300); out.hit = [hurt | 0, +Math.hypot(P.pos.x - x0, P.pos.z - z0).toFixed(1), blown.slice(n0).includes('ssss')]; P.hurt = h0; game.toast = T0;
    let a = performance.now(); for (let i = 0; i < 2000; i++) T.update(0.0001); out.ms = +((performance.now() - a) / 2000).toFixed(3);
    return out;
  });
  console.log(JSON.stringify(r));
  const dip = await page.evaluate(() => !!WG.W().sites.find((s) => s.kind === 'town').dip); // (a line that only dips in is a short one)
  ok('a line, a stop on it', r.line[0] > (dip ? 1200 : 1500) && r.line[3], r.line.join(' '));
  ok('the rails clear of the ground all the way', r.over < 0, `${r.over} m`);
  ok('two a day, on time, one each way, and they do not stop', r.by.length >= 3 && r.by.length <= 5 && r.by.every(([h, d]) => Math.min(Math.abs(h - 10.4), Math.abs(h - 20.7)) < 0.5) && new Set(r.by.map((b) => b[1])).size === 2 && r.stops === 0, JSON.stringify(r.by));
  ok('on the rails', r.seen > 100 && !r.nan && r.off < 0.5, `${r.off} m off at worst`); ok('blown for the crossings', r.blown >= 4 && r.chuffs > 50, `${r.blown}, ${r.chuffs}`);
  ok('flagged, it stops with the coach at the platform', r.waited < 1300 && r.stand[0] < 12 && r.stand[1] && r.stand[2], `${r.said} | ${r.stand.join(' ')}`); ok('climbing on is the way out', r.won === 1); ok('then it goes, and the flag is in', r.left < 900 && !r.again[0], r.again.join(' '));
  ok('it wakes you', !!r.woke[0] && r.woke[1], r.woke[0]); ok('saved standing there', r.save.slice(1).every(Boolean), r.save.join(' '));
  ok('a slide: nothing crosses it, and one still comes to the stop', r.slide[0] === 0 && r.slide[1].some((s) => Math.abs(s) < 60), JSON.stringify(r.slide) + ' ' + r.slideSaid);
  ok('do not stand on the track', r.hit[0] > 40 && r.hit[2], r.hit.join(' ')); ok('cheap', r.ms < 0.3, `${r.ms} ms`);
}
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
