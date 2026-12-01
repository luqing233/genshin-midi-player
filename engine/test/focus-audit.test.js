import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseMidi} from '../src/midi.js';
import {prepareMappedSong} from '../src/player.js';
import {findDroppedPassages} from '../src/focus-audit.js';
import {inspectionNotes} from '../src/preview-notes.js';
import {midiPath,hasMidi} from '../test-support/local-midi.js';
test('audit detects removed passages but never labels a held source melody as silence',()=>{
 const full=[0,500,1000,1500].map((startMs,i)=>({startMs,durationMs:100,sourceNoteIndex:i,track:0,outputMidi:60}));
 assert.equal(findDroppedPassages(full,[full[0],full[3]],full).length,1);
 const held=full.map(n=>({...n}));held[0].durationMs=1500;
 assert.equal(findDroppedPassages(full,[full[0],full[3]],held).length,0);
});
for(const name of ['金蛇狂舞.mid','歌唱祖国.mid','加勒比海盗.mid','cyberangle.mid','东方红.mid','Color-X.mid','千本樱.mid'])test(`whole-song dropout and complete muted preview: ${name}`,{skip:!hasMidi(name)},()=>{
 const song=parseMidi(fs.readFileSync(midiPath(name))),source=song.notes.filter(n=>n.channel!==9);
 for(const instrumentId of ['windsong-lyre','trumpet']) {
  const full=prepareMappedSong(song,{instrumentId,arrangementMode:'full'}),active=prepareMappedSong(song,{instrumentId,arrangementMode:'focus'});
  assert.deepEqual(findDroppedPassages(full.notes,active.notes,source),[]);
  const display=inspectionNotes(full.notes,active.notes);
  assert.equal(display.length,full.notes.length);
  assert.equal(display.filter(n=>n.participating).length,active.notes.length);
  assert.equal(display.filter(n=>!n.participating).length,full.notes.length-active.notes.length);
 }
});
