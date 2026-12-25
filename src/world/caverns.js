// The caves and the mines, built: the net and the rock from underground.js, and what is in them. Drip-stone where
// the water comes through the roof of a cave; timber, rail and falls in a mine; what people left in both.
import * as THREE from 'three';
import { M, jitter } from './geometries.js';
import { W } from './worldgen.js';
import { MATS, makeUnderWater } from '../render/materials.js';
import { Under, dress, gather, mouthFirst } from './underground.js';
import { lerp } from '../util/noise.js';

const CALC = [0.84, 0.77, 0.63], TIMBER = [0.4, 0.33, 0.25], OLDWOOD = [0.3, 0.24, 0.17], RUST = [0.36, 0.22, 0.15], SLATE = [0.2, 0.185, 0.175], BONE = [0.7, 0.66, 0.56];

function finish(game, U, parts) {
  const t0 = performance.now(), rock = U.rock, g = gather(rock, parts); rock.dispose(); U.rock = U.D = null; g.computeBoundingSphere(); U.near0 = mouthFirst(U, g);
  const m = new THREE.Mesh(g, MATS.under); m.matrixAutoUpdate = false; m.receiveShadow = true; game.scene.add(m); U.mesh3 = m;
  U.uRise = { value: U.rise }; U.uRise0 = { value: U.rise0 }; const s = U.sheet();
  if (s) { const w = new THREE.Mesh(s, makeUnderWater(U)); w.matrixAutoUpdate = false; w.frustumCulled = false; game.scene.add(w); U.sheet3 = w; }
  U.ms = Math.round(performance.now() - t0 + U.ms); (game.unders ||= []).push(U);
  return U;
}
function start(kind, at, seed) { const t0 = performance.now(), U = new Under(kind, at, seed); U.rock = U.mesh(); U.ms = performance.now() - t0; return U; }
// only what is near is drawn, and the water stands as high as the hills' water does (main.js, each frame)
export function updateUnders(list, P) {
  for (const U of list || []) {
    U.uRise.value = U.update(); U.uRise0.value = U.rise0;
    const d = Math.hypot(U.x - P.x, U.z - P.z), inside = !!U.query(P.x, P.z, P.y), on = d < 230 || inside; U.mesh3.visible = on; U.mesh3.geometry.setDrawRange(0, inside ? Infinity : U.near0);
    if (U.sheet3) U.sheet3.visible = inside || d < 26;
  }
}
// solid to you in there and to nothing on the hill over it
const post = (game, x, z, r, y0, y1) => game.colliders.insert({ x, z, r, kind: 0, y0, y1, under: true });

export function buildCave(game, L) {
  const C = L.cave, U = start('cave', C, Math.floor(C.x * 3 + C.z * 5) ^ (W.seed * 31)), R = U.rnd, parts = [], g = U.g;
  const put = (geo, m, col, kind, v) => parts.push(dress(U, geo, m, col, kind, v));
  const drop = (x, z) => { const k = U.near(U.g.lv, x, z); return Number.isFinite(k) ? k - U.read(g.F, x, z) : -1; };
  // ---- drip-stone: it grows where the roof drips, in clumps, more in the rooms; a drip makes a pair, one down and one
  // up, and where they have met, a column
  const inn = []; for (let k = 0; k < g.wd.length; k++) if (g.wd[k] > 0.25 && g.al[k] > 6) inn.push(k);
  const spike = (r, h, up, n) => { const q = new THREE.CylinderGeometry(up ? r * 0.16 : r, up ? r : 0.012, h, 6, Math.max(2, Math.round(h / 0.22))); const p = q.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h + 0.5, t = 1 + 0.13 * Math.sin(y * 19 + n) + 0.08 * Math.sin(y * 41 + n * 2); p.setX(i, p.getX(i) * t + Math.sin(y * 5 + n) * r * 0.16); p.setZ(i, p.getZ(i) * t); } return q; };
  const clumps = Math.round(inn.length / 75);
  for (let c = 0; c < clumps && inn.length; c++) {
    const k0 = inn[Math.floor(R() * inn.length)], cx = g.x0 + (k0 % g.nx) * 0.4, cz = g.z0 + ((k0 / g.nx) | 0) * 0.4, n = 3 + Math.floor(R() * 9), big = R() < 0.35;
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283, d = R() * R() * 1.8, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, w = U.read(g.wd, x, z); if (w < 0.05) continue;
      const top = U.surf(x, z, true), bot = U.surf(x, z, false), room = top - bot; if (!(room > 0.9)) continue;
      const path = w > 0.85 && room < 3.1; // (none hanging at head height in the way)
      const h = Math.min((0.15 + R() * R() * (big ? 1.5 : 0.7)) * Math.min(1.6, room / 2.4), path ? Math.max(0.1, room - 2.0) : room * 0.75), r = 0.03 + h * (0.07 + R() * 0.05);
      const v = 0.85 + R() * 0.25, col = CALC.map((q) => q * v);
      if (!path && big && i === 0 && w > 0.35 && (w < 1.0 || room > 3.6) && drop(x, z) < 0.3) { // a column, waisted
        const rr = 0.13 + R() * 0.16; put(spike(rr * 1.5, room * 0.62, false, i), M(x, top - room * 0.3, z, 0, R() * 6), col, 2, 0.06); put(spike(rr * 1.8, room * 0.72, true, i + 3), M(x, bot + room * 0.34, z, 0, R() * 6), col, 2, 0.06);
        put(new THREE.CylinderGeometry(rr * 0.75, rr * 0.8, room, 7, 6), M(x, bot + room / 2, z), col, 2, 0.06); post(game, x, z, rr * 1.2, bot - 0.5, top); continue;
      }
      put(R() < 0.25 ? new THREE.CylinderGeometry(0.012, 0.012, h, 4) : spike(r, h, false, i), M(x, top - h / 2 + 0.04, z, 0, R() * 6), col, 2, 0.08);
      if (R() < 0.4 && !path && drop(x, z) < 0.25) { const h2 = h * (0.3 + R() * 0.7); put(spike(r * 1.7, h2, true, i), M(x, bot + h2 / 2 - 0.05, z, 0, R() * 6), col, 2, 0.08); if (h2 > 0.5) post(game, x, z, r * 1.5, bot - 0.3, bot + h2); }
    }
  }
  // flowstone: rounded mounds where a seep comes down the wall, and rimstone round the pool's edge, dam within dam
  for (let i = 0, got = 0; i < 60 && got < 7 && inn.length; i++) { const k = inn[Math.floor(R() * inn.length)], x = g.x0 + (k % g.nx) * 0.4, z = g.z0 + ((k / g.nx) | 0) * 0.4; if (g.wd[k] > 0.6) continue; got++; const s = 0.35 + R() * 0.5, y = U.surf(x, z, false); if (y !== y) continue; for (let q = 0; q < 3; q++) put(jitter(new THREE.SphereGeometry(1, 9, 5, 0, 6.2832, 0, 1.6), 0.09, 50 + i * 3 + q), M(x, y - 0.05 + q * s * 0.3, z, 0, R() * 6, 0, s * (1.2 - q * 0.33), s * 0.42, s * (1.1 - q * 0.3)), CALC, 2, 0.05); }
  if (!U.stream) for (let k = 0, got = 0; k < g.wd.length && got < 130; k += 3) { const d = g.lv[k] - g.F[k]; if (!(g.wd[k] > 0.3) || !(d > -0.02 && d < 0.1)) continue; got++; const x = g.x0 + (k % g.nx) * 0.4, z = g.z0 + ((k / g.nx) | 0) * 0.4; put(new THREE.IcosahedronGeometry(0.2 + R() * 0.12, 1), M(x, g.F[k] - 0.02, z, 0, R() * 6, 0, 1.3, 0.5, 1), CALC, 2, 0.05); }
  // breakdown: slabs off the roof, heaped in the rooms; and fallen in front of the mouth
  const slab = (x, z, y, s) => { put(jitter(new THREE.BoxGeometry(s * 1.5, s * 0.5, s * 1.1, 2, 1, 2), s * 0.2, Math.floor(R() * 999)), M(x, y + s * 0.14, z, (R() - 0.5) * 0.5, R() * 6, (R() - 0.5) * 0.5), [0.95, 0.94, 0.9], 5, 0.08); };
  for (const p of U.rooms) for (let i = 0; i < 9; i++) { const a = R() * 6.283, d = p.w * (0.55 + R() * 0.45), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, y = U.surf(x, z, false), s = 0.3 + R() * 0.7; if (y !== y || U.read(g.wd, x, z) > p.w - 1.3) continue; slab(x, z, y, s); if (s > 0.45) post(game, x, z, s * 0.62, y - 0.5, y + s * 0.42); }
  for (let i = 0; i < 9; i++) { const sd = i % 2 ? 1 : -1, v = sd * (2.3 + R() * 4), u = -1.2 - R() * 4, [x, z] = U.P(u, v); slab(x, z, U.top(x, z) - 0.08, 0.4 + R() * 0.7); }
  // ---- what people and beasts have left
  const O = (d) => { const p = U.at(d); return { ...p, y: U.surf(p.x, p.z, false) || p.f }; }, seat = U.at(9);
  const note = Math.floor(R() * 3);
  if (note === 0 && U.ends.length) { const e = U.ends[0], y = U.surf(e.x, e.z, false); for (let i = 0; i < 2; i++) for (let b = 0; b < 4; b++) { const s = b % 2 ? 1 : -1, ax = b < 2; put(new THREE.BoxGeometry(ax ? 0.9 : 0.05, 0.6, ax ? 0.05 : 0.9), M(e.x + (i - 0.5) * 1.2 + (ax ? 0 : s * 0.45), y + 0.3, e.z + (ax ? s * 0.45 : 0)), OLDWOOD, 3); } }
  if (note === 1) for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28; put(jitter(new THREE.IcosahedronGeometry(0.15, 0), 0.06, i), M(seat.x + 0.9 + Math.cos(a) * 0.45, seat.f + 0.06, seat.z + Math.sin(a) * 0.45), [0.5, 0.48, 0.44], 6); }
  { const p = O(Math.min(U.len - 3, 20 + R() * 10)); for (let i = 0; i < 7; i++) put(new THREE.CylinderGeometry(0.014, 0.02, 0.16 + R() * 0.2, 5), M(p.x + (R() - 0.5) * 0.9, p.y + 0.02, p.z + (R() - 0.5) * 0.9, 1.5, R() * 6, 0), BONE, 6); }
  L.note = ['Old wooden hoppers and a trough: somebody leached saltpeter here, a long time ago.', 'Soot on the ceiling, a ring of stones, corn cobs gone to dust. People have waited out storms here.', 'Bats stir overhead. The floor is soft with what they leave behind.'][note];
  finish(game, U, parts);
  // the find is at the far end of the longest side way (the far side of the water, if there is one that gets there)
  const best = U.ends.filter((e) => !e.shut).sort((a, b) => (b.past - a.past) || (b.al - a.al))[0] || { ...U.at(U.len * 0.6), al: U.len * 0.6 };
  game.interactables.insert({ x: best.x, y: best.f + 0.5, z: best.z, r: 1.8, kind: 'loot', id: L.id + '-cache', loot: L.loot, label: 'Feel along the back of the cave' });
  game.interactables.insert({ x: seat.x, y: seat.f + 0.5, z: seat.z, r: 1.6, kind: 'sleep', label: 'Sleep in the cave (out of the wind)', shelter: 2, under: U });
  game.caves.push({ x: C.x, z: C.z, ux: U.ux, uz: U.uz, vx: U.vx, vz: U.vz, len: U.len, u0: 0, under: U, at: (u) => U.at(u), floorAt: (u) => U.at(u).f, widthAt: () => 2, bend: () => 0, spring: !!C.spring });
  return U;
}

// The workings behind a portal (landmarks.js buildMines draws the mouth itself)
export function buildWorkings(game, Mn, loot) {
  const at = { x: Mn.x, z: Mn.z, floor: Mn.y - 0.12, ux: -Mn.ux, uz: -Mn.uz }, U = start('mine', at, Math.floor(Mn.x * 7 + Mn.z * 13) ^ (W.seed * 17)), R = U.rnd, parts = [], g = U.g;
  const put = (geo, m, col, kind, v) => parts.push(dress(U, geo, m, col, kind, v));
  const run = (s, step, cb) => { const L = Math.hypot(s.bx - s.ax, s.bz - s.az); for (let d = step * 0.5; d < L; d += step) { const t = d / L; cb(lerp(s.ax, s.bx, t), lerp(s.az, s.bz, t), Math.atan2(s.bx - s.ax, s.bz - s.az), lerp(s.al, s.bl, t), lerp(s.aw, s.bw, t)); } };
  for (const s of U.segs) {
    // sets of timber down the headings, some kicked out, some down altogether; lagging over them where the roof is bad
    run(s, 2.6, (x, z, yaw, al, w) => {
      if (al < 1.5 || R() < 0.12) return;
      const ca = Math.cos(yaw), sa = Math.sin(yaw), y = U.read(g.F, x, z), hw = Math.min(1.54, w - 0.16), top = U.read(g.C, x, z) - 0.14, H = top - y, down = R() < 0.1, sag = down ? 0 : R() * 0.05;
      // (not out in the open where two ways cross: the leg would stand in the road)
      const legs = [-1, 1].map((sd) => { const lx = x + ca * hw * sd, lz = z - sa * hw * sd; return { sd, lx, lz, ok: U.read(g.wd, lx, lz) < 0.55 }; }); if (!legs[0].ok && !legs[1].ok) return;
      for (const l of legs) { if (!l.ok || (down && l.sd > 0)) continue; put(new THREE.CylinderGeometry(0.085, 0.1, H, 7), M(l.lx, y + H / 2 - 0.03, l.lz, 0, yaw, l.sd * -0.03 + (R() - 0.5) * 0.05), TIMBER, 3); }
      if (down) { put(new THREE.CylinderGeometry(0.09, 0.09, hw * 2.4, 7), M(x, y + H * 0.42, z, 0, yaw, Math.PI / 2 - 0.62), TIMBER, 3); if (w < 2) post(game, x + ca * hw * 0.9, z - sa * hw * 0.9, 0.35, y - 0.5, y + 1.2); } else if (legs[0].ok && legs[1].ok) put(new THREE.CylinderGeometry(0.095, 0.095, hw * 2 + 0.3, 7), M(x, top + 0.03 - sag, z, 0, yaw, Math.PI / 2 + (R() - 0.5) * 0.05), TIMBER, 3);
      if (!down && legs[0].ok && legs[1].ok && R() < 0.35) for (let q = -3; q <= 3; q++) if (R() > 0.2) put(new THREE.BoxGeometry(0.2, 0.035, 2.0), M(x + ca * q * 0.32, top + 0.14, z - sa * q * 0.32, 0, yaw), OLDWOOD, 3);
    });
    // the track: down the main heading and into some of the rest
    if (s.main || R() < 0.3) run(s, 0.75, (x, z, yaw, al) => {
      if (al < 0.4 || al > U.len - 2 && s.main) return; const y = U.read(g.F, x, z), ca = Math.cos(yaw), sa = Math.sin(yaw);
      const e = 0.4, tilt = -Math.atan((U.read(g.F, x + sa * e, z + ca * e) - U.read(g.F, x - sa * e, z - ca * e)) / (2 * e)); // (laid to the floor)
      if (R() > 0.15) put(new THREE.BoxGeometry(1.05, 0.07, 0.13), M(x, y + 0.03, z, tilt, yaw + (R() - 0.5) * 0.12), OLDWOOD, 3);
      for (const sd of [-1, 1]) if (R() > 0.06) put(new THREE.BoxGeometry(0.045, 0.075, 0.78), M(x + ca * 0.38 * sd, y + 0.1, z - sa * 0.38 * sd, tilt, yaw), RUST, 4);
    });
  }
  // the falls: slate off the roof, heaped to it
  const heap = (x, z, r, n) => { for (let i = 0; i < n; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * r, s = 0.2 + R() * 0.55, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; put(jitter(new THREE.BoxGeometry(s * 1.5, s * 0.45, s, 1, 1, 1), s * 0.25, i), M(px, U.read(g.F, px, pz) + (1 - d / r) * 1.7 * R() + s * 0.1, pz, (R() - 0.5) * 0.9, R() * 6, (R() - 0.5) * 0.9), R() < 0.25 ? [0.1, 0.095, 0.09] : SLATE, 6, 0.15); } };
  for (const f of U.falls) heap(f.x, f.z, 2.6, 70);
  { const e = U.main[U.main.length - 1], b = U.main[U.main.length - 2], l = Math.hypot(e.x - b.x, e.z - b.z) || 1; heap(e.x + (e.x - b.x) / l * 1.2, e.z + (e.z - b.z) / l * 1.2, 1.9, 40); }
  for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) { const [x, z] = U.P(0.6 + R() * 2.4, sd * (1.05 + R() * 0.3)), s = 0.15 + R() * 0.25; put(jitter(new THREE.BoxGeometry(s * 1.4, s * 0.6, s), s * 0.2, i), M(x, U.read(g.F, x, z) + s * 0.2, z, R(), R() * 6, 0), SLATE, 6); }
  // a car left standing at the parting, half full; cribs of crossed timber holding up the wide places
  if (U.parting) { const d = U.parting, p = U.at(d), q = U.at(d + 1), yaw = Math.atan2(q.x - p.x, q.z - p.z), y = p.f + 0.12, ca = Math.cos(yaw), sa = Math.sin(yaw);
    for (const sd of [-1, 1]) { put(new THREE.BoxGeometry(0.05, 0.55, 1.5), M(p.x + ca * 0.45 * sd, y + 0.55, p.z - sa * 0.45 * sd, 0, yaw), OLDWOOD, 3); put(new THREE.BoxGeometry(0.9, 0.55, 0.05), M(p.x + sa * 0.75 * sd, y + 0.55, p.z + ca * 0.75 * sd, 0, yaw), OLDWOOD, 3); for (const e of [-1, 1]) put(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 10), M(p.x + ca * 0.4 * sd + sa * 0.45 * e, y + 0.18, p.z - sa * 0.4 * sd + ca * 0.45 * e, 0, yaw, Math.PI / 2), RUST, 4); }
    put(jitter(new THREE.BoxGeometry(0.85, 0.3, 1.4, 4, 1, 5), 0.14, 5), M(p.x, y + 0.62, p.z, 0, yaw), [0.09, 0.085, 0.08], 6); for (const e of [-0.45, 0.45]) post(game, p.x + sa * e, p.z + ca * e, 0.45, y - 0.5, y + 0.95); }
  for (const e of U.ends) if (e.w > 2 && R() < 0.8) { const y = U.read(g.F, e.x, e.z), H = U.read(g.C, e.x, e.z) - y; for (let q = 0; q < Math.ceil(H / 0.16); q++) for (const o of [-0.35, 0.35]) put(new THREE.BoxGeometry(q % 2 ? 0.95 : 0.14, 0.15, q % 2 ? 0.14 : 0.95), M(e.x + (q % 2 ? 0 : o), y + 0.08 + q * 0.16, e.z + (q % 2 ? o : 0)), TIMBER, 3); post(game, e.x, e.z, 0.55, y - 0.5, y + H); }
  finish(game, U, parts);
  // the men's dinner pails and lamps, in the ends that are dry and have air; one better, further in
  const dry = U.ends.filter((e) => !e.shut && !e.bad && e.f > U.level + 0.05).sort((a, b) => b.al - a.al), far = dry[0] || { ...U.at(U.len - 3), al: U.len }; // (the main way's end can always be got to)
  const spot = (e, id, l, label) => { const a = R() * 6.28; game.interactables.insert({ x: e.x + Math.cos(a) * 0.9, y: e.f + 0.4, z: e.z + Math.sin(a) * 0.9, r: 1.7, kind: 'loot', id, loot: l, label }); };
  spot(far, Mn.id + '-far', loot, 'Search the last man\'s place');
  if (dry[1]) spot(dry[1], Mn.id + '-pail', R() < 0.5 ? { canned: 1, matches: 2 } : { tincan: 1, cloth: 2 }, 'Open the dinner pail');
  const low = U.ends.filter((e) => e.bad && !e.shut && e.f > U.level - 1)[0]; if (low) spot(low, Mn.id + '-low', { kerosene: 2, lantern: 1 }, 'Reach for the lamp');
  return U;
}
