import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {prepareMappedSong} from '../src/player.js';
import {getInstrument} from '../src/instruments.js';
import {renderSimulation} from '../src/simulation.js';

const options = {instrumentId:'windsong-lyre', arrangementMode:'full', semitoneMode:'lower'};
const note = (midi, track=0, startMs=0) => ({midi,track,channel:track,startMs,durationMs:12,velocity:30});
const song = notes => ({notes,tracks:[{},{}],durationMs:1000});

test('full score uses executor conversion and preserves all voices and quiet ornaments', () => {
  const source = song([note(60),note(64),note(67),note(48,1),note(61,0,517)]);
  const result = prepareMappedSong(source,options);
  assert.equal(result.notes.length,5);
  assert.deepEqual(result.notes.map(n=>n.outputMidi),[60,64,67,48,57]);
  assert.deepEqual(result.notes,prepareMappedSong(source,{...options,arrangementMode:'reference'}).notes);
  assert.equal(result.options.transpose,0);
  assert.equal(result.arrangement.baseMode,'reference');
  assert.equal(prepareMappedSong(source,{...options,selectedTracks:[1]}).notes.length,1);
  assert.equal(prepareMappedSong(source,{...options,selectedTracks:[]}).notes.length,0);
});

test('full score owns automatic transposition and does not apply stale manual settings twice', () => {
  const source=song([61,63,65,66,68,70,72].map(p=>note(p)));
  const result=prepareMappedSong(source,options);
  assert.equal(result.arrangement.totalShiftSemitones,-13);
  assert.equal(result.arrangement.snapped,0);
  const shifted=prepareMappedSong(source,{...options,transpose:-1});
  assert.deepEqual(shifted.notes,result.notes);
});

test('plucked instruments tap keys while the trumpet keeps sustain', () => {
  const source=song([note(60,0,80,2000)]);
  assert.equal(prepareMappedSong(source,options).options.playbackMode,'tap');
  assert.equal(
    prepareMappedSong(source,{...options,instrumentId:'trumpet'}).options.playbackMode,'sustain');
});

test('audition renders every unique chord key, including voices after the eighth', () => {
  const notes=getInstrument('windsong-lyre').assignments.map(a=>note(a.midi));
  notes.push({...notes[0],track:1}); // One physical key cannot be pressed twice at the same instant.
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lyre-polyphony-'));
  try {
    const result=renderSimulation(song(notes),options,path.join(dir,'chord.wav'));
    assert.equal(result.triggeredSamples,21);
    assert.equal(result.events[0].keys.length,21);
    assert.equal(result.envelopeModel,'recorded-natural-tail');
  } finally {fs.rmSync(dir,{recursive:true});}
});
