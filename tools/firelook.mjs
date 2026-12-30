// Fire, photographed: a campfire by day and by night, the front of a fire in the leaves from a few metres off, a hot one from a hillside,
// a house and a fire tower alight.     SHOT=camp|night|line|big|house|tower OUT=dir node tools/firelook.mjs       (one a run: run them side by side)
import { open } from './_page.mjs';
const E = process.env, which = E.SHOT || 'camp', OUT = E.OUT || '.', { browser, page, logs } = await open(`seed=${E.SEED || 4242}&season=${E.SEASON || 'autumn'}`, { w: +E.W || 640, h: +E.H || 360 });
const info = await page.evaluate(async ([which, T]) => {
  const g = game, F = g.fire, e = g.env, P = g.player, H = (a, b) => WG.groundAt(a, b); g.newGame(); g.ui.hide(); g.godMode = true;
  const dry = (w) => { e.time = which === 'night' ? 0.95 : 0.55; e.nextWeather = 1e9; e.setWeatherTarget('clear'); Object.assign(e.weather, e.target, { wind: w }); e.target.wind = w; e.dryness = 1; e.rainAccum = 0; e.snowCover = 0; };
  dry(which === 'big' ? 0.9 : 0.35);
  const settle = async (n = 4) => { for (let i = 0; i < n; i++) { g.last = 0; g.frame(performance.now()); await new Promise((r) => setTimeout(r, 25)); } };
  const cam = (x, z, up, tx, tz, ty) => { P.spawn(x, z, 0); const y = H(x, z) + up; g.debugCam = { x, y, z, yaw: Math.atan2(x - tx, z - tz), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) }; };
  const load = async () => { const t = performance.now(); await settle(3); while (performance.now() - t < 14000 && (g.chunks.loadedFraction() < 0.95 || g.chunks.pending)) await settle(2); };
  if (which === 'camp' || which === 'night') { const x = P.pos.x + 3, z = P.pos.z, m = await import('/src/render/fx.js'); cam(x - 2.6, z - 2, 1.35, x, z, H(x, z) + 1); await load(); const f = m.makeCampfire(g, x, H(x, z), z); g.fires.push(f); f.burn = 200; await settle(5); return g.burns.heat(x - 2, H(x, z) + 1, z); }
  if (which === 'line' || which === 'big') {
    let best = null; const k0 = WG.cellIndex(P.pos.x, P.pos.z), want = which === 'big' ? [3, 4] : [2]; F.fuel(k0);
    for (let a = -60; a <= 60; a += 2) for (let c = -60; c <= 60; c += 2) { const k = k0 + a * WG.GRID + c; if (!want.includes(F.fuel(k))) continue; let n = 0; for (let i = -6; i <= 6; i += 2) for (let j = -6; j <= 6; j += 2) n += want.includes(F.fuel(k + i * WG.GRID + j)) ? 2 : F.fuel(k + i * WG.GRID + j) > 0; const v = n - Math.hypot(a, c) * 0.1; if (!best || v > best.v) best = { v, k }; }
    const x = -WG.HALF + (best.k % WG.GRID + 0.5) * 8, z = -WG.HALF + (((best.k / WG.GRID) | 0) + 0.5) * 8; const wv = g.windVec, l = Math.hypot(wv.x, wv.z) || 1, ux = wv.x / l, uz = wv.z / l; cam(x, z, 5, x + 1, z, H(x, z)); await load(); dry(which === 'big' ? 0.9 : 0.35);
    for (let i = -3; i <= 3; i++) F.ignite(x - uz * i * 8, z + ux * i * 8, true);
    const secs = T || (which === 'big' ? 90 : 150); for (let t = 0; t < secs; t += 0.5) { e.air.update(0.5, ux, uz, which === 'big' ? 2 : 0.9, 0, 0, 0, F.burning); F.update(0.5); g.burns.update(0.5); P.pos.set(x, H(x, z), z); }
    const L = F.line[0] || { x0: x, z0: z }, far = which === 'big' ? 45 : 7, cx = L.x0 + ux * far * 0.6 - uz * far, cz = L.z0 + uz * far * 0.6 + ux * far; cam(cx, cz, which === 'big' ? 14 : 1.7, L.x0, L.z0, H(L.x0, L.z0) + (which === 'big' ? 8 : 1)); await load(); await settle(4);
    return { cells: F.burning.size, line: F.line.length, flame: Math.max(...F.line.map((q) => q.h0)), heat: g.burns.heat(cx, H(cx, cz) + 1, cz), items: g.burns.items.length };
  }
  const site = W => WG.W().sites.find((s) => W.includes(s.kind)), s = which === 'tower' ? site(['lookout']) : site(['cabin', 'homestead', 'farm', 'homeplace']) || WG.W().sites.find((q) => /cabin|home|farm/.test(q.kind + q.id));
  let S = null, bd = 1e9; for (const q of g.structures.list) { const d = Math.hypot(q.center.x - s.x, q.center.z - s.z) - q.members.length * 0.01; if (d < bd && q.members.length > 40) { bd = d; S = q; } }
  const c = S.center, far = S.radius + 9; cam(c.x + far, c.z + far * 0.5, 2.5, c.x, c.z, c.y + 1); await load(); S.prepare();
  const L = S.members.filter((m) => m.state === 0 && m.mat !== 'stone').sort((a, b) => a.obb.c.y - b.obb.c.y); for (let i = 0; i < L.length; i += 9) g.houseFire.ignite(S, L[i]); for (let i = 0; i < 60; i++) { g.houseFire.step(0.5); } await settle(5);
  return { kind: s.kind, members: S.members.length, on: g.houseFire.burning.get(S)?.set.size, heat: g.burns.heat(c.x + far, c.y, c.z + far * 0.5), kinds: [...new Set(S.members.map((m) => m.kind))].join(',') };
}, [which, +E.T || 0]);
console.log(which, JSON.stringify(info)); await page.screenshot({ path: `${OUT}/${which}.png`, timeout: 90000 });
console.log(logs.slice(0, 4).join('\n')); await browser.close();
