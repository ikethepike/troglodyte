// A page with the game loaded and its world made, for the tools that only step the simulations: small, with the frame loop
// stopped once it is up (rAF held), so on a machine with no graphics card the drawing doesn't take the time.
import { launch } from './_launch.mjs';
export async function open(q, { frames = false, w = 480, h = 300 } = {}) {
  const browser = await launch(), page = await browser.newPage({ viewport: { width: w, height: h } }), logs = [];
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
  page.on('console', (m) => { if (m.type() === 'error' || /THREE.*(error|ERROR)/.test(m.text())) logs.push('CONSOLE: ' + m.text().slice(0, 900)); });
  if (!frames) await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.__hold = false; window.requestAnimationFrame = (f) => (window.__hold ? 0 : raf(f)); });
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?${q}`);
  await page.waitForFunction((f) => window.game && game.state === 'title' && (game.warmed || !f), frames, { timeout: 110000 });
  if (!frames) await page.evaluate(() => { window.__hold = true; });
  return { browser, page, logs };
}
let bad = 0; export const ok = (what, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${what}  ${d}`); return c; };
export const failed = () => bad;
