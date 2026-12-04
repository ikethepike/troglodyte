// Frame times on a walk through the places that cost the most: a ghost town, a homestead, a town and the
// forest. For each leg the player is put ~90 m out, faces the place and runs through it (god mode); after a
// settle the frames are recorded: CPU work per frame (p50/p95/p99/max), frames over 33 and 50 ms, the GPU
// timer, draws and triangles, and which systems the long frames went to. Resolution is pinned (no adaptive
// scaling) so the GPU numbers compare run to run.
//   PORT=5331 SEED=9009 node tools/perfwalk.mjs            per-system attribution
//   PROF=1 PORT=5331 node tools/perfwalk.mjs                 a V8 sampling profile instead: self time by function
//   LEGS=ghosttown,forest SECS=12 SCALE=1 W=1512 H=900 DPR=2 JSON=out.json
//   VSYNC=1: at the display's own rate (60 Hz headless), counting the frames that missed it: the stutter you see
import { launch } from './_launch.mjs';
import fs from 'fs';
const E = process.env, SEED = E.SEED || 9009, PROF = !!E.PROF, SECS = +(E.SECS || 12);
const LEGS = (E.LEGS || 'ghosttown,homestead,town,forest').split(',');
const browser = await launch(E.VSYNC ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit']);
const page = await browser.newPage({ viewport: { width: +(E.W || 1512), height: +(E.H || 900) }, deviceScaleFactor: +(E.DPR || 2) });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
await page.evaluate(([scale, prof]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42;
  game.adaptResolution = () => {}; game.post.setScale(scale);
  const T = (window.__pw = { rec: false, frames: [], sys: {}, cur: {}, spikes: [] });
  if (!prof) {
    const wrap = (obj, name, label) => {
      if (!obj || typeof obj[name] !== 'function' || obj[name].__pw) return;
      const f = obj[name];
      const w = function (...a) { const t0 = performance.now(); const r = f.apply(this, a); const d = performance.now() - t0; T.cur[label] = (T.cur[label] || 0) + d; return r; };
      w.__pw = true; obj[name] = w;
    };
    for (const k of Object.keys(game)) {
      const o = game[k];
      if (!o || typeof o !== 'object' || o === game || o.isObject3D || Array.isArray(o)) continue;
      for (const m of ['update', 'tick', 'tickFlood', 'updateWash', 'late']) wrap(o, m, k + '.' + m);
    }
    wrap(game.post, 'render', 'post.render');
    for (const m of ['updateLights', 'updateMist', 'focusInteract', 'checkDiscovery', 'direct', 'reckon', 'watchCrossing', 'updateStats', 'updateGlance', 'glassGaze', 'audioState', 'roofedAt', 'caveAt', 'ambientLife', 'lightningRisk', 'weatherFire']) wrap(game, m, 'game.' + m);
  }
  const fr0 = game.frame;
  let last = performance.now();
  const RI = game.renderer.info;
  game.frame = function (t) {
    T.cur = {};
    const p0 = RI.programs.length, g0 = RI.memory.geometries, x0 = RI.memory.textures, k0 = game.scene.children.length;
    const t0 = performance.now(); fr0.call(this, t); const d = performance.now() - t0;
    if (T.rec) {
      T.frames.push([d, t0 - last, game.post.gpuMs, game.post.stats?.calls || 0, game.post.stats?.tris || 0]);
      for (const k in T.cur) T.sys[k] = (T.sys[k] || 0) + T.cur[k];
      if (d > (window.__spikeMs || 33)) T.spikes.push([+d.toFixed(1), `prog+${RI.programs.length - p0} geo+${RI.memory.geometries - g0} tex+${RI.memory.textures - x0} kids+${game.scene.children.length - k0} | ` + Object.entries(T.cur).filter(([, v]) => v > 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', ')]);
    }
    last = t0;
  };
}, [+(E.SCALE || 1), PROF]);
if (E.SPIKE) await page.evaluate((v) => { window.__spikeMs = v; }, +E.SPIKE);

let cdp = null;
if (PROF) { cdp = await page.context().newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); }
const results = [];
const profiles = [];
for (const leg of LEGS) {
  const ok = await page.evaluate((leg) => {
    const W = WG.W(); let tx, tz;
    if (leg === 'forest') { tx = 0; tz = 0; let best = -1; for (let i = 0; i < 400; i++) { const x = (Math.sin(i * 12.9898) * 0.5) * 1400, z = (Math.cos(i * 78.233) * 0.5) * 1400; const f = WG.forestDensity ? WG.forestDensity(x, z) : 0.5; if (f > best && !WG.waterAt?.(x, z)) { best = f; tx = x; tz = z; } } }
    else { const s = W.sites.find((q) => q.kind === leg); if (!s) return false; tx = s.x; tz = s.z; }
    const a = 0.7, x = tx - Math.sin(a) * 90, z = tz - Math.cos(a) * 90;
    game.player.spawn(x, z, 0);
    game.player.yaw = Math.atan2(-(tx - x), -(tz - z));
    window.__pw.target = [tx, tz];
    return true;
  }, leg);
  if (!ok) { console.log(leg, 'no such site'); continue; }
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  // aim again at the place (the spawn can turn you) and run
  await page.evaluate(() => { const [tx, tz] = window.__pw.target, P = game.player; P.yaw = Math.atan2(-(tx - P.pos.x), -(tz - P.pos.z)); const T = window.__pw; T.frames = []; T.sys = {}; T.spikes = []; T.rec = true; });
  if (PROF) await cdp.send('Profiler.start');
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
  for (let s = 0; s < SECS; s += 2) { await page.waitForTimeout(2000); await page.evaluate(() => { const [tx, tz] = window.__pw.target, P = game.player; if (Math.hypot(tx - P.pos.x, tz - P.pos.z) > 25) P.yaw = Math.atan2(-(tx - P.pos.x), -(tz - P.pos.z)); }); }
  await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  if (PROF) profiles.push([leg, (await cdp.send('Profiler.stop')).profile]);
  const r = await page.evaluate(() => {
    const T = window.__pw; T.rec = false;
    const n = T.frames.length, work = T.frames.map((f) => f[0]).sort((a, b) => a - b), gaps = T.frames.map((f) => f[1]).sort((a, b) => a - b);
    const q = (a, p) => +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1);
    const avg = (i) => T.frames.reduce((s, f) => s + f[i], 0) / n;
    const sys = Object.entries(T.sys).map(([k, v]) => [k, +(v / n).toFixed(3)]).sort((a, b) => b[1] - a[1]).slice(0, 18);
    const gl = T.frames.map((f) => f[1]);
    const missed = gl.filter((g) => g > 25).length, missed2 = gl.filter((g) => g > 42).length;
    return { missed, missed2, n, work: { p50: q(work, 0.5), p95: q(work, 0.95), p99: q(work, 0.99), max: q(work, 1) }, gap: { p50: q(gaps, 0.5), p95: q(gaps, 0.95), p99: q(gaps, 0.99), max: q(gaps, 1) }, over33: work.filter((w) => w > 33).length, over50: work.filter((w) => w > 50).length, gpu: +avg(2).toFixed(2), calls: Math.round(avg(3)), tris: +(avg(4) / 1e6).toFixed(2), walked: +game.distanceWalked.toFixed(0), sys, spikes: T.spikes.slice(0, +(window.__spikeN || 10)) };
  });
  results.push([leg, r]);
  if (E.VSYNC) console.log(`\n== ${leg}  vsync: ${r.n} frames, missed one vsync ${r.missed} (${(100 * r.missed / r.n).toFixed(1)}%), missed two+ ${r.missed2}`);
  console.log(`\n== ${leg}  frames ${r.n}  cpu p50 ${r.work.p50} p95 ${r.work.p95} p99 ${r.work.p99} max ${r.work.max}  | interval p50 ${r.gap.p50} p95 ${r.gap.p95} p99 ${r.gap.p99} max ${r.gap.max}  | >33 ${r.over33} >50 ${r.over50}  | gpu ${r.gpu} ms  draws ${r.calls}  tris ${r.tris}M`);
  if (!PROF) { for (const [k, v] of r.sys) console.log('   ', k.padEnd(28), v.toFixed(3)); for (const s of r.spikes) console.log('    spike', s[0], 'ms:', s[1]); }
}
if (PROF) {
  // self time by function, over all legs together
  const self = new Map(); let total = 0;
  for (const [, p] of profiles) {
    const byId = new Map(p.nodes.map((nd) => [nd.id, nd]));
    const dts = p.timeDeltas; const cnt = new Map();
    for (let i = 0; i < p.samples.length; i++) cnt.set(p.samples[i], (cnt.get(p.samples[i]) || 0) + (dts[i] || 0));
    for (const [id, us] of cnt) {
      const cf = byId.get(id).callFrame; const key = `${cf.functionName || '(anon)'} ${cf.url.split('/').pop()}:${cf.lineNumber + 1}`;
      self.set(key, (self.get(key) || 0) + us); total += us;
    }
  }
  const rows = [...self].sort((a, b) => b[1] - a[1]).slice(0, +(E.TOP || 50));
  console.log('\nself time, all legs (ms, % of sampled):');
  for (const [k, us] of rows) console.log(((us / 1000).toFixed(0)).padStart(7), (100 * us / total).toFixed(1).padStart(5) + '%', k);
  if (E.CPUPROFILE) fs.writeFileSync(E.CPUPROFILE, JSON.stringify(profiles[0][1]));
}
if (E.JSON) fs.writeFileSync(E.JSON, JSON.stringify(results, null, 1));
console.log('\n' + (logs.join('\n') || 'no errors'));
await browser.close();
