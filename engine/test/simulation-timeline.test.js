import test from 'node:test';
import assert from 'node:assert/strict';
import { simulationFrame } from '../test-support/browser/simulation-timeline.js';

const view = { speed: 2, startOffsetMs: 1000, sourceDurationMs: 5000, events: [
  {timeMs: 100, voices: [{key: 'Q', durationMs: 300}, {key: 'A', durationMs: 100}]},
  {timeMs: 200, voices: [{key: 'Q', durationMs: 500}]},
] };
test('audition maps media time to score time once and holds overlapping keys', () => {
  const frame = simulationFrame(view, 250, true);
  assert.equal(frame.sourceTimeMs, 1500);
  assert.equal(frame.progress, 0.3);
  assert.deepEqual(frame.activeKeys, ['Q']);
  assert.equal(frame.noteIndex, 3);
  assert.equal(frame.totalNotes, 3);
});
test('pause clears keys but preserves position; backward seek and stop recompute', () => {
  assert.deepEqual(simulationFrame(view, 250, false).activeKeys, []);
  assert.deepEqual(simulationFrame(view, 100, true).activeKeys, ['Q', 'A']);
  const stopped = simulationFrame(view, 0, false);
  assert.equal(stopped.sourceTimeMs, 1000);
  assert.equal(stopped.noteIndex, 0);
  assert.deepEqual(simulationFrame(view, 9000, true).activeKeys, []);
  assert.equal(simulationFrame(view, 9000, true).progress, 1);
});
