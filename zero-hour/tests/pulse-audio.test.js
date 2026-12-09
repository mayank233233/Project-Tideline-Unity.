import test from 'node:test';
import assert from 'node:assert/strict';
import { PulseAudio } from '../public/js/pulse-audio.js';

class FakeAudioParam {
  constructor() { this.events = []; }
  setValueAtTime(value, time) { this.events.push(['set', value, time]); }
  linearRampToValueAtTime(value, time) { this.events.push(['linear', value, time]); }
  exponentialRampToValueAtTime(value, time) { this.events.push(['exponential', value, time]); }
}

class FakeAudioNode {
  constructor(kind) {
    this.kind = kind;
    this.frequency = new FakeAudioParam();
    this.gain = new FakeAudioParam();
    this.connections = [];
    this.type = 'sine';
  }
  connect(destination) { this.connections.push(destination); return destination; }
  disconnect() { this.connections = []; }
  start(time) { this.startedAt = time; }
  stop(time) { this.stoppedAt = time; }
}

class FakeAudioContext {
  static instances = [];
  constructor() {
    this.currentTime = 12;
    this.state = 'running';
    this.destination = { kind: 'destination' };
    this.oscillators = [];
    FakeAudioContext.instances.push(this);
  }
  createOscillator() {
    const node = new FakeAudioNode('oscillator');
    this.oscillators.push(node);
    return node;
  }
  createGain() { return new FakeAudioNode('gain'); }
}

test('audio safely reports unavailable when the browser has no Web Audio API', () => {
  const audio = new PulseAudio({ AudioContextClass: null });
  assert.equal(audio.available, false);
  assert.equal(audio.playDischarge(), false);
  assert.equal(audio.playHitConfirm(), false);
  assert.equal(audio.playRecharge(), false);
  assert.equal(audio.playDamageAlert(), false);
});

test('Arc Pulse discharge uses three layered synthetic tones and cycles profiles', () => {
  FakeAudioContext.instances.length = 0;
  const audio = new PulseAudio({ AudioContextClass: FakeAudioContext });
  assert.equal(audio.playDischarge(), true);
  assert.equal(audio.playDischarge(), true);
  assert.equal(FakeAudioContext.instances.length, 1, 'one context is reused');
  const context = FakeAudioContext.instances[0];
  assert.equal(context.oscillators.length, 6);
  assert.notEqual(
    context.oscillators[0].frequency.events[0][1],
    context.oscillators[3].frequency.events[0][1],
    'successive discharges use different fictional tone profiles'
  );
  for (const oscillator of context.oscillators) {
    assert.ok(oscillator.connections.length > 0);
    assert.ok(oscillator.stoppedAt > oscillator.startedAt);
  }
});

test('hit confirmation and incoming-hit alert each schedule distinct UI tones', () => {
  FakeAudioContext.instances.length = 0;
  const audio = new PulseAudio({ AudioContextClass: FakeAudioContext });
  assert.equal(audio.playHitConfirm(), true);
  assert.equal(audio.playDamageAlert(), true);
  const context = FakeAudioContext.instances[0];
  assert.equal(context.oscillators.length, 4);
  assert.ok(context.oscillators[1].startedAt > context.oscillators[0].startedAt);
  assert.ok(context.oscillators[3].startedAt > context.oscillators[2].startedAt);
});

test('charge-ready feedback schedules a short two-tone synthetic chime', () => {
  FakeAudioContext.instances.length = 0;
  const audio = new PulseAudio({ AudioContextClass: FakeAudioContext });
  assert.equal(audio.playRecharge(), true);
  const context = FakeAudioContext.instances[0];
  assert.equal(context.oscillators.length, 2);
  assert.ok(context.oscillators[1].startedAt > context.oscillators[0].startedAt);
  assert.ok(context.oscillators.every(node => node.stoppedAt > node.startedAt));
});
