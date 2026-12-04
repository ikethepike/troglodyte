// The habitat map ecology.js reads off a world (oak, hemlock, open, cover, water, burn: 64 x 64 cells), written
// to a file so tools/popsim.mjs can run the food web for decades in node without the browser.
//   PORT=5199 SEED=4242 OUT=habitat.json node tools/ecodump.mjs
import { launch } from './_launch.mjs';
import { writeFileSync } from 'fs';
const E = process.env;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
const d = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.eco.update(1.1);
  const e = game.eco, A = (a) => Array.from(a, (v) => +v.toFixed(3));
  return { seed: game.seed, half: e.HALF, oak: A(e.oak), hem: A(e.hem), open: A(e.open), dens: A(e.dens), wat: A(e.wat), burn: A(e.burn), spinMs: e.spinMs, census: e.census() };
});
writeFileSync(E.OUT || 'habitat.json', JSON.stringify(d));
console.log(`seed ${d.seed}: spin-up ${d.spinMs?.toFixed(0)} ms; census`, JSON.stringify(d.census));
console.log(logs.join('\n') || 'no errors');
await browser.close();
