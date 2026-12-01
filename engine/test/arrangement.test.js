import assert from "node:assert/strict";
import test from "node:test";
import {
  adaptNotesToKeyAndRange,
  detectKey,
} from "../src/arrangement.js";
import { getInstrument } from "../src/instruments.js";

function note(midi, durationMs = 500) {
  return {
    midi,
    channel: 0,
    track: 0,
    velocity: 90,
    startMs: 0,
    durationMs,
  };
}

test("detects a simple D major melody", () => {
  const key = detectKey([
    note(62),
    note(64),
    note(66),
    note(67),
    note(69),
    note(71),
    note(73),
    note(74),
    note(66),
    note(62),
  ]);
  assert.equal(key.tonic, 2);
  assert.equal(key.mode, "major");
  assert.equal(key.name, "D major");
});

test("moves a detected major key onto the C major instrument scale", () => {
  const instrument = getInstrument("windsong-lyre");
  const result = adaptNotesToKeyAndRange(
    [note(62), note(64), note(66), note(67), note(69), note(71), note(73)],
    instrument,
    { arrangementMode: "smart" },
  );
  assert.equal(result.arrangement.keyShiftSemitones, -2);
  assert.equal(result.arrangement.totalShiftSemitones, -2);
  assert.deepEqual(
    result.notes.map((item) => item.midi),
    [60, 62, 64, 65, 67, 69, 71],
  );
});

test("chooses one global octave shift instead of folding every note", () => {
  const instrument = getInstrument("windsong-lyre");
  const result = adaptNotesToKeyAndRange(
    [note(84), note(86), note(88), note(89), note(91), note(93), note(95)],
    instrument,
    { arrangementMode: "smart" },
  );
  assert.ok(["major", "minor"].includes(result.arrangement.detectedMode));
  assert.equal(result.arrangement.keyShiftSemitones, 0);
  assert.equal(result.arrangement.octaveShift, -2);
  assert.ok(result.notes.every((item) => item.midi <= instrument.maxMidi));
});

test("uses phrase octave shifts when a two-octave instrument cannot fit the melody", () => {
  const instrument = getInstrument("trumpet");
  const lowPhrase = [60, 62, 64, 65, 67, 69, 71].map((midi) => ({
    ...note(midi),
    startMs: 0,
  }));
  const highPhrase = [84, 86, 88, 89, 91, 93, 95].map((midi) => ({
    ...note(midi),
    startMs: 10000,
  }));
  const result = adaptNotesToKeyAndRange([...lowPhrase, ...highPhrase], instrument, {
    arrangementMode: "smart",
  });
  assert.equal(result.arrangement.phraseAdapted, true);
  assert.ok(result.arrangement.estimatedOutsideRatio < 0.05);
  assert.ok(
    result.notes.every(
      (item) => item.midi >= instrument.minMidi && item.midi <= instrument.maxMidi,
    ),
  );
});
