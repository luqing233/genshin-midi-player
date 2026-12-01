import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareMappedSong} from '../src/player.js';
import {simulationEvents} from '../src/simulation.js';
const note=(midi,startMs,velocity=80,durationMs=500)=>({midi,startMs,velocity,durationMs,track:0,channel:0});
const song=notes=>({notes,tracks:[{index:0}],durationMs:10000});
const options={instrumentId:'windsong-lyre',arrangementMode:'auto'};
test('global fit preserves an ascending melody that crosses the upper boundary',()=>{
  const result=prepareMappedSong(song([76,79,81,83,86,88].map((m,i)=>note(m,i*500))),options);
  for(let i=1;i<result.notes.length;i++) assert.ok(result.notes[i].outputMidi>result.notes[i-1].outputMidi);
});
test('artifact filter removes only notes that are both extremely short and weak and can be disabled',()=>{
  const s=song([note(40,0,30,7),note(60,100,90,7),note(64,300,30,500)]);
  const clean=prepareMappedSong(s,options);
  assert.equal(clean.stats.artifactsRemoved,1);
  assert.equal(clean.notes.length,2);
  assert.equal(prepareMappedSong(s,{...options,cleanArtifacts:false}).notes.length,3);
});
test('simulation retains voice velocity and speed-adjusted note duration',()=>{
  const p=prepareMappedSong(song([note(60,100,35,600)]),{...options,speed:2,playbackMode:'score'});
  const [event]=simulationEvents(p);
  assert.equal(event.voices[0].velocity,35);
  assert.equal(event.voices[0].durationMs,300);
});
