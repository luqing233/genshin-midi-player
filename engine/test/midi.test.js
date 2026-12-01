import assert from "node:assert/strict";
import test from "node:test";
import { MidiParseError, parseMidi } from "../src/midi.js";
import {
  endOfTrack,
  event,
  midiFile,
  tempo,
  trackName,
} from "../test-support/midiFixtures.js";

test("parses a format 0 MIDI file with tempo and running status", () => {
  const file = midiFile({
    tracks: [
      [
        trackName(0, "练习"),
        tempo(0, 500_000),
        event(0, 0x90, 60, 100),
        event(480, 60, 0),
        endOfTrack(0),
      ],
    ],
  });

  const song = parseMidi(file);
  assert.equal(song.format, 0);
  assert.equal(song.ppq, 480);
  assert.equal(song.trackCount, 1);
  assert.equal(song.tracks[0].name, "练习");
  assert.equal(song.noteCount, 1);
  assert.deepEqual(
    {
      midi: song.notes[0].midi,
      startMs: song.notes[0].startMs,
      durationMs: song.notes[0].durationMs,
      velocity: song.notes[0].velocity,
    },
    {
      midi: 60,
      startMs: 0,
      durationMs: 500,
      velocity: 100,
    },
  );
});

test("merges tracks and applies tempo changes in tick order", () => {
  const file = midiFile({
    format: 1,
    tracks: [
      [tempo(0, 500_000), tempo(480, 1_000_000), endOfTrack(0)],
      [
        event(480, 0x91, 72, 90),
        event(480, 72, 0),
        event(0, 0x91, 74, 90),
        event(480, 74, 0),
        endOfTrack(0),
      ],
    ],
  });

  const song = parseMidi(file);
  assert.equal(song.trackCount, 2);
  assert.equal(song.noteCount, 2);
  assert.equal(song.notes[0].startMs, 500);
  assert.equal(song.notes[0].durationMs, 1000);
  assert.equal(song.notes[1].startMs, 1500);
  assert.equal(song.notes[1].durationMs, 1000);
  assert.equal(song.durationMs, 2500);
});

test("pairs repeated note-ons in order", () => {
  const file = midiFile({
    tracks: [
      [
        event(0, 0x90, 64, 80),
        event(120, 0x90, 64, 100),
        event(120, 64, 0),
        event(120, 64, 0),
        endOfTrack(0),
      ],
    ],
  });

  const song = parseMidi(file);
  assert.equal(song.notes.length, 2);
  assert.equal(song.notes[0].startMs, 0);
  assert.equal(song.notes[0].durationMs, 250);
  assert.equal(song.notes[1].startMs, 125);
  assert.equal(song.notes[1].durationMs, 250);
});

test("rejects files without a MIDI header", () => {
  assert.throws(
    () => parseMidi(Buffer.from("not a midi file")),
    (error) => error instanceof MidiParseError && /MThd/.test(error.message),
  );
});

test("rejects truncated track data", () => {
  const file = midiFile({
    tracks: [[event(0, 0x90, 60, 100), endOfTrack(0)]],
  });
  const truncated = file.subarray(0, file.length - 5);
  assert.throws(
    () => parseMidi(truncated),
    (error) => error instanceof MidiParseError,
  );
});
