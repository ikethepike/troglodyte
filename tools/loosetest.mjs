// Water let go near you, in the game: it comes over the ground you stand on, you can wade and be told of it, what is drawn is where the
// rules say; it leaves by the creek; the ground it dug stays dug, in the drawn ground, the rules', the workers' and the save.
//   SEED=7 node tools/loosetest.mjs      (SHOT=dir: pictures of it)
import { open, ok, failed } from './_page.mjs';
const t0 = Date.now(), SHOT = process.env.SHOT, { browser, page, logs } = await open(`seed=${process.env.SEED || 7}&season=summer`, SHOT ? { w: 560, h: 350 } : { w: 240, h: 150 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; const W = WG.W(), H = game.runoff.hydro;
  const p = H.nodes.filter((q) => q.q.w > 1.4 && q.q.w < 3 && !q.ext && !q.q.pool && q.q.ix > 30 && W.rivers[q.q.ri].length > q.q.ix + 40).sort((a, b) => b.q.reach - a.q.reach)[0].q, r = W.rivers[p.ri], a = r[p.ix + 8];
  game.env.time = 0.5; game.env.nextWeather = 1e9; game.player.spawn(p.x + 4, p.z + 4, 0); game.debugCam = { x: a.x, y: game.groundY(a.x, a.z) + 5, z: a.z, yaw: Math.atan2(a.x - p.x, a.z - p.z), pitch: -0.4 }; window.__p = p;
});
const frames = (n) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) { game.last = 0; game.frame(performance.now()); await new Promise((r) => setTimeout(r, 40)); } }, n);
const settle = async (f) => { for (let k = 0; k < 40; k++) { await frames(3); if (await page.evaluate(f)) return true; } return false; };
const here = '(() => { const c = (x, z) => game.loose.chunk(Math.floor(x / 80), Math.floor(z / 80)); for (const u of [-80, 0, 80]) for (const v of [-80, 0, 80]) { const q = c(__p.x + u, __p.z + v); if (!q || q.next || q.refresh) return false; } for (const q of game.chunks.chunks.values()) if (q.terrain && (q.next || q.refresh)) return false; return true; })()';
ok('the ground is there', await settle(here)); if (SHOT) await page.screenshot({ path: `${SHOT}/l0.png` });
const a = await page.evaluate(() => {
  window.__seam = () => { let seam = 0, w = null; for (const [k, q] of game.chunks.chunks) { if (!q.terrain) continue; const e = game.loose.chunk(q.cx + 1, q.cz); if (!e) continue; const A = q.terrain.geometry.attributes.position.array, B = e.terrain.geometry.attributes.position.array; for (let n = 0; n < 49; n++) { const d = Math.abs(A[(n * 49 + 48) * 3 + 1] - B[n * 49 * 3 + 1]); if (d > seam) { seam = d; w = [q.cx, q.cz, n]; } } } return [seam, w]; }; window.__s0 = __seam();
  const L = game.loose, p = __p, W = WG.W(), r = W.rivers[p.ri], out = {}; out.w0 = WG.waterAt(p.x, p.z)?.level; let u = p.ix; while (u > 0 && Math.hypot(r[u].x - p.x, r[u].z - p.z) < 45) u--; window.__u = u;
  out.near = L.release(p.ri, u, r[u].x, r[u].z, 6, 5000, 12); let top = 0, ms = 0, n = 0, worst = 0, wide = 0;
  for (let t = 0; t < 22; t += 0.05) { const t1 = performance.now(); L.update(0.05); const d = performance.now() - t1; ms += d; worst = Math.max(worst, d); n++; const w = WG.waterAt(p.x, p.z); if (w) top = Math.max(top, w.level - out.w0); }
  out.top = top; out.ms = ms / n; out.worst = worst; out.tiles = L.S.list.length;
  // drawn where the rules have it
  let bad = 0, seen = 0; for (const T of L.S.list) { const D = L.meshes.get(T.k); if (!D) continue; D.ver = -1; } L.draw(); for (const T of L.S.list) { const D = L.meshes.get(T.k); for (let j = 1; j < 48; j += 3) for (let i = 1; i < 48; i += 3) { const x = (T.cx * 48 + i) * 80 / 48, z = (T.cz * 48 + j) * 80 / 48, k = (j + 1) * 50 + i + 1; if (T.h[k] < 0.05) continue; seen++; const w = WG.waterAt(x, z), y = D.pos.array[(j * 49 + i) * 3 + 1]; if (!w || Math.abs(w.level - y) > 0.03) bad++; } }
  out.seen = seen; out.bad = bad; let dryb = 0; for (const T of L.S.list) for (let k = 0; k < 2500; k++) if (T.h[k] > 0.1 && T.w[k] < -1e3) dryb++; out.over = dryb * 2.78;
  return out;
});
ok('let go near you, it goes over the ground', a.near && a.top > 0.15 && a.over > 60, `${a.top.toFixed(2)} m over the creek, ${a.over.toFixed(0)} m² out of its banks, ${a.tiles} squares`);
ok('drawn where you would wade in it', a.seen > 60 && a.bad < a.seen * 0.03, `${a.bad} of ${a.seen} places apart`);
ok('quick enough', a.ms < 6, `${a.ms.toFixed(1)} ms a frame, at worst ${a.worst.toFixed(0)}`);
if (SHOT) { await frames(2); await page.screenshot({ path: `${SHOT}/l1.png` }); }
const b = await page.evaluate(() => {
  const L = game.loose, H = game.runoff.hydro, out = {}; let poured = 0; const o = H.pour.bind(H); H.pour = (r, i, m) => { poured += m; o(r, i, m); }; let t = 0; for (; t < 900 && L.any; t += 0.1) { L.S.update(0.1); } H.pour = o; out.t = t; out.gone = !L.any; out.poured = poured;
  const list = WG.scourList(); let cut = 0, bar = 0, at = null, sum = 0; for (const [cx, cz, z] of list) z.forEach((v, k) => { sum += v; if (v < cut) { cut = v; } if (v > bar) bar = v; if (Math.abs(v) > 0.15 && (!at || Math.abs(v) > Math.abs(at.v)) && k % 48 > 0 && k > 48) at = { x: (cx * 48 + k % 48) * 80 / 48, z: (cz * 48 + ((k / 48) | 0)) * 80 / 48, v }; });
  out.cut = cut; out.bar = bar; out.sum = sum * 2.78; window.__at = at; out.at = at; L.update(0.05); return out;
});
ok('it goes, by the creek', b.gone && b.poured > 2500, `in ${b.t.toFixed(0)} s, ${b.poured.toFixed(0)} m³ of 5000 handed on`);
ok('and has cut and laid down', b.cut < -0.05 && b.bar > 0.05 && Math.abs(b.sum) < 60, `down ${b.cut.toFixed(2)}, up ${b.bar.toFixed(2)} m; ${b.sum.toFixed(1)} m³ over`);
ok('the ground is made again', await settle(here)); if (SHOT) await page.screenshot({ path: `${SHOT}/l2.png` });
const c = await page.evaluate(() => {
  const at = __at, cx = Math.floor(at.x / 80), cz = Math.floor(at.z / 80), i = Math.round((at.x - cx * 80) * 0.6), j = Math.round((at.z - cz * 80) * 0.6), g = () => game.loose.chunk(cx, cz).terrain.geometry.attributes.position.array[(j * 49 + i) * 3 + 1];
  const seam = __seam();
  const d1 = g(), r1 = WG.groundAt(at.x, at.z), js = JSON.parse(JSON.stringify(game.loose.toJSON())); WG.setScour([]); const r0 = WG.groundAt(at.x, at.z); game.loose.fromJSON(js); const r2 = WG.groundAt(at.x, at.z); return { d1, r1, r0, r2, seam, s0: __s0, v: at.v, kb: JSON.stringify(js).length / 1024 };
});
ok('workers, rules and drawing agree', Math.abs(c.d1 - c.r1) < 0.02 && Math.abs(c.r1 - c.r0 - c.v) < 0.02 && c.seam[0] <= Math.max(0.02, c.s0[0]), `${c.v.toFixed(2)} m there: drawn ${c.d1.toFixed(2)}, stood on ${c.r1.toFixed(2)}, was ${c.r0.toFixed(2)}; seams ${c.seam}, before ${c.s0}`);
ok('saved and back', Math.abs(c.r2 - c.r1) < 0.012, `${c.kb.toFixed(0)} KB`);
ok('no errors', !logs.length, logs.slice(0, 3).join('\n'));
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`); await browser.close(); process.exit(failed() ? 1 : 0);
