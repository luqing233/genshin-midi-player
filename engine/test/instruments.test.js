import assert from "node:assert/strict";
import test from "node:test";
import {
  INSTRUMENTS,
  getInstrument,
  mapNoteToInstrument,
  mapSongToInstrument,
} from "../src/instruments.js";
import { prepareMappedSong } from "../src/player.js";

function note(midi, overrides = {}) {
  return {
    midi,
    channel: 0,
    track: 0,
    velocity: 90,
    startMs: 0,
    durationMs: 250,
    ...overrides,
  };
}

test("exposes the three-row lyre and two-row trumpet layouts", () => {
  const lyre = getInstrument("windsong-lyre");
  const trumpet = getInstrument("trumpet");
  assert.equal(INSTRUMENTS.length, 4);
  assert.equal(lyre.assignments.length, 21);
  assert.equal(trumpet.assignments.length, 14);
  assert.deepEqual(
    trumpet.rows.map((row) => row.keys),
    [
      ["Q", "W", "E", "R", "T", "Y", "U"],
      ["A", "S", "D", "F", "G", "H", "J"],
    ],
  );
});

test("maps octave rows to the expected Genshin keys", () => {
  const lyre = getInstrument("windsong-lyre");
  assert.equal(mapNoteToInstrument(note(48), lyre).key, "Z");
  assert.equal(mapNoteToInstrument(note(60), lyre).key, "A");
  assert.equal(mapNoteToInstrument(note(72), lyre).key, "Q");

  const trumpet = getInstrument("trumpet");
  assert.equal(trumpet.rangeLabel, "C3 - B4");
  assert.equal(mapNoteToInstrument(note(48), trumpet).key, "A");
  assert.equal(mapNoteToInstrument(note(60), trumpet).key, "Q");
});

test("supports transpose, snapping and octave folding", () => {
  const lyre = getInstrument("windsong-lyre");
  assert.equal(mapNoteToInstrument(note(60), lyre, { transpose: 12 }).key, "Q");
  assert.equal(mapNoteToInstrument(note(61), lyre).key, "A");
  assert.equal(
    mapNoteToInstrument(note(61), lyre, { semitoneMode: "upper" }).key,
    "S",
  );
  const folded = mapNoteToInstrument(note(24), lyre);
  assert.equal(folded.key, "Z");
  assert.equal(folded.octaveFolded, true);
  assert.equal(
    mapNoteToInstrument(note(61), lyre, { semitoneMode: "skip" }).dropped,
    true,
  );
});

test("reports mapping statistics", () => {
  const lyre = getInstrument("windsong-lyre");
  const result = mapSongToInstrument(
    [note(60), note(61), note(24), note(90)],
    lyre,
  );
  assert.equal(result.stats.total, 4);
  assert.equal(result.stats.playable, 4);
  assert.equal(result.stats.snapped, 2);
  assert.equal(result.stats.folded, 2);
  assert.equal(result.stats.droppedRange, 0);
  const dropped = mapNoteToInstrument(note(90), lyre, { rangeMode: "drop" });
  assert.equal(dropped.dropped, true);
  assert.equal(dropped.reason, "range");
});

test("prepares selected tracks and filters percussion", () => {
  const song = {
    tracks: [{ index: 0 }, { index: 1 }],
    notes: [
      note(60, { track: 0 }),
      note(62, { track: 1 }),
      note(64, { track: 1, channel: 9 }),
    ],
  };
  const prepared = prepareMappedSong(song, {
    instrumentId: "windsong-lyre",
    selectedTracks: [1],
  });
  assert.equal(prepared.stats.source, 1);
  assert.equal(prepared.stats.playable, 1);
  assert.equal(prepared.notes[0].midi, 62);
});

test("trims playback to the selected start time", () => {
  const song = {
    durationMs: 2000,
    tracks: [{ index: 0 }],
    notes: [
      note(60, { startMs: 0, durationMs: 500 }),
      note(62, { startMs: 1000, durationMs: 500 }),
    ],
  };
  const prepared = prepareMappedSong(song, {
    instrumentId: "windsong-lyre",
    startOffsetMs: 250,
  });
  assert.equal(prepared.notes.length, 2);
  assert.equal(prepared.notes[0].startMs, 0);
  assert.equal(prepared.notes[0].durationMs, 250);
  assert.equal(prepared.notes[1].startMs, 750);
  assert.equal(prepared.segment.startOffsetMs, 250);
  assert.equal(prepared.segment.playable, 2);
});

test("EXE compatibility keeps absolute pitch and snaps black keys down", () => {
  const song = {
    durationMs: 1000,
    tracks: [{ index: 0 }],
    notes: [
      note(61, { startMs: 0 }),
      note(63, { startMs: 300 }),
    ],
  };
  const prepared = prepareMappedSong(song, {
    instrumentId: "windsong-lyre",
    arrangementMode: "exe",
  });
  assert.equal(prepared.arrangement.mode, "exe");
  assert.equal(prepared.notes[0].outputMidi, 60);
  assert.equal(prepared.notes[0].key, "A");
  assert.equal(prepared.notes[1].outputMidi, 62);
  assert.equal(prepared.notes[1].key, "S");
});

test("auto arrangement prefers the mode with fewer folded notes", () => {
  const song = {
    durationMs: 1000,
    tracks: [{ index: 0 }],
    notes: [84, 86, 88, 89, 91, 93, 95].map((midi, index) =>
      note(midi, { startMs: index * 100 }),
    ),
  };
  const prepared = prepareMappedSong(song, {
    instrumentId: "trumpet",
    arrangementMode: "auto",
  });
  assert.equal(prepared.arrangement.mode, "auto");
  assert.equal(prepared.arrangement.selectedMode, "musical");
  assert.equal(prepared.stats.folded, 0);
});
