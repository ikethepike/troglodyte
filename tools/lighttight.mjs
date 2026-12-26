// Is a room shut? From the middle of every room (game.indoors) at eye height, six square views are drawn
// with nothing in the world but the buildings (sky, ground, plants, water all hidden, the clear colour
// magenta) and the doors pulled to. Whatever magenta a view shows is a way through the building: a crack
// between logs or boards, a slit under the roof, a hole. Windows count only if they have no glass (an
// open window is an opening; a glazed one is shut) and doorways only if the door is gone.
//   PORT=5311 SEED=9009 OUT=dir node tools/lighttight.mjs     (NOAGE=1 builds everything new; SHOTS=n saves
//   the n worst rooms' views as images; RES=192 each view's size)
import { launch } from './_launch.mjs';
import { writeFileSync } from 'fs';
const E = process.env, SEED = E.SEED || 9009, RES = +(E.RES || 192);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=summer${E.NOAGE ? '&noage' : ''}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const res = await page.evaluate(async ([RES, SHOTS]) => {
  game.newGame(); game.ui.hide(); game.godMode = true;
  const r = game.renderer, sc = game.scene;
  for (const S of game.structures.list) { S.build(); S.mesh.visible = true; } // (what is too far to see has no mesh till you near it)
  // the doors to
  for (const D of game.doors || []) { D.open = false; D.angle = 0; D.mesh.rotation.y = D.yaw; D.mesh.updateMatrix?.(); }
  // what is a building: the meshes drawn in the building materials, the doors, and anything the structure
  // model has made (userData.structure)
  const isBuild = (o) => o.isMesh && (o.material === game.mats?.build || o.material === game.mats?.buildDS || o.userData.structure || (game.doors || []).some((D) => D.mesh === o) || /build/.test(o.material?.customProgramCacheKey?.() || ''));
  const keep = []; sc.traverse((o) => { if (isBuild(o)) keep.push(o); });
  const vis = new Map(); sc.traverse((o) => { vis.set(o, o.visible); });
  const keepSet = new Set(); for (const o of keep) { let p = o; while (p) { keepSet.add(p); p = p.parent; } }
  sc.traverse((o) => { if (o !== sc) o.visible = keepSet.has(o) || (o.isMesh ? false : o.visible && [...keepSet].some((k) => k.parent === o)); });
  for (const o of keep) o.visible = true;
  const bg = sc.background, fog = sc.fog; sc.background = null; sc.fog = null;
  const cc = r.getClearColor(game.camera.position.clone()), ca = r.getClearAlpha();
  r.setClearColor(0xff00ff, 1);
  const cam = game.camera.clone(); cam.fov = 90; cam.aspect = 1; cam.near = 0.05; cam.far = 60; cam.updateProjectionMatrix();
  const rt = new game.post.rt.constructor(RES, RES);
  const buf = new Uint8Array(RES * RES * 4);
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
  const out = [];
  for (const [ri, box] of game.indoors.entries()) {
    const fl = game.inside(game.floors, box.x, box.z);
    const y = (fl ? fl.y : WG.groundAt(box.x, box.z)) + 1.55;
    let site = null, sd = 1e9; for (const s of WG.W().sites) { const d = Math.hypot(s.x - box.x, s.z - box.z); if (d < sd) { sd = d; site = s; } }
    if (site && site.kind === 'shelter' && sd < 20) continue; // (a rock house: the rock is its roof, not a building)
    if (box.open) continue; // (open-sided on purpose: a shed over a still)
    const row = { i: ri, kind: site ? site.kind : '?', x: +box.x.toFixed(1), z: +box.z.toFixed(1), y: +y.toFixed(2), hx: box.hx, hz: box.hz, views: [] };
    for (const [k, d] of dirs.entries()) {
      cam.position.set(box.x, y, box.z);
      cam.up.set(0, d[1] ? 0 : 1, d[1] ? -1 : 0);
      cam.lookAt(box.x + d[0], y + d[1], box.z + d[2]); cam.updateMatrixWorld();
      r.setRenderTarget(rt); r.clear(); r.render(sc, cam);
      r.readRenderTargetPixels(rt, 0, 0, RES, RES, buf);
      let n = 0; for (let p = 0; p < buf.length; p += 4) if (buf[p] > 240 && buf[p + 1] < 20 && buf[p + 2] > 240) n++;
      row.views.push(+(n / (RES * RES)).toFixed(4));
      if (SHOTS) (row.px ||= [])[k] = Array.from(buf);
    }
    row.leak = +(row.views.slice(0, 5).reduce((a, b) => a + b, 0) / 5).toFixed(4); // (the floor view on its own below)
    row.floorLeak = fl ? row.views[5] : 0; // (a dirt floor: the ground, hidden here, is the floor)
    out.push(row);
  }
  r.setRenderTarget(null); r.setClearColor(cc, ca); sc.background = bg; sc.fog = fog;
  for (const [o, v] of vis) o.visible = v;
  out.sort((a, b) => b.leak + b.floorLeak - a.leak - a.floorLeak);
  for (const [i, row] of out.entries()) if (i >= SHOTS) delete row.px;
  return out;
}, [RES, +(E.SHOTS || 0)]);
// the worst rooms' views as one strip each (PPM, no dependencies)
for (const row of res) if (row.px) {
  const Wd = RES * 6, img = Buffer.alloc(Wd * RES * 3);
  row.px.forEach((px, k) => { for (let yy = 0; yy < RES; yy++) for (let xx = 0; xx < RES; xx++) { const s = ((RES - 1 - yy) * RES + xx) * 4, d = (yy * Wd + k * RES + xx) * 3; img[d] = px[s]; img[d + 1] = px[s + 1]; img[d + 2] = px[s + 2]; } });
  writeFileSync(`${E.OUT}/room_${row.i}.ppm`, Buffer.concat([Buffer.from(`P6 ${Wd} ${RES} 255\n`), img]));
  delete row.px;
}
const leaky = res.filter((r) => r.leak > 0.002 || r.floorLeak > 0.002);
const mean = res.reduce((a, r) => a + r.leak, 0) / Math.max(1, res.length);
console.log(`rooms ${res.length}  leaky ${leaky.length}  mean wall+roof leak ${(mean * 100).toFixed(2)}%  worst ${res.slice(0, 8).map((r) => `#${r.i}${r.kind}(${(r.leak * 100).toFixed(1)}%/${(r.floorLeak * 100).toFixed(1)}%)`).join(' ')}`);
if (E.OUT) writeFileSync(`${E.OUT}/lighttight.json`, JSON.stringify(res, null, 1));
console.log(logs.join('\n') || 'ok');
await browser.close();
