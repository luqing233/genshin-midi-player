const consonant=d=>[0,3,4,5,7,8,9].includes(((d%12)+12)%12);
const overlap=(a,b)=>Math.max(0,Math.min(a.startMs+a.durationMs,b.startMs+b.durationMs)-Math.max(a.startMs,b.startMs));

// Restore an existing sustained support voice only after assessing the complete
// phrase. Short passing dissonances need not erase an otherwise useful chord.
export function restoreSustainedHarmony(candidates,retained,melody,mapPitch,{sustain=false}={}) {
  const lead=[...melody];
  let added=0;
  const choices=candidates.filter(n=>!retained.has(n)&&!melody.has(n)&&n.durationMs>=120)
    .sort((a,b)=>a.startMs-b.startMs||b.durationMs-a.durationMs||mapPitch(a)-mapPitch(b));
  for(const n of choices) {
    const pitch=mapPitch(n);
    if(!Number.isFinite(pitch))continue;
    // Do not restore a low source voice above (or onto) a higher source voice
    // merely because octave folding made the new interval consonant.
    if(n.midi<=60&&[...retained].some(m=>m.track!==n.track&&m.midi>n.midi&&m.startMs<=n.startMs
      &&m.startMs+m.durationMs>n.startMs&&pitch>=mapPitch(m)))continue;
    const sounding=lead.filter(m=>overlap(n,m)>0);
    const bounds=[n.startMs,n.startMs+n.durationMs,...sounding.flatMap(m=>[Math.max(n.startMs,m.startMs),Math.min(n.startMs+n.durationMs,m.startMs+m.durationMs)])]
      .sort((a,b)=>a-b);
    let exposed=0,bad=0,longestBad=0,run=0;
    for(let i=1;i<bounds.length;i++) {
      const start=bounds[i-1],end=bounds[i],active=sounding.filter(m=>m.startMs<end&&m.startMs+m.durationMs>start);
      if(!active.length){run=0;continue;}
      exposed+=end-start;
      const clash=active.some(m=>{
        const distance=mapPitch(m)-pitch;
        // Unison is one physical key, not two beating voices. A moderate upper
        // chord tone is allowed; near-seconds or a much higher voice still mask.
        return distance!==0&&(Math.abs(distance)<=2||distance < -7||!consonant(distance));
      });
      if(clash){bad+=end-start;run+=end-start;longestBad=Math.max(longestBad,run);}else run=0;
    }
    if(bad>exposed*.15||longestBad>180)continue;
    // Same-onset same-key voices add no independent harmony. A held wind key
    // must also not be retriggered just to restore an octave duplicate.
    if([...retained].some(m=>mapPitch(m)===pitch&&(Math.abs(m.startMs-n.startMs)<25||(sustain&&!melody.has(m)&&overlap(n,m)>25))))continue;
    const backing=[...retained].filter(m=>!melody.has(m));
    if(sustain) {
      const other=backing.filter(m=>overlap(n,m)>25);
      if(other.some(m=>Math.abs(mapPitch(m)-pitch)<3||!consonant(mapPitch(m)-pitch)))continue;
      const times=[n.startMs,...other.map(m=>Math.max(n.startMs,m.startMs))];
      if(times.some(t=>other.filter(m=>m.startMs<=t&&m.startMs+m.durationMs>t).length>=2))continue;
    }else {
      // Plucks need headroom for their strong tails, not the source note-off.
      const active=[...retained].filter(m=>m.startMs<n.startMs+650&&m.startMs+650>n.startMs);
      if(new Set([...active.map(mapPitch),pitch]).size>4)continue;
    }
    retained.add(n);added++;
  }
  return added;
}
