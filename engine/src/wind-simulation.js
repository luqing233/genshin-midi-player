import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import { prepareMappedSong } from "./prepare-song.js";
import { buildNoteTimeline } from "./playback-timeline.js";
import {readWav,writeWav} from './audio/wav.js';
import {renderWindVoice} from './wind-envelope.js';
import {getInstrument} from './instruments.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

export function windEvents(prepared) {
  const events=[],active=new Map(),counts=new Map();
  for(const frame of buildNoteTimeline(prepared.notes,prepared.options.speed)) {
    for(const [key,count] of frame.offCounts) {
      const left=Math.max(0,(counts.get(key)??0)-count);counts.set(key,left);
      if(!left&&active.has(key)) {active.get(key).durationMs=frame.timeMs-active.get(key).timeMs;active.delete(key);}
    }
    for(const [key,count] of frame.onCounts) {
      if(active.has(key))active.get(key).durationMs=frame.timeMs-active.get(key).timeMs;
      counts.set(key,(counts.get(key)??0)+count);
      const voice={key,timeMs:frame.timeMs,durationMs:0};events.push(voice);active.set(key,voice);
    }
  }
  return events.filter(e=>e.durationMs>0);
}

export function loadWindBank() {
  const file=path.join(root,'../assets/trumpet/verified.json');
  if(!fs.existsSync(file))throw Error('小号音色尚未完成采样校验，请先运行 sample-wind.bat。');
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  if(manifest.state!=='verified'||manifest.samples.length!==14||manifest.sampleRate!==48000)throw Error('小号音色库不完整或采样率不匹配。');
  const expected=getInstrument('trumpet').assignments;
  if(expected.some(a=>!manifest.samples.some(s=>s.key===a.key&&s.midi===a.midi)))throw Error('小号实测音高与键位配置不一致。');
  const bank=new Map(manifest.samples.map(item=>[item.key,{...readWav(path.join(root,'../assets/trumpet',item.file)),...item}]));
  return {manifest,bank};
}

export function renderWindSimulation(song,options,outputPath,prepared=null) {
  prepared??=prepareMappedSong(song,{...options,playbackMode:'sustain'});
  const voices=windEvents(prepared);
  if(!voices.length)throw Error('当前音轨没有可试听的小号音符。');
  const end=Math.max(...voices.map(v=>v.timeMs+v.durationMs));
  if(end>600000||voices.length>50000)throw Error('单次试听最多 10 分钟、50000 次起音。');
  const {manifest,bank}=loadWindBank(),rate=manifest.sampleRate;
  const tail=Math.max(...[...bank.values()].map(s=>s.releaseEnd-s.release));
  const frames=Math.ceil(end/1000*rate)+tail;
  const channels=[new Float32Array(frames),new Float32Array(frames)];
  for(const voice of voices) {
    const sample=bank.get(voice.key);if(!sample)throw Error(`缺少小号 ${voice.key} 音色`);
    const rendered=renderWindVoice(sample,voice.durationMs/1000*rate),offset=Math.round(voice.timeMs/1000*rate);
    for(let ch=0;ch<2;ch++)for(let i=0;i<rendered[ch%rendered.length].length&&offset+i<frames;i++)channels[ch][offset+i]+=rendered[ch%rendered.length][i];
  }
  let peak=0;for(const ch of channels)for(const x of ch)peak=Math.max(peak,Math.abs(x));
  const gain=peak>.95?.95/peak:1;
  if(gain!==1)for(const ch of channels)for(let i=0;i<ch.length;i++)ch[i]*=gain;
  const events=new Map();
  for(const voice of voices){const event=events.get(voice.timeMs)??{timeMs:voice.timeMs,keys:[],voices:[]};event.keys.push(voice.key);event.voices.push({...voice,velocity:100});events.set(voice.timeMs,event);}
  const result={...writeWav(outputPath,channels,rate),durationMs:frames/rate*1000,triggeredSamples:voices.length,
    events:[...events.values()].sort((a,b)=>a.timeMs-b.timeMs),stats:prepared.stats,arrangement:prepared.arrangement,options:prepared.options,
    sampleBank:manifest.directory,envelopeModel:'recorded-attack-loop-release',peakBeforeNormalization:peak,gain,
    model:'小号实录起音、交叉淡化持续循环、实录松键释放；严格按时值保持按键，速度同时缩放起音与持续时间。'};
  fs.writeFileSync(`${outputPath}.json`,JSON.stringify(result,null,2));return result;
}
