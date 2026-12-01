import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/player.js';
import {assertFocusSourcePreserved} from '../test-support/focusAssertions.js';
import {midiPath,hasMidi} from '../test-support/local-midi.js';
test('Golden Snake exposed rhythmic interlude survives 7.94–9.7s across the section boundary',
  {skip:!hasMidi('金蛇狂舞.mid')},()=>{
  const song=parseMidi(fs.readFileSync(midiPath('金蛇狂舞.mid')));
  for(const instrumentId of ['windsong-lyre','trumpet']) {
    const full=prepareMappedSong(song,{instrumentId,arrangementMode:'full'});
    const focus=prepareMappedSong(song,{instrumentId,arrangementMode:'focus'});
    const region=ns=>ns.filter(n=>n.startMs>=7900&&n.startMs<9700);
    const expected=new Set(region(full.notes).map(n=>`${n.startMs}:${n.outputMidi}`));
    const actual=new Set(region(focus.notes).map(n=>`${n.startMs}:${n.outputMidi}`));
    assert.deepEqual(actual,expected);
    assert.equal(region(focus.notes).length,actual.size,'do not restore both octave duplicates to the same key');
    assertFocusSourcePreserved(full,focus);
    assert.ok(focus.arrangement.gapRecoveredNotes>0);
  }
});
