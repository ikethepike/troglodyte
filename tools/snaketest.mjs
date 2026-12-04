// Snakes (src/game/snakes.js): the season, the hour and the weather are set by hand and the snakes asked
// what they are doing; then you are walked up to one, onto one, and the bite is left to run its course.
//   PORT=5199 SEED=4242 node tools/snaketest.mjs      (SHOTS=dir also photographs one on its stone)
import { launch } from './_launch.mjs';
const E = process.env;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error' && !/Pointer Lock/.test(m.text())) logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.holdYear = true;
  const S = game.snakes;
  window.cond = (season, frac, time, w = 'clear') => { const e = game.env; e.setSeason(season, frac); game.season = season; e.time = time; e.setWeatherTarget(w); Object.assign(e.weather, e.target); };
  window.rep = () => { for (const s of S.s) s.gone = -1; S.decide(); const r = S.report(), d = S.s.find((s) => s.kind === 'rattler'); r.air = +game.env.tempAt(d.y).toFixed(1); r.day = +game.env.dayFactor.toFixed(2); return r; };
  window.sstep = (sec, dt = 0.05) => { for (let t = 0; t < sec; t += dt) S.update(dt); return S.report(); };
  window.toasts = []; const t0 = game.toast.bind(game); game.toast = (m, b) => { toasts.push(m); t0(m, b); };
  game.onDeath = () => {}; // (the test goes on past a death)
  window.rattles = 0; game.audio.rattle = () => { rattles++; };
  window.__progs = new Set(game.renderer.info.programs.map((p) => p.cacheKey));
});
const fails = [];
const check = (name, ok, detail) => { console.log(`${ok ? ' ok ' : 'FAIL'}  ${name}  ${detail ?? ''}`); if (!ok) fails.push(name); };
const at = async (...c) => { await page.evaluate((c) => cond(...c), c); await page.waitForTimeout(1200); return page.evaluate(() => rep()); };

let r = await at('spring', 0.8, 0.42);
check('there are dens, and copperhead ground', r.rattlers >= 4 && r.copper >= 4, `${r.rattlers} rattlesnakes, ${r.copper} copperheads`);
check('out basking on a bright late-spring morning', r.bask >= 2, JSON.stringify(r));
r = await at('winter', 0.5, 0.5);
check('none in winter', r.bask + r.night + r.copperOut === 0, JSON.stringify(r));
r = await at('spring', 0.8, 0.2);
check('none at a cold dawn', r.bask + r.night === 0, JSON.stringify(r));
r = await at('summer', 0.5, 0.55);
if (r.air > 27) check('under the ledge in the heat of a summer day', r.bask === 0 && r.shade >= 2, JSON.stringify(r)); else console.log('  (summer noon here is only ' + r.air + ' °C: they bask) ' + JSON.stringify(r));
r = await at('spring', 0.8, 0.42, 'rain');
check('not out in the rain', r.bask === 0, JSON.stringify(r));
r = await at('summer', 0.5, 0.92);
console.log('  summer night: ' + JSON.stringify(r));
check('copperheads out on a warm summer night', r.air < 17 || r.copperOut >= 2, JSON.stringify(r));

// ---- walking up to one
await at('spring', 0.8, 0.42);
const walk = async (dist, crouch = false) => page.evaluate(([dist, crouch]) => {
  const S = game.snakes, s = S.s.find((q) => q.kind === 'rattler' && q.state === 'bask'); s.cool = 0; s.leave = 0; s.rat = 0; s.seen = -1; s.told = -1;
  const P = game.player; P.pos.set(s.px, s.mesh.position.y, s.pz + dist); P.crouch = crouch; S.lx = undefined; S.spd = 0; rattles = 0; toasts.length = 0;
  const h0 = P.stats.health; const r = sstep(1.2); return { rattles, venom: r.venom, dh: +(h0 - P.stats.health).toFixed(1), toasts: toasts.slice(0, 2), id: s.id };
}, [dist, crouch]);
r = await walk(8); check('quiet at 8 m', r.rattles === 0 && r.venom === 0, JSON.stringify(r));
r = await walk(3.5); check('it rattles at 3.5 m and does not strike', r.rattles >= 1 && r.venom === 0, JSON.stringify(r));
r = await walk(3.5, true); check('crouched and slow you see it first, and it lets you be', r.rattles === 0 && /coiled/.test(r.toasts.join()), JSON.stringify(r));
// ---- stepping on it (not a dry bite), and the bite's course
r = await page.evaluate(() => {
  const S = game.snakes, s = S.s.find((q) => q.kind === 'rattler' && q.state === 'bask'), P = game.player; s.cool = 0; P.crouch = false;
  game.godMode = false; P.stats.health = 100; P.stats.thirst = 80; const rnd = Math.random; Math.random = () => 0.9;
  P.pos.set(s.px + 0.4, s.mesh.position.y, s.pz); toasts.length = 0; const a = sstep(0.3); Math.random = rnd;
  const h1 = P.stats.health; let t = 0; while (S.venom > 0 && t < 20000) { S.update(1); t++; }
  return { venom0: a.venom, h1: +h1.toFixed(1), secs: t, hEnd: +P.stats.health.toFixed(1), dead: P.dead, toasts: toasts.map((m) => m.slice(0, 50)) };
});
check('stepped on, it strikes', r.venom0 > 0.5 && r.h1 < 100, JSON.stringify(r));
check('lying still, the bite runs its course and ends, and you live', r.secs < 6000 && !r.dead && r.hEnd > 40 && r.hEnd < r.h1, `${r.secs} s, health ${r.h1} -> ${r.hEnd}`);
const still = r.h1 - r.hEnd;
r = await page.evaluate(() => {
  const S = game.snakes, P = game.player; S.venom = 1; S.bit = { kind: 'rattler', hand: false, told: 0 }; P.stats.health = 100; P.dead = false; game.state = 'playing';
  P.pos.x += 60; let t = 0; const x0 = P.pos.x; while (S.venom > 0 && t < 40000 && !P.dead) { P.pos.x = x0 + (t % 2 ? 0.6 : 0); S.update(0.1); t++; } // (a body kept running: 6 m/s)
  const out = { secs: t / 10, hEnd: +P.stats.health.toFixed(1), dead: P.dead }; P.pos.x = x0; S.venom = 0; P.venom = 0; P.dead = false; P.stats.health = 100; game.state = 'playing'; game.godMode = true; return out;
});
check('run on it and it is far worse', 100 - r.hEnd > still * 1.8 || r.dead, `still cost ${still.toFixed(1)}, running cost ${(100 - r.hEnd).toFixed(1)}${r.dead ? ' (dead)' : ''} in ${r.secs} s`);
// ---- the torch moves it off; a light shows a copperhead in time
r = await page.evaluate(() => {
  const S = game.snakes, P = game.player; for (const s of S.s) s.gone = -1; S.decide();
  const s = S.s.find((q) => q.kind === 'rattler' && q.state === 'bask'); P.pos.set(s.px, s.mesh.position.y, s.pz + 2); P.crouch = false; game.hotbar.held = 'torch'; P.thrustT = 0.3; sstep(0.1); P.thrustT = 0;
  return { state: s.state, gone: s.gone > game.absTime() };
});
check('a torch pushed at it moves it off', r.state === 'den' && r.gone, JSON.stringify(r));
await at('summer', 0.5, 0.92);
r = await page.evaluate(() => {
  const S = game.snakes, P = game.player, s = S.s.find((q) => q.kind === 'copper' && S.isOut(q)); if (!s) return { none: true };
  P.torchLit = true; P.pos.set(s.px, s.mesh.position.y, s.pz + 2.2); S.lx = undefined; sstep(0.2); const lit = s.state; P.torchLit = false; P.lanternLit = false;
  for (const q of S.s) q.gone = -1; S.decide(); P.pos.set(s.px, s.mesh.position.y, s.pz + 2.2); const before = S.venom; sstep(0.2); return { lit, darkAt2m: S.venom - before, out: S.isOut(s) };
});
if (r.none) console.log('  (no copperhead out on this night to try the light on)'); else check('a light carried shows a copperhead in time; in the dark at 2 m it lies still', r.lit === 'den' && r.darkAt2m === 0 && r.out, JSON.stringify(r));

if (E.SHOTS) {
  await at('spring', 0.8, 0.42);
  for (const [name, dist, pitch] of [['snake_3m', 3, -0.5], ['snake_near', 1.5, -0.85], ['snake_low', 1.8, -0.35]]) {
    await page.evaluate(([dist, pitch, low]) => { const S = game.snakes; for (const q of S.s) q.gone = -1; S.decide(); const s = S.s.filter((q) => q.kind === 'rattler' && q.state === 'bask')[0], P = game.player; P.pos.set(s.px, s.mesh.position.y + (low ? -0.9 : 0), s.pz + dist); P.yaw = 0; P.pitch = pitch; P.crouch = false; game.hideVM = true; document.getElementById('hud')?.style.setProperty('display', 'none'); }, [dist, pitch, name === 'snake_low']);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${E.SHOTS}/${name}.png` });
  }
}
await page.waitForTimeout(1500);
const fresh = await page.evaluate(() => game.renderer.info.programs.filter((p) => !__progs.has(p.cacheKey)).map((p) => (p.name || '?') + ' ' + p.cacheKey.slice(0, 200)));
const mine = fresh.filter((k) => !/depth2|inst3|snow2/.test(k));
check('nothing of the snakes compiled after the first look', mine.length <= 2, `${fresh.length} new programs` + (mine.length ? ': ' + mine.map((m) => m.slice(0, 60)).join(' | ') : ''));
console.log(logs.slice(0, 12).join('\n') || 'no page errors');
console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join('; ')}` : '\nall passed');
await browser.close();
process.exit(fails.length || logs.length ? 1 : 0);
