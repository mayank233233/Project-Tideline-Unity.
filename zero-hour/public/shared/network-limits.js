export const MAX_BUFFERED_BYTES = 64 * 1024;

export function isBackpressured(bufferedAmount, limit = MAX_BUFFERED_BYTES) {
  return typeof bufferedAmount !== 'number' ||
    !Number.isFinite(bufferedAmount) ||
    bufferedAmount < 0 ||
    !Number.isFinite(limit) ||
    limit < 0 ||
    bufferedAmount > limit;
}

export function wouldExceedBufferedLimit(bufferedAmount, nextMessageBytes, limit = MAX_BUFFERED_BYTES) {
  if (
    isBackpressured(bufferedAmount, limit) ||
    !Number.isSafeInteger(nextMessageBytes) ||
    nextMessageBytes < 0
  ) return true;
  return bufferedAmount + nextMessageBytes > limit;
}
