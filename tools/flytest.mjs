// Free flight, as a phone and as a desktop: the title on a touch screen, "Fly Through", then a finger
// held off-centre (real touch events) - the view must turn toward it and fly along it - and held low
// to dive at the ground: the camera must never go under the ground or the water (reports the lowest
// clearance seen), and a second finger held (it must come to a hover). The steering is a floating
// stick: the finger lands, then slides from there. Then the desktop: V, W, C straight down into the ground, V to land.
//   SEED=9009 OUT=dir node tools/flytest.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const logs = [];
// ---- phone
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL/.test(m.text())) logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
  await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed && getComputedStyle(document.getElementById('titlemenu')).visibility === 'visible', null, { timeout: 120000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/phone_title.png` });
  console.log('touch', await page.evaluate(() => game.isTouch), 'quality', await page.evaluate(() => game.settings.quality));
  await page.tap('#btnFly');
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, x, y, x2, y2) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }, ...(x2 !== undefined ? [{ x: x2, y: y2, id: 2 }] : [])] });
  const st = () => page.evaluate(() => { const c = game.camera.position; return { x: c.x, y: c.y, z: c.z, yaw: game.player.yaw, pitch: game.player.pitch, clear: c.y - Math.max(game.groundY(c.x, c.z), game.waterAt(c.x, c.z)?.level ?? -1e9), fly: !!game.fly }; });
  const s0 = await st(); console.log('start', JSON.stringify(s0));
  await page.screenshot({ path: `${OUT}/phone_fly0.png` });
  // a finger lands, then slides right and a little up: turn right, climb a little, fly on
  await touch('touchStart', 195, 500);
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(100); await touch('touchMove', 195 + Math.min(1, i / 6) * 60, 500 - Math.min(1, i / 6) * 20); }
  const s1 = await st(); console.log('right+up 3s', JSON.stringify(s1), 'yaw change', (s1.yaw - s0.yaw).toFixed(2), '(negative = right)', 'moved', Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(1), 'm');
  await page.screenshot({ path: `${OUT}/phone_fly1.png` });
  // a second finger: come to a hover
  for (let i = 0; i < 25; i++) { await page.waitForTimeout(100); await touch('touchMove', 195, 500, 300, 300); }
  const h0 = await st(); await page.waitForTimeout(800); await touch('touchMove', 195, 500, 300, 300); const h1 = await st();
  console.log('two fingers: drift over 0.8 s', Math.hypot(h1.x - h0.x, h1.y - h0.y, h1.z - h0.z).toFixed(2), 'm');
  await touch('touchEnd');
  // dive: a new touch, slid down; track the lowest clearance
  let minClear = 1e9;
  await touch('touchStart', 195, 450);
  for (let i = 0; i < 80; i++) { await page.waitForTimeout(100); await touch('touchMove', 195, 450 + Math.min(1, i / 5) * 70); if (i % 4 === 0) minClear = Math.min(minClear, (await st()).clear); }
  await touch('touchEnd');
  const s2 = await st(); console.log('dive 8s', JSON.stringify(s2), 'lowest clearance', minClear.toFixed(2), 'm');
  await page.screenshot({ path: `${OUT}/phone_dive.png` });
  // the menu button
  console.log('at the menu button:', await page.evaluate(() => { const b = document.getElementById('flyMenu'), r = b.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return (t?.id || t?.tagName) + ' ' + JSON.stringify([r.x, r.y, innerWidth, innerHeight, visualViewport.scale, document.body.className, getComputedStyle(b).display]); }));
  // (a real tap, as a finger gives it: touch down and up on the button)
  await touch('touchStart', 355, 35); await page.waitForTimeout(60); await touch('touchEnd');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/phone_menu.png` });
  console.log('menu open', await page.evaluate(() => game.ui.panelKind));
  await ctx.close();
}
// ---- desktop
{
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); });
  await page.waitForTimeout(1000);
  const st = () => page.evaluate(() => { const c = game.camera.position; return { y: +c.y.toFixed(2), clear: +(c.y - game.groundY(c.x, c.z)).toFixed(2), fly: !!game.fly, x: +c.x.toFixed(1), z: +c.z.toFixed(1) }; });
  console.log('desktop touch?', await page.evaluate(() => game.isTouch));
  await page.keyboard.press('KeyV'); await page.waitForTimeout(300);
  console.log('V ->', JSON.stringify(await st()));
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(2000); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  console.log('W+Shift 2s ->', JSON.stringify(await st()));
  await page.keyboard.down('KeyC'); let minC = 1e9; for (let i = 0; i < 25; i++) { await page.waitForTimeout(100); minC = Math.min(minC, (await st()).clear); } await page.keyboard.up('KeyC');
  console.log('C 2.5s -> lowest clearance', minC);
  await page.keyboard.down('Space'); await page.waitForTimeout(1500); await page.keyboard.up('Space');
  console.log('Space 1.5s ->', JSON.stringify(await st()));
  await page.screenshot({ path: `${OUT}/desk_fly.png` });
  await page.keyboard.press('KeyV'); await page.waitForTimeout(1500);
  console.log('V (land) ->', JSON.stringify(await st()));
}
console.log(logs.slice(0, 10).join('\n') || 'no errors');
await browser.close();
