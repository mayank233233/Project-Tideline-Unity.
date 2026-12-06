/**
 * Parse a text WebSocket payload and enforce the common server-message envelope.
 * Per-message payload validation remains with the corresponding handler.
 */
export function parseServerMessage(data) {
  if (typeof data !== 'string') {
    throw new TypeError('server message must be a text frame');
  }

  let message;
  try {
    message = JSON.parse(data);
  } catch {
    throw new SyntaxError('server message is not valid JSON');
  }

  if (
    !message ||
    typeof message !== 'object' ||
    Array.isArray(message) ||
    typeof message.type !== 'string' ||
    message.type.length === 0
  ) {
    throw new TypeError('server message must be an object with a non-empty type');
  }

  return message;
}
