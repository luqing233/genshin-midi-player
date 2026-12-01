import test from 'node:test';
import assert from 'node:assert/strict';
import {beginAudioSeek} from '../test-support/browser/audio-seek.js';
function media(paused,ended=false){return {paused,ended,currentSrc:'sample.wav',currentTime:12,plays:0,
  pause(){this.paused=true;},async play(){this.paused=false;this.plays++;}};}
test('paused scrub changes position without starting playback',async()=>{
  const audio=media(true),finish=beginAudioSeek(audio);
  audio.currentTime=90;await finish();
  assert.equal(audio.paused,true);assert.equal(audio.plays,0);assert.equal(audio.currentTime,90);
});
test('playing scrub resumes from new position',async()=>{
  const audio=media(false),finish=beginAudioSeek(audio);
  assert.equal(audio.paused,true);audio.currentTime=90;await finish();
  assert.equal(audio.paused,false);assert.equal(audio.plays,1);assert.equal(audio.currentTime,90);
});
test('ended audio and source changes never trigger unintended autoplay',async()=>{
  const ended=media(true,true),finishEnded=beginAudioSeek(ended);
  ended.currentTime=10;ended.ended=false;await finishEnded();assert.equal(ended.plays,0);
  const changed=media(false),finishChanged=beginAudioSeek(changed);
  changed.currentSrc='other.wav';await finishChanged();assert.equal(changed.plays,0);
});
