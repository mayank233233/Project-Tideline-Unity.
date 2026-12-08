export const KESTREL_DUEL_RULES = Object.freeze({
  requiredPlayers: 2,
  countdownMs: 3000,
  roundDurationMs: 90000,
  intermissionMs: 5000,
  sideSwapAfterRound: 4,
  firstTo: 5,
  regulationRounds: 8
});

export function createKestrelDuelRoundState() {
  return {
    number: 0,
    phase: 'waiting',
    startsAt: null,
    endsAt: null,
    nextRoundAt: null,
    scoreAlpha: 0,
    scoreBravo: 0,
    matchWinner: null,
    roundWinner: null,
    resultReason: null,
    sidesSwapped: false
  };
}

function validDuelRoundState(round) {
  return round && Number.isSafeInteger(round.number) &&
    round.number >= 0 && round.number <= KESTREL_DUEL_RULES.regulationRounds &&
    ['waiting', 'countdown', 'live', 'intermission', 'finished'].includes(round.phase) &&
    (round.startsAt === null || Number.isFinite(round.startsAt)) &&
    Number.isSafeInteger(round.scoreAlpha) && round.scoreAlpha >= 0 &&
    Number.isSafeInteger(round.scoreBravo) && round.scoreBravo >= 0 &&
    typeof round.sidesSwapped === 'boolean';
}

function aliveSquadCounts(players) {
  const counts = { alpha: 0, bravo: 0 };
  for (const player of players) {
    if (player?.alive === true && (player.squad === 'alpha' || player.squad === 'bravo')) {
      counts[player.squad]++;
    }
  }
  return counts;
}

function oppositeTeam(team) {
  return team === 'attackers' ? 'defenders' : 'attackers';
}

export function startKestrelDuelRound(round, players, spawns, now) {
  if (
    !validDuelRoundState(round) ||
    !['waiting', 'intermission'].includes(round.phase) ||
    !Array.isArray(players) || players.length !== KESTREL_DUEL_RULES.requiredPlayers ||
    players.some(player => player?.duelReady !== true) ||
    !Array.isArray(spawns) || spawns.length !== 2 ||
    spawns[0]?.team !== 'attackers' || spawns[1]?.team !== 'defenders' ||
    spawns.some(spawn => !spawn ||
      ![spawn.x, spawn.y, spawn.z, spawn.yaw].every(Number.isFinite) ||
      spawn.yaw < -Math.PI || spawn.yaw > Math.PI) ||
    !Number.isFinite(now)
  ) return round;

  const nextNumber = round.number + 1;
  if (nextNumber > KESTREL_DUEL_RULES.regulationRounds) return round;
  const swapSides = nextNumber === KESTREL_DUEL_RULES.sideSwapAfterRound + 1 &&
    !round.sidesSwapped;
  const playerIds = new Set();
  const squads = new Set();
  const slots = new Set();
  const assignments = [];

  // Keep alpha/bravo identity stable; only the attacker/defender starting side swaps.
  for (const player of players) {
    if (
      !player || typeof player.id !== 'string' || playerIds.has(player.id) ||
      !['alpha', 'bravo'].includes(player.squad) || squads.has(player.squad) ||
      !Number.isSafeInteger(player.spawnSlot) || player.spawnSlot < 0 ||
      player.spawnSlot > 1 || slots.has(player.spawnSlot) ||
      player.spawnSlot !== (player.squad === 'alpha' ? 0 : 1) ||
      player.duelReady !== true ||
      !Array.isArray(player.inputQueue) ||
      !Number.isSafeInteger(player.lastReceivedInputSequence) ||
      !Number.isSafeInteger(player.lastProcessedInputSequence)
    ) return round;

    const expectedTeam = round.sidesSwapped
      ? (player.squad === 'alpha' ? 'defenders' : 'attackers')
      : (player.squad === 'alpha' ? 'attackers' : 'defenders');
    if (player.team !== expectedTeam) return round;

    playerIds.add(player.id);
    squads.add(player.squad);
    slots.add(player.spawnSlot);
    const team = swapSides ? oppositeTeam(player.team) : player.team;
    const spawn = spawns.find(entry => entry.team === team);
    if (!spawn) return round;
    assignments.push({ player, team, spawn });
  }
  if (playerIds.size !== 2 || squads.size !== 2 || slots.size !== 2) return round;

  for (const { player, team, spawn } of assignments) {
    player.team = team;
    player.x = spawn.x;
    player.y = spawn.y;
    player.z = spawn.z;
    player.yaw = spawn.yaw;
    player.pitch = 0;
    player.health = 100;
    player.alive = true;
    player.lastFireAt = Number.NEGATIVE_INFINITY;
    player.inputQueue.length = 0;
    player.interactUntil = 0;
    player.duelCountdownAckRound = null;
    player.lastProcessedInputSequence = player.lastReceivedInputSequence;
  }

  return {
    ...round,
    number: nextNumber,
    phase: 'countdown',
    startsAt: null,
    endsAt: null,
    nextRoundAt: null,
    roundWinner: null,
    resultReason: null,
    sidesSwapped: round.sidesSwapped || swapSides
  };
}

export function finishKestrelDuelRound(round, players, now, reason, forcedWinner = null) {
  if (
    !validDuelRoundState(round) ||
    (round.phase !== 'live' && !(round.phase === 'countdown' && reason === 'forfeit')) ||
    !Array.isArray(players) || !Number.isFinite(now) ||
    !['elimination', 'time', 'forfeit'].includes(reason) ||
    ![null, 'alpha', 'bravo'].includes(forcedWinner)
  ) return round;

  const alive = aliveSquadCounts(players);
  let winner = forcedWinner;
  if (winner === null) {
    if (alive.alpha > alive.bravo) winner = 'alpha';
    else if (alive.bravo > alive.alpha) winner = 'bravo';
  }

  const scoreAlpha = round.scoreAlpha + (winner === 'alpha' ? 1 : 0);
  const scoreBravo = round.scoreBravo + (winner === 'bravo' ? 1 : 0);
  const reachedScore = scoreAlpha >= KESTREL_DUEL_RULES.firstTo ||
    scoreBravo >= KESTREL_DUEL_RULES.firstTo;
  const regulationComplete = round.number >= KESTREL_DUEL_RULES.regulationRounds;
  const finished = reachedScore || regulationComplete;
  const matchWinner = (reachedScore || regulationComplete)
    ? (scoreAlpha > scoreBravo ? 'alpha' : scoreBravo > scoreAlpha ? 'bravo' : null)
    : null;

  return {
    ...round,
    phase: finished ? 'finished' : 'intermission',
    startsAt: null,
    endsAt: null,
    nextRoundAt: finished ? null : now + KESTREL_DUEL_RULES.intermissionMs,
    scoreAlpha,
    scoreBravo,
    matchWinner,
    roundWinner: winner,
    resultReason: reason
  };
}

export function advanceKestrelDuelRound(round, players, spawns, now) {
  if (!validDuelRoundState(round) || !Array.isArray(players) ||
      !Array.isArray(spawns) || !Number.isFinite(now)) return round;

  if (round.phase === 'waiting') {
    return startKestrelDuelRound(round, players, spawns, now);
  }
  if (round.phase === 'countdown') {
    if (players.length < KESTREL_DUEL_RULES.requiredPlayers) {
      const remaining = players.length === 1 ? players[0].squad : null;
      return finishKestrelDuelRound(round, players, now, 'forfeit', remaining);
    }
    if (players.length !== KESTREL_DUEL_RULES.requiredPlayers ||
        !players.every(player => player?.duelCountdownAckRound === round.number)) return round;
    if (round.startsAt === null) {
      return { ...round, startsAt: now + KESTREL_DUEL_RULES.countdownMs };
    }
    if (now >= round.startsAt) {
      return {
        ...round,
        phase: 'live',
        startsAt: null,
        endsAt: round.startsAt + KESTREL_DUEL_RULES.roundDurationMs
      };
    }
    return round;
  }
  if (round.phase === 'live') {
    if (players.length < KESTREL_DUEL_RULES.requiredPlayers) {
      const remaining = players.length === 1 ? players[0].squad : null;
      return finishKestrelDuelRound(round, players, now, 'forfeit', remaining);
    }
    const alive = aliveSquadCounts(players);
    if (alive.alpha === 0 || alive.bravo === 0) {
      return finishKestrelDuelRound(round, players, now, 'elimination');
    }
    if (Number.isFinite(round.endsAt) && now >= round.endsAt) {
      return finishKestrelDuelRound(round, players, now, 'time');
    }
    return round;
  }
  if (round.phase === 'intermission' && Number.isFinite(round.nextRoundAt) &&
      now >= round.nextRoundAt) {
    return startKestrelDuelRound(round, players, spawns, now);
  }
  return round;
}

export function isValidKestrelDuelRoundSnapshot(round) {
  if (!round || typeof round !== 'object' || Array.isArray(round) ||
      Object.keys(round).length !== 11 ||
      !Number.isSafeInteger(round.number) || round.number < 0 ||
      round.number > KESTREL_DUEL_RULES.regulationRounds ||
      !['waiting', 'countdown', 'live', 'intermission', 'finished'].includes(round.phase) ||
      !Number.isSafeInteger(round.scoreAlpha) || round.scoreAlpha < 0 ||
      round.scoreAlpha > KESTREL_DUEL_RULES.firstTo ||
      !Number.isSafeInteger(round.scoreBravo) || round.scoreBravo < 0 ||
      round.scoreBravo > KESTREL_DUEL_RULES.firstTo ||
      ![null, 'alpha', 'bravo'].includes(round.matchWinner) ||
      ![null, 'alpha', 'bravo'].includes(round.roundWinner) ||
      ![null, 'elimination', 'time', 'forfeit'].includes(round.resultReason) ||
      typeof round.sidesSwapped !== 'boolean') return false;

  if (round.startsAt !== null && !Number.isFinite(round.startsAt)) return false;
  if (round.endsAt !== null && !Number.isFinite(round.endsAt)) return false;
  if (round.nextRoundAt !== null && !Number.isFinite(round.nextRoundAt)) return false;
  if (round.phase === 'waiting') {
    return round.number === 0 && round.startsAt === null && round.endsAt === null &&
      round.nextRoundAt === null && round.matchWinner === null &&
      round.roundWinner === null && round.resultReason === null &&
      round.scoreAlpha === 0 && round.scoreBravo === 0 && !round.sidesSwapped;
  }
  if (round.phase === 'countdown') {
    return round.number >= 1 && round.endsAt === null &&
      round.nextRoundAt === null && round.matchWinner === null &&
      round.roundWinner === null && round.resultReason === null;
  }
  if (round.phase === 'live') {
    return round.number >= 1 && round.startsAt === null && round.endsAt !== null &&
      round.nextRoundAt === null && round.matchWinner === null &&
      round.roundWinner === null && round.resultReason === null;
  }
  if (round.phase === 'intermission') {
    return round.number >= 1 && round.startsAt === null && round.endsAt === null &&
      round.nextRoundAt !== null && round.matchWinner === null &&
      round.resultReason !== null &&
      [null, 'alpha', 'bravo'].includes(round.roundWinner);
  }
  return round.number >= 1 && round.startsAt === null && round.endsAt === null &&
    round.nextRoundAt === null && round.resultReason !== null;
}
