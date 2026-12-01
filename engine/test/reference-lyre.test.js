import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/player.js';
import {convertReferenceLyre} from '../src/reference-lyre.js';
import {assertFocusSourcePreserved} from '../test-support/focusAssertions.js';

test('reference lyre preserves all voices, uses fixed black-key table and strips leading silence',()=>{
  const notes=[60,61,62,63,64,65,66,67,68,69,70,71].map((midi,i)=>({midi,channel:0,track:0,velocity:10,startMs:1000+i*100,durationMs:20}));
  const result=convertReferenceLyre(notes);
  assert.equal(result.arrangement.keyShift,0);
  assert.equal(result.arrangement.totalShiftSemitones,-12);
  assert.deepEqual(result.notes.map(n=>n.midi),[48,57,50,59,52,53,50,55,52,57,50,59]);
  assert.equal(result.notes[0].startMs,0);
  assert.equal(result.notes.at(-1).durationMs,1000);
  assert.ok(result.notes.every(n=>n.velocity===100));
});

const root=new URL('./fixtures/reference/',import.meta.url);
test('reference keeps a first onset even when its rounded wait is zero; rejects other instruments',()=>{
  const song={durationMs:1000,tracks:[{}],notes:[0,1].map((startMs)=>({midi:60,channel:0,track:0,velocity:30,startMs,durationMs:1}))};
  assert.equal(prepareMappedSong(song,{instrumentId:'windsong-lyre',arrangementMode:'reference'}).notes.length,2);
  assert.throws(()=>prepareMappedSong(song,{instrumentId:'trumpet',arrangementMode:'reference'}),/仅支持风物之诗琴/);
});
const names=JSON.parse(fs.readFileSync(new URL('songs.json',root)));
for(const [i,name] of names.entries()) test(`reference oracle: ${name} matches every pitch and onset`,()=>{
  const song=parseMidi(fs.readFileSync(new URL(`inputs/${i}.mid`,root)));
  const oracle=JSON.parse(fs.readFileSync(new URL(`results/${i}.json`,root)));
  const scale=[0,2,4,5,7,9,11];
  const origin=Math.round(oracle[0].startBeat*1000);
  const expected=oracle.flatMap(g=>g.notes.map(n=>[Math.round(g.startBeat*1000)-origin,60+n.scale*12+scale[n.note-1]+n.semitone,Math.round(g.beatNum*1000)]));
  const actual=prepareMappedSong(song,{instrumentId:'windsong-lyre',arrangementMode:'reference',transpose:17,cleanArtifacts:true});
  const order=(a,b)=>a[0]-b[0]||a[1]-b[1]||a[2]-b[2];
  assert.deepEqual(actual.notes.map(n=>[n.startMs,n.outputMidi,n.durationMs]).sort(order),expected.sort(order));
  assert.equal(actual.stats.artifactsRemoved,0);
  const full=prepareMappedSong(song,{instrumentId:'windsong-lyre',arrangementMode:'full'});
  assert.deepEqual(full.notes,actual.notes);
  const focus=prepareMappedSong(song,{instrumentId:'windsong-lyre',arrangementMode:'focus'});
  assertFocusSourcePreserved(full,focus);
});
