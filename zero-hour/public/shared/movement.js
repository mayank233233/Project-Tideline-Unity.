/**
 * Deterministic movement and collision rules shared by the browser and server.
 * Coordinate convention: yaw 0 faces -Z; positive strafe moves toward +X.
 */
export const MOVE_SPEED = 4;
export const WORLD_LIMIT = 12.9;
export const PLAYER_RADIUS = 0.3;

const obstacleData = [
  [-4.2, -3.1, 3.4, 1.6],
  [3.9, -4.7, 3.2, 1.6],
  [-7.4, 3.0, 1.7, 3.4],
  [7.4, 2.0, 1.7, 3.6],
  [0, -1, 2.2, 1.25],
  [-9.8, -6, 2.4, 2.4],
  [9.8, -6, 2.4, 2.4],
  [-7.9, -1.7, 2.6, 1.95],
  [7.9, -1.7, 2.6, 1.95],
  [-3.5, 0, 1.95, 1.55],
  [3.5, 0, 1.4, 1.35]
];

export const OBSTACLES = Object.freeze(
  obstacleData.map(obstacle => Object.freeze(obstacle))
);

export function normalizeMovementInput(movement) {
  if (!movement || typeof movement !== 'object') {
    throw new TypeError('movement must be an object');
  }
  const forward = movement.forward;
  const strafe = movement.strafe;
  if (
    typeof forward !== 'number' || !Number.isFinite(forward) || Math.abs(forward) > 1 ||
    typeof strafe !== 'number' || !Number.isFinite(strafe) || Math.abs(strafe) > 1
  ) {
    throw new RangeError('forward and strafe must be finite values in [-1, 1]');
  }
  const magnitude = Math.hypot(forward, strafe);
  if (magnitude <= 1) return { forward, strafe };
  return { forward: forward / magnitude, strafe: strafe / magnitude };
}

export function isPositionFree(x, z) {
  if (
    typeof x !== 'number' || !Number.isFinite(x) ||
    typeof z !== 'number' || !Number.isFinite(z) ||
    x < -WORLD_LIMIT || x > WORLD_LIMIT ||
    z < -WORLD_LIMIT || z > WORLD_LIMIT
  ) {
    return false;
  }

  for (const [centerX, centerZ, width, depth] of OBSTACLES) {
    const nearestX = Math.max(centerX - width / 2, Math.min(x, centerX + width / 2));
    const nearestZ = Math.max(centerZ - depth / 2, Math.min(z, centerZ + depth / 2));
    const dx = x - nearestX;
    const dz = z - nearestZ;
    if (dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS) return false;
  }
  return true;
}

/**
 * Apply one movement step using axis-separated collision resolution.
 * The same pure function is called by both the 20 Hz server tick and the client.
 */
export function stepMovement(position, movement, yaw, deltaSeconds) {
  if (
    !position || typeof position !== 'object' ||
    typeof position.x !== 'number' || !Number.isFinite(position.x) ||
    typeof position.z !== 'number' || !Number.isFinite(position.z)
  ) {
    throw new TypeError('position must contain finite x and z values');
  }
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) {
    throw new RangeError('yaw must be finite');
  }
  if (
    typeof deltaSeconds !== 'number' || !Number.isFinite(deltaSeconds) ||
    deltaSeconds < 0
  ) {
    throw new RangeError('deltaSeconds must be a finite non-negative number');
  }

  const input = normalizeMovementInput(movement);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const deltaX = (input.forward * sin + input.strafe * cos) * MOVE_SPEED * deltaSeconds;
  const deltaZ = (-input.forward * cos + input.strafe * sin) * MOVE_SPEED * deltaSeconds;

  let x = position.x;
  let z = position.z;
  const candidateX = x + deltaX;
  if (isPositionFree(candidateX, z)) x = candidateX;
  const candidateZ = z + deltaZ;
  if (isPositionFree(x, candidateZ)) z = candidateZ;
  return { x, z };
}
