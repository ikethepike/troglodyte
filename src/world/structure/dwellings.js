import * as THREE from 'three';
import { C, wallFrame, logPen, frameWall, windowUnit, doorCasing, hangDoor, gableRoof, gableBoards, shedRoof, stoneChimney, brickFlue, stovepipe, stonePier, stoneUnder, floorFrame, porch, furnish, spans, beam, Tris, corners } from './kit.js';
import { stash, stow, trunkBy, footOf } from './stash.js';

// ------------------------------------------------------------------ houses, built
// Each building here is laid out as its builder would have: a plan (the pens or the frame, the rooms, where
// the door and the windows and the chimney go, what the roof is made of and how steep), then raised member
// by member with the kit. The same plan gives the game what it needs (the walls you bump into, the floor you
// stand on, the room you shelter in, the hearth, the bed, the cupboard), so what is drawn and what is played
// are one building.
//
// Plans are drawn from the hill country's own types: the single-pen log house (one room and a loft, a
// stone chimney at one gable end, a shed porch); the dogtrot (two pens under one roof with the open hall
// between); the I-house (two storeys of frame, one room deep, a chimney at each end, a full porch); the
// company house (a camp's frame house built to one plan, board and batten or clapboard, a brick flue, two
// rooms); the store with its false front; the shacks; and the outbuildings.

const tint = (c, k) => c.map((v) => Math.min(1, v * k));
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
export const PAINT = { white: [0.8, 0.78, 0.72], cream: [0.76, 0.7, 0.56], grey: [0.55, 0.54, 0.5], red: [0.55, 0.23, 0.17], green: [0.36, 0.45, 0.36], ochre: [0.66, 0.53, 0.32], brown: [0.48, 0.36, 0.26], blue: [0.4, 0.48, 0.55] };

// walls of a box (centre lines x0..x1, z0..z1) as frames, with their openings
export function boxWalls(x0, x1, z0, z1, ops) {
  return [
    { k: 'front', f: wallFrame('x', z1, x0, x1, 1), ops: ops.front || [] },
    { k: 'back', f: wallFrame('x', z0, x0, x1, -1), ops: ops.back || [] },
    { k: 'left', f: wallFrame('z', x0, z0, z1, -1), ops: ops.left || [] },
    { k: 'right', f: wallFrame('z', x1, z0, z1, 1), ops: ops.right || [] },
  ];
}
// what you bump into: each wall a box with gaps at its doorways
export function wallColliders(b, walls, T, yLo, yHi) {
  for (const { f, ops } of walls) {
    const doors = ops.filter((o) => o.door || o.gap).map((o) => [o.c - o.w / 2 + 0.06, o.c + o.w / 2 - 0.06]);
    for (const [s0, s1] of spans(f.a0 - T / 2, f.a1 + T / 2, doors)) {
      const m = (s0 + s1) / 2, h = (s1 - s0) / 2;
      if (f.axis === 'x') b.collideBox(m, f.fixed, h, T / 2 + 0.04, 0, yLo, yHi); else b.collideBox(f.fixed, m, T / 2 + 0.04, h, 0, yLo, yHi);
    }
  }
}
function piersRound(b, x0, x1, z0, z1, top) {
  const nx = Math.max(1, Math.round((x1 - x0) / 2.2)), nz = Math.max(1, Math.round((z1 - z0) / 2.2));
  for (let i = 0; i <= nx; i++) for (const z of [z0, z1]) stonePier(b, x0 + (x1 - x0) * i / nx, z, top);
  for (let j = 1; j < nz; j++) for (const x of [x0, x1]) stonePier(b, x, z0 + (z1 - z0) * j / nz, top);
}
// a ceiling of boards on joists at y (underside), inside the walls
export function ceiling(b, x0, x1, z0, z1, y, o = {}) {
  const rnd = b.rnd;
  b.as({ mat: 'board', kind: 'joist' });
  const nj = Math.max(2, Math.round((x1 - x0) / 0.6));
  // (o.hole: { x0, x1, z0, z1 }, a stairwell: the joists over it stop at a header, front and back, the boards at its edges)
  const Q = o.hole;
  for (let i = 0; i <= nj; i++) { const x = x0 + (x1 - x0) * i / nj; for (const [a, e] of Q && x > Q.x0 - 0.04 && x < Q.x1 + 0.04 ? spans(z0, z1, [[Q.z0, Q.z1]]) : [[z0, z1]]) b.box(0.06, 0.15, e - a, x, y + 0.095, (a + e) / 2, C.frame, 0, 0, 0, 0.05); }
  if (Q) { for (const x of [Q.x0 - 0.03, Q.x1 + 0.03]) b.box(0.06, 0.15, z1 - z0, x, y + 0.095, (z0 + z1) / 2, C.frame, 0, 0, 0, 0.05); for (const [z, sd] of [[Q.z0, -1], [Q.z1, 1]]) b.box(Q.x1 - Q.x0, 0.15, 0.06, (Q.x0 + Q.x1) / 2, y + 0.095, z + sd * 0.03, C.frame, 0, 0, 0, 0.05); }
  b.as({ mat: 'board', kind: o.loft ? 'floor' : 'ceiling', layer: 'inner', salvage: true });
  const n = Math.ceil((z1 - z0) / 0.2);
  // (a ceiling's boards are nailed up under the joists; a loft's floor is laid on top of them)
  const by = o.loft ? y + 0.17 + 0.011 : y + 0.011;
  for (let i = 0; i < n; i++) {
    const w = (z1 - z0) / n, z = z0 + (i + 0.5) * w, col = tint(o.col || C.inner, 0.9 + rnd() * 0.15);
    for (const [a, e] of Q && z + w / 2 > Q.z0 + 0.03 && z - w / 2 < Q.z1 - 0.03 ? spans(x0, x1, [[Q.x0, Q.x1]]) : [[x0, x1]]) b.box(e - a, 0.022, w + 0.004, (a + e) / 2, by, z, col, 0, 0, 0, 0.04);
  }
  b.as(null);
}
// a partition across the house at x (or z), with a doorway: studs and boards both sides
export function partition(b, axis, fixed, a0, a1, y0, y1, door) {
  const rnd = b.rnd, f = wallFrame(axis, fixed, a0, a1, 1), ops = [].concat(door || []); // (shut: a hatch in it, not a way through)
  b.as({ mat: 'board', kind: 'stud' });
  for (let t = a0 + 0.3; t < a1 - 0.1; t += 0.6) if (!ops.some((o) => Math.abs(t - o.c) < o.w / 2 + 0.03)) f.boxAt(b, t - 0.025, t + 0.025, y0, y1, -0.05, 0.05, C.frame, 0.04);
  b.as({ mat: 'board', kind: 'sheathing', layer: 'inner', salvage: true });
  for (let y = y0; y < y1 - 0.02; y += 0.2) {
    const yy = Math.min(y1, y + 0.21), cuts = ops.filter((o) => yy > o.y0 && y < o.y1).map((o) => [o.c - o.w / 2, o.c + o.w / 2]);
    for (const [s0, s1] of spans(a0, a1, cuts)) { f.boxAt(b, s0, s1, y, yy, -0.07, -0.05, tint(C.inner, 0.9 + rnd() * 0.15), 0.03); f.boxAt(b, s0, s1, y, yy, 0.05, 0.07, tint(C.inner, 0.9 + rnd() * 0.15), 0.03); }
  }
  b.as(null);
  // (what you bump into: the partition, its doorway open)
  for (const [s0, s1] of spans(a0, a1, ops.filter((o) => !o.shut).map((o) => [o.c - o.w / 2 + 0.05, o.c + o.w / 2 - 0.05]))) { const m = (s0 + s1) / 2, h = (s1 - s0) / 2; if (axis === 'x') b.collideBox(m, fixed, h, 0.1, 0, b.y - 1, b.y + y1 + 0.2); else b.collideBox(fixed, m, 0.1, h, 0, b.y - 1, b.y + y1 + 0.2); }
  return { f, ops };
}

// ---------------------------------------------------------------- the single-pen log house (and the pens of others)
// returns what the game needs: { hearth, rooms:[{x,z,hx,hz}], loot:[x,y,z], sleep:[x,y,z] }
// (a bed as somewhere to lie down: its own box, to look at: game/aim.js)
const bedAt = (x, y, z) => { const p = [x, y + 0.5, z]; p.box = { x, y: y + 0.32, z, hx: 0.52, hy: 0.32, hz: 0.98 }; return p; };
export function logHouse(b, o = {}) {
  const rnd = b.rnd, hewn = o.hewn ?? rnd() < 0.75;
  const HW = o.hw ?? 2.6 + rnd() * 0.5, HD = o.hd ?? 2.3 + rnd() * 0.4, FY = o.fy ?? 0.55, H = o.H ?? 2.3 + rnd() * 0.3;
  const x0 = -HW, x1 = HW, z0 = -HD, z1 = HD, T = hewn ? 0.18 : 0.3;
  const side = o.chimney ?? (rnd() < 0.5 ? -1 : 1); // (which gable end the chimney is on)
  const door = { c: (rnd() - 0.5) * HW * 0.5, w: 1.02, y0: FY, y1: FY + 1.85, door: true };
  const ops = { front: [door], back: [], left: [], right: [] };
  // a window beside the door, maybe one at the back, one in the gable end without the chimney
  const wf = { c: door.c + (door.c < 0 ? 1.4 : -1.4), w: 0.7, y0: FY + 0.85, y1: FY + 1.7 };
  if (Math.abs(wf.c) < HW - 0.6) ops.front.push(wf);
  if (rnd() < 0.6) ops.back.push({ c: (rnd() - 0.5) * HW, w: 0.6, y0: FY + 0.95, y1: FY + 1.65 });
  const endWall = side < 0 ? 'right' : 'left';
  if (rnd() < 0.7) ops[endWall].push({ c: (rnd() - 0.5) * HD * 0.6, w: 0.62, y0: FY + 0.9, y1: FY + 1.65 });
  const fire = { c: 0, w: 1.12, y0: FY - 0.02, y1: FY + 0.95, fire: true };
  if (side) ops[side < 0 ? 'left' : 'right'].push(fire);
  // foundation and floor
  piersRound(b, x0, x1, z0, z1, FY - 0.03 - 0.2);
  floorFrame(b, x0, x1, z0, z1, FY, { cut: null });
  // the pen
  const pen = logPen(b, x0, x1, z0, z1, FY - 0.03, H, { hewn, front: ops.front, back: ops.back, left: ops.left, right: ops.right, logC: o.logC, daubC: o.daubC });
  const walls = boxWalls(x0, x1, z0, z1, ops);
  for (const W of walls) for (const op of W.ops) { if (op.door) { doorCasing(b, W.f, op, T); hangDoor(b, W.f, op, { col: tint(C.sill, 1.1), jambs: true }); } else if (!op.fire) windowUnit(b, W.f, op, T, { trim: null, rows: 2, cols: 2, shutters: rnd() < 0.3 }); }
  // the loft over the back half, a ladder up to it
  const top = pen.top;
  const loft = HD > 2.1; // (a one-man cabin has no room under the rafters for one)
  if (loft) {
  ceiling(b, x0 + T / 2, x1 - T / 2, z0 + T / 2, -0.2, top - 0.36, { loft: true, col: C.floor }); // (its boards under the rafters' feet)
  b.as({ mat: 'board', kind: 'ladder', layer: 'content' });
  const lx = side < 0 ? x1 - 0.7 : x0 + 0.7;
  for (const s of [-0.2, 0.2]) beam(b, new THREE.Vector3(lx + s, FY, 0.4), new THREE.Vector3(lx + s, top - 0.15, -0.15), 0.05, 0.06, C.frame);
  for (let k = 1; k < 7; k++) { const t = k / 7, y = FY + (top - 0.33 - FY) * t, z = 0.4 - 0.55 * t; b.box(0.44, 0.04, 0.04, lx, y, z, C.frame, 0, 0, 0, 0.05); b.floor(lx, z, 0.3, 0.045, y + 0.02); } // (walked up, a rung at a time)
  b.as(null);
  }
  // the roof: ridge along x, gables boarded
  const p = o.pitch ?? 0.7 + rnd() * 0.2, half = HD + T / 2;
  const roofing = o.roofing ?? (rnd() < 0.72 ? 'shake' : 'tin');
  const R = gableRoof(b, x0 - T / 2, x1 + T / 2, 0, half, top, p, { roofing, ov: 0.45, gov: 0.3 });
  for (const [x, out] of [[x0, -1], [x1, 1]]) gableBoards(b, x, out, 0, half, top, p, { T, inner: true });
  // the chimney
  let hearth = null;
  if (side) hearth = stoneChimney(b, side < 0 ? x0 - T / 2 : x1 + T / 2, side, 0, FY, R.yR + 0.75, { fw: 1.0, fh: 0.95 }).hearth;
  // a shed porch across the front, most of them
  if (o.porch ?? rnd() < 0.75) porch(b, x0 - T / 2, x1 + T / 2, z1 + T / 2, 1.9, FY - 0.08, top - 0.05, { roofing });
  // inside
  const inside = { x0: x0 + T / 2, x1: x1 - T / 2, z0: z0 + T / 2, z1: z1 - T / 2 };
  const bedX = side < 0 ? inside.x1 - 0.6 : inside.x0 + 0.6;
  const room = { ...inside, ops }, occ = [...(o.avoid || [])], F = (what, x, y, z, r, oo) => { const q = footOf(what, x, z, r); if (q) occ.push(q); furnish(b, what, x, y, z, r, oo); };
  if (loft) { const lx = side < 0 ? x1 - 0.7 : x0 + 0.7; occ.push({ x0: lx - 0.25, x1: lx + 0.25, z0: -0.2, z1: 0.45 }); }
  F('bed', bedX, FY, inside.z0 + 1.05, 0);
  const tx = side ? -side * 0.4 : 0.5;
  const tr = 0.1 * (rnd() - 0.5); F('table', tx, FY, -0.1, tr);
  F('chair', tx - 0.5, FY, 0.45, Math.PI + (rnd() - 0.5) * 0.4, { over: (o.decay || 0) > 0.6 && rnd() < 0.5 });
  F('bench', tx + 0.1, FY, -0.75, 0);
  if (side) F('rocker', side * (HW - 1.4), FY, 1.0, side * 0.8 + Math.PI);
  F('pegs', inside.x0 + 1.4 * (side < 0 ? 0 : 1) + (side < 0 ? 0.9 : 1.2), FY, inside.z1 - 0.018, Math.PI); // (the peg rail nailed to the wall)
  // what is worth searching: the press for the victuals, by the hearth if there is a wall for it; the trunk at the foot of the bed
  const wants = rnd() < 0.6; let safe = null, trunk = null;
  if (o.pot) safe = stash(b, 'pot', hearth.x - side * 0.62, FY + 0.03, 0.2, 0.4, { solid: false }); // (it will all burn, but the iron on the hearth)
  else {
    safe = stow(b, room, occ, FY, [['cupboard'], ['cupboard', { w: 0.72, d: 0.38 }], ['cupboard', { w: 0.6, d: 0.34, h: 1.5 }], ['chest'], ['crate']], (x, z, k) => (k === 'back' ? 1 : 0) + x * side * 0.2 - Math.abs(z) * 0.05, { x: tx, z: -0.1, rot: tr });
    if (wants) trunk = trunkBy(b, room, occ, FY, { x: bedX, z: inside.z0 + 1.05 });
  }
  if (rnd() < 0.5) furnish(b, 'rug', tx, FY, 0.9, 0.1);
  if ((o.decay || 0) > 0.45) furnish(b, 'leaves', 0, FY, 0.8, 0, { w: HW * 1.6, d: HD * 1.4 });
  // gameplay
  b.floor(0, 0, HW, HD, FY);
  // (and the loft it goes up to: as far back as you can still crawl under the rafters)
  const zl = -(half - Math.max(0.3, 0.95 / p)); if (loft && zl < -0.6) { b.floor(0, (zl - 0.2) / 2, HW - T / 2, (-0.2 - zl) / 2, top - 0.168); b.collideBox(0, (z0 + zl) / 2, HW, (zl - z0) / 2, 0, b.y + top - 0.1, b.y + top + 0.5); }
  b.indoor(0, 0, HW - T / 2 - 0.05, HD - T / 2 - 0.05);
  wallColliders(b, walls, T, b.y - 1, b.y + top + 0.5);
  if (side) b.collideBox(side < 0 ? x0 - T / 2 - 0.5 : x1 + T / 2 + 0.5, 0, 0.5, 0.86);
  b.collideBox(tx, -0.1, 0.65, 0.4, 0, b.y, b.y + FY + 0.75);
  b.collideBox(bedX, inside.z0 + 1.05, 0.5, 0.95, 0, b.y, b.y + FY + 0.5);
  return { hearth, top, R, FY, rooms: [{ x: 0, z: 0, hx: HW, hz: HD }], safe, trunk, sleep: bedAt(bedX, FY, inside.z0 + 1.05), walls, HW, HD, T };
}

// ---------------------------------------------------------------- the dogtrot
export function dogtrotHouse(b, o = {}) {
  const rnd = b.rnd, pw = 2.1 + rnd() * 0.3, HD = 2.3 + rnd() * 0.3, gap = 1.4 + rnd() * 0.3, FY = 0.6, H = 2.35;
  const hewn = true, T = 0.18, cx = pw + gap; // pens' centres at ±cx, each pw half wide
  // the floor through the whole, pens and hall
  piersRound(b, -cx - pw, cx + pw, -HD, HD, FY - 0.23);
  floorFrame(b, -cx - pw, cx + pw, -HD, HD, FY);
  let top = 0;
  const out = { rooms: [], walls: [] }, pens = [];
  for (const sd of [-1, 1]) {
    const x0 = sd * cx - pw, x1 = sd * cx + pw;
    // the doors open on the hall; a window front and back; the chimney at the outer end
    const door = { c: 0, w: 1.0, y0: FY, y1: FY + 1.85, door: true };
    const ops = { front: [{ c: sd * cx, w: 0.7, y0: FY + 0.85, y1: FY + 1.7 }], back: [{ c: sd * cx, w: 0.6, y0: FY + 0.95, y1: FY + 1.65 }], left: [], right: [] };
    ops[sd < 0 ? 'right' : 'left'].push(door);
    ops[sd < 0 ? 'left' : 'right'].push({ c: 0, w: 1.12, y0: FY - 0.02, y1: FY + 0.95, fire: true });
    pens.push({ x0: x0 + T / 2, x1: x1 - T / 2, z0: -HD + T / 2, z1: HD - T / 2, ops });
    const pen = logPen(b, x0, x1, -HD, HD, FY - 0.03, H, { hewn, ...ops });
    top = pen.top;
    const walls = boxWalls(x0, x1, -HD, HD, ops); out.walls.push(...walls);
    for (const W of walls) for (const op of W.ops) { if (op.door) { doorCasing(b, W.f, op, T); hangDoor(b, W.f, op, { jambs: true }); } else if (!op.fire) windowUnit(b, W.f, op, T, { rows: 2, cols: 2 }); }
    ceiling(b, x0 + T / 2, x1 - T / 2, -HD + T / 2, HD - T / 2, top - 0.17, { col: C.floor });
    wallColliders(b, walls, T, b.y - 1, b.y + top + 0.5);
    b.indoor(sd * cx, 0, pw - T / 2 - 0.05, HD - T / 2 - 0.05);
    out.rooms.push({ x: sd * cx, z: 0, hx: pw, hz: HD });
    b.collideBox(sd * (cx + pw + T / 2 + 0.5), 0, 0.5, 0.86);
  }
  const p = 0.72, half = HD + T / 2, R = gableRoof(b, -cx - pw - T / 2, cx + pw + T / 2, 0, half, top, p, { roofing: o.roofing ?? (rnd() < 0.6 ? 'shake' : 'tin'), ov: 0.5 });
  for (const sd of [-1, 1]) gableBoards(b, sd * (cx + pw), sd, 0, half, top, p, { T });
  // over the hall: a beam front and back from pen to pen, the loft floor across them; under it open front to back
  b.as({ mat: 'hewn', kind: 'beam' });
  for (const sd of [-1, 1]) b.box(2 * (cx - pw) + 0.3, 0.2, 0.2, 0, top - 0.17 - 0.1, sd * (HD + T / 2 - 0.1), C.hewn, 0, 0, 0, 0.06);
  b.as(null);
  ceiling(b, -cx + pw + T / 2, cx - pw - T / 2, -HD - T / 2 + 0.05, HD + T / 2 - 0.05, top - 0.17, { col: C.floor });
  for (const sd of [-1, 1]) stoneChimney(b, sd * (cx + pw + T / 2), sd, 0, FY, R.yR + 0.7, { fw: 1.0 });
  porch(b, -cx - pw - T / 2, cx + pw + T / 2, HD + T / 2, 2.0, FY - 0.08, top - 0.05, {});
  // inside: the kitchen pen (stove pipe into the chimney's room), the other a bedroom; a bench in the hall
  const L = -cx, Rr = cx;
  furnish(b, 'table', L + 0.3, FY, 0, 0); furnish(b, 'chair', L + 0.3, FY, 0.6, Math.PI); furnish(b, 'chair', L - 0.4, FY, -0.1, Math.PI / 2);
  furnish(b, 'bed', Rr + 0.6, FY, -HD + 1.2, 0); furnish(b, 'washstand', Rr - 0.6, FY, -HD + 0.45, 0);
  furnish(b, 'bench', 0, FY, -HD + 0.5, 0);
  const safe = stow(b, pens[0], [footOf('table', L + 0.3, 0, 0), footOf('chair', L + 0.3, 0.6, Math.PI), footOf('chair', L - 0.4, -0.1, Math.PI / 2)], FY, [['cupboard'], ['cupboard', { w: 0.72, d: 0.38 }], ['chest']], (x, z, k) => (k === 'back' ? 1 : 0) - (x - L) * 0.2, { x: L + 0.3, z: 0, rot: 0 });
  const trunk = trunkBy(b, pens[1], [footOf('bed', Rr + 0.6, -HD + 1.2, 0), footOf('washstand', Rr - 0.6, -HD + 0.45, 0)], FY, { x: Rr + 0.6, z: -HD + 1.2 });
  b.floor(0, 0, cx + pw, HD, FY);
  b.collideBox(L + 0.3, 0, 0.65, 0.4, 0, b.y, b.y + FY + 0.75);
  b.collideBox(Rr + 0.6, -HD + 1.2, 0.5, 0.95, 0, b.y, b.y + FY + 0.5);
  return { ...out, top, R, FY, hearth: new THREE.Vector3(-(cx + pw + T / 2) + 0.45, FY + 0.02, 0), safe, trunk, sleep: bedAt(Rr + 0.6, FY, -HD + 1.2) };
}

// ---------------------------------------------------------------- frame houses
// opt: { hw, hd, H (wall height; > 4: two storeys), siding: 'clap'|'batten'|'tar', paint, roofing, chimney:
// 'ends'|'flue'|'pipe', porch, facade, school, rooms: 'one'|'two'|'hall', small }
export function frameHouse(b, o = {}) {
  const rnd = b.rnd, HW = o.hw, HD = o.hd, H = o.H, FY = o.fy ?? 0.5, T = 0.1, two = H > 4;
  const x0 = -HW, x1 = HW, z0 = -HD, z1 = HD, yW0 = FY - 0.03, yW1 = FY + H;
  const paint = o.siding === 'tar' ? null : o.paint ?? null, trim = o.trim ?? (paint ? tint(paint, 1.08) : null);
  // openings
  const door = { c: o.doorC ?? (o.rooms === 'hall' || o.store || o.school ? 0 : (rnd() < 0.5 ? -1 : 1) * HW * 0.35), w: o.store || o.school ? 1.3 : 1.0, y0: FY, y1: FY + 2.0, door: true };
  const ops = { front: [door], back: [], left: [], right: [] };
  const wy0 = FY + 0.8, wy1 = FY + 2.05, ww = o.store ? 1.5 : 0.8;
  if (o.school) { for (const s of ['left', 'right']) for (const c of [-HD * 0.55, 0, HD * 0.55]) ops[s].push({ c, w: 0.85, y0: FY + 1.0, y1: FY + 3.0 }); }
  else if (o.rooms === 'hall') { for (const c of [-HW * 0.62, HW * 0.62]) ops.front.push({ c, w: 0.85, y0: wy0, y1: wy1 }); ops.back.push({ c: 0.44, w: 0.9, y0: FY, y1: FY + 2.0, door: true }); } // (the back door beside the stair, not under it)
  else {
    const n = Math.max(1, Math.round(HW * 2 / 3.2));
    for (let i = 0; i < n; i++) { const c = -HW + (i + 0.5) * HW * 2 / n; if (Math.abs(c - door.c) > ww / 2 + door.w / 2 + 0.35) ops.front.push({ c, w: ww, y0: o.store ? FY + 0.55 : wy0, y1: wy1 }); }
    if (!o.small || rnd() < 0.5) ops.back.push({ c: (rnd() - 0.5) * HW, w: 0.75, y0: wy0, y1: wy1 });
    for (const s of ['left', 'right']) if (rnd() < (o.small ? 0.4 : 0.75)) ops[s].push({ c: (rnd() - 0.5) * HD * 0.8, w: 0.75, y0: wy0, y1: wy1 });
  }
  if (two) { // the upper storey's windows over the lower ones
    for (const s of ['front', 'back']) for (const op of [...ops[s]]) if (!op.door || s === 'front') ops[s].push({ c: op.c, w: 0.8, y0: FY + H / 2 + 0.75, y1: FY + H / 2 + 1.95 });
  }
  const endChim = o.chimney === 'ends';
  if (endChim) for (const s of ['left', 'right']) ops[s].push({ c: 0, w: 1.12, y0: FY - 0.02, y1: FY + 0.95, fire: true });
  // foundation, floor, walls
  if (o.stoneFound) stoneUnder(b, x0, x1, z0, z1, FY - 0.03 - 0.15); else piersRound(b, x0, x1, z0, z1, FY - 0.03 - 0.15);
  floorFrame(b, x0, x1, z0, z1, FY, { sill: 0.15 });
  const walls = boxWalls(x0, x1, z0, z1, ops);
  const inner = o.paper ? C.paper : o.inner || C.inner;
  for (const W of walls) frameWall(b, W.f, yW0, yW1, W.ops, { siding: o.siding === 'tar' ? 'batten' : o.siding, paint: o.siding === 'tar' ? C.tar : paint, inner, paper: o.paper });
  if (o.siding === 'tar') { // lath strips over the paper
    b.as({ mat: 'board', kind: 'lath', layer: 'outer' });
    for (const W of walls) for (let t = W.f.a0; t <= W.f.a1; t += 0.9) if (!W.ops.some((op) => Math.abs(t - op.c) < op.w / 2 + 0.1)) W.f.boxAt(b, t - 0.03, t + 0.03, yW0, yW1, T / 2 + 0.045, T / 2 + 0.06, [0.42, 0.36, 0.28], 0.08);
    b.as(null);
  }
  for (const W of walls) for (const op of W.ops) { if (op.door) { doorCasing(b, W.f, op, T, { trim }); hangDoor(b, W.f, op, { col: o.doorC2 || (paint ? tint(paint, 0.8) : C.sill) }); } else if (!op.fire) windowUnit(b, W.f, op, T, { trim, rows: o.school ? 4 : 2, cols: o.store ? 4 : 2, shutters: !o.store && !o.school && rnd() < 0.35, shutterC: paint ? tint(PAINT.green, 0.9) : null }); }
  // inside: rooms and the floor above
  const ins = { x0: x0 + T / 2 + 0.02, x1: x1 - T / 2 - 0.02, z0: z0 + T / 2 + 0.02, z1: z1 - T / 2 - 0.02 };
  const rooms = [], pt = []; // (pt: the partitions' doorways)
  if (o.rooms === 'hall') {
    // a centre hall, a room each side; the stair up in the hall
    for (const sd of [-1, 1]) pt.push(partition(b, 'z', sd * 1.0, ins.z0, ins.z1, FY, two ? FY + H / 2 - 0.2 : yW1 - 0.1, { c: sd < 0 && two ? HD - 0.58 : 0.6, w: 0.9, y0: FY, y1: FY + 2.0, door: true }).ops); // (the stair goes up along the left one: its door is in front of the stair's foot)
    rooms.push({ x: -(HW + 1) / 2, z: 0, hx: (HW - 1) / 2, hz: HD }, { x: (HW + 1) / 2, z: 0, hx: (HW - 1) / 2, hz: HD }, { x: 0, z: 0, hx: 1, hz: HD });
  } else if (o.rooms === 'two' && HD > 2.2) {
    pt.push(partition(b, 'x', 0, ins.x0, ins.x1, FY, yW1 - 0.1, { c: (rnd() - 0.5) * HW, w: 0.9, y0: FY, y1: FY + 2.0, door: true }).ops);
    rooms.push({ x: 0, z: HD / 2, hx: HW, hz: HD / 2 }, { x: 0, z: -HD / 2, hx: HW, hz: HD / 2 });
  } else rooms.push({ x: 0, z: 0, hx: HW, hz: HD });
  if (two) {
    const yU = FY + H / 2;
    // The stair: up along the left side of the hall, its foot a step in from the front door, through a well in the floor
    // over it onto the landing at the back; the way to the back door goes by beside it.
    const yF2 = yU - 0.008, n = Math.round((yF2 - FY) / 0.205), rise = (yF2 - FY) / n, run = 0.26, zf = HD - 1.1, zt = zf - (n - 1) * run, sx0 = -0.93, sx1 = -0.03, cx = (sx0 + sx1) / 2, sw = sx1 - sx0;
    const well = { x0: sx0 - 0.02, x1: sx1 + 0.02, z0: zt, z1: zf - run * Math.max(1, Math.floor((yU - 0.2 - FY - 1.95) / rise)) };
    ceiling(b, ins.x0, ins.x1, ins.z0, ins.z1, yU - 0.2, { col: C.floor, loft: true, hole: well });
    const slab = (a, e, c, d) => b.floor((a + e) / 2, (c + d) / 2, (e - a) / 2, (d - c) / 2, yF2), X = HW - 0.15, Z = HD - 0.15;
    slab(-X, well.x0, -Z, Z); slab(well.x1, X, -Z, Z); slab(well.x0, well.x1, -Z, well.z0); slab(well.x0, well.x1, well.z1, Z);
    b.as({ mat: 'board', kind: 'stair', layer: 'content' });
    for (let k = 1; k < n; k++) {
      const z = zf - (k - 0.5) * run, y = FY + k * rise;
      b.box(sw, 0.035, run + 0.03, cx, y - 0.0175, z + 0.015, tint(C.floor, 0.95 + rnd() * 0.1), 0, 0, 0, 0.05); // the tread, its nose over the riser under it
      b.box(sw - 0.06, rise - 0.03, 0.02, cx, y - rise / 2 - 0.02, z + run / 2 - 0.01, tint(C.inner, 0.95), 0, 0, 0, 0.04);
      b.floor(cx, z, sw / 2, run / 2 + 0.01, y);
      if (k > 2) { b.box(0.025, y - FY - 0.04, run, sx1 - 0.015, FY + (y - 0.04 - FY) / 2, z, tint(C.inner, 0.88 + rnd() * 0.1), 0, 0, 0, 0.04); b.collideBox(cx, z, sw / 2, run / 2, 0, b.y - 1, b.y + y - 0.05); } // boarded in underneath
    }
    for (const x of [sx0 + 0.02, sx1 + 0.005]) beam(b, new THREE.Vector3(x, FY + rise * 0.4, zf + 0.02), new THREE.Vector3(x, yF2 - rise * 0.6, zt + 0.02), 0.035, 0.24, C.frame); // the strings
    b.box(sw - 0.06, rise - 0.03, 0.02, cx, yF2 - rise / 2 - 0.02, zt + 0.01, C.inner, 0, 0, 0, 0.04);
    // a newel at the foot and a handrail up the open side; over it a rail round the well, open at the head of the stair
    const hx = sx1 + 0.02, rail = (a, e) => beam(b, a, e, 0.05, 0.06, C.sill), V = (x, y, z) => new THREE.Vector3(x, y, z), ze = zt + 0.32, zr = well.z1 + 0.05;
    b.box(0.09, 1.05, 0.09, hx, FY + 0.525, zf + 0.06, C.sill); rail(V(hx, FY + 0.98, zf + 0.06), V(hx, yF2 - 0.25, zf + 0.06 - (yF2 - FY - 1.23) / rise * run));
    for (const [x, z] of [[hx + 0.03, ze], [hx + 0.03, (ze + zr) / 2], [hx + 0.03, zr], [well.x0 + 0.05, zr]]) b.box(0.07, 0.95, 0.07, x, yF2 + 0.475, z, C.sill);
    for (const h of [0.5, 0.92]) { rail(V(hx + 0.03, yF2 + h, ze), V(hx + 0.03, yF2 + h, zr)); rail(V(well.x0 + 0.03, yF2 + h, zr), V(hx + 0.03, yF2 + h, zr)); }
    b.collideBox(hx + 0.04, (ze + zr) / 2, 0.03, (zr - ze) / 2, 0, b.y + yF2, b.y + yF2 + 0.95); b.collideBox(cx, zr + 0.02, sw / 2 + 0.05, 0.03, 0, b.y + yF2, b.y + yF2 + 0.95);
    b.as(null);
    // what is up there: a bed under the window, a stand by it, a chair (and a trunk at its foot: below, with the rest)
    furnish(b, 'bed', ins.x1 - 0.9, yF2, ins.z0 + 1.05, 0); furnish(b, 'stand', ins.x1 - 0.19, yF2, ins.z0 + 0.22, 0); furnish(b, 'chair', -HW * 0.55, yF2, 0.5, Math.PI + 0.6);
    b.collideBox(ins.x1 - 0.9, ins.z0 + 1.05, 0.5, 0.95, 0, b.y + yF2, b.y + yF2 + 0.5);
    ceiling(b, ins.x0, ins.x1, ins.z0, ins.z1, yW1 - 0.17);
  } else ceiling(b, ins.x0, ins.x1, ins.z0, ins.z1, yW1 - 0.17);
  // roof
  const p = o.pitch ?? (o.school ? 1.0 : 0.62 + rnd() * 0.25), half = HD + T / 2;
  const roofing = o.roofing ?? (rnd() < 0.55 ? 'tin' : 'shake');
  if (o.shed) {
    // a shed roof falling to the back
    const yF = yW1 + 0.5;
    shedRoof(b, x0 - T / 2 - 0.25, x1 + T / 2 + 0.25, z1 + T / 2 + 0.3, yF + 0.2, z0 - T / 2 - 0.45, yW1 - 0.05, { roofing });
    // the front wall carried up to the roof, the ends cut to it
    for (const W of walls) if (W.k === 'front') frameWall(b, W.f, yW1, yF, [], { siding: o.siding === 'tar' ? 'batten' : o.siding, paint: o.siding === 'tar' ? C.tar : paint, inner });
    b.as({ mat: 'board', kind: 'gable', layer: 'outer' });
    for (const sd of [-1, 1]) { const g = new THREE.BufferGeometry(), T2 = new Tris(), xx = sd * (HW + T / 2 + 0.02), a = new THREE.Vector3(xx, yW1 - 0.02, z0 - T / 2), e = new THREE.Vector3(xx, yW1 - 0.02, z1 + T / 2), f = new THREE.Vector3(xx, yF + 0.05, z1 + T / 2); if (sd > 0) T2.tri(a, f, e, paint || C.board); else T2.tri(a, e, f, paint || C.board); b.raw(T2.geo()); }
    b.as(null);
  } else {
    const R = gableRoof(b, x0 - T / 2, x1 + T / 2, 0, half, yW1, p, { roofing, ov: 0.35, gov: 0.25, trimC: trim });
    for (const [x, out] of [[x0, -1], [x1, 1]]) gableBoards(b, x, out, 0, half, yW1, p, { T, paint: o.siding === 'tar' ? C.tar : paint, inner: false });
    o._R = R;
  }
  const yR = o._R ? o._R.yR : yW1 + 1;
  // chimneys
  let hearth = null; const flueX = HW * (o.rooms === 'hall' ? 0.55 : 0.2); // (not in the hall)
  if (endChim) { for (const sd of [-1, 1]) { const h = stoneChimney(b, sd * (HW + T / 2), sd, 0, FY, yR + 0.7, { w: 1.6, d: 0.9 }).hearth; if (sd < 0) hearth = h; } }
  else if (o.chimney === 'flue') brickFlue(b, flueX, -0.2, yW1 - 0.1, yR + 0.6);
  else if (o.chimney === 'pipe') stovepipe(b, HW - 0.6, -HD * 0.3, yW1 - 0.2, yW1 + (o.shed ? 1.6 : 1.9));
  // the porch
  if (o.porch) porch(b, x0 - T / 2, x1 + T / 2, z1 + T / 2, o.porchD || 1.8, FY - 0.08, yW1 - (two ? H / 2 + 0.05 : 0.08), { roofing: o.porchRoof || roofing });
  // a false front: the store's face, higher than its roof, with a cornice
  if (o.facade) {
    const fy1 = yR + 0.6;
    b.as({ mat: paint ? 'paint' : 'board', kind: 'facade', layer: 'outer', salvage: true });
    for (let y = yW1 - 0.05; y < fy1; y += 0.16) b.box(HW * 2 + 0.3, 0.2, 0.02, 0, y + 0.1, z1 + T / 2 + 0.04, tint(paint || C.board, 0.9 + rnd() * 0.15), -0.08, 0, 0, 0.04);
    b.as({ mat: 'board', kind: 'stud' });
    for (let x = -HW; x <= HW + 0.01; x += 0.8) b.box(0.05, fy1 - yW1 + 0.1, 0.1, x, (yW1 + fy1) / 2, z1 + T / 2 - 0.04, C.frame, 0, 0, 0, 0.04);
    b.as({ mat: 'paint', kind: 'trim', layer: 'outer' });
    b.box(HW * 2 + 0.6, 0.16, 0.3, 0, fy1 + 0.08, z1 + T / 2 + 0.1, tint(trim || C.trim, 0.95), 0, 0, 0, 0.03);
    b.box(HW * 2 + 0.4, 0.1, 0.18, 0, fy1 - 0.08, z1 + T / 2 + 0.07, tint(trim || C.trim, 0.85), 0, 0, 0, 0.03);
    b.box(HW * 1.4, 0.5, 0.03, 0, yW1 + 0.55, z1 + T / 2 + 0.07, [0.72, 0.7, 0.62], 0, 0, 0, 0.03); // (the sign board, its letters long gone)
    b.as(null);
  }
  // furniture by what the house was
  const occ = [], F = (w, x, z, r, oo) => { const q = footOf(w, x, z, r); if (q) occ.push(q); furnish(b, w, x, FY, z, r, oo); };
  let safe = null, trunk = null, sleep = [0, FY + 0.5, 0];
  const inRoom = (k) => rooms.length === 3 ? (k ? { x0: 1.09, x1: ins.x1, z0: ins.z0, z1: ins.z1, ops: { ...ops, left: pt[1] } } : { x0: ins.x0, x1: -1.09, z0: ins.z0, z1: ins.z1, ops: { ...ops, right: pt[0] } })
    : rooms.length === 2 ? (k ? { ...ins, z1: -0.09, ops: { ...ops, front: pt[0] } } : { ...ins, z0: 0.09, ops: { ...ops, back: pt[0] } }) : { ...ins, ops };
  if (o.store) { safe = stash(b, 'counter', 0, FY, -HD + 1.4, Math.PI); occ.push(footOf('counter', 0, -HD + 1.4, 0)); F('shelf', -HW * 0.5, -HD + 0.2, 0); F('shelf', HW * 0.5, -HD + 0.2, 0); for (let k = 0; k < 3; k++) F('barrel', -HW + 0.6 + k * 0.6, HD - 0.6, 0); trunk = stow(b, inRoom(0), occ, FY, [['crate', { w: 0.8, h: 0.5, d: 0.52 }], ['crate']], (x, z, k) => (k === 'right' ? 1 : 0) + z * 0.05); }
  else if (o.school) { for (let k = 0; k < 5; k++) for (const sd of [-1, 1]) F('pew', sd * HW * 0.48, HD - 1.6 - k * 1.05, 0); b.as({ mat: 'board', kind: 'pulpit', layer: 'content' }); b.box(2.6, 0.2, 1.75, 0, FY + 0.1, -HD + 0.95, C.floor); b.as(null); b.floor(0, -HD + 0.95, 1.3, 0.875, FY + 0.2); safe = stash(b, 'desk', 0, FY + 0.2, -HD + 1.4, Math.PI); }
  else {
    const R0 = rooms[0], bedR = rooms[rooms.length > 2 ? 1 : rooms.length - 1];
    const back = Math.min(ins.z0 + 1.05, bedR.z + bedR.hz - 1.0);
    const bx = bedR.x + (bedR.hx - 0.75) * (door.c > 0 ? -1 : 1);
    const bedX = Math.max(ins.x0 + 0.55, Math.min(ins.x1 - 0.55, bx)); F('bed', bedX, back, 0); sleep = bedAt(bedX, FY, back);
    if (o.chimney === 'pipe' || o.chimney === 'flue') F('stove', o.chimney === 'flue' ? flueX + 0.25 : HW - 0.35, o.chimney === 'flue' ? -0.2 + 0.15 : -HD * 0.3 + 0.15, Math.PI, { pipeTo: o.chimney === 'pipe' ? yW1 - 0.2 : yW1 - 0.1 });
    const tX = o.rooms === 'hall' ? R0.x : R0.x * 0.3 + (rnd() - 0.5) * 0.6; // (in its room: the I-house's hall is the stair's)
    const tr = rnd() * 0.3; F('table', tX, R0.z + 0.3, tr);
    F('chair', tX + 0.4, R0.z + 0.95, Math.PI + (rnd() - 0.5) * 0.6, { over: (o.decay || 0) > 0.6 && rnd() < 0.5 });
    // the pie safe in the kitchen (the room with the table); the trunk at the foot of the bed, the one upstairs if there is an upstairs
    safe = stow(b, inRoom(0), occ, FY, [['cupboard'], ['cupboard', { w: 0.72, d: 0.38 }], ['cupboard', { w: 0.6, d: 0.34, h: 1.5 }], ['chest'], ['crate']], (x, z, k) => (k === 'front' ? 0 : 1) - Math.hypot(x - tX, z - R0.z) * 0.1, { x: tX, z: R0.z + 0.3, rot: tr });
    if (o.trunk !== false) {
      if (two) { const yU = FY + H / 2 - 0.008; trunk = trunkBy(b, { x0: 0.25, x1: ins.x1, z0: ins.z0, z1: ins.z1, ops }, [footOf('bed', ins.x1 - 0.9, ins.z0 + 1.05, 0)], yU, { x: ins.x1 - 0.9, z: ins.z0 + 1.05 }); }
      else trunk = trunkBy(b, inRoom(rooms.length > 1 ? 1 : 0), occ, FY, { x: bedX, z: back });
    }
    if (rnd() < 0.6 && !occ.some((q) => q.x1 > ins.x1 - 0.72 && q.z0 < ins.z0 + 0.52)) F('washstand', ins.x1 - 0.4, ins.z0 + 0.3, 0);
    if (o.paper || rnd() < 0.35) furnish(b, 'papers', 0, FY, ins.z0 + 0.012, 0);
    if ((o.decay || 0) > 0.45) F('leaves', 0, 0.5, 0, { w: HW * 1.4, d: HD * 1.4 });
  }
  // gameplay
  b.floor(0, 0, HW, HD, FY);
  for (const r of rooms) b.indoor(r.x, r.z, Math.max(0.3, r.hx - T / 2 - 0.05), Math.max(0.3, r.hz - T / 2 - 0.05));
  wallColliders(b, walls, T, b.y - 1, b.y + yW1 + 0.3);
  if (endChim) for (const sd of [-1, 1]) b.collideBox(sd * (HW + T / 2 + 0.45), 0, 0.45, 0.8);
  return { rooms, walls, FY, top: yW1, hearth, HW, HD, T, safe, trunk, sleep };
}

// ---------------------------------------------------------------- outbuildings
export function logCrib(b, o = {}) {
  // a smokehouse, a crib of a barn: a small log pen, a door, no window, a gable roof
  const rnd = b.rnd, HW = o.hw ?? 1.3, HD = o.hd ?? 1.2, FY = o.fy ?? 0.2, H = o.H ?? 2.0, T = 0.24, hewn = o.hewn ?? false;
  const door = { c: 0, w: 0.9, y0: FY, y1: FY + 1.7, door: true }, ops = { front: o.noDoor ? [] : [door], back: [], left: [], right: [] };
  if (!o.onGround) piersRound(b, -HW, HW, -HD, HD, FY - 0.23);
  if (o.floor !== false) { floorFrame(b, -HW, HW, -HD, HD, FY); b.floor(0, 0, HW, HD, FY); }
  const pen = logPen(b, -HW, HW, -HD, HD, FY - 0.03, H, { hewn, ...ops, logC: o.logC });
  const walls = boxWalls(-HW, HW, -HD, HD, ops);
  for (const W of walls) for (const op of W.ops) if (op.door) { doorCasing(b, W.f, op, T); hangDoor(b, W.f, op, { jambs: true }); }
  if (o.roof !== false) {
    const p = o.pitch ?? 0.75, R = gableRoof(b, -HW - T / 2, HW + T / 2, 0, HD + T / 2, pen.top, p, { roofing: o.roofing ?? 'shake', ov: 0.4, gov: 0.25 });
    for (const [x, out] of [[-HW, -1], [HW, 1]]) gableBoards(b, x, out, 0, HD + T / 2, pen.top, p, { T, inner: false });
    pen.R = R;
  }
  wallColliders(b, walls, T, b.y - 1, b.y + pen.top + 0.5);
  return pen;
}
export function boardShed(b, o = {}) {
  // an outhouse, a coop, a shed: board and batten on a light frame, a shed roof
  const rnd = b.rnd, HW = o.hw ?? 0.65, HD = o.hd ?? 0.65, FY = o.fy ?? 0.1, H = o.H ?? 2.0, T = 0.08;
  const door = { c: 0, w: 0.8, y0: FY, y1: FY + 1.8, door: true }, ops = { front: [door], back: [], left: [], right: [] };
  for (const [x, z] of [[-HW, -HD], [HW, -HD], [-HW, HD], [HW, HD]]) stonePier(b, x, z, FY - 0.05, 0.3);
  floorFrame(b, -HW, HW, -HD, HD, FY, { sill: 0.1 }); b.floor(0, 0, HW, HD, FY);
  const walls = boxWalls(-HW, HW, -HD, HD, ops);
  for (const W of walls) frameWall(b, W.f, FY - 0.02, FY + H, W.ops, { siding: 'batten', inner: C.board });
  for (const W of walls) for (const op of W.ops) if (op.door) { doorCasing(b, W.f, op, T); const D = hangDoor(b, W.f, op); }
  if (o.moon) { b.as({ mat: 'dark', kind: 'moon', layer: 'outer' }); b.box(0.12, 0.12, 0.03, 0.05, FY + 1.55, HD + T / 2 + 0.05, C.dark, 0, 0, 0, 0); b.as(null); }
  shedRoof(b, -HW - 0.2, HW + 0.2, HD + T / 2 + 0.2, FY + H + 0.25, -HD - T / 2 - 0.3, FY + H - 0.15, { roofing: o.roofing ?? 'shake' });
  b.as({ mat: 'board', kind: 'gable', layer: 'outer' });
  for (const sd of [-1, 1]) { const T2 = new Tris(), xx = sd * (HW + T / 2 + 0.02), a = new THREE.Vector3(xx, FY + H - 0.02, -HD - T / 2), e = new THREE.Vector3(xx, FY + H - 0.02, HD + T / 2), f = new THREE.Vector3(xx, FY + H + 0.25, HD + T / 2); if (sd > 0) T2.tri(a, f, e, C.board); else T2.tri(a, e, f, C.board); b.raw(T2.geo()); }
  b.as(null);
  wallColliders(b, walls, T, b.y - 1, b.y + FY + H + 0.3);
}
export function cornCrib(b) {
  const rnd = b.rnd, HW = 1.5, HD = 0.85, FY = 0.65, H = 2.0;
  for (const [x, z] of [[-HW, -HD], [HW, -HD], [-HW, HD], [HW, HD], [0, -HD], [0, HD]]) stonePier(b, x, z, FY - 0.2, 0.32);
  floorFrame(b, -HW, HW, -HD, HD, FY, { bw: 0.12 }); b.floor(0, 0, HW, HD, FY);
  b.as({ mat: 'board', kind: 'post' });
  for (const [x, z] of [[-HW, -HD], [HW, -HD], [-HW, HD], [HW, HD]]) b.box(0.1, H, 0.1, x, FY + H / 2, z, C.frame, 0, 0, 0, 0.05);
  // the slats: air between them, on purpose
  b.as({ mat: 'board', kind: 'slat', layer: 'outer', salvage: true });
  for (let y = FY + 0.05; y < FY + H - 0.05; y += 0.13) {
    b.box(HW * 2 + 0.1, 0.07, 0.025, 0, y, HD + 0.06, tint(C.board, 0.85 + rnd() * 0.25), 0, 0, 0, 0.05).box(HW * 2 + 0.1, 0.07, 0.025, 0, y, -HD - 0.06, tint(C.board, 0.85 + rnd() * 0.25), 0, 0, 0, 0.05);
    b.box(0.025, 0.07, HD * 2 + 0.1, -HW - 0.06, y, 0, tint(C.board, 0.85 + rnd() * 0.25), 0, 0, 0, 0.05).box(0.025, 0.07, HD * 2 + 0.1, HW + 0.06, y, 0, tint(C.board, 0.85 + rnd() * 0.25), 0, 0, 0, 0.05);
  }
  b.as({ mat: 'cloth', kind: 'corn', layer: 'content' });
  b.box(HW * 2 - 0.2, 0.55, HD * 2 - 0.2, 0, FY + 0.3, 0, [0.6, 0.47, 0.25], 0, 0, 0, 0.15);
  b.as(null);
  const R = gableRoof(b, -HW - 0.05, HW + 0.05, 0, HD + 0.08, FY + H, 0.8, { roofing: 'shake', ov: 0.35, gov: 0.25 });
  for (const [x, out] of [[-HW, -1], [HW, 1]]) gableBoards(b, x + out * 0.03, out, 0, HD + 0.08, FY + H, 0.8, { T: 0.08, inner: false });
  b.collideBox(0, 0, HW + 0.1, HD + 0.1);
}
export function springhouse(b) {
  const rnd = b.rnd, HW = 1.35, HD = 1.35, H1 = 1.2, H = 2.3, T = 0.34;
  const door = { c: 0, w: 0.85, y0: 0.05, y1: 1.85, door: true };
  // the stone walls below, laid up dry round the spring run
  b.as(null);
  const lowG = (ax, fixed, a0, a1) => { let g = 0; for (let t = a0; t <= a1 + 0.01; t += (a1 - a0) / 4) { const [wx, wz] = ax === 'x' ? b.w(t, fixed) : b.w(fixed, t); g = Math.min(g, b.groundY(wx, wz) - b.y); } return g; };
  const stoneWall = (ax, fixed, a0, a1, out, cut) => {
    const g0 = lowG(ax, fixed, a0, a1) - 0.25;
    for (let y = g0; y < H1; ) {
      const h = 0.18 + rnd() * 0.12, yy = Math.min(H1, y + h);
      b.member({ mat: 'stone', kind: 'wall', anchor: y < g0 + 0.3 }, () => {
        const T2 = new Tris();
        for (const [s0, s1] of spans(a0 - T / 2, a1 + T / 2, cut && yy > cut.y0 ? [[cut.c - cut.w / 2, cut.c + cut.w / 2]] : [])) {
          let s = s0; while (s < s1 - 0.02) { const w = Math.min(s1 - s, 0.22 + rnd() * 0.35), col = tint(C.stone[Math.floor(rnd() * 5)], 0.85 + rnd() * 0.25), o2 = (rnd() - 0.5) * 0.03; T2.box8(ax === 'x' ? corners(s, s + w - 0.01, y, yy - 0.01, fixed - T / 2 + o2, fixed + T / 2 + o2) : corners(fixed - T / 2 + o2, fixed + T / 2 + o2, y, yy - 0.01, s, s + w - 0.01), col); s += w; }
          T2.box8(ax === 'x' ? corners(s0 + 0.03, s1 - 0.03, y, yy, fixed - T / 2 + 0.05, fixed + T / 2 - 0.05) : corners(fixed - T / 2 + 0.05, fixed + T / 2 - 0.05, y, yy, s0 + 0.03, s1 - 0.03), C.mortar);
        }
        b.raw(T2.geo());
      });
      y = yy;
    }
  };
  stoneWall('x', HD, -HW, HW, 1, door); stoneWall('x', -HD, -HW, HW, -1, null); stoneWall('z', -HW, -HD, HD, -1, null); stoneWall('z', HW, -HD, HD, 1, null);
  // board walls above
  const ops = { front: [door], back: [], left: [], right: [] }, walls = boxWalls(-HW, HW, -HD, HD, ops);
  for (const W of walls) frameWall(b, W.f, H1, H, W.ops.map((op) => ({ ...op, y0: H1 - 0.1 })), { siding: 'batten', inner: C.board });
  for (const W of walls) for (const op of W.ops) if (op.door) { doorCasing(b, W.f, op, T); hangDoor(b, W.f, op); }
  const R = gableRoof(b, -HW - T / 2, HW + T / 2, 0, HD + T / 2, H, 0.75, { roofing: 'shake', ov: 0.35, gov: 0.25 });
  for (const [x, out] of [[-HW, -1], [HW, 1]]) gableBoards(b, x, out, 0, HD + T / 2, H, 0.75, { T: 0.1, inner: false });
  // the spring's trough
  b.as({ mat: 'stone', kind: 'trough', anchor: true }); b.box(1.9, 0.2, 0.7, 0, 0.0, -0.3, C.stone[2], 0, 0, 0, 0.05); b.as({ mat: 'glass', kind: 'water' }); b.box(1.7, 0.02, 0.5, 0, 0.1, -0.3, [0.14, 0.2, 0.23], 0, 0, 0, 0.02);
  b.as(null);
  wallColliders(b, walls, T, b.y - 1, b.y + H + 0.3);
}
export function logBarn(b, o = {}) {
  // two log cribs, a drive between, a frame loft over all, the roof out over the drive and the sides
  const rnd = b.rnd, cw = 1.9, cd = 2.1, gap = 3.2, H = 2.2, T = 0.26;
  for (const sd of [-1, 1]) {
    const cx = sd * (gap / 2 + cw);
    const pen = logPen(b, cx - cw, cx + cw, -cd, cd, 0.15, H, { hewn: false, front: [{ c: cx, w: 1.0, y0: 0.2, y1: 1.9, door: true }] });
    for (const W of boxWalls(cx - cw, cx + cw, -cd, cd, { front: [{ c: cx, w: 1.0, y0: 0.2, y1: 1.9, door: true }] })) { for (const op of W.ops) { doorCasing(b, W.f, op, T); hangDoor(b, W.f, op, { jambs: true }); } wallColliders(b, [W], T, b.y - 1, b.y + H + 0.5); }
    for (const [x, z] of [[cx - cw, -cd], [cx + cw, -cd], [cx - cw, cd], [cx + cw, cd]]) stonePier(b, x, z, 0.12, 0.4);
  }
  const top = 0.15 + Math.round(H / 0.28) * 0.28, X = gap / 2 + cw * 2 + T / 2;
  // (beams across the drive from crib to crib, front and back, for the loft over it to rest on)
  b.as({ mat: 'hewn', kind: 'beam' });
  for (const sd of [-1, 1]) b.box(gap + 0.6, 0.22, 0.22, 0, top - 0.19 - 0.11, sd * (cd - 0.05), C.hewn, 0, 0, 0, 0.06);
  b.as(null);
  ceiling(b, -X, X, -cd - T / 2, cd + T / 2, top - 0.19, { col: C.floor, loft: true });
  // the loft walls: board and batten on a frame, red for some
  const paint = o.paint ?? (rnd() < 0.4 ? PAINT.red : null), y1 = top + 1.3;
  for (const W of boxWalls(-X, X, -cd, cd, {})) frameWall(b, W.f, top, y1, [], { siding: 'batten', paint, inner: C.board });
  const R = gableRoof(b, -X - 0.05, X + 0.05, 0, cd + 0.05, y1, 0.85, { roofing: o.roofing ?? (rnd() < 0.5 ? 'tin' : 'shake'), ov: 0.8, gov: 0.4 });
  for (const [x, out] of [[-X, -1], [X, 1]]) gableBoards(b, x, out, 0, cd + 0.05, y1, 0.85, { T: 0.1, paint, inner: false });
  b.floor(0, 0, X, cd, top + 0.03);
}

// a powder house at a quarry: dry-laid stone walls, a lintel stone over the door, a tin roof (sparks off it)
export function powderHouse(b) {
  const rnd = b.rnd, HW = 1.3, HD = 1.3, H = 2.2, T = 0.4;
  const door = { c: 0, w: 1.0, y0: 0.02, y1: 1.85, door: true };
  const wall = (ax, fixed, a0, a1, cut) => {
    let g0 = 0; for (let t = a0; t <= a1 + 0.01; t += (a1 - a0) / 4) { const [wx, wz] = ax === 'x' ? b.w(t, fixed) : b.w(fixed, t); g0 = Math.min(g0, b.groundY(wx, wz) - b.y); }
    g0 -= 0.25;
    for (let y = g0; y < H; ) {
      const h = 0.2 + rnd() * 0.12, yy = Math.min(H, y + h);
      b.member({ mat: 'stone', kind: 'wall', anchor: y < g0 + 0.3 }, () => {
        const T2 = new Tris();
        const cuts = cut && yy > cut.y0 && y < cut.y1 ? [[cut.c - cut.w / 2, cut.c + cut.w / 2]] : [];
        for (const [s0, s1] of spans(a0 - T / 2, a1 + T / 2, cuts)) {
          let u = s0; while (u < s1 - 0.02) { const w = Math.min(s1 - u, 0.22 + rnd() * 0.35), col = tint(C.stone[Math.floor(rnd() * 5)], 0.85 + rnd() * 0.25), o2 = (rnd() - 0.5) * 0.03; T2.box8(ax === 'x' ? corners(u, u + w - 0.01, y, yy - 0.01, fixed - T / 2 + o2, fixed + T / 2 + o2) : corners(fixed - T / 2 + o2, fixed + T / 2 + o2, y, yy - 0.01, u, u + w - 0.01), col); u += w; }
          T2.box8(ax === 'x' ? corners(s0 + 0.03, s1 - 0.03, y, yy, fixed - T / 2 + 0.05, fixed + T / 2 - 0.05) : corners(fixed - T / 2 + 0.05, fixed + T / 2 - 0.05, y, yy, s0 + 0.03, s1 - 0.03), C.mortar);
        }
        b.raw(T2.geo());
      });
      y = yy;
    }
  };
  wall('x', HD, -HW, HW, door); wall('x', -HD, -HW, HW, null); wall('z', -HW, -HD, HD, null); wall('z', HW, -HD, HD, null);
  b.as({ mat: 'stone', kind: 'lintel' }); b.box(door.w + 0.5, 0.3, T + 0.04, 0, door.y1 + 0.15, HD, C.stone[2], 0, 0, 0, 0.05); b.as(null);
  const ops = { front: [door] }, walls = boxWalls(-HW, HW, -HD, HD, ops);
  for (const W of walls) for (const op of W.ops) hangDoor(b, W.f, op, { col: [0.3, 0.16, 0.1] });
  gableRoof(b, -HW - T / 2, HW + T / 2, 0, HD + T / 2, H, 0.45, { roofing: 'tin', ov: 0.3, gov: 0.2 });
  for (const [x, out] of [[-HW, -1], [HW, 1]]) gableBoards(b, x, out, 0, HD + T / 2, H, 0.45, { T, inner: false });
  b.indoor(0, 0, HW - T / 2 - 0.05, HD - T / 2 - 0.05);
  wallColliders(b, walls, T, b.y - 1, b.y + H + 0.3);
}
// the still's shed: a shed roof on posts over the furnace, boarded at the back and the uphill end (the
// smoke and the steam go out the open sides)
export function stillShed(b) {
  const rnd = b.rnd, HW = 2.5, z0 = -2.6, z1 = 1.5;
  for (const [x, z, h] of [[-HW, z0, 2.8], [HW, z0, 2.8], [-HW, z1, 1.6], [HW, z1, 1.6]]) { b.as({ mat: 'log', kind: 'post' }); b.cyl(0.08, 0.1, h + 0.3, x, (h - 0.3) / 2, z, C.log, (rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.04, 7); b.as(null); }
  b.as({ mat: 'board', kind: 'beam' }); b.box(HW * 2 + 0.3, 0.14, 0.12, 0, 2.7, z0, C.frame).box(HW * 2 + 0.3, 0.14, 0.12, 0, 1.5, z1, C.frame); b.as(null);
  shedRoof(b, -HW - 0.2, HW + 0.2, z0 - 0.05, 2.85, z1 + 0.35, 1.55, { roofing: 'shake' });
  // the back: boards nailed up between the posts
  b.as({ mat: 'board', kind: 'siding', layer: 'outer', salvage: true });
  for (let x = -HW; x < HW - 0.01; x += 0.27) b.box(0.26, 2.7, 0.025, x + 0.135, 1.35, z0 - 0.07, tint(C.board, 0.8 + rnd() * 0.25), 0, 0, (rnd() - 0.5) * 0.02, 0.05);
  b.as(null);
}
