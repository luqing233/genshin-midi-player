// Joint onset/chord voicing. Natural pitch classes are immutable; chromatic
// alternatives are scored against the whole chord, never independently by track.
const pc = n => ((n % 12) + 12) % 12;
const circularDistance = (a,b) => Math.min(pc(a-b), pc(b-a));
export function arrangeVoices(notes, instrument, shift) {
  const pitches=instrument.assignments.map(a=>a.midi).sort((a,b)=>a-b);
  const tracks=[...new Set(notes.map(n=>n.track))].map(track=>{
    const ns=notes.filter(n=>n.track===track);
    return {track,mean:ns.reduce((s,n)=>s+n.midi,0)/ns.length};
  }).sort((a,b)=>a.mean-b.mean);
  const bassTrack=tracks[0].track;
  // Remove only simultaneous octave doublings within a track. Keep lower register,
  // and retain the strongest attack and longest duration of the doubled note.
  const reduced=new Map();
  for(const n of notes){
    const id=`${n.track}:${Math.round(n.startMs/10)}:${pc(n.midi)}`;
    const old=reduced.get(id);
    if(!old) reduced.set(id,{...n});
    else reduced.set(id,{...(n.midi<old.midi?n:old),velocity:Math.max(old.velocity,n.velocity),durationMs:Math.max(old.durationMs,n.durationMs)});
  }
  const retained=[...reduced.values()];
  // Four-second register blocks (two bars at 120 BPM); choose one octave per
  // track/block, rather than moving it again for every coming onset.
  const phraseGroups=new Map(),registerByNote=new Map();
  for(const n of retained){const id=`${n.track}:${Math.floor(n.startMs/4000)}`;if(!phraseGroups.has(id))phraseGroups.set(id,[]);phraseGroups.get(id).push(n);}
  for(const phrase of phraseGroups.values()){
    let best={cost:Infinity,octave:0};
    for(let octave=-4;octave<=4;octave++){
      let cost=Math.abs(octave)*1.5;
      for(const n of phrase){const p=n.midi+shift+octave*12;cost+=(Math.max(0,instrument.minMidi-p)+Math.max(0,p-instrument.maxMidi))*8;}
      if(cost<best.cost)best={cost,octave};
    }
    for(const n of phrase)registerByNote.set(n,n.midi+shift+best.octave*12);
  }
  const groups=new Map();
  for(const n of retained){const time=Math.round(n.startMs/10)*10;if(!groups.has(time))groups.set(time,[]);groups.get(time).push(n);}
  const output=[],previous=new Map();let active=[];
  for(const [time,source] of [...groups].sort((a,b)=>a[0]-b[0])) {
    const actualTime=Math.min(...source.map(n=>n.startMs));
    active=active.filter(n=>n.startMs+n.durationMs>actualTime);
    // A folded sustained accompaniment must not force a new melody phrase up
    // an octave. Release that accompaniment at the melody entrance instead.
    const melody=source.filter(n=>n.track!==bassTrack);
    if(melody.length){
      const floor=Math.min(...melody.map(n=>registerByNote.get(n)));
      const originalFloor=Math.min(...melody.map(n=>n.midi));
      for(const held of active){
        if(held.track===bassTrack&&held.originalMidi<originalFloor&&held.midi>floor){
          held.durationMs=Math.max(0,actualTime-held.startMs);
          held.accompanimentTrimmed=true;
        }
      }
      active=active.filter(n=>n.startMs+n.durationMs>actualTime);
    }
    // Identical simultaneous source pitches share one physical key.
    const unique=new Map();
    for(const n of source){const old=unique.get(n.midi);if(!old||n.velocity>old.velocity)unique.set(n.midi,n);}
    let chord=[...unique.values()].sort((a,b)=>a.midi-b.midi);
    let best;
    while(chord.length&&!best){
      let beam=[{cost:0,voicing:[]}];
      for(let index=0;index<chord.length;index++) {
        const n=chord[index],target=n.midi+shift;
        const exact=pitches.filter(p=>pc(p)===pc(target));
        const candidates=exact.length?exact:pitches.filter(p=>circularDistance(p,target)===1);
        const next=[];
        const register=registerByNote.get(n);
        for(const path of beam)for(const pitch of candidates){
          // Preserve the original vertical ordering, including across tracks.
          if(index&&(pitch<path.voicing.at(-1)||(pitch===path.voicing.at(-1)&&pc(n.midi)!==pc(chord[index-1].midi))))continue;
          let cost=path.cost+Math.abs(pitch-register)*5;
          for(let j=0;j<index;j++){
            const originalInterval=pc(n.midi-chord[j].midi),actualInterval=pc(pitch-path.voicing[j]);
            const change=circularDistance(originalInterval,actualInterval);
            cost+=change*18;
            if([0,3,4,5,7,8,9].includes(originalInterval)&&[1,2,6,10,11].includes(actualInterval))cost+=18;
          }
          for(const held of active){
            const original=n.midi-held.originalMidi,actual=pitch-held.midi;
            if(original*actual<0)cost+=180;
            if(pc(original)!==0&&actual===0)cost+=25;
            cost+=circularDistance(pc(original),pc(actual))*3;
          }
          const prev=previous.get(n.track);
          if(prev&&time-prev.time<1800){
            const original=n.midi-prev.source,actual=pitch-prev.pitch;
            cost+=Math.abs(actual-Math.sign(original)*Math.min(12,Math.abs(original)))*.35;
            if(original*actual<0)cost+=3;
          }
          next.push({cost,voicing:[...path.voicing,pitch]});
        }
        next.sort((a,b)=>a.cost-b.cost);beam=next.slice(0,96);
        if(!beam.length)break;
      }
      if(beam.length&&beam[0].voicing.length===chord.length)best=beam[0];
      else {
        // Keep the outer voices; simplify the quietest inner chord tone if needed.
        if(chord.length<=2)throw new Error('Unable to voice the chord within instrument range');
        let remove=1;for(let i=2;i<chord.length-1;i++)if(chord[i].velocity<chord[remove].velocity)remove=i;
        chord.splice(remove,1);
      }
    }
    chord.forEach((n,i)=>{
      // If the bass has no lower playable octave under a held melody, omit this
      // accompaniment attack rather than lifting the established melody register.
      if(n.track===bassTrack&&active.some(held=>held.track!==bassTrack&&held.originalMidi>n.midi&&held.midi<best.voicing[i]))return;
      const mapped={...n,originalMidi:n.midi,midi:best.voicing[i],voiceRole:i===chord.length-1?'melody':i===0?'bass':'harmony'};
      output.push(mapped);active.push(mapped);
    });
    // Use one outer anchor per track rather than cycling through chord interiors.
    for(const {track} of tracks){const ns=chord.map((n,i)=>({n,pitch:best.voicing[i]})).filter(x=>x.n.track===track);
      if(ns.length){const anchor=track===bassTrack?ns[0]:ns.at(-1);previous.set(track,{time,source:anchor.n.midi,pitch:anchor.pitch});}
    }
  }
  const playable=new Map();
  for(const n of output){const id=`${Math.round(n.startMs/10)}:${n.midi}`;const old=playable.get(id);if(!old||n.velocity>old.velocity)playable.set(id,n);}
  return {notes:[...playable.values()].sort((a,b)=>a.startMs-b.startMs),bassTrack};
}
