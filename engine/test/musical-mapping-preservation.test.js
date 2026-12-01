import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareMappedSong} from '../src/player.js';

test('automatic mapping preserves octave doubles and sustained bass source events',()=>{
  const notes=[
    {midi:36,track:2,channel:2,startMs:0,durationMs:2000,velocity:60},
    {midi:78,track:1,channel:1,startMs:0,durationMs:350,velocity:80},
    {midi:90,track:1,channel:1,startMs:0,durationMs:350,velocity:80},
    {midi:70,track:1,channel:1,startMs:500,durationMs:250,velocity:80},
  ];
  const result=prepareMappedSong({notes,tracks:[{},{}],durationMs:2000},{instrumentId:'windsong-lyre',arrangementMode:'auto',cleanArtifacts:false,harmonyMode:'none'});
  assert.equal(result.arrangement.selectedMode,'musical');
  assert.equal(result.notes.length,notes.length);
  for(const source of notes){
    const mapped=result.notes.find(n=>n.originalMidi===source.midi && n.startMs===source.startMs);
    assert.ok(mapped);
    assert.equal(mapped.durationMs,source.durationMs);
    assert.equal(mapped.velocity,source.velocity);
  }
});
