// Shared by browser defaults and server advice. Ties prefer the smallest shift.
export function suggestTranspose(notes, semitones = [0, 2, 4, 5, 7, 9, 11]) {
  const natural = new Set(semitones);
  const candidates = Array.from({length: 12}, (_, i) => {
    const shift = i - 6;
    const chromatic = notes.reduce((sum, n) =>
      sum + Number(!natural.has(((n.midi + shift) % 12 + 12) % 12)), 0);
    return {shift, chromatic};
  });
  candidates.sort((a, b) => a.chromatic - b.chromatic || Math.abs(a.shift) - Math.abs(b.shift) || a.shift - b.shift);
  return candidates[0].shift;
}
