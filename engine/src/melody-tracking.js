// Track a single source voice across the entire selected track. Every candidate
// is an actual MIDI note; no notes are invented and no source durations changed.
export function repeatedVoiceHints(groups) {
  const size=12;
  const hints=new Map();
  const top=groups.map(g=>Math.max(...g.map(n=>n.midi)));
  const kind=start=>{
    const window=groups.slice(start,start+size);
    if(window.length!==size)return null;
    if(window.filter(g=>g.length===1).length>=3 && window.filter(g=>new Set(g.map(n=>n.midi%12)).size>1).length>=3)return 'absolute';
    if(window.filter(g=>g.some(a=>g.some(b=>b.midi-a.midi===12))).length>=8)return 'octave';
    return null;
  };
  // Mixed single-note/chord phrases expose an upper voice more reliably than
  // pure octave doubling. Repeated upper contours are evidence, not a forced
  // transcription; retain the original single-note variants at each occurrence.
  const kinds=Array.from({length:Math.max(0,groups.length-size+1)},(_,i)=>kind(i));
  for(let a=0;a+size<=groups.length;a++) {
    if(!kinds[a])continue;
    for(let b=a+size;b+size<=groups.length;b++) {
      if(!kinds[b])continue;
      let matches=0, rhythm=true;
      for(let k=0;k<size;k++) {
        if(Math.abs((groups[a+k][0].startMs-groups[a][0].startMs)-(groups[b+k][0].startMs-groups[b][0].startMs))>12){rhythm=false;break;}
        if(top[a+k]%12===top[b+k]%12)matches++;
      }
      if(!rhythm||matches<size-1)continue;
      for(let k=0;k<size;k++) {
        if(top[a+k]%12!==top[b+k]%12)continue;
        for(const [i,peer] of [[a+k,b+k],[b+k,a+k]]) {
          const hint=hints.get(i)??{midi:top[i],peers:new Set(),absolute:false};
          if(kinds[a]==='absolute'&&kinds[b]==='absolute')hint.absolute=true;
          hint.peers.add(groups[peer][0].startMs);hints.set(i,hint);
        }
      }
    }
  }
  return hints;
}

export function trackMelody(notes, {voiceFocus=false}={}) {
  const grouped=new Map();
  for(const n of notes) {
    const id=n.startTick??n.startMs;
    const group=grouped.get(id)??[];group.push(n);grouped.set(id,group);
  }
  const groups=[...grouped.values()].sort((a,b)=>a[0].startMs-b[0].startMs);
  const repeated=repeatedVoiceHints(groups);
  let previous=[];
  const layers=[];
  for(const [groupIndex,group] of groups.entries()) {
    const voiceHint=repeated.get(groupIndex);
    const pcs=new Map();
    for(const n of group) pcs.set(n.midi%12,(pcs.get(n.midi%12)??0)+1);
    const doubled=[...pcs.values()].some(count=>count>1);
    const maxDuration=Math.max(...group.map(n=>n.durationMs));
    const maxVelocity=Math.max(...group.map(n=>n.velocity));
    const layer=group.map(note=>{
      // Octave-doubled pitch classes are stronger melody evidence than inner
      // chord tones. Choose their register by continuity, not always high/low.
      const local=(doubled&&pcs.get(note.midi%12)===1?(voiceFocus?2:8):0)
        +(maxVelocity-note.velocity)*(voiceFocus?.25:.1)
        +Math.max(0,1-note.durationMs/Math.max(1,maxDuration))*(voiceFocus?6:3)
        +(voiceHint?.absolute?Math.abs(note.midi-voiceHint.midi)*1.75:0);
      let best={cost:local,parent:-1,note};
      if(previous.length) {
        best.cost=Infinity;
        previous.forEach((p,index)=>{
          const distance=Math.abs(note.midi-p.note.midi);
          const rest=note.startMs-(p.note.startMs+p.note.durationMs);
          // In dynamic voice selection continuity must not overpower duration,
          // velocity or a deliberate source leap and lock onto a stationary bass.
          const continuity=voiceFocus?Math.min(6,distance*.3+Math.max(0,distance-7)*.2)
            :distance*.65+Math.max(0,distance-7)*(voiceHint?.5:2);
          const previousHint=repeated.get(groupIndex-1);
          // Repeated octave doubles define a contour, not an obligatory upper
          // octave. Follow that contour in the register established on entry.
          const contour=voiceHint&&previousHint
            ? Math.abs((note.midi-p.note.midi)-(voiceHint.midi-previousHint.midi))*2 : 0;
          const cost=p.cost+local+continuity*(rest>=500?.25:1)+contour;
          if(cost<best.cost) best={cost,parent:index,note};
        });
      }
      return best;
    });
    layers.push(layer);previous=layer;
  }
  if(!layers.length)return [];
  let index=previous.reduce((best,p,i)=>p.cost<previous[best].cost?i:best,0);
  const result=[];
  for(let i=layers.length-1;i>=0;i--) {
    const state=layers[i][index];result.push({...state.note,sourceSingle:groups[i].length===1,
      registerAnchor:!!repeated.get(i)?.absolute||!!repeated.get(i-1)?.absolute,
      repeatedContour:!!repeated.get(i)&&!!repeated.get(i-1)&&!repeated.get(i)?.absolute&&!repeated.get(i-1)?.absolute});index=state.parent;
  }
  return result.reverse();
}

// Use ONE octave placement for the complete melody, never per-note folding.
// Reject material that cannot fit, instead of silently changing its contour.
export function placeMelody(notes,instrument,shift) {
  if(!notes.length)return {notes:[],octaveShift:0};
  const low=Math.min(...notes.map(n=>n.midi+shift));
  const high=Math.max(...notes.map(n=>n.midi+shift));
  const octaves=Array.from({length:11},(_,i)=>i-5).filter(o=>low+12*o>=instrument.minMidi&&high+12*o<=instrument.maxMidi);
  if(!octaves.length)throw new Error(`旋律跨度 ${high-low} 半音无法整体放入当前音域；需要人工分句，不允许逐音折返。`);
  octaves.sort((a,b)=>Math.abs(a)-Math.abs(b));
  const octaveShift=octaves[0]*12;
  return {notes:notes.map(n=>({...n,originalMidi:n.midi,midi:n.midi+shift+octaveShift})),octaveShift};
}

function betterPlacement(candidate,current) {
  if(!Number.isFinite(candidate.cost))return false;
  if(!Number.isFinite(current.cost))return true;
  if(candidate.repairs!==current.repairs)return candidate.repairs<current.repairs;
  if(candidate.splitRepeats!==current.splitRepeats)return candidate.splitRepeats<current.splitRepeats;
  if(candidate.reversals!==current.reversals)return candidate.reversals<current.reversals;
  if(candidate.collapsed!==current.collapsed)return candidate.collapsed<current.collapsed;
  if(candidate.movedAnchors!==current.movedAnchors)return candidate.movedAnchors<current.movedAnchors;
  return candidate.cost<current.cost;
}

export function placeMelodyPhrases(notes,instrument,shift,{overflow='reject'}={}) {
  // Candidate boundaries come from source rests or large source leaps, never
  // from a note crossing the instrument ceiling or a fixed time window.
  const phrases=[];
  for(const n of notes) {
    const prev=phrases.at(-1)?.at(-1);
    if(!prev || n.startMs-prev.startMs-prev.durationMs>=120 || Math.abs(n.midi-prev.midi)>=7) phrases.push([]);
    phrases.at(-1).push(n);
  }
  const layers=[];
  for(const phrase of phrases) {
    let low=Math.min(...phrase.map(n=>n.midi+shift)),high=Math.max(...phrase.map(n=>n.midi+shift));
    let candidates=Array.from({length:11},(_,i)=>(i-5)*12).filter(o=>low+o>=instrument.minMidi&&high+o<=instrument.maxMidi);
    if(!candidates.length && overflow==='compress') {
      // One monotone transform for the WHOLE oversized phrase. Preserve timing,
      // event count and directional contour; accept repeated pitches instead of
      // wraparound. This necessarily sacrifices exact intervals/pitch classes.
      let runEnd=0;
      while(runEnd+1<phrase.length&&phrase[runEnd+1].midi>phrase[runEnd].midi)runEnd++;
      const anchor=runEnd>=7&&phrase[0].midi+shift===low?phrase[runEnd].midi+shift:high;
      const octaves=Array.from({length:11},(_,i)=>(i-5)*12);
      const penalty=o=>Math.max(0,instrument.minMidi-low-o)+Math.max(0,anchor+o-instrument.maxMidi)+Math.abs(o)*.01;
      octaves.sort((a,b)=>penalty(a)-penalty(b));
      const base=octaves[0];
      const lower=Math.max(instrument.minMidi,low+base),upper=Math.min(instrument.maxMidi,high+base);
      const keys=[...instrument.keyByMidi.keys()].sort((a,b)=>a-b);
      // Anchor a long ascending run at its own peak. Changes in the following
      // phrase must not rescale an already adapted run retroactively.
      const anchorTarget=Math.min(upper,anchor+base);
      const mapped=phrase.map(n=>{
        const pitchIn=n.midi+shift;
        const target=pitchIn<=anchor
          ? lower+(pitchIn-low)/(anchor-low)*(anchorTarget-lower)
          : anchorTarget+(pitchIn-anchor)/(high-anchor)*(upper-anchorTarget);
        const pitch=keys.reduce((best,p)=>Math.abs(p-target)<Math.abs(best-target)?p:best,keys[0]);
        return {...n,sourceMidi:n.midi,midi:pitch-shift};
      });
      phrase.compression={sourceLow:low,sourceHigh:high,targetLow:Math.min(...mapped.map(n=>n.midi+shift)),targetHigh:Math.max(...mapped.map(n=>n.midi+shift)),changedNotes:mapped.filter(n=>n.midi!==n.sourceMidi).length};
      phrase.splice(0,phrase.length,...mapped);
      low=Math.min(...phrase.map(n=>n.midi+shift));high=Math.max(...phrase.map(n=>n.midi+shift));
      candidates=[0];
    }
    if(!candidates.length)throw Error(`连续乐句 ${phrase[0].startMs}ms 无法整体放入音域；禁止逐音折返。`);
    const anchored=candidates.includes(0) && phrase.some(n=>n.registerAnchor);
    if(anchored && overflow!=='compress')candidates=[0];
    const previous=layers.at(-1);
    layers.push(candidates.map(o=>{
      // Preserve octave leaps first. In the two-octave horn range, protect repeated
      // pitches and the direction of phrase joins before choosing the register.
      const movedAnchor=Number(anchored && o!==0);
      let best={octave:o,cost:Math.abs(o)/12,repairs:0,splitRepeats:0,reversals:0,collapsed:0,movedAnchors:movedAnchor,parent:-1};
      if(previous) {
        best.cost=Infinity;
        best.repairs=Infinity;
        previous.forEach((p,index)=>{
          const a=phrases[layers.length-1].at(-1),b=phrase[0];
          const jump=b.midi+o-a.midi-p.octave;
          const intentionalOctave=a.sourceSingle&&b.sourceSingle&&Math.abs(b.midi-a.midi)===12
            && b.startMs-a.startMs-a.durationMs<120;
          const repaired=intentionalOctave && o!==p.octave;
          if(repaired && overflow!=='compress')return;
          const repairs=p.repairs+Number(repaired);
          const brokenContour=b.repeatedContour&&o!==p.octave?120:0;
          const reversed=!phrase.compression&&!phrases[layers.length-1].compression&&(b.midi-a.midi)*jump<0?200:0;
          const cost=p.cost+Math.abs(o)/12+(p.octave===o?0:24)+Math.abs(jump)*.4+brokenContour+reversed;
          const sourceInterval=(b.sourceMidi??b.midi)-(a.sourceMidi??a.midi);
          const horn=instrument.id==='trumpet';
          const splitRepeats=p.splitRepeats+Number(horn && sourceInterval===0 && jump!==0);
          const reversals=p.reversals+Number(horn && sourceInterval*jump<0);
          const collapsed=p.collapsed+Number(horn && sourceInterval!==0 && jump===0);
          const candidate={octave:o,cost,parent:index,repairs,repaired,splitRepeats,reversals,collapsed,movedAnchors:p.movedAnchors+movedAnchor};
          if(betterPlacement(candidate,best))best=candidate;
        });
      }
      return best;
    }));
  }
  if(!layers.length)return {notes:[],phrases:[],transitionRepairs:[]};
  if(!layers.at(-1).some(s=>Number.isFinite(s.cost)))throw Error('无法在音域内保留明确的八度跳进；需要乐句级改编。');
  const last=layers.at(-1);
  let index=last.reduce((best,p,i)=>betterPlacement(p,last[best])?i:best,0);
  const transitionRepairs=[];
  const placed=[];
  for(let i=layers.length-1;i>=0;i--) {
    const state=layers[i][index],phrase=phrases[i];
    if(state.repaired) {
      const from=phrases[i-1].at(-1),to=phrase[0];
      const sourceInterval=to.midi-from.midi;
      transitionRepairs.push({startMs:to.startMs,sourceInterval,
        placedInterval:sourceInterval+state.octave-layers[i-1][state.parent].octave});
    }
    placed.push({startMs:phrase[0].startMs,endMs:phrase.at(-1).startMs+phrase.at(-1).durationMs,octaveShift:state.octave,compression:phrase.compression??null,
      notes:phrase.map(n=>({...n,originalMidi:n.sourceMidi??n.midi,midi:n.midi+shift+state.octave}))});
    index=state.parent;
  }
  placed.reverse();
  return {transitionRepairs:transitionRepairs.reverse(),notes:placed.flatMap(p=>p.notes),phrases:placed.map(({notes,...p})=>p)};
}
