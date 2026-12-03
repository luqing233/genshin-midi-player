const white=new Set([0,2,4,5,7,9,11]);
const pc=n=>(n%12+12)%12;

// Dynamic-mode mapping only. All voices share one key; an unavailable semitone
// moves by at most one semitone. No local phrase smoothing or note deletion.
export function mapFocusedPitch(midi,shift,keyCount) {
  const raw=midi+shift, snapped=!white.has(pc(raw));
  let pitch=raw-(snapped?1:0);
  const before=pitch,max=48+keyCount/7*12-1;
  while(pitch<48)pitch+=12;
  while(pitch>max)pitch-=12;
  return {midi:pitch,referenceSnapped:snapped,referenceFolded:pitch!==before};
}

// Integrate shared physical-key time, counting a chord with duplicate voices once per key.
function windOverlapScorer(selection, indices) {
  const melody=new Set(selection.melody??selection.primary);
  const events=[];
  for(const note of selection.notes) {
    if(!(note.durationMs>0))continue;
    const role=melody.has(note)?'lead':'backing';
    const id=indices.get(note);
    events.push({id,role,time:note.startMs,delta:1},
      {id,role,time:note.startMs+note.durationMs,delta:-1});
  }
  events.sort((a,b)=>a.time-b.time);
  return pitchAt=>{
    const keys=new Map();
    let overlap=0;
    for(const {id,role,time,delta} of events) {
      const pitch=pitchAt(id);
      let key=keys.get(pitch);
      if(!key){key={lead:0,backing:0,time};keys.set(pitch,key);}
      if(key.lead>0 && key.backing>0)overlap+=time-key.time;
      key[role]+=delta;
      key.time=time;
    }
    return overlap;
  };
}

export function chooseMelodyTranspose(base,source,selection,{keyCount=21,sustain=false,acceptMapping=()=>true}={}) {
  const votes=new Map();
  for(const w of selection.arrangement.windows)votes.set(w.leadTrack,(votes.get(w.leadTrack)??0)+1);
  const dominant=[...votes].sort((a,b)=>b[1]-a[1])[0];
  const primary=selection.primary??[];
  const lead=dominant&&dominant[1]>=selection.arrangement.windows.length*.6
    ?primary.filter(n=>n.track===dominant[0]):primary;
  if(lead.length<8)return {...base,decision:null};
  const indices=new Map(source.map((n,i)=>[n,i]));
  const leadIds=lead.map(n=>indices.get(n));
  const baseById=new Map(base.notes.map(n=>[n.sourceNoteIndex,n]));
  const tracks=new Map();
  for(const n of lead) {const ns=tracks.get(n.track)??[];ns.push(n);tracks.set(n.track,ns);}
  for(const ns of tracks.values())ns.sort((a,b)=>a.startMs-b.startMs||a.midi-b.midi);
  const weights=new Map();
  for(const ns of tracks.values())ns.forEach((n,i)=>{
    const cadence=!ns[i+1]||ns[i+1].startMs-n.startMs-n.durationMs>=200;
    weights.set(n,1+Math.min(n.durationMs,1500)/750+(cadence?.6:0)+(n.velocity??80)/254);
  });
  function evaluate(mapping,shift) {
    let loss=0,weight=0,snapped=0,folded=0,intervalError=0,intervalWeight=0,changedIntervals=0;
    const edgeErrors=[];
    for(const n of lead) {
      const m=mapping(indices.get(n)),w=weights.get(n);
      const delta=Math.min(pc(m.midi-n.midi-shift),pc(n.midi+shift-m.midi));
      snapped+=Number(delta!==0);folded+=Number(m.referenceFolded);
      loss+=w*(delta*(sustain?5:3)+Number(m.referenceFolded)*(sustain?10:8));weight+=w;
    }
    for(const ns of tracks.values())for(let i=1;i<ns.length;i++) {
      const a=ns[i-1],b=ns[i];
      if(a.startMs===b.startMs||b.startMs-a.startMs-a.durationMs>2000)continue;
      const error=Math.abs((mapping(indices.get(b)).midi-mapping(indices.get(a)).midi)-(b.midi-a.midi));
      edgeErrors.push(error);
      const w=(weights.get(a)+weights.get(b))/2;
      intervalError+=w*Math.min(error,24)/12;intervalWeight+=w;changedIntervals+=Number(error>0);
    }
    const contour=intervalError/Math.max(1,intervalWeight);
    return {loss:loss/weight+contour*(sustain?16:12),contour,snapped,folded,changedIntervals,edgeErrors,exact:snapped===0&&folded===0};
  }
  const baseline=evaluate(i=>baseById.get(i),base.arrangement.totalShiftSemitones);
  const sharedKeyTime=sustain?windOverlapScorer(selection,indices):null;
  if(sharedKeyTime)baseline.sharedKeyMs=sharedKeyTime(i=>baseById.get(i).midi);
  const protectedTracks=new Map();
  for(const n of selection.melody??primary) {
    const ns=protectedTracks.get(n.track)??[];ns.push(n);protectedTracks.set(n.track,ns);
  }
  const protectedEdges=[];
  for(const ns of protectedTracks.values()) {
    ns.sort((a,b)=>a.startMs-b.startMs||a.midi-b.midi);
    for(let i=1;i<ns.length;i++) {
      const a=ns[i-1],b=ns[i];
      if(a.startMs===b.startMs||b.startMs-a.startMs-a.durationMs>2000)continue;
      const ai=indices.get(a),bi=indices.get(b),interval=b.midi-a.midi;
      protectedEdges.push({ai,bi,interval,error:Math.abs(baseById.get(bi).midi-baseById.get(ai).midi-interval)});
    }
  }
  const candidates=[];
  for(let shift=-48;shift<=48;shift++) {
    const mapping=source.map(n=>mapFocusedPitch(n.midi,shift,keyCount));
    const metrics=evaluate(i=>mapping[i],shift);
    // Never trade a worse melody contour for more playable accompaniment.
    if(!metrics.exact && metrics.contour>baseline.contour+1e-9)continue;
    if(metrics.changedIntervals>baseline.changedIntervals)continue;
    if(metrics.edgeErrors.some((error,i)=>error>=7&&error>baseline.edgeErrors[i]))continue;
    if(protectedEdges.some(e=>{
      const error=Math.abs(mapping[e.bi].midi-mapping[e.ai].midi-e.interval);
      return error>=7&&error>e.error;
    }))continue;
    if(sharedKeyTime)metrics.sharedKeyMs=sharedKeyTime(i=>mapping[i].midi);
    candidates.push({shift,mapping,...metrics});
  }
  // Backing is only a tie-breaker, normalized per track so repeating dense
  // chords cannot outvote the melody. Wind weights semitone distortion more.
  const leadSet=new Set(leadIds),selectedSet=new Set(selection.notes),backing=new Map();
  source.forEach((n,i)=>{if(!leadSet.has(i)&&selectedSet.has(n)){const ids=backing.get(n.track)??[];ids.push(i);backing.set(n.track,ids);}});
  const interactions=[];
  for(const ids of backing.values()) {
    const stride=Math.max(1,Math.ceil(ids.length/32)),pairs=[];
    for(let j=0;j<ids.length;j+=stride) {
      const id=ids[j],n=source[id],end=n.startMs+(sustain?n.durationMs:650);
      for(const m of lead) {
        const overlap=Math.min(end,m.startMs+(sustain?m.durationMs:650))-Math.max(n.startMs,m.startMs);
        if(overlap>25)pairs.push([id,indices.get(m)]);
      }
    }
    interactions.push(pairs);
  }
  for(const c of candidates) {
    let sum=0;
    for(const ids of backing.values()) {
      let cost=0;
      for(const i of ids)cost+=Number(c.mapping[i].referenceSnapped)*(sustain?2:1)+Number(c.mapping[i].referenceFolded);
      sum+=cost/ids.length;
    }
    c.backingCost=sum/Math.max(1,backing.size);
    let harmonicCost=0;
    for(const pairs of interactions) {
      let cost=0;
      for(const [b,m] of pairs) {
        const actual=c.mapping[m].midi-c.mapping[b].midi;
        const original=source[m].midi-source[b].midi;
        cost+=Number(pc(actual)!==pc(original))+(actual<=2?(sustain?2:1):0);
      }
      harmonicCost+=cost/Math.max(1,pairs.length);
    }
    c.backingCost+=harmonicCost/Math.max(1,interactions.length);
  }
  candidates.sort((a,b)=>Number(b.exact)-Number(a.exact)||a.loss-b.loss
    ||(sustain?a.sharedKeyMs-b.sharedKeyMs:0)||a.backingCost-b.backingCost
    ||Math.abs(a.shift-base.arrangement.totalShiftSemitones)-Math.abs(b.shift-base.arrangement.totalShiftSemitones)||a.shift-b.shift);
  const best=candidates.find(c=>(c.exact&&!baseline.exact||c.loss<baseline.loss-1e-6
    ||(sustain && c.exact===baseline.exact && Math.abs(c.loss-baseline.loss)<1e-6 && c.sharedKeyMs<baseline.sharedKeyMs))&&acceptMapping(c));
  const apply=Boolean(best);
  const chosen=apply?best:{shift:base.arrangement.totalShiftSemitones,...baseline};
  const decision={strategy:'melody-first',applied:Boolean(apply),leadNotes:lead.length,leadTracks:[...tracks.keys()],
    shift:chosen.shift,exact:chosen.exact,snapped:chosen.snapped,folded:chosen.folded,
    changedIntervals:chosen.changedIntervals,loss:chosen.loss,contour:chosen.contour,
    before:Object.fromEntries(Object.entries(baseline).filter(([key])=>key!=='edgeErrors')),
    alternatives:candidates.slice(0,3).map(({shift,exact,snapped,folded,changedIntervals})=>({shift,exact,snapped,folded,changedIntervals}))};
  if(sustain)decision.sharedKeyMs=chosen.sharedKeyMs;
  if(!apply)return {...base,decision};
  const notes=base.notes.map(n=>({...n,...best.mapping[n.sourceNoteIndex]}));
  return {notes,decision,arrangement:{...base.arrangement,totalShiftSemitones:best.shift,keyShift:pc(best.shift),
    octaveShift:(best.shift-pc(best.shift)-12)/12,semitoneMapping:'adjacent-lower',registerChanges:[]}};
}
