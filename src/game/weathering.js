import * as THREE from 'three';
import { STANDING } from '../world/structure/structure.js';

// ------------------------------------------------------------------ the weather on old buildings, now
// The years that made the buildings what they are go on while you are here, slowly (a little more rot each
// dawn, Structure members by the same rates as world/structure/age.js) and now and then all at once: in a
// gale the loose shakes and the rusted sheets of tin come off the roofs and go downwind; under a heavy
// snow a roof whose rafters have gone soft comes in; a porch on rotten posts drops on its face. Each warns:
// a creak, a groan in the timbers, a second or two before it goes.
const PEEL = { roofing: 1, ridgecap: 1, shutter: 0.6, fascia: 0.5, siding: 0.25, batten: 0.3, gable: 0.2 };
export class Weathering {
  constructor(game) { this.game = game; this.t = 10; this.pending = []; }
  update(dt) {
    const g = this.game, env = g.env;
    if (this.dawnQ?.length) this.rot(1); // (the dawn's rot, a building at a time: dawn())
    for (const P of this.pending) if ((P.t -= dt) <= 0) { P.fn(); P.done = true; }
    this.pending = this.pending.filter((P) => !P.done);
    if ((this.t -= dt) > 0) return;
    this.t = 4 + Math.random() * 4;
    const wind = (env.weather.wind || 0) + (env.weather.storm || 0) * 0.8;
    if (wind > 0.7) this.gale(wind);
    const P = this.game.player.pos, snow = env.snowDepth(P.x, P.z);
    if (snow > 0.7 && (env.weather.rain || 0) > 0.3 && env.precipSnow) this.snowLoad(Math.min(1, snow));
    if (Math.random() < 0.02) this.porch();
  }
  // the buildings near you (where you would see or hear it)
  near(r, fn) { const P = this.game.player.pos; this.game.structures.near(P.x, P.z, r, fn); }
  warn(S, t, fn, msg) {
    const g = this.game, c = S.center, d = Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z);
    g.audio?.creak?.();
    if (msg && d < S.radius + 3) g.toast?.(msg);
    this.pending.push({ t, fn });
  }
  gale(wind) {
    const g = this.game, wv = g.windVec, wl = Math.hypot(wv.x, wv.z) || 1;
    this.near(160, (S) => {
      if (!S.age || Math.random() > (wind - 0.6) * 0.5) return;
      S.prepare();
      const loose = S.members.filter((m) => m.state === STANDING && PEEL[m.kind] && m.cond < 0.55 && Math.random() < PEEL[m.kind] * (0.6 - m.cond));
      if (!loose.length) return;
      const take = loose.slice(0, 1 + Math.floor(Math.random() * 3));
      this.warn(S, 0.6 + Math.random(), () => {
        for (const m of take) S.fall(m, 'wind', new THREE.Vector3(wv.x / wl * (4 + wind * 6), 2 + Math.random() * 3, wv.z / wl * (4 + wind * 6)), new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6));
        S.settle('wind');
        if (!this.galeTold && Math.hypot(S.center.x - g.player.pos.x, S.center.z - g.player.pos.z) < 80) { this.galeTold = true; g.toast?.('A gust tears shakes off the old roof and sends them cartwheeling downwind.'); g.tell?.('the gale took the roof off an old house in front of you.', 'wind'); }
      });
    });
  }
  // (or under ice, which is heavier: game/icestorm.js)
  snowLoad(snow, what = 'snow') {
    const g = this.game;
    this.near(200, (S) => {
      if (!S.age) return;
      S.prepare();
      const raf = S.members.filter((m) => m.state === STANDING && m.kind === 'rafter');
      if (raf.length < 4) return;
      const weak = 1 - raf.reduce((a, m) => a + m.cond, 0) / raf.length;
      if (Math.random() > (snow - 0.5) * weak * weak * 0.25) return;
      // one side of it (the weaker half) gives
      const side = Math.random() < 0.5 ? -1 : 1, go = raf.filter((m) => Math.sign(m.obb.c.z) === side || Math.random() < 0.2);
      this.warn(S, 2 + Math.random() * 2, () => { for (const m of go) { m.cond = 0; S.fall(m, what); } S.settle(what); g.audio?.crash?.(); g.moment?.('collapse'); g.tell?.(`a roof came in under the ${what}.`, 'snow'); }, `The old roof groans under the weight of the ${what}.`);
    });
  }
  porch() {
    this.near(120, (S) => {
      if (!S.age) return;
      S.prepare();
      const posts = S.members.filter((m) => m.state === STANDING && m.kind === 'post' && m.cond < 0.3);
      if (!posts.length || Math.random() > 0.3) return;
      this.warn(S, 1.2, () => { for (const m of posts) { m.cond = 0; S.fall(m, 'rot'); } S.settle('rot'); this.game.audio?.crash?.(); }, 'Something in the old porch cracks.');
    });
  }
  // each dawn: a day's rot on what the weather reaches (the years' rates, a day's worth, a little hurried).
  // Every building in the range is a lot of members: they are gone through over the next frames, a
  // millisecond's worth a frame (update), not all in the frame the sun comes up
  dawn() { this.dawnQ = this.game.structures.list.filter((S) => S.age && S.prepared); }
  rot(ms = Infinity) {
    const Q = this.dawnQ, t0 = performance.now();
    while (Q.length && performance.now() - t0 < ms) {
      const S = Q.pop();
      if (!S.age || !S.prepared) continue;
      let any = false;
      for (const m of S.members) {
        if (m.state !== STANDING || m.layer !== 'outer' && m.kind !== 'roofing') continue;
        m.cond -= 0.0004 * (1 + m.wx); m.wx = Math.min(1, m.wx + 0.0005);
        if (m.cond < 0.08) { S.fall(m, 'rot'); any = true; }
      }
      if (any) S.settle('rot');
    }
  }
}
