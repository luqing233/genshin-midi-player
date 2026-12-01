// Replace an ornamental alternating run only when a stronger, related held
// voice already exists in the selected source tracks. Never fabricate sustain.
export function selectSustainedVoice(notes,source,allMapped) {
  const tracks=new Map();
  for(const n of notes) {
    const ns=tracks.get(n.track)??[];ns.push(n);tracks.set(n.track,ns);
  }
  const removed=new Set(),restored=new Map(),phrases=[];
  const mappedById=new Map(allMapped.map(n=>[n.sourceNoteIndex,n]));
  for(const line of tracks.values()) {
    line.sort((a,b)=>source[a.sourceNoteIndex].startMs-source[b.sourceNoteIndex].startMs);
    for(let start=0;start<line.length-1;) {
      const first=source[line[start].sourceNoteIndex],second=source[line[start+1].sourceNoteIndex];
      const interval=second.startMs-first.startMs,pitches=[first.midi,second.midi];
      if(interval<35||interval>90||Math.abs(first.midi-second.midi)<1||Math.abs(first.midi-second.midi)>7) {start++;continue;}
      let end=start;
      while(end<line.length) {
        const n=source[line[end].sourceNoteIndex];
        if(n.durationMs>110||n.midi!==pitches[(end-start)%2])break;
        if(end>start) {
          const gap=n.startMs-source[line[end-1].sourceNoteIndex].startMs;
          if(Math.abs(gap-interval)>Math.max(3,interval*.12))break;
        }
        end++;
      }
      if(end-start<12){start++;continue;}
      const run=line.slice(start,end);
      const lastStart=source[run.at(-1).sourceNoteIndex].startMs;
      // Do not mistake a filtered polyphonic passage for a source ornament.
      if(source.filter(n=>n.track===first.track&&n.startMs>=first.startMs&&n.startMs<=lastStart).length!==run.length) {start=end;continue;}
      const last=run.at(-1);
      const finalSource=source[last.sourceNoteIndex];
      const finish=finalSource.startMs+finalSource.durationMs;
      const averageVelocity=run.reduce((sum,n)=>sum+source[n.sourceNoteIndex].velocity,0)/run.length;
      const candidates=source.map((n,id)=>({n,id})).filter(({n,id})=>
        n.track!==first.track&&mappedById.has(id)&&n.startMs<=first.startMs&&n.startMs>=first.startMs-2000
        && n.startMs+n.durationMs>=finish-50&&n.durationMs>=finish-first.startMs
        &&pitches.some(p=>p%12===n.midi%12)&&n.velocity>=averageVelocity+10)
        .sort((a,b)=>b.n.velocity-a.n.velocity||b.n.startMs-a.n.startMs);
      if(!candidates.length){start=end;continue;}
      const {n:held,id}=candidates[0],mapped=mappedById.get(id);
      for(const n of run)removed.add(n);
      // A simultaneous shorter duplicate must not retrigger or shorten the
      // held voice. Other chord pitches at its entrance remain unchanged.
      for(const n of notes)if(n.sourceNoteIndex===id||
        (Math.abs(n.startMs-mapped.startMs)<10&&n.midi===mapped.midi&&source[n.sourceNoteIndex].durationMs<=held.durationMs))removed.add(n);
      restored.set(id,{...mapped,durationMs:held.durationMs,sustainedVoiceSelected:true});
      phrases.push({fromTrack:first.track,toTrack:held.track,startMs:mapped.startMs,endMs:mapped.startMs+held.durationMs,
        sourceStartMs:held.startMs,sourceEndMs:held.startMs+held.durationMs,suppressedNotes:run.length,sourceNoteIndex:id});
      start=end;
    }
  }
  return {notes:[...notes.filter(n=>!removed.has(n)),...restored.values()].sort((a,b)=>a.startMs-b.startMs||a.sourceNoteIndex-b.sourceNoteIndex),phrases};
}
