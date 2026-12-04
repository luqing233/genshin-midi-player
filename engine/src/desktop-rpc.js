import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {defaultCacheDir, sweepCache} from './audition-cache.js';
import {parseMidi} from './midi.js';
import {INSTRUMENTS,publicInstrument} from './instruments.js';
import {SongPreparationCache} from './prepare-song.js';
import {inspectionNotes} from './preview-notes.js';
import {Player} from './player.js';
import {HotkeyBridge} from './keyboard.js';
import {suggestTranspose} from './score-transpose.js';

// No HTTP server: only the owning desktop process can send commands.
console.log = console.error;
const scores = new SongPreparationCache();
const player = new Player({prepareSong:(song,options)=>scores.prepare(song,options),createHotkeyBridge:false});
const hotkeys = new HotkeyBridge({onHotkey:key=>{
  // Emergency stop must not wait for the desktop UI dispatcher.
  if(key==='F8')player.stop('hotkey');
  process.stdout.write(JSON.stringify({event:'hotkey',key})+'\n');
}});
const songs = new Map();
const workers = new Set();
const cache = defaultCacheDir();
fs.mkdirSync(cache,{recursive:true});
sweepCache(cache);
const defaults = {arrangementMode:'full',transpose:0,speed:1,leadIn:0,cleanArtifacts:false,harmonyMode:'none',playbackMode:'sustain',inputMethod:'background',semitoneMode:'lower',rangeMode:'fold',ignorePercussion:true};
function songFor(p) { const song=songs.get(p.songId); if(!song)throw Error('请先选择曲谱。'); return song; }
async function dispatch(method,p) {
  if (process.env.NO_INPUT==='1' && ['play','resume','seek','restart','swap'].includes(method)) throw Error('离线验证模式禁止键盘输出。');
  const options={...defaults,...p};
  switch(method) {
    case 'init': if(p.hotkeys===true)hotkeys.start();return {instruments:INSTRUMENTS.map(publicInstrument),offline:process.env.NO_INPUT==='1'};
    case 'load': {
      const file=path.resolve(p.path);
      if(!/\.midi?$/i.test(file)||fs.statSync(file).size>24*1024*1024)throw Error('请选择不超过 24 MB 的 MIDI 文件。');
      player.stop('load');
      const song={...parseMidi(fs.readFileSync(file)),id:crypto.randomUUID(),name:path.basename(file)};
      songs.clear();songs.set(song.id,song);
      return {...song,suggestedTranspose:suggestTranspose(song.notes.filter(n=>n.channel!==9))};
    }
    case 'preview': {
      const song=songFor(p),prepared=scores.prepare(song,options);
      const notes=prepared.notes.map(n=>({...n,midi:n.outputMidi,startMs:n.startMs+prepared.segment.startOffsetMs}));
      const displayNotes=p.arrangementMode==='focus' ? inspectionNotes(scores.prepare(song,{...options,arrangementMode:'full',startOffsetMs:0}).notes,prepared.notes) : notes;
      return {notes,displayNotes,stats:prepared.stats,arrangement:prepared.arrangement,durationMs:song.durationMs};
    }
    case 'simulate': {
      if(workers.size)throw Error('正在生成试听，请稍候。');
      const output=path.join(cache,`${crypto.randomUUID()}.wav`);
      const song=songFor(p);
      const renderOptions={...options,speed:1,startOffsetMs:0};
      const prepared=scores.prepare(song,renderOptions,{cachedOnly:true});
      const result=await new Promise((resolve,reject)=>{
        const worker=new Worker(new URL('./simulation-worker.js',import.meta.url),{workerData:{song:prepared?null:song,prepared,options:renderOptions,output}});
        workers.add(worker);
        const timer=setTimeout(()=>{worker.terminate();reject(Error('试听生成超时。'));},120000);
        const clean=()=>{clearTimeout(timer);workers.delete(worker);};
        worker.once('message',m=>{clean();m.error?reject(Error(m.error)):resolve(m.result);});
        worker.once('error',e=>{clean();reject(e);});
        worker.once('exit',code=>{clean();if(code)reject(Error(`音频进程退出 ${code}`));});
      });
      return {path:output,durationMs:result.durationMs,triggeredSamples:result.triggeredSamples};
    }
    case 'status': return player.getStatus();
    case 'play': {const song=songFor(p);return player.play({song,songId:song.id,title:song.name,instrumentId:p.instrumentId,options});}
    case 'swap': {const song=songFor(p);return player.swap({song,songId:song.id,title:song.name,instrumentId:p.instrumentId,options});}
    case 'pause': return player.pause();
    case 'resume': return player.resume();
    case 'restart': return player.restart();
    case 'stop': player.stop('user');return player.getStatus();
    case 'speed': return player.setSpeed(p.speed);
    case 'seek': return player.seek(p.sourceTimeMs);
    case 'shutdown': shutdown();return {};
    default: throw Error(`未知操作：${method}`);
  }
}
let closing=false;
function shutdown(){if(closing)return;closing=true;hotkeys.dispose();player.dispose();for(const w of workers)w.terminate();setTimeout(()=>process.exit(0),100);}
readline.createInterface({input:process.stdin}).on('line',async line=>{
  let id;
  try {const req=JSON.parse(line);id=req.id;const result=await dispatch(req.method,req.params??{});process.stdout.write(JSON.stringify({id,result})+'\n');}
  catch(error){process.stdout.write(JSON.stringify({id,error:error.message})+'\n');}
}).on('close',shutdown);
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
