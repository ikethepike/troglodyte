import * as THREE from 'three';
import { mulberry32, smoothstep } from '../../util/noise.js';
import { STANDING, FALLEN, GONE, MATS } from './structure.js';
import { obbAabb, obbContainsXZ } from './obb.js';
import { seatStashes } from './stash.js';

// ------------------------------------------------------------------ the years since anyone kept it up
// A building's age is not painted on: its years are lived through, member by member, by the same rules the
// game plays out in a gale or a flood. Every year the weather works on what it reaches: the shakes and the
// tin first (they are what keep the rest dry); where the roof is open the rain gets to the deck, the rafters,
// the loft boards and the floor under them, and those rot many times faster; the sills and the bottom logs
// rot from the damp of the ground, the daub falls out of the chinks, the paint goes and then the boards
// under it, the glass breaks. Whatever has rotted through gives way, and whatever it held comes down after
// it (Structure.settle): a roof that has lost its rafters lies in the room, a porch whose posts have gone
// lies on its face, a chimney stands when the house it warmed has gone. Then the colours of all of it, as
// the years have left them.
//   A: { decay 0..1, seed, burned, collapsed }
const GREY = [0.48, 0.47, 0.44], BARE = [0.46, 0.4, 0.33], RUST = [0.46, 0.26, 0.15], DAMP = [0.72, 0.78, 0.62], MOSS = [0.27, 0.33, 0.15], CHAR = [0.07, 0.065, 0.06];
// how fast each thing rots (a year, out in the weather) and how much its being dry spares it
const RATE = {
  roofing: { shake: 0.0165, tin: 0.009, paper: 0.05 }, ridgecap: { shake: 0.022, tin: 0.012 },
  deck: 0.006, rafter: 0.004, ridge: 0.004, blocking: 0.006, fascia: 0.02, gable: 0.009, siding: 0.01, batten: 0.014, trim: 0.012, casing: 0.012,
  sheathing: 0.003, ceiling: 0.004, joist: 0.006, floor: 0.008, sill: 0.012, stud: 0.004, plate: 0.004, log: 0.004, daub: 0.02,
  post: 0.01, beam: 0.006, truss: 0.0024, ledger: 0.006, sash: 0.012, shutter: 0.02, slat: 0.012, lath: 0.03, facade: 0.012, tower: 0.004, louver: 0.02, spire: 0.02,
  chimney: 0.0015, pier: 0.0004, foundation: 0.0004, hearth: 0, lintel: 0.0008, stair: 0.006, ladder: 0.01,
};
const WETX = 4; // (what the rain gets to, rots this many times faster)

export function ageStructure(game, S, A) {
  if (!A || A.decay <= 0.02 && !A.burned) return;
  S.prepare();
  const rnd = mulberry32((A.seed ?? 1) >>> 0), d = A.decay, ms = S.members;
  const years = Math.round(4 + d * 58) + (A.more || 0);
  S.quiet = true; S.quietFell = []; S.ageRnd = rnd;
  // the roof over the plan, on a half-metre grid: the lowest underside of standing roofing or deck over each
  // cell (rebuilt every few years as it goes); a member is dry if there is roof over its middle
  const roofs = ms.filter((m) => m.kind === 'roofing' || m.kind === 'ridgecap' || m.kind === 'deck' || m.kind === 'spire');
  let grid = new Map();
  const cellK = (x, z) => Math.floor(x / 0.5) * 4099 + Math.floor(z / 0.5);
  // (the cells each piece of roof lies over: worked out the once)
  const over = roofs.map((r) => {
    const A = obbAabb(r.obb), L = [];
    for (let i = Math.floor(A.x0 / 0.5); i <= Math.floor(A.x1 / 0.5); i++) for (let j = Math.floor(A.z0 / 0.5); j <= Math.floor(A.z1 / 0.5); j++) {
      if (!obbContainsXZ(r.obb, (i + 0.5) * 0.5, (j + 0.5) * 0.5, 0.1)) continue;
      L.push(i * 4099 + j);
    }
    return { r, y: A.y0, L };
  });
  const rebuild = () => {
    grid = new Map();
    for (const { r, y, L } of over) if (r.state === STANDING) for (const k of L) { const v = grid.get(k); if (v === undefined || y < v) grid.set(k, y); }
  };
  const tops = ms.map((m) => obbAabb(m.obb).y1);
  const cover = (m) => { const v = grid.get(cellK(m.obb.c.x, m.obb.c.z)); return v !== undefined && v > tops[m.i] - 0.05; };
  // where the ground is close: the damp
  const low = ms.map((m) => obbAabb(m.obb).y0 < (S.groundLocal ?? 0) + 0.9);
  // a better-built house lasts: tin was put on the better ones, paint on the better still
  const shake = ms.map(() => 0.45 + rnd() * 1.1); // (each its own luck: some boards are heart, some sap)
  let dry = ms.map(() => true), fell = 0;
  const base = ms.map((m) => { let r = RATE[m.kind]; if (r && typeof r === 'object') r = r[m.mat] ?? 0.02; if (r === undefined) r = m.mat === 'stone' || m.mat === 'brick' || m.mat === 'iron' ? 0.001 : m.mat === 'glass' ? 0 : m.mat === 'cloth' || m.mat === 'paper' ? 0.03 : 0.006; return r * shake[m.i]; });
  if (A.burned) burn(S, rnd);
  // Brick: nothing much happens to it while there is a roof over it and more brick on top. With the roof off, the rain gets
  // down into the head of the wall and freezes there, and it goes a course at a time from the top, quickest where a
  // creeper has a root in; so a wall is taken down from its broken places outward
  const beds = ms.filter((m) => m.bed && !m.anchor), ups = new Map(beds.map((m) => [m, m.links.filter((j) => ms[j].bed && ms[j].obb.c.y > m.obb.c.y + 0.2)])), luck = new Map(beds.map((m) => [m, 0.35 + 1.3 * (0.5 + 0.5 * Math.sin(m.obb.c.x * 0.7 + (A.seed % 97)) * Math.sin(m.obb.c.z * 0.9 + (A.seed % 53)))]));
  const tY = performance.now();
  for (let y = 0; y < years && !A.burned; y++) {
    // what gave way all at once, some winter (S.breach, from its builder: a truss under the snow, and the wall it thrust out)
    for (const B of S.breach || []) if (y === Math.min(years - 1, Math.round(B.at * years))) { for (const m of ms) { const c = m.obb.c; if (m.state === STANDING && !m.anchor && m.layer !== 'content' && c.x > B.x0 && c.x < B.x1 && c.z > B.z0 && c.z < B.z1 && c.y > B.y + Math.sin(c.x * 2.3 + c.z * 1.7) * (B.rag ?? 0.5) && (!B.only || B.only(m))) { S.fall(m, 'rot'); fell++; } } S.settle('rot'); }
    for (const m of beds) if (m.state === STANDING) { const open = !ups.get(m).some((j) => ms[j].state === STANDING); if (open) m.cond -= (dry[m.i] ? 0.003 : 0.028) * luck.get(m) * (0.5 + rnd()); }
    if (y % 3 === 0) { rebuild(); dry = ms.map((m) => m.layer === 'outer' || m.kind === 'roofing' ? false : cover(m)); }
    for (const m of ms) {
      if (m.state !== STANDING) continue;
      if (m.stash) { m.wx = Math.min(0.8, m.wx + (dry[m.i] ? 0.006 : 0.02)); continue; } // (good joinery, and kept: what is in it outlasts the house)
      let k = base[m.i];
      if (!dry[m.i] && m.layer !== 'outer' && m.kind !== 'roofing') k *= WETX;
      if (low[m.i] && (m.mat === 'board' || m.mat === 'hewn' || m.mat === 'log' || m.mat === 'paint')) k *= 2.2;
      if (m.mat === 'paint' && m.wx < 0.5) k *= 0.6; // (paint keeps the board under it, while it lasts)
      m.cond -= k * (0.6 + rnd() * 0.8);
      m.wx = Math.min(1, m.wx + (m.layer === 'outer' || !dry[m.i] ? 0.03 : 0.008) * (0.6 + rnd() * 0.8));
      if (m.mat === 'glass' && rnd() < 0.025 + d * 0.02) { m.cond = 0; m.broken = true; }
      if (m.kind === 'roofing' && m.mat === 'tin' && m.cond < 0.65 && rnd() < 0.012) m.cond = 0; // (a sheet off in a gale)
      // rotted through, or too weak for what it carries
      if (m.cond < 0.08) { m.cond = 0; S.fall(m, 'rot'); fell++; }
    }
    if (fell && (y % 3 === 2 || y === years - 1)) { S.settle('rot'); fell = 0; }
  }
  const AT = (game.ageT2 ||= { years: 0, tail: 0 }); AT.years += performance.now() - tY; const tT = performance.now();
  if (A.collapsed) { for (const m of ms) if (m.kind === 'rafter' || m.kind === 'post' || (m.kind === 'stud' && rnd() < 0.5)) { m.cond = 0; S.fall(m, 'rot'); } }
  S.settle('rot');
  // the sag of a ridge whose rafters have gone soft, the rack of a house whose sills have
  deform(S, rnd, d);
  S.quiet = false;
  // what came down over the years lies where it fell (glass is shards: gone)
  // (what rotted where it lay is mostly gone into the leaf mould: most of the shakes and the deck, half the boards)
  const goneP = (m) => m.mat === 'glass' || m.mat === 'daub' ? 1 : m.kind === 'roofing' || m.kind === 'ridgecap' ? 0.85 : m.kind === 'deck' || m.kind === 'sheathing' || m.kind === 'ceiling' || m.kind === 'gable' ? 0.6 : m.mat === 'paper' || m.mat === 'cloth' ? 0.8 : m.layer === 'outer' ? 0.5 : 0.25;
  for (const m of S.quietFell) if (rnd() < goneP(m)) m.state = GONE;
  // the colours of what is left of it
  for (const m of ms) if (m.state !== GONE) colour(m, S, rnd, d);
  for (const m of S.quietFell) if (m.state !== GONE) { m.state = FALLEN; game.debris?.lay(S, m, rnd); }
  S.quietFell = null;
  S.derive(); seatStashes(S); S.repack(); S.remesh(); S.ageRnd = null; S.gen = Uint8Array.from(ms, (m) => m.state); S.genChar = Float32Array.from(ms, (m) => m.char); AT.tail += performance.now() - tT;
  // the doors: off their hinges, some; the rest grey
  for (const D of game.doors || []) if (D.S === S) {
    const c = D.mesh.geometry.attributes.color; if (c) { for (let k = 0; k < c.count; k++) c.setXYZ(k, c.getX(k) + (GREY[0] - c.getX(k)) * d * 0.6, c.getY(k) + (GREY[1] - c.getY(k)) * d * 0.6, c.getZ(k) + (GREY[2] - c.getZ(k)) * d * 0.6); c.needsUpdate = true; }
    if (d > 0.55 && rnd() < (d - 0.55) * 1.3) game.debris?.dropDoor(D, rnd);
  }
}

// burned out: everything that burns has, years ago; what doesn't stands or lies in the cellar hole
function burn(S, rnd) {
  for (const m of S.members) {
    if (m.state !== STANDING) continue;
    const f = MATS[m.mat]?.fuel ?? 0;
    if (f > 0.2) { if ((m.kind === 'sill' || m.kind === 'log' && m.obb.c.y < 0.9) && rnd() < 0.5) { m.char = 1; m.cond = 0.3; S.fall(m, 'fire'); } else m.state = GONE; }
    else m.char = Math.max(m.char, 0.6);
  }
  S.settle('fire');
}

function deform(S, rnd, d) {
  const ms = S.members, raf = ms.filter((m) => m.kind === 'rafter');
  if (!raf.length) return;
  const standing = raf.filter((m) => m.state === STANDING), weak = standing.length ? 1 - standing.reduce((a, m) => a + m.cond, 0) / standing.length : 0;
  let x0 = 1e9, x1 = -1e9, yP = 1e9, yT = -1e9;
  for (const m of raf) { const A = obbAabb(m.obb); x0 = Math.min(x0, A.x0); x1 = Math.max(x1, A.x1); yP = Math.min(yP, A.y0); yT = Math.max(yT, A.y1); }
  const sag = Math.max(0, weak - 0.15) * 0.55 * (x1 - x0) / 7;
  // rack: the sills on one side rotted lower than the other
  const sills = ms.filter((m) => m.kind === 'sill' || m.kind === 'pier');
  let lean = 0; if (sills.length) { const sideCond = (s) => { const q = sills.filter((m) => Math.sign(m.obb.c.z) === s); return q.length ? q.reduce((a, m) => a + (m.state === STANDING ? m.cond : 0), 0) / q.length : 1; }; lean = (sideCond(1) - sideCond(-1)) * 0.06 * d; }
  const leanX = (rnd() - 0.5) * 0.03 * Math.max(0, d - 0.4);
  if (sag < 0.01 && Math.abs(lean) < 0.004 && Math.abs(leanX) < 0.004) return;
  for (const m of ms) {
    if (m.state !== STANDING || m.anchor || m.mat === 'stone' || m.mat === 'brick') continue;
    const P = m.view.attributes.position;
    for (let k = 0; k < P.count; k++) {
      const x = P.getX(k), y = P.getY(k), h = Math.max(0, y - 0.3);
      let dy = 0;
      if (y > yP - 0.1) { const t = (x - x0) / (x1 - x0 || 1); dy = -sag * Math.max(0, 1 - (2 * t - 1) ** 2) * Math.min(1, (y - yP + 0.1) / ((yT - yP) * 0.6 || 1)); }
      P.setXYZ(k, x + leanX * h, y + dy, P.getZ(k) - lean * h);
    }
    P.needsUpdate = true;
  }
}

function colour(m, S, rnd, d) {
  const c = m.view.attributes.color; if (!c) return;
  const P = m.view.attributes.position, mat = m.mat, wx = m.wx, rot = 1 - Math.max(0, m.cond);
  const wood = mat === 'board' || mat === 'hewn' || mat === 'log' || mat === 'shake', paint = mat === 'paint', metal = mat === 'tin' || mat === 'iron';
  const peel = paint && rnd() < wx * 0.9, mossy = (wood || mat === 'stone' || mat === 'brick' || mat === 'tin') && m.layer !== 'content';
  const dark = 1 - rot * (wood || paint ? 0.35 : 0.1);
  const o = rnd() * 100, gl = S.groundLocal ?? 0;
  const N = new THREE.Vector3();
  for (let i = 0; i < c.count; i += 3) {
    // the face's slope (for the moss on what faces up)
    const ax = P.getX(i), ay = P.getY(i), az = P.getZ(i);
    const ux = P.getX(i + 1) - ax, uy = P.getY(i + 1) - ay, uz = P.getZ(i + 1) - az, vx = P.getX(i + 2) - ax, vy = P.getY(i + 2) - ay, vz = P.getZ(i + 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, up = ny / (Math.hypot(nx, ny, nz) || 1);
    const patch = 0.5 + 0.5 * Math.sin(ax * 1.7 + o) * Math.sin(az * 1.3 + o * 0.7);
    for (let j = 0; j < 3; j++) {
      const k = i + j; let r = c.getX(k), g = c.getY(k), b = c.getZ(k);
      if (paint) { const t = peel ? BARE : GREY, f = peel ? 0.35 + wx * 0.5 : wx * 0.35; r += (t[0] - r) * f; g += (t[1] - g) * f; b += (t[2] - b) * f; }
      else if (wood) { const f = wx * (0.45 + 0.25 * (m.layer === 'outer' ? 1 : 0.3)); r += (GREY[0] - r) * f; g += (GREY[1] - g) * f; b += (GREY[2] - b) * f; }
      else if (metal) { const f = Math.min(0.85, wx * (0.5 + 0.5 * patch)); r += (RUST[0] - r) * f; g += (RUST[1] - g) * f; b += (RUST[2] - b) * f; }
      r *= dark; g *= dark; b *= dark;
      // damp at the foot
      const dmp = d * Math.max(0, 1 - (P.getY(k) - gl) / 0.9) * 0.4;
      if (dmp > 0) { r *= 1 - (1 - DAMP[0]) * dmp; g *= 1 - (1 - DAMP[1]) * dmp; b *= 1 - (1 - DAMP[2]) * dmp; }
      // moss on what faces up
      const mf = mossy ? Math.max(0, (up - 0.35) / 0.5) * Math.max(0, patch - 0.35) * 1.3 * Math.max(0, d - 0.25) : 0;
      if (mf > 0) { r += (MOSS[0] - r) * mf; g += (MOSS[1] - g) * mf; b += (MOSS[2] - b) * mf; }
      if (m.char) { r += (CHAR[0] - r) * m.char; g += (CHAR[1] - g) * m.char; b += (CHAR[2] - b) * m.char; }
      c.setXYZ(k, r, g, b);
    }
  }
  c.needsUpdate = true;
}

// the whole world's buildings, after they are all built (so the rooms, beds and shelters are all there to
// go with what falls)
export function ageAll(game) {
  const T = { prep: 0, age: 0 };
  for (const S of game.structures.list) if (S.age) { S.groundLocal = 0; const t0 = performance.now(); S.prepare(); const t1 = performance.now(); ageStructure(game, S, { ...S.age, burned: S.burned, collapsed: S.collapsed }); T.prep += t1 - t0; T.age += performance.now() - t1; }
  // the rest too, while the world is being made: done the first time something touched one, it was a hitch in play
  { const t0 = performance.now(); for (const S of game.structures.list) S.prepare(); T.prep += performance.now() - t0; }
  game.ageT = T;
}
