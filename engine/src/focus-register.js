// A single fixed octave for a confident, mostly monophonic lead. This is not
// local jump smoothing: every source interval and intentional leap is preserved.
export function planLeadRegister(base, source, windows, keyCount) {
  const counts = new Map();
  for (const w of windows) counts.set(w.leadTrack,(counts.get(w.leadTrack)??0)+1);
  const dominant = [...counts].sort((a,b)=>b[1]-a[1])[0];
  if (!dominant || dominant[1]<windows.length*.6) return {notes:base.notes,changes:[]};
  const [track] = dominant, line = base.notes.filter(n=>n.track===track);
  if (line.length<8 || line.some(n=>n.referenceSnapped)) return {notes:base.notes,changes:[]};
  const groups=new Map();
  for (const n of line) { const t=source[n.sourceNoteIndex].startTick??source[n.sourceNoteIndex].startMs; groups.set(t,(groups.get(t)??0)+1); }
  if ([...groups.values()].filter(n=>n>1).length>groups.size*.15) return {notes:base.notes,changes:[]};
  const shift=base.arrangement.totalShiftSemitones;
  const pitches=line.map(n=>n.originalMidi+shift), low=Math.min(...pitches), high=Math.max(...pitches);
  const min=48,max=48+keyCount/7*12-1;
  if (low>=min && high<=max) return {notes:base.notes,changes:[]};
  const candidates=[-36,-24,-12,0,12,24,36].filter(offset=>low+offset>=min && high+offset<=max)
    .sort((a,b)=>Math.abs(a)-Math.abs(b));
  if (!candidates.length) return {notes:base.notes,changes:[]};
  const octave=candidates[0];
  const plans=new Map([[track,new Map(line.map(n=>[n.sourceNoteIndex,n.originalMidi+shift+octave]))]]);
  // A second track may articulate the same tune rather than a separate voice.
  // Give that complete track the same register when all its notes fit, so a
  // handoff from its intro to the lead does not manufacture an octave jump.
  for(const other of new Set(base.notes.map(n=>n.track))) {
    if(other===track)continue;
    const ns=base.notes.filter(n=>n.track===other);
    const onsets=new Set(ns.map(n=>source[n.sourceNoteIndex].startMs));
    const matches=new Set(ns.filter(n=>line.some(m=>{
      const a=source[n.sourceNoteIndex],b=source[m.sourceNoteIndex];
      return a.midi===b.midi&&a.startMs>=b.startMs-20&&a.startMs<b.startMs+b.durationMs;
    })).map(n=>source[n.sourceNoteIndex].startMs));
    if(matches.size<8||matches.size/onsets.size<.3)continue;
    const mapped=new Map(ns.map(n=>{
      const residue=((n.midi-n.originalMidi-shift)%12+12)%12;
      const adjustment=residue?residue-12:0;
      return [n.sourceNoteIndex,n.originalMidi+shift+adjustment+octave];
    }));
    if([...mapped.values()].every(p=>p>=min&&p<=max))plans.set(other,mapped);
  }
  const notes=base.notes.map(n=>plans.has(n.track)?{...n,midi:plans.get(n.track).get(n.sourceNoteIndex),referenceFolded:false}:n);
  const changes=[...plans].map(([t,values])=>({track:t,octaveOffset:octave,sourceNotes:values.size,
    repairedFoldedNotes:base.notes.filter(n=>n.track===t&&n.referenceFolded).length,
    range:[Math.min(...values.values()),Math.max(...values.values())],...(t===track?{}:{linkedToTrack:track})}));
  return {notes,changes};
}
