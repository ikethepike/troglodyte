// tools/hoptest.mjs — does getting onto things feel right? Drives the player (player.update, 60 Hz and 25 Hz) at the fallen
// trees, logs, stumps, rocks and loose timbers of a few spots: running jumps, standing jumps from against it, jumps along
// it, and hopping about on top. Counts, a frame at a time, what a hand on the keys would call a glitch:
//   shove    you are moved more than your own speed could (a collider throwing you out)
//   pop      the eye goes up or down more than 25 cm in a frame, and not with the hill you are walking on
//   sunk     your shins are inside the drawn thing (feet more than 20 cm under a top that is over your feet's own column)
//   killed   a jump loses nearly all its forward speed in one frame with nothing at knee height in front of you
//   deaf     Space does nothing though you are standing still on something
//   frozen   you press on for 1 s, and jump, and go nowhere, not up against anything over a metre high
//   slide    a slide begins on ground that is itself no steeper than 35 degrees
//   PORT=5321 SEED=9009 SPOTS=3 FROM=0 PER=10 node tools/hoptest.mjs     (V=1: where each happened, and the five frames before)
import { open, ok, failed } from './_page.mjs';
const SEEDS = (process.env.SEED || '9009').split(','), SPOTS = +(process.env.SPOTS || 3), FROM = +(process.env.FROM || 0), PER = +(process.env.PER || 8), V = process.env.V;
const KINDS = ['shove', 'pop', 'sunk', 'killed', 'deaf', 'frozen', 'slide'], total = {}, seen = [];
const one = async (seed) => {
  const { browser, page, logs } = await open(`seed=${seed}&season=summer`);
  await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; });
  for (let s = FROM; s < FROM + SPOTS; s++) {
    await page.evaluate((s) => {
      let n = 77 + s * 991; const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647, g = WG.groundAt;
      for (let q = 0; q < 9000; q++) { const x = (rnd() - 0.5) * 3000, z = (rnd() - 0.5) * 3000, sl = Math.hypot(g(x + 2, z) - g(x - 2, z), g(x, z + 2) - g(x, z - 2)) / 4;
        if (WG.waterAt(x, z) || !(game.canopyAt(x, z) > 0.6) || sl > 0.7 || sl < (s % 3) * 0.2) continue; game.player.spawn(x, z, 0); break; }
    }, s);
    for (let k = 0; k < 200; k++) { if (await page.evaluate(() => { const P = game.player.pos; game.chunks.update(P.x, P.z); return game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0; })) break; await page.waitForTimeout(150); }
    const out = await page.evaluate(async ({ PER, s }) => {
      const { resolveLimbs } = await import('/src/util/spatial.js');
      const g = game, P = g.player, gA = WG.groundAt, F = g.chunks.flora, S0 = { x: P.pos.x, z: P.pos.z }, res = [];
      let n = 5 + s; const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
      // a couple of trees put down by the storm, and loose timbers off a building, near here
      const extra = [];
      if (g.aftermath.place) for (const c of g.chunks.chunks.values()) { if (extra.length > 3 || !c.data) break; for (const t of ['oak', 'poplar', 'hemlock', 'pine']) { const it = c.data.inst[t]; if (!it || extra.length > 3) continue; const i = Math.floor(rnd() * it.m.length / 16), o = i * 16; if (!it.m[o + 15]) continue;
        const x = it.m[o + 12], z = it.m[o + 14], a = rnd() * 6.28, ev = { cx: c.cx, cz: c.cz, t, i, x, y: gA(x, z), z, fx: Math.cos(a), fz: Math.sin(a), th: 1.5 }; const slope = gA(x + ev.fx * 8, z + ev.fz * 8) - gA(x, z); ev.th = Math.PI / 2 - Math.atan2(slope, 8);
        if (WG.waterAt(x + ev.fx * 4, z + ev.fz * 4) || Math.abs(slope) > 4) continue; const L = g.aftermath.place(c, ev, ev.th); if (L) extra.push({ t: 'felled', x: x + ev.fx * 4, z: z + ev.fz * 4, ax: ev.fx, az: ev.fz, R: 0.6 }); } }
      const V3 = P.pos.constructor, Q4 = g.camera.quaternion.constructor;
      for (let k = 0; k < 4; k++) { const x = S0.x + (rnd() - 0.5) * 50, z = S0.z + (rnd() - 0.5) * 50, a = rnd() * 3.14, h = [1.6, k % 2 ? 0.15 : 0.32, k % 2 ? 0.12 : 0.03]; if (WG.waterAt(x, z)) continue;
        const u = [new V3(1, 0, 0), new V3(0, 1, 0), new V3(0, 0, 1)], q = new Q4().setFromAxisAngle(new V3(0, 1, 0), -a), geo = new (F.near.log.constructor)(); const mesh = new g.scene.constructor(); mesh.geometry = geo;
        // (the last: two boards come down as one body)
        g.debris.rest({ mesh, pos: new V3(x, gA(x, z) + h[1] + 0.3, z), q, u, h, mat: null, m: null, g: geo, S: null, ...(k === 3 && { h: [1.6, 0.6, 1.6], oc: new V3(), cluster: [-0.8, 0.8].map((o) => ({ obb: { c: new V3(0, 0, o), u, h } })) }) }); extra.push({ t: 'timber', x, z, ax: Math.cos(a), az: Math.sin(a), R: 0.3 }); }
      const all = {}; for (const c of g.chunks.chunks.values()) for (const t of ['log', 'windthrow', 'tornlog', 'stump', 'oldstump', 'rock', 'mrock', 'slabrock', 'roundrock']) { const it = c.data?.inst?.[t]; if (!it) continue;
        for (let o = 0; o < it.m.length; o += 16) { const m = it.m; if (!m[o + 15] || Math.hypot(m[o + 12] - S0.x, m[o + 14] - S0.z) > 70) continue; const sc = Math.hypot(m[o], m[o + 2]), l = t === 'windthrow' ? 2 + rnd() * 7 : 0;
          (all[t] ||= []).push({ t, x: m[o + 12] + m[o] * l, z: m[o + 14] + m[o + 2] * l, ax: m[o] / sc, az: m[o + 2] / sc, R: t === 'log' || t === 'windthrow' || t === 'tornlog' ? 0.45 * sc : sc }); } }
      const list = [...extra]; for (const t in all) for (let k = 0; k < PER && all[t].length; k++) list.push(all[t].splice(Math.floor(rnd() * all[t].length), 1)[0]);
      const inp = { down: new Set(), hit: new Set(), key(k) { return this.down.has(k); }, pressed(k) { return this.hit.has(k); } };
      const blockedAt = (x, z, y) => { let hit = topAt(x, z)[0] > y + 0.15; g.rockTops.query(x, z, 0.4, (c) => { for (let q = 0; q < c.t.length; q++) if (c.t[q] > y + 0.3 && Math.hypot(c.x0 + (q % c.nx) * 0.2 - x, c.z0 + Math.floor(q / c.nx) * 0.2 - z) < 0.4) hit = true; }); g.colliders.query(x, z, 0.4, (c) => { if (c.kind === 0 && !c.topped && Math.hypot(c.x - x, c.z - z) < (c.r || 0) + 0.4) hit = true; }); return hit; };
      const topAt = (x, z) => { let b = -1e9, sit = -1e9; g.rockTops.query(x, z, 0, (c) => { const i = Math.round((x - c.x0) / 0.2), j = Math.round((z - c.z0) / 0.2); if (i < 0 || j < 0 || i >= c.nx || j >= c.nz) return; const q = j * c.nx + i; if (c.t[q] > b) { b = c.t[q]; sit = c.b[q]; } }); return [b, sit]; };
      for (const T of list) for (const [mode, hz] of [['run', 60], ['run', 25], ['stand', 60], ['along', 60], ['hop', 60]]) {
        const a = mode === 'along' ? Math.atan2(T.az, T.ax) : rnd() * 6.283, dx = Math.cos(a), dz = Math.sin(a), off = mode === 'hop' ? 0 : mode === 'stand' ? T.R + 0.45 : T.R + 3;
        const x0 = T.x - dx * off, z0 = T.z - dz * off; if (WG.waterAt(x0, z0) || WG.waterAt(T.x, T.z)) continue;
        P.spawn(x0, z0, Math.atan2(-dx, -dz)); P.wedged = 0; P.footing = 1; P.sprain = 0; if (mode === 'hop' || mode === 'along') { P.pos.y = Math.max(P.pos.y, topAt(x0, z0)[0]) + 0.6; P.onGround = false; } else if (blockedAt(x0, z0, P.pos.y)) continue; // (dropped onto it, or walked up to; not set down inside something)
        inp.down.clear(); if (mode !== 'hop') inp.down.add('KeyW'); if (mode === 'run') inp.down.add('ShiftLeft');
        const dt = 1 / hz, r = { t: T.t, mode, hz, at: [+T.x.toFixed(1), +T.z.toFixed(1), +a.toFixed(2)], got: 0 }; let jumped = 0, press = 0, still = 0, eye = null, top = -1e9;
        const log = []; const hit = (k, v) => { if (!(k in r)) { r[k + '_'] = log.slice(-5); } if (!(k in r)) r[k] = `f${f}${v === undefined ? '' : ' ' + (+v).toFixed(2)}`; }; let f = 0;
        for (; f < 3.2 * hz; f++) {
          inp.hit.clear(); P.stats.stamina = 100; const px = P.pos.x, pz = P.pos.z, sp = Math.hypot(P.vel.x, P.vel.z), vy = P.vel.y, air = !P.onGround, was = P.onGround;
          const d = (T.x - px) * dx + (T.z - pz) * dz;
          const want = mode === 'run' ? !jumped && d < T.R + 0.9 : mode === 'hop' ? f % Math.round(hz * 0.9) === Math.round(hz * 0.6) : f % Math.round(hz * 0.8) === Math.round(hz * 0.2);
          if (mode === 'hop') { const k = Math.floor(f / hz / 0.9) % 4; inp.down.clear(); inp.down.add(['KeyW', 'KeyD', 'KeyS', 'KeyA'][k]); }
          if ((want || mode === 'run' && Math.abs(still - 0.5) < dt / 2) && was && !P.slide && !(P.getupT > 0)) { inp.hit.add('Space'); jumped = 1; press = 1; }
          const e = 0.45, gs = Math.hypot(gA(px + e, pz) - gA(px - e, pz), gA(px, pz + e) - gA(px, pz - e)) / (2 * e), sl0 = !!P.slide;
          P.freed = false; P.update(dt, inp);
          log.push([f, P.pos.x - T.x, P.pos.z - T.z, P.pos.y - gA(P.pos.x, P.pos.z), P.vel.x, P.vel.y, P.vel.z, topAt(P.pos.x, P.pos.z)[0] - P.pos.y, g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y).ground - P.pos.y].map((v) => +v.toFixed(2)).join(' ') + (P.onGround ? ' G' : '') + (P.slide ? ' S' : '') + (P.vault ? ' V' : '') + ' k' + (P.stuckT || 0).toFixed(1));
          if (press && was && P.vel.y < 2 && gs < 0.8 && !P.slide && !P.swimming) { if (resolveLimbs(g.colliders, P.pos.x, P.pos.z, P.pos.y, P.radius).ceil) r.limb = 1; else hit('deaf', gs); } press = 0; // (a limb over your head stops a jump)
          const mv = Math.hypot(P.pos.x - px, P.pos.z - pz); if (P.freed) r.freed = 1; else if (!sl0 && f > hz * 0.15 && mv > Math.max(sp, Math.hypot(P.vel.x, P.vel.z), 2.5) * dt + 5.5 * dt + 0.02) hit('shove', mv);
          const E = P.pos.y + (P.stepY || 0); const most = Math.max(0.25, Math.max(Math.abs(P.vel.y), Math.abs(vy)) * dt * 1.8 + 0.12), hill = was && P.onGround ? gA(P.pos.x, P.pos.z) - gA(px, pz) : 0; if (eye !== null && Math.abs(E - eye) > most && Math.abs(E - eye - hill) > most) hit('pop', E - eye); eye = E;
          const [t, b] = topAt(P.pos.x, P.pos.z); if (t - P.pos.y > 0.2 && b < P.pos.y + 0.5) hit('sunk', t - P.pos.y);
          if (air && sp > 2 && Math.hypot(P.vel.x, P.vel.z) < sp * 0.4) { let wall = -1e9; for (let q = 0.1; q < 0.7; q += 0.1) wall = Math.max(wall, topAt(px + dx * q, pz + dz * q)[0], gA(px + dx * q, pz + dz * q)); const q = P.pos, s1 = Math.hypot(gA(q.x + e, q.z) - gA(q.x - e, q.z), gA(q.x, q.z + e) - gA(q.x, q.z - e)) / (2 * e); if (wall < P.pos.y + 0.5 && s1 < 1.1) hit('killed', sp); } // (you can't come down on a face: cliftest)
          if (P.slide && !sl0 && gs < 0.7) hit('slide', gs);
          if (mode !== 'hop' && mv < 0.1 * dt) { if ((still += dt) > 1) { let h = -1e9; for (let q = 0.2; q < 0.9; q += 0.1) h = Math.max(h, topAt(P.pos.x + dx * q, P.pos.z + dz * q)[0]); let tr = 0; g.colliders.query(P.pos.x, P.pos.z, 1, (c) => { if (c.kind !== 1 && (c.y1 === undefined || c.y1 > P.pos.y + 1.1)) tr = 1; }); if (h < P.pos.y + 1 && !tr) hit('frozen'); } } else still = 0;
          const su = g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y); if (P.onGround && P.pos.y > gA(P.pos.x, P.pos.z) + 0.12) r.got = 1;
        }
        res.push(r);
      }
      return res;
    }, { PER, s });
    seen.push(...out.map((r) => ({ seed, ...r })));
  }
  await browser.close(); return logs;
};
const logs = (await Promise.all(SEEDS.map(one))).flat();
console.log('thing       tries  got up ' + KINDS.map((k) => k.padStart(8)).join(''));
for (const t of [...new Set(seen.map((r) => r.t))]) { const R = seen.filter((r) => r.t === t), c = (f) => String(R.filter(f).length); console.log(t.padEnd(10), c(() => 1).padStart(6), (Math.round(100 * R.filter((r) => r.got).length / R.length) + '%').padStart(7), KINDS.map((k) => { const v = +c((r) => k in r); total[k] = (total[k] || 0) + v; return String(v || '.').padStart(8); }).join('')); }
if (V) for (const r of seen) if (KINDS.some((k) => k in r)) console.log(JSON.stringify(r));
console.log(`\n${seen.length} tries; held all round and let out (player.js unstick, as it should be): ${seen.filter((r) => r.freed).length}; jumps stopped by a limb overhead: ${seen.filter((r) => r.limb).length}`); for (const k of KINDS) ok(k, !total[k], `${total[k] || 0}`);
ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); process.exit(failed() ? 1 : 0);
