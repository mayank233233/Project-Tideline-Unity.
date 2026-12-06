export const MAX_BUFFERED_BYTES = 64 * 1024;

export function isBackpressured(bufferedAmount, limit = MAX_BUFFERED_BYTES) {
  return typeof bufferedAmount !== 'number' ||
    !Number.isFinite(bufferedAmount) ||
    bufferedAmount < 0 ||
    !Number.isFinite(limit) ||
    limit < 0 ||
    bufferedAmount > limit;
}
