const DEFAULT_SENSITIVITY = 0.0025;
const DEFAULT_PITCH_LIMIT = Math.PI / 2 - 0.05;

/**
 * Input-to-camera controller shared by Pointer Lock and the right-mouse fallback.
 * DOM Y grows downward, so the single inversion occurs in applyMouseDelta().
 */
export class InputController {
  constructor({ sensitivity = DEFAULT_SENSITIVITY, pitchLimit = DEFAULT_PITCH_LIMIT } = {}) {
    if (!Number.isFinite(sensitivity) || sensitivity <= 0) throw new TypeError('sensitivity must be positive');
    if (!Number.isFinite(pitchLimit) || pitchLimit <= 0 || pitchLimit >= Math.PI / 2) throw new TypeError('pitchLimit must be between 0 and PI/2');
    this.sensitivity = sensitivity;
    this.pitchLimit = pitchLimit;
    this.yaw = 0;
    this.pitch = 0;
    this.keys = new Set();
    this.touchForward = 0;
    this.touchStrafe = 0;
    this.pointerLocked = false;
    this.rightMouseDown = false;
    this.mode = 'none';
    this.previousPointer = null;
  }

  applyMouseDelta(deltaX, deltaY) {
    const dx = Number.isFinite(deltaX) ? deltaX : 0;
    const dy = Number.isFinite(deltaY) ? deltaY : 0;
    this.yaw += dx * this.sensitivity;
    // The only vertical sign inversion: upward DOM movement (negative Y) raises pitch.
    this.pitch = Math.max(-this.pitchLimit, Math.min(this.pitchLimit, this.pitch - dy * this.sensitivity));
  }

  setPointerLock(locked) {
    this.pointerLocked = Boolean(locked);
    if (this.pointerLocked) this.rightMouseDown = false;
    this.mode = this.pointerLocked ? 'pointer-lock' : (this.rightMouseDown ? 'fallback' : 'none');
    // Never carry absolute coordinates across an input-mode transition.
    this.previousPointer = null;
  }

  pointerDown(event) {
    if (!event || event.button !== 2 || this.pointerLocked) return false;
    this.rightMouseDown = true;
    this.mode = 'fallback';
    this.previousPointer = { x: event.clientX, y: event.clientY };
    return true;
  }

  pointerUp(event) {
    if (!event || event.button !== 2) return false;
    this.rightMouseDown = false;
    this.previousPointer = null;
    if (!this.pointerLocked) this.mode = 'none';
    return true;
  }

  mouseMove(event) {
    if (!event) return false;
    if (this.pointerLocked) {
      this.applyMouseDelta(event.movementX, event.movementY);
      return true;
    }
    if (!this.rightMouseDown) return false;
    const x = Number(event.clientX);
    const y = Number(event.clientY);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (!this.previousPointer) {
      this.previousPointer = { x, y };
      return false;
    }
    const dx = x - this.previousPointer.x;
    const dy = y - this.previousPointer.y;
    this.previousPointer = { x, y };
    this.applyMouseDelta(dx, dy);
    return true;
  }

  setKey(code, pressed) {
    if (typeof code !== 'string' || !code) return;
    if (pressed) this.keys.add(code);
    else this.keys.delete(code);
  }

  setTouchMovement(forward, strafe) {
    this.touchForward = Number.isFinite(forward) ? Math.max(-1, Math.min(1, forward)) : 0;
    this.touchStrafe = Number.isFinite(strafe) ? Math.max(-1, Math.min(1, strafe)) : 0;
  }

  applyTouchLook(deltaX, deltaY) {
    this.applyMouseDelta(deltaX, deltaY);
  }

  clear() {
    this.keys.clear();
    this.setTouchMovement(0, 0);
    this.rightMouseDown = false;
    this.previousPointer = null;
    if (!this.pointerLocked) this.mode = 'none';
  }

  getMovement() {
    let forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0) + this.touchForward;
    let strafe = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0) + this.touchStrafe;
    const length = Math.hypot(forward, strafe);
    if (length > 1) {
      forward /= length;
      strafe /= length;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    return {
      x: sin * forward + cos * strafe,
      z: -cos * forward + sin * strafe,
      forward,
      strafe
    };
  }
}

export { DEFAULT_SENSITIVITY, DEFAULT_PITCH_LIMIT };
