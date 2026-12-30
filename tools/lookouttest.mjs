// tools/lookouttest.mjs — looking out. Stands at the nearest climbable conifer to where you wake: the prompt
// names it; Q climbs it (the eye goes up the trunk); held still, only the country in front of you goes on the
// map; turned about, the rest; through the glasses, held steady on a far ridge, a long narrow line of it out
// to kilometres. Photographs the view from the top (OUT). PORT=5199 SEED=4242 OUT=dir (W=320 H=180 where there is no GPU) node tools/lookouttest.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT;
const browser = await launch(), page = await browser.newPage({ viewport: { width: +(process.env.W || 1280), height: +(process.env.H || 720) } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.env.time = 0.45; game.locked = true; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.weather.fog = 0; game.env.weather.rain = 0; game.inv.add('glasses', 1); });
await page.waitForTimeout(1500);
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const seen = () => page.evaluate(() => { let n = 0; for (const v of game.nav.seen) n += v; return n; });
// the nearest tree you could climb
const T = await page.evaluate(() => { const P = game.player.pos; let best = null, bd = 1e9; game.colliders.query(P.x, P.z, 600, (c) => { if (c.kind === 2 && c.climb && game.nav.topsWoods(c)) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd) { bd = d; best = c; } } }); return best && { x: best.x, z: best.z, h: best.h, t: best.t, r: best.r }; });
ok(!!T, 'a climbable tree topping the woods within 600 m of where you wake' + (T ? ` (${T.t}, ${T.h.toFixed(0)} m)` : ''));
if (!T) { await browser.close(); process.exit(1); }
await page.evaluate((T) => { const P = game.player; P.spawn(T.x + 1.2, T.z, 0); }, T);
await page.waitForTimeout(600);
const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
ok(/Climb the/.test(prompt) && /Q/.test(prompt), `the prompt names it: "${prompt}"`);
ok(await page.evaluate(() => game.notes.has('climb')), 'and the field note is written');
// face north and climb
await page.evaluate(() => { window.__before = game.nav.seen.slice(); game.glance = null; /* (or the climb gives you back the view from before it) */ game.player.yaw = 0; game.player.pitch = 0.02; game.lookOut(); });
await page.waitForFunction(() => game.look?.phase === 'top', null, { timeout: 120000 }).catch(() => {}); // (hand over hand: some eight seconds of the game's time, more of yours on a slow machine)
await page.waitForTimeout(400);
const up = await page.evaluate(() => ({ cam: game.camera.position.y - game.player.pos.y, phase: game.look?.phase, cells: game.look?.cells, fog: game.env.weather.fog, rain: game.env.weather.rain, day: game.env.dayFactor, yaw: game.player.yaw, pitch: game.player.pitch, glance: !!game.glance, pos: [game.player.pos.x | 0, game.player.pos.z | 0] }));
ok(up.phase === 'top' && up.cam > 8, `up the trunk: eye ${up.cam.toFixed(1)} m over the ground (${up.phase})`);
// held still: what goes on the map lies north
await page.waitForTimeout(400);
const sector = await page.evaluate(async () => {
  const before = window.__before; await new Promise((r) => setTimeout(r, 1500)); // (all that came in since you started up, facing north)
  const P = game.player.pos, now = game.nav.seen; let inCone = 0, out = 0;
  for (let k = 0; k < now.length; k++) if (now[k] && !before[k]) { const i = k % WG.GRID, j = (k / WG.GRID) | 0, x = -WG.HALF + (i + 0.5) * 8 - P.x, z = -WG.HALF + (j + 0.5) * 8 - P.z; const a = Math.abs(Math.atan2(x, -z)); if (a < 0.75) inCone++; else out++; }
  return { inCone, out };
});
ok(sector.inCone > 200 && sector.out < sector.inCone * 0.05, `held still facing north: ${sector.inCone} cells came in front of you, ${sector.out} elsewhere`);
if (OUT) await page.screenshot({ path: `${OUT}/lookout_top.png` });
// turn about: the rest comes in
const s0 = await seen();
for (let i = 0; i < 24; i++) { await page.evaluate((i) => { game.player.yaw = (i + 1) / 24 * Math.PI * 2; }, i); await page.waitForTimeout(250); if (OUT && i === 14) await page.screenshot({ path: `${OUT}/lookout_wash.png` }); }
const s1 = await seen();
ok(s1 - s0 > sector.inCone, `turned about: ${(((s1 - s0) * 64) / 1e6).toFixed(2)} km² more`);
// the glasses, held steady on the far country
await page.evaluate(() => { game.hotbar.select('glasses'); });
await page.waitForTimeout(300);
await page.evaluate(() => { game.hotbar.raised = true; game.player.yaw = Math.atan2(game.player.pos.x, game.player.pos.z); game.player.pitch = 0.0; }); // (toward the middle of the map: into the country)
const g0 = await seen(); await page.waitForTimeout(3500); const g1 = await seen();
const far = await page.evaluate((g0) => { const P = game.player.pos; let m = 0; const s = game.nav.seen; for (let k = 0; k < s.length; k++) if (s[k]) { const i = k % WG.GRID, j = (k / WG.GRID) | 0, d = Math.hypot(-WG.HALF + (i + 0.5) * 8 - P.x, -WG.HALF + (j + 0.5) * 8 - P.z); m = Math.max(m, d); } return m; });
ok(g1 - g0 > 100, `through the glasses held steady: ${(((g1 - g0) * 64) / 1e6).toFixed(2)} km² more, out to ${(far / 1000).toFixed(1)} km`);
if (OUT) await page.screenshot({ path: `${OUT}/lookout_glasses.png` });
await page.evaluate(() => { game.hotbar.raised = false; });
await page.waitForTimeout(500);
// down again
await page.evaluate(() => game.lookOut()); await page.waitForFunction(() => !game.look, null, { timeout: 120000 }).catch(() => {}); await page.waitForTimeout(600);
ok(await page.evaluate(() => !game.look && Math.abs(game.camera.position.y - game.player.pos.y - (game.player.eyeH || 1.65)) < 0.3), 'Q again: down the tree');
// under the rock: no looking out, and none of the country over you goes on the map
const cave = await page.evaluate(async () => {
  const U = game.unders[0], G = U?.g; if (!U) return null; const P = game.player, a = U.at(8), k = Math.round((a.z - G.z0) / 0.4) * G.nx + Math.round((a.x - G.x0) / 0.4);
  game.hotbar.lower(); P.spawn(a.x, a.z, 0); P.pos.y = G.F[k] + 0.02; P.vel.set(0, 0, 0); const rest = (ms) => new Promise((r) => setTimeout(r, ms)); await rest(1500);
  const n0 = game.nav.seen.reduce((s, v) => s + v, 0), under = !!game.inCave; game.lookOut(); const look = !!game.look; await rest(2500);
  return { under, look, fresh: game.nav.seen.reduce((s, v) => s + v, 0) - n0 };
});
if (cave) ok(cave.under && !cave.look && cave.fresh === 0, `in a cave there is nothing to look out at (${JSON.stringify(cave)})`);
// on the ground through the glasses, held still: something (the canopy permitting)
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
