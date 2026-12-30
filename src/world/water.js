import * as THREE from 'three';
import { half } from '../util/packed.js';
import { W, height, bankCrest, overBank } from './worldgen.js';
import { MATS } from '../render/materials.js';

// The meshes of the rivers and lakes, from the parts waterlay.js worked out (in order), a tile at a time.
export function buildWater(scene, parts) {
  const tiles = new Map();
  for (const part of parts) for (const t of part) { const a = tiles.get(t.k); if (a) a.push(t); else tiles.set(t.k, [t]); }
  const meshes = []; let most = 0; for (const a of tiles.values()) most = Math.max(most, a.reduce((n, t) => n + t.n, 0));
  const flat = new Int8Array(most * 4); for (let i = 0; i < most; i++) flat[i * 4 + 1] = 127; const level = new THREE.BufferAttribute(flat, 4, true); // (level: a byte a side says it, and one lot of them does for every tile)
  const join = (a, f) => { if (a.length === 1) return a[0][f]; const A = new a[0][f].constructor(a.reduce((n, t) => n + t[f].length, 0)); let o = 0; for (const t of a) { A.set(t[f], o); o += t[f].length; } return A; };
  for (const a of tiles.values()) {
    const g = new THREE.BufferGeometry(), n = a.reduce((m, t) => m + t.n, 0), attr = (name, f, size, norm = false) => g.setAttribute(name, new THREE.BufferAttribute(join(a, f), size, norm)), rough = (name, f, size) => g.setAttribute(name, half(join(a, f), size));
    attr('position', 'pos', 3); attr('aFlow', 'flow', 3); rough('aFlow2', 'flow2', 2); attr('aBank', 'bank', 2); rough('aRise', 'rise', 3); attr('aAcross', 'acr', 2); attr('aStain', 'stain', 1, true);
    g.setAttribute('aBurn', new THREE.BufferAttribute(new Uint8Array(n * 2), 2, true)); // (bare ground upstream, and ash, 0..1 in a byte: game/runoff.js)
    attr('aSrc', 'src', 2); // (which stream: a breach surge runs down one)
    rough('aMouth', 'mouth', 1);
    g.userData.src = g.attributes.aSrc.array; // (debug.js and runoff.js read it)
    g.setAttribute('normal', level);
    const idx = new (n > 65000 ? Uint32Array : Uint16Array)(a.reduce((m, t) => m + t.idx.length, 0)); let o = 0, base = 0;
    for (const t of a) { for (let i = 0; i < t.idx.length; i++) idx[o++] = t.idx[i] + base; base += t.n; }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.boundingSphere.radius += 4;
    const m = new THREE.Mesh(g, MATS.water);
    m.matrixAutoUpdate = false;
    scene.add(m);
    meshes.push(m);
  }
  return meshes;
}

// The banks as the drawn water knows them (aBank: the crest between each vertex and the channel, the ground under it), worked out
// again where loose water has changed the ground (game/loose.js). A few vertices a turn: it is a generator.
export function* rebank(meshes, b) {
  for (const m of meshes) {
    const G = m.geometry, B = G.boundingSphere, src = G.userData.src; if (B.center.x + B.radius < b.x0 || B.center.x - B.radius > b.x1 || B.center.z + B.radius < b.z0 || B.center.z - B.radius > b.z1) continue;
    const P = G.attributes.position.array, A = G.attributes.aBank.array; let n = 0;
    for (let v = 0; v < P.length / 3; v++) {
      const ri = src[v * 2]; if (ri < 0) continue; const x = P[v * 3], z = P[v * 3 + 2], p = W.rivers[ri][src[v * 2 + 1]];
      if (Math.max(x, p.x) < b.x0 || Math.min(x, p.x) > b.x1 || Math.max(z, p.z) < b.z0 || Math.min(z, p.z) > b.z1) continue;
      const h = height(x, z), c = A[v * 2]; if (c > -9e3 && c < 9e3) A[v * 2] = overBank(x, z, h, p, Math.max(h, bankCrest(x, z, p.x, p.z, p.w, p.lvl))); A[v * 2 + 1] = c > -9e3 ? Math.min(h, A[v * 2 + 1]) : h;
      if (++n % 24 === 0) yield;
    }
    if (n) G.attributes.aBank.needsUpdate = true;
  }
}
