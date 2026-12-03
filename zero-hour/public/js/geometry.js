/**
 * Build static cube batches for the WebGL 1 renderer.
 * Vertex layout: position(3), normal(3), UV(2).
 * Only translation and positive scale are supported; scene props are axis-aligned.
 */
export function batchCubeInstances(unitVertices, instances) {
  if (!Array.isArray(unitVertices) || unitVertices.length === 0 || unitVertices.length % 8 !== 0) {
    throw new TypeError('unitVertices must contain complete 8-float cube vertices');
  }
  if (!Array.isArray(instances)) throw new TypeError('instances must be an array');

  const groups = new Map();
  for (const [index, item] of instances.entries()) {
    if (!item || !Array.isArray(item.p) || item.p.length !== 3 ||
        !Array.isArray(item.s) || item.s.length !== 3 ||
        !Array.isArray(item.c) || item.c.length !== 3) {
      throw new TypeError('instance ' + index + ' requires three-component position, scale and colour');
    }
    if (![...item.p, ...item.s, ...item.c].every(Number.isFinite) ||
        item.s.some(value => value <= 0)) {
      throw new RangeError('instance ' + index + ' contains a non-finite value or non-positive scale');
    }

    const uvScale = item.uv || [1, 1];
    if (!Array.isArray(uvScale) || uvScale.length !== 2 || !uvScale.every(Number.isFinite)) {
      throw new TypeError('instance ' + index + ' requires a two-component UV scale');
    }

    const material = item.m || null;
    const color = item.c.slice();
    const key = JSON.stringify([material, color]);
    let group = groups.get(key);
    if (!group) {
      group = { material, color, vertices: [] };
      groups.set(key, group);
    }

    const [tx, ty, tz] = item.p;
    const [sx, sy, sz] = item.s;
    for (let offset = 0; offset < unitVertices.length; offset += 8) {
      group.vertices.push(
        unitVertices[offset] * sx + tx,
        unitVertices[offset + 1] * sy + ty,
        unitVertices[offset + 2] * sz + tz,
        unitVertices[offset + 3],
        unitVertices[offset + 4],
        unitVertices[offset + 5],
        unitVertices[offset + 6] * uvScale[0],
        unitVertices[offset + 7] * uvScale[1]
      );
    }
  }
  return Array.from(groups.values());
}
