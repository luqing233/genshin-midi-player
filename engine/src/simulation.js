import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import { prepareMappedSong } from "./prepare-song.js";
import { buildScoreTimeline, buildNoteTimeline } from "./playback-timeline.js";
import {readWav, findAudibleStart, writeWav} from './audio/wav.js';
import {renderWindSimulation} from './wind-simulation.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Freeze the verified bank, rather than accidentally using a later failed calibration.
export const sampleRoot = path.join(root, '../assets/lyre');
let cachedBank;
export function loadSampleBank() {
  if (cachedBank) return cachedBank;
  const manifest = JSON.parse(fs.readFileSync(path.join(sampleRoot, 'report.json'), 'utf8'));
  if (manifest.state !== 'captured' || manifest.samples.length !== 21) throw new Error('完整的 21 键音色库不可用。');
  const bank = new Map();
  for (const item of manifest.samples) {
    const wav = readWav(path.join(sampleRoot, item.file));
    if (item.nearSilent || wav.sampleRate !== 48000) throw new Error(`音色 ${item.key} 无效。`);
    const onset = findAudibleStart(wav.channels);
    const count=Math.min(12000,wav.frames-onset);
    let energy=0;
    for(let i=0;i<count;i++) energy+=wav.channels[0][onset+i]**2;
    bank.set(item.key, {...wav, onset,attackRms:Math.sqrt(energy/Math.max(1,count))});
  }
  const levels=[...bank.values()].map(s=>s.attackRms).sort((a,b)=>a-b);
  const target=levels[Math.floor(levels.length/2)];
  for(const sample of bank.values()) sample.balanceGain=Math.max(0.5,Math.min(2,Math.sqrt(target/Math.max(sample.attackRms,1e-6))));
  cachedBank = bank;
  return bank;
}

export function simulationEvents(prepared) {
  const score = prepared.options.playbackMode === 'score';
  const timeline = score ? buildScoreTimeline(prepared.notes, prepared.options.speed)
    : buildNoteTimeline(prepared.notes, prepared.options.speed);
  const details=new Map();
  for(const note of prepared.notes) {
    const t=score ? Math.round(note.startMs/prepared.options.speed/10)*10 : Math.round(note.startMs/prepared.options.speed);
    const id=`${t}:${note.key}`, previous=details.get(id);
    details.set(id,{velocity:Math.max(previous?.velocity??0,note.velocity??80),
      durationMs:Math.max(previous?.durationMs??0,note.durationMs/prepared.options.speed)});
  }
  return timeline.map(event => {
    const keys=score ? event.keys : event.onKeys;
    return {timeMs:event.timeMs, keys,voices:keys.map(key=>({key,...details.get(`${event.timeMs}:${key}`)}))};
  }).filter(e=>e.keys.length);
}

export function renderSimulation(song, options, outputPath, prepared = null) {
  if(options.instrumentId==='trumpet')return renderWindSimulation(song,options,outputPath,prepared);
  if (options.instrumentId !== 'windsong-lyre') throw new Error('当前实测音色仅支持风物之诗琴和小号。');
  prepared ??= prepareMappedSong(song, options);
  const expressive=options.simulationMode !== 'raw' && prepared.arrangement?.baseMode !== 'reference';
  // Retained only for reproducible A/B studies; the UI uses expressive mode.
  const legacyShortRelease=options.simulationMode==='legacy-short-release';
  const events = simulationEvents(prepared);
  if (!events.length) throw new Error('当前音轨和起点没有可试听的音符。');
  if (events.length>50000 || events.at(-1).timeMs>600000) throw new Error('单次试听最多 10 分钟、50000 个起音事件，请调整起点或音轨。');
  const bank = loadSampleBank();
  const rate = 48000;
  const maxTail = Math.max(...[...bank.values()].map(s=>(s.frames-s.onset)/rate));
  const sourceEnd=prepared.notes.reduce((end,n)=>Math.max(end,(n.startMs+n.durationMs)/prepared.options.speed),0);
  const frames = Math.ceil(Math.max(events.at(-1).timeMs/1000+maxTail,Math.min(sourceEnd/1000+0.25,615))*rate);
  const channels = [new Float32Array(frames),new Float32Array(frames)];
  let triggered = 0;
  // Expressive audition is intentionally separate from raw game-sample comparison.
  // Do not loop a pluck to fabricate sustain: long notes decay naturally and keep their score duration.
  for (const event of events) {
    for (const voice of event.voices) {
      const key=voice.key;
      const sample = bank.get(key);
      if (!sample) throw new Error(`缺少 ${key} 的音色。`);
      const offset = Math.round(event.timeMs/1000*rate);
      const requested=legacyShortRelease ? Math.round((Math.max(80,voice.durationMs)+180)/1000*rate) : Infinity;
      const length = Math.min(sample.frames-sample.onset,frames-offset,requested);
      // MIDI note-off does not truncate a recorded pluck. Let each triggered
      // sample ring independently; only de-click the final 10 ms of the file.
      const fade = Math.min(legacyShortRelease?8640:480,Math.floor(length/2));
      const voiceGain=expressive ? sample.balanceGain*(0.2+0.8*Math.min(1,voice.velocity/100)) : 1;
      for (let i=0;i<length;i++) {
        const gain = voiceGain*(i>=length-fade ? (length-i)/fade : 1);
        for(let ch=0;ch<2;ch++) channels[ch][offset+i] += sample.channels[Math.min(ch,sample.channels.length-1)][sample.onset+i]*gain;
      }
      triggered++;
    }
  }
  let peak=0;
  for(const channel of channels) for(const value of channel) peak=Math.max(peak,Math.abs(value));
  const gain=peak>0 ? Math.min(expressive?4:1,0.95/peak) : 1;
  if(gain!==1) for(const channel of channels) for(let i=0;i<channel.length;i++) channel[i]*=gain;
  const wav=writeWav(outputPath,channels,rate);
  const result={...wav,durationMs:frames/rate*1000,triggeredSamples:triggered,events,
    stats:prepared.stats,arrangement:prepared.arrangement,options:prepared.options,
    peakBeforeNormalization:peak,gain,sampleBank:'20261130-232155',
    simulationMode:legacyShortRelease?'legacy-short-release':expressive?'expressive':'raw',
    envelopeModel:legacyShortRelease?'midi-duration-plus-180ms':'recorded-natural-tail',
    model:legacyShortRelease?'历史对照：按 MIDI 时值截短琴音并释放180ms。':expressive?'实录自然尾音：保持原有力度及音量平衡，MIDI 结束不截断琴音；仅采样文件末端10ms防爆音。重复音独立叠加，游戏复音行为尚未实测。':'原始采样对照：固定力度、自然尾音；游戏复音和长按行为尚未实测建模。'};
  fs.writeFileSync(`${outputPath}.json`,JSON.stringify(result,null,2));
  return result;
}
