import {trackMelody,placeMelodyPhrases} from './melody-tracking.js';
import {snapWindMelody} from './wind-melody.js';
import {mapSongToInstrument} from './instruments.js';

export function arrangeMelody(notes,instrument,options) {
  const tracks=new Map();
  for(const n of notes){const group=tracks.get(n.track)??[];group.push(n);tracks.set(n.track,group);}
  // Honor the user's selected tracks; among them choose the upper register.
  // This is an automatic hypothesis, exposed in the preview summary.
  const ranked=[...tracks.entries()].map(([track,ns])=>{
    const pitches=ns.map(n=>n.midi).sort((a,b)=>a-b);
    return {track,notes:ns,median:pitches[Math.floor(pitches.length/2)]};
  }).sort((a,b)=>b.median-a.median||b.notes.length-a.notes.length||a.track-b.track);
  if(!ranked.length)return {notes:[],arrangement:{mode:'melody',selectedMode:'melody',totalShiftSemitones:options.transpose}};
  const melody=trackMelody(ranked[0].notes);
  const placed=placeMelodyPhrases(melody,instrument,options.transpose,{overflow:'compress'});
  const mapped=mapSongToInstrument(placed.notes,instrument,{...options,transpose:0,rangeMode:'drop'});
  if(mapped.stats.dropped)throw Error('旋律适配出现不可演奏音符，请调整移调或所选音轨。');
  const playable=instrument.id==='trumpet' && ['nearest','lower'].includes(options.semitoneMode)
    ? snapWindMelody(mapped.notes,instrument) : mapped.notes;
  return {notes:playable.map(n=>({...n,midi:n.outputMidi})),arrangement:{mode:'melody',selectedMode:'melody',totalShiftSemitones:options.transpose,
    melodyTrack:ranked[0].track,sourceNotes:notes.length,melodyNotes:melody.length,
    accompanimentExcluded:notes.length-melody.length,phrases:placed.phrases,transitionRepairs:placed.transitionRepairs,
    snapped:mapped.stats.snapped,compressedPhrases:placed.phrases.filter(p=>p.compression).length}};
}
