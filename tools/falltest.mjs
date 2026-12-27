// tools/falltest.mjs — the waterfalls as things in the world (waterfalls.js, player.js), and the water round the rocks
// (rockwakes.js). A fall: its sheet unbroken, thick, and clear of the rock; it beats on you and shoves you out from under; its
// face can't be walked up; going over costs what the height of it should. The rocks: every one the johnboat can strike in a
// current shows on the water, over the rock, at the river's level, and none does in slack water.
// PORT=5199 SEED=1 node tools/falltest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 1}&season=summer`);
await page.evaluate(() => { game.newGame(); game.frame = () => {}; game.ui.hide(); game.settings.glance = false; window.iv = setInterval(() => window.at && game.chunks.update(at[0], at[1]), 30); });
const go = async (x, z) => { await page.evaluate(([x, z]) => { game.player.spawn(x, z, 0); window.at = [x, z]; game.chunks.update(x, z); }, [x, z]); await page.waitForTimeout(400); await page.waitForFunction(() => game.chunks.pending === 0 && game.chunks.loadedFraction() > 0.9, null, { timeout: 25000, polling: 250 }).catch(() => {}); };
const falls = await page.evaluate(() => game.falls.list.map((R, i) => ({ i, dam: !!R.f.dam, drop: R.drop, x: R.x, z: R.z })).filter((q) => !q.dam).sort((a, b) => b.drop - a.drop));
const shape = await page.evaluate(() => game.falls.list.filter((R) => !R.f.dam).map((R) => { const p = R.veil.geometry.attributes.position.array, k = 5 * 5, at = (j) => (p[(k + j) * 3] - R.f.x) * R.dx + (p[(k + j) * 3 + 2] - R.f.z) * R.dz; let bury = 0; for (let v = 0; v < p.length; v += 3) bury = Math.max(bury, WG.groundAt(p[v], p[v + 2]) - p[v + 1]); return [at(2) - at(0), bury]; }));
const dams = await page.evaluate(() => game.falls.list.filter((R) => R.f.dam).map((R) => { const p = R.veil.geometry.attributes.position.array, k = 25, at = (j) => (p[(k + j) * 3] - R.f.x) * R.dx + (p[(k + j) * 3 + 2] - R.f.z) * R.dz, q = R.foam.geometry.attributes.position; let up = 0; for (let i = 0; i < q.count; i++) up = Math.max(up, q.getY(i) - R.f.bottom); return [R.drop, at(2) - at(0), up]; }));
ok('a dam\'s sheet lies close to it, and its foam is low', dams.every((q) => q[1] < 0.12 + q[0] * 0.05 && q[2] < 0.06 + q[0] * 0.07), dams.map((q) => q.map((v) => v.toFixed(2)).join('/')).join(' '));
ok('every fall has a body to it, and none is in the rock', shape.every((q) => q[0] > 0.12 && q[1] < 0.6), shape.map((q) => q.map((v) => v.toFixed(2)).join('/')).join(' '));
const inIt = [], held = []; for (const q of falls) { await go(q.x, q.z);
  inIt.push(await page.evaluate((i) => { const R = game.falls.list[i], f = R.f; let n = 0; for (let k = 4; k <= 10; k++) for (const v of [-0.6, 0, 0.6]) { const u = R.offs[k] + 0.3, x = f.x + R.dx * u - R.dz * v * R.hw, z = f.z + R.dz * u + R.dx * v * R.hw, y = f.top - (R.drop * k) / 10; let hit = false; game.colliders.query(x, z, 3, (c) => { if (c.rock && c.y1 > y && c.y0 < y && y > f.bottom - 0.3 && Math.hypot(c.x - x, c.z - z) < c.r) hit = true; }); if (hit) n++; } return n; }, q.i));
  held.push(...await page.evaluate((i) => { const g = game, P = g.player, R = g.falls.list[i], f = R.f, bad = [], was = g.toast; g.toast = () => {}; for (const v of [-0.6, 0, 0.6]) { P.stats.health = 100; P.dead = false; P.sprain = 0; g.state = 'playing'; P.spawn(f.x - R.dx * 4 - R.dz * v * f.w, f.z - R.dz * 4 + R.dx * v * f.w, Math.atan2(-R.dx, -R.dz)); let t = 0; for (; t < 8 && P.pos.y > f.top - R.drop * 0.6; t += 1 / 30) { g.time += 1 / 30; g.input.down.clear(); g.input.down.add('KeyW'); g.updatePlaying(1 / 30); } if (t >= 8) bad.push(`${R.drop.toFixed(1)}m@${v}`); } g.toast = was; P.stats.health = 100; P.dead = false; return bad; }, q.i)); }
ok('and every one takes you over, wherever you come to the lip', !held.length, held.join(' '));
ok('no rock stands in the falling water of any', inIt.every((n) => !n), inIt.join(' '));
for (const q of [falls[0], falls[falls.length - 1]]) {
  await go(q.x, q.z);
  const r = await page.evaluate((i) => { const g = game, R = g.falls.list[i], f = R.f, P = g.player, T = [], o = {}, keys = new Set(); g.toast = (s) => T.push(s); g.env.nextWeather = 1e9; g.eventT = 1e9; P.hurtBy = 0;
    const step = (s, fn) => { for (let t = 0; t < s; t += 1 / 30) { g.time += 1 / 30; g.input.down.clear(); keys.forEach((k) => g.input.down.add(k)); g.updatePlaying(1 / 30); if (g.ui.mode) g.closeMenus(); if (fn && fn()) return t; } return s; }, set = () => { P.dead = false; P.sprain = 0; g.state = 'playing'; Object.assign(P.stats, { health: 100, stamina: 100, warmth: 90 }); P.wet = 0; T.length = 0; keys.clear(); P.veilT = 0; }, along = () => (P.pos.x - f.x) * R.dx + (P.pos.z - f.z) * R.dz;
    const rn = Math.random; Math.random = () => 0.9; const hits = [], hurt = P.hurt.bind(P); P.hurt = (a, c) => { hits.push([Math.round(a), c]); return hurt(a, c); };
    set(); const u = R.offs[10] + R.thick * 0.5; P.spawn(f.x + R.dx * u, f.z + R.dz * u, 0); P.wet = 0; const a0 = along(), t0 = g.time; let under = 0; step(8, () => { if (P.veil) under++; }); o.under = { felt: under > 0, wet: P.wet, out: +(along() - a0).toFixed(1), secs: +(under / 30).toFixed(1), said: T.some((s) => /head and shoulders/.test(s)) };
    set(); hits.length = 0; P.spawn(f.x - R.dx * 4, f.z - R.dz * 4, Math.atan2(-R.dx, -R.dz)); keys.add('KeyW'); step(9, () => P.dead || along() > 6); o.over = { along: +along().toFixed(1), hp: Math.round(P.stats.health), hits: hits.slice(0, 3), said: T.find((s) => /go over|fall|floor/.test(s))?.slice(0, 40) };
    const up = []; for (const s of [0, R.hw + 3, -R.hw - 3]) { set(); P.spawn(R.x + R.dx * 3 - R.dz * s, R.z + R.dz * 3 + R.dx * s, Math.atan2(R.dx, R.dz)); keys.add('KeyW'); keys.add('Space'); let top = -99; step(8, () => { top = Math.max(top, P.pos.y); }); up.push(+(top - f.bottom).toFixed(1)); } o.up = up;
    set(); { const u2 = R.offs[10] + R.thick * 0.5 + 2.2; P.spawn(f.x + R.dx * u2, f.z + R.dz * u2, Math.atan2(R.dx, R.dz)); keys.add('KeyW'); let n = 0, s0 = 100; o.wind = 0; step(10, () => { if (P.veil) { n++; o.wind = Math.max(o.wind, s0 - P.stats.stamina); } else s0 = P.stats.stamina; }); o.swim = +(n / 30).toFixed(1); const w = WG.waterAt(f.x + R.dx * u2, f.z + R.dz * u2); o.pool = +w.vel.toFixed(2); } Math.random = rn; P.hurt = hurt; set(); return o; }, q.i);
  const D = `${q.drop.toFixed(1)} m`;
  ok(`${D}: it beats on you, and shoves you out`, r.under.felt && r.under.wet > 0.9 && r.under.said && r.under.out > 0.6 && r.under.secs > 0.3 && r.under.secs < 6, JSON.stringify(r.under));
  ok(`${D}: the pool under it is slack enough to swim to the fall`, r.pool < 1 && r.swim > 0.2, `${r.pool} m/s, ${r.swim} s under it in 10`);
  ok(`${D}: and being under it takes your wind`, r.wind > 1, r.wind.toFixed(1));
  ok(`${D}: over it, you are down at the foot, and hurt as you should be`, r.over.along > 1 && (q.drop > 9.5 ? r.over.hp < 92 && r.over.hp > 15 : r.over.hp > 60) && /over/.test(r.over.said || ''), JSON.stringify(r.over));
  ok(`${D}: its face can't be walked up`, Math.max(...r.up) < q.drop * 0.5, r.up.join(' '));
}
// a jump off a rock beside the pool is not going over the fall
const beside = await page.evaluate((i) => { const g = game, R = g.falls.list[i], P = g.player, T = []; const was = g.toast; g.toast = (s) => T.push(s); P.lip = null; P.pos.set(R.x + R.dx * 2, R.f.bottom - 0.5, R.z + R.dz * 2); P.fallStartY = R.f.bottom + 3; P.plunged(3, 2.4); const a = T.length; P.lip = { R, t: g.time }; P.plunged(3, 2.4); P.fallStartY = null; g.toast = was; return [a, T.length]; }, falls[0].i);
ok('jumping in beside one is not going over it', beside[0] === 0 && beside[1] === 1, beside.join());
// falls into water, by height and depth
const pl = await page.evaluate(() => { const P = game.player, h = P.hurt, o = {}; let k = 0; P.hurt = (a) => { k = a; }; for (const [n, a, d] of [['5 m, deep', 5, 2.5], ['10 m, deep', 10, 3], ['14 m, a pool', 14, 2.4], ['8 m, chest deep', 8, 1.35]]) { k = 0; P.lip = null; P.plunged(a, d); P.fallStartY = null; o[n] = Math.round(k); } P.hurt = h; return o; });
ok('into deep water a short fall is nothing, a long one is not, and shallow water is worse', pl['5 m, deep'] === 0 && pl['10 m, deep'] > 4 && pl['14 m, a pool'] > 25 && pl['14 m, a pool'] < 70 && pl['8 m, chest deep'] > 20, JSON.stringify(pl));
// the rocks
const spots = await page.evaluate(() => { const t = WG.W().rivers.reduce((a, r) => r.length > a.length ? r : a), L = []; t.forEach((p, i) => { if (i % 20 || Math.abs(p.x) > 1750 || Math.abs(p.z) > 1750) return; const w = WG.waterAt(p.x, p.z); if (w && (w.speed || 0) > 1.2) L.push([p.x, p.z, w.speed]); }); return L.sort((a, b) => b[2] - a[2]).slice(0, 1).concat(L.slice(-1)); });
let seen = 0, blind = 0, slack = 0, off = 0, ms = 0;
for (const [x, z] of spots) { await go(x, z);
  const r = await page.evaluate(([x, z]) => { const g = game, K = g.wakes; const t0 = performance.now(); K.t = 0; K.update(1); const ms = performance.now() - t0, by = new Set(), o = { seen: K.n, blind: 0, slack: 0, off: 0, ms };
    g.colliders.query(x, z, 55, (c) => { if (!c.rock || Math.hypot(c.x - x, c.z - z) > 55) return; const w = WG.waterAt(c.x, c.z); if (!w || w.lake || c.y1 < w.level - 0.1 || w.level < c.y0 + 0.2 || (w.vel || 0) < 0.6) return; if (!K.rocks.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < q.r + 0.05)) o.blind++; });
    for (const q of K.rocks) { const w = WG.waterAt(q.x, q.z); if (q.v < 0.35) o.slack++; if (w && Math.abs(w.level - q.y) > 0.4) o.off++; } return o; }, [x, z]);
  seen += r.seen; blind += r.blind; slack += r.slack; off += r.off; ms = Math.max(ms, r.ms); }
ok('rocks in the current show on the water', seen > 0, `${seen} at ${spots.length} rapids`); ok('every one she could strike', blind === 0, blind); ok('none in slack water, all at the river\'s level', slack === 0 && off === 0, `${slack} ${off}`); ok('cheaply', ms < 25, `${ms.toFixed(1)} ms, every 0.6 s`);
ok('no page errors', !logs.filter((l) => !/Pointer/.test(l)).length, logs.slice(0, 3).join(' | '));
await browser.close(); process.exit(failed() ? 1 : 0);
