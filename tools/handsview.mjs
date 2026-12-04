// What is in your hands, photographed from your own eye: the torch, the hatchet, the pole, the glasses
// low and the lantern, by day in the open. OUT=dir PORT=5199 node tools/handsview.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT || '.', browser = await launch(), page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: Number(process.env.DPR || 1) });
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}`);
await page.waitForTimeout(9000);
await page.evaluate(() => { game.newGame(); game.ui.hide(); document.getElementById('hud')?.style.setProperty('display', 'none'); });
await page.waitForTimeout(5000);
await page.evaluate(() => { const g = game, P = g.player; g.godMode = true; g.env.nextWeather = 1e9; g.eventT = 1e9; g.env.holdYear = true; g.env.time = 0.45; Object.assign(g.env.weather, { rain: 0, cloud: 0.2, fog: 0 }); for (const k of ['hatchet', 'glasses', 'line', 'lantern', 'torch', 'stone']) g.inv.add(k, 1); P.pitch = -0.12; });
for (const [name, held, lit, lan] of process.env.STUDIO ? [] : [['torch', 'torch', true, false], ['torch_out', 'torch', false, false], ['hatchet', 'hatchet', false, false], ['hatchet_torch', 'hatchet', true, false], ['pole', 'line', false, false], ['glasses', 'glasses', false, false], ['lantern', 'lantern', false, true], ['hatchet_lantern', 'hatchet', false, true], ['stone', 'hands', false, false]]) {
  await page.evaluate(([held, lit, lan]) => { const g = game, P = g.player; g.hotbar.held = held; P.torchLit = lit; P.lanternLit = lan; P.hasLantern = true; }, [held, lit, lan]);
  await page.waitForTimeout(Number(process.env.WAIT || 3500));
  console.log(name, await page.evaluate(() => game.hotbar.held));
  await page.screenshot({ path: `${OUT}/hand_${name}.png` });
}
// the hand alone, close, turned about: as its owner sees it, from the left, from behind it and from below
await page.evaluate(async () => {
  const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => null) || await import('three');
  const { gripHand } = await import('/src/render/hands.js'), { merge, prep } = await import('/src/world/geometries.js');
  const g = game; g.hideVM = true; g.player.torchLit = false; g.player.lanternLit = false; g.hotbar.held = 'hands';
  const t0 = performance.now(), P = gripHand(0.03); window.__handMs = performance.now() - t0;
  P.push(prep(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 10), [0.38, 0.26, 0.16], new THREE.Matrix4().makeTranslation(0, 0.1, 0)));
  const m = new THREE.Mesh(merge(P, false), new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.position.set(0, -0.03, -0.55); m.scale.setScalar(0.85); g.camera.add(m); window.__hand = m;
});
console.log('one hand built in', (await page.evaluate(() => window.__handMs)).toFixed(0), 'ms');
for (const [name, rx, ry] of [['own', 0.25, 0], ['left', 0.2, 1.4], ['back', 0.2, -1.5], ['palm', 0.3, 3.0], ['above', 1.2, 0]]) {
  await page.evaluate(([rx, ry]) => window.__hand.rotation.set(rx, ry, 0, 'XYZ'), [rx, ry]);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/studio_${name}.png` });
}
if (errs.length) console.log('errors:\n' + [...new Set(errs)].slice(0, 8).join('\n')); else console.log('no errors');
await browser.close();
