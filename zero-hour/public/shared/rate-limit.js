/**
 * Token-bucket limiter for monotonic millisecond timestamps.
 * A full bucket permits a short burst but refills at max / intervalMs.
 */
export function consumeRateLimit(state, now, max = 30, intervalMs = 1000) {
  if (
    !state || typeof state !== 'object' ||
    !Number.isFinite(now) ||
    !Number.isSafeInteger(max) || max < 1 ||
    !Number.isFinite(intervalMs) || intervalMs <= 0
  ) return false;

  if (!Number.isFinite(state.tokens)) state.tokens = max;
  if (!Number.isFinite(state.updatedAt)) state.updatedAt = now;
  if (now < state.updatedAt) return false;

  const refillPerMs = max / intervalMs;
  state.tokens = Math.min(max, state.tokens + (now - state.updatedAt) * refillPerMs);
  state.updatedAt = now;
  if (state.tokens < 1) return false;

  state.tokens -= 1;
  return true;
}
