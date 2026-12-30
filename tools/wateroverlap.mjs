// Water surfaces drawn on top of each other (they fight in the depth buffer and flicker): every water
// triangle rasterised onto a 1 m grid at the height the shader draws it (normal flow, or FLOOD=1), and
// every cell where two surfaces from different sources (another stream, a lake, or the same ribbon
// folded over itself on a tight bend) stand above the ground within 30 cm of each other. By cause, with
// the worst spots; OUT=dir photographs a few at eye height.
//   SEEDS="9009 1001" node tools/wateroverlap.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEEDS = (E.SEEDS || '9009').split(' ');
const browser = await launch();
for (const SEED of SEEDS) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=summer`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const r = await page.evaluate((flood) => {
    const W = WG.W(), F = flood ? { fast: 1, slow: 1 } : { fast: 0, slow: 0 };
    const cells = new Map(); // cell -> [[srcA, srcB, y], ...]
    for (const m of game.water) {
      const A = m.geometry.attributes, P = A.position.array, B = A.aBank.array, K = Array.from({ length: A.aRise.count * 3 }, (_, i) => [A.aRise.getX, A.aRise.getY, A.aRise.getZ][i % 3].call(A.aRise, (i / 3) | 0)), S = m.geometry.userData.src, I = m.geometry.index.array;
      const sy = (v) => { const y = P[v * 3 + 1] + WG.riseK(K[v * 3], K[v * 3 + 1], K[v * 3 + 2], F); return y < B[v * 2] ? Math.min(y, B[v * 2 + 1] - 1.2) : y; };
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t], b = I[t + 1], c = I[t + 2], ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
        const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(d) < 1e-6) continue;
        const ya = sy(a), yb = sy(b), yc = sy(c), sa = S[a * 2], si = Math.min(S[a * 2 + 1], S[b * 2 + 1], S[c * 2 + 1]);
        for (let j = Math.floor(Math.min(az, bz, cz)); j <= Math.ceil(Math.max(az, bz, cz)); j++) for (let i = Math.floor(Math.min(ax, bx, cx)); i <= Math.ceil(Math.max(ax, bx, cx)); i++) {
          const x = i + 0.5, z = j + 0.5, l1 = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d, l2 = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d;
          if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
          const y = ya * (1 - l1 - l2) + yb * l1 + yc * l2, k = i * 100003 + j;
          let arr = cells.get(k); if (!arr) cells.set(k, (arr = [])); arr.push(sa, si, y);
        }
      }
    }
    const cat = {}, ex = {};
    for (const [k, arr] of cells) {
      if (arr.length < 6) continue;
      const x = Math.floor(k / 100003), z = k - x * 100003, g = WG.groundAt(x + 0.5, z + 0.5);
      let why = null;
      for (let p = 0; p < arr.length && !why; p += 3) for (let q = p + 3; q < arr.length; q += 3) {
        const [s1, i1, y1] = [arr[p], arr[p + 1], arr[p + 2]], [s2, i2, y2] = [arr[q], arr[q + 1], arr[q + 2]];
        if (Math.abs(y1 - y2) > 0.3 || Math.max(y1, y2) < g + 0.02) continue;
        if (s1 === s2 && (s1 < 0 || Math.abs(i1 - i2) <= 2)) continue; // (the same lake, or neighbouring sections of one ribbon: they share their edges)
        why = s1 < 0 && s2 < 0 ? 'lake/quarry vs lake' : s1 < 0 || s2 < 0 ? 'lake vs stream' : s1 === s2 ? 'ribbon folded on a bend' : 'two streams (confluence, close loops)';
        // (examples: well inside the map, where the two sheets are nearest the same height: the worst flicker)
        if (Math.max(Math.abs(x), Math.abs(z)) < WG.HALF - 148 && (!ex[why] || Math.abs(y1 - y2) < Math.abs(ex[why].dy))) ex[why] = { x, z, n: 1, a: `${s1}:${i1}`, b: `${s2}:${i2}`, dy: +(y1 - y2).toFixed(3) };
      }
      if (why) cat[why] = (cat[why] || 0) + 1;
    }
    let tot = 0; for (const v of Object.values(cat)) tot += v;
    return { cells: cells.size, overlap: tot, cat, ex };
  }, !!E.FLOOD);
  console.log(`== seed ${SEED}: ${r.overlap} m² of overlapping water (of ${r.cells} m² drawn)`, JSON.stringify(r.cat));
  for (const [k, v] of Object.entries(r.ex)) console.log('  e.g.', k, JSON.stringify(v));
  if (E.OUT) {
    let n = 0;
    for (const [k, v] of Object.entries(r.ex)) {
      await page.evaluate(([x, z]) => {
        game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45;
        const cx = x + 9, cz = z + 7; game.player.spawn(cx, cz, 0); __G.uHideR.value = 8;
        const cy = Math.max(WG.groundAt(cx, cz), WG.waterAt(cx, cz)?.level ?? -1e9) + 2.2;
        game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - x, cz - z), pitch: Math.atan2(WG.groundAt(x, z) - cy, 11.4) };
      }, [v.x, v.z]);
      await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${E.OUT}/wov_${SEED}_${n++}.png` });
    }
  }
  console.log(logs.join('\n') || 'no errors');
  await page.close();
}
await browser.close();
