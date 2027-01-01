// A tablet with a keyboard and trackpad (an iPad in its keyboard case), whose browser calls a finger the pointer and can't
// capture the mouse: the title must offer the walk, and the walk must be playable. Then a phone, which must still only fly.
//   SEED=9009 OUT=dir node tools/padtest.mjs
import { launch } from './_launch.mjs';
import { ok, failed } from './_page.mjs';
const E = process.env, SLOW = +(E.SLOW || 1), browser = await launch(), logs = [];
const start = async (w, h) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(60000 * SLOW);
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.addInitScript(() => { delete Element.prototype.requestPointerLock; navigator.getGamepads = () => []; /* (not whatever pad is on this machine) */ });
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=summer`);
  await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed && getComputedStyle(document.getElementById('titlemenu')).visibility === 'visible', null, { timeout: 120000 * SLOW });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, touch: (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] }),
    frames: (n = 3) => page.evaluate((n) => new Promise((r) => { const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); }), n),
    shown: (id) => page.evaluate((id) => { const b = document.getElementById(id); return !!b.offsetWidth; }, id) };
};
const tablet = async () => {
  const { ctx, page, touch, frames, shown } = await start(1024, 768);
  const st = () => page.evaluate(() => ({ yaw: game.player.yaw, pitch: game.player.pitch, x: game.player.pos.x, z: game.player.pos.z, fly: !!game.fly, mode: game.ui.mode, kind: game.ui.panelKind }));
  ok('a touch screen, without pointer lock', await page.evaluate(() => game.isTouch && game.tablet && !game.hasKeys && !document.body.requestPointerLock));
  ok('the walk is offered', await shown('btnNew'));
  if (E.OUT) await page.screenshot({ path: `${E.OUT}/pad_title.png` });
  await page.mouse.move(500, 300); await page.mouse.move(510, 300);
  ok('the trackpad is noticed', await page.evaluate(() => game.hasKeys && !document.body.classList.contains('touch')));
  await page.click('#btnNew'); await page.click('[data-act=intro]');
  await page.waitForFunction(() => game.state === 'playing' && !game.ui.mode); await frames(5);
  await page.evaluate(() => { window.__uses = 0; const u = game.hotbar.use; game.hotbar.use = function (...a) { window.__uses++; return u.apply(this, a); }; game.glance = null; game.settings.glance = false; /* (or the view may turn of itself to something learned) */ });
  await page.mouse.move(500, 380); await frames();
  const a = await st(); await page.mouse.move(600, 380, { steps: 4 }); const b = await st();
  ok('moving the pointer turns the view', b.yaw < a.yaw - 0.1, (b.yaw - a.yaw).toFixed(2));
  await frames(8); const b2 = await st(); ok('and it stops with the pointer', Math.abs(b2.yaw - b.yaw) < 0.03, (b2.yaw - b.yaw).toFixed(3));
  await page.mouse.move(1018, 380); const c = await st(); await frames(12); const d = await st();
  ok('at the edge it goes on turning', d.yaw < c.yaw - 0.1, (d.yaw - c.yaw).toFixed(2));
  await page.mouse.move(512, 380); await frames();
  const n0 = await page.evaluate(() => window.__uses); await page.mouse.down(); await frames(); await page.mouse.up(); await frames();
  ok('a click uses what is in hand', await page.evaluate(() => window.__uses) > n0);
  const e = await st(); await page.keyboard.down('KeyW'); await page.waitForTimeout(2500 * SLOW); await page.keyboard.up('KeyW'); const f = await st();
  ok('W walks', Math.hypot(f.x - e.x, f.z - e.z) > 0.5, Math.hypot(f.x - e.x, f.z - e.z).toFixed(1) + ' m');
  await touch('touchStart', 400, 400); await touch('touchMove', 480, 400); await touch('touchEnd'); await frames(); const g = await st();
  ok('a finger turns the view and does not take off', !g.fly && g.yaw < f.yaw - 0.1, (g.yaw - f.yaw).toFixed(2));
  if (E.OUT) await page.screenshot({ path: `${E.OUT}/pad_walk.png` });
  const n1 = await page.evaluate(() => window.__uses);
  await page.click('#flyMenu'); await frames(); ok('the menu button pauses', (await st()).kind === 'pause');
  await page.click('[data-act=resume]'); await frames(5); const h = await st();
  ok('Resume goes on, and neither click was a blow', !h.mode && await page.evaluate(() => window.__uses) === n1);
  await page.keyboard.press('KeyV'); await frames(); ok('V flies', (await st()).fly);
  await page.keyboard.press('KeyV'); await frames(); ok('V lands', !(await st()).fly);
  await ctx.close();
};
const phone = async () => {
  const { ctx, page, touch, frames, shown } = await start(390, 844);
  ok('a phone is offered only flying', !(await shown('btnNew')) && await shown('btnFly'));
  await page.tap('#btnFly'); await page.waitForFunction(() => game.state === 'playing'); await frames();
  await touch('touchStart', 195, 500); await touch('touchMove', 240, 500); await frames();
  ok('and a finger flies it', await page.evaluate(() => !!game.fly && !!game.flyTouch && !game.hasKeys)); await touch('touchEnd');
  await ctx.close();
};
await Promise.all([tablet(), phone()]);
console.log(logs.join('\n') || 'no errors');
await browser.close(); process.exit(failed() || logs.length ? 1 : 0);
