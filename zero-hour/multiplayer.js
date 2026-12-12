import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { stepMovement } from './public/shared/movement.js';
import { createKestrelMovementProfile } from './public/shared/kestrel-movement.js';
import { findKestrelContactRollbacks } from './public/shared/kestrel-player-contact.js';
import { KESTREL_WEAPON, resolveKestrelShot } from './public/shared/kestrel-combat.js';
import {
  createKestrelRoundState,
  advanceKestrelRound,
  finishKestrelRound
} from './public/shared/kestrel-rounds.js';
import {
  createKestrelDuelRoundState,
  advanceKestrelDuelRound,
  finishKestrelDuelRound
} from './public/shared/kestrel-duel-rounds.js';
import {
  KESTREL_OBJECTIVE_RULES,
  createKestrelObjectiveState,
  advanceKestrelObjective
} from './public/shared/kestrel-objectives.js';
import { consumeRateLimit } from './public/shared/rate-limit.js';
import { isBackpressured, wouldExceedBufferedLimit, MAX_BUFFERED_BYTES } from './public/shared/network-limits.js';

export { isBackpressured, wouldExceedBufferedLimit, MAX_BUFFERED_BYTES };

export const TICK_MS = 50;

// Load and validate generated Kestrel collision payloads once at server startup.
// Training-range sessions retain the legacy movement profile.
const KESTREL_LAYOUT = JSON.parse(readFileSync(
  new URL('./maps/kestrel-lock/layout.json', import.meta.url), 'utf8'
));
const KESTREL_OBJECTIVE_SITES = Object.freeze(['site_a', 'site_b'].map(id => {
  const site = KESTREL_LAYOUT.sites.find(entry => entry.id === id);
  const node = KESTREL_LAYOUT.nodes.find(entry => entry.id === id);
  if (!site || !node ||
      ![node.x, node.elevationM, node.z].every(Number.isFinite)) {
    throw new TypeError('Kestrel objective layout must define finite authored coordinates for ' + id);
  }
  return Object.freeze({ id, x: node.x, y: node.elevationM, z: node.z });
}));
const KESTREL_TEAM_NAMES = Object.freeze(['attackers', 'defenders']);
const AUTHORED_KESTREL_SPAWNS = Object.freeze(KESTREL_TEAM_NAMES.flatMap(team => {
  const points = KESTREL_LAYOUT.teamSpawns?.[team];
  if (!Array.isArray(points) || points.length !== 5 || points.some(point =>
    !Array.isArray(point) || point.length !== 3 ||
    point.some(value => typeof value !== 'number' || !Number.isFinite(value))
  )) throw new TypeError('Kestrel layout must define five finite XYZ spawn points for ' + team);
  return points.map(([x, y, z]) => Object.freeze({ team, x, y, z }));
}));
const TEST_KESTREL_SPAWNS = process.env.NODE_ENV === 'test' &&
    process.env.ZERO_HOUR_TEST_CONTACT === '1'
    ? [
      Object.freeze({ team: 'attackers', x: 79, y: 0, z: 60 }),
      Object.freeze({ team: 'defenders', x: 81, y: 0, z: 60 })
    ]
    : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_COMBAT === '1'
      ? [
        Object.freeze({ team: 'attackers', x: 80, y: 0, z: 60 }),
        Object.freeze({ team: 'defenders', x: 80, y: 0, z: 50 })
      ]
      : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_NATURAL_COUNTER_SITE_A === '1'
        ? [
          Object.freeze({ team: 'attackers', x: 126, y: 1, z: 23 }),
          ...[[5, 0, 55], [7, 0, 55], [9, 0, 55], [11, 0, 55]].map(([x, y, z]) =>
            Object.freeze({ team: 'attackers', x, y, z })
          ),
          Object.freeze({ team: 'defenders', x: 137, y: 1, z: 25.55 }),
          ...[[149.5, 0, 58], [152, 0, 58], [154.5, 0, 58], [150.75, 0, 64]].map(([x, y, z]) =>
            Object.freeze({ team: 'defenders', x, y, z })
          )
        ]
        : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_NATURAL_COUNTER_SITE_B === '1'
          ? [
            Object.freeze({ team: 'attackers', x: 123, y: 2, z: 98 }),
            ...[109, 110, 111, 112].map((x, index) =>
              Object.freeze({ team: 'attackers', x, y: 2, z: index % 2 === 0 ? 96 : 100 })
            ),
            ...[130, 132, 134, 136, 138].map(x =>
              Object.freeze({ team: 'defenders', x, y: 2, z: 98 })
            )
          ]
          : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_OBJECTIVE_SITE_B_DISARM === '1'
            ? [
              ...[[5, 0, 55], [7, 0, 55], [9, 0, 55], [11, 0, 55], [13, 0, 55]].map(([x, y, z]) =>
                Object.freeze({ team: 'attackers', x, y, z })
              ),
              ...[120, 121.5, 123, 124.5, 126].map(x =>
                Object.freeze({ team: 'defenders', x, y: 2, z: 98 })
              )
            ]
            : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_OBJECTIVE_SITE_B === '1'
              ? [
                ...[120, 121.5, 123, 124.5, 126].map(x =>
                  Object.freeze({ team: 'attackers', x, y: 2, z: 98 })
                ),
                ...[[149.5, 0, 58], [152, 0, 58], [154.5, 0, 58], [150.75, 0, 64], [153.25, 0, 64]].map(([x, y, z]) =>
                  Object.freeze({ team: 'defenders', x, y, z })
                )
              ]
              : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_OBJECTIVE_DISARM === '1'
                ? [
                  ...[70, 72, 74, 76, 78].map(x =>
                    Object.freeze({ team: 'attackers', x, y: 0, z: 60 })
                  ),
                  Object.freeze({ team: 'defenders', x: 126, y: 1, z: 23 }),
                  ...[[149.5, 0, 58], [152, 0, 58], [154.5, 0, 58], [150.75, 0, 64]].map(([x, y, z]) =>
                    Object.freeze({ team: 'defenders', x, y, z })
                  )
                ]
                : process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_OBJECTIVE === '1'
                  ? [
                    Object.freeze({ team: 'attackers', x: 126, y: 1, z: 23 }),
                    ...[[5, 0, 55], [7, 0, 55], [9, 0, 55], [11, 0, 55]].map(([x, y, z]) =>
                      Object.freeze({ team: 'attackers', x, y, z })
                    ),
                    ...[120, 121.5, 123, 124.5, 126].map(x =>
                      Object.freeze({ team: 'defenders', x, y: 2, z: 98 })
                    )
                  ]
                  : null;
const KESTREL_SPAWNS = Object.freeze(TEST_KESTREL_SPAWNS ?? AUTHORED_KESTREL_SPAWNS);
export const KESTREL_MAX_PLAYERS = KESTREL_SPAWNS.length;

const KESTREL_COLLISION_DATA = JSON.parse(readFileSync(
  new URL('./public/assets/kestrel/kestrel_lock_collision.json', import.meta.url), 'utf8'
));
const KESTREL_BLOCKERS = JSON.parse(readFileSync(
  new URL('./public/assets/kestrel/kestrel_lock_blockers.json', import.meta.url), 'utf8'
));
const KESTREL_MOVEMENT_PROFILE = createKestrelMovementProfile(
  KESTREL_COLLISION_DATA,
  KESTREL_BLOCKERS
);
const DUEL_YARD_LAYOUT = JSON.parse(readFileSync(
  new URL('./maps/duel-yard/layout.json', import.meta.url), 'utf8'
));
const DUEL_YARD_SPAWNS = Object.freeze((() => {
  const points = DUEL_YARD_LAYOUT.spawnPoints;
  if (!Array.isArray(points) || points.length !== 2 ||
      points[0]?.team !== 'attackers' || points[1]?.team !== 'defenders' ||
      points.some(point => ![point.x, point.y, point.z, point.yaw].every(Number.isFinite) ||
        point.yaw < -Math.PI || point.yaw > Math.PI)) {
    throw new TypeError('Duel Yard layout must define two finite opposing spawn points');
  }
  if (Math.hypot(points[0].x - points[1].x, points[0].z - points[1].z) < 8) {
    throw new TypeError('Duel Yard spawn positions must have a safe separation');
  }
  return points.map(({ team, x, y, z, yaw }) => Object.freeze({ team, x, y, z, yaw }));
})());
const DUEL_YARD_COLLISION_DATA = JSON.parse(readFileSync(
  new URL('./public/assets/duel-yard/duel_yard_collision.json', import.meta.url), 'utf8'
));
const DUEL_YARD_BLOCKERS = JSON.parse(readFileSync(
  new URL('./public/assets/duel-yard/duel_yard_blockers.json', import.meta.url), 'utf8'
));
const DUEL_YARD_MOVEMENT_PROFILE = createKestrelMovementProfile(
  DUEL_YARD_COLLISION_DATA, DUEL_YARD_BLOCKERS
);

export function stepKestrelAuthority(position, command) {
  return KESTREL_MOVEMENT_PROFILE.step(position, command, TICK_MS / 1000);
}

export function stepDuelYardAuthority(position, command) {
  return DUEL_YARD_MOVEMENT_PROFILE.step(position, command, TICK_MS / 1000);
}

function isThreeDimensionalMap(mapId) {
  return mapId === 'kestrel-lock' || mapId === 'duel-yard';
}

export const MAX_SERVER_CATCHUP_TICKS = 4;
export const MAX_PLAYERS = 4;
export const MAX_CONNECTIONS = 64;
export const MAX_SESSIONS = 16;
export const MAX_MESSAGE_BYTES = 2048;
export const MAX_MESSAGES_PER_SECOND = 30;
export const MAX_PENDING_INPUTS = 128;
export const INPUT_MAX_AGE_MS = 250;
export const UNJOINED_CONNECTION_TIMEOUT_MS = 10000;
export const HEARTBEAT_INTERVAL_MS = 30000;
const SPAWN_X_POSITIONS = Object.freeze([-2.25, -0.75, 0.75, 2.25]);
const sessions = new Map();
const TRACE_WS = process.env.ZERO_HOUR_TRACE_WS === '1';

function traceWebSocket(...parts) {
  if (TRACE_WS) console.log('[ZERO HOUR WS]', ...parts);
}

function finiteAxis(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= -1 && value <= 1;
}

function finiteYaw(value) {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= -Math.PI && value <= Math.PI;
}

function finitePitch(value) {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= -(Math.PI / 2 - 0.05) && value <= Math.PI / 2 - 0.05;
}

function chooseKestrelDuelSpawnSlot(session) {
  for (let slot = 0; slot < 2; slot++) {
    if (!session.spawnSlots.has(slot)) return slot;
  }
  return -1;
}

function chooseKestrelSpawnSlot(session) {
  const counts = { attackers: 0, defenders: 0 };
  for (const player of session.players.values()) {
    if (player.team === 'attackers' || player.team === 'defenders') counts[player.team]++;
  }
  const preferred = counts.attackers <= counts.defenders
    ? ['attackers', 'defenders']
    : ['defenders', 'attackers'];
  for (const team of preferred) {
    const slot = KESTREL_SPAWNS.findIndex((spawn, index) =>
      spawn.team === team && !session.spawnSlots.has(index)
    );
    if (slot >= 0) return slot;
  }
  return -1;
}

export function heartbeatAction(client) {
  if (!client || client.readyState !== WebSocket.OPEN) return 'skip';
  if (client.isAlive === false) return 'terminate';
  client.isAlive = false;
  return 'ping';
}

export function isUnjoinedConnectionExpired(player, now, timeoutMs = UNJOINED_CONNECTION_TIMEOUT_MS) {
  return Boolean(
    player && !player.session &&
    Number.isFinite(player.connectedAt) &&
    Number.isFinite(now) &&
    Number.isFinite(timeoutMs) && timeoutMs >= 0 &&
    now >= player.connectedAt &&
    now - player.connectedAt >= timeoutMs
  );
}

export function planServerTickCatchUp(
  now,
  nextTickAt,
  tickMs = TICK_MS,
  maxCatchUpTicks = MAX_SERVER_CATCHUP_TICKS
) {
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(nextTickAt) ||
    !Number.isFinite(tickMs) || tickMs <= 0 ||
    !Number.isSafeInteger(maxCatchUpTicks) || maxCatchUpTicks < 1
  ) {
    throw new RangeError('invalid server tick scheduling parameters');
  }

  if (now < nextTickAt) {
    return { steps: 0, skippedTicks: 0, elapsedTicks: 0, nextTickAt };
  }

  const elapsedTicks = Math.floor((now - nextTickAt) / tickMs) + 1;
  const steps = Math.min(elapsedTicks, maxCatchUpTicks);
  return {
    steps,
    skippedTicks: elapsedTicks - steps,
    elapsedTicks,
    nextTickAt: nextTickAt + elapsedTicks * tickMs
  };
}

export function discardExpiredInputPrefix(inputQueue, now, maxAgeMs = INPUT_MAX_AGE_MS) {
  if (
    !Array.isArray(inputQueue) ||
    !Number.isFinite(now) ||
    !Number.isFinite(maxAgeMs) || maxAgeMs < 0
  ) {
    throw new RangeError('invalid input-queue expiry parameters');
  }

  let discardedCount = 0;
  let lastProcessedSequence = null;
  while (inputQueue.length > 0) {
    const command = inputQueue[0];
    if (
      !command ||
      !Number.isSafeInteger(command.sequence) ||
      !Number.isFinite(command.receivedAt)
    ) {
      throw new TypeError('input queue contains a malformed command');
    }
    if (now - command.receivedAt <= maxAgeMs) break;
    inputQueue.shift();
    discardedCount++;
    lastProcessedSequence = command.sequence;
  }
  return { discardedCount, lastProcessedSequence };
}

export function isAllowedWebSocketOrigin(origin, host) {
  // Origin-less clients are allowed for local Node integration and trusted tools.
  if (origin === undefined || origin === null || origin === '') return true;
  if (typeof origin !== 'string' || typeof host !== 'string' || !host) return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username === '' && parsed.password === '' &&
      parsed.pathname === '/' && parsed.search === '' && parsed.hash === '' &&
      parsed.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function send(socket, payload) {
  if (socket.readyState !== WebSocket.OPEN) return false;
  let serialized;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    socket.close(1011, 'Serialization failed');
    return false;
  }
  if (typeof serialized !== 'string' ||
      wouldExceedBufferedLimit(socket.bufferedAmount, Buffer.byteLength(serialized, 'utf8'))) {
    socket.close(1013, 'Slow client');
    return false;
  }
  try {
    socket.send(serialized);
    return true;
  } catch {
    socket.close(1011, 'Send failed');
    return false;
  }
}

function snapshot(session) {
  return {
    type: 'snapshot',
    sessionId: session.code,
    sequence: session.sequence,
    serverTime: Math.floor(performance.now()),
    mapId: session.mapId,
    ...(isThreeDimensionalMap(session.mapId)
      ? {
        mode: session.mode,
        round: session.round,
        objective: session.objective,
        ...(isCompetitiveKestrelSession(session)
          ? {
            readyCount: Array.from(session.players.values()).filter(player => player.kestrelReady).length,
            countdownReadyCount: session.round.phase === 'countdown'
              ? Array.from(session.players.values()).filter(player =>
                player.kestrelCountdownAckRound === session.round.number
              ).length
              : 0
          }
          : {}),
        ...(isKestrelDuelSession(session)
          ? {
            readyCount: Array.from(session.players.values()).filter(player => player.duelReady).length,
            countdownReadyCount: session.round.phase === 'countdown'
              ? Array.from(session.players.values()).filter(player =>
                player.duelCountdownAckRound === session.round.number
              ).length
              : 0
          }
          : {})
      }
      : {}),
    players: Array.from(session.players.values(), player => ({
      id: player.id,
      x: player.x,
      ...(isThreeDimensionalMap(session.mapId) ? { y: player.y, team: player.team, health: player.health, alive: player.alive } : {}),
      z: player.z,
      yaw: player.yaw,
      lastProcessedInputSequence: player.lastProcessedInputSequence
    }))
  };
}

function isCompetitiveKestrelSession(session) {
  return Boolean(
    session && session.mapId === 'kestrel-lock' && session.mode === 'competitive-5v5' &&
    session.maxPlayers === 10 &&
    !(process.env.NODE_ENV === 'test' && process.env.ZERO_HOUR_TEST_DISABLE_ROUNDS === '1')
  );
}

function isKestrelDuelSession(session) {
  return Boolean(session && session.mapId === 'duel-yard' &&
    session.mode === 'duel-1v1' && session.maxPlayers === 2);
}

function isKestrelMatchSession(session) {
  return isCompetitiveKestrelSession(session) || isKestrelDuelSession(session);
}

function removePlayer(player) {
  const session = player.session;
  if (!session || !session.players.has(player.id)) return;
  const departingSquad = player.squad;
  session.players.delete(player.id);
  if (Number.isSafeInteger(player.spawnSlot)) session.spawnSlots.delete(player.spawnSlot);
  player.spawnSlot = null;
  player.team = null;
  player.squad = null;
  player.interactUntil = 0;
  player.session = null;
  if (session.players.size === 0) {
    sessions.delete(session.code);
    return;
  }
  if (isKestrelDuelSession(session) &&
      ['countdown', 'live'].includes(session.round.phase)) {
    const remaining = Array.from(session.players.values())[0];
    session.round = finishKestrelDuelRound(
      session.round,
      Array.from(session.players.values()),
      performance.now(),
      'forfeit',
      remaining?.squad ?? null
    );
  } else if (isCompetitiveKestrelSession(session) &&
      ['countdown', 'live'].includes(session.round.phase) &&
      session.players.size < session.maxPlayers) {
    session.round = finishKestrelRound(
      session.round,
      Array.from(session.players.values()),
      performance.now(),
      'forfeit',
      departingSquad === 'alpha' ? 'bravo' : 'alpha'
    );
  }
  for (const peer of session.players.values()) {
    send(peer.socket, { type: 'player-left', id: player.id });
  }
}

export function attachMultiplayer(server) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false
  });

  server.on('upgrade', (request, socket, head) => {
    traceWebSocket(
      'upgrade-request',
      request.url,
      'host=' + request.headers.host,
      'origin=' + (request.headers.origin || '<none>')
    );

    let pathname;
    try {
      pathname = new URL(request.url, 'http://localhost').pathname;
    } catch {
      traceWebSocket('reject-malformed-url');
      socket.destroy();
      return;
    }
    if (pathname !== '/ws') {
      traceWebSocket('reject-path', pathname);
      socket.destroy();
      return;
    }
    if (!isAllowedWebSocketOrigin(request.headers.origin, request.headers.host)) {
      traceWebSocket('reject-origin');
      socket.end(
        'HTTP/1.1 403 Forbidden\r\n' +
        'Connection: close\r\n' +
        'Content-Length: 0\r\n\r\n'
      );
      return;
    }
    if (wss.clients.size >= MAX_CONNECTIONS) {
      traceWebSocket('reject-connection-capacity');
      socket.end(
        'HTTP/1.1 503 Service Unavailable\r\n' +
        'Connection: close\r\n' +
        'Retry-After: 5\r\n' +
        'Content-Length: 0\r\n\r\n'
      );
      return;
    }

    traceWebSocket('upgrade-accepted');
    wss.handleUpgrade(request, socket, head, client => {
      traceWebSocket('connection-established');
      wss.emit('connection', client, request);
    });
  });

  function join(player, session) {
    const slot = session.mapId === 'duel-yard'
      ? chooseKestrelDuelSpawnSlot(session)
      : session.mapId === 'kestrel-lock'
        ? chooseKestrelSpawnSlot(session)
        : SPAWN_X_POSITIONS.findIndex((_, index) => !session.spawnSlots.has(index));
    if (slot < 0) return false;

    clearTimeout(player.connectionTimeout);
    session.spawnSlots.add(slot);
    player.spawnSlot = slot;
    player.session = session;
    if (isThreeDimensionalMap(session.mapId)) {
      player.health = 100;
      player.alive = true;
      player.pitch = 0;
      player.lastFireSequence = 0;
      player.lastFireAt = Number.NEGATIVE_INFINITY;
      player.interactUntil = 0;
      if (isKestrelDuelSession(session)) {
        player.squad = slot === 0 ? 'alpha' : 'bravo';
        player.team = session.round?.sidesSwapped
          ? (player.squad === 'alpha' ? 'defenders' : 'attackers')
          : (player.squad === 'alpha' ? 'attackers' : 'defenders');
        const spawn = DUEL_YARD_SPAWNS.find(point => point.team === player.team);
        player.x = spawn.x;
        player.y = spawn.y;
        player.z = spawn.z;
      } else {
        const spawn = KESTREL_SPAWNS[slot];
        const alphaTeam = session.round?.sidesSwapped ? 'defenders' : 'attackers';
        player.team = spawn.team;
        player.squad = spawn.team === alphaTeam ? 'alpha' : 'bravo';
        player.x = spawn.x;
        player.y = spawn.y;
        player.z = spawn.z;
      }
      player.yaw = isKestrelDuelSession(session)
        ? DUEL_YARD_SPAWNS.find(point => point.team === player.team).yaw
        : Math.PI;
    } else {
      player.team = null;
      player.squad = null;
      player.x = SPAWN_X_POSITIONS[slot];
      player.y = undefined;
      player.z = 4;
    }
    session.players.set(player.id, player);
    for (const peer of session.players.values()) {
      if (peer !== player) send(peer.socket, { type: 'player-joined', id: player.id });
    }
    return true;
  }

  wss.on('connection', socket => {
    traceWebSocket('connection-handler-started');
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('close', (closeCode, reason) => {
      traceWebSocket('socket-closed', 'code=' + closeCode, 'reason=' + reason.toString());
    });

    const connectedAt = performance.now();
    const player = {
      id: randomBytes(8).toString('hex'),
      socket,
      session: null,
      x: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      team: null,
      health: 100,
      alive: true,
      duelReady: false,
      kestrelReady: false,
      kestrelCountdownAckRound: null,
      duelCountdownAckRound: null,
      lastFireSequence: 0,
      lastFireAt: Number.NEGATIVE_INFINITY,
      interactUntil: 0,
      inputQueue: [],
      spawnSlot: null,
      lastReceivedInputSequence: 0,
      lastProcessedInputSequence: 0,
      connectedAt,
      rateLimit: { tokens: MAX_MESSAGES_PER_SECOND, updatedAt: connectedAt },
      connectionTimeout: null
    };
    socket.playerState = player;

    player.connectionTimeout = setTimeout(() => {
      if (!isUnjoinedConnectionExpired(player, performance.now())) return;
      send(socket, { type: 'error', code: 'SESSION_REQUEST_TIMEOUT' });
      socket.close(1008, 'Session request timed out');
    }, UNJOINED_CONNECTION_TIMEOUT_MS);
    player.connectionTimeout.unref();

    socket.on('message', raw => {
      if (raw.length > MAX_MESSAGE_BYTES) {
        socket.close(1009, 'Message too large');
        return;
      }
      const now = performance.now();
      if (!consumeRateLimit(player.rateLimit, now, MAX_MESSAGES_PER_SECOND, 1000)) {
        socket.close(1008, 'Rate limit exceeded');
        return;
      }

      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        traceWebSocket('invalid-json');
        socket.close(1007, 'Invalid JSON');
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        traceWebSocket('invalid-message-shape');
        socket.close(1008, 'Invalid message');
        return;
      }

      traceWebSocket('message-received', 'type=' + String(message.type || '<missing>'));

      if (message.type === 'create') {
        const mapId = message.mapId === undefined ? 'training-range' : message.mapId;
        const hasMode = Object.hasOwn(message, 'mode');
        const defaultMode = mapId === 'kestrel-lock' ? 'competitive-5v5'
          : mapId === 'duel-yard' ? 'duel-1v1' : 'training-range';
        const mode = hasMode ? message.mode : defaultMode;
        const validMode = (mapId === 'training-range' && mode === 'training-range') ||
          (mapId === 'kestrel-lock' && mode === 'competitive-5v5') ||
          (mapId === 'duel-yard' && mode === 'duel-1v1');
        if (
          player.session ||
          !['training-range', 'kestrel-lock', 'duel-yard'].includes(mapId) ||
          !validMode ||
          (message.mapId === undefined && hasMode) ||
          Object.keys(message).length !== (message.mapId === undefined ? 1 : 2) + (hasMode ? 1 : 0)
        ) {
          send(socket, { type: 'error', code: 'INVALID_CREATE' });
          return;
        }
        if (sessions.size >= MAX_SESSIONS) {
          send(socket, { type: 'error', code: 'SESSION_LIMIT' });
          return;
        }

        let sessionCode;
        do {
          sessionCode = randomBytes(6).toString('hex').toUpperCase();
        } while (sessions.has(sessionCode));
        const maxPlayers = mode === 'duel-1v1'
          ? 2
          : (mapId === 'kestrel-lock' ? KESTREL_MAX_PLAYERS : MAX_PLAYERS);
        const session = {
          code: sessionCode, mapId, mode, maxPlayers,
          players: new Map(), spawnSlots: new Set(), sequence: 0,
          round: isThreeDimensionalMap(mapId)
            ? (mode === 'duel-1v1' ? createKestrelDuelRoundState() : createKestrelRoundState())
            : null,
          objective: isThreeDimensionalMap(mapId) ? createKestrelObjectiveState() : null
        };
        sessions.set(sessionCode, session);
        join(player, session);
        send(socket, {
          type: 'created', sessionId: sessionCode, playerId: player.id, mapId,
          ...(isThreeDimensionalMap(mapId) ? { mode } : {})
        });
        return;
      }

      if (message.type === 'join') {
        const hasMode = Object.hasOwn(message, 'mode');
        if (
          player.session ||
          typeof message.sessionId !== 'string' ||
          !/^[A-F0-9]{12}$/.test(message.sessionId) ||
          !['training-range', 'kestrel-lock', 'duel-yard'].includes(message.mapId) ||
          Object.keys(message).length !== 3 + (hasMode ? 1 : 0)
        ) {
          send(socket, { type: 'error', code: 'INVALID_JOIN' });
          return;
        }
        const session = sessions.get(message.sessionId);
        if (!session) {
          send(socket, { type: 'error', code: 'SESSION_NOT_FOUND' });
          return;
        }
        if (message.mapId !== session.mapId) {
          send(socket, { type: 'error', code: 'SESSION_MAP_MISMATCH' });
          return;
        }
        const defaultJoinMode = session.mapId === 'kestrel-lock' ? 'competitive-5v5'
          : session.mapId === 'duel-yard' ? 'duel-1v1' : 'training-range';
        const requestedMode = hasMode ? message.mode : defaultJoinMode;
        if (!['training-range', 'competitive-5v5', 'duel-1v1'].includes(requestedMode) ||
            requestedMode !== session.mode) {
          send(socket, { type: 'error', code: 'SESSION_MODE_MISMATCH' });
          return;
        }
        if (session.players.size >= session.maxPlayers) {
          send(socket, { type: 'error', code: 'SESSION_FULL' });
          return;
        }
        join(player, session);
        send(socket, {
          type: 'joined', sessionId: session.code, playerId: player.id, mapId: session.mapId,
          ...(isThreeDimensionalMap(session.mapId) ? { mode: session.mode } : {})
        });
        return;
      }

      if (message.type === 'ready') {
        const session = player.session;
        const inReadyPhase = session && ['waiting', 'intermission'].includes(session.round?.phase);
        const validDuelReady = isKestrelDuelSession(session) && inReadyPhase;
        const validKestrelReady = isCompetitiveKestrelSession(session) && inReadyPhase;
        if (Object.keys(message).length !== 1 || (!validDuelReady && !validKestrelReady)) {
          send(socket, { type: 'error', code: 'INVALID_READY' });
          return;
        }
        if (validDuelReady) player.duelReady = true;
        else player.kestrelReady = true;
        return;
      }

      if (message.type === 'countdown-ack') {
        const session = player.session;
        const isDuelCountdown = isKestrelDuelSession(session);
        const isKestrelCountdown = isCompetitiveKestrelSession(session);
        if (
          Object.keys(message).length !== 2 ||
          (!isDuelCountdown && !isKestrelCountdown) ||
          session.round.phase !== 'countdown' ||
          !Number.isSafeInteger(message.round) ||
          message.round !== session.round.number
        ) {
          send(socket, { type: 'error', code: 'INVALID_COUNTDOWN_ACK' });
          return;
        }
        if (isDuelCountdown) player.duelCountdownAckRound = message.round;
        else player.kestrelCountdownAckRound = message.round;
        return;
      }

      if (message.type === 'fire') {
        if (
          !player.session || !isThreeDimensionalMap(player.session.mapId) ||
          !Number.isSafeInteger(message.sequence) || message.sequence < 1 ||
          Object.keys(message).length !== 2
        ) {
          send(socket, { type: 'error', code: 'INVALID_FIRE' });
          return;
        }
        if (message.sequence !== player.lastFireSequence + 1) {
          send(socket, {
            type: 'error',
            code: 'INVALID_FIRE_SEQUENCE',
            expectedSequence: player.lastFireSequence + 1
          });
          return;
        }
        player.lastFireSequence = message.sequence;
        if (isKestrelMatchSession(player.session) &&
            player.session.round.phase !== 'live') {
          send(socket, { type: 'error', code: 'ROUND_NOT_LIVE' });
          return;
        }
        if (!player.alive) {
          send(socket, { type: 'error', code: 'PLAYER_ELIMINATED' });
          return;
        }
        if (now - player.lastFireAt < KESTREL_WEAPON.cooldownMs) {
          send(socket, { type: 'error', code: 'FIRE_COOLDOWN' });
          return;
        }
        player.lastFireAt = now;

        const session = player.session;
        const shot = resolveKestrelShot(
          player,
          Array.from(session.players.values()),
          session.mapId === 'duel-yard' ? DUEL_YARD_BLOCKERS : KESTREL_BLOCKERS
        );
        let target = null;
        let damage = 0;
        if (shot.outcome === 'hit') {
          target = session.players.get(shot.targetId) ?? null;
          if (target && target.alive) {
            damage = KESTREL_WEAPON.damage;
            target.health = Math.max(0, target.health - damage);
            target.alive = target.health > 0;
          } else {
            target = null;
          }
        }
        const result = {
          type: 'shot-result',
          sessionId: session.code,
          sequence: message.sequence,
          shooterId: player.id,
          outcome: target ? 'hit' : (shot.outcome === 'hit' ? 'miss' : shot.outcome),
          targetId: target ? target.id : null,
          damage,
          health: target ? target.health : null,
          eliminated: Boolean(target && !target.alive)
        };
        for (const peer of session.players.values()) send(peer.socket, result);
        return;
      }

      if (message.type === 'input') {
        const hasPitch = Object.hasOwn(message, 'pitch');
        const hasInteract = Object.hasOwn(message, 'interact');
        if (
          !player.session ||
          !Number.isSafeInteger(message.sequence) ||
          !finiteAxis(message.forward) ||
          !finiteAxis(message.strafe) ||
          !finiteYaw(message.yaw) ||
          (hasPitch && !finitePitch(message.pitch)) ||
          (hasInteract && (
            player.session.mapId !== 'kestrel-lock' || typeof message.interact !== 'boolean'
          )) ||
          Object.keys(message).length !== 5 + (hasPitch ? 1 : 0) + (hasInteract ? 1 : 0)
        ) {
          send(socket, { type: 'error', code: 'INVALID_INPUT' });
          return;
        }
        if (message.sequence !== player.lastReceivedInputSequence + 1) {
          send(socket, {
            type: 'error',
            code: 'INVALID_INPUT_SEQUENCE',
            expectedSequence: player.lastReceivedInputSequence + 1
          });
          return;
        }
        if (player.inputQueue.length >= MAX_PENDING_INPUTS) {
          send(socket, { type: 'error', code: 'INPUT_QUEUE_FULL' });
          socket.close(1008, 'Input queue full');
          return;
        }
        player.lastReceivedInputSequence = message.sequence;
        player.inputQueue.push({
          sequence: message.sequence,
          forward: message.forward,
          strafe: message.strafe,
          yaw: message.yaw,
          pitch: hasPitch ? message.pitch : player.pitch,
          interact: hasInteract && message.interact,
          receivedAt: now
        });
        return;
      }

      send(socket, { type: 'error', code: 'UNKNOWN_MESSAGE' });
    });

    socket.on('close', () => {
      clearTimeout(player.connectionTimeout);
      removePlayer(player);
    });
    socket.on('error', () => {
      clearTimeout(player.connectionTimeout);
      removePlayer(player);
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const action = heartbeatAction(client);
      if (action === 'terminate') client.terminate();
      else if (action === 'ping') client.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();

  let nextTickAt = performance.now() + TICK_MS;
  let timer;
  function runScheduledTicks() {
    const now = performance.now();
    const schedule = planServerTickCatchUp(
      now,
      nextTickAt,
      TICK_MS,
      MAX_SERVER_CATCHUP_TICKS
    );

    if (schedule.steps > 0) {
      for (const session of sessions.values()) {
        // Discard stale FIFO prefixes before applying any catch-up ticks.
        for (const player of session.players.values()) {
          const expired = discardExpiredInputPrefix(player.inputQueue, now);
          if (expired.lastProcessedSequence !== null) {
            player.lastProcessedInputSequence = expired.lastProcessedSequence;
          }
        }

        // Resolve player-player body contact after every fixed tick, not once
        // after a multi-tick catch-up. Roll back only movers that created a
        // new overlap; a stationary player does not get displaced by a peer.
        for (let tick = 0; tick < schedule.steps; tick++) {
          const previous = new Map(Array.from(session.players.values(), player => [
            player.id, { x: player.x, y: player.y, z: player.z }
          ]));
          for (const player of session.players.values()) {
            const command = player.inputQueue.shift();
            if (!command) continue;
            player.lastProcessedInputSequence = command.sequence;
            if (now - command.receivedAt > INPUT_MAX_AGE_MS) continue;
            if (!player.alive) {
              player.interactUntil = 0;
              continue;
            }
            if (isKestrelMatchSession(session) && session.round.phase !== 'live') {
              player.interactUntil = 0;
              continue;
            }
            player.interactUntil = isCompetitiveKestrelSession(session) && command.interact
              ? command.receivedAt + KESTREL_OBJECTIVE_RULES.interactionFreshnessMs
              : 0;
            player.yaw = command.yaw;
            if (isThreeDimensionalMap(session.mapId)) player.pitch = command.pitch;

            const next = isThreeDimensionalMap(session.mapId)
              ? (session.mapId === 'duel-yard'
                ? stepDuelYardAuthority({ x: player.x, y: player.y, z: player.z }, command)
                : stepKestrelAuthority({ x: player.x, y: player.y, z: player.z }, command))
              : stepMovement(
                { x: player.x, z: player.z },
                command,
                command.yaw,
                TICK_MS / 1000
              );
            if (!next) continue;
            player.x = next.x;
            if (isThreeDimensionalMap(session.mapId)) player.y = next.y;
            player.z = next.z;
          }

          if (isThreeDimensionalMap(session.mapId)) {
            const rollbacks = findKestrelContactRollbacks(
              Array.from(session.players.values()).filter(player => player.alive),
              previous
            );
            for (const rollback of rollbacks) {
              const player = session.players.get(rollback.id);
              if (!player) continue;
              player.x = rollback.x;
              player.y = rollback.y;
              player.z = rollback.z;
            }
          }
        }

        if (isKestrelDuelSession(session)) {
          const players = Array.from(session.players.values());
          const previousRoundNumber = session.round.number;
          session.round = advanceKestrelDuelRound(
            session.round, players, DUEL_YARD_SPAWNS, now
          );
          if (session.round.number > previousRoundNumber) {
            session.objective = createKestrelObjectiveState();
            for (const player of players) player.interactUntil = 0;
          }
        } else if (isCompetitiveKestrelSession(session)) {
          const players = Array.from(session.players.values());
          const previousRoundNumber = session.round.number;
          if (session.round.phase === 'live') {
            const attackersAlive = players.some(player => player.team === 'attackers' && player.alive);
            const defendersAlive = players.some(player => player.team === 'defenders' && player.alive);
            if (!attackersAlive || !defendersAlive || players.length < session.maxPlayers) {
              session.round = advanceKestrelRound(session.round, players, KESTREL_SPAWNS, now);
            } else {
              session.objective = advanceKestrelObjective(
                session.objective, players, KESTREL_OBJECTIVE_SITES, now
              );
              if (session.objective.phase === 'complete') {
                const objectiveSquadWinner = session.objective.result === 'attackers'
                  ? (session.round.sidesSwapped ? 'bravo' : 'alpha')
                  : (session.round.sidesSwapped ? 'alpha' : 'bravo');
                session.round = finishKestrelRound(
                  session.round, players, now, 'objective', objectiveSquadWinner
                );
              } else if (
                session.objective.phase === 'active' ||
                session.objective.phase === 'disarming'
              ) {
                session.round = { ...session.round, endsAt: session.objective.deadlineAt };
              } else if (Number.isFinite(session.round.endsAt) && now >= session.round.endsAt) {
                const defenderSquadWinner = session.round.sidesSwapped ? 'alpha' : 'bravo';
                session.round = finishKestrelRound(
                  session.round, players, now, 'time', defenderSquadWinner
                );
              }
            }
          } else {
            const waitingForReady = ['waiting', 'intermission'].includes(session.round.phase) &&
              (players.length !== session.maxPlayers || players.some(player => player.kestrelReady !== true));
            if (!waitingForReady) {
              session.round = advanceKestrelRound(session.round, players, KESTREL_SPAWNS, now);
            }
          }
          if (session.round.number > previousRoundNumber) {
            session.objective = createKestrelObjectiveState();
            if (process.env.NODE_ENV === 'test' &&
                (process.env.ZERO_HOUR_TEST_OBJECTIVE_DISARM === '1' ||
                 process.env.ZERO_HOUR_TEST_OBJECTIVE_SITE_B_DISARM === '1')) {
              session.objective = {
                phase: 'active',
                siteId: process.env.ZERO_HOUR_TEST_OBJECTIVE_SITE_B_DISARM === '1'
                  ? 'site_b'
                  : 'site_a',
                progressMs: 0,
                deadlineAt: now + 30000,
                result: null,
                lastUpdatedAt: now
              };
            }
            for (const player of players) player.interactUntil = 0;
          }
        }

        // Count every elapsed deadline, including skipped work after a long stall.
        session.sequence += schedule.elapsedTicks;
        const state = snapshot(session);
        for (const player of session.players.values()) send(player.socket, state);
      }
      nextTickAt = schedule.nextTickAt;
    }

    timer = setTimeout(
      runScheduledTicks,
      Math.max(0, nextTickAt - performance.now())
    );
    timer.unref();
  }
  timer = setTimeout(runScheduledTicks, TICK_MS);
  timer.unref();

  return {
    close() {
      clearTimeout(timer);
      clearInterval(heartbeat);
      for (const client of wss.clients) {
        if (client.playerState) clearTimeout(client.playerState.connectionTimeout);
        client.close(1001, 'Server shutdown');
      }
      sessions.clear();
      wss.close();
    },
    getSessionCount: () => sessions.size,
    getConnectionCount: () => wss.clients.size
  };
}
