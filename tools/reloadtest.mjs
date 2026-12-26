// A save and a real page reload: do the herds, the rabbits, the hunters, the trout, the dams, the snow, the
// blowdown, the train, the woods, the company dam, a bridge that went and the ground a flood dug come back as they were left, and not as a fresh world's?
//   SEED=7 node tools/reloadtest.mjs
import { launch } from './_launch.mjs';
const b = await launch(), p = await b.newPage({ viewport: { width: 480, height: 300 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const up = () => p.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 90000 });
await p.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 7}&season=winter`); await up();
await p.evaluate(() => { game.newGame(); game.godMode = true; }); await p.waitForTimeout(2500);
const snap = () => p.evaluate(() => { const E = game.eco, s = (a) => { let t = 0; for (const v of a) t += v; return +t.toFixed(1); }; return { groups: E.groups.length, heads: E.groups.reduce((a, G) => a + G.n, 0), rab: s(E.rab), carc: E.carcasses.length, hunters: game.hunters.list.map((h) => [h.k, Math.round(h.hx)]).join(), trout: game.creek.census(), dams: game.beavers.census(), snow: +game.env.snow.mean.toFixed(3), blow: game.blowdown.patches.length, train: game.train.flagged }; });
// (what floods and years have done: a dam and a bridge gone, a bar laid down, ten years of woods, a creek up)
await p.evaluate(() => { const g = game, J = g.jams; J.init(); if (J.dam) { J.dam.fail(); J.dam.going(J.dam.T); } if (J.list[0]) J.go(J.list[0], true); const z = new Float32Array(2304); z.fill(0.4, 1100, 1140); g.loose.dig([[3, 4, z]]); g.woods.decade(); const n = g.runoff.hydro.nodes.find((q) => q.area > 60 && q.q.ix > 40); g.runoff.pour(n.ri, n.q.ix, 4000); });
const land = () => p.evaluate(() => { const J = game.jams, F = game.woods.F; let s = 0; for (const v of F.A) s += v; return { lake: J.dam ? +J.dam.L.level.toFixed(2) : 0, down: J.list.filter((q) => q.down).length, ground: +WG.scourList().find((q) => q[0] === 3 && q[1] === 4)?.[2][1120].toFixed(2), years: F.years, crown: Math.round(s), yearN: game.env.yearN }; });
await p.evaluate(() => { const E = game.eco; E.rab.fill(0.05); E.groups.splice(0, 30); game.hunters.list.splice(0, 5); game.train.flagged = true; const D = E.groups.find((g) => g.k === 'deer' && !g.live); game.hunters.kill(game.hunters.list[0], D); game.state = 'paused'; });
const a = await snap(), la = await land(); await p.evaluate(() => { game.state = 'playing'; game.save(true); game.state = 'paused'; game.loadGame(); }); await p.waitForTimeout(3000); await p.waitForFunction(() => window.game && game.state === 'playing' && game.eco.built && game.hunters.ready !== false, null, { timeout: 90000 }); await p.waitForTimeout(400);
const c = await snap(), lc = await land(); let bad = 0; for (const k in la) { const ok = la[k] === lc[k]; if (!ok) bad++; console.log(ok ? '  ok  ' : ' FAIL ', k, la[k], '|', lc[k]); }
const near = (x, y) => typeof x === 'number' ? Math.abs(x - y) <= Math.max(0.02, Math.abs(x) * 0.25) : JSON.stringify(x) === JSON.stringify(y); // (the maps are packed coarsely, and a few seconds have gone by)
a.trout = a.trout.trout; c.trout = c.trout.trout;
for (const k in a) { const ok = near(a[k], c[k]); if (!ok) bad++; console.log(ok ? '  ok  ' : ' FAIL ', k, JSON.stringify(a[k]).slice(0, 120), '|', JSON.stringify(c[k]).slice(0, 120)); }
const E = errs.filter((e) => !/Pointer Lock/.test(e)); if (E.length) { bad++; console.log(' FAIL  errors', E[0]); }
await b.close(); process.exit(bad ? 1 : 0);
