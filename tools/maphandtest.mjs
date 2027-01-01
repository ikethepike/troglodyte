// The map folded in your hand stays put: how often it goes away and comes back while you run over rough ground for half a
// minute, and what it does when your speed, the water or a menu flickers. It should go once for a run, not once a stride.
//   PORT=5199 SEED=4242 node tools/maphandtest.mjs
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(), page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
let bad = 0; const ok = (what, c, d = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what}   ${d}`); };
await page.addInitScript(() => { navigator.getGamepads = () => []; });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 120000 });
await page.evaluate(() => {
  game.newGame(); game.godMode = true; game.post.render = () => {}; game.lock = () => {}; game.settings.glance = false; game.ui.map.fold(true);
  // stepped by hand, a sixtieth at a time; what the sheet does, counted
  const M = game.ui.map, el = M.el; window.__run = (secs, each) => { let n = 0, was = el.classList.contains('away'), out = 0, v = []; for (let i = 0; i < secs * 60; i++) { each?.(i / 60); M.update(1 / 60); const a = el.classList.contains('away'); if (a !== was) n++; was = a; out += a; v.push(Math.hypot(game.player.vel.x, game.player.vel.z)); } return { n, away: out / secs / 60, lo: Math.min(...v), hi: Math.max(...v) }; };
});
// a real run: Shift and W held, turning about, over whatever is there
const real = await page.evaluate(() => {
  const g = game, P = g.player, I = g.input, M = g.ui.map; window.__raf = requestAnimationFrame; const was = g.frame; g.frame = () => {}; // (the game's own clock stopped)
  I.down.add('KeyW'); I.down.add('ShiftLeft');
  const r = __run(30, (t) => { P.yaw += Math.sin(t * 0.7) * 0.01; P.update(1 / 60, I); I.hit.clear(); });
  I.down.clear(); g.frame = was; return r;
});
ok('half a minute of running', real.n <= 4, `${real.n} moves, away ${(real.away * 100).toFixed(0)}% of it, ${real.lo.toFixed(1)}–${real.hi.toFixed(1)} m/s`);
const flick = (name, body, max) => page.evaluate(([b]) => { const P = game.player, I = game.input; I.down.clear(); P.vel.set(0, 0, 0); P.swimming = false; __run(4); const f = new Function('t', 'P', 'I', b), r = __run(6, (t) => f(t, P, I)); I.down.clear(); P.swimming = false; P.vel.set(0, 0, 0); return r; }, [body]).then((r) => ok(name, r.n <= max, `${r.n} moves`));
await flick('speed either side of a run', "I.down.add('ShiftLeft'); P.vel.x = 3 + Math.sin(t * 15) * 0.5;", 2);
await flick('the run key tapped', "if (t % 0.5 < 0.25) I.down.add('ShiftLeft'); else I.down.delete('ShiftLeft'); P.vel.x = 5;", 2);
await flick('in and out of your depth', 'P.swimming = t % 0.4 < 0.2;', 2);
await flick('dabs at a run key, one a second', "if (t % 1 < 0.5) I.down.add('ShiftLeft'); else I.down.delete('ShiftLeft'); P.vel.x = 5;", 1);
await flick('a walk', 'P.vel.x = 3.6;', 0);
const back = await page.evaluate(() => { const P = game.player, I = game.input; I.down.add('ShiftLeft'); P.vel.x = 6; __run(2); const gone = game.ui.map.el.classList.contains('away'); I.down.clear(); P.vel.x = 0; __run(2); return [gone, !game.ui.map.el.classList.contains('away')]; });
ok('a run puts it by, and it comes back after', back[0] && back[1], back.join());
console.log(logs.join('\n') || 'no errors'); await browser.close(); process.exit(bad || logs.length ? 1 : 0);
