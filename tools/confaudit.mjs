// Confluences, checked one by one: every stream that ends on another stream (or a lake), walked along
// its centre line from 40 m upstream of the mouth into the water it joins, 1 m at a time:
//   angle     how it meets the receiving stream (0° = alongside, downstream; 90° = square on; >110° = against
//             the current)
//   step      its level at the mouth less the receiver's (below the receiver is a sheet tucked under one
//             at a different level; well above it, with no fall, a step in the water)
//   dry       samples where waterAt() finds no water on the centre line
//   undrawn   samples where the game has water ≥ 5 cm deep but none is drawn within 25 cm of it
//   bar       samples where the drawn ground stands above the water (a bar across the channel)
//   jump      the drawn surface stepping more than 0.35 m between neighbouring samples (no fall there)
//   alongside metres of the last 200 m that run within a channel's width or so of the receiver before
//             they join (two channels side by side)
// Also: streams that end in nothing (no stream, lake or world edge) and streams that cross mid-course.
//   SEED=9009 node tools/confaudit.mjs        (LIST=1 prints every mouth)
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const R = await page.evaluate(() => {
  game.newGame();
  const W = WG.W(), HALF = W.half || 2048, look = game.debug.waterTop(W.flood), out = [], ends = [], crossings = [];
  const pt = (r, i) => r[Math.max(0, Math.min(r.length - 1, i))];
  // a spatial hash of every segment
  const HS = 30, hash = new Map(), key = (x, z) => Math.floor(x / HS) * 100003 + Math.floor(z / HS);
  W.rivers.forEach((r, ri) => r.forEach((p, i) => { const k = key(p.x, p.z); let a = hash.get(k); if (!a) hash.set(k, (a = [])); a.push(ri, i); }));
  const nearest = (x, z, skip, rad = 1) => {
    let best = null, bd = 1e9;
    for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
      const a = hash.get((Math.floor(x / HS) + dx) * 100003 + Math.floor(z / HS) + dz); if (!a) continue;
      for (let j = 0; j < a.length; j += 2) { if (a[j] === skip) continue; const q = W.rivers[a[j]][a[j + 1]]; const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = { ri: a[j], i: a[j + 1], q, d }; } }
    }
    return best;
  };
  W.rivers.forEach((r, ri) => {
    const n = r.length, e = r[n - 1];
    if (Math.abs(e.x) > HALF - 30 || Math.abs(e.z) > HALF - 30) return;
    const nb = nearest(e.x, e.z, ri, 2);
    const lake = W.lakeId[WG.cellIndex(e.x, e.z)] >= 0 || (WG.waterAt(e.x, e.z)?.lake);
    const sink = (W.sinks || []).some((k) => Math.hypot(k.x - e.x, k.z - e.z) < 30) || W.lakes.some((L) => L.cells.some((c) => Math.hypot(-HALF + ((c % WG.GRID) + 0.5) * WG.CELL - e.x, -HALF + (((c / WG.GRID) | 0) + 0.5) * WG.CELL - e.z) < 24));
    if (lake || sink) return; // (into a lake or a sink: not a confluence)
    if (!nb || nb.d > nb.q.w + 10) { if (!lake && !sink) ends.push({ ri, x: e.x | 0, z: e.z | 0, w: +e.w.toFixed(1) }); return; }
    const rv = W.rivers[nb.ri], q = nb.q, q0 = pt(rv, nb.i - 3), q1 = pt(rv, nb.i + 3), ql = Math.hypot(q1.x - q0.x, q1.z - q0.z) || 1;
    // heading over the last ~15 m
    let j = n - 1, s = 0; while (j > 0 && s < 15) { s += Math.hypot(r[j].x - r[j - 1].x, r[j].z - r[j - 1].z); j--; }
    const hx = e.x - r[j].x, hz = e.z - r[j].z, hl = Math.hypot(hx, hz) || 1;
    const ang = Math.acos(Math.max(-1, Math.min(1, (hx * (q1.x - q0.x) + hz * (q1.z - q0.z)) / hl / ql))) * 180 / Math.PI;
    // walk the centre line: 40 m back, then on to the receiver's centre line
    const path = []; s = 0; for (let i = n - 1; i > 0 && s < 40; i--) { path.unshift(r[i]); s += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); }
    path.push({ x: q.x, z: q.z, lvl: q.lvl, fall: false });
    let reached = false, gapRun = 0, gap = 0, gapAt = '', dry = 0, undrawn = 0, bar = 0, jump = 0, prevY = null, prevL = null, m = 0, worstJ = 0, at = '';
    const fallNear = (x, z) => r.some((p, k) => (p.fall || r[k + 1]?.fall) && Math.hypot(p.x - x, p.z - z) < 8) || rv.some((p, k) => (p.fall || rv[k + 1]?.fall) && Math.hypot(p.x - x, p.z - z) < 8) || r.some((p) => p.dam && Math.hypot(p.x - x, p.z - z) < 10);
    for (let k = 0; k < path.length - 1 && !reached; k++) {
      const a = path[k], b = path[k + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let t = 0; t < L; t += 1) {
        const x = a.x + (b.x - a.x) * t / L, z = a.z + (b.z - a.z) * t / L; m++;
        const w = WG.waterAt(x, z), g = WG.groundAt(x, z), y = look(x, z), yt = look(x, z, true);
        // connected: water drawn above the drawn ground, all the way from the creek into the river
        if (yt > g + 0.02) gapRun = 0; else { gapRun++; if (gapRun > gap) { gap = gapRun; gapAt = `${x | 0},${z | 0}`; } }
        // (in the receiver's channel with water drawn: joined)
        if (w && yt > g + 0.05) { let dc = 1e9; for (let j = Math.max(0, nb.i - 8); j < Math.min(rv.length - 1, nb.i + 8); j++) { const A = rv[j], Bq = rv[j + 1], vx = Bq.x - A.x, vz = Bq.z - A.z, L2 = vx * vx + vz * vz || 1, tt = Math.max(0, Math.min(1, ((x - A.x) * vx + (z - A.z) * vz) / L2)); dc = Math.min(dc, Math.hypot(x - A.x - vx * tt, z - A.z - vz * tt)); } if (dc < Math.max(q.w * 0.8, 1.25)) { reached = true; break; } }
        if (!w) { dry++; if (!at) at = `dry@${x | 0},${z | 0}`; prevY = null; continue; }
        if (w.level - g > 0.05 && y < w.level - 0.25) { undrawn++; if (!at) at = `undrawn@${x | 0},${z | 0}`; }
        if (g > w.level + 0.05) bar++;
        const dj = prevY !== null && yt > -1e3 ? Math.abs((yt - prevY) - (w.level - prevL)) : 0; // (beyond what the water itself falls there)
        if (dj > 0.35 && !fallNear(x, z)) { jump++; if (dj > worstJ) { worstJ = dj; if (!at) at = `jump@${x | 0},${z | 0}`; } }
        prevY = yt > -1e3 ? yt : null; prevL = w.level;
      }
    }
    // running alongside the receiver before the mouth
    let along = 0; s = 0;
    for (let i = n - 2; i > 0 && s < 200; i--) {
      const L = Math.hypot(r[i].x - r[i + 1].x, r[i].z - r[i + 1].z); s += L;
      if (s < 15 + q.w) continue; // (the mouth itself)
      const nn = nearest(r[i].x, r[i].z, ri); if (nn && nn.ri === nb.ri && nn.d < nn.q.w + r[i].w + 10) along += L;
    }
    if (!reached) { gap = Math.max(gap, 99); gapAt ||= 'never reaches it'; }
    out.push({ ri, into: nb.ri, gap, gapAt, x: e.x | 0, z: e.z | 0, wT: +pt(r, n - 4).w.toFixed(1), wR: +q.w.toFixed(1), ang: Math.round(ang), step: +(e.lvl - q.lvl).toFixed(2), dry, undrawn, bar, jump, along: Math.round(along), m, at });
  });
  // streams crossing mid-course (neither ends there)
  W.rivers.forEach((r, ri) => { for (let i = 2; i < r.length - 6; i += 2) { const nb = nearest(r[i].x, r[i].z, ri); if (!nb) continue; const o = W.rivers[nb.ri]; if (nb.i >= o.length - 6 || nb.i < 2) continue; if (nb.d < Math.min(r[i].w, nb.q.w) * 0.5 && ri < nb.ri) { crossings.push({ a: ri, b: nb.ri, x: r[i].x | 0, z: r[i].z | 0 }); i += 40; } } });
  return { out, ends, crossings };
});
const bad = (c) => c.gap > 2 || c.ang > 110 || c.step < -0.08 || c.dry > 2 || c.undrawn > 2 || c.bar > 2 || c.jump > 0 || c.along > 30;
const sum = (k) => R.out.reduce((a, c) => a + c[k], 0);
console.log(`seed ${SEED}: ${R.out.length} mouths; flagged ${R.out.filter(bad).length}`);
console.log(`  angle: >110° ${R.out.filter((c) => c.ang > 110).length}, 70–110° ${R.out.filter((c) => c.ang >= 70 && c.ang <= 110).length}, <70° ${R.out.filter((c) => c.ang < 70).length}`);
console.log(`  below the receiver ${R.out.filter((c) => c.step < -0.08).length}; centre-line samples ${sum('m')}: dry ${sum('dry')}, undrawn ${sum('undrawn')}, bar ${sum('bar')}, jumps ${sum('jump')}; running alongside >30 m: ${R.out.filter((c) => c.along > 30).length}`);
console.log(`  disconnected (no water shown over >2 m of the way in): ${R.out.filter((c) => c.gap > 2).length}, gaps ${JSON.stringify(R.out.filter((c) => c.gap > 2).map((c) => [c.ri, c.gap, c.gapAt]))}`);
console.log(`  ending in nothing: ${R.ends.length} ${JSON.stringify(R.ends.slice(0, 6))}`);
console.log(`  crossing mid-course: ${R.crossings.length} ${JSON.stringify(R.crossings.slice(0, 6))}`);
for (const c of (E.LIST ? R.out : R.out.filter(bad))) console.log('  ', JSON.stringify(c));
console.log(logs.join('\n') || 'no errors');
await browser.close();
