import {suggestTranspose} from '../public/score-transpose.js';
// The browser applies advice on song load; the server honors the supplied shift.
export function describeFullScore(notes, instrument, transpose = 0) {
  const natural = new Set(instrument.scale.semitones);
  const count = shift => notes.reduce((sum, n) =>
    sum + Number(!natural.has(((n.midi + shift) % 12 + 12) % 12)), 0);
  const suggestedTranspose = suggestTranspose(notes, instrument.scale.semitones);
  return {
    mode: 'full', totalShiftSemitones: transpose,
    sourceNotes: notes.length, accompanimentExcluded: 0,
    suggestedTranspose,
    chromaticNotes: count(transpose),
    suggestedChromaticNotes: count(suggestedTranspose),
  };
}
