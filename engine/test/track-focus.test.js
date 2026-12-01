import test from 'node:test';
import assert from 'node:assert/strict';
import {focusTracks} from '../src/track-focus.js';
import {prepareMappedSong} from '../src/player.js';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {assertFocusSourcePreserved} from '../test-support/focusAssertions.js';
import {midiPath} from '../test-support/local-midi.js';
const n=(track,midi,startMs,durationMs=250)=>({track,midi,startMs,durationMs,velocity:80,channel:0});
const line=(track,pitch,start=0)=>Array.from({length:16},(_,i)=>n(track,pitch+i%5,start+i*500));

test('dynamic focus hands off between sections, retaining bass and unmodified notes',()=>{
  const notes=[...line(0,72),...line(1,74,8000),...line(2,36),...line(2,36,8000),
    ...line(3,60),...line(3,60,8000)].sort((a,b)=>a.startMs-b.startMs);
  const {notes:kept,arrangement}=focusTracks(notes);
  assert.deepEqual(arrangement.windows.map(w=>w.leadTrack),[0,1]);
  assert.ok(arrangement.windows.every(w=>w.selectedTracks.includes(2)));
  assert.ok(kept.every(note=>notes.includes(note)));
  assert.ok(kept.length<notes.length);
});

test('two musical tracks remain intact and notes crossing a gate retain their releases',()=>{
  const two=[...line(0,72),...line(1,48)];assert.deepEqual(focusTracks(two).notes,two);
  const held=n(0,72,7500,4000);
  const notes=[...line(0,72),held,...line(1,76,8000),...line(2,36),...line(2,36,8000),...line(3,60)];
  const kept=focusTracks(notes).notes;
  assert.ok(kept.includes(held));assert.equal(held.durationMs,4000);
});

test('regular low ostinato cannot displace an active melody; selected tracks stay authoritative',()=>{
  const notes=[...line(0,70),...Array.from({length:64},(_,i)=>n(1,40,i*125)),...line(2,58)];
  assert.equal(focusTracks(notes).arrangement.windows[0].leadTrack,0);
  const song={notes,tracks:[{},{},{}],durationMs:8000};
  const opts={instrumentId:'windsong-lyre',arrangementMode:'focus',transpose:-1,selectedTracks:[0,1]};
  const focus=prepareMappedSong(song,opts),full=prepareMappedSong(song,{...opts,arrangementMode:'full'});
  assert.ok(focus.notes.length<full.notes.length);
  assert.ok(focus.notes.every(n=>[0,1].includes(n.track)));
  assert.deepEqual(focus.notes.filter(n=>n.track===0).map(n=>n.sourceNoteIndex),full.notes.filter(n=>n.track===0).map(n=>n.sourceNoteIndex));
  assertFocusSourcePreserved(full,focus);
});

test('sustained melodic coverage outranks frequent short chord attacks',()=>{
  const melody=[n(0,76,0,3900),n(0,77,4000,3900)];
  const chords=Array.from({length:32},(_,i)=>[60,64,67].map(p=>n(1,p,i*250,40))).flat();
  const bass=line(2,36);
  const result=focusTracks([...melody,...chords,...bass].sort((a,b)=>a.startMs-b.startMs));
  assert.equal(result.arrangement.windows[0].leadTrack,0);
  assert.ok(melody.every(note=>result.notes.includes(note)));
  const backing=result.notes.filter(n=>n.track===1);
  assert.ok(backing.length<chords.length/2);
  assert.ok(backing.every(n=>n.midi<76-2));
  assert.equal(backing.length,new Set(backing.map(n=>n.startMs)).size);
});

const anthemPath=midiPath('歌唱祖国.mid');
test('anthem keeps the Brightness melodic line and the bass across accompaniment changes',
  {skip:!fs.existsSync(anthemPath)},()=>{
    const song=parseMidi(fs.readFileSync(anthemPath));
    const source=song.notes.filter(n=>n.channel!==9);
    const result=focusTracks(source);
    const melody=source.filter(n=>n.track===3);
    assert.equal(melody.length,406);
    assert.ok(melody.every(n=>result.notes.includes(n)));
    for(const start of [32000,40000,96000,104000,160000,184000]) {
      const w=result.arrangement.windows.find(w=>w.startMs===start);
      assert.equal(w.leadTrack,3);
      assert.ok(w.selectedTracks.includes(5));
      // Harmonic support may enter below an active lead; never restore a
      // competing upper voice or replace any of the 406 melody notes.
      const interlude=result.notes.filter(n=>[2,4].includes(n.track)&&n.startMs>=w.startMs&&n.startMs<w.endMs);
      for(const n of interlude) assert.ok(!melody.some(m=>m.startMs<=n.startMs+25&&m.startMs+m.durationMs>n.startMs&&n.midi>=m.midi-2));
    }
    assert.ok(source.filter(n=>n.track===8).every(n=>result.notes.includes(n)));
  });

test('mixed chord track contributes its intro without replacing an active melodic line',()=>{
  const melody=line(0,72,2000);
  const mixed=melody.flatMap(p=>[n(1,60,p.startMs),n(1,64,p.startMs),n(1,p.midi,p.startMs)]);
  const intro=[n(1,72,0),n(1,72,500),n(1,72,1000),n(1,72,1500)];
  const notes=[...melody,...mixed,...intro,...line(2,36),...line(2,36,8000)].sort((a,b)=>a.startMs-b.startMs);
  const result=focusTracks(notes);
  assert.ok(intro.every(n=>result.notes.includes(n)));
  assert.ok(melody.every(n=>result.notes.includes(n)));
  const backing=result.notes.filter(n=>n.track===1&&n.startMs>=2000);
  assert.ok(backing.every(n=>n.midi<70));
  assert.equal(backing.length,new Set(backing.map(n=>n.startMs)).size);
});

const piratesPath=midiPath('加勒比海盗.mid');
test('pirates preserves the intro and melody while limiting mapped bass collisions',
  {skip:!fs.existsSync(piratesPath)},()=>{
    const song=parseMidi(fs.readFileSync(piratesPath));
    const result=prepareMappedSong(song,{instrumentId:'windsong-lyre',arrangementMode:'focus',transpose:-5,semitoneMode:'lower'});
    const intro=result.notes.filter(n=>n.track===1&&n.startMs<2700);
    assert.equal(intro.length,13);
    assert.equal(result.notes.filter(n=>n.track===3).length,195);
    const bass=result.notes.filter(n=>n.track===2);
    assert.ok(bass.length>100);
    for(const group of Map.groupBy(bass,n=>n.startMs).values())assert.ok(group.length<=2,'bass plus at most one harmonic support');
    for(const n of bass){
      const melody=result.notes.filter(m=>m.track!==2&&m.startMs<=n.startMs&&m.startMs+m.durationMs>n.startMs);
      assert.ok(melody.every(m=>n.outputMidi<m.outputMidi));
    }
    const full=prepareMappedSong(song,{instrumentId:'windsong-lyre',arrangementMode:'full',transpose:-5,semitoneMode:'lower'});
    assertFocusSourcePreserved(full,result);
  });
