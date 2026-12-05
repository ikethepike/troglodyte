// What goes up to the GPU every frame: buffers and textures re-sent while you walk. Hooks the WebGL calls
// for totals, and diffs every attribute's and texture's version over the frames to name what was re-sent.
//   PORT=5331 SEED=9009 SITE=ghosttown node tools/uploads.mjs
import { launch } from './_launch.mjs';
const E = process.env;
const browser = await launch(['--disable-gpu-vsync', '--disable-frame-rate-limit']);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.addInitScript(() => {
  const C = (window.__up = { on: false, calls: {}, bytes: {} });
  const P = WebGL2RenderingContext.prototype;
  for (const m of ['bufferSubData', 'bufferData', 'texSubImage2D', 'texImage2D', 'texSubImage3D', 'texImage3D']) {
    const f = P[m];
    P[m] = function (...a) {
      if (C.on) { C.calls[m] = (C.calls[m] || 0) + 1; let b = 0; for (const x of a) if (x && x.byteLength) b = x.byteLength; C.bytes[m] = (C.bytes[m] || 0) + b; }
      return f.apply(this, a);
    };
  }
});
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
await page.evaluate((site) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42;
  const s = WG.W().sites.find((q) => q.kind === site) || { x: 0, z: 0 };
  game.player.spawn(s.x - 40, s.z - 40, 0);
}, E.SITE || 'ghosttown');
await page.waitForTimeout(5000);
if (E.WALK) { await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(1000); }
const r = await page.evaluate(async () => {
  const name = (o) => { let n = o, s = []; while (n && s.length < 3) { const t = n.userData?.type || n.name; if (t) s.push(t); n = n.parent; } return (s.join('<') || o.type) + (o.isInstancedMesh ? ' [inst ' + o.count + ']' : ''); };
  const snap = () => { const m = new Map(); game.scene.traverse((o) => { const g = o.geometry; if (g) { for (const k in g.attributes) m.set(g.attributes[k], [name(o) + '.' + k, g.attributes[k].version]); if (g.index) m.set(g.index, [name(o) + '.index', g.index.version]); } if (o.isInstancedMesh) { m.set(o.instanceMatrix, [name(o) + '.instanceMatrix', o.instanceMatrix.version]); if (o.instanceColor) m.set(o.instanceColor, [name(o) + '.instanceColor', o.instanceColor.version]); } const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const mt of mats) for (const k in mt) { const t = mt[k]; if (t && t.isTexture) m.set(t, [name(o) + ' tex ' + k, t.version]); } if (mt0(o)) for (const [k, u] of Object.entries(mt0(o))) if (u?.value?.isTexture) m.set(u.value, ['uniform ' + k, u.value.version]); }); return m; };
  const mt0 = (o) => (o.material && !Array.isArray(o.material) && o.material.uniforms) || null;
  const s0 = snap(); window.__up.on = true;
  const n = +(window.__N || 60); await new Promise((res) => { let k = 0; const st = () => { if (++k >= n) res(); else requestAnimationFrame(st); }; requestAnimationFrame(st); });
  window.__up.on = false;
  const s1 = snap(), rows = [];
  for (const [a, [nm, v1]] of s1) { const p = s0.get(a); if (!p) continue; const dv = v1 - p[1]; if (dv > 0) { const bytes = a.image?.data?.byteLength || a.array?.byteLength || (a.image ? (a.image.width * a.image.height * 4) : 0); rows.push([nm, dv, Math.round(bytes / 1024)]); } }
  rows.sort((a, b) => b[1] * b[2] - a[1] * a[2]);
  const C = window.__up; const per = {}; for (const k in C.calls) per[k] = { calls: +(C.calls[k] / n).toFixed(1), kb: Math.round(C.bytes[k] / n / 1024) };
  return { perFrame: per, changed: rows.slice(0, 30) };
});
console.log('per frame:', JSON.stringify(r.perFrame));
console.log('re-sent over 60 frames (name, times, KB each):');
for (const [n, dv, kb] of r.changed) console.log(String(dv).padStart(4), String(kb).padStart(6) + 'KB', n);
await browser.close();
