import test from 'node:test';
import assert from 'node:assert/strict';
import { PerformanceWindow } from '../public/js/performance-window.js';

test('a 60-second stable 30 FPS window is eligible and meets the target', () => {
  const monitor = new PerformanceWindow({ windowMs: 60_000, targetFps: 30, maxSamples: 2_000 });
  const frameMs = 1000 / 30;

  for (let frame = 0; frame <= 1_800; frame++) {
    assert.equal(monitor.record(frame * frameMs, frameMs, 5, 8, 12), true);
  }

  const report = monitor.snapshot(60_000);
  assert.equal(report.acceptanceReady, true);
  assert.equal(report.targetMet, true);
  assert.equal(report.status, 'meets-target');
  assert.ok(report.averageFps >= 30);
  assert.ok(report.p95FrameMs <= 1000 / 30);
});

test('a full measurement window below 30 FPS fails the target', () => {
  const monitor = new PerformanceWindow({ windowMs: 1_000, targetFps: 30, maxSamples: 100 });
  for (let frame = 0; frame <= 30; frame++) {
    monitor.record(frame * (1000 / 30), 40, 18, 20, 24);
  }

  const report = monitor.snapshot(1_000);
  assert.equal(report.acceptanceReady, true);
  assert.equal(report.targetMet, false);
  assert.equal(report.status, 'below-target');
  assert.ok(report.averageFps < 30);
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
  const monitor = new PerformanceWindow({ windowMs: 1_000, targetFps: 30, maxSamples: 100 });
  for (let frame = 0; frame <= 100; frame++) {
    const time = frame * 10;
    const frameMs = frame % 10 === 0 ? 55 : 29;
    monitor.record(time, frameMs, 7, 12, 18);
  }

  const report = monitor.snapshot(1_000);
  assert.equal(report.acceptanceReady, true);
  assert.equal(report.targetMet, false);
  assert.ok(report.p95FrameMs > 1000 / 30);
  assert.ok(report.overBudgetFramePercent > 0);
});

test('the ring buffer keeps only samples within the rolling time window', () => {
  const monitor = new PerformanceWindow({ windowMs: 100, targetFps: 30, maxSamples: 4 });
  monitor.record(0, 20);
  monitor.record(50, 20);
  monitor.record(100, 20);
  monitor.record(150, 20);
  monitor.record(200, 20);

  const report = monitor.snapshot(200);
  assert.equal(report.sampleCount, 3);
  assert.equal(report.measuredDurationMs, 100);
});

test('invalid and non-monotonic samples are rejected', () => {
  const monitor = new PerformanceWindow();
  assert.equal(monitor.record(10, 16), true);
  assert.equal(monitor.record(10, 16), false);
  assert.equal(monitor.record(9, 16), false);
  assert.equal(monitor.record(20, 0), false);
  assert.equal(monitor.record(30, 16, -1), false);
  assert.equal(monitor.record(40, 16, 5, NaN), false);
  assert.equal(monitor.snapshot(40).sampleCount, 1);
});
