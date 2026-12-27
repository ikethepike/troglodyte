// Birds and small life, as signs. Nothing here is scenery: each thing in the air is there because of
// something else in the world, and says so to anyone who watches it.
//   - small birds going up out of the trees on a far hillside were put up by what walks under them
//     (the herds, the bears and the pack of ecology.js, wherever they are travelling, and you);
//   - swallows hunt where the flies are: high on a settled day, skimming the grass and the water when the
//     glass is falling and the damp has brought the flies down; over a rising pool at evening (the hatch
//     of render/hatch.js), and the bats take the same air over when the light goes;
//   - a heron stands where water is slow and shallow and full of small fish, and goes off with a croak
//     long before you reach it;
//   - a hawk turning without a wingbeat is on the warm air off a slope the sun is on (env.sunAt). No hawk
//     up by noon: no lift, heavy air, weather on the way;
//   - geese go over in the weeks the year turns, south ahead of the cold and north behind it, along the
//     big river's valley: their line is a compass and a map;
//   - butterflies work a meadow that is in flower with the sun on it.
// One instanced mesh draws every bird (the wings beat in the vertex shader); a bird far off is drawn a
// little over its size, as a speck the eye would still catch moving. What the eye catches is contrast and
// motion, so: a bird seen up against the sky is a dark shape; one seen level or from above, against the
// hill behind it, shows the pale of its underwing at every beat, a flicker of light going over dark woods;
// and a flushed bunch flies as one thing, wheeling together, not as so many dots each going its own way.
import * as THREE from 'three';
import { G } from '../render/materials.js';
import { W, forestDensity, openAt, fieldAt, groundAt, waterAt, nearestWaterDist } from '../world/worldgen.js';
import { clamp, smoothstep } from '../util/noise.js';

const NF = 2, FN = 10;                    // flushes at once, birds in each
const SW = 8, HK = 2, GS = 13;            // swallows (bats after dark), hawks, geese in the skein
const I_FL = 0, I_SW = NF * FN, I_HK = I_SW + SW, I_GS = I_HK + HK, I_HR = I_GS + GS, NB = I_HR + 1;
const BF = 28;                            // butterflies
// per kind: wingspan (m), wingbeats (rad/s), depth of the beat, wings held up in a V, colour, and how many
// wingspans off it stops getting smaller to the eye
const KIND = {
  song: [0.26, 46, 0.9, 0.0, 0x4a4238, 21], swallow: [0.33, 26, 0.75, 0.05, 0x1c2230, 36], bat: [0.3, 38, 1.0, 0.0, 0x191614, 40],
  hawk: [1.25, 2.4, 0.06, 0.16, 0x4a3828, 24], goose: [1.55, 9.5, 0.5, 0.0, 0x3d3a36, 40], heron: [1.85, 5.2, 0.6, 0.0, 0x808c98, 45],
};
const hyp = Math.hypot, TAU = Math.PI * 2;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _s = new THREE.Vector3(), _c = new THREE.Color(), _t = new THREE.Vector3();

function birdGeometry() {
  // body: a spindle, bill forward (+z); wings: an arm and a hand each side, the hand swept back
  const P = [], T = (a, b, c) => P.push(...a, ...b, ...c);
  const nose = [0, 0, 0.2], tail = [0, 0.005, -0.24], up = [0, 0.06, 0], dn = [0, -0.055, 0], l = [-0.06, 0, 0], r = [0.06, 0, 0];
  for (const [a, b] of [[up, r], [r, dn], [dn, l], [l, up]]) { T(nose, a, b); T(tail, b, a); }
  T([-0.03, 0, -0.16], [0.03, 0, -0.16], [-0.07, 0, -0.3]); T([0.03, 0, -0.16], [0.07, 0, -0.3], [-0.07, 0, -0.3]);
  for (const s of [-1, 1]) {
    const X = (p) => [p[0] * s, p[1], p[2]];
    T(X([0.04, 0.01, 0.13]), X([0.26, 0.01, 0.12]), X([0.04, 0, -0.13])); T(X([0.26, 0.01, 0.12]), X([0.26, 0, -0.14]), X([0.04, 0, -0.13]));
    T(X([0.26, 0.01, 0.12]), X([0.5, 0, -0.07]), X([0.26, 0, -0.14])); T(X([0.26, 0.01, 0.12]), X([0.46, 0.005, 0.05]), X([0.5, 0, -0.07]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

export class Birds {
  constructor(game) {
    this.game = game;
    // ---- the one mesh
    const geo = birdGeometry();
    this.aK = new THREE.InstancedBufferAttribute(new Float32Array(NB * 4), 4); this.aK.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aK', this.aK);
    this.aR = new THREE.InstancedBufferAttribute(new Float32Array(NB).fill(100), 1); geo.setAttribute('aR', this.aR);
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = G.uTime; sh.uniforms.uAmbB = G.uAmb;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; attribute vec4 aK; attribute float aR; varying float vPale;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { float ax = abs(position.x), wing = step(0.075, ax);
            // (aK: beats, depth, wings held up, this bird's own phase; a soarer's depth is next to nothing)
            float arm = sin(uT * aK.x + aK.w), hand = sin(uT * aK.x + aK.w - 0.8);
            transformed.y += wing * ((arm * min(ax, 0.26) + hand * max(ax - 0.26, 0.0) * 1.5) * aK.y + ax * aK.z);
            // a speck: past aR metres it is drawn no smaller than the eye would still pick out against the sky
            vec4 io = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            float far = max(1.0, distance(io.xyz, cameraPosition) / aR);
            transformed *= far; transformed.y *= mix(1.0, 1.35, clamp((far - 1.0) * 0.4, 0.0, 1.0)); // (and the beat of it drawn deeper: at a distance a bird is its wingbeat)
            // against the sky, dark; against the land (seen level or from above), the underwing flashing pale
            // on the downstroke. A soarer does not beat, so it does not flash
            vec3 vd = normalize(io.xyz - cameraPosition);
            vPale = (1.0 - smoothstep(0.02, 0.13, vd.y)) * (0.25 + 0.75 * max(arm, 0.0)) * min(1.0, aK.y * 2.0); }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPale; uniform float uAmbB;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.86, 0.83, 0.74) * (0.2 + 0.8 * uAmbB), vPale);');
    };
    mat.customProgramCacheKey = () => 'signbird6';
    this.mesh = new THREE.InstancedMesh(geo, mat, NB);
    this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.b = [];
    for (let i = 0; i < NB; i++) {
      this.b.push({ p: new THREE.Vector3(0, -900, 0), v: new THREE.Vector3(0, 0, 1), on: 0, yaw: 0, bank: 0, kind: null });
      this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.mesh.setColorAt(i, _c.setHex(0x333333));
    }
    game.scene.add(this.mesh);
    // ---- the heron at its stand: legs, a body, the neck drawn back in an S, the bill
    {
      const parts = [], box = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.translate(x, y, z); parts.push(g); };
      box(0.02, 0.55, 0.02, -0.05, 0.27, 0); box(0.02, 0.55, 0.02, 0.05, 0.27, 0.03);
      box(0.17, 0.2, 0.46, 0, 0.66, -0.02, 0.5); box(0.05, 0.34, 0.05, 0, 0.92, 0.2, -0.35); box(0.045, 0.2, 0.045, 0, 1.12, 0.2, 0.5);
      box(0.06, 0.07, 0.11, 0, 1.22, 0.27); box(0.02, 0.025, 0.2, 0, 1.21, 0.42, 0.12);
      const P = []; for (const g of parts) P.push(...g.toNonIndexed().attributes.position.array);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
      this.heronMesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: KIND.heron[4] }));
      this.heronMesh.visible = false; game.scene.add(this.heronMesh);
    }
    // ---- butterflies: a point each, opening and shutting
    {
      const g = new THREE.BufferGeometry(), pos = new Float32Array(BF * 3), seed = new Float32Array(BF);
      for (let i = 0; i < BF; i++) seed[i] = Math.random();
      g.setAttribute('position', this.bfPos = new THREE.BufferAttribute(pos, 3)); this.bfPos.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      this.bfU = { uT: G.uTime, uOn: { value: 0 }, uAmb: G.uAmb, uPx: { value: 1 } };
      this.bf = new THREE.Points(g, new THREE.ShaderMaterial({
        uniforms: this.bfU, transparent: false, fog: false,
        vertexShader: /* glsl */`
          attribute float aSeed; uniform float uT, uOn, uPx; varying float vS; varying float vOpen;
          void main(){
            vec3 p = position; float t = uT * (0.5 + aSeed * 0.4) + aSeed * 40.0;
            // a butterfly never flies straight: a wander, a bob with every beat, a pause on a flower
            float rest = step(0.72, fract(t * 0.07 + aSeed * 3.0));
            p.xz += vec2(sin(t * 0.9) + sin(t * 0.37 + 2.0), cos(t * 0.8) + sin(t * 0.29)) * 1.7 * (1.0 - rest * 0.9);
            p.y += (0.45 + 0.35 * sin(t * 0.6) + 0.12 * abs(sin(t * 9.0))) * (1.0 - rest) + 0.25;
            vS = aSeed; vOpen = abs(sin(t * (rest > 0.5 ? 1.5 : 11.0)));
            vec4 mv = viewMatrix * vec4(p, 1.0);
            gl_PointSize = step(aSeed, uOn) * clamp(34.0 / max(1.0, -mv.z), 0.0, 9.0) * uPx;
            gl_Position = projectionMatrix * mv; if (aSeed >= uOn) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          }`,
        fragmentShader: /* glsl */`
          uniform float uAmb; varying float vS; varying float vOpen;
          void main(){ vec2 c = gl_PointCoord - 0.5; c.x /= 0.25 + 0.75 * vOpen;
            if (abs(c.x) > 0.5 || dot(c, c) > 0.25 || (abs(c.x) < 0.06 && abs(c.y) > 0.3)) discard;
            vec3 col = vS < 0.4 ? vec3(0.95, 0.55, 0.12) : vS < 0.7 ? vec3(0.95, 0.9, 0.5) : vS < 0.88 ? vec3(0.9, 0.9, 0.86) : vec3(0.25, 0.3, 0.6);
            col *= 1.0 - smoothstep(0.12, 0.25, dot(c, c)) * 0.75;
            gl_FragColor = vec4(col * (0.25 + 0.75 * uAmb), 1.0); }`,
      }));
      this.bf.frustumCulled = false; game.scene.add(this.bf);
      this.bfSpot = [];
    }
    this.fl = []; for (let i = 0; i < NF; i++) this.fl.push({ on: false, t: 0, x: 0, y: 0, z: 0, dx: 1, dz: 0 });
    this.sw = { on: 0, x: 0, y: 0, z: 0, h: 20, bats: false, low: 0 };
    this.hk = { on: 0, x: 0, y: 0, z: 0, h: 90, a: 0, cry: 30 };
    this.gs = { on: false, x: 0, y: 0, z: 0, dx: 0, dz: 1, t: 0, honk: 0, next: 0.02 + Math.random() * 0.1, south: true };
    this.hr = { state: 'none', x: 0, y: 0, z: 0, yaw: 0, t: 20, dx: 0, dz: 0 };
    this.seen = new Map(); this.tk = 0; this.flushT = 0; this.flushes = 0; this.walk = 0;
  }

  // the world is known: the big river's line (the geese's road)
  init() {
    let best = null;
    for (const r of W.rivers) { let w = 0; for (const p of r) w = Math.max(w, p.w || 0); const s = w * Math.sqrt(r.length); if (!best || s > best.s) best = { r, s }; }
    this.river = best ? best.r : null;
    if (this.river) { const a = this.river[0], b = this.river[this.river.length - 1], l = hyp(b.x - a.x, b.z - a.z) || 1; this.valley = { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; } else this.valley = { x: 0, z: 1 };
  }

  // ---- what the hour, the weather and the calendar allow
  // rain on the way (the glass falling ahead of a front), or already here
  damp() { const e = this.game.env, ph = e.syn?.phase; return Math.max(ph === 'prefront' ? 0.8 : ph === 'warmfront' || ph === 'coldfront' ? 1 : 0, smoothstep(0.02, 0.2, e.weather.rain)); }
  // lift off the slopes: a high sun on dry ground, no lid of cloud
  lift() {
    const e = this.game.env, hr = e.time * 24;
    return e.dayFactor * smoothstep(9.5, 11.5, hr) * (1 - smoothstep(15.5, 17.5, hr)) * (1 - smoothstep(0.45, 0.75, e.weather.cloud)) * (1 - this.damp()) * (1 - smoothstep(0.5, 0.9, e.weather.wind)) * (e.snowCover > 0.5 ? 0.4 : 1);
  }
  // the weeks of passage: 1 southbound (autumn into winter), -1 northbound (the end of winter into spring), 0 none
  passage() { const y = this.game.env.year ?? 2.5; return y > 2.2 && y < 3.0 ? 1 : y > 3.8 || y < 0.4 ? -1 : 0; }

  // ---- once a second: who should be up, and where
  decide() {
    const g = this.game, env = g.env, P = g.player.pos, eco = g.eco, day = env.dayFactor, wx = env.weather;
    const season = env.season, warmSeason = season === 'spring' || season === 'summer' || (season === 'autumn' && (env.year ?? 2.5) < 2.5);
    const under = env.underground || g.inCave;

    // -- flushes: whatever is travelling under the trees within sight puts the small birds up ahead of it
    if (eco?.groups && day > 0.3 && !under && wx.rain < 0.5) {
      for (const Gp of eco.groups) {
        if (Gp.n <= 0 || Gp.k === 'turkey') continue;
        const d = hyp(Gp.x - P.x, Gp.z - P.z);
        if (d > 520) { if (this.seen.has(Gp)) this.seen.delete(Gp); continue; }
        const was = this.seen.get(Gp);
        if (!was) { this.seen.set(Gp, { x: Gp.x, z: Gp.z, n: 0, mv: 0, mx: 0, mz: 0 }); continue; }
        // how far it has come in the last half minute (unseen, a herd moves in a jump every ten seconds or
        // so: one jump is a herd shifting its feet, three in a row is a herd going somewhere)
        if (++was.n >= 30) { was.mx = Gp.x - was.x; was.mz = Gp.z - was.z; was.mv = hyp(was.mx, was.mz) / was.n; was.x = Gp.x; was.z = Gp.z; was.n = 0; }
        const mx = was.mx, mz = was.mz, mv = was.mv;
        // (a herd drifting as it feeds puts up nothing; one on the move does, and a bear or the pack sooner)
        if (mv > 0.5 && d > 45 && this.flushT <= 0 && forestDensity(Gp.x, Gp.z) > 0.25 && Math.random() < (Gp.k === 'deer' ? 0.1 : 0.22) * (season === 'winter' ? 0.5 : 1)) {
          const ml = hyp(mx, mz); this.flush(Gp.x + mx / ml * 14, Gp.z + mz / ml * 14, mx / ml, mz / ml, Gp.k);
        }
      }
    }
    // (and you: walking fast through the woods, they go up ahead of you, and everything in earshot knows)
    if (this.walk > 26 && day > 0.3 && !under && this.flushT <= 0 && forestDensity(P.x, P.z) > 0.3 && Math.random() < 0.25) {
      const yaw = g.player.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      this.walk = 0; this.flush(P.x + fx * 16, P.z + fz * 16, fx, fz, 'you');
    }

    // -- swallows by day, bats after sunset: over the open ground or water nearest you
    const S = this.sw, dusk = env.time > env.sunset - 0.012 || env.time < env.sunrise - 0.02;
    const lvl = g.hatch?.level || 0, spots = g.hatch?.spots || [];
    let want = 0, bats = false;
    if (!under && wx.rain < 0.6 && wx.wind < 0.8 && env.valleyTemp > 9) {
      if (dusk) { bats = true; want = season === 'winter' ? 0 : (season === 'summer' ? 0.7 : 0.4) * (env.time > env.sunset + 0.12 || env.time < env.sunrise - 0.1 ? 0.5 : 1) + lvl; }
      else want = warmSeason ? day * 0.75 + lvl * 0.5 : 0;
    }
    want = Math.min(1, want);
    if (want > 0.05) {
      // where: a rising pool first (they hunt what the trout hunt); else open sky over water or a field
      let c = null;
      if (lvl > 0.1 && spots.length) c = spots[0];
      else if (S.on > 0.05 && hyp(S.x - P.x, S.z - P.z) < 110) c = S;
      else for (let i = 0; i < 10 && !c; i++) {
        const a = Math.random() * TAU, r = 15 + Math.random() * 70, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r, w = waterAt(x, z);
        if (w || forestDensity(x, z) < 0.18) c = { x, z, y: w ? w.level : groundAt(x, z) };
      }
      if (c) { if (c !== S) { S.x = c.x; S.z = c.z; S.y = c.y ?? groundAt(c.x, c.z); } } else want = 0;
    }
    S.want = want; S.bats = want > 0.05 ? bats : S.bats;
    // how high: with the flies. Over a hatch, on the water; damp air, skimming; a settled day, well up
    S.low = Math.max(this.damp(), lvl > 0.1 && spots.length ? 1 : 0, bats ? 0.6 : 0);
    if (S.on > 0.5 && !bats && hyp(S.x - P.x, S.z - P.z) < 90 && day > 0.5) g.learn?.('swallows', { x: S.x, y: (S.y ?? groundAt(S.x, S.z)) + (S.h || 6) * 0.6, z: S.z });

    // -- the hawks: over the sunniest slope about, when there is lift
    const H = this.hk, lift = this.lift();
    H.want = under ? 0 : lift;
    if (lift > 0.25 && (H.on < 0.05 || hyp(H.x - P.x, H.z - P.z) > 700 || (H.re = (H.re || 0) - 1) < 0)) {
      H.re = 40;
      // (a slope the sun is square on, dry and open or thinly wooded, heats first)
      const L = G.uSunDirW.value, e = 12, score = (x, z) => {
        const sx = (groundAt(x + e, z) - groundAt(x - e, z)) / (2 * e), sz = (groundAt(x, z + e) - groundAt(x, z - e)) / (2 * e);
        const face = clamp((-sx * L.x - sz * L.z + L.y) / Math.sqrt(1 + sx * sx + sz * sz), 0, 1), sun = env.sunAt?.(x, z) ?? 1;
        return sun * sun * (0.4 + face) * (1.2 - forestDensity(x, z) * 0.4) * (waterAt(x, z) ? 0.3 : 1);
      };
      let bs = H.on > 0.3 ? score(H.x, H.z) * 1.2 : 0, bx = H.x, bz = H.z;
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * TAU, r = 120 + Math.random() * 380, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r, s = score(x, z);
        if (s > bs) { bs = s; bx = x; bz = z; }
      }
      if (H.on < 0.05) { H.x = bx; H.z = bz; } else { H.tx = bx; H.tz = bz; }
      H.gy = groundAt(bx, bz);
    }
    if (H.on > 0.6 && hyp(H.x - P.x, H.z - P.z) < 450) g.learn?.('thermal', { x: H.x, y: (H.y ?? (H.gy || 0) + 60), z: H.z });

    // -- the heron: a stand in slow shallow water, not too near
    const R = this.hr;
    if (R.state === 'none' && (R.t -= 1) <= 0 && !under && day > 0.25 && season !== 'winter' && (env.ice || 0) < 0.5) {
      R.t = 8;
      for (let i = 0; i < 14; i++) {
        let a = Math.random() * TAU, r = 80 + Math.random() * 160, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
        if (i < 4) { const q = g.creek.bedNear(x, z, 120); if (q && hyp(q.bx - P.x, q.bz - P.z) > 70) { x = q.bx + (Math.random() - 0.5) * 4; z = q.bz + (Math.random() - 0.5) * 4; } } // (where the trout are spawning, before anywhere)
        if (nearestWaterDist(x, z) > 6) continue;
        // walk in from here toward the water till it is ankle to knee deep and slow
        for (let s = 0; s < 8; s++) {
          const px = x + Math.cos(a + 2) * s * 1.5, pz = z + Math.sin(a + 2) * s * 1.5, w = waterAt(px, pz); if (!w) continue;
          const dep = w.level - groundAt(px, pz);
          if (dep > 0.08 && dep < 0.4 && (w.lake ? 0 : w.vel ?? w.speed - 0.5) < 0.6 && g.creek.thick(px, pz) > 0.3 + Math.random() * 0.4) { R.state = 'stand'; R.x = px; R.z = pz; R.y = w.level - dep; R.yaw = Math.random() * TAU; R.dx = w.fx || Math.cos(a); R.dz = w.fz || Math.sin(a); i = 99; break; }
        }
      }
    } else if (R.state === 'stand') {
      const d = hyp(R.x - P.x, R.z - P.z);
      if (d > 320 || day < 0.15 || under) R.state = 'none';
      else if (d < (g.player.crouch ? 30 : 58)) this.heronUp();
      else if (Math.random() < 0.012) g.creek.take(R.x, R.z, 1); // (it is not standing there for nothing)
      else if (d < 140) g.learn?.('heron', { x: R.x, y: R.y + 0.8, z: R.z });
    }

    // -- geese: a skein now and then in the weeks of passage, day or night (at night you only hear them)
    const Gs = this.gs, pas = this.passage();
    if (!Gs.on && pas && !under) {
      if ((Gs.next -= 1 / 1200) <= 0 && wx.storm < 0.3) this.skein(pas);
    }

    // -- butterflies: a meadow in flower with the sun on it
    let bfOn = 0;
    if (!under && day > 0.6 && wx.rain < 0.05 && wx.wind < 0.6 && env.valleyTemp > 13) {
      const bloom = Math.max(G.uBloom.value.x, G.uBloom.value.y, season === 'summer' ? 0.5 : 0), open = Math.max(openAt(P.x, P.z), fieldAt(P.x, P.z).f, forestDensity(P.x, P.z) < 0.12 ? 0.6 : 0);
      bfOn = bloom * smoothstep(0.15, 0.5, open) * (env.sunAt?.(P.x, P.z) ?? 1);
      // their flowers: spots in the grass round you, kept while you stay
      const pos = this.bfPos.array;
      if (bfOn > 0.05 && (!this.bfC || hyp(this.bfC.x - P.x, this.bfC.z - P.z) > 22)) {
        this.bfC = { x: P.x, z: P.z };
        for (let i = 0; i < BF; i++) { const a = Math.random() * TAU, r = 3 + Math.sqrt(Math.random()) * 30, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r; pos[i * 3] = x; pos[i * 3 + 1] = groundAt(x, z); pos[i * 3 + 2] = z; }
        this.bfPos.needsUpdate = true;
      }
    }
    this.bfWant = bfOn;
  }

  // small birds up out of the canopy at x, z, going the way the thing under them is going
  flush(x, z, dx, dz, by) {
    const g = this.game, P = g.player.pos, F = this.fl.find((f) => !f.on); if (!F) return false;
    F.on = true; F.t = 0; F.x = x; F.z = z; F.y = groundAt(x, z) + 19 + Math.random() * 6; F.dx = dx; F.dz = dz; F.by = by;
    F.cx = x; F.cz = z; F.h0 = Math.atan2(dx, dz); F.turn = (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.7); // (the bunch's own place and heading: it wheels one way, and back)
    const i0 = I_FL + this.fl.indexOf(F) * FN;
    for (let i = 0; i < FN; i++) { const b = this.b[i0 + i]; b.p.set(x + (Math.random() - 0.5) * 9, F.y - 8 - Math.random() * 6, z + (Math.random() - 0.5) * 9); b.v.set(dx, 1, dz); this.put(i0 + i, 'song'); b.r1 = Math.random(); b.r2 = Math.random(); }
    this.flushT = 14 + Math.random() * 20; this.flushes++; this.lastFlush = { x, z, by };
    const d = hyp(x - P.x, z - P.z);
    g.audio?.flutter?.(F, P);
    if (d < 90 && g.eco) g.eco.hush = Math.min(1, g.eco.hush + 0.5);   // (near enough that the woods round you go quiet with them)
    if (by !== 'you' && d < 420) g.learn?.('flush', { x, y: F.y, z });
    return true;
  }
  heronUp() {
    const g = this.game, P = g.player.pos, R = this.hr; if (R.state !== 'stand') return;
    R.state = 'fly'; R.t = 0;
    // off down the water, away from you
    let dx = R.dx, dz = R.dz; if ((R.x - P.x) * dx + (R.z - P.z) * dz < 0) { dx = -dx; dz = -dz; }
    const l = hyp(dx, dz) || 1; R.dx = dx / l; R.dz = dz / l;
    const b = this.b[I_HR]; b.p.set(R.x, R.y + 0.9, R.z); b.v.set(R.dx, 0.5, R.dz); this.put(I_HR, 'heron');
    g.audio?.croak?.(R, P); g.learn?.('heron');
  }
  // a skein over: pas 1 southbound, -1 northbound (world +z is south), along the valley, over the river nearest you
  skein(pas) {
    const g = this.game, P = g.player.pos, Gs = this.gs, V = this.valley;
    let dx = V.x, dz = V.z; if (Math.abs(dz) < 0.15 ? dx * pas < 0 : dz * pas < 0) { dx = -dx; dz = -dz; }
    let rx = P.x, rz = P.z, bd = 1e9;
    if (this.river) for (let i = 0; i < this.river.length; i += 4) { const p = this.river[i], d = hyp(p.x - P.x, p.z - P.z); if (d < bd) { bd = d; rx = p.x; rz = p.z; } }
    // (if the river is a long way off they pass between it and you: seen from anywhere, but pointing true)
    if (bd > 250) { const k = 250 / bd; rx = P.x + (rx - P.x) * k; rz = P.z + (rz - P.z) * k; }
    Gs.on = true; Gs.t = 0; Gs.dx = dx; Gs.dz = dz; Gs.south = pas > 0;
    Gs.x = rx - dx * 1300; Gs.z = rz - dz * 1300; Gs.y = Math.max(W.hi + 30, groundAt(P.x, P.z) + 180); Gs.honk = 0;
    for (let i = 0; i < GS; i++) { this.b[I_GS + i].p.set(Gs.x, Gs.y, Gs.z); this.b[I_GS + i].v.set(dx, 0, dz); this.put(I_GS + i, 'goose'); }
    Gs.next = 0.05 + Math.random() * 0.22;   // (days till the next)
  }
  put(i, kind) {
    const b = this.b[i], K = KIND[kind], a = this.aK.array;
    b.kind = kind; b.on = 1; a[i * 4] = K[1] * (0.9 + Math.random() * 0.2); a[i * 4 + 1] = K[2]; a[i * 4 + 2] = K[3]; a[i * 4 + 3] = Math.random() * 40;
    this.aR.array[i] = K[0] * K[5]; this.aR.needsUpdate = true;
    this.aK.needsUpdate = true; this.mesh.setColorAt(i, _c.setHex(K[4]).multiplyScalar(0.8 + Math.random() * 0.4)); this.mesh.instanceColor.needsUpdate = true;
  }
  off(i) { const b = this.b[i]; if (!b.on) return; b.on = 0; b.kind = null; this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); }

  // a bird flown toward where it should be (tx, ty, tz) with a turn of speed k, then drawn
  fly(i, tx, ty, tz, k, dt, cam, show = 1) {
    const b = this.b[i], K = KIND[b.kind];
    const ax = (tx - b.p.x) * k - b.v.x * 1.6 * Math.sqrt(k), ay = (ty - b.p.y) * k - b.v.y * 1.6 * Math.sqrt(k), az = (tz - b.p.z) * k - b.v.z * 1.6 * Math.sqrt(k);
    b.v.x += ax * dt; b.v.y += ay * dt; b.v.z += az * dt; b.p.addScaledVector(b.v, dt);
    const yaw = Math.atan2(b.v.x, b.v.z); let dy = yaw - b.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); b.yaw = yaw;
    b.bank += (clamp(-dy / Math.max(dt, 1e-3) * 0.45, -1, 1) - b.bank) * Math.min(1, dt * 4);
    const sp = hyp(b.v.x, b.v.z), s = K[0] * show;
    _e.set(clamp(-b.v.y / (sp + 0.5), -0.7, 0.7), yaw, b.bank); _q.setFromEuler(_e); _s.set(s, s, s);
    this.mesh.setMatrixAt(i, _m.compose(b.p, _q, _s));
  }

  update(dt) {
    const g = this.game, P = g.player.pos, env = g.env, cam = g.camera.position, t = G.uTime.value;
    if (!this.river && W.rivers) this.init();
    if (this.hold) return;   // (tools: everything stopped in the air for a photograph)
    this.flushT -= dt;
    const sp = hyp(P.x - (this.lx ?? P.x), P.z - (this.lz ?? P.z)) / Math.max(dt, 1e-3); this.lx = P.x; this.lz = P.z;
    this.walk = sp > 3.2 && sp < 30 ? this.walk + sp * dt : Math.max(0, this.walk - dt * 4);
    if ((this.tk -= dt) <= 0) { this.tk = 1; this.decide(); }
    const night = 1 - env.dayFactor;

    // flushes: up and out in a loose bunch, over the tops, and down into the trees again further on
    for (let f = 0; f < NF; f++) {
      const F = this.fl[f]; if (!F.on) continue;
      F.t += dt;
      const i0 = I_FL + f * FN, life = 10;
      // the bunch: one place and one heading for all of them, swinging round and back as it goes, each bird
      // holding its own station in it (and a little late off the branch)
      const hd = F.h0 + F.turn * Math.sin(Math.min(F.t, 8) * 0.55) * 1.1, hx = Math.sin(hd), hz = Math.cos(hd);
      F.cx += hx * 10.5 * dt; F.cz += hz * 10.5 * dt;
      const cy = F.y + 21 * (1 - Math.exp(-F.t * 1.1)) + Math.sin(F.t * 1.7) * 1.5 - Math.max(0, F.t - 6.5) * 9; // (well clear of the tops, where they can be seen)
      // (seen from far off the bunch is drawn looser, as each bird is drawn larger: so it is still so many birds)
      const wide = clamp(hyp(F.cx - cam.x, F.cz - cam.z) / 55, 1, 4);
      for (let i = 0; i < FN; i++) {
        const b = this.b[i0 + i], go = F.t - b.r1 * 0.5, lat = (b.r2 - 0.5) * 15 * wide, back = (b.r1 * 15 - 5) * wide, up = ((i * 0.37) % 1 - 0.5) * 6 * Math.sqrt(wide) + Math.sin(F.t * 2.6 + i * 1.9) * 0.5;
        this.fly(i0 + i, F.cx - hx * back - hz * lat, cy + up, F.cz - hz * back + hx * lat, 6, dt, cam, go > 0 ? 1 : 0);
      }
      if (F.t > life) { F.on = false; for (let i = 0; i < FN; i++) this.off(i0 + i); }
    }

    // swallows and bats: figures over their ground, each its own
    const S = this.sw;
    S.on += ((S.want || 0) - S.on) * Math.min(1, dt * 0.4);
    {
      const kind = S.bats ? 'bat' : 'swallow', n = S.on > 0.04 ? Math.max(2, Math.round(S.on * SW)) : 0;
      S.h += ((S.low > 0.5 ? 1.6 : S.low > 0.1 ? 5 : 22) - S.h) * Math.min(1, dt * 0.3);
      for (let i = 0; i < SW; i++) {
        const b = this.b[I_SW + i];
        if (i >= n) { this.off(I_SW + i); continue; }
        if (b.kind !== kind) { this.put(I_SW + i, kind); if (b.p.y < -500) b.p.set(S.x + i, S.y + S.h, S.z - i); }
        const w = (S.bats ? 0.9 : 0.62) * (0.8 + (i % 3) * 0.2) * (i % 2 ? 1 : -1), a = t * w + i * 2.1, r = (S.bats ? 7 : 12) + (i % 4) * (S.bats ? 3 : 6);
        let tx = S.x + Math.cos(a) * r * (1 + 0.45 * Math.sin(a * 2.3 + i)), tz = S.z + Math.sin(a) * r * (1 + 0.45 * Math.cos(a * 1.7 + i));
        let ty = S.y + 0.5 + S.h * (0.55 + 0.45 * Math.sin(a * 1.3 + i * 1.7));
        // (a bat's flight is all corners)
        if (S.bats) { tx += Math.sin(t * 5.3 + i * 9) * 2.2; tz += Math.cos(t * 4.7 + i * 5) * 2.2; ty += 1.5 + Math.sin(t * 6.1 + i * 3) * 1.2; }
        ty = Math.max(ty, groundAt(tx, tz) + 0.5);
        this.fly(I_SW + i, tx, ty, tz, S.bats ? 9 : 7, dt, cam);
      }
      if (n && !S.bats && (S.tw = (S.tw || 4) - dt) < 0 && hyp(S.x - P.x, S.z - P.z) < 70) { S.tw = 5 + Math.random() * 9; g.audio?.twitter?.(S, P); }
    }

    // hawks: wide slow rings, drifting with the wind, higher as the day's lift builds
    const H = this.hk;
    H.on += ((H.want > 0.25 ? 1 : 0) - H.on) * Math.min(1, dt * (H.want > 0.25 ? 0.25 : 0.08));
    if (H.on > 0.03) {
      if (H.tx != null) { H.x += (H.tx - H.x) * Math.min(1, dt * 0.04); H.z += (H.tz - H.z) * Math.min(1, dt * 0.04); }
      H.a += dt * 0.19; H.h += ((70 + 110 * (H.want || 0)) * H.on - H.h) * Math.min(1, dt * 0.08);
      const gy = H.gy ?? groundAt(H.x, H.z);
      for (let i = 0; i < HK; i++) {
        const b = this.b[I_HK + i];
        if (b.kind !== 'hawk') { this.put(I_HK + i, 'hawk'); b.p.set(H.x + 30, gy + 20, H.z); }
        const a = H.a + i * 2.6, r = 34 + i * 16;
        this.fly(I_HK + i, H.x + Math.cos(a) * r, gy + Math.max(14, H.h) + i * 22, H.z + Math.sin(a) * r, 0.6, dt, cam, clamp(H.on * 3, 0, 1));
      }
      if ((H.cry -= dt) < 0 && H.on > 0.6) { H.cry = 50 + Math.random() * 120; _t.set(H.x, gy + H.h, H.z); if (_t.distanceTo(P) < 500) g.audio?.keer?.(_t, P); }
    } else for (let i = 0; i < HK; i++) this.off(I_HK + i);

    // the heron: at its stand, or rowing off down the creek
    const R = this.hr, HM = this.heronMesh;
    HM.visible = R.state === 'stand';
    if (R.state === 'stand') {
      // (stock still, then a slow step and a turn of the head)
      HM.position.set(R.x, R.y, R.z); HM.rotation.y = R.yaw + Math.sin(t * 0.13) * 0.5 + Math.sin(t * 0.031) * 1.2;
    } else if (R.state === 'fly') {
      R.t += dt;
      const fx = R.x + R.dx * (4 + R.t * 9.5), fz = R.z + R.dz * (4 + R.t * 9.5);
      this.fly(I_HR, fx, Math.max(R.y + 1.5 + R.t * 1.4, groundAt(fx, fz) + 4), fz, 1.6, dt, cam);
      if (R.t > 26) { this.off(I_HR); R.state = 'none'; R.t = 40; }
    }

    // geese: the leader on the line, the rest stepped back and out on either hand, the arms of the V uneven
    const Gs = this.gs;
    if (Gs.on) {
      Gs.t += dt;
      const lx = Gs.x + Gs.dx * Gs.t * 17, lz = Gs.z + Gs.dz * Gs.t * 17, vis = night > 0.9 ? 0 : 1;
      for (let i = 0; i < GS; i++) {
        const rank = Math.ceil(i / 2) + (i > 8 && i % 2 ? 2 : 0), side = i === 0 ? 0 : i % 2 ? 1 : -1;
        const back = rank * 9, out = side * rank * 7 + Math.sin(t * 0.3 + i) * 0.8;
        this.fly(I_GS + i, lx - Gs.dx * back - Gs.dz * out, Gs.y + Math.sin(t * 0.4 + i * 0.7) * 0.8, lz - Gs.dz * back + Gs.dx * out, 2.5, dt, cam, vis);
      }
      const d = hyp(lx - P.x, lz - P.z);
      if ((Gs.honk -= dt) < 0 && d < 1100) { Gs.honk = 1.2 + Math.random() * 2.6; _t.set(lx, Gs.y, lz); g.audio?.honk?.(_t, P); }
      if (d < 650) g.learn?.('geese', { x: lx, y: Gs.y, z: lz });
      if (Gs.t * 17 > 2700) { Gs.on = false; for (let i = 0; i < GS; i++) this.off(I_GS + i); }
    }

    // butterflies
    this.bfU.uOn.value += ((this.bfWant || 0) - this.bfU.uOn.value) * Math.min(1, dt * 0.3);
    this.bfU.uPx.value = (g.renderer.getPixelRatio?.() || 1) * (g.renderer.domElement.height / 720);
    this.bf.visible = this.bfU.uOn.value > 0.02;
    if (this.bf.visible && this.bfU.uOn.value > 0.5) g.learn?.('butterflies');

    this.mesh.visible = !(env.underground);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  // what is up, in a line (F4 inspector, tools)
  report() {
    const n = (i0, c) => { let k = 0; for (let i = i0; i < i0 + c; i++) k += this.b[i].on; return k; };
    const S = this.sw, H = this.hk, Gs = this.gs, R = this.hr;
    return {
      flushes: this.flushes, flying: n(I_FL, NF * FN), lastFlush: this.lastFlush || null,
      swallows: S.bats ? 0 : n(I_SW, SW), bats: S.bats ? n(I_SW, SW) : 0, swallowH: +S.h.toFixed(1), low: +S.low.toFixed(2),
      hawks: n(I_HK, HK), hawkH: +H.h.toFixed(0), lift: +this.lift().toFixed(2), hawkAt: H.on > 0.03 ? [Math.round(H.x), Math.round(H.z)] : null,
      geese: Gs.on ? n(I_GS, GS) : 0, south: Gs.south, heading: Gs.on ? [+Gs.dx.toFixed(2), +Gs.dz.toFixed(2)] : null, passage: this.passage(),
      heron: R.state, heronAt: R.state !== 'none' ? [Math.round(R.x), Math.round(R.z)] : null, butterflies: +this.bfU.uOn.value.toFixed(2),
    };
  }
  toJSON() { return { goose: +this.gs.next.toFixed(3) }; }
  fromJSON(d) { if (d && d.goose != null) this.gs.next = d.goose; }
}
