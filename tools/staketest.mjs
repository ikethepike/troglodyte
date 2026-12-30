// tools/staketest.mjs — the walk is kept at rest, field notes outlive you.
// A new walk, a note learned, a quit (one-time place), a death: wake at the last rest, not the quit;
// the note is still known after a reload and in a new world.
import { launch } from './_launch.mjs';
const seed = process.env.SEED || '4242';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
const ready = () => page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
const playing = () => page.waitForFunction(() => window.game?.state === 'playing', null, { timeout: 120000 });
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}`);
await page.evaluate(() => { localStorage.removeItem('holler-notes-v1'); localStorage.removeItem('backcountry-save-v5'); localStorage.removeItem('backcountry-suspend-v5'); });
await page.reload(); await ready();
await page.evaluate(() => window.game.newGame()); await page.waitForTimeout(800);
const rest = await page.evaluate(() => { const g = window.game; g.learn('ford'); return [g.player.pos.x, g.player.pos.z]; });
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('holler-notes-v1')).includes('ford')), 'a note learned is written down at once');
// walk off a way and quit: a one-time place
await page.evaluate(() => { const g = window.game; g.player.spawn(g.player.pos.x + 60, g.player.pos.z + 60, 0); g.toTitle(); });
await ready();
ok(await page.evaluate(() => !!localStorage.getItem('backcountry-suspend-v5')), 'quitting keeps a place to come back to');
await page.evaluate(() => window.game.loadGame()); await playing();
const back = await page.evaluate(() => [window.game.player.pos.x, window.game.player.pos.z]);
ok(Math.hypot(back[0] - rest[0] - 60, back[1] - rest[1] - 60) < 3, 'Continue picks up where you quit');
ok(await page.evaluate(() => !localStorage.getItem('backcountry-suspend-v5')), '…once');
ok(await page.evaluate(() => window.game.notes.has('ford')), 'the note is known after the reload');
// die: wake at the last rest, not where you quit
await page.evaluate(() => { const g = window.game; g.player.hurt(500, 'tree'); });
await page.waitForFunction(() => document.querySelector('[data-act="load"]'), null, { timeout: 5000 });
const txt = await page.evaluate(() => document.getElementById('panelInner')?.innerText || '');
ok(/field note/.test(txt), 'the death screen says what goes with you');
await page.click('[data-act="load"]'); await ready().catch(() => {}); await playing();
const woke = await page.evaluate(() => [window.game.player.pos.x, window.game.player.pos.z]);
ok(Math.hypot(woke[0] - rest[0], woke[1] - rest[1]) < 3, 'death wakes you at your last rest, not where you quit');
// a new world keeps what you learned
await page.evaluate(() => window.game.restart(777)); await ready();
await page.evaluate(() => window.game.newGame()); await page.waitForTimeout(500);
ok(await page.evaluate(() => window.game.notes.has('ford')), 'a new world, and you still know it');
ok(await page.evaluate(() => !document.querySelector('[data-act="save"]')), 'no save-anywhere button');
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await page.evaluate(() => { localStorage.removeItem('holler-notes-v1'); });
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
