export const KESTREL_ROUND_RULES = Object.freeze({
  requiredPlayers: 10,
  roundDurationMs: 120000,
  countdownMs: 3000,
  intermissionMs: 5000,
  sideSwapAfterRound: 6,
  firstTo: 7,
  regulationRounds: 12
});

export function createKestrelRoundState() {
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

function validRoundState(round) {
  return round && Number.isSafeInteger(round.number) &&
    round.number >= 0 && round.number <= KESTREL_ROUND_RULES.regulationRounds &&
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

export function startKestrelRound(round, players, spawns, now, requiredPlayers = KESTREL_ROUND_RULES.requiredPlayers) {
  if (
    !validRoundState(round) ||
    !['waiting', 'intermission'].includes(round.phase) ||
    !Array.isArray(players) || players.length !== requiredPlayers ||
    !Array.isArray(spawns) || spawns.length !== 10 ||
    !Number.isFinite(now) || !Number.isSafeInteger(requiredPlayers) ||
    requiredPlayers !== 10
  ) return round;

  const spawnCounts = { attackers: 0, defenders: 0 };
  for (const spawn of spawns) {
    if (!spawn || !['attackers', 'defenders'].includes(spawn.team) ||
        ![spawn.x, spawn.y, spawn.z].every(Number.isFinite)) return round;
    spawnCounts[spawn.team]++;
  }
  if (spawnCounts.attackers !== 5 || spawnCounts.defenders !== 5) return round;

  const nextNumber = round.number + 1;
  if (nextNumber > KESTREL_ROUND_RULES.regulationRounds) return round;
  const swapSides = nextNumber === KESTREL_ROUND_RULES.sideSwapAfterRound + 1 &&
    !round.sidesSwapped;
  const occupiedSlots = new Set();
  const playerIds = new Set();
  const squadCounts = { alpha: 0, bravo: 0 };
  const assignments = [];

  // Validate the complete roster before mutating any player.
  for (const player of players) {
    if (
      !player || typeof player.id !== 'string' || playerIds.has(player.id) ||
      !['alpha', 'bravo'].includes(player.squad) ||
      !['attackers', 'defenders'].includes(player.team) ||
      !Number.isSafeInteger(player.spawnSlot) ||
      player.spawnSlot < 0 || player.spawnSlot >= spawns.length ||
      !Array.isArray(player.inputQueue) ||
      !Number.isSafeInteger(player.lastReceivedInputSequence) ||
      !Number.isSafeInteger(player.lastProcessedInputSequence)
    ) return round;
    playerIds.add(player.id);
    squadCounts[player.squad]++;

    const expectedCurrentTeam = round.sidesSwapped
      ? (player.squad === 'alpha' ? 'defenders' : 'attackers')
      : (player.squad === 'alpha' ? 'attackers' : 'defenders');
    if (player.team !== expectedCurrentTeam) return round;
    const currentSlot = player.team === 'attackers'
      ? player.spawnSlot % 5
      : (player.spawnSlot % 5) + 5;
    if (currentSlot !== player.spawnSlot) return round;

    const lane = player.spawnSlot % 5;
    const team = swapSides
      ? (player.squad === 'alpha' ? 'defenders' : 'attackers')
      : player.team;
    const slot = team === 'attackers' ? lane : lane + 5;
    const spawn = spawns[slot];
    if (!spawn || spawn.team !== team || occupiedSlots.has(slot)) return round;
    occupiedSlots.add(slot);
    assignments.push({ player, slot, team, spawn });
  }
  if (squadCounts.alpha !== 5 || squadCounts.bravo !== 5 || occupiedSlots.size !== 10) return round;

  for (const { player, slot, team, spawn } of assignments) {
    player.spawnSlot = slot;
    player.team = team;
    player.x = spawn.x;
    player.y = spawn.y;
    player.z = spawn.z;
    player.yaw = Math.PI;
    player.pitch = 0;
    player.health = 100;
    player.alive = true;
    player.lastFireAt = Number.NEGATIVE_INFINITY;
    player.inputQueue.length = 0;
    player.interactUntil = 0;
    player.kestrelCountdownAckRound = null;
    player.lastProcessedInputSequence = player.lastReceivedInputSequence;
  }

  return {
    ...round,
    number: nextNumber,
    phase: 'live',
    startsAt: null,
    endsAt: now + KESTREL_ROUND_RULES.roundDurationMs,
    nextRoundAt: null,
    roundWinner: null,
    resultReason: null,
    sidesSwapped: round.sidesSwapped || swapSides
  };
}

export function finishKestrelRound(round, players, now, reason, forcedWinner = null) {
  if (!validRoundState(round) ||
      (round.phase !== 'live' && !(round.phase === 'countdown' && reason === 'forfeit')) ||
      !Array.isArray(players) || !Number.isFinite(now) ||
      !['elimination', 'time', 'forfeit', 'objective'].includes(reason) ||
      ![null, 'alpha', 'bravo'].includes(forcedWinner) ||
      (reason === 'objective' && forcedWinner === null)) return round;

  const alive = aliveSquadCounts(players);
  let winner = forcedWinner;
  if (winner === null) {
    if (alive.alpha > alive.bravo) winner = 'alpha';
    else if (alive.bravo > alive.alpha) winner = 'bravo';
  }

  const scoreAlpha = round.scoreAlpha + (winner === 'alpha' ? 1 : 0);
  const scoreBravo = round.scoreBravo + (winner === 'bravo' ? 1 : 0);
  const reachedScore = scoreAlpha >= KESTREL_ROUND_RULES.firstTo ||
    scoreBravo >= KESTREL_ROUND_RULES.firstTo;
  const regulationComplete = round.number >= KESTREL_ROUND_RULES.regulationRounds;
  const finished = reachedScore || regulationComplete;
  let matchWinner = null;
  if (scoreAlpha > scoreBravo && (reachedScore || regulationComplete)) matchWinner = 'alpha';
  else if (scoreBravo > scoreAlpha && (reachedScore || regulationComplete)) matchWinner = 'bravo';

  return {
    ...round,
    phase: finished ? 'finished' : 'intermission',
    startsAt: null,
    endsAt: null,
    nextRoundAt: finished ? null : now + KESTREL_ROUND_RULES.intermissionMs,
    scoreAlpha,
    scoreBravo,
    matchWinner,
    roundWinner: winner,
    resultReason: reason
  };
}

function beginKestrelRoundCountdown(round, players, spawns, now, requiredPlayers) {
  const started = startKestrelRound(round, players, spawns, now, requiredPlayers);
  if (started === round) return round;
  return { ...started, phase: 'countdown', startsAt: null, endsAt: null };
}

export function advanceKestrelRound(round, players, spawns, now, requiredPlayers = KESTREL_ROUND_RULES.requiredPlayers) {
  if (!validRoundState(round) || !Array.isArray(players) ||
      !Array.isArray(spawns) || !Number.isFinite(now)) return round;

  if (round.phase === 'waiting') {
    return beginKestrelRoundCountdown(round, players, spawns, now, requiredPlayers);
  }
  if (round.phase === 'countdown') {
    if (players.length !== requiredPlayers ||
        !players.every(player => player?.kestrelCountdownAckRound === round.number)) return round;
    if (round.startsAt === null) {
      return { ...round, startsAt: now + KESTREL_ROUND_RULES.countdownMs };
    }
    if (now >= round.startsAt) {
      for (const player of players) player.kestrelCountdownAckRound = null;
      return {
        ...round,
        phase: 'live',
        startsAt: null,
        endsAt: round.startsAt + KESTREL_ROUND_RULES.roundDurationMs
      };
    }
    return round;
  }
  if (round.phase === 'live') {
    if (players.length < requiredPlayers) {
      return finishKestrelRound(round, players, now, 'forfeit');
    }
    const alive = aliveSquadCounts(players);
    if (alive.alpha === 0 || alive.bravo === 0) {
      return finishKestrelRound(round, players, now, 'elimination');
    }
    if (Number.isFinite(round.endsAt) && now >= round.endsAt) {
      return finishKestrelRound(round, players, now, 'time');
    }
    return round;
  }
  if (round.phase === 'intermission' && Number.isFinite(round.nextRoundAt) &&
      now >= round.nextRoundAt) {
    return beginKestrelRoundCountdown(round, players, spawns, now, requiredPlayers);
  }
  return round;
}

export function isValidKestrelRoundSnapshot(round) {
  if (!round || typeof round !== 'object' || Array.isArray(round) ||
      Object.keys(round).length !== 11 ||
      !Number.isSafeInteger(round.number) || round.number < 0 ||
      round.number > KESTREL_ROUND_RULES.regulationRounds ||
      !['waiting', 'countdown', 'live', 'intermission', 'finished'].includes(round.phase) ||
      !Number.isSafeInteger(round.scoreAlpha) || round.scoreAlpha < 0 ||
      !Number.isSafeInteger(round.scoreBravo) || round.scoreBravo < 0 ||
      ![null, 'alpha', 'bravo'].includes(round.matchWinner) ||
      ![null, 'alpha', 'bravo'].includes(round.roundWinner) ||
      ![null, 'elimination', 'time', 'forfeit', 'objective'].includes(round.resultReason) ||
      typeof round.sidesSwapped !== 'boolean') return false;

  if (round.startsAt !== null && !Number.isFinite(round.startsAt)) return false;
  if (round.endsAt !== null && !Number.isFinite(round.endsAt)) return false;
  if (round.nextRoundAt !== null && !Number.isFinite(round.nextRoundAt)) return false;
  if (round.phase === 'waiting') {
    return round.number === 0 && round.startsAt === null && round.endsAt === null &&
      round.nextRoundAt === null && round.matchWinner === null &&
      round.roundWinner === null && round.resultReason === null;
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
