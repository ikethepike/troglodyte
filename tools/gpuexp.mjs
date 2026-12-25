// GPU experiments with the noise taken out: each change is timed between two timings of the full frame
// (before and after it), medians of many readings, the view held still. The delta is what that change saves.
//   PORT=5331 SEED=9009 SITE=ghosttown W=1512 H=900 DPR=2 node tools/gpuexp.mjs [names...]
import { launch } from './_launch.mjs';
const E = process.env;
const browser = await launch(['--disable-gpu-vsync', '--disable-frame-rate-limit']);
const page = await browser.newPage({ viewport: { width: +(E.W || 1512), height: +(E.H || 900) }, deviceScaleFactor: +(E.DPR || 2) });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
await page.evaluate(([site, scale]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42;
  game.adaptResolution = () => {}; game.post.setScale(scale);
  const s = WG.W().sites.find((q) => q.kind === site) || { x: 0, z: 0 };
  game.player.spawn(s.x - 45, s.z - 45, 0);
  window.__hold = () => { game.player.yaw = Math.atan2(45, 45) + Math.PI; game.player.pitch = -0.05; };
  const R = game.renderer, r0 = R.render.bind(R);
  window.__skipMask = false;
  R.render = (sc, cam) => { if (window.__skipMask && sc.overrideMaterial === game.post.maskMat) return; return r0(sc, cam); };
  const UNDER = new Set(['sumac', 'bramble', 'rhodo', 'laurel', 'blueberry', 'cane', 'reeds', 'sapling', 'dogwood', 'cedar', 'blackberry', 'berry', 'teaberry', 'poke']);
  const kinds = {
    water: (o) => o.material?.type === 'MeshPhongMaterial' && o.geometry?.attributes.aFlow,
    buildings: (o) => o.geometry?.attributes.aCover && !o.isInstancedMesh,
    terrain: (o) => o.geometry?.attributes.aTrail,
    farland: (o) => o.parent === game.far.mesh,
    trees: (o) => o.isInstancedMesh && o.castShadow && !/rock|outcrop/.test(o.userData.type || '') && !UNDER.has(o.userData.type),
    shrubs: (o) => o.isInstancedMesh && UNDER.has(o.userData.type),
    groundcover: (o) => o.isInstancedMesh && !o.castShadow && !UNDER.has(o.userData.type),
  };
  window.__hide = (k, v) => game.scene.traverse((o) => { if (o.isMesh && kinds[k](o)) o.visible = !v; });
  const P = game.post;
  window.__exp = {
    nomask: [() => { window.__skipMask = true; }, () => { window.__skipMask = false; }],
    noshadowdraw: [() => { game.env.__se = game.env.shadowEvery; game.env.shadowEvery = 1e9; }, () => { game.env.shadowEvery = game.env.__se; }],
    noink: [() => { P.__m = P.mat; P.mat = new P.mat.constructor({ vertexShader: P.mat.vertexShader, fragmentShader: 'uniform sampler2D tColor; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tColor, vUv); }', uniforms: P.mat.uniforms, depthTest: false, depthWrite: false }); }, () => { P.mat = P.__m; }],
    ...Object.fromEntries(Object.entries({
      'ink:nofrost': [['float frost = smoothstep', 'float frost = 0.0; //'], ['float needles = max(', 'float needles = 0.0; //']],
      'ink:nohatch': [['ink = min(1.0, ink * uHatch)', 'ink = 0.0; hl = 0.0; ink = min(1.0, ink * uHatch)'], ['if (sky) {\n    vec2 hp', 'if (false) {\n    vec2 hp'], ['} else {\n    if (t < 0.72) ink = hatchW', '} else if (false) {\n    if (t < 0.72) ink = hatchW']],
      'ink:noedge': [['float edge = smoothstep(0.05, 0.12, dEdge);', 'float edge = 0.0; dEdge = 0.0;']],
      'ink:nonormal': [['vec3 Nv = normalize(cross(ex, ey) + vec3(0.0, 0.0, 1e-6));', 'vec3 Nv = vec3(0.0, 0.0, 1.0);']],
      'ink:freevn': [['float vn(vec2 p){ vec2 i=floor(p), f=fract(p);', 'float vn(vec2 p){ return fract(p.x * 0.37 + p.y * 0.11); vec2 i=floor(p), f=fract(p);']],
      'ink:noshaft': [['if (uShaft.z > 0.003) {', 'if (false) {']],
      'ink:norefl': [['if (c4.a > 0.22 && c4.a < 0.78', 'if (false && c4.a > 0.22']],
    }).map(([k, reps]) => [k, [() => { P.__m = P.mat; let f = P.mat.fragmentShader; for (const [a, b] of reps) { if (!f.includes(a.replace(/\\n/g, '\n'))) console.log('MISSING', k, a); f = f.replace(a.replace(/\\n/g, '\n'), b.replace(/\\n/g, '\n')); } P.mat = new P.mat.constructor({ vertexShader: P.mat.vertexShader, fragmentShader: f, uniforms: P.mat.uniforms, depthTest: false, depthWrite: false }); }, () => { P.mat.dispose(); P.mat = P.__m; }]])),
    'ink:hash': [() => { P.__m = P.mat; P.mat = P.mat.clone(); P.mat.uniforms = P.__m.uniforms; P.mat.defines = { VN_HASH: '' }; }, () => { P.mat.dispose(); P.mat = P.__m; }],
    'ink:warm': [() => { P.uniforms.uCold.value = 0.9; }, () => {}],
    // solid things first (terrain, buildings, rocks), so the leaves behind them are never shaded
    order: [() => { game.scene.traverse((o) => { if (!o.isMesh) return; const m = o.material; if (o.geometry?.attributes.aTrail) o.renderOrder = -2; else if (m && !m.alphaTest && !m.transparent && o.renderOrder === 0 && !(m.uniforms)) o.renderOrder = -1; }); }, () => { game.scene.traverse((o) => { if (o.renderOrder === -1 || o.renderOrder === -2) o.renderOrder = 0; }); }],
    near34: [() => { Object.assign(game.chunks.pool.lod, { near: 34 }); game.chunks.pool.touch(); }, () => { Object.assign(game.chunks.pool.lod, { near: 48 }); game.chunks.pool.touch(); }],
    near28: [() => { Object.assign(game.chunks.pool.lod, { near: 28 }); game.chunks.pool.touch(); }, () => { Object.assign(game.chunks.pool.lod, { near: 48 }); game.chunks.pool.touch(); }],
    nosmoke: [() => { P.__sr = P.smoke.render; P.smoke.render = () => {}; }, () => { P.smoke.render = P.__sr; }],
    half: [() => P.setScale(scale * 0.5), () => P.setScale(scale)],
  };
  for (const k of Object.keys(kinds)) window.__exp['-' + k] = [() => window.__hide(k, true), () => window.__hide(k, false)];
}, [E.SITE || 'ghosttown', +(E.SCALE || 1)]);
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(3000);
const read = async () => {
  await page.evaluate(() => window.__hold());
  await page.waitForTimeout(+(E.SETTLE || 700));
  const xs = await page.evaluate(() => new Promise((res) => {
    const xs = [], P = game.post; let n = 0;
    const f = () => { if (P.gpuMs > 0) xs.push(P.gpuMs); P.gpuMs = -1; if (++n < 160) requestAnimationFrame(f); else res(xs); };
    requestAnimationFrame(f);
  }));
  xs.sort((a, b) => a - b); return xs[xs.length >> 1];
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['nomask', 'noshadowdraw', 'noink', 'nosmoke', 'half', '-trees', '-shrubs', '-groundcover', '-terrain', '-farland', '-water', '-buildings'];
// each change: REPS rounds of (full frame, changed) read back to back; the median of the paired differences
const REPS = +(E.REPS || 1);
let base = await read();
console.log('full frame', base.toFixed(2), 'ms');
for (const n of names) {
  const ds = [], vs = [], bs = [];
  for (let r = 0; r < REPS; r++) {
    await page.evaluate((n) => window.__exp[n][0](), n);
    const v = await read();
    await page.evaluate((n) => window.__exp[n][1](), n);
    const b2 = await read();
    const b = (base + b2) / 2; base = b2;
    ds.push(b - v); vs.push(v); bs.push(b);
  }
  const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  console.log(n.padEnd(14), 'saves', med(ds).toFixed(2).padStart(6), 'ms  (', med(vs).toFixed(2), 'vs', med(bs).toFixed(2), ')', REPS > 1 ? ' all: ' + ds.map((d) => d.toFixed(2)).join(' ') : '');
}
await browser.close();
