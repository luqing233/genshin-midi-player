import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {simulationEvents,renderSimulation,loadSampleBank} from '../src/simulation.js';
import {parseMidi} from '../src/midi.js';
import {readWav} from '../src/audio/wav.js';
import {createDemoSong} from '../src/demo.js';

test('simulation follows score timing and merges simultaneous keys',()=>{
  const notes=[{key:'A',startMs:100,durationMs:100},{key:'D',startMs:100,durationMs:100},{key:'A',startMs:300,durationMs:100}];
  const result=simulationEvents({notes,options:{speed:2,playbackMode:'score'}});
  assert.deepEqual(result.map(e=>e.timeMs),[50,150]);
  assert.deepEqual(result[0].keys,['A','D']);
});
test('verified sample bank and rendered PCM have audible signal, tails, no clipping',()=>{
  assert.equal(loadSampleBank().size,21);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genshin-sim-'));
  try {
    const file=path.join(dir,'demo.wav');
    const result=renderSimulation(createDemoSong('test'),{instrumentId:'windsong-lyre',arrangementMode:'auto',playbackMode:'score'},file);
    const wav=readWav(file);
    assert.ok(result.triggeredSamples>0);
    assert.ok(result.durationMs>result.events.at(-1).timeMs+1000);
    let peak=0; for(const value of wav.channels[0]) peak=Math.max(peak,Math.abs(value));
    assert.ok(peak>0.01 && peak<=0.951);
    assert.throws(()=>renderSimulation(createDemoSong('test'),{instrumentId:'floral-zither'},file),/仅支持/);
  } finally {fs.rmSync(dir,{recursive:true});}
});
test('short MIDI duration and playback speed do not cut a recorded pluck tail',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genshin-tail-'));
  try{
    const options={instrumentId:'windsong-lyre',arrangementMode:'direct',playbackMode:'sustain',cleanArtifacts:false,harmonyMode:'none'};
    const render=(name,durationMs,extra={})=>{
      const song={tracks:[{}],durationMs,notes:[{midi:48,startMs:0,durationMs,velocity:80,channel:0,track:0}]};
      const file=path.join(dir,name+'.wav');
      const result=renderSimulation(song,{...options,...extra},file);
      return {result,...readWav(file)};
    };
    const short=render('short',80),long=render('long',800),fast=render('fast',80,{speed:2});
    const old=render('old',80,{simulationMode:'legacy-short-release'});
    assert.deepEqual(short.channels,long.channels);
    assert.deepEqual(short.channels,fast.channels);
    const energy=w=>w.channels[0].slice(48000,72000).reduce((sum,x)=>sum+x*x,0);
    assert.ok(energy(short)>0.001);
    assert.equal(energy(old),0);
    assert.equal(short.result.envelopeModel,'recorded-natural-tail');
  }finally{fs.rmSync(dir,{recursive:true});}
});
