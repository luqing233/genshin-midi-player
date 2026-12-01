const CHROMATIC_NAME = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];

function noteName(midi) {
  return `${CHROMATIC_NAME[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function buildAssignments(rows) {
  return rows.flatMap((row) =>
    row.keys.map((key, index) => ({
      key,
      midi: row.startMidi + row.steps[index],
      row: row.id,
    })),
  );
}

const lyreRows = [
  {
    id: "high",
    label: "高音",
    startMidi: 72,
    steps: [0, 2, 4, 5, 7, 9, 11],
    keys: ["Q", "W", "E", "R", "T", "Y", "U"],
  },
  {
    id: "middle",
    label: "中音",
    startMidi: 60,
    steps: [0, 2, 4, 5, 7, 9, 11],
    keys: ["A", "S", "D", "F", "G", "H", "J"],
  },
  {
    id: "low",
    label: "低音",
    startMidi: 48,
    steps: [0, 2, 4, 5, 7, 9, 11],
    keys: ["Z", "X", "C", "V", "B", "N", "M"],
  },
];

const trumpetRows = [
  {
    id: "high",
    label: "高音",
    startMidi: 60,
    steps: [0, 2, 4, 5, 7, 9, 11],
    keys: ["Q", "W", "E", "R", "T", "Y", "U"],
  },
  {
    id: "low",
    label: "低音",
    startMidi: 48,
    steps: [0, 2, 4, 5, 7, 9, 11],
    keys: ["A", "S", "D", "F", "G", "H", "J"],
  },
];

const definitions = [
  {
    id: "windsong-lyre",
    name: "风物之诗琴",
    shortName: "诗琴",
    description: "三排七键，覆盖三个自然音阶八度。",
    rows: lyreRows,
  },
  {
    id: "floral-zither",
    name: "镜花之琴",
    shortName: "镜花琴",
    description: "与风物之诗琴共用三排七键布局。",
    rows: lyreRows,
  },
  {
    id: "vintage-lyre",
    name: "老旧的诗琴",
    shortName: "老诗琴",
    description: "须弥诗琴，与风物之诗琴共用键位。",
    rows: lyreRows,
  },
  {
    id: "trumpet",
    name: "小号",
    shortName: "小号",
    description: "两排七键，上方 C4–B4、下方 C3–B3；按住持续发声，松键后释放。",
    rows: trumpetRows,
  },
];

export const INSTRUMENTS = definitions.map((definition) => {
  const assignments = buildAssignments(definition.rows);
  const sorted = [...assignments].sort((a, b) => a.midi - b.midi);
  const keyByMidi = new Map(assignments.map((item) => [item.midi, item.key]));
  const minMidi = sorted[0].midi;
  const maxMidi = sorted[sorted.length - 1].midi;

  return {
    ...definition,
    scale: {
      tonic: 0,
      semitones: MAJOR_SCALE,
    },
    minMidi,
    maxMidi,
    rangeLabel: `${noteName(minMidi)} - ${noteName(maxMidi)}`,
    assignments,
    keyByMidi,
    noteNamesByKey: Object.fromEntries(
      assignments.map((item) => [item.key, noteName(item.midi)]),
    ),
  };
});

export const INSTRUMENT_MAP = new Map(
  INSTRUMENTS.map((instrument) => [instrument.id, instrument]),
);

export function getInstrument(instrumentId) {
  const instrument = INSTRUMENT_MAP.get(instrumentId);
  if (!instrument) {
    throw new Error(`Unknown instrument: ${instrumentId}`);
  }
  return instrument;
}

export function publicInstrument(instrument) {
  return {
    id: instrument.id,
    name: instrument.name,
    shortName: instrument.shortName,
    description: instrument.description,
    minMidi: instrument.minMidi,
    maxMidi: instrument.maxMidi,
    rangeLabel: instrument.rangeLabel,
    rows: instrument.rows.map((row) => ({
      id: row.id,
      label: row.label,
      keys: row.keys.map((key) => {
        const assignment = instrument.assignments.find(
          (item) => item.key === key && item.row === row.id,
        );
        return {
          key,
          midi: assignment.midi,
          note: noteName(assignment.midi),
        };
      }),
    })),
  };
}

function isInScale(midi, scaleSemitones) {
  return scaleSemitones.includes(((midi % 12) + 12) % 12);
}

function findScaleMidi(midi, scaleSemitones, direction) {
  if (isInScale(midi, scaleSemitones)) {
    return { midi, snapped: false };
  }

  if (direction === "lower") {
    let candidate = midi - 1;
    while (!isInScale(candidate, scaleSemitones)) candidate -= 1;
    return { midi: candidate, snapped: true };
  }

  if (direction === "upper") {
    let candidate = midi + 1;
    while (!isInScale(candidate, scaleSemitones)) candidate += 1;
    return { midi: candidate, snapped: true };
  }

  for (let distance = 1; distance <= 6; distance += 1) {
    const lower = midi - distance;
    if (isInScale(lower, scaleSemitones)) {
      return { midi: lower, snapped: true };
    }
    const upper = midi + distance;
    if (isInScale(upper, scaleSemitones)) {
      return { midi: upper, snapped: true };
    }
  }

  throw new Error(`Unable to snap MIDI note ${midi}`);
}

function foldIntoRange(midi, minMidi, maxMidi) {
  let folded = midi;
  while (folded < minMidi) folded += 12;
  while (folded > maxMidi) folded -= 12;
  return folded;
}

export function mapNoteToInstrument(note, instrument, options = {}) {
  const transpose = Number(options.transpose ?? 0);
  const semitoneMode = options.semitoneMode ?? "nearest";
  const rangeMode = options.rangeMode ?? "fold";

  if (semitoneMode === "skip") {
    const directMidi = note.midi + transpose;
    if (!isInScale(directMidi, instrument.scale.semitones)) {
      return { dropped: true, reason: "semitone" };
    }
  }

  const shiftedMidi = note.midi + transpose;
  const snapped = findScaleMidi(
    shiftedMidi,
    instrument.scale.semitones,
    semitoneMode === "skip" ? "nearest" : semitoneMode,
  );

  let outputMidi = snapped.midi;
  let octaveFolded = false;

  if (outputMidi < instrument.minMidi || outputMidi > instrument.maxMidi) {
    if (rangeMode === "drop") {
      return { dropped: true, reason: "range" };
    }
    const folded = foldIntoRange(outputMidi, instrument.minMidi, instrument.maxMidi);
    if (folded < instrument.minMidi || folded > instrument.maxMidi) {
      return { dropped: true, reason: "range" };
    }
    octaveFolded = folded !== outputMidi;
    outputMidi = folded;
  }

  const key = instrument.keyByMidi.get(outputMidi);
  if (!key) {
    return { dropped: true, reason: "unmapped" };
  }

  return {
    dropped: false,
    key,
    outputMidi,
    outputNote: noteName(outputMidi),
    snapped: snapped.snapped,
    octaveFolded,
  };
}

export function mapSongToInstrument(notes, instrument, options = {}) {
  const mappedNotes = [];
  const stats = {
    total: notes.length,
    playable: 0,
    dropped: 0,
    snapped: 0,
    folded: 0,
    droppedSemitone: 0,
    droppedRange: 0,
  };

  for (const note of notes) {
    if (options.minVelocity && note.velocity < options.minVelocity) {
      stats.dropped += 1;
      continue;
    }

    const mapped = mapNoteToInstrument(note, instrument, options);
    if (mapped.dropped) {
      stats.dropped += 1;
      if (mapped.reason === "range") stats.droppedRange += 1;
      else if (mapped.reason === "semitone") stats.droppedSemitone += 1;
      continue;
    }

    stats.playable += 1;
    if (mapped.snapped) stats.snapped += 1;
    if (mapped.octaveFolded) stats.folded += 1;
    mappedNotes.push({
      ...note,
      key: mapped.key,
      outputMidi: mapped.outputMidi,
      outputNote: mapped.outputNote,
      snapped: mapped.snapped,
      octaveFolded: mapped.octaveFolded,
    });
  }

  return { notes: mappedNotes, stats };
}

export { noteName };
