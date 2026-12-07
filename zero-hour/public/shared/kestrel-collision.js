/**
 * Kestrel Lock walkable-surface query.
 *
 * This deliberately does not claim wall/obstacle collision. It samples only
 * explicitly authored Blender top-surface triangles from the map collision
 * export. Server and client can share this deterministic geometry contract.
 */
export function validateKestrelCollisionData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      data.schemaVersion !== 1 || data.mapId !== 'kestrel-lock' ||
      data.coordinateSystem !== 'Y-up; metres; x east, z south' ||
      !Array.isArray(data.triangles) || data.triangles.length === 0 ||
      data.triangleCount !== data.triangles.length) {
    throw new TypeError('invalid Kestrel Lock collision data header');
  }
  for (const triangle of data.triangles) {
    if (!Array.isArray(triangle) || triangle.length !== 3 ||
        triangle.some(point => !Array.isArray(point) || point.length !== 3 ||
          point.some(value => typeof value !== 'number' || !Number.isFinite(value)))) {
      throw new TypeError('collision triangles must contain three finite Y-up points');
    }
  }
  return data;
}

function cellKey(x, z) {
  return x + ',' + z;
}

export function buildKestrelSurfaceIndex(data, cellSize = 4) {
  validateKestrelCollisionData(data);
  if (typeof cellSize !== 'number' || !Number.isFinite(cellSize) || cellSize <= 0) {
    throw new RangeError('cellSize must be positive and finite');
  }
  const cells = new Map();
  const triangles = data.triangles.map((points, index) => {
    const [a, b, c] = points;
    const minX = Math.min(a[0], b[0], c[0]);
    const maxX = Math.max(a[0], b[0], c[0]);
    const minZ = Math.min(a[2], b[2], c[2]);
    const maxZ = Math.max(a[2], b[2], c[2]);
    const area = (b[0] - a[0]) * (c[2] - a[2]) -
      (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(area) < 1e-8) throw new TypeError('degenerate walkable triangle at index ' + index);
    const triangle = { points, minX, maxX, minZ, maxZ, area };
    const x0 = Math.floor(minX / cellSize), x1 = Math.floor(maxX / cellSize);
    const z0 = Math.floor(minZ / cellSize), z1 = Math.floor(maxZ / cellSize);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const key = cellKey(x, z);
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, bucket = []);
        bucket.push(triangle);
      }
    }
    return triangle;
  });
  return Object.freeze({ cellSize, cells, triangleCount: triangles.length });
}

/**
 * Return the authored floor height at X/Z, or null outside all walkable tops.
 * When floors overlap vertically, referenceY chooses the nearest deck.
 */
export function sampleKestrelWalkableHeight(index, x, z, referenceY = 0, maxVerticalDelta = Infinity) {
  if (!index || !(index.cells instanceof Map) ||
      !Number.isFinite(x) || !Number.isFinite(z) ||
      !Number.isFinite(referenceY) ||
      !(maxVerticalDelta === Infinity || (Number.isFinite(maxVerticalDelta) && maxVerticalDelta >= 0))) {
    throw new TypeError('invalid Kestrel surface query');
  }
  const bucket = index.cells.get(cellKey(
    Math.floor(x / index.cellSize),
    Math.floor(z / index.cellSize)
  ));
  if (!bucket) return null;
  let bestY = null;
  let bestDelta = Infinity;
  for (const triangle of bucket) {
    if (x < triangle.minX - 1e-7 || x > triangle.maxX + 1e-7 ||
        z < triangle.minZ - 1e-7 || z > triangle.maxZ + 1e-7) continue;
    const [a, b, c] = triangle.points;
    const denominator = triangle.area;
    const u = ((b[0] - x) * (c[2] - z) - (c[0] - x) * (b[2] - z)) / denominator;
    const v = ((c[0] - x) * (a[2] - z) - (a[0] - x) * (c[2] - z)) / denominator;
    const w = 1 - u - v;
    if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue;
    const y = u * a[1] + v * b[1] + w * c[1];
    const delta = Math.abs(y - referenceY);
    if (delta <= maxVerticalDelta && delta < bestDelta) {
      bestY = y;
      bestDelta = delta;
    }
  }
  return bestY;
}

/**
 * Validate explicitly authored oriented-box blockers. These are structural
 * and cover volumes, not a substitute for walkable surfaces or a full physics
 * engine.
 */
export function validateKestrelBlockerData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      data.schemaVersion !== 1 || data.mapId !== 'kestrel-lock' ||
      data.coordinateSystem !== 'Y-up; metres; x east, z south' ||
      !Array.isArray(data.boxes) ||
      data.boxCount !== data.boxes.length) {
    throw new TypeError('invalid Kestrel blocker data header');
  }
  for (const box of data.boxes) {
    if (!box || typeof box !== 'object' ||
        !Array.isArray(box.center) || box.center.length !== 3 ||
        !Array.isArray(box.halfExtents) || box.halfExtents.length !== 3 ||
        [...box.center, ...box.halfExtents, box.yaw].some(value =>
          typeof value !== 'number' || !Number.isFinite(value)) ||
        box.halfExtents.some(value => value <= 0)) {
      throw new TypeError('blocker boxes require finite centers, positive half-extents and yaw');
    }
  }
  return data;
}

export function buildKestrelBlockerIndex(data, cellSize = 4) {
  validateKestrelBlockerData(data);
  if (typeof cellSize !== 'number' || !Number.isFinite(cellSize) || cellSize <= 0) {
    throw new RangeError('cellSize must be positive and finite');
  }
  const cells = new Map();
  for (const box of data.boxes) {
    const [cx, , cz] = box.center;
    const [hx, , hz] = box.halfExtents;
    const cosine = Math.cos(box.yaw);
    const sine = Math.sin(box.yaw);
    const extentX = Math.abs(cosine) * hx + Math.abs(sine) * hz;
    const extentZ = Math.abs(sine) * hx + Math.abs(cosine) * hz;
    const x0 = Math.floor((cx - extentX) / cellSize);
    const x1 = Math.floor((cx + extentX) / cellSize);
    const z0 = Math.floor((cz - extentZ) / cellSize);
    const z1 = Math.floor((cz + extentZ) / cellSize);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const key = cellKey(x, z);
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, bucket = []);
        bucket.push(box);
      }
    }
  }
  return Object.freeze({ cellSize, cells, boxCount: data.boxCount });
}


function squaredDistanceToRectangle(x, z, halfX, halfZ) {
  const nearestX = Math.max(-halfX, Math.min(x, halfX));
  const nearestZ = Math.max(-halfZ, Math.min(z, halfZ));
  const dx = x - nearestX;
  const dz = z - nearestZ;
  return { distanceSquared: dx * dx + dz * dz, dx, dz };
}

/**
 * First time a moving circle touches an axis-aligned rectangle.
 * The rectangle is expanded by the circle radius with exact rounded corners,
 * rather than the more conservative square-expanded-AABB approximation.
 */
function sweepCircleAgainstRectangle(x0, z0, x1, z1, halfX, halfZ, radius) {
  const moveX = x1 - x0;
  const moveZ = z1 - z0;
  const moveLengthSquared = moveX * moveX + moveZ * moveZ;
  const radiusSquared = radius * radius;
  const epsilon = 1e-9;
  const start = squaredDistanceToRectangle(x0, z0, halfX, halfZ);

  if (radius === 0 && start.distanceSquared <= epsilon) return 0;
  if (start.distanceSquared < radiusSquared - epsilon) return 0;
  if (Math.abs(start.distanceSquared - radiusSquared) <= epsilon) {
    // A tangent start is only a hit when the requested movement goes inward.
    if (start.dx * moveX + start.dz * moveZ < -epsilon) return 0;
  }
  if (moveLengthSquared <= epsilon) return null;

  let earliest = Infinity;
  const accept = (time, normalX, normalZ) => {
    if (!Number.isFinite(time) || time < -epsilon || time > 1 + epsilon) return;
    if (normalX * moveX + normalZ * moveZ >= -epsilon) return;
    earliest = Math.min(earliest, Math.max(0, Math.min(1, time)));
  };

  // Straight portions of the rounded rectangle boundary.
  for (const side of [-1, 1]) {
    if (side * moveX < -epsilon) {
      const time = (side * (halfX + radius) - x0) / moveX;
      const z = z0 + moveZ * time;
      if (Math.abs(z) <= halfZ + epsilon) accept(time, side, 0);
    }
    if (side * moveZ < -epsilon) {
      const time = (side * (halfZ + radius) - z0) / moveZ;
      const x = x0 + moveX * time;
      if (Math.abs(x) <= halfX + epsilon) accept(time, 0, side);
    }
  }

  // Rounded corner arcs. Only the quadrant outside both rectangle faces
  // belongs to the corner arc; roots on the inward half are discarded.
  if (radius > 0) {
    for (const sideX of [-1, 1]) {
      for (const sideZ of [-1, 1]) {
        const offsetX = x0 - sideX * halfX;
        const offsetZ = z0 - sideZ * halfZ;
        const b = 2 * (offsetX * moveX + offsetZ * moveZ);
        const c = offsetX * offsetX + offsetZ * offsetZ - radiusSquared;
        const discriminant = b * b - 4 * moveLengthSquared * c;
        if (discriminant < -epsilon) continue;
        const root = Math.sqrt(Math.max(0, discriminant));
        const roots = [
          (-b - root) / (2 * moveLengthSquared),
          (-b + root) / (2 * moveLengthSquared)
        ];
        for (const time of roots) {
          if (time < -epsilon || time > 1 + epsilon) continue;
          const x = x0 + moveX * time;
          const z = z0 + moveZ * time;
          if (sideX * x < halfX - epsilon || sideZ * z < halfZ - epsilon) continue;
          const normalX = x - sideX * halfX;
          const normalZ = z - sideZ * halfZ;
          const normalLength = Math.hypot(normalX, normalZ);
          if (normalLength <= epsilon) continue;
          accept(time, normalX / normalLength, normalZ / normalLength);
        }
      }
    }
  }

  return Number.isFinite(earliest) ? earliest : null;
}

function collectBlockerCandidates(index, minX, maxX, minZ, maxZ) {
  const candidates = new Set();
  const minCellX = Math.floor(minX / index.cellSize);
  const maxCellX = Math.floor(maxX / index.cellSize);
  const minCellZ = Math.floor(minZ / index.cellSize);
  const maxCellZ = Math.floor(maxZ / index.cellSize);
  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const bucket = index.cells.get(cellKey(cellX, cellZ));
      if (bucket) for (const box of bucket) candidates.add(box);
    }
  }
  return candidates;
}

/**
 * Sweep a circular horizontal player footprint from start to end against the
 * map's oriented blocker boxes. Feet may rise/fall linearly over the segment;
 * vertical overlap is conservatively tested across the complete body interval.
 *
 * Returns the earliest hit fraction in [0,1], or null when the segment is clear.
 */
export function sweepKestrelPlayerCircleAgainstBlockers(index,
  startX, startFeetY, startZ, endX, endFeetY, endZ,
  radius = 0.3, height = 1.8) {
  if (!index || !(index.cells instanceof Map) ||
      [startX, startFeetY, startZ, endX, endFeetY, endZ,
        radius, height, index.cellSize].some(value =>
        typeof value !== 'number' || !Number.isFinite(value)) ||
      radius < 0 || height <= 0 || index.cellSize <= 0) {
    throw new RangeError('invalid swept blocker query');
  }

  const minX = Math.min(startX, endX) - radius;
  const maxX = Math.max(startX, endX) + radius;
  const minZ = Math.min(startZ, endZ) - radius;
  const maxZ = Math.max(startZ, endZ) + radius;
  const minFeetY = Math.min(startFeetY, endFeetY);
  const maxHeadY = Math.max(startFeetY, endFeetY) + height;
  let earliestHit = null;

  for (const box of collectBlockerCandidates(index, minX, maxX, minZ, maxZ)) {
    const [centerX, centerY, centerZ] = box.center;
    const [halfX, halfY, halfZ] = box.halfExtents;
    if (maxHeadY <= centerY - halfY || minFeetY >= centerY + halfY) continue;

    // Transform the complete world-space segment into this OBB's local X/Z
    // frame, matching the inverse rotation used by point-overlap queries.
    const cosine = Math.cos(box.yaw);
    const sine = Math.sin(box.yaw);
    const startDX = startX - centerX;
    const startDZ = startZ - centerZ;
    const endDX = endX - centerX;
    const endDZ = endZ - centerZ;
    const localStartX = startDX * cosine - startDZ * sine;
    const localStartZ = startDX * sine + startDZ * cosine;
    const localEndX = endDX * cosine - endDZ * sine;
    const localEndZ = endDX * sine + endDZ * cosine;
    const hit = sweepCircleAgainstRectangle(
      localStartX, localStartZ, localEndX, localEndZ,
      halfX, halfZ, radius
    );
    if (hit !== null && (earliestHit === null || hit < earliestHit)) {
      earliestHit = hit;
      if (earliestHit === 0) break;
    }
  }
  return earliestHit;
}

export function isKestrelPlayerOverlappingBlocker(index, x, feetY, z, radius = 0.3, height = 1.8) {
  if (!index || !(index.cells instanceof Map) ||
      [x, feetY, z, radius, height, index.cellSize].some(value =>
        typeof value !== 'number' || !Number.isFinite(value)) ||
      radius < 0 || height <= 0 || index.cellSize <= 0) {
    throw new RangeError('invalid blocker index or player capsule dimensions/position');
  }
  const candidates = new Set();
  const minCellX = Math.floor((x - radius) / index.cellSize);
  const maxCellX = Math.floor((x + radius) / index.cellSize);
  const minCellZ = Math.floor((z - radius) / index.cellSize);
  const maxCellZ = Math.floor((z + radius) / index.cellSize);
  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const bucket = index.cells.get(cellKey(cellX, cellZ));
      if (bucket) for (const box of bucket) candidates.add(box);
    }
  }
  for (const box of candidates) {
    const [cx, cy, cz] = box.center;
    const [hx, hy, hz] = box.halfExtents;
    if (feetY + height <= cy - hy || feetY >= cy + hy) continue;
    const dx = x - cx;
    const dz = z - cz;
    const cosine = Math.cos(box.yaw);
    const sine = Math.sin(box.yaw);
    // Inverse of add_box's local-to-world X/Z rotation.
    const localX = dx * cosine - dz * sine;
    const localZ = dx * sine + dz * cosine;
    const nearestX = Math.max(-hx, Math.min(localX, hx));
    const nearestZ = Math.max(-hz, Math.min(localZ, hz));
    const offsetX = localX - nearestX;
    const offsetZ = localZ - nearestZ;
    if (offsetX * offsetX + offsetZ * offsetZ < radius * radius) return true;
  }
  return false;
}
