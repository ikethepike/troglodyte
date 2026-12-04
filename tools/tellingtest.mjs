// tools/tellingtest.mjs — the telling: a walk's moments logged as they happen, kept through a save, drawn on the
// map with the trail by day, night and rain, and told back when it ends. OUT=dir node tools/tellingtest.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT;
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.notes.clear(); });
await page.waitForTimeout(800);
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const r = await page.evaluate(() => {
  const g = game, P = g.player, env = g.env;
  const sx = P.pos.x > 0 ? -1 : 1, sz = P.pos.z > 0 ? -1 : 1; // (toward the middle of the map, whichever corner you woke in)
  const walk = (dx, dz, n, night, rain) => { dx = Math.abs(dx) * sx * (dx < 0 ? 0.5 : 1); dz = Math.abs(dz) * sz * (dz < 0 ? 1 : 0.5); env.time = night ? 0.95 : 0.4; env.dayFactor = night ? 0 : 1; env.weather.rain = rain ? 0.8 : 0; for (let i = 0; i < n; i++) { P.pos.x += dx; P.pos.z += dz; g.trail.push([Math.round(P.pos.x), Math.round(P.pos.z), (night ? 1 : 0) + (rain ? 2 : 0)]); } };
  walk(16, -6, 12, false, false); g.learn('ford', { x: P.pos.x + 40, z: P.pos.z });
  walk(10, -14, 10, false, true); P.hurt(14, 'fall'); P.stats.health = 100;
  walk(14, 4, 12, true, false); g.tell('you made a fire.', 'fire');
  walk(6, -16, 10, true, true); g.tell('a hillside came down across the hollow, with a roar.', 'slide');
  return { n: g.story.length, first: g.story[0]?.text, kinds: g.story.map((e) => e.kind).join(',') };
});
ok(r.n >= 5 && /woke by a dead fire/.test(r.first), `the walk is logged: ${r.n} things (${r.kinds})`);
await page.evaluate(() => { game.save(true); });
const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('backcountry-save-v2')).story?.length || 0);
ok(kept === r.n, `and kept in the save (${kept})`);
await page.evaluate(() => { game.unlock?.(); game.ui.openMap(); });
if (OUT) await page.screenshot({ path: `${OUT}/telling_map.png` });
await page.evaluate(() => { game.closeMenus(); game.player.hurt(500, 'cold'); });
await page.waitForFunction(() => document.querySelector('.telling'), null, { timeout: 5000 }).catch(() => {});
const told = await page.evaluate(() => document.querySelector('.telling')?.innerText || '');
console.log(told);
ok(/Day 1/.test(told) && /woke/.test(told) && /hillside/.test(told), 'the death screen tells it back');
if (OUT) await page.screenshot({ path: `${OUT}/telling_death.png` });
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
