// A contact sheet of every animal in its poses, from the game's own bodies and animation, without loading a world
// (seconds, not minutes: faunaview.mjs has them in the game's own light and ink).
//   PORT=5199 OUT=dir node tools/bestiary.mjs     (ONLY=deer,bear picks sheets; VIEW=0..6.28 walks round them)
import { launch } from './_launch.mjs';
const E = process.env, base = `http://localhost:${E.PORT || 5199}`;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.route('**/__studio', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><canvas id=c width=1500 height=900></canvas>' }));
await page.goto(base + '/__studio');
const names = await page.evaluate(async () => { const { SHEETS } = await import('/tools/bestiary.sheets.js'); return Object.keys(SHEETS); });
for (const n of names) {
  if (E.ONLY && !E.ONLY.split(',').includes(n)) continue;
  const cells = await page.evaluate(async ([n, view]) => { const { draw } = await import('/tools/bestiary.sheets.js'); return draw(n, view); }, [n, E.VIEW ? +E.VIEW : null]);
  await page.screenshot({ path: `${E.OUT || '.'}/bestiary_${n}.png` }); console.log(n, cells);
}
console.log(logs.join('\n') || 'no errors'); await browser.close(); process.exit(logs.length ? 1 : 0);
