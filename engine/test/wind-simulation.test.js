import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {windEvents,loadWindBank} from '../src/wind-simulation.js';
import {renderWindVoice} from '../src/wind-envelope.js';
import {prepareMappedSong} from '../src/player.js';
import {renderSimulation} from '../src/simulation.js';
import {readWav} from '../src/audio/wav.js';
const note=(key,startMs,durationMs)=>({key,startMs,durationMs});

test('wind holds independent keys until their final note-off, with explicit same-key retrigger',()=>{
  const events=windEvents({options:{speed:1},notes:[note('A',0,1000),note('S',100,300),note('A',200,100)]});
  assert.deepEqual(events,[{key:'A',timeMs:0,durationMs:200},{key:'S',timeMs:100,durationMs:300},{key:'A',timeMs:200,durationMs:800}]);
  assert.deepEqual(windEvents({options:{speed:2},notes:[note('A',0,1000)]}),[{key:'A',timeMs:0,durationMs:500}]);
});

test('wind playback always uses sustained key-down/up timing, even with score mode requested',()=>{
  const song={notes:[{midi:48,track:0,channel:0,startMs:0,durationMs:2000,velocity:80}],tracks:[{}],durationMs:2000};
  const p=prepareMappedSong(song,{instrumentId:'trumpet',playbackMode:'score'});
  assert.equal(p.options.playbackMode,'sustain');
  assert.equal(p.notes[0].durationMs,2000);
});

test('measured wind bank sustains beyond recording length and releases only at note-off',
 {skip:!fs.existsSync('../assets/trumpet/verified.json')},()=>{
  const {bank}=loadWindBank();assert.equal(bank.size,14);
  const sample=bank.get('A'),rate=48000;
  const short=renderWindVoice(sample,rate*.15),long=renderWindVoice(sample,rate*8);
  assert.equal(long[0].length-short[0].length,rate*(8-.15));
  const energy=(data,a,b)=>data.slice(a*rate,b*rate).reduce((sum,x)=>sum+x*x,0);
  assert.ok(energy(long[0],6,7)>.1);
  assert.ok(long.every(ch=>ch.every(Number.isFinite)));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wind-render-'));
  try {
    const file=path.join(dir,'sustain.wav');
    const song={notes:[{midi:48,track:0,channel:0,startMs:0,durationMs:8000,velocity:80}],tracks:[{}],durationMs:8000};
    const result=renderSimulation(song,{instrumentId:'trumpet',speed:2},file);
    assert.ok(result.durationMs>4000&&result.durationMs<5100);
    assert.equal(result.envelopeModel,'recorded-attack-loop-release');
    assert.ok(readWav(file).channels[0].every(x=>Math.abs(x)<=.951));
  }finally{fs.rmSync(dir,{recursive:true});}
});
