// What you can do in and to a house: go up the stair of a two-storey one and stand on the floor above; go up the ladder to a
// cabin's loft; take boards off a wall and get through the hole; and a roof with next to nothing left under it comes down.
//   PORT=5199 SEED=9009 node tools/housetest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open('seed=' + (process.env.SEED || 9009) + '&season=summer&noage');
await page.evaluate(() => {
  game.newGame(); game.godMode = true;
  const P = game.player, keys = new Set(), hit = new Set();
  const input = { key: (k) => keys.has(k), pressed: (k) => hit.has(k), hit, keys };
  window.T = {
    // go(points): walk to each in turn (structure space of S), as a player would: turn to it and press on
    go(S, pts, { space = false, secs = 9, tol = 0.14 } = {}) {
      let lost = null, top = -1e9;
      for (const [x, z] of pts) {
        const w = S.toWorld(new THREE.Vector3(x, 0, z)); let k = 0, near = 0;
        for (; k < secs * 60; k++) {
          const dx = w.x - P.pos.x, dz = w.z - P.pos.z; if (Math.hypot(dx, dz) < tol) { near = 1; break; }
          P.yaw = Math.atan2(-dx, -dz); P.pitch = 0; keys.clear(); hit.clear(); keys.add('KeyW'); if (space && P.gapHere()?.climb) hit.add('Space');
          P.stats.stamina = 100; P.stuckT = 0; P.update(1 / 60, input); top = Math.max(top, P.pos.y);
        }
        if (!near) { const l = S.toLocal(P.pos.clone()); lost = [[x, z], [+l.x.toFixed(2), +l.y.toFixed(2), +l.z.toFixed(2)]]; break; }
      }
      const l = S.toLocal(P.pos.clone()); return { lost, at: [l.x, l.y, l.z].map((v) => +v.toFixed(2)), top: +(top - S.toWorld(new THREE.Vector3()).y).toFixed(2) };
    },
    put(S, x, y, z) { const w = S.toWorld(new THREE.Vector3(x, y, z)); P.spawn(w.x, w.z, 0); P.pos.set(w.x, w.y, w.z); P.vel.set(0, 0, 0); P.vault = null; P.onGround = true; P.dead = false; },
    floorOf: (S, x, z) => S.baseY(x, z),
    shut() { for (const D of game.doors) if (D.open || !D.gone) { game.colliders.remove(D.collider); } }, // (the doors off: this is not about them)
  };
  T.shut();
  T.all = game.structures.list; for (const S of T.all) S.prepare();
});
// ---- the stair
const st = await page.evaluate(() => {
  const L = T.all.filter((S) => S.members.some((m) => m.kind === 'stair' && m.layer === 'content')), out = [];
  for (const S of L.slice(0, 4)) {
    const s = S.members.filter((m) => m.kind === 'stair' && m.obb.h[1] < 0.03 && m.obb.h[0] > 0.4), lo = s.reduce((a, b) => (a.obb.c.y < b.obb.c.y ? a : b)).obb.c, hi = s.reduce((a, b) => (a.obb.c.y > b.obb.c.y ? a : b)).obb.c;
    const f = S.members.filter((m) => m.kind === 'floor').map((m) => m.obb.c.y), up = Math.max(...f), HD = Math.max(...S.members.filter((m) => m.kind === 'floor').map((m) => m.obb.c.z)), y0 = T.floorOf(S, 0.4, lo.z);
    T.put(S, 0.45, y0, lo.z + 0.6);
    const a = T.go(S, [[lo.x, lo.z + 0.5], [lo.x, hi.z - 0.6], [0.8, hi.z - 0.6], [1.6, 0.6]]);
    const b = T.go(S, [[0.8, hi.z - 0.6], [lo.x, hi.z - 0.6], [lo.x, lo.z + 0.5]]); // and down
    T.put(S, 0.45, y0, lo.z + 0.6); const c = T.go(S, [[0.46, -HD + 0.6]]); // past it to the back door
    T.put(S, 0.45, y0, lo.z + 0.6); const d = T.go(S, [[-0.45, lo.z + 0.52], [-1.7, lo.z + 0.52]]); // into the left room
    out.push({ id: S.id, up: +up.toFixed(2), y0: +y0.toFixed(2), a, b, c, d });
  }
  return { n: L.length, out };
});
ok('two-storey houses here', st.n > 0, st.n);
for (const h of st.out) {
  ok('stair: up it, and off onto the floor above', !h.a.lost && Math.abs(h.a.at[1] - h.up) < 0.1, JSON.stringify(h.a) + ' floor ' + h.up);
  ok('stair: and down again', !h.b.lost && Math.abs(h.b.at[1] - h.y0) < 0.15, JSON.stringify(h.b));
  ok('stair: the back door and the left room are not behind it', !h.c.lost && !h.d.lost && h.c.at[1] < h.y0 + 0.3, JSON.stringify([h.c, h.d]));
}
// ---- the loft
const lf = await page.evaluate(() => {
  const L = T.all.filter((S) => S.members.some((m) => m.kind === 'ladder')), out = [];
  for (const S of L.slice(0, 4)) { const r = S.members.filter((m) => m.kind === 'ladder' && m.obb.h[0] > 0.2 && m.obb.h[1] < 0.03), x = r[0].obb.c.x, y0 = T.floorOf(S, x, 0.8); T.put(S, x, y0, 0.8); const a = T.go(S, [[x, -0.6]]); out.push({ id: S.id, y0, a, eye: +game.player.eyeH?.toFixed(2) }); }
  return out;
});
for (const h of lf) ok('loft: up the ladder', !h.a.lost && h.a.at[1] > h.y0 + 1.4, JSON.stringify(h));
// ---- a hole in a wall
const holes = await page.evaluate(() => {
  const out = [], L = T.all.filter((S) => S.members.some((m) => m.kind === 'sheathing') && S.members.some((m) => m.kind === 'stud') && S.rooms.length && !S.members.some((m) => m.kind === 'signal')), seen = {};
  for (const S of L) {
    const siding = S.members.some((m) => m.kind === 'batten') ? 'batten' : 'clapboard'; if ((seen[siding] = (seen[siding] || 0) + 1) > 2) continue;
    // the back wall, at a place with no window: every board there from half a metre up to a metre and a half, inside and out
    const Z = Math.min(...S.members.filter((m) => m.kind === 'siding' && m.obb.c.y < 2.5).map((m) => m.obb.c.z)) + 0.07, y0 = T.floorOf(S, 0, 0), wall = S.members.filter((m) => Math.abs(m.obb.c.z - Z) < 0.15), by = S.members.filter((m) => m.stash && m.state === 0 && m.obb.c.z - Z < 1.2).map((m) => m.obb); // (by: what stands against it: not there, you would only climb in onto a trunk)
    const glass = wall.filter((m) => m.kind === 'casing' || m.kind === 'threshold').map((m) => m.obb.c.x), W = Math.max(...wall.map((m) => m.obb.c.x)); let X = null;
    for (const x of [0, 0.6, -0.6, 1.2, -1.2, 1.6, -1.6, 2, -2]) if (Math.abs(x) < W - 0.8 && glass.every((g) => Math.abs(g - x) > 0.9) && by.every((o) => Math.abs(o.c.x - x) > Math.max(o.h[0], o.h[2]) + 0.45) && X === null) { const w = S.toWorld(new THREE.Vector3(x, 0, Z - 1)); if (WG.groundAt(w.x, w.z) - S.toWorld(new THREE.Vector3(0, y0, 0)).y > -1.2) X = x; }
    if (X === null) continue;
    const g = S.toWorld(new THREE.Vector3(X, 0, Z - 1.1)), gl = WG.groundAt(g.x, g.z) - S.toWorld(new THREE.Vector3()).y; // (the ground outside)
    const go = (space) => { T.put(S, X, gl, Z - 1.1); const a = T.go(S, [[X, Z + 0.75]], { space, secs: 3, tol: 0.35 }); return a; };
    const before = go(true); let n = 0;
    for (const m of wall) { if (!/sheathing|siding|batten/.test(m.kind)) continue; const o = m.obb, tall = o.h[1] > 0.5; if (tall ? Math.abs(o.c.x - X) < 0.5 : o.c.y > y0 + 0.45 && o.c.y < y0 + 1.5) { S.remove(m, 'salvage'); n++; } }
    S.settle('salvage'); const gaps = S.cols.flatMap((c) => c.gaps || []).length, through = go(true), walked = go(false);
    T.put(S, X, y0, Z + 0.7); const out2 = T.go(S, [[X, Z - 0.9]], { space: true, secs: 3, tol: 0.35 });
    out.push({ id: S.id, siding, X, sill: +(y0 - gl).toFixed(2), n, gaps, before: !before.lost, through, out2, fell: S.members.filter((m) => m.state === 1).length });
  }
  return out;
});
ok('walls tried', holes.length > 0, holes.length);
for (const h of holes) { ok(`${h.siding}: shut before`, !h.before); ok(`${h.siding}: in through the hole, and out`, !h.through.lost && !h.out2.lost, JSON.stringify(h)); }
// ---- the depot: up onto the platform from the track, and through its rooms from end to end
const dp = await page.evaluate(() => {
  const S = T.all.find((q) => q.members.some((m) => m.kind === 'signal')), y0 = S.baseY(0, 5); T.put(S, 14.6, y0 - 0.4, 5.8);
  const a = T.go(S, [[12, 5.8], [-3.6, 5.8], [-3.6, 2]], { tol: 0.2 }), b = T.go(S, [[-2.9, -1.6], [0.6, -1.6], [0.8, 1.6]], { tol: 0.2 }), c = T.go(S, [[0.6, -1.6], [3.4, -1.6], [3.9, 2], [3.9, 5.6]], { tol: 0.2 });
  T.put(S, -9, y0, 6.8); const d = T.go(S, [[-9, 9.5]]); T.put(S, 0, y0, 9.4); game.player.pos.y = WG.groundAt(game.player.pos.x, game.player.pos.z); const e = T.go(S, [[0, 6.5]], { tol: 0.2 }); let flag = 0; game.interactables.query(S.x, S.z, 9, (o) => { if (o.kind === 'flag') flag++; });
  return { a, b, c, d, e, y0, flag, fell: S.members.filter((m) => m.state && m.kind !== 'shelf').map((m) => m.kind) };
});
ok('depot: stands whole', !dp.fell.length, dp.fell.join(' ')); ok('depot: up the ramp, along the platform and in', !dp.a.lost, JSON.stringify(dp.a)); ok('depot: the office, the freight room, and out', !dp.b.lost && !dp.c.lost, JSON.stringify([dp.b, dp.c])); ok('depot: off it to the track', !dp.d.lost, JSON.stringify(dp.d)); console.log('       (from the rails straight up:', JSON.stringify(dp.e), ')'); ok('depot: the train can be flagged', dp.flag > 0);
// ---- a roof and what is under it
const roofs = await page.evaluate(() => {
  const out = [];
  const L = T.all.filter((S) => S.members.some((m) => m.kind === 'rafter' && /^r/.test(m.group || '')) && S.members.some((m) => m.kind === 'stud') && S.members.length < 1200 && !S.members.some((m) => m.state));
  for (const S of L.slice(0, 3)) {
    const raf = () => S.members.filter((m) => /^r/.test(m.group || '') && m.kind === 'rafter' && m.state === 0).length, r0 = raf(), top = Math.max(...S.members.filter((m) => m.kind === 'plate').map((m) => m.obb.c.y));
    const walls = S.members.filter((m) => /stud|sheathing|siding|batten|trim|casing|gable|sash|glass|jamb|threshold|shutter/.test(m.kind) && !/^[rs]/.test(m.group || '')), z0 = Math.min(...walls.map((m) => m.obb.c.z)), z1 = Math.max(...walls.map((m) => m.obb.c.z));
    // the boards off the middle of one wall: it stands. Then all but one corner stud gone
    for (const m of walls) if (m.kind === 'siding' && Math.abs(m.obb.c.z - z0) < 0.12 && m.obb.c.y < 1.5) S.remove(m, 'test'); S.settle('test'); const r1 = raf();
    const st = S.members.filter((m) => m.kind === 'stud' && m.state === 0 && m.obb.c.y < top), keep = st.reduce((a, b) => (a.obb.c.x + a.obb.c.z < b.obb.c.x + b.obb.c.z ? a : b));
    for (const m of S.members) if (m.state === 0 && m !== keep && (walls.includes(m) || /partition|daub|log|post|chimney/.test(m.kind) || m.layer === 'content') && m.kind !== 'chimney') S.remove(m, 'test');
    S.settle('test'); out.push({ id: S.id, r0, r1, r2: raf() });
  }
  return out;
});
for (const r of roofs) { ok('roof: some boards gone from a wall, it stands', r.r1 === r.r0, `${r.r1} of ${r.r0} rafters`); ok('roof: on one stud, it comes down', r.r2 === 0, `${r.r2} of ${r.r0} rafters up`); }
console.log(logs.join('\n') || 'no errors');
await browser.close(); process.exit(failed() || logs.length ? 1 : 0);
