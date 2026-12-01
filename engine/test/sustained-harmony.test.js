import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreSustainedHarmony} from '../src/sustained-harmony.js';
const n=(midi,startMs,durationMs)=>({midi,startMs,durationMs});
test('a brief passing clash does not erase a useful held harmony',()=>{
  const lead=[n(72,0,900),n(62,900,100),n(72,1000,1000)],support=n(60,0,2000);
  const kept=new Set(lead);
  assert.equal(restoreSustainedHarmony([support],kept,new Set(lead),n=>n.midi,{sustain:true}),1);
  assert.equal(support.durationMs,2000);
});
test('wind restores a second consonant voice but not duplicate keys, clusters or prolonged masking',()=>{
  const lead=n(72,0,2000),bass=n(48,0,2000),third=n(64,0,2000);
  const kept=new Set([lead,bass]);
  assert.equal(restoreSustainedHarmony([third],kept,new Set([lead]),n=>n.midi,{sustain:true}),1);
  assert.equal(restoreSustainedHarmony([n(64,0,2000),n(67,0,2000),n(71,0,2000)],kept,new Set([lead]),n=>n.midi,{sustain:true}),0);
});
