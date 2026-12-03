import test from 'node:test';
import assert from 'node:assert/strict';
import {SongPreparationCache,prepareMappedSong} from '../src/prepare-song.js';

test('cached scoring preserves sustains on seek, playback options and track selection',()=>{
  const notes=[{track:0,channel:0,midi:60,startMs:0,durationMs:500,velocity:90},
    {track:1,channel:1,midi:65,startMs:300,durationMs:600,velocity:50}];
  const song={notes,tracks:[{},{}],durationMs:900};
  const cache=new SongPreparationCache();
  for(const instrumentId of ['windsong-lyre','trumpet']){
    const options={instrumentId,arrangementMode:'full'};
    assert.equal(cache.prepare(song,options,{cachedOnly:true}),null);
    cache.prepare(song,options);
    for(const offset of [0,350,900]){
      const request={...options,speed:2,startOffsetMs:offset};
      assert.deepEqual(cache.prepare(song,request,{cachedOnly:true}),prepareMappedSong(song,request));
    }
    const selected={...options,selectedTracks:[1]};
    assert.equal(cache.prepare(song,selected,{cachedOnly:true}),null);
    assert.deepEqual(cache.prepare(song,selected),prepareMappedSong(song,selected));
  }
  assert.equal(cache.prepare({...song},{instrumentId:'trumpet',arrangementMode:'full'},{cachedOnly:true}),null);
});
