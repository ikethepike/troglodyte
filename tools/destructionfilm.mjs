// A film of the buildings: how they are built, how the years have left them, and what brings them down — a
// tree, a fire built on a floor, a gale, a flood, the hillside. Each shot is set up off camera, then the
// event is set going and the camera flies while the page is recorded; ffmpeg cuts out the waits and joins.
//   PORT=5311 OUT=dir node tools/destructionfilm.mjs   → dir/holler-buildings.mp4   (ONLY=tree,fire: some shots)
import { launch } from './_launch.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const E = process.env, OUT = E.OUT || '.', W = 1280, H = 720, PAD = 96, ONLY = E.ONLY ? E.ONLY.split(',') : null;
fs.mkdirSync(`${OUT}/raw`, { recursive: true });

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
      const t = Math.min(1, (performance.now() - t0) / 1000 / dur), u = K.length > 1 ? t * t * (3 - 2 * t) * 0.5 + t * 0.5 : 0;
      const k = K.length > 1 ? { x: along(K, u, 'x'), y: along(K, u, 'y'), z: along(K, u, 'z'), lx: along(K, u, 'lx'), ly: along(K, u, 'ly'), lz: along(K, u, 'lz') } : K[0];
      game.debugCam = { x: k.x, y: k.y, z: k.z, yaw: Math.atan2(k.x - k.lx, k.z - k.lz), pitch: Math.atan2(k.ly - k.y, Math.hypot(k.lx - k.x, k.lz - k.z)) };
      if (!window.__keepPlayer) { game.player.pos.x = k.x + 40; game.player.pos.z = k.z + 40; }
      if (hook) hook(t);
      if (t < 1) requestAnimationFrame(step); else res();
    };
    step();
  });
  window.__k = (x, y, z, lx, ly, lz) => ({ x, y, z, lx, ly, lz });
  window.__g = (x, z) => WG.groundAt(x, z);
  // a camera round a point: at bearing a (radians), distance d, height h over the point's ground, looking at it
  window.__orbit = (c, a, d, h, ly = 1.5) => { const x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d; return __k(x, Math.max(__g(x, z) + 1.6, c.y + h), z, c.x, c.y + ly, c.z); };
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.4;
  game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  window.__hideTrees = (on) => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel|sapling|cedar|sumac/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry) && o.count > 1) o.visible = !on; }); }; // (a tree coming down is drawn on its own, count 1: it stays)
};

// the houses by what they are (in the page)
const PICK = () => {
  window.__houses = () => game.structures.list.filter((S) => S.age && !S.burned && (S.prepare(), S.rooms.some((R) => R.on && R.cover > 0.9)));
  window.__withStone = (S) => S.members.some((m) => m.kind === 'chimney' && m.mat === 'stone');
};

const SHOTS = {
  a: [
    { name: 'built', setup: () => {
      const L = __houses().filter(__withStone).sort((a, b) => a.age.decay - b.age.decay), S = L[0], c = S.center; game.env.time = 0.36; window.__S = S;
      return { cap: 'Built the way they were built', sub: 'hewn logs notched at the corners, daub in the chinks, a fieldstone chimney, shakes laid in courses', dur: 14, trees: true,
        keys: [__orbit(c, 0.3, 14, 2.5), __orbit(c, 0.9, 11, 1.2), __orbit(c, 1.6, 9, 1.0)] };
    } },
    { name: 'inside', setup: () => {
      const S = window.__S, R = S.rooms.find((q) => q.on && q.cover > 0.9).f, fl = game.inside(game.floors, R.x, R.z), y = (fl ? fl.y : __g(R.x, R.z)) + 1.55; game.env.time = 0.38;
      const a = __k(R.x + R.ca * R.hx * 0.7, y, R.z - R.sa * R.hx * 0.7, R.x - R.ca * R.hx, y - 0.3, R.z + R.sa * R.hx), b = __k(R.x - R.ca * R.hx * 0.3 + R.sa * R.hz * 0.4, y + 0.1, R.z + R.sa * R.hx * 0.3 + R.ca * R.hz * 0.4, R.x + R.ca * R.hx, y + 0.2, R.z - R.sa * R.hx);
      return { cap: 'Inside, shut', sub: 'wall boards and daub against the light; a loft, a bed, the firebox open to the room', dur: 10, keys: [a, b] };
    } },
    { name: 'years', setup: () => {
      const s = WG.W().sites.find((q) => q.kind === 'ghosttown'), c = { x: s.x, y: s.h, z: s.z }; game.env.time = 0.42;
      return { cap: 'The years since anyone kept them', sub: 'lived through member by member: the roofs go first, then what they kept dry', dur: 14, trees: false,
        keys: [__orbit(c, 0.2, 60, 18, 0), __orbit(c, 0.7, 45, 10, 0), __orbit(c, 1.3, 35, 6, 0)] };
    } },
    { name: 'tree', setup: async () => {
      const hs = WG.W().sites.filter((q) => q.kind === 'homestead' || q.kind === 'shack'); const cands = [];
      // (a house still standing, most of it: a tree on a heap shows nothing)
      const sound = (X) => X.members.filter((m) => m.state === 0).length / X.members.length;
      for (const q of hs) { let T = null; game.structures.near(q.x, q.z, 12, (X) => { X.prepare(); if (X.rooms.some((R) => R.on && R.cover > 0.9) && !X.burned && sound(X) > 0.75 && (!T || X.members.length > T.members.length)) T = X; }); if (T) cands.push(T); }
      cands.sort((a, b) => sound(b) - sound(a));
      for (const S of cands) {
        const c = S.center; game.player.spawn(c.x + 3, c.z + 3, 0); game.debugCam = { x: c.x, y: c.y + 30, z: c.z, yaw: 0, pitch: -1.2 };
        await new Promise((r) => setTimeout(r, 5000));
        let best = null;
        for (const ch of game.chunks.chunks.values()) { if (ch.state !== 'ready' || !ch.data?.inst) continue; for (const [t, it] of Object.entries(ch.data.inst)) { if (!/^(oak|maple|poplar)(_o)?$/.test(t) || !it.m) continue; for (let i = 0; i < it.m.length / 16; i++) { const o = i * 16; if (it.m[o + 15] === 0) continue; const x = it.m[o + 12], z = it.m[o + 14], d = Math.hypot(x - c.x, z - c.z), sc = Math.hypot(it.m[o], it.m[o + 2]); if (d < 5 || d > 9 * sc - 2) continue; const sco = sc * 2 - d * 0.1; if (!best || sco > best.s) best = { s: sco, T: { c: ch, t, i, x, z, y: it.m[o + 13] } }; } } }
        if (!best) continue;
        const dx = c.x - best.T.x, dz = c.z - best.T.z, l = Math.hypot(dx, dz), a = Math.atan2(dx, dz); window.__treeB = best; window.__treeD = [dx / l, dz / l];
        window.__fell = () => game.aftermath.blowDown(window.__treeB.T, window.__treeD);
        game.env.time = 0.44; game.env.weather.wind = 0.9;
        // (from beyond the house and to one side: the tree comes down toward you, onto the roof)
        return { cap: 'A storm brings the old yard tree down', sub: 'it gathers speed as it tips; what its swing and its weight can break, breaks, and the house comes down under it', dur: 13, trees: false,
          keys: [__orbit(c, a + 0.9, 14, 6, 1.5), __orbit(c, a + 1.0, 13, 5.5, 1.5)], start: 'window.__fell();', at: 1.8 };
      }
      return null;
    } },
    { name: 'fire', setup: () => {
      const L = __houses().filter(__withStone).sort((a, b) => a.age.decay - b.age.decay), S = L[1] || L[0], R = S.rooms.find((q) => q.on && q.cover > 0.9).f; window.__F = S;
      const fl = game.floors.filter((q) => game.inside([q], R.x, R.z)).sort((a, b) => a.y - b.y)[0], y = fl ? fl.y : __g(R.x, R.z); game.env.time = 0.40;
      window.__keepPlayer = true; game.player.pos.set(R.x + R.ca * 0.7, y, R.z - R.sa * 0.7); game.player.yaw = Math.atan2(R.sa, -R.ca); game.player.pitch = -0.25;
      game.inv.add('sticks', 12); game.inv.add('tinder', 3); game.inv.add('matches', 5); game.inv.add('stone', 6); game.houseFire.speed = 7;
      const e = y + 1.6, a = __k(R.x + R.ca * (R.hx - 0.3), e, R.z - R.sa * (R.hx - 0.3), R.x - R.ca * R.hx, e - 0.6, R.z + R.sa * R.hx);
      return { cap: 'A fire built on the floor', sub: 'no flue: the smoke climbs to the ceiling and comes down the walls, and the boards under it take the heat', dur: 14, keys: [a, { ...a, y: e - 0.1 }], start: 'game.craft("campfire");', at: 0.5 };
    } },
    { name: 'burn', setup: () => {
      const S = window.__F, c = S.center; window.__keepPlayer = false; game.houseFire.speed = 6; game.env.time = 0.43;
      return { cap: 'The house goes', sub: 'member by member, climbing what touches what, charring it and bringing it down; the chimney stands', dur: 22, trees: true,
        keys: [__orbit(c, 2.2, 18, 3, 2), __orbit(c, 2.6, 15, 2.5, 2), __orbit(c, 3.1, 17, 4, 2)] };
    } },
    { name: 'gale', setup: () => {
      const L = __houses().filter((S) => S.members.filter((m) => m.state === 0 && m.kind === 'roofing' && m.cond < 0.55).length > 8).sort((a, b) => b.age.decay - a.age.decay), S = L[0]; if (!S) return null;
      const c = S.center; window.__G2 = S; game.env.time = 0.47;
      return { cap: 'A gale', sub: 'the loose shakes and rusted tin come off the old roofs and go downwind', dur: 12, trees: true, keys: [__orbit(c, 0.5, 18, 8, 2), __orbit(c, 0.8, 16, 7, 2)],
        start: 'game.env.weather.wind = 1; game.env.target.wind = 1; window.__galeT = setInterval(() => game.weathering.gale(1.2), 700);', at: 0.5, end: 'clearInterval(window.__galeT);' };
    } },
    { name: 'flood', setup: () => {
      const B = (WG.W().roadBridges || []).map((B) => ({ B, w: WG.waterAt(B.x, B.z) })).filter((q) => q.w && q.B.kind !== 'girder' && q.B.kind !== 'pony').sort((a, b) => (a.B.deck - a.w.level) - (b.B.deck - b.w.level))[0]; if (!B) return null;
      let S = null; game.structures.near(B.B.x, B.B.z, 3, (T) => { if (!S || T.radius < S.radius) S = T; }); const c = S.center; window.__BR = S; game.env.time = 0.45;
      const r = WG.riverRaw(c.x, c.z), ri = r.ri, along = WG.W().rivers[ri][r.i].along;
      window.__surge = { ri, a0: Math.max(0, along - 150), amp: 4.5 };
      return { cap: 'The creek comes down', sub: 'a slide dam has broken upstream: the water works the deck loose, plank by plank, and takes it', dur: 18, trees: false,
        keys: [__orbit(c, 1.35, 17, 3, 0), __orbit(c, 1.45, 15, 2.6, 0)],
        start: 'const Q = window.__surge, t0 = performance.now(); window.__sg = setInterval(() => { const t = (performance.now() - t0) / 1000, front = Q.a0 + 70 * t, A = Q.amp * (1 - Math.min(1, Math.max(0, (t - 12) / 8))); if (t > 22) { WG.setSurge(null); G.uSurge.value.set(-9, 0, 0, 0); } else { WG.setSurge({ ri: Q.ri, a0: Q.a0, a1: front, amp: A, L: 600 }); G.uSurge.value.set(Q.ri, Q.a0, front, A); G.uSurgeL.value = 600; } }, 50);', at: 0.5 };
    } },
  ],
  b: [
    { name: 'slide', setup: () => {
      const k = WG.W().slideSites.findIndex((q) => q.hits?.build); if (k < 0) return null;
      const Q = WG.W().slideSites[k], tx = Q.x + Q.ux * (Q.Ls + Q.Ld * 0.6), tz = Q.z + Q.uz * (Q.Ls + Q.Ld * 0.6);
      let S = null, bd = 1e9; for (const T of game.structures.list) { const c = T.center, d = Math.hypot(c.x - tx, c.z - tz); if (d < bd && T.members.length > 150) { bd = d; S = T; } }
      const c = S.center, side = Math.atan2(Q.ux, Q.uz) + Math.PI / 2; window.__slideK = k; game.env.time = 0.44;
      return { cap: 'The hill lets go', sub: 'what the toe comes up over is buried where it stands; what it strikes goes down the slope with it', dur: 18, trees: false,
        keys: [__orbit(c, side, 32, 15, 0), __orbit(c, side + 0.15, 29, 13, 0)], start: 'game.slides.go(window.__slideK);', at: 1 };
    } },
  ],
};
const groups = [['a', 9009], ['b', 777]];
const browser = await launch();
const segs = [];
for (const [group, seed] of groups) {
  const shots = SHOTS[group].filter((s) => !ONLY || ONLY.includes(s.name));
  if (!shots.length) continue;
  const ctx = await browser.newContext({ viewport: { width: W, height: H + PAD }, recordVideo: { dir: `${OUT}/raw`, size: { width: W, height: H + PAD } } });
  const page = await ctx.newPage();
  const t0 = Date.now(); // (the recording starts with the page: cut times are measured from here)
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${seed}&season=autumn`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 150000 });
  await page.evaluate(HELPERS); await page.evaluate(PICK);
  await page.evaluate(([W, H, PAD]) => { game.camera.aspect = W / H; game.camera.setViewOffset(W, H, 0, 0, W, H + PAD); const c = document.getElementById('filmcap'); if (c) c.style.setProperty('bottom', 46 + PAD + 'px', 'important'); }, [W, H, PAD]);
  const gsegs = [];
  for (const shot of shots) {
    const s = await page.evaluate(shot.setup).catch((e) => { console.log('setup failed', shot.name, e.message); return null; });
    if (!s) { console.log('skip', shot.name); continue; }
    await page.evaluate((k) => { if (!window.__keepPlayer) game.player.spawn(k.x + 40, k.z + 40, 0); game.debugCam = { x: k.x, y: k.y, z: k.z, yaw: Math.atan2(k.x - k.lx, k.z - k.lz), pitch: Math.atan2(k.ly - k.y, Math.hypot(k.lx - k.x, k.lz - k.z)) }; }, s.keys[0]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.97 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.evaluate((tr) => __hideTrees(!tr), s.trees ?? true);
    await page.waitForTimeout(300);
    await page.evaluate(([c, sub]) => __cap(c, sub), [s.cap, s.sub]);
    const a = (Date.now() - t0) / 1000;
    if (s.start) setTimeout(() => page.evaluate(s.start).catch(() => {}), (s.at || 0) * 1000);
    await page.evaluate(([keys, dur, tr]) => __fly(keys, dur, tr ? null : () => __hideTrees(true)), [s.keys, s.dur, s.trees ?? true]);
    const b = Math.min((Date.now() - t0) / 1000, a + s.dur + 0.6);
    if (s.end) await page.evaluate(s.end).catch(() => {});
    await page.evaluate(() => __cap(''));
    gsegs.push({ group, name: shot.name, a: a + 0.15, b: b - 0.1 });
    console.log('shot', group, shot.name, a.toFixed(1), b.toFixed(1));
  }
  await ctx.close();
  const vid = await page.video().path();
  fs.renameSync(vid, `${OUT}/raw/${group}.webm`);
  segs.push(...gsegs);
}
await browser.close();
const parts = [];
segs.forEach((s, i) => {
  const out = `${OUT}/raw/seg${String(i).padStart(2, '0')}.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', s.a.toFixed(2), '-to', s.b.toFixed(2), '-i', `${OUT}/raw/${s.group}.webm`, '-vf', `crop=${W}:${H}:0:0,` + 'fade=t=in:st=0:d=0.5,fade=t=out:st=' + Math.max(0, s.b - s.a - 0.6).toFixed(2) + ':d=0.6,format=yuv420p', '-r', '30', '-c:v', 'libx264', '-crf', '26', '-preset', 'slow', out]);
  parts.push(out);
});
fs.writeFileSync(`${OUT}/raw/list.txt`, parts.map((p) => `file '${p.startsWith('/') ? p : process.cwd() + '/' + p}'`).join('\n'));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${OUT}/raw/list.txt`, '-c', 'copy', '-movflags', '+faststart', `${OUT}/holler-buildings.mp4`]);
console.log('film', `${OUT}/holler-buildings.mp4`, segs.length, 'shots');
