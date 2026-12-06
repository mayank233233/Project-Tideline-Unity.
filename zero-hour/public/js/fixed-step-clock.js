/**
 * Converts variable render-frame time into a bounded number of fixed simulation ticks.
 * Movement uses the same 50 ms step on the client and server regardless of display FPS.
 */
export const DEFAULT_STEP_SECONDS = 0.05;
export const DEFAULT_MAX_FRAME_SECONDS = 0.2;
export const DEFAULT_MAX_STEPS_PER_FRAME = 4;
const FLOAT_EPSILON = 1e-9;

export class FixedStepClock {
  constructor({
    stepSeconds = DEFAULT_STEP_SECONDS,
    maxFrameSeconds = DEFAULT_MAX_FRAME_SECONDS,
    maxStepsPerFrame = DEFAULT_MAX_STEPS_PER_FRAME
  } = {}) {
    if (!Number.isFinite(stepSeconds) || stepSeconds <= 0) {
      throw new RangeError('stepSeconds must be positive and finite');
    }
    if (!Number.isFinite(maxFrameSeconds) || maxFrameSeconds <= 0) {
      throw new RangeError('maxFrameSeconds must be positive and finite');
    }
    if (!Number.isSafeInteger(maxStepsPerFrame) || maxStepsPerFrame < 1) {
      throw new RangeError('maxStepsPerFrame must be a positive safe integer');
    }
    this.stepSeconds = stepSeconds;
    this.maxFrameSeconds = maxFrameSeconds;
    this.maxStepsPerFrame = maxStepsPerFrame;
    this.accumulator = 0;
  }

  advance(frameElapsedSeconds) {
    if (!Number.isFinite(frameElapsedSeconds) || frameElapsedSeconds < 0) {
      throw new RangeError('frameElapsedSeconds must be finite and non-negative');
    }

    this.accumulator += Math.min(frameElapsedSeconds, this.maxFrameSeconds);
    const available = Math.floor((this.accumulator + FLOAT_EPSILON) / this.stepSeconds);
    const steps = Math.min(available, this.maxStepsPerFrame);
    this.accumulator -= steps * this.stepSeconds;

    if (this.accumulator < FLOAT_EPSILON) this.accumulator = 0;
    return steps;
  }

  reset() {
    this.accumulator = 0;
  }

  get remainderSeconds() {
    return this.accumulator;
  }
}
