import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {parseMidi} from '../engine/src/midi.js';
import {prepareMappedSong} from '../engine/src/prepare-song.js';
import {renderSimulation} from '../engine/src/simulation.js';
const reference=process.argv[2],library=process.argv[3];
if(!reference||!library)throw Error('Usage: node scripts/verify-migration.mjs ORIGINAL_PROJECT MIDI_FOLDER');
const old=await import(pathToFileURL(path.resolve(reference,'src/prepare-song.js')));
const oldAudio=await import(pathToFileURL(path.resolve(reference,'src/simulation.js')));
const names=['cyberangle.mid','歌唱祖国.mid','加勒比海盗.mid','金蛇狂舞.mid','原神-罪人舞步旋.mid'];
const checks=[];
for(const name of names){
  const song=parseMidi(fs.readFileSync(path.join(library,name)));
  for(const instrumentId of ['windsong-lyre','trumpet'])for(const arrangementMode of ['full','focus','melody']){
    const options={instrumentId,arrangementMode,speed:1,transpose:0,semitoneMode:'lower',cleanArtifacts:false,selectedTracks:song.tracks.map(t=>t.index)};
    assert.deepEqual(prepareMappedSong(song,options),old.prepareMappedSong(song,options),`${name} ${instrumentId} ${arrangementMode}`);
    checks.push({name,instrumentId,arrangementMode,equal:true});
  }
}
fs.mkdirSync('artifacts',{recursive:true});
// Compare actual generated waveforms for both envelopes with a short independent phrase.
const song={tracks:[{index:0}],durationMs:2500,notes:[48,52,55].map((midi,i)=>({midi,track:0,channel:0,velocity:80,startMs:i*300,durationMs:1800}))};
for(const instrumentId of ['windsong-lyre','trumpet']){
  const options={instrumentId,arrangementMode:'full',speed:1};
  const before=`artifacts/${instrumentId}-before.wav`,after=`artifacts/${instrumentId}-after.wav`;
  oldAudio.renderSimulation(song,options,before);renderSimulation(song,options,after);
  assert.deepEqual(fs.readFileSync(after),fs.readFileSync(before),`${instrumentId} waveform`);
}
fs.writeFileSync('artifacts/migration-parity.json',JSON.stringify({checks,waveformsEqual:true},null,2));
console.log(`${checks.length} full-song mappings and both rendered waveforms identical.`);
