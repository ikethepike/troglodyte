import * as THREE from 'three';
import { segObb } from '../world/structure/obb.js';

// ------------------------------------------------------------------ what you are looking at, for the hands
// Most things to pick up or do are a point, and the one nearest the middle of your view is meant. A thing with a size (a
// trunk, a cupboard, a bed) has its box instead (o.box): look at any part of it from arm's length and that is what you
// have hold of, before any point near by; look just off the edge of it and it still counts, but no better than a point.
// A wall or a shut door in between, and it is out of reach. (Over a bed at the trunk behind it, it is the trunk.)
const REACH = 2.9, _e = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3(), _d = new THREE.Vector3();
// the point of a box nearest a point
function nearest(B, p, out) { _d.subVectors(p, B.c); out.copy(B.c); for (let k = 0; k < 3; k++) out.addScaledVector(B.u[k], Math.max(-B.h[k], Math.min(B.h[k], _d.dot(B.u[k])))); return out; }
// how good an aim (eye, looking along f) is at o; -Infinity: not at it at all. done: there is nothing more in it
export function aim(g, o, eye, f, done = false) {
  const B = typeof o.box === 'function' ? o.box() : o.box;
  if (!B) {
    const dx = o.x - eye.x, dy = (o.y ?? g.player.pos.y) - eye.y, dz = o.z - eye.z, d = Math.hypot(dx, dy, dz);
    if (d > (o.r || 1) + 2.0) return -Infinity;
    const dot = (dx * f.x + dy * f.y + dz * f.z) / d;
    return dot < 0.72 ? -Infinity : dot * 2 - d * 0.15 + (o.kind === 'resin' || o.kind === 'bark' ? -0.4 : 0);
  }
  const small = Math.max(B.h[0], B.h[1], B.h[2]) < 0.3, t = segObb(B, eye, _e.copy(eye).addScaledVector(f, REACH), small ? 0.09 : 0.04);
  if (t >= 0) { _q.copy(eye).addScaledVector(f, t * REACH); return walled(g, eye, _q) ? -Infinity : (done ? 1.9 : o.kind === 'sleep' ? 2.5 : 3) - t * REACH * 0.15; }
  if (done) return -Infinity;
  let l = Math.max(0.1, _p.subVectors(B.c, eye).dot(f)); for (let k = 0; k < 3; k++) { nearest(B, _p.copy(eye).addScaledVector(f, l), _q); l = Math.max(0.1, _d.subVectors(_q, eye).dot(f)); }
  const d = _d.subVectors(_q, eye).length(), dot = d > 1e-4 ? _d.dot(f) / d : 1;
  return d > REACH || dot < 0.93 || walled(g, eye, _q) ? -Infinity : dot * 2 - d * 0.15 - 0.1;
}
// is there a wall (anything solid that goes up past your eye) between your eye and a point? (Not what is topped: a board
// fallen on the ceiling over you is solid to the ground only for what goes on four legs)
export function walled(g, a, p) {
  let hit = false; const lx = p.x - a.x, lz = p.z - a.z, ly = p.y - a.y, L = Math.hypot(lx, lz) || 1e-6, end = 1 - Math.min(0.5, 0.12 / L);
  g.colliders.query((a.x + p.x) / 2, (a.z + p.z) / 2, L / 2, (c) => {
    if (hit || !c.box || c.topped || c.y1 < a.y + 0.2 || c.of != null && c.S?.members[c.of]?.stash) return;
    // (its faces a little in: what stands against it is on this side of it)
    let t0 = 0, t1 = end; const ox = a.x - c.x, oz = a.z - c.z;
    for (const [q, v, h] of [[ox * c.ca + oz * c.sa, lx * c.ca + lz * c.sa, c.hx], [-ox * c.sa + oz * c.ca, -lx * c.sa + lz * c.ca, c.hz]]) {
      const k = Math.max(0.015, h - 0.06); if (Math.abs(v) < 1e-9) { if (Math.abs(q) > k) return; continue; }
      const u0 = (-k - q) / v, u1 = (k - q) / v; t0 = Math.max(t0, Math.min(u0, u1)); t1 = Math.min(t1, Math.max(u0, u1)); if (t0 > t1) return;
    }
    if (a.y + ly * t0 > (c.y0 ?? -1e9)) hit = true;
  });
  return hit;
}
