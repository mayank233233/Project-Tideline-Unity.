import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceWindow } from '../public/js/performance-window.js';

test('a 60-second stable 30 FPS window is eligible and meets the target', () => {
  const monitor = new PerformanceWindow({ windowMs: 60_000, targetFps: 30, maxSamples: 2_000 });
  const frameMs = 1000 / 30;

  for (let frame = 0; frame <= 1_800; frame++) {
    assert.equal(monitor.record(frame * frameMs, frameMs, 5, 8, 12), true);
  }

  const report = monitor.snapshot();
  assert.equal(report.acceptanceReady, true);
  assert.equal(report.targetMet, true);
  assert.equal(report.status, 'meets-target');
  assert.ok(report.averageFps >= 30);
  assert.ok(report.p95FrameMs <= 1000 / 30);
});

test('a full measurement window below 30 FPS fails the target', () => {
  const monitor = new PerformanceWindow({ windowMs: 1_000, targetFps: 30, maxSamples: 100 });
  const frameMs = 40;
  for (let frame = 0; frame <= 25; frame++) {
    monitor.record(frame * frameMs, frameMs, 18, 20, 24);
  }

  const report = monitor.snapshot();
  assert.equal(report.acceptanceReady, true);
  assert.equal(report.targetMet, false);
  assert.equal(report.status, 'below-target');
  assert.ok(report.averageFps < 30);
});


test('a pause or skipped telemetry interval breaks the 60-second continuous acceptance window', () => {
  const monitor = new PerformanceWindow({ windowMs: 1_000, targetFps: 30, maxSamples: 256 });

  for (let time = 0; time <= 500; time += 10) {
    assert.equal(monitor.record(time, 10, 4, 2, 3), true);
  }

  // Simulate gameplay being paused while the render loop continues. The
  // current frame interval is 10 ms, but 250 ms passed since the last sample.
  assert.equal(monitor.record(750, 10, 4, 2, 3), true);
  for (let time = 760; time <= 1_500; time += 10) {
    assert.equal(monitor.record(time, 10, 4, 2, 3), true);
  }

  const interrupted = monitor.snapshot(1_500);
  assert.equal(interrupted.measuredDurationMs, 1_000);
  assert.equal(interrupted.continuityReady, false);
  assert.equal(interrupted.acceptanceReady, false);
  assert.equal(interrupted.targetMet, false);
  assert.equal(interrupted.status, 'warming-up');

  for (let time = 1_510; time <= 1_750; time += 10) {
    assert.equal(monitor.record(time, 10, 4, 2, 3), true);
  }

  const recovered = monitor.snapshot(1_750);
  assert.equal(recovered.measuredDurationMs, 1_000);
  assert.equal(recovered.continuityReady, true);
  assert.equal(recovered.acceptanceReady, true);
  assert.equal(recovered.targetMet, true);
});

test('short samples cannot be reported as a sustained hardware pass', () => {
  const monitor = new PerformanceWindow({ windowMs: 60_000, targetFps: 30 });
  for (let frame = 0; frame <= 100; frame++) {
    monitor.record(frame * 16.67, 16.67, 4, 7, 10);
  }

  const report = monitor.snapshot(1_667);
  assert.equal(report.acceptanceReady, false);
  assert.equal(report.targetMet, false);
  assert.equal(report.status, 'warming-up');
});

test('P95 detects intermittent frame-time spikes even when average FPS is high', () => {
  const monitor = new PerformanceWindow({ windowMs: 948, targetFps: 30, maxSamples: 128 });
  let timestamp = 0;
  for (let frame = 0; frame <= 100; frame++) {
    const frameMs = frame % 10 === 0 ? 55 : 29;
    if (frame > 0) timestamp += frameMs;
    monitor.record(timestamp, frameMs, 7, 12, 18);
  }

  const report = monitor.snapshot();
  assert.equal(report.acceptanceReady, true);
  assert.equal(report.targetMet, false);
  assert.ok(report.p95FrameMs > 1000 / 30);
  assert.ok(report.overBudgetFramePercent > 0);
});

test('the ring buffer keeps only samples within the rolling time window', () => {
  const monitor = new PerformanceWindow({ windowMs: 100, targetFps: 30, maxSamples: 4 });
  monitor.record(0, 50);
  monitor.record(50, 50);
  monitor.record(100, 50);
  monitor.record(150, 50);
  monitor.record(200, 50);

  const report = monitor.snapshot(200);
  assert.equal(report.sampleCount, 3);
  assert.equal(report.measuredDurationMs, 100);
});

test('invalid and non-monotonic samples are rejected', () => {
  const monitor = new PerformanceWindow();
  assert.equal(monitor.record(10, 10), true);
  assert.equal(monitor.record(10, 10), false);
  assert.equal(monitor.record(9, 10), false);
  assert.equal(monitor.record(20, 0), false);
  assert.equal(monitor.record(30, 10, -1), false);
  assert.equal(monitor.record(40, 10, 5, NaN), false);
  assert.equal(monitor.snapshot(40).sampleCount, 1);
});
