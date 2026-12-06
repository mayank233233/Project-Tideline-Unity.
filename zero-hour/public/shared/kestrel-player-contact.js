import { findKestrelPlayerOverlaps, KESTREL_PLAYER_RADIUS } from './kestrel-movement.js';

/**
 * Identify movers that must be restored when a fixed tick creates or worsens
 * body overlap. Existing overlap may be escaped, but never made deeper.
 */
export function findKestrelContactRollbacks(players, previousPositions) {
  if (!Array.isArray(players)) throw new TypeError('players must be an array');
  if (!(previousPositions instanceof Map)) {
    throw new TypeError('previousPositions must be a Map');
  }
  const previousPlayers = players.map(player => {
    const before = previousPositions.get(player?.id);
    if (!before || ![before.x, before.y, before.z].every(Number.isFinite)) {
      throw new TypeError('every player requires a finite pre-tick position');
    }
    return { id: player.id, x: before.x, y: before.y, z: before.z };
  });
  const previousOverlaps = new Set(
    findKestrelPlayerOverlaps(previousPlayers).map(([a, b]) => [a, b].sort().join(':'))
  );
  const rollbackIds = new Set();
  const minimumDistanceSquared = (KESTREL_PLAYER_RADIUS * 2) ** 2;

  for (const [aId, bId] of findKestrelPlayerOverlaps(players)) {
    const a = players.find(player => player.id === aId);
    const b = players.find(player => player.id === bId);
    const aBefore = previousPositions.get(aId);
    const bBefore = previousPositions.get(bId);
    const pairKey = [aId, bId].sort().join(':');
    const wasAlreadyOverlapping = previousOverlaps.has(pairKey);
    const beforeDx = aBefore.x - bBefore.x;
    const beforeDz = aBefore.z - bBefore.z;
    const afterDx = a.x - b.x;
    const afterDz = a.z - b.z;
    const beforeDistanceSquared = beforeDx * beforeDx + beforeDz * beforeDz;
    const afterDistanceSquared = afterDx * afterDx + afterDz * afterDz;

    // An existing overlap is allowed to separate. If the tick makes it worse,
    // restore every participant that moved during this tick.
    if (wasAlreadyOverlapping &&
        afterDistanceSquared >= beforeDistanceSquared - 1e-10) continue;
    if (!wasAlreadyOverlapping && afterDistanceSquared >= minimumDistanceSquared) continue;

    const moved = (player, before) =>
      player.x !== before.x || player.y !== before.y || player.z !== before.z;
    if (moved(a, aBefore)) rollbackIds.add(aId);
    if (moved(b, bBefore)) rollbackIds.add(bId);
  }

  return Array.from(rollbackIds, id => {
    const before = previousPositions.get(id);
    return { id, x: before.x, y: before.y, z: before.z };
  });
}
