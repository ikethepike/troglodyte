// A save and a real page reload: do the herds, the rabbits, the hunters, the trout, the dams, the snow, the
// blowdown and the train come back as they were left, and not as a fresh world's?
//   SEED=7 node tools/reloadtest.mjs
import { launch } from './_launch.mjs';
const b = await launch(), p = await b.newPage({ viewport: { width: 480, height: 300 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const up = () => p.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 90000 });
await p.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 7}&season=winter`); await up();
await p.evaluate(() => { game.newGame(); game.godMode = true; }); await p.waitForTimeout(2500);
const snap = () => p.evaluate(() => { const E = game.eco, s = (a) => { let t = 0; for (const v of a) t += v; return +t.toFixed(1); }; return { groups: E.groups.length, heads: E.groups.reduce((a, G) => a + G.n, 0), rab: s(E.rab), carc: E.carcasses.length, hunters: game.hunters.list.map((h) => [h.k, Math.round(h.hx)]).join(), trout: game.creek.census(), dams: game.beavers.census(), snow: +game.env.snow.mean.toFixed(3), blow: game.blowdown.patches.length, train: game.train.flagged }; });
await p.evaluate(() => { const E = game.eco; E.rab.fill(0.05); E.groups.splice(0, 30); game.hunters.list.splice(0, 5); game.train.flagged = true; const D = E.groups.find((g) => g.k === 'deer' && !g.live); game.hunters.kill(game.hunters.list[0], D); game.state = 'paused'; });
const a = await snap(); await p.evaluate(() => { game.state = 'playing'; game.save(true); game.state = 'paused'; game.loadGame(); }); await p.waitForTimeout(3000); await p.waitForFunction(() => window.game && game.state === 'playing' && game.eco.built && game.hunters.ready !== false, null, { timeout: 90000 }); await p.waitForTimeout(400);
const c = await snap(); let bad = 0;
const near = (x, y) => typeof x === 'number' ? Math.abs(x - y) <= Math.max(0.02, Math.abs(x) * 0.25) : JSON.stringify(x) === JSON.stringify(y); // (the maps are packed coarsely, and a few seconds have gone by)
a.trout = a.trout.trout; c.trout = c.trout.trout;
for (const k in a) { const ok = near(a[k], c[k]); if (!ok) bad++; console.log(ok ? '  ok  ' : ' FAIL ', k, JSON.stringify(a[k]).slice(0, 120), '|', JSON.stringify(c[k]).slice(0, 120)); }
const E = errs.filter((e) => !/Pointer Lock/.test(e)); if (E.length) { bad++; console.log(' FAIL  errors', E[0]); }
await b.close(); process.exit(bad ? 1 : 0);
