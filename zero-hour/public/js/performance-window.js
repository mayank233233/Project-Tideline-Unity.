const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_TARGET_FPS = 30;
const DEFAULT_MAX_SAMPLES = 16_384;
const WINDOW_BOUNDARY_EPSILON_MS = 1e-6;
const FRAME_BUDGET_EPSILON_MS = 1e-6;
// The active-gameplay timestamp and frame interval should describe the same
// rendered frame. A larger mismatch means telemetry was not continuous.
const FRAME_CONTINUITY_EPSILON_MS = 2;

function percentile(values, fraction) {
  if (values.length === 0) return 0;
  const ordered = values.slice().sort((a, b) => a - b);
  const index = Math.min(ordered.length - 1, Math.floor((ordered.length - 1) * fraction));
  return ordered[index];
}

/**
 * Fixed-capacity, allocation-free-per-frame telemetry for the active gameplay
 * window. Percentiles are calculated only when snapshot() is requested.
 *
 * Frame intervals are wall-clock measurements; renderTimeMs is Babylon's
 * rolling CPU-side instrumentation value, not a GPU timer query.
 */
export class PerformanceWindow {
  constructor({
    windowMs = DEFAULT_WINDOW_MS,
    targetFps = DEFAULT_TARGET_FPS,
    maxSamples = DEFAULT_MAX_SAMPLES
  } = {}) {
    if (!Number.isFinite(windowMs) || windowMs <= 0 ||
        !Number.isFinite(targetFps) || targetFps <= 0 ||
        !Number.isSafeInteger(maxSamples) || maxSamples < 2) {
      throw new RangeError('invalid performance window configuration');
    }

    this.windowMs = windowMs;
    this.targetFps = targetFps;
    this.targetFrameMs = 1000 / targetFps;
    this.maxSamples = maxSamples;
    this.timestamps = new Float64Array(maxSamples);
    this.frameTimes = new Float64Array(maxSamples);
    this.renderTimes = new Float32Array(maxSamples);
    this.drawCalls = new Float32Array(maxSamples);
    this.activeMeshes = new Float32Array(maxSamples);
    this.cursor = 0;
    this.count = 0;
    this.lastTimestamp = -Infinity;
    this.lastObservedTimestamp = -Infinity;
    this.lastDiscontinuityTimestamp = -Infinity;
  }

  record(timestamp, frameTimeMs, renderTimeMs = 0, drawCalls = 0, activeMeshes = 0) {
    // Only strictly increasing timestamps can establish a new observation.
    if (!Number.isFinite(timestamp) || timestamp <= this.lastObservedTimestamp) {
      return false;
    }

    if (Number.isFinite(this.lastObservedTimestamp)) {
      const observedIntervalMs = timestamp - this.lastObservedTimestamp;
      if (!Number.isFinite(frameTimeMs) ||
          Math.abs(observedIntervalMs - frameTimeMs) > FRAME_CONTINUITY_EPSILON_MS) {
        this.lastDiscontinuityTimestamp = timestamp;
      }
    }
    this.lastObservedTimestamp = timestamp;

    // Avoid a temporary array and callback allocation on every rendered frame.
    const validSample =
      Number.isFinite(frameTimeMs) &&
      Number.isFinite(renderTimeMs) &&
      Number.isFinite(drawCalls) &&
      Number.isFinite(activeMeshes) &&
      frameTimeMs > 0 && frameTimeMs <= 2_000 &&
      renderTimeMs >= 0 && drawCalls >= 0 && activeMeshes >= 0;
    if (!validSample) {
      if (this.count > 0) this.lastDiscontinuityTimestamp = timestamp;
      return false;
    }

    const index = this.cursor;
    this.timestamps[index] = timestamp;
    this.frameTimes[index] = frameTimeMs;
    this.renderTimes[index] = renderTimeMs;
    this.drawCalls[index] = drawCalls;
    this.activeMeshes[index] = activeMeshes;
    this.cursor = (index + 1) % this.maxSamples;
    this.count = Math.min(this.count + 1, this.maxSamples);
    this.lastTimestamp = timestamp;
    return true;
  }

  snapshot(now = this.lastTimestamp) {
    if (!Number.isFinite(now)) now = 0;

    const frames = [];
    const renders = [];
    const draws = [];
    const meshes = [];
    let firstTimestamp = Infinity;
    let lastTimestamp = -Infinity;
    const oldestIndex = (this.cursor - this.count + this.maxSamples) % this.maxSamples;

    for (let offset = 0; offset < this.count; offset++) {
      const index = (oldestIndex + offset) % this.maxSamples;
      const timestamp = this.timestamps[index];
      if (timestamp > now + WINDOW_BOUNDARY_EPSILON_MS ||
          now - timestamp > this.windowMs + WINDOW_BOUNDARY_EPSILON_MS) continue;

      frames.push(this.frameTimes[index]);
      renders.push(this.renderTimes[index]);
      draws.push(this.drawCalls[index]);
      meshes.push(this.activeMeshes[index]);
      firstTimestamp = Math.min(firstTimestamp, timestamp);
      lastTimestamp = Math.max(lastTimestamp, timestamp);
    }

    if (frames.length === 0) {
      return {
        windowMs: this.windowMs,
        targetFps: this.targetFps,
        sampleCount: 0,
        measuredDurationMs: 0,
        averageFrameMs: 0,
        averageFps: 0,
        p50FrameMs: 0,
        p95FrameMs: 0,
        p95RenderTimeMs: 0,
        p95DrawCalls: 0,
        p95ActiveMeshes: 0,
        overBudgetFramePercent: 0,
        continuityReady: false,
        acceptanceReady: false,
        targetMet: false,
        status: 'warming-up'
      };
    }

    const averageFrameMs = frames.reduce((sum, value) => sum + value, 0) / frames.length;
    const overBudgetFrames = frames.reduce(
      (sum, value) => sum + (value > this.targetFrameMs ? 1 : 0), 0
    );
    const measuredDurationMs = Math.max(0, lastTimestamp - firstTimestamp);
    const windowStart = now - this.windowMs;
    // A pause/resume, skipped telemetry frame, or rejected long frame breaks
    // continuity. The gap must age out of the rolling window before acceptance.
    const continuityReady = this.lastDiscontinuityTimestamp <=
      windowStart + WINDOW_BOUNDARY_EPSILON_MS;
    const acceptanceReady = measuredDurationMs + WINDOW_BOUNDARY_EPSILON_MS >= this.windowMs &&
      continuityReady;
    const averageFps = averageFrameMs > 0
      ? Math.round((1000 / averageFrameMs) * 1_000_000) / 1_000_000
      : 0;
    const p95FrameMs = percentile(frames, 0.95);
    // Compare frame time against the frame budget. A tiny tolerance absorbs
    // floating-point rounding at an exact target such as 1000 / 30 ms.
    const targetMet = acceptanceReady &&
      averageFrameMs <= this.targetFrameMs + FRAME_BUDGET_EPSILON_MS &&
      p95FrameMs <= this.targetFrameMs + FRAME_BUDGET_EPSILON_MS;

    return {
      windowMs: this.windowMs,
      targetFps: this.targetFps,
      sampleCount: frames.length,
      measuredDurationMs,
      averageFrameMs,
      averageFps,
      p50FrameMs: percentile(frames, 0.50),
      p95FrameMs,
      p95RenderTimeMs: percentile(renders, 0.95),
      p95DrawCalls: percentile(draws, 0.95),
      p95ActiveMeshes: percentile(meshes, 0.95),
      overBudgetFramePercent: overBudgetFrames / frames.length * 100,
      continuityReady,
      acceptanceReady,
      targetMet,
      status: !acceptanceReady ? 'warming-up' : targetMet ? 'meets-target' : 'below-target'
    };
  }
}
