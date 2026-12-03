// Waterfalls, as drawn, against the water and the ground around them (waterfalls.js), at normal flow,
// in flood and in drought:
//   lip    the creek's surface just above the lip minus the veil's top (+: the creek stands above the
//          veil, a step; -: the veil starts above the water)
//   pool   the plunge pool's surface minus the foam (+: foam drowned; -: foam floating)
//   foot   the veil's foot minus the pool surface (+: the veil ends in the air)
//   width  the creek's wet width at the lip minus the veil's width (+: water beside the veil)
//   ground the ledge as the ground carves it: its height at the creek and out across the hollow, the
//          plunge pool's depth, and veil vertices inside the drawn ground
// OUT=dir also photographs each fall from downstream, from the side and from above the lip, at normal
// flow and in flood (and frozen with WINTER=1).
//   SEED=9009 OUT=dir node tools/fallaudit.mjs
import { chromium } from 'playwright';
const E = process.env, SEEDS = (E.SEEDS || E.SEED || '9009').split(' ');
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const SEED of SEEDS) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.WINTER ? 'winter' : 'summer'}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget?.('clear'); });
  const rows = await page.evaluate(() => {
    const W = WG.W(), out = [];
    const states = { normal: [{ fast: 0, slow: 0 }, 0], flood: [{ fast: 1.2, slow: 1.1 }, 0], drought: [{ fast: 0, slow: 0 }, 1] };
    const saveF = { ...W.flood }, saveD = W.drought || 0;
    for (const [i, R] of game.falls.list.entries()) {
      const f = R.f; if (f.dam) continue;
      const px = -R.dz, pz = R.dx, lipX = f.x - R.dx * 1.5, lipZ = f.z - R.dz * 1.5;
      const veilTop = f.top + 0.05, veilFoot = f.bottom - 0.15, foamY = f.bottom + 0.06;
      const row = { fall: i, drop: +(f.top - f.bottom).toFixed(1), w: +f.w.toFixed(1), at: `${f.x | 0},${f.z | 0}` };
      for (const [k, [F, dr]] of Object.entries(states)) {
        Object.assign(W.flood, F); W.drought = dr;
        const up = WG.waterAt(lipX, lipZ), pool = WG.waterAt(R.x, R.z);
        // where the shader puts the veil and the foam at this stage (waterfalls.js VEIL_V / FOAM_V)
        const A = R.veil.geometry.attributes, kt = A.aKt.array, kb = A.aKb.array, rt = WG.riseK(kt[0], kt[1], kt[2], F), rb = WG.riseK(kb[0], kb[1], kb[2], F);
        let wet = 0; for (let a = -20; a <= 20; a += 0.25) { const x = lipX + px * a, z = lipZ + pz * a, w = WG.waterAt(x, z); if (w && w.level > WG.groundAt(x, z) + 0.02) wet += 0.25; }
        row[k] = `lip ${up ? (up.level - veilTop - rt).toFixed(2) : 'dry'} pool ${pool ? (pool.level - foamY - rb).toFixed(2) : 'dry'} foot ${pool ? (veilFoot + rb - pool.level).toFixed(2) : '-'} width ${(wet - R.hw * 2 - Math.max(rt, 0) * 6).toFixed(1)}`;
      }
      Object.assign(W.flood, saveF); W.drought = saveD;
      // the ledge is the ground: how high it stands at the creek and out to the sides (ground just above
      // the lip line minus ground below it), how deep the pool is, and whether the veil is inside the
      // drawn ground anywhere
      const P = (W.plunges || []).find((q) => Math.hypot(q.lx - f.x, q.lz - f.z) < 0.5);
      const faces = [0, 0.5, 1, 1.5].map((u) => { const a = u * (P ? P.Ra : 8); let m = 1e9; for (const sd of [-1, 1]) { const ux = f.x + px * a * sd, uz = f.z + pz * a * sd; m = Math.min(m, WG.groundAt(ux - R.dx, uz - R.dz) - WG.groundAt(ux + R.dx * 2.5, uz + R.dz * 2.5)); } return m.toFixed(1); });
      let pmin = 1e9; if (P) for (let a = 0; a < 6.283; a += 0.5) for (let rr = 0; rr < P.R; rr += 0.5) pmin = Math.min(pmin, WG.groundAt(P.x + Math.cos(a) * rr, P.z + Math.sin(a) * rr));
      const vp = R.veil.geometry.attributes.position.array; let vb = 0, vw = 0, vn = vp.length / 3;
      for (let v = 0; v < vn; v++) { const dg = WG.groundAt(vp[v * 3], vp[v * 3 + 2]) - vp[v * 3 + 1]; if (dg > 0.1) { vb++; vw = Math.max(vw, dg); } }
      row.ground = `ledge height at creek/0.5/1/1.5×Ra ${faces.join('/')} m, pool depth ${P ? (P.lvl - pmin).toFixed(1) : '-'} m, veil buried ${vb}/${vn} (worst ${vw.toFixed(1)} m)`;
      out.push(row);
    }
    return out;
  });
  console.log(`== seed ${SEED}`);
  for (const r of rows) console.log(JSON.stringify(r));
  if (E.OUT) {
    for (const r of rows.slice(0, +(E.N || 3))) for (const st of E.WINTER ? ['winter'] : ['normal', 'flood']) for (const view of ['down', 'side', 'lip']) {
      await page.evaluate(([i, st, view]) => {
        const R = game.falls.list[i], f = R.f, W = WG.W();
        Object.assign(W.flood, st === 'flood' ? { fast: 1.2, slow: 1.1, surge: 0 } : { fast: 0, slow: 0, surge: 0 }); game.env.rainAccum = 0;
        if (st === 'winter') { game.falls.veilU.uFrozen.value = 1; W.ice = 12; }
        const px = -R.dz, pz = R.dx, drop = f.top - f.bottom;
        let cx, cz, cy, tx, ty, tz;
        if (view === 'down') { cx = f.x + R.dx * (12 + drop); cz = f.z + R.dz * (12 + drop); cy = Math.max(WG.groundAt(cx, cz), f.bottom) + 1.7; tx = f.x; tz = f.z; ty = (f.top + f.bottom) / 2; }
        else if (view === 'side') { cx = f.x + R.dx * 6 + px * (10 + drop * 0.6); cz = f.z + R.dz * 6 + pz * (10 + drop * 0.6); cy = WG.groundAt(cx, cz) + 1.7; tx = f.x + R.dx * 2; tz = f.z + R.dz * 2; ty = f.bottom + drop * 0.4; }
        else { cx = f.x - R.dx * 7; cz = f.z - R.dz * 7; cy = Math.max(WG.groundAt(cx, cz), f.top) + 2.2; tx = f.x + R.dx * 4; tz = f.z + R.dz * 4; ty = f.bottom; }
        game.player.spawn(cx, cz, 0); __G.uHideR.value = Math.hypot(tx - cx, tz - cz) * 0.75;
        const d = Math.hypot(tx - cx, tz - cz);
        game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - tx, cz - tz), pitch: Math.atan2(ty - cy, d) };
      }, [r.fall, st, view]);
      await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${E.OUT}/fa_${SEED}_${r.fall}_${st}_${view}.png` });
    }
  }
  console.log(logs.join('\n') || 'no errors');
  await page.close();
}
await browser.close();
