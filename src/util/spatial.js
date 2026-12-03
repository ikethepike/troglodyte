// Simple uniform-grid spatial hash for colliders and interactables (XZ plane).
export class SpatialHash {
  constructor(cell = 8) {
    this.cell = cell;
    this.map = new Map();
    this.stamp = 0;
  }
  key(i, j) { return i * 100003 + j; }
  insert(o) {
    const c = this.cell, r = o.br ?? o.r ?? 1;
    const i0 = Math.floor((o.x - r) / c), i1 = Math.floor((o.x + r) / c);
    const j0 = Math.floor((o.z - r) / c), j1 = Math.floor((o.z + r) / c);
    o._cells = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this.key(i, j);
      let a = this.map.get(k);
      if (!a) { a = []; this.map.set(k, a); }
      a.push(o); o._cells.push(k);
    }
  }
  remove(o) {
    if (!o._cells) return;
    for (const k of o._cells) {
      const a = this.map.get(k);
      if (!a) continue;
      const idx = a.indexOf(o);
      if (idx >= 0) { a[idx] = a[a.length - 1]; a.pop(); }
      if (!a.length) this.map.delete(k);
    }
    o._cells = null;
  }
  query(x, z, r, cb) {
    const c = this.cell;
    const i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c);
    const j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    const st = ++this.stamp;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.map.get(this.key(i, j));
      if (!a) continue;
      for (let n = 0; n < a.length; n++) {
        const o = a[n];
        if (o._st === st) continue;
        o._st = st;
        cb(o);
      }
    }
  }
}

const STEP = 0.5;
// Resolve a circle (x,z,rad) against colliders. Returns {x,z,slow}.
const out = { x: 0, z: 0, slow: 0 };
export function resolveCircle(hash, x, z, rad, y = 0) {
  out.slow = 0;
  for (let iter = 0; iter < 2; iter++) {
    hash.query(x, z, rad + 3, (c) => {
      if (c.kind === 2) return; // tree limbs: see resolveLimbs
      // you step over anything under about knee height (small rocks, low logs, stumps)
      if (c.y0 !== undefined && (y + STEP > c.y1 || y + 1.6 < c.y0)) return;
      if (c.kind === 1) {
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz < (c.r + rad) * (c.r + rad)) out.slow = Math.max(out.slow, c.slowAmt ?? 0.55);
        return;
      }
      if (c.box) {
        // oriented box
        const dx = x - c.x, dz = z - c.z;
        const lx = dx * c.ca + dz * c.sa, lz = -dx * c.sa + dz * c.ca;
        const px = Math.max(-c.hx, Math.min(c.hx, lx)), pz = Math.max(-c.hz, Math.min(c.hz, lz));
        let ex = lx - px, ez = lz - pz;
        const d2 = ex * ex + ez * ez;
        if (d2 < rad * rad) {
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2), push = rad - d;
            ex /= d; ez /= d;
            const wx = ex * c.ca - ez * c.sa, wz = ex * c.sa + ez * c.ca;
            x += wx * push; z += wz * push;
          } else {
            // inside: push out along smallest axis
            const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
            let nlx = 0, nlz = 0;
            if (ox < oz) nlx = Math.sign(lx) * (ox + rad); else nlz = Math.sign(lz) * (oz + rad);
            x += nlx * c.ca - nlz * c.sa; z += nlx * c.sa + nlz * c.ca;
          }
        }
        return;
      }
      const dx = x - c.x, dz = z - c.z;
      const rr = c.r + rad;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-8) {
        const d = Math.sqrt(d2), push = rr - d;
        x += (dx / d) * push; z += (dz / d) * push;
      }
    });
  }
  out.x = x; out.z = z;
  return out;
}

export function boxCollider(x, z, hx, hz, rot, y0 = -1e9, y1 = 1e9) {
  return { box: true, x, z, hx, hz, ca: Math.cos(rot), sa: Math.sin(rot), br: Math.hypot(hx, hz), y0, y1 };
}

// ---------------------------------------------------------------- tree limbs
// Each tree near the player carries its species' limb capsules (model space). On first contact
// they are transformed to world space once and cached. The player is a vertical capsule from the
// knee to the crown of the head: limbs below the knee are stepped over, limbs at body height push
// you aside, limbs just above the head stop a jump.
const KNEE = 0.5, HEAD = 1.78;
function worldCaps(c) {
  const L = c.limbs, m = c.mat, o = c.mo, n = L.length / 7;
  const cap = new Float32Array(n * 7);
  const sc = (Math.hypot(m[o], m[o + 2]) + Math.hypot(m[o + 8], m[o + 10])) * 0.5;
  for (let i = 0; i < n; i++) {
    for (let e = 0; e < 2; e++) {
      const lx = L[i * 7 + e * 3], ly = L[i * 7 + e * 3 + 1], lz = L[i * 7 + e * 3 + 2];
      cap[i * 7 + e * 3] = m[o] * lx + m[o + 4] * ly + m[o + 8] * lz + m[o + 12];
      cap[i * 7 + e * 3 + 1] = m[o + 1] * lx + m[o + 5] * ly + m[o + 9] * lz + m[o + 13];
      cap[i * 7 + e * 3 + 2] = m[o + 2] * lx + m[o + 6] * ly + m[o + 10] * lz + m[o + 14];
    }
    cap[i * 7 + 6] = L[i * 7 + 6] * sc;
  }
  return cap;
}
const lout = { x: 0, z: 0, ceil: false, hits: 0 };
export function resolveLimbs(hash, x, z, y, rad, head = HEAD) {
  lout.ceil = false; lout.hits = 0;
  const y0 = y + KNEE, y1 = y + head;
  for (let iter = 0; iter < 2; iter++) {
    hash.query(x, z, rad, (c) => {
      if (c.kind !== 2) return;
      const dx0 = x - c.x, dz0 = z - c.z;
      if (dx0 * dx0 + dz0 * dz0 > (c.r + rad) * (c.r + rad)) return;
      if (c.mat[c.mo + 15] === 0) return; // tree removed
      const cap = c.cap || (c.cap = worldCaps(c));
      for (let i = 0; i < cap.length; i += 7) {
        const ax = cap[i], ay = cap[i + 1], az = cap[i + 2], bx = cap[i + 3], by = cap[i + 4], bz = cap[i + 5], r = cap[i + 6];
        const R = r + rad;
        if (Math.min(ay, by) - r > y1 + rad || Math.max(ay, by) + r < y0) continue;
        if (x + R < Math.min(ax, bx) || x - R > Math.max(ax, bx) || z + R < Math.min(az, bz) || z - R > Math.max(az, bz)) continue;
        // closest points between the limb A→B and the body segment (x, y0..y1, z)
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const a = ux * ux + uy * uy + uz * uz, e = y1 - y0;
        let s = 0.5, t = 0;
        for (let k = 0; k < 3; k++) { // alternating projection between the two segments
          t = a > 1e-9 ? Math.min(1, Math.max(0, ((x - ax) * ux + (y0 + e * s - ay) * uy + (z - az) * uz) / a)) : 0;
          s = Math.min(1, Math.max(0, (ay + uy * t - y0) / e));
        }
        const px = ax + ux * t, py = ay + uy * t, pz = az + uz * t;
        const nx = x - px, ny = y0 + e * s - py, nz = z - pz;
        const d2 = nx * nx + ny * ny + nz * nz;
        if (d2 >= R * R) continue;
        const h = Math.sqrt(nx * nx + nz * nz);
        if (Math.abs(ny) > 0.8 * Math.sqrt(d2) && py > y1 - 0.05) { lout.ceil = true; continue; } // overhead
        const want = Math.sqrt(Math.max(0, R * R - ny * ny));
        let push = Math.min(0.35, want - h);
        if (push <= 0) continue;
        let qx, qz;
        if (h > 1e-4) { qx = nx / h; qz = nz / h; } else { const l = Math.hypot(uz, ux) || 1; qx = -uz / l; qz = ux / l; }
        x += qx * push; z += qz * push; lout.hits++;
      }
    });
  }
  lout.x = x; lout.z = z;
  return lout;
}
