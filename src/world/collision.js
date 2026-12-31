// Shared 2D collision for the collider registry. Two shapes:
//   circle  {x, z, r, top}                 trees, rocks, towers, props
//   segment {seg:true, x1, z1, x2, z2, r, top, x, z}
//           palace walls/doors; r is the half-thickness, x/z the midpoint
//           (kept so legacy distance checks never see NaN).
// `top` is the world Y of the collider's top: an actor at y >= top - 0.35
// stands ON it (floor), below that it is a wall. `enabled:false` colliders
// (open doors) are ignored everywhere. Pure numbers, no THREE/DOM.
//
// Stage 12 performance: nearColliders is backed by a spatial hash grid
// (cell 20) built lazily per collider array and rebuilt when the array
// length changes (dungeon/palace construction, dispose). Colliders that
// move every frame (dragon body `own:true`, sanctuary displays
// `dynamic:true`) stay in a short always-checked list instead of the
// grid, so their motion never invalidates the index. Queries dedupe via
// a stamp and can write into a caller-owned scratch array
// (nearCollidersInto) so hot paths allocate nothing.

export function closestOnSegment(x, z, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / l2)) : 0;
  return { x: x1 + dx * t, z: z1 + dz * t, t };
}

/** Closest point on a collider's spine/centre to (x,z), plus distance. */
export function colliderClosest(c, x, z) {
  const p = c.seg ? closestOnSegment(x, z, c.x1, c.z1, c.x2, c.z2) : { x: c.x, z: c.z };
  return { x: p.x, z: p.z, d: Math.hypot(x - p.x, z - p.z) };
}

export const colliderDistance = (c, x, z) => colliderClosest(c, x, z).d;

/** True when point (x,z) at height y is inside collider c (plus pad). */
export function colliderBlocksPoint(c, x, z, y, pad = 0) {
  if (c.enabled === false || y >= c.top) return false;
  return colliderDistance(c, x, z) < c.r + pad;
}

// --- spatial hash broadphase -------------------------------------------
const CELL = 20;
const indexes = new WeakMap();
let queryStamp = 0; // global: stamps on colliders survive index rebuilds
const cellKey = (cx, cz) => cx + ',' + cz;

function buildIndex(colliders) {
  const grid = new Map(), dynamic = [];
  for (const c of colliders) {
    if (c.own || c.dynamic) { dynamic.push(c); continue; }
    const x1 = (c.seg ? Math.min(c.x1, c.x2) : c.x) - c.r;
    const x2 = (c.seg ? Math.max(c.x1, c.x2) : c.x) + c.r;
    const z1 = (c.seg ? Math.min(c.z1, c.z2) : c.z) - c.r;
    const z2 = (c.seg ? Math.max(c.z1, c.z2) : c.z) + c.r;
    for (let cx = Math.floor(x1 / CELL); cx <= Math.floor(x2 / CELL); cx++)
      for (let cz = Math.floor(z1 / CELL); cz <= Math.floor(z2 / CELL); cz++) {
        const k = cellKey(cx, cz);
        let bucket = grid.get(k);
        if (!bucket) grid.set(k, bucket = []);
        bucket.push(c);
      }
  }
  return { length: colliders.length, grid, dynamic, stamp: 0, queries: 0, candidates: 0 };
}

function indexFor(colliders) {
  let idx = indexes.get(colliders);
  if (!idx || idx.length !== colliders.length) {
    idx = buildIndex(colliders);
    indexes.set(colliders, idx);
  }
  return idx;
}

/** Drop the cached index for an array (e.g. after moving static colliders). */
export function invalidateColliderIndex(colliders) {
  indexes.delete(colliders);
}

/** Index diagnostics for perf tests/profiling. */
export function colliderIndexStats(colliders) {
  const idx = indexFor(colliders);
  return {
    total: colliders.length,
    cells: idx.grid.size,
    dynamic: idx.dynamic.length,
    queries: idx.queries,
    avgCandidates: idx.queries ? idx.candidates / idx.queries : 0,
  };
}

function reaches(c, x, z, range) {
  if (c.enabled === false) return false;
  const reach = range + c.r;
  if (c.seg) {
    return !(x < Math.min(c.x1, c.x2) - reach || x > Math.max(c.x1, c.x2) + reach ||
             z < Math.min(c.z1, c.z2) - reach || z > Math.max(c.z1, c.z2) + reach);
  }
  return Math.abs(x - c.x) <= reach && Math.abs(z - c.z) <= reach;
}

/**
 * Broadphase: colliders that could possibly touch an actor at (x,z)
 * within `range` (actor radius + frame travel), written into `out`
 * (cleared first) and returned. Same result set as a full scan.
 */
export function nearCollidersInto(colliders, x, z, range, out) {
  out.length = 0;
  const idx = indexFor(colliders);
  idx.queries++;
  const stamp = ++queryStamp;
  for (let cx = Math.floor((x - range) / CELL); cx <= Math.floor((x + range) / CELL); cx++)
    for (let cz = Math.floor((z - range) / CELL); cz <= Math.floor((z + range) / CELL); cz++) {
      const bucket = idx.grid.get(cellKey(cx, cz));
      if (!bucket) continue;
      for (const c of bucket) {
        if (c._q === stamp) continue;
        c._q = stamp;
        idx.candidates++;
        if (reaches(c, x, z, range)) out.push(c);
      }
    }
  for (const c of idx.dynamic) {
    idx.candidates++;
    if (reaches(c, x, z, range)) out.push(c);
  }
  return out;
}

/** Allocating convenience wrapper (cold paths / tests). */
export function nearColliders(colliders, x, z, range) {
  return nearCollidersInto(colliders, x, z, range, []);
}

/**
 * Push actor `pos` ({x,z}, mutated) out of every collider it overlaps,
 * sliding `vel` ({x,z}, optional, mutated) along walls. Returns the
 * highest floor top the actor is standing on (-Infinity if none).
 * opts.skipOwn ignores dragon-body colliders (for the dragon herself).
 */
export function resolveColliders(pos, radius, colliders, y, vel = null, opts = {}) {
  let floor = -Infinity;
  for (const c of colliders) {
    if (c.enabled === false || (opts.skipOwn && c.own)) continue;
    const min = c.r + radius;
    const p = colliderClosest(c, pos.x, pos.z);
    if (p.d >= min) continue;
    if (y >= c.top - 0.35) { floor = Math.max(floor, c.top); continue; }
    let nx, nz;
    if (p.d > 1e-4) { nx = (pos.x - p.x) / p.d; nz = (pos.z - p.z) / p.d; }
    else if (c.seg) { // dead centre on the wall line: push out sideways
      const dx = c.x2 - c.x1, dz = c.z2 - c.z1, l = Math.hypot(dx, dz) || 1;
      nx = -dz / l; nz = dx / l;
    } else { nx = 1; nz = 0; }
    pos.x = p.x + nx * min;
    pos.z = p.z + nz * min;
    if (vel) {
      const into = vel.x * nx + vel.z * nz;
      if (into < 0) { vel.x -= into * nx; vel.z -= into * nz; }
    }
  }
  return floor;
}
