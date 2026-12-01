import test from 'node:test';
import assert from 'node:assert/strict';
import {arrangeVoices} from '../test-support/legacy/voice-arrangement.js';
import {getInstrument} from '../src/instruments.js';
const instrument=getInstrument('windsong-lyre');
const note=(midi,startMs,track)=>({midi,startMs,track,channel:track,velocity:track===1?90:60,durationMs:220});
test('wide two-voice phrases keep their direction and valid keys',()=>{
 const notes=[36,38,40,41,43,45,47,48].flatMap((p,i)=>[note(p,i*250,2),note(p+36,i*250,1)]);
 const result=arrangeVoices(notes,instrument,0).notes;
 for(const track of [1,2]){
  const ns=result.filter(n=>n.track===track);
  assert.equal(ns.length,8);
  for(let i=0;i<ns.length;i++){
   assert.ok(instrument.keyByMidi.has(ns[i].midi));
   assert.equal(ns[i].startMs,i*250);
   assert.equal(ns[i].velocity,track===1?90:60);
   if(i)assert.ok(ns[i].midi>ns[i-1].midi);
  }
 }
});
test('arranged chords never produce duplicate simultaneous keys',()=>{
 const notes=[note(24,0,2),note(36,0,2),note(48,0,2),note(60,0,1),note(72,0,1),note(84,0,1)];
 const result=arrangeVoices(notes,instrument,0).notes;
 assert.equal(new Set(result.map(n=>`${n.startMs}:${n.midi}`)).size,result.length);
 assert.ok(result.some(n=>n.track===1&&n.originalMidi===60));
 assert.ok(!result.some(n=>n.originalMidi===72||n.originalMidi===84));
});

test('playable natural pitch classes cannot be altered for smoother movement',()=>{
 const notes=[note(43,0,2),note(67,250,2),note(55,500,2),note(92,500,1),note(31,750,2)];
 const result=arrangeVoices(notes,instrument,-8).notes;
 const pc=n=>((n%12)+12)%12;
 for(const n of result)assert.equal(pc(n.midi),pc(n.originalMidi-8));
});
test('joint voicing preserves vertical order across tracks and exact natural chords',()=>{
 const notes=[note(36,0,2),note(64,0,1),note(67,0,2),note(72,0,1)];
 const result=arrangeVoices(notes,instrument,0).notes.sort((a,b)=>a.originalMidi-b.originalMidi);
 assert.equal(result.length,4);
 for(let i=1;i<result.length;i++){
  assert.ok(result[i].midi>result[i-1].midi);
  assert.equal((result[i].midi-result[i-1].midi)%12,(result[i].originalMidi-result[i-1].originalMidi)%12);
 }
});

test('folded held bass does not lift the entering ascending run by an octave',()=>{
 const notes=[{...note(37,12004,2),durationMs:3996},{...note(51,14004,2),durationMs:1996},
 ...[58,59,61,63,65,66,68,70,71,73,75,77].map((p,i)=>({...note(p,15004+i*83.33,1),durationMs:79}))];
 const result=arrangeVoices(notes,instrument,-8).notes;
 const run=result.filter(n=>n.track===1);
 assert.equal(run.length,12);assert.equal(run[0].midi,50);assert.equal(run.at(-1).midi,69);
 for(let i=1;i<run.length;i++)assert.ok(run[i].midi>=run[i-1].midi);
 assert.ok(result.filter(n=>n.track===2).every(n=>n.startMs+n.durationMs<=15004));
});
