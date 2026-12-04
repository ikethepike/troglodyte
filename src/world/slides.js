// Landslides: the shape a slope takes when it lets go. Shared by world generation, terrain sampling and
// the chunk workers (worldgen.js sample() applies every slide that has gone; chunkWorker.js dresses them).
//
// Appalachian slides are shallow: after a long wet spell the soil and broken rock on a steep hollow,
// a metre or a few thick over the bedrock, slips off as a sheet and runs down the fall line. What it
// leaves:
//   - the crown scarp: a bare horseshoe step at the head, and lower scarps down both sides
//   - the chute: the ground lowered by the depth that went, a raw floor running down the slope
//   - the toe: what came down, a lobe of jumbled earth, rock and timber spread wider and thinner than the
//     hole it came from, hummocky, piled on the gentler ground below, its front a steep rounded lip
// Age softens it: the scarp eases back toward the slope's own grade, the hummocks slump, the raw soil
// grows over. A slide a century old is a step and some lumps under full forest.
//
// A slide: { x, z (the crown), ux, uz (down the fall line), Ls (the source's length), Ld (the run-out's),
// w (the source's width), D (how deep it went), age (years since; 0 one that went this year), p (how far it
// has gone: 1 except one going right now) }. prepSlide() adds what the shape needs (bounds, deposit depth).
import { smoothstep, clamp } from '../util/noise.js';

export function prepSlide(S) {
  const hw = S.w / 2, hwd = hw * 1.35;
  S.hw = hw; S.hwd = hwd;
  // what came out of the chute goes into the toe, swelling a little as it breaks up
  const src = S.Ls * S.w * 0.7 * S.D, dep = (S.Ld + S.Ls * 0.3) * 2 * hwd * 0.55;
  S.T = clamp(src / dep * 1.15, 0.7, 3.6);
  // bounds (a box round the whole thing, with the scarp's and the toe's soft edges)
  const reach = S.Ls + S.Ld + 6, side = hwd + 7;
  const xs = [S.x - S.ux * 4 + S.uz * side, S.x - S.ux * 4 - S.uz * side, S.x + S.ux * reach + S.uz * side, S.x + S.ux * reach - S.uz * side];
  const zs = [S.z - S.uz * 4 - S.ux * side, S.z - S.uz * 4 + S.ux * side, S.z + S.uz * reach - S.ux * side, S.z + S.uz * reach + S.ux * side];
  if (S.dam) { // (and the dam's ridge across the valley)
    const Dm = S.dam, a = 4 + Dm.H * 2.5 + 14;
    for (const sa of [1, -1]) for (const c of [(Dm.cP ?? 50) + 10, -((Dm.cN ?? 50) + 10)]) { xs.push(Dm.x + Dm.tx * a * sa - Dm.tz * c); zs.push(Dm.z + Dm.tz * a * sa + Dm.tx * c); }
  }
  S.x0 = Math.min(...xs); S.x1 = Math.max(...xs); S.z0 = Math.min(...zs); S.z1 = Math.max(...zs);
  if (S.p === undefined) S.p = 1;
  return S;
}

// How far a point is from a slide's ground, whether it has gone or is waiting (negative inside): its fall
// line out to the end of the run-out, as wide as the toe spreads. Only the site's own fields are read.
export function slideDist(S, x, z) {
  const dx = x - S.x, dz = z - S.z, u = dx * S.ux + dz * S.uz, v = -dx * S.uz + dz * S.ux, r = S.w * 0.675, L = Math.max(0, S.Ls + S.Ld - r);
  return Math.hypot(u - (u < 0 ? 0 : u > L ? L : u), v) - r; // (the toe's round front ends at Ls + Ld, as slideShape draws it)
}

// how far inside a capsule (segment a..b along the axis, radius r) a point is: positive inside
function inCapsule(u, v, a, b, r) {
  const t = u < a ? a : u > b ? b : u;
  return r - Math.hypot(u - t, v);
}

// The ground with the slide in it. h: the ground before; O (scratch) gets in (0..1: inside the slide),
// bare (0..1: raw soil showing), zone (1 the chute and scarps, 2 the toe) and age, if this slide is more
// inside than what O already holds.
// A hollow about to go: the ground at its head has begun to part from the hill. Two ragged cracks open across
// the slope near the crown (the upper one gaping, the ground below it let down a hand's breadth), and the trees
// on the sheet lean out downhill. Nothing has moved yet: this is the slide's own ground, before it goes.
// S: a waiting slide site, prepared; S.pre 0..1 how far the cracks have opened. O gets crack (0..1, raw soil in
// the crack) and pre (on the sheet that will go: its trees lean).
export function crackShape(S, x, z, h, noise, O) {
  const dx = x - S.x, dz = z - S.z, u = dx * S.ux + dz * S.uz, v = -dx * S.uz + dz * S.ux, hw = S.hw;
  if (Math.abs(v) > hw * 1.1 || u < -3 || u > S.Ls + 2) return h;
  const e = 1 - smoothstep(hw * 0.65, hw * 1.05, Math.abs(v)), pre = S.pre ?? 1;
  if (u > 0 && Math.abs(v) < hw * 0.9) O.pre = Math.max(O.pre || 0, pre * (1 - smoothstep(S.Ls * 0.8, S.Ls, u)));
  let dh = 0, crack = 0;
  for (const [uc, depth, wid] of [[S.Ls * 0.08, 0.55, 0.9], [S.Ls * 0.24, 0.35, 0.65]]) {
    const c = uc + noise(v * 0.09 + S.x * 0.011, S.z * 0.011 + uc) * 2.4, w = wid * (0.8 + 0.4 * noise(v * 0.3 - 2, uc));
    const d = Math.abs(u - c);
    if (d < w) { const k = 1 - d / w; dh += depth * k * k * e * pre; crack = Math.max(crack, k * e); }
    if (depth > 0.5 && u > c) dh += 0.16 * pre * e * smoothstep(c, c + 0.7, u) * (1 - smoothstep(S.Ls * 0.55, S.Ls, u)); // (let down below the upper one)
  }
  O.crack = Math.max(O.crack || 0, crack * pre);
  return h - dh;
}

export function slideShape(S, x, z, h, noise, O) {
  const dx = x - S.x, dz = z - S.z, u = dx * S.ux + dz * S.uz, v = -dx * S.uz + dz * S.ux;
  const { Ls, Ld, hw, hwd, D, T } = S, age = S.age, p = S.p;
  const ageK = smoothstep(0, 70, age);
  // the scarp: a near-vertical step when fresh, eased back over the decades
  const sharp = 0.9 + ageK * (2.5 + D * 1.6);
  // the outline is ragged: the sheet tore where it would, and the toe spread in lobes
  const side = v < 0 ? -1 : 1, rag = noise(u * 0.07 + S.x * 0.013, side * 2.7 + S.z * 0.013), rag2 = noise(u * 0.19 - 3.1, side * 5.3 + S.x * 0.007);
  const sdS = inCapsule(u, v, hw * 0.9, Ls, hw * (1 + 0.16 * rag + 0.06 * rag2));
  let low = 0, wS = 0;
  if (sdS > -0.01) {
    wS = smoothstep(0, sharp, sdS);
    // the full depth down the chute, shallowing over its lower part into the toe
    low = D * wS * (1 - smoothstep(Ls * 0.55, Ls * 1.02, u)) * smoothstep(0, 0.5, p);
  }
  // the toe: from low in the chute out to a rounded front, as far as the run-out has got
  const u0 = Ls * 0.72, front = u0 + (Ls + Ld - u0) * smoothstep(0.1, 1, p);
  const sharpT = 1.4 + T * 0.6 + ageK * 3.5;
  const lobe = noise(Math.atan2(v, u - front + hwd) * 1.3 + S.x * 0.01, S.z * 0.01 - 4.2);
  const sdD = inCapsule(u, v, u0, Math.max(u0, front - hwd), hwd * (1 + 0.2 * lobe + 0.08 * rag2));
  let raise = 0, wD = 0;
  if (sdD > -0.01) {
    wD = smoothstep(0, sharpT, sdD) * smoothstep(u0, Ls + Ld * 0.25, u);
    raise = T * wD * smoothstep(0.15, 0.6, p);
  }
  // (the raw ground runs right up over the lip of the scarp: what shows on its face is fresh soil too)
  const wC = Math.max(smoothstep(-0.7, 0.3, sdS), sdD > -0.7 ? smoothstep(-0.7, 0.6, sdD) * smoothstep(u0, Ls + Ld * 0.25, u) : 0);
  // A slide dam: where the toe crossed a creek (dam: { x, z, tx, tz along the creek, lvl, H }) the heap fills the
  // valley floor from side to side, a ridge H over the creek's water with faces at 1:2.5 up and down the creek,
  // out across the floor until the valley sides stand above it (worldgen lays it over the channel)
  if (S.dam) {
    const Dm = S.dam, ox = x - Dm.x, oz = z - Dm.z, cs = -ox * Dm.tz + oz * Dm.tx, reachA = 4 + Dm.H * 2.5;
    // (no straight berm: it bows down the valley where the heap ran furthest, and stands higher and lower along
    // its length; its crest, where the creek crosses, is as sited)
    const bow = noise(cs * 0.035 + Dm.x * 0.01, Dm.z * 0.01) * 5 * smoothstep(6, 30, Math.abs(cs)), a = Math.abs(ox * Dm.tx + oz * Dm.tz - bow);
    const past = cs > 0 ? cs - (Dm.cP ?? 50) : -cs - (Dm.cN ?? 50); // (beyond where the valley side stands above it)
    if (a < reachA + 8 && past < 10) {
      const swell = noise(cs * 0.06 - 7, Dm.x * 0.02) * Dm.H * 0.22 * smoothstep(5, 20, Math.abs(cs));
      const top = Dm.lvl + Dm.H + Math.abs(swell) - Math.max(0, a - 4) / 2.5 + noise(x * 0.21 + 3, z * 0.21 - 5) * 0.3;
      const wgt = (1 - smoothstep(2, 10, past)) * (1 - smoothstep(reachA + 2, reachA + 8, a)) * smoothstep(0.3, 0.9, p);
      if (wgt > 0 && top > h) {
        O.damTop = Math.max(O.damTop || -1e9, top); O.damW = Math.max(O.damW || 0, wgt);
        if (S.breach) O.notch = Math.max(O.notch || 0, S.breach);
        const fresh = 1 - smoothstep(1, 14, age), k = smoothstep(0.2, 0.8, top - h) * wgt;
        if (k > O.in) { O.in = k; O.age = age; O.zone = 2; O.bare = fresh * k * 0.85; }
        O.ovD = Math.max(O.ovD, k);
      }
    }
  }
  if (wC <= 0) return h;
  // hummocks in the toe (slumping as it ages), and a rough floor in the chute
  const hum = noise(x * 0.13 + S.x * 0.01, z * 0.13 - S.z * 0.01), hum2 = noise(x * 0.37 - 7, z * 0.37 + 3);
  const lumps = (hum * 0.7 + hum2 * 0.3) * (wD * T * (0.38 - ageK * 0.2) + wS * (1 - wD) * 0.18 * (1 - ageK));
  // (one that reaches something lies over it: worldgen sample lays this slide's ground over the road bed,
  // the track, the yard and the creek's channel that it would otherwise cut. How much of each, here)
  if (S.reach) {
    O.ovS = Math.max(O.ovS, wS * smoothstep(0, 0.5, p)); O.ovD = Math.max(O.ovD, wD * smoothstep(0.15, 0.6, p));
    if (S.breach) O.notch = Math.max(O.notch || 0, S.breach * Math.max(wS, wD) > 0 ? S.breach : 0); // (a slide dam broken out: the creek's channel cut back through it)
  }
  const ins = Math.max(wS, wD, wC * 0.15);
  if (ins > O.in) {
    const fresh = 1 - smoothstep(1, 14, age);
    O.in = ins; O.age = age; O.zone = wD > wS ? 2 : 1;
    // (patchy: wet seeps darker, the odd sod raft that rode down intact, streaks where it has gullied)
    const patch = 0.78 + 0.22 * hum2 - 0.25 * smoothstep(0.35, 0.7, hum) * (wD > wS ? 1 : 0.3);
    O.bare = fresh * wC * clamp(patch, 0, 1) * (wD > wS ? 0.85 : 1) * smoothstep(0, 0.4, p);
  }
  return h - low + raise + lumps * smoothstep(0.2, 0.8, p);
}
