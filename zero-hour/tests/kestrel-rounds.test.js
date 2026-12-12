import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KESTREL_ROUND_RULES,
  createKestrelRoundState,
  startKestrelRound,
  finishKestrelRound,
  advanceKestrelRound,
  isValidKestrelRoundSnapshot
} from '../public/shared/kestrel-rounds.js';

const spawns = [
  ...Array.from({ length: 5 }, (_, i) => ({
    team: 'attackers', x: 5 + i * 2, y: 0, z: 55
  })),
  ...Array.from({ length: 5 }, (_, i) => ({
    team: 'defenders', x: 149.5 + i, y: 0, z: 58
  }))
];

function makePlayers() {
  return Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    team: i < 5 ? 'attackers' : 'defenders',
    squad: i < 5 ? 'alpha' : 'bravo',
    spawnSlot: i,
    x: 999,
    y: 10,
    z: 999,
    yaw: 0,
    pitch: 0.4,
    health: 32,
    alive: true,
    lastFireAt: 123,
    inputQueue: [{ sequence: 4, receivedAt: 1 }],
    lastReceivedInputSequence: 4,
    lastProcessedInputSequence: 3,
    kestrelCountdownAckRound: null
  }));
}

test('Kestrel starts a shared countdown only after all ten clients acknowledge it', () => {
  const state = createKestrelRoundState();
  const players = makePlayers();
  assert.equal(advanceKestrelRound(state, players.slice(0, 9), spawns, 100).phase, 'waiting');
  const countdown = advanceKestrelRound(state, players, spawns, 100);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.number, 1);
  assert.equal(countdown.startsAt, null);
  assert.equal(countdown.endsAt, null);
  assert.equal(countdown.scoreAlpha, 0);
  assert.equal(countdown.scoreBravo, 0);
  assert.equal(advanceKestrelRound(countdown, players, spawns, 150), countdown,
    'the server must wait until every connected client acknowledges the same round');
  for (const player of players) {
    const spawn = spawns[player.spawnSlot];
    assert.deepEqual([player.x, player.y, player.z], [spawn.x, spawn.y, spawn.z]);
    assert.equal(player.health, 100);
    assert.equal(player.alive, true);
    assert.equal(player.pitch, 0);
    assert.equal(player.inputQueue.length, 0);
    assert.equal(player.lastProcessedInputSequence, player.lastReceivedInputSequence);
    player.kestrelCountdownAckRound = countdown.number;
  }
  const armed = advanceKestrelRound(countdown, players, spawns, 200);
  assert.equal(armed.phase, 'countdown');
  assert.equal(armed.startsAt, 200 + KESTREL_ROUND_RULES.countdownMs);
  assert.equal(advanceKestrelRound(armed, players, spawns, armed.startsAt - 1), armed,
    'the round must remain locked until the shared deadline');
  const started = advanceKestrelRound(armed, players, spawns, armed.startsAt);
  assert.equal(started.phase, 'live');
  assert.equal(started.startsAt, null);
  assert.equal(started.endsAt, armed.startsAt + KESTREL_ROUND_RULES.roundDurationMs);
  assert.ok(players.every(player => player.kestrelCountdownAckRound === null));
});

test('team wipe awards the surviving squad and enters a bounded intermission', () => {
  const players = makePlayers();
  let state = startKestrelRound(createKestrelRoundState(), players, spawns, 100);
  for (const player of players.filter(p => p.squad === 'bravo')) {
    player.alive = false;
    player.health = 0;
  }
  state = advanceKestrelRound(state, players, spawns, 250);
  assert.equal(state.phase, 'intermission');
  assert.equal(state.roundWinner, 'alpha');
  assert.equal(state.resultReason, 'elimination');
  assert.equal(state.scoreAlpha, 1);
  assert.equal(state.scoreBravo, 0);
  assert.equal(state.nextRoundAt, 250 + KESTREL_ROUND_RULES.intermissionMs);
  assert.equal(players.filter(p => p.alive).length, 5);
});

test('next round waits for intermission, then requires a fresh shared countdown acknowledgement', () => {
  const players = makePlayers();
  let state = startKestrelRound(createKestrelRoundState(), players, spawns, 100);
  players[0].alive = false;
  players[0].health = 0;
  for (const player of players.filter(p => p.squad === 'bravo')) {
    player.alive = false;
    player.health = 0;
  }
  state = finishKestrelRound(state, players, 200, 'elimination');
  const waiting = advanceKestrelRound(state, players, spawns, state.nextRoundAt - 1);
  assert.equal(waiting.number, 1);
  const countdown = advanceKestrelRound(state, players, spawns, state.nextRoundAt);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.number, 2);
  assert.ok(players.every(p => p.alive && p.health === 100));
  for (const player of players) player.kestrelCountdownAckRound = countdown.number;
  const armed = advanceKestrelRound(countdown, players, spawns, state.nextRoundAt + 50);
  const next = advanceKestrelRound(armed, players, spawns, armed.startsAt);
  assert.equal(next.phase, 'live');
  assert.equal(next.number, 2);
  assert.ok(players.every(p => p.alive && p.health === 100));
});

test('alpha and bravo swap attacker/defender roles before round seven countdown', () => {
  const players = makePlayers();
  const state = {
    ...createKestrelRoundState(),
    number: 6,
    phase: 'intermission',
    scoreAlpha: 3,
    scoreBravo: 3,
    nextRoundAt: 5000,
    roundWinner: null,
    resultReason: 'draw'
  };
  const countdown = advanceKestrelRound(state, players, spawns, 5000);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.number, 7);
  assert.equal(countdown.sidesSwapped, true);
  for (const player of players) {
    const expectedTeam = player.squad === 'alpha' ? 'defenders' : 'attackers';
    assert.equal(player.team, expectedTeam);
    assert.equal(spawns[player.spawnSlot].team, expectedTeam);
    assert.deepEqual([player.x, player.y, player.z], [
      spawns[player.spawnSlot].x, spawns[player.spawnSlot].y, spawns[player.spawnSlot].z
    ]);
    player.kestrelCountdownAckRound = countdown.number;
  }
  assert.equal(players.filter(p => p.team === 'attackers').length, 5);
  assert.equal(players.filter(p => p.team === 'defenders').length, 5);
  const armed = advanceKestrelRound(countdown, players, spawns, 5050);
  const next = advanceKestrelRound(armed, players, spawns, armed.startsAt);
  assert.equal(next.phase, 'live');
  assert.equal(next.number, 7);
});

test('time expiry uses surviving squad count and equal counts draw', () => {
  const players = makePlayers();
  let state = startKestrelRound(createKestrelRoundState(), players, spawns, 100);
  players[0].alive = false;
  players[0].health = 0;
  state = advanceKestrelRound(state, players, spawns, state.endsAt);
  assert.equal(state.roundWinner, 'bravo');
  assert.equal(state.resultReason, 'time');
  assert.equal(state.scoreBravo, 1);

  const tiedPlayers = makePlayers();
  let tied = startKestrelRound(createKestrelRoundState(), tiedPlayers, spawns, 0);
  tiedPlayers[0].alive = false;
  tiedPlayers[0].health = 0;
  tiedPlayers[5].alive = false;
  tiedPlayers[5].health = 0;
  tied = advanceKestrelRound(tied, tiedPlayers, spawns, tied.endsAt);
  assert.equal(tied.roundWinner, null);
  assert.equal(tied.resultReason, 'time');
  assert.equal(tied.scoreAlpha, 0);
  assert.equal(tied.scoreBravo, 0);
});

test('first-to-seven and twelve-round regulation both finish the match', () => {
  const players = makePlayers();
  let state = {
    ...createKestrelRoundState(),
    number: 1,
    phase: 'live',
    endsAt: 1000,
    scoreAlpha: 6,
    scoreBravo: 2
  };
  for (const player of players.filter(p => p.squad === 'bravo')) {
    player.alive = false;
    player.health = 0;
  }
  state = finishKestrelRound(state, players, 500, 'elimination');
  assert.equal(state.phase, 'finished');
  assert.equal(state.matchWinner, 'alpha');
  assert.equal(state.scoreAlpha, 7);

  const draw = {
    ...createKestrelRoundState(),
    number: 12,
    phase: 'live',
    endsAt: 999,
    scoreAlpha: 5,
    scoreBravo: 5
  };
  const drawPlayers = makePlayers();
  drawPlayers[0].alive = false;
  drawPlayers[0].health = 0;
  drawPlayers[5].alive = false;
  drawPlayers[5].health = 0;
  const final = finishKestrelRound(draw, drawPlayers, 1000, 'time');
  assert.equal(final.phase, 'finished');
  assert.equal(final.matchWinner, null);
});

test('round snapshots validate the shared countdown deadline and reject inconsistent phase clocks', () => {
  const waiting = createKestrelRoundState();
  assert.equal(isValidKestrelRoundSnapshot(waiting), true);
  assert.equal(isValidKestrelRoundSnapshot({ ...waiting, endsAt: 5 }), false);
  assert.equal(isValidKestrelRoundSnapshot({ ...waiting, scoreAlpha: -1 }), false);
  const countdown = { ...waiting, number: 1, phase: 'countdown' };
  assert.equal(isValidKestrelRoundSnapshot(countdown), true);
  assert.equal(isValidKestrelRoundSnapshot({ ...countdown, endsAt: 500 }), false);
  assert.equal(isValidKestrelRoundSnapshot({ ...countdown, startsAt: Number.NaN }), false);
  assert.equal(isValidKestrelRoundSnapshot({ ...countdown, resultReason: 'forfeit' }), false);
  const armed = { ...countdown, startsAt: 1000 };
  assert.equal(isValidKestrelRoundSnapshot(armed), true);
  const live = { ...waiting, number: 1, phase: 'live', endsAt: 1500 };
  assert.equal(isValidKestrelRoundSnapshot(live), true);
  assert.equal(isValidKestrelRoundSnapshot({ ...live, nextRoundAt: 1600 }), false);
});

test('round start rejects an imbalanced squad roster without moving any player', () => {
  const players = makePlayers();
  players[9].squad = 'alpha';
  const before = players.map(player => [player.x, player.y, player.z, player.spawnSlot]);
  const state = startKestrelRound(createKestrelRoundState(), players, spawns, 100);
  assert.equal(state.phase, 'waiting');
  assert.deepEqual(players.map(player => [player.x, player.y, player.z, player.spawnSlot]), before);
});

test('drawn intermission snapshots and forfeit results pass the shared validator', () => {
  const players = makePlayers();
  let state = startKestrelRound(createKestrelRoundState(), players, spawns, 100);
  players[0].alive = false;
  players[0].health = 0;
  players[5].alive = false;
  players[5].health = 0;
  state = finishKestrelRound(state, players, 200, 'forfeit');
  assert.equal(state.phase, 'intermission');
  assert.equal(state.roundWinner, null);
  assert.equal(state.resultReason, 'forfeit');
  assert.equal(isValidKestrelRoundSnapshot(state), true);
});

test('disconnect during countdown awards a forfeit without entering the live phase', () => {
  const players = makePlayers();
  const countdown = advanceKestrelRound(createKestrelRoundState(), players, spawns, 100);
  assert.equal(countdown.phase, 'countdown');
  const forfeit = finishKestrelRound(
    countdown, players.filter(p => p.id !== '1'), 250, 'forfeit', 'bravo'
  );
  assert.equal(forfeit.phase, 'intermission');
  assert.equal(forfeit.roundWinner, 'bravo');
  assert.equal(forfeit.scoreBravo, 1);
  assert.equal(forfeit.resultReason, 'forfeit');
  assert.equal(isValidKestrelRoundSnapshot(forfeit), true);
});

test('objective victory can award its designated squad even when live counts are tied', () => {
  const players = makePlayers();
  const state = startKestrelRound(createKestrelRoundState(), players, spawns, 100);
  const result = finishKestrelRound(state, players, 5000, 'objective', 'alpha');
  assert.equal(result.roundWinner, 'alpha');
  assert.equal(result.scoreAlpha, 1);
  assert.equal(result.resultReason, 'objective');
});
