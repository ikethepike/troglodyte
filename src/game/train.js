// The railroad runs. Two trains a day over the line (up the big river, or just in over one edge of the country and out again), one each way: an old ten-wheeler, two
// boxcars and a coach, one in the middle of the morning and one after supper with the headlamp lit. It is on
// the track whether you are there or not: you hear it blow for the grade crossings two hollows over, and see the
// smoke lie along the river. At the flag stop it goes by, unless the flag is out. If it is, and you are there,
// it stands three-quarters of a minute, and you can climb on.
//   Where a hillside has come down across the track nothing gets by. A train from the open side still comes as
// far as it can, the depot or the foot of the slide, stands, and backs out the way it came; you can get on it
// wherever it stands.
import * as THREE from 'three';
import { W, groundAt, sample } from '../world/worldgen.js';
import { M, prep, merge } from '../world/geometries.js';
import { MATS } from '../render/materials.js';
import { G } from '../render/materials.js';
import { DAY_SECONDS } from '../render/environment.js';
import { clamp, lerp } from '../util/noise.js';

const PULL = 0.35, BRAKE = 0.6, OFF = 900, DWELL = 45, RAIL = 0.27, NP = 110, PUFF = 26; // (m/s, m/s²; how far out beyond the map it is first heard)
// the timetable: when each is at the flag stop (of a day). Which goes up and which down is for the line to say (init):
// there is one track, and the first has to be off it before the second comes on.
const TABLE = [{ at: 10.4 / 24, dir: 1, says: 'the morning train, a little after ten' }, { at: 20.7 / 24, dir: -1, says: 'the night train, about a quarter to nine' }];
const CARS = [{ at: 5.5, half: 3.2 }, { at: 14.4, half: 2.2 }, { at: 24.2, half: 3.8 }, { at: 35.8, half: 3.8 }, { at: 49.2, half: 5 }], LEN = 57, COACH = 49.2; // (behind the pilot; half the distance between its trucks)

export class Train {
  constructor(game) {
    this.game = game; this.run = null; this.flagged = false; this.blocks = []; this.slidN = -1; this.S = [0]; this.len = 0; this.sD = 0; this.crossS = []; this.next = null; this.cruise = 14; this.puffT = 0; this.pi = 0; this.roll = 0; this.chuffAt = 0; this.shown = false;
    const s = game.scene, add = (m) => { m.visible = false; s.add(m); return m; };
    const E = engine(); this.cars = [add(E.g), add(new THREE.Mesh(tender(), MATS.build)), add(new THREE.Mesh(boxcar([0.42, 0.17, 0.11]), MATS.build)), add(new THREE.Mesh(boxcar([0.36, 0.2, 0.13]), MATS.build)), add(coach())];
    this.cars.forEach((c) => c.traverse((o) => { if (o.isMesh) o.castShadow = true; })); this.E = E; this.panes = this.cars[4].userData.panes;
    // the lamp: seen from a long way down the line, and lighting the track when it is close
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'), gr = c.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,244,214,1)'); gr.addColorStop(0.18, 'rgba(255,222,160,.75)'); gr.addColorStop(1, 'rgba(255,190,110,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
    this.glow = add(new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })));
    this.lamp = { pos: new THREE.Vector3(0, -500, 0), color: new THREE.Color(1, 0.85, 0.6), intensity: 0, flicker: 0.02, range: 60 };
    // smoke: each puff let go where the stack was, and left there to rise, spread and drift off down the wind
    const g = new THREE.BufferGeometry(); this.pp = new THREE.BufferAttribute(new Float32Array(NP * 3).fill(-900), 3); this.pt = new THREE.BufferAttribute(new Float32Array(NP * 2).fill(-999), 2); g.setAttribute('position', this.pp); g.setAttribute('aT', this.pt);
    this.smoke = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { uPx: this.px = { value: 540 }, uTime: G.uTime, uWind: G.uWind, uAmb: G.uAmb }, transparent: true, depthWrite: false,
      vertexShader: `attribute vec2 aT; uniform float uTime; uniform float uPx; uniform vec2 uWind; varying float vA; varying float vW;
void main(){ float a = (uTime - aT.x) / ${PUFF.toFixed(1)}; vec3 p = position; vA = 0.0; vW = aT.y;
  if (a < 0.0 || a > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float r = 1.0 - exp(-a * 5.0); p.y += r * 9.0 + a * 5.0; p.xz += uWind * a * 26.0 + vec2(sin(aT.x * 7.0), cos(aT.x * 11.0)) * a * 3.0;
  vA = (1.0 - a) * (1.0 - a) * smoothstep(0.0, 0.015, a); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(0.55 * uPx, (1.3 + r * 3.4 + a * 7.0) * uPx * 0.71 / max(1.0, -mv.z)); }`,
      fragmentShader: `varying float vA; varying float vW; uniform float uAmb;
void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = (1.0 - smoothstep(0.12, 0.5, d)) * vA * 0.62; gl_FragColor = vec4(mix(vec3(0.2, 0.19, 0.18), vec3(0.72, 0.7, 0.67), vW) * max(min(uAmb, 1.0), 0.02) * a, a); }`, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.smoke.frustumCulled = false; s.add(this.smoke);
    this.io = { x: 0, y: -900, z: 0, r: 2.6, kind: 'board', label: 'Climb aboard' }; this.ioIn = false;
  }

  init() {
    const g = this.game, R = W.rail; this.stand(false); this.run = null; this.flagged = false; this.slidN = -1; this.blocks = []; this.hide();
    if (!R || R.length < 3) { this.len = 0; return; }
    this.S = [0]; for (let i = 1; i < R.length; i++) this.S.push(this.S[i - 1] + Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z)); this.len = this.S.at(-1);
    const T = W.sites.find((q) => q.kind === 'town'); let bd = 1e9; this.flag = null;
    if (T) { g.interactables.query(T.x, T.z, 60, (o) => { if (o.kind === 'flag') this.flag = o; }); const at = this.flag || T; R.forEach((p, i) => { const d = Math.hypot(p.x - at.x, p.z - at.z); if (d < bd) { bd = d; this.sD = this.S[i]; } }); }
    if (!g.lightSources.includes(this.lamp)) g.lightSources.push(this.lamp);
    // what it blows for: the depot, the tunnels, every road over the line
    this.crossS = [this.sD]; for (const t of W.tunnels || []) this.crossS.push(this.S[t.i0], this.S[t.i1]);
    for (const L of W.roads || []) for (let i = 0; i < L.length; i += 2) for (let k = 0; k < R.length; k += 2) if (Math.abs(R[k].x - L[i].x) < 7 && Math.abs(R[k].z - L[i].z) < 7) this.crossS.push(this.S[k]);
    this.crossS = this.crossS.sort((a, b) => a - b).filter((v, i, L) => !i || v - L[i - 1] > 150);
    // (the long haul, out to the far end and back in from it, goes in the night: thirteen hours between them, not ten)
    const near = this.sD < this.len / 2; TABLE[0].dir = near ? -1 : 1; TABLE[1].dir = -TABLE[0].dir; this.cruise = clamp((2 * Math.max(this.sD, this.len - this.sD) + OFF * 1.5 + 120) / 620, 13.5, 20); // (m/s)
    this.next = this.after(g.absTime());
  }
  // a point s metres along the line (carried straight on past the edge of the map)
  at(s, o = {}) {
    const R = W.rail, S = this.S; let lo = 0, hi = R.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S[m] <= s) lo = m; else hi = m - 1; }
    const a = R[lo], b = R[lo + 1], L = S[lo + 1] - S[lo] || 1, f = (s - S[lo]) / L; o.x = a.x + (b.x - a.x) * f; o.z = a.z + (b.z - a.z) * f; o.h = a.h + (b.h - a.h) * clamp(f, 0, 1); return o;
  }
  // ---- the timetable: when a train has to have set out to be at the stop on time
  lead(dir) { return ((dir > 0 ? this.sD : this.len - this.sD) + OFF) / this.cruise / DAY_SECONDS; }
  after(now) {
    let best = null; for (let d = Math.floor(now) - 1; d < now + 3; d++) for (const T of TABLE) { const go = d + T.at - this.lead(T.dir); if (go > now && (!best || go < best.go)) best = { go, due: d + T.at, T }; }
    return best;
  }
  // which is the next at the stop, and how long (days)
  due() { const now = this.game.absTime(), r = this.run; if (r && !r.done && !r.back && (r.dir > 0 ? r.s < this.sD : r.s > this.sD)) return { T: r.T, in: Math.max(0, Math.abs(this.sD - r.s) / this.cruise / DAY_SECONDS) }; return this.next ? { T: this.next.T, in: Math.max(0, this.next.due - now) } : null; }

  // where the hill lies over the track
  survey() {
    const n = this.game.slides?.gone?.length || 0, ev = !!this.game.slides?.ev; if (ev || n === this.slidN) return; this.slidN = n; this.blocks = []; const o = {}; if (!n) return;
    W.rail.forEach((p, i) => { if (p.tun) return; sample(p.x, p.z, o); if (o.slide > 0.3 && groundAt(p.x, p.z) - p.h > 0.5) this.blocks.push(this.S[i]); });
    if (this.run) this.turn(this.run);
  }
  // how far a run can go: to the far end; or, with the track buried ahead, to the stop or the foot of the slide, and back
  turn(r) {
    r.turn = null; const ahead = this.blocks.filter((b) => (b - r.s) * r.dir > 5).sort((a, b) => (a - b) * r.dir)[0]; if (ahead === undefined || r.back) return;
    const at = this.sD + r.dir * COACH; r.turn = (ahead - r.dir * 30 - at) * r.dir > 0 && (at - r.s) * r.dir > 0 ? at : ahead - r.dir * 45;
  }

  update(dt) {
    const g = this.game; if (!this.len) return null; this.survey(); const now = g.absTime(); let woke = null;
    if (!this.run && this.next && now >= this.next.go) { const T = this.next.T; this.run = { T, dir: T.dir, s: T.dir > 0 ? -OFF : this.len + OFF, v: this.cruise, back: false, t: 0, blew: [], stopped: false, done: false, turn: null }; this.turn(this.run); this.next = this.after(now); }
    if (this.run) woke = this.go(this.run, dt);
    if (!g.sleeping) this.show(dt); else if (this.shown) this.hide();
    return woke;
  }
  go(r, dt) {
    const g = this.game, P = g.player.pos, dir = r.back ? -r.dir : r.dir; let woke = null;
    if (r.stopped) { // standing
      r.t += dt; const near = Math.hypot(P.x - this.io.x, P.z - this.io.z) < 60; if (r.t < DWELL + (near ? 25 : 0)) return null;
      r.stopped = false; this.stand(false); r.t = 0; if (r.turn !== null) { r.back = true; r.turn = null; } this.blow(r, r.back ? 'sss' : 'll'); r.passed = true; return null;
    }
    // where it means to stop: the flag, if it is out and there is room to pull up; or the end of what it can run
    const stop = this.sD + r.dir * COACH; let to = r.turn;
    if (this.flagged && !r.back && !r.passed && to === null) { const d = (stop - r.s) * r.dir; if (r.hold || d > r.v * r.v / (2 * BRAKE) - 2) { if (!r.hold && d < 420) { r.hold = true; this.blow(r, 'ss'); } if (d > -1) to = stop; } }
    let want = r.back ? 6 : this.cruise; if (to !== null) want = Math.min(want, Math.sqrt(Math.max(0, 2 * BRAKE * (to - r.s) * r.dir)) + 0.15);
    r.v += clamp(want - r.v, -BRAKE * 2.5 * dt, PULL * dt); r.pull = want > r.v + 0.05 ? 1 : 0.35; let ds = r.v * dt; const left = to !== null ? (to - r.s) * r.dir : 1e9;
    if (ds >= left - 0.05) { ds = Math.max(0, left); r.s += ds * dir; r.v = 0; r.stopped = true; r.t = 0; this.stand(true); const d = Math.hypot(P.x - this.io.x, P.z - this.io.z);
      if (d < 260) { if (g.sleeping) woke = 'The whistle wakes you. There is a train standing on the line.'; else g.toast('The train grinds in and stands there breathing. The brakeman swings down and looks at you.'); } return woke; }
    const s0 = r.s; r.s += ds * dir;
    if (!r.back) for (const c of this.crossS) { const q = c - r.dir * 240; if ((q - s0) * r.dir >= 0 && (q - r.s) * r.dir < 0) this.blow(r, 'llsl'); }
    if (r.dir * dir > 0 ? (r.s - (r.dir > 0 ? this.len + LEN : -LEN)) * r.dir > OFF * 0.3 : (r.s - (r.dir > 0 ? -OFF * 0.5 : this.len + OFF * 0.5)) * r.dir < 0) { this.run = null; this.hide(); }
    return null;
  }
  // l: long, s: short. It comes back off the far wall of the valley a second or two after.
  blow(r, how) {
    const g = this.game; this.last = how; if (g.sleeping) return; const q = this.at(r.s, this.q1 ||= {}); q.y = q.h; const P = g.player.pos, d = Math.hypot(q.x - P.x, q.z - P.z);
    if (d < 6500 && !g.inCave) { g.audio.steamWhistle(q, P, how); g.learn('whistle'); } // (a steam whistle carries the length of the country, faint at the end of it: it is what you are told to listen for)
  }
  // drawn up: somewhere to climb on, on both sides of the coach
  stand(on) {
    const g = this.game; if (this.ioIn) { g.interactables.remove(this.io); this.ioIn = false; }
    if (on && this.run) { const q = this.at(this.run.s - this.run.dir * COACH, {}); this.io.x = q.x; this.io.z = q.z; this.io.y = q.h + 1.5; g.interactables.insert(this.io); this.ioIn = true; }
    if (this.flag) this.flag.label = on ? '' : this.flagged ? 'Look down the line' : 'Flag down the train';
  }
  // the flag at the depot
  putOut() {
    const g = this.game, had = this.flagged; this.flagged = true; if (this.flag) this.flag.label = 'Look down the line'; const D = this.due(); if (!D) return;
    const h = D.in * 24, r = this.run, by = r && !r.back && !r.stopped && !r.passed && (this.sD + r.dir * COACH - r.s) * r.dir < r.v * r.v / (2 * BRAKE) && Math.abs(r.s - this.sD) < 160;
    const when = h < 0.4 ? 'any minute now' : h < 1.2 ? 'in about an hour' : `in ${Math.round(h)} hours`;
    g.toast(by ? 'Too late for this one: she is going too fast to stop. The flag is out for the next.' : `${had ? 'The flag is out.' : 'You hang the flag out where they will see it.'} The board says ${D.T.says}: ${when}.${this.blocks.length ? ' Somebody has chalked under it: SLIDE ON THE LINE. TRAINS WORK TO THIS END ONLY.' : ''}`);
    if (this.blocks.length) g.learn('slideline');
  }
  board() { const g = this.game; if (!this.run?.stopped) return; if (g.won) { g.toast('The brakeman holds out a hand. You shake your head, and he shrugs, and waves the lantern.'); this.run.t = 1e3; return; } this.flagged = false; this.run.t = DWELL - 4; g.win(); }

  // ---- what there is to see
  hide() { this.shown = false; for (const c of this.cars) c.visible = false; this.glow.visible = false; this.lamp.intensity = 0; this.lamp.pos.y = -500; }
  show(dt) {
    const g = this.game, r = this.run, P = g.player, night = 1 - g.env.dayFactor; if (!r) { if (this.shown) this.hide(); return; } this.shown = true;
    const A = this.a1 ||= {}, B = this.b1 ||= {}, dir = r.dir, mv = r.back ? -1 : 1;
    CARS.forEach((c, i) => {
      const m = this.cars[i], s = r.s - dir * c.at; if (s < 4 || s > this.len - 4) { m.visible = false; return; }
      this.at(s + dir * c.half, A); this.at(s - dir * c.half, B); m.visible = true; m.position.set((A.x + B.x) / 2, (A.h + B.h) / 2 + RAIL, (A.z + B.z) / 2); m.rotation.set(-Math.atan2(A.h - B.h, c.half * 2), Math.atan2(A.x - B.x, A.z - B.z), 0, 'YXZ');
      // you, and it
      const dx = P.pos.x - m.position.x, dz = P.pos.z - m.position.z, sn = Math.sin(m.rotation.y), cs = Math.cos(m.rotation.y), al = dx * sn + dz * cs, ac = dx * cs - dz * sn, half = c.half + (i === 4 ? 2.6 : 1.8);
      if (!g.fly && Math.abs(al) < half && Math.abs(ac) < 1.75 && Math.abs(P.pos.y - m.position.y) < 3) { const w = (ac < 0 ? -1 : 1) * 1.8 - ac; P.pos.x += cs * w; P.pos.z -= sn * w; if (r.v > 1.5 && !(this.hitT > g.time)) { this.hitT = g.time + 3; P.hurt(r.v * 9, 'train'); g.toast('The engine hits you.'); } }
    });
    this.panes.color.setRGB(...(night > 0.5 ? [1.0, 0.72, 0.36] : [0.09, 0.1, 0.11]));
    // the drivers and the rods
    this.roll += r.v * dt * mv / 0.78; for (const w of this.E.wheels) w.rotation.x = this.roll; this.E.rods.forEach((q, i) => { const a = this.roll + i * Math.PI / 2; q.position.set(0, 0.8 - Math.cos(a) * 0.26 + 0, -Math.sin(a) * 0.26); });
    const f = this.at(r.s, this.f1 ||= {}), k = this.at(r.s - dir * 8, this.k1 ||= {}), ux = (f.x - k.x) / 8, uz = (f.z - k.z) / 8, on = r.s > 0 && r.s < this.len, dP = Math.hypot(P.pos.x - f.x, P.pos.z - f.z), facing = ((P.pos.x - f.x) * ux + (P.pos.z - f.z) * uz) / (dP || 1);
    this.glow.visible = on && night > 0.3 && facing > 0.05; if (this.glow.visible) { this.glow.position.set(f.x + ux * 0.3, f.h + 3.7, f.z + uz * 0.3); this.glow.scale.setScalar((1.6 + Math.min(9, dP * 0.02)) * clamp(facing * 2, 0.3, 1)); this.glow.material.opacity = night; }
    this.lamp.intensity = on && night > 0.3 ? 60 : 0; this.lamp.pos.set(f.x + ux * 5, on ? f.h + 2.6 : -500, f.z + uz * 5);
    // smoke, and the beat of the exhaust: four to a turn of the drivers
    this.px.value = g.renderer.domElement.height; this.puffT -= dt; if (on && this.puffT <= 0) { this.puffT = r.stopped ? 0.9 : 0.24; this.at(r.s - dir * 2.1, A); if (!A.tun) { const i = this.pi = (this.pi + 1) % NP; this.pp.setXYZ(i, A.x, A.h + 4.7, A.z); this.pt.setXY(i, G.uTime.value, r.stopped ? 0.9 : r.pull === 1 ? 0.15 : 0.6); this.pp.needsUpdate = this.pt.needsUpdate = true; } }
    if (dP < 420 && r.v > 0.3 && !g.inCave) { this.chuffAt -= r.v * dt; if (this.chuffAt <= 0) { this.chuffAt = r.v > 7 ? 2.45 : 1.22; f.y = f.h; g.audio.chuff(f, P.pos, r.pull ?? 0.4); } if ((this.spookT = (this.spookT || 0) - dt) <= 0) { this.spookT = 1; g.hunters?.spook(f.x, f.z, 90); g.fauna?.alarm(f.x, f.z, { x: f.x, y: f.h, z: f.z, pos: null }); if (dP < 160) g.learn('train', { x: f.x, y: f.h + 2, z: f.z }); } }
    // you on the track in front of it
    if (!r.stopped && !r.back && dP < 190 && dP > 6 && facing > 0.9 && !(this.warnT > g.time)) { const c = Math.abs((P.pos.x - f.x) * uz - (P.pos.z - f.z) * ux); if (c < 2.4 && Math.abs(P.pos.y - f.h) < 3) { this.warnT = g.time + 4; this.blow(r, 'ssss'); } }
  }

  toJSON() { const r = this.run; return { f: this.flagged, r: r && { ...r, T: TABLE.indexOf(r.T) } }; }
  fromJSON(d) {
    this.stand(false); this.hide(); this.run = null; this.flagged = !!d?.f; this.slidN = -1; if (!this.len) return; this.next = this.after(this.game.absTime());
    if (d?.r) { this.run = { ...d.r, T: TABLE[d.r.T] }; } this.survey(); this.stand(!!this.run?.stopped);
  }
}

// ---- the rolling stock: +z is forward, y 0 the top of the rail
const BLK = [0.07, 0.07, 0.075], IRN = [0.16, 0.16, 0.17], RUST = [0.24, 0.17, 0.13], BRS = [0.62, 0.45, 0.18], DUST = [0.3, 0.27, 0.24], CREAM = [0.72, 0.66, 0.5];
const box = (w, h, d, x, y, z, c, rx = 0, ry = 0, rz = 0) => prep(new THREE.BoxGeometry(w, h, d), c, M(x, y, z, rx, ry, rz), 0.1);
const cyl = (r0, r1, h, x, y, z, c, rx = 0, rz = 0, n = 14) => prep(new THREE.CylinderGeometry(r0, r1, h, n), c, M(x, y, z, rx, 0, rz), 0.08);
const wheel = (r, x, y, z, c = IRN) => cyl(r, r, 0.12, x, y, z, c, 0, Math.PI / 2, 16);
function truck(P, z, r = 0.42, w = 0.72) { for (const dz of [-0.85, 0.85]) { for (const s of [-1, 1]) P.push(wheel(r, s * w, r, z + dz)); P.push(cyl(0.06, 0.06, 1.5, 0, r, z + dz, IRN, 0, Math.PI / 2, 6)); } for (const s of [-1, 1]) P.push(box(0.1, 0.24, 2.3, s * 0.88, r + 0.08, z, BLK)); }
function engine() {
  const g = new THREE.Group(), P = [];
  // (the pilot's face is 5.5 m ahead of the middle)
  P.push(cyl(0.78, 0.78, 5.0, 0, 2.35, 1.3, BLK, Math.PI / 2), cyl(0.84, 0.84, 1.3, 0, 2.38, 4.1, IRN, Math.PI / 2), cyl(0.7, 0.7, 0.08, 0, 2.38, 4.8, BLK, Math.PI / 2), cyl(0.82, 0.9, 1.5, 0, 2.4, -1.7, BLK, Math.PI / 2));
  for (const z of [0, 1.4, 2.8]) P.push(cyl(0.8, 0.8, 0.07, 0, 2.35, z, BRS, Math.PI / 2));
  P.push(cyl(0.3, 0.22, 1.1, 0, 3.65, 4.1, BLK), cyl(0.36, 0.3, 0.16, 0, 4.24, 4.1, IRN), cyl(0.3, 0.36, 0.6, 0, 3.3, 2.1, BLK), cyl(0.34, 0.4, 0.7, 0, 3.35, 0.2, BRS), cyl(0.05, 0.05, 0.34, 0.12, 3.8, -0.8, BRS), box(0.34, 0.28, 0.06, 0, 3.2, 1.2, BRS));
  P.push(box(0.42, 0.46, 0.4, 0, 3.42, 4.95, BLK), cyl(0.17, 0.17, 0.05, 0, 3.42, 5.17, [0.95, 0.9, 0.7], Math.PI / 2));
  // the cab
  P.push(box(2.7, 0.12, 2.4, 0, 3.92, -3.7, RUST), box(2.5, 1.1, 0.1, 0, 1.9, -2.6, BLK)); for (const s of [-1, 1]) P.push(box(0.08, 1.15, 2.2, s * 1.25, 2.0, -3.7, BLK), box(0.08, 0.36, 2.2, s * 1.25, 3.7, -3.7, BLK), box(0.08, 1.2, 0.16, s * 1.25, 3.1, -2.7, BLK), box(0.08, 1.2, 0.16, s * 1.25, 3.1, -4.7, BLK), box(0.06, 0.42, 1.2, s * 1.3, 2.05, -3.7, CREAM));
  P.push(box(2.4, 0.16, 9.2, 0, 1.45, 0.1, BLK)); for (const s of [-1, 1]) P.push(box(0.4, 0.06, 7, s * 1.12, 1.72, 1.4, DUST), cyl(0.3, 0.3, 1.0, s * 1.05, 0.92, 3.7, IRN, Math.PI / 2), box(0.12, 0.5, 6.4, s * 0.5, 1.1, 0, BLK));
  // the pilot: slats raked back from the coupler
  P.push(box(2.3, 0.22, 0.3, 0, 1.15, 4.8, RUST)); for (let i = -5; i <= 5; i++) P.push(box(0.07, 0.95, 0.07, i * 0.2, 0.62, 5.12 - Math.abs(i) * 0.07, RUST, -0.55, 0, i * 0.03));
  for (const z of [3.0, 4.4]) for (const s of [-1, 1]) P.push(wheel(0.4, s * 0.72, 0.4, z));
  const wheels = [-1.9, -0.1, 1.7].map((z) => { const Q = []; for (const s of [-1, 1]) { Q.push(wheel(0.78, s * 0.72, 0, 0, RUST)); Q.push(box(0.05, 0.4, 0.5, s * 0.8, 0.42, 0, IRN)); for (let i = 0; i < 4; i++) Q.push(box(0.04, 1.3, 0.07, s * 0.8, 0, 0, IRN, i * Math.PI / 4)); } Q.push(cyl(0.08, 0.08, 1.4, 0, 0, 0, IRN, 0, Math.PI / 2, 6)); const m = new THREE.Mesh(merge(Q), MATS.build); m.position.set(0, 0.78, z); g.add(m); return m; });
  const rods = [-1, 1].map((s) => { const m = new THREE.Mesh(merge([box(0.05, 0.13, 3.9, s * 0.88, 0, -0.1, [0.5, 0.5, 0.52]), box(0.05, 0.09, 2.3, s * 0.95, 0.04, 2.2, [0.45, 0.45, 0.47])]), MATS.build); g.add(m); return m; });
  g.add(new THREE.Mesh(merge(P), MATS.build)); return { g, wheels, rods };
}
function tender() { const P = [box(2.4, 0.2, 6.2, 0, 1.05, 0, BLK), box(2.5, 1.5, 5.9, 0, 1.9, 0, BLK), box(2.2, 0.5, 3.0, 0, 2.75, 1.0, [0.04, 0.04, 0.045]), box(2.56, 0.08, 5.95, 0, 2.62, 0, IRN), cyl(0.3, 0.3, 0.2, 0, 2.75, -2.0, IRN)]; for (const s of [-1, 1]) P.push(box(0.03, 0.34, 3.4, s * 1.27, 1.9, 0, CREAM)); for (let i = 0; i < 14; i++) P.push(box(0.4, 0.35, 0.4, Math.sin(i * 7) * 0.8, 3.0 + Math.sin(i * 3) * 0.1, 0.2 + (i % 5) * 0.4, [0.05, 0.05, 0.055], i, i * 2, 0)); truck(P, -1.8); truck(P, 1.8); return merge(P); }
function boxcar(C) {
  const P = [box(2.6, 0.25, 10.2, 0, 1.0, 0, BLK), box(2.6, 2.5, 10, 0, 2.38, 0, C), box(2.8, 0.1, 10.3, 0, 3.7, 0, DUST), box(0.5, 0.06, 10.3, 0, 3.82, 0, [0.4, 0.33, 0.25])]; const D = C.map((v) => v * 0.78);
  for (const s of [-1, 1]) { for (let i = 0; i < 25; i++) if (Math.abs(i - 12) > 2) P.push(box(0.03, 2.4, 0.05, s * 1.31, 2.38, -4.8 + i * 0.4, D)); P.push(box(0.07, 2.35, 2.0, s * 1.34, 2.35, 0, C.map((v) => v * 1.12)), box(0.05, 0.08, 4.4, s * 1.38, 3.55, 0.8, IRN), box(0.02, 0.3, 1.6, s * 1.33, 2.9, 3.2, CREAM)); for (let k = 0; k < 6; k++) P.push(box(0.05, 0.05, 0.4, s * 1.36, 1.4 + k * 0.4, 4.7, IRN)); }
  truck(P, -3.6); truck(P, 3.6); return merge(P);
}
function coach() {
  const G2 = [0.13, 0.22, 0.15], P = [box(2.7, 0.3, 15, 0, 1.05, 0, BLK), box(2.7, 1.0, 13, 0, 1.7, 0, G2), box(2.7, 0.5, 13, 0, 3.25, 0, G2), box(2.9, 0.12, 15.2, 0, 3.55, 0, DUST), box(1.6, 0.4, 14, 0, 3.78, 0, G2), box(1.8, 0.1, 14.3, 0, 4.02, 0, DUST)], Q = [];
  for (let i = 0; i <= 12; i++) for (const s of [-1, 1]) P.push(box(0.1, 0.9, 0.32, s * 1.32, 2.6, -6.35 + i * 1.058, G2)); P.push(box(2.6, 1.9, 0.1, 0, 2.5, 6.45, G2), box(2.6, 1.9, 0.1, 0, 2.5, -6.45, G2));
  for (const s of [-1, 1]) { Q.push(prep(new THREE.BoxGeometry(0.03, 0.8, 12.6), [1, 1, 1], M(s * 1.29, 2.6, 0), 0)); P.push(box(0.03, 0.12, 12.8, s * 1.37, 2.16, 0, CREAM)); for (const e of [-1, 1]) { for (let k = 0; k < 3; k++) P.push(box(0.5, 0.06, 0.7, s * (1.2 + k * 0.1), 1.05 - k * 0.3, e * 7.0, IRN)); P.push(cyl(0.03, 0.03, 2.3, s * 1.3, 2.3, e * 7.4, BRS, 0, 0, 5)); } }
  truck(P, -5); truck(P, 5); const g = new THREE.Group(); g.add(new THREE.Mesh(merge(P), MATS.build)); const panes = new THREE.MeshBasicMaterial({ color: 0x18191c }); g.add(new THREE.Mesh(merge(Q), panes)); g.userData.panes = panes; return g;
}
