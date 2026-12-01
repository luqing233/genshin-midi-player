import test from 'node:test';
import assert from 'node:assert/strict';
import {focusTracks} from '../src/track-focus.js';
const note=(midi,startMs,durationMs=450,velocity=95,track=0)=>({midi,startMs,durationMs,velocity,track,channel:0});

test('single mixed track follows a rhythmic melody under short high accompaniment and keeps octave jumps',()=>{
  const melody=[72,74,76,74,72,74,86,84,83,81,79,77].map((p,i)=>note(p,i*500));
  const upper=melody.map((n,i)=>note(96+i%2,n.startMs,35,30));
  const bass=melody.map(n=>note(48,n.startMs,900,60));
  for(const sustain of [false,true]) {
    const source=[...melody,...upper,...bass].sort((a,b)=>a.startMs-b.startMs);
    const result=focusTracks(source,n=>n.midi,{sustain});
    assert.ok(melody.every(n=>result.notes.includes(n)));
    assert.ok(result.notes.length<source.length);
    assert.ok(result.notes.every(n=>source.includes(n)));
    assert.equal(melody[6].midi-melody[5].midi,12);
  }
});

test('sparse single and two voice arrangements are retained independent of track count',()=>{
  const melody=[72,74,76,88].map((p,i)=>note(p,i*1500,400));
  const bass=melody.map(n=>note(48,n.startMs,400,70,1));
  for(const sustain of [false,true]) {
    assert.deepEqual(focusTracks(melody,n=>n.midi,{sustain}).notes,melody);
    assert.deepEqual(focusTracks([...melody,...bass],n=>n.midi,{sustain}).notes,[...melody,...bass]);
  }
});

test('repeated mixed phrases protect the repeated upper melody rather than the nearer inner chord',()=>{
  const pitches=[[71,78,80],[73],[71,80],[70,82],[75],[78],[71,78,82],[75],[71,75,82],[73,80],[78],[77]];
  const offsets=[0,375,750,1000,1500,1750,2000,2375,2750,3000,3500,3750];
  const source=[0,10000].flatMap(base=>pitches.flatMap((ps,i)=>ps.map(p=>note(p,base+offsets[i],246,70))));
  for(const sustain of [false,true]) {
    const result=focusTracks(source,n=>n.midi,{sustain});
    for(const base of [0,10000])for(const [offset,pitch] of [[750,80],[1000,82],[2000,82]])
      assert.ok(result.notes.some(n=>n.startMs===base+offset&&n.midi===pitch));
  }
});
