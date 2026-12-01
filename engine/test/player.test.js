import assert from "node:assert/strict";
import test from "node:test";
import { Player, buildNoteTimeline, buildScoreTimeline } from "../src/player.js";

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
