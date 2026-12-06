const TAU = Math.PI * 2;
function shortestAngleDelta(from, to) {
  return ((to - from + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

/** Server-time interpolation with a bounded history and no cross-machine epoch comparison. */
export class SnapshotBuffer {
  constructor({ delayMs = 100, maxSamples = 8 } = {}) {
    if (!Number.isFinite(delayMs) || delayMs < 0) throw new TypeError('delayMs must be non-negative');
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 2) throw new TypeError('maxSamples must be an integer of at least 2');
    this.delayMs = delayMs;
    this.maxSamples = maxSamples;
    this.samples = [];
    this.lastSequence = -1;
  }

  push(snapshot, receivedAt) {
    if (!snapshot || !Number.isSafeInteger(snapshot.sequence) || snapshot.sequence <= this.lastSequence) return false;
    if (!Number.isSafeInteger(snapshot.serverTime) || snapshot.serverTime <= 0) return false;
    if (![snapshot.x, snapshot.z, snapshot.yaw, receivedAt].every(Number.isFinite) ||
        (Object.prototype.hasOwnProperty.call(snapshot, 'y') && !Number.isFinite(snapshot.y))) return false;
    const previous = this.samples[this.samples.length - 1];
    if (previous && snapshot.serverTime <= previous.serverTime) return false;
    this.samples.push({
      sequence: snapshot.sequence, serverTime: snapshot.serverTime,
      x: snapshot.x, ...(Object.prototype.hasOwnProperty.call(snapshot, 'y') ? { y: snapshot.y } : {}),
      z: snapshot.z, yaw: snapshot.yaw, receivedAt
    });
    this.lastSequence = snapshot.sequence;
    if (this.samples.length > this.maxSamples) this.samples.splice(0, this.samples.length - this.maxSamples);
    return true;
  }

  sample(now, out = {}) {
    if (!Number.isFinite(now) || this.samples.length === 0) return null;
    const latest = this.samples[this.samples.length - 1];
    const estimatedServerNow = latest.serverTime + Math.max(0, now - latest.receivedAt);
    const renderAtServerTime = estimatedServerNow - this.delayMs;
    const first = this.samples[0];
    if (renderAtServerTime <= first.serverTime) return this.copy(first, out, renderAtServerTime, 'oldest');

    for (let i = 1; i < this.samples.length; i++) {
      const next = this.samples[i];
      if (renderAtServerTime > next.serverTime) continue;
      const previous = this.samples[i - 1];
      const span = next.serverTime - previous.serverTime;
      const alpha = Math.max(0, Math.min(1, (renderAtServerTime - previous.serverTime) / span));
      out.sequence = next.sequence;
      out.serverTime = renderAtServerTime;
      out.x = previous.x + (next.x - previous.x) * alpha;
      if (Number.isFinite(previous.y) && Number.isFinite(next.y)) {
        out.y = previous.y + (next.y - previous.y) * alpha;
      }
      out.z = previous.z + (next.z - previous.z) * alpha;
      out.yaw = previous.yaw + shortestAngleDelta(previous.yaw, next.yaw) * alpha;
      out.interpolationAlpha = alpha;
      out.interpolationMode = 'interpolated';
      return out;
    }
    return this.copy(latest, out, renderAtServerTime, 'latest');
  }

  copy(sample, out, renderAtServerTime = sample.serverTime, mode = 'held') {
    out.sequence = sample.sequence;
    out.serverTime = renderAtServerTime;
    out.x = sample.x;
    if (Number.isFinite(sample.y)) out.y = sample.y;
    else delete out.y;
    out.z = sample.z;
    out.yaw = sample.yaw;
    out.interpolationAlpha = 0;
    out.interpolationMode = mode;
    return out;
  }

  clear() {
    this.samples.length = 0;
    this.lastSequence = -1;
  }
}
