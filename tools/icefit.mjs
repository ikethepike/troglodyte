// The ice you stand on against the ice you see: over all the water, how high the drawn sheet lies against where your feet
// are, and whether what looks whole holds you and what holds you looks whole. (Sheets as the water shader lays them, at normal flow.)
//   PORT=5199 SEED=4242 [ICE=12,4] node tools/icefit.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage({ viewport: { width: 320, height: 180 } });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=winter`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 240000 });
const r = await page.evaluate((ICES) => {
  const W = WG.W(), g = game, sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, out = [];
  g.state = 'paused'; W.flood.fast = W.flood.slow = 0; if ('bare' in W.flood) W.flood.bare = 0; W.drought = 0; g.iceHole = null;
  // the drawn triangles, in 8 m squares
  const sq = new Map(), T = [];
  for (const m of g.water) { const A = m.geometry.attributes, I = m.geometry.index.array, P = A.position.array, B = A.aBank.array, F = A.aFlow.array, S = A.aFlow2, Q = A.aAcross.array, M = A.aMouth; // (half floats: read through the attribute)
    const v = (k) => { const y = P[k * 3 + 1]; return [P[k * 3], (y < B[k * 2] ? Math.min(y, B[k * 2 + 1] - 1.2) : y) + 0.015 * Math.min(1, Q[k * 2 + 1] / 20), P[k * 3 + 2], (1 - sm(0.55, 0.9, S.getX(k))) * (1 - sm(0.7, 0.9, F[k * 3 + 2])), M.getX(k)]; };
    for (let t = 0; t < I.length; t += 3) { const q = [v(I[t]), v(I[t + 1]), v(I[t + 2])], n = T.push(q) - 1, xs = q.map((o) => o[0]), zs = q.map((o) => o[2]);
      for (let i = Math.floor(Math.min(...xs) / 8); i <= Math.floor(Math.max(...xs) / 8); i++) for (let j = Math.floor(Math.min(...zs) / 8); j <= Math.floor(Math.max(...zs) / 8); j++) { const k = i * 4096 + j; (sq.get(k) || sq.set(k, []).get(k)).push(n); } } }
  // the highest sheet over a point: its height, and the share of the ice on it
  const top = (x, z) => { let b = null; for (const n of sq.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) || []) { const [a, c, d] = T[n], D = (c[2] - d[2]) * (a[0] - d[0]) + (d[0] - c[0]) * (a[2] - d[2]); if (Math.abs(D) < 1e-9) continue;
    const u = ((c[2] - d[2]) * (x - d[0]) + (d[0] - c[0]) * (z - d[2])) / D, w = ((d[2] - a[2]) * (x - d[0]) + (a[0] - d[0]) * (z - d[2])) / D, t = 1 - u - w; if (u < 0 || w < 0 || t < 0) continue;
    const f = (k) => a[k] * u + c[k] * w + d[k] * t; if (f(4) > 1) continue; if (!b || f(1) > b.y) b = { y: f(1), s: f(3), m: f(4) }; } return b; };
  const pts = []; for (const r of W.rivers) for (let i = 4; i < r.length - 4; i += 3) { const p = r[i], q = r[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z) || 1; for (const o of [-0.8, -0.4, 0, 0.4, 0.8]) pts.push([p.x - (q.z - p.z) / l * o * p.w, p.z + (q.x - p.x) / l * o * p.w, p.pool ? 'pond' : 'stream']); }
  const N = Math.sqrt(W.lakeId.length), C = WG.CELL || 8; for (const L of W.lakes) for (const c of L.cells) pts.push([-WG.HALF + (c % N + 0.5) * C, -WG.HALF + (((c / N) | 0) + 0.5) * C, 'lake']);
  for (const Q of W.quarries || []) if (Q.level !== null) for (let a = 0; a < 6.2; a += 0.5) pts.push([Q.x + Math.cos(a) * Q.r * 0.5, Q.z + Math.sin(a) * Q.r * 0.5, 'quarry']);
  for (const ice of ICES) { W.ice = ice; const K = {};
    for (const [x, z, kind] of pts) { const gnd = WG.groundAt(x, z), w = WG.waterAt(x, z), t = top(x, z); if (!w || w.pond && w.ri === undefined /* (a beavers' or a slide's pond, with a sheet of its own) */ || !t || t.y < gnd + 0.02) continue;
      const s = g.surfaceInfo(x, z, w.level + 0.05), cm = ice * t.s, holds = !!s.ice, whole = cm >= 1.5, k = K[kind] ||= { n: 0, holds: 0, under: 0, over: 0, worst: [0], looksOnly: 0, holdsOnly: 0, looksEg: null, part: 0 };
      k.n++; if (cm > 0.1 && cm < 1.5) k.part++;
      if (holds) { k.holds++; const d = t.y - s.ground; if (d > 0.05) k.under++; if (d < -0.05) k.over++; if (Math.abs(d) > Math.abs(k.worst[0])) k.worst = [+d.toFixed(2), Math.round(x), Math.round(z)]; if (Math.abs(d) > 0.05) (k.off ||= []).push(+d.toFixed(2)); }
      if (whole && !holds) { k.looksOnly++; (k.looksEg ||= []).length < 14 && k.looksEg.push([Math.round(x), Math.round(z), +cm.toFixed(1), +w.ice.toFixed(1), +(w.level - gnd).toFixed(2), +s.ground.toFixed(2), +w.level.toFixed(2), w.flood ? 'flood' : '', w.loose ? 'loose' : '', +(WG.riverRaw(x, z).d).toFixed(1), +(w.speed).toFixed(2), s.onFloor ? 'floor' : '', s.rock ? 'rock' : '', +t.y.toFixed(2), 'mouth ' + t.m.toFixed(1), 'ri ' + w.ri + '/' + WG.riverRaw(x, z).ri, 'resp ' + (WG.riverRaw(x, z).resp ?? NaN).toFixed(2)]); } if (!whole && holds) k.holdsOnly++; }
    out.push([ice, K]); }
  return out;
}, (process.env.ICE || '12,4').split(',').map(Number));
for (const [ice, K] of r) for (const k in K) console.log(ice + ' cm', k, JSON.stringify(K[k]));
await browser.close();
