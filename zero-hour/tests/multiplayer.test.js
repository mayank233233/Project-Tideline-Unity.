import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { MOVE_SPEED } from '../public/shared/movement.js';

const port = 19000 + Math.floor(Math.random() * 1000);
const base = 'http://127.0.0.1:' + port;

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
function waitMessage(socket, predicate, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message'));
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
function openSocket() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws');
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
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

  const a = await openSocket();
  const b = await openSocket();
  t.after(() => { a.close(); b.close(); });

  const createdPromise = waitMessage(a, m => m.type === 'created');
  a.send(JSON.stringify({ type: 'create' }));
  const created = await createdPromise;

  const joinedPromise = waitMessage(b, m => m.type === 'joined');
  b.send(JSON.stringify({ type: 'join', sessionId: created.sessionId }));
  await joinedPromise;

  const first = await waitMessage(a, m => m.type === 'snapshot' && m.players.length === 2);
  const before = first.players.find(p => p.id === created.playerId);

  const diagonalPromise = waitMessage(a, m => m.type === 'snapshot' && m.sequence > first.sequence);
  a.send(JSON.stringify({ type: 'input', sequence: 1, forward: 1, strafe: 1, yaw: 0 }));
  const diagonal = await diagonalPromise;
  const diagonalPlayer = diagonal.players.find(p => p.id === created.playerId);
  const diagonalDistance = Math.hypot(diagonalPlayer.x - before.x, diagonalPlayer.z - before.z);
  assert.ok(diagonalDistance <= MOVE_SPEED * 0.05 + 0.002, 'diagonal movement must not exceed straight-line tick speed');
  assert.ok(diagonalPlayer.x > before.x && diagonalPlayer.z < before.z, 'diagonal forward-right movement must match the Babylon camera coordinate system');

  const yawPromise = waitMessage(a, m => m.type === 'snapshot' && m.sequence > diagonal.sequence);
  a.send(JSON.stringify({ type: 'input', sequence: 2, forward: 0, strafe: 0, yaw: 2.5 }));
  const yawSnapshot = await yawPromise;
  assert.ok(Math.abs(yawSnapshot.players.find(p => p.id === created.playerId).yaw - 2.5) < 0.001, 'yaw must support angles beyond the previous ±1 radian limit');

  const forwardPromise = waitMessage(a, m => m.type === 'snapshot' && m.sequence > yawSnapshot.sequence);
  a.send(JSON.stringify({ type: 'input', sequence: 3, forward: 1, strafe: 0, yaw: 0 }));
  const moving = await forwardPromise;

  // A client that becomes background-throttled must not keep moving indefinitely.
  await delay(350);
  const stopped = await waitMessage(a, m => m.type === 'snapshot' && m.sequence > moving.sequence);
  const stable = await waitMessage(a, m => m.type === 'snapshot' && m.sequence > stopped.sequence);
  const stoppedPlayer = stopped.players.find(p => p.id === created.playerId);
  const stablePlayer = stable.players.find(p => p.id === created.playerId);
  assert.ok(stoppedPlayer.z < diagonalPlayer.z, 'forward movement must follow the negative-Z camera direction');
  assert.ok(Math.hypot(stablePlayer.x - stoppedPlayer.x, stablePlayer.z - stoppedPlayer.z) < 0.002,
    'movement input must expire when client updates stop');

  const invalidPromise = waitMessage(a, m => m.type === 'error' && m.code === 'UNKNOWN_MESSAGE');
  a.send(JSON.stringify({ type: 'set-position', x: 999, z: 999 }));
  await invalidPromise;

  const leftPromise = waitMessage(b, m => m.type === 'snapshot' && m.players.length === 1);
  a.close();
  const afterLeave = await leftPromise;
  assert.equal(afterLeave.players.length, 1, 'disconnect must remove player from snapshots');
});
