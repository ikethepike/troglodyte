// Strainers: trees down across the current. The river cuts the bank from under one on the outside of a bend, it goes over
// with its roots still in the bank, and lies there combing the water: the river goes through its branches and you do not.
// The current sets you against it and holds you there, and the only way off is up over the top, on what wind you have left.
// They reach a good half of the way over and no more, so the inside of the bend is always open; you can see one, and hear
// the water hiss through it, well before you are on it. The drift lodged at a road bridge (jams.js) does the same.
// In slack water one is only a tree in the way. Placed from the world alone, so nothing of them is saved.
import * as THREE from 'three';
import { W, HALF, waterAt, height, groundAt, roadDist, forestDensity } from '../world/worldgen.js';
import { prep, M, merge } from '../world/geometries.js';
import { rootPlate } from '../world/roots.js';
import { MATS } from '../render/materials.js';
import { clamp, mulberry32 } from '../util/noise.js';

const BAND = 0.8;    // how far off the trunk's line its branches hold you (m)
const HOLDS = 0.45;  // depth × speed (m²/s) that sets you against it: what leans hard on your legs (player.js)
const SHOW = 230, APART = 170;
const WOOD = [0.42, 0.36, 0.29], BARK = [0.27, 0.22, 0.17], DRIFT = [0.5, 0.45, 0.37];

export class Strainers {
  constructor(game) { this.game = game; this.list = []; this.t = 0; this.sound = 0; this.near = []; }

  init() {
    this.list = []; const g = this.game;
    const keep = [...(W.fords || []), ...(W.crossings || []), ...(W.roadBridges || []), ...(W.dams || []), ...(W.falls || []), ...(W.bridge ? [W.bridge] : []), ...W.sites, ...(g.boat?.boats || [])];
    W.rivers.forEach((r, ri) => {
      for (let i = 6; i < r.length - 6; i++) {
        const p = r[i]; if (p.w < 2.2 || p.pool || Math.abs(p.curv || 0) < 0.15 || Math.abs(p.x) > HALF - 150 || Math.abs(p.z) > HALF - 150) continue;
        if (this.list.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < APART) || keep.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 45 + p.w)) continue;
        const q = this.lay(r, ri, i); if (q) this.list.push(q);
      }
    });
  }

  // one at point i of a river, if the place will have it: rooted on the outside of the bend, leaning a little downstream
  lay(r, ri, i) {
    const p = r[i], a = r[i - 2], b = r[i + 2], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
    for (let k = -4; k <= 4; k++) if (r[i + k]?.fall) return null;
    const w = waterAt(p.x, p.z); if (!w || w.lake || w.level - height(p.x, p.z) < 0.4 || (p.w > 6 && (w.vel ?? 0) < 0.8)) return null;
    const sd = -Math.sign(p.curv), nx = -tz * sd, nz = tx * sd; // (out over the outside bank)
    const o = p.w + 1.6, x = p.x + nx * o, z = p.z + nz * o, h = groundAt(x, z);
    if (h < w.level + 0.05 || h > w.level + 4 || forestDensity(x, z) < 0.25 || roadDist(x, z) < 16) return null;
    const reach = Math.min(p.w * 1.2, 18) + 1.6, c = Math.cos(0.42), s = Math.sin(0.42), dx = -nx * c + tx * s, dz = -nz * c + tz * s;
    // (there is always a way by, round the end of it)
    let by = false; for (let u = reach / c + 1; u < reach / c + 14 && !by; u += 0.5) { const e = waterAt(x + dx * u, z + dz * u); by = !!e && e.level - height(x + dx * u, z + dz * u) > 0.15; }
    if (!by) return null;
    // (the way across it, downstream)
    let vx = -dz, vz = dx; if (vx * tx + vz * tz < 0) { vx = -vx; vz = -vz; }
    return { x, z, y: h + 0.35, dx, dz, vx, vz, L: reach / c, lvl: w.level, seed: (ri * 977 + i * 31) >>> 0, mesh: null, mx: p.x, mz: p.z };
  }

  // the tree, along +x from its root plate, y up; up: which side of it (z) the water comes at
  build(q) {
    const rnd = mulberry32(q.seed), P = [], L = q.L, R = 0.24 + L * 0.011, up = q.dx * q.vz - q.dz * q.vx > 0 ? -1 : 1;
    const stick = (x, y, z, l, r0, dir, col) => { const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z).addScaledVector(dir, l / 2), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), new THREE.Vector3(1, 1, 1)); P.push(prep(new THREE.CylinderGeometry(r0 * 0.3, r0, l, r0 > 0.05 ? 5 : 3), col, m)); };
    P.push(prep(new THREE.CylinderGeometry(R * 0.35, R, L, 9, 5), BARK, M(L / 2, 0, 0, 0, 0, -Math.PI / 2)));
    const n = Math.round(12 + L * 1.6);
    for (let k = 0; k < n; k++) { // its limbs, most of them in the water
      const f = 0.22 + 0.76 * (k + rnd()) / n, a = rnd() * 6.283, l = (1.1 + rnd() * 1.9) * (1.15 - f * 0.5), d = new THREE.Vector3(0.45 + rnd() * 0.4, Math.cos(a) * (a > 1.6 && a < 4.7 ? 1 : 0.75), Math.sin(a)).normalize();
      stick(f * L, 0, 0, l, 0.035 + rnd() * 0.05, d, rnd() < 0.4 ? WOOD : BARK);
      const e = new THREE.Vector3(d.x + rnd() - 0.5, d.y + rnd() - 0.5, d.z + rnd() - 0.5).normalize(); stick(f * L + d.x * l * 0.55, d.y * l * 0.55, d.z * l * 0.55, l * 0.6, 0.02, e, WOOD);
    }
    for (let k = 0; k < L * 2; k++) { // and what has come down the river and lodged on it
      const x = L * (0.3 + rnd() * 0.65), d = new THREE.Vector3(1, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.9).normalize();
      stick(x, -0.1 + rnd() * 0.25, up * (0.25 + rnd() * 0.5), 0.6 + rnd() * 1.4, 0.015 + rnd() * 0.035, d, DRIFT);
    }
    const G0 = merge(P); P.forEach((g) => g.dispose());
    const plate = rootPlate(0.9 + L * 0.02, 5 + (q.seed % 7), true).applyMatrix4(M(-0.1, 0, 0, 0, 0, Math.PI / 2)), out = merge([G0, plate], false); G0.dispose(); plate.dispose();
    const m = q.mesh = new THREE.Mesh(out, MATS.build); m.position.set(q.x, q.y, q.z); m.rotation.order = 'YXZ'; m.rotation.y = Math.atan2(-q.dz, q.dx); m.castShadow = m.receiveShadow = true;
    this.game.scene.add(m);
  }

  update(dt) {
    const g = this.game, P = g.player.pos; if ((this.t -= dt) > 0) return; this.t = 0.25;
    this.near = []; let hiss = 0;
    for (const q of this.list) {
      const d = Math.hypot(q.mx - P.x, q.mz - P.z), w = d < SHOW + 40 ? waterAt(q.mx, q.mz) : null;
      if (d < SHOW) {
        if (!q.mesh) this.build(q);
        q.level = w?.level ?? q.lvl; // (hinged at its roots: the top of it rides the river up and down)
        q.mesh.rotation.z = Math.atan2(clamp(q.level, q.lvl - 0.5, q.lvl + 2) + 0.12 - q.y, q.L);
      } else if (q.mesh && d > SHOW + 40) { g.scene.remove(q.mesh); q.mesh.geometry.dispose(); q.mesh = null; }
      if (d < 60) {
        this.near.push(q); const v = w && !(w.ice >= 1.5) ? w.vel ?? 0 : 0; hiss = Math.max(hiss, Math.max(0, 1 - d / 55) * clamp(v / 1.5, 0, 1));
        if (d < 38 && v > 0.3 && !g.fly && !g.player.pin) g.learn?.('strainer', { x: q.mx, z: q.mz, y: q.level });
      }
    }
    for (const J of g.jams?.list || []) if (J.mesh && !J.down && J.jam > 0.25 && Math.hypot(J.B.x - P.x, J.B.z - P.z) < 60) {
      const h = Math.min(J.B.span / 2 - 0.3, J.p.w + 2.5); this.near.push({ x: J.B.x - J.B.ux * h - J.dx * 3, z: J.B.z - J.B.uz * h - J.dz * 3, dx: J.B.ux, dz: J.B.uz, vx: J.dx, vz: J.dz, L: h * 2, jam: J });
    }
    this.sound = hiss;
  }

  // where a point is on one: how far out along it, and across it (downstream +); null if it is not at it
  at(q, x, z, r = BAND) { const ex = x - q.x, ez = z - q.z, u = ex * q.dx + ez * q.dz, v = ex * q.vx + ez * q.vz; return u > 0.8 && u < q.L + 0.3 && Math.abs(v) < r ? { u, v } : null; }

  // From player.js, as you move to nx, nz: where that leaves you, or null if there is nothing in the way
  hold(P, nx, nz, dt, water, depth, haul) {
    const g = this.game, st = P.stats, dv = depth * (water?.vel ?? 0);
    if (P.pin) return this.pinned(P, dt, water, dv, haul);
    if (!water || depth < 0.4 || P.pos.y > water.level + 0.25 || this.free > g.time) return null;
    for (const q of this.near) {
      const h = this.at(q, nx, nz); if (!h) continue;
      const v0 = (P.pos.x - q.x) * q.vx + (P.pos.z - q.z) * q.vz, side = v0 < 0 ? -1 : 1;
      if (side < 0 && dv > HOLDS) {
        P.pin = { q, u: h.u, k: 0, t: 0, hurtT: 0 }; P.vel.set(0, P.vel.y, 0); g.shake = Math.max(g.shake || 0, 0.25);
        g.audio?.splash?.(); g.moment?.('strainer');
        g.toast('The river sets you against the branches and goes on through them without you. Up over it: hold W or Space!', true);
        g.tell?.(q.jam ? 'the river pinned you against the drift at a bridge.' : 'the river pinned you against a fallen tree.', 'hurt'); g.learn?.('strainer');
        return this.pinned(P, 0, water, dv, false);
      }
      const e = side * BAND - h.v; return { x: nx + q.vx * e, z: nz + q.vz * e }; // (slack water, or from below it: only a tree in the way)
    }
    return null;
  }
  // held on it. Hauling yourself up over takes a few seconds and most of your wind, longer the harder the river leans on
  // you and with hands that can't feel the limbs; out of wind, you are under as much as over
  pinned(P, dt, water, dv, haul) {
    const g = this.game, st = P.stats, Q = P.pin, q = Q.q, v = water?.vel ?? 0;
    const off = (d) => ({ x: q.x + q.dx * Q.u + q.vx * d, z: q.z + q.dz * Q.u + q.vz * d });
    if (dv < HOLDS * 0.5 || q.jam?.down || (q.jam && q.jam.jam < 0.1)) { P.pin = null; return null; } // (the river has let you go, or the jam has)
    Q.t += dt; P.wet = 1; P.vel.x = P.vel.z = 0;
    st.stamina = Math.max(0, st.stamina - dt * (haul ? 4 + 3 * v : 2 + 2 * v));
    if (haul) Q.k += dt / (2.2 + 1.6 * v) * (1 - 0.45 * (P.numb || 0)) * (st.stamina > 0 ? 1 : 0.55); else Q.k = Math.max(0, Q.k - dt * 0.15);
    if (st.stamina <= 0 && (Q.hurtT += dt) > 1) { Q.hurtT = 0; if (!Q.under) { Q.under = true; g.toast('Your arms give out, and the water piles up over your head.', true); } P.hurt(4, 'strainer'); }
    if (Q.k >= 1) {
      P.pin = null; this.free = g.time + 1.5; st.energy = Math.max(0, st.energy - 4); g.audio?.splash?.();
      g.toast('You get a leg over, then the rest of you, and drop into the slack behind it.'); return off(BAND + 0.3);
    }
    return off(-BAND + 0.35 * Q.k);
  }

  // A boat moving to nx, nz: null if nothing is in her way, else where she gets to (along it, never further into it, so she
  // can be worked round its end), and whether the current has by now laid her against it and rolled her
  boat(b, nx, nz, cv, dt) {
    for (const q of this.near) {
      const h = this.at(q, nx, nz, 1.2); if (!h) continue;
      const v0 = (b.x - q.x) * q.vx + (b.z - q.z) * q.vz; if (Math.abs(h.v) > Math.abs(v0)) continue; // (coming off it)
      if (v0 < 0 && cv > 0.8) b.pinT = (b.pinT || 0) + dt * cv;
      return { x: nx + q.vx * (v0 - h.v), z: nz + q.vz * (v0 - h.v), roll: (b.pinT || 0) > 7 };
    }
    b.pinT = Math.max(0, (b.pinT || 0) - dt); return null;
  }
  // an empty boat adrift on one, however far off you are: where it goes instead, out along the tree toward the end of it
  empty(b, nx, nz, dt) {
    for (const q of this.list) { if (Math.abs(q.mx - nx) > 40 || Math.abs(q.mz - nz) > 40) continue;
      const h = this.at(q, nx, nz, 1.2); if (!h) continue; const v0 = (b.x - q.x) * q.vx + (b.z - q.z) * q.vz; if (v0 > 0) continue;
      return { x: nx + q.vx * (v0 - h.v) + q.dx * 0.3 * dt, z: nz + q.vz * (v0 - h.v) + q.dz * 0.3 * dt }; }
    return null;
  }
}
