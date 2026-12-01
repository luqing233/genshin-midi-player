import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/player.js';
import {midiPath} from '../test-support/local-midi.js';
const options={instrumentId:'windsong-lyre',arrangementMode:'melody',transpose:-6,cleanArtifacts:false,playbackMode:'sustain',harmonyMode:'none',semitoneMode:'lower'};
const sourcePath=midiPath('cyberangle.mid');
const referencePath='test/fixtures/melody/study.json';
test('production melody mode omits local transition pitch rewriting and avoids a second transposition',{skip:!fs.existsSync(sourcePath)||!fs.existsSync(referencePath)},()=>{
  const song=parseMidi(fs.readFileSync(sourcePath));
  const prepared=prepareMappedSong(song,options);
  const reference=JSON.parse(fs.readFileSync(referencePath)).variants.find(v=>v.id==='after--6').notes;
  assert.deepEqual(prepared.arrangement.transitionRepairs,[]);
  assert.equal(prepared.arrangement.melodyTrack,1);
  assert.deepEqual(prepared.notes.map(n=>[n.startMs,n.durationMs,n.outputMidi,n.velocity]),reference.map(n=>[n.startMs,n.durationMs,n.midi,n.velocity]));
  assert.equal(prepared.stats.dropped,0);assert.equal(prepared.stats.folded,0);
});
test('melody mode respects selected tracks and returns a usable empty selection',()=>{
  const note=(midi,track)=>({midi,track,channel:track,startMs:0,durationMs:250,velocity:80});
  const song={notes:[note(60,0),note(72,1)],tracks:[{},{}],durationMs:250};
  const selected=prepareMappedSong(song,{...options,selectedTracks:[0]});
  assert.equal(selected.arrangement.melodyTrack,0);
  assert.equal(selected.notes[0].originalMidi,60);
  assert.equal(prepareMappedSong(song,{...options,selectedTracks:[]}).notes.length,0);
});
