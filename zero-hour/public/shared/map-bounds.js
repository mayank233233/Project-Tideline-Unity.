// Player coordinates use different authored spaces on Kestrel Lock and Duel Yard.
export const MAP_PLAYER_BOUNDS = Object.freeze({
  'kestrel-lock': Object.freeze({ minX: 0, maxX: 160, minZ: 0, maxZ: 120 }),
  'duel-yard': Object.freeze({ minX: -24, maxX: 24, minZ: -16, maxZ: 16 })
});

export function isMapPlayerPositionValid(mapId, x, z) {
  const bounds = MAP_PLAYER_BOUNDS[mapId];
  return Boolean(bounds &&
    Number.isFinite(x) && Number.isFinite(z) &&
    x >= bounds.minX && x <= bounds.maxX &&
    z >= bounds.minZ && z <= bounds.maxZ);
}
