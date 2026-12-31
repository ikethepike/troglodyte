// Everything that can be searched, looked at as a player would: is it there, does it stand clear of the walls and the
// furniture, can you walk up to it from outside, and does looking at any part of it from where you can stand take hold of
// it (game/aim.js), and not through a wall? And once searched, is it left open, and still open after a save?
//   PORT=5199 SEED=9009 node tools/loottest.mjs     V=1 names each failure
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open('seed=' + (process.env.SEED || 9009) + '&season=summer');
console.log('world up', (performance.now() / 1000).toFixed(0) + ' s');
const R = await page.evaluate(async () => {
  const { resolveCircle } = await import('/src/util/spatial.js'), { obbTouch, obbAabb } = await import('/src/world/structure/obb.js'), { walled } = await import('/src/game/aim.js');
  game.newGame(); game.godMode = true; const P = game.player, cam = game.camera.position, out = [];
  for (const D of game.doors) game.colliders.remove(D.collider); // (every door can be opened)
  const all = []; for (const a of game.interactables.map.values()) for (const o of a) if (o.kind === 'loot' && !all.includes(o)) all.push(o);
  const free = (x, z, y) => { const q = resolveCircle(game.colliders, x, z, 0.3, y, true); return Math.hypot(q.x - x, q.z - z) < 0.03; };
  for (const o of all) {
    if (!o.stash) { out.push({ id: o.id, point: true, boxed: !!o.box }); continue; }
    const H = o.stash, S = H.S, B = H.world(), foot = B.c.y - B.h[1], own = H.members.map((q) => q.m), r = { id: o.id, kind: H.kind, there: H.there, clash: [] };
    for (const m of S.members) if (m.state === 0 && !own.includes(m) && obbTouch(H.obb, m.obb, -0.03) && !['daub', 'rug', 'leaves', 'papers', ...(H.kind === 'pot' ? ['chimney'] : [])].includes(m.kind) && m.mat !== 'earth') r.clash.push(m.kind);
    // how far it is off what is under it (one that stands by itself: the floor it was set down on, too)
    let up = -1e9; const c = H.obb.c, lf = c.y - H.obb.h[1]; for (const m of S.members) if (m.state === 0 && !own.includes(m)) { const A = obbAabb(m.obb); if (A.x0 < c.x + 0.15 && A.x1 > c.x - 0.15 && A.z0 < c.z + 0.15 && A.z1 > c.z - 0.15 && A.y1 < lf + 0.1) up = Math.max(up, A.y1); }
    r.gap = +Math.min(Math.abs(lf - up), Math.abs(foot - WG.groundAt(B.c.x, B.c.z)), S.id[0] !== 'k' ? 9 : Math.abs(foot - game.surfaceInfo(B.c.x, B.c.z, foot).ground)).toFixed(2);
    // where you can stand by it, and whether that joins up with the outdoors
    const lowBy = H.kind === 'box' || H.kind === 'chest' && B.h[1] < 0.18 ? 0.78 : 0, fy = foot - lowBy, stand = [];
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const x = B.c.x + i * 0.4, z = B.c.z + j * 0.4; if (Math.hypot(x - B.c.x, z - B.c.z) < 2 && free(x, z, fy)) stand.push([x, z]); }
    const seen = new Set(), key = (i, j) => i * 1000 + j; let n = 0, got = 0, stands = 0, outd = false; const miss = {};
    const C = S.center, far = Math.min(14, S.radius + 1.5), upstairs = fy > WG.groundAt(B.c.x, B.c.z) + 1.9;
    // (as you go: up onto what is no higher than a step, and over it)
    const up1 = (x, z, y) => { const h = game.surfaceInfo(x, z, y).ground; return free(x, z, h) ? h : null; };
    const reach = (x, z, G) => { const q = [[Math.round(x / G), Math.round(z / G), fy]], was = new Set([key(q[0][0], q[0][1])]); while (q.length) { const [i, j, y] = q.pop(); if (Math.hypot(i * G - C.x, j * G - C.z) > far) return true; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(i + a, j + b); if (was.has(k)) continue; const h = up1((i + a) * G, (j + b) * G, y); if (h === null) continue; was.add(k); q.push([i + a, j + b, h]); } } return false; };
    const from = [];
    for (const [x, z] of stand) {
      cam.set(x, fy + 1.65, z); P.pos.set(x, fy, z); let vis = 0;
      for (const [a, b] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8], [0.8, 0.8], [-0.8, 0.8]]) {
        // a point on the face turned to you
        const d = cam.clone().sub(B.c), f = [0, 2].map((k) => [k, d.dot(B.u[k]) / B.h[k]]).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]))[0], t = f[0] === 0 ? 2 : 0;
        const p = B.c.clone().addScaledVector(B.u[f[0]], Math.sign(f[1]) * B.h[f[0]]).addScaledVector(B.u[t], a * B.h[t]).addScaledVector(B.u[1], b * B.h[1]);
        if (p.distanceTo(cam) > 2.6 || walled(game, cam, p)) continue; vis++; n++;
        const v = p.sub(cam); P.yaw = Math.atan2(-v.x, -v.z); P.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z)); game.focusInteract();
        if (game.focus === o) got++; else { const w = game.focus?.kind || 'nothing'; miss[w] = (miss[w] || 0) + 1; }
      }
      if (vis) { stands++; from.push([x, z]); }
    }
    // (from here and there about it: some of the spots are corners behind it)
    if (!upstairs) for (const G of [0.25, 0.12]) for (let k = 0; k < 4 && !outd; k++) { const p = from[Math.round(k / 3 * (from.length - 1))]; if (p) outd = reach(...p, G); }
    out.push({ ...r, clash: [...new Set(r.clash)], n, got, stands, outd: outd || upstairs, miss });
  }
  // searched
  const H = all.filter((o) => o.stash && o.stash.there), s = {};
  for (const k of new Set(H.map((o) => o.stash.kind))) { const o = H.find((q) => q.stash.kind === k), S = o.stash.S; S.build(); const t0 = performance.now(); game.interact(o); S.remesh(); s[k] = { id: o.id, opened: o.stash.opened, ms: +(performance.now() - t0).toFixed(1), done: game.looted.has(o.id), says: game.labelFor(o) }; }
  game.state = 'playing'; game.save(true); game.state = 'paused'; return { out, s };
});
const L = R.out.filter((r) => !r.point), kinds = {}; for (const r of L) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
ok('things to search', L.length > 5, JSON.stringify(kinds) + '; points: ' + R.out.filter((r) => r.point && !r.boxed).map((r) => r.id).join(' '));
const all = (what, f, d) => { const bad = L.filter((r) => !f(r)); ok(what, !bad.length, `${L.length - bad.length} of ${L.length}` + (bad.length ? ' not: ' + bad.slice(0, process.env.V ? 99 : 6).map((r) => `${r.id} (${r.kind}) ${JSON.stringify(d(r))}`).join('; ') : '')); };
all('each is there', (r) => r.there, () => '');
all('standing clear of everything', (r) => !r.clash.length, (r) => r.clash);
all('on something', (r) => r.gap < 0.12, (r) => r.gap);
all('somewhere to stand and see it', (r) => r.stands >= 3, (r) => r.stands);
all('reached from outside', (r) => r.outd, () => '');
// (or of another that stands before it)
all('looked at anywhere, it is what you have hold of', (r) => r.got + (r.miss.loot || 0) === r.n, (r) => [r.got, r.n, r.miss]);
const n = L.reduce((a, r) => a + r.n, 0), g = L.reduce((a, r) => a + r.got, 0); console.log(`       ${g} of ${n} looks`);
ok('searched, each stands open', Object.values(R.s).every((q) => q.opened && q.done && q.says === '(searched)'), JSON.stringify(R.s));
// and the same world loaded again from the save
await page.reload(); await page.waitForFunction(() => window.game && game.state === 'title', null, { timeout: 110000 });
const back = await page.evaluate((ids) => { window.__hold = true; game.loadGame(true); const all = [...new Set([...game.interactables.map.values()].flat())].filter((o) => o.stash); return { left: ids.filter((id) => !all.find((o) => o.id === id)?.stash.opened), more: all.filter((o) => o.stash.opened && !ids.includes(o.id)).map((o) => o.id) }; }, Object.values(R.s).map((q) => q.id));
ok('and still does, loaded from a save; the rest shut', !back.left.length && !back.more.length, JSON.stringify(back));
if (logs.length) console.log(logs.slice(0, 6).join('\n')); else console.log('no errors');
await browser.close(); process.exit(failed() || logs.length ? 1 : 0);
