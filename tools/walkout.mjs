// tools/walkout.mjs — the walk out, paced. A bot walks from where you wake toward the flag stop (it knows the way:
// this measures the pacing, not the finding), the whole game stepped faster than real time. It eats and drinks
// when it is low and has something, and sleeps when it is done in. Reports, per world: how long the walk took,
// every moment (game.moment: notes, sightings, animals about, hurts, slides, floods) and the longest stretch
// without one, what the director did, the lowest each meter got, and how it ended.
// PORT=5199 SEEDS="1 2 3" MAXMIN=40 node tools/walkout.mjs
import { launch } from './_launch.mjs';
const seeds = (process.env.SEEDS || '1 2 3').split(' '), MAXMIN = +(process.env.MAXMIN || 40);
const browser = await launch();
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const rows = [];
for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
  await page.evaluate(() => {
    const g = game; g.newGame(); g.ui.hide(); g.locked = true; g.settings.glance = false;
    const B = window.BOT = { t: 0, moments: [], last: 0, gaps: [], min: { hunger: 100, thirst: 100, warmth: 100, health: 100 }, stuck: 0, turn: 0, lx: 0, lz: 0, end: null, slept: 0 };
    const m0 = g.moment.bind(g); g.moment = (k) => { B.moments.push([Math.round(B.t), k]); B.gaps.push(B.t - B.last); B.last = B.t; return m0(k); };
    g.toast = () => {}; g.later = (t, fn) => g.tasks.push({ t, fn });
    const d0 = g.onDeath.bind(g); g.onDeath = (c) => { B.cause = c; return d0(c); };
    // (how it got hurt: the last few, with what the footing was doing)
    B.hurts = []; const h0 = g.player.hurt.bind(g.player); g.player.hurt = (a, c) => { const P = g.player; B.hurts.push({ a: +a.toFixed(1), c, slide: P.slide ? P.slide.how : null, drop: P.fallStartY != null ? +(P.fallStartY - P.pos.y).toFixed(1) : 0, slope: +(P.groundSlope || 0).toFixed(2), at: [Math.round(P.pos.x), Math.round(P.pos.z)], hp: +P.stats.health.toFixed(0) }); if (B.hurts.length > 6) B.hurts.shift(); return h0(a, c); };
  });
  let done = false;
  while (!done) {
    const r = await page.evaluate((MAXMIN) => {
      const g = game, P = g.player, st = P.stats, inp = g.input, B = window.BOT, T = WG.site('town');
      for (let i = 0; i < 600; i++) {
        const dt = 1 / 30; B.t += dt;
        // where it is going, and round what is in the way
        // thirsty, and no water close: off the line to the nearest creek, then on again
        if (st.thirst < 35 && !B.water && WG.nearestWaterDist(P.pos.x, P.pos.z) >= 60) { let bw = null, bd = 900; for (const sg of WG.W().segs) { const mx = (sg.ax + sg.bx) / 2, mz = (sg.az + sg.bz) / 2, e = Math.hypot(mx - P.pos.x, mz - P.pos.z); if (e < bd) { bd = e; bw = { x: mx, z: mz }; } } B.water = bw; }
        if (B.water && (st.thirst > 60 || WG.nearestWaterDist(P.pos.x, P.pos.z) < 60)) B.water = null;
        const G0 = B.water || T;
        const dx = G0.x - P.pos.x, dz = G0.z - P.pos.z, d = Math.hypot(T.x - P.pos.x, T.z - P.pos.z);
        if (d < 25) { B.end = 'reached the flag stop'; break; }
        if (P.dead || g.state === 'dead') { B.end = 'died: ' + (B.cause || P.lastCause || '?'); break; }
        if (B.t > MAXMIN * 60) { B.end = `still walking after ${MAXMIN} min, ${(d / 1000).toFixed(1)} km short`; break; }
        if ((B.chk = (B.chk || 0) - dt) <= 0) { B.chk = 2; const mv = Math.hypot(P.pos.x - B.lx, P.pos.z - B.lz); B.lx = P.pos.x; B.lz = P.pos.z; 
          // (still in the same few metres of laurel: turn farther each time, till it goes back the way it came and round)
          if (B.jam && Math.hypot(P.pos.x - B.jam.x, P.pos.z - B.jam.z) > 25) B.jam = null;
          if (mv < 1.2 && !B.camp) { B.jam ||= { x: P.pos.x, z: P.pos.z, n: 0 }; const n = B.jam.n++; B.turn = (Math.random() < 0.5 ? -1 : 1) * Math.min(Math.PI, 0.8 + Math.random() * 0.8 + n * 0.3); B.turnT = 3 + Math.random() * 3 + Math.min(8, n); } }
        if ((B.turnT = (B.turnT || 0) - dt) <= 0) B.turn = 0;
        P.yaw = Math.atan2(-dx, -dz) + B.turn;
        // the body, as a player would see to it: drink when water is near (a short way off the line), pick up what
        // lies about as it goes, eat when low, and when it is cold or done in make a fire and stay by it
        if (st.thirst < 35 && (B.drinkT = (B.drinkT || 0) - dt) <= 0) { B.drinkT = 25; if (g.inv.has('water')) g.useItem('water'); else if (WG.nearestWaterDist(P.pos.x, P.pos.z) < 60) st.thirst = Math.min(100, st.thirst + 35); }
        if ((B.pickT = (B.pickT || 0) - dt) <= 0) { B.pickT = 45; g.inv.add('sticks', 2); g.work.dryWood?.(0); if (g.inv.count('stone') < 3) g.inv.add('stone', 1); if (Math.random() < 0.4) g.inv.add('tinder', 1); }
        if (st.hunger < 25 && (B.eatT = (B.eatT || 0) - dt) <= 0) { B.eatT = 30; g.quickEat(); }
        const cold = st.warmth < 45 || st.energy < 15;
        if (cold && !B.camp && !g.nearFire(5)) { if (g.inv.count('sticks') >= 4 && g.inv.count('stone') >= 3 && g.inv.has('tinder') && g.ignition()) { g.craft('campfire'); if (g.nearFire(5)) { B.camp = true; B.fires = (B.fires || 0) + 1; } } }
        if (B.camp) { if (g.nearFire(5) && g.inv.count('sticks') >= 2 && (B.feedT = (B.feedT || 0) - dt) <= 0) { B.feedT = 60; const f = g.fires.find((q) => Math.hypot(q.x - P.pos.x, q.z - P.pos.z) < 5); if (f && f.burn < 200) { g.inv.remove('sticks', 2); f.burn += 160; } } if (st.energy < 15 && !B.slept) { B.slept = 1; g.sleep?.('dawn'); B.sleeps = (B.sleeps || 0) + 1; } if (st.warmth > 80 && st.energy > 50 && g.env.dayFactor > 0.3) { B.camp = false; B.slept = 0; } }
        // (quiet counts only while it is well: the director holds off for a body in trouble, as it should)
        const well = st.health >= 45 && st.warmth >= 35 && st.energy >= 20;
        if (!well) B.last = B.t;
        for (const k of ['hunger', 'thirst', 'warmth', 'health']) B.min[k] = Math.min(B.min[k], st[k]);
        inp.down.clear(); if (!g.sleeping && !g.look && !B.camp) inp.down.add('KeyW');
        try { g.updatePlaying(dt); } catch (e) { B.end = 'error: ' + e.message; break; }
        inp.endFrame?.();
      }
      return { end: B.end, t: B.t, d: Math.hypot(T.x - P.pos.x, T.z - P.pos.z) };
    }, MAXMIN);
    if (r.end) done = true;
  }
  const R = await page.evaluate(() => { const B = window.BOT, g = game; B.gaps.push(B.t - B.last); return { end: B.end, min: B.t / 60, moments: B.moments.length, kinds: [...new Set(B.moments.map((m) => m[1]))].join(','), longest: Math.max(...B.gaps) / 60, meanGap: B.t / Math.max(1, B.moments.length) / 60, minM: B.min, director: (g.dir?.log || []).map((q) => q.k).join(',') || 'none', walked: g.distanceWalked / 1000, sleeps: B.sleeps || 0, fires: B.fires || 0, cause: B.end && /died/.test(B.end) ? (g.player.lastCause + ' (last hurt)') : '', hurts: B.hurts, story: (g.story || []).length }; });
  rows.push({ seed, ...R });
  console.log(`seed ${seed}: ${R.end} in ${R.min.toFixed(0)} min (${R.walked.toFixed(1)} km walked, ${R.fires} fires, slept ${R.sleeps}×). ${R.moments} moments [${R.kinds}], one every ${R.meanGap.toFixed(1)} min, the longest quiet ${R.longest.toFixed(1)} min; director: ${R.director}; lows: hunger ${R.minM.hunger.toFixed(0)}, thirst ${R.minM.thirst.toFixed(0)}, warmth ${R.minM.warmth.toFixed(0)}, health ${R.minM.health.toFixed(0)}; ${R.story} lines in the telling`);
  if (/died/.test(R.end)) console.log('   last hurts:', JSON.stringify(R.hurts));
  if (errs.length) { console.log('PAGE ERRORS', errs.slice(0, 3).join(' | ')); bad++; }
  await page.close();
}
for (const R of rows) ok(R.longest < 8, `seed ${R.seed}: no quiet stretch over 8 minutes (${R.longest.toFixed(1)})`);
for (const R of rows) ok(!/died/.test(R.end), `seed ${R.seed}: a walker who sees to the body comes through (${R.end})`);
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
