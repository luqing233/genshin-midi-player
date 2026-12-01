// Section-level role estimation plus note-time melody recovery and bass gates.
// Never rewrite a retained note or cut its release. Melody roles are heuristic.
const WINDOW_MS = 8000;
import {trackMelody} from './melody-tracking.js';
import {recoverReplies, addHarmonicSupport} from './phrase-support.js';
import {recoverRhythm} from './rhythm-support.js';
import {restoreSustainedHarmony} from './sustained-harmony.js';
const median = values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)] ?? 0;

function profile(track, notes, start, end) {
  const groups = new Map();
  for (const n of notes) {
    const t = Math.round(n.startMs / 20);
    const group = groups.get(t) ?? [];
    group.push(n); groups.set(t, group);
  }
  const tops = [...groups.values()].map(g=>Math.max(...g.map(n=>n.midi)));
  const steps = tops.slice(1).map((p,i)=>Math.abs(p-tops[i]));
  const duration = median(notes.map(n=>n.durationMs));
  const pitch = median(notes.map(n=>n.midi));
  const density = notes.length / Math.max(1,(end-start)/1000);
  const occupied = new Set();
  for(const n of notes) {
    const first=Math.max(0,Math.floor((n.startMs-start)/100));
    const last=Math.min(Math.ceil((end-start)/100),Math.ceil((n.startMs+n.durationMs-start)/100));
    for(let bin=first;bin<last;bin++)occupied.add(bin);
  }
  const coverage = occupied.size / Math.max(1,Math.ceil((end-start)/100));
  const single = [...groups.values()].filter(g=>new Set(g.map(n=>n.midi%12)).size===1).length / groups.size;
  const continuity = steps.length ? steps.filter(x=>x<=7).length/steps.length : 0;
  const score = coverage*3 + single*3 + continuity + Math.min(duration/300,1)
    + Math.max(0,1-Math.abs(pitch-74)/24) - Math.max(0,density-6)*0.15;
  const signature = new Set(notes.map(n=>`${Math.round(n.startMs/20)}:${n.midi%12}`));
  return {track,notes,pitch,density,coverage,single,score,signature};
}

function duplicate(a,b) {
  let shared=0;
  for(const key of a.signature) if(b.signature.has(key))shared++;
  // Require both voices to match; a short reply is not a duplicate of a long line.
  return shared / Math.max(a.signature.size,b.signature.size) >= 0.8;
}

export function focusTracks(notes, mapPitch = note => note.midi, {sustain=false}={}) {
  const tracks=[...new Set(notes.map(n=>n.track))];
  if(!notes.length)
    return {notes,arrangement:{mode:'focus',sourceNotes:notes.length,omittedNotes:0,windows:[]}};
  const buckets=new Map();
  const wholeTracks=new Map();
  for(const note of notes) {
    const bucket=Math.floor(note.startMs/WINDOW_MS);
    const group=buckets.get(bucket)??[];group.push(note);buckets.set(bucket,group);
    const track=wholeTracks.get(note.track)??[];track.push(note);wholeTracks.set(note.track,track);
  }
  const roles=new Map([...wholeTracks].map(([track,ns])=>{
    const sorted=[...ns].sort((a,b)=>a.startMs-b.startMs);
    return [track,profile(track,sorted,sorted[0].startMs,
      sorted.reduce((end,n)=>Math.max(end,n.startMs+n.durationMs),0))];
  }));
  let previousLead=null,previousBucket=-2;
  const retained=new Set(),windows=[];
  for(const [bucket,group] of [...buckets].sort((a,b)=>a[0]-b[0])) {
    const startMs=bucket*WINDOW_MS, endMs=startMs+WINDOW_MS;
    const byTrack=new Map();
    for(const n of group){const ns=byTrack.get(n.track)??[];ns.push(n);byTrack.set(n.track,ns);}
    const profiles=[...byTrack].map(([t,ns])=>{
      const p=profile(t,ns,startMs,endMs),role=roles.get(t);
      // A short arpeggiated passage must not turn a chord track into a lead.
      p.score=p.score*0.7+role.score*0.3-(1-role.single)*2;
      return p;
    }).sort((a,b)=>b.score-a.score||a.track-b.track);
    // A regular bass ostinato is often denser and more continuous than the tune.
    // Do not let those metrics alone promote it above an active melodic register.
    const melodic=profiles.filter(p=>p.pitch>=60 && (p.notes.length>=3 || p.coverage>=0.2));
    const leadPool=melodic.length ? melodic : profiles;
    let lead=leadPool[0];
    const previous=leadPool.find(p=>p.track===previousLead);
    // Hysteresis only across adjacent sections; never cling to an absent voice.
    if(previousBucket===bucket-1 && previous && previous.score>=lead.score*0.85)lead=previous;
    const selected=new Set([lead.track]);
    if(profiles.length<=2)for(const p of profiles)selected.add(p.track);
    else {
      const bassCandidates=profiles.filter(p=>p.track!==lead.track && p.pitch<=lead.pitch-7 && (lead.pitch-p.pitch>=19 || !duplicate(p,lead)));
      const bassRoles=bassCandidates.filter(p=>roles.get(p.track).pitch<=Math.min(60,roles.get(lead.track).pitch-19));
      const bass=(bassRoles.length?bassRoles:bassCandidates.filter(p=>roles.get(p.track).single>=0.8))
        .sort((a,b)=>(b.coverage*3-b.density*0.15)-(a.coverage*3-a.density*0.15)||a.pitch-b.pitch)[0];
      if(bass)selected.add(bass.track);
      // Preserve a second melodic voice if it enters mostly during lead rests.
      const leadBins=new Set(lead.notes.map(n=>Math.floor(n.startMs/500)));
      for(const p of profiles) {
        if(selected.has(p.track)||duplicate(p,lead)||p.score<lead.score*0.75||p.pitch<lead.pitch-12)continue;
        const bins=new Set(p.notes.map(n=>Math.floor(n.startMs/500)));
        const separate=[...bins].filter(t=>!leadBins.has(t)).length/bins.size;
        if(separate>=0.65)selected.add(p.track);
      }
    }
    for(const n of group)if(selected.has(n.track))retained.add(n);
    windows.push({startMs,endMs,leadTrack:lead.track,selectedTracks:[...selected],
      mutedTracks:profiles.filter(p=>!selected.has(p.track)).map(p=>p.track)});
    previousLead=lead.track;previousBucket=bucket;
  }
  const refined=refineVoices(notes,retained,windows,roles,mapPitch,sustain);
  const gapRecovered=recoverExposedInterludes(notes,refined.retained,windows,mapPitch);
  const result=notes.filter(n=>refined.retained.has(n));
  for(const w of windows) {
    w.selectedTracks=[...new Set(result.filter(n=>n.startMs>=w.startMs&&n.startMs<w.endMs).map(n=>n.track))];
    w.mutedTracks=tracks.filter(t=>!w.selectedTracks.includes(t));
  }
  return {notes:result,primary:refined.primary,melody:[...refined.melody],arrangement:{mode:'focus',sourceNotes:notes.length,omittedNotes:notes.length-result.length,windows,
    restoredHarmonyNotes:refined.restoredHarmonyNotes,rhythmNotes:refined.rhythmNotes,recoveredMelodyNotes:refined.recovered,replyNotes:refined.replyNotes,supportNotes:refined.supportNotes,accompanimentRemoved:refined.removed,sustainMaskedNotes:refined.sustainRemoved,sustainOverlapNotes:refined.overlapRemoved,collisionRemoved:refined.collisionRemoved,gapRecoveredNotes:gapRecovered}};
}

// A section's lead can rest while a different track carries an exposed rhythmic
// interlude. Restore one existing key per onset only in substantial lead gaps;
// do not require that interlude to repeat the lead's melodic signature.
function recoverExposedInterludes(notes,retained,windows,mapPitch) {
  const baseline=[...retained];
  const leads=notes.filter(n=>windows.find(w=>n.startMs>=w.startMs&&n.startMs<w.endMs)?.leadTrack===n.track);
  const groups=new Map();
  for(const n of notes) {
    const id=n.startTick??n.startMs;
    const group=groups.get(id)??[];group.push(n);groups.set(id,group);
  }
  let recovered=0,previousTrack=null;
  for(const group of [...groups.values()].sort((a,b)=>a[0].startMs-b[0].startMs)) {
    const t=group[0].startMs;
    if(leads.some(n=>n.startMs<=t+25&&n.startMs+n.durationMs+40>t))continue;
    const previousEnd=leads.reduce((end,n)=>n.startMs<=t?Math.max(end,n.startMs+n.durationMs):end,-Infinity);
    const nextStart=leads.reduce((start,n)=>n.startMs>t?Math.min(start,n.startMs):start,Infinity);
    if(nextStart-previousEnd<800)continue;
    const priorOutputEnd=baseline.reduce((end,n)=>n.startMs<=t?Math.max(end,n.startMs+n.durationMs):end,-Infinity);
    const nextOutputStart=baseline.reduce((start,n)=>n.startMs>t?Math.min(start,n.startMs):start,Infinity);
    if(nextOutputStart-priorOutputEnd<800)continue;
    // Require a sparse exposed texture over the whole gap, not merely an
    // arpeggio's individual one-note onsets inside a dense accompaniment break.
    const gapPitches=new Set(notes.filter(n=>n.startMs>priorOutputEnd&&n.startMs<nextOutputStart).map(mapPitch).filter(Number.isFinite));
    if(gapPitches.size>2)continue;
    if([...retained].some(n=>n.startMs<=t+1&&n.startMs+n.durationMs>t+1))continue;
    const candidates=group.filter(n=>Number.isFinite(mapPitch(n)));
    const keys=new Set(candidates.map(mapPitch));
    if(!keys.size||keys.size>2)continue; // Ambiguous full orchestration: leave the gate alone.
    candidates.sort((a,b)=>Number(b.track===previousTrack)-Number(a.track===previousTrack)||b.velocity-a.velocity||b.durationMs-a.durationMs||b.midi-a.midi);
    const chosen=candidates[0];retained.add(chosen);previousTrack=chosen.track;recovered++;
  }
  return recovered;
}

function topLine(notes) {
  const groups=new Map();
  for(const n of notes) {
    const tick=Math.round(n.startMs/20),previous=groups.get(tick);
    if(!previous||n.midi>previous.midi||(n.midi===previous.midi&&n.velocity>previous.velocity))groups.set(tick,n);
  }
  return [...groups.values()].sort((a,b)=>a.startMs-b.startMs);
}

function refineVoices(notes,retained,windows,roles,mapPitch,sustain) {
  const tops=new Map([...roles].map(([t,p])=>[t,topLine(p.notes)]));
  const related=new Map();
  for(const lead of new Set(windows.map(w=>w.leadTrack))) {
    const line=tops.get(lead);
    const signature=new Set(line.map(n=>`${Math.round(n.startMs/20)}:${n.midi}`));
    related.set(lead,[...tops].filter(([t,ns])=>{
      if(t===lead)return false;
      const matches=ns.filter(n=>signature.has(`${Math.round(n.startMs/20)}:${n.midi}`)).length;
      // Actual shared melodic material, not merely high register or a track name.
      return matches>=8 && matches/Math.min(ns.length,line.length)>=0.6;
    }).map(([t])=>t));
  }
  const windowAt=time=>windows.find(w=>time>=w.startMs&&time<w.endMs);
  const primaryTrack=notes.filter(n=>retained.has(n)&&windowAt(n.startMs)?.leadTrack===n.track);
  // Trace each source voice over its whole track, not anew at an 8-second gate.
  // trackMelody uses repeated phrases, rhythm, duration, velocity and continuity;
  // no pitch placement or phrase compression is invoked here.
  const traced=new Set();
  for(const role of roles.values()) {
    const onsets=new Map();
    for(const n of role.notes) {const id=n.startTick??n.startMs;onsets.set(id,(onsets.get(id)??0)+1);}
    // Preserve occasional double stops in an otherwise monophonic melody.
    if([...onsets.values()].filter(count=>count>1).length<=onsets.size*.15) {
      role.notes.forEach(n=>traced.add(n));continue;
    }
    const candidates=role.notes.map((note,index)=>({...note,focusSourceIndex:index}));
    for(const n of trackMelody(candidates,{voiceFocus:true}))traced.add(role.notes[n.focusSourceIndex]);
  }
  const primary=primaryTrack.filter(n=>traced.has(n));
  const melody=new Set(primary);
  let recovered=0,removed=0;
  const fills=[];
  for(const w of windows) {
    for(const track of related.get(w.leadTrack)??[]) {
      for(const n of tops.get(track)) {
        if(n.startMs<w.startMs||n.startMs>=w.endMs||retained.has(n))continue;
        // Resolve entrances and rests at note time, including held notes from
        // the preceding section. Never layer another attack over a live lead.
        if(primary.some(p=>p.startMs<=n.startMs+25 && p.startMs+p.durationMs+60>n.startMs))continue;
        fills.push(n);
      }
    }
  }
  fills.sort((a,b)=>a.startMs-b.startMs||b.velocity-a.velocity||b.midi-a.midi);
  let lastFill=-Infinity;
  for(const n of fills) {
    if(n.startMs-lastFill<25)continue;
    retained.add(n);melody.add(n);recovered++;lastFill=n.startMs;
  }
  const replies=recoverReplies(notes,melody,mapPitch);
  let replyNotes=0;
  for(const n of replies) {if(!retained.has(n))replyNotes++;retained.add(n);melody.add(n);}
  const melodyNotes=[...melody].sort((a,b)=>a.startMs-b.startMs);
  const selectedVoices=[...retained];
  // Preserve source rhythm; deduplicate simultaneous bass keys instead of
  // imposing a 250ms rate limit on intentional short-note patterns.
  const minBassGap=25;
  const bassGroups=new Map();
  for(const n of notes) {
    if(!retained.has(n)||melody.has(n))continue;
    const w=windowAt(n.startMs);
    if(!w||roles.get(n.track).pitch>Math.min(60,roles.get(w.leadTrack).pitch-19))continue;
    const group=bassGroups.get(n.startMs)??[];group.push(n);bassGroups.set(n.startMs,group);
  }
  let lastBass=-Infinity;
  for(const [time,group] of [...bassGroups].sort((a,b)=>a[0]-b[0])) {
    // Keep one physically playable bass key, below the sounding melody.
    const active=melodyNotes.filter(n=>n.startMs<=time+25 && n.startMs+n.durationMs+100>time);
    const ceiling=active.length?Math.min(...active.map(mapPitch).filter(Number.isFinite)):Infinity;
    const candidates=group.filter(n=>Number.isFinite(mapPitch(n))&&mapPitch(n)<ceiling)
      .sort((a,b)=>mapPitch(a)-mapPitch(b)||Math.abs(a.midi-mapPitch(a))-Math.abs(b.midi-mapPitch(b)));
    const keep=time-lastBass>=minBassGap?candidates[0]:null;
    if(keep)lastBass=time;
    for(const n of group)if(n!==keep){retained.delete(n);removed++;}
  }
  // Only simplify lyre backing when it actually collides with the melody or
  // creates a dense cluster. Sparse two-voice music is not simplified by count.
  let collisionRemoved=0;
  if(!sustain) {
    const audibleEnd=n=>n.startMs+650; // Conservative strong-attack/tail window, not a note-off rewrite.
    const backing=[...retained].filter(n=>!melody.has(n)).sort((a,b)=>a.startMs-b.startMs||mapPitch(a)-mapPitch(b));
    const accepted=[];
    for(const n of backing) {
      const sounding=melodyNotes.filter(m=>m.startMs<=n.startMs+25&&audibleEnd(m)>n.startMs);
      const pitch=mapPitch(n);
      const sameKey=sounding.some(m=>pitch===mapPitch(m)&&Math.abs(n.startMs-m.startMs)<25);
      const active=accepted.filter(a=>audibleEnd(a)>n.startMs);
      const density=new Set([...sounding,...active,n].map(mapPitch)).size;
      const strength=new Map([[pitch,1]]);
      for(const m of [...sounding,...active]) {
        const age=Math.max(0,n.startMs-m.startMs),weight=age<120?1:age<300?.5:.2;
        strength.set(mapPitch(m),Math.max(strength.get(mapPitch(m))??0,weight));
      }
      const weightedDensity=[...strength.values()].reduce((sum,x)=>sum+x,0);
      const masks=sounding.some(m=>Math.abs(pitch-mapPitch(m))<=2||pitch>mapPitch(m));
      const repeatedTail=active.filter(a=>mapPitch(a)===pitch).length>=4;
      if(sameKey||(weightedDensity>3&&masks)||weightedDensity>4.5||density>7||repeatedTail) {
        retained.delete(n);removed++;collisionRemoved++;
      }else accepted.push(n);
    }
  }
  let sustainRemoved=0,overlapRemoved=0;
  if(sustain) {
    // Examine the whole held interval, including melody entering after the bass.
    // Keep the selected melody intact. Remove an entire competing accompaniment
    // note rather than shortening it or introducing new attacks at gate boundaries.
    for(const n of [...retained]) {
      if(melody.has(n))continue;
      const pitch=mapPitch(n);
      const masks=melodyNotes.some(m=>{
        const overlap=Math.min(n.startMs+n.durationMs,m.startMs+m.durationMs)-Math.max(n.startMs,m.startMs);
        return overlap>Math.min(100,n.durationMs*.25,m.durationMs*.25) && pitch>=mapPitch(m)-2;
      });
      if(masks){retained.delete(n);removed++;sustainRemoved++;}
    }
    // A wind accompaniment does not decay while held. Onset thinning alone can
    // leave a stack of held bass notes. Keep one supporting held voice, without
    // clipping retained notes or affecting the selected melody and recovered fills.
    const backing=[...retained].filter(n=>!melody.has(n)).sort((a,b)=>a.startMs-b.startMs||mapPitch(a)-mapPitch(b));
    let previous=null;
    for(const n of backing) {
      const overlap=previous?Math.min(previous.startMs+previous.durationMs,n.startMs+n.durationMs)-n.startMs:0;
      if(overlap>Math.min(100,n.durationMs*.25)) {
        retained.delete(n);removed++;overlapRemoved++;
      } else previous=n;
    }
  }
  const supportNotes=addHarmonicSupport(notes,retained,melody,mapPitch,{sustain});
  const rhythmNotes=recoverRhythm(notes,retained,melody,mapPitch,{sustain});
  const restoredHarmonyNotes=restoreSustainedHarmony(selectedVoices,retained,melody,mapPitch,{sustain});
  return {retained,primary,melody,recovered,removed,sustainRemoved,overlapRemoved,collisionRemoved,replyNotes,supportNotes,rhythmNotes,restoredHarmonyNotes};
}
