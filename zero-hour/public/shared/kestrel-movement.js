/**
 * Kestrel-only deterministic movement profile.
 *
 * Uses the same authored surface and blocker indexes on server and client.
 * The legacy 2D training-range movement module is intentionally untouched.
 *
 * Blocker collision uses a continuous horizontal circle-vs-oriented-box sweep
 * for each axis-separated substep. X-then-Z resolution preserves wall sliding;
 * authored floor-height transitions remain sampled at bounded substeps.
 */
import {
  buildKestrelSurfaceIndex,
  buildKestrelBlockerIndex,
  sampleKestrelWalkableHeight,
  isKestrelPlayerOverlappingBlocker,
  sweepKestrelPlayerBlockers
} from './kestrel-collision.js';

export const KESTREL_MOVE_SPEED = 4;
export const KESTREL_PLAYER_RADIUS = 0.3;
export const KESTREL_PLAYER_HEIGHT = 1.8;
export const KESTREL_MAX_STEP_SECONDS = 0.05;
export const KESTREL_MAX_FLOOR_DELTA = 0.65;
const MAX_SUBSTEP_DISTANCE = 0.1;

function validPosition(position) {
  return position && typeof position === 'object' &&
    [position.x, position.y, position.z].every(Number.isFinite);
}

function canOccupy(surfaceIndex, blockerIndex, x, referenceY, z, options) {
  const floorY = sampleKestrelWalkableHeight(
    surfaceIndex, x, z, referenceY, options.maxFloorDelta
  );
  if (floorY === null) return null;
  if (isKestrelPlayerOverlappingBlocker(
    blockerIndex, x, floorY, z, options.radius, options.height
  )) return null;
  return floorY;
}

/**
 * Advance one fixed simulation tick. Returns null if the supplied start state
 * is not grounded/free or if the requested step violates the fixed-step bound.
 */
export function stepKestrelMovement(position, movement, yaw, deltaSeconds,
  surfaceIndex, blockerIndex, config = {}) {
  if (!validPosition(position)) throw new TypeError('position must contain finite x, y and z');
  if (!movement || typeof movement !== 'object' ||
      !Number.isFinite(movement.forward) || Math.abs(movement.forward) > 1 ||
      !Number.isFinite(movement.strafe) || Math.abs(movement.strafe) > 1) {
    throw new RangeError('movement axes must be finite values in [-1, 1]');
  }
  if (!Number.isFinite(yaw)) throw new RangeError('yaw must be finite');
  if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0 ||
      deltaSeconds > KESTREL_MAX_STEP_SECONDS + 1e-9) {
    throw new RangeError('Kestrel movement requires a fixed step from 0 to 0.05 seconds');
  }
  const options = {
    radius: config.radius ?? KESTREL_PLAYER_RADIUS,
    height: config.height ?? KESTREL_PLAYER_HEIGHT,
    maxFloorDelta: config.maxFloorDelta ?? KESTREL_MAX_FLOOR_DELTA,
    speed: config.speed ?? KESTREL_MOVE_SPEED
  };
  if (![options.radius, options.height, options.maxFloorDelta, options.speed]
    .every(Number.isFinite) || options.radius < 0 || options.height <= 0 ||
      options.maxFloorDelta < 0 || options.speed < 0) {
    throw new RangeError('invalid Kestrel movement configuration');
  }

  const startY = sampleKestrelWalkableHeight(
    surfaceIndex, position.x, position.z, position.y, options.maxFloorDelta
  );
  if (startY === null || isKestrelPlayerOverlappingBlocker(
    blockerIndex, position.x, startY, position.z, options.radius, options.height
  )) return null;

  let forward = movement.forward;
  let strafe = movement.strafe;
  const magnitude = Math.hypot(forward, strafe);
  if (magnitude > 1) {
    forward /= magnitude;
    strafe /= magnitude;
  }
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const dx = (forward * sin + strafe * cos) * options.speed * deltaSeconds;
  const dz = (-forward * cos + strafe * sin) * options.speed * deltaSeconds;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / MAX_SUBSTEP_DISTANCE));
  const stepX = dx / steps;
  const stepZ = dz / steps;
  let x = position.x;
  let z = position.z;
  let y = startY;

  const moveAxis = (deltaX, deltaZ) => {
    if (Math.abs(deltaX) + Math.abs(deltaZ) <= 1e-12) return;
    const hitTime = sweepKestrelPlayerBlockers(
      blockerIndex, x, y, z, deltaX, deltaZ, options.radius, options.height
    );
    const distance = Math.hypot(deltaX, deltaZ);
    const safeFraction = hitTime === null
      ? 1
      : Math.max(0, hitTime - Math.min(1e-4, distance * 0.25) / distance);
    const nextX = x + deltaX * safeFraction;
    const nextZ = z + deltaZ * safeFraction;
    const nextY = canOccupy(surfaceIndex, blockerIndex, nextX, y, nextZ, options);
    if (nextY !== null) {
      x = nextX;
      y = nextY;
      z = nextZ;
    }
  };

  for (let i = 0; i < steps; i++) {
    moveAxis(stepX, 0);
    moveAxis(0, stepZ);
  }
  return { x, y, z };
}


/**
 * Return deterministic pairs of Kestrel players whose standing capsules
 * overlap. Horizontal footprints are circular; vertical extents are checked
 * independently. The server uses this after each fixed tick and rolls back
 * only players whose movement caused a new overlap.
 */
export function findKestrelPlayerOverlaps(players, radius = KESTREL_PLAYER_RADIUS,
  height = KESTREL_PLAYER_HEIGHT) {
  if (!Array.isArray(players)) throw new TypeError('players must be an array');
  if (!Number.isFinite(radius) || radius < 0 ||
      !Number.isFinite(height) || height <= 0) {
    throw new RangeError('invalid Kestrel player collision dimensions');
  }
  const seen = new Set();
  for (const player of players) {
    if (!player || typeof player.id !== 'string' || !player.id ||
        !validPosition(player)) {
      throw new TypeError('each Kestrel player must have an id and finite XYZ position');
    }
    if (seen.has(player.id)) throw new TypeError('Kestrel player ids must be unique');
    seen.add(player.id);
  }
  const pairs = [];
  const minimumDistanceSquared = (radius * 2) ** 2;
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const verticalOverlap = a.y < b.y + height && b.y < a.y + height;
      if (!verticalOverlap) continue;
      const dx = a.x - b.x, dz = a.z - b.z;
      if (dx * dx + dz * dz < minimumDistanceSquared - 1e-10) {
        pairs.push([a.id, b.id]);
      }
    }
  }
  return pairs;
}

/**
 * Build one immutable map-profile interface from the generated collision
 * payloads. Server authority and browser prediction must construct this from
 * the same versioned data, then call the same step function.
 */
export function createKestrelMovementProfile(surfaceData, blockerData, config = {}) {
  if (!surfaceData || !blockerData || surfaceData.mapId !== blockerData.mapId ||
      !['kestrel-lock', 'duel-yard'].includes(surfaceData.mapId)) {
    throw new TypeError('movement profile requires matching supported map collision payloads');
  }
  const surfaceIndex = buildKestrelSurfaceIndex(surfaceData);
  const blockerIndex = buildKestrelBlockerIndex(blockerData);
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('Kestrel movement profile config must be an object');
  }
  const fixedConfig = Object.freeze({ ...config });
  const step = (position, command, deltaSeconds) => {
    if (!command || typeof command !== 'object') {
      throw new TypeError('Kestrel movement command must be an object');
    }
    return stepKestrelMovement(
      position, command, command.yaw, deltaSeconds,
      surfaceIndex, blockerIndex, fixedConfig
    );
  };
  return Object.freeze({ mapId: surfaceData.mapId, step });
}
