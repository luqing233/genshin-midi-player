// Reproduces MidMusicConvert.index.MidiConverter (21 white keys), v2.4.1.
// The host maps the converter's internal C2–B4 range to the lyre's C3–B5.
import {focusTracks} from './track-focus.js';
import {planLeadRegister} from './focus-register.js';
import {chooseMelodyTranspose} from './melody-transpose.js';
import {selectSustainedVoice} from './sustained-voice.js';
const scale = [0, 2, 4, 5, 7, 9, 11];
const blackOffsets = {1: -4, 3: -4, 6: -4, 8: -4, 10: -8};
const pc = n => ((n % 12) + 12) % 12;
// Python round(seconds, 2): ties to even, using the underlying binary float.
function centiseconds(seconds) {
  const scaled = seconds * 100;
  const lo = Math.floor(scaled);
  if (scaled - lo !== 0.5) return Math.round(scaled) * 10;
  // Compare exact binary float with the decimal midpoint via its rational value.
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, seconds);
  const bits = buf.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n) - 1023 - 52;
  const mantissa = (bits & ((1n << 52n) - 1n)) | (1n << 52n);
  const lhs = mantissa * 200n * (exponent > 0 ? 1n << BigInt(exponent) : 1n);
  const rhs = BigInt(2 * lo + 1) * (exponent < 0 ? 1n << BigInt(-exponent) : 1n);
  return (lhs > rhs ? lo + 1 : lhs < rhs ? lo : lo + (lo % 2)) * 10;
}
export function convertReferenceLyre(input, {keyCount=21, sustain=false}={}) {
  if(![14,21].includes(keyCount)) throw new Error('Unsupported reference key count');
  const maxPitch=36+keyCount/7*12-1;
  const sourceIndices=new Map(input.map((note,index)=>[note,index]));
  const source = input.filter(n => n.channel !== 9).slice().sort((a,b) =>
    (a.referenceStartSeconds ?? a.startMs/1000) - (b.referenceStartSeconds ?? b.startMs/1000));
  if (!source.length) return {notes: [], arrangement: {mode:'reference', totalShiftSemitones:0}};
  const score = shift => source.reduce((sum,n) => sum + Number(scale.includes(pc(n.midi + shift))), 0);
  let shift = 0;
  for (let s=1;s<12;s++) if (score(s)>score(shift)) shift=s;
  const fits = octave => source.reduce((sum,n) => sum + Number(n.midi+shift+octave*12>=36 && n.midi+shift+octave*12<=maxPitch),0);
  let octave=-9;
  for(let o=-8;o<=9;o++) if(fits(o)>fits(octave)) octave=o;
  const groups=[];
  for(const note of source) {
    const start=note.referenceStartSeconds ?? note.startMs/1000;
    if(groups.at(-1)?.start!==start) groups.push({start,notes:[]});
    groups.at(-1).notes.push(note);
  }
  const origin=sustain?0:centiseconds(groups[0].start);
  const notes=groups.flatMap((group,i)=>group.notes.map(note=>{
    const shifted=note.midi+shift+octave*12;
    // A sustained wind line exposes the reference converter's -4/-8 substitutions.
    // Use the adjacent lower white key for wind; keep the verified lyre rules exact.
    const adjustment=scale.includes(pc(shifted))?0:sustain?-1:blackOffsets[pc(shifted)];
    let pitch=shifted+adjustment;
    while(pitch<36)pitch+=12;
    while(pitch>maxPitch)pitch-=12;
    return {...note,sourceNoteIndex:sourceIndices.get(note),originalMidi:note.midi,midi:pitch+12,velocity:100,
      startMs:sustain?note.startMs:centiseconds(group.start)-origin,
      durationMs:sustain?note.durationMs:centiseconds(i+1<groups.length?groups[i+1].start-group.start:1),
      referenceSnapped:adjustment!==0,referenceFolded:pitch!==shifted+adjustment};
  }));
  return {notes,arrangement:{mode:'reference',keyCount,semitoneMapping:sustain?'adjacent-lower':'executor',timingMode:sustain?'independent-note-off':'group-interval',keyShift:shift,octaveShift:octave,
    totalShiftSemitones:shift+octave*12+12,removedLeadInMs:origin,
    snapped:notes.filter(n=>n.referenceSnapped).length,folded:notes.filter(n=>n.referenceFolded).length}};
}

export function arrangeReferenceLyre(input, mode='full', options={}) {
  const base=convertReferenceLyre(input,options);
  if(mode!=='focus') return {...base,arrangement:{...base.arrangement,mode,baseMode:'reference'}};
  // Decide roles from source notes. Full/reference conversion stays unchanged;
  // focus may apply a declared constant lead octave, then recheck collisions.
  let converted=new Map(base.notes.map(n=>[input[n.sourceNoteIndex],n]));
  let selected=focusTracks(input,n=>converted.get(n)?.midi,{sustain:options.sustain===true});
  const register=planLeadRegister(base,input,selected.arrangement.windows,options.keyCount??21);
  if(register.changes.length) {
    converted=new Map(register.notes.map(n=>[input[n.sourceNoteIndex],n]));
    selected=focusTracks(input,n=>converted.get(n)?.midi,{sustain:options.sustain===true});
  }
  const indices=new Map(input.map((n,i)=>[n,i])),rejected=[];
  let accepted;
  const planned=chooseMelodyTranspose({notes:register.notes,arrangement:{...base.arrangement,registerChanges:register.changes}},input,selected,
    {...options,acceptMapping:plan=>{
      const candidate=focusTracks(input,n=>plan.mapping[indices.get(n)]?.midi,{sustain:options.sustain===true});
      const attacks=new Set(candidate.notes.map(n=>Math.round(n.startMs/20)));
      const lost=new Set(selected.notes.filter(n=>!attacks.has(Math.round(n.startMs/20))).map(n=>Math.round(n.startMs/20)));
      const retainedSources=new Set(candidate.notes);
      const lostHeld=selected.notes.filter(n=>n.durationMs>=750&&!retainedSources.has(n)).length;
      if(lost.size||lostHeld){rejected.push({shift:plan.shift,lostAttacks:lost.size,lostHeldNotes:lostHeld});return false;}
      accepted=candidate;return true;
    }});
  if(accepted)selected=accepted;
  if(planned.decision)planned.decision.rhythmRejectedCandidates=rejected;
  const retained=new Set(selected.notes);
  const sustained=selectSustainedVoice(planned.notes.filter(n=>retained.has(input[n.sourceNoteIndex])),input,planned.notes);
  const notes=sustained.notes;
  return {notes,arrangement:{...planned.arrangement,...selected.arrangement,baseMode:'reference',transposeDecision:planned.decision,
    sustainedVoicePhrases:sustained.phrases,
    omittedNotes:input.length-notes.length,
    snapped:notes.filter(n=>n.referenceSnapped).length,folded:notes.filter(n=>n.referenceFolded).length}};
}
