// The ink pass drawn twice from the same frame (the same scene, depth and mask): as it is, and with
// DEFINES (default VN_HASH: the value noise hashed as it used to be, not looked up), then compared pixel by
// pixel. Writes both pictures and the difference (x8) to OUT.
//   PORT=5331 SEED=9009 SITE=ghosttown OUT=/tmp/ink node tools/inkdiff.mjs
import { launch } from './_launch.mjs';
import fs from 'fs';
const E = process.env, OUT = E.OUT || '.';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 1280), height: +(E.H || 720) }, deviceScaleFactor: +(E.DPR || 1) });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
await page.evaluate(([site, time, cold]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = time;
  const s = WG.W().sites.find((q) => q.kind === site) || { x: 0, z: 0 };
  game.player.spawn(s.x - 45, s.z - 45, 0); game.player.yaw = Math.atan2(45, 45) + Math.PI; game.player.pitch = -0.05;
  if (cold) game.player.stats.warmth = 5;
}, [E.SITE || 'ghosttown', +(E.TIME || 0.42), !!E.COLD]);
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(4000);
const r = await page.evaluate(async (defs) => {
  const P = game.post, R = game.renderer, THREE = P.rt.texture.constructor.__three || null;
  const w = R.domElement.width, h = R.domElement.height;
  const RT = P.rt.constructor;
  const mk = () => new RT(w, h);
  const alt = P.mat.clone(); alt.uniforms = P.mat.uniforms; alt.defines = Object.fromEntries(defs.split(',').filter(Boolean).map((d) => [d, '']));
  const A = mk(), B = mk();
  // (one frame drawn as usual, then the last pass again into each target: same inputs)
  await new Promise((r) => requestAnimationFrame(() => r()));
  const read = (rt) => { const b = new Uint8Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, b); return b; };
  const fr = game.frame; let a, b;
  await new Promise((res) => { game.frame = function (t) { fr.call(this, t); P.pass(P.mat, A); P.pass(alt, B); R.setRenderTarget(null); a = read(A); b = read(B); game.frame = fr; res(); }; });
  let sum = 0, mx = 0, n8 = 0; const D = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < a.length; i += 4) { let d = 0; for (let c = 0; c < 3; c++) { const e = Math.abs(a[i + c] - b[i + c]); d = Math.max(d, e); D[i + c] = e * 8; } D[i + 3] = 255; sum += d; if (d > mx) mx = d; if (d > 8) n8++; }
  const png = (buf) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); const id = cx.createImageData(w, h); for (let y = 0; y < h; y++) id.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); cx.putImageData(id, 0, 0); return cv.toDataURL('image/png'); };
  const fix = (u8) => { const o = new Uint8ClampedArray(u8.length); o.set(u8); for (let i = 3; i < o.length; i += 4) o[i] = 255; return o; };
  return { w, h, mean: sum / (w * h), max: mx, over8: n8 / (w * h), a: png(fix(a)), b: png(fix(b)), d: png(D) };
}, E.DEFINES ?? 'VN_HASH');
for (const k of ['a', 'b', 'd']) fs.writeFileSync(`${OUT}/ink_${k}.png`, Buffer.from(r[k].split(',')[1], 'base64'));
console.log(`${r.w}x${r.h}  mean |diff| ${r.mean.toFixed(3)}/255  max ${r.max}  pixels off by >8: ${(r.over8 * 100).toFixed(3)}%`);
await browser.close();
