import test from 'node:test';
import assert from 'node:assert/strict';
import {repairRegisterTransitions} from '../research/algorithms/register-transition.js';
import {getInstrument} from '../src/instruments.js';
const sourcePitches=[72,79,77,79,82,86,87,78,90,90,90,90,89,85,89];
const mappedPitches=[65,72,71,72,76,79,81,60,72,72,72,72,71,67,71];
const source=sourcePitches.map((midi,i)=>({midi,startMs:i*250,durationMs:246,velocity:67,sourceSingle:i===7||i===8}));
const mapped=source.map((n,i)=>({...n,midi:mappedPitches[i]}));
test('joint transition repair keeps octave leap without transferring excess jump to boundaries',()=>{
  const result=repairRegisterTransitions(source,mapped,getInstrument('windsong-lyre'));
  assert.equal(result.repairs.length,1);
  const ns=result.notes;
  assert.equal(ns[8].midi-ns[7].midi,12);
  assert.ok(Math.abs(ns[7].midi-ns[6].midi)<=10);
  for(let i=1;i<ns.length;i++){
    const wanted=source[i].midi-source[i-1].midi,actual=ns[i].midi-ns[i-1].midi;
    assert.ok(wanted===0?actual===0:wanted*actual>0);
    assert.ok(Math.abs(actual)<=Math.abs(wanted)+1);
    assert.equal(ns[i].startMs,mapped[i].startMs);
  }
});
test('fully protected material fails explicitly instead of changing protected notes',()=>{
  assert.throws(()=>repairRegisterTransitions(source,mapped,getInstrument('windsong-lyre'),{protectedRanges:[[0,100000]]}),/无法/);
});
test('already valid transition remains byte-for-byte equivalent as note data',()=>{
  const valid=source.map(n=>({...n,midi:n.midi-18}));
  const result=repairRegisterTransitions(source,valid,getInstrument('windsong-lyre'));
  assert.deepEqual(result.notes,valid);assert.equal(result.repairs.length,0);
});
