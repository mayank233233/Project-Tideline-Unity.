export const KESTREL_OBJECTIVE_RULES = Object.freeze({
  armHoldMs: 4000,
  stabilizationMs: 35000,
  disarmHoldMs: 4000,
  interactionRadiusM: 3.25,
  contestRadiusM: 4.5,
  verticalToleranceM: 3.5,
  interactionFreshnessMs: 150
});

const OBJECTIVE_PHASES = Object.freeze([
  'idle', 'arming', 'active', 'disarming', 'complete'
]);
const SITE_IDS = Object.freeze(['site_a', 'site_b']);
const OUTCOMES = Object.freeze(['attackers', 'defenders']);

export function createKestrelObjectiveState() {
  return {
    phase: 'idle',
    siteId: null,
    progressMs: 0,
    deadlineAt: null,
    result: null,
    lastUpdatedAt: null
  };
}

function validSites(sites) {
  return Array.isArray(sites) && sites.length === 2 &&
    sites.every(site => site && SITE_IDS.includes(site.id) &&
      Number.isFinite(site.x) && Number.isFinite(site.y) && Number.isFinite(site.z)) &&
    new Set(sites.map(site => site.id)).size === 2;
}

function validPlayers(players) {
  return Array.isArray(players) && players.every(player =>
    player && typeof player.id === 'string' &&
    ['attackers', 'defenders'].includes(player.team) &&
    Number.isFinite(player.x) && Number.isFinite(player.y) && Number.isFinite(player.z) &&
    typeof player.alive === 'boolean' &&
    (player.interactUntil === undefined || Number.isFinite(player.interactUntil))
  );
}

function distanceToSite(player, site) {
  const vertical = Math.abs(player.y - site.y);
  if (vertical > KESTREL_OBJECTIVE_RULES.verticalToleranceM) return Infinity;
  return Math.hypot(player.x - site.x, player.z - site.z);
}

function isInteracting(player, now) {
  return player.alive && Number.isFinite(player.interactUntil) &&
    player.interactUntil >= now &&
    player.interactUntil <= now + KESTREL_OBJECTIVE_RULES.interactionFreshnessMs;
}

function findSite(sites, players, now) {
  let best = null;
  for (const site of sites) {
    for (const player of players) {
      if (player.team !== 'attackers' || !isInteracting(player, now)) continue;
      const distance = distanceToSite(player, site);
      if (distance > KESTREL_OBJECTIVE_RULES.interactionRadiusM) continue;
      if (!best || distance < best.distance ||
          (distance === best.distance && site.id < best.site.id)) {
        best = { site, distance };
      }
    }
  }
  return best?.site ?? null;
}

function playersNear(players, team, site, radius, now, requireInteraction = false) {
  return players.some(player =>
    player.alive && player.team === team &&
    (!requireInteraction || isInteracting(player, now)) &&
    distanceToSite(player, site) <= radius
  );
}

function idleState(now) {
  return {
    ...createKestrelObjectiveState(),
    lastUpdatedAt: now
  };
}

function elapsedSince(state, now) {
  if (state.lastUpdatedAt === null) return 0;
  return Math.max(0, Math.min(100, now - state.lastUpdatedAt));
}

/**
 * Advance the server-owned relay objective exactly once per server tick.
 * Clients only hold an interaction button; no client chooses a site or reports progress.
 */
export function advanceKestrelObjective(state, players, sites, now) {
  if (!isValidKestrelObjectiveSnapshot(state) ||
      !validPlayers(players) || !validSites(sites) || !Number.isFinite(now)) {
    return state;
  }
  if (state.phase === 'complete') return state;

  const elapsed = elapsedSince(state, now);
  const currentSite = state.siteId
    ? sites.find(site => site.id === state.siteId)
    : null;

  if (state.phase === 'idle') {
    const selected = findSite(sites, players, now);
    if (!selected) return idleState(now);
    if (playersNear(players, 'defenders', selected, KESTREL_OBJECTIVE_RULES.contestRadiusM, now)) {
      return idleState(now);
    }
    return {
      phase: 'arming',
      siteId: selected.id,
      progressMs: 0,
      deadlineAt: null,
      result: null,
      lastUpdatedAt: now
    };
  }

  if (state.phase === 'arming') {
    if (!currentSite) return idleState(now);
    const attackerHolding = playersNear(
      players, 'attackers', currentSite,
      KESTREL_OBJECTIVE_RULES.interactionRadiusM, now, true
    );
    const defenderContesting = playersNear(
      players, 'defenders', currentSite,
      KESTREL_OBJECTIVE_RULES.contestRadiusM, now
    );
    if (!attackerHolding || defenderContesting) return idleState(now);

    const progressMs = state.progressMs + elapsed;
    if (progressMs >= KESTREL_OBJECTIVE_RULES.armHoldMs) {
      return {
        phase: 'active',
        siteId: currentSite.id,
        progressMs: 0,
        deadlineAt: now + KESTREL_OBJECTIVE_RULES.stabilizationMs,
        result: null,
        lastUpdatedAt: now
      };
    }
    return { ...state, progressMs, lastUpdatedAt: now };
  }

  if (state.phase === 'active' || state.phase === 'disarming') {
    if (!currentSite) return idleState(now);
    if (now >= state.deadlineAt) {
      return {
        phase: 'complete',
        siteId: currentSite.id,
        progressMs: 0,
        deadlineAt: null,
        result: 'attackers',
        lastUpdatedAt: now
      };
    }

    const attackerContesting = playersNear(
      players, 'attackers', currentSite,
      KESTREL_OBJECTIVE_RULES.contestRadiusM, now
    );
    const defenderHolding = playersNear(
      players, 'defenders', currentSite,
      KESTREL_OBJECTIVE_RULES.interactionRadiusM, now, true
    );
    if (attackerContesting || !defenderHolding) {
      return {
        ...state,
        phase: 'active',
        progressMs: 0,
        lastUpdatedAt: now
      };
    }

    const progressMs = (state.phase === 'disarming' ? state.progressMs : 0) + elapsed;
    if (progressMs >= KESTREL_OBJECTIVE_RULES.disarmHoldMs) {
      return {
        phase: 'complete',
        siteId: currentSite.id,
        progressMs: 0,
        deadlineAt: null,
        result: 'defenders',
        lastUpdatedAt: now
      };
    }
    return { ...state, phase: 'disarming', progressMs, lastUpdatedAt: now };
  }

  return state;
}

export function isValidKestrelObjectiveSnapshot(objective) {
  if (!objective || typeof objective !== 'object' || Array.isArray(objective) ||
      Object.keys(objective).length !== 6 ||
      !OBJECTIVE_PHASES.includes(objective.phase) ||
      !(objective.siteId === null || SITE_IDS.includes(objective.siteId)) ||
      !Number.isFinite(objective.progressMs) || objective.progressMs < 0 ||
      (objective.deadlineAt !== null && !Number.isFinite(objective.deadlineAt)) ||
      !(objective.result === null || OUTCOMES.includes(objective.result)) ||
      (objective.lastUpdatedAt !== null && !Number.isFinite(objective.lastUpdatedAt))) {
    return false;
  }

  if (objective.phase === 'idle') {
    return objective.siteId === null && objective.progressMs === 0 &&
      objective.deadlineAt === null && objective.result === null;
  }
  if (objective.phase === 'arming') {
    return objective.siteId !== null &&
      objective.progressMs < KESTREL_OBJECTIVE_RULES.armHoldMs &&
      objective.deadlineAt === null && objective.result === null;
  }
  if (objective.phase === 'active') {
    return objective.siteId !== null && objective.progressMs === 0 &&
      objective.deadlineAt !== null && objective.result === null;
  }
  if (objective.phase === 'disarming') {
    return objective.siteId !== null &&
      objective.progressMs < KESTREL_OBJECTIVE_RULES.disarmHoldMs &&
      objective.deadlineAt !== null && objective.result === null;
  }
  return objective.siteId !== null && objective.progressMs === 0 &&
    objective.deadlineAt === null && OUTCOMES.includes(objective.result);
}
