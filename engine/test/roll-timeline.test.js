import test from 'node:test';
import assert from 'node:assert/strict';
import {rollViewport} from '../test-support/browser/roll-timeline.js';
test('cursor and progress travel together as the note viewport scrolls left',()=>{
  let previous=-1;
  for(const progress of [0,.1,.25,.5,.8,1]){
    const t=180000*progress,v=rollViewport(t,180000,1000);
    assert.ok(Math.abs((t-v.start)/v.span-progress)<1e-10);
    assert.equal(v.progress,progress);
    assert.ok(v.start>=previous);previous=v.start;
  }
  const end=rollViewport(180000,180000,1000);
  assert.equal(end.start+end.span,180000);
});
test('short songs fit and seeks clamp at both ends',()=>{
  assert.deepEqual(rollViewport(-100,2000,1000),{progress:0,span:2000,start:0});
  assert.deepEqual(rollViewport(3000,2000,1000),{progress:1,span:2000,start:0});
});
