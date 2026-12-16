import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { WebSocket } from 'ws';
import { MOVE_SPEED } from '../public/shared/movement.js';
import { ClientPrediction } from '../public/js/client-prediction.js';
import { consumeRateLimit } from '../public/shared/rate-limit.js';
import {
  heartbeatAction, isAllowedWebSocketOrigin, isBackpressured, wouldExceedBufferedLimit,
  discardExpiredInputPrefix, isUnjoinedConnectionExpired, planServerTickCatchUp,
  MAX_BUFFERED_BYTES, MAX_CONNECTIONS, MAX_SESSIONS, MAX_SERVER_CATCHUP_TICKS, TICK_MS,
  stepKestrelAuthority,
  stepDuelYardAuthority,
  UNJOINED_CONNECTION_TIMEOUT_MS
} from '../multiplayer.js';

const port = 19000 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
function closeTo(actual, expected, epsilon = 0.002) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be close to ${expected}`);
}

test('outbound WebSocket backpressure is bounded', () => {
  assert.equal(isBackpressured(0), false);
  assert.equal(isBackpressured(MAX_BUFFERED_BYTES), false);
  assert.equal(isBackpressured(MAX_BUFFERED_BYTES + 1), true);
  assert.equal(isBackpressured(Number.NaN), true);
  assert.equal(isBackpressured(-1), true);
});

test('projected WebSocket sends never push a queue beyond the 64-KiB cap', () => {
  assert.equal(wouldExceedBufferedLimit(0, 32), false);
  assert.equal(wouldExceedBufferedLimit(MAX_BUFFERED_BYTES - 10, 10), false);
  assert.equal(wouldExceedBufferedLimit(MAX_BUFFERED_BYTES - 10, 11), true);
  assert.equal(wouldExceedBufferedLimit(MAX_BUFFERED_BYTES, 1), true);
  assert.equal(wouldExceedBufferedLimit(Number.NaN, 1), true);
  assert.equal(wouldExceedBufferedLimit(0, Number.NaN), true);
  assert.equal(wouldExceedBufferedLimit(0, -1), true);
});

test('browser WebSocket origins must match the request host and use HTTP or HTTPS', () => {
  assert.equal(isAllowedWebSocketOrigin(undefined, '127.0.0.1:8080'), true, 'non-browser test clients without an Origin remain supported');
  assert.equal(isAllowedWebSocketOrigin('http://127.0.0.1:8080', '127.0.0.1:8080'), true);
  assert.equal(isAllowedWebSocketOrigin('https://game.example', 'game.example'), true);
  assert.equal(isAllowedWebSocketOrigin('https://attacker.example', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('file://game.example', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('https://user@game.example', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('https://game.example/path', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('https://game.example/?x=1', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('https://game.example/#fragment', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('not-a-url', 'game.example'), false);
  assert.equal(isAllowedWebSocketOrigin('https://game.example', ''), false);
});


test('inbound message limiting uses a refillable token bucket without fixed-window bursts', () => {
  const limiter = { tokens: 30, updatedAt: 0 };
  for (let i = 0; i < 30; i++) assert.equal(consumeRateLimit(limiter, 999), true);
  assert.equal(consumeRateLimit(limiter, 1000), false,
    'crossing a wall-clock second must not restore a full burst');
  assert.equal(consumeRateLimit(limiter, 1033.34), true,
    'one token is restored after approximately 1/30 second');
  assert.equal(consumeRateLimit(limiter, 1033.34), false);
  assert.equal(consumeRateLimit(limiter, 900), false, 'non-monotonic timestamps are rejected');
});

test('unjoined connections have a bounded lifetime and admission has explicit caps', () => {
  const player = { session: null, connectedAt: 1000 };
  assert.equal(UNJOINED_CONNECTION_TIMEOUT_MS, 10000);
  assert.equal(MAX_CONNECTIONS, 64);
  assert.equal(MAX_SESSIONS, 16);
  assert.equal(isUnjoinedConnectionExpired(player, 10999), false);
  assert.equal(isUnjoinedConnectionExpired(player, 11000), true);
  player.session = { code: 'ABCDEF' };
  assert.equal(isUnjoinedConnectionExpired(player, 12000), false);
});

test('stale queued inputs are purged and acknowledged as one FIFO prefix', () => {
  const queue = Array.from({ length: 128 }, (_, index) => ({
    sequence: index + 1,
    receivedAt: 100
  }));
  queue.push({ sequence: 129, receivedAt: 900 });

  const result = discardExpiredInputPrefix(queue, 400);
  assert.deepEqual(result, {
    discardedCount: 128,
    lastProcessedSequence: 128
  });
  assert.equal(queue.length, 1);
  assert.equal(queue[0].sequence, 129);
  assert.throws(() => discardExpiredInputPrefix(null, 400), RangeError);
  assert.throws(
    () => discardExpiredInputPrefix([{ sequence: 1, receivedAt: NaN }], 400),
    TypeError
  );
});

test('server tick scheduler uses monotonic deadlines and exact 50 ms steps', () => {
  assert.deepEqual(planServerTickCatchUp(49, 50), {
    steps: 0, skippedTicks: 0, elapsedTicks: 0, nextTickAt: 50
  });
  assert.deepEqual(planServerTickCatchUp(50, 50), {
    steps: 1, skippedTicks: 0, elapsedTicks: 1, nextTickAt: 100
  });
  assert.deepEqual(planServerTickCatchUp(175, 50), {
    steps: 3, skippedTicks: 0, elapsedTicks: 3, nextTickAt: 200
  });
  assert.equal(TICK_MS, 50);
  assert.equal(MAX_SERVER_CATCHUP_TICKS, 4);
});

test('server tick catch-up is bounded after a long event-loop stall', () => {
  const plan = planServerTickCatchUp(1050, 50);
  assert.deepEqual(plan, {
    steps: 4,
    skippedTicks: 17,
    elapsedTicks: 21,
    nextTickAt: 1100
  });
  assert.ok(plan.nextTickAt > 1050);
  assert.throws(() => planServerTickCatchUp(Number.NaN, 50), RangeError);
  assert.throws(() => planServerTickCatchUp(100, 50, 0), RangeError);
  assert.throws(() => planServerTickCatchUp(100, 50, 50, 0), RangeError);
});

test('heartbeat pings live clients and terminates clients that missed a pong', () => {
  const client = { readyState: WebSocket.OPEN, isAlive: true };
  assert.equal(heartbeatAction(client), 'ping');
  assert.equal(client.isAlive, false);

  // A pong marks the connection alive for the next heartbeat interval.
  client.isAlive = true;
  assert.equal(heartbeatAction(client), 'ping');
  assert.equal(client.isAlive, false);

  // No pong before the next interval means the socket is terminated.
  assert.equal(heartbeatAction(client), 'terminate');
  client.readyState = WebSocket.CLOSED;
  assert.equal(heartbeatAction(client), 'skip');
});
function waitMessage(socket, predicate, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message: ' + String(predicate).slice(0, 240)));
    }, timeout);
    const onMessage = data => {
      let message;
      try { message = JSON.parse(data.toString()); } catch { return; }
      if (predicate(message)) {
        cleanup();
        resolve(message);
      }
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Socket closed before expected message'));
    };
    function cleanup() {
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('close', onClose);
    }
    socket.on('message', onMessage);
    socket.on('close', onClose);
  });
}
async function readyKestrelRoster(clients, observer = clients[0]) {
  if (!Array.isArray(clients) || clients.length < 10) {
    throw new RangeError('A Kestrel 5v5 readiness test requires ten connected clients');
  }
  const countdownPromise = waitMessage(observer, message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.readyCount === 10 && message.round?.phase === 'countdown' &&
    message.countdownReadyCount === 0 && message.round.startsAt === null, 8000
  );
  for (const socket of clients.slice(0, 10)) socket.send(JSON.stringify({ type: 'ready' }));
  const countdown = await countdownPromise;
  const livePromise = waitMessage(observer, message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.readyCount === 10 && message.round?.number === countdown.round.number &&
    message.round?.phase === 'live', 8000
  );
  for (const socket of clients.slice(0, 10)) {
    socket.send(JSON.stringify({ type: 'countdown-ack', round: countdown.round.number }));
  }
  return await livePromise;
}
function openSocket() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

function requestUpgrade(origin) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let response = '';
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      socket.destroy();
      reject(new Error('Timed out waiting for WebSocket upgrade response; received: ' + response.slice(0, 160)));
    }, 2000);

    function fail(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    }

    socket.once('connect', () => {
      const headers = [
        'GET /ws HTTP/1.1',
        'Host: 127.0.0.1:' + port,
        'Upgrade: websocket',
        'Connection: Upgrade',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version: 13'
      ];
      if (origin) headers.push('Origin: ' + origin);
      socket.write(headers.join('\r\n') + '\r\n\r\n');
    });

    socket.on('data', chunk => {
      response += chunk.toString();
      const headerEnd = response.indexOf('\r\n\r\n');
      if (headerEnd === -1 || settled) return;
      settled = true;
      clearTimeout(timer);
      const statusLine = response.slice(0, headerEnd).split('\r\n', 1)[0];
      socket.destroy();
      resolve(statusLine);
    });

    socket.once('close', () => {
      if (!settled) fail(new Error('Socket closed before HTTP upgrade response; received: ' + response.slice(0, 160)));
    });
    socket.once('error', fail);
  });
}

test('two clients share authoritative state and movement input is bounded', async t => {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(base + '/healthz');
      if (response.ok) {
        const health = await response.json();
        assert.equal(health.mode, 'authoritative-multiplayer-test');
        ready = true;
        break;
      }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'server did not start');

  const sharedMovementResponse = await fetch(base + '/shared/movement.js');
  assert.equal(sharedMovementResponse.status, 200, 'browser must be able to fetch the exact module used by the server');
  assert.match(await sharedMovementResponse.text(), /export const MOVE_SPEED = 4;/);

  const sameOriginStatus = await requestUpgrade('http://127.0.0.1:' + port);
  assert.match(sameOriginStatus, /^HTTP\/1\.1 101 /, 'same-host browser origins must be allowed');
  const foreignOriginStatus = await requestUpgrade('https://attacker.example');
  assert.equal(foreignOriginStatus, 'HTTP/1.1 403 Forbidden', 'foreign browser origins must be rejected before WebSocket upgrade');

  const a = await openSocket();
  const b = await openSocket();
  t.after(() => { a.close(); b.close(); });

  const createdPromise = waitMessage(a, m => m.type === 'created');
  a.send(JSON.stringify({ type: 'create' }));
  const created = await createdPromise;
  assert.match(created.sessionId, /^[A-F0-9]{12}$/, 'session codes are twelve uppercase hexadecimal characters');

  const joinedPromise = waitMessage(b, m => m.type === 'joined');
  b.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'training-range' }));
  await joinedPromise;
  const invalidReadyPromise = waitMessage(a, m => m.type === 'error' && m.code === 'INVALID_READY');
  a.send(JSON.stringify({ type: 'ready' }));
  await invalidReadyPromise;

  const first = await waitMessage(a, m => m.type === 'snapshot' && m.players.length === 2);
  assert.ok(Number.isSafeInteger(first.serverTime) && first.serverTime > 0, 'snapshot has a positive monotonic server timestamp');
  const initialPlayer = first.players.find(p => p.id === created.playerId);
  assert.equal(initialPlayer.lastProcessedInputSequence, 0, 'new players start with an empty input acknowledgement');
  const before = first.players.find(p => p.id === created.playerId);
  const prediction = new ClientPrediction({ position: { x: before.x, z: before.z } });

  const diagonalCommand = { sequence: 1, forward: 1, strafe: 1, yaw: 0 };
  prediction.predict(diagonalCommand);
  const diagonalPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.some(p => p.id === created.playerId && p.lastProcessedInputSequence === 1));
  a.send(JSON.stringify({ type: 'input', ...diagonalCommand }));
  const diagonal = await diagonalPromise;
  assert.ok(diagonal.serverTime > first.serverTime, 'server timestamps advance between snapshots');
  const diagonalPlayer = diagonal.players.find(p => p.id === created.playerId);
  prediction.reconcile({ x: diagonalPlayer.x, z: diagonalPlayer.z }, diagonalPlayer.lastProcessedInputSequence);
  closeTo(prediction.predictedPosition.x, diagonalPlayer.x);
  closeTo(prediction.predictedPosition.z, diagonalPlayer.z);
  assert.equal(prediction.pendingCount, 0, 'processed input is removed from client prediction history');
  const diagonalDistance = Math.hypot(diagonalPlayer.x - before.x, diagonalPlayer.z - before.z);
  assert.ok(diagonalDistance <= MOVE_SPEED * 0.05 + 0.002, 'diagonal movement must not exceed straight-line tick speed');
  assert.ok(diagonalPlayer.x > before.x && diagonalPlayer.z < before.z, 'diagonal forward-right movement must match the Babylon camera coordinate system');

  const yawCommand = { sequence: 2, forward: 0, strafe: 0, yaw: 2.5 };
  prediction.predict(yawCommand);
  const yawPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.some(p => p.id === created.playerId && p.lastProcessedInputSequence === 2));
  a.send(JSON.stringify({ type: 'input', ...yawCommand }));
  const yawSnapshot = await yawPromise;
  const yawPlayer = yawSnapshot.players.find(p => p.id === created.playerId);
  prediction.reconcile({ x: yawPlayer.x, z: yawPlayer.z }, yawPlayer.lastProcessedInputSequence);
  assert.ok(Math.abs(yawPlayer.yaw - 2.5) < 0.001, 'yaw must support angles beyond the previous ±1 radian limit');
  assert.equal(prediction.pendingCount, 0);

  const forwardCommand = { sequence: 3, forward: 1, strafe: 0, yaw: 0 };
  prediction.predict(forwardCommand);
  const forwardPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.some(p => p.id === created.playerId && p.lastProcessedInputSequence === 3));
  a.send(JSON.stringify({ type: 'input', ...forwardCommand }));
  const moving = await forwardPromise;
  const movingPlayer = moving.players.find(p => p.id === created.playerId);
  prediction.reconcile({ x: movingPlayer.x, z: movingPlayer.z }, movingPlayer.lastProcessedInputSequence);
  assert.ok(movingPlayer.z < diagonalPlayer.z, 'forward movement must follow the negative-Z camera direction');
  assert.equal(prediction.pendingCount, 0);

  // A command represents one tick only; the server must not repeat a held state.
  await delay(300);
  const stationary = await waitMessage(a, m => m.type === 'snapshot' && m.sequence > moving.sequence);
  const stationaryPlayer = stationary.players.find(p => p.id === created.playerId);
  prediction.reconcile({ x: stationaryPlayer.x, z: stationaryPlayer.z }, stationaryPlayer.lastProcessedInputSequence);
  closeTo(stationaryPlayer.x, movingPlayer.x);
  closeTo(stationaryPlayer.z, movingPlayer.z);
  assert.equal(prediction.pendingCount, 0);

  // Burst eight commands. The server consumes them in order but drops queued commands older than 250 ms.
  const burstStart = { x: stationaryPlayer.x, z: stationaryPlayer.z };
  for (let sequence = 4; sequence <= 11; sequence++) {
    const command = { sequence, forward: 1, strafe: 0, yaw: 0 };
    prediction.predict(command);
    a.send(JSON.stringify({ type: 'input', ...command }));
  }
  const burstComplete = await waitMessage(a, m => m.type === 'snapshot' && m.players.some(p => p.id === created.playerId && p.lastProcessedInputSequence === 11));
  const burstPlayer = burstComplete.players.find(p => p.id === created.playerId);
  prediction.reconcile({ x: burstPlayer.x, z: burstPlayer.z }, burstPlayer.lastProcessedInputSequence);
  assert.equal(prediction.pendingCount, 0, 'applied and expired commands are removed after terminal acknowledgement');
  closeTo(prediction.predictedPosition.x, burstPlayer.x);
  closeTo(prediction.predictedPosition.z, burstPlayer.z);
  const burstDistance = Math.hypot(burstPlayer.x - burstStart.x, burstPlayer.z - burstStart.z);
  assert.ok(burstDistance < MOVE_SPEED * 0.05 * 8 - 0.2,
    'commands that age in the server queue must be acknowledged without applying stale movement');
  assert.ok(burstDistance > 0, 'fresh commands at the front of the queue should still be applied');

  const duplicatePromise = waitMessage(a, m => m.type === 'error' && m.code === 'INVALID_INPUT_SEQUENCE');
  a.send(JSON.stringify({ type: 'input', sequence: 11, forward: 1, strafe: 0, yaw: 0 }));
  await duplicatePromise;

  // A future sequence is rejected without advancing the server's expected sequence.
  const gapPromise = waitMessage(a, m => m.type === 'error' && m.code === 'INVALID_INPUT_SEQUENCE');
  a.send(JSON.stringify({ type: 'input', sequence: 13, forward: 1, strafe: 0, yaw: 0 }));
  await gapPromise;
  const resumedCommand = { sequence: 12, forward: 0, strafe: 0, yaw: 0 };
  prediction.predict(resumedCommand);
  const resumedPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.some(p => p.id === created.playerId && p.lastProcessedInputSequence === 12));
  a.send(JSON.stringify({ type: 'input', ...resumedCommand }));
  const resumedSnapshot = await resumedPromise;
  const resumedPlayer = resumedSnapshot.players.find(p => p.id === created.playerId);
  prediction.reconcile({ x: resumedPlayer.x, z: resumedPlayer.z }, resumedPlayer.lastProcessedInputSequence);
  assert.equal(prediction.pendingCount, 0);

  // Session capacity is four. Invalid join codes must not consume a player slot.
  const c = await openSocket();
  const d = await openSocket();
  const e = await openSocket();
  t.after(() => { c.close(); d.close(); e.close(); });

  const invalidJoinPromise = waitMessage(e, m => m.type === 'error' && m.code === 'INVALID_JOIN');
  e.send(JSON.stringify({ type: 'join', sessionId: 'bad-code' }));
  await invalidJoinPromise;

  const fullSessionPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.length === 4);
  const cJoinedPromise = waitMessage(c, m => m.type === 'joined');
  c.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'training-range' }));
  await cJoinedPromise;
  const dJoinedPromise = waitMessage(d, m => m.type === 'joined');
  d.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'training-range' }));
  await dJoinedPromise;
  const fullSession = await fullSessionPromise;
  assert.equal(fullSession.players.length, 4, 'a session accepts exactly four players');

  const initialSpawnXs = fullSession.players.map(player => player.x).sort((x, y) => x - y);
  for (let index = 1; index < initialSpawnXs.length; index++) {
    assert.ok(initialSpawnXs[index] - initialSpawnXs[index - 1] > 1.0,
      'all four initial spawn slots must be distinct');
  }

  const fullErrorPromise = waitMessage(e, m => m.type === 'error' && m.code === 'SESSION_FULL');
  e.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'training-range' }));
  await fullErrorPromise;

  // Removing a non-tail player must release that exact slot rather than reusing
  // players.size, which would collide with the still-connected fourth player.
  const threePlayersPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.length === 3);
  c.close();
  await threePlayersPromise;
  const eRejoinedPromise = waitMessage(e, m => m.type === 'joined');
  e.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'training-range' }));
  await eRejoinedPromise;
  const rejoinedSnapshot = await waitMessage(a, m => m.type === 'snapshot' && m.players.length === 4);
  const rejoinedXs = rejoinedSnapshot.players.map(player => player.x).sort((x, y) => x - y);
  for (let index = 1; index < rejoinedXs.length; index++) {
    assert.ok(rejoinedXs[index] - rejoinedXs[index - 1] > 1.0,
      'a replacement player must not spawn on top of an existing player');
  }

  const restoredSessionPromise = waitMessage(a, m => m.type === 'snapshot' && m.players.length === 2);
  d.close();
  e.close();
  await restoredSessionPromise;

  const invalidPromise = waitMessage(a, m => m.type === 'error' && m.code === 'UNKNOWN_MESSAGE');
  a.send(JSON.stringify({ type: 'set-position', x: 999, z: 999 }));
  await invalidPromise;

  const leftPromise = waitMessage(b, m => m.type === 'snapshot' && m.players.length === 1);
  a.close();
  const afterLeave = await leftPromise;
  assert.equal(afterLeave.players.length, 1, 'disconnect must remove player from snapshots');
});


test('Kestrel sessions enforce map identity, balanced teams and 3D authoritative movement', async t => {
  const kestrelPort = port + 1000;
  const kestrelBase = 'http://127.0.0.1:' + kestrelPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_DISABLE_ROUNDS: '1',
      HOST: '127.0.0.1',
      PORT: String(kestrelPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(kestrelBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel authority server did not start');

  const a = await new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + kestrelPort + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
  const b = await new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + kestrelPort + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
  const c = await new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + kestrelPort + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
  t.after(() => { a.close(); b.close(); c.close(); });

  const createdPromise = waitMessage(a, m => m.type === 'created');
  a.send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  assert.equal(created.mapId, 'kestrel-lock');

  const joinedPromise = waitMessage(b, m => m.type === 'joined');
  b.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock' }));
  const joined = await joinedPromise;
  assert.equal(joined.mapId, 'kestrel-lock');

  const mismatchPromise = waitMessage(c, m => m.type === 'error' && m.code === 'SESSION_MAP_MISMATCH');
  c.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'training-range' }));
  await mismatchPromise;

  const initial = await waitMessage(a, m =>
    m.type === 'snapshot' && m.mapId === 'kestrel-lock' && m.players.length === 2
  );
  const local = initial.players.find(player => player.id === created.playerId);
  const remote = initial.players.find(player => player.id !== created.playerId);
  assert.deepEqual([local.x, local.y, local.z], [5, 0, 55]);
  assert.deepEqual([remote.x, remote.y, remote.z], [149.5, 0, 58]);
  assert.equal(local.team, 'attackers', 'first player must receive the attacker team');
  assert.equal(remote.team, 'defenders', 'second player must receive the defender team');
  assert.equal(local.yaw, Math.PI, 'attacker spawn must face its south-facing exit');
  assert.equal(remote.yaw, Math.PI, 'defender spawn must face its south-facing exit');
  // Both authored spawn points must be valid grounded states, not merely coordinates
  // that happen to appear in the initial snapshot. Verify each protected exit is walkable.
  assert.deepEqual(stepKestrelAuthority(
    { x: local.x, y: local.y, z: local.z },
    { forward: 0, strafe: 0, yaw: local.yaw }
  ), { x: local.x, y: local.y, z: local.z }, 'attacker spawn must be grounded and blocker-free');
  assert.deepEqual(stepKestrelAuthority(
    { x: remote.x, y: remote.y, z: remote.z },
    { forward: 0, strafe: 0, yaw: remote.yaw }
  ), { x: remote.x, y: remote.y, z: remote.z }, 'defender spawn must be grounded and blocker-free');
  const defenderExit = stepKestrelAuthority(
    { x: remote.x, y: remote.y, z: remote.z },
    { forward: 1, strafe: 0, yaw: remote.yaw }
  );
  assert.ok(defenderExit.z > remote.z, 'defender spawn must have a clear south-facing exit');

  const prediction = new ClientPrediction({
    position: { x: local.x, y: local.y, z: local.z },
    movementStep: (position, command) => stepKestrelAuthority(position, command)
  });
  const command = { sequence: 1, forward: 1, strafe: 0, yaw: Math.PI };
  const predicted = prediction.predict(command);
  const movedPromise = waitMessage(a, m =>
    m.type === 'snapshot' && m.mapId === 'kestrel-lock' &&
    m.players.some(player => player.id === created.playerId &&
      player.lastProcessedInputSequence === 1)
  );
  a.send(JSON.stringify({ type: 'input', ...command }));
  const moved = await movedPromise;
  const authoritative = moved.players.find(player => player.id === created.playerId);
  assert.ok(authoritative.z > local.z, 'server should move south through the authored spawn exit');
  assert.equal(authoritative.y, 0);
  assert.deepEqual(predicted, { x: authoritative.x, y: authoritative.y, z: authoritative.z });
  assert.equal(prediction.reconcile(
    { x: authoritative.x, y: authoritative.y, z: authoritative.z }, 1
  ), true);
  assert.equal(prediction.pendingCount, 0);

  const thirdJoinPromise = waitMessage(c, m => m.type === 'joined');
  c.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock' }));
  const thirdJoin = await thirdJoinPromise;
  assert.equal(thirdJoin.mapId, 'kestrel-lock');
  const thirdSnapshot = await waitMessage(a, m =>
    m.type === 'snapshot' && m.mapId === 'kestrel-lock' && m.players.length === 3
  );
  assert.equal(thirdSnapshot.players.filter(player => player.team === 'attackers').length, 2);
  assert.equal(thirdSnapshot.players.filter(player => player.team === 'defenders').length, 1);
});



test('Kestrel 5v5 sessions admit ten players, balance teams, and reuse released team slots', async t => {
  const rosterPort = port + 3000;
  const rosterBase = 'http://127.0.0.1:' + rosterPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(rosterPort) },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(rosterBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel 5v5 authority server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + rosterPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });
  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    await joinedPromise;
  }

  const expectedSpawns = JSON.parse(readFileSync(
    new URL('../maps/kestrel-lock/layout.json', import.meta.url), 'utf8'
  )).teamSpawns;
  const full = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.mapId === 'kestrel-lock' &&
    message.players.length === 10 && message.round?.phase === 'waiting' && message.readyCount === 0
  );
  assert.equal(full.readyCount, 0, 'joining ten players must not auto-start the match');
  assert.equal(full.players.filter(player => player.team === 'attackers').length, 5);
  assert.equal(full.players.filter(player => player.team === 'defenders').length, 5);
  const uniqueSpawnCoordinates = new Set();
  for (const player of full.players) {
    assert.ok(['attackers', 'defenders'].includes(player.team));
    const coordinates = [player.x, player.y, player.z].join(',');
    assert.equal(uniqueSpawnCoordinates.has(coordinates), false, 'each player must occupy a unique authored team spawn');
    uniqueSpawnCoordinates.add(coordinates);
    assert.ok(expectedSpawns[player.team].some(([x, y, z]) =>
      x === player.x && y === player.y && z === player.z
    ), 'snapshot team and coordinates must match the authored layout spawn table');
  }
  assert.equal(uniqueSpawnCoordinates.size, 10);

  const fullErrorPromise = waitMessage(clients[10], message =>
    message.type === 'error' && message.code === 'SESSION_FULL'
  );
  clients[10].send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
  }));
  await fullErrorPromise;

  clients[0].close();
  const ninePlayers = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.mapId === 'kestrel-lock' && message.players.length === 9
  );
  assert.equal(ninePlayers.players.filter(player => player.team === 'attackers').length, 4);
  assert.equal(ninePlayers.players.filter(player => player.team === 'defenders').length, 5);

  const rejoinPromise = waitMessage(clients[10], message => message.type === 'joined');
  clients[10].send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
  }));
  const rejoined = await rejoinPromise;
  const refilled = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.mapId === 'kestrel-lock' && message.players.length === 10
  );
  assert.equal(refilled.players.filter(player => player.team === 'attackers').length, 5);
  assert.equal(refilled.players.filter(player => player.team === 'defenders').length, 5);
  const restoredPlayer = refilled.players.find(player => player.id === rejoined.playerId);
  assert.equal(restoredPlayer.team, 'attackers');
  assert.deepEqual([restoredPlayer.x, restoredPlayer.y, restoredPlayer.z], expectedSpawns.attackers[0]);
});


test('Kestrel pulse fire resolves aim, cover, damage and elimination on the server', async t => {
  const combatPort = port + 5000;
  const combatBase = 'http://127.0.0.1:' + combatPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env, NODE_ENV: 'test', ZERO_HOUR_TEST_COMBAT: '1',
      HOST: '127.0.0.1', PORT: String(combatPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(combatBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel combat authority server did not start');

  const connectPeer = () => new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + combatPort + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
  const shooter = await connectPeer();
  const target = await connectPeer();
  t.after(() => { shooter.close(); target.close(); });

  const createdPromise = waitMessage(shooter, message => message.type === 'created');
  shooter.send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  const joinedPromise = waitMessage(target, message => message.type === 'joined');
  target.send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
  }));
  await joinedPromise;

  const initial = await waitMessage(shooter, message =>
    message.type === 'snapshot' && message.mapId === 'kestrel-lock' && message.players.length === 2
  );
  const targetState = initial.players.find(player => player.id !== created.playerId);
  const shooterState = initial.players.find(player => player.id === created.playerId);
  assert.deepEqual([shooterState.x, shooterState.y, shooterState.z], [80, 0, 60]);
  assert.deepEqual([targetState.x, targetState.y, targetState.z], [80, 0, 50]);
  assert.equal(targetState.health, 100);
  assert.equal(targetState.alive, true);

  const aimAck = waitMessage(shooter, message =>
    message.type === 'snapshot' &&
    message.players.some(player => player.id === created.playerId &&
      player.lastProcessedInputSequence === 1)
  );
  shooter.send(JSON.stringify({
    type: 'input', sequence: 1, forward: 0, strafe: 0, yaw: 0, pitch: 0
  }));
  await aimAck;

  async function fire(sequence) {
    const shooterResult = waitMessage(shooter, message =>
      message.type === 'shot-result' && message.sequence === sequence
    );
    const targetResult = waitMessage(target, message =>
      message.type === 'shot-result' && message.sequence === sequence
    );
    shooter.send(JSON.stringify({ type: 'fire', sequence }));
    const [resultA, resultB] = await Promise.all([shooterResult, targetResult]);
    assert.deepEqual(resultA, resultB, 'shot result must broadcast identically to both peers');
    return resultA;
  }

  const first = await fire(1);
  assert.equal(first.outcome, 'hit');
  assert.equal(first.shooterId, created.playerId);
  assert.equal(first.targetId, targetState.id);
  assert.equal(first.damage, 34);
  assert.equal(first.health, 66);
  assert.equal(first.eliminated, false);

  await delay(280);
  const second = await fire(2);
  assert.equal(second.outcome, 'hit');
  assert.equal(second.health, 32);
  assert.equal(second.eliminated, false);

  await delay(280);
  const third = await fire(3);
  assert.equal(third.outcome, 'hit');
  assert.equal(third.health, 0);
  assert.equal(third.eliminated, true);

  const eliminated = await waitMessage(target, message =>
    message.type === 'snapshot' && message.players.some(player =>
      player.id === targetState.id && player.health === 0 && player.alive === false
    )
  );
  const eliminatedState = eliminated.players.find(player => player.id === targetState.id);
  assert.equal(eliminatedState.lastProcessedInputSequence, 0);

  const deadMoveAck = waitMessage(target, message =>
    message.type === 'snapshot' && message.players.some(player =>
      player.id === targetState.id && player.lastProcessedInputSequence === 1
    )
  );
  target.send(JSON.stringify({
    type: 'input', sequence: 1, forward: 1, strafe: 0, yaw: Math.PI, pitch: 0
  }));
  const deadMove = await deadMoveAck;
  const deadPosition = deadMove.players.find(player => player.id === targetState.id);
  assert.deepEqual([deadPosition.x, deadPosition.y, deadPosition.z], [80, 0, 50],
    'eliminated player movement must remain server-locked');

  const deniedFire = waitMessage(target, message =>
    message.type === 'error' && message.code === 'PLAYER_ELIMINATED'
  );
  target.send(JSON.stringify({ type: 'fire', sequence: 1 }));
  await deniedFire;
});


test('Kestrel 5v5 round lifecycle starts, scores a disconnect forfeit and respawns on the next round', async t => {
  const roundPort = port + 7000;
  const roundBase = 'http://127.0.0.1:' + roundPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(roundPort) },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(roundBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel round authority server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + roundPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    await joinedPromise;
  }

  const lobby = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.round?.phase === 'waiting' && message.readyCount === 0
  );
  assert.equal(lobby.round.number, 0);
  for (const client of clients.slice(0, 9)) client.send(JSON.stringify({ type: 'ready' }));
  const nineReady = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.round?.phase === 'waiting' && message.readyCount === 9
  );
  assert.equal(nineReady.round.number, 0,
    'the first round must remain blocked while one connected player is not ready');
  const countdownPromise = waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.round?.phase === 'countdown' && message.readyCount === 10 &&
    message.countdownReadyCount === 0 && message.round.startsAt === null, 8000
  );
  clients[9].send(JSON.stringify({ type: 'ready' }));
  const countdown = await countdownPromise;
  const nineAcknowledgedPromise = waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.round?.phase === 'countdown' &&
    message.countdownReadyCount === 9 && message.round.startsAt === null
  );
  for (const client of clients.slice(0, 9)) {
    client.send(JSON.stringify({ type: 'countdown-ack', round: countdown.round.number }));
  }
  const nineAcknowledged = await nineAcknowledgedPromise;
  assert.equal(nineAcknowledged.round.startsAt, null,
    'nine acknowledgements must not arm the shared start deadline');
  const peerDeadlinePromise = waitMessage(clients[2], message =>
    message.type === 'snapshot' && message.round?.phase === 'countdown' &&
    message.countdownReadyCount === 10 && Number.isFinite(message.round.startsAt), 5000
  );
  const armedCountdownPromise = waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.round?.phase === 'countdown' &&
    message.countdownReadyCount === 10 && Number.isFinite(message.round.startsAt), 5000
  );
  const earlyFirePromise = waitMessage(clients[0], message =>
    message.type === 'error' && message.code === 'ROUND_NOT_LIVE'
  );
  clients[0].send(JSON.stringify({ type: 'fire', sequence: 1 }));
  await earlyFirePromise;
  const firstRoundPromise = waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.round?.phase === 'live' && message.readyCount === 10, 8000
  );
  clients[9].send(JSON.stringify({ type: 'countdown-ack', round: countdown.round.number }));
  const [armedCountdown, peerArmedCountdown, firstRound] = await Promise.all([
    armedCountdownPromise, peerDeadlinePromise, firstRoundPromise
  ]);
  assert.equal(peerArmedCountdown.round.startsAt, armedCountdown.round.startsAt,
    'all clients must receive one server-owned countdown deadline');
  assert.equal(firstRound.round.number, 1);
  assert.equal(firstRound.round.scoreAlpha, 0);
  assert.equal(firstRound.round.scoreBravo, 0);
  assert.equal(firstRound.players.filter(player => player.team === 'attackers').length, 5);
  assert.equal(firstRound.players.filter(player => player.team === 'defenders').length, 5);

  clients[0].close();
  const forfeited = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 9 && message.round?.phase === 'intermission'
  );
  assert.equal(forfeited.round.roundWinner, 'bravo');
  assert.equal(forfeited.round.resultReason, 'forfeit');
  assert.equal(forfeited.round.scoreAlpha, 0);
  assert.equal(forfeited.round.scoreBravo, 1);

  const rejoinedPromise = waitMessage(clients[10], message => message.type === 'joined');
  clients[10].send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
  }));
  await rejoinedPromise;
  const fullIntermission = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 && message.round?.phase === 'intermission'
  );
  assert.equal(fullIntermission.players.filter(player => player.team === 'attackers').length, 5);
  assert.equal(fullIntermission.players.filter(player => player.team === 'defenders').length, 5);

  assert.equal(fullIntermission.readyCount, 9,
    'the replacement player must not inherit the disconnected player readiness');
  const secondCountdownPromise = waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.readyCount === 10 && message.round?.number === 2 &&
    message.round.phase === 'countdown' && message.countdownReadyCount === 0, 10000
  );
  clients[10].send(JSON.stringify({ type: 'ready' }));
  const secondCountdown = await secondCountdownPromise;
  const secondRoundPromise = waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.readyCount === 10 && message.round?.number === 2 && message.round.phase === 'live',
    8000
  );
  for (const client of [...clients.slice(1, 10), clients[10]]) {
    client.send(JSON.stringify({
      type: 'countdown-ack', round: secondCountdown.round.number
    }));
  }
  const secondRound = await secondRoundPromise;
  assert.equal(secondRound.round.scoreAlpha, 0);
  assert.equal(secondRound.round.scoreBravo, 1);
  assert.ok(secondRound.players.every(player => player.alive && player.health === 100));
  const layout = JSON.parse(readFileSync(
    new URL('../maps/kestrel-lock/layout.json', import.meta.url), 'utf8'
  ));
  for (const player of secondRound.players) {
    assert.ok(layout.teamSpawns[player.team].some(([x, y, z]) =>
      x === player.x && y === player.y && z === player.z
    ), 'respawns must use authored team spawn points');
  }
});


test('Kestrel 5v5 server requires an in-range active hold to restore Site A', async t => {
  const objectivePort = port + 8000;
  const objectiveBase = 'http://127.0.0.1:' + objectivePort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env, NODE_ENV: 'test', ZERO_HOUR_TEST_OBJECTIVE: '1',
      HOST: '127.0.0.1', PORT: String(objectivePort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(objectiveBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel objective authority server did not start');
  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + objectivePort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    await joinedPromise;
  }

  await readyKestrelRoster(clients, clients[0]);
  const firstLive = await waitMessage(clients[1], message =>
    message.type === 'snapshot' && message.players.length === 10 &&
    message.round?.phase === 'live' && message.objective?.phase === 'idle'
  );
  const attacker = firstLive.players.find(player => player.id === created.playerId);
  assert.equal(attacker.team, 'attackers');
  assert.deepEqual([attacker.x, attacker.y, attacker.z], [126, 1, 23]);

  let latest = firstLive;
  let sequence = 0;
  for (let tick = 0; tick < 110 && latest.objective.phase !== 'active'; tick++) {
    sequence++;
    const ack = waitMessage(clients[1], message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === created.playerId &&
        player.lastProcessedInputSequence === sequence),
      1200
    );
    clients[0].send(JSON.stringify({
      type: 'input', sequence, forward: 0, strafe: 0, yaw: 0,
      pitch: 0, interact: true
    }));
    latest = await ack;
  }

  assert.equal(latest.objective.phase, 'active');
  assert.equal(latest.objective.siteId, 'site_a');
  assert.equal(latest.objective.result, null);
  assert.ok(latest.objective.deadlineAt > latest.serverTime);
  assert.equal(latest.round.phase, 'live');

  sequence++;
  const releaseAck = waitMessage(clients[1], message =>
    message.type === 'snapshot' &&
    message.players.some(player => player.id === created.playerId &&
      player.lastProcessedInputSequence === sequence),
    1200
  );
  clients[0].send(JSON.stringify({
    type: 'input', sequence, forward: 0, strafe: 0, yaw: 0,
    pitch: 0, interact: false
  }));
  const released = await releaseAck;
  assert.equal(released.objective.phase, 'active',
    'releasing the interaction does not undo an already restored relay');
});



test('Kestrel 5v5 server selects and restores authored Site B from a live attacker hold', async t => {
  const siteBPort = port + 10000;
  const siteBBase = 'http://127.0.0.1:' + siteBPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_OBJECTIVE_SITE_B: '1',
      HOST: '127.0.0.1',
      PORT: String(siteBPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(siteBBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel Site B authority server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + siteBPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;

  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    await joinedPromise;
  }

  await readyKestrelRoster(clients, clients[0]);
  const firstLive = await waitMessage(clients[1], message =>
    message.type === 'snapshot' &&
    message.players.length === 10 &&
    message.round?.phase === 'live' &&
    message.objective?.phase === 'idle'
  );
  const attacker = firstLive.players.find(player => player.id === created.playerId);
  assert.equal(attacker.team, 'attackers');
  assert.deepEqual([attacker.x, attacker.y, attacker.z], [120, 2, 98]);
  assert.ok(Math.hypot(attacker.x - 123, attacker.z - 98) <= 3.25);
  assert.ok(Math.abs(attacker.y - 2) <= 3.5);
  assert.ok(firstLive.players.filter(player => player.team === 'defenders').every(player =>
    Math.hypot(player.x - 123, player.z - 98) > 4.5
  ), 'defenders must begin outside Site B contest radius');

  let latest = firstLive;
  let sequence = 0;
  for (let tick = 0; tick < 110 && latest.objective.phase !== 'active'; tick++) {
    sequence++;
    const ack = waitMessage(clients[1], message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === created.playerId &&
        player.lastProcessedInputSequence === sequence),
      1200
    );
    clients[0].send(JSON.stringify({
      type: 'input',
      sequence,
      forward: 0,
      strafe: 0,
      yaw: 0,
      pitch: 0,
      interact: true
    }));
    latest = await ack;
  }

  assert.equal(latest.objective.phase, 'active');
  assert.equal(latest.objective.siteId, 'site_b');
  assert.equal(latest.objective.result, null);
  assert.ok(latest.objective.deadlineAt > latest.serverTime);
  assert.equal(latest.round.phase, 'live');

  sequence++;
  const releaseAck = waitMessage(clients[1], message =>
    message.type === 'snapshot' &&
    message.players.some(player => player.id === created.playerId &&
      player.lastProcessedInputSequence === sequence),
    1200
  );
  clients[0].send(JSON.stringify({
    type: 'input',
    sequence,
    forward: 0,
    strafe: 0,
    yaw: 0,
    pitch: 0,
    interact: false
  }));
  const released = await releaseAck;
  assert.equal(released.objective.phase, 'active');
  assert.equal(released.objective.siteId, 'site_b');
});
test('Kestrel 5v5 defender can isolate an active Site A relay through authoritative WebSocket input', async t => {
  const disarmPort = port + 9000;
  const disarmBase = 'http://127.0.0.1:' + disarmPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_OBJECTIVE_DISARM: '1',
      HOST: '127.0.0.1',
      PORT: String(disarmPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(disarmBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel defender-disarm authority server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + disarmPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  const joinedPlayerIds = [created.playerId];

  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    const joined = await joinedPromise;
    joinedPlayerIds[index] = joined.playerId;
  }

  await readyKestrelRoster(clients, clients[0]);
  const firstLive = await waitMessage(clients[1], message =>
    message.type === 'snapshot' &&
    message.players.length === 10 &&
    message.round?.phase === 'live' &&
    message.objective?.phase === 'active' &&
    message.objective.siteId === 'site_a'
  );
  const defenderId = joinedPlayerIds[1];
  const defender = firstLive.players.find(player => player.id === defenderId);
  assert.equal(defender.team, 'defenders');
  assert.equal(defender.health, 100);
  assert.equal(defender.alive, true);
  assert.ok(Math.hypot(defender.x - 126, defender.z - 23) <= 3.25,
    'defender must begin inside Site A interaction radius');
  assert.ok(Math.abs(defender.y - 1) <= 3.5,
    'defender must begin within Site A vertical tolerance');

  const attackers = firstLive.players.filter(player => player.team === 'attackers');
  assert.equal(attackers.length, 5);
  assert.ok(attackers.every(player =>
    Math.hypot(player.x - 126, player.z - 23) > 4.5
  ), 'attackers must remain outside Site A contest radius');

  let sequence = 0;
  let latest = firstLive;
  for (let tick = 0; tick < 120 &&
      latest.objective.phase !== 'complete'; tick++) {
    sequence++;
    const ack = waitMessage(clients[1], message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === defenderId &&
        player.lastProcessedInputSequence === sequence),
      1500
    );
    clients[1].send(JSON.stringify({
      type: 'input',
      sequence,
      forward: 0,
      strafe: 0,
      yaw: 0,
      pitch: 0,
      interact: true
    }));
    latest = await ack;
  }

  assert.equal(latest.objective.phase, 'complete');
  assert.equal(latest.objective.siteId, 'site_a');
  assert.equal(latest.objective.result, 'defenders');
  assert.equal(latest.round.phase, 'intermission');
  assert.equal(latest.round.roundWinner, 'bravo');
  assert.equal(latest.round.resultReason, 'objective');
  assert.equal(latest.round.scoreAlpha, 0);
  assert.equal(latest.round.scoreBravo, 1);
});

test('Kestrel 5v5 defender can isolate an active Site B relay through authoritative WebSocket input', async t => {
  const disarmPort = port + 11000;
  const disarmBase = 'http://127.0.0.1:' + disarmPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_OBJECTIVE_SITE_B_DISARM: '1',
      HOST: '127.0.0.1',
      PORT: String(disarmPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(disarmBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel Site B defender-disarm server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + disarmPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  const joinedPlayerIds = [created.playerId];

  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    const joined = await joinedPromise;
    joinedPlayerIds[index] = joined.playerId;
  }

  await readyKestrelRoster(clients, clients[0]);
  const firstLive = await waitMessage(clients[1], message =>
    message.type === 'snapshot' &&
    message.players.length === 10 &&
    message.round?.phase === 'live' &&
    message.objective?.phase === 'active' &&
    message.objective.siteId === 'site_b'
  );
  const defenderId = joinedPlayerIds[1];
  const defender = firstLive.players.find(player => player.id === defenderId);
  assert.equal(defender.team, 'defenders');
  assert.equal(defender.health, 100);
  assert.equal(defender.alive, true);
  assert.ok(Math.hypot(defender.x - 123, defender.z - 98) <= 3.25,
    'defender must begin inside Site B interaction radius');
  assert.ok(Math.abs(defender.y - 2) <= 3.5,
    'defender must begin within Site B vertical tolerance');

  const attackers = firstLive.players.filter(player => player.team === 'attackers');
  assert.equal(attackers.length, 5);
  assert.ok(attackers.every(player =>
    Math.hypot(player.x - 123, player.z - 98) > 4.5
  ), 'attackers must remain outside Site B contest radius');

  let sequence = 0;
  let latest = firstLive;
  for (let tick = 0; tick < 120 &&
      latest.objective.phase !== 'complete'; tick++) {
    sequence++;
    const ack = waitMessage(clients[1], message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === defenderId &&
        player.lastProcessedInputSequence === sequence),
      1500
    );
    clients[1].send(JSON.stringify({
      type: 'input',
      sequence,
      forward: 0,
      strafe: 0,
      yaw: 0,
      pitch: 0,
      interact: true
    }));
    latest = await ack;
  }

  assert.equal(latest.objective.phase, 'complete');
  assert.equal(latest.objective.siteId, 'site_b');
  assert.equal(latest.objective.result, 'defenders');
  assert.equal(latest.round.phase, 'intermission');
  assert.equal(latest.round.roundWinner, 'bravo');
  assert.equal(latest.round.resultReason, 'objective');
  assert.equal(latest.round.scoreAlpha, 0);
  assert.equal(latest.round.scoreBravo, 1);
});


test('Kestrel 5v5 naturally restores Site B then a defender advances and isolates it in the same round', async t => {
  const counterPort = port + 12000;
  const counterBase = 'http://127.0.0.1:' + counterPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_NATURAL_COUNTER_SITE_B: '1',
      HOST: '127.0.0.1',
      PORT: String(counterPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(counterBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel natural counterplay server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + counterPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  const playerIds = [created.playerId];

  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    const joined = await joinedPromise;
    playerIds[index] = joined.playerId;
  }

  await readyKestrelRoster(clients, clients[0]);
  const firstLive = await waitMessage(clients[0], message =>
    message.type === 'snapshot' &&
    message.players.length === 10 &&
    message.round?.number === 1 &&
    message.round.phase === 'live' &&
    message.objective?.phase === 'idle'
  );
  const attackerId = created.playerId;
  const defenderId = playerIds[1];
  const attacker = firstLive.players.find(player => player.id === attackerId);
  const defender = firstLive.players.find(player => player.id === defenderId);
  assert.equal(attacker.team, 'attackers');
  assert.equal(defender.team, 'defenders');
  assert.deepEqual([attacker.x, attacker.y, attacker.z], [123, 2, 98]);
  assert.deepEqual([defender.x, defender.y, defender.z], [130, 2, 98]);
  assert.ok(firstLive.players.filter(player => player.team === 'attackers').slice(1).every(player =>
    Math.hypot(player.x - 123, player.z - 98) > 4.5
  ), 'all other attackers must stay outside Site B contest radius');
  assert.ok(firstLive.players.filter(player => player.team === 'defenders').every(player =>
    Math.hypot(player.x - 123, player.z - 98) > 4.5
  ), 'all defenders must start outside Site B contest radius');

  let attackerSequence = 0;
  let defenderSequence = 0;
  let latest = firstLive;

  async function sendInput(client, playerId, sequence, input) {
    const ack = waitMessage(client, message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === playerId &&
        player.lastProcessedInputSequence === sequence),
      1500
    );
    client.send(JSON.stringify({
      type: 'input',
      sequence,
      forward: input.forward,
      strafe: 0,
      yaw: input.yaw,
      pitch: 0,
      interact: input.interact
    }));
    return await ack;
  }

  // Attacker restores Site B through an uninterrupted four-second hold.
  for (let tick = 0; tick < 110 && latest.objective.phase !== 'active'; tick++) {
    attackerSequence++;
    latest = await sendInput(clients[0], attackerId, attackerSequence, {
      forward: 0, yaw: 0, interact: true
    });
  }
  assert.equal(latest.objective.phase, 'active');
  assert.equal(latest.objective.siteId, 'site_b');
  assert.equal(latest.round.number, 1);
  assert.equal(latest.round.phase, 'live');

  // Attacker releases and withdraws north, leaving the defender's westward approach lane clear.
  for (let tick = 0; tick < 35; tick++) {
    attackerSequence++;
    latest = await sendInput(clients[0], attackerId, attackerSequence, {
      forward: 1, yaw: 0, interact: false
    });
    const movedAttacker = latest.players.find(player => player.id === attackerId);
    if (Math.hypot(movedAttacker.x - 123, movedAttacker.z - 98) > 4.8) break;
  }
  const withdrawnAttacker = latest.players.find(player => player.id === attackerId);
  assert.ok(withdrawnAttacker.z < 93.2,
    'the attacker must withdraw north of the defender approach lane');
  assert.ok(Math.hypot(withdrawnAttacker.x - 123, withdrawnAttacker.z - 98) > 4.5,
    'the arming attacker must withdraw beyond defender-disarm contest radius');

  // Defender approaches westward from X=130, then holds interaction inside radius.
  let movedDefender = latest.players.find(player => player.id === defenderId);
  for (let tick = 0; tick < 30 &&
      Math.hypot(movedDefender.x - 123, movedDefender.z - 98) > 3.1; tick++) {
    defenderSequence++;
    latest = await sendInput(clients[1], defenderId, defenderSequence, {
      forward: 1, yaw: -Math.PI / 2, interact: true
    });
    movedDefender = latest.players.find(player => player.id === defenderId);
  }
  assert.ok(Math.hypot(movedDefender.x - 123, movedDefender.z - 98) <= 3.25,
    'defender must approach Site B under authoritative movement');
  assert.ok(Math.hypot(withdrawnAttacker.x - 123, withdrawnAttacker.z - 98) > 4.5);

  // Continue the live defender hold until the server completes the counter-objective.
  for (let tick = 0; tick < 110 &&
      latest.objective.phase !== 'complete'; tick++) {
    defenderSequence++;
    latest = await sendInput(clients[1], defenderId, defenderSequence, {
      forward: 0, yaw: -Math.PI / 2, interact: true
    });
  }

  assert.equal(latest.objective.phase, 'complete');
  assert.equal(latest.objective.siteId, 'site_b');
  assert.equal(latest.objective.result, 'defenders');
  assert.equal(latest.round.number, 1, 'attacker restore and defender counter must resolve in one round');
  assert.equal(latest.round.phase, 'intermission');
  assert.equal(latest.round.roundWinner, 'bravo');
  assert.equal(latest.round.resultReason, 'objective');
  assert.equal(latest.round.scoreAlpha, 0);
  assert.equal(latest.round.scoreBravo, 1);
});



test('Kestrel 5v5 naturally restores Site A then a defender advances and isolates it in the same round', async t => {
  const counterPort = port + 13000;
  const counterBase = 'http://127.0.0.1:' + counterPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_NATURAL_COUNTER_SITE_A: '1',
      HOST: '127.0.0.1',
      PORT: String(counterPort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(counterBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel natural counterplay server did not start');

  const clients = await Promise.all(Array.from({ length: 11 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + counterPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  const playerIds = [created.playerId];

  for (let index = 1; index < 10; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    const joined = await joinedPromise;
    playerIds[index] = joined.playerId;
  }

  await readyKestrelRoster(clients, clients[0]);
  const firstLive = await waitMessage(clients[0], message =>
    message.type === 'snapshot' &&
    message.players.length === 10 &&
    message.round?.number === 1 &&
    message.round.phase === 'live' &&
    message.objective?.phase === 'idle'
  );
  const attackerId = created.playerId;
  const defenderId = playerIds[1];
  const attacker = firstLive.players.find(player => player.id === attackerId);
  const defender = firstLive.players.find(player => player.id === defenderId);
  assert.equal(attacker.team, 'attackers');
  assert.equal(defender.team, 'defenders');
  assert.deepEqual([attacker.x, attacker.y, attacker.z], [126, 1, 23]);
  assert.deepEqual([defender.x, defender.y, defender.z], [137, 1, 25.55]);
  assert.ok(firstLive.players.filter(player => player.team === 'attackers').slice(1).every(player =>
    Math.hypot(player.x - 126, player.z - 23) > 4.5
  ), 'all other attackers must stay outside Site A contest radius');
  assert.ok(firstLive.players.filter(player => player.team === 'defenders').every(player =>
    Math.hypot(player.x - 126, player.z - 23) > 4.5
  ), 'all defenders must start outside Site A contest radius');

  let attackerSequence = 0;
  let defenderSequence = 0;
  let latest = firstLive;

  async function sendInput(client, playerId, sequence, input) {
    const ack = waitMessage(client, message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === playerId &&
        player.lastProcessedInputSequence === sequence),
      1500
    );
    client.send(JSON.stringify({
      type: 'input',
      sequence,
      forward: input.forward,
      strafe: 0,
      yaw: input.yaw,
      pitch: 0,
      interact: input.interact
    }));
    return await ack;
  }

  // Attacker restores Site A through an uninterrupted four-second hold.
  for (let tick = 0; tick < 110 && latest.objective.phase !== 'active'; tick++) {
    attackerSequence++;
    latest = await sendInput(clients[0], attackerId, attackerSequence, {
      forward: 0, yaw: 0, interact: true
    });
  }
  assert.equal(latest.objective.phase, 'active');
  assert.equal(latest.objective.siteId, 'site_a');
  assert.equal(latest.round.number, 1);
  assert.equal(latest.round.phase, 'live');

  // Attacker releases and withdraws south, leaving the defender's westward approach lane clear.
  for (let tick = 0; tick < 35; tick++) {
    attackerSequence++;
    latest = await sendInput(clients[0], attackerId, attackerSequence, {
      forward: 1, yaw: Math.PI, interact: false
    });
    const movedAttacker = latest.players.find(player => player.id === attackerId);
    if (Math.hypot(movedAttacker.x - 126, movedAttacker.z - 23) > 4.8) break;
  }
  const withdrawnAttacker = latest.players.find(player => player.id === attackerId);
  assert.ok(withdrawnAttacker.z > 27.8,
    'the attacker must withdraw south of the defender approach lane');
  assert.ok(Math.hypot(withdrawnAttacker.x - 126, withdrawnAttacker.z - 23) > 4.5,
    'the arming attacker must withdraw beyond defender-disarm contest radius');

  // Defender approaches westward from X=137, then holds interaction inside radius.
  let movedDefender = latest.players.find(player => player.id === defenderId);
  for (let tick = 0; tick < 100 &&
      Math.hypot(movedDefender.x - 126, movedDefender.z - 23) > 3.1; tick++) {
    defenderSequence++;
    latest = await sendInput(clients[1], defenderId, defenderSequence, {
      forward: 1, yaw: -Math.PI / 2, interact: true
    });
    movedDefender = latest.players.find(player => player.id === defenderId);
  }
  assert.ok(Math.hypot(movedDefender.x - 126, movedDefender.z - 23) <= 3.25,
    'defender must approach Site A under authoritative movement');
  assert.ok(Math.hypot(withdrawnAttacker.x - 126, withdrawnAttacker.z - 23) > 4.5);

  // Continue the live defender hold until the server completes the counter-objective.
  for (let tick = 0; tick < 110 &&
      latest.objective.phase !== 'complete'; tick++) {
    defenderSequence++;
    latest = await sendInput(clients[1], defenderId, defenderSequence, {
      forward: 0, yaw: -Math.PI / 2, interact: true
    });
  }

  assert.equal(latest.objective.phase, 'complete');
  assert.equal(latest.objective.siteId, 'site_a');
  assert.equal(latest.objective.result, 'defenders');
  assert.equal(latest.round.number, 1, 'attacker restore and defender counter must resolve in one round');
  assert.equal(latest.round.phase, 'intermission');
  assert.equal(latest.round.roundWinner, 'bravo');
  assert.equal(latest.round.resultReason, 'objective');
  assert.equal(latest.round.scoreAlpha, 0);
  assert.equal(latest.round.scoreBravo, 1);
});

test('Kestrel WebSocket peers cannot overlap during simultaneous head-on movement', async t => {
  const contactPort = port + 2000;
  const contactBase = 'http://127.0.0.1:' + contactPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(contactPort),
      NODE_ENV: 'test',
      ZERO_HOUR_TEST_CONTACT: '1'
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(contactBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'Kestrel contact authority server did not start');

  const connectPeer = () => new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + contactPort + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
  const a = await connectPeer();
  const b = await connectPeer();
  t.after(() => { a.close(); b.close(); });

  const createdPromise = waitMessage(a, message => message.type === 'created');
  a.send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  const joinedPromise = waitMessage(b, message => message.type === 'joined');
  b.send(JSON.stringify({ type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock' }));
  await joinedPromise;

  let state = await waitMessage(a, message =>
    message.type === 'snapshot' && message.mapId === 'kestrel-lock' &&
    message.players.length === 2
  );
  const idA = created.playerId;
  const idB = state.players.find(player => player.id !== idA).id;
  const initialA = state.players.find(player => player.id === idA);
  const initialB = state.players.find(player => player.id === idB);
  assert.deepEqual([initialA.x, initialA.z], [79, 60]);
  assert.deepEqual([initialB.x, initialB.z], [81, 60]);

  let sequenceA = 0;
  let sequenceB = 0;
  let previousDistance = Math.hypot(initialA.x - initialB.x, initialA.z - initialB.z);
  let stableContactTicks = 0;
  let contactReached = false;

  // Both real clients send one command per authoritative tick. No state injection.
  for (let tick = 0; tick < 390; tick++) {
    sequenceA++;
    sequenceB++;
    const ackPromise = waitMessage(a, message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === idA &&
        player.lastProcessedInputSequence === sequenceA) &&
      message.players.some(player => player.id === idB &&
        player.lastProcessedInputSequence === sequenceB)
    );
    a.send(JSON.stringify({
      type: 'input', sequence: sequenceA, forward: 1, strafe: 0, yaw: Math.PI / 2
    }));
    b.send(JSON.stringify({
      type: 'input', sequence: sequenceB, forward: 1, strafe: 0, yaw: -Math.PI / 2
    }));
    state = await ackPromise;

    const playerA = state.players.find(player => player.id === idA);
    const playerB = state.players.find(player => player.id === idB);
    const distance = Math.hypot(playerA.x - playerB.x, playerA.z - playerB.z);
    assert.ok(distance >= 0.6 - 0.002,
      'authoritative snapshots must never contain overlapping player footprints');

    if (previousDistance - distance < 0.001) stableContactTicks++;
    else stableContactTicks = 0;
    if (stableContactTicks >= 4) {
      contactReached = true;
      assert.ok(distance < 0.9,
        'players should stall near body contact, not at a distant map obstruction');
      break;
    }
    previousDistance = distance;
  }
  assert.equal(contactReached, true,
    'both WebSocket-controlled players should reach and sustain head-on contact through Kestrel movement');

  // Now verify a single moving peer cannot push or displace a stationary peer.
  const contactSnapshot = state.players.find(player => player.id === idB);
  const stationaryPosition = { x: contactSnapshot.x, y: contactSnapshot.y, z: contactSnapshot.z };
  for (let tick = 0; tick < 8; tick++) {
    sequenceA++;
    const awayPromise = waitMessage(a, message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === idA &&
        player.lastProcessedInputSequence === sequenceA)
    );
    a.send(JSON.stringify({
      type: 'input', sequence: sequenceA, forward: 1, strafe: 0, yaw: -Math.PI / 2
    }));
    state = await awayPromise;
    const moving = state.players.find(player => player.id === idA);
    const stationary = state.players.find(player => player.id === idB);
    assert.deepEqual(
      { x: stationary.x, y: stationary.y, z: stationary.z },
      stationaryPosition,
      'the non-moving peer must remain at its authoritative position'
    );
    assert.ok(Math.hypot(moving.x - stationary.x, moving.z - stationary.z) >= 0.6 - 0.002);
  }

  let stationaryContactTicks = 0;
  let stationaryPreviousDistance = Math.hypot(
    state.players.find(player => player.id === idA).x - stationaryPosition.x,
    state.players.find(player => player.id === idA).z - stationaryPosition.z
  );
  let stationaryContactReached = false;
  for (let tick = 0; tick < 24; tick++) {
    sequenceA++;
    const approachPromise = waitMessage(a, message =>
      message.type === 'snapshot' &&
      message.players.some(player => player.id === idA &&
        player.lastProcessedInputSequence === sequenceA)
    );
    a.send(JSON.stringify({
      type: 'input', sequence: sequenceA, forward: 1, strafe: 0, yaw: Math.PI / 2
    }));
    state = await approachPromise;
    const moving = state.players.find(player => player.id === idA);
    const stationary = state.players.find(player => player.id === idB);
    assert.deepEqual(
      { x: stationary.x, y: stationary.y, z: stationary.z },
      stationaryPosition,
      'contact resolution must never move the stationary peer'
    );
    const distance = Math.hypot(moving.x - stationary.x, moving.z - stationary.z);
    assert.ok(distance >= 0.6 - 0.002,
      'single-peer approach must not create overlapping authoritative footprints');
    if (stationaryPreviousDistance - distance < 0.001) stationaryContactTicks++;
    else stationaryContactTicks = 0;
    if (stationaryContactTicks >= 4) {
      stationaryContactReached = true;
      assert.ok(distance < 0.9,
        'moving peer should stall at contact with the stationary peer');
      break;
    }
    stationaryPreviousDistance = distance;
  }
  assert.equal(stationaryContactReached, true,
    'a moving WebSocket peer should reach and sustain contact with a stationary peer');
});


test('private Kestrel 1v1 sessions enforce a two-player roster, server combat, and forfeit scoring', async t => {
  const duelPort = port + 5000;
  const duelBase = 'http://127.0.0.1:' + duelPort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(duelPort) },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(duelBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'private duel authority server did not start');

  const sockets = await Promise.all(Array.from({ length: 3 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + duelPort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  const [host, friend, third] = sockets;
  t.after(() => { for (const socket of sockets) socket.close(); });

  const createdPromise = waitMessage(host, message => message.type === 'created');
  host.send(JSON.stringify({
    type: 'create', mapId: 'duel-yard', mode: 'duel-1v1'
  }));
  const created = await createdPromise;
  assert.equal(created.mode, 'duel-1v1');
  assert.equal(created.mapId, 'duel-yard');

  const joinedPromise = waitMessage(friend, message => message.type === 'joined');
  friend.send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'duel-yard', mode: 'duel-1v1'
  }));
  const joined = await joinedPromise;
  assert.equal(joined.sessionId, created.sessionId);
  assert.equal(joined.mode, 'duel-1v1');

  const waiting = await waitMessage(host, message =>
    message.type === 'snapshot' && message.mode === 'duel-1v1' &&
    message.players.length === 2 && message.round.phase === 'waiting' &&
    message.readyCount === 0
  );
  assert.equal(waiting.objective.phase, 'idle', 'elimination duel must not run the 5v5 relay objective');

  const oneReadyPromise = waitMessage(host, message =>
    message.type === 'snapshot' && message.round.phase === 'waiting' &&
    message.readyCount === 1
  );
  host.send(JSON.stringify({ type: 'ready' }));
  await oneReadyPromise;

  const prematureFirePromise = waitMessage(host, message =>
    message.type === 'error' && message.code === 'ROUND_NOT_LIVE'
  );
  host.send(JSON.stringify({ type: 'fire', sequence: 1 }));
  await prematureFirePromise;

  const firstCountdownPromise = waitMessage(host, message =>
    message.type === 'snapshot' && message.mode === 'duel-1v1' &&
    message.players.length === 2 && message.round.phase === 'countdown' &&
    message.readyCount === 2 && message.countdownReadyCount === 0 &&
    message.round.startsAt === null
  );
  friend.send(JSON.stringify({ type: 'ready' }));
  const firstCountdown = await firstCountdownPromise;
  assert.equal(firstCountdown.round.number, 1);

  const oneCountdownAckPromise = waitMessage(host, message =>
    message.type === 'snapshot' && message.round.phase === 'countdown' &&
    message.countdownReadyCount === 1 && message.round.startsAt === null
  );
  host.send(JSON.stringify({ type: 'countdown-ack', round: 1 }));
  await oneCountdownAckPromise;

  const countdownFirePromise = waitMessage(host, message =>
    message.type === 'error' && message.code === 'ROUND_NOT_LIVE'
  );
  host.send(JSON.stringify({ type: 'fire', sequence: 2 }));
  await countdownFirePromise;

  const spawnBeforeMovement = firstCountdown.players.find(player => player.id === created.playerId);
  const inputAckPromise = waitMessage(host, message =>
    message.type === 'snapshot' && message.players.some(player =>
      player.id === created.playerId && player.lastProcessedInputSequence === 1
    )
  );
  host.send(JSON.stringify({ type: 'input', sequence: 1, forward: 1, strafe: 0, yaw: 0 }));
  const movementLocked = await inputAckPromise;
  const shooterDuringCountdown = movementLocked.players.find(player => player.id === created.playerId);
  assert.deepEqual(
    [shooterDuringCountdown.x, shooterDuringCountdown.y, shooterDuringCountdown.z, shooterDuringCountdown.yaw],
    [spawnBeforeMovement.x, spawnBeforeMovement.y, spawnBeforeMovement.z, spawnBeforeMovement.yaw],
    'server must consume but not apply movement or aim input before live play'
  );

  const countdownStartPromise = waitMessage(host, message =>
    message.type === 'snapshot' && message.round.phase === 'countdown' &&
    message.countdownReadyCount === 2 && Number.isFinite(message.round.startsAt)
  );
  const peerArmedPromise = waitMessage(friend, message =>
    message.type === 'snapshot' && message.round.phase === 'countdown' &&
    message.countdownReadyCount === 2 && Number.isFinite(message.round.startsAt)
  );
  friend.send(JSON.stringify({ type: 'countdown-ack', round: 1 }));
  const [armedCountdown, peerArmed] = await Promise.all([countdownStartPromise, peerArmedPromise]);
  assert.equal(peerArmed.round.startsAt, armedCountdown.round.startsAt,
    'both clients must receive the identical authoritative start deadline');

  // The shared start deadline is three seconds out; allow an extra server tick
  // and runner scheduling delay beyond that fixed countdown.
  const livePromise = waitMessage(host, message =>
    message.type === 'snapshot' && message.mode === 'duel-1v1' &&
    message.players.length === 2 && message.round.phase === 'live' &&
    message.readyCount === 2,
    6000
  );
  const peerLivePromise = waitMessage(friend, message =>
    message.type === 'snapshot' && message.mode === 'duel-1v1' &&
    message.players.length === 2 && message.round.phase === 'live' &&
    message.readyCount === 2,
    6000
  );
  const [initial] = await Promise.all([livePromise, peerLivePromise]);
  assert.equal(initial.players.filter(player => player.team === 'attackers').length, 1);
  assert.equal(initial.players.filter(player => player.team === 'defenders').length, 1);

  const layout = JSON.parse(readFileSync(
    new URL('../maps/duel-yard/layout.json', import.meta.url), 'utf8'
  ));
  for (const player of initial.players) {
    const authoredSpawn = layout.spawnPoints.find(point => point.team === player.team);
    assert.ok(authoredSpawn, 'each duel team must have an authored arena spawn');
    assert.deepEqual([player.x, player.y, player.z],
      [authoredSpawn.x, authoredSpawn.y, authoredSpawn.z]);
    assert.equal(player.yaw, authoredSpawn.yaw, 'duel players must face each other from the duel arena');
    assert.deepEqual(stepDuelYardAuthority(
      { x: player.x, y: player.y, z: player.z },
      { forward: 0, strafe: 0, yaw: player.yaw }
    ), { x: player.x, y: player.y, z: player.z },
    'duel spawn must be grounded and blocker-free under the shared movement solver');
  }

  const shooter = initial.players.find(player => player.id === created.playerId);
  const target = initial.players.find(player => player.id !== created.playerId);
  const shotPromise = waitMessage(host, message =>
    message.type === 'shot-result' && message.sequence === 3 &&
    message.shooterId === created.playerId
  );
  host.send(JSON.stringify({ type: 'fire', sequence: 3 }));
  const shot = await shotPromise;
  assert.equal(shot.outcome, 'hit');
  assert.equal(shot.targetId, target.id);
  assert.equal(shot.damage, 34);
  assert.equal(shot.health, 66);

  const mismatchPromise = waitMessage(third, message =>
    message.type === 'error' && message.code === 'SESSION_MODE_MISMATCH'
  );
  third.send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'duel-yard',
    mode: 'competitive-5v5'
  }));
  await mismatchPromise;

  const fullPromise = waitMessage(third, message =>
    message.type === 'error' && message.code === 'SESSION_FULL'
  );
  third.send(JSON.stringify({
    type: 'join', sessionId: created.sessionId, mapId: 'duel-yard',
    mode: 'duel-1v1'
  }));
  await fullPromise;

  friend.close();
  const forfeitSnapshot = await waitMessage(host, message =>
    message.type === 'snapshot' && message.players.length === 1 &&
    message.round.phase === 'intermission'
  );
  assert.equal(forfeitSnapshot.round.roundWinner, 'alpha', 'the host owns the first stable squad slot');
  assert.equal(forfeitSnapshot.round.scoreAlpha, 1);
  assert.equal(forfeitSnapshot.round.scoreBravo, 0);
  assert.equal(forfeitSnapshot.round.resultReason, 'forfeit');
});


test('Kestrel live 5v5 restores Site A from an authored production spawn through the server movement solver', async t => {
  const routePort = port + 14000;
  const routeBase = 'http://127.0.0.1:' + routePort;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(routePort)
    },
    stdio: 'ignore'
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(routeBase + '/healthz');
      if (response.ok) { ready = true; break; }
    } catch {}
    await delay(50);
  }
  assert.equal(ready, true, 'production-spawn Kestrel authority server did not start');

  const clients = await Promise.all(Array.from({ length: 10 }, () =>
    new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + routePort + '/ws');
      socket.once('open', () => resolve(socket));
      socket.once('error', reject);
    })
  ));
  t.after(() => { for (const socket of clients) socket.close(); });

  const createdPromise = waitMessage(clients[0], message => message.type === 'created');
  clients[0].send(JSON.stringify({ type: 'create', mapId: 'kestrel-lock' }));
  const created = await createdPromise;
  for (let index = 1; index < clients.length; index++) {
    const joinedPromise = waitMessage(clients[index], message => message.type === 'joined');
    clients[index].send(JSON.stringify({
      type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
    }));
    await joinedPromise;
  }

  const firstLive = await readyKestrelRoster(clients, clients[0]);
  const actor = firstLive.players.find(player => player.id === created.playerId);
  assert.ok(actor, 'created production-spawn player must be present in the live roster');
  assert.equal(actor.team, 'attackers');
  const layout = JSON.parse(readFileSync(
    new URL('../maps/kestrel-lock/layout.json', import.meta.url), 'utf8'
  ));
  assert.deepEqual([actor.x, actor.y, actor.z], layout.teamSpawns.attackers[0],
    'the live integration must begin at the first authored production attacker spawn');

  const nodes = new Map(layout.nodes.map(node => [node.id, node]));
  const routeEdges = [
    ['attacker_spawn', 'central_entry'],
    ['central_entry', 'switch_court'],
    ['switch_court', 'site_a_court_entry'],
    ['site_a_court_entry', 'site_a']
  ];
  const targets = [];
  const spawnNode = nodes.get('attacker_spawn');
  assert.ok(spawnNode, 'authored attacker spawn route node must exist');
  targets.push({ x: spawnNode.x, y: spawnNode.elevationM, z: spawnNode.z });

  for (const [from, to] of routeEdges) {
    const edge = layout.edges.find(item => item.from === from && item.to === to);
    assert.ok(edge, 'missing production Site A edge ' + from + ' -> ' + to);
    for (const [x, y, z] of edge.waypoints ?? []) targets.push({ x, y, z });
    const destination = nodes.get(to);
    assert.ok(destination, 'missing route destination ' + to);
    targets.push({ x: destination.x, y: destination.elevationM, z: destination.z });
  }

  let latest = firstLive;
  let sequence = 0;
  async function submitInput(forward, yaw, interact = false) {
    const nextSequence = ++sequence;
    const acknowledgement = waitMessage(clients[0], message =>
      message.type === 'snapshot' &&
      message.players?.some(player =>
        player.id === created.playerId &&
        player.lastProcessedInputSequence === nextSequence
      ), 2500
    );
    clients[0].send(JSON.stringify({
      type: 'input',
      sequence: nextSequence,
      forward,
      strafe: 0,
      yaw,
      pitch: 0,
      interact
    }));
    latest = await acknowledgement;
    return latest.players.find(player => player.id === created.playerId);
  }

  for (const target of targets) {
    let position = latest.players.find(player => player.id === created.playerId);
    let remaining = Math.hypot(target.x - position.x, target.z - position.z);
    let stalledTicks = 0;
    const maxTicks = Math.ceil(remaining / (4 * (TICK_MS / 1000))) + 80;

    for (let tick = 0; tick < maxTicks && remaining > 0.45; tick++) {
      const previous = position;
      const yaw = Math.atan2(target.x - previous.x, -(target.z - previous.z));
      position = await submitInput(1, yaw, false);
      assert.ok(position?.alive, 'the route runner must stay alive during the live round');
      remaining = Math.hypot(target.x - position.x, target.z - position.z);
      const moved = Math.hypot(position.x - previous.x, position.z - previous.z);
      stalledTicks = moved < 1e-8 ? stalledTicks + 1 : 0;
      assert.ok(stalledTicks < 12,
        'authoritative player movement must not stall before ' +
        JSON.stringify(target) + '; current position=' +
        JSON.stringify({ x: position.x, y: position.y, z: position.z }));
    }

    assert.ok(remaining <= 0.45,
      'the live server must traverse each production route waypoint; target=' +
      JSON.stringify(target) + ', remaining=' + remaining.toFixed(2) + 'm');
    assert.ok(Math.abs(position.y - target.y) <= 0.65,
      'the live server must remain grounded at the authored route elevation');
  }

  const site = nodes.get('site_a');
  const reached = latest.players.find(player => player.id === created.playerId);
  assert.ok(Math.hypot(reached.x - site.x, reached.z - site.z) <= 0.45);
  assert.ok(Math.abs(reached.y - site.elevationM) <= 0.65,
    'the player must enter Site A at its authored floor elevation');

  for (let tick = 0; tick < 110 && latest.objective.phase !== 'active'; tick++) {
    await submitInput(0, 0, true);
  }
  assert.equal(latest.objective.phase, 'active',
    'a production-spawn player must be able to restore the relay after traversing the live route');
  assert.equal(latest.objective.siteId, 'site_a');
  assert.equal(latest.objective.result, null);
  assert.equal(latest.round.phase, 'live');
});

