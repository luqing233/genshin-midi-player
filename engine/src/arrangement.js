const MAJOR_PROFILE = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const PITCH_CLASS_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MINOR_PROFILE = [
  6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

function noteWeight(note) {
  return Math.sqrt(Math.max(1, note.durationMs)) * Math.max(0.2, note.velocity / 127);
}

export function detectKey(notes) {
  if (notes.length === 0) {
    return {
      tonic: 0,
      mode: "major",
      name: "C major",
      confidence: 0,
    };
  }

  const histogram = Array(12).fill(0);
  for (const note of notes) {
    histogram[((note.midi % 12) + 12) % 12] += noteWeight(note);
  }

  const scored = [];
  for (const [mode, profile] of [
    ["major", MAJOR_PROFILE],
    ["minor", MINOR_PROFILE],
  ]) {
    for (let tonic = 0; tonic < 12; tonic += 1) {
      let score = 0;
      for (let degree = 0; degree < 12; degree += 1) {
        score += histogram[(tonic + degree) % 12] * profile[degree];
      }
      scored.push({ tonic, mode, score });
    }
  }
  scored.sort((left, right) => right.score - left.score);
  const best = scored[0];
  const second = scored[1];

  return {
    tonic: best.tonic,
    mode: best.mode,
    name: `${PITCH_CLASS_NAMES[best.tonic]} ${best.mode}`,
    confidence:
      second.score > 0 ? Math.max(0, Math.min(1, 1 - second.score / best.score)) : 0,
  };
}

export function chooseOctaveShift(
  notes,
  minMidi,
  maxMidi,
  { minOctaves = -3, maxOctaves = 3 } = {},
) {
  const targetCenter = (minMidi + maxMidi) / 2;
  let best = {
    octaves: 0,
    score: Infinity,
    outsideRatio: 1,
    centerDistance: Infinity,
  };

  for (let octaves = minOctaves; octaves <= maxOctaves; octaves += 1) {
    const shift = octaves * 12;
    let score = 0;
    let totalWeight = 0;
    let outsideWeight = 0;

    for (const note of notes) {
      const shifted = note.midi + shift;
      const weight = noteWeight(note);
      totalWeight += weight;
      if (shifted < minMidi) {
        score += (minMidi - shifted) ** 2 * weight;
        outsideWeight += weight;
      } else if (shifted > maxMidi) {
        score += (shifted - maxMidi) ** 2 * weight;
        outsideWeight += weight;
      }
    }

    const shiftedPitches = notes.map((note) => note.midi + shift).sort((a, b) => a - b);
    const median = shiftedPitches[Math.floor(shiftedPitches.length / 2)] ?? 0;
    const centerDistance = Math.abs(median - targetCenter);
    const isBetter =
      score < best.score - 1e-9 ||
      (Math.abs(score - best.score) < 1e-9 && centerDistance < best.centerDistance);
    if (isBetter) {
      best = {
        octaves,
        score,
        outsideRatio: totalWeight > 0 ? outsideWeight / totalWeight : 1,
        centerDistance,
      };
    }
  }

  return best;
}

function applyPhraseOctaveShifts(notes, instrument, globalOctaves, windowMs = 8000) {
  const groups = new Map();
  for (const note of notes) {
    const bucket = Math.floor(Math.max(0, note.startMs) / windowMs);
    const group = groups.get(bucket) ?? [];
    group.push(note);
    groups.set(bucket, group);
  }

  const arranged = [];
  let totalWeight = 0;
  let outsideWeight = 0;
  const windowShifts = [];
  for (const [bucket, group] of [...groups.entries()].sort(([left], [right]) => left - right)) {
    const shift = chooseOctaveShift(group, instrument.minMidi, instrument.maxMidi, {
      minOctaves: globalOctaves - 1,
      maxOctaves: globalOctaves + 1,
    });
    windowShifts.push({ bucket, octaves: shift.octaves });
    for (const note of group) {
      const shiftedMidi = note.midi + shift.octaves * 12;
      const weight = noteWeight(note);
      totalWeight += weight;
      if (shiftedMidi < instrument.minMidi || shiftedMidi > instrument.maxMidi) {
        outsideWeight += weight;
      }
      arranged.push({ ...note, midi: shiftedMidi });
    }
  }

  return {
    notes: arranged,
    outsideRatio: totalWeight > 0 ? outsideWeight / totalWeight : 1,
    windowShifts,
  };
}

function outsideRatio(notes, instrument) {
  let totalWeight = 0;
  let outsideWeight = 0;
  for (const note of notes) {
    const weight = noteWeight(note);
    totalWeight += weight;
    if (note.midi < instrument.minMidi || note.midi > instrument.maxMidi) {
      outsideWeight += weight;
    }
  }
  return totalWeight > 0 ? outsideWeight / totalWeight : 1;
}

export function adaptNotesToKeyAndRange(notes, instrument, options = {}) {
  if (options.arrangementMode !== "smart" || notes.length === 0) {
    return {
      notes,
      arrangement: null,
    };
  }

  const detectedKey = detectKey(notes);
  const targetTonic = detectedKey.mode === "minor" ? 9 : 0;
  const keyShift = ((targetTonic - detectedKey.tonic + 18) % 12) - 6;
  const keyShifted = notes.map((note) => ({
    ...note,
    midi: note.midi + keyShift,
  }));
  const byTrack = new Map();
  for (const note of keyShifted) {
    const group = byTrack.get(note.track) ?? [];
    group.push(note);
    byTrack.set(note.track, group);
  }

  const arrangedNotes = [];
  const trackOctaveShifts = {};
  let phraseAdapted = false;
  let phraseWindowCount = 0;
  const phraseDistinctShifts = new Set();
  const singleTrack = byTrack.size === 1;
  let singleTrackOctaveShift = null;

  for (const [track, trackNotes] of byTrack) {
    const octaveShift = chooseOctaveShift(
      trackNotes,
      instrument.minMidi,
      instrument.maxMidi,
    );
    if (singleTrack) singleTrackOctaveShift = octaveShift.octaves;
    trackOctaveShifts[track] = octaveShift.octaves;
    let trackArranged = trackNotes.map((note) => ({
      ...note,
      midi: note.midi + octaveShift.octaves * 12,
    }));

    if (
      octaveShift.outsideRatio > 0.1 &&
      trackNotes.some((note) => note.startMs >= 8000)
    ) {
      const phrase = applyPhraseOctaveShifts(
        trackNotes,
        instrument,
        octaveShift.octaves,
      );
      if (phrase.outsideRatio < octaveShift.outsideRatio - 0.02) {
        trackArranged = phrase.notes;
        phraseAdapted = true;
        phraseWindowCount += phrase.windowShifts.length;
        for (const item of phrase.windowShifts) {
          phraseDistinctShifts.add(item.octaves);
        }
      }
    }
    arrangedNotes.push(...trackArranged);
  }

  const finalOutsideRatio = outsideRatio(arrangedNotes, instrument);
  const globalShift =
    keyShift + (singleTrackOctaveShift === null ? 0 : singleTrackOctaveShift * 12);

  return {
    notes: arrangedNotes,
    arrangement: {
      mode: "smart",
      detectedKey: detectedKey.name,
      detectedTonic: detectedKey.tonic,
      detectedMode: detectedKey.mode,
      confidence: Number(detectedKey.confidence.toFixed(3)),
      keyShiftSemitones: keyShift,
      octaveShift: singleTrackOctaveShift,
      trackOctaveShifts: byTrack.size > 1 ? trackOctaveShifts : null,
      totalShiftSemitones: globalShift,
      phraseAdapted,
      phraseAdaptation: phraseAdapted
        ? {
            outsideRatio: Number(finalOutsideRatio.toFixed(3)),
            windowCount: phraseWindowCount,
            distinctShifts: [...phraseDistinctShifts],
          }
        : null,
      estimatedOutsideRatio: Number(finalOutsideRatio.toFixed(3)),
    },
  };
}
