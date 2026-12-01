import assert from 'node:assert/strict';

// Focus keeps source identity/timing. Pitch changes require a declared constant
// lead octave or the global melody-first mapping (nearest lower white key).
export function assertFocusSourcePreserved(full, focus) {
  const originals=new Map(full.notes.map(n=>[n.sourceNoteIndex,n]));
  for(const n of focus.notes) {
    const original=originals.get(n.sourceNoteIndex);
    assert.ok(original,'no synthesized source notes');
    if(n.sustainedVoiceSelected) {
      const phrase=focus.arrangement.sustainedVoicePhrases.find(p=>p.sourceNoteIndex===n.sourceNoteIndex);
      assert.ok(phrase);
      assert.equal(n.startMs,original.startMs);
      assert.equal(n.originalMidi,original.originalMidi);
      assert.equal(n.durationMs,phrase.sourceEndMs-phrase.sourceStartMs);
      assert.ok(n.outputMidi>=48&&n.outputMidi<=(focus.instrument.id==='trumpet'?71:83));
      continue;
    }
    const change=focus.arrangement.registerChanges?.find(c=>c.track===n.track);
    const remapped=focus.arrangement.transposeDecision?.applied;
    if(!change&&!remapped) {assert.deepEqual(n,original);continue;}
    for(const key of ['startMs','durationMs','startTick','endTick','velocity','track','channel','originalMidi'])
      assert.equal(n[key],original[key],key);
    if(remapped) {
      const shifted=n.originalMidi+focus.arrangement.totalShiftSemitones;
      const pc=(shifted%12+12)%12;
      const snapped=![0,2,4,5,7,9,11].includes(pc);
      assert.equal(n.referenceSnapped,snapped);
      assert.ok((n.outputMidi-(shifted-Number(snapped)))%12===0);
    } else {
      const residue=((original.outputMidi-n.originalMidi-focus.arrangement.totalShiftSemitones)%12+12)%12;
      const adjustment=residue?residue-12:0;
      assert.equal(n.outputMidi,n.originalMidi+focus.arrangement.totalShiftSemitones+change.octaveOffset+adjustment);
      assert.ok((n.outputMidi-original.outputMidi)%12===0);
    }
    assert.ok(n.outputMidi>=48 && n.outputMidi<=(focus.instrument.id==='trumpet'?71:83));
  }
}
