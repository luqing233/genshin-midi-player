import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseMelodyTranspose,mapFocusedPitch} from '../src/melody-transpose.js';
const n=(midi,i,track=0)=>({midi,track,channel:0,startMs:i*500,durationMs:350,velocity:90});
function fixture(lead,backing=[],keyCount=21) {
  const source=[...lead,...backing];
  const base={notes:source.map((n,i)=>({...n,originalMidi:n.midi,sourceNoteIndex:i,...mapFocusedPitch(n.midi,0,keyCount)})),arrangement:{totalShiftSemitones:0,registerChanges:[]}};
  const selection={notes:source,primary:lead,arrangement:{windows:[{leadTrack:0}]}};
  return {source,base,selection};
}
test('strict melody fit takes priority over a dense accompaniment and preserves source events',()=>{
  const lead=[62,64,66,67,69,71,73,74].map((p,i)=>n(p,i));
  const backing=Array.from({length:800},(_,i)=>n([48,52,55][i%3],i/100,1));
  const f=fixture(lead,backing),p=chooseMelodyTranspose(f.base,f.source,f.selection);
  assert.ok(p.decision.applied&&p.decision.exact);
  const line=p.notes.filter(n=>n.track===0);
  for(let i=1;i<line.length;i++)assert.equal(line[i].midi-line[i-1].midi,lead[i].midi-lead[i-1].midi);
  for(const [i,n] of p.notes.entries())for(const key of ['sourceNoteIndex','startMs','durationMs','velocity'])assert.equal(n[key],f.base.notes[i][key]);
});
test('instrument ranges yield different strict-fit availability; no new octave discontinuity is accepted',()=>{
  const lead=[48,50,52,60,62,64,76,79].map((p,i)=>n(p,i));
  const lyre=fixture(lead),wind=fixture(lead,[],14);
  const a=chooseMelodyTranspose(lyre.base,lyre.source,lyre.selection);
  const b=chooseMelodyTranspose(wind.base,wind.source,wind.selection,{keyCount:14,sustain:true});
  assert.equal(a.decision.exact,true);
  assert.equal(b.decision.exact,false);
  const result=b.notes.filter(n=>n.track===0),before=wind.base.notes;
  for(let i=1;i<lead.length;i++) {
    const interval=lead[i].midi-lead[i-1].midi;
    const oldError=Math.abs(before[i].midi-before[i-1].midi-interval);
    const error=Math.abs(result[i].midi-result[i-1].midi-interval);
    assert.ok(error<7||error<=oldError);
  }
});
test('already exact melodies and short uncertain leads keep their existing mapping',()=>{
  for(const length of [3,8]) {
    const f=fixture(Array.from({length},(_,i)=>n([60,62,64,67][i%4],i)));
    const p=chooseMelodyTranspose(f.base,f.source,f.selection);
    assert.deepEqual(p.notes,f.base.notes);
    assert.ok(!p.decision?.applied);
  }
});

test('a tied 14-key lead prefers less physical-key overlap with sustained accompaniment',()=>{
  const lead=Array.from({length:8},(_,i)=>n(60,i));
  const backing=[{...n(61,0,1),startMs:125,durationMs:500}];
  const f=fixture(lead,backing,14);
  const {notes,decision}=chooseMelodyTranspose(f.base,f.source,f.selection,{keyCount:14,sustain:true});
  assert.equal(decision.before.sharedKeyMs,350);
  assert.equal(decision.sharedKeyMs,0);
  assert.ok(decision.applied && decision.exact);
  assert.notEqual(notes[0].midi,notes.at(-1).midi);
  assert.deepEqual(notes.map(x=>[x.startMs,x.durationMs]),f.base.notes.map(x=>[x.startMs,x.durationMs]));
});
