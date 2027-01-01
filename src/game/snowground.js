// The snow as ground: how high it stands at a place, as it is drawn (materials.js SNOW_RISE) and as everything that walks
// or lies on it goes by. The depth is the snow map's (render/snowfield.js); each corner of the drawn ground says how much
// of it can stand there (chunkWorker.js snowHolds: none in water or a house, little on a road or a face), it is blown into
// low waves, and it is melted or trodden out round whatever you would be sorry to lose under it: a fire, a pack, a grave.
import * as THREE from 'three';
import { G, MATS } from '../render/materials.js';
import { CHUNK, SEG, groundAt } from '../world/worldgen.js';
import { clamp, smoothstep } from '../util/noise.js';

export const RISE = 0.34, MELTS = 12; // (m it stands for a depth of 1, settled; how many hollows are kept)
const STEP = CHUNK / SEG, LOOSE = new Set(['pickup', 'bark', 'deadwood', 'resin', 'beetree', 'boat', 'folk', 'cablecar', 'door']);
export const wave = (x, z) => 0.84 + 0.16 * Math.sin(x * 0.41 + 1.7 * Math.sin(z * 0.23)) * Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.19));

export class SnowGround {
  constructor(game) { this.game = game; this.t = 0; this.holes = []; }
  // how much of the snow can stand here, 0..1, off the drawn ground's corners
  mask(x, z) {
    const C = this.game.chunks, cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), m = C.chunks.get(C.key(cx, cz))?.data?.terr?.snw; if (!m) return 0;
    const u = clamp((x - cx * CHUNK) / STEP, 0, SEG - 1e-4), v = clamp((z - cz * CHUNK) / STEP, 0, SEG - 1e-4), i = u | 0, j = v | 0, a = u - i, b = v - j, N = SEG + 1, k = j * N + i;
    return ((m[k] * (1 - a) + m[k + 1] * a) * (1 - b) + (m[k + N] * (1 - a) + m[k + N + 1] * a) * b) / 255;
  }
  // a number the ground is drawn by at a place, off its corners: 'trl' (how trodden), or its colour
  ground(x, z, out) {
    const C = this.game.chunks, cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), T = C.chunks.get(C.key(cx, cz))?.data?.terr; if (!T?.trl || !T.col) return null;
    const k = Math.round(clamp((z - cz * CHUNK) / STEP, 0, SEG)) * (SEG + 1) + Math.round(clamp((x - cx * CHUNK) / STEP, 0, SEG)); out[0] = T.col[k * 3]; out[1] = T.col[k * 3 + 1]; out[2] = T.col[k * 3 + 2]; out[3] = T.trl[k]; return out;
  }
  melted(x, z) { let k = 1; for (const q of G.uMelt.value) if (q.w > 0) k *= 1 - q.w * (1 - smoothstep(q.z, q.z + 1.8, Math.hypot(x - q.x, z - q.y))); return k; }
  // m above the bare ground (or the boards of a porch): the ground's own snow, and what has banked against a building (snowdrifts.js)
  top(x, z) { const d = this.game.drifts?.at(x, z) ?? -1, t = this.lying(x, z); return d > t ? d : t; }
  lying(x, z) {
    if (!(G.uSnow.value > 0)) return 0;
    const d = this.game.env.snowDepth(x, z); if (d <= 0) return 0;
    return Math.min(d, 1.6) * RISE * wave(x, z) * this.mask(x, z) * this.melted(x, z);
  }
  update(dt) {
    if ((this.t -= dt) > 0) return; this.t = 0.4;
    const g = this.game, P = g.player.pos, L = [];
    if (G.uSnow.value > 0) {
      g.interactables.query(P.x, P.z, 46, (o) => { if (!LOOSE.has(o.kind) && !g.inside(g.indoors, o.x, o.z, o.y)) L.push([Math.hypot(o.x - P.x, o.z - P.z), o.x, o.z, o.kind === 'fire' ? 2.6 : 2.1]); });
      L.sort((a, b) => a[0] - b[0]);
    }
    const M = G.uMelt.value;
    for (let i = 0; i < MELTS; i++) { const q = L[i]; if (q) M[i].set(q[1], q[2], q[3], 1 - smoothstep(32, 45, q[0])); else M[i].w = 0; }
    for (const H of [...this.holes]) if (g.env.snowDepth(H.x, H.z) < 0.25) { this.drop(H); if (Math.hypot(H.x - P.x, H.z - P.z) < 30) g.toast('The roof of the snow hole sags in the thaw and comes down.'); }
  }

  // ------------------------------------------------------------ a hole dug in it, for the night
  // null if it can be dug here, or why not
  why() {
    const g = this.game, P = g.player, x = P.pos.x - Math.sin(P.yaw) * 2, z = P.pos.z - Math.cos(P.yaw) * 2;
    if (g.env.indoor || g.inCave || g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y).onFloor) return 'You have a roof over you already.';
    if (g.env.snowDepth(x, z) * this.mask(x, z) < 0.5) return 'The snow is too thin here to dig into. It wants to be over your knees: look in a shaded cove, or the lee of a ridge.';
    return null;
  }
  dig(x, z, yaw, quiet = false) {
    const g = this.game, y = groundAt(x, z), mesh = new THREE.Mesh(domeGeom(), MATS.buildDS);
    mesh.position.set(x, y - 0.05, z); mesh.rotation.y = yaw; mesh.castShadow = mesh.receiveShadow = true; g.scene.add(mesh);
    const H = { x, z, yaw, mesh, shelter: { x, z, r: 1.5, level: 2, snow: true }, io: { x, y: y + 0.5, z, r: 1.5, kind: 'sleep', shelter: 2, label: 'Lie up in the snow hole' } };
    this.holes.push(H); g.shelters.push(H.shelter); g.interactables.insert(H.io); this.t = 0;
    if (!quiet) g.toast('You dig and heap and hollow it out. Inside there is no wind at all, and the snow holds what heat you have.');
  }
  drop(H) { const g = this.game; this.holes.splice(this.holes.indexOf(H), 1); g.shelters.splice(g.shelters.indexOf(H.shelter), 1); g.interactables.remove(H.io); g.scene.remove(H.mesh); }
  inHole(x, z) { return this.holes.some((H) => Math.hypot(x - H.x, z - H.z) < 1.35); }
  toJSON() { return this.holes.map((H) => [+H.x.toFixed(2), +H.z.toFixed(2), +H.yaw.toFixed(3)]); }
  fromJSON(d) { for (const [x, z, yaw] of d || []) this.dig(x, z, yaw, true); }
}

// a heap of it with a way in on the near side, lumpy as it was thrown up
let dome = null;
function domeGeom() {
  if (dome) return dome;
  const A = 22, R = 7, P = [], C = [], I = [], lump = (a, r) => 1 + 0.06 * Math.sin(a * 3 + r) + 0.045 * Math.sin(a * 7 + r * 2.3);
  for (let r = 0; r <= R; r++) for (let a = 0; a < A; a++) {
    const t = a / A * Math.PI * 2, e = r / R * Math.PI / 2, k = lump(t, r), h = Math.sin(e) * 1.35 * (r === R ? 1 : k), w = Math.cos(e) * 1.65 * k;
    P.push(Math.sin(t) * w, h, Math.cos(t) * w); const c = 0.86 + 0.05 * Math.sin(a * 5 + r * 3); C.push(c, c, c * 1.01);
  }
  for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) {
    if (r < 4 && (a < 2 || a >= A - 2)) continue; // (the way in)
    const b = (a + 1) % A, p = r * A + a, q = r * A + b; I.push(p, q, p + A, q, q + A, p + A);
  }
  dome = new THREE.BufferGeometry(); dome.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); dome.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); dome.setIndex(I); dome.computeVertexNormals();
  return dome;
}
