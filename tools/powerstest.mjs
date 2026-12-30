// The powers you have while you fly (game/powers.js): fly up over a waiting hollow, look at it, and use each
// in turn - fire on the slope beside it, a bolt, the weather stepped through, the hollow brought down, the
// rivers sent up and let down, the clock run, the seasons turned - with a picture after each. Then a phone:
// a tap on the Fire slot lights the ground at the middle of the screen.
//   PART=slide|fire|weather|flood|time|phone: only that (they may be run side by side; none: all of it)
//   PORT=5341 SEED=9009 SEASON=autumn OUT=dir node tools/powerstest.mjs
import { launch } from './_launch.mjs';
import { mkdirSync } from 'fs';
const E = process.env, SEED = E.SEED || 9009, PORT = E.PORT || 5199, OUT = E.OUT || 'shots/powers';
mkdirSync(OUT, { recursive: true });
const URL = `http://localhost:${PORT}/?seed=${SEED}&season=${E.SEASON || 'autumn'}`;
const browser = await launch();
const logs = [], on = (p) => !E.PART || E.PART === p;
const watch = (page) => { page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); }); };
const ready = (page) => page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
// fly to a point off the target and look at it
const lookAt = (page, tx, tz, back, up, side = 0) => page.evaluate(([tx, tz, back, up, side]) => {
  const g = game, ty = g.groundY(tx, tz);
  const a = Math.random() * 0 + 0.7, cx = tx + Math.cos(a) * back - Math.sin(a) * side, cz = tz + Math.sin(a) * back + Math.cos(a) * side;
  const cy = Math.max(ty, g.groundY(cx, cz)) + up;
  g.fly.p.set(cx, cy, cz); g.fly.v.set(0, 0, 0);
  const dx = tx - cx, dz = tz - cz, dy = ty - cy;
  g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}, [tx, tz, back, up, side]);
const wait = (page, s) => page.waitForTimeout(s * 1000);
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const state = (page) => page.evaluate(() => { const g = game, M = g.powers.mark; return { power: g.powers.id, hint: g.powers.hint, mark: M && { x: M.x | 0, z: M.z | 0, d: M.d | 0 }, markShown: g.powers.markMesh.visible, burning: g.fire.burning.size, weather: g.env.kind, rain: +g.env.weather.rain.toFixed(2), wind: +g.env.weather.wind.toFixed(2), valleyT: +g.env.valleyTemp.toFixed(1), snow: +g.env.snowCover.toFixed(2), flood: { fast: +W_flood().fast.toFixed(2), slow: +W_flood().slow.toFixed(2) }, clock: g.env.clock, day: g.env.day, season: g.season, slides: g.slides.gone.length, sliding: !!g.slides.ev }; function W_flood() { return g._W.flood; } });

if (E.PART !== 'phone') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  watch(page);
  await page.goto(URL);
  await ready(page);
  await page.evaluate(async () => { game.newGame(); game.ui.hide(); game._W = WG.W(); /* (the game's own: importing the module again can give a second, empty one, once a file has changed under the server) */ });
  await wait(page, 1.5);
  await page.evaluate(() => { game.setFly(true); game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.env.nextWeather = 900; });
  // a waiting hollow near the start, and dry fuel beside it
  const T = await page.evaluate(() => {
    const W = game._W, P = game.player.pos, sl = game.slides;
    const list = (W.slideSites || []).map((S, k) => ({ S, k, d: Math.hypot(S.x - P.x, S.z - P.z) })).filter((o) => o.d > 150 && o.S.Ls > 25).sort((a, b) => a.d - b.d);
    const o = list[0]; const S = o.S;
    return { k: o.k, x: S.x + S.ux * S.Ls * 0.5, z: S.z + S.uz * S.Ls * 0.5, ux: S.ux, uz: S.uz, L: S.Ls + S.Ld, d: o.d | 0, n: list.length };
  });
  console.log('hollow', JSON.stringify(T));
  // move the camera there, and let the chunks come in
  await lookAt(page, T.x - T.ux * 30, T.z - T.uz * 30, 230, 60, 120);
  await wait(page, 6);

  if (on('slide')) {
  // ---- landslide: the mark is the hollow's outline
  await page.evaluate(() => game.powers.select(3));
  await wait(page, 0.5);
  console.log('slide aim', JSON.stringify(await state(page)));
  await shot(page, '1_slide_aim');
  await page.evaluate(() => game.powers.use());
  await wait(page, 4); await shot(page, '2_slide_going');
  await wait(page, 10); await shot(page, '3_slide_gone');
  console.log('slide after', JSON.stringify(await state(page)));

  }
  if (on('fire')) {
  // ---- fire: on the ground beside the hollow
  await page.evaluate(() => game.powers.select(0));
  const F = await page.evaluate(([x, z, ux, uz]) => {
    // somewhere with fuel beside it, a little off the slide
    const f = game.fire; if (!f.fuelType) f.buildFuels();
    for (let r = 40; r < 300; r += 10) for (let a = 0; a < 12; a++) { const px = x + Math.cos(a / 2) * r, pz = z + Math.sin(a / 2) * r, k = (game._W.H ? 0 : 0); const ci = Math.floor((px + WG.HALF) / 8), cj = Math.floor((pz + WG.HALF) / 8); const kk = cj * WG.GRID + ci; const t = f.fuel(kk); if (t >= 2 && f.moisture(kk) < 0.2) return { x: px, z: pz }; }
    return { x: x + 60, z: z + 60 };
  }, [T.x, T.z, T.ux, T.uz]);
  await lookAt(page, F.x, F.z, 140, 45, 40);
  await page.evaluate(() => game.powers.setSky(5)); // (a gale behind it)
  await wait(page, 8);
  console.log('fire aim', JSON.stringify(await state(page)));
  await shot(page, '4_fire_aim');
  await page.evaluate(() => game.powers.use());
  await wait(page, 1); console.log('fire lit', JSON.stringify(await state(page)));
  await wait(page, 25); await shot(page, '5_fire_25s');
  await wait(page, 30); await shot(page, '5b_fire_55s'); console.log('fire 55s', JSON.stringify(await state(page)));
  console.log('fire 25s', JSON.stringify(await state(page)));

  // ---- lightning into the same slope
  await page.evaluate(() => game.powers.select(1));
  await wait(page, 0.3);
  await page.evaluate(() => game.powers.use());
  await wait(page, 0.08); await shot(page, '6_bolt');
  // ---- put it out
  await page.evaluate(() => { game.powers.select(0); });
  await wait(page, 0.3);
  await page.evaluate(() => game.powers.use(true));
  await wait(page, 1); console.log('quenched', JSON.stringify(await state(page)));

  }
  if (on('weather')) {
  // ---- weather: step through, a picture of each
  await page.evaluate(() => game.powers.select(2));
  await lookAt(page, T.x, T.z, 300, 120);
  for (let i = 0; i < 7; i++) {
    await page.evaluate(() => game.powers.use());
    await wait(page, 9);
    const s = await state(page); console.log('weather', i, JSON.stringify({ hint: s.hint, kind: s.weather, rain: s.rain, wind: s.wind, valleyT: s.valleyT, snow: s.snow }));
    await shot(page, `7_weather_${i}`);
  }
  await page.evaluate(() => { game.powers.setSky(0); });
  await wait(page, 8);

  }
  if (on('flood')) {
  // ---- flood: up twice, then down
  await page.evaluate(() => { const W = game._W, rv = W.rivers.slice().sort((a, b) => (b[0].ord || 0) - (a[0].ord || 0))[0], p = rv[Math.floor(rv.length / 2)]; window._rv = p; });
  const RV = await page.evaluate(() => ({ x: _rv.x, z: _rv.z }));
  await lookAt(page, RV.x, RV.z, 70, 30);
  await page.evaluate(() => game.powers.select(4));
  await wait(page, 4); await shot(page, '8_flood_0');
  const lvl = () => page.evaluate(([x, z]) => game.waterAt?.(x, z)?.level ?? null, [RV.x, RV.z]);
  console.log('river level before', await lvl());
  await page.evaluate(() => game.powers.use()); await wait(page, 5); await page.evaluate(() => game.powers.use()); await wait(page, 12); if (!await page.evaluate(() => game.freshet.sent.size)) logs.push('FAIL: no crest sent');
  console.log('flood up', JSON.stringify((await state(page)).flood), 'level', await lvl());
  await shot(page, '9_flood_up');
  await page.evaluate(() => game.powers.use(true)); await wait(page, 12);
  console.log('flood down', JSON.stringify((await state(page)).flood), 'level', await lvl());

  }
  if (on('time')) {
  // ---- time: held (as a finger on the slot does)
  await lookAt(page, T.x, T.z, 300, 120);
  await page.evaluate(() => { game.powers.select(5); game.powers.held = { i: 5 }; });
  const t0 = await state(page); await wait(page, 4); await page.evaluate(() => { game.powers.held = null; });
  const t1 = await state(page); console.log('time held 4s', t0.clock, 'day', t0.day, '->', t1.clock, 'day', t1.day);
  await shot(page, '10_time');
  await page.evaluate(() => { game.env.time = 0.45; });

  // ---- seasons round
  await page.evaluate(() => game.powers.select(6));
  for (let i = 0; i < 4; i++) { await page.evaluate(() => game.powers.use()); await wait(page, 3); const s = await state(page); console.log('season', s.season, 'snow', s.snow); await shot(page, `11_season_${s.season}`); }
  }
  // ---- land again: the hotbar is back and the mark gone
  await page.keyboard.press('KeyV'); await wait(page, 0.5);
  console.log('landed', await page.evaluate(() => ({ fly: !!game.fly, mark: game.powers.markMesh.visible, bar: getComputedStyle(document.getElementById('powers')).display, hotbar: getComputedStyle(document.getElementById('hotbar')).display })));
  await page.close();
}
// ---- a phone: a tap on Fire
if (!E.NOPHONE && on('phone')) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); watch(page);
  await page.goto(URL);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed && getComputedStyle(document.getElementById('titlemenu')).visibility === 'visible', null, { timeout: 180000 });
  await page.tap('#btnFly'); await wait(page, 2);
  await page.evaluate(() => { game.player.pitch = -0.5; game.env.time = 0.45; });
  await wait(page, 1.5);
  const before = await page.evaluate(() => ({ burning: game.fire.burning.size, mark: game.powers.mark && game.powers.mark.d | 0, hint: game.powers.hint }));
  // (a real finger, as flytest gives it: down and up on the slot)
  const r = await page.evaluate(() => { const b = document.querySelector('#powers .slot').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, hit: document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('.slot') ? 'slot' : 'NOT the slot' }; });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y, id: 1 }] }); await wait(page, 0.08);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  console.log('under the finger:', r.hit, 'flying still:', await page.evaluate(() => !!game.fly));
  await wait(page, 1.5);
  const after = await page.evaluate(() => ({ burning: game.fire.burning.size, sel: game.powers.id }));
  console.log('phone fire tap', JSON.stringify(before), '->', JSON.stringify(after));
  await shot(page, 'phone_powers');
  await ctx.close();
}
console.log(logs.slice(0, 12).join('\n') || 'no errors');
await browser.close(); process.exit(logs.length ? 1 : 0);
