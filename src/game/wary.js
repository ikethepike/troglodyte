// Who minds whom. Every animal with a body is asked the same question every frame: what is near me that eats me (or
// kills me for my dinner, or takes it off me), and is it near enough to look at, or near enough to go? One table
// answers for all of them, so that a rabbit knows a cat from a bear, a fox gives a pack its road, and nothing goes on
// feeding beside something that would eat it because nobody thought to tell it.
//   FEAR[who][of]: [how far off it is noticed, how near before it goes, how much further one coming at a run is]  (m)
//   A stalking cat is noticed at less than half that; one with its head down in a carcass at two thirds.
export const FEAR = {
  deer:     { coyote: [55, 26, 2.3], bear: [60, 32, 1.4], bobcat: [30, 9, 1.8], fox: [16, 0, 1] },
  fawn:     { coyote: [55, 26, 2.3], bear: [60, 32, 1.4], bobcat: [30, 14, 1.8], fox: [20, 8, 1.5] },
  turkey:   { coyote: [45, 22, 1.8], bear: [34, 14, 1.8], bobcat: [30, 11, 1.8], fox: [30, 10, 1.8], owl: [14, 5, 1] },
  rabbit:   { coyote: [30, 14, 1.4], bear: [16, 7, 1.6], bobcat: [22, 9, 1.4], fox: [22, 10, 1.3], owl: [9, 4, 1] },
  squirrel: { coyote: [30, 14, 1.4], bear: [16, 6, 1.6], bobcat: [22, 9, 1.4], fox: [22, 9, 1.4], owl: [9, 4, 1] },
  raccoon:  { coyote: [60, 34, 1.4], bear: [34, 18, 1.4], bobcat: [20, 8, 1.4] },
  fox:      { coyote: [80, 46, 1.4], bear: [30, 13, 1.6], bobcat: [22, 9, 1.4] },
  bobcat:   { coyote: [60, 32, 1.5], bear: [34, 16, 1.6] },
  beaver:   { coyote: [34, 24, 1.2], bear: [30, 22, 1.2], bobcat: [18, 13, 1.2] },
};
// the ones that hunt, that are here in the flesh just now
export function roster(g, out = []) {
  out.length = 0; const F = g.fauna, H = g.hunters, on = (A) => A && A.state !== 'off' && A.state !== 'dead';
  for (const A of F.coyotes) if (on(A)) out.push({ k: 'coyote', A });
  if (on(F.bear) && F.bear.state !== 'den') out.push({ k: 'bear', A: F.bear });
  if (H) { if (on(H.cat) && H.cat.state !== 'up') out.push({ k: 'bobcat', A: H.cat }); if (on(H.fox)) out.push({ k: 'fox', A: H.fox }); if (H.owl.state === 'fly') out.push({ k: 'owl', A: H.owl }); }
  return out;
}
// the worst of them for `who` at p: → { k, A, pos, d, see, bolt } (the worst: the furthest inside its own distance), or
// null when there is nothing about that it would look up for
export function menace(list, p, who, self = null) {
  const T = FEAR[who]; if (!T) return null; let b = null, bs = 1;
  for (const { k, A } of list) {
    const f = T[k]; if (!f || A === self || A.state === 'off' || A.state === 'up') continue;   // (gone since they were listed)
    const d = Math.hypot(A.pos.x - p.x, A.pos.z - p.z), m = (A.crouch ? 0.42 : A.act === 1 || A.eat ? 0.66 : 1) * (A.speed > 4 ? f[2] : 1), s = d / (f[0] * m);
    if (s < bs) { bs = s; b = { k, A, pos: A.pos, d, see: f[0] * m, bolt: f[1] * m }; }
  }
  return b;
}
