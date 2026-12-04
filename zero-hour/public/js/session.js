function assertTimestamp(value, name) {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite timestamp.`);
  }
}
export class BeaconSession {
  constructor(durationMs = 90000, pointsPerBeacon = 100) {
    if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new RangeError('Session duration must be a positive safe integer.');
    if (!Number.isSafeInteger(pointsPerBeacon) || pointsPerBeacon < 0) throw new RangeError('Points per beacon must be a non-negative safe integer.');
    this.durationMs = durationMs;
    this.pointsPerBeacon = pointsPerBeacon;
    this.reset();
  }
  reset() {
    this.active = false; this.paused = false; this.completed = false;
    this.startedAt = null; this.endsAt = null; this.remainingMs = this.durationMs;
    this.scans = 0; this.confirmed = 0; this.score = 0;
  }
  start(now) {
    assertTimestamp(now, 'Start time'); this.reset(); this.active = true;
    this.startedAt = now; this.endsAt = now + this.durationMs; return this.snapshot(now);
  }
  pause(now) {
    assertTimestamp(now, 'Pause time');
    if (!this.active || this.paused || this.completed) return false;
    if (this.tick(now)) return false;
    this.remainingMs = Math.max(0, this.endsAt - now); this.paused = true; return true;
  }
  resume(now) {
    assertTimestamp(now, 'Resume time');
    if (!this.active || !this.paused || this.completed) return false;
    this.endsAt = now + this.remainingMs; this.paused = false; return true;
  }
  recordScan(verifiedBeacon) {
    if (typeof verifiedBeacon !== 'boolean') throw new TypeError('verifiedBeacon must be a boolean.');
    if (!this.active || this.paused || this.completed) return false;
    this.scans += 1;
    if (verifiedBeacon) { this.confirmed += 1; this.score += this.pointsPerBeacon; }
    return true;
  }
  tick(now) {
    assertTimestamp(now, 'Current time');
    if (!this.active || this.paused || this.completed) return false;
    this.remainingMs = Math.max(0, this.endsAt - now);
    if (this.remainingMs > 0) return false;
    this.active = false; this.completed = true; this.paused = false; return true;
  }
  snapshot(now) {
    assertTimestamp(now, 'Snapshot time');
    const remainingMs = this.active && !this.paused ? Math.max(0, this.endsAt - now) : this.remainingMs;
    return Object.freeze({
      active: this.active, paused: this.paused, completed: this.completed, remainingMs,
      scans: this.scans, confirmed: this.confirmed, score: this.score,
      scanRate: this.scans === 0 ? 0 : Math.round((this.confirmed / this.scans) * 100)
    });
  }
}
