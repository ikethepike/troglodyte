// The works people left behind, built (ruinsites.js says where): a company's dam, its powerhouse and what
// stands in its lake; a splash dam with its middle gone; a washed-out bridge; a swinging bridge fallen in the
// river; a coal tipple and the coke ovens below it; a schoolhouse or a church alone up a hollow; a brick works; a tobacco
// barn; cars tipped down a creek bank; a root cellar; a cable car. All of it is members (structure/structure.js):
// what a tree, a slide, a flood or your own weight is too much for breaks, and what it held comes down after it.
// `frail` on a structure is how far gone what you walk on is (game/footfall.js: planks that go, spans that go).
import * as THREE from 'three';
import { W, height, groundAt, waterAt, nearestWaterDist } from './worldgen.js';
import { jitter } from './geometries.js';
import { mulberry32, lerp, clamp } from '../util/noise.js';
import { boxCollider } from '../util/spatial.js';
import { obbFromMatrix } from './structure/obb.js';
import { Build, buildChurch, withAge, cemetery, facingDownhill, townLoot, standAlone } from './landmarks.js';
import * as DW from './structure/dwellings.js';
import { stash } from './structure/stash.js';
import { C, Tris, corners, spans, beam, wallFrame, stonePier, gableRoof, gableBoards, shedRoof, stoneChimney, stovepipe, furnish, hangDoor } from './structure/kit.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), tint = (c, k) => c.map((v) => Math.min(1, v * k));
const CONC = [0.56, 0.54, 0.49], STAIN = [0.34, 0.32, 0.27], LIME = [0.72, 0.71, 0.66], SLIME = [0.24, 0.28, 0.17], RUST = [0.4, 0.23, 0.14], IRON = [0.21, 0.19, 0.17], GREY = [0.5, 0.48, 0.44], DGREY = [0.36, 0.34, 0.31];
const seeded = (L, a = 7, b = 13) => mulberry32(Math.floor(L.x * a + L.z * b) >>> 0);
// the drawn ground at a building's own point, in its own heights
const gy = (b, lx, lz) => { const [x, z] = b.w(lx, lz); return groundAt(x, z) - b.y; };
const lowest = (b, x0, x1, z0, z1) => { let g = 1e9; for (const x of [x0, (x0 + x1) / 2, x1]) for (const z of [z0, (z0 + z1) / 2, z1]) g = Math.min(g, gy(b, x, z)); return g; };
// ground nothing grows on (main.js: with the rooms' and walls' own footprints)
const keep = (b, lx, lz, hx, hz) => { const [x, z] = b.w(lx, lz), c = boxCollider(x, z, hx, hz, -b.yaw); (b.game.clearings ||= []).push([x, z, hx, hz, c.ca, c.sa]); };
// a round member (a log, a pipe, a cable) between two of a building's own points
function rod(b, a, e, r, col, r2 = r, seg = 6, vary = 0.14) {
  const d = V(0, 0, 0).subVectors(e, a), L = d.length(); if (L < 0.02) return;
  const m = new THREE.Matrix4().compose(V(0, 0, 0).addVectors(a, e).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1));
  b.geom(new THREE.CylinderGeometry(r2, r, L, seg), col, m, vary);
}
// a wall of brick or block along x or z, in panels laid to break joint: each panel a member, a few courses of it
function masonry(b, axis, fixed, a0, a1, top, cuts = [], { T = 0.3, mat = 'brick', col = C.brick, ph = 0.54, pw = 0.95, head = null, bay = null, bed = false, wash = null } = {}) {
  const rnd = b.rnd, at = (t) => (axis === 'x' ? gy(b, t, fixed) : gy(b, fixed, t));
  let g0 = 0; for (let k = 0; k <= 6; k++) g0 = Math.min(g0, at(lerp(a0, a1, k / 6))); g0 -= 0.3;
  for (let y = g0, k = 0; y < top - 0.02; k++) {
    let yy = Math.min(top, y + ph); for (const c of cuts) { if (c.y0 > y + 0.08 && c.y0 < yy) yy = c.y0; if (c.y1 > y + 0.08 && c.y1 < yy) yy = c.y1; } // (the courses break at a sill and a lintel)
    const open = cuts.filter((c) => yy > c.y0 + 0.01 && y < c.y1 - 0.01).map((c) => [c.c - c.w / 2, c.c + c.w / 2]);
    for (const [s0, s1] of spans(a0 - T / 2, a1 + T / 2, open)) {
      for (let s = s0, n = 0; s < s1 - 0.02; n++) {
        let e = Math.min(s1, s + (n === 0 && k % 2 ? pw / 2 : pw)); if (s1 - e < 0.25) e = s1;
        if (head && yy > head((s + e) / 2) + 0.03) { s = e; continue; } // (a gable, a parapet stepped up: the head of the wall is not level)
        const paintd = wash?.((s + e) / 2, (y + yy) / 2);
        b.member({ mat, kind: 'wall', anchor: y < g0 + 0.35, bed, group: bay ? 'm' + axis + fixed.toFixed(1) + ':' + bay((s + e) / 2) : null }, () => {
          const Q = new Tris(), nc = Math.max(1, Math.round((yy - y) / 0.18)), hc = (yy - y) / nc;
          for (let c = 0; c < nc; c++) for (let u = s, j = 0; u < e - 0.01; j++) {
            const ue = Math.min(e, u + (j === 0 && (c + k) % 2 ? 0.24 : 0.47)), o = (rnd() - 0.5) * 0.014, cc = tint(paintd && rnd() < 0.8 ? paintd : col, 0.76 + rnd() * 0.4), y0 = y + c * hc;
            Q.box8(axis === 'x' ? corners(u, ue - 0.012, y0, y0 + hc - 0.012, fixed - T / 2 + o, fixed + T / 2 + o) : corners(fixed - T / 2 + o, fixed + T / 2 + o, y0, y0 + hc - 0.012, u, ue - 0.012), cc); u = ue;
          }
          Q.box8(axis === 'x' ? corners(s, e - 0.016, y, yy - 0.004, fixed - T / 2 + 0.025, fixed + T / 2 - 0.025) : corners(fixed - T / 2 + 0.025, fixed + T / 2 - 0.025, y, yy - 0.004, s, e - 0.016), C.mortar);
          b.raw(Q.geo());
        });
        s = e;
      }
    }
    y = yy;
  }
}
// some rubble lying about: stones or bricks, each settled where it lies
function rubble(b, n, spot, { mat = 'stone', col = C.stone[2], s = 0.3 } = {}) {
  const rnd = b.rnd; b.as({ mat, kind: 'rubble', anchor: true });
  for (let k = 0; k < n; k++) { const [x, z] = spot(rnd), q = s * (0.6 + rnd() * 0.8); b.box(q * 1.3, q * 0.7, q, x, gy(b, x, z) + q * 0.2, z, tint(col, 0.75 + rnd() * 0.4), (rnd() - 0.5) * 0.7, rnd() * 3, (rnd() - 0.5) * 0.7); }
  b.as(null);
}
// planks across a walk that runs along x or z from a0 to a1: some gone, each its own member; and the floor on them
function planks(b, axis, a0, a1, half, across, y, { gone = 0.1, col = GREY } = {}) {
  const rnd = b.rnd; b.as({ mat: 'board', kind: 'floor', salvage: true });
  for (let t = a0; t < a1 - 0.1; t += 0.27) if (rnd() > gone) { const w = half * 2 + (rnd() - 0.5) * 0.18; axis === 'x' ? b.box(0.25, 0.05, w, t + 0.135, y - 0.025, across, tint(col, 0.8 + rnd() * 0.4), 0, (rnd() - 0.5) * 0.04) : b.box(w, 0.05, 0.25, across, y - 0.025, t + 0.135, tint(col, 0.8 + rnd() * 0.4), 0, (rnd() - 0.5) * 0.04); }
  b.as(null);
  axis === 'x' ? b.floor((a0 + a1) / 2, across, (a1 - a0) / 2, half, y) : b.floor(across, (a0 + a1) / 2, half, (a1 - a0) / 2, y);
}

// ------------------------------------------------------------------ the company dam
export const CREST = 1.1; // (m, the walk along the top over the lake's level)
export function buildReservoir(game, L) {
  const R = L.res, rnd = seeded(L), yaw = Math.atan2(R.dx, R.dz), b = new Build(game, R.x, R.level, R.z, yaw); b.age = null; b.green = 0.62;
  const notch = clamp(R.w * 0.95, 1.4, 3.1) + 0.35, SILL = -0.1, drop = R.level - R.bottom;
  // out along it either way to where the hill is as high as its top
  const end = (sd, d0) => { let d = Math.max(notch + 3, d0 - 10); for (; d < d0 + 26; d += 0.5) if (gy(b, sd * d, 0.4) > CREST - 0.15 && gy(b, sd * d, -0.4) > CREST - 0.3) break; return d + 1.2; };
  const xL = -end(-1, R.sr), xR = end(1, R.sl); // (its own +x is the creek's left)
  const batter = (y) => 1.5 + Math.max(0, CREST - 1.2 - y) * 0.42; // (how thick it is below its top, on the downstream side)
  // the blocks it was poured in: lifts a metre and a half high, stained where the joints weep
  const block = (x0, x1, y0, y1, chute) => {
    const zu = -0.7, z0 = chute ? 0.9 : batter(y0), z1 = chute ? 0.9 : batter(y1), wet = rnd() < 0.4 ? 0.62 + rnd() * 0.2 : 0.86 + rnd() * 0.2, low = clamp((y0 + drop) / 4, 0, 1);
    b.member({ mat: 'stone', kind: 'monolith', anchor: true, strength: 1e6 }, () => {
      const Q = new Tris(), v = corners(x0 + 0.012, x1 - 0.012, y0, y1 - 0.02, zu, z0); v[3].z = z1; v[7].z = z1; // (the face leans back)
      const c0 = CONC.map((q, i) => lerp(SLIME[i], q, 0.45 + low * 0.55) * wet);
      Q.box8(v, c0);
      const face = (u, t, o) => V(lerp(x0, x1, u), lerp(y1 - 0.02, y0, t), lerp(z1, z0, t) + o);
      // what has run down it: lime out of the joints, rust, black
      if (!chute) for (let k = 0; k < 5; k++) { const u = 0.06 + rnd() * 0.84, w = 0.02 + rnd() * 0.06, l = 0.35 + rnd() * 0.65, col = rnd() < 0.3 ? LIME : rnd() < 0.3 ? [0.42, 0.3, 0.2] : STAIN; Q.quad(face(u, 0, 0.012), face(u + w * 0.2, l, 0.012), face(u + w * 0.7, l, 0.012), face(u + w, 0, 0.012), col.map((q, i) => lerp(c0[i], q, 0.6))); }
      b.raw(Q.geo());
    });
  };
  const run = (x0, x1, top, chute) => {
    const n = Math.max(1, Math.round((x1 - x0) / 3.2));
    for (let i = 0; i < n; i++) {
      const a = lerp(x0, x1, i / n), e = lerp(x0, x1, (i + 1) / n), base = Math.min(lowest(b, a, e, -0.7, 1.5), chute ? 1e9 : lowest(b, a, e, 0, 5)) - 0.7;
      const levels = [top]; for (let y = top - 1.5; y > base + 0.5; y -= 1.5) levels.push(y); levels.push(Math.min(base, top - 0.4));
      for (let k = 0; k < levels.length - 1; k++) { block(a, e, levels[k + 1], levels[k], chute); const zb = chute ? 0.9 : batter((levels[k] + levels[k + 1]) / 2); b.collideBox((a + e) / 2, (zb - 0.7) / 2, (e - a) / 2, (zb + 0.7) / 2, 0, R.level + levels[k + 1] - 0.1, R.level + levels[k]); }
    }
  };
  run(xL, -notch, CREST, false); run(notch, xR, CREST, false); run(-notch, notch, SILL, true);
  for (const [x0, x1] of [[xL, -notch], [notch, xR]]) b.floor((x0 + x1) / 2, 0.4, (x1 - x0) / 2, 1.1, CREST).cross = true;
  // the wing of the crest either side of the notch, and a coping that has begun to spall
  b.as({ mat: 'stone', kind: 'coping', anchor: true, strength: 40 });
  for (const [x0, x1] of [[xL, -notch], [notch, xR]]) for (let x = x0; x < x1 - 0.2;) { const l = Math.min(x1 - x, 1.6 + rnd()); if (rnd() > 0.14) b.box(l - 0.05, 0.13, 0.26, x + l / 2, CREST + 0.05, -0.55, tint(CONC, 0.95 + rnd() * 0.2)); x += l; }
  // the gate: a stem down the water side, its stand and its wheel on the crest, rusted where it was left
  const gx = notch + 2.6;
  b.as({ mat: 'iron', kind: 'gate', anchor: true });
  b.box(0.34, 0.95, 0.34, gx, CREST + 0.47, -0.2, RUST); b.cyl(0.04, 0.04, 5.5, gx, CREST - 1.9, -0.86, RUST);
  b.geom(new THREE.TorusGeometry(0.42, 0.035, 5, 16), RUST, new THREE.Matrix4().makeRotationX(1.35).setPosition(gx, CREST + 1.05, -0.2));
  for (let k = 0; k < 3; k++) b.box(0.8, 0.035, 0.05, gx, CREST + 1.05, -0.2, RUST, 0, k * 1.047);
  b.as(null); b.collideCircle(gx, -0.2, 0.22);
  const S = b.finish().userData.structure; S.firm = true; R.S = S; // (it holds: the lake is behind it. Till it doesn't: game/jams.js)
  b.interact(gx, CREST + 1, -0.2, 'say', { label: 'Try the gate wheel', say: 'You put your weight on the wheel. It has not turned in thirty years and does not turn now.' });

  // the railing on the downstream side, and over the spillway a plank walk on two old beams: iron and boards, going
  const w = new Build(game, R.x, R.level, R.z, yaw); w.age = null;
  for (const [x0, x1] of [[xL + 2, -notch], [notch, xR - 2]]) {
    const n = Math.max(1, Math.round((x1 - x0) / 2.2)); let prev = false;
    for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), up = rnd() > 0.16; w.as({ mat: 'iron', kind: 'rail', cond: 0.5 }); if (up) rod(w, V(x, CREST - 0.05, 1.32), V(x + (rnd() - 0.5) * 0.12, CREST + 1.0, 1.32 + (rnd() - 0.4) * 0.16), 0.028, RUST); if (up && prev) for (const h of [0.52, 0.97]) if (rnd() > 0.12) rod(w, V(lerp(x0, x1, (i - 1) / n), CREST + h, 1.35), V(x, CREST + h, 1.35), 0.022, RUST); prev = up; }
  }
  w.as({ mat: 'iron', kind: 'beam' }); for (const z of [-0.1, 0.9]) w.box(notch * 2 + 1.1, 0.2, 0.1, 0, CREST + 0.1, z, RUST);
  planks(w, 'x', -notch - 0.5, notch + 0.5, 0.75, 0.4, CREST + 0.25, { gone: 0.07 });
  w.finish(); w.S.frail = 0.45; for (const f of game.floors.slice(-1)) f.cross = true;

  // the pipe down to the powerhouse, and the house: on the bank below, the side that lies nearer the tailwater
  // (and not over some other little run that comes in there: each corner and side of it on dry ground)
  const dry = (x, z) => { for (const u of [-3.4, 0, 3.4]) for (const v of [-2.8, 0, 2.8]) if (waterAt(...b.w(x + u, z + v))) return false; return true; };
  let best = null;
  for (const sd of [-1, 1]) for (let z = 13; z < 27; z += 2) for (let x = R.w + 6; x < R.w + 15; x += 1.5) { const g = lowest(b, sd * x - 3, sd * x + 3, z - 2.6, z + 2.6), g2 = Math.max(gy(b, sd * x - 3, z), gy(b, sd * x + 3, z), gy(b, sd * x, z - 2.6), gy(b, sd * x, z + 2.6)); const sc = -(g2 - g) - Math.abs(g + drop - 1.8) * 0.5 - z * 0.03; if (g > -drop + 0.7 && (!best || sc > best.sc) && dry(sd * x, z)) best = { x: sd * x, z, g: g2, sc, sd }; }
  if (best) powerhouse(game, L, b, best, yaw, rnd, batter, drop);
  drowned(game, R, rnd);
  L.note = W.power && rnd() < 0.5 ? 'The power company put this up in 1926. When the big line came through past the foot of it they shut the wheel off and went home. The line is still live: you can hear it.' : rnd() < 0.5 ? 'The power company put this up in 1926 and bought the hollow behind it for the water. The road still runs down into the lake.' : 'A company dam. There was a settlement up this hollow. There is a lake there now.';
}
function powerhouse(game, L, dam, P, yaw, rnd, batter, drop) {
  const [x, z] = dam.w(P.x, P.z), y = dam.y + P.g + 0.12, b = new Build(game, x, y, z, yaw), HW = 3, HD = 2.4, H = 3.5, T = 0.32;
  if (b.age) b.age.decay = Math.min(b.age.decay, 0.7);
  const s = -Math.sign(P.x) || 1, door = { c: 0, w: 1.15, y0: 0.02, y1: 2.1 }, win = (c) => ({ c, w: 1.0, y0: 0.9, y1: 2.6 });
  masonry(b, 'x', HD, -HW, HW, H, [door]); masonry(b, 'x', -HD, -HW, HW, H, [win(-1.4), win(1.4)]);
  masonry(b, 'z', -HW, -HD + T, HD - T, H, [win(0)]); masonry(b, 'z', HW, -HD + T, HD - T, H, [win(0)]);
  b.as({ mat: 'stone', kind: 'floor', anchor: true }); { const g = lowest(b, -HW, HW, -HD, HD) - 0.3; for (const sx of [-1, 1]) b.box(HW - T / 2, 0.02 - g, HD * 2 - T, sx * (HW - T / 2) / 2, (0.02 + g) / 2, 0, tint(CONC, 0.7)); }
  b.as({ mat: 'iron', kind: 'lintel' }); b.box(1.5, 0.08, T, 0, 2.12, HD, RUST);
  gableRoof(b, -HW - T / 2, HW + T / 2, 0, HD + T / 2, H, 0.55, { roofing: 'tin', ov: 0.25, gov: 0.1 });
  for (const [gx, out] of [[-HW, -1], [HW, 1]]) gableBoards(b, gx, out, 0, HD + T / 2, H, 0.55, { T, inner: false });
  // the generator on its bed, the wheel case, and a board of dead dials
  b.as({ mat: 'iron', kind: 'machine', layer: 'content', fill: 0.4 });
  b.box(1.9, 0.3, 1.1, -0.7, 0.17, -0.7, tint(CONC, 0.8)); b.cyl(0.55, 0.55, 1.0, -1.0, 0.85, -0.7, [0.22, 0.24, 0.22], 0, 0, Math.PI / 2, 12); b.cyl(0.36, 0.36, 0.3, -0.25, 0.85, -0.7, RUST, 0, 0, Math.PI / 2, 10);
  b.box(1.4, 1.5, 0.1, 1.4, 1.1, -HD + T + 0.1, [0.13, 0.13, 0.13]); for (let k = 0; k < 6; k++) b.cyl(0.11, 0.11, 0.03, 0.95 + (k % 3) * 0.45, 1.3 + (k > 2 ? 0.32 : 0), -HD + T + 0.17, [0.6, 0.58, 0.5], Math.PI / 2, 0, 0, 10);
  b.as(null); furnish(b, 'table', 1.9, 0.02, 1.2, Math.PI / 2); const kit = stash(b, 'chest', 1.95, 0.785, 1.0, -Math.PI / 2, { w: 0.6, h: 0.3, d: 0.34, col: [0.34, 0.2, 0.16], solid: false }); // (the toolbox on the bench)
  b.floor(0, 0, HW - 0.1, HD - 0.1, 0.02); b.indoor(0, 0, HW - T / 2, HD - T / 2);
  DW.wallColliders(b, DW.boxWalls(-HW, HW, -HD, HD, { front: [{ ...door, door: true }] }), T, b.y - 1, b.y + H + 0.3); b.collideBox(-0.8, -0.7, 0.95, 0.55, 0, b.y - 1, b.y + 1.4);
  b.finish();
  b.search(kit, { id: L.id + '-bench', loot: rnd() < 0.5 ? { kerosene: 2, gloves: 1 } : { cordage: 1, kerosene: 1, canned: 1 }, label: 'Open the toolbox' });
  b.interact(1.1, 0.5, 0.2, 'sleep', { label: 'Sleep in the powerhouse', shelter: 2 }); game.shelters.push({ x, z, r: 2.4, level: 2 });
  // the penstock: riveted pipe from the foot of the dam to the wall of the house, on saddles, holed with rust
  const p = new Build(game, dam.x, dam.y, dam.z, yaw); p.age = null; p.green = 0.7;
  const x0 = Math.sign(P.x) * Math.max(3.8, Math.min(Math.abs(P.x) - 1.5, 8)), yA = Math.max(-drop * 0.62, gy(p, x0, batter(-drop * 0.6)) + 0.7), A = V(x0, yA, batter(yA) - 0.3), E = V(P.x + s * 0.2, y - dam.y + 1.0, P.z - HD - 0.1), n = Math.max(2, Math.round(A.distanceTo(E) / 2.4));
  let prev = A; const lost = 1 + Math.floor(rnd() * (n - 1));
  for (let k = 1; k <= n; k++) {
    const q = A.clone().lerp(E, k / n), g = gy(p, q.x, q.z); q.y = Math.max(q.y, g + 0.55);
    if (k - 1 !== lost || n < 4) { p.as({ mat: 'iron', kind: 'pipe', fill: 0.12 }); rod(p, prev, q, 0.42, tint(RUST, 0.85 + rnd() * 0.3), 0.42, 11); rod(p, prev.clone().lerp(q, 0.02), prev.clone().lerp(q, 0.06), 0.47, tint(RUST, 0.7), 0.47, 11); }
    if (k < n) { p.as({ mat: 'stone', kind: 'pier', anchor: true }); p.box(1.1, q.y - 0.25 - g + 0.5, 0.45, q.x, (q.y - 0.25 + g - 0.5) / 2, q.z, tint(CONC, 0.8)); }
    prev = q;
  }
  p.finish();
}
// what the lake was let in over: the trees, grey and dead, and a chimney whose house floated off it
function drowned(game, R, rnd) {
  const b = new Build(game, R.x, R.level, R.z, 0); b.age = null;
  for (const s of R.snags) {
    const x = s.x - R.x, z = s.z - R.z, g = groundAt(s.x, s.z) - R.level, a = s.a * 6.283, lean = 0.02 + rnd() * 0.08, H = -g + s.t, top = V(x + Math.cos(a) * lean * H, g + H, z + Math.sin(a) * lean * H), foot = V(x, g - 0.4, z), col = tint([0.56, 0.54, 0.5], 0.8 + rnd() * 0.3);
    b.member({ mat: 'log', kind: 'snag', anchor: true, cond: 0.6 }, () => {
      rod(b, foot, top, s.r, col, s.r * 0.35, 6);
      for (let k = 0; k < 3; k++) { const t = 0.5 + rnd() * 0.42, q = foot.clone().lerp(top, t), h = rnd() * 6.283, l = 0.5 + rnd() * 1.6; rod(b, q, V(q.x + Math.cos(h) * l, q.y + 0.2 + rnd() * 0.7, q.z + Math.sin(h) * l), s.r * 0.4, col, 0.015, 4); }
    });
    game.colliders.insert({ x: s.x, z: s.z, r: s.r + 0.08, kind: 0, drowned: true });
  }
  b.finish();
  const H = R.chimney; if (!H) return;
  const y = groundAt(H.x, H.z), dep = R.level - y, c = new Build(game, H.x, y, H.z, H.yaw); c.age = null; c.green = 0.4;
  stoneChimney(c, 0, 1, 0, 0.35, Math.max(4.6, dep + 2.2 + rnd() * 1.2), {});
  c.as({ mat: 'hewn', kind: 'sill', anchor: true }); for (const [x, z, l, r] of [[-2.4, 2, 4.8, 0], [-4.8, 0, 4, 1], [-2.4, -2, 3.2, 0]]) c.box(r ? 0.24 : l, 0.24, r ? l : 0.24, x, gy(c, x, z) + 0.05, z, [0.27, 0.24, 0.19], 0, (rnd() - 0.5) * 0.1);
  c.as(null); c.finish(); c.collideBox(0.5, 0, 0.55, 0.85);
}

// ------------------------------------------------------------------ a splash dam, gone out in the middle
export function buildSplashDam(game, L) {
  const D = L.dam, rnd = seeded(L), b = new Build(game, L.x, D.lvl, L.z, Math.atan2(D.dx, D.dz)); if (b.age) b.age.decay = 0.22 + rnd() * 0.25;
  const log = (a, e, r, k = 1) => rod(b, a, e, r, tint(k % 2 ? DGREY : GREY, 0.8 + rnd() * 0.35), r * 0.94, 7);
  for (const sd of [-1, 1]) {
    const x0 = D.w + 0.9 + rnd() * 0.8, x1 = (sd < 0 ? D.sr : D.sl) + 1.4, ht = D.ht - 0.2, nC = Math.round((ht + 1.2) / 0.3); if (x1 - x0 < 2) continue;
    // the crib: logs along it and logs across it, course on course, broken back toward the gap, filled with creek rock
    const from = (y) => x0 + Math.max(0, y) * 0.32 + rnd() * 1.1, g = lowest(b, sd * x0, sd * x1, -1.5, 1.5);
    for (let k = 0, y = Math.max(g - 0.15, -1.1); y < ht; y += 0.3, k++) {
      const s = from(y); if (s > x1 - 0.8) break;
      b.as({ mat: 'log', kind: 'log', anchor: k < 2 });
      if (k % 2 === 0) { for (const z of [-1.5, 1.5]) for (let a = s; a < x1 - 0.3;) { const e = Math.min(x1, a + 5 + rnd() * 2.5); log(V(sd * a, y + 0.15, z), V(sd * e, y + 0.15, z), 0.17, k); a = e - 0.1; } }
      else for (let a = x1 - 0.4; a > s; a -= 2.3) log(V(sd * a, y + 0.15, -1.9), V(sd * a, y + 0.15, 1.9), 0.17, k);
      if (k % 2 === 0 && y < ht - 0.8) { for (let a = s + 0.6; a < x1 - 0.4; a += 1.15) b.as({ mat: 'stone', kind: 'fill', anchor: y + 0.04 < gy(b, sd * a, 0) + 0.12 }), b.box(1.08, 0.56, 2.5, sd * a, y + 0.32, 0, tint(C.stone[k % 5], 0.7 + rnd() * 0.25), 0, (rnd() - 0.5) * 0.06, 0, 0.25); }
    }
    // the boards that held the water, on the upstream face
    b.as({ mat: 'board', kind: 'siding', salvage: true });
    for (let a = x0 + 0.9; a < x1; a += 0.31) if (rnd() > 0.24) { const top = Math.min(ht, (a - x0) / 0.32), g2 = gy(b, sd * a, -1.75) - 0.1; if (top > g2 + 0.6) b.box(0.28, top - g2 - rnd() * 0.5, 0.05, sd * a, (top + g2) / 2 - 0.15, -1.72, tint(GREY, 0.7 + rnd() * 0.4), 0, 0, (rnd() - 0.5) * 0.06); }
    // the walk along the top, and logs hung off the broken end into the creek
    const w0 = x0 + ht * 0.32 + 1.5; if (x1 - w0 > 1.2) { const a = sd < 0 ? -x1 - 0.4 : w0, e = sd < 0 ? -w0 : x1 + 0.4; b.as({ mat: 'log', kind: 'beam' }); for (const z of [-0.8, 0.8]) log(V(a, ht + 0.1, z), V(e, ht + 0.1, z), 0.11); planks(b, 'x', a, e, 0.95, 0, ht + 0.25, { gone: 0.15 }); }
    b.as({ mat: 'log', kind: 'log', anchor: true });
    for (let k = 0; k < 4; k++) { const y = 0.6 + rnd() * (ht - 1.4), X = x0 + y * 0.32 + 0.8, z = -1.6 + rnd() * 3.2, l = 2.6 + rnd() * 2.4, xe = X - l * 0.8, ze = z + 0.4 + rnd() * 1.6; log(V(sd * X, y, z), V(sd * xe, Math.max(gy(b, sd * xe, ze) + 0.1, y - l * 0.7), ze), 0.15); }
    b.as(null);
    for (let a = x0; a < x1; a += 1.6) { const e = Math.min(x1, a + 1.6), top = Math.min(ht, (a - x0 + 0.4) / 0.32); b.collideBox(sd * (a + e) / 2, 0, (e - a) / 2, 1.75, 0, D.lvl - 2, D.lvl + top); }
  }
  // down the creek below it, the logs that went with it
  b.as({ mat: 'log', kind: 'drift', anchor: true });
  const r = W.rivers.reduce((q, c) => { const d = c.reduce((m, p) => Math.min(m, Math.hypot(p.x - L.x, p.z - L.z)), 1e9); return !q || d < q.d ? { d, c } : q; }, null).c;
  let i0 = 0, bd = 1e9; r.forEach((p, i) => { const d = Math.hypot(p.x - L.x, p.z - L.z); if (d < bd) { bd = d; i0 = i; } });
  for (let k = 0; k < 15; k++) {
    const p = r[Math.min(r.length - 2, i0 + 2 + Math.floor(rnd() * 22))], q = r[Math.min(r.length - 1, r.indexOf(p) + 1)], fx = q.x - p.x, fz = q.z - p.z, fl = Math.hypot(fx, fz) || 1, sd = rnd() < 0.5 ? -1 : 1, off = sd * (p.w * (0.4 + rnd() * 0.9) + rnd() * 1.6);
    const X = p.x - fz / fl * off, Z = p.z + fx / fl * off, a = Math.atan2(fx, fz) + (rnd() - 0.5) * 1.5, l = 1.6 + rnd() * 2.2, rr = 0.14 + rnd() * 0.12, pt = (t) => { const wx = X + Math.sin(a) * l * t, wz = Z + Math.cos(a) * l * t, ex = wx - b.x, ez = wz - b.z; return V(ex * b.c - ez * b.s, groundAt(wx, wz) - b.y + rr * 0.7, ex * b.s + ez * b.c); };
    log(pt(-1), pt(1), rr);
  }
  b.as(null); b.finish(); b.S.frail = 0.7;
  L.note = 'A splash dam. The loggers would fill it, stand clear, and trip it to send the whole winter\'s cut down the creek at once. One spring it did not wait to be tripped.';
}

// ------------------------------------------------------------------ bridges that went
// a truss span off its seats: two sides of heavy timber and what is left of the floor between, broken in the middle,
// lying in the creek on its edge (landmarks.js buildRoadBridges, for a bridge with `out` set)
export function wreckedSpan(game, B, kind, rnd) {
  const cs = Math.cos(0.5 + rnd() * 0.5), sn = Math.sin(0.7), hx = B.cx * cs - B.cz * sn, hz = B.cx * sn + B.cz * cs, l = Math.hypot(hx, hz), at = 5 + B.span * 0.3;
  const x = B.x + B.cx * at, z = B.z + B.cz * at, b = new Build(game, x, B.lvl, z, Math.atan2(hx / l, hz / l)); b.age = null; b.green = 0.7;
  const metal = kind === 'girder' || kind === 'pony', mat = metal ? 'iron' : 'hewn', col = metal ? RUST : DGREY, half = B.span * 0.46, W2 = 1.9, H = metal ? 1.5 : kind === 'covered' ? 2.7 : 2.0;
  for (const sd of [-1, 1]) {
    // each half its own way up
    const roll = sd * 0.12 + 0.62 + rnd() * 0.2, pitch = sd * (0.05 + rnd() * 0.07), M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, sd * (0.1 + rnd() * 0.12), roll, 'YXZ')), at2 = (p) => p.applyMatrix4(M), P = (px, py, pz) => at2(V(px, py, pz));
    // (let down till its lower side is on the bed)
    let low = 1e9; for (const px of [-W2, W2]) for (const pz of [0, half * 0.5, half]) { const q = P(px, 0, sd * pz); low = Math.min(low, q.y - gy(b, q.x, q.z)); }
    M.setPosition(0, -low - 0.25, 0);
    const bm = (a, e, w, h, c, m) => { b.as(m); beam(b, a, e, w, h, tint(c, 0.8 + rnd() * 0.35), 0.14); };
    const n = Math.max(2, Math.round(half / 2.2));
    for (const px of [-W2, W2]) {
      bm(P(px, 0, 0.05 * sd), P(px, 0, sd * half), 0.24, 0.28, col, { mat, kind: 'chord', anchor: px === -W2, fill: metal ? 0.3 : 1 });
      bm(P(px, H, sd * 0.4), P(px, H, sd * half * 0.94), 0.22, 0.22, col, { mat, kind: 'chord', fill: metal ? 0.3 : 1 });
      for (let k = 0; k <= n; k++) { const t = sd * lerp(0.15, half * 0.95, k / n); if (rnd() > 0.15) bm(P(px, -0.05, t), P(px, H + 0.05, t), 0.17, 0.17, col, { mat, kind: 'strut', fill: metal ? 0.3 : 1 }); if (k < n && rnd() > 0.25) bm(P(px, 0, sd * lerp(0.15, half * 0.95, k / n)), P(px, H, sd * lerp(0.15, half * 0.95, (k + 1) / n)), 0.12, 0.14, col, { mat, kind: 'brace', fill: metal ? 0.3 : 1 }); }
    }
    for (let k = 0; k <= n; k++) { const t = sd * lerp(0.2, half * 0.92, k / n); bm(P(-W2 - 0.2, -0.16, t), P(W2 + 0.2, -0.16, t), 0.2, 0.22, col, { mat, kind: 'joist', fill: metal ? 0.3 : 1 }); }
    for (let t = 0.3; t < half * 0.95; t += 0.31) if (rnd() > 0.45) bm(P(-W2 * (0.7 + rnd() * 0.3), 0.02, sd * t), P(W2 * (0.6 + rnd() * 0.4), 0.02, sd * t), 0.27, 0.07, GREY, { mat: 'board', kind: 'floor', salvage: true });
    if (kind === 'covered') for (const px of [-W2 - 0.16, W2 + 0.16]) for (let t = 0.2; t < half * 0.95; t += 0.33) if (rnd() > (px < 0 ? 0.75 : 0.35)) bm(P(px, -0.1, sd * t), P(px, H - rnd() * 0.5, sd * t), 0.3, 0.04, [0.44, 0.24, 0.18], { mat: 'paint', kind: 'siding', salvage: true });
    { const p = P(0, 0.6, sd * half / 2); b.collideBox(p.x, p.z, 1.5, half * 0.44, 0, b.y - 3, b.y + Math.max(0.4, p.y)); }
  }
  keep(b, 0, 0, W2 + 2.5, half + 1.5); b.as(null); b.finish();
  // lying loose about it, planks on the bars and the banks below
  const s = new Build(game, x + B.cx * 9, B.lvl, z + B.cz * 9, b.yaw); s.age = null; s.as({ mat: 'board', kind: 'drift', anchor: true });
  for (let k = 0; k < 11; k++) { const px = (rnd() - 0.5) * (B.w * 2 + 5), pz = (rnd() - 0.5) * 16; s.box(0.27, 0.07, 1.6 + rnd() * 2, px, gy(s, px, pz) + 0.06, pz, tint(GREY, 0.8 + rnd() * 0.3), (rnd() - 0.5) * 0.12, rnd() * 3, (rnd() - 0.5) * 0.1); }
  s.as(null); s.finish();
}

// the other swinging bridge: one tower standing with its cables down, the deck gone down the bank into the river and
// trailing off on the current; the other tower flat on its face
export function buildFallenBridge(game, L) {
  const O = L.over, rnd = seeded(L), b = new Build(game, L.x, O.lvl, L.z, Math.atan2(O.dx, O.dz)); b.age = null; b.green = 0.75; // (+z down the river, +x toward its left bank)
  const up = rnd() < 0.5 ? -1 : 1, reach = (sd) => (sd > 0 ? O.l : O.r) + 2.2, xa = up * reach(up), xb = -up * reach(-up), TH = 5.2, ga = gy(b, xa, 0), gb = gy(b, xb, 0), yd = Math.max(ga + 0.35, 3.6), top = yd + TH;
  const WIRE = [0.25, 0.2, 0.17], T = tint(DGREY, 0.95);
  // the one that stands, leaning out a little toward the river it was pulled at
  const lean = -up * 0.35;
  for (const z of [-1.05, 1.05]) { b.as({ mat: 'hewn', kind: 'post', anchor: true, cond: 0.55 }); beam(b, V(xa, gy(b, xa, z) - 0.5, z), V(xa + lean, top + 0.2, z), 0.26, 0.26, T); b.collideCircle(xa, z, 0.2); b.as({ mat: 'stone', kind: 'pier', anchor: true }); const x = xa + up * 8; b.box(1.1, 0.8, 1.1, x, gy(b, x, z) + 0.05, z, C.stone[1]); b.as({ mat: 'iron', kind: 'cable' }); rod(b, V(xa + lean, top, z), V(x, gy(b, x, z) + 0.35, z), 0.035, WIRE, 0.035, 4); }
  b.as({ mat: 'hewn', kind: 'beam' }); beam(b, V(xa + lean, top + 0.1, -1.4), V(xa + lean, top + 0.1, 1.4), 0.26, 0.24, T); beam(b, V(xa + lean * 0.45, yd + 2.3, -1.2), V(xa + lean * 0.45, yd + 2.3, 1.2), 0.2, 0.18, T);
  // from its foot the deck: a few steps of it still hung up, then down into the water and away downstream
  const n = 64, pts = []; let px = xa - up * 0.3, pz = 0, py = yd - 0.05, head = -up, down = 0; // (heading across, turning down the river)
  for (let i = 0; i <= n; i++) { pts.push(V(px, py, pz)); const t = i / n, turn = clamp((t - 0.12) * 2.4, 0, 1) * 1.5; px += -up * Math.cos(turn) * 0.42; pz += Math.sin(turn) * 0.42; const bed = gy(b, px, pz); down = i < 7 ? 0.07 : 0.3; py = Math.max(bed + 0.1, py - down, i > 26 ? Math.min(-0.3, py) : -9); }
  for (let i = 0; i < n; i++) {
    const a = pts[i], e = pts[i + 1], d = V(0, 0, 0).subVectors(e, a).normalize(), side = V(-d.z, 0, d.x).normalize(), tw = (i / n) * 0.5 * Math.sin(i * 0.23);
    const off = (p, s) => p.clone().addScaledVector(side, s).add(V(0, s * tw, 0));
    for (const s of [-0.62, 0.62]) { b.as({ mat: 'iron', kind: 'cable' }); rod(b, off(a, s), off(e, s), 0.03, WIRE, 0.03, 4); if (i < n * 0.8) { b.as({ mat: 'board', kind: 'stringer' }); beam(b, off(a, s * 0.66).add(V(0, -0.05, 0)), off(e, s * 0.66).add(V(0, -0.05, 0)), 0.07, 0.1, tint(DGREY, 0.9)); } }
    if (rnd() > (i < 8 ? 0.3 : 0.18 + i / n * 0.55)) { b.as({ mat: 'board', kind: 'floor', salvage: true }); const m = a.clone().lerp(e, 0.5); beam(b, off(m, -0.72), off(m, 0.72), 0.28, 0.05, tint(GREY, 0.7 + rnd() * 0.45)); }
  }
  // its main cables, slack from the tower's top to the river bed
  for (const z of [-0.95, 0.95]) { b.as({ mat: 'iron', kind: 'cable' }); let q = V(xa + lean, top, z); const ex = xa - up * (O.w + 5), ez = z + 7; for (let k = 1; k <= 12; k++) { const t = k / 12, X = lerp(xa + lean, ex, t), Z = lerp(z, ez, t * t), e = V(X, Math.max(gy(b, X, Z) + 0.05, lerp(top, -1.5, 1 - (1 - t) ** 2.2)), Z); rod(b, q, e, 0.035, WIRE, 0.035, 4); q = e; } }
  // the landing: a crib and its steps, still good for looking off
  if (yd - ga > 0.4) { b.as({ mat: 'log', kind: 'log', anchor: true }); for (let y = ga, k = 0; y < yd - 0.25; y += 0.28, k++) if (k % 2) for (const z of [-0.8, 0.8]) rod(b, V(xa - 0.9, y + 0.1, z), V(xa + 0.9, y + 0.1, z), 0.15, T); else for (const x of [-0.75, 0.75]) rod(b, V(xa + x, y + 0.1, -0.95), V(xa + x, y + 0.1, 0.95), 0.15, T); const m = Math.ceil((yd - ga) / 0.24); b.as({ mat: 'board', kind: 'stair', anchor: true }); for (let k = 1; k <= m; k++) { const sx = xa + up * (0.8 + k * 0.32), sy = yd - k * (yd - ga) / m; b.box(0.3, 0.08, 1.2, sx, sy, 0, GREY); b.floor(sx, 0, 0.3, 0.6, sy + 0.04); } }
  { const x0 = Math.min(xa - 0.9, xa + 0.9), keep = b.rnd; planks(b, 'x', x0, x0 + 1.8, 0.9, 0, yd, { gone: 0.05 }); b.rnd = keep; }
  // the one that went: down across the bank toward the water
  b.as({ mat: 'hewn', kind: 'post', anchor: true });
  const lay = (x, z, r) => V(x, gy(b, x, z) + r, z), fx = xb + up * 5.4;
  for (const z of [-1.05, 1.05]) { const z2 = z + 1.6; beam(b, lay(xb, z, 0.12), V(fx, Math.max(gy(b, fx, z2) + 0.12, -0.5), z2), 0.26, 0.26, T); }
  beam(b, lay(xb + up * 4.9, 0.1, 0.35), lay(xb + up * 4.9, 3.0, 0.35), 0.24, 0.22, T); for (const z of [-1.05, 1.05]) { const x = xb - up * 7; b.as({ mat: 'stone', kind: 'pier', anchor: true }); b.box(1.1, 0.8, 1.1, x, gy(b, x, z) + 0.05, z, C.stone[1]); b.as({ mat: 'hewn', kind: 'stub', anchor: true }); b.box(0.26, 0.9, 0.26, xb - up * 0.3, gy(b, xb - up * 0.3, z) + 0.2, z, T, 0.1, 0, up * 0.2); }
  keep(b, (xa + xb) / 2, 5, Math.abs(xa - xb) / 2 + 9, 8); b.as(null); b.finish(); b.S.frail = 0.6;
  L.note = 'This one did not hold. One tower is down on its face, and the deck trails off in the current with the planks still wired to it.';
}

// ------------------------------------------------------------------ the tipple, below a mine
// The cars ran out along the bench onto it, tipped, and the coal went down the chute past the screens to the wagons
// (landmarks.js buildMines, at some of them). Timber on tall bents down the slope; a tin roof over the tipping floor.
export function buildTipple(game, M) {
  const rnd = mulberry32(Math.floor(M.x * 11 + M.z * 5) >>> 0), u0 = 4 + M.L; // (the lip of the dump)
  const at = (u, v = 0) => [M.x + M.ux * u - M.uz * v, M.z + M.uz * u + M.ux * v], h = (u, v) => groundAt(...at(u, v));
  const len = 9, top = M.y - 0.1; if (top - Math.min(h(u0 + len, -2), h(u0 + len, 2)) < 2.6) return false;
  for (let u = u0; u < u0 + len + 8; u += 2) for (const v of [-3, 0, 3]) { const [x, z] = at(u, v); if (nearestWaterDist(x, z) < 2.5 || (W.roads || []).some((L) => L.some((p) => Math.abs(p.x - x) < 4 && Math.abs(p.z - z) < 4))) return false; }
  const [x, z] = at(u0), b = withAge({ decay: 0.32 + rnd() * 0.22, seed: Math.floor(rnd() * 1e9), sag: false, lean: false }, () => new Build(game, x, top, z, Math.atan2(M.ux, M.uz)));
  const HW = 1.9, bents = [0.6, 3.2, 6, 8.8], T = tint(C.hewn, 0.85), YR = 2.7;
  b.as({ mat: 'hewn', kind: 'post' });
  for (const z0 of bents) {
    for (const s of [-1, 1]) { const g = gy(b, s * (HW + 0.35), z0) - 0.4; b.as({ mat: 'hewn', kind: 'post', anchor: true }); if (g < -0.6) beam(b, V(s * (HW + 0.35 + Math.min(0.7, -g * 0.07)), g, z0), V(s * HW, -0.5, z0), 0.26, 0.26, T); else b.box(0.26, -0.5 - g + 0.1, 0.26, s * HW, (-0.5 + g) / 2, z0, T); if (g < -2.4) { b.as({ mat: 'board', kind: 'brace' }); beam(b, V(s * (HW + 0.2), g + 0.9, z0 + 0.16), V(-s * HW, -0.7, z0 + 0.16), 0.05, 0.2, C.frame); } b.collideCircle(s * (HW + 0.2), z0, 0.2); }
    b.as({ mat: 'hewn', kind: 'beam' }); b.box(HW * 2 + 0.6, 0.28, 0.28, 0, -0.42, z0, T);
  }
  b.as({ mat: 'hewn', kind: 'joist' }); for (const px of [-1.6, -0.55, 0.55, 1.6]) b.box(0.16, 0.24, len + 0.6, px, -0.17, len / 2 + 0.1, T);
  planks(b, 'z', -0.4, len + 0.2, HW, 0, 0.0, { gone: 0.08, col: C.floor });
  b.as({ mat: 'iron', kind: 'track' }); for (const px of [-0.38, 0.38]) b.box(0.05, 0.08, len * 0.66, px, 0.05, len * 0.33, RUST);
  // the house over the tipping floor
  const z0 = 2.6, z1 = len, fr = (px, pz) => b.box(0.15, YR + 0.05, 0.15, px, YR / 2, pz, C.frame);
  b.as({ mat: 'board', kind: 'post' }); for (const px of [-HW + 0.12, HW - 0.12]) for (let k = 0; k <= 3; k++) fr(px, lerp(z0, z1 - 0.1, k / 3));
  b.as({ mat: 'board', kind: 'plate' }); for (const px of [-HW + 0.12, HW - 0.12]) b.box(0.15, 0.15, z1 - z0 + 0.2, px, YR + 0.06, (z0 + z1) / 2, C.frame); for (const pz of [z0, z1 - 0.1]) b.box(HW * 2, 0.15, 0.15, 0, YR + 0.06, pz, C.frame);
  b.as({ mat: 'board', kind: 'siding', layer: 'outer', salvage: true });
  for (const s of [-1, 1]) for (let t = z0; t < z1 - 0.2; t += 0.29) if (rnd() > 0.14) b.box(0.03, YR + 0.1, 0.27, s * (HW - 0.02), YR / 2, t + 0.14, tint(C.board, 0.75 + rnd() * 0.3));
  b.as({ mat: 'board', kind: 'rafter' }); for (let k = 0; k <= 6; k++) { const pz = lerp(z0 - 0.2, z1 + 0.2, k / 6); for (const s of [-1, 1]) beam(b, V(s * (HW + 0.35), YR - 0.02, pz), V(s * 0.03, YR + 1.05, pz), 0.06, 0.13, C.frame); } b.box(0.05, 0.16, z1 - z0 + 0.4, 0, YR + 1.02, (z0 + z1) / 2, C.frame);
  b.as({ mat: 'tin', kind: 'roofing', layer: 'outer' }); { const a = Math.atan2(1.07, HW + 0.35), l = Math.hypot(1.07, HW + 0.35) + 0.12; for (const s of [-1, 1]) for (let t = z0 - 0.35; t < z1 + 0.2; t += 0.72) b.box(l, 0.025, 0.74, s * (HW + 0.35) / 2, YR + 0.62, t + 0.36, tint(C.tin, 0.7 + rnd() * 0.3), 0, 0, -s * a); }
  // the chute off the end, down to where the wagons stood, and the bin at its foot
  const gE = gy(b, 0, len + 5.6), foot = V(0, Math.max(gE + 1.3, -7), len + 5.4), head = V(0, -0.25, len - 0.2);
  b.as({ mat: 'board', kind: 'chute' }); beam(b, head, foot, 1.5, 0.08, DGREY); for (const s of [-0.74, 0.74]) beam(b, head.clone().add(V(s, 0.26, 0)), foot.clone().add(V(s, 0.26, 0)), 0.06, 0.5, tint(DGREY, 0.9));
  b.as({ mat: 'hewn', kind: 'post', anchor: true }); for (const t of [0.45, 0.95]) for (const s of [-0.85, 0.85]) { const p = head.clone().lerp(foot, t), g = gy(b, s, p.z) - 0.3; if (p.y - g > 0.3) beam(b, V(s, g, p.z), V(s, p.y + 0.4, p.z), 0.16, 0.16, T); }
  b.as({ mat: 'earth', kind: 'spill', anchor: true }); for (let k = 0; k < 9; k++) { const a = rnd() * 6.283, d = rnd() * 2.4, px = Math.cos(a) * d, pz = len + 6.6 + Math.sin(a) * d * 0.8, s = 1.5 - d * 0.35, g = new THREE.DodecahedronGeometry(1, 0); jitter(g, 0.25, k + 3); b.geom(g, tint([0.1, 0.095, 0.09], 0.8 + rnd() * 0.5), new THREE.Matrix4().makeScale(s, s * 0.55, s).setPosition(px, gy(b, px, pz), pz)); }
  b.as(null);
  for (const s of [-1, 1]) b.collideBox(s * HW, (z0 + z1) / 2, 0.08, (z1 - z0) / 2, 0, top - 0.3, top + YR);
  b.indoor(0, (z0 + z1) / 2, HW - 0.15, (z1 - z0) / 2 - 0.1); { const [sx, sz] = b.w(0, (z0 + z1) / 2); game.shelters.push({ x: sx, z: sz, r: 2.6, level: 1 }); }
  const tally = stash(b, 'chest', -HW + 0.36, 0.01, 3.5, Math.PI / 2, { w: 0.66, h: 0.4, d: 0.36, col: tint(C.board, 0.8) });
  keep(b, 0, len / 2 + 3, HW + 1.4, len / 2 + 5.5); b.finish(); b.S.frail = 0.75; M.tipple = { x: b.w(0, 6)[0], z: b.w(0, 6)[1], y: top };
  b.search(tally, { id: M.id + '-tipple', loot: rnd() < 0.5 ? { gloves: 1, kerosene: 1 } : { cordage: 2 }, label: 'Search the weighman\'s box' });
  return true;
}
// ------------------------------------------------------------------ coke ovens
// A row of brick beehives behind a stone face, earthed over: they burned the coal down to coke for the furnaces,
// four days to a charge. Dry inside, out of the wind, and somebody has always known it.
export function buildCokeOvens(game, L) {
  L.yaw = facingDownhill(L.x, L.z) ?? L.yaw;
  const rnd = seeded(L), b = new Build(game, L.x, L.h, L.z, L.yaw), n = 5, P = 4.3, RI = 1.62, T = 0.26, zF = 1.9, H = 2.75, x0 = -n * P / 2; if (b.age) b.age.decay = 0.3 + rnd() * 0.3;
  const doors = [], down = Math.floor(rnd() * n);
  for (let k = 0; k < n; k++) doors.push({ c: x0 + (k + 0.5) * P, w: 1.05, y0: -0.05, y1: 1.62 });
  masonry(b, 'x', zF, x0, -x0, H, doors, { T: 0.6, mat: 'stone', col: C.stone[1], ph: 0.52, pw: 1.2 });
  // an arch of brick over each mouth
  doors.forEach((d) => { b.member({ mat: 'brick', kind: 'lintel' }, () => { const Q = new Tris(); for (let k = 0; k < 9; k++) { const a = Math.PI * (k + 0.5) / 9, c = Math.cos(a) * 0.62, s = Math.sin(a) * 0.36; Q.box8(corners(d.c + c - 0.09, d.c + c + 0.09, 1.5 + s - 0.1, 1.5 + s + 0.12, zF + 0.26, zF + 0.36), tint(C.brick, 0.6 + rnd() * 0.5)); } b.raw(Q.geo()); }); });
  // the domes: rings of brick closing in to the hole they were charged through
  doors.forEach((d, i) => {
    const zc = zF - 0.35 - RI, rings = 7, sec = 10;
    for (let r = 0; r < rings; r++) for (let s = 0; s < sec; s++) {
      const a0 = r / rings * 1.36, a1 = (r + 1) / rings * 1.36, t0 = (s - 0.5) / sec * 6.283, t1 = (s + 0.5) / sec * 6.283, mouth = s === 0; // (sector 0 looks out at the mouth)
      if (mouth && r < 5) continue; if (i === down && s > 0 && s < 5 && r > 2 && rnd() < 0.8) continue;
      const pt = (rad, a, t) => V(d.c + Math.sin(t) * Math.cos(a) * rad, Math.sin(a) * rad * 1.28 - 0.02, zc + Math.cos(t) * Math.cos(a) * rad);
      b.member({ mat: 'brick', kind: 'dome', anchor: r === 0 }, () => { const Q = new Tris(); for (let q = 0; q < 3; q++) { const u0 = lerp(t0, t1, q / 3), u1 = lerp(t0, t1, (q + 1) / 3) - 0.008, c = tint(C.brick, (0.4 + rnd() * 0.4) * (r > 3 ? 0.75 : 1)); Q.box8([pt(RI, a0, u0), pt(RI + T, a0, u0), pt(RI, a1 - 0.01, u0), pt(RI + T, a1 - 0.01, u0), pt(RI, a0, u1), pt(RI + T, a0, u1), pt(RI, a1 - 0.01, u1), pt(RI + T, a1 - 0.01, u1)], c); } b.raw(Q.geo()); });
    }
    b.as({ mat: 'brick', kind: 'floor', anchor: true }); b.box(RI * 1.9, 0.06, RI * 1.9 + 0.6, d.c, 0.0, zc + 0.3, tint(C.brick, 0.42)); b.as(null);
    b.floor(d.c, zc + 0.4, RI, RI + 0.6, 0.03);
    // what you bump into: round it, but for the mouth
    for (let s = 1; s < 8; s++) { const t = s / 8 * 6.283; b.collideBox(d.c + Math.sin(t) * (RI + 0.12), zc + Math.cos(t) * (RI + 0.12), 0.66, 0.13, t, b.y - 1, b.y + H); }
    if (i !== down) { b.indoor(d.c, zc, 1.15, 1.15); const [sx, sz] = b.w(d.c, zc); game.shelters.push({ x: sx, z: sz, r: 1.5, level: 2 }); }
    else rubble(b, 26, (q) => [d.c + (q() - 0.35) * 2.2, zc + (q() - 0.5) * 2.2], { mat: 'brick', col: C.brick, s: 0.26 });
  });
  // the earth banked over and behind them
  b.as({ mat: 'earth', kind: 'bank', anchor: true });
  const G = [0.27, 0.27, 0.16], zB = zF - 0.35 - RI * 2 - 0.5;
  doors.forEach((d, i) => { const zc = zF - 0.35 - RI, c = () => tint(G, 0.8 + rnd() * 0.4), y0 = 2.0; for (const s of [-1, 1]) b.box(0.42, H - 0.1, RI * 2 + 0.6, d.c + s * (P / 2 - 0.21), (H - 0.1) / 2, zc - 0.05, c()); if (i === down) return; for (const s of [-1, 1]) b.box(P / 2 - 0.3, H - y0 - 0.05, RI * 2 + 0.6, d.c + s * (P / 4 + 0.15), (H + y0) / 2, zc - 0.05, c()); for (const s of [-1, 1]) b.box(0.66, H - y0 - 0.05, RI - 0.05, d.c, (H + y0) / 2, zc + s * (RI / 2 + 0.33), c()); });
  b.member({ mat: 'earth', kind: 'bank', anchor: true }, () => { const Q = new Tris(), g = lowest(b, x0, -x0, zB - 3, zB) - 0.3, v = corners(x0 - 0.4, -x0 + 0.4, g, H - 0.12, zB - 3.4, zB + 0.35); v[2].z = v[6].z = zB - 0.4; Q.box8(v, G); b.raw(Q.geo()); });
  for (const s of [-1, 1]) b.member({ mat: 'earth', kind: 'bank', anchor: true }, () => { const Q = new Tris(), xe = s * -x0, g = lowest(b, xe, xe + s * 3, zB, zF) - 0.3, v = corners(Math.min(xe, xe + s * 2.8), Math.max(xe, xe + s * 2.8), g, H - 0.12, zB, zF - 0.1); for (const k of s > 0 ? [6, 7] : [2, 3]) v[k].x = xe + s * 0.35; Q.box8(v, tint(G, 0.92)); b.raw(Q.geo()); });
  b.as(null);
  b.collideBox(0, zB - 1.2, -x0, 1.4, 0, b.y - 2, b.y + H - 0.12); for (const s of [-1, 1]) b.collideBox(s * (-x0 + 1), (zB + zF) / 2, 1.3, (zF - zB) / 2, 0, b.y - 2, b.y + H - 0.12);
  DW.wallColliders(b, [{ f: wallFrame('x', zF, x0, -x0, 1), ops: doors.map((d) => ({ ...d, door: true })) }], 0.6, b.y - 1, b.y + H);
  // the yard: coke breeze, black, where it was drawn and quenched
  b.as({ mat: 'earth', kind: 'heap', anchor: true }); for (let k = 0; k < 12; k++) { const px = (rnd() - 0.5) * n * P, pz = zF + 2.2 + rnd() * 4.5, s = 0.5 + rnd() * 1.0, g = new THREE.DodecahedronGeometry(1, 0); jitter(g, 0.25, k); b.geom(g, tint([0.12, 0.115, 0.11], 0.8 + rnd() * 0.6), new THREE.Matrix4().makeScale(s * 1.3, s * 0.32, s).setPosition(px, gy(b, px, pz) - s * 0.14, pz)); }
  b.as(null); const tramp = doors[(down + 3) % n], bindle = stash(b, 'crate', tramp.c + 0.25, 0.03, zF - 0.35 - RI - 0.85, -0.25); b.finish();
  const k = (down + 2) % n, d = doors[k], zc = zF - 0.35 - RI;
  b.interact(d.c, 0.5, zc - 0.3, 'sleep', { label: 'Sleep in the oven', shelter: 2, r: 1.4 });
  b.search(bindle, { id: L.id + '-a', loot: rnd() < 0.5 ? { canned: 1, matches: 2 } : { tincan: 1, blanket: 1 }, label: 'Search what a tramp left' });
  { const [fx, fz] = b.w(d.c, zF + 1.6); game.fireRings.push({ x: fx, z: fz, y: groundAt(fx, fz) }); }
  L.note = 'Beehive ovens. The night sky up this valley used to be red with them. They are brick, and dry, and the wind does not get in.';
}

// ------------------------------------------------------------------ a school, or a church, by itself up a hollow
export function buildSchoolhouse(game, L) {
  L.yaw = facingDownhill(L.x, L.z) ?? L.yaw;
  const rnd = seeded(L);
  if (L.church) { // (structure/church.js; the graves behind it, or beside)
    const s = Math.sin(L.yaw), c = Math.cos(L.yaw); buildChurch(game, L.x - s * 1.2, L.h, L.z - c * 1.2, L.yaw, L.id, { hl: 4.7 + rnd() * 0.6, hw: 2.95 + rnd() * 0.3, H: 3.4 + rnd() * 0.4, roofing: rnd() < 0.5 ? 'tin' : 'shake', loot: { matches: 3, cloth: 1 } });
    cemetery(game, L, rnd() < 0.5 ? -3 : 3, -12.5, rnd);
    L.note = 'A church house with nobody left to come to it. Hymn numbers still up on the board: 212, 48, 305.'; return;
  }
  const b = new Build(game, L.x, L.h, L.z, L.yaw), HW = 3.1, HD = 4.3, H = 3.4;
  const K = DW.frameHouse(b, { hw: HW, hd: HD, H, siding: 'clap', paint: rnd() < 0.6 ? DW.PAINT.white : DW.PAINT.red, roofing: rnd() < 0.6 ? 'tin' : 'shake', chimney: null, rooms: 'one', school: true, pitch: 0.75, decay: b.age?.decay ?? 0.5 });
  furnish(b, 'stove', HW - 0.7, K.FY, -0.2, -Math.PI / 2, { pipeTo: K.top - 0.2 }); stovepipe(b, HW - 0.62, -0.42, K.top - 0.25, K.top + 2.9);
  { // the blackboard, and the last thing on it
    b.as({ mat: 'board', kind: 'board', layer: 'content' }); b.box(2.9, 1.15, 0.03, 0, K.FY + 1.55, -HD + 0.09, [0.1, 0.12, 0.11], 0, 0, 0, 0.03); b.box(3.05, 0.06, 0.08, 0, K.FY + 0.95, -HD + 0.11, C.board);
    b.as({ mat: 'paper', kind: 'chalk', layer: 'content' }); for (let k = 0; k < 4; k++) for (let x = -1.2; x < 1.0 - k * 0.2;) { const l = 0.08 + rnd() * 0.2; b.box(l, 0.014 + rnd() * 0.03, 0.006, x + l / 2, K.FY + 1.95 - k * 0.22, -HD + 0.11, [0.62, 0.62, 0.58]); x += l + 0.05; }
    b.as(null);
  }
  b.finish();
  b.search(K.safe, { id: L.id + '-a', loot: rnd() < 0.5 ? { matches: 2, tinder: 2, blanket: 1 } : { tinder: 3, cap: 1 }, label: 'Search the teacher\'s desk' });
  b.interact(-HW * 0.5, K.FY + 0.5, 0.3, 'sleep', { label: 'Sleep on a bench', shelter: 2 }); game.shelters.push({ x: L.x, z: L.z, r: HW, level: 2 });
  // the bell on its post in the yard: the rope is long gone, the clapper isn't
  const y = new Build(game, L.x, L.h, L.z, L.yaw), bx = HW + 2.6, bz = HD - 0.5, g = gy(y, bx, bz); if (y.age) y.age.decay = Math.min(y.age.decay, 0.3);
  y.as({ mat: 'hewn', kind: 'post', anchor: true }); for (const s of [-0.42, 0.42]) y.box(0.16, 2.9, 0.16, bx + s, g + 1.25, bz, C.hewn);
  y.as({ mat: 'hewn', kind: 'beam' }); y.box(1.25, 0.16, 0.18, bx, g + 2.76, bz, C.hewn);
  y.as({ mat: 'iron', kind: 'bell', fill: 0.15 }); y.cyl(0.11, 0.3, 0.42, bx, g + 2.47, bz, [0.36, 0.28, 0.16], 0, 0, 0, 12); y.as(null);
  y.finish(); y.collideCircle(bx, bz, 0.5);
  y.interact(bx, g + 1.4, bz, 'ruinbell', { label: 'Ring the bell', S: y.S, r: 1.4 });
  if (rnd() < 0.45) cemetery(game, L, rnd() < 0.5 ? -3 : 3, -HD - 7, rnd);
  L.note = 'A one-room school. Eight grades, one stove, and a mile walk each way for most of them.';
}

// ------------------------------------------------------------------ a brick works, shut, and falling in
// One long hall of brick, as they were all built: piers every few metres with a big iron-sashed window under a flat arch
// between, a stepped parapet at each end, and a timber roof on trusses under tin; the boiler and its stack at the back,
// a loading door in front. What each has come to is its own. The builder raises it whole, says which winter a truss went
// (S.breach), and the years do the rest (structure/age.js): the roof comes down bay by bay, the wall it thrust out goes
// after it, and the rain gets into the heads of the walls left standing.
export function buildFactory(game, L) {
  L.yaw = facingDownhill(L.x, L.z) ?? L.yaw;
  const rnd = seeded(L, 11, 17), b = new Build(game, L.x, L.h, L.z, L.yaw), nb = 4 + Math.floor(rnd() * 2), P = 4.4, HL = nb * P / 2, HD = 5 + rnd() * 1.1, H = 4.9 + rnd() * 0.7, T = 0.38, FY = 0.16, p = 0.42;
  if (b.age) b.age.more = 22;
  const red = [[0.55, 0.28, 0.2], [0.5, 0.25, 0.19], [0.57, 0.33, 0.23]][Math.floor(rnd() * 3)], bayAt = (t) => clamp(Math.floor((t + HL) / P), 0, nb - 1), yR = H + (HD + T / 2) * p;
  const wy0 = 1.25, wy1 = 3.75, ww = 2.1, dockB = Math.floor(rnd() * nb), backB = Math.floor(rnd() * nb), mid = (k) => -HL + (k + 0.5) * P;
  const win = (c, w = ww) => ({ c, w, y0: wy0, y1: wy1 }), gate = (c, w) => ({ c, w, y0: FY - 0.3, y1: 3.15, door: true });
  const front = [], back = []; for (let k = 0; k < nb; k++) { front.push(k === dockB ? gate(mid(k), 2.6) : win(mid(k))); back.push(k === backB ? gate(mid(k), 1.5) : win(mid(k))); }
  const ends = [win(-HD * 0.45, 1.7), win(HD * 0.45, 1.7)];
  // the walls: the long ones in bays, each of which stands or falls by itself; the ends stepped up over the roof. And the
  // name of the firm along the front in white lead, which has outlasted the firm
  const wash = (t, y) => (y > wy1 + 0.4 && y < H - 0.12 && Math.abs(t) < HL * 0.72 ? [0.66, 0.62, 0.55] : null), step = (z) => { const u = Math.abs(z); return u > HD * 0.72 ? H + 0.45 : u > HD * 0.4 ? H + 0.45 + HD * 0.26 * p + 0.35 : yR + 0.75; };
  const M = { T, col: red, ph: 0.55, pw: 1.25, bed: true };
  masonry(b, 'x', HD, -HL, HL, H, front, { ...M, bay: bayAt, wash }); masonry(b, 'x', -HD, -HL, HL, H, back, { ...M, bay: bayAt });
  for (const s of [-1, 1]) masonry(b, 'z', s * (HL + 0.01), -HD + T, HD - T, yR + 0.8, ends, { ...M, head: step, bay: (z) => (z < 0 ? 0 : 1) });
  // piers on the long walls, corbelled under the eaves
  for (const sd of [-1, 1]) for (let k = 0; k <= nb; k++) { const x = clamp(-HL + k * P, -HL + 0.1, HL - 0.1), z = sd * (HD + T / 2 + 0.09); masonry(b, 'x', z, x - 0.22, x + 0.22, H - 0.1, [], { T: 0.2, col: red, ph: 0.8, pw: 0.7, bed: true, bay: () => 'p' + k }); }
  // over each opening a flat arch of brick on edge, springing from the wall either side of it; a stone sill under the windows
  const head = (f, op) => {
    b.member({ mat: 'brick', kind: 'lintel' }, () => { const Q = new Tris(), n = Math.round(op.w / 0.11) + 4, w = op.w + 0.44; for (let k = 0; k < n; k++) { const t0 = op.c - w / 2 + w * k / n, t1 = t0 + w / n - 0.012, u = (t0 - op.c) / (w / 2), l = 0.05 * (1 - u * u), c = tint(red, 0.62 + rnd() * 0.4), a = f.P(t0, op.y1 - 0.03 + l, T / 2 + 0.035), e = f.P(t1, op.y1 + 0.34 + l, -T / 2 - 0.02); Q.box8(corners(Math.min(a.x, e.x), Math.max(a.x, e.x), a.y, e.y, Math.min(a.z, e.z), Math.max(a.z, e.z)), c); } b.raw(Q.geo()); });
    if (op.door) return;
    b.as({ mat: 'stone', kind: 'lintel' }); f.boxAt(b, op.c - op.w / 2 - 0.1, op.c + op.w / 2 + 0.1, op.y0 - 0.02, op.y0 + 0.08, -T / 2, T / 2 + 0.07, C.stone[3], 0.05);
    // the sash: iron, rusted, many small lights, some of them still in it
    const rows = 5, cols = Math.round(op.w / 0.42), y0 = op.y0 + 0.08;
    b.member({ mat: 'iron', kind: 'sash', fill: 0.3 }, () => { for (let c = 0; c <= cols; c++) { const t = op.c - op.w / 2 + op.w * c / cols; f.boxAt(b, t - 0.018, t + 0.018, y0, op.y1 + 0.02, 0.0, 0.05, RUST, 0.1); } for (let r = 0; r <= rows; r++) { const y = y0 + (op.y1 - y0) * r / rows; f.boxAt(b, op.c - op.w / 2, op.c + op.w / 2, y - 0.018, y + 0.018, 0.0, 0.045, RUST, 0.1); } });
    b.as({ mat: 'glass', kind: 'glass' });
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (rnd() < 0.42) { const t = op.c - op.w / 2 + op.w * (c + 0.5) / cols, y = y0 + (op.y1 - y0) * (r + 0.5) / rows, hw = op.w / cols / 2 - 0.02, hh = (op.y1 - y0) / rows / 2 - 0.02; f.boxAt(b, t - hw, t + hw, y - hh, y + hh, 0.015, 0.025, tint([0.2, 0.24, 0.22], 0.8 + rnd() * 0.5), 0.05); }
    b.as(null);
  };
  const fF = wallFrame('x', HD, -HL, HL, 1), fB = wallFrame('x', -HD, -HL, HL, -1), fE = [-1, 1].map((s) => wallFrame('z', s * (HL + 0.01), -HD, HD, s));
  for (const op of front) head(fF, op); for (const op of back) head(fB, op); for (const f of fE) for (const op of ends) head(f, op);
  // the floor: concrete, cracked in slabs; and the roof on it, a bay at a time on its trusses
  b.as({ mat: 'stone', kind: 'floor', anchor: true });
  for (let k = 0; k < nb * 2; k++) for (let j = 0; j < 4; j++) { const w = P / 2, d = (HD * 2 - T) / 4; b.box(w - 0.03, 0.5, d - 0.03, -HL + (k + 0.5) * w, FY - 0.25 - rnd() * 0.035, -HD + T / 2 + (j + 0.5) * d, tint(CONC, 0.72 + rnd() * 0.3), (rnd() - 0.5) * 0.012, 0, (rnd() - 0.5) * 0.012, 0.06); }
  b.as(null); b.floor(0, 0, HL, HD - T / 2, FY);
  for (let k = 0; k < nb; k++) gableRoof(b, -HL + k * P + (k ? 0.03 : T / 2 + 0.02), -HL + (k + 1) * P - (k < nb - 1 ? 0.03 : T / 2 + 0.02), 0, HD + T / 2, H, p, { roofing: 'tin', ov: 0.3, gov: 0.005, gid: 'b' + k + '_' });
  for (let k = 0; k <= nb; k++) {
    const x = clamp(-HL + k * P, -HL + T / 2 + 0.12, HL - T / 2 - 0.12), top = (z) => H + (HD + T / 2 - Math.abs(z)) * p - 0.17, y = H + 0.1, g0 = b.group; b.group = null;
    b.as({ mat: 'hewn', kind: 'truss' }); b.box(0.2, 0.24, HD * 2 + T * 0.7, x, y, 0, C.hewn);
    b.as({ mat: 'hewn', kind: 'truss' }); b.box(0.16, top(0) - y, 0.16, x, (top(0) + y) / 2, 0, C.hewn); for (const s of [-1, 1]) { b.box(0.13, top(HD * 0.5) - y, 0.13, x, (top(HD * 0.5) + y) / 2, s * HD * 0.5, C.hewn); b.as({ mat: 'hewn', kind: 'truss' }); beam(b, V(x, y + 0.1, s * 0.12), V(x, top(HD * 0.5) - 0.1, s * HD * 0.5), 0.1, 0.13, C.hewn); }
    b.as(null); b.group = g0;
  }
  // the shaft that drove it all, hung under the trusses, with its pulleys
  for (let k = 0; k < nb; k++) b.member({ mat: 'iron', kind: 'shaft', layer: 'content', fill: 0.05 }, () => {
    const a = -HL + k * P + (k ? 0 : 0.5), e = -HL + (k + 1) * P - (k < nb - 1 ? 0 : 0.5), z = HD * 0.5, y = H - 0.42;
    rod(b, V(a, y, z), V(e, y, z), 0.045, IRON, 0.045, 7); b.cyl(0.36, 0.36, 0.16, a + 1.1, y, z, RUST, 0, 0, Math.PI / 2, 14); b.cyl(0.24, 0.24, 0.12, a + 2.6, y, z, RUST, 0, 0, Math.PI / 2, 12);
    for (const x of [k ? a + 0.05 : a - 0.38 + T / 2 - 0.05, k < nb - 1 ? e - 0.05 : e + 0.38 - T / 2 + 0.05]) b.box(0.07, 0.5, 0.07, x, H - 0.2, z, IRON);
  });
  b.as(null);
  // what was too heavy to sell: the engine on its bed with the flywheel, the beds of the machines, their bolts
  const ex = mid((dockB + 2) % nb), ez = -HD * 0.42;
  b.as({ mat: 'stone', kind: 'base', anchor: true }); b.box(2.5, 0.75, 1.1, ex, FY + 0.3, ez, tint(CONC, 0.8)); b.collideBox(ex, ez, 1.25, 0.55, 0, b.y - 1, b.y + FY + 0.68); b.floor(ex, ez, 1.25, 0.55, FY + 0.675);
  b.as({ mat: 'iron', kind: 'engine', anchor: true }); b.cyl(0.28, 0.28, 1.0, ex - 0.6, FY + 1.0, ez, RUST, 0, 0, Math.PI / 2, 12); b.box(1.2, 0.16, 0.34, ex + 0.35, FY + 0.76, ez, IRON); rod(b, V(ex - 0.1, FY + 1.0, ez), V(ex + 0.85, FY + 1.05, ez), 0.04, IRON);
  b.member({ mat: 'iron', kind: 'engine', anchor: true }, () => { const R = 1.05, cx = ex + 0.95, cy = FY + 1.1, z = ez + 0.72; for (let k = 0; k < 18; k++) { const a = k / 18 * 6.283; b.box(0.38, 0.1, 0.2, cx + Math.cos(a) * R, cy + Math.sin(a) * R, z, RUST, 0, 0, a + Math.PI / 2, 0.12); } for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; rod(b, V(cx, cy, z), V(cx + Math.cos(a) * R, cy + Math.sin(a) * R, z), 0.04, RUST); } }); b.collideBox(ex + 0.95, ez + 0.72, 1.1, 0.14, 0, b.y - 1, b.y + FY + 2.2);
  for (let k = 0; k < nb; k++) if (k !== dockB && rnd() < 0.8) { const x = mid(k) + (rnd() - 0.5) * 0.8, z = HD * 0.42; b.as({ mat: 'stone', kind: 'base', anchor: true }); b.box(1.5, 0.55, 0.8, x, FY + 0.17, z, tint(CONC, 0.7 + rnd() * 0.25)); b.floor(x, z, 0.75, 0.4, FY + 0.445); b.collideBox(x, z, 0.75, 0.4, 0, b.y - 1, b.y + FY + 0.44); b.as({ mat: 'iron', kind: 'bolt', anchor: true }); for (const [a, c] of [[-0.6, -0.28], [0.6, -0.28], [-0.6, 0.28], [0.6, 0.28]]) b.cyl(0.018, 0.018, 0.2, x + a, FY + 0.52, z + c, RUST, 0, 0, 0, 5); }
  b.as(null);
  // the stack, and the boiler at the foot of it that fed it, out behind; how much of the stack there is, is the world's say
  {
    const side = rnd() < 0.5 ? -1 : 1, x = side * (HL - 2.2), z = -HD - 3.9, full = 13 + rnd() * 4, left = full * (rnd() < 0.35 ? 0.35 + rnd() * 0.3 : 0.8 + rnd() * 0.2), g = lowest(b, x - 1, x + 1, z - 1, z + 1) - 0.3, r = (y) => lerp(0.98, 0.6, y / full), seg = 10, dy = 0.62;
    for (let y = g, k = 0; y < left; y += dy, k++) b.member({ mat: 'brick', kind: 'chimney', anchor: k === 0 }, () => {
      const Q = new Tris(), cap = y > full - 1.4 ? 0.09 : 0, ra = r(y) + cap, rb = r(y + dy) + cap, last = y + dy >= left && left < full * 0.98;
      for (let s = 0; s < seg; s++) for (let c = 0; c < 3; c++) { if (last && Math.sin(s * 0.9 + k) > 0.55 - c * 0.35) continue; const o = c % 2 ? 0.5 : 0, t0 = (s + o) / seg * 6.283, t1 = (s + 1 + o) / seg * 6.283 - 0.014, y0 = y + dy * c / 3, y1 = y + dy * (c + 1) / 3 - 0.012, w = 0.26, pt = (R, t, h) => V(x + Math.cos(t) * R, h, z + Math.sin(t) * R); Q.box8([pt(ra - w, t1, y0), pt(ra, t1, y0), pt(rb - w, t1, y1), pt(rb, t1, y1), pt(ra - w, t0, y0), pt(ra, t0, y0), pt(rb - w, t0, y1), pt(rb, t0, y1)], tint(red, (0.7 + rnd() * 0.4) * (y > full - 2.5 ? 0.6 : 1))); }
      b.raw(Q.geo());
    });
    b.collideCircle(x, z, 1.0, b.y - 2, b.y + left);
    if (left < full * 0.7) rubble(b, 70, (q) => { const a = q() * 6.283, d = 1.1 + q() * q() * 4.2; return [x + Math.cos(a) * d, z + Math.sin(a) * d * 0.7]; }, { mat: 'brick', col: red, s: 0.24 });
    const bx = x - side * 3.4; b.as({ mat: 'brick', kind: 'base', anchor: true }); for (const s of [-1, 1]) b.box(0.5, 0.9, 1.3, bx + s * 1.2, gy(b, bx, z) + 0.2, z, tint(red, 0.8));
    b.as({ mat: 'iron', kind: 'boiler', anchor: true }); const by = gy(b, bx, z) + 1.25; b.cyl(0.72, 0.72, 3.6, bx, by, z, RUST, 0, 0, Math.PI / 2, 16); for (const s of [-1, 0, 1]) b.cyl(0.745, 0.745, 0.08, bx + s * 1.5, by, z, IRON, 0, 0, Math.PI / 2, 16); b.cyl(0.26, 0.26, 0.5, bx + 0.4, by + 0.85, z, RUST, 0, 0, 0, 10); b.as(null);
    b.collideBox(bx, z, 1.8, 0.72, 0, b.y - 2, b.y + by + 0.75);
    b.as({ mat: 'iron', kind: 'pipe', anchor: true }); rod(b, V(bx + side * 1.8, by + 0.2, z), V(x - side * 0.8, by + 0.4, z), 0.2, RUST, 0.2, 8); b.as(null);
  }
  // the dock in front of the big door
  { const x = mid(dockB), g = lowest(b, x - 1.8, x + 1.8, HD + 0.4, HD + 2.2); b.as({ mat: 'stone', kind: 'dock', anchor: true }); b.box(3.6, FY - g + 0.3, 1.9, x, (FY + g - 0.3) / 2, HD + T / 2 + 1.0, tint(CONC, 0.8)); b.as(null); b.floor(x, HD + T / 2 + 0.75, 1.8, 1.25, FY); }
  b.indoor(0, 0, HL - T, HD - T);
  DW.wallColliders(b, [{ f: fF, ops: front }, { f: fB, ops: back }, ...fE.map((f) => ({ f, ops: ends }))], T - 0.08, b.y - 1, b.y + H);
  b.finish();
  // which winter it went: a bay or two of the roof at once, and the wall that bay stood against pushed out to its sills
  const first = Math.floor(rnd() * nb), out = rnd() < 0.5 ? 1 : -1, bx0 = -HL + first * P, two = rnd() < 0.7 ? (first < nb - 1 ? 1 : -1) : 0;
  const roofBay = (k, at) => ({ at, x0: -HL + k * P - 0.3, x1: -HL + (k + 1) * P + 0.3, z0: -HD - 1, z1: HD + 1, y: H - 0.2, rag: 0, only: (m) => m.mat !== 'brick' && m.kind !== 'shaft' });
  { const S = b.S; S.breach = [roofBay(first, 0.3 + rnd() * 0.15), { at: 0.46 + rnd() * 0.1, x0: bx0 - 0.2, x1: bx0 + P + 0.2, z0: out > 0 ? HD - 0.6 : -HD - 0.6, z1: out > 0 ? HD + 0.6 : -HD + 0.6, y: 0.9 + rnd() * 1.6, rag: 0.7 }]; if (two) S.breach.push(roofBay(first + two, 0.5 + rnd() * 0.2)); if (rnd() < 0.5) { const s = rnd() < 0.5 ? -1 : 1; S.breach.push({ at: 0.6 + rnd() * 0.2, x0: s * HL - 0.6, x1: s * HL + 0.6, z0: -HD, z1: HD, y: 2.6 + rnd() * 2.2, rag: 1.0 }); }
    // (the brick of it, spilt down the face it fell from and through the hole)
    const r2 = new Build(game, L.x, L.h, L.z, L.yaw); rubble(r2, 130, (q) => [bx0 + P / 2 + (q() + q() - 1) * P * 0.75, out * (HD + 0.5 + (q() + q() + q() - 1.2) * 1.9)], { mat: 'brick', col: red, s: 0.23 }); r2.finish(); }
  const far = (first + 2 + Math.floor(rnd() * (nb - 2))) % nb;
  const [bx, bz] = b.w(mid(far) + (far === backB ? (far ? -1.8 : 1.8) : 0), -HD + T / 2 + 0.36);
  standAlone(game, bx, bz, L.yaw, 'workbench', { id: L.id + '-a', loot: rnd() < 0.5 ? { kerosene: 1, cordage: 1, gloves: 1 } : { kerosene: 1, matches: 2, tincan: 1 }, label: 'Search the workbench' }, { y: L.h + FY });
  b.interact(mid(far), FY + 0.4, 0.4, 'sleep', { label: 'Sleep under what roof there is', shelter: 1, r: 1.4 });
  L.note = 'A brick works. Nobody shut it so much as stopped coming. The windows went first, then a truss one winter, and the trees have come in to see about the rest.';
}

// ------------------------------------------------------------------ a tobacco barn
export function buildTobaccoBarn(game, L) {
  L.yaw = facingDownhill(L.x, L.z) ?? L.yaw;
  const rnd = seeded(L), b = new Build(game, L.x, L.h, L.z, L.yaw), HW = 3.4, HD = 2.9, H = 5.2, gate = 1.25; if (b.age) b.age.decay = 0.25 + rnd() * 0.4;
  const xs = [-HW, -HW / 3, HW / 3, HW], T = tint(C.hewn, 0.9);
  for (const x of [-HW, 0, HW]) for (const z of [-HD, HD]) stonePier(b, x, z, 0.16, 0.5);
  b.as({ mat: 'hewn', kind: 'sill' }); for (const z of [-HD, HD]) b.box(HW * 2 + 0.2, 0.2, 0.2, 0, 0.25, z, T); for (const x of [-HW, HW]) b.box(0.2, 0.2, HD * 2 - 0.2, x, 0.25, 0, T);
  for (const x of xs) for (const z of [-HD, HD]) { b.as({ mat: 'hewn', kind: 'post' }); b.box(0.18, H - 0.35, 0.18, x, 0.35 + (H - 0.35) / 2, z, T); }
  for (const x of [-HW, HW]) { b.as({ mat: 'hewn', kind: 'post' }); b.box(0.18, H - 0.35, 0.18, x, 0.35 + (H - 0.35) / 2, 0, T); }
  b.as({ mat: 'hewn', kind: 'plate' }); for (const z of [-HD, HD]) b.box(HW * 2 + 0.2, 0.18, 0.18, 0, H + 0.08, z, T); for (const x of [-HW, HW]) b.box(0.18, 0.18, HD * 2, x, H + 0.08, 0, T);
  // the tier poles the sticks were hung from, a man's reach apart up into the roof, and a few sticks nobody took down
  for (const y of [2.6, 3.9, 5.05]) { b.as({ mat: 'hewn', kind: 'beam' }); for (const z of [-HD + 0.14, HD - 0.14]) b.box(HW * 2, 0.12, 0.12, 0, y, z, C.frame); for (const x of [-HW * 0.86, -HW / 3 + 0.16, HW / 3 - 0.16, HW * 0.86]) { b.as({ mat: 'log', kind: 'joist' }); rod(b, V(x, y + 0.12, -HD + 0.05), V(x, y + 0.12, HD - 0.05), 0.065, C.log); }
    for (let k = 0; k < 7; k++) if (rnd() < 0.55) { const z = -HD + 0.5 + k * 0.8, x = rnd() < 0.5 ? -HW * 0.6 : HW * 0.6; b.as({ mat: 'board', kind: 'stick', layer: 'content' }); b.box(1.5, 0.03, 0.03, x, y + 0.2, z, C.board); b.member({ mat: 'paper', kind: 'leaf', layer: 'content' }, () => { for (let j = 0; j < 5; j++) if (rnd() < 0.7) b.geom(new THREE.ConeGeometry(0.11, 0.9, 5), tint([0.42, 0.28, 0.13], 0.7 + rnd() * 0.5), new THREE.Matrix4().makeTranslation(x - 0.5 + j * 0.25, y - 0.24, z), 0.2); }); } }
  // the walls: boards stood on end with a hand's gap every so often, to let the air through the leaf
  b.as({ mat: 'board', kind: 'siding', layer: 'outer', salvage: true });
  const side = (a0, a1, f) => { for (let t = a0, k = 0; t < a1 - 0.1; t += 0.27, k++) if (rnd() > 0.05 && k % 6 !== 5) f(t + 0.13); };
  side(-HW - 0.1, HW + 0.1, (t) => { b.box(0.25, H - 0.05, 0.03, t, H / 2 + 0.17, -HD - 0.11, tint(C.board, 0.7 + rnd() * 0.35)); if (Math.abs(t) > gate) b.box(0.25, H - 0.05, 0.03, t, H / 2 + 0.17, HD + 0.11, tint(C.board, 0.7 + rnd() * 0.35)); else b.box(0.25, H - 3.0, 0.03, t, 3.0 + (H - 2.8) / 2, HD + 0.11, tint(C.board, 0.7 + rnd() * 0.35)); });
  for (const s of [-1, 1]) side(-HD - 0.1, HD + 0.1, (t) => b.box(0.03, H - 0.05, 0.25, s * (HW + 0.11), H / 2 + 0.17, t, tint(C.board, 0.7 + rnd() * 0.35)));
  gableRoof(b, -HW - 0.1, HW + 0.1, 0, HD + 0.1, H + 0.17, 0.8, { roofing: rnd() < 0.7 ? 'tin' : 'shake', ov: 0.35, gov: 0.3 });
  for (const [x, out] of [[-HW, -1], [HW, 1]]) gableBoards(b, x, out, 0, HD + 0.1, H + 0.17, 0.8, { T: 0.2, inner: false });
  b.as(null); b.indoor(0, 0, HW - 0.2, HD - 0.2);
  DW.wallColliders(b, DW.boxWalls(-HW, HW, -HD, HD, { front: [{ c: 0, w: gate * 2, door: true }] }), 0.24, b.y - 1, b.y + H);
  const bench = stash(b, 'workbench', -HW + 1.15, 0.02, -HD + 0.52, 0, { col: C.board });
  b.finish(); game.shelters.push({ x: L.x, z: L.z, r: 2.6, level: 1 });
  b.search(bench, { id: L.id + '-a', loot: rnd() < 0.5 ? { cordage: 2 } : { cordage: 1, cloth: 1 }, label: 'Search the stripping bench' });
  b.interact(1.4, 0.5, -0.8, 'sleep', { label: 'Sleep in the barn', shelter: 1 });
  L.note = 'A tobacco barn, black with old smoke up in the tiers. It still smells sweet when the sun is on the tin.';
}

// ------------------------------------------------------------------ cars on the creek bank
const PAINTS = [[0.3, 0.36, 0.36], [0.42, 0.4, 0.34], [0.36, 0.2, 0.15], [0.24, 0.3, 0.23], [0.46, 0.44, 0.4]];
// a sedan of the late thirties or the forties, or what is left of one: nose along +z, on its wheels at y = 0, put in
// place by `M`. Panels, not a block: you see in through where the glass was
export function hulk(b, M, rnd) {
  const c = PAINTS[Math.floor(rnd() * PAINTS.length)], col = () => { const k = 0.35 + rnd() * 0.5; return RUST.map((v, i) => lerp(c[i], v, k) * (0.85 + rnd() * 0.25)); };
  const bx = (w, h, d, x, y, z, cc, rx = 0, rz = 0) => b.geom(new THREE.BoxGeometry(w, h, d), cc, M.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)).setPosition(x, y, z)), 0.12);
  const m = (k, o = {}) => b.as({ mat: 'iron', kind: k, fill: 0.5, ...o });
  m('body', { anchor: true, fill: 0.2 }); bx(1.36, 0.22, 3.9, 0, 0.42, 0, tint(IRON, 0.9));
  for (const s of [-1, 1]) { m('body'); bx(0.05, 0.62, 2.0, s * 0.76, 0.78, -0.45, col()); bx(0.05, 0.56, 1.3, s * 0.6, 0.76, 1.15, col()); m('fender'); bx(0.36, 0.1, 1.0, s * 0.78, 0.86, 1.3, col(), 0.1); bx(0.34, 0.34, 0.08, s * 0.78, 0.68, 1.82, col()); bx(0.34, 0.1, 0.95, s * 0.8, 0.84, -1.45, col(), -0.12); }
  m('body'); bx(1.5, 0.6, 0.06, 0, 0.8, -1.9, col()); bx(1.46, 0.06, 0.8, 0, 1.12, -1.6, col(), -0.35); bx(1.5, 0.5, 0.06, 0, 0.76, 0.52, col());
  if (rnd() < 0.7) { m('hood'); bx(1.16, 0.05, 1.32, 0, 1.06, 1.14, col(), 0.07 + (rnd() < 0.3 ? -0.5 : 0)); }
  m('grille'); bx(1.1, 0.58, 0.07, 0, 0.74, 1.84, tint(IRON, 1.2)); bx(1.7, 0.12, 0.08, 0, 0.45, 2.02, [0.45, 0.42, 0.38], 0, (rnd() - 0.5) * 0.1);
  m('post'); for (const s of [-1, 1]) { bx(0.06, 0.6, 0.07, s * 0.68, 1.36, 0.42, col(), -0.35); bx(0.06, 0.56, 0.08, s * 0.7, 1.36, -0.4, col()); bx(0.06, 0.56, 0.2, s * 0.66, 1.34, -1.24, col(), 0.35); }
  m('roof'); bx(1.42, 0.06, 1.75, 0, 1.64, -0.42, col()); m('seat', { mat: 'cloth' }); bx(1.2, 0.2, 0.5, 0, 0.68, -0.15, [0.2, 0.16, 0.12]); bx(1.2, 0.5, 0.14, 0, 0.92, -0.45, [0.2, 0.16, 0.12], 0.15);
  for (const s of [-1, 1]) for (const z of [-1.4, 1.3]) if (rnd() < 0.7) { m('wheel'); const w = new THREE.TorusGeometry(0.27, 0.085, 5, 11); b.geom(w, [0.1, 0.095, 0.09], M.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(s * 0.76, 0.34, z)), 0.1); b.geom(new THREE.CylinderGeometry(0.19, 0.19, 0.06, 9), RUST, M.clone().multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * 0.78, 0.34, z)), 0.1); }
  b.as(null);
}
export function buildCarBank(game, L) {
  const K = L.bank, rnd = seeded(L), sd = K.side; let box = null;
  const r = W.rivers.reduce((q, c) => { const d = c.reduce((m, p) => Math.min(m, Math.hypot(p.x - L.x, p.z - L.z)), 1e9); return !q || d < q.d ? { d, c } : q; }, null).c;
  for (let k = 0; k < K.n; k++) {
    // along the bank, bumper to bumper more or less, each nose down it
    const t = (k - (K.n - 1) / 2) * 3.3 + (rnd() - 0.5) * 0.8; let p = null, bd = 1e9;
    r.forEach((q, i) => { const d = Math.abs((q.x - L.x) * K.dx + (q.z - L.z) * K.dz - t) + Math.hypot(q.x - L.x, q.z - L.z) * 0.02; if (i && i < r.length - 1 && d < bd) { bd = d; p = { q, a: r[i - 1], e: r[i + 1] }; } });
    const fl = Math.hypot(p.e.x - p.a.x, p.e.z - p.a.z) || 1, fx = (p.e.x - p.a.x) / fl, fz = (p.e.z - p.a.z) / fl, nx = -fz * sd, nz = fx * sd, d = p.q.w + 1.9 + rnd() * 0.7, x = p.q.x + nx * d + fx * (rnd() - 0.5), z = p.q.z + nz * d + fz * (rnd() - 0.5);
    const yaw = Math.atan2(-nx, -nz) + (rnd() - 0.5) * 0.9, sx = Math.sin(yaw), cz = Math.cos(yaw), hF = groundAt(x + sx * 1.6, z + cz * 1.6), hB = groundAt(x - sx * 1.6, z - cz * 1.6), y = (hF + hB) / 2 - 0.2;
    const b = new Build(game, x, y, z, yaw); b.age = null; b.green = 0.95;
    const over = rnd() < 0.22; // (one on its roof)
    const M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(clamp(Math.atan2(hB - hF, 3.2) + 0.08, 0.05, 0.75), 0, over ? Math.PI + 0.15 : (rnd() - 0.5) * 0.3)); if (over) M.setPosition(0, 1.35, 0);
    hulk(b, M, rnd); b.finish(); b.collideBox(0, 0, 0.8, 1.85, 0, y - 2, y + 1.25);
    if (!box && !over) { box = b; const q = obbFromMatrix(1.5, 0.95, 1.5, new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z).multiply(M).multiply(new THREE.Matrix4().makeTranslation(0, 1.2, 0.1))); b.interact(0, 0.8, 0.4, 'loot', { box: q, id: L.id + '-glove', loot: rnd() < 0.5 ? { matches: 2, cloth: 1 } : { cloth: 1, gloves: 1 }, label: 'Search the glove box', r: 1.9 }); }
  }
  // and cable, to keep them there
  const b = new Build(game, L.x, K.lvl, L.z, Math.atan2(K.dx, K.dz)); b.age = null; b.as({ mat: 'iron', kind: 'cable', anchor: true });
  const X = -sd * (K.w + 3.4), half = K.n * 1.8; for (let t = -half; t < half; t += 1.2) { const e = Math.min(half, t + 1.2); rod(b, V(X, gy(b, X, t) + 0.12, t), V(X, gy(b, X, e) + 0.12, e), 0.025, RUST, 0.025, 4); } b.as(null); b.finish();
  L.note = 'Old cars, nosed down the bank and cabled there to keep the creek off somebody\'s bottom field. It has mostly worked.';
}

// ------------------------------------------------------------------ a root cellar, by a homeplace
// Stone walls and a roof of logs, earth over all of it: it neither froze nor got warm. What was put up is on the shelves.
export function buildRootCellar(game, L, lx, lz, rnd) {
  const c = Math.cos(L.yaw), s = Math.sin(L.yaw), x = L.x + lx * c + lz * s, z = L.z - lx * s + lz * c, HW = 1.05, HD = 1.5, H = 2.05, T = 0.36;
  let lo = 1e9, hi = -1e9; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const g = groundAt(x + i * 2, z + j * 2); lo = Math.min(lo, g); hi = Math.max(hi, g); }
  if (hi - lo > 0.9 || nearestWaterDist(x, z) < 6 || (W.roads || []).some((R) => R.some((p) => Math.hypot(p.x - x, p.z - z) < 6.5))) return false;
  const b = new Build(game, x, hi, z, L.yaw); if (b.age) b.age.decay = Math.min(b.age.decay, 0.3); // (the earth holds its walls up)
  const door = { c: 0, w: 0.9, y0: 0.02, y1: 1.72 }, st = { T, mat: 'stone', col: C.stone[2], ph: 0.42, pw: 0.8 };
  masonry(b, 'x', HD, -HW - 0.4, HW + 0.4, H + 0.55, [door], st); masonry(b, 'x', -HD, -HW, HW, H, [], st); masonry(b, 'z', -HW, -HD + T, HD - T, H, [], st); masonry(b, 'z', HW, -HD + T, HD - T, H, [], st);
  b.as({ mat: 'hewn', kind: 'lintel' }); b.box(1.3, 0.14, T, 0, 1.79, HD, C.hewn);
  b.as({ mat: 'log', kind: 'deck' }); for (let t = -HD + 0.05; t < HD - 0.2; t += 0.24) rod(b, V(-HW - 0.2, H + 0.12, t), V(HW + 0.2, H + 0.12, t), 0.125, C.log);
  const G = [0.26, 0.28, 0.16], g = lowest(b, -3.2, 3.2, -3.4, HD) - 0.3;
  b.member({ mat: 'earth', kind: 'cover' }, () => { const Q = new Tris(), v = corners(-HW - 0.35, HW + 0.35, H + 0.22, H + 0.52, -HD - 0.2, HD - 0.15); Q.box8(v, G); b.raw(Q.geo()); });
  for (const sd of [-1, 1]) b.member({ mat: 'earth', kind: 'bank', anchor: true }, () => { const Q = new Tris(), v = corners(sd > 0 ? HW + 0.2 : -HW - 2.3, sd > 0 ? HW + 2.3 : -HW - 0.2, g, H + 0.5, -HD - 0.3, HD - 0.1); for (const k of sd > 0 ? [6, 7] : [2, 3]) v[k].x = sd * (HW + 0.5); Q.box8(v, tint(G, 0.93)); b.raw(Q.geo()); });
  b.member({ mat: 'earth', kind: 'bank', anchor: true }, () => { const Q = new Tris(), v = corners(-HW - 0.6, HW + 0.6, g, H + 0.5, -HD - 2.2, -HD - 0.18); v[2].z = v[6].z = -HD - 0.5; Q.box8(v, tint(G, 0.9)); b.raw(Q.geo()); });
  const f = wallFrame('x', HD, -HW, HW, 1); hangDoor(b, f, { ...door, door: true }, { open: rnd() < 0.5 }); const shelves = stash(b, 'larder', -HW + T / 2 + 0.3, 0.02, -0.55, Math.PI / 2);
  b.as({ mat: 'glass', kind: 'jar', layer: 'content' }); for (let k = 0; k < 7; k++) if (rnd() < 0.7) b.cyl(0.05, 0.05, 0.16, HW - 0.35, 0.1, -1.0 + k * 0.25, rnd() < 0.5 ? [0.4, 0.3, 0.14] : [0.3, 0.36, 0.3]);
  b.as(null); b.floor(0, 0, HW, HD, 0.02); b.indoor(0, 0, HW - T / 2, HD - T / 2);
  DW.wallColliders(b, DW.boxWalls(-HW, HW, -HD, HD, { front: [{ ...door, door: true }] }), T, b.y - 1, b.y + H + 0.4); for (const sd of [-1, 1]) b.collideBox(sd * (HW + 1), -0.2, 0.9, HD, 0, b.y - 2, b.y + 1.2); b.collideBox(0, -HD - 0.8, HW + 0.5, 0.7, 0, b.y - 2, b.y + 1.4);
  b.finish(); game.shelters.push({ x, z, r: 1.3, level: 2 });
  b.search(shelves, { id: L.id + '-cellar', loot: { canned: 1 + Math.floor(rnd() * 2), ...(rnd() < 0.4 ? { nuts: 2 } : {}) }, label: 'Look along the cellar shelves' });
  return true;
}

// ------------------------------------------------------------------ the cable car's posts and cable (the car: game/cablecar.js)
export function buildCableCar(game, L) {
  const O = L.over, rnd = seeded(L), b = new Build(game, L.x, O.lvl, L.z, Math.atan2(O.dx, O.dz)); b.age = null;
  const ends = [-1, 1].map((s) => { const x = s * ((s > 0 ? O.l : O.r) + 2.4); return { s, x, g: gy(b, x, 0) }; }), yc = Math.max(ends[0].g, ends[1].g, 2.6) + 2.75, half = (ends[1].x - ends[0].x) / 2, mid = (ends[0].x + ends[1].x) / 2, sag = 0.5 + half * 0.016;
  const cable = (x) => yc - sag * (1 - ((x - mid) / half) ** 2), WIRE = [0.24, 0.21, 0.19];
  for (const e of ends) {
    b.as({ mat: 'log', kind: 'post', anchor: true, cond: 0.75 }); for (const z of [-1.15, 1.15]) rod(b, V(e.x, gy(b, e.x, z) - 0.6, z), V(e.x, yc + 0.2, z * 0.12), 0.15, C.log, 0.12, 7); // (two poles leaned together)
    b.as({ mat: 'iron', kind: 'cable', anchor: true }); { const x = e.x + e.s * 6.5; rod(b, V(e.x, yc, 0), V(x, gy(b, x, 0) + 0.1, 0), 0.03, WIRE, 0.03, 4); b.as({ mat: 'stone', kind: 'pier', anchor: true }); b.box(0.9, 0.7, 0.9, x, gy(b, x, 0) + 0.05, 0, C.stone[0]); }
    // the stand you step into it from
    const y = Math.max(e.g + 0.35, yc - 2.75 - 0.05), px = e.x - e.s * 0.1, n = Math.ceil((y - e.g) / 0.26); b.as({ mat: 'hewn', kind: 'post', anchor: true }); for (const dx of [-0.8, 0.8]) for (const z of [-0.75, 0.75]) { const g = gy(b, px + dx, z) - 0.3; b.box(0.14, y - 0.12 - g, 0.14, px + dx, (y - 0.12 + g) / 2, z, C.hewn); }
    b.as({ mat: 'hewn', kind: 'beam' }); for (const z of [-0.75, 0.75]) b.box(1.9, 0.12, 0.14, px, y - 0.1, z, C.hewn); planks(b, 'x', px - 0.95, px + 0.95, 0.85, 0, y, { gone: 0 });
    b.as({ mat: 'board', kind: 'stair', anchor: true }); for (let k = 1; k <= n; k++) { const sx = px + e.s * (0.95 + k * 0.3), sy = y - k * (y - e.g) / n; b.box(0.3, 0.07, 1.1, sx, sy - 0.03, 0, C.board); b.floor(sx, 0, 0.28, 0.55, sy); }
    e.y = y;
  }
  b.as({ mat: 'iron', kind: 'cable', anchor: true }); const N = 24; let cab = null;
  b.member({ mat: 'iron', kind: 'cable' }, () => { for (let k = 0; k < N; k++) { const a = lerp(ends[0].x, ends[1].x, k / N), e = lerp(ends[0].x, ends[1].x, (k + 1) / N); rod(b, V(a, cable(a), 0), V(e, cable(e), 0), 0.03, WIRE, 0.03, 4); rod(b, V(a, cable(a) - 0.85, 0.5), V(e, cable(e) - 0.85, 0.5), 0.014, WIRE, 0.014, 3); } }); cab = b.parts.length - 1; // (the cable it runs on, and the hand line)
  keep(b, mid, 0, half + 7.5, 2.4);
  b.as(null); b.finish();
  L.ride = { S: b.S, cable: cab, x0: ends[0].x + 0.95, x1: ends[1].x - 0.95, at: (x) => ({ p: b.worldPos(x, cable(x), 0) }), yaw: b.yaw, ends: ends.map((e) => ({ y: e.y + b.y, p: b.worldPos(e.x, e.y, 0) })), start: rnd() < 0.5 ? 0 : 1 };
  L.note = 'Two poles, a cable, and a box to sit in. That was the way to the store, the school and the doctor.';
}
