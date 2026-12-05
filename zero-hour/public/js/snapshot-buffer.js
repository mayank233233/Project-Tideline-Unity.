const TAU = Math.PI * 2;

function shortestAngleDelta(from, to) {
  return ((to - from + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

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
    if (![snapshot.x, snapshot.z, snapshot.yaw, receivedAt].every(Number.isFinite)) return false;
    this.samples.push({ sequence: snapshot.sequence, x: snapshot.x, z: snapshot.z, yaw: snapshot.yaw, receivedAt });
    this.lastSequence = snapshot.sequence;
    if (this.samples.length > this.maxSamples) this.samples.splice(0, this.samples.length - this.maxSamples);
    return true;
  }

  sample(now, out = {}) {
    if (!Number.isFinite(now) || this.samples.length === 0) return null;
    const renderAt = now - this.delayMs;
    const first = this.samples[0];
    if (renderAt <= first.receivedAt) return this.copy(first, out);

    for (let i = 1; i < this.samples.length; i++) {
      const next = this.samples[i];
      if (renderAt > next.receivedAt) continue;
      const previous = this.samples[i - 1];
      const span = next.receivedAt - previous.receivedAt;
      const alpha = span > 0 ? Math.max(0, Math.min(1, (renderAt - previous.receivedAt) / span)) : 1;
      out.sequence = next.sequence;
      out.x = previous.x + (next.x - previous.x) * alpha;
      out.z = previous.z + (next.z - previous.z) * alpha;
      out.yaw = previous.yaw + shortestAngleDelta(previous.yaw, next.yaw) * alpha;
      return out;
    }
    return this.copy(this.samples[this.samples.length - 1], out);
  }

  copy(sample, out) {
    out.sequence = sample.sequence;
    out.x = sample.x;
    out.z = sample.z;
    out.yaw = sample.yaw;
    return out;
  }

  clear() {
    this.samples.length = 0;
    this.lastSequence = -1;
  }
}
