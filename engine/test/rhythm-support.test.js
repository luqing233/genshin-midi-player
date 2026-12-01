import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {recoverRhythm} from '../src/rhythm-support.js';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/prepare-song.js';
import {windEvents} from '../src/wind-simulation.js';
import {midiPath,hasMidi} from '../test-support/local-midi.js';
const n=(midi,startMs,durationMs,track=0)=>({midi,startMs,durationMs,track,channel:0,velocity:90});
test('a held melody does not replace repeated same-pitch attacks; simultaneous duplicates stay merged',()=>{
  const lead=[n(64,0,1600)],rhythm=Array.from({length:8},(_,i)=>n(64,i*200,150,1));
  for(const sustain of [false,true]) {
    const retained=new Set(lead);
    assert.equal(recoverRhythm([...lead,...rhythm],retained,new Set(lead),n=>n.midi,{sustain}),7);
    assert.ok(!retained.has(rhythm[0]));
    assert.ok(rhythm.slice(1).every(n=>retained.has(n)));
  }
});
test('unrelated high chord pulses do not qualify as a rhythm voice',()=>{
  const lead=[n(64,0,1600)];
  const chords=Array.from({length:8},(_,i)=>[67,71,74].map(p=>n(p,i*200,150,1))).flat();
  const retained=new Set(lead);
  assert.equal(recoverRhythm([...lead,...chords],retained,new Set(lead),n=>n.midi),0);
});
test('Pirates keeps repeated D attacks and a consistent intro handoff in both instruments',
  {skip:!hasMidi('加勒比海盗.mid')},()=>{
  const song=parseMidi(fs.readFileSync(midiPath('加勒比海盗.mid')));
  const source=song.notes.filter(n=>n.channel!==9);
  for(const instrumentId of ['windsong-lyre','trumpet']) {
    const result=prepareMappedSong(song,{instrumentId,arrangementMode:'focus'});
    const at=t=>result.notes.filter(n=>Math.abs(n.startMs-t)<10);
    for(const t of [3000,3150,3300,3450])assert.ok(at(t).some(n=>n.originalMidi===62),`${instrumentId} ${t}`);
    assert.equal(at(2550).find(n=>n.originalMidi===62).outputMidi,at(2700).find(n=>n.originalMidi===62).outputMidi);
    const early=source.filter(n=>n.startMs<14000);
    const times=[...new Set(early.map(n=>n.startMs))];
    const missing=times.filter(t=>!result.notes.some(n=>Math.abs(n.startMs-t)<20));
    assert.ok(missing.length<=5,`${instrumentId}: ${missing.length} early attacks missing`);
    assert.equal(result.notes.filter(n=>n.track===3).length,195);
    if(instrumentId==='trumpet')for(const t of [3000,3150,3300,3450])assert.ok(windEvents(result).some(e=>e.timeMs===t&&e.durationMs>0));
  }
});
