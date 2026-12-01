import {spawn} from 'node:child_process';
import readline from 'node:readline';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const child=spawn(process.execPath,['engine/src/desktop-rpc.js'],{env:{...process.env,NO_INPUT:'1'},windowsHide:true,stdio:['pipe','pipe','inherit']});
let seq=0;const pending=new Map();
readline.createInterface({input:child.stdout}).on('line',line=>{const m=JSON.parse(line),p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error)):p.resolve(m.result);});
function call(method,params){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});child.stdin.write(JSON.stringify({id,method,params})+'\n');});}
const timer=setTimeout(()=>{child.kill();process.exitCode=1;throw Error('RPC test timeout');},120000);
try {
  const init=await call('init');assert.equal(init.offline,true);assert.equal(init.instruments.length,4);
  const song=await call('load',{path:process.argv[2]});assert.ok(song.notes.length);
  const options={songId:song.id,instrumentId:'windsong-lyre',arrangementMode:'focus'};
  const preview=await call('preview',options);assert.ok(preview.notes.length);assert.ok(preview.displayNotes.length>=preview.notes.length);
  await assert.rejects(call('play',options),/禁止/);
  const wave=await call('simulate',options);assert.equal(fs.readFileSync(wave.path).toString('ascii',0,4),'RIFF');
  await call('shutdown');console.log('RPC load, focus preview, real sample rendering, offline input guard and shutdown passed.');
} finally {clearTimeout(timer);child.stdin.end();}
