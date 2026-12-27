// Limbs taken off standing trees, one at a time, by the hatchet (game/tools.js).
// Every corner of a tree carries the joint its limb hangs from, and the joint of the branch on that limb (flora.js onLimb:
// aLimb1, aLimb2), for the wind to turn it about. So the joint is the limb's name: a limb gone is every triangle that hangs
// from its joint, its twigs and leaves with it, in the summer model and the bare one alike.
import * as THREE from 'three';
import { MATS, G } from '../render/materials.js';

// the triangles of a tree's model that hang from any of the joints in `off` (names: flora.js jointName), and those that don't
function sort(geo, off) {
  const ix = geo.index.array, A = geo.attributes.aLimb1.array, B = geo.attributes.aLimb2.array, on = [], gone = [];
  const J = off.map((n) => n.split(',').map(Number)), is = (a, i) => J.some((q) => a[i] === q[0] && a[i + 1] === q[1] && a[i + 2] === q[2]);
  for (let i = 0; i < ix.length; i += 3) { const v = ix[i] * 4; (is(A, v) || is(B, v) ? gone : on).push(ix[i], ix[i + 1], ix[i + 2]); }
  return [on, gone];
}
// a model of only those triangles, its corners shared with every other tree of the kind
function share(geo, idx) {
  const g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setIndex(idx); g.boundingSphere = geo.boundingSphere; g.boundingBox = geo.boundingBox; g.userData = geo.userData; return g;
}
// (what it shares is let go of first, or it would be freed under the others)
function free(g) { for (const k of Object.keys(g.attributes)) g.deleteAttribute(k); g.dispose(); }

export class LimbCuts {
  constructor(game) { this.game = game; this.trees = new Map(); this.live = new Map(); this.falling = []; }
  key(c, t, i) { return `${c.cx},${c.cz},${t},${i}`; }
  reset() { for (const k of [...this.live.keys()]) this.drop(k); for (const f of this.falling) this.land(f); this.falling = []; this.trees.clear(); }
  toJSON() { return [...this.trees]; }
  fromJSON(d) { this.reset(); for (const [k, off] of d || []) this.trees.set(k, off); }

  // what is left of a tree's model in this season (the model itself, if nothing is off it)
  geo(c, t, i, bare = false) {
    const F = this.game.chunks.flora, full = (bare && F.bare0[t]) || F.near[t], k = this.key(c, t, i), off = this.trees.get(k); if (!off) return full;
    let L = this.live.get(k); if (!L) this.live.set(k, (L = { c, models: new Map() }));
    if (!L.models.has(full)) L.models.set(full, share(full, sort(full, off)[0]));
    return L.models.get(full);
  }
  // the capsules (seven numbers each) of what still stands of a tree's limbs
  caps(c, t, i, L) {
    const off = this.trees.get(this.key(c, t, i)); if (!off) return L;
    const N = this.game.chunks.flora.limbNames[t], out = []; for (let k = 0; k < L.length / 7; k++) if (!N[k]?.some((n) => off.includes(n))) out.push(...L.subarray(k * 7, k * 7 + 7));
    return new Float32Array(out);
  }
  gone(c, t, i, names) { const off = this.trees.get(this.key(c, t, i)); return !!off && names.some((n) => off.includes(n)); }

  // the limb `name` comes off the tree at offset i * 16 of its chunk's instances, and drops
  cut(c, t, i, name, at) {
    const g = this.game, k = this.key(c, t, i), it = c.data.inst[t], o = i * 16, bare = g.season === 'winter', was = this.geo(c, t, i, bare), [, gone] = sort(was, [name]);
    if (gone.length) this.fall(share(was, gone), t, it, i, at);
    const off = this.trees.get(k) || []; off.push(name); this.trees.set(k, off); this.forget(k); this.apply(c, t, i);
    for (const col of c.limbCols || []) if (col.mat === it.m && col.mo === o) { col.limbs = this.caps(c, t, i, g.chunks.flora.limbs[t]); col.cap = null; }
  }
  // a chunk has it: draw what is left (florapool.js trimmed)
  apply(c, t, i) {
    const m = c.data?.inst?.[t]?.m, o = i * 16; if (!m || o >= m.length || m[o + 15] === 0) return;
    const T = this.game.chunks.pool.trimmed; if (!T.has(m)) T.set(m, new Map());
    T.get(m).set(o, { key: this.key(c, t, i), geo: (bare) => this.geo(c, t, i, bare) }); this.game.chunks.pool.touch();
  }
  applyChunk(c) { const p = `${c.cx},${c.cz},`; for (const k of this.trees.keys()) if (k.startsWith(p)) { const [t, i] = k.slice(p.length).split(','); this.apply(c, t, +i); } }
  // its models let go of
  forget(k) { const L = this.live.get(k); if (!L) return; this.live.delete(k); this.game.chunks.pool.forget(k); for (const g of L.models.values()) free(g); }
  drop(k) { this.forget(k); const [cx, cz, t] = k.split(','), m = this.game.chunks.chunks.get(this.game.chunks.key(+cx, +cz))?.data?.inst?.[t]?.m; if (m) this.game.chunks.pool.trimmed.delete(m); this.game.chunks.pool.touch(); }

  // ------------------------------------------------------------------ the limb, on its way down
  fall(geo, t, it, i, at) {
    const mesh = new THREE.InstancedMesh(geo, MATS.tree, 1), orig = it.m.slice(i * 16, i * 16 + 16), q = i * 3;
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(16), 16); mesh.instanceColor = new THREE.InstancedBufferAttribute(Float32Array.from(it.c ? it.c.slice(q, q + 3) : [1, 1, 1]), 3);
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; this.game.scene.add(mesh);
    const f = { mesh, orig, at: at.clone(), t: 0, drop: Math.max(0.2, at.y - this.game.groundY(at.x, at.z) - 0.25), down: 0, a: (i * 2.4) % 6.28 };
    this.falling.push(f); this.pose(f);
  }
  pose(f) {
    const y = Math.min(f.drop, 4.9 * f.t * f.t), M = new THREE.Matrix4().fromArray(f.orig), e = M.elements; e[3] = e[7] = e[11] = 0; e[15] = 1;
    M.premultiply(new THREE.Matrix4().makeTranslation(-f.at.x, -f.at.y, -f.at.z)).premultiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.cos(f.a), 0, Math.sin(f.a)), 0.3 * y / f.drop)).premultiply(new THREE.Matrix4().makeTranslation(f.at.x, f.at.y - y, f.at.z));
    // (once it is down it is inked out again as you gather it up: materials.js reads how far in it is from the time in its spare row)
    const a = f.mesh.instanceMatrix.array; M.toArray(a); a[3] = G.uTime.value - 1.1 * Math.max(0, 1 - f.down / 0.7); a[7] = f.orig[7]; a[11] = 0; f.mesh.instanceMatrix.needsUpdate = true;
    return y >= f.drop;
  }
  land(f) { this.game.scene.remove(f.mesh); free(f.mesh.geometry); f.mesh.dispose(); }
  update(dt) {
    if (this.falling.length) this.falling = this.falling.filter((f) => {
      f.t += dt; if (this.pose(f)) { if (!f.down) this.game.audio?.rustle?.(); f.down += dt; }
      if (f.down < 1.5) return true; this.land(f); return false;
    });
    for (const [k, L] of this.live) if (this.game.chunks.chunks.get(this.game.chunks.key(L.c.cx, L.c.cz)) !== L.c && !this.game.aftermath.live.has(k)) this.forget(k); // (a fallen tree may lie there drawn by it a moment longer)
  }
}
