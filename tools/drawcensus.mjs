// Every draw call of a frame, by pass (scene, shadow map, mask, smoke, post) and by what was drawn: where the
// frame's draws (each a cost on the CPU to set up) come from.   PORT=5331 SEED=9009 SITE=ghosttown node tools/drawcensus.mjs
import { launch } from './_launch.mjs';
const E = process.env;
const browser = await launch(['--disable-gpu-vsync', '--disable-frame-rate-limit']);
const page = await browser.newPage({ viewport: { width: 1512, height: 900 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
await page.evaluate((site) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42;
  const s = WG.W().sites.find((q) => q.kind === site) || { x: 0, z: 0 };
  game.player.spawn(s.x - 45, s.z - 45, 0);
  window.__hold = () => { game.player.yaw = Math.atan2(45, 45) + Math.PI; game.player.pitch = -0.05; };
}, E.SITE || 'ghosttown');
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(3000);
if (E.TRIS) await page.evaluate(() => { window.__TRIS = true; });
const r = await page.evaluate(async (tight) => {
  window.__hold();
  if (tight) { let n = 0; const t0 = performance.now(); game.scene.traverse((o) => { if (o.isInstancedMesh && o.userData.type && o.count > 0) { o.boundingSphere = null; o.computeBoundingSphere(); n++; } }); console.log('tight', n, performance.now() - t0); }
  const R = game.renderer, P = game.post, C = {}; let pass = '?', on = false;
  const r0 = R.render.bind(R);
  R.render = (sc, cam) => { pass = sc === P.scene ? 'post' : sc.overrideMaterial === P.maskMat ? 'mask' : sc === game.scene ? 'scene' : 'other'; return r0(sc, cam); };
  const sm = R.shadowMap.render.bind(R.shadowMap);
  R.shadowMap.render = (...a) => { const p = pass; pass = 'shadow'; const res = sm(...a); pass = p; return res; };
  const kind = (o) => {
    if (o.userData?.type) return o.isInstancedMesh ? 'inst:' + o.userData.type : o.userData.type;
    const g = o.geometry?.attributes || {};
    if (g.aFlow) return 'water'; if (g.aCover) return 'building'; if (g.aTrail) return 'terrain';
    let n = o.parent; while (n && n !== game.scene) { if (n.userData?.type || n.name) return 'in:' + (n.userData?.type || n.name); n = n.parent; }
    return (o.material?.type || '?') + (o.isInstancedMesh ? ':inst' : '') + ':' + Object.keys(g).slice(2, 5).join(',');
  };
  const rbd = R.renderBufferDirect.bind(R);
  const TR = {};
  R.renderBufferDirect = (cam, sc, geo, mat, obj, grp) => { if (on) { const k = pass + ' ' + kind(obj); C[k] = (C[k] || 0) + 1; const n = (geo.index ? geo.index.count : geo.attributes.position.count) / 3 * (obj.isInstancedMesh ? obj.count : 1); TR[k] = (TR[k] || 0) + n; TR[pass] = (TR[pass] || 0) + n; } return rbd(cam, sc, geo, mat, obj, grp); };
  const n = 30;
  on = true;
  await new Promise((res) => { let k = 0; const st = () => { if (++k >= n) res(); else requestAnimationFrame(st); }; requestAnimationFrame(st); });
  on = false;
  const byPass = {}; for (const [k, v] of Object.entries(C)) { const p = k.split(' ')[0]; byPass[p] = (byPass[p] || 0) + v / n; }
  if (window.__TRIS) return { byPass: Object.fromEntries(['scene', 'shadow', 'mask', 'post'].map((p) => [p, (TR[p] || 0) / n])), rows: Object.entries(TR).filter(([k]) => k.includes(' ')).map(([k, v]) => [k, Math.round(v / n)]).sort((a, b) => b[1] - a[1]).slice(0, 40) };
  return { byPass, rows: Object.entries(C).map(([k, v]) => [k, +(v / n).toFixed(1)]).sort((a, b) => b[1] - a[1]).slice(0, +(window.__TOP || 60)) };
}, !!E.TIGHT);
console.log('draws per frame by pass:', JSON.stringify(Object.fromEntries(Object.entries(r.byPass).map(([k, v]) => [k, +v.toFixed(1)]))));
for (const [k, v] of r.rows) console.log(String(v).padStart(7), k);
await browser.close();
