// The food web's census as a picture: one small chart per kind (each on its own scale), the winters shaded,
// the mast years marked. Reads tools/popsim.mjs's CSV.
//   CSV=pop.csv OUT=pop.png node tools/popchart.mjs        (TITLE=... for the heading)
import { readFileSync, writeFileSync } from 'fs';
import { launch } from './_launch.mjs';
const E = process.env, rows = readFileSync(E.CSV || 'pop.csv', 'utf8').trim().split('\n');
const head = rows.shift().split(','), D = rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [head[i], isNaN(+v) ? v : +v])));
const panels = [
  ['deer', 'Deer (with the year’s fawns)'], ['rabbit', 'Rabbits'], ['coyote', 'Coyotes (grown)'],
  ['fatCoy', 'Coyote condition (0 starving – 1 fat)'], ['turkey', 'Turkeys (with poults)'], ['squirrel', 'Squirrels'],
  ['bear', 'Black bears (grown)'], ['fatDeer', 'Deer condition (0 starving – 1 fat)'], ['browse', 'Browse standing (share of what the land grows)'],
];
const W = 360, H = 150, M = { l: 44, r: 10, t: 26, b: 22 }, n = D.length, x = (i) => M.l + (i / (n - 1)) * (W - M.l - M.r);
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
const svg = ([k, title]) => {
  const vals = D.map((d) => d[k]), frac = k.startsWith('fat') || k === 'browse', top = frac ? 1 : nice(Math.max(...vals) * 1.05);
  const y = (v) => M.t + (1 - v / top) * (H - M.t - M.b);
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><text x="${M.l}" y="15" class="t">${title}</text>`;
  D.forEach((d, i) => { if (d.season === 'winter') s += `<rect x="${x(i) - (W - M.l - M.r) / (n - 1) / 2}" y="${M.t}" width="${(W - M.l - M.r) / (n - 1)}" height="${H - M.t - M.b}" class="w"/>`; });
  for (let q = 0; q <= 2; q++) { const v = (top * q) / 2, yy = y(v); s += `<line x1="${M.l}" x2="${W - M.r}" y1="${yy}" y2="${yy}" class="g"/><text x="${M.l - 6}" y="${yy + 4}" class="a" text-anchor="end">${frac ? v.toFixed(1) : Math.round(v)}</text>`; }
  D.forEach((d, i) => { if (d.season === 'spring' && d.year % 5 === 0) s += `<text x="${x(i)}" y="${H - 6}" class="a" text-anchor="middle">yr ${d.year}</text>`; });
  s += `<path d="${vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')}" class="l"/>`;
  D.forEach((d, i) => { s += `<circle cx="${x(i)}" cy="${y(d[k])}" r="6" class="hit"><title>year ${d.year} ${d.season}: ${frac ? (+d[k]).toFixed(2) : Math.round(d[k])}</title></circle>`; });
  return s + '</svg>';
};
const mast = D.filter((d) => d.season === 'autumn').map((d) => `<span class="m m${d.mast >= 1 ? 'h' : d.mast < 0.3 ? 'f' : 'n'}" title="year ${d.year}">${d.mast >= 1 ? 'heavy' : d.mast < 0.3 ? 'failed' : 'fair'}</span>`).join('');
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
.viz-root{--surface-1:#fff;--text-primary:#191919;--text-secondary:#666;--grid:#e6e6e6;--winter:#eef3fa;--series-1:#257de0;
 font:13px system-ui,-apple-system,sans-serif;background:var(--surface-1);color:var(--text-primary);padding:18px;width:${W * 3 + 40}px}
h1{font-size:17px;margin:0 0 4px} p{margin:0 0 12px;color:var(--text-secondary)}
.grid{display:grid;grid-template-columns:repeat(3,${W}px);gap:6px 10px}
.t{font-size:12px;font-weight:600;fill:var(--text-primary)} .a{font-size:10px;fill:var(--text-secondary)}
.g{stroke:var(--grid);stroke-width:1} .w{fill:var(--winter)} .l{fill:none;stroke:var(--series-1);stroke-width:2;stroke-linejoin:round}
.hit{fill:transparent} .hit:hover{fill:var(--series-1);fill-opacity:.25}
.mast{margin-top:10px;color:var(--text-secondary);font-size:11px} .m{display:inline-block;padding:1px 4px;margin:0 2px 2px 0;border-radius:3px;border:1px solid var(--grid)}
.mh{font-weight:700;color:var(--text-primary)} .mf{text-decoration:line-through}
</style></head><body><div class="viz-root"><h1>${E.TITLE || 'The food web over the years'}</h1>
<p>A census every season of one world, run by tools/popsim.mjs. Shaded bands are winters. Each chart has its own scale.</p>
<div class="grid">${panels.map(svg).join('')}</div><div class="mast">Acorn mast, autumn by autumn: ${mast}</div></div></body></html>`;
const out = E.OUT || 'pop.png', page = await (await launch()).newPage({ viewport: { width: W * 3 + 76, height: 600 } });
writeFileSync(out.replace(/\.png$/, '.html'), html);
await page.setContent(html); await page.screenshot({ path: out, fullPage: true });
console.log('wrote', out); process.exit(0);
