import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KESTREL_DUEL_RULES,
  createKestrelDuelRoundState,
  startKestrelDuelRound,
  finishKestrelDuelRound,
  advanceKestrelDuelRound,
  isValidKestrelDuelRoundSnapshot
} from '../public/shared/kestrel-duel-rounds.js';

const spawns = [
  { team: 'attackers', x: 80, y: 0, z: 50, yaw: Math.PI },
  { team: 'defenders', x: 80, y: 0, z: 60, yaw: 0 }
];

function makePlayers() {
  return [
    {
      id: 'alpha-player', squad: 'alpha', team: 'attackers', spawnSlot: 0,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, health: 13, alive: true,
      duelReady: true, duelCountdownAckRound: null, lastFireAt: 0,
      inputQueue: [{ sequence: 1 }], lastReceivedInputSequence: 1,
      lastProcessedInputSequence: 0, interactUntil: 99
    },
    {
      id: 'bravo-player', squad: 'bravo', team: 'defenders', spawnSlot: 1,
      x: 1, y: 0, z: 0, yaw: 0, pitch: 0, health: 47, alive: true,
      duelReady: true, duelCountdownAckRound: null, lastFireAt: 0,
      inputQueue: [{ sequence: 1 }], lastReceivedInputSequence: 1,
      lastProcessedInputSequence: 0, interactUntil: 99
    }
  ];
}

function startLiveRound(round, players, now) {
  const countdown = startKestrelDuelRound(round, players, spawns, now);
  assert.equal(countdown.phase, 'countdown');
  for (const player of players) player.duelCountdownAckRound = countdown.number;
  const armed = advanceKestrelDuelRound(countdown, players, spawns, now);
  assert.equal(armed.phase, 'countdown');
  assert.equal(armed.startsAt, now + KESTREL_DUEL_RULES.countdownMs);
  return advanceKestrelDuelRound(armed, players, spawns, armed.startsAt);
}

test('private duel rules are independent from the ten-player competitive rules', () => {
  assert.equal(KESTREL_DUEL_RULES.requiredPlayers, 2);
  assert.equal(KESTREL_DUEL_RULES.countdownMs, 3000);
  assert.equal(KESTREL_DUEL_RULES.firstTo, 5);
  assert.equal(KESTREL_DUEL_RULES.sideSwapAfterRound, 4);
  assert.equal(KESTREL_DUEL_RULES.regulationRounds, 8);
});

test('both players must ready, acknowledge the countdown, and wait for the shared start deadline', () => {
  const players = makePlayers();
  players[0].duelReady = false;
  players[1].duelReady = false;
  const waiting = createKestrelDuelRoundState();

  assert.equal(advanceKestrelDuelRound(waiting, players, spawns, 100), waiting);
  players[0].duelReady = true;
  assert.equal(startKestrelDuelRound(waiting, players, spawns, 100), waiting);
  assert.equal(advanceKestrelDuelRound(waiting, players, spawns, 100), waiting);

  players[1].duelReady = true;
  const countdown = advanceKestrelDuelRound(waiting, players, spawns, 100);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.number, 1);
  assert.equal(countdown.startsAt, null);
  assert.ok(players.every(player => player.duelCountdownAckRound === null));

  players[0].duelCountdownAckRound = 1;
  assert.equal(advanceKestrelDuelRound(countdown, players, spawns, 150), countdown,
    'one acknowledgement must not start the countdown');
  players[1].duelCountdownAckRound = 1;
  const armed = advanceKestrelDuelRound(countdown, players, spawns, 200);
  assert.equal(armed.phase, 'countdown');
  assert.equal(armed.startsAt, 200 + KESTREL_DUEL_RULES.countdownMs);
  assert.equal(advanceKestrelDuelRound(armed, players, spawns, armed.startsAt - 1).phase, 'countdown');
  const live = advanceKestrelDuelRound(armed, players, spawns, armed.startsAt);
  assert.equal(live.phase, 'live');
  assert.equal(live.endsAt, armed.startsAt + KESTREL_DUEL_RULES.roundDurationMs);
  assert.equal(isValidKestrelDuelRoundSnapshot(countdown), true);
  assert.equal(isValidKestrelDuelRoundSnapshot(armed), true);
  assert.equal(isValidKestrelDuelRoundSnapshot(live), true);
});

test('a replacement duel opponent must ready and acknowledge before the next round begins', () => {
  const players = makePlayers();
  const live = startLiveRound(createKestrelDuelRoundState(), players, 100);
  const intermission = finishKestrelDuelRound(live, [players[0]], 200, 'forfeit', 'alpha');
  const replacement = {
    ...players[1], id: 'replacement-bravo', duelReady: false,
    duelCountdownAckRound: null, health: 100, alive: true, inputQueue: [],
    lastReceivedInputSequence: 0, lastProcessedInputSequence: 0
  };
  const roster = [players[0], replacement];
  assert.equal(advanceKestrelDuelRound(intermission, roster, spawns, intermission.nextRoundAt), intermission);
  replacement.duelReady = true;
  const countdown = advanceKestrelDuelRound(intermission, roster, spawns, intermission.nextRoundAt);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.number, 2);
  assert.ok(roster.every(player => player.duelCountdownAckRound === null));
  for (const player of roster) player.duelCountdownAckRound = 2;
  const armed = advanceKestrelDuelRound(countdown, roster, spawns, intermission.nextRoundAt);
  const restarted = advanceKestrelDuelRound(armed, roster, spawns, armed.startsAt);
  assert.equal(restarted.phase, 'live');
  assert.equal(restarted.number, 2);
});

test('a duel countdown assigns symmetric spawns and resets both players before live play', () => {
  const players = makePlayers();
  const waiting = createKestrelDuelRoundState();
  assert.equal(advanceKestrelDuelRound(waiting, players.slice(0, 1), spawns, 100), waiting);
  assert.equal(advanceKestrelDuelRound(waiting, [...players, { ...players[1], id: 'third' }], spawns, 100), waiting);

  const countdown = startKestrelDuelRound(waiting, players, spawns, 100);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.number, 1);
  assert.equal(countdown.startsAt, null);
  assert.deepEqual(players.map(player => [player.team, player.x, player.y, player.z, player.health, player.alive]), [
    ['attackers', 80, 0, 50, 100, true],
    ['defenders', 80, 0, 60, 100, true]
  ]);
  assert.deepEqual(players.map(player => player.yaw), [Math.PI, 0]);
  assert.ok(players.every(player => player.inputQueue.length === 0 &&
    player.lastProcessedInputSequence === 1 && player.duelCountdownAckRound === null));
  assert.equal(isValidKestrelDuelRoundSnapshot(countdown), true);
  assert.equal(startLiveRound(createKestrelDuelRoundState(), makePlayers(), 100).phase, 'live');
});

test('duel score, intermission, and attacker/defender sides swap after round four', () => {
  const players = makePlayers();
  let state = startLiveRound(createKestrelDuelRoundState(), players, 100);
  for (let round = 1; round <= 4; round++) {
    state = finishKestrelDuelRound(state, players, 200 + round, 'elimination', 'alpha');
    assert.equal(state.scoreAlpha, round);
    assert.equal(state.phase, 'intermission');
    const next = advanceKestrelDuelRound(state, players, spawns, state.nextRoundAt);
    assert.equal(next.phase, 'countdown');
    for (const player of players) player.duelCountdownAckRound = next.number;
    const armed = advanceKestrelDuelRound(next, players, spawns, state.nextRoundAt);
    state = advanceKestrelDuelRound(armed, players, spawns, armed.startsAt);
  }
  assert.equal(state.number, 5);
  assert.equal(state.sidesSwapped, true);
  assert.equal(players.find(player => player.squad === 'alpha').team, 'defenders');
  assert.equal(players.find(player => player.squad === 'bravo').team, 'attackers');
  assert.deepEqual(players.map(player => [player.x, player.y, player.z]), [[80, 0, 60], [80, 0, 50]]);
  assert.equal(isValidKestrelDuelRoundSnapshot(state), true);
});

test('five round wins finish the duel without changing the 5v5 round module', () => {
  const players = makePlayers();
  let state = startLiveRound(createKestrelDuelRoundState(), players, 0);
  for (let round = 1; round <= 5; round++) {
    state = finishKestrelDuelRound(state, players, round * 4000, 'elimination', 'bravo');
    if (round < 5) {
      const next = advanceKestrelDuelRound(state, players, spawns, state.nextRoundAt);
      for (const player of players) player.duelCountdownAckRound = next.number;
      const armed = advanceKestrelDuelRound(next, players, spawns, state.nextRoundAt);
      state = advanceKestrelDuelRound(armed, players, spawns, armed.startsAt);
    }
  }
  assert.equal(state.phase, 'finished');
  assert.equal(state.scoreBravo, 5);
  assert.equal(state.matchWinner, 'bravo');
  assert.equal(isValidKestrelDuelRoundSnapshot(state), true);
});

test('disconnect during countdown or live awards a forfeit; invalid snapshots are rejected', () => {
  const players = makePlayers();
  const countdown = startKestrelDuelRound(createKestrelDuelRoundState(), players, spawns, 0);
  const preRoundForfeit = finishKestrelDuelRound(countdown, [players[0]], 50, 'forfeit', 'alpha');
  assert.equal(preRoundForfeit.phase, 'intermission');
  assert.equal(preRoundForfeit.scoreAlpha, 1);
  assert.equal(isValidKestrelDuelRoundSnapshot(preRoundForfeit), true);

  const live = startLiveRound(createKestrelDuelRoundState(), players, 100);
  const forfeit = advanceKestrelDuelRound(live, [players[1]], spawns, 50);
  assert.equal(forfeit.phase, 'intermission');
  assert.equal(forfeit.roundWinner, 'bravo');
  assert.equal(forfeit.scoreBravo, 1);
  assert.equal(isValidKestrelDuelRoundSnapshot(forfeit), true);
  assert.equal(isValidKestrelDuelRoundSnapshot({ ...forfeit, extra: true }), false);
});
