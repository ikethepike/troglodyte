// tools/rockjump.mjs — are boulders solid and standable where they are drawn? For rocks of every height near a few
// spots, the player is set 2.5 m off one at a random bearing and driven at it (player.update at a fixed 60 Hz, inside
// one evaluate so the game loop can't interleave): once walking, once jumping as they reach it. Per frame, the drawn
// rock (rasterised from its instance as the shader places it) is checked against the body: "clipped" is the knees
// (feet + 0.25 .. + 0.9 m) inside the rock's mesh at the player's column. Reports, by the rock's height: how often you
// end up standing on it (walking, jumping), how often you were in it, and the worst.
//   PORT=5321 SEED=9009 SPOTS=4 node tools/rockjump.mjs
import { launch } from './_launch.mjs';
const AT = process.env.AT ? process.env.AT.split(',').map(Number) : null; // (one rock: x,z,bearing - prints its trace)
const TRACE = process.env.TRACE ? process.env.TRACE.split(',').map(Number) : null; // (trace this rock within a full run)
const RT = (process.env.RT || 'rock,mrock,outcrop').split(','); // (which models: RT=stump,oldstump,log,tornlog for the wooden ones)
const SEED = process.env.SEED || 9009, SPOTS = +(process.env.SPOTS || 4), PORT = process.env.PORT || 5199, PER = +(process.env.PER || 40);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${PORT}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9; });
const spots = AT ? [{ x: AT[0], z: AT[1] }] : await page.evaluate((N) => {
  const W = WG.W(), out = []; let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 20000 && out.length < N; n++) {
    if (out.length % 2) { const r = W.rivers[Math.floor(rnd() * W.rivers.length)], p = r[Math.floor(rnd() * r.length)]; out.push({ x: p.x + 6, z: p.z + 6 }); continue; }
    const x = (rnd() - 0.5) * 3000, z = (rnd() - 0.5) * 3000, e = 2, g = WG.groundAt;
    const sl = Math.hypot(g(x + e, z) - g(x - e, z), g(x, z + e) - g(x, z - e)) / (2 * e);
    if (!WG.waterAt(x, z) && sl > 0.4 && sl < 1.2) out.push({ x, z });
  }
  return out;
}, SPOTS);
const rows = [];
for (const sp of spots) {
  await page.evaluate((p) => { game.player.spawn(p.x, p.z, 0); game.chunks.update(p.x, p.z); }, sp);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(400);
  const r = await page.evaluate(({ PER, AT, TRACE, RT }) => {
    const g = game, F = g.chunks.flora, P = g.player, gA = WG.groundAt, CS = 0.1, out = [];
    const rocks = [];
    for (const c of g.chunks.chunks.values()) for (const t of RT) {
      const it = c.data?.inst?.[t]; if (!it) continue;
      for (let o = 0; o < it.m.length; o += 16) if (Math.hypot(it.m[o + 12] - P.pos.x, it.m[o + 14] - P.pos.z) < 40) rocks.push({ t, m: it.m, o });
    }
    let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const rockBlockedDbg = (x, z, y) => { let pen = 0; g.rockTops.query(x, z, 0.3, (cp) => { for (let j = 0; j < cp.nz; j++) for (let i = 0; i < cp.nx; i++) { const q = j * cp.nx + i, t = cp.t[q]; if (t < y + 0.15 || cp.b[q] > y + 1.6 || cp.s[q] > -1e8 && cp.s[q] <= y + 0.5) continue; const d = Math.hypot(cp.x0 + i * 0.2 - x, cp.z0 + j * 0.2 - z); if (d < 0.3) pen = Math.max(pen, 0.3 - d); } }); return pen; };
    const inp = { down: new Set(), hit: new Set(), key(k) { return this.down.has(k); }, pressed(k) { return this.hit.has(k); } };
    for (let ri = 0; ri < rocks.length && out.length < PER; ri++) {
      const { t, m, o } = AT ? rocks[ri] : rocks[Math.floor(rnd() * rocks.length)];
      if (AT && Math.hypot(m[o + 12] - AT[0], m[o + 14] - AT[1]) > 4) continue;
      const geo = F.near[t], Pp = geo.attributes.position.array, I = geo.index ? geo.index.array : null, nv = Pp.length / 3, nt = I ? I.length / 3 : nv / 3;
      const W = new Float32Array(nv * 3); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, top = -1e9;
      for (let v = 0; v < nv; v++) { const x = Pp[v * 3], y = Pp[v * 3 + 1], z = Pp[v * 3 + 2]; W[v * 3] = m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12]; W[v * 3 + 1] = m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13]; W[v * 3 + 2] = m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14]; x0 = Math.min(x0, W[v * 3]); x1 = Math.max(x1, W[v * 3]); z0 = Math.min(z0, W[v * 3 + 2]); z1 = Math.max(z1, W[v * 3 + 2]); top = Math.max(top, W[v * 3 + 1]); }
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, gc = gA(cx, cz), ht = top - gc;
      if (ht < 0.15 || ht > 3) continue;
      const nx = Math.ceil((x1 - x0) / CS), nz = Math.ceil((z1 - z0) / CS), lo = new Float32Array(nx * nz).fill(1e9), hi = new Float32Array(nx * nz).fill(-1e9);
      for (let k = 0; k < nt; k++) {
        const a = I ? I[k * 3] : k * 3, b = I ? I[k * 3 + 1] : k * 3 + 1, e = I ? I[k * 3 + 2] : k * 3 + 2;
        const ax = W[a * 3], ay = W[a * 3 + 1], az = W[a * 3 + 2], bx = W[b * 3], by = W[b * 3 + 1], bz = W[b * 3 + 2], ex = W[e * 3], ey = W[e * 3 + 1], ez = W[e * 3 + 2];
        const den = (bz - ez) * (ax - ex) + (ex - bx) * (az - ez); if (Math.abs(den) < 1e-9) continue;
        for (let j = Math.max(0, Math.floor((Math.min(az, bz, ez) - z0) / CS)); j <= Math.min(nz - 1, Math.floor((Math.max(az, bz, ez) - z0) / CS)); j++)
          for (let i = Math.max(0, Math.floor((Math.min(ax, bx, ex) - x0) / CS)); i <= Math.min(nx - 1, Math.floor((Math.max(ax, bx, ex) - x0) / CS)); i++) {
            const px = x0 + (i + 0.5) * CS, pz = z0 + (j + 0.5) * CS, l1 = ((bz - ez) * (px - ex) + (ex - bx) * (pz - ez)) / den, l2 = ((ez - az) * (px - ex) + (ax - ex) * (pz - ez)) / den, l3 = 1 - l1 - l2;
            if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
            const y = l1 * ay + l2 * by + l3 * ey, q = j * nx + i; if (y < lo[q]) lo[q] = y; if (y > hi[q]) hi[q] = y;
          }
      }
      const inside = (x, z, y) => { const i = Math.floor((x - x0) / CS), j = Math.floor((z - z0) / CS); if (i < 0 || j < 0 || i >= nx || j >= nz) return 0; const q = j * nx + i; if (lo[q] > 1e8) return 0; return Math.max(0, Math.min(hi[q], y + 0.9) - Math.max(lo[q], y + 0.25)); };
      const R = Math.max(x1 - x0, z1 - z0) / 2, ang0 = rnd() * 6.283, ang = AT ? AT[2] : ang0, dx = Math.cos(ang), dz = Math.sin(ang);
      const res = { t, ht: +ht.toFixed(2), R: +R.toFixed(2), at: [+cx.toFixed(1), +cz.toFixed(1), +ang.toFixed(2)] };
      for (const mode of ['walk', 'jump']) {
        const sx = cx - dx * (R + 2.5), sz = cz - dz * (R + 2.5);
        if (WG.waterAt(sx, sz) || WG.waterAt(cx, cz)) { res.skip = 'water'; break; }
        P.spawn(sx, sz, Math.atan2(-dx, -dz)); P.vel.set(0, 0, 0); P.slide = null; P.stats.stamina = 100;
        let clip = 0, worst = 0, onTop = false, maxUp = 0, jumped = false, firstClip = null;
        inp.down.clear(); inp.down.add('KeyW');
        for (let f = 0; f < 200; f++) {
          inp.hit.clear();
          const dEdge = Math.hypot(P.pos.x - cx, P.pos.z - cz) - R * 0.8;
          if (mode === 'jump' && !jumped && dEdge < 0.9 && P.onGround) { inp.hit.add('Space'); jumped = true; }
          P.yaw = Math.atan2(-(cx - P.pos.x), -(cz - P.pos.z)); // (keep heading at it)
          P.stats.stamina = 100;
          P.update(1 / 60, inp);
          const d = inside(P.pos.x, P.pos.z, P.pos.y); if (d > 0.05) { clip++; if (!firstClip) { const s0 = g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y); firstClip = { f, x: +P.pos.x.toFixed(2), z: +P.pos.z.toFixed(2), y: +P.pos.y.toFixed(2), g: +gA(P.pos.x, P.pos.z).toFixed(2), rock: !!s0.rock, gr: +s0.ground.toFixed(2), onG: P.onGround }; } } worst = Math.max(worst, d);
          const s = g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y);
          if (s.rock && P.onGround && P.pos.y > gc + Math.min(0.12, ht * 0.5)) onTop = true;
          maxUp = Math.max(maxUp, P.pos.y - gA(P.pos.x, P.pos.z));
          const tr = AT || (TRACE && Math.hypot(cx - TRACE[0], cz - TRACE[1]) < 0.5); if (tr && mode === 'jump' && f > 40 && f < 90) (res.trace ||= []).push([f, P.slide ? 'S' : '', P.wedged ? 'W' : '', P.getupT > 0 ? 'G' : '', +rockBlockedDbg(P.pos.x, P.pos.z, P.pos.y).toFixed(2), +P.pos.x.toFixed(2), +P.pos.z.toFixed(2), +P.pos.y.toFixed(2), +P.vel.y.toFixed(2), P.onGround ? 1 : 0, +d.toFixed(2), +s.ground.toFixed(2), s.rock ? 1 : 0].join(' '));
        }
        inp.down.clear();
        res[mode] = { on: onTop, clip, worst: +worst.toFixed(2), up: +maxUp.toFixed(2), first: firstClip };
      }
      if (!res.skip) out.push(res);
    }
    return out;
  }, { PER, AT, TRACE, RT });
  rows.push(...r);
  console.log(`spot ${sp.x.toFixed(0)},${sp.z.toFixed(0)}: ${r.length} rocks`);
}
const bins = [[0.15, 0.45], [0.45, 0.8], [0.8, 1.2], [1.2, 1.8], [1.8, 3]];
console.log('\nheight      n   walk:on  walk:clipped  jump:on  jump:clipped  worst clip m');
for (const [a, b] of bins) {
  const R = rows.filter((r) => r.ht >= a && r.ht < b); if (!R.length) continue;
  const pc = (f) => `${(100 * R.filter(f).length / R.length).toFixed(0)}%`.padStart(6);
  console.log(`${a.toFixed(2)}-${b.toFixed(2)}  ${String(R.length).padStart(4)}   ${pc((r) => r.walk.on)}     ${pc((r) => r.walk.clip > 3)}     ${pc((r) => r.jump.on)}     ${pc((r) => r.jump.clip > 3)}       ${Math.max(...R.map((r) => Math.max(r.walk.worst, r.jump.worst))).toFixed(2)}`);
}
const bad = rows.filter((r) => r.walk.clip > 3 || r.jump.clip > 3).sort((a, b) => Math.max(b.walk.worst, b.jump.worst) - Math.max(a.walk.worst, a.jump.worst)).slice(0, 8);
if (AT || TRACE) console.log(JSON.stringify(rows.filter((r) => r.jump?.trace), null, 1));
if (bad.length) console.log('\nworst:', JSON.stringify(bad));
if (errs.length) console.log('errors:', errs.slice(0, 5));
await browser.close();
