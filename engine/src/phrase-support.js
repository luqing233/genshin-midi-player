const median = xs => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)] ?? 0;
import {addWindSupport} from './wind-support.js';

// Follow a complete answering line during a lead rest, even if it never repeats
// the lead. Bass pulses alone must not make a melodic rest look covered.
export function recoverReplies(notes, melody, mapPitch) {
  const spans = [];
  for (const n of [...melody].sort((a,b)=>a.startMs-b.startMs)) {
    const last = spans.at(-1), end = n.startMs+n.durationMs;
    if (last && n.startMs <= last.end+40) last.end = Math.max(last.end,end);
    else spans.push({start:n.startMs,end});
  }
  const replies = [];
  for (let i=1;i<spans.length;i++) {
    const start = spans[i-1].end, end = spans[i].start;
    if (end-start < 450) continue;
    const candidates = new Map();
    for (const n of notes) {
      if (n.startMs < start+25 || n.startMs+n.durationMs > end+25) continue;
      if (!Number.isFinite(mapPitch(n))) continue;
      const line = candidates.get(n.track) ?? []; line.push(n); candidates.set(n.track,line);
    }
    const ranked = [...candidates].map(([track,line])=>{
      line.sort((a,b)=>a.startMs-b.startMs || b.velocity-a.velocity);
      // One source voice per onset, not the whole accompanying chord.
      const onsets = new Map();
      for (const n of line) if (!onsets.has(n.startMs)) onsets.set(n.startMs,n);
      const voice = [...onsets.values()];
      const distinct = new Set(voice.map(n=>n.midi)).size;
      const steps = voice.slice(1).map((n,j)=>Math.abs(n.midi-voice[j].midi));
      const continuity = steps.filter(x=>x<=7).length/Math.max(1,steps.length);
      const duration = voice.reduce((sum,n)=>sum+n.durationMs,0)/(end-start);
      const monophony = voice.length/line.length;
      const score = Math.min(6,distinct)*.7 + Math.min(1,duration)*2 + continuity - (1-monophony)*6
        + Math.min(voice.length,12)*.1 - Math.max(0,voice.length/(end-start)*1000-6)*.4;
      return {track,voice,distinct,continuity,score};
    }).filter(p=>p.voice.length>=3 && p.distinct>=3 && p.continuity>=.65 && median(p.voice.map(n=>n.midi))>=60)
      .sort((a,b)=>b.score-a.score || a.track-b.track);
    if (ranked[0]) replies.push(...ranked[0].voice);
  }
  return replies;
}

// Retain one real chord tone at spaced chord attacks. Never synthesize notes,
// double a melody key, or place support above a sounding melodic voice.
export function addHarmonicSupport(notes, retained, melody, mapPitch, {sustain=false}={}) {
  if (sustain) return addWindSupport(notes, retained, melody, mapPitch);
  const groups = new Map();
  for (const n of notes) {
    const tick = Math.round(n.startMs/20), group = groups.get(tick) ?? [];
    group.push(n); groups.set(tick,group);
  }
  const lead = [...melody];
  let last = -Infinity, previousSignature = '', added = 0;
  for (const group of [...groups.values()].sort((a,b)=>a[0].startMs-b[0].startMs)) {
    const time = group[0].startMs;
    const active = lead.filter(n=>n.startMs<=time+25 && n.startMs+n.durationMs>time);
    if (!active.length || time-last<300) continue;
    const chord = group.filter(n=>!melody.has(n) && n.velocity>=55);
    if (new Set(chord.map(n=>n.midi%12)).size<3) continue;
    const signature = [...new Set(chord.map(n=>n.midi%12))].sort((a,b)=>a-b).join(',');
    if (signature===previousSignature && time-last<600) continue;
    const ceiling = Math.min(...active.map(mapPitch))-2;
    const sounding = [...retained].filter(n=>n.startMs<=time+25 && n.startMs+650>time);
    if (new Set(sounding.map(mapPitch)).size>=3) continue;
    const floor = Math.min(...sounding.filter(n=>!melody.has(n)).map(mapPitch));
    const choices = chord.filter(n=>!retained.has(n) && Number.isFinite(mapPitch(n)) && mapPitch(n)<ceiling
      && (!Number.isFinite(floor)||mapPitch(n)>floor)
      && !sounding.some(m=>mapPitch(m)===mapPitch(n))
      && !lead.some(m=>m.startMs<time+650 && m.startMs+650>time && mapPitch(n)>=mapPitch(m)-2));
    choices.sort((a,b)=>b.durationMs-a.durationMs || b.velocity-a.velocity || mapPitch(a)-mapPitch(b));
    if (!choices.length) continue;
    retained.add(choices[0]); last=time; previousSignature=signature; added++;
  }
  return added;
}
