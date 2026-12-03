// A noclip film of the systems in action: the lay of the land, water finding its way, a shoal, a
// waterfall, the mill, a flood coming up, a thunderstorm, a wildfire, deer, the homeplaces, the
// railroad, autumn and winter. Each shot is set up off-camera (the world streams in), then flown on a
// spline while the page is recorded; afterwards ffmpeg cuts out the waits and joins the shots.
//   SEED=9009 OUT=dir node tools/film.mjs   → dir/holler-systems.mp4
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.', W = 1280, H = 720;
// (Chrome's recorder now leaves off the bottom ~87 px of the page: the page is made PAD taller, the camera
// draws the frame as if it were H tall, the caption sits PAD higher, and the cut crops the video to W×H)
const PAD = 96;
fs.mkdirSync(`${OUT}/raw`, { recursive: true });

// ---------------------------------------------------------------- in-page helpers
const HELPERS = () => {
  const style = document.createElement('style');
  style.textContent = `body > *:not(#c) { display: none !important; } #filmcap { display: block !important; position: fixed; left: 54px; bottom: 46px; z-index: 99;
    font: italic 34px "IM Fell English", Georgia, serif; color: #f3dfb5; text-shadow: 0 2px 8px #000, 0 0 2px #000; opacity: 0; transition: opacity 0.8s; max-width: 70vw; }
    #filmcap small { display: block; font: 21px "IM Fell English", Georgia, serif; font-style: normal; opacity: 0.85; margin-top: 6px; }`;
  document.head.appendChild(style);
  const cap = document.createElement('div'); cap.id = 'filmcap'; document.body.appendChild(cap);
  window.__cap = (t, sub) => { cap.innerHTML = t ? `${t}${sub ? `<small>${sub}</small>` : ''}` : ''; cap.style.opacity = t ? 1 : 0; };
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  const along = (K, u, key) => { const n = K.length - 1, f = u * n, i = Math.min(n - 1, Math.floor(f)), t = f - i; const P = (j) => K[Math.max(0, Math.min(n, j))][key]; return cr(P(i - 1), P(i), P(i + 1), P(i + 2), t); };
  window.__fly = (K, dur, hook) => new Promise((res) => {
    const t0 = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - t0) / 1000 / dur), u = t * t * (3 - 2 * t) * 0.6 + t * 0.4;
      const x = along(K, u, 'x'), y = along(K, u, 'y'), z = along(K, u, 'z'), lx = along(K, u, 'lx'), ly = along(K, u, 'ly'), lz = along(K, u, 'lz');
      game.debugCam = { x, y, z, yaw: Math.atan2(x - lx, z - lz), pitch: Math.atan2(ly - y, Math.hypot(lx - x, lz - z)) };
      game.player.pos.x = x; game.player.pos.z = z; // keep the world streaming around the camera
      if (hook) hook(t);
      if (t < 1) requestAnimationFrame(step); else res();
    };
    step();
  });
  window.__k = (x, y, z, lx, ly, lz) => ({ x, y, z, lx, ly, lz });
  window.__g = (x, z) => WG.groundAt(x, z);
  game.newGame(); game.ui.hide(); game.godMode = true;
  game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
};

// ---------------------------------------------------------------- the shots: setup runs in the page
// and returns { keys, dur, cap, sub, hook? } (hook: a function body run every frame with t in 0..1)
const SHOTS = {
  summer: [
    { name: 'land', setup: () => {
      const R = WG.W().rail, a = R[(R.length * 0.18) | 0], b = R[(R.length * 0.42) | 0]; game.env.time = 0.31;
      const ga = __g(a.x, a.z), gb = __g(b.x, b.z);
      return { cap: 'The lay of the land', sub: 'ridges and hollows, worn down by the water that runs off them', dur: 13, haze: 0.3, hook: 'game.env.time = 0.31 + t * 0.03;',
        keys: [__k(a.x - 260, ga + 190, a.z - 60, a.x + 120, ga, a.z + 160), __k((a.x + b.x) / 2 - 220, Math.max(ga, gb) + 170, (a.z + b.z) / 2 - 40, (a.x + b.x) / 2 + 200, Math.min(ga, gb), (a.z + b.z) / 2 + 200), __k(b.x - 200, gb + 160, b.z - 80, b.x + 260, gb, b.z + 160)] };
    } },
    { name: 'creek', setup: () => {
      const Wd = WG.W(); let best = null;
      Wd.rivers.forEach((r) => { const e = r[r.length - 1]; if (r.length > 90 && Math.abs(e.x) < 1700 && Math.abs(e.z) < 1700 && Math.max(...r.map((p) => p.w)) > 2.5 && (!best || r.length > best.length)) best = r; });
      const r = best, n = r.length, idx = [n - 90, n - 65, n - 40, n - 18, n - 1], P = idx.map((i) => r[Math.max(0, i)]);
      game.env.time = 0.42;
      return { cap: 'Water finds its way', sub: 'a creek gathering itself, swinging downstream to meet the river', dur: 13, hide: 40, haze: 0.6,
        keys: P.map((p, i) => { const q = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(q.x - p.x, q.z - p.z) || 1; return __k(p.x - (q.x - p.x) / l * 14, Math.max(p.lvl, __g(p.x, p.z)) + 16, p.z - (q.z - p.z) / l * 14, q.x + (q.x - p.x) / l * 10, q.lvl, q.z + (q.z - p.z) / l * 10); }) };
    } },
    { name: 'shoal', setup: () => {
      const Wd = WG.W(); let s = null; for (const r of Wd.rivers) for (let i = 0; i < r.length - 30; i++) if (r[i].shoal && !s && Math.abs(r[i].x) < 1700) s = { r, i };
      if (!s) return null; const { r, i } = s, a = r[Math.max(0, i - 40)], c = r[i + 8], b = r[Math.min(r.length - 1, i + 40)];
      game.env.time = 0.42;
      return { cap: 'A shoal on the big river', sub: 'where it crosses a hard ledge: ribs of bedrock breaking the water, white water in the slots between', dur: 11, hide: 30,
        keys: [__k(a.x + 25, a.lvl + 14, a.z + 25, c.x, c.lvl, c.z), __k(c.x + 22, c.lvl + 8, c.z + 22, b.x, b.lvl, b.z), __k(b.x + 30, b.lvl + 10, b.z + 30, b.x - 60, b.lvl, b.z - 60)] };
    } },
    { name: 'falls', setup: () => {
      const Wd = WG.W(), f = (Wd.falls || []).filter((q) => !q.dam && Math.abs(q.x) < 1700 && Math.abs(q.z) < 1700).sort((a, b) => (b.top - b.bottom) - (a.top - a.bottom))[0];
      if (!f) return null; game.env.time = 0.45;
      // the stream's direction there, from its own points
      let best = null; Wd.rivers.forEach((r) => r.forEach((p, i) => { const d = Math.hypot(p.x - f.x, p.z - f.z); if (i < r.length - 4 && (!best || d < best.d)) best = { d, r, i }; }));
      const a = best.r[Math.max(0, best.i - 3)], b = best.r[best.i + 4], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
      const mid = (f.top + f.bottom) / 2;
      return { cap: 'A waterfall', sub: 'off a sandstone ledge into the pool it has scoured, in a ring of cliff: all of it the ground itself', dur: 10, hide: 30,
        keys: [__k(f.x + dx * 30 - dz * 6, f.bottom + 5, f.z + dz * 30 + dx * 6, f.x, mid, f.z), __k(f.x + dx * 16 + dz * 5, f.bottom + 3, f.z + dz * 16 - dx * 5, f.x, mid, f.z)] };
    } },
    { name: 'cliffs', setup: () => {
      // the tallest rimrock face away from water and settlements, seen square on from across the hollow
      const Wd = WG.W(); let best = null, sd = 11; const R = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      for (let t = 0; t < 20000; t++) {
        const x = (R() * 2 - 1) * 1700, z = (R() * 2 - 1) * 1700; if (WG.rockAt(x, z, WG.height(x, z)) !== 0 || WG.nearestWaterDist(x, z) < 40 || Wd.sites.some((q) => Math.hypot(q.x - x, q.z - z) < 120)) continue;
        const a = R() * 6.283, rise = Math.abs(WG.height(x + Math.cos(a) * 6, z + Math.sin(a) * 6) - WG.height(x, z)); if (!best || rise > best.rise) best = { x, z, rise };
      }
      const { x, z } = best, H = (u, v) => WG.height(u, v), gx = H(x + 8, z) - H(x - 8, z), gz = H(x, z + 8) - H(x, z - 8), gl = Math.hypot(gx, gz) || 1, ux = gx / gl, uz = gz / gl, y = H(x, z);
      game.env.time = 0.38;
      return { cap: 'Rimrock', sub: 'a sandstone bed outcropping along the hillside: the strata themselves, weathered back into a cliff', dur: 11, hide: 150, haze: 0.35,
        keys: [__k(x - ux * 130 + uz * 50, y + 4, z - uz * 130 - ux * 50, x, y - 2, z), __k(x - ux * 85 - uz * 30, y + 2, z - uz * 85 + ux * 30, x, y - 2, z)] };
    } },
    { name: 'gorge', setup: () => {
      // up a slot gorge toward the fall that cut it
      const Wd = WG.W(), P = Wd.plunges || []; let best = null;
      for (const r of Wd.rivers) for (let i = 10; i < r.length - 30; i++) { const p = r[i]; if ((p.gorge || 0) < 0.7 || Math.abs(p.x) > 1700 || Math.abs(p.z) > 1700) continue; const near = P.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 70); if (near && (!best || p.gorge > best.g)) best = { r, i, g: p.gorge, P: near }; }
      if (!best) return null; const { r, i, P: pl } = best;
      let j = i; while (j + 1 < r.length && Math.hypot(r[j].x - pl.x, r[j].z - pl.z) < 70) j++;
      const a = r[Math.min(r.length - 1, j)], b = r[Math.max(0, i + ((j - i) >> 1))], c = r[i];
      game.env.time = 0.47;
      return { cap: 'A gorge', sub: 'below the falls the creek has cut a slot back through the caprock', dur: 11, hide: 24,
        keys: [__k(a.x, a.lvl + 2.6, a.z, pl.lx, pl.lvl + 4, pl.lz), __k(b.x, b.lvl + 2.4, b.z, pl.lx, pl.lvl + 4, pl.lz), __k(c.x, c.lvl + 2.4, c.z, pl.lx, pl.lvl + 5, pl.lz)] };
    } },
    { name: 'mill', setup: () => {
      const d = (WG.W().dams || []).find((q) => q.kind === 'mill') || (WG.W().dams || [])[0]; if (!d) return null;
      game.env.time = 0.5; const cx = d.mx ?? d.x, cz = d.mz ?? d.z, y = __g(cx, cz);
      const K = []; for (let k = 0; k <= 4; k++) { const a = k / 4 * 2.0 + 0.4; K.push(__k(cx + Math.cos(a) * 30, y + 11, cz + Math.sin(a) * 30, cx, y + 2, cz)); }
      return { cap: 'The gristmill', sub: 'a crib dam backs up the creek into a millpond; the flume turns the wheel', dur: 11, hide: 34, keys: K };
    } },
    { name: 'flood', setup: () => {
      const R = WG.W().rivers.reduce((b, r) => (Math.max(...r.map((p) => p.w)) > (b ? Math.max(...b.map((p) => p.w)) : 0) ? r : b), null), p = R[(R.length * 0.62) | 0], q = R[(R.length * 0.62 + 40) | 0];
      game.env.time = 0.48; game.env.setWeatherTarget('rain'); Object.assign(game.env.weather, game.env.target); Object.assign(WG.W().flood, { fast: 0, slow: 0, surge: 0 });
      const l = Math.hypot(q.x - p.x, q.z - p.z) || 1, nx = -(q.z - p.z) / l, nz = (q.x - p.x) / l;
      return { cap: 'The river comes up', sub: 'days of rain: the creeks flash first; the big river swells late and spreads over its bottomland', dur: 14, hide: 90, haze: 0.3,
        hook: 'const F = WG.W().flood; F.fast = Math.min(1.3, t * 1.6); F.slow = Math.min(1.15, t * 1.3); game.env.rainAccum = 3;',
        keys: [__k(p.x + nx * 75, p.lvl + 16, p.z + nz * 75, p.x - nx * 20, p.lvl, p.z - nz * 20), __k(q.x + nx * 60, p.lvl + 13, q.z + nz * 60, q.x - nx * 30, q.lvl, q.z - nz * 30)] };
    } },
    { name: 'storm', setup: () => {
      const Wd = WG.W(); let bk = 0; for (let k = 0; k < Wd.H.length; k += 7) { const x = -2048 + (k % 512 + 0.5) * 8, z = -2048 + (Math.floor(k / 512) + 0.5) * 8; if (Math.abs(x) < 1600 && Math.abs(z) < 1600 && Wd.H[k] > Wd.H[bk]) bk = k; }
      const x = -2048 + (bk % 512 + 0.5) * 8, z = -2048 + (Math.floor(bk / 512) + 0.5) * 8, y = __g(x, z);
      game.env.time = 0.6; game.env.setWeatherTarget('storm'); Object.assign(game.env.weather, game.env.target);
      window.__nextStrike = 0;
      return { cap: 'A thunderstorm on the ridges', sub: 'lightning finds the high ground', dur: 12, haze: 0.15, hide: 50,
        hook: 'if (t > window.__nextStrike) { window.__nextStrike = t + 0.08 + Math.random() * 0.08; game.env.strike(game.player); }',
        keys: [__k(x - 80, y + 22, z - 80, x, y + 5, z), __k(x - 70, y + 26, z + 40, x + 30, y + 5, z)] };
    } },
  ],
  fire: [
    { name: 'fire', setup: () => {
      const Wd = WG.W(); let best = null;
      for (let t = 0; t < 600; t++) { const x = (Math.random() * 2 - 1) * 1500, z = (Math.random() * 2 - 1) * 1500, k = WG.cellIndex(x, z); if (Wd.tpi[k] > 5 && Wd.moist[k] < 0.45 && WG.forestDensity(x, z) > 0.5 && !WG.waterAt(x, z) && (!best || Wd.tpi[k] > best.t)) best = { x, z, t: Wd.tpi[k] }; }
      const { x, z } = best, y = __g(x, z);
      game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target, { wind: 0.6 });
      game.fire.moisture = () => 0.05; // a drought
      window.__fire = { x, z }; window.__lit = 0;
      game.env.time = 0.72;
      return { cap: 'Fire on a dry ridge', sub: 'it runs upslope and with the wind through the oak litter; its smoke climbs in a column and leans downwind', dur: 13, hide: 45, haze: 0.2,
        hook: 'if (!window.__lit) { window.__lit = 1; game.fire.ignite(window.__fire.x, window.__fire.z, true); for (let i = 0; i < 40; i++) game.fire.update(0.5); } for (let i = 0; i < 4; i++) game.fire.update(0.25);',
        keys: [__k(x + 55, y + 26, z + 40, x, y, z), __k(x - 25, y + 30, z + 60, x, y, z), __k(x - 60, y + 28, z + 5, x, y, z)] };
    } },
    { name: 'deer', setup: () => {
      const Wd = WG.W(); let m = null; for (let k = 0; k < Wd.open.length; k += 13) if (Wd.open[k] > 180) { const x = -2048 + (k % 512 + 0.5) * 8, z = -2048 + (Math.floor(k / 512) + 0.5) * 8; if (Math.abs(x) < 1600 && Math.abs(z) < 1600 && !WG.waterAt(x, z) && WG.nearestWaterDist(x, z) > 12) { m = { x, z }; break; } }
      if (!m) return null;
      game.env.time = 0.31; game.player.spawn(m.x, m.z, 0);
      // a summer herd held in place, alive: does with spotted fawns feeding and looking up, a buck in velvet
      const y = __g(m.x, m.z), a0 = 0.8, fx = Math.sin(a0), fz = Math.cos(a0), rx = Math.cos(a0), rz = -Math.sin(a0);
      const cast = [['doe', 'graze', 0, 0, 0.3], ['fawn', 'alert', 1.4, 1.1, 0.9], ['doe', 'alert', -2.2, 2.4, 2.6], ['fawn', 'graze', 2.6, -0.7, -0.5], ['buck', 'alert', -3.6, -1.4, 2.2]];
      const list = cast.map(([what, state, r, f, dy]) => ({ what, state, x: m.x + rx * r + fx * f, z: m.z + rz * r + fz * f, yaw: a0 + Math.PI + dy }));
      const F = game.fauna; F.reset(); F.herdT = F.turkeyT = 1e9;
      F.update = (dt) => { F.stage(list.map((o) => ({ ...o })), dt); F.updateBirds(dt); };
      let bestA = 0, bestH = 1e9; for (let a = 0; a < 12; a++) { const ux = Math.cos(a / 12 * 6.283), uz = Math.sin(a / 12 * 6.283); let mh = -1e9; for (let d = 3; d <= 15; d += 3) mh = Math.max(mh, __g(m.x + ux * d, m.z + uz * d)); if (mh < bestH) { bestH = mh; bestA = a / 12 * 6.283; } }
      const cy = Math.max(bestH, y) + 1.4;
      window.__px = m.x + 70; window.__pz = m.z + 60;
      return { cap: 'Deer in the early light', sub: 'does with spotted fawns at the edges in summer; a buck still in velvet; they bed in the thick stuff at midday and come down to the water at dusk', dur: 12, hide: 12,
        keys: [__k(m.x + Math.cos(bestA) * 8.5, cy + 0.3, m.z + Math.sin(bestA) * 8.5, m.x, y + 0.7, m.z), __k(m.x + Math.cos(bestA + 0.8) * 5.5, cy - 0.2, m.z + Math.sin(bestA + 0.8) * 5.5, m.x, y + 0.6, m.z)] };
    } },
  ],
  places: [
    { name: 'homestead', setup: () => {
      const s = WG.W().sites.filter((q) => q.kind === 'homestead' && Math.abs(q.x) < 1700 && Math.abs(q.z) < 1700)[0]; if (!s) return null;
      game.env.time = 0.74; const y = __g(s.x, s.z);
      const K = []; for (let k = 0; k <= 3; k++) { const a = k / 3 * 1.6 + 2.0; K.push(__k(s.x + Math.cos(a) * 34, y + 12, s.z + Math.sin(a) * 34, s.x, y + 2, s.z)); }
      return { cap: 'A homeplace', sub: 'cabin, barn and springhouse on their own levelled ground; stone piers make up the slope', dur: 11, hide: 34, keys: K };
    } },
    { name: 'coalcamp', setup: () => {
      const s = WG.W().sites.find((q) => q.kind === 'ghosttown'); if (!s) return null;
      game.env.time = 0.4; const y = __g(s.x, s.z);
      return { cap: 'An abandoned coal camp', sub: 'company houses in rows, the woods coming back between them', dur: 10, hide: 60,
        keys: [__k(s.x - 90, y + 40, s.z - 60, s.x, y, s.z), __k(s.x - 40, y + 28, s.z - 85, s.x + 20, y, s.z)] };
    } },
    { name: 'rail', setup: () => {
      const R = WG.W().rail, t = WG.W().sites.find((q) => q.kind === 'town'); let si = 0, sd = 1e9; R.forEach((p, i) => { const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < sd) { sd = d; si = i; } });
      let ti = -1, tv = 0; for (let i = 10; i < R.length - 10; i++) { const o = R[i].h - WG.height(R[i].x, R[i].z); if (o > tv) { tv = o; ti = i; } }
      game.env.time = 0.77;
      const side = (p, q, o) => { const l = Math.hypot(q.x - p.x, q.z - p.z) || 1; return { x: p.x - (q.z - p.z) / l * o, z: p.z + (q.x - p.x) / l * o }; };
      const b = R[ti], a = R[Math.max(0, ti - 14)], s1 = side(a, b, 26), s2 = side(b, R[Math.min(R.length - 1, ti + 6)], 30);
      return { cap: 'The way out', sub: 'the railroad up the valley, on trestles over the hollows', dur: 9, hide: 40,
        keys: [__k(s1.x, b.h + 6, s1.z, b.x, b.h - 3, b.z), __k(s2.x, b.h + 4, s2.z, b.x, b.h - 3, b.z)] };
    } },
    { name: 'depot', setup: () => {
      const R = WG.W().rail, t = WG.W().sites.find((q) => q.kind === 'town'); let si = 0, sd = 1e9; R.forEach((p, i) => { const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < sd) { sd = d; si = i; } });
      game.env.time = 0.8; const a = R[Math.max(0, si - 10)], c = R[si], l = Math.hypot(c.x - a.x, c.z - a.z) || 1, tx = (c.x - a.x) / l, tz = (c.z - a.z) / l;
      return { cap: 'The flag stop at Tolliver’s Gap', sub: 'wave down the next train from the platform', dur: 10, hide: 30,
        keys: [__k(c.x - tx * 40 + tz * 14, c.h + 6, c.z - tz * 40 - tx * 14, c.x, c.h + 2, c.z), __k(c.x - tx * 14 + tz * 20, c.h + 4, c.z - tz * 14 - tx * 20, c.x - tz * 6, c.h + 2, c.z + tx * 6)] };
    } },
  ],
  tunnel: [
    { name: 'tunnel', setup: () => {
      // along the track into a tunnel the route paid for rather than go round (on the world that has one)
      const Wd = WG.W(), R = Wd.rail, T = (Wd.tunnels || [])[0]; if (!T) return null;
      const i0 = Math.max(0, T.i0 - 9), i1 = Math.min(R.length - 1, T.i1 + 3), K = [];
      for (let k = 0; k <= 5; k++) { const i = Math.round(i0 + (i1 - i0) * k / 5), p = R[i], q = R[Math.min(R.length - 1, i + 3)]; K.push(__k(p.x, p.h + 2.6, p.z, q.x, q.h + 2.2, q.z)); }
      game.env.time = 0.42;
      return { cap: 'A tunnel', sub: 'the line was routed by its cost: through this spur in a tunnel, cheaper than the long way round', dur: 12, hide: 14, keys: K };
    } },
  ],
  history: [
    { name: 'mine', setup: () => {
      const m = WG.W().mines?.[0]; if (!m) return null;
      game.env.time = 0.4;
      const P = (u, v, up) => [m.x + m.ux * u - m.uz * v, m.z + m.uz * u + m.ux * v, up];
      const K = [[26, 9, 6], [16, 5, 3.6], [9, 2, 2.2]].map(([u, v, up]) => { const [x, z] = P(u, v); return __k(x, Math.max(__g(x, z), m.y) + up, z, m.x, m.y + 0.9, m.z); });
      return { cap: 'A worked-out drift mine', sub: 'driven into the coal under the sandstone: the bench cut back to a highwall, the gob dumped off its end, the timbers giving way', dur: 12, hide: 10, keys: K };
    } },
    { name: 'minewater', setup: () => {
      const m = (WG.W().mines || []).find((q) => q.join); if (!m) return null;
      const r = WG.W().rivers[m.join.ri], i0 = Math.min(r.length - 80, m.join.i + 8);
      game.env.time = 0.42;
      const K = [0, 25, 50, 75].map((k) => { const p = r[Math.min(r.length - 2, i0 + k)], q = r[Math.min(r.length - 1, i0 + k + 3)], ux = q.x - p.x, uz = q.z - p.z, l = Math.hypot(ux, uz) || 1; const x = p.x - uz / l * (p.w + 6) - ux / l * 8, z = p.z + ux / l * (p.w + 6) - uz / l * 8; return __k(x, __g(x, z) + 3.2, z, p.x + ux / l * 6, p.lvl, p.z + uz / l * 6); });
      return { cap: 'Mine water', sub: 'iron out of the old workings: the runnel off the gob and the creek below it run orange until enough clean water joins them', dur: 12, hide: 14, keys: K };
    } },
    { name: 'oldfield', setup: () => {
      const s = WG.W().sites.filter((q) => q.kind === 'homestead' && q.age > 0.6 && q.age < 0.8 && Math.abs(q.x) < 1800 && Math.abs(q.z) < 1800)[0]; if (!s) return null;
      game.env.time = 0.38; const y = __g(s.x, s.z);
      const K = []; for (let k = 0; k <= 3; k++) { const a = k / 3 * 1.4 + 0.6; K.push(__k(s.x + Math.cos(a) * 62, y + 14 - k * 2, s.z + Math.sin(a) * 62, s.x, y + 1, s.z)); }
      return { cap: 'An old field going back to woods', sub: 'broomsedge and blackberry, then red cedar and sumac, then poplar poles; the orchard down to a few apple trees, the wire fallen', dur: 12, hide: 30, keys: K };
    } },
    { name: 'treefall', setup: () => {
      const s = WG.W().sites.filter((q) => q.kind === 'homestead' && Math.abs(q.x) < 1800 && Math.abs(q.z) < 1800)[1]; if (!s) return null;
      game.env.time = 0.43; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.env.weather.wind = 1.1; game.aftermath.stormT = 1e9;
      const a = 0.9, tx = s.x + Math.cos(a) * 66, tz = s.z + Math.sin(a) * 66, cx = s.x + Math.cos(a) * 42 + Math.sin(a) * 6, cz = s.z + Math.sin(a) * 42 - Math.cos(a) * 6, y = __g(tx, tz);
      window.__fell = { tx, tz, done: false, dir: [Math.sin(a), -Math.cos(a)] };
      return { cap: 'Wind', sub: 'in a gale a tree goes over now and then, a dead one most often; it stays where it falls', dur: 11, hide: 8,
        hook: 'const F = window.__fell; if (!F.done && t > 0.1) { F.done = true; const C = game.camera.position, fw = new C.constructor(); game.camera.getWorldDirection(fw); let best = null, bs = 1e9; for (const c of game.chunks.chunks.values()) { if (c.state !== "ready" || !c.data?.inst) continue; for (const ty of ["snag", "chestnut", "oak", "poplar", "maple", "beech", "hemlock", "whitepine", "pitchpine", "oak_o", "poplar_o", "maple_o", "birch", "sycamore"]) { const it = c.data.inst[ty]; if (!it) continue; for (let i = 0; i < it.m.length / 16; i++) { const o = i * 16; if (!it.m[o + 15]) continue; const x = it.m[o + 12], z = it.m[o + 14], dx = x - C.x, dz = z - C.z, d = Math.hypot(dx, dz); if (d < 12 || d > 32 || (dx * fw.x + dz * fw.z) / d < 0.93) continue; let n = 0; for (let k = 2; k < d - 1.5; k += 1) game.colliders.query(C.x + dx / d * k, C.z + dz / d * k, 0.6, (q) => { if (q.kind === 0) n++; }); const sc = n * 10 + d - (ty === "snag" || ty === "chestnut" ? 6 : 0); if (sc < bs) { bs = sc; best = { c, t: ty, i, x, z, y: it.m[o + 13] }; } } } } if (best) { const dx = best.x - C.x, dz = best.z - C.z, d = Math.hypot(dx, dz); game.aftermath.blowDown(best, [-dz / d, dx / d]); } }',
        keys: [__k(cx, __g(cx, cz) + 2.6, cz, tx, y + 5, tz), __k(cx + Math.cos(a) * 4, __g(cx, cz) + 2.4, cz + Math.sin(a) * 4, tx, y + 2, tz)] };
    } },
  ],
  autumn: [
    { name: 'autumn', setup: () => {
      const R = WG.W().rail, a = R[(R.length * 0.6) | 0]; game.env.time = 0.36; const y = __g(a.x, a.z);
      return { cap: 'Autumn', sub: 'the coves go gold and red first; the oaks on the dry ridges hold their colour late', dur: 11, haze: 0.35,
        keys: [__k(a.x - 200, y + 120, a.z - 120, a.x + 160, y - 20, a.z + 160), __k(a.x + 40, y + 100, a.z - 200, a.x + 300, y - 20, a.z + 80)] };
    } },
  ],
  winter: [
    { name: 'winter', setup: () => {
      const d = (WG.W().dams || [])[0], s = d || WG.W().sites[0]; game.env.time = 0.45; const y = __g(s.x, s.z);
      return { cap: 'Winter', sub: 'snow lingers on the north slopes; the ponds ice over, and the fast water stays open', dur: 11, hide: 50, haze: 0.5,
        keys: [__k(s.x - 110, y + 60, s.z - 80, s.x, y, s.z), __k(s.x - 55, y + 28, s.z - 40, s.x, y, s.z)] };
    } },
    { name: 'snownight', setup: () => {
      const s = WG.W().sites.find((q) => q.kind === 'start'); game.env.time = 0.1; game.env.setWeatherTarget('blizzard'); Object.assign(game.env.weather, game.env.target);
      game.player.torchLit = true; const y = __g(s.x, s.z);
      return { cap: 'A winter night', sub: 'snow falling through the light of the fire', dur: 9,
        keys: [__k(s.x + 6, y + 1.8, s.z + 6, s.x - 20, y + 1.2, s.z - 20), __k(s.x + 2, y + 1.7, s.z + 2, s.x - 24, y + 1.0, s.z - 16)] };
    } },
  ],
};

// ---------------------------------------------------------------- record
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const segs = [];
// [group, season, seed]: the tunnel is filmed on a world whose line needs one
const groups = [['summer', 'summer'], ['fire', 'summer'], ['places', 'summer'], ['history', 'summer'], ['tunnel', 'summer', 2002], ['autumn', 'autumn'], ['winter', 'winter']];
const ONLY = E.GROUPS ? E.GROUPS.split(',') : null;
for (const [group, season, gseed] of groups) {
  if (ONLY && !ONLY.includes(group) && fs.existsSync(`${OUT}/raw/segs-${group}.json`)) { segs.push(...JSON.parse(fs.readFileSync(`${OUT}/raw/segs-${group}.json`, 'utf8'))); continue; }
  const gsegs = [];
  const ctx = await browser.newContext({ viewport: { width: W, height: H + PAD }, recordVideo: { dir: `${OUT}/raw`, size: { width: W, height: H + PAD } } });
  const page = await ctx.newPage(), t0 = Date.now();
  page.on('pageerror', (e) => console.log('PAGEERROR', group, e.message));
  await page.goto(`http://localhost:5199/?seed=${gseed || SEED}&season=${season}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  await page.evaluate(HELPERS);
  await page.evaluate(([W, H, PAD]) => { game.camera.aspect = W / H; game.camera.setViewOffset(W, H, 0, 0, W, H + PAD); const c = document.getElementById('filmcap'); if (c) c.style.setProperty('bottom', 46 + PAD + 'px', 'important'); }, [W, H, PAD]);
  for (const shot of SHOTS[group]) {
    const s = await page.evaluate(shot.setup).catch((e) => { console.log('setup failed', shot.name, e.message); return null; });
    if (!s) { console.log('skip', shot.name); continue; }
    // off camera: put the camera at the first key, let the world stream in and settle
    await page.evaluate((k) => { game.player.spawn(window.__px ?? k.x, window.__pz ?? k.z, 0); window.__px = undefined; window.__pz = undefined; game.debugCam = { x: k.x, y: k.y, z: k.z, yaw: Math.atan2(k.x - k.lx, k.z - k.lz), pitch: Math.atan2(k.ly - k.y, Math.hypot(k.lx - k.x, k.lz - k.z)) }; }, s.keys[0]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.97 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.evaluate(([hide, haze]) => { __G.uHideR.value = hide || 0; game.filmHaze = haze ?? 0.7; }, [s.hide, s.haze]);
    await page.waitForTimeout(400);
    await page.evaluate(([c, sub]) => __cap(c, sub), [s.cap, s.sub]);
    const a = (Date.now() - t0) / 1000;
    await page.evaluate(([keys, dur, hook]) => __fly(keys, dur, hook ? new Function('t', hook) : null), [s.keys, s.dur, s.hook || null]);
    // (a page that stalls after the flight - the last frame held for minutes - must not pad the cut: the
    // flight takes dur seconds, so the shot ends there at the latest)
    const b = Math.min((Date.now() - t0) / 1000, a + s.dur + 0.6);
    await page.evaluate(() => { __cap(''); __G.uHideR.value = 0; });
    gsegs.push({ group, name: shot.name, a: a + 0.15, b: b - 0.1 });
    console.log('shot', group, shot.name, a.toFixed(1), b.toFixed(1));
  }
  await ctx.close();
  const vid = await page.video().path();
  fs.renameSync(vid, `${OUT}/raw/${group}.webm`);
  fs.writeFileSync(`${OUT}/raw/segs-${group}.json`, JSON.stringify(gsegs));
  segs.push(...gsegs);
}
// (the groups in film order)
segs.sort((p, q) => groups.findIndex((g) => g[0] === p.group) - groups.findIndex((g) => g[0] === q.group) || p.a - q.a);
await browser.close();

// ---------------------------------------------------------------- cut and join
const parts = [];
segs.forEach((s, i) => {
  const out = `${OUT}/raw/seg${String(i).padStart(2, '0')}.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', s.a.toFixed(2), '-to', s.b.toFixed(2), '-i', `${OUT}/raw/${s.group}.webm`, '-vf', `crop=${W}:${H}:0:0,` + 'fade=t=in:st=0:d=0.5,fade=t=out:st=' + Math.max(0, s.b - s.a - 0.6).toFixed(2) + ':d=0.6,format=yuv420p', '-r', '30', '-c:v', 'libx264', '-crf', '27', '-preset', 'slow', out]);
  parts.push(out);
});
fs.writeFileSync(`${OUT}/raw/list.txt`, parts.map((p) => `file '${p.startsWith('/') ? p : process.cwd() + '/' + p}'`).join('\n')); // (concat reads paths relative to the list, so absolute)
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${OUT}/raw/list.txt`, '-c', 'copy', '-movflags', '+faststart', `${OUT}/holler-systems.mp4`]);
console.log('film', `${OUT}/holler-systems.mp4`, segs.length, 'shots');
