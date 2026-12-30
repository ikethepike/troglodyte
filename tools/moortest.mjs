// tools/moortest.mjs — the johnboat's handling and keeping (game/boat.js), her part of the game alone stepped by hand:
// held hard on W by someone who never looks where he is going, she is never stuck for long; off a bar with her bow to the
// bank; landed on the side you look at and lying on the ground as it lies; tied, she rides out high water where she is, and
// not tied, the river takes her; empty, a fallen tree turns her aside; rolled, she lies bottom up till you right her.
// PORT=5199 SEED=1 node tools/moortest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 1}&season=summer`);
// (the trees and rocks about one of the boats made first: they are what she is tied to, and runs into)
await page.evaluate(() => { const wood = (b) => { let s = 0; for (let a = 0; a < 6.28; a += 0.4) for (const r of [8, 16, 24]) s += WG.forestDensity(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r); return s; }, b = window.__b = [...game.boat.boats].sort((p, q) => wood(q) - wood(p))[0]; /* (the one with woods to her bank: another may lie in the open) */ game.newGame(); game.frame = () => {}; game.player.spawn(b.x, b.z, 0); window.iv = setInterval(() => game.chunks.update(b.x, b.z), 30); });
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 45000, polling: 300 }).catch(() => {});
const R = await page.evaluate(() => {
  clearInterval(window.iv);
  const g = game, B = g.boat, P = g.player, F = WG.W().flood, o = {}, T = []; g.ui.hide(); g.settings.glance = false; g.toast = (s) => T.push(s); P.hurt = () => {};
  const D = (x, z) => { const w = WG.waterAt(x, z); return w ? w.level - WG.height(x, z) : -1; }, keys = new Set(), input = { key: (k) => keys.has(k), pressed: () => false };
  const step = (secs, f) => { for (let t = 0; t < secs; t += 0.05) { g.time += 0.05; P.stats.stamina = Math.min(100, P.stats.stamina + 0.8); if (f && f(t)) break; B.update(0.05, input); } };
  const start = JSON.parse(JSON.stringify(B.toJSON())), fresh = () => { B.fromJSON(JSON.parse(JSON.stringify(start))); T.length = 0; keys.clear(); };
  const board = (b) => { P.spawn(b.x, b.z, 0); B.interact(b.io); return B.aboard === b; };
  o.tied = B.boats.every((b) => b.tie && b.rope.visible && b.post.visible);
  // W held, never steered
  o.blind = B.boats.map((b) => { fresh(); board(b); let still = 0, worst = 0, px = b.x, pz = b.z, path = 0; keys.add('KeyW'); step(150, (t) => { if (!B.aboard) return true; const s = Math.hypot(b.x - px, b.z - pz); path += s; px = b.x; pz = b.z; if (s < 0.005) { still += 0.05; worst = Math.max(worst, still); } else if (s > 0.02) still = 0; }); return [Math.round(path), +worst.toFixed(1), B.aboard ? 'aboard' : 'over']; });
  // on the edge of the water, her bow to the bank, W
  o.bar = B.boats.map((b) => { fresh(); board(b); let s = null; for (let r = 1; r < 14 && !s; r += 0.25) for (let a = 0; a < 24; a++) { const x = b.x + Math.cos(a / 24 * 6.283) * r, z = b.z + Math.sin(a / 24 * 6.283) * r, d = D(x, z); if (d > 0.05 && d < 0.12) { s = [x, z]; break; } } if (!s) return null; b.x = s[0]; b.z = s[1]; const q = B.off(b); b.yaw = Math.atan2(q.x, q.z); keys.add('KeyW'); let at = -1; step(40, (t) => { if (D(b.x, b.z) > 0.3) { at = t; return true; } }); return +at.toFixed(1); });
  // landed on the side you look at, and how she lies
  o.land = B.boats.map((b) => { fresh(); board(b); step(1); const side = B.bank(); if (!side) return 'no bank'; P.yaw = Math.atan2(b.x - side.x, b.z - side.z); const k = B.bank(), dot = ((k.x - b.x) * -Math.sin(P.yaw) + (k.z - b.z) * -Math.cos(P.yaw)) / k.r; B.land();
    let low = 9, high = -9; const v = new P.pos.constructor(); b.mesh.updateMatrixWorld(); for (const x of [-0.5, 0.5]) for (const z of [-1.5, 1.5]) { v.set(x, -0.1, z).applyMatrix4(b.mesh.matrixWorld); const h = v.y - WG.height(v.x, v.z); low = Math.min(low, h); high = Math.max(high, h); }
    return { dot: +dot.toFixed(2), dry: D(b.x, b.z) <= 0 && D(P.pos.x, P.pos.z) <= 0, low: +low.toFixed(2), high: +high.toFixed(2), off: +Math.hypot(P.pos.x - b.x, P.pos.z - b.z).toFixed(1), tie: !!b.tie, msg: T[T.length - 1].slice(-40) }; });
  // a tree in reach of her line, somewhere along this bank
  { fresh(); const b = window.__b; let n = 0, k = 0; for (let r = 4; r < 60; r += 4) for (let a = 0; a < 12; a++) { const x = b.x + Math.cos(a / 12 * 6.283) * r, z = b.z + Math.sin(a / 12 * 6.283) * r, d = D(x, z); if (d < -0.8 || d > 0) continue; n++; const t = B.tree({ x, z }); if (t) { k++; if (Math.hypot(t[0] - x, t[1] - z) > 12 || D(t[0], t[1]) > 0) k = -1e9; } } o.trees12 = [n, k]; }
  // high water: the same bank, tied and not
  const was = { ...F }, b = B.boats[0], flood = (k) => { F.slow = k; B.lieT = 0; };
  fresh(); let need = 0; for (let k = 0.2; k <= 6 && !need; k += 0.2) { F.slow = k; if (D(b.x, b.z) > 0.3) need = k; } o.need = +need.toFixed(1); F.slow = was.slow; const at = [b.x, b.z], gone = () => Math.hypot(b.x - at[0], b.z - at[1]);
  flood(need); P.spawn(b.x + 3, b.z, 0); step(60); o.rides = b.afloat && !b.adrift && gone() < 0.01; flood(was.slow); step(3); o.settles = !b.afloat && gone() < 0.01;
  fresh(); b.tie = null; T.length = 0; flood(need); step(3); o.told = T.some((s) => /lifts her off/.test(s)); let secs = 3; step(300, () => { secs += 0.05; return !b.adrift; }); o.taken = Math.round(gone()); o.fetched = !b.adrift; F.slow = was.slow; o.finite = [b.x, b.z, b.yaw, b.y].every(Number.isFinite);
  // empty, onto a fallen tree
  const S = g.strainers, Q = S.list.filter((q) => { const x = q.x + q.dx * q.L * 0.6 - q.vx * 4, z = q.z + q.dz * q.L * 0.6 - q.vz * 4; return D(x, z) > 0.5 && (WG.waterAt(x, z).vel || 0) > 0.4; }).slice(0, 6); let through = 0, round = 0;
  for (const q of Q) { fresh(); b.x = q.x + q.dx * q.L * 0.6 - q.vx * 3; b.z = q.z + q.dz * q.L * 0.6 - q.vz * 3; b.afloat = true; b.tie = null; b.adrift = 1e-3; let u0 = 0, v0 = -9; step(120, () => { if (!b.adrift) return true; const u = (b.x - q.x) * q.dx + (b.z - q.z) * q.dz, v = (b.x - q.x) * q.vx + (b.z - q.z) * q.vz; if (v0 < 0 && v >= 0) { if (u < q.L) through++; else round++; } v0 = v; u0 = u; }); }
  o.trees = [Q.length, through, round];
  // rolled, saved, found, righted
  fresh(); board(b); B.over(b, 'x'); step(200, () => !b.adrift); o.turned = b.turned && Math.abs(new P.pos.constructor(0, 1, 0).applyQuaternion(b.mesh.quaternion).y + 1) < 0.3; const j = JSON.parse(JSON.stringify(B.toJSON())); b.turned = false; B.fromJSON(j); o.kept = b.turned; o.label = B.label(b.io); board(b); o.right = B.aboard === b ? !b.turned : 'no water';
  // saves: from before there was a line; and tied to a tree
  B.fromJSON({ b: B.boats.map((q) => [start.b[q.id][0], start.b[q.id][1], 0, 0, 0]), on: -1 }); o.old = B.boats.every((q) => !!q.tie && !q.turned && !q.afloat);
  fresh(); b.tie = [b.x + 2, b.z + 3, b.y + 0.6]; const j2 = JSON.parse(JSON.stringify(B.toJSON())); b.tie = null; B.fromJSON(j2); o.tieKept = !!b.tie && Math.abs(b.tie[0] - b.x - 2) < 0.02;
  return o;
});
ok('they lie tied to a stake', R.tied);
R.blind.forEach((q, i) => ok(`boat ${i + 1}, W held and never steered: never stuck for long`, (q[1] < 8 && q[0] > 40) || q[2] === 'over', `${q[0]} m in 150 s, still for ${q[1]} s at most, ${q[2]}`));
R.bar.forEach((q, i) => ok(`boat ${i + 1}, bow on the bank: W has her off`, q === null || (q >= 0 && q < 25), q === null ? 'no shoal by her' : `${q} s`));
R.land.forEach((q, i) => ok(`boat ${i + 1}, landed where you look, dry, on the ground as it lies`, q === 'no bank' || (q.dot > 0.6 && q.dry && q.low > -0.35 && q.high < 0.45 && q.off < 3), JSON.stringify(q)));
ok('and mostly there is a tree to tie her to', R.trees12[1] > R.trees12[0] * 0.3, `at ${R.trees12[1]} of ${R.trees12[0]} places`);
ok('tied, she rides out high water where she is', R.need > 0 && R.rides, `flood ${R.need}`); ok('and settles as it goes down', R.settles);
ok('not tied, the river takes her, and says so', R.told && R.taken > 25, `${R.taken} m`); ok('and leaves her somewhere', R.fetched && R.finite);
ok('empty, none goes through a fallen tree', R.trees[0] > 0 && R.trees[1] === 0, `${R.trees[0]} tried, ${R.trees[1]} through, ${R.trees[2]} round the end`);
ok('rolled, she lies bottom up, and is saved so', R.turned && R.kept && /Right/.test(R.label)); ok('and is righted', R.right === true || R.right === 'no water', R.right);
ok('a save from before still loads', R.old); ok('what she is tied to is kept', R.tieKept);
ok('no page errors', !logs.filter((l) => !/Pointer/.test(l)).length, logs.slice(0, 3).join(' | '));
await browser.close(); process.exit(failed() ? 1 : 0);
