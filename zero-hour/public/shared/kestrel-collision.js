/**
 * Kestrel Lock walkable-surface query.
 *
 * This deliberately does not claim wall/obstacle collision. It samples only
 * explicitly authored Blender top-surface triangles from the map collision
 * export. Server and client can share this deterministic geometry contract.
 */
export function validateKestrelCollisionData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      data.schemaVersion !== 1 || !['kestrel-lock', 'duel-yard'].includes(data.mapId) ||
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
      data.schemaVersion !== 1 || !['kestrel-lock', 'duel-yard'].includes(data.mapId) ||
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

/**
 * Return the first normalized hit time for a moving circular player footprint
 * against an axis-aligned rectangle expanded by a circle (rounded rectangle).
 * Side strips are tested as planes; corner arcs are tested as circles.
 */
function sweepRoundedRectangle(x, z, dx, dz, halfX, halfZ, radius) {
  const nearestX = Math.max(-halfX, Math.min(x, halfX));
  const nearestZ = Math.max(-halfZ, Math.min(z, halfZ));
  const offsetX = x - nearestX;
  const offsetZ = z - nearestZ;
  if (offsetX * offsetX + offsetZ * offsetZ < radius * radius - 1e-12) return 0;

  const motionSquared = dx * dx + dz * dz;
  if (motionSquared <= 1e-18) return null;
  let earliest = Infinity;
  const accept = time => {
    if (time >= -1e-10 && time <= 1 + 1e-10) {
      earliest = Math.min(earliest, Math.max(0, Math.min(1, time)));
    }
  };

  // The four straight sections of the rounded rectangle.
  for (const sign of [-1, 1]) {
    if (sign * dx < -1e-12) {
      const time = (sign * (halfX + radius) - x) / dx;
      const atZ = z + dz * time;
      if (atZ >= -halfZ - 1e-9 && atZ <= halfZ + 1e-9) accept(time);
    }
    if (sign * dz < -1e-12) {
      const time = (sign * (halfZ + radius) - z) / dz;
      const atX = x + dx * time;
      if (atX >= -halfX - 1e-9 && atX <= halfX + 1e-9) accept(time);
    }
  }

  // Four quarter-circle corners complete the exact circle-vs-OBB sweep.
  for (const signX of [-1, 1]) {
    for (const signZ of [-1, 1]) {
      const cornerX = signX * halfX;
      const cornerZ = signZ * halfZ;
      const relativeX = x - cornerX;
      const relativeZ = z - cornerZ;
      const b = 2 * (relativeX * dx + relativeZ * dz);
      const c = relativeX * relativeX + relativeZ * relativeZ - radius * radius;
      let discriminant = b * b - 4 * motionSquared * c;
      if (discriminant < -1e-10) continue;
      discriminant = Math.max(0, discriminant);
      const time = (-b - Math.sqrt(discriminant)) / (2 * motionSquared);
      if (time < -1e-10 || time > 1 + 1e-10) continue;
      const atX = x + dx * time;
      const atZ = z + dz * time;
      const cornerOffsetX = atX - cornerX;
      const cornerOffsetZ = atZ - cornerZ;
      const entersCorner = signX * cornerOffsetX >= -1e-9 &&
        signZ * cornerOffsetZ >= -1e-9;
      const movingInward = cornerOffsetX * dx + cornerOffsetZ * dz < -1e-10;
      if (entersCorner && movingInward) accept(time);
    }
  }

  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * Sweep a horizontal circular player footprint through the blocker index.
 * Returns the earliest normalized segment time in [0, 1], or null when clear.
 * Vertical overlap is checked against each box before its X/Z sweep.
 */
export function sweepKestrelPlayerBlockers(index, x, feetY, z, deltaX, deltaZ,
  radius = 0.3, height = 1.8) {
  if (!index || !(index.cells instanceof Map) ||
      [x, feetY, z, deltaX, deltaZ, radius, height, index.cellSize].some(value =>
        typeof value !== 'number' || !Number.isFinite(value)) ||
      radius < 0 || height <= 0 || index.cellSize <= 0) {
    throw new RangeError('invalid blocker sweep index, motion or player dimensions');
  }
  if (isKestrelPlayerOverlappingBlocker(index, x, feetY, z, radius, height)) return 0;
  if (deltaX * deltaX + deltaZ * deltaZ <= 1e-18) return null;

  const endX = x + deltaX;
  const endZ = z + deltaZ;
  const minCellX = Math.floor((Math.min(x, endX) - radius) / index.cellSize);
  const maxCellX = Math.floor((Math.max(x, endX) + radius) / index.cellSize);
  const minCellZ = Math.floor((Math.min(z, endZ) - radius) / index.cellSize);
  const maxCellZ = Math.floor((Math.max(z, endZ) + radius) / index.cellSize);
  const candidates = new Set();
  for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
      const bucket = index.cells.get(cellKey(cellX, cellZ));
      if (bucket) for (const box of bucket) candidates.add(box);
    }
  }

  let earliest = Infinity;
  for (const box of candidates) {
    const [cx, cy, cz] = box.center;
    const [hx, hy, hz] = box.halfExtents;
    if (feetY + height <= cy - hy || feetY >= cy + hy) continue;
    const cosine = Math.cos(box.yaw);
    const sine = Math.sin(box.yaw);
    const localX = (x - cx) * cosine - (z - cz) * sine;
    const localZ = (x - cx) * sine + (z - cz) * cosine;
    const localDeltaX = deltaX * cosine - deltaZ * sine;
    const localDeltaZ = deltaX * sine + deltaZ * cosine;
    const hitTime = sweepRoundedRectangle(
      localX, localZ, localDeltaX, localDeltaZ, hx, hz, radius
    );
    if (hitTime !== null && hitTime < earliest) earliest = hitTime;
  }
  return Number.isFinite(earliest) ? earliest : null;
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
