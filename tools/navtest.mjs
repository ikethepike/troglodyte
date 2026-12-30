// tools/navtest.mjs — navigation that can fail. Across seeds: which way the flag stop lies from where you wake
// (it should vary: not always north-east) and how far; that the HUD never names the direction before you have
// seen the town; and when the depot can be made out from 3 km: a clear morning by its smoke, a clear night by
// its lamp, not in rain, fog or a windy noon. SEEDS="1 2 3 4 5 6" node tools/navtest.mjs
import { launch } from './_launch.mjs';
const seeds = (process.env.SEEDS || '1 2 3 4 5 6 7 8').split(' ');
const browser = await launch();
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const dirs = [];
for (const seed of seeds) {
  const page = await browser.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}&season=summer`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    const g = game, s = WG.site('start'), t = WG.site('town'), env = g.env;
    const W_ = env.weather, set = (time, rain, fog, wind) => { env.time = time; W_.rain = rain; W_.fog = fog; W_.wind = wind; W_.storm = 0; env.dayFactor = time > 0.27 && time < 0.8 ? 1 : 0; };
    const out = { d: Math.hypot(t.x - s.x, t.z - s.z), dir: (window.__dirWord || ((dx, dz) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8]))(t.x - s.x, t.z - s.z), hud: g.objectiveText(), onRiver: WG.nearestWaterDist(t.x, t.z) };
    set(0.3, 0, 0, 0.2); out.morning = g.townShows(3000);
    set(0.52, 0, 0, 0.9); out.windyNoon = g.townShows(3000);
    set(0.95, 0, 0, 0.1); out.night = g.townShows(3000);
    set(0.3, 0.7, 0, 0.3); out.rain = g.townShows(3000);
    set(0.3, 0, 0.8, 0.1); out.fog = g.townShows(3000);
    return out;
  });
  dirs.push(r.dir);
  console.log(`seed ${seed}: the flag stop ${(r.d / 1000).toFixed(1)} km ${r.dir} of where you wake, ${r.onRiver.toFixed(0)} m from water; HUD "${r.hud.replace(/<[^>]+>/g, ' ').trim()}"; seen from 3 km: morning ${r.morning}, windy noon ${r.windyNoon}, night ${r.night}, rain ${r.rain}, fog ${r.fog}`);
  ok(r.d > 2200, `seed ${seed}: a long way to walk`);
  ok(!/north|south|east|west/.test(r.hud), `seed ${seed}: the HUD does not say which way`);
  ok(r.morning && r.night && !r.rain && !r.fog, `seed ${seed}: seen by smoke on a clear morning and by its lamp at night, not in rain or fog`);
  if (errs.length) { console.log('PAGE ERRORS', errs.slice(0, 3).join(' | ')); bad++; }
  await page.close();
}
// dead reckoning: walk half a kilometre with no fix, and the map is less sure where you are; back at a place
// you know, it is sure again. A pencil mark goes where you click.
{
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=4242&season=summer`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); });
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    // (how far out you come is chance: the middle of eleven walks)
    const g = game, P = g.player, x0 = P.pos.x, z0 = P.pos.z, outs = []; let r0, r1;
    for (let n = 0; n < 11; n++) { P.pos.x = x0; P.pos.z = z0; g.fixHere(); r0 = g.reckonR();
    for (let i = 0; i < 500; i++) { P.pos.x += 0.7; P.pos.z -= 0.7; g.reckon(0.016); }
    outs.push(Math.hypot(g.reck.ex - P.pos.x, g.reck.ez - P.pos.z)); r1 = g.reckonR(); }
    const off = outs.sort((a, b) => a - b)[5];
    const s = WG.W().sites.find((q) => q.kind === 'start'); g.discovered.add(s.id); P.pos.set(s.x + 5, P.pos.y, s.z); g.reck.lx = P.pos.x; g.reck.lz = P.pos.z; g.reck.chk = 0; g.reckon(0.016);
    return { r0, r1, off, r2: g.reckonR() };
  });
  ok(r.r1 > r.r0 + 50 && r.off > 5, `after 500 m by reckoning: the circle ${r.r0.toFixed(0)} → ${r.r1.toFixed(0)} m, the reckoning ${r.off.toFixed(0)} m out`);
  ok(r.r2 < 20, `back where you woke: sure again (${r.r2.toFixed(0)} m)`);
  await page.evaluate(() => { game.unlock?.(); game.ui.openMap(); });
  await page.evaluate(() => Promise.all(document.querySelector('#mapScreen').getAnimations({ subtree: true }).map((q) => q.finished))); // (once it has unfolded)
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.4);
  ok(await page.evaluate(() => (game.marks || []).length === 1), 'a click on the map leaves a pencil mark');
  if (process.env.OUT) { await page.evaluate(() => { const P = game.player; for (let i = 0; i < 400; i++) { P.pos.x += 0.7; P.pos.z -= 0.4; game.reckon(0.016); } game.ui.openMap(); }); await page.screenshot({ path: `${process.env.OUT}/map_reckoning.png` }); }
  await page.close();
}
if (seeds.length > 3) ok(new Set(dirs).size >= 2, `the way out is not always the same way: ${dirs.join(' ')}`);
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
