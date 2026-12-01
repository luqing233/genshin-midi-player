import { noteName } from "./instruments.js";

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const GROUP_WINDOW_MS = 6;

const HARMONY_INTERVALS = {
  octave: [7],
  fifth: [4],
  third: [2],
  thirdOctave: [2, 9],
  fourthOctave: [3, 10],
  fifthOctave: [4, 11],
  ninthOctave: [8, 15],
  power: [4, 7],
};

function scaleNotesForInstrument(instrument) {
  const notes = [];
  for (let midi = instrument.minMidi; midi <= instrument.maxMidi; midi += 1) {
    if (MAJOR_SCALE.includes(((midi % 12) + 12) % 12)) notes.push(midi);
  }
  return notes;
}

export function addHarmony(notes, instrument, mode = "none") {
  const intervals = HARMONY_INTERVALS[mode];
  if (!intervals || notes.length === 0) {
    return { notes, added: 0 };
  }

  const scaleNotes = scaleNotesForInstrument(instrument);
  const scaleIndex = new Map(scaleNotes.map((midi, index) => [midi, index]));
  const groups = new Map();
  for (const note of notes) {
    const bucket = Math.round(note.startMs / GROUP_WINDOW_MS) * GROUP_WINDOW_MS;
    const group = groups.get(bucket) ?? [];
    group.push(note);
    groups.set(bucket, group);
  }

  const additions = [];
  for (const group of groups.values()) {
    const root = [...group].sort((left, right) => right.outputMidi - left.outputMidi)[0];
    const usedKeys = new Set(group.map((note) => note.key));
    if (usedKeys.size >= 3) continue;

    const rootIndex = scaleIndex.get(root.outputMidi);
    if (rootIndex === undefined) continue;

    for (const degreeOffset of intervals) {
      if (usedKeys.size >= 3) break;
      const harmonyMidi = scaleNotes[rootIndex + degreeOffset];
      if (harmonyMidi === undefined) continue;
      const harmonyKey = instrument.keyByMidi.get(harmonyMidi);
      if (!harmonyKey || usedKeys.has(harmonyKey)) continue;

      usedKeys.add(harmonyKey);
      additions.push({
        ...root,
        key: harmonyKey,
        outputMidi: harmonyMidi,
        outputNote: noteName(harmonyMidi),
        harmony: true,
        harmonyMode: mode,
        harmonyOfMidi: root.outputMidi,
      });
    }
  }

  return {
    notes: [...notes, ...additions],
    added: additions.length,
  };
}
