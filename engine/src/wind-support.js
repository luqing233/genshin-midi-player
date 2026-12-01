// A held wind tone stays prominent until release. Unlike a pluck, it must be
// compatible with the entire melody interval, including entrances after attack.
export function addWindSupport(notes, retained, melody, mapPitch) {
  const lead=[...melody].sort((a,b)=>a.startMs-b.startMs);
  const durations=lead.map(n=>n.durationMs).sort((a,b)=>a-b);
  const typical=durations[Math.floor(durations.length/2)]??300;
  const minHold=Math.max(120,Math.min(400,typical*.65));
  const spacing=Math.max(600,Math.min(1200,typical*2));
  const overlap=(a,b)=>Math.min(a.startMs+a.durationMs,b.startMs+b.durationMs)-Math.max(a.startMs,b.startMs);
  const significant=(a,b)=>overlap(a,b)>Math.min(100,a.durationMs*.25,b.durationMs*.25);
  const groups=new Map();
  for(const n of notes) {
    const id=Math.round(n.startMs/20),group=groups.get(id)??[];
    group.push(n);groups.set(id,group);
  }
  let last=-Infinity,added=0;
  for(const group of [...groups.values()].sort((a,b)=>a[0].startMs-b[0].startMs)) {
    const time=group[0].startMs;
    if(time-last<spacing)continue;
    const chord=group.filter(n=>!melody.has(n)&&n.velocity>=55);
    if(new Set(chord.map(n=>n.midi%12)).size<3)continue;
    const choices=chord.filter(n=>{
      if(retained.has(n)||n.durationMs<minHold||!Number.isFinite(mapPitch(n)))return false;
      const sounding=lead.filter(m=>significant(n,m));
      // Add support under a real sustained melody, not in its breathing space.
      if(!sounding.some(m=>m.startMs<=n.startMs+25&&m.startMs+m.durationMs>n.startMs))return false;
      if([...retained].some(m=>!melody.has(m)&&significant(n,m)))return false;
      return sounding.every(m=>{
        const interval=mapPitch(m)-mapPitch(n);
        // Avoid seconds, tritones and sevenths that become exposed as held tones.
        return interval>=5 && [0,3,4,5,7,8,9].includes(interval%12);
      });
    }).sort((a,b)=>b.durationMs-a.durationMs||b.velocity-a.velocity||mapPitch(a)-mapPitch(b));
    if(choices.length){retained.add(choices[0]);last=time;added++;}
  }
  return added;
}
