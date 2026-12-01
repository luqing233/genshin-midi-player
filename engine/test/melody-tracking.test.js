import test from 'node:test';
import assert from 'node:assert/strict';
import {trackMelody,placeMelodyPhrases,repeatedVoiceHints} from '../src/melody-tracking.js';
import {getInstrument,mapSongToInstrument} from '../src/instruments.js';
const n=(midi,startMs)=>({midi,startMs,durationMs:246,velocity:70,track:1,channel:1});
test('octave doubled melody follows entering run and keeps descending semitone',()=>{
  const source=[n(75,0),n(77,250),n(78,500),n(82,500),n(90,500),n(77,750),n(89,750)];
  const melody=trackMelody(source);
  assert.deepEqual(melody.map(n=>n.midi),[75,77,78,77]);
  const inst=getInstrument('windsong-lyre');
  const placed=placeMelodyPhrases(melody,inst,-6);
  const mapped=mapSongToInstrument(placed.notes,inst,{rangeMode:'drop',semitoneMode:'lower'});
  assert.deepEqual(mapped.notes.map(n=>n.outputMidi),[69,71,72,71]);
  assert.equal(mapped.stats.folded,0);assert.equal(mapped.stats.dropped,0);
  assert.deepEqual(placed.notes.map(n=>n.durationMs),melody.map(n=>n.durationMs));
});
test('upper voice is retained when continuity actually leads into upper octave',()=>{
  assert.deepEqual(trackMelody([n(89,0),n(78,250),n(90,250),n(89,500)]).map(n=>n.midi),[89,90,89]);
});
test('unbroken oversized ascending run is rejected instead of folded or deleted',()=>{
  const notes=Array.from({length:25},(_,i)=>n(46+i*2,i*250));
  assert.throws(()=>placeMelodyPhrases(notes,getInstrument('windsong-lyre'),-6),/禁止逐音折返/);
});
test('explicit whole-phrase compression preserves rising contour and every onset',()=>{
  const notes=Array.from({length:25},(_,i)=>n(46+i*2,i*250));
  const result=placeMelodyPhrases(notes,getInstrument('windsong-lyre'),-6,{overflow:'compress'});
  assert.equal(result.notes.length,notes.length);
  assert.equal(result.phrases.length,1);
  assert.ok(result.phrases[0].compression);
  result.notes.forEach((note,i)=>{
    assert.ok(note.midi>=48&&note.midi<=83);
    if(i)assert.ok(note.midi>=result.notes[i-1].midi);
    assert.equal(note.startMs,notes[i].startMs);
    assert.equal(note.durationMs,notes[i].durationMs);
  });
});
test('repeated mixed phrases retain upper voice despite nearer inner chord tones',()=>{
  const pitches=[[71,78,80],[73],[71,80],[70,82],[75],[78],[71,78,82],[75],[71,75,82],[73,80],[78],[77]];
  const offsets=[0,375,750,1000,1500,1750,2000,2375,2750,3000,3500,3750];
  const groups=[0,10000].flatMap(base=>pitches.map((ps,i)=>ps.map(p=>n(p,base+offsets[i]))));
  const hints=repeatedVoiceHints(groups);
  assert.ok(hints.get(2).peers.has(10750));
  const melody=trackMelody(groups.flat());
  for(const base of [0,10000]){
    assert.equal(melody.find(n=>n.startMs===base+750).midi,80);
    assert.equal(melody.find(n=>n.startMs===base+1000).midi,82);
    assert.equal(melody.find(n=>n.startMs===base+2000).midi,82);
  }
});
test('octave-only repeats keep their contour in either entry register',()=>{
  const tops=[90,89,85,89,85,82,80,82,80,82,85,90];
  for(const entry of [77,89]){
    const notes=[n(entry,0),...[0,1].flatMap(rep=>tops.flatMap((p,i)=>[n(p-12,250+(rep*12+i)*250),n(p,250+(rep*12+i)*250)]))];
    const melody=trackMelody(notes);
    const offset=entry===77?12:0;
    assert.deepEqual(melody.slice(1).map(n=>n.midi),[...tops,...tops].map(p=>p-offset));
  }
});
test('explicit single-note octave rise survives phrase register placement',()=>{
  const melody=trackMelody([n(78,0),n(90,250),n(89,500)]);
  const result=placeMelodyPhrases(melody,getInstrument('windsong-lyre'),-6);
  assert.equal(result.notes[1].midi-result.notes[0].midi,12);
  assert.ok(result.notes.every(n=>n.midi>=48&&n.midi<=83));
});
test('following higher phrase does not rescale a long ascending run',()=>{
  const run=Array.from({length:22},(_,i)=>n(46+i*2,i*250));
  const inst=getInstrument('windsong-lyre');
  const before=placeMelodyPhrases([...run,n(88,5500)],inst,-6,{overflow:'compress'});
  const after=placeMelodyPhrases([...run,n(88,5500),n(90,5750)],inst,-6,{overflow:'compress'});
  assert.deepEqual(before.notes.slice(0,run.length).map(n=>n.midi),after.notes.slice(0,run.length).map(n=>n.midi));
});
