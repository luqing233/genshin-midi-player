import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../src/player.js';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { setAudioSpeed } from '../test-support/browser/audio-speed.js';
import { simulationFrame } from '../test-support/browser/simulation-timeline.js';

function fixture() {
  let now = 1000;
  const frames = [];
  let releases = 0;
  const player = new Player({ now: () => now, createHotkeyBridge: false, keyboard: {
    ensureStarted: async () => {},
    prepare: async () => {},
    applyFrame: async (...frame) => frames.push(frame),
    releaseAll: async () => { releases++; }, dispose() {},
  }});
  const song = { durationMs: 16000, tracks: [{ index: 0 }], notes: [
    { midi: 60, startMs: 0, durationMs: 10000, velocity: 100, track: 0, channel: 0 },
    { midi: 64, startMs: 12000, durationMs: 4000, velocity: 100, track: 0, channel: 0 },
  ] };
  const request = { song, songId: 'speed-test', instrumentId: 'trumpet', options: { leadIn: 0, arrangementMode: 'direct' } };
  return { player, request, frames, get releases() { return releases; }, advance: ms => { now += ms; } };
}

test('live speed preserves source position, cursor and held wind note without retriggering', async () => {
  const f = fixture();
  try {
    await f.player.play(f.request);
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.ok(f.player.activeKeys.length > 0);
    f.advance(2500);
    const before = f.player.getStatus(), frames = f.frames.length, releases = f.releases;
    const held = [...f.player.heldCounts];
    const after = f.player.setSpeed(2);
    assert.equal(after.sourceTimeMs, before.sourceTimeMs);
    assert.equal(after.groupIndex, before.groupIndex);
    assert.equal(after.noteIndex, before.noteIndex);
    assert.equal(after.state, 'playing');
    assert.deepEqual([...f.player.heldCounts], held);
    assert.equal(f.frames.length, frames);
    assert.equal(f.releases, releases);
    assert.equal(f.player.startAt + f.player.timeline[f.player.cursor].timeMs, 7250);
    f.advance(1000);
    assert.equal(f.player.getStatus().sourceTimeMs, 4500);
    f.player.setSpeed(.5);
    assert.equal(f.player.getStatus().sourceTimeMs, 4500);
    f.advance(1000);
    assert.equal(f.player.getStatus().sourceTimeMs, 5000);
  } finally { f.player.dispose(); }
});

test('pause, speed change and resume retain the musical position at non-unit speed', async () => {
  const f = fixture();
  try {
    await f.player.play({ ...f.request, options: { ...f.request.options, speed: 2 } });
    f.advance(2000);
    assert.equal(f.player.pause().sourceTimeMs, 4000);
    f.player.setSpeed(.5);
    f.advance(3000);
    assert.equal(f.player.getStatus().sourceTimeMs, 4000);
    assert.equal(f.player.state, 'paused');
    await f.player.resume();
    assert.equal(f.player.getStatus().sourceTimeMs, 4000);
    assert.equal(f.player.getStatus().speed, .5);
    f.advance(1000);
    assert.equal(f.player.getStatus().sourceTimeMs, 4500);
  } finally { f.player.dispose(); }
});

test('countdown speed changes do not restart countdown or emit keys', async () => {
  const f = fixture();
  try {
    await f.player.play({ ...f.request, options: { ...f.request.options, leadIn: 10 } });
    const end = f.player.countdownEndsAt;
    f.advance(1000);
    const status = f.player.setSpeed(2);
    assert.equal(status.state, 'countdown');
    assert.equal(status.countdownRemainingMs, 9);
    assert.equal(f.player.countdownEndsAt, end);
    assert.equal(status.sourceTimeMs, 0);
    assert.equal(f.frames.length, 0);
  } finally { f.player.dispose(); }
});

test('F9 pauses, resumes and starts again after F8 without seeking to a stale pause offset', async () => {
  const f = fixture();
  try {
    f.player.handleHotkey('F9');
    await nextTurn();
    assert.equal(f.player.state, 'idle');
    await f.player.play({ ...f.request, options: { ...f.request.options, startOffsetMs: 500 } });
    f.advance(1000);
    f.player.handleHotkey('F9');
    assert.equal(f.player.state, 'paused');
    assert.equal(f.player.getStatus().sourceTimeMs, 1500);
    f.player.handleHotkey('F9');
    await nextTurn();
    assert.equal(f.player.state, 'playing');
    assert.equal(f.player.getStatus().sourceTimeMs, 1500);
    f.player.handleHotkey('F8');
    assert.equal(f.player.state, 'stopped');
    f.player.handleHotkey('F9');
    await nextTurn();
    assert.equal(f.player.state, 'playing');
    assert.equal(f.player.getStatus().sourceTimeMs, 500);
  } finally { f.player.dispose(); }
});

test('F10 and F11 change speed by 0.1 without seeking or retriggering held notes', async () => {
  const f = fixture();
  try {
    await f.player.play(f.request);
    await new Promise(resolve => setTimeout(resolve, 15));
    f.advance(2500);
    const before = f.player.getStatus(), held = [...f.player.heldCounts];
    const frames = f.frames.length, releases = f.releases;
    f.player.handleHotkey('F10');
    assert.equal(f.player.getStatus().speed, .9);
    f.player.handleHotkey('F11');
    assert.equal(f.player.getStatus().speed, 1);
    for (let i = 0; i < 20; i++) {
      f.player.handleHotkey('F11');
      f.player.handleHotkey('F10');
    }
    assert.equal(f.player.getStatus().speed, 1);
    assert.equal(f.player.getStatus().sourceTimeMs, before.sourceTimeMs);
    assert.equal(f.player.getStatus().groupIndex, before.groupIndex);
    assert.deepEqual([...f.player.heldCounts], held);
    assert.equal(f.frames.length, frames);
    assert.equal(f.releases, releases);
    f.player.setSpeed(1.25);
    f.player.handleHotkey('F10');
    assert.equal(f.player.getStatus().speed, 1.15);
    f.player.handleHotkey('F11');
    assert.equal(f.player.getStatus().speed, 1.25);
  } finally { f.player.dispose(); }
});

test('speed hotkeys clamp to slider limits and preserve paused or countdown state', async () => {
  const f = fixture();
  try {
    await f.player.play({ ...f.request, options: { ...f.request.options, leadIn: 10 } });
    const end = f.player.countdownEndsAt;
    for (let i = 0; i < 30; i++) f.player.handleHotkey('F10');
    assert.equal(f.player.getStatus().speed, .5);
    assert.equal(f.player.state, 'countdown');
    assert.equal(f.player.countdownEndsAt, end);
    f.player.handleHotkey('F9');
    assert.equal(f.player.state, 'paused');
    for (let i = 0; i < 30; i++) f.player.handleHotkey('F11');
    assert.equal(f.player.getStatus().speed, 2.5);
    assert.equal(f.player.state, 'paused');
    assert.equal(f.frames.length, 0);
  } finally { f.player.dispose(); }
});

test('audition speed preserves media clock, paused state and original rendered note timing', () => {
  const view = { speed: 2, startOffsetMs: 1000, sourceDurationMs: 10000,
    events: [{ timeMs: 1000, voices: [{ key: 'A', durationMs: 1000 }] }] };
  for (const paused of [true, false]) {
    const audio = { currentTime: 1.2, paused, src: 'same.wav', playbackRate: 1 };
    setAudioSpeed(audio, .5, view.speed);
    assert.equal(audio.playbackRate, .25);
    assert.equal(audio.currentTime, 1.2);
    assert.equal(audio.paused, paused);
    assert.equal(audio.src, 'same.wav');
    assert.equal(audio.preservesPitch, true);
    const frame = simulationFrame(view, audio.currentTime * 1000, !paused);
    assert.equal(frame.sourceTimeMs, 3400);
    assert.deepEqual(frame.activeKeys, paused ? [] : ['A']);
  }
});
