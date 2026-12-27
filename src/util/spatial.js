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
// (noTopped: leave out what stands for a thing with a top - the player meets rocks, stumps, fallen trunks and loose timbers
// by their drawn shape alone: rockBlocked)
// (under: you are inside the hill: only what is in there with you, not the trees standing over it)
export function resolveCircle(hash, x, z, rad, y = 0, noTopped = false, under = false) {
  out.slow = 0;
  for (let iter = 0; iter < 2; iter++) {
    hash.query(x, z, rad + 3, (c) => {
      if (c.kind === 2 || (noTopped && c.topped) || (under && !c.under)) return; // tree limbs: see resolveLimbs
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
export function worldCaps(c) {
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

// ---- rocks as drawn (world/rocktops.js): the heightfield cell (m), standing on them and being stopped by them
export const CAP_CELL = 0.2;
// The highest rock top at (x, z) that is within a step (STEP) of feet at y, or -Infinity. Bilinear where the four
// cells round it are all rock you could step onto, else the highest of those that are: so its edge is a clean step,
// not a ramp, and the ground under you never disagrees with rockBlocked about a cell (you can't be beside a top you
// could step onto and fall past it).
// (loose: only what lies loose on top of things)
export function rockTopAt(hash, x, z, y, STEP = 0.5, loose = false) {
  let best = -Infinity;
  const lim = y + STEP;
  hash.query(x, z, 0, (cp) => {
    if (loose && !cp.loose) return;
    const gx = (x - cp.x0) / CAP_CELL, gz = (z - cp.z0) / CAP_CELL, i = Math.floor(gx), j = Math.floor(gz);
    if (i < 0 || j < 0 || i >= cp.nx - 1 || j >= cp.nz - 1) return;
    const H = cp.s, n = cp.nx, a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i], d = H[(j + 1) * n + i + 1];
    const ok = (v) => v > -1e8 && v <= lim;
    let h;
    if (ok(a) && ok(b) && ok(c) && ok(d)) { const fx = gx - i, fz = gz - j; h = (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz; }
    else h = Math.max(ok(a) ? a : -1e9, ok(b) ? b : -1e9, ok(c) ? c : -1e9, ok(d) ? d : -1e9);
    if (h > -1e8 && h > best) { best = h; rockTopAt.wood = cp.wood; }
  });
  return best;
}
rockTopAt.wood = false; // (what the last top found is: a stump or a log, else rock)
// How far is a body of radius r with its feet at y, standing at (x, z), into rock (0: clear)? A cell of rock is in
// your way where it rises past your ankle (feet + ANKLE) and comes down below your head (feet + 1.6), unless it is
// top you could step onto from there (within STEP). `out` (if given) gets the way out: away from what you're in,
// weighted by how far (px, pz).
export function rockBlocked(hash, x, z, y, r, out = null, STEP = 0.5, ANKLE = 0.15) {
  let pen = 0, px = 0, pz = 0;
  hash.query(x, z, r, (cp) => {
    if (cp.top < y + ANKLE) return;
    const n = cp.nx, i0 = Math.max(0, Math.ceil((x - r - cp.x0) / CAP_CELL)), i1 = Math.min(n - 1, Math.floor((x + r - cp.x0) / CAP_CELL));
    const j0 = Math.max(0, Math.ceil((z - r - cp.z0) / CAP_CELL)), j1 = Math.min(cp.nz - 1, Math.floor((z + r - cp.z0) / CAP_CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const q = j * n + i, t = cp.t[q];
      if (t < y + ANKLE || cp.b[q] > y + 1.6 || cp.s[q] > -1e8 && cp.s[q] <= y + STEP) continue;
      const dx = x - (cp.x0 + i * CAP_CELL), dz = z - (cp.z0 + j * CAP_CELL), d = Math.sqrt(dx * dx + dz * dz);
      if (d >= r) continue;
      if (r - d > pen) pen = r - d;
      if (out && d > 1e-4) { px += dx / d * (r - d); pz += dz / d * (r - d); }
    }
  });
  if (out) { out.px = px; out.pz = pz; }
  return pen;
}
// The top of a thing that has only a collider (a wall burnt down to the knee, a stump's post, a kerb) at (x, z), within a
// step of feet at y, or -Infinity: what you come down on is something to stand on, never something to fall into.
// (not what grows: nobody stands on a laurel; stand: but a stump is)
export function solidTopAt(hash, x, z, y, STEP = 0.5) {
  let best = -Infinity;
  hash.query(x, z, 0, (c) => {
    if (c.kind === 1 || c.kind === 2 || c.topped || c.under || c.nat && !c.stand || c.y1 === undefined || c.y1 > y + STEP || c.y1 <= best) return;
    const dx = x - c.x, dz = z - c.z;
    if (c.box ? Math.abs(dx * c.ca + dz * c.sa) <= c.hx && Math.abs(-dx * c.sa + dz * c.ca) <= c.hz : dx * dx + dz * dz <= c.r * c.r) best = c.y1;
  });
  return best;
}
// Coming down from y0 to y1 at (x, z) onto a flank too steep to stand on: { y: where your feet meet it, dx, dz: the way
// you slip off it (to a place to stand within reach at about that height, if there is one, else down it) }, or null.
const _fl = { y: 0, dx: 0, dz: 0 };
export function flankAt(hash, x, z, y0, y1) {
  let hit = -Infinity, C = null;
  hash.query(x, z, 0, (cp) => {
    const i = Math.round((x - cp.x0) / CAP_CELL), j = Math.round((z - cp.z0) / CAP_CELL); if (i < 0 || j < 0 || i >= cp.nx || j >= cp.nz) return;
    const q = j * cp.nx + i, t = cp.t[q];
    if (t < -1e8 || cp.s[q] > -1e8 || t < y1 || t > y0 + 0.15 || t <= hit) return;
    hit = t; C = cp;
  });
  if (!C) return null;
  let ax = 0, az = 0, bd = 1e9, gx = 0, gz = 0;
  const n = C.nx, i0 = Math.round((x - C.x0) / CAP_CELL), j0 = Math.round((z - C.z0) / CAP_CELL);
  for (let j = Math.max(0, j0 - 2); j <= Math.min(C.nz - 1, j0 + 2); j++) for (let i = Math.max(0, i0 - 2); i <= Math.min(n - 1, i0 + 2); i++) {
    const q = j * n + i, dx = C.x0 + i * CAP_CELL - x, dz = C.z0 + j * CAP_CELL - z, d = Math.hypot(dx, dz);
    if (C.s[q] > -1e8 && Math.abs(C.s[q] - hit) < 0.45 && d < bd) { bd = d; ax = dx; az = dz; }
    const t = Math.max(C.t[q], hit - 1); if (d > 0.05) { gx -= dx / d * (t - hit); gz -= dz / d * (t - hit); }
  }
  if (bd > 0.45) { ax = gx; az = gz; }
  const l = Math.hypot(ax, az); _fl.y = hit; _fl.dx = l > 1e-6 ? ax / l : 1; _fl.dz = l > 1e-6 ? az / l : 0;
  return _fl;
}
