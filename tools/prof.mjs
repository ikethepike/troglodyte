// Per-subsystem CPU timing while walking through the forest.
// URL=http://localhost:5199/ SEED=4242 SEASON=summer node tools/prof.mjs
import { chromium } from 'playwright';
const SEED = process.env.SEED || 4242, SEASON = process.env.SEASON || 'summer';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: +(process.env.W || 1280), height: +(process.env.H || 720) }, deviceScaleFactor: +(process.env.DPR || 1) });
const logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
await page.goto(`${process.env.URL || 'http://localhost:5199/'}?seed=${SEED}&season=${SEASON}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 90000 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42;
  const T = (window.__prof = { n: 0, acc: {}, max: {}, frames: [] });
  const wrap = (obj, name, label) => {
    const f = obj[name].bind(obj);
    obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); const d = performance.now() - t0; T.acc[label] = (T.acc[label] || 0) + d; if (d > 10) (T.last ||= {})[label] = d; T.max[label] = Math.max(T.max[label] || 0, d); return r; };
  };
  wrap(game, 'updatePlaying', 'updatePlaying(total)');
  wrap(game.post, 'render', 'render');
  wrap(game.chunks, 'update', 'chunks.update');
  wrap(game.chunks, 'finalize', 'chunks.finalize');
  wrap(game.chunks, 'setTier', 'chunks.setTier');
  wrap(game.chunks, 'buildDetail', 'chunks.buildDetail');
  wrap(game.fauna, 'update', 'fauna');
  wrap(game.fire, 'update', 'wildfire');
  wrap(game.env, 'update', 'env');
  wrap(game.player, 'update', 'player');
  wrap(game.ui, 'update', 'ui');
  wrap(game.audio, 'update', 'audio');
  wrap(game, 'updateMist', 'mist');
  wrap(game, 'updateLights', 'lights');
  wrap(game, 'updateStats', 'stats');
  wrap(game, 'focusInteract', 'focusInteract');
  wrap(game, 'checkDiscovery', 'discovery');
  let prevKids = new Set(game.scene.children);
  const fr0 = game.frame.bind(game);
  const fr = (t) => { fr0(t); const kids = game.scene.children; const nw = kids.filter((k) => !prevKids.has(k)); T.newKids = nw.map((k) => (k.userData.type || k.type) + (k.geometry ? ':' + k.geometry.attributes.position.count : '')).slice(0, 8).join(' '); T.newN = nw.length; prevKids = new Set(kids); };
  let last = performance.now();
  game.frame = (t) => { const t0 = performance.now(); fr(t); const d = performance.now() - t0; T.frames.push([d, t0 - last]); if (d > 30) T.spikeLog = (T.spikeLog || []).concat([[d.toFixed(0), 'n' + T.n, 'pos' + game.player.pos.x.toFixed(0) + ',' + game.player.pos.z.toFixed(0), 'prog' + game.renderer.info.programs.length, 'geo' + game.renderer.info.memory.geometries, 'new' + T.newN + ' ' + T.newKids, Object.entries(T.last || {}).map(([k, v]) => k + ':' + v.toFixed(0)).join(',')]]); T.last = {}; last = t0; T.n++; };
});
await page.waitForTimeout(1500);
await page.evaluate(() => { const T = window.__prof; T.n = 0; T.acc = {}; T.max = {}; T.frames = []; game.player.yaw = 0.8; });
await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
await page.waitForTimeout(12000);
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
const r = await page.evaluate(() => {
  const T = window.__prof; const out = {};
  for (const k in T.acc) out[k] = [(T.acc[k] / T.n).toFixed(3), T.max[k].toFixed(1)];
  const work = T.frames.map((f) => f[0]).sort((a, b) => a - b), gaps = T.frames.map((f) => f[1]).sort((a, b) => a - b);
  const q = (a, p) => a[Math.floor(a.length * p)].toFixed(1);
  const spikes = T.frames.filter((f) => f[0] > 30).length;
  return { spikes, scale: game.post.scale, frames: T.n, work: { p50: q(work, 0.5), p95: q(work, 0.95), max: work[work.length - 1].toFixed(1) }, interval: { p50: q(gaps, 0.5), p95: q(gaps, 0.95), max: gaps[gaps.length - 1].toFixed(1) }, avg_max: out, gpu: game.post.gpuMs.toFixed(2), calls: game.post.stats.calls, tris: game.post.stats.tris, walked: game.distanceWalked.toFixed(0), spikeLog: (T.spikeLog || []).slice(0, 12) };
});
console.log(JSON.stringify(r, null, 1));
console.log(logs.join('\n') || 'no errors');
await browser.close();
