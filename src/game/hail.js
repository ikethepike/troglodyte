// Hail. A violent storm in the warm half of the year throws its water up past the cold and drops it as stone (environment.js
// hail, hailing). The air is full of it (environment.js HAIL_V); this is where it lands: stones that strike by you, jump and
// lie; what they do to you with nothing over your head; and to the glass and the old shakes of a house. Any roof will do
// against it, and a big tree takes the worst out. It whitens the ground (materials.js uHail) and is gone in a quarter of an hour.
import * as THREE from 'three';
import { groundAt, waterAt } from '../world/worldgen.js';
import { STANDING } from '../world/structure/structure.js';
import { clamp } from '../util/noise.js';

const N = 320, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class Hail {
  constructor(game) {
    this.game = game; this.due = 0; this.hitT = 1; this.houseT = 4; this.next = 0; this.live = false;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xdfe8ee, emissive: 0x4c545a, flatShading: true }), N);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); game.scene.add(this.mesh);
    this.s = Array.from({ length: N }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, rest: 0 })); this.mesh.instanceMatrix.array.fill(0);
  }
  update(dt) {
    const g = this.game, env = g.env, h = env.hailing, P = g.player;
    if (h > 0.03 && !env.underground) this.land(dt, h); else if (!this.live) return;
    this.fly(dt); if (h < 0.05) return;
    const out = !env.indoor && !g.inCave && !g.inUnder && !g.shelterAt(P.pos.x, P.pos.z) && !g.fly && !P.swimming, tree = g.canopyAt?.(P.pos.x, P.pos.z) ?? 0.4;
    if (out && h > 0.15) {
      if (!this.told) { this.told = true; g.toast('Hail, the size of walnuts. Get something over your head: a roof, a ledge, the biggest tree there is.', true); g.tell?.('you were caught out in the hail.', 'wind'); this.noteT = 20; }
      if ((this.hitT -= dt * h * (1 - tree * 0.75)) <= 0) { this.hitT = 0.8 + Math.random() * 1.6; P.hurt((1 + Math.random() * 2.4) * (P.crouch ? 0.6 : 1) * (g.worn.has('cap') ? 0.75 : 1), 'hail'); }
    }
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) g.learn?.('hail');
    if (h > 0.35 && (this.houseT -= dt) <= 0) { this.houseT = 2.5 + Math.random() * 4; this.houses(h); }
  }
  // the next to come down, in front of you mostly
  land(dt, h) {
    const g = this.game, c = g.camera.position, e = g.camera.matrixWorld.elements, w = g.env.airWind; this.live = true; this.mesh.visible = true;
    for (this.due = Math.min(24, this.due + dt * 190 * h); this.due >= 1; this.due--) {
      const a = Math.atan2(-e[10], -e[8]) + (Math.random() - 0.5) * 2.6, r = 1 + 13 * Math.sqrt(Math.random()), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (g.roofedAt(x, z) || g.shelterAt(x, z) || g.inCave) continue;
      const q = this.s[this.next = (this.next + 1) % N], gy = groundAt(x, z); Object.assign(q, { on: true, x, z, y: gy + 0.6 + Math.random() * 1.2, vx: (w?.x || 0) * 1.2, vz: (w?.y || 0) * 1.2, vy: -19, r: 0.008 + 0.014 * Math.random() ** 2 + 0.006 * h, rest: 0, g: gy, wet: (waterAt(x, z)?.level ?? -1e9) > gy });
    }
  }
  fly(dt) {
    const A = this.mesh.instanceMatrix.array, c = this.game.camera.position; let any = false;
    this.s.forEach((q, i) => {
      if (!q.on) return; any = true;
      if (q.rest > 0) { if ((q.rest -= dt) <= 0) { q.on = false; A.fill(0, i * 16, i * 16 + 16); return; } }
      else {
        q.vy -= 9.8 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        if (q.y < q.g + q.r) { const b = groundAt(q.x, q.z); q.g = b; if (q.wet) { q.on = false; A.fill(0, i * 16, i * 16 + 16); return; } q.y = b + q.r; if (q.vy < -2.2) { q.vy *= -(0.16 + Math.random() * 0.16); q.vx = q.vx * 0.3 + (Math.random() - 0.5) * 2.2; q.vz = q.vz * 0.3 + (Math.random() - 0.5) * 2.2; } else q.rest = 5 + Math.random() * 5; }
      }
      _m.compose(_p.set(q.x, q.y, q.z), _q, _s.setScalar(Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z) < 0.9 ? 0 : q.r * (q.rest > 0 ? Math.min(1, q.rest) : 1))).toArray(A, i * 16);
    });
    this.mesh.instanceMatrix.needsUpdate = true; this.live = any; this.mesh.visible = any; if (!any) this.told = this.told && this.game.env.weather.hail > 0;
  }
  // panes go, and old shakes split; a sound roof stands it
  houses(h) {
    const g = this.game, P = g.player.pos, wv = g.windVec, l = Math.hypot(wv.x, wv.z) || 1;
    g.structures.near(P.x, P.z, 90, (S) => {
      if (!S.prepared || Math.random() > 0.5) return; const L = S.members.filter((m) => m.state === STANDING && (m.kind === 'glass' && Math.random() < 0.1 * h || m.kind === 'roofing' && m.mat === 'shake' && m.cond < 0.3 && Math.random() < 0.02 * h)).slice(0, 3); if (!L.length) return;
      for (const m of L) S.fall(m, 'hail', new THREE.Vector3(wv.x / l * 1.5, -1, wv.z / l * 1.5)); S.settle('hail');
      if (L.some((m) => m.kind === 'glass') && Math.hypot(S.center.x - P.x, S.center.z - P.z) < 40) g.audio?.glass?.();
    });
  }
  // what it is falling on over your head, for the ear: 1 on tin, less on shakes, 0 in the open
  roof() {
    const g = this.game, P = g.player.pos; if (!g.env.indoor || g.inCave) return 0; let t = 0.45; g.structures.near(P.x, P.z, 1, (S) => { if (S.tinRoof === undefined) S.tinRoof = S.members.some((m) => m.kind === 'roofing' && m.mat === 'tin'); if (S.tinRoof) t = 1; }); return clamp(t, 0, 1);
  }
}
