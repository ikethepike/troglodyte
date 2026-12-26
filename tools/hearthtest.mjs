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
  // (where you stand is in the room it heats, whichever way the cabin faces, and under what is left of its roof: due east
  // of the hearth is as often out in the rain behind the chimney)
  const H = await page.evaluate(async () => {
    const { resolveCircle } = await import('/src/util/spatial.js'), g = game; let h = null;
    for (const s of WG.W().sites) if (s.kind === 'homestead') g.interactables.query(s.x, s.z, 12, (o) => {
      if (o.kind !== 'hearth' || h) return;
      let R = null, bd = 1e9; for (const f of g.indoors) { const d = Math.hypot(f.x - o.pos.x, f.z - o.pos.z); if (d < bd) { bd = d; R = f; } }
      if (!R || bd > 6) return;
      const a0 = Math.atan2(R.z - o.pos.z, R.x - o.pos.x);
      for (const a of [0, 0.35, -0.35, 0.7, -0.7]) for (const d of [1.4, 1.6, 1.2]) { // (and clear of what stands or has fallen in there)
        const dx = Math.cos(a0 + a), dz = Math.sin(a0 + a), sx = o.pos.x + dx * d, sz = o.pos.z + dz * d; if (h) continue;
        const q = resolveCircle(g.colliders, sx, sz, 0.35, o.pos.y); if (Math.hypot(q.x - sx, q.z - sz) < 0.05 && g.roofedAt(sx, sz)) h = { x: o.x, y: o.y, z: o.z, px: o.pos.x, pz: o.pos.z, sx, sz, yaw: Math.atan2(dx, dz) };
      }
    });
    return h;
  });
  if (!H) { console.log(`seed ${seed}: no cabin with a hearth and a roof over it`); await page.close(); continue; }
  done = true;
  await page.evaluate((H) => { const P = game.player; P.spawn(H.sx, H.sz, H.yaw); game.chunks.update(H.px, H.pz); }, H);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const r = await page.evaluate((H) => {
    const g = game, P = g.player, inv = g.inv, env = g.env; const out = {};
    for (const k of ['sticks', 'matches']) inv.remove(k, inv.count(k)); inv.add('tinder', 2); inv.add('matches', 2);
    let o = null; g.interactables.query(H.x, H.z, 2, (q) => { if (q.kind === 'hearth') o = q; });
    out.label0 = g.labelFor(o); g.interact(o); out.sticks = inv.count('sticks'); out.wetSticks = g.work.wet;
    env.weather.rain = 1; env.target.rain = 1; out.label1 = g.labelFor(o); g.interact(o);
    out.roof = g.roofedAt(P.pos.x, P.pos.z); out.lit = !!(o.fire && o.fire.burn > 0 && o.fire.hearth); P.wet = 1; P.stats.warmth = 20;
    return out;
  }, H);
  ok(/Pry loose boards/.test(r.label0) && r.sticks === 6 && r.wetSticks < 0.1, `no wood: "${r.label0}" gives ${r.sticks} dry sticks`);
  ok(r.roof, 'you are under its roof');
  ok(r.lit, `"${r.label1}" in a downpour: the hearth is lit`);
  // (twenty of the game's seconds, stepped by hand: drawn slowly, the game does not keep up with the clock on the wall)
  const ran = await page.evaluate(() => { const g = game, t0 = g.time, raf = window.requestAnimationFrame, draw = g.post.render; window.requestAnimationFrame = () => 0; g.post.render = () => {}; try { for (let i = 0; i < 800 && g.time - t0 < 20; i++) g.frame(g.last + 50); } finally { g.last = performance.now(); g.post.render = draw; window.requestAnimationFrame = raf; } return g.time - t0; });
  ok(ran >= 20 && ran < 20.2, `${ran.toFixed(1)} s of the game's time go by`);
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
