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


/**
 * Create a low-poly cylinder aligned to the requested world axis.
 * The radius is 0.5 and the total length is 1 before instance scaling.
 */
export function createCylinderVertices(segments = 8, axis = 'y') {
  if (!Number.isInteger(segments) || segments < 3 || segments > 32) {
    throw new RangeError('segments must be an integer between 3 and 32');
  }
  if (!['x', 'y', 'z'].includes(axis)) {
    throw new TypeError('axis must be x, y or z');
  }

  const output = [];
  const rotate = v => {
    if (axis === 'x') return [-v[1], v[0], v[2]];
    if (axis === 'z') return [v[0], -v[2], v[1]];
    return v;
  };
  const vertex = (position, normal, uv) => {
    const p = rotate(position);
    const n = rotate(normal);
    output.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1]);
  };

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const p0 = [Math.cos(a0) * 0.5, -0.5, Math.sin(a0) * 0.5];
    const p1 = [Math.cos(a1) * 0.5, -0.5, Math.sin(a1) * 0.5];
    const p2 = [Math.cos(a1) * 0.5, 0.5, Math.sin(a1) * 0.5];
    const p3 = [Math.cos(a0) * 0.5, 0.5, Math.sin(a0) * 0.5];
    const normal = [Math.cos(am), 0, Math.sin(am)];
    const u0 = i / segments;
    const u1 = (i + 1) / segments;
    vertex(p0, normal, [u0, 0]);
    vertex(p1, normal, [u1, 0]);
    vertex(p2, normal, [u1, 1]);
    vertex(p0, normal, [u0, 0]);
    vertex(p2, normal, [u1, 1]);
    vertex(p3, normal, [u0, 1]);
  }

  for (const top of [false, true]) {
    const y = top ? 0.5 : -0.5;
    const normal = [0, top ? 1 : -1, 0];
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const p0 = [0, y, 0];
      const p1 = [Math.cos(a0) * 0.5, y, Math.sin(a0) * 0.5];
      const p2 = [Math.cos(a1) * 0.5, y, Math.sin(a1) * 0.5];
      const uv0 = [0.5, 0.5];
      const uv1 = [0.5 + Math.cos(a0) * 0.5, 0.5 + Math.sin(a0) * 0.5];
      const uv2 = [0.5 + Math.cos(a1) * 0.5, 0.5 + Math.sin(a1) * 0.5];
      vertex(p0, normal, uv0);
      vertex(p1, normal, uv1);
      vertex(p2, normal, uv2);
    }
  }
  return output;
}
