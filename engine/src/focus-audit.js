// Detect structural dropouts, not intentional accompaniment omissions. Source
// durations distinguish held melodies from silence; no fixed tail truncation.
export function findDroppedPassages(full,active,source,{minimumGapMs=800}={}) {
  const duration=n=>Math.max(80,source[n.sourceNoteIndex]?.durationMs??n.durationMs);
  const end=full.reduce((end,n)=>Math.max(end,n.startMs+duration(n)),0);
  const spans=active.map(n=>[n.startMs,n.startMs+duration(n)]).sort((a,b)=>a[0]-b[0]);
  let coveredUntil=0;const gaps=[];
  for(const [start,stop] of [...spans,[end,end]]) {
    if(start-coveredUntil>=minimumGapMs) {
      const omitted=full.filter(n=>n.startMs>=coveredUntil&&n.startMs<start);
      const onsets=new Set(omitted.map(n=>n.startMs));
      if(onsets.size>=2)gaps.push({startMs:coveredUntil,endMs:start,onsets:onsets.size,tracks:[...new Set(omitted.map(n=>n.track))]});
    }
    coveredUntil=Math.max(coveredUntil,stop);
  }
  return gaps;
}
