import assert from "node:assert/strict";
import test from "node:test";
import { Player, buildNoteTimeline, buildScoreTimeline, buildTapTimeline, TAP_HOLD_MS } from "../src/player.js";

test("builds sustained note-on and note-off events from MIDI durations", () => {
  const timeline = buildNoteTimeline(
    [
      { key: "Q", startMs: 1000, durationMs: 500 },
      { key: "W", startMs: 1000, durationMs: 100 },
    ],
    1,
  );

  assert.deepEqual(
    timeline.map((event) => ({
      timeMs: event.timeMs,
      onKeys: event.onKeys,
      offKeys: event.offKeys,
    })),
    [
      { timeMs: 1000, onKeys: ["Q", "W"], offKeys: [] },
      { timeMs: 1100, onKeys: [], offKeys: ["W"] },
      { timeMs: 1500, onKeys: [], offKeys: ["Q"] },
    ],
  );
});

test("scales both note starts and sustains with playback speed", () => {
  const timeline = buildNoteTimeline([{ key: "Q", startMs: 1000, durationMs: 500 }], 2);
  assert.deepEqual(timeline[0].onKeys, ["Q"]);
  assert.equal(timeline[0].timeMs, 500);
  assert.equal(timeline[1].timeMs, 750);
});

test("keeps a minimum hold time for very short notes", () => {
  const timeline = buildNoteTimeline([{ key: "Q", startMs: 0, durationMs: 4 }], 1, 45);
  assert.equal(timeline[0].timeMs, 0);
  assert.equal(timeline[1].timeMs, 45);
});

test("tap mode releases keys quickly but still spans the whole song", () => {
  const timeline = buildTapTimeline([
    { key: "Q", startMs: 0, durationMs: 2000 },
    { key: "W", startMs: 2500, durationMs: 2000 },
  ], 1);
  assert.deepEqual(
    timeline.map((event) => ({ timeMs: event.timeMs, onKeys: event.onKeys, offKeys: event.offKeys })),
    [
      { timeMs: 0, onKeys: ["Q"], offKeys: [] },
      { timeMs: TAP_HOLD_MS, onKeys: [], offKeys: ["Q"] },
      { timeMs: 2500, onKeys: ["W"], offKeys: [] },
      { timeMs: 2500 + TAP_HOLD_MS, onKeys: [], offKeys: ["W"] },
      { timeMs: 4500, onKeys: [], offKeys: [] },
    ],
  );
  assert.equal(timeline.at(-1).timeMs, 4500);
});

test("builds score-mode chords from simultaneous note onsets", () => {
  const timeline = buildScoreTimeline(
    [
      { key: "A", startMs: 0, durationMs: 500 },
      { key: "C", startMs: 2, durationMs: 300 },
      { key: "G", startMs: 480, durationMs: 240 },
    ],
    1,
  );
  assert.deepEqual(timeline[0].keys.sort(), ["A", "C"]);
  assert.equal(timeline[0].noteCount, 2);
  assert.deepEqual(timeline[1].keys, ["G"]);
  assert.deepEqual(timeline[2].keys, []);
  assert.equal(timeline[2].timeMs, 720);
});

test("pauses and resumes from the current musical position", async () => {
  let now = 1000;
  const keyboard = {
    ensureStarted: async () => {},
    prepare: async () => {},
    applyFrame: async () => {},
    releaseAll: async () => {},
    dispose() {},
  };
  const player = new Player({
    keyboard,
    createHotkeyBridge: false,
    now: () => now,
  });
  const song = {
    durationMs: 2000,
    tracks: [{ index: 0 }],
    notes: [
      {
        midi: 60,
        channel: 0,
        track: 0,
        velocity: 90,
        startMs: 0,
        durationMs: 1500,
      },
    ],
  };

  try {
    await player.play({
      song,
      songId: "song-1",
      title: "Test",
      instrumentId: "windsong-lyre",
      options: { leadIn: 0, dryRun: true, startOffsetMs: 200 },
    });
    now = 1450;
    const paused = player.pause();
    assert.equal(paused.state, "paused");
    assert.equal(paused.sourceTimeMs, 650);

    const resumed = await player.resume();
    assert.equal(resumed.state, "playing");
    assert.equal(resumed.startOffsetMs, 650);
    assert.equal(resumed.sourceTimeMs, 650);
  } finally {
    player.dispose();
  }
});

test("swap re-arranges at the current position and preserves the original start", async () => {
  let now = 1000;
  const keyboard = {
    ensureStarted: async () => {},
    prepare: async () => {},
    applyFrame: async () => {},
    releaseAll: async () => {},
    dispose() {},
  };
  const player = new Player({ keyboard, createHotkeyBridge: false, now: () => now });
  const song = {
    durationMs: 60000,
    tracks: [{ index: 0 }],
    notes: [
      { midi: 60, channel: 0, track: 0, velocity: 90, startMs: 0, durationMs: 500 },
      { midi: 67, channel: 0, track: 0, velocity: 90, startMs: 1000, durationMs: 500 },
    ],
  };
  const request = { song, songId: "song-1", title: "Test", instrumentId: "windsong-lyre", options: { leadIn: 0, dryRun: true } };
  try {
    await player.play(request);
    now = 1400;
    await player.swap({ ...request, options: { ...request.options, transpose: 2 } });
    const status = player.getStatus();
    assert.equal(status.state, "playing");
    assert.equal(status.startOffsetMs, 400);
    assert.equal(player.lastPlayRequest.options.transpose, 2);
    await player.restart();
    assert.equal(player.getStatus().startOffsetMs, 0);
  } finally {
    player.dispose();
  }
});

function inputFixture() {
  const frames = [];
  const preparations = [];
  let releases = 0;
  const keyboard = {
    ensureStarted: async () => {},
    prepare: async method => { preparations.push(method); },
    applyFrame: async (...frame) => { frames.push(frame); },
    releaseAll: async () => { releases++; },
    dispose() {},
  };
  const player = new Player({ keyboard, createHotkeyBridge: false });
  const request = {
    song: { durationMs: 5000, tracks: [{ index: 0 }], notes: [
      { midi: 60, startMs: 0, durationMs: 5000, velocity: 100, track: 0, channel: 0 },
    ] },
    songId: "background-input", instrumentId: "windsong-lyre", options: { leadIn: 0 },
  };
  return { player, keyboard, request, frames, preparations, get releases() { return releases; } };
}

test("play and resume prepare background input; pause and stop release held keys", async () => {
  const f = inputFixture();
  try {
    await f.player.play(f.request);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(f.preparations, ["background"]);
    assert.ok(f.frames.length > 0);
    assert.equal(f.frames[0][2], "background");
    assert.equal(f.player.getStatus().inputMethod, "background");
    const releases = f.releases;
    f.player.pause();
    assert.equal(f.player.state, "paused");
    assert.equal(f.player.heldCounts.size, 0);
    assert.ok(f.releases > releases);
    await f.player.resume();
    assert.deepEqual(f.preparations, ["background", "background"]);
    f.player.stop();
    assert.equal(f.player.state, "stopped");
  } finally { f.player.dispose(); }
});

test("stop while target selection is pending prevents playback from starting later", async () => {
  const f = inputFixture();
  let selected;
  f.keyboard.prepare = () => new Promise(resolve => { selected = resolve; });
  try {
    const starting = f.player.play(f.request);
    f.player.stop();
    selected();
    await starting;
    assert.notEqual(f.player.state, "playing");
    assert.equal(f.player.timer, null);
    assert.deepEqual(f.frames, []);
  } finally { f.player.dispose(); }
});

test("native input errors stop countdown and clear held keys rather than silently dropping notes", async () => {
  const f = inputFixture();
  try {
    await f.player.play({ ...f.request, options: { leadIn: 10 } });
    f.keyboard.onError(new Error("原神已最小化"));
    assert.equal(f.player.state, "stopped");
    assert.equal(f.player.getStatus().lastStopReason, "input-error");
    assert.equal(f.player.getStatus().lastError, "原神已最小化");
    const releases = f.releases;
    f.keyboard.onError(new Error("键盘目标未就绪"));
    assert.equal(f.player.getStatus().lastError, "原神已最小化");
    assert.equal(f.releases, releases);
    assert.equal(f.player.timer, null);
    assert.equal(f.player.heldCounts.size, 0);
    assert.deepEqual(f.frames, []);
  } finally { f.player.dispose(); }
});

test("rejected input frames stop playback and preserve the error for the desktop", async () => {
  const f = inputFixture();
  f.keyboard.applyFrame = async () => { throw new Error("target lost"); };
  try {
    await f.player.play(f.request);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(f.player.state, "stopped");
    assert.equal(f.player.getStatus().lastError, "target lost");
    assert.equal(f.player.heldCounts.size, 0);
  } finally { f.player.dispose(); }
});

test("failed target selection never starts a playback timer", async () => {
  const f = inputFixture();
  f.keyboard.prepare = async () => { throw new Error("game missing"); };
  try {
    await assert.rejects(f.player.play(f.request), /game missing/);
    assert.equal(f.player.timer, null);
    assert.deepEqual(f.frames, []);
    assert.equal(f.player.getStatus().lastError, "game missing");
  } finally { f.player.dispose(); }
});

test("dry-run playback neither selects a window nor sends input frames", async () => {
  const f = inputFixture();
  try {
    await f.player.play({ ...f.request, options: { leadIn: 0, dryRun: true } });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(f.preparations, []);
    assert.deepEqual(f.frames, []);
  } finally { f.player.dispose(); }
});
