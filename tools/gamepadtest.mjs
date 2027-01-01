// A made-up gamepad, from the title to a walk: menus, sticks, buttons, the book, the map and the pause.
//   SEED=9009 PORT=5199 node tools/gamepadtest.mjs
import { launch } from './_launch.mjs';
import { ok, failed } from './_page.mjs';
const E = process.env, browser = await launch(), logs = [], page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
page.setDefaultTimeout(60000); page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.addInitScript(() => {
  window.__pad = { connected: true, mapping: 'standard', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  navigator.getGamepads = () => [window.__pad]; document.hasFocus = () => true;
});
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed && getComputedStyle(document.getElementById('titlemenu')).visibility === 'visible', null, { timeout: 180000 });
const frames = (n = 3) => page.evaluate((n) => new Promise((r) => { const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); }), n);
const set = (i, v) => page.evaluate(([i, v]) => { __pad.buttons[i] = { pressed: !!v, value: v }; }, [i, v]);
const tap = async (i) => { await set(i, 1); await frames(); await set(i, 0); await frames(); };
const axes = (...a) => page.evaluate((a) => { __pad.axes = a; }, a);
const st = () => page.evaluate(() => ({ yaw: game.player.yaw, x: game.player.pos.x, z: game.player.pos.z, v: Math.hypot(game.player.vel.x, game.player.vel.z), mode: game.ui.mode, kind: game.ui.panelKind, page: game.ui.book.page, held: game.hotbar.held, crouch: game.player.crouch, mx: game.ui.map.to?.x }));
await tap(13); ok('the D-pad picks on the title', await page.evaluate(() => !!document.querySelector('#title .padsel')));
await tap(12); await tap(0); ok('A opens the walk', (await st()).kind === 'intro');
await tap(0); await page.waitForFunction(() => game.state === 'playing' && !game.ui.mode); await frames(30);
await page.evaluate(() => { game.godMode = true; window.__uses = 0; const u = game.hotbar.use; game.hotbar.use = function (...a) { __uses++; return u.apply(this, a); }; });
const a = await st(); await axes(0, 0, 1, 0); await frames(15); await axes(0, 0, 0, 0); const b = await st();
ok('the right stick looks', b.yaw < a.yaw - 0.1, (b.yaw - a.yaw).toFixed(2));
await axes(0, -1, 0, 0); await page.waitForTimeout(2500); const c = await st(); await axes(0, 0, 0, 0); await frames(20);
ok('the left stick walks', Math.hypot(c.x - b.x, c.z - b.z) > 0.5, Math.hypot(c.x - b.x, c.z - b.z).toFixed(1) + ' m');
await tap(7); ok('RT uses what is in hand', await page.evaluate(() => __uses) === 1);
await tap(5); ok('RB changes it', (await st()).held !== c.held);
await set(1, 1); await frames(); ok('B crouches', (await st()).crouch); await set(1, 0); await frames();
await tap(8); ok('Back opens the satchel', (await st()).page === 'satchel');
await tap(5); ok('RB turns the page', (await st()).page === 'make'); await tap(1); ok('B shuts it', !(await st()).mode);
await tap(11); const m = await st(); await axes(0, 0, 1, 0); await frames(10); await axes(0, 0, 0, 0); const n = await st();
ok('the map opens and moves', m.mode === 'map' && n.mx > m.mx); await tap(1); ok('B puts it away', !(await st()).mode);
await tap(9); ok('Start pauses', (await st()).kind === 'pause');
await tap(13); await tap(13); await tap(0); ok('settings by pad', await page.evaluate(() => game.ui.page === 'settings'));
for (let i = 0; i < 3; i++) await tap(13);
const s0 = await page.evaluate(() => game.settings.sens); await tap(15); ok('a slider moves', await page.evaluate(() => game.settings.sens) > s0);
await tap(9); ok('Start resumes', !(await st()).mode);
console.log(logs.join('\n') || 'no errors');
await browser.close(); process.exit(failed() || logs.length ? 1 : 0);
