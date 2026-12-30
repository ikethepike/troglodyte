// tools/maptest.mjs — the map (src/game/map.js): the country goes on while it is out; it zooms on what is under the
// pointer, drags, takes a mark and a note without the letters walking you off, sets a course the compass shows, comes
// down into your lap as you walk and out of your hands when you are hurt, folds small, inks in what you see while you
// watch, and shows no place you have not found. PORT=5199 SEED=4242 node tools/maptest.mjs   (OUT=dir photographs it)
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT, browser = await launch(), page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
let bad = 0; const ok = (what, c, d = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what}   ${d}`); };
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 600000 });
// (the picture is not what is tested: without it, frames come fast enough to press keys against)
await page.evaluate(() => { game.newGame(); game.godMode = true; window.__draw = game.post.render; game.post.render = () => {}; game.lock = () => {}; });
await page.setViewportSize({ width: 1280, height: 720 });
const wait = (ms) => page.waitForTimeout(ms), shot = async (n) => { if (OUT) await page.screenshot({ path: `${OUT}/map_${n}.png` }); };
const settle = () => page.evaluate(() => { for (let i = 0; i < 60; i++) game.ui.map.update(0.05); });

const gaps = await page.evaluate(async () => { const { SITE_NAME } = await import('/src/game/sitenames.js'), { SIGNS } = await import('/src/game/mapsigns.js'); return [...Object.keys(SITE_NAME).filter((k) => !SIGNS[k]), ...WG.W().sites.map((s) => s.kind).filter((k) => !SIGNS[k])]; });
ok('every kind of place has a sign of its own', !gaps.length, gaps.join(', '));

await page.keyboard.press('KeyM'); await wait(500);
const t0 = await page.evaluate(() => ({ t: game.time, day: game.env.time, mode: game.ui.mode, up: !document.getElementById('mapScreen').classList.contains('hidden') })); await wait(700);
const t1 = await page.evaluate(() => ({ t: game.time, day: game.env.time }));
ok('M takes the map out, and the country goes on', t0.mode === 'map' && t0.up && t1.t > t0.t + 0.1 && t1.day > t0.day, `${(t1.t - t0.t).toFixed(2)} s passed`);
ok('its ground is drawn', await page.evaluate(() => !!game.ui.map.ground.gl && game.ui.map.ground.gl.getError() === 0));
ok('it lists no place you have not found', await page.evaluate(() => [...document.querySelectorAll('#mapList [data-site]')].every((b) => game.discovered.has(b.dataset.site) || /^start/.test(b.dataset.site))));
await settle(); await shot('open');

// ---- the hand on it
const box = await page.locator('#map').boundingBox(), at = [box.x + box.width * 0.7, box.y + box.height * 0.35];
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); const way = await page.evaluate(() => (game.player.pos.x < 0 ? -60 : 60)); // (away from the edge of the sheet, which it stops at)
await page.mouse.move(box.x + box.width / 2 + way, box.y + box.height / 2 - 40, { steps: 4 }); await page.mouse.up(); await settle();
const moved = await page.evaluate(() => { const M = game.ui.map, e = M.reckoned(); return { follow: M.follow, dx: (e.x - M.cam.x) / M.cam.mpp, marks: (game.marks || []).length }; });
ok('a drag moves the sheet and leaves no mark', !moved.follow && Math.abs(moved.dx - way) < 8 && !moved.marks, `${moved.dx.toFixed(0)} px`);
const under = () => page.evaluate(([x, y]) => { const M = game.ui.map, r = M.cv.getBoundingClientRect(), p = M.from(x - r.left, y - r.top); return { ...p, mpp: M.cam.mpp }; }, at);
await page.mouse.move(...at); const u0 = await under(); for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120); await wait(80); await settle(); const u1 = await under();
ok('the wheel comes in on what is under the pointer', u1.mpp < u0.mpp * 0.6 && Math.hypot(u1.x - u0.x, u1.z - u0.z) < 3 * u0.mpp, `${u0.mpp.toFixed(2)} → ${u1.mpp.toFixed(2)} m a pixel, ${Math.hypot(u1.x - u0.x, u1.z - u0.z).toFixed(1)} m off`);
await page.mouse.click(...at); await wait(120); const p0 = await page.evaluate(() => [game.player.pos.x, game.player.pos.z]);
await page.click('#mapCard [data-sign="water"]'); await page.click('#mapCard input'); await page.keyboard.type('sweet water, mbjw', { delay: 25 }); await wait(200);
const note = await page.evaluate(([x, z]) => ({ m: game.marks, mode: game.ui.mode, walked: Math.hypot(game.player.pos.x - x, game.player.pos.z - z) }), p0);
ok('a click pencils a mark, with a sign and a note, and the letters go to the note', note.m.length === 1 && note.m[0].sign === 'water' && note.m[0].note === 'sweet water, mbjw' && note.mode === 'map' && note.walked < 0.3, JSON.stringify(note));
await page.click('#mapCard [data-map="course"]'); await wait(150); await shot('mark');
ok('a course is set, and kept in the save', await page.evaluate(() => { game.save(true); return !!game.course && !!JSON.parse(localStorage.getItem('backcountry-save-v6')).course; }));
await page.mouse.click(at[0], at[1], { button: 'right' }); await wait(80); ok('a right click rubs it out, and the course with it', await page.evaluate(() => !game.marks.length && !game.course));

// ---- walking with it
await page.keyboard.down('KeyW'); await wait(1200); const low = await page.evaluate(([x, z]) => ({ low: document.getElementById('mapScreen').classList.contains('low'), d: Math.hypot(game.player.pos.x - x, game.player.pos.z - z) }), p0); await page.keyboard.up('KeyW'); await wait(1300);
ok('you walk with it, and it comes down into your lap and up again', low.low && low.d > 0.05 && await page.evaluate(() => !document.getElementById('mapScreen').classList.contains('low')), `${low.d.toFixed(1)} m`);
const yaw = await page.evaluate(() => { const c = document.getElementById('c'), y = game.player.yaw; c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.dispatchEvent(new MouseEvent('mousemove', { movementX: 50 })); dispatchEvent(new MouseEvent('mouseup')); const a = game.player.yaw; document.dispatchEvent(new MouseEvent('mousemove', { movementX: 50 })); return [y !== a, a === game.player.yaw]; });
ok('dragging the country turns your head, and letting go stops', yaw[0] && yaw[1]);
await page.evaluate(() => { game.player.stats.health = 80; }); await wait(300); ok('struck, you drop it', await page.evaluate(() => game.ui.mode === null && !game.ui.map.spread));

// ---- folded in the hand
await page.keyboard.press('KeyN'); await wait(300);
const f = await page.evaluate(() => { const g = game, M = g.ui.map, n = g.nav, P = g.player.pos; const r = { folded: M.folded, mode: g.ui.mode }; for (let i = 0; i < 40; i++) M.update(0.05);
  let k = -1; for (let q = 0; q < n.seen.length; q += 101) if (!n.seen[q]) { k = q; break; } n.seen[k] = 1; M.scan = 0; M.update(0.09); const a = M.ground.lay[k * 4 + 2]; for (let i = 0; i < 60; i++) M.update(0.09); return { ...r, a, b: M.ground.lay[k * 4 + 2] }; });
ok('N keeps it folded in your hand while you play', f.folded && f.mode === null); ok('what you see is inked in as you watch', f.a > 0 && f.a < 255 && f.b === 255, `${f.a} → ${f.b}`); await shot('folded');
await page.keyboard.press('KeyM'); await wait(200); const s1 = await page.evaluate(() => game.ui.map.spread); await page.keyboard.press('Escape'); await wait(200); const s2 = await page.evaluate(() => game.ui.map.spread || !game.ui.map.folded); await page.keyboard.press('KeyN'); await wait(200);
ok('M spreads it from there, Esc folds it again, N puts it away', s1 && !s2 && await page.evaluate(() => !game.ui.map.out && document.getElementById('mapScreen').classList.contains('hidden')));
// ---- up a tree: open at the top, down while your hands are on the limbs
const tree = await page.evaluate(() => { const g = game, C = g.climbswim, M = g.ui.map, was = [C.climb, g.look], out = []; C.climb = {}; for (const phase of ['top', 'down']) { g.look = { phase }; M.open(); M.update(0.01); out.push(M.spread); } [C.climb, g.look] = was; g.closeMenus(); return out; });
ok('at the top of a tree you can read it, and climbing puts it away', tree[0] && !tree[1], tree.join(', '));
// ---- things that would leave it in a bad way
await page.evaluate(() => game.ui.openMap()); await settle(); await wait(500);
{ const b = await page.locator('#map').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.evaluate(() => game.closeMenus()); await page.mouse.up(); ok('put away mid-drag, no finger is left on it', await page.evaluate(() => game.ui.map.fingers.size === 0 && !game.ui.map.drag)); }
ok('zoomed by the wheel and then by key, it comes to rest', await page.evaluate(() => { const M = game.ui.map; M.open(); M.follow = false; M.zoomBy(0.7, 100, 100); M.update(0.02); M.zoomBy(0.9); for (let i = 0; i < 200; i++) M.update(0.05); M.dirty = false; M.update(0.001); return !M.anchor && Math.hypot(M.to.x - M.cam.x, M.to.z - M.cam.z) < M.cam.mpp; }));
ok('a click while you walk does not shift the sheet from under it', await page.evaluate(() => { const M = game.ui.map, I = game.input; I.down.add('KeyW'); M.update(0.05); M.drag = { x: 1, y: 1, x0: 1, y0: 1 }; M.update(0.05); const low = M.el.classList.contains('low'); M.drag = null; I.down.delete('KeyW'); game.closeMenus(); return low; }));
// ---- it does not give away where you are
const tr = await page.evaluate(() => { const g = game, P = g.player.pos; g.trail = []; for (let i = 0; i <= 20; i++) g.trail.push([Math.round(P.x) - 300 + i * 15, Math.round(P.z), 0]); g.reck = { ex: P.x + 60, ez: P.z - 40, lx: P.x, lz: P.z, since: 150, bias: 0, scale: 1 }; const T = g.ui.map.trail(), a = g.trail[0], b = T[T.length - 1]; return [T[1][0] - P.x, T[1][1] - P.z, Math.hypot(a[0] - b[0], a[1] - b[1])]; });
ok('your trail ends where you reckon you are, and is true as far back as you were sure', Math.abs(tr[0] - 60) < 2 && Math.abs(tr[1] + 40) < 2 && tr[2] < 0.01, tr.map((v) => v.toFixed(1)).join(', '));
if (OUT) { await page.evaluate(() => { game.nav.seen.fill(1); WG.W().sites.forEach((s) => game.discovered.add(s.id)); game.ui.openMap(); game.ui.map.showAll(); }); await settle(); await wait(400); await shot('whole'); }
const ms = await page.evaluate(() => { const M = game.ui.map; M.open(); const t = performance.now(); for (let i = 0; i < 10; i++) M.takeIn(0.01); const a = performance.now(); for (let i = 0; i < 3; i++) M.build(); return [(a - t) / 10, (performance.now() - a) / 3]; });
ok('looking for what is new costs a frame little', ms[0] < 12, `${ms[0].toFixed(1)} ms, and its lines cut again in ${ms[1].toFixed(1)} ms`);
ok('it is gone when you die, folded or spread', await page.evaluate(() => { const M = game.ui.map; M.shut(); M.fold(true); M.open(); game.onDeath('cold'); return !M.out && document.getElementById('mapScreen').classList.contains('hidden') && !document.body.classList.contains('mapping'); }));
console.log(logs.slice(0, 8).join('\n') || 'no errors'); await browser.close(); console.log(bad || logs.length ? `${bad} failed` : 'all passed'); process.exit(bad || logs.length ? 1 : 0);
