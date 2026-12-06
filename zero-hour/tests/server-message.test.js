import test from 'node:test';
import assert from 'node:assert/strict';
import { parseServerMessage } from '../public/js/server-message.js';

test('parses valid text server messages without mutating their payload', () => {
  const message = parseServerMessage('{"type":"snapshot","sequence":4}');
  assert.deepEqual(message, { type: 'snapshot', sequence: 4 });
});

test('rejects malformed JSON, non-object payloads and missing message types', () => {
  for (const payload of ['{broken', 'null', '[]', 'false', '0', '"snapshot"', '{}', '{"type":""}']) {
    assert.throws(() => parseServerMessage(payload));
  }
});

test('rejects non-text WebSocket frames rather than coercing them', () => {
  assert.throws(() => parseServerMessage(new ArrayBuffer(4)), TypeError);
  assert.throws(() => parseServerMessage(null), TypeError);
});
