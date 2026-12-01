import assert from "node:assert/strict";
import test from "node:test";
import { addHarmony } from "../src/harmony.js";
import { getInstrument, mapNoteToInstrument } from "../src/instruments.js";

function mappedNote(midi, overrides = {}) {
  const instrument = getInstrument("windsong-lyre");
  const mapped = mapNoteToInstrument(
    {
      midi,
      velocity: 90,
      startMs: 0,
      durationMs: 500,
      track: 0,
      channel: 0,
    },
    instrument,
  );
  return {
    midi,
    velocity: 90,
    startMs: 0,
    durationMs: 500,
    track: 0,
    channel: 0,
    key: mapped.key,
    outputMidi: mapped.outputMidi,
    outputNote: mapped.outputNote,
    ...overrides,
  };
}

test("adds a diatonic octave above a melody note", () => {
  const instrument = getInstrument("windsong-lyre");
  const result = addHarmony([mappedNote(60)], instrument, "octave");
  assert.equal(result.added, 1);
  assert.deepEqual(
    result.notes.map((note) => note.key).sort(),
    ["A", "Q"],
  );
});

test("adds diatonic fifth and octave for power mode", () => {
  const instrument = getInstrument("windsong-lyre");
  const result = addHarmony([mappedNote(60)], instrument, "power");
  assert.equal(result.added, 2);
  assert.deepEqual(
    result.notes.map((note) => note.key).sort(),
    ["A", "G", "Q"],
  );
});

test("adds the upper fifth and its octave used by layered scores", () => {
  const instrument = getInstrument("windsong-lyre");
  const result = addHarmony([mappedNote(60)], instrument, "fifthOctave");
  const pitches = result.notes.map((note) => note.outputMidi).sort((a, b) => a - b);
  assert.deepEqual(pitches, [60, 67, 79]);
});

test("caps a simultaneous combination at three keys", () => {
  const instrument = getInstrument("windsong-lyre");
  const result = addHarmony(
    [mappedNote(60), mappedNote(64), mappedNote(67)],
    instrument,
    "power",
  );
  assert.equal(result.added, 0);
  assert.equal(new Set(result.notes.map((note) => note.key)).size, 3);
});
