// The telegraph along the railroad and the telephone line down a camp's street: chestnut poles, set deep, their crossarms
// and glass, and the wires slung between. A pole can be cut down like anything else that stands (game/tools.js): it is
// notched on the side you stand, cut from behind, and goes over on its hinge; the wires go with it, still strung to
// its arm, and lie along the ground to the next pole. Down, it splits for the fire: dry wood, long seasoned.
// The telegraph and the telephone never carried enough to light a leaf. The power line does (where there is one:
// ruinsites.js placePower), and it is live. Bring its wires down and what happens is up to the ground: wet, they
// earth, and with a bang or two the breaker at the far end of it opens and the line is dead for good; dry, there is not
// enough goes to ground to trip anything, and they lie there arcing in the grass for an hour or two till somebody
// throws the switch, setting light to whatever will burn (game/wildfire.js says what will). Go near and it has you.
import * as THREE from 'three';
import { prep, merge, M } from './geometries.js';
import { W, groundAt, waterAt, cellIndex } from './worldgen.js';
import { POWER } from './ruinsites.js';
import { MATS, G } from '../render/materials.js';
import { clamp, mulberry32 } from '../util/noise.js';
import { segObb } from './structure/obb.js';

const TIMBER = [0.3, 0.25, 0.2], PALE = [0.62, 0.5, 0.33], GLASS = [0.32, 0.45, 0.42], PORCELAIN = [0.36, 0.17, 0.1], IRON = [0.2, 0.19, 0.18];
const SEG = 10, UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
export const WOOD_IN = 12; // (sticks in one)

export class LinePoles {
  constructor(game) { this.game = game; this.list = []; this.spans = []; this.blocks = []; this.anim = []; this.live = false; this.faults = []; this.light = { pos: new THREE.Vector3(), color: new THREE.Color(0.6, 0.78, 1), intensity: 0, flicker: 1, range: 30 }; }
  // o: { x, z, h (over the ground), r, arm (half its length), tx, tz (the way the line runs), lx, lz (its lean) }
  add(o) {
    const p = { ...o, id: this.list.length, y: groundAt(o.x, o.z), n: 0, face: 0, back: 0, dx: 0, dz: 0, down: null, wood: WOOD_IN };
    p.col = { x: p.x, z: p.z, r: p.r + 0.06, kind: 0, y0: p.y - 1, y1: p.y + p.h }; this.game.colliders.insert(p.col);
    this.list.push(p); return p;
  }
  // wires from pole to pole: at so far along each arm, sagging
  string(a, b, ks, sag = 0.55) { this.spans.push({ a, b, ks, sag }); }
  // the power line, end to end (W.power)
  power() {
    const L = W.power?.poles; if (!L) return; this.live = true; let last = null;
    L.forEach((q, i) => {
      const a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z), p = this.add({ x: q.x, z: q.z, h: q.h, r: 0.17, arm: 1.5, pins: [-1.35, 0, 1.35], tx: (b.x - a.x) / l, tz: (b.z - a.z) / l, lx: Math.sin(i * 7.3) * 0.012, lz: Math.cos(i * 5.1) * 0.012, hv: true });
      if (last) this.string(last, p, [-1.35, 0, 1.35], POWER.sag * ((p.x - last.x) ** 2 + (p.z - last.z) ** 2)); last = p;
    });
  }
  // drawn: a dozen poles to a mesh, all the wires in one
  finish() {
    for (let i = 0; i < this.list.length; i += 12) {
      const ps = this.list.slice(i, i + 12), m = new THREE.Mesh(undefined, MATS.build); m.castShadow = m.receiveShadow = true;
      m.position.set(ps[0].x, ps[0].y, ps[0].z); m.updateMatrix(); m.matrixAutoUpdate = false; this.game.scene.add(m);
      const B = { ps, m }; for (const p of ps) p.B = B; this.blocks.push(B); this.draw(B);
    }
    let n = 0; for (const s of this.spans) { s.o = n; n += s.ks.length * SEG * 6; }
    if (!n) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n), 3));
    this.wires = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1a1410 })); this.wires.frustumCulled = false; this.game.scene.add(this.wires);
    for (const s of this.spans) this.sling(s);
  }
  // a pole's pieces about its foot: standing it is all of them; cut through, the stump stays and the rest turns (part: 'stump', 'top')
  pieces(p, part = null) {
    const rnd = mulberry32(p.id * 977 + 5), out = [], cy = this.cutY(p), H = p.h, put = (g, c, m, v = 0.12) => out.push(prep(g, c, m, v)), rAt = (y) => p.r * (1.12 - 0.34 * clamp(y / H, 0, 1));
    const shaft = (y0, y1) => put(new THREE.CylinderGeometry(rAt(y1), rAt(y0), y1 - y0, 8, 1), TIMBER, M(0, (y0 + y1) / 2, 0), 0.2);
    // (the cut in it: the wood pale where the bit has been, the face open to one side, the back cut a slit behind)
    const notch = () => {
      if (!p.n) return;
      const R = rAt(cy) + 0.012, yaw = Math.atan2(p.dx, p.dz), f = clamp(p.face, 0, 0.7), k = clamp(p.back, 0, 0.7);
      if (f > 0.02) { const d = f * 2 * R; for (const s of [-1, 1]) put(new THREE.BoxGeometry(R * 1.7 * Math.sqrt(Math.min(1, f * 2.2)), 0.012, d * 1.12), PALE, M(p.dx * (R - d / 2), cy + s * d * 0.24, p.dz * (R - d / 2), -s * 0.45, yaw, 0), 0.08); }
      if (k > 0.02) { const d = k * 2 * R; put(new THREE.BoxGeometry(R * 1.7 * Math.sqrt(Math.min(1, k * 2.2)), 0.03, d), PALE, M(-p.dx * (R - d / 2), cy + 0.03, -p.dz * (R - d / 2), 0, yaw, 0), 0.08); }
    };
    const splinters = (y, up) => { for (let k = 0; k < 6; k++) { const a = k * 1.05 + rnd(), r = rAt(cy) * 0.55, h = 0.05 + rnd() * 0.12; put(new THREE.ConeGeometry(0.035, h, 4), PALE, M(Math.cos(a) * r, y + up * h / 2, Math.sin(a) * r, up > 0 ? 0 : Math.PI, 0, 0), 0.15); } };
    const w = this.gap(p); // (how much of it the open face has taken out)
    if (part !== 'top') { if (part || w) shaft(-0.6, cy - w / 2); else shaft(-0.6, H); }
    if (part === 'stump') { put(new THREE.CylinderGeometry(rAt(cy) * 0.98, rAt(cy) * 0.98, 0.012, 8), PALE, M(0, cy - w / 2 + 0.006, 0), 0.1); splinters(cy - w / 2, 1); return out; }
    if (part === 'top' || w) shaft(cy + w / 2, H);
    if (part === 'top') { put(new THREE.CylinderGeometry(rAt(cy) * 0.98, rAt(cy) * 0.98, 0.012, 8), PALE, M(0, cy + w / 2 - 0.006, 0), 0.1); splinters(cy + w / 2, -1); }
    else if (w) { put(new THREE.CylinderGeometry(rAt(cy) * Math.max(0.35, 1 - p.face - p.back), rAt(cy) * Math.max(0.35, 1 - p.face - p.back), w + 0.02, 7), PALE, M((p.back - p.face) * rAt(cy) * p.dx, cy, (p.back - p.face) * rAt(cy) * p.dz), 0.08); notch(); }
    else notch();
    // the crossarm let into the pole a little under its top, its two flat braces, and the glass on their pins
    const ay = H - 0.42, at = (t, y, o = 0) => [p.tz * t + p.tx * o, y, -p.tx * t + p.tz * o], ry = Math.atan2(p.tx, p.tz);
    put(new THREE.BoxGeometry(p.arm * 2, 0.11, 0.09), TIMBER, M(...at(0, ay, p.r * 0.75 + 0.03), 0, ry, 0), 0.15);
    for (const s of [-1, 1]) { const x0 = 0.05, x1 = p.arm * 0.62, y0 = ay - 0.5, L = Math.hypot(x1 - x0, 0.46); put(new THREE.BoxGeometry(L, 0.035, 0.012), IRON, M(...at(s * (x0 + x1) / 2, (y0 + ay - 0.04) / 2, p.r * 0.75 + 0.09), 0, ry, s * Math.atan2(0.46, x1 - x0)), 0.05); }
    if (p.hv) for (const t of p.pins) { const q = at(t, ay, p.r * 0.75 + 0.03); put(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 5), IRON, M(q[0], ay + 0.1, q[2]), 0.05); for (const [r, y] of [[0.11, 0.16], [0.09, 0.23], [0.06, 0.3]]) put(new THREE.CylinderGeometry(r * 0.55, r, 0.075, 9), PORCELAIN, M(q[0], ay + y, q[2]), 0.05); } // (brown porcelain, a skirt over a skirt)
    else for (const t of p.pins) { put(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 4), IRON, M(...at(t, ay + 0.1, p.r * 0.75 + 0.03)), 0.05); put(new THREE.CylinderGeometry(0.022, 0.042, 0.09, 7), GLASS, M(...at(t, ay + 0.19, p.r * 0.75 + 0.03)), 0.08); }
    return out;
  }
  cutY(p) { return p.cy ?? 0.8; }
  gap(p) { return clamp(p.face, 0, 0.6) * 0.16; }
  lean(p) { return _q.setFromUnitVectors(UP, _a.set(p.lx || 0, 1, p.lz || 0).normalize()); }
  draw(B) {
    const parts = [], o = B.m.position;
    for (const p of B.ps) { const L = this.pieces(p, p.down ? 'stump' : null); _m.compose(_b.set(p.x - o.x, p.y - o.y, p.z - o.z), this.lean(p), new THREE.Vector3(1, 1, 1)); for (const g of L) { g.applyMatrix4(_m); parts.push(g); } }
    B.m.geometry?.dispose(); B.m.geometry = merge(parts);
  }
  // where a point of the pole (about its foot) is now, standing or down
  where(p, v) {
    v.applyQuaternion(this.lean(p));
    if (p.down) { const D = p.down, cy = this.cutY(p); v.y -= cy; v.applyAxisAngle(_b.set(D.fz, 0, -D.fx), D.th); v.y += cy; }
    return v.add(_b.set(p.x, p.y, p.z));
  }
  sling(s) {
    const P = this.wires.geometry.attributes.position, A = P.array, slack = !!(s.a.down || s.b.down); let o = s.o; const u = new THREE.Vector3(), v = new THREE.Vector3();
    const end = (p, k, out) => this.where(p, out.set(p.tz * k + p.tx * (p.r * 0.75 + 0.03), p.h - (p.hv ? 0.08 : 0.2), -p.tx * k + p.tz * (p.r * 0.75 + 0.03)));
    for (const k of s.ks) {
      end(s.a, k, u); end(s.b, k, v);
      const at = (f, i) => { const x = u.x + (v.x - u.x) * f, z = u.z + (v.z - u.z) * f; let y = u.y + (v.y - u.y) * f - (slack ? 2.2 : s.sag) * 4 * f * (1 - f); if (slack) y = Math.max(y, groundAt(x, z) + 0.05); A[i] = x; A[i + 1] = y; A[i + 2] = z; };
      for (let q = 0; q < SEG; q++) { at(q / SEG, o); at((q + 1) / SEG, o + 3); o += 6; }
    }
    P.needsUpdate = true;
  }
  resling(p) { for (const s of this.spans) if (s.a === p || s.b === p) this.sling(s); }
  // ------------------------------------------------------------------ cutting one
  // the bit has gone in: the cut drawn deeper
  cut(p) { this.draw(p.B); }
  // over it goes, toward (fx, fz)
  fell(p, fx, fz, quick = false) {
    const g = this.game, cy = this.cutY(p), L = p.h - cy, g1 = groundAt(p.x + fx * L, p.z + fz * L);
    p.down = { fx, fz, th: 0.03, rest: clamp(Math.PI / 2 + Math.atan2(p.y + cy - g1 - 0.12, L), 1.0, 2.2), w: 0.12 };
    g.colliders.remove(p.col); p.col = { x: p.x, z: p.z, r: p.r + 0.04, kind: 0, y0: p.y - 1, y1: p.y + cy }; g.colliders.insert(p.col);
    this.draw(p.B);
    const m = p.mesh = new THREE.Mesh(merge(this.pieces(p, 'top').map((q) => q.translate(0, -cy, 0))), MATS.build); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; g.scene.add(m);
    if (quick) { p.down.th = p.down.rest; this.pose(p); if (p.wood <= 0) m.visible = false; } else { this.anim.push(p); this.pose(p); }
  }
  pose(p) {
    const D = p.down, q = new THREE.Quaternion().setFromAxisAngle(_a.set(D.fz, 0, -D.fx), D.th).multiply(this.lean(p));
    p.mesh.matrix.compose(_b.set(p.x, p.y + this.cutY(p), p.z), q, new THREE.Vector3(1, 1, 1)); p.mesh.matrixWorldNeedsUpdate = true; if (this.wires) this.resling(p);
  }
  update(dt) {
    const g = this.game;
    if (this.live) this.current(dt); else if (this.sparks?.visible) this.sparks.visible = false;
    if (!this.anim.length) return;
    this.anim = this.anim.filter((p) => {
      const D = p.down, L = p.h - this.cutY(p); D.w += 1.5 * 9.8 / L * Math.sin(D.th) * dt; D.th += D.w * dt;
      // (a roof in its way takes the blow, and holds it if it doesn't break)
      if (D.th > 0.5 && !D.hit) {
        const a = new THREE.Vector3(p.x, p.y + this.cutY(p), p.z), b = a.clone().add(new THREE.Vector3(D.fx * Math.sin(D.th) * L, Math.cos(D.th) * L, D.fz * Math.sin(D.th) * L)); let on = null;
        g.structures?.near(p.x + D.fx * L / 2, p.z + D.fz * L / 2, L / 2, (S) => { S.prepare(); const la = S.toLocal(a), lb = S.toLocal(b); if (S.members.some((m) => m.state === 0 && segObb(m.obb, la, lb, p.r) >= 0)) on = S; });
        if (on) { D.hit = true; const mass = 180, e = 0.5 * mass * L * L / 3 * D.w * D.w; g.structures.sweep({ a, b, radius: p.r, energy: e, dir: new THREE.Vector3(D.fx, -1, D.fz) }); D.w *= 0.4; if (D.w < 0.5) D.rest = Math.min(D.rest, D.th); }
      }
      if (D.th >= D.rest) {
        D.th = D.rest; this.pose(p); g.audio?.thud?.();
        const P = g.player, s = (P.pos.x - p.x) * D.fx + (P.pos.z - p.z) * D.fz, o = Math.abs((P.pos.x - p.x) * D.fz - (P.pos.z - p.z) * D.fx);
        if (s > 0.5 && s < L + 0.3 && o < p.r + 0.4 && Math.abs(P.pos.y - groundAt(P.pos.x, P.pos.z)) < 2.5) { P.hurt(45, 'felled'); g.toast('The pole comes down on you.'); }
        if (p.hv && this.live) this.short(p);
        return false;
      }
      this.pose(p); return true;
    });
  }
  // ------------------------------------------------------------------ the power
  // a stretch of the line is down: where its wires lie, and what they lie on
  short(p, until = null) {
    const g = this.game, env = g.env, A = this.wires.geometry.attributes.position.array, F = { p, low: [], at: [], t: 0, dry: true, until, trip: 0 };
    for (const s of this.spans) if (s.a === p || s.b === p) for (let k = 0; k < s.ks.length; k++) {
      let first = null; const o = s.o + k * SEG * 6;
      for (let q = 0; q < SEG; q++) { const i = o + q * 6, L = Math.hypot(A[i + 3] - A[i], A[i + 5] - A[i + 2]), n = Math.max(1, Math.ceil(L)); for (let u = 0; u < n; u++) { const f = u / n, x = A[i] + (A[i + 3] - A[i]) * f, y = A[i + 1] + (A[i + 4] - A[i + 1]) * f, z = A[i + 2] + (A[i + 5] - A[i + 2]) * f, up = y - groundAt(x, z); if (up < 2.4) F.low.push([x, y, z]); if (up < 0.3) { const d = Math.hypot(x - p.x, z - p.z); if (!first || d > first[3]) first = [x, y, z, d]; } } }
      if (first && k !== 1) F.at.push(first); // (where it comes down to the ground from the next pole)
    }
    const tip = this.where(p, new THREE.Vector3(0, p.h, 0)); F.at.push([tip.x, groundAt(tip.x, tip.z) + 0.1, tip.z, 0]);
    F.dry = F.at.every(([x, , z]) => !this.earths(x, z)); if (F.until === null) F.until = env.day + env.time + (1 + Math.random() * 1.5) / 24;
    this.faults.push(F); this.warned = false; g.learn?.('powerline');
    if (until === null && Math.hypot(p.x - g.player.pos.x, p.z - g.player.pos.z) < 250) { this.bang(F); if (F.dry) g.toast?.('The wires come down spitting blue in the dry grass, and go on spitting. They are live. Keep well back.', true); }
  }
  // does the ground there take the current? Water, snow, rain on it, or litter too damp to burn
  earths(x, z) { const env = this.game.env, f = this.game.fire, k = cellIndex(x, z), t = f.fuel(k); return !!waterAt(x, z) || env.rainAt(x, z) > 0.12 || env.snowAt(x, z) > 0.2 || f.moisture(k) > (t ? f.model(k, t).Mx * 1.05 : 0.26); }
  bang(F) { const g = this.game, q = F.at[0]; F.flash = 0.35; g.audio?.arc?.({ x: q[0], z: q[2] }, g.player.pos, 1); for (const a of F.at) this.spray(a, 14); }
  dead(say) { this.live = false; this.faults = []; this.light.intensity = 0; this.game.audio?.powerHum?.(0); if (say) this.game.toast?.(say); }
  current(dt) {
    const g = this.game, env = g.env, P = g.player, now = env.day + env.time;
    // the hum of it, under the wires; and on a hard wind, a pole that has stood long enough
    if ((this.humT = (this.humT || 0) - dt) <= 0) {
      this.humT = 0.4; let d = 99;
      for (const s of this.spans) if (s.a.hv) { const vx = s.b.x - s.a.x, vz = s.b.z - s.a.z, t = clamp(((P.pos.x - s.a.x) * vx + (P.pos.z - s.a.z) * vz) / (vx * vx + vz * vz), 0, 1); d = Math.min(d, Math.hypot(P.pos.x - s.a.x - vx * t, P.pos.z - s.a.z - vz * t)); }
      const lv = g.inUnder || g.inCave ? 0 : clamp(1 - d / 28, 0, 1); g.audio?.powerHum?.(lv * lv * (1 + env.weather.rain * 0.8)); this.off = d;
      if (d < 12) g.learn?.('powerhum');
    }
    const wind = (env.weather.wind || 0) + (env.weather.storm || 0) * 0.8;
    if (wind > 0.9 && (this.stormT = (this.stormT ?? 60) - dt * (wind - 0.7)) <= 0) {
      this.stormT = 120 + Math.random() * 240; const L = this.list.filter((p) => { const d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z); return p.hv && !p.down && d > 25 && d < 320; });
      if (L.length && Math.random() < 0.4) { const wv = g.windVec, l = Math.hypot(wv.x, wv.z) || 1; this.snap(L[Math.floor(Math.random() * L.length)], wv.x / l, wv.z / l); }
    }
    let lit = null, ld = 1e9; this.light.intensity = 0;
    for (const F of [...this.faults]) {
      F.t += dt; F.flash = Math.max(0, (F.flash || 0) - dt);
      if ((F.ck = (F.ck || 0) - dt) <= 0) { F.ck = 0.5; F.dry = F.dry && F.at.every(([x, , z]) => !this.earths(x, z)); }
      const d = Math.min(...F.at.map((q) => Math.hypot(q[0] - P.pos.x, q[2] - P.pos.z))), near = d < 250;
      if (!F.dry) { // (well earthed: it trips, tries once more, and stays off)
        F.trip += dt; if (F.trip > 1.2 && !F.once) { F.once = true; if (near) this.bang(F); }
        if (F.trip > 5) { if (near) this.bang(F); this.dead(near ? 'One more bang, a blue flash, and quiet. Somewhere down the line a breaker has opened and stayed open: the wires are dead.' : ''); break; }
      } else if (now > F.until) { this.dead(near ? 'The spitting stops, all at once. Somebody has thrown the switch: the line is dead.' : ''); break; }
      const on = F.dry || F.flash > 0; if (!on) continue;
      if (d < ld) { ld = d; lit = F; }
      // arcing: sparks off where they touch, and what they light
      for (const q of F.at) if (Math.random() < dt * 5) { this.spray(q, 3 + Math.floor(Math.random() * 6)); if (near && Math.random() < 0.6) g.audio?.arc?.({ x: q[0], z: q[2] }, P.pos, 0.35); }
      if (F.dry && F.t > 1.5 && Math.random() < dt * 0.5) { const q = F.at[Math.floor(Math.random() * F.at.length)]; if (g.fire.ignite(q[0] + (Math.random() - 0.5) * 3, q[2] + (Math.random() - 0.5) * 3) && !F.fire) { F.fire = true; if (near) g.toast?.('The grass has caught under the wires.'); } }
    }
    if (lit) { const q = lit.at.reduce((a, b) => (Math.hypot(a[0] - P.pos.x, a[2] - P.pos.z) < Math.hypot(b[0] - P.pos.x, b[2] - P.pos.z) ? a : b)); this.light.pos.set(q[0], q[1] + 0.7, q[2]); this.light.intensity = lit.flash > 0 ? 90 : Math.random() < 0.55 ? 26 : 4; }
    this.shock(dt); this.fly(dt);
  }
  // you, near a wire that is down and live: in reach of it, or on ground it is running into
  shock(dt) {
    const g = this.game, P = g.player; if ((this.shockT = (this.shockT || 0) - dt) > 0 || P.dead || !this.faults.length) return;
    let touch = 1e9, at = null, step = 1e9;
    for (const F of this.faults) {
      for (const [x, y, z] of F.low) { const d = Math.hypot(x - P.pos.x, z - P.pos.z), up = y - P.pos.y; if (up > -0.6 && up < 2 && d < touch) { touch = d; at = [x, z]; } }
      for (const q of F.at) if (Math.abs(q[1] - P.pos.y) < 4) step = Math.min(step, Math.hypot(q[0] - P.pos.x, q[2] - P.pos.z));
    }
    const back = (v) => { const dx = P.pos.x - at[0], dz = P.pos.z - at[1], l = Math.hypot(dx, dz) || 1; P.vel.x += dx / l * v; P.vel.z += dz / l * v; };
    if (touch < 0.6) { this.shockT = 1.6; g.audio?.arc?.(null, null, 1); g.toast?.('The wire has you.', true); P.hurt(92, 'power'); back(9); }
    else if (step < 3.2) { this.shockT = 0.8; g.audio?.arc?.(null, null, 0.4); g.toast?.('It comes up through your boots. Your legs jump under you.'); P.hurt(9, 'power'); }
    else if (Math.min(step, touch + 2) < 8 && !this.warned) { this.warned = true; g.toast?.('The hair stands up on your arms. The ground round those wires is live.', true); }
  }
  // sparks: blue-white where they leave the wire, orange as they fall
  spray(q, n) {
    if (!this.sparks) {
      const N = 120, geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-1e4), 3)); geo.setAttribute('aL', new THREE.BufferAttribute(new Float32Array(N), 1));
      this.sparks = new THREE.Points(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: G.uTime },
        vertexShader: 'attribute float aL; varying float vL; void main(){ vL = aL; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp((12.0 + 16.0 * aL) / -mv.z, 1.0, 4.5); }',
        fragmentShader: 'varying float vL; void main(){ if (vL <= 0.0 || length(gl_PointCoord - 0.5) > 0.5) discard; gl_FragColor = vec4(mix(vec3(2.2, 0.75, 0.15), vec3(1.7, 2.1, 2.8), smoothstep(0.55, 0.9, vL)), 1.0); }' }));
      this.sparks.frustumCulled = false; this.game.scene.add(this.sparks); this.bits = Array.from({ length: N }, () => ({ l: 0 })); this.bi = 0;
    }
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 1 + Math.random() * 3.5; Object.assign(this.bits[this.bi++ % this.bits.length], { l: 1, k: 1 / (0.35 + Math.random() * 0.7), x: q[0], y: q[1] + 0.05, z: q[2], vx: Math.cos(a) * v, vy: 1.5 + Math.random() * 4, vz: Math.sin(a) * v, g: groundAt(q[0], q[2]) }); }
  }
  fly(dt) {
    if (!this.sparks) return; const P = this.sparks.geometry.attributes.position, L = this.sparks.geometry.attributes.aL; let any = false;
    this.bits.forEach((b, i) => { if (b.l > 0) { any = true; b.l -= b.k * dt; b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.y < b.g + 0.03) { b.y = b.g + 0.03; b.vy *= -0.3; b.vx *= 0.5; b.vz *= 0.5; } P.setXYZ(i, b.x, b.y, b.z); } L.setX(i, Math.max(0, b.l)); });
    P.needsUpdate = L.needsUpdate = true; this.sparks.visible = any;
  }
  // broken off by the wind or by a tree, not cut
  // burnt through at the foot (game/firetouch.js): it goes over, wires and all
  burnt(p, fx, fz) { if (p.down) return; p.n = p.n || 1; p.dx = fx; p.dz = fz; p.cy = 0.3; this.fell(p, fx, fz); this.game.audio?.crash?.(); }
  snap(p, fx, fz, how = 'wind') { if (p.down) return; p.n = p.n || 1; p.dx = fx; p.dz = fz; p.cy ??= 0.7; this.fell(p, fx, fz); this.game.audio?.crash?.(); if (Math.hypot(p.x - this.game.player.pos.x, p.z - this.game.player.pos.z) < 250) this.game.toast?.(how === 'ice' ? 'Off along the line a pole goes over, dragged down by the ice on its wires.' : p.hv ? 'Off along the power line a pole goes over.' : 'Off along the line a pole goes over.'); }
  // a tree has come down from (x, z) toward (fx, fz), H long: over the power line, it takes the wires and the nearer pole with it
  tree(x, z, fx, fz, H) {
    for (const s of this.spans) {
      if (!s.a.hv || s.a.down || s.b.down) continue;
      const vx = s.b.x - s.a.x, vz = s.b.z - s.a.z, D = fx * vz - fz * vx; if (Math.abs(D) < 1e-6) continue;
      const ax = s.a.x - x, az = s.a.z - z, u = (ax * vz - az * vx) / D, t = (ax * fz - az * fx) / D; if (u < 0 || u > H || t < 0 || t > 1) continue;
      const wire = (s.a.y + s.a.h) * (1 - t) + (s.b.y + s.b.h) * t - s.sag * 4 * t * (1 - t); if (groundAt(x, z) + Math.sqrt(H * H - u * u) < wire) continue; // (too short to have reached them)
      this.snap(t < 0.5 ? s.a : s.b, fx, fz); return true;
    }
    return false;
  }
  // the lake has come down the valley past (x, z), going (dx, dz), as high as top: the poles it reaches go with it
  flood(x, z, dx, dz, top) { for (const p of this.list) { const u = (p.x - x) * dx + (p.z - z) * dz, v = Math.abs((p.z - z) * dx - (p.x - x) * dz); if (p.hv && !p.down && u > 0 && u < 130 && v < 45 && p.y < top) this.snap(p, dx, dz); } }
  hot(p) { return this.live && this.faults.some((F) => F.p === p); }
  // sticks split off one that is down: how many
  split(p) { const n = Math.min(3, p.wood); p.wood -= n; if (p.wood <= 0) p.mesh.visible = false; if (p.wood <= 0) this.unstring(p); return n; }
  unstring(p) { for (const s of this.spans) if (s.a === p || s.b === p) { this.wires.geometry.attributes.position.array.fill(0, s.o, s.o + s.ks.length * SEG * 6); s.ks = []; this.wires.geometry.attributes.position.needsUpdate = true; } }
  // ------------------------------------------------------------------ kept with the save: only those touched
  // the line's own state: dead, or the poles it is down at and till when it arcs
  powerJSON() { return this.list.some((p) => p.hv) ? { live: this.live ? 1 : 0, f: this.faults.map((F) => [F.p.id, +F.until.toFixed(4)]) } : null; }
  powerFrom(d) { if (!d) return; this.faults = []; if (!d.live) { this.live = false; return; } for (const [id, t] of d.f || []) if (this.list[id]?.down) this.short(this.list[id], t); for (const p of this.list) if (p.hv && p.down && !d.f?.some(([id]) => id === p.id) && p.wood > 0) this.short(p, this.game.env.day + this.game.env.time + 1.5 / 24); } // (and one saved as it was falling: down now)
  toJSON() { const r = (v) => +v.toFixed(3); return this.list.filter((p) => p.n).map((p) => [p.id, p.n, r(p.dx), r(p.dz), r(p.face), r(p.back), r(p.cy ?? 0.8), p.down ? [r(p.down.fx), r(p.down.fz), r(p.down.rest)] : 0, p.wood]); }
  fromJSON(d) {
    for (const [id, n, dx, dz, face, back, cy, down, wood] of d || []) {
      const p = this.list[id]; if (!p || p.down) continue; Object.assign(p, { n, dx, dz, face, back, cy, wood });
      if (down) { this.fell(p, down[0], down[1], true); p.down.rest = p.down.th = down[2]; this.pose(p); if (wood <= 0) this.unstring(p); } else this.draw(p.B);
    }
  }
}
