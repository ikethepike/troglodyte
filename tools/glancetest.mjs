// tools/glancetest.mjs — the glance: a field note turns your view to what taught it, holds, and gives it back;
// not through a ridge, not for a thing at your feet, not if you move the mouse, not if it is turned off.
// Photographs one (OUT). PORT=5199 SEED=4242 OUT=dir node tools/glancetest.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT;
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.env.time = 0.45; game.locked = true; game.eventT = 1e9; game.notes.clear(); });
await page.waitForTimeout(1200);
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// a tree to look at, 12 m behind you
const T = await page.evaluate(() => { const P = game.player.pos; let best = null, bd = 1e9; game.colliders.query(P.x, P.z, 120, (c) => { if (c.kind === 2 && c.climb) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd && d > 10) { bd = d; best = c; } } }); return best && { x: best.x, z: best.z }; });
ok(!!T, 'a tree near where you wake');
const r1 = await page.evaluate(async (T) => {
  const g = game, P = g.player; const dx = T.x - P.pos.x, dz = T.z - P.pos.z, d = Math.hypot(dx, dz);
  P.spawn(T.x - dx / d * 12, T.z - dz / d * 12, 0); P.yaw = Math.atan2(dx, dz); // (facing away from it)
  g.glance = null; const t0 = g.time; while (g.time < t0 + 0.3) await new Promise((r) => setTimeout(r, 30)); g.glance = null; // (till the eye has come along: what lies between is judged from there)
  P.yaw = Math.atan2(dx, dz); const y0 = P.yaw; g.notes.delete('climb'); g.learn('climb', { x: T.x, y: P.pos.y + 6, z: T.z });
  const want = Math.atan2(-(T.x - P.pos.x), -(T.z - P.pos.z));
  for (let i = 0; i < 400 && g.glance && g.glance.t < 0.7; i++) await new Promise((r) => setTimeout(r, 30)); const mid = P.yaw; // (by the game's clock)
  return { y0, mid, want, glance: !!g.glance };
}, T);
ok(r1.glance && Math.abs(ang(r1.mid - r1.want)) < 0.15, `turned to the tree (${Math.abs(ang(r1.mid - r1.want)).toFixed(2)} rad off it)`);
if (OUT) await page.screenshot({ path: `${OUT}/glance_tree.png` });
await page.waitForFunction(() => !game.glance, null, { timeout: 30000 }).catch(() => {});
ok(await page.evaluate((y0) => !game.glance && Math.abs(Math.atan2(Math.sin(game.player.yaw - y0), Math.cos(game.player.yaw - y0))) < 0.05, r1.y0), 'and gave the view back');
ok(await page.evaluate(() => [...document.querySelectorAll('#toasts > *')].some((t) => /Field notes: The big white pines/.test(t.textContent))), 'the note was written while you looked');
// the mouse takes it back
const r2 = await page.evaluate(async (T) => { const g = game, P = g.player; g.notes.delete('climb'); g.learn('climb', { x: T.x, y: P.pos.y + 6, z: T.z }); await new Promise((r) => setTimeout(r, 300)); P.look(40, 0); return !g.glance; }, T);
ok(r2, 'a move of the mouse ends it');
// behind a ridge: the far side of the highest ground within a kilometre
const r3 = await page.evaluate(() => { const g = game, P = g.player; let best = null, bh = -1e9; for (let a = 0; a < 6.28; a += 0.2) for (let r = 100; r < 900; r += 50) { const x = P.pos.x + Math.sin(a) * r, z = P.pos.z + Math.cos(a) * r, h = WG.height(x, z); if (h > bh) { bh = h; best = { a, r, x, z }; } } if (bh < P.pos.y + 30) return 'flat'; const x = P.pos.x + Math.sin(best.a) * (best.r + 300), z = P.pos.z + Math.cos(best.a) * (best.r + 300); g.notes.delete('heron'); g.learn('heron', { x, y: WG.height(x, z) + 1, z }); return !g.glance; });
ok(r3 === true || r3 === 'flat', `nothing through a ridge (${r3})`);
const r4 = await page.evaluate(() => { const g = game, P = g.player; g.glance = null; g.notes.delete('crawfish'); g.learn('crawfish', { x: P.pos.x + 0.5, z: P.pos.z }); return !g.glance; });
ok(r4, 'nothing for a thing at your feet');
const r5 = await page.evaluate((T) => { const g = game, P = g.player; g.glance = null; g.settings.glance = false; g.notes.delete('climb'); g.learn('climb', { x: T.x, y: P.pos.y + 6, z: T.z }); const off = !g.glance; g.settings.glance = true; return off; }, T);
ok(r5, 'and nothing when it is turned off');
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
