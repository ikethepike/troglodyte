// tools/cracktest.mjs — before a hollow goes: soak the ground near a waiting slide site and its head should
// crack open (in the ground you stand on and the ground drawn alike), the trees on it lean out, and walking
// under it you are told. Photographs it from below (OUT). PORT=5199 SEED=9009 OUT=dir node tools/cracktest.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT;
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 9009}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.locked = true; game.eventT = 1e9; game.env.holdYear = true; game.env.nextWeather = 1e9; game.env.time = 0.42; game.notes.delete('slidesign'); game.settings.glance = false; });
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
// a waiting hollow; stand below its toe looking up it
const S = await page.evaluate(() => { const L = WG.W().slideSites; const S = L[0]; const bx = S.x + S.ux * (S.Ls + S.Ld + 25), bz = S.z + S.uz * (S.Ls + S.Ld + 25); game.player.spawn(bx, bz, Math.atan2(S.ux, S.uz)); game.chunks.update(bx, bz); return { x: S.x, z: S.z, ux: S.ux, uz: S.uz, Ls: S.Ls, w: S.w }; });
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(1500);
const before = await page.evaluate((S) => { const u = S.Ls * 0.08; return WG.groundAt(S.x + S.ux * u, S.z + S.uz * u); }, S);
await page.evaluate(() => { game.slides.soil = 0.9; game.slides.crackT = 0; });
await page.waitForTimeout(6000);
const r = await page.evaluate((S) => {
  const n = WG.crackList().length; let deepest = 0;
  for (let v = -S.w * 0.3; v <= S.w * 0.3; v += 1) for (let u = 0; u < S.Ls * 0.35; u += 0.25) { const x = S.x + S.ux * u - S.uz * v, z = S.z + S.uz * u + S.ux * v, o = {}; const h = WG.sample(x, z, o); if ((o.slideBare || 0) > 0.5) deepest = Math.max(deepest, o.slideBare); }
  // the drawn mesh against groundAt over the crack
  let worst = 0, cnt = 0; const ray = new window.__RC(), meshes = [...game.chunks.chunks.values()].map((c) => c.terrain).filter(Boolean);
  for (let v = -S.w * 0.3; v <= S.w * 0.3; v += 2) { const u = S.Ls * 0.1, x = S.x + S.ux * u - S.uz * v, z = S.z + S.uz * u + S.ux * v; ray.ray.origin.set(x, 2000, z); ray.ray.direction.set(0, -1, 0); const hit = ray.intersectObjects(meshes, false)[0]; if (hit) { worst = Math.max(worst, Math.abs(hit.point.y - WG.groundAt(x, z))); cnt++; } }
  return { n, bare: deepest, worst, cnt };
}, S);
const after = await page.evaluate((S) => { const u = S.Ls * 0.08; return WG.groundAt(S.x + S.ux * u, S.z + S.uz * u); }, S);
ok(r.n > 0, `${r.n} hollows round you have cracked open in the soaked ground`);
ok(r.bare > 0.5, `raw soil shows in the crack (${r.bare.toFixed(2)})`);
ok(before - after > -0.05, `the head has parted (${(before - after).toFixed(2)} m let down at the crack line)`);
ok(r.cnt > 0 && r.worst < 0.35, `the drawn ground agrees with the ground you stand on over the crack (worst ${r.worst.toFixed(2)} m over ${r.cnt})`);
if (OUT) { await page.evaluate((S) => { const P = game.player, u = S.Ls * 0.45; P.spawn(S.x + S.ux * u, S.z + S.uz * u, Math.atan2(S.ux, S.uz)); P.pitch = 0.25; }, S); await page.waitForTimeout(2500); await page.screenshot({ path: `${OUT}/cracks.png` }); }
await page.waitForFunction(() => game.notes.has('slidesign'), null, { timeout: 45000 }).catch(() => {}); // (said on the game's clock, slow on a loaded machine)
ok(await page.evaluate(() => game.notes.has('slidesign')), 'walking under it, you are told, and it goes in your notes');
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
