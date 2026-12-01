const identity=n=>n.sourceNoteIndex!==undefined?`source:${n.sourceNoteIndex}`:
  [n.track,n.channel,n.startTick??n.startMs,n.endTick??n.durationMs,n.originalMidi??n.midi].join(':');

// Separate inspection data from the playable notes; muted bars never become
// audio events or keyboard highlights. Draw inactive notes first when overlapped.
export function inspectionNotes(full,active) {
  const participating=new Map(active.map(n=>[identity(n),n]));
  return full.map(n=>{
    const played=participating.get(identity(n));
    const shown=played??n;
    return {...shown,midi:shown.outputMidi,participating:Boolean(played)};
  })
    .sort((a,b)=>Number(a.participating)-Number(b.participating)||a.startMs-b.startMs);
}
