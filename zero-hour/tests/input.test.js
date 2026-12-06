import test from 'node:test';
import assert from 'node:assert/strict';
import { InputController } from '../public/js/input.js';

const closeTo = (actual, expected, epsilon = 1e-10) => assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);

test('Pointer Lock: moving mouse upward makes the camera look up', () => {
  const input = new InputController();
  input.setPointerLock(true);
  input.mouseMove({ movementX: 0, movementY: -20 });
  assert.ok(input.pitch > 0);
});

test('Pointer Lock: moving mouse downward makes the camera look down', () => {
  const input = new InputController();
  input.setPointerLock(true);
  input.mouseMove({ movementX: 0, movementY: 20 });
  assert.ok(input.pitch < 0);
});

test('right-mouse fallback: upward and downward movement use the same vertical convention', () => {
  const up = new InputController();
  up.pointerDown({ button: 2, clientX: 100, clientY: 100 });
  up.mouseMove({ clientX: 100, clientY: 80 });
  assert.ok(up.pitch > 0);

  const down = new InputController();
  down.pointerDown({ button: 2, clientX: 100, clientY: 100 });
  down.mouseMove({ clientX: 100, clientY: 120 });
  assert.ok(down.pitch < 0);
});

test('horizontal movement changes yaw without changing pitch', () => {
  const input = new InputController();
  input.setPointerLock(true);
  input.mouseMove({ movementX: 40, movementY: 0 });
  closeTo(input.yaw, 40 * input.sensitivity);
  closeTo(input.pitch, 0);
});

test('Pointer Lock and fallback use identical sensitivity', () => {
  const locked = new InputController();
  locked.setPointerLock(true);
  locked.mouseMove({ movementX: 24, movementY: -12 });

  const fallback = new InputController();
  fallback.pointerDown({ button: 2, clientX: 200, clientY: 200 });
  fallback.mouseMove({ clientX: 224, clientY: 188 });
  closeTo(fallback.yaw, locked.yaw);
  closeTo(fallback.pitch, locked.pitch);
});

test('switching modes resets fallback coordinates and cannot create a camera jump', () => {
  const input = new InputController();
  input.setPointerLock(true);
  input.mouseMove({ movementX: 30, movementY: 15 });
  const yawBefore = input.yaw;
  const pitchBefore = input.pitch;

  input.setPointerLock(false);
  input.pointerDown({ button: 2, clientX: 900, clientY: 700 });
  input.mouseMove({ clientX: 900, clientY: 700 });
  closeTo(input.yaw, yawBefore);
  closeTo(input.pitch, pitchBefore);
});

test('WASD movement is relative to camera yaw', () => {
  const input = new InputController();
  input.setKey('KeyW', true);
  let movement = input.getMovement();
  closeTo(movement.x, 0);
  closeTo(movement.z, -1);

  input.yaw = Math.PI / 2;
  movement = input.getMovement();
  closeTo(movement.x, 1);
  closeTo(movement.z, 0);
});

test('diagonal WASD input is normalized', () => {
  const input = new InputController();
  input.setKey('KeyW', true);
  input.setKey('KeyD', true);
  const movement = input.getMovement();
  closeTo(Math.hypot(movement.x, movement.z), 1);
});

test('focus reset clears held keys and fallback mouse state', () => {
  const input = new InputController();
  input.setKey('KeyW', true);
  input.setKey('KeyA', true);
  input.pointerDown({ button: 2, clientX: 10, clientY: 10 });
  input.clear();
  assert.equal(input.keys.size, 0);
  assert.equal(input.rightMouseDown, false);
  assert.equal(input.previousPointer, null);
  assert.equal(input.mode, 'none');
  closeTo(input.getMovement().x, 0);
  closeTo(input.getMovement().z, 0);
});

test('pitch is clamped at both camera limits', () => {
  const input = new InputController();
  input.setPointerLock(true);
  input.mouseMove({ movementY: -100000, movementX: 0 });
  closeTo(input.pitch, input.pitchLimit);
  input.mouseMove({ movementY: 200000, movementX: 0 });
  closeTo(input.pitch, -input.pitchLimit);
});


test('touch movement is clamped and combined with keyboard movement', () => {
  const input = new InputController();
  input.setTouchMovement(2, -2);
  let movement = input.getMovement();
  closeTo(movement.forward, 1 / Math.sqrt(2));
  closeTo(movement.strafe, -1 / Math.sqrt(2));
  input.setKey('KeyW', true);
  movement = input.getMovement();
  closeTo(Math.hypot(movement.forward, movement.strafe), 1);
});

test('touch look shares mouse sensitivity and vertical convention', () => {
  const input = new InputController();
  input.applyTouchLook(20, -10);
  closeTo(input.yaw, 20 * input.sensitivity);
  closeTo(input.pitch, 10 * input.sensitivity);
});

test('clear resets touch movement', () => {
  const input = new InputController();
  input.setTouchMovement(1, 0.5);
  input.clear();
  closeTo(input.getMovement().forward, 0);
  closeTo(input.getMovement().strafe, 0);
});
