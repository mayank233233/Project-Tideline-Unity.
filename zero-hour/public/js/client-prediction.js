import { stepMovement } from '../shared/movement.js';

const DEFAULT_STEP_SECONDS = 0.05;
const DEFAULT_MAX_PENDING = 128;

function applyMovementStep(step, position, input, seconds) {
  const next = step(position, input, seconds);
  // The server acknowledges a command even when a map solver rejects its
  // candidate state. In that case authority retains the last valid position;
  // prediction and replay must do the same rather than poisoning state with null.
  if (next === null) return { ...position };
  return copyPosition(next);
}

function copyPosition(position) {
  if (
    !position || typeof position !== 'object' ||
    typeof position.x !== 'number' || !Number.isFinite(position.x) ||
    typeof position.z !== 'number' || !Number.isFinite(position.z)
  ) {
    throw new TypeError('position must contain finite x and z values');
  }
  if (Object.prototype.hasOwnProperty.call(position, 'y')) {
    if (typeof position.y !== 'number' || !Number.isFinite(position.y)) {
      throw new TypeError('position.y must be finite when supplied');
    }
    return { x: position.x, y: position.y, z: position.z };
  }
  return { x: position.x, z: position.z };
}

/**
 * Client-side fixed-step prediction with server-acknowledged replay.
 * Each command represents exactly one 20 Hz simulation tick.
 */
export class ClientPrediction {
  constructor({
    position,
    stepSeconds = DEFAULT_STEP_SECONDS,
    maxPending = DEFAULT_MAX_PENDING,
    movementStep = null
  } = {}) {
    if (!Number.isFinite(stepSeconds) || stepSeconds <= 0) {
      throw new RangeError('stepSeconds must be positive and finite');
    }
    if (!Number.isSafeInteger(maxPending) || maxPending < 1) {
      throw new RangeError('maxPending must be a positive safe integer');
    }
    if (movementStep !== null && typeof movementStep !== 'function') {
      throw new TypeError('movementStep must be a function when supplied');
    }
    this.stepSeconds = stepSeconds;
    this.maxPending = maxPending;
    // The default remains the original training-range profile. A map-specific
    // deterministic step can be injected with its immutable collision indexes.
    this.movementStep = movementStep || ((position, input, seconds) =>
      stepMovement(position, input, input.yaw, seconds));
    this.authoritativePosition = copyPosition(position);
    this.predictedPosition = copyPosition(position);
    this.pendingInputs = [];
    this.lastSequence = 0;
    this.lastAcknowledgedSequence = 0;
  }

  predict(command) {
    if (!command || typeof command !== 'object') {
      throw new TypeError('command must be an object');
    }
    if (!Number.isSafeInteger(command.sequence) || command.sequence !== this.lastSequence + 1) {
      throw new RangeError('input sequence must increase by exactly one');
    }
    if (this.pendingInputs.length >= this.maxPending) {
      throw new RangeError('pending input limit reached');
    }
    if (
      typeof command.forward !== 'number' || !Number.isFinite(command.forward) ||
      Math.abs(command.forward) > 1 ||
      typeof command.strafe !== 'number' || !Number.isFinite(command.strafe) ||
      Math.abs(command.strafe) > 1 ||
      typeof command.yaw !== 'number' || !Number.isFinite(command.yaw) ||
      command.yaw < -Math.PI || command.yaw > Math.PI
    ) {
      throw new RangeError('input command is outside the network protocol bounds');
    }

    const input = {
      sequence: command.sequence,
      forward: command.forward,
      strafe: command.strafe,
      yaw: command.yaw
    };
    this.predictedPosition = applyMovementStep(
      this.movementStep, this.predictedPosition, input, this.stepSeconds
    );
    this.pendingInputs.push(input);
    this.lastSequence = input.sequence;
    return { ...this.predictedPosition };
  }

  reconcile(authoritativePosition, acknowledgement) {
    const authoritative = copyPosition(authoritativePosition);
    if (!Number.isSafeInteger(acknowledgement) || acknowledgement < 0) {
      throw new RangeError('acknowledgement must be a non-negative safe integer');
    }
    if (acknowledgement < this.lastAcknowledgedSequence) return false;
    if (acknowledgement > this.lastSequence) {
      throw new RangeError('server acknowledged an input that was never sent');
    }

    this.authoritativePosition = authoritative;
    this.lastAcknowledgedSequence = acknowledgement;
    while (
      this.pendingInputs.length &&
      this.pendingInputs[0].sequence <= acknowledgement
    ) {
      this.pendingInputs.shift();
    }

    let replayed = { ...authoritative };
    for (const input of this.pendingInputs) {
      replayed = applyMovementStep(this.movementStep, replayed, input, this.stepSeconds);
    }
    this.predictedPosition = replayed;
    return true;
  }

  get pendingCount() {
    return this.pendingInputs.length;
  }
}
