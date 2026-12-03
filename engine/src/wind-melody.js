// Compare the two adjacent playable keys for a chromatic melody note.
// The input is already placed in the horn's register and filtered for playback.
export function snapWindMelody(notes, instrument) {
  const layers = [];
  for (const [i, note] of notes.entries()) {
    const pitches = [note.outputMidi];
    if (note.snapped && instrument.keyByMidi.has(note.midi + 1) && note.outputMidi !== note.midi + 1)
      pitches.push(note.midi + 1);

    const previous = notes[i - 1];
    const layer = pitches.map(pitch => {
      const changed = Number(pitch !== note.outputMidi);
      if (!previous) return {pitch, parent:-1, reversed:0, flattened:0, error:0, changed};
      const source = note.originalMidi - previous.originalMidi;
      const baseline = note.outputMidi - previous.outputMidi;
      let best;
      for (const [parent, state] of layers[i - 1].entries()) {
        if (!state) continue;
        const interval = pitch - state.pitch;
        // Preserve accurate repetitions and octaves, including chromatic octaves.
        if ((source === 0 || Math.abs(source) === 12) && baseline === source && interval !== source) continue;
        const candidate = {
          pitch, parent, reversed:state.reversed + Number(interval * source < 0),
          flattened:state.flattened + Number(source !== 0 && interval === 0),
          error:state.error + Math.abs(interval - source), changed:state.changed + changed
        };
        if (!best || compare(candidate,best) < 0) best = candidate;
      }
      return best;
    });
    layers.push(layer);
  }
  if (!notes.length) return notes;
  const last = layers.at(-1);
  let state = last.filter(Boolean).reduce((a,b) => compare(a,b) <= 0 ? a : b);
  const result = notes.slice();
  for (let i = notes.length - 1; i >= 0; i--) {
    if (notes[i].outputMidi !== state.pitch) {
      const key = instrument.keyByMidi.get(state.pitch);
      result[i] = {...notes[i], outputMidi:state.pitch, key, outputNote:instrument.noteNamesByKey[key]};
    }
    if (i) state = layers[i - 1][state.parent];
  }
  return result;
}

function compare(a,b) {
  return a.reversed-b.reversed || a.flattened-b.flattened || a.error-b.error || a.changed-b.changed;
}
