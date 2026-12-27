// The telegraph along the railroad and the telephone line down a camp's street: chestnut poles, set deep, their crossarms
// and glass, and the wires slung between. A pole can be cut down like anything else that stands (game/tools.js): it is
// notched on the side you stand, cut from behind, and goes over on its hinge; the wires go with it, still strung to
// its arm, and lie along the ground to the next pole. Down, it splits for the fire: dry wood, long seasoned.
import * as THREE from 'three';
import { prep, merge, M } from './geometries.js';
import { groundAt } from './worldgen.js';
import { MATS } from '../render/materials.js';
import { clamp, mulberry32 } from '../util/noise.js';
import { segObb } from './structure/obb.js';

const TIMBER = [0.3, 0.25, 0.2], PALE = [0.62, 0.5, 0.33], GLASS = [0.32, 0.45, 0.42], IRON = [0.2, 0.19, 0.18];
const SEG = 10, UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
export const WOOD_IN = 12; // (sticks in one)

export class LinePoles {
  constructor(game) { this.game = game; this.list = []; this.spans = []; this.blocks = []; this.anim = []; }
  // o: { x, z, h (over the ground), r, arm (half its length), tx, tz (the way the line runs), lx, lz (its lean) }
  add(o) {
    const p = { ...o, id: this.list.length, y: groundAt(o.x, o.z), n: 0, face: 0, back: 0, dx: 0, dz: 0, down: null, wood: WOOD_IN };
    p.col = { x: p.x, z: p.z, r: p.r + 0.06, kind: 0, y0: p.y - 1, y1: p.y + p.h }; this.game.colliders.insert(p.col);
    this.list.push(p); return p;
  }
  // wires from pole to pole: at so far along each arm, sagging
  string(a, b, ks, sag = 0.55) { this.spans.push({ a, b, ks, sag }); }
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
    for (const t of p.pins) { put(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 4), IRON, M(...at(t, ay + 0.1, p.r * 0.75 + 0.03)), 0.05); put(new THREE.CylinderGeometry(0.022, 0.042, 0.09, 7), GLASS, M(...at(t, ay + 0.19, p.r * 0.75 + 0.03)), 0.08); }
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
    const end = (p, k, out) => this.where(p, out.set(p.tz * k + p.tx * (p.r * 0.75 + 0.03), p.h - 0.2, -p.tx * k + p.tz * (p.r * 0.75 + 0.03)));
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
    if (!this.anim.length) return;
    const g = this.game;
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
        return false;
      }
      this.pose(p); return true;
    });
  }
  // sticks split off one that is down: how many
  split(p) { const n = Math.min(3, p.wood); p.wood -= n; if (p.wood <= 0) p.mesh.visible = false; if (p.wood <= 0) this.unstring(p); return n; }
  unstring(p) { for (const s of this.spans) if (s.a === p || s.b === p) { this.wires.geometry.attributes.position.array.fill(0, s.o, s.o + s.ks.length * SEG * 6); s.ks = []; this.wires.geometry.attributes.position.needsUpdate = true; } }
  // ------------------------------------------------------------------ kept with the save: only those touched
  toJSON() { const r = (v) => +v.toFixed(3); return this.list.filter((p) => p.n).map((p) => [p.id, p.n, r(p.dx), r(p.dz), r(p.face), r(p.back), r(p.cy ?? 0.8), p.down ? [r(p.down.fx), r(p.down.fz), r(p.down.rest)] : 0, p.wood]); }
  fromJSON(d) {
    for (const [id, n, dx, dz, face, back, cy, down, wood] of d || []) {
      const p = this.list[id]; if (!p || p.down) continue; Object.assign(p, { n, dx, dz, face, back, cy, wood });
      if (down) { this.fell(p, down[0], down[1], true); p.down.rest = p.down.th = down[2]; this.pose(p); if (wood <= 0) this.unstring(p); } else this.draw(p.B);
    }
  }
}
