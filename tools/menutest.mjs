// The menus: the satchel, the bench, the journal, the map and the pause menu, with everything there is to carry
// in the satchel and every note learned. Nothing may spill out of its frame at any window size; every recipe must
// yield what the bench says it will; the pages turn by key; Esc pauses and Esc resumes, and the world stands still between.
//   PORT=5199 SEED=4242 node tools/menutest.mjs        (OUT=dir also photographs every page)
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT, URL = `http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 320, height: 180 } }); // (small while it boots: on a software renderer that is most of the run)
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 200)); });
let fails = 0; const ok = (name, cond, note = '') => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? '   [' + note + ']' : ''}`); };
await page.addInitScript(() => { navigator.getGamepads = () => []; }); // (not whatever pad is on this machine)
await page.goto(URL);
await page.waitForFunction(() => window.game?.state === 'title' && window.game.warmed, null, { timeout: 600000 });
// (the picture is not what is tested: without the drawing, frames come fast enough to press keys against)
await page.evaluate(() => { game.newGame(); game.godMode = true; game.post.render = () => {}; });
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
const press = async (k) => { await page.keyboard.press(k); await frame(); };
const at = () => page.evaluate(() => game.ui.mode === 'map' ? 'map' : game.ui.panelKind);
await page.setViewportSize({ width: 1280, height: 720 }); await frame();

// ---- nothing missing from the book's tables
const gaps = await page.evaluate(async () => {
  const D = await import('/src/game/data.js'), B = await import('/src/game/bookdata.js'), I = await import('/src/game/icons.js'), out = B.UNFILED.map((u) => 'unfiled: ' + u);
  const pocket = B.POCKETS.flatMap((p) => p[2]), noted = B.CHAPTERS.flatMap((c) => Object.keys(c[2]));
  for (const k of Object.keys(D.ITEMS)) { if (pocket.filter((q) => q === k).length !== 1) out.push('pocket: ' + k); if (!I.ICONS[k]) out.push('drawing: ' + k); }
  for (const r of D.RECIPES) { const m = B.MAKES[r.id]; if (!m) out.push('makes: ' + r.id); else if (!I.ICONS[m.icon || m.out?.[0]]) out.push('recipe drawing: ' + r.id); }
  for (const n of Object.keys(D.NOTES)) if (noted.filter((q) => q === n).length !== 1) out.push('chapter: ' + n);
  for (const n of noted) if (!D.NOTES[n]) out.push('no such note: ' + n);
  for (const k of pocket) if (!D.ITEMS[k]) out.push('no such item: ' + k);
  return out;
});
ok('every item, recipe and note has its place and drawing', !gaps.length, gaps.join(', '));

// ---- Esc
await press('Escape'); ok('Esc pauses', await at() === 'pause', await at());
const t0 = await page.evaluate(() => { game.later(0.05, () => { window.came = true; }); return [game.time, game.env.time]; });
await page.waitForTimeout(500);
const t1 = await page.evaluate(() => [game.time, game.env.time, !!window.came]);
ok('the world stands still while paused', t0[0] === t1[0] && t0[1] === t1[1] && !t1[2]);
await press('Escape'); ok('Esc again resumes', await at() === null, String(await at()));
await page.waitForTimeout(400); ok('and time goes on', await page.evaluate((t) => game.time > t && window.came === true, t0[0]));
// a browser refuses the mouse for a moment after an Esc: the view turns without it, and the next key asks again
const asked = await page.evaluate(() => { const c = game.renderer.domElement, was = c.requestPointerLock; let n = 0; c.requestPointerLock = () => { n++; return Promise.reject(new DOMException('', 'SecurityError')); };
  game.locked = false; game.ui.openPause(); game.onEscape(); const first = n, yaw = game.player.yaw; game.glance = null;
  document.dispatchEvent(new MouseEvent('mousemove', { movementX: 40 })); game.triedLock = -1e9; dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
  c.requestPointerLock = was; return [first, n, game.player.yaw !== yaw]; });
ok('refused the mouse, you can still look, and the next key asks for it again', asked[0] === 1 && asked[1] === 2 && asked[2], asked.join(', '));
// a fade to something (sleep, two hours at the creek) waits too: pausing in the middle of one must not let it happen behind the menu
await page.evaluate(() => { window.slept = false; game.fadeTo(() => { window.slept = true; }, 0.4); }); await press('Escape'); await page.waitForTimeout(900);
const early = await page.evaluate(() => window.slept); await press('Escape'); await page.waitForTimeout(1200);
ok('a fade waits for the menu to shut, and then goes on', !early && await page.evaluate(() => window.slept));
// the browser's own Esc: it lets the mouse go and may send the key too, which must not shut the menu it opened
await page.evaluate(() => { game.ui.hide(); game.suppressPause = false; document.dispatchEvent(new Event('pointerlockchange')); dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); });
ok('the Esc that frees the mouse pauses, once', await at() === 'pause');
await page.waitForTimeout(300); await press('Escape'); ok('the next one resumes', await at() === null);
for (const [k, p] of [['Tab', 'satchel'], ['KeyB', 'make'], ['KeyJ', 'journal'], ['KeyM', 'map']]) {
  await press(k); const a = await at(); await press(k); const b = await at(); await press(k); await press('Escape'); const c = await at();
  ok(`${k} opens the ${p}, and it or Esc shuts it`, a === p && b === null && c === null, `${a}, ${b}, ${c}`);
}
await press('Tab'); await press('KeyE'); const e1 = await at(); await press('KeyJ'); const e2 = await at(); await press('KeyE'); const e3 = await at(); await press('KeyQ'); const e4 = await at(); await press('Escape');
ok('E and Q turn the page, and one page goes straight to another', e1 === 'make' && e2 === 'journal' && e3 === 'satchel' && e4 === 'journal', [e1, e2, e3, e4].join(', '));

// ---- nothing spills
await page.evaluate(async () => {
  const { NOTES } = await import('/src/game/data.js'), W = WG.W(), g = game;
  for (const k of Object.keys(__DATA.ITEMS)) g.inv.add(k, k === 'sticks' ? 140 : 12);
  for (const k of ['coat', 'cap', 'boots']) g.worn.add(k);
  for (const n of Object.keys(NOTES)) { g.notes.add(n); g.ui.book.fresh.add(n); }
  g.settings.folk = true; W.sites.forEach((s) => g.discovered.add(s.id));
  for (let d = 1; d < 9; d++) for (const [t, k] of [['you came on the raw scar of a landslide, and it was a long way round it by any road.', 'slide'], ['you made fire with a bow drill.', 'fire'], ['a rattlesnake buzzed at you from its stone.', 'note']]) g.story.push({ text: t, kind: k, day: d, hr: 7 + d, x: 0, z: 0 });
});
// what hangs out of the frame, is wider than its column, or is cut off inside a thing that does not scroll
// (PAD=1: with a gamepad's names for things in place of the keys)
const spill = async () => { if (E.PAD) await page.evaluate(async () => { const { inHand } = await import('/src/game/padwords.js'); inHand(false); inHand(true, 'Xbox'); }); return spillAs(); };
const spillAs = () => page.evaluate(() => {
  const bad = [], map = game.ui.mode === 'map'; if (map) for (const a of document.querySelector('#mapScreen').getAnimations({ subtree: true })) a.finish(); // (unfolded)
  const root = document.querySelector(map ? '#mapScreen .sheet' : '#panelInner'), F = root.getBoundingClientRect();
  if (F.left < 0 || F.top < 0 || F.right > innerWidth + 1 || F.bottom > innerHeight + 1) bad.push('the frame itself');
  for (const e of root.querySelectorAll('*')) {
    if (e.closest('svg') && e.tagName !== 'svg' || e.closest('#mapCard')) continue;
    const r = e.getBoundingClientRect(); if (!r.width) continue;
    const name = e.tagName.toLowerCase() + '.' + (e.className.baseVal ?? e.className) + ' "' + (e.textContent || '').trim().slice(0, 24) + '"', s = e.parentElement.closest('.scroll, .you');
    const B = (s || root).getBoundingClientRect();
    if (r.right > B.right + 1 || r.left < B.left - 1) bad.push('sideways: ' + name);
    if (!s && (r.bottom > B.bottom + 1 || r.top < B.top - 1)) bad.push('below: ' + name);
    if (e.tagName !== 'svg' && e.tagName !== 'SELECT' && e.scrollWidth > e.clientWidth + 1 && e.clientWidth) bad.push('too wide: ' + name);
    if (e.tagName === 'BUTTON' && e.scrollHeight > e.clientHeight + 1) bad.push('too tall: ' + name);
  }
  return [...new Set(bad)];
});
const views = [['satchel', () => game.openBook('satchel')], ['make', () => game.openBook('make')], ['make_need', () => { const b = game.ui.book; b.recipe = 'leanto'; b.render(); }],
  ['today', () => game.openBook('journal')], ...['walk', 'places', 'land', 'folk'].map((l) => [l, `game.ui.book.turnLeaf('${l}')`]), ['map', () => game.openBook('map')],
  ['pause', () => game.ui.openPause()], ['settings', () => game.ui.openPause('settings')], ['controls', () => game.ui.openPause('controls')]];
for (const [w, h] of [[1280, 720], [1920, 1080], [1024, 768], [960, 540], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h }); const bad = [];
  for (const [name, fn] of views) {
    await page.evaluate(fn); await frame();
    for (const s of await spill()) bad.push(`${name}: ${s}`);
    if (OUT) await page.screenshot({ path: `${OUT}/${w}_${name}.png` });
  }
  ok(`nothing spills at ${w}×${h}`, !bad.length, bad.slice(0, 8).join(' | '));
}
await page.setViewportSize({ width: 1280, height: 720 });

// ---- using and making
await page.evaluate(() => { game.player.stats.hunger = 30; game.openBook('satchel'); game.ui.book.pocket = 'food'; game.ui.book.render(); });
await page.click('[data-item="canned"]'); await page.click('.act');
ok('eating from the satchel feeds you, takes one, and says so', await page.evaluate(() => game.player.stats.hunger >= 60 && game.inv.count('canned') === 11 && /beans/i.test(document.getElementById('bookSay').textContent)));
const jerky = await page.evaluate(() => game.inv.count('jerky'));
{ const r = await (await page.$('[data-item="jerky"]')).boundingBox(); await page.mouse.dblclick(r.x + 20, r.y + 20); }
ok('a double click uses it', await page.evaluate((n) => game.inv.count('jerky') === n - 1, jerky));
await press('ArrowRight'); ok('the arrows move along', await page.evaluate(() => game.ui.book.item !== 'jerky'), await page.evaluate(() => game.ui.book.item));
await page.click('.peg[data-item="gloves"]'); await press('Enter'); ok('Enter puts the gloves on', await page.evaluate(() => game.worn.has('gloves')));
const made = await page.evaluate(async () => {
  const { MAKES } = await import('/src/game/bookdata.js'), g = game, bad = [];
  g.nearFire = () => true; g.forage.atRunningWater = () => true; g.fadeTo = (f) => f();
  for (const r of __DATA.RECIPES) {
    if (['campfire', 'bowdrill', 'leanto', 'rack', 'woodpile', 'snowhole', 'stuff'].includes(r.id)) continue; // (these want ground to stand on: worktest, hearthtest)
    for (const [k, n] of Object.entries(r.needs)) if (g.inv.count(k) < n + 2) g.inv.add(k, 5);
    g.openBook('make'); const b = g.ui.book; b.recipe = r.id; b.render();
    const before = new Map(g.inv.m); document.querySelector('.act').click();
    const want = new Map(before); for (const [k, n] of Object.entries(r.needs)) if (!r.keep?.includes(k)) want.set(k, want.get(k) - n);
    const o = MAKES[r.id].out; if (o) want.set(o[0], (want.get(o[0]) || 0) + o[1]);
    for (const k of new Set([...want.keys(), ...g.inv.m.keys()])) if ((want.get(k) || 0) !== g.inv.count(k)) bad.push(`${r.id}: ${k} ${g.inv.count(k)}, not ${want.get(k) || 0}`);
    if (!MAKES[r.id].shut && !document.getElementById('bookSay').textContent) bad.push(r.id + ' says nothing');
  }
  return bad;
});
ok('every recipe yields what the bench says', !made.length, made.join(', '));
await page.evaluate(() => { game.inv.m.clear(); game.worn.clear(); game.openBook('satchel'); }); await frame(); const none = await spill();
ok('an empty satchel is still a page', !none.length && await page.evaluate(() => /empty/.test(document.getElementById('panelInner').textContent)));
await press('KeyB'); ok('and an empty bench', await page.evaluate(() => !!document.querySelector('.rec') && document.querySelector('.act').disabled));
console.log(logs.slice(0, 10).join('\n') || 'no errors');
await browser.close(); process.exit(fails || logs.length ? 1 : 0);
