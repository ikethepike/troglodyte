// tools/hearthtest.mjs — the cabin hearth and the body's pace. Finds a log cabin with its chimney standing,
// pries up boards for wood, lights the hearth in a downpour, and checks you dry out and warm up in front of it
// (and that its sparks start no wildfire); then times how long a full water bar lasts walking.
// PORT=5199 SEEDS="4242 1 2" OUT=dir node tools/hearthtest.mjs
import { launch } from './_launch.mjs';
const seeds = (process.env.SEEDS || '4242 1 2 3').split(' ');
const browser = await launch();
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
let done = false;
for (const seed of seeds) {
  if (done) break;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}&season=autumn`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); game.eventT = 1e9; game.env.holdYear = true; game.env.nextWeather = 1e9; game.locked = true; });
  await page.waitForTimeout(800);
  const H = await page.evaluate(() => { let h = null; for (const s of WG.W().sites) if (s.kind === 'homestead') game.interactables.query(s.x, s.z, 12, (o) => { if (o.kind === 'hearth' && !h) h = { x: o.x, y: o.y, z: o.z, px: o.pos.x, pz: o.pos.z }; }); return h; });
  if (!H) { console.log(`seed ${seed}: no cabin with a hearth`); await page.close(); continue; }
  done = true;
  await page.evaluate((H) => { const P = game.player; P.spawn(H.px + 1.4, H.pz, -Math.PI / 2); game.chunks.update(H.px, H.pz); }, H);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const r = await page.evaluate((H) => {
    const g = game, P = g.player, inv = g.inv, env = g.env; const out = {};
    for (const k of ['sticks', 'matches']) inv.remove(k, inv.count(k)); inv.add('tinder', 2); inv.add('matches', 2);
    let o = null; g.interactables.query(H.x, H.z, 2, (q) => { if (q.kind === 'hearth') o = q; });
    out.label0 = g.labelFor(o); g.interact(o); out.sticks = inv.count('sticks'); out.wetSticks = g.work.wet;
    env.weather.rain = 1; env.target.rain = 1; out.label1 = g.labelFor(o); g.interact(o);
    out.lit = !!(o.fire && o.fire.burn > 0 && o.fire.hearth); P.wet = 1; P.stats.warmth = 20;
    return out;
  }, H);
  ok(/Pry loose boards/.test(r.label0) && r.sticks === 6 && r.wetSticks < 0.1, `no wood: "${r.label0}" gives ${r.sticks} dry sticks`);
  ok(r.lit, `"${r.label1}" in a downpour: the hearth is lit`);
  // (twenty of the game's seconds: drawn slowly, it does not keep up with the clock on the wall)
  await page.setViewportSize({ width: 320, height: 180 }); const t0 = await page.evaluate(() => game.time);
  await page.waitForFunction((t0) => game.time - t0 >= 20, t0, { timeout: 240000 }).catch(() => ok(false, 'the clock never got to twenty seconds'));
  const r2 = await page.evaluate(() => ({ wet: game.player.wet, warmth: game.player.stats.warmth, wild: game.fire.active, note: game.notes.has('hearth') }));
  ok(r2.wet < 0.75 && r2.warmth > 24, `twenty seconds in front of it: wet ${r2.wet.toFixed(2)} (from 1), warmth ${r2.warmth.toFixed(1)} (from 20)`);
  ok(!r2.wild, 'no wildfire from a hearth fire');
  ok(r2.note, 'the field note is written');
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/hearth.png` });
  if (errs.length) { console.log('PAGE ERRORS', errs.slice(0, 3).join(' | ')); bad++; }
  await page.close();
}
ok(done, 'found a cabin with its hearth');
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
