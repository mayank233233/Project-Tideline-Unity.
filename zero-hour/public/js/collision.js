export const INDUSTRIAL_HALL_BOUNDS = Object.freeze({
  minX: -12.35,
  maxX: 12.35,
  minZ: -12.35,
  maxZ: 12.35
});

/** Build an axis-aligned X/Z collision rectangle from transformed mesh bounds. */
export function collectWorldXZBounds(meshes, padding = 0.38) {
  if (!Array.isArray(meshes)) throw new TypeError('Expected an array of meshes.');
  if (!Number.isFinite(padding) || padding < 0 || padding > 2) {
    throw new RangeError('Collision padding must be between 0 and 2 world units.');
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const mesh of meshes) {
    if (!mesh || typeof mesh.getTotalVertices !== 'function' || mesh.getTotalVertices() <= 0) continue;
    if (typeof mesh.computeWorldMatrix === 'function') mesh.computeWorldMatrix(true);

    const bounds = mesh.getBoundingInfo?.()?.boundingBox;
    const minimum = bounds?.minimumWorld;
    const maximum = bounds?.maximumWorld;
    if (!minimum || !maximum) continue;

    const values = [minimum.x, minimum.z, maximum.x, maximum.z];
    if (!values.every(Number.isFinite)) continue;

    minX = Math.min(minX, minimum.x);
    maxX = Math.max(maxX, maximum.x);
    minZ = Math.min(minZ, minimum.z);
    maxZ = Math.max(maxZ, maximum.z);
  }

  if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) return null;
  if (maxX - minX < 0.08 || maxZ - minZ < 0.08) return null;

  return {
    minX: minX - padding,
    maxX: maxX + padding,
    minZ: minZ - padding,
    maxZ: maxZ + padding
  };
}

/** Test one horizontal move; use separate X and Z checks to keep wall sliding. */
export function canOccupyXZ(x, z, obstacles = [], arena = INDUSTRIAL_HALL_BOUNDS) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Array.isArray(obstacles)) return false;
  if (x <= arena.minX || x >= arena.maxX || z <= arena.minZ || z >= arena.maxZ) return false;

  return !obstacles.some(bounds =>
    bounds &&
    x > bounds.minX && x < bounds.maxX &&
    z > bounds.minZ && z < bounds.maxZ
  );
}
