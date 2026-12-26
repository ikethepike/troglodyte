// tools/cubtest.mjs — a sow with cubs: walk toward them and the cubs go up a tree, she rears to face you, and
// coming on inside 24 m brings her. Photographs the cubs up the tree (OUT).
// PORT=5199 SEED=4242 OUT=dir node tools/cubtest.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT;
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 240000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.locked = true; game.eventT = 1e9; game.env.time = 0.42; game.settings.glance = false; game.dir = { quiet: -1e9, t: 0, log: [] }; game.player.hurt = () => {}; game.fires.forEach((f) => { if (f !== game.titleFire) f.burn = 0; }); game.titleFire.burn = 0; });
if (!OUT) await page.evaluate(() => { game.post.render = () => {}; });   // (no picture wanted: she is walked up to at a proper pace on any machine)
await page.waitForTimeout(1000);
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
// a sow with two cubs, 45 m ahead of you, away from your start's fire
await page.evaluate(() => { const g = game, P = g.player, F = g.fauna, B = F.bear; g.eco.cubsOf = () => 2; P.spawn(P.pos.x + 120, P.pos.z + 120, 0); const x = P.pos.x, z = P.pos.z - 45; F.spawnBear(true); B.pos.set(x, g.groundY(x, z), z); B.state = 'forage'; B.yaw = Math.PI; F.cubsOut(B.grp || { k: 'bear', hx: 1, hz: 1 }); P.yaw = 0; });
await page.waitForTimeout(1500);
const c0 = await page.evaluate(() => ({ n: game.fauna.cubs.filter((C) => C.state !== 'off').length, b: game.fauna.bear.state }));
ok(c0.n === 2, `the sow has her cubs with her (${c0.n}, she is ${c0.b})`);
// walk toward them
await page.keyboard.down('KeyW');
await page.waitForFunction(() => game.fauna.bear.state === 'huff' || game.fauna.bear.state === 'charge', null, { timeout: 15000 }).catch(() => {});
await page.keyboard.up('KeyW');
const c1 = await page.evaluate(() => ({ b: game.fauna.bear.state, def: game.fauna.bear.defend, cubs: game.fauna.cubs.map((C) => C.state + ' ' + C.up.toFixed(1)), d: Math.hypot(game.player.pos.x - game.fauna.bear.pos.x, game.player.pos.z - game.fauna.bear.pos.z).toFixed(0), note: game.notes.has('cubs') }));
ok(c1.b === 'huff' && c1.def, `coming on toward them, she rears to face you at ${c1.d} m (${c1.b})`);
ok(c1.note, 'the field note is written');
await page.waitForTimeout(2500);
const c2 = await page.evaluate(() => game.fauna.cubs.map((C) => C.state + ' ' + C.up.toFixed(1)));
ok(c2.every((s) => s.startsWith('up') || s.startsWith('totree')), `the cubs go for a tree: ${c2.join(', ')}`);
if (OUT) { await page.evaluate(() => { const C = game.fauna.cubs[0], P = game.player; P.yaw = Math.atan2(-(C.pos.x - P.pos.x), -(C.pos.z - P.pos.z)); P.pitch = 0.1; }); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/cubs.png` }); }
// keep coming: she holds where she is till you are inside 24 m of her, and then she comes for you
// (walked till she does, not for so many seconds: she may have reared at 25 m or at 40)
const from = await page.evaluate(() => { const B = game.fauna.bear, P = game.player, d = Math.hypot(P.pos.x - B.pos.x, P.pos.z - B.pos.z); P.yaw = Math.atan2(-(B.pos.x - P.pos.x), -(B.pos.z - P.pos.z)); return { b: B.state, d }; });
ok(from.b === 'huff', `she is still standing there, facing you, at ${from.d.toFixed(0)} m (${from.b})`);
await page.keyboard.down('KeyW');
await page.waitForFunction(() => game.fauna.bear.state !== 'huff', null, { timeout: 20000 }).catch(() => {});
const c3 = await page.evaluate(() => { const B = game.fauna.bear, P = game.player; return { b: B.state, d: Math.hypot(P.pos.x - B.pos.x, P.pos.z - B.pos.z) }; });
await page.keyboard.up('KeyW');
ok(c3.b === 'charge' && c3.d < 24.5, `you keep coming, and so does she, from ${c3.d.toFixed(0)} m (${c3.b})`);
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
