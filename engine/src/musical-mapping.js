import {mapSongToInstrument} from './instruments.js';

// Search actual playable transpositions instead of trusting an uncertain key label.
// A global shift preserves intervals; low-velocity accompaniment has less influence
// than the upper melody when the source exceeds the instrument's total range.
export function chooseMusicalMapping(notes, instrument, options) {
  const pitches=notes.map(n=>n.midi).sort((a,b)=>a-b);
  const median=pitches[Math.floor(pitches.length/2)] ?? 60;
  const candidates=[];
  for(let shift=-24;shift<=24;shift++) {
    const shifted=notes.map(n=>({...n,originalMidi:n.midi,midi:n.midi+shift}));
    const mapped=mapSongToInstrument(shifted,instrument,{...options,transpose:0});
    let cost=0;
    for(const n of mapped.notes) {
      const weight=0.25+(n.velocity/127)**2*3;
      cost+=weight*((n.snapped?8:0)+Math.abs(n.outputMidi-n.midi)/12*3);
    }
    cost+=mapped.stats.dropped*20;
    const melody=mapped.notes.filter(n=>n.originalMidi>=median).sort((a,b)=>a.startMs-b.startMs);
    for(let i=1;i<melody.length;i++) {
      const a=melody[i-1],b=melody[i],gap=b.startMs-a.startMs;
      if(gap<120 || gap>4000) continue;
      const desired=b.originalMidi-a.originalMidi, actual=b.outputMidi-a.outputMidi;
      cost+=Math.abs(actual-desired)*1.5;
      if(desired*actual<0) cost+=15;
    }
    cost+=Math.abs(shift)*0.08;
    candidates.push({shift,cost});
  }
  candidates.sort((a,b)=>a.cost-b.cost || Math.abs(a.shift)-Math.abs(b.shift));
  const best=candidates[0];
  return {notes:notes.map(n=>({...n,originalMidi:n.midi,midi:n.midi+best.shift})),
    arrangement:{mode:'auto',selectedMode:'musical',totalShiftSemitones:best.shift,
      keyShiftSemitones:best.shift,score:Number(best.cost.toFixed(3)),
      candidates:candidates.slice(0,5).map(c=>({shift:c.shift,score:Number(c.cost.toFixed(3))}))}};
}
