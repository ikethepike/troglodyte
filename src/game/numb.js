// Your hands in the cold. They go long before the rest of you does: wet and wind take them, and what a cold hand can't do is
// just what would warm it (hold a match, tie a knot, take a limb). 0: as good as ever .. 1: no feeling in them.
// Plain numbers in and out, so tools/numbtest.mjs can ask it anything; main.js feelHands runs it.
import { clamp, smoothstep } from '../util/noise.js';

export const CLUMSY = 0.35, DEAD = 0.75; // stiff enough to drop things; past holding on

// How cold it is at your fingers (°C, felt), and from that where they are bound for if nothing changes.
// s: { T air, wind (what of it reaches you), wet 0..1, swimming, warmth 0..100, fireHeat 0..1, shelter 0..3, sun, gloves, running, flame, tucked }
export function fingerTemp(s) {
  return s.T - s.wind * 2.2 - s.wet * 8 - (s.swimming ? 6 : 0) + (s.gloves ? 8 * (1 - s.wet * 0.6) : 0) + (s.warmth - 50) * 0.08
    + s.fireHeat * 45 + (s.shelter >= 2 ? 4 : s.shelter ? 1.5 : 0) + s.sun * 3 + (s.running ? 2 : 0) + (s.flame ? 2 : 0) + (s.tucked ? 9 : 0);
}
export const handsWant = (s) => 1 - smoothstep(-4, 7, fingerTemp(s));
// (they go in a minute or two, sooner in water; a fire brings them back in half a minute, anything else slower)
export function stepNumb(n, want, s, dt) {
  const secs = want > n ? (s.swimming ? 30 : 80) : s.fireHeat > 0.2 ? 20 : 60;
  return clamp(n + (want - n) * (1 - Math.exp(-dt / secs)), 0, 1);
}
// the chance a fine thing goes wrong in them (0 .. 0.45)
export const fumble = (n = 0) => clamp((n - CLUMSY) / (1 - CLUMSY), 0, 1) * 0.45;
