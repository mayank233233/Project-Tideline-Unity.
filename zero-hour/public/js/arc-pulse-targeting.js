/**
 * Center-screen targeting for ZERO HOUR's fictional Arc Pulse practice interaction.
 *
 * Movement tightens the permitted center region of the target disc and expands
 * the UI focus ring. It does not rotate camera aim or simulate a firearm spray.
 */
export function calculateAccuracyRadius(speed, baseRadius = 0.48, maxSpeed = 4, minRadiusRatio = 0.58) {
  if (!Number.isFinite(baseRadius) || baseRadius <= 0 ||
      !Number.isFinite(maxSpeed) || maxSpeed <= 0 ||
      !Number.isFinite(minRadiusRatio) || minRadiusRatio <= 0 || minRadiusRatio > 1) {
    throw new RangeError('invalid Arc Pulse accuracy configuration');
  }
  const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const movementRatio = Math.max(0, Math.min(1, safeSpeed / maxSpeed));
  return baseRadius * (1 - (1 - minRadiusRatio) * movementRatio);
}

export function calculateFocusScale(speed, maxSpeed = 4, maxScale = 1.65) {
  if (!Number.isFinite(maxSpeed) || maxSpeed <= 0 ||
      !Number.isFinite(maxScale) || maxScale < 1) {
    throw new RangeError('invalid Arc Pulse focus configuration');
  }
  const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const movementRatio = Math.max(0, Math.min(1, safeSpeed / maxSpeed));
  return 1 + (maxScale - 1) * movementRatio;
}

export class ArcPulseTargeting {
  constructor({ scene, camera, maxDistance = 28 } = {}) {
    if (!scene || typeof scene.pickWithRay !== 'function' ||
        !camera || typeof camera.getForwardRay !== 'function') {
      throw new TypeError('Arc Pulse targeting requires a Babylon scene and camera.');
    }
    if (!Number.isFinite(maxDistance) || maxDistance <= 0) {
      throw new RangeError('Arc Pulse maximum distance must be positive and finite.');
    }
    this.scene = scene;
    this.camera = camera;
    this.maxDistance = maxDistance;
  }

  pick(targets, movementSpeed = 0) {
    if (!Array.isArray(targets) || targets.length === 0) return null;
    const byMesh = new Map();
    for (const target of targets) {
      if (target && target.active === true && target.mesh) byMesh.set(target.mesh, target);
    }
    if (byMesh.size === 0) return null;

    const ray = this.camera.getForwardRay(this.maxDistance);
    const picked = this.scene.pickWithRay(ray, mesh => byMesh.has(mesh), false);
    if (!picked || picked.hit !== true || !picked.pickedMesh || !picked.pickedPoint) return null;
    const target = byMesh.get(picked.pickedMesh);
    if (!target || !target.mesh.position) return null;

    const point = picked.pickedPoint;
    const center = target.mesh.position;
    if (![point.x, point.y, point.z, center.x, center.y, center.z].every(Number.isFinite)) {
      return null;
    }
    const radialOffset = Math.hypot(point.x - center.x, point.y - center.y);
    const radius = Number.isFinite(target.radius) && target.radius > 0 ? target.radius : 0.48;
    const permittedRadius = calculateAccuracyRadius(movementSpeed, radius);
    if (radialOffset > permittedRadius) return null;

    const distance = Number.isFinite(picked.distance)
      ? picked.distance
      : Math.hypot(
        point.x - ray.origin.x,
        point.y - ray.origin.y,
        point.z - ray.origin.z
      );
    return { target, distance, radialOffset, permittedRadius };
  }
}

/**
 * Estimate actual horizontal speed from camera/player world-position samples.
 * Large jumps and stale samples are treated as teleports or tab suspension.
 */
export function calculateHorizontalFocusSpeed(previous, current, elapsedSeconds, maxSpeed = 4) {
  if (!Number.isFinite(maxSpeed) || maxSpeed <= 0) {
    throw new RangeError('maximum focus speed must be positive and finite');
  }
  if (!previous || !current ||
      ![previous.x, previous.z, current.x, current.z].every(Number.isFinite) ||
      !Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0.001 || elapsedSeconds > 0.15) {
    return 0;
  }
  const distance = Math.hypot(current.x - previous.x, current.z - previous.z);
  // A large discontinuity is a spawn/respawn correction, not movement velocity.
  if (!Number.isFinite(distance) || distance > 0.75) return 0;
  return Math.min(maxSpeed, distance / elapsedSeconds);
}
