import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/prepare-song.js';
import {inspectionNotes} from '../src/preview-notes.js';
import {recoverReplies,addHarmonicSupport} from '../src/phrase-support.js';
import {assertFocusSourcePreserved} from '../test-support/focusAssertions.js';
import {midiPath,hasMidi} from '../test-support/local-midi.js';
const note=(track,midi,startMs,durationMs=200)=>({track,midi,startMs,durationMs,velocity:100,channel:0});

test('a new answering line survives a lead rest with bass underneath; dense chords do not replace it',()=>{
  const lead=[note(0,76,0,500),note(0,77,4000,500)];
  const answer=[72,72,71,69,67,65].map((p,i)=>note(1,p,900+i*400));
  const bass=answer.map(n=>note(2,40,n.startMs,350));
  const chords=answer.flatMap(n=>[48,52,55,60].map(p=>note(3,p,n.startMs,350)));
  assert.deepEqual(recoverReplies([...lead,...answer,...bass,...chords],new Set(lead),n=>n.midi),answer);
  assert.deepEqual(recoverReplies(answer,new Set(),n=>n.midi),[],'no inferred rest without a lead phrase on both sides');
});

test('support preserves one lower chord tone and rejects future sustained bass overlap',()=>{
  const lead=[note(0,76,0,2000)],chord=[60,64,67].map(p=>note(1,p,500,1000));
  const retained=new Set(lead);
  assert.equal(addHarmonicSupport([...lead,...chord],retained,new Set(lead),n=>n.midi),1);
  const bass=note(2,48,800,1000),wind=new Set([...lead,bass]);
  assert.equal(addHarmonicSupport([...lead,...chord,bass],wind,new Set(lead),n=>n.midi,{sustain:true}),0);
});

test('anthem preserves every melodic interval and all three descending replies, with correct preview pitches',
  {skip:!hasMidi('歌唱祖国.mid')},()=>{
  const song=parseMidi(fs.readFileSync(midiPath('歌唱祖国.mid')));
  const source=song.notes.filter(n=>n.channel!==9);
  for(const instrumentId of ['windsong-lyre','trumpet']) {
    const full=prepareMappedSong(song,{instrumentId,arrangementMode:'full'});
    const focus=prepareMappedSong(song,{instrumentId,arrangementMode:'focus'});
    assertFocusSourcePreserved(full,focus);
    const kept=new Set(focus.notes.map(n=>n.sourceNoteIndex));
    for(const start of [66000,128400,190800]) {
      const reply=source.map((n,i)=>({...n,i})).filter(n=>n.track===2&&n.startMs>=start&&n.startMs<=start+1200);
      assert.equal(reply.length,5);
      assert.ok(reply.every(n=>kept.has(n.i)),`${instrumentId} reply ${start}`);
    }
    const line=focus.notes.filter(n=>n.track===3).sort((a,b)=>a.startMs-b.startMs);
    assert.equal(line.length,406);
    if(instrumentId==='windsong-lyre') {
      assert.equal(focus.arrangement.registerChanges[0].octaveOffset,-12);
      for(let i=1;i<line.length;i++)assert.equal(line[i].outputMidi-line[i-1].outputMidi,line[i].originalMidi-line[i-1].originalMidi);
    }
    const display=inspectionNotes(full.notes,focus.notes);
    for(const n of focus.notes) assert.equal(display.find(d=>d.sourceNoteIndex===n.sourceNoteIndex).midi,n.outputMidi);
    assert.ok(focus.arrangement.supportNotes>0);
  }
});

test('wind rejects a held chord that conflicts with a later lead; pluck support can decay before it',()=>{
  const lead=[note(0,76,0,1000),note(0,73,1200,700),note(0,74,2000,600)];
  const chord=[60,64,67].map(p=>note(1,p,100,2200));
  const notes=[...lead,...chord];
  const pluck=new Set(lead),wind=new Set(lead);
  assert.equal(addHarmonicSupport(notes,pluck,new Set(lead),n=>n.midi),1);
  assert.equal(addHarmonicSupport(notes,wind,new Set(lead),n=>n.midi,{sustain:true}),0);
  assert.deepEqual([...wind],lead,'do not shorten or replace the melody to fit backing');
});

test('wind accepts a sparse consonant held support but does not restore plucked chord pulses',()=>{
  const lead=[note(0,76,0,2400)];
  const chords=[100,800,1500].flatMap(t=>[60,64,67].map(p=>note(1,p,t,100)));
  const pluck=new Set(lead),wind=new Set(lead);
  assert.ok(addHarmonicSupport([...lead,...chords],pluck,new Set(lead),n=>n.midi)>0);
  assert.equal(addHarmonicSupport([...lead,...chords],wind,new Set(lead),n=>n.midi,{sustain:true}),0);
  const sustained=[60,64,67].map(p=>note(1,p,100,1800));
  assert.equal(addHarmonicSupport([...lead,...sustained],wind,new Set(lead),n=>n.midi,{sustain:true}),1);
  assert.equal([...wind].filter(n=>n.track===1).length,1);
  assert.equal([...wind].at(-1).durationMs,1800);
});
