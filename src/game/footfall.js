import { STANDING } from '../world/structure/structure.js';
import { obbAabb, obbContainsXZ } from '../world/structure/obb.js';
import { clamp } from '../util/noise.js';

// ------------------------------------------------------------------ your own weight on old boards
// What you walk on over a creek is members like anything else (world/structure/structure.js), and some of it is
// rotten. A builder says how far gone its deck is (S.frail, 0..1) and each plank has its own luck in that, the
// same every time the world is made. A soft one creaks under you; a rotten one cracks and, a moment after, goes:
// your leg through it, or you with it if there is nothing beside it left to catch you. Running comes down harder
// than walking, and going over crouched, your weight low and spread, will cross almost anything.
// The worst of the log and timber bridges are rotten in what holds the planks up (S.span): your weight works on
// them the whole way over, they groan, and they can go down whole. (Never the swinging bridge over the big river:
// it loses planks, but it is somebody's only way across.)
const WALK = 0.22, RUN = 0.34, SOFT = 0.45;
const luck = (S, i) => { let h = (Math.imul(Math.round(S.x * 10), 374761393) ^ Math.imul(Math.round(S.z * 10), 668265263) ^ Math.imul(i + 1, 1274126177)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class Footfall {
  constructor(game) { this.game = game; this.on = null; this.going = []; }
  // the planks, each with its luck (once a structure is first walked near)
  ready(S) {
    if (S.footed) return; S.footed = true; S.prepare();
    const bad = S.frail * S.frail * 0.09;
    for (const m of S.members) {
      if (!this.plank(m)) continue;
      const u = luck(S, m.i), c = u < bad ? 0.12 + 0.09 * u / bad : u < bad * 4 ? 0.23 + 0.2 * (u - bad) / (bad * 3) : 0.5 + 0.5 * u;
      m.cond = Math.min(m.cond, Math.max(0.12, c));
    }
  }
  plank(m) { if (m.anchor || m.kind === 'stair' || m.mat === 'brick') return false; const A = obbAabb(m.obb); return A.y1 - A.y0 < 0.17 && m.vol < 0.16 && Math.max(A.x1 - A.x0, A.z1 - A.z0) > 0.9; }
  // the boards of S under a point at foot height, in the world
  under(S, P) {
    const lp = S.toLocal(P), out = [];
    for (const i of S.restCell2(lp.x, lp.z)) { const m = S.members[i]; if (m.state !== STANDING) continue; const A = obbAabb(m.obb); if (A.y1 > lp.y - 0.17 && A.y1 < lp.y + 0.14 && obbContainsXZ(m.obb, lp.x, lp.z, 0.03)) out.push(m); }
    return out;
  }
  update(dt) {
    const g = this.game, P = g.player;
    for (const G of this.going) if ((G.t -= dt) <= 0) { G.done = true; this.give(G); }
    if (this.going.length) this.going = this.going.filter((G) => !G.done);
    let S = null; if (!P.dead && P.onGround && !g.fly && !P.swimming && !g.riding) g.structures.near(P.pos.x, P.pos.z, 0.5, (q) => { if (q.frail != null && !q.floating && !S) { this.ready(q); if (this.under(q, P.pos).length) S = q; } });
    this.rest(dt, S); if (!S) { this.on = null; return; }
    const v = Math.hypot(P.vel.x, P.vel.z), run = v > 3.4, low = P.crouch, L = this.under(S, P.pos), planks = L.filter((m) => this.plank(m));
    if (planks.length) {
      // (a runner laid over the cross planks carries you too: the soundest of what is under you is what holds)
      const m = planks.reduce((a, b) => (b.cond > a.cond ? b : a));
      if (this.on !== m) {
        this.on = m;
        if (m.cond < SOFT) { g.audio?.creak?.(); g.learn?.('oldplanks'); }
        const solid = L.length > planks.length; // (over a stringer: it holds)
        if (!solid && !low && !m.going && m.cond < (run ? RUN : WALK)) { m.going = true; g.audio?.thunk?.(); this.going.push({ S, ms: planks.filter((k) => k.cond < (run ? RUN : WALK)), t: run ? 0.16 : 0.32, x: P.pos.x, z: P.pos.z }); }
      }
    }
    if (S.span) this.strain(S, dt, low ? -0.02 : v < 0.3 ? 0.03 : run ? 0.34 : 0.105);
  }
  // a plank goes. Did it take you with it?
  give(G) {
    const g = this.game, P = g.player, S = G.S, on = Math.hypot(P.pos.x - G.x, P.pos.z - G.z) < 0.55 && P.onGround;
    for (const m of G.ms) if (m.state === STANDING) S.fall(m, 'weight');
    S.derive(); S.flush(); g.audio?.crash?.();
    if (!on) { g.toast('The board you were just standing on snaps and drops away behind you.'); return; }
    g.shake = Math.max(g.shake || 0, 0.3);
    if (g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y).ground < P.pos.y - 0.4) { g.toast('The planks give way under you.'); g.moment?.('collapse'); return; } // (and the fall is a fall: player.js)
    P.hurt(3 + Math.random() * 3, 'fall'); P.getupT = 0.9; P.vel.x *= 0.1; P.vel.z *= 0.1;
    g.toast('A plank snaps and your leg goes through to the thigh. You haul it out, skinned.');
  }
  // the span itself, working under you
  strain(S, dt, rate) {
    const g = this.game, B = S.span; if (B.rev !== S.rev) { B.rev = S.rev; const mid = S.members.filter((m) => this.hung(S, m)); B.down = mid.filter((m) => m.state === STANDING).length < mid.length * 0.2; } // (whatever brought it down, and whenever: a save keeps the timbers, not this)
    const s0 = B.s || 0; if (B.down) return;
    B.s = clamp(s0 + rate * B.weak * dt, 0, 1);
    if (s0 < 0.4 && B.s >= 0.4) { g.audio?.creak?.(); g.toast('The whole bridge groans and settles under you. Slow down. Get low.'); g.learn?.('oldspan'); }
    if (s0 < 0.75 && B.s >= 0.75) { g.audio?.creak?.(); g.audio?.thunk?.(); g.shake = Math.max(g.shake || 0, 0.2); g.toast('Something cracks in the timbers below.'); }
    if (B.s >= 1) this.drop(S);
  }
  rest(dt, S) { if (this.last && this.last !== S && this.last.span && !this.last.span.down) { const B = this.last.span; B.s = Math.max(0, (B.s || 0) - dt * 0.05); if (B.s <= 0) this.last = S; } else this.last = S || this.last; }
  hung(S, m) { return !m.anchor && Math.abs(m.obb.c.z) < S.span.half - 0.1 && m.obb.c.y > -0.9; }
  // all of it that hangs between the abutments comes down, and whoever is on it
  drop(S) {
    const g = this.game, B = S.span; B.down = true;
    for (const m of S.members) if (m.state === STANDING && this.hung(S, m)) S.fall(m, 'weight');
    S.derive(); S.flush(); g.audio?.crash?.(); g.shake = Math.max(g.shake || 0, 0.6); g.moment?.('collapse');
    g.toast('The bridge goes, all of it at once.'); g.tell?.('an old bridge came down under you.', 'fall');
  }
  // --- the small things you can put a hand to
  interact(o) {
    const g = this.game;
    if (o.kind === 'say') { g.toast(o.say); g.audio?.creak?.(); return true; }
    if (o.kind !== 'ruinbell') return false;
    if (o.S.members.some((m) => m.kind === 'bell' && m.state === STANDING)) { g.audio?.bell?.(); g.toast(o.label?.includes('rope') ? 'You lean on the rope. Overhead she turns over, once, and the note goes out over the hollow and comes back.' : 'You swing the clapper by hand. The note goes up the hollow and comes back.'); }
    else g.toast('The bell lies in the weeds, mouth down.');
    return true;
  }
}
