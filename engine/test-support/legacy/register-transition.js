// Jointly revoice a bounded transition, rather than moving an octave error to
// an adjacent note. Non-octave pitch changes are an explicit range compromise.
export function repairRegisterTransitions(source, mapped, instrument, {protectedRanges=[],targetRange=null}={}) {
  const result=mapped.map(n=>({...n}));
  const repairs=[];
  const keys=[...instrument.keyByMidi.keys()].sort((a,b)=>a-b);
  const protectedNote=i=>protectedRanges.some(([a,b])=>source[i].startMs>=a&&source[i].startMs<b);
  const octave=i=>i>0&&source[i-1].sourceSingle&&source[i].sourceSingle
    &&Math.abs(source[i].midi-source[i-1].midi)===12
    &&source[i].startMs-source[i-1].startMs-source[i-1].durationMs<120;
  const legal=(i,a,b)=>{
    const original=source[i].midi-source[i-1].midi, actual=b-a;
    if(octave(i))return actual===original;
    if(original===0)return actual===0;
    return original*actual>0&&Math.abs(actual)<=Math.abs(original)+1;
  };
  for(let i=2;i<source.length;i++) {
    if(targetRange&&(source[i].startMs<targetRange[0]||source[i].startMs>=targetRange[1]))continue;
    if(!octave(i))continue;
    const incoming=source[i-1].midi-source[i-2].midi;
    const actual=result[i-1].midi-result[i-2].midi;
    if(incoming*actual>=0&&Math.abs(actual)<=Math.abs(incoming)+1)continue;
    let solved=null;
    for(let radius=1;radius<=80&&!solved;radius++) {
      const start=Math.max(0,i-1-radius),end=Math.min(source.length-1,i+radius);
      const lo=Math.max(0,start-1),hi=Math.min(source.length-1,end+1);
      let previous=[];const layers=[];
      for(let j=lo;j<=hi;j++) {
        const candidates=j<start||j>end||protectedNote(j)?[result[j].midi]:keys;
        const layer=candidates.map(pitch=>{
          const local=(pitch-result[j].midi)**2*2;
          let best={pitch,cost:local,parent:-1};
          if(previous.length){
            best.cost=Infinity;
            previous.forEach((p,k)=>{
              if(!Number.isFinite(p.cost)||!legal(j,p.pitch,pitch))return;
              const intervalError=(pitch-p.pitch)-(source[j].midi-source[j-1].midi);
              const cost=p.cost+local+intervalError**2*.5;
              if(cost<best.cost)best={pitch,cost,parent:k};
            });
          }
          return best;
        });
        layers.push(layer);previous=layer;
      }
      let index=previous.reduce((best,p,k)=>p.cost<previous[best].cost?k:best,0);
      if(!Number.isFinite(previous[index].cost))continue;
      const pitches=[];
      for(let j=layers.length-1;j>=0;j--){const state=layers[j][index];pitches.push(state.pitch);index=state.parent;}
      solved={lo,hi,pitches:pitches.reverse()};
    }
    if(!solved)throw Error(`无法在保护段落和旋律方向约束下修复 ${source[i].startMs}ms 的过渡。`);
    const changes=[];
    solved.pitches.forEach((pitch,k)=>{
      const j=solved.lo+k;
      if(result[j].midi!==pitch)changes.push({startMs:source[j].startMs,before:result[j].midi,after:pitch});
      result[j].midi=pitch;
    });
    repairs.push({jumpAtMs:source[i].startMs,startMs:source[solved.lo].startMs,endMs:source[solved.hi].startMs,changes});
  }
  return {notes:result,repairs};
}
