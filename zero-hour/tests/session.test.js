import test from 'node:test';
import assert from 'node:assert/strict';
import { BeaconSession } from '../public/js/session.js';

test('starts a clean 90-second beacon survey', () => {
  const s = new BeaconSession(90000);
  const v = s.start(1000);
  assert.equal(v.active, true); assert.equal(v.remainingMs, 90000); assert.equal(v.score, 0); assert.equal(v.scans, 0);
});
test('records verified and unverified scans with score and rate', () => {
  const s = new BeaconSession(90000, 150); s.start(100);
  s.recordScan(true); s.recordScan(false); s.recordScan(true);
  assert.deepEqual(s.snapshot(200), {active:true,paused:false,completed:false,remainingMs:89900,scans:3,confirmed:2,score:300,scanRate:67});
});
test('pause freezes the timer and resume moves the deadline forward', () => {
  const s = new BeaconSession(10000); s.start(100);
  assert.equal(s.pause(4100), true); assert.equal(s.snapshot(30000).remainingMs, 6000);
  assert.equal(s.tick(30000), false); assert.equal(s.recordScan(true), false);
  assert.equal(s.resume(30000), true); assert.equal(s.tick(35999), false);
  assert.equal(s.tick(36000), true); assert.equal(s.snapshot(36000).completed, true);
});
test('finishes once and ignores later scans', () => {
  const s = new BeaconSession(1000); s.start(0);
  assert.equal(s.tick(1000), true); assert.equal(s.tick(1001), false);
  assert.equal(s.recordScan(true), false); assert.equal(s.resume(2000), false);
  assert.equal(s.snapshot(2000).remainingMs, 0);
});
test('restart clears prior survey metrics', () => {
  const s = new BeaconSession(500); s.start(100); s.recordScan(true); s.tick(600);
  const v=s.start(800); assert.equal(v.active,true); assert.equal(v.score,0); assert.equal(v.scans,0); assert.equal(v.remainingMs,500);
});
test('rejects invalid durations, timestamps and scan result types', () => {
  assert.throws(()=>new BeaconSession(0),RangeError); assert.throws(()=>new BeaconSession(1000,-1),RangeError);
  const s=new BeaconSession(); assert.throws(()=>s.start(Number.NaN),RangeError);
  s.start(10); assert.throws(()=>s.snapshot(-1),RangeError); assert.throws(()=>s.recordScan(1),TypeError);
});
