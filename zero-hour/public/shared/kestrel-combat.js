export const KESTREL_WEAPON = Object.freeze({
  damage: 34,
  cooldownMs: 260,
  rangeM: 60,
  eyeHeightM: 1.55,
  targetCenterHeightM: 1.05,
  targetRadiusM: 0.62
});

function finiteVector3(value) {
  return value && Number.isFinite(value.x) &&
    Number.isFinite(value.y) && Number.isFinite(value.z);
}

function raySphereDistance(origin, direction, center, radius, maxDistance) {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const oz = origin.z - center.z;
  const projection = ox * direction.x + oy * direction.y + oz * direction.z;
  const constant = ox * ox + oy * oy + oz * oz - radius * radius;
  const discriminant = projection * projection - constant;
  if (discriminant < 0) return null;
  const root = Math.sqrt(discriminant);
  let distance = -projection - root;
  if (distance < 0) distance = -projection + root;
  return distance >= 0 && distance <= maxDistance ? distance : null;
}

function rayBoxDistance(origin, direction, box, maxDistance) {
  if (!box || !Array.isArray(box.center) || box.center.length !== 3 ||
      !Array.isArray(box.halfExtents) || box.halfExtents.length !== 3 ||
      [...box.center, ...box.halfExtents, box.yaw].some(value => !Number.isFinite(value)) ||
      box.halfExtents.some(value => value <= 0)) {
    // Invalid collision data must fail closed instead of allowing a shot through it.
    return 0;
  }

  const [cx, cy, cz] = box.center;
  const [hx, hy, hz] = box.halfExtents;
  const cosine = Math.cos(box.yaw);
  const sine = Math.sin(box.yaw);
  const dx = origin.x - cx;
  const dz = origin.z - cz;
  const localOrigin = [
    dx * cosine - dz * sine,
    origin.y - cy,
    dx * sine + dz * cosine
  ];
  const localDirection = [
    direction.x * cosine - direction.z * sine,
    direction.y,
    direction.x * sine + direction.z * cosine
  ];
  const minimum = [-hx, -hy, -hz];
  const maximum = [hx, hy, hz];
  let near = 0;
  let far = maxDistance;

  for (let axis = 0; axis < 3; axis++) {
    const component = localDirection[axis];
    const point = localOrigin[axis];
    if (Math.abs(component) < 1e-9) {
      if (point < minimum[axis] || point > maximum[axis]) return null;
      continue;
    }
    let first = (minimum[axis] - point) / component;
    let second = (maximum[axis] - point) / component;
    if (first > second) [first, second] = [second, first];
    near = Math.max(near, first);
    far = Math.min(far, second);
    if (near > far) return null;
  }
  return near <= maxDistance && far >= 0 ? near : null;
}

/**
 * Resolve one fictional Kestrel pulse along the shooter's last accepted
 * server-side yaw/pitch. Teammates block the ray but never take damage.
 */
export function resolveKestrelShot(shooter, players, blockerData, options = {}) {
  const maxDistance = options.maxDistance ?? KESTREL_WEAPON.rangeM;
  const hitRadius = options.hitRadius ?? KESTREL_WEAPON.targetRadiusM;
  if (
    !shooter || typeof shooter.id !== 'string' ||
    !['attackers', 'defenders'].includes(shooter.team) ||
    !finiteVector3(shooter) ||
    !Number.isFinite(shooter.yaw) || shooter.yaw < -Math.PI || shooter.yaw > Math.PI ||
    !Number.isFinite(shooter.pitch) ||
    Math.abs(shooter.pitch) > Math.PI / 2 - 0.05 ||
    shooter.alive === false ||
    !Array.isArray(players) ||
    !blockerData || !Array.isArray(blockerData.boxes) ||
    !Number.isFinite(maxDistance) || maxDistance <= 0 ||
    !Number.isFinite(hitRadius) || hitRadius <= 0
  ) {
    return { outcome: 'invalid', targetId: null, distance: null };
  }

  const cosinePitch = Math.cos(shooter.pitch);
  const direction = {
    x: Math.sin(shooter.yaw) * cosinePitch,
    y: Math.sin(shooter.pitch),
    z: -Math.cos(shooter.yaw) * cosinePitch
  };
  const origin = {
    x: shooter.x,
    y: shooter.y + KESTREL_WEAPON.eyeHeightM,
    z: shooter.z
  };

  let nearestBlocker = null;
  for (const box of blockerData.boxes) {
    const distance = rayBoxDistance(origin, direction, box, maxDistance);
    if (distance !== null && (nearestBlocker === null || distance < nearestBlocker)) {
      nearestBlocker = distance;
    }
  }

  let nearestPlayer = null;
  for (const target of players) {
    if (
      !target || target.id === shooter.id || typeof target.id !== 'string' ||
      !finiteVector3(target) ||
      !['attackers', 'defenders'].includes(target.team) ||
      target.alive === false
    ) continue;
    const distance = raySphereDistance(
      origin,
      direction,
      {
        x: target.x,
        y: target.y + KESTREL_WEAPON.targetCenterHeightM,
        z: target.z
      },
      hitRadius,
      maxDistance
    );
    if (distance !== null && (nearestPlayer === null || distance < nearestPlayer.distance)) {
      nearestPlayer = { player: target, distance };
    }
  }

  if (nearestBlocker !== null &&
      (nearestPlayer === null || nearestBlocker <= nearestPlayer.distance)) {
    return { outcome: 'blocked', targetId: null, distance: nearestBlocker };
  }
  if (!nearestPlayer) return { outcome: 'miss', targetId: null, distance: null };
  if (nearestPlayer.player.team === shooter.team) {
    return { outcome: 'friendly_block', targetId: null, distance: nearestPlayer.distance };
  }
  return {
    outcome: 'hit',
    targetId: nearestPlayer.player.id,
    distance: nearestPlayer.distance
  };
}
