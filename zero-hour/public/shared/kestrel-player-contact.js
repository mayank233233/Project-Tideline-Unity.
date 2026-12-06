import { findKestrelPlayerOverlaps } from './kestrel-movement.js';

/**
 * Identify movers that must be restored when a fixed tick creates body overlap.
 * A stationary player is never displaced. The caller applies the returned
 * rollback positions before publishing the authoritative snapshot.
 */
export function findKestrelContactRollbacks(players, previousPositions) {
  if (!Array.isArray(players)) throw new TypeError('players must be an array');
  if (!(previousPositions instanceof Map)) {
    throw new TypeError('previousPositions must be a Map');
  }
  const rollbackIds = new Set();
  for (const [aId, bId] of findKestrelPlayerOverlaps(players)) {
    const a = players.find(player => player.id === aId);
    const b = players.find(player => player.id === bId);
    const aBefore = previousPositions.get(aId);
    const bBefore = previousPositions.get(bId);
    const moved = (player, before) => before &&
      (player.x !== before.x || player.y !== before.y || player.z !== before.z);
    if (moved(a, aBefore)) rollbackIds.add(aId);
    if (moved(b, bBefore)) rollbackIds.add(bId);
  }
  return Array.from(rollbackIds, id => {
    const before = previousPositions.get(id);
    return { id, x: before.x, y: before.y, z: before.z };
  });
}
