import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {selectSustainedVoice} from '../src/sustained-voice.js';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/prepare-song.js';
import {windEvents} from '../src/wind-simulation.js';
import {midiPath,hasMidi} from '../test-support/local-midi.js';
const make=(midi,startMs,durationMs,track,velocity)=>({midi,startMs,durationMs,track,velocity,channel:0});
test('an existing strong held voice replaces the complete ornament with original timing',()=>{
  const source=[make(50,0,3500,1,90),...Array.from({length:48},(_,i)=>make(i%2?66:62,400+i*63,63,0,45))];
  const all=source.map((n,i)=>({...n,sourceNoteIndex:i,originalMidi:n.midi}));
  const result=selectSustainedVoice(all.slice(1),source,all);
  assert.equal(result.notes.length,1);
  assert.equal(result.notes[0].sourceNoteIndex,0);
  assert.equal(result.notes[0].startMs,0);
  assert.equal(result.notes[0].durationMs,3500);
  assert.equal(result.phrases[0].suppressedNotes,48);
});
test('no invented sustain or thinning when no stronger related covering voice exists',()=>{
  for(const held of [make(51,0,3500,1,90),make(50,0,500,1,90),make(50,0,3500,1,30)]) {
    const source=[held,...Array.from({length:48},(_,i)=>make(i%2?66:62,400+i*63,63,0,45))];
    const all=source.map((n,i)=>({...n,sourceNoteIndex:i,originalMidi:n.midi}));
    assert.deepEqual(selectSustainedVoice(all,source,all).notes,all);
  }
});
test('Sinner uses the original 3375ms D3 and removes all 48 alternating notes in both instruments',
  {skip:!hasMidi('原神-罪人舞步旋.mid')},()=>{
  const song=parseMidi(fs.readFileSync(midiPath('原神-罪人舞步旋.mid')));
  for(const instrumentId of ['windsong-lyre','trumpet']) {
    const result=prepareMappedSong(song,{instrumentId,arrangementMode:'focus'});
    assert.equal(result.arrangement.sustainedVoicePhrases.length,1);
    const held=result.notes.find(n=>n.sustainedVoiceSelected);
    assert.equal(held.track,2);assert.equal(held.originalMidi,50);assert.equal(held.durationMs,3375);
    assert.equal(held.startMs,instrumentId==='trumpet'?70219:67560);
    assert.equal(result.notes.filter(n=>n.track===1&&n.startTick>=67800&&n.startTick<=70620).length,0);
    if(instrumentId==='trumpet')assert.ok(windEvents(result).some(e=>e.timeMs===70219&&e.durationMs===3375));
    assert.equal(prepareMappedSong(song,{instrumentId,arrangementMode:'full'}).notes.length,759);
  }
});
