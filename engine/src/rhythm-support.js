// Recover one articulated voice, never an entire chord track. A note held on
// another track does not replace repeated attacks on the same melody pitch.
export function recoverRhythm(notes,retained,melody,mapPitch,{sustain=false}={}) {
  const lead=[...melody],groups=new Map();
  for(const n of notes) {
    if(melody.has(n))continue;
    const bucket=Math.floor(n.startMs/8000),id=`${bucket}:${n.track}`;
    const ns=groups.get(id)??[];ns.push(n);groups.set(id,ns);
  }
  const ranked=new Map();
  for(const ns of groups.values()) {
    const bucket=Math.floor(ns[0].startMs/8000);
    const onsets=new Map();
    for(const n of ns){const group=onsets.get(n.startMs)??[];group.push(n);onsets.set(n.startMs,group);}
    const line=[...onsets.values()].map(group=>{
      const active=lead.filter(m=>m.startMs<=group[0].startMs+20&&m.startMs+m.durationMs>group[0].startMs);
      return group.slice().sort((a,b)=>Number(active.some(m=>m.midi===b.midi))-Number(active.some(m=>m.midi===a.midi))||b.midi-a.midi)[0];
    }).sort((a,b)=>a.startMs-b.startMs);
    const matched=line.filter(n=>lead.some(m=>m.startMs<=n.startMs+20&&m.startMs+m.durationMs>n.startMs&&m.midi===n.midi));
    if(line.length<6||matched.length<3||matched.length/line.length<.25)continue;
    const score=matched.length/line.length+Math.min(line.length,32)/32;
    if(!ranked.has(bucket)||ranked.get(bucket).score<score)ranked.set(bucket,{line,score});
  }
  let added=0;
  for(const {line} of ranked.values())for(const n of line) {
    if(retained.has(n))continue;
    const pitch=mapPitch(n);
    const active=lead.filter(m=>m.startMs<=n.startMs+20&&m.startMs+m.durationMs>n.startMs);
    const sameVoice=active.some(m=>m.midi===n.midi&&mapPitch(m)===pitch);
    if(!sameVoice && active.some(m=>pitch>=mapPitch(m)-2))continue;
    if([...retained].some(m=>Math.abs(m.startMs-n.startMs)<20&&mapPitch(m)===pitch))continue;
    if(!sameVoice&&sustain&&[...retained].some(m=>!melody.has(m)&&m.startMs<n.startMs+n.durationMs&&m.startMs+m.durationMs>n.startMs))continue;
    // A single source attack is useful even when there is no 800ms silence.
    retained.add(n);added++;
  }
  return added;
}
