// Clipping: things passing through other things, checked on every instance in the loaded chunks around
// several kinds of place (homeplaces, the railroad, creeks, steep slopes):
//   inBuilding   plants, rocks, logs inside a room or a solid structure (box colliders)
//   onTrack      anything on the railroad's bed (within 2.6 m of the line, outside tunnels) or a road's
//   onFace       ground plants and shrubs on ground steeper than ~50° (standing out of a cliff face)
//   overlaps     trunks through rocks, logs through trunks or rocks, rocks through rocks (2D footprints)
// with examples, by kind.   SEED=9009 SPOTS=6 node tools/clipaudit.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, SPOTS = +(E.SPOTS || 6);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const spots = await page.evaluate((N) => {
  game.newGame(); game.ui.hide(); game.godMode = true;
  const W = WG.W(), out = [], kinds = ['homestead', 'ghosttown', 'town', 'mill', 'shack'];
  for (const k of kinds) { const s = W.sites.find((q) => q.kind === k); if (s) out.push([s.x, s.z, k]); }
  const R = W.rail; out.push([R[(R.length * 0.3) | 0].x, R[(R.length * 0.3) | 0].z, 'rail']);
  let s = 9; const rr = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 4000 && out.length < N + 6; t++) { const x = (rr() * 2 - 1) * 1700, z = (rr() * 2 - 1) * 1700; if (Math.abs(WG.height(x + 3, z) - WG.height(x, z)) > 3) out.push([x, z, 'steep']); }
  return out;
}, SPOTS);
const tot = {}, ex = {};
for (const [x, z, kind] of spots) {
  await page.evaluate(([x, z]) => game.player.spawn(x, z, 0), [x, z]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(400);
  const r = await page.evaluate(([PX, PZ]) => {
    const g = game, W = WG.W(), res = {}, exs = {};
    const hit = (k, x, z, what) => { res[k] = (res[k] || 0) + 1; (exs[k] ||= []).length < 3 && exs[k].push(`${what}@${x | 0},${z | 0}`); };
    const boxes = []; for (const a of g.colliders.map.values()) for (const c of a) if (c.box && !c.cross && c.hx > 0.5 && c.hz > 0.5 && Math.hypot(c.x - PX, c.z - PZ) < 200) boxes.push(c);
    const inBox = (x, z) => boxes.some((c) => { const dx = x - c.x, dz = z - c.z, lx = dx * c.ca + dz * c.sa, lz = -dx * c.sa + dz * c.ca; return Math.abs(lx) < c.hx - 0.1 && Math.abs(lz) < c.hz - 0.1; }) || g.indoors.some((f) => { const dx = x - f.x, dz = z - f.z, lx = dx * f.ca + dz * f.sa, lz = -dx * f.sa + dz * f.ca; return Math.abs(lx) < f.hx && Math.abs(lz) < f.hz; });
    const TR = { oak: 0.6, maple: 0.45, poplar: 0.55, sycamore: 0.55, beech: 0.5, birch: 0.2, hemlock: 0.55, whitepine: 0.6, pitchpine: 0.42, spruce: 0.4, snag: 0.45, dogwood: 0.12 };
    const GROUNDISH = new Set(['fern', 'cfern', 'xfern', 'grass', 'goldenrod', 'aster', 'moss', 'mayapple', 'trillium', 'reeds', 'rhodo', 'laurel', 'blueberry', 'sapling', 'bramble', 'cane', 'branchfall', 'sticks', 'stone', 'mushroom', 'berry', 'sang', 'shroom', 'pebbles']);
    const trunks = [], rocks = [], logs2 = [];
    for (const c of g.chunks.chunks.values()) {
      if (!c.data) continue;
      for (const [t, it] of Object.entries(c.data.inst)) {
        for (let i = 0; i < it.m.length / 16; i++) {
          const m = it.m.subarray(i * 16, i * 16 + 16); if (m[15] === 0) continue;
          const x = m[12], z = m[14]; if (Math.hypot(x - PX, z - PZ) > 120) continue;
          const sx = Math.hypot(m[0], m[1], m[2]), base = t.replace('_o', '');
          if (inBox(x, z)) hit('inBuilding', x, z, t);
          const inf = {}; WG.sample(x, z, inf); const rq = WG.railAt(x, z);
          if ((!rq.beyond && rq.d < 2.6 || inf.road > 0.5) && !(t === 'grass' && m[0] < 0.7)) hit('onTrack', x, z, t); // (the slender crib tufts are meant to be there)
          if (GROUNDISH.has(t)) { const sl = Math.hypot(WG.groundAt(x + 0.6, z) - WG.groundAt(x - 0.6, z), WG.groundAt(x, z + 0.6) - WG.groundAt(x, z - 0.6)) / 1.2; if (sl > 1.2) hit('onFace', x, z, t); }
          if (TR[base] !== undefined) trunks.push([x, z, TR[base] * sx, t]);
          else if (t === 'rock' || t === 'mrock' || t === 'outcrop') rocks.push([x, z, (t === 'outcrop' ? 1.0 : 0.8) * sx, t]);
          else if (t === 'log' || t === 'windthrow') { const yaw = Math.atan2(m[8], m[10]); const c2 = Math.cos(yaw), s2 = Math.sin(yaw); const L = t === 'log' ? 1.7 * sx : 10 * sx; logs2.push([x, z, c2, -s2, L, 0.35 * sx, t, t === 'log' ? -L : 0]); }
        }
      }
    }
    // overlaps (2D): trunk/rock, rock/rock (well inside each other), log segment through trunk or rock
    const segD = (L, x, z) => { const [lx, lz, ux, uz, len, , , from] = L, t = Math.max(from, Math.min(len, (x - lx) * ux + (z - lz) * uz)); return Math.hypot(x - lx - ux * t, z - lz - uz * t); };
    for (const T of trunks) for (const R of rocks) if (Math.hypot(T[0] - R[0], T[1] - R[1]) < T[2] + R[2] * 0.6) hit('trunk through rock', T[0], T[1], `${T[3]}/${R[3]}`);
    for (let a = 0; a < rocks.length; a++) for (let b = a + 1; b < rocks.length; b++) if (Math.hypot(rocks[a][0] - rocks[b][0], rocks[a][1] - rocks[b][1]) < (rocks[a][2] + rocks[b][2]) * 0.35 && rocks[a][3] !== 'outcrop' && rocks[b][3] !== 'outcrop') hit('rock through rock', rocks[a][0], rocks[a][1], `${rocks[a][3]}/${rocks[b][3]}`);
    for (const L of logs2) { for (const T of trunks) if (segD(L, T[0], T[1]) < T[2] + L[5] * 0.7) { hit('log through trunk', T[0], T[1], `${L[6]}/${T[3]}`); break; } for (const R of rocks) if (segD(L, R[0], R[1]) < R[2] * 0.7) { hit('log through rock', R[0], R[1], `${L[6]}/${R[3]}`); break; } }
    return { res, exs, n: trunks.length + rocks.length + logs2.length };
  }, [x, z]);
  for (const [k, v] of Object.entries(r.res)) { tot[k] = (tot[k] || 0) + v; (ex[k] ||= []).push(...r.exs[k].map((e) => `${kind}:${e}`)); }
  console.log(kind.padEnd(10), JSON.stringify(r.res));
}
console.log('== totals', JSON.stringify(tot));
for (const [k, v] of Object.entries(ex)) console.log('  ', k, v.slice(0, 4).join('  '));
console.log(logs.join('\n') || 'no errors');
await browser.close();
