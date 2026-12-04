// A landslide forced to go in front of you, and the seams it could open, checked:
//   - while it goes: the ground you stand on (groundAt) against the ground drawn (the moving mesh)
//   - once it has settled and the chunks are rebuilt: the drawn ground against groundAt again, and every tree
//     and rock outside the slide exactly where it was before, under the same index (picked things, blown-down
//     trees and deadwood are kept by index)
//   - trees on the slide neither floating nor sunk; nothing left standing on the chute
//   - the longest frame while it goes
//   - a save and a reload keep it
// Frames of it going are photographed (OUT).
//   SEED=9009 K=<site> OUT=dir node tools/slidetest.mjs      (LIFT=30: how high over the ground the camera is; HIT=build|creek|road|rail: a site that comes down on one;
//   VIEW=below: from below the toe looking up it, not from the side)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
const boot = async () => {
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
};
const settle = async () => { await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {}); await page.waitForTimeout(800); };
await boot();
// (a geometry with NaN in it says where it was made)
await page.evaluate(() => { let proto = Object.getPrototypeOf(game.scene.children.find((o) => o.geometry).geometry); while (Object.getPrototypeOf(proto)?.computeBoundingSphere) proto = Object.getPrototypeOf(proto); const orig = proto.computeBoundingSphere; proto.computeBoundingSphere = function () { orig.call(this); if (this.boundingSphere && Number.isNaN(this.boundingSphere.radius)) console.error('NaN geometry (' + Object.keys(this.attributes).join(',') + ', ' + this.attributes.position.count + ' vertices) ' + new Error().stack.split('\n').slice(2, 6).join(' | ')); }; });
await page.evaluate(([lift, below]) => { window.__lift = lift; window.__below = below; localStorage.clear(); game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); }, [E.LIFT || 30, E.VIEW === 'below']);
// the site: the one asked for, or the one nearest the middle of the map
const K = await page.evaluate(([k, hit]) => {
  const W = WG.W(), sites = W.slideSites;
  let K = k >= 0 ? k : 0; if (k < 0) { let bd = 1e9; sites.forEach((S, i) => { if (hit ? !S.hits?.[hit] : S.reach) return; const d = Math.hypot(S.x, S.z); if (d < bd) { bd = d; K = i; } }); }
  const S = sites[K], L = S.Ls + S.Ld, vx = -S.uz, vz = S.ux, mx = S.x + S.ux * L * 0.5, mz = S.z + S.uz * L * 0.5;
  // stand off to one side, a little below the middle, up in the air over the trees on whichever side has
  // fewer trunks in the way, looking across at it
  const off = S.w * 0.7 + 50;
  let sd = 1, bs = 1e9;
  for (const s of [-1, 1]) { let n = 0; for (let t = S.w * 0.6; t < off; t += 2) game.colliders.query(mx + vx * t * s, mz + vz * t * s, 1.5, (c) => { if (c.kind === 0) n++; }); if (n < bs) { bs = n; sd = s; } }
  let x = mx + vx * off * sd + S.ux * 12, z = mz + vz * off * sd + S.uz * 12;
  if (window.__below) { x = S.x + S.ux * (L + 55) + vx * 8; z = S.z + S.uz * (L + 55) + vz * 8; } // (VIEW=below: up the fall line from below the toe)
  game.player.spawn(x, z, 0);
  window.__view = () => { const cy = Math.max(WG.groundAt(x, z), WG.groundAt(mx, mz)) + +(window.__lift || 30); game.debugCam = { x, y: cy, z, yaw: Math.atan2(x - mx, z - mz), pitch: Math.atan2(WG.groundAt(mx, mz) - cy, Math.hypot(x - mx, z - mz)) }; };
  window.__view();
  return K;
}, [+(E.K ?? -1), E.HIT || '']);
console.log('site', K, JSON.stringify(await page.evaluate((K) => { const S = WG.W().slideSites[K]; return { reach: !!S.reach, hits: S.hits || {} }; }, K)));
await settle();
// what is there before: every instance of every loaded chunk the slide could touch
await page.evaluate((K) => {
  const S = WG.W().slideSites[K];
  window.__before = {};
  for (const c of game.chunks.chunks.values()) {
    if (!c.data || S.x1 < c.cx * 80 - 20) continue;
    const snap = {}; for (const t in c.data.inst) snap[t] = Float32Array.from(c.data.inst[t].m);
    window.__before[game.chunks.key(c.cx, c.cz)] = snap;
  }
  // (the drawn ground at a point: the chunk's lattice, split along its (i+1,j)-(i,j+1) diagonal)
  window.__drawn = (x, z) => {
    const cx = Math.floor(x / 80), cz = Math.floor(z / 80), c = game.chunks.chunks.get(game.chunks.key(cx, cz));
    if (!c || !c.terrain) return NaN;
    const P = c.terrain.geometry.attributes.position.array, N = 49, st = 80 / 48, gx = (x - cx * 80) / st, gz = (z - cz * 80) / st, i = Math.min(47, Math.floor(gx)), j = Math.min(47, Math.floor(gz)), fx = gx - i, fz = gz - j, Y = (a, b) => P[((j + b) * N + i + a) * 3 + 1];
    return fx + fz < 1 ? Y(0, 0) + (Y(1, 0) - Y(0, 0)) * fx + (Y(0, 1) - Y(0, 0)) * fz : Y(1, 1) + (Y(0, 1) - Y(1, 1)) * (1 - fx) + (Y(1, 0) - Y(1, 1)) * (1 - fz);
  };
  window.__seam = () => {
    const S = WG.liveSlides().at(-1); let worst = 0, n = 0;
    for (let q = 0; q < 400; q++) { const u = -6 + Math.random() * (S.Ls + S.Ld + 12), v = (Math.random() - 0.5) * (S.w * 1.6 + 12), x = S.x + S.ux * u - S.uz * v, z = S.z + S.uz * u + S.ux * v, d = window.__drawn(x, z); if (Number.isNaN(d)) continue; n++; worst = Math.max(worst, Math.abs(d - WG.groundAt(x, z))); }
    return { worst: +worst.toFixed(3), n };
  };
  // frame times
  window.__frames = []; let last = performance.now(); const tick = () => { const t = performance.now(); window.__frames.push(t - last); last = t; if (window.__frames.length < 5000) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}, K);
await page.screenshot({ path: `${OUT}/slidetest_${SEED}_${K}_0before.png` });
const go = await page.evaluate((K) => { window.__frames.length = 0; game.slides.go(K); const E = game.slides.ev; return E ? { T: +E.T.toFixed(1), chunks: E.chunks.length, trees: E.trees.length } : null; }, K);
console.log('going', JSON.stringify(go));
const seams = [];
for (let k = 1; k <= 8; k++) {
  await page.waitForTimeout(go ? go.T * 1000 / 7 : 600);
  seams.push(await page.evaluate(() => ({ p: +(WG.liveSlides().at(-1).p).toFixed(2), ...window.__seam() })));
  await page.screenshot({ path: `${OUT}/slidetest_${SEED}_${K}_${k}.png` });
}
await page.waitForFunction(() => !game.slides.ev, null, { timeout: 60000 }).catch(() => {});
await settle(); await page.waitForTimeout(1500);
console.log('seam while going (groundAt vs drawn, m)', JSON.stringify(seams));
const after = await page.evaluate((K) => {
  const S = WG.liveSlides().at(-1), o = {}, r = { seam: window.__seam(), moved: 0, kept: 0, changedOutside: [], onChute: 0, float: 0, sunk: 0, trees: 0 };
  const frames = window.__frames.slice().sort((a, b) => b - a); r.frameMax = +frames[0]?.toFixed(1); r.frame99 = +frames[Math.floor(frames.length * 0.01)]?.toFixed(1); r.frames = frames.length;
  const TREES = /^(hemlock|whitepine|pitchpine|spruce|poplar|oak|maple|beech|birch|sycamore|snag|chestnut|dogwood)/;
  for (const [key, snap] of Object.entries(window.__before)) {
    const c = game.chunks.chunks.get(key); if (!c) continue;
    for (const t in snap) {
      const a = snap[t], b = c.data.inst[t]?.m;
      for (let i = 0; i < a.length; i += 16) {
        if (a[i + 15] === 0) continue;
        const x = a[i + 12], z = a[i + 14];
        const inside = x > S.x0 - 3 && x < S.x1 + 3 && z > S.z0 - 3 && z < S.z1 + 3;
        if (inside) continue;
        let same = b && i + 15 < b.length;
        if (same) for (const q of [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]) if (Math.abs(a[i + q] - b[i + q]) > 1e-4) { same = false; break; }
        if (same) r.kept++; else { r.moved++; if (r.changedOutside.length < 5) r.changedOutside.push([t, i / 16, x.toFixed(1), z.toFixed(1)]); }
      }
    }
  }
  for (const c of game.chunks.chunks.values()) for (const t in c.data?.inst || {}) {
    if (!TREES.test(t)) continue;
    const m = c.data.inst[t].m;
    for (let i = 0; i < m.length; i += 16) {
      if (m[i + 15] === 0) continue;
      const x = m[i + 12], z = m[i + 14];
      if (x < S.x0 || x > S.x1 || z < S.z0 || z > S.z1) continue;
      WG.sample(x, z, o); if (o.slide < 0.3) continue;
      r.trees++;
      if (![m[i + 12], m[i + 13], m[i + 14], m[i + 5]].every(Number.isFinite)) { r.nan = (r.nan || 0) + 1; continue; }
      if (o.slideZone === 1) r.onChute++;
      // (the foot of the trunk is 0.4·sy under the model's origin, set a little into the lowest ground round it)
      let g = 1e9; for (let a = 0; a < 6; a++) g = Math.min(g, WG.groundAt(x + Math.cos(a) * 0.8, z + Math.sin(a) * 0.8));
      const foot = m[i + 13] - 0.4 * m[i + 5] + 0.12;
      if (foot > g + 0.35) r.float++;
      if (foot < g - 1.6) r.sunk++;
    }
  }
  // nothing anywhere in the slide's chunks with a NaN in it: an instance's place, a collider's
  r.nanInst = 0; r.nanCol = 0;
  for (const c of game.chunks.chunks.values()) {
    if (!c.data || S.x1 < c.cx * 80 - 10 || S.x0 > c.cx * 80 + 90 || S.z1 < c.cz * 80 - 10 || S.z0 > c.cz * 80 + 90) continue;
    for (const t in c.data.inst) { const m = c.data.inst[t].m; for (let i = 0; i < m.length; i += 16) if (m[i + 15] !== 0 && ![m[i + 12], m[i + 13], m[i + 14]].every(Number.isFinite)) r.nanInst++; }
    for (const o of c.colliders) if ([o.x, o.z, o.r, o.y0, o.y1].some((v) => v !== undefined && Number.isNaN(v))) r.nanCol++;
  }
  return r;
}, K);
console.log('after', JSON.stringify(after));
// what it came down on: buildings wrecked, the road and the track under it, and a creek dammed
const onto = await page.evaluate(() => {
  const S = WG.liveSlides().at(-1), o = {}, r = { wrecked: 0, roadLeft: 0, roadCovered: 0, railLeft: 0, railCovered: 0 };
  for (const parts of game.siteParts.values()) for (const m of parts.meshes) if (m.userData.wrecked) r.wrecked++;
  const W = WG.W(), inS = (x, z) => x > S.x0 && x < S.x1 && z > S.z0 && z < S.z1;
  for (const L of W.roads || []) for (const p of L) if (inS(p.x, p.z)) { WG.sample(p.x, p.z, o); if (o.slide > 0.3) (o.road > 0.3 ? r.roadLeft++ : r.roadCovered++); }
  for (const p of W.rail || []) if (inS(p.x, p.z)) { WG.sample(p.x, p.z, o); if (o.slide > 0.3) { if (o.rail > 0.3) r.railLeft++; else r.railCovered++; r.railBuried = Math.max(r.railBuried || 0, +(WG.height(p.x, p.z) - p.h).toFixed(2)); } }
  return r;
});
console.log('onto', JSON.stringify(onto));
if (onto.wrecked) {
  await page.evaluate(() => {
    let B = null; for (const parts of game.siteParts.values()) for (const m of parts.meshes) if (m.userData.wrecked && (!B || m.geometry.boundingSphere.radius > B.geometry.boundingSphere.radius)) B = m;
    const c = B.geometry.boundingSphere.center.clone().applyMatrix4(B.matrix), S = WG.liveSlides().at(-1);
    // (from the side, across the slide, a little above it)
    let x = c.x - S.uz * 22 + S.ux * 6, z = c.z + S.ux * 22 + S.uz * 6;
    if (WG.height(x, z) > c.y + 6) { x = c.x + S.uz * 22 + S.ux * 6; z = c.z - S.ux * 22 + S.uz * 6; }
    const y = Math.max(WG.height(x, z), c.y) + 5;
    game.player.spawn(x, z, 0);
    game.debugCam = { x, y, z, yaw: Math.atan2(x - c.x, z - c.z), pitch: Math.atan2(c.y - y, Math.hypot(x - c.x, z - c.z)) };
  });
  await settle(); await page.waitForTimeout(2500);
  await page.evaluate(() => { for (const b of game.chunks.blocks.values()) for (const m of b.meshes) if (/oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|chestnut|far/.test(m.userData.type || '')) m.visible = false; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/slidetest_${SEED}_${K}_wreck.png` });
}
if (go && E.HIT === 'creek' || (await page.evaluate(() => game.slides.dams.length))) {
  await page.waitForFunction(() => game.slides.dams.every((D) => !D.job), null, { timeout: 60000 }).catch(() => {});
  const dam = await page.evaluate(() => { const D = game.slides.dams[0]; if (!D) return { none: true, state: game.slides.gone.at(-1).dam }; return { lvl0: +D.lvl0.toFixed(2), spill: +D.spill?.toFixed(2), level: +D.level.toFixed(2), area: Math.round(game.slides.areaAt(D, D.spill || 0)), cells: D.hs?.length }; });
  console.log('dam', JSON.stringify(dam));
  if (!dam.none) {
    // filled (as a wet day or two would), then made to break out
    const filled = await page.evaluate(async () => {
      const D = game.slides.dams[0], r = WG.W().rivers[D.ri];
      game.slides.setLevel(D, D.spill - 0.05); D.rec.dam.state = 'full';
      const q = r[D.iu], w = WG.waterAt(q.x, q.z), dn = r[Math.min(r.length - 1, D.idn + 8)];
      const dam = r[D.iDam], wd = WG.waterAt(dam.x, dam.z);
      const before = WG.waterAt(dn.x, dn.z)?.level ?? null;
      window.__dn = dn;
      return { pondWaterAbove: w ? +(w.level).toFixed(2) : null, pond: !!w?.pond, onDam: wd ? 'water' : 'dry', below: before && +before.toFixed(2) };
    });
    console.log('filled', JSON.stringify(filled));
    // the pond, from above its shore
    await page.evaluate(() => {
      const D = game.slides.dams[0], P = D.pond; let sx = 0, sz = 0, n = 0;
      for (let c = 0; c < P.mask.length; c++) if (P.mask[c]) { sx += P.x0 + (c % P.nx + 0.5) * P.res; sz += P.z0 + (((c / P.nx) | 0) + 0.5) * P.res; n++; }
      const cx = sx / n, cz = sz / n, q = WG.W().rivers[D.ri][D.iDam], dx = q.x - cx, dz = q.z - cz, dl = Math.hypot(dx, dz) || 1;
      const x = q.x + dx / dl * 45, z = q.z + dz / dl * 45, y = Math.max(WG.height(x, z), D.level) + 22;
      game.player.spawn(x, z, 0);
      game.debugCam = { x, y, z, yaw: Math.atan2(x - cx, z - cz), pitch: Math.atan2(D.level - y, Math.hypot(x - cx, z - cz)) };
      window.__view = () => { game.debugCam = { x, y, z, yaw: Math.atan2(x - cx, z - cz), pitch: Math.atan2(D.level - y, Math.hypot(x - cx, z - cz)) }; };
    });
    await settle(); await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/slidetest_${SEED}_${K}_pond.png` });
    await page.evaluate(() => { window.__view(); game.slides.breakOut(game.slides.dams[0]); });
    let peak = 0;
    for (let k = 0; k < 10; k++) {
      await page.waitForTimeout(2500);
      const lv = await page.evaluate(() => WG.waterAt(window.__dn.x, window.__dn.z)?.level ?? null);
      if (lv) peak = Math.max(peak, lv);
      if (k === 2) await page.screenshot({ path: `${OUT}/slidetest_${SEED}_${K}_breach.png` });
    }
    await page.waitForFunction(() => !game.slides.bev, null, { timeout: 60000 }).catch(() => {});
    await settle();
    const br = await page.evaluate(() => ({ dams: game.slides.dams.length, state: game.slides.gone.at(-1).dam?.state, seam: window.__seam(), below: WG.waterAt(window.__dn.x, window.__dn.z)?.level ?? null }));
    console.log('broke', JSON.stringify({ ...br, peakBelow: +peak.toFixed(2) }));
  }
}
await page.evaluate(() => window.__view());
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/slidetest_${SEED}_${K}_9after.png` });
// a save and a reload
await page.evaluate(() => game.save(true));
await boot();
const re = await page.evaluate(() => { game.loadGame(); let wrecked = 0; for (const parts of game.siteParts.values()) for (const m of parts.meshes) if (m.userData.wrecked) wrecked++; return { live: WG.liveSlides().length, gone: game.slides.gone.length, wrecked, dams: game.slides.dams.length, dam: game.slides.gone.at(-1)?.dam?.state ?? null }; });
console.log('reloaded', JSON.stringify(re));
console.log(logs.slice(0, 8).join('\n') || 'no errors');
await browser.close();
