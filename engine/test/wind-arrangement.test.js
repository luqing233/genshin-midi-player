import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/player.js';
import {focusTracks} from '../src/track-focus.js';
import {windEvents} from '../src/wind-simulation.js';
import {assertFocusSourcePreserved} from '../test-support/focusAssertions.js';
import {midiPath,hasMidi} from '../test-support/local-midi.js';
const options={instrumentId:'trumpet',arrangementMode:'full'};
const n=(midi,track,startMs,durationMs)=>({midi,track,channel:0,startMs,durationMs,velocity:80});
test('wind protects the original upper voice of a chord track, including rapid separate onsets',()=>{
  const melody=Array.from({length:14},(_,i)=>n(76,0,500+i*500,480));
  melody.push(n(77,0,505,20));
  const inner=melody.filter(n=>n.durationMs>20).map(n=>({...n,midi:64}));
  const bass=Array.from({length:14},(_,i)=>n(36,1,i*500,1800));
  const result=focusTracks([...melody,...inner,...bass],n=>n.midi===64?70:n.midi>=76?68:48,{sustain:true});
  assert.ok(melody.every(n=>result.notes.includes(n)));
  assert.ok(inner.every(n=>!result.notes.includes(n)));
});
test('14-key conversion uses two octaves, keeps independent note ends and leading silence',()=>{
  const notes=Array.from({length:12},(_,i)=>n(60+i,0,500+i*100,2000));
  const song={notes,tracks:[{}],durationMs:3600};
  const result=prepareMappedSong(song,options);
  assert.equal(result.arrangement.keyCount,14);
  assert.equal(result.arrangement.timingMode,'independent-note-off');
  assert.deepEqual(result.notes.map(n=>n.outputMidi),[48,48,50,50,52,53,53,55,55,57,57,59]);
  assert.deepEqual(result.notes.map(n=>[n.startMs,n.durationMs]),notes.map(n=>[n.startMs,n.durationMs]));
  const events=windEvents(result);
  assert.equal(events[0].timeMs,500);
  assert.equal(events[0].durationMs,100); // The next chromatic note maps to the same physical key.
  assert.equal(events.at(-1).durationMs,2000); // Other keys do not cut this held note.
});
test('wind focus thins overlapping bass sustains without clipping melody or retained notes',()=>{
  const melody=Array.from({length:14},(_,i)=>n(76+(i%2),0,500+i*500,480));
  const bass=Array.from({length:14},(_,i)=>n(36+(i%2)*2,1,i*500,1800));
  const result=focusTracks([...melody,...bass],n=>n.track===0?68:48,{sustain:true});
  assert.ok(melody.every(n=>result.notes.includes(n)));
  assert.ok(result.arrangement.sustainOverlapNotes>0);
  const retained=result.notes.filter(n=>n.track===1).sort((a,b)=>a.startMs-b.startMs);
  for(let i=1;i<retained.length;i++)assert.ok(retained[i-1].startMs+retained[i-1].durationMs<=retained[i].startMs+100);
  assert.ok(retained.every(n=>n.durationMs===1800));
});
test('wind focus removes accompaniment masking a later melody while preserving separate bass',()=>{
  const melody=Array.from({length:12},(_,i)=>n(76,0,1000+i*500,400));
  const accompaniment=[n(48,1,0,8000),n(36,1,0,8000)];
  const result=focusTracks([...melody,...accompaniment],n=>n.track===0?64:n.midi===48?65:48,{sustain:true});
  assert.ok(melody.every(n=>result.notes.includes(n)));
  assert.ok(!result.notes.includes(accompaniment[0]));
  assert.ok(result.notes.includes(accompaniment[1]));
});
for(const name of ['cyberangle.mid','加勒比海盗.mid','歌唱祖国.mid'])test(`wind focus preserves source identity and independent timing: ${name}`,{skip:!hasMidi(name)},()=>{
  const song=parseMidi(fs.readFileSync(midiPath(name)));
  const full=prepareMappedSong(song,options);
  const focus=prepareMappedSong(song,{...options,arrangementMode:'focus'});
  const source=song.notes.filter(n=>n.channel!==9);
  assert.equal(full.notes.length,source.length);
  for(const note of full.notes) {
    assert.ok(note.outputMidi>=48&&note.outputMidi<=71);
    const original=source[note.sourceNoteIndex];
    assert.equal(note.startMs,original.startMs);
    assert.equal(note.durationMs,original.durationMs);
  }
  assertFocusSourcePreserved(full,focus);
  assert.ok(focus.notes.length<full.notes.length);
});
