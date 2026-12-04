/** Find the nearest active beacon and return its bearing relative to player facing. */
export function getBeaconNavigation(player, yaw, beacons) {
  if (!player || !Number.isFinite(player.x) || !Number.isFinite(player.z)) {
    throw new TypeError('Player position must contain finite x and z values.');
  }
  if (!Number.isFinite(yaw)) throw new TypeError('Player yaw must be finite.');
  if (!Array.isArray(beacons)) throw new TypeError('Beacons must be an array.');

  let nearest = null;
  let nearestDistanceSquared = Infinity;
  for (const beacon of beacons) {
    if (!beacon || beacon.active !== true || !Number.isFinite(beacon.x) || !Number.isFinite(beacon.z)) continue;
    const dx = beacon.x - player.x;
    const dz = beacon.z - player.z;
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared < nearestDistanceSquared) {
      nearestDistanceSquared = distanceSquared;
      nearest = { beacon, dx, dz };
    }
  }

  if (!nearest) {
    return Object.freeze({ found: false, distance: null, distanceLabel: '-- u', sector: 'CLEAR', arrow: '✓', relativeAngle: null });
  }

  const distance = Math.sqrt(nearestDistanceSquared);
  const forwardX = Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const inverseDistance = distance > 0 ? 1 / distance : 0;
  const toX = nearest.dx * inverseDistance;
  const toZ = nearest.dz * inverseDistance;
  const dot = Math.max(-1, Math.min(1, forwardX * toX + forwardZ * toZ));
  const cross = forwardX * toZ - forwardZ * toX;
  const relativeAngle = Math.atan2(cross, dot);
  const sectors = [
    { label: 'AHEAD', arrow: '↑' },
    { label: 'AHEAD-R', arrow: '↗' },
    { label: 'RIGHT', arrow: '→' },
    { label: 'BACK-R', arrow: '↘' },
    { label: 'BEHIND', arrow: '↓' },
    { label: 'BACK-L', arrow: '↙' },
    { label: 'LEFT', arrow: '←' },
    { label: 'AHEAD-L', arrow: '↖' }
  ];
  const sectorIndex = Math.round(((relativeAngle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % sectors.length;
  const sector = sectors[sectorIndex];
  return Object.freeze({
    found: true,
    distance,
    distanceLabel: Math.round(distance) + ' u',
    sector: sector.label,
    arrow: sector.arrow,
    relativeAngle,
    beacon: nearest.beacon
  });
}
