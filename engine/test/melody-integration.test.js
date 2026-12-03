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

test('Color-X melody fits the lyre while retaining single-note octave jumps and source timing',()=>{
  const midi=new URL('./fixtures/reference/inputs/4.mid',import.meta.url);
  const song=parseMidi(fs.readFileSync(midi));
  const prepared=prepareMappedSong(song,{...options,transpose:-2});
  const track=song.notes.filter(n=>n.track===prepared.arrangement.melodyTrack);
  const onsets=new Map();
  for(const n of track) {
    const group=onsets.get(n.startTick)??[];
    group.push(n);onsets.set(n.startTick,group);
  }
  assert.equal(prepared.notes.length,onsets.size);
  assert.deepEqual(prepared.arrangement.transitionRepairs,[]);
  let leaps=0;
  prepared.notes.forEach((n,i)=>{
    assert.ok(prepared.instrument.keyByMidi.has(n.outputMidi));
    assert.ok(onsets.get(n.startTick).some(s=>s.midi===n.originalMidi && s.durationMs===n.durationMs && s.startMs===n.startMs));
    const prev=prepared.notes[i-1];
    if(!prev || onsets.get(n.startTick).length!==1 || onsets.get(prev.startTick).length!==1)return;
    const leap=n.originalMidi-prev.originalMidi;
    if(Math.abs(leap)===12 && n.startMs-prev.startMs-prev.durationMs<120){
      assert.equal(n.outputMidi-prev.outputMidi,leap);leaps++;
    }
  });
  assert.ok(leaps>=11);
});

test('14-key Color-X keeps its source attacks and octave leaps while recovering descending phrases',()=>{
  const song=parseMidi(fs.readFileSync(new URL('./fixtures/reference/inputs/4.mid',import.meta.url)));
  const p=prepareMappedSong(song,{...options,instrumentId:'trumpet',transpose:-2});
  let reversed=0,flattened=0,octaves=0;
  assert.equal(p.notes.length,1278);
  for(let i=1;i<p.notes.length;i++){
    const a=p.notes[i-1],b=p.notes[i];
    const source=b.originalMidi-a.originalMidi, played=b.outputMidi-a.outputMidi;
    reversed+=Number(source*played<0);
    flattened+=Number(source!==0 && played===0);
    if(Math.abs(source)===12 && a.sourceSingle && b.sourceSingle && b.startMs-a.startMs-a.durationMs<120){
      assert.equal(played,source);
      octaves++;
    }
    assert.equal(p.instrument.keyByMidi.get(b.outputMidi),b.key);
  }
  const i=p.notes.findIndex(n=>n.startMs===63750);
  assert.ok(i>0);
  assert.equal(p.notes[i].outputMidi-p.notes[i-1].outputMidi,-7);
  assert.ok(reversed<=17 && flattened<=13);
  assert.equal(octaves,41);
});
