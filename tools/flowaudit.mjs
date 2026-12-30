// Does the water run continuously? Along every stream, the drawn water sheet is checked the way the
// shader draws it at normal flow:
//   gaps     the ground along the centre line standing above the water (the stream vanishes into dry
//            ground and comes out again)
//   pinches  a section whose sheet is cut back to (nearly) nothing on both sides (the ribbon narrows to
//            a point) that isn't the stream's head or a fall's lip
// Reports counts and the worst spots by stream size; OUT=dir photographs a few from above.
//   SEEDS="9009 1001" node tools/flowaudit.mjs   (SEASON=summer, N=4 photos)
import { launch } from './_launch.mjs';
const E = process.env, SEEDS = (E.SEEDS || '9009').split(/\s+/), OUT = E.OUT, N = +(E.N || 4);
const browser = await launch();
for (const SEED of SEEDS) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
  const R = await page.evaluate(() => {
    const SIDE = 11, RR = SIDE * 2 + 1;
    const gaps = [], pinches = [];
    const heads = new Set(), lips = new Set();
    WG.W().rivers.forEach((r, ri) => { heads.add(ri + ':0'); r.forEach((p, i) => { if (p.fall) { lips.add(ri + ':' + i); lips.add(ri + ':' + (i + 1)); } }); });
    const width = (pos, bank, base) => { // visible half-widths each side: out from the centre while the stage clears the crest
      const lvl = pos[(base + SIDE) * 3 + 1]; let w = [0, 0];
      for (const [si, sd] of [[0, -1], [1, 1]]) for (let k = 1; k <= SIDE; k++) { const v = base + SIDE + sd * k; if (bank[v * 2] > lvl + 0.001) break; const dx = pos[v * 3] - pos[(base + SIDE) * 3], dz = pos[v * 3 + 2] - pos[(base + SIDE) * 3 + 2]; w[si] = Math.hypot(dx, dz); }
      return w;
    };
    for (const m of game.water) {
      const g = m.geometry, pos = g.attributes.position.array, bank = g.attributes.aBank.array, src = g.userData.src, I = g.index.array, SEG = (RR - 1) * 6;
      for (let t = 0; t + SEG <= I.length; t += SEG) { // (a stretch between two sections: its first triangle has a corner of each, waterlay.js)
        const base = I[t], next = I[t + 2];
        const ri = src[base * 2], ia = src[base * 2 + 1], ib = src[next * 2 + 1];
        if (ri < 0) break; // (lakes and quarries follow the river ribbons in a tile)
        if (!(ri >= 0) || g.attributes.aAcross.array[(base + SIDE) * 2 + 1] > 900) break;
        const ca = (base + SIDE) * 3, cb = (next + SIDE) * 3, lift = 0;
        const ax = pos[ca], az = pos[ca + 2], ay = pos[ca + 1], bx = pos[cb], bz = pos[cb + 2], by = pos[cb + 1];
        const L = Math.hypot(bx - ax, bz - az), cw = g.attributes.aAcross.array[(base + SIDE) * 2 + 1];
        // centre line: dry ground standing over the water
        for (let s = 0; s <= L; s += 0.5) {
          const t = L ? s / L : 0, x = ax + (bx - ax) * t, z = az + (bz - az) * t, wy = ay + (by - ay) * t, gy = game.groundY(x, z);
          if (gy > wy + 0.05) {
            // (not a shoal's ledge ribs, which are meant to break the surface; not where other water stands - a bigger stream or a lake - over the spot)
            const rq = WG.riverRaw(x, z); if (rq && rq.shoal > 0.05) continue;
            const wa = game.waterAt(x, z); if (wa && wa.level > gy + 0.02) continue;
            gaps.push({ ri, i: ia, x, z, over: gy - wy, w: cw });
          }
        }
        // pinched sections (not a head or a lip)
        const wa = width(pos, bank, base);
        const wat = game.waterAt(ax, az), other = wat && wat.level > ay + 0.15; // (inside a bigger stream's water: that draws it)
        if (wa[0] + wa[1] < 0.5 && cw > 0.6 && !other && !heads.has(ri + ':' + ia) && !lips.has(ri + ':' + ia)) pinches.push({ ri, i: ia, x: ax, z: az, w: cw, y: ay });
      }
    }
    // merge the gap samples into runs along each stream
    const runs = new Map();
    for (const gp of gaps) { const k = gp.ri + ':' + gp.i; const r = runs.get(k) || { ri: gp.ri, i: gp.i, x: gp.x, z: gp.z, n: 0, over: 0, w: gp.w }; r.n++; r.over = Math.max(r.over, gp.over); runs.set(k, r); }
    const pk = new Map(); for (const p of pinches) pk.set(p.ri + ':' + p.i, p);
    const all = [...runs.values()];
    const by = (arr, f) => ({ creek: arr.filter((a) => a.w < 2).length, stream: arr.filter((a) => a.w >= 2 && a.w < 6).length, river: arr.filter((a) => a.w >= 6).length });
    return { gapSections: all.length, gapMetres: (gaps.length * 0.5).toFixed(0), gapBy: by(all), worstGaps: all.sort((a, b) => b.n * b.w - a.n * a.w).slice(0, 8).map((r) => ({ ri: r.ri, i: r.i, x: +r.x.toFixed(0), z: +r.z.toFixed(0), m: r.n * 0.5, over: +r.over.toFixed(2), w: +r.w.toFixed(1) })),
      pinches: pinches.length, pinchBy: by(pinches), worstPinches: pinches.sort((a, b) => b.w - a.w).slice(0, 8).map((p) => ({ ri: p.ri, i: p.i, x: +p.x.toFixed(0), z: +p.z.toFixed(0), w: +p.w.toFixed(1) })) };
  });
  console.log(`== seed ${SEED}`);
  console.log(`  centre-line gaps: ${R.gapSections} sections, ${R.gapMetres} m  (by size ${JSON.stringify(R.gapBy)})`);
  for (const g of R.worstGaps) console.log(`    gap   ${JSON.stringify(g)}`);
  console.log(`  pinched sections: ${R.pinches}  (by size ${JSON.stringify(R.pinchBy)})`);
  for (const p of R.worstPinches) console.log(`    pinch ${JSON.stringify(p)}`);
  if (OUT) {
    const spots = [...R.worstGaps.slice(0, N >> 1).map((g) => ['gap', g]), ...R.worstPinches.slice(0, N - (N >> 1)).map((p) => ['pinch', p])];
    let k = 0;
    for (const [kind, s] of spots) {
      await page.evaluate((s) => { if (game.state !== 'playing') { game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); } game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.player.spawn(s.x, s.z, 0); const gy = game.groundY(s.x, s.z); game.debugCam = { x: s.x + 9, y: gy + 16, z: s.z + 9, yaw: Math.atan2(9, 9), pitch: -0.95 }; }, s);
      await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
      await page.waitForTimeout(1800);
      await page.screenshot({ path: `${OUT}/flow_${SEED}_${kind}_${k++}.png` });
    }
  }
  if (logs.length) console.log(logs.slice(0, 5).join('\n'));
  await page.close();
}
await browser.close();
