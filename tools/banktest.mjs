// tools/banktest.mjs — out of the creek again. Footing must stop you climbing a rock face, never trap you in a
// creek bed: stands in the channel of forty streams of every size, walks straight out across it either way
// (and, if that fails, the way a player would: at an angle, then crouched and jumping), and reports which banks
// held a walker in. PORT=5199 SEED=4242 node tools/banktest.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); }); await page.waitForTimeout(1500);
const R = await page.evaluate(() => {
  const g = game, P = g.player, inp = g.input, W = WG.W(); g.env.holdYear = true; g.env.nextWeather = 1e9; g.eventT = 1e9; window.__G.uWet.value = 0;
  // stream points: small to the big river's edge (wade-able only: under 1.2 m deep), spread over the map
  const pts = []; let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 20000 && pts.length < 40; n++) {
    const sg = W.segs[Math.floor(rnd() * W.segs.length)]; if (!sg) continue;
    const t = rnd(), x = sg.ax + (sg.bx - sg.ax) * t, z = sg.az + (sg.bz - sg.az) * t, w = WG.waterAt(x, z);
    if (!w || w.level - WG.groundAt(x, z) > 1.1 || w.level - WG.groundAt(x, z) < 0.05 || (w.vel ?? 0) * (w.level - WG.groundAt(x, z)) > 0.4) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) > g.bound - 40) continue; // (the edge of the world holds you, not the bank)
    if (pts.some((p) => Math.hypot(p.x - x, p.z - z) < 120)) continue;
    const l = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az) || 1;
    pts.push({ x, z, nx: -(sg.bz - sg.az) / l, nz: (sg.bx - sg.ax) / l, wa: +(sg.wa || 0).toFixed(1) });
  }
  const walk = (p, sx, sz, keys, frames) => {
    P.spawn(p.x, p.z, Math.atan2(-sx, -sz)); P.onGround = true;
    for (let i = 0; i < frames; i++) {
      P.stats.health = 100; P.stats.stamina = 100; P.wet = 0;
      inp.down.clear(); inp.hit.clear(); for (const k of keys(i)) { inp.down.add(k); if (k === 'Space') inp.hit.add(k); }
      P.update(1 / 60, inp); inp.hit.clear();
      const w = WG.waterAt(P.pos.x, P.pos.z);
      if ((!w || w.level < P.pos.y + 0.03) && Math.hypot(P.pos.x - p.x, P.pos.z - p.z) > 1.5 && P.onGround && !P.slide) return i;
    }
    return -1;
  };
  const out = [];
  for (const p of pts) {
    const row = { at: `${p.x.toFixed(0)},${p.z.toFixed(0)}`, wa: p.wa, out: [] };
    for (const s of [1, -1]) {
      const sx = p.nx * s, sz = p.nz * s;
      let how = null;
      if (walk(p, sx, sz, () => ['KeyW'], 480) >= 0) how = 'walked';
      else if (walk(p, sx * 0.7 + sz * 0.7, sz * 0.7 - sx * 0.7, () => ['KeyW'], 480) >= 0) how = 'at an angle';
      else if (walk(p, sx, sz, (i) => ['KeyW', ...(i % 25 === 0 ? ['Space'] : [])], 480) >= 0) how = 'jumping';
      row.out.push(how);
    }
    inp.down.clear();
    out.push(row);
  }
  return out;
});
let held = 0, oneSide = 0;
for (const r of R) {
  const n = r.out.filter(Boolean).length;
  if (n === 0) held++; else if (n === 1) oneSide++;
  console.log(`${n === 0 ? 'HELD' : n === 1 ? 'one ' : 'ok  '} stream ${r.wa} m at ${r.at}: ${r.out.map((o) => o || 'no way out').join(' / ')}`);
}
console.log(`${R.length} streams: ${held} held you in both ways, ${oneSide} one way only`);
if (errs.length) console.log('PAGE ERRORS', errs.slice(0, 5).join('\n'));
await browser.close(); process.exit(held || errs.length ? 1 : 0);
