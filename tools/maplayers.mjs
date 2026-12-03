// Screenshots of the map's debug layers.  SEED=4242 LAYERS="2 1 4" OUT=dir node tools/maplayers.mjs
// 1 geology · 2 drainage · 3 moisture · 4 fuel · 5 forest · 6 temperature · 7 reveal all
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, LAYERS = (process.env.LAYERS || '2').split(/\s+/);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 8, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); });
await page.waitForTimeout(800);
for (const L of LAYERS) {
  await page.evaluate((L) => { game.debug.layer = +L; game.ui.openMap(); }, L);
  await page.waitForTimeout(300);
  const el = await page.$('#map');
  await (el || page).screenshot({ path: `${OUT}/map_${SEED}_${L}.png` });
}
if (process.env.CROP) {
  // a zoomed crop around x,z (world metres) of the drainage layer, drawn straight from the world
  const [cx, cz, R] = process.env.CROP.split(',').map(Number);
  const url = await page.evaluate(([cx, cz, R, FL]) => {
    const W = WG.W(); W.flood.slow = FL; W.flood.fast = FL * 0.5;
    const cv = document.createElement('canvas'); cv.width = cv.height = 900; const c = cv.getContext('2d');
    const S = 900 / (2 * R), toS = (x, z) => [(x - cx + R) * S, (z - cz + R) * S];
    // ground: height shading with river carve
    const im = c.createImageData(225, 225);
    for (let j = 0; j < 225; j++) for (let i = 0; i < 225; i++) {
      const x = cx - R + (i + 0.5) * 2 * R / 225, z = cz - R + (j + 0.5) * 2 * R / 225, o = (j * 225 + i) * 4, info = {};
      const h = WG.sample(x, z, info), w = WG.waterAt(x, z);
      const v = 60 + ((h - W.lo) / (W.hi - W.lo)) * 160;
      if (w && w.level > h) { im.data[o] = 40; im.data[o + 1] = 90; im.data[o + 2] = 160; }
      else if (info.bar > 0.3) { im.data[o] = 235; im.data[o + 1] = 215; im.data[o + 2] = 150; }
      else { im.data[o] = v; im.data[o + 1] = v * 0.85; im.data[o + 2] = v * 0.6; }
      im.data[o + 3] = 255;
    }
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = 225; tmp.getContext('2d').putImageData(im, 0, 0);
    c.imageSmoothingEnabled = false; c.drawImage(tmp, 0, 0, 900, 900);
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 1;
    for (const r of W.rivers) { c.beginPath(); r.forEach((p, i) => { const [x, y] = toS(p.x, p.z); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
    return cv.toDataURL();
  }, [cx, cz, R, +(process.env.FLOOD || 0)]);
  const fs = await import('fs');
  fs.writeFileSync(`${OUT}/crop_${SEED}_${cx}_${cz}${process.env.FLOOD ? '_f' + process.env.FLOOD : ''}.png`, Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
