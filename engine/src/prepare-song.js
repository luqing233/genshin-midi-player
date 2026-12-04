import { adaptNotesToKeyAndRange } from "./arrangement.js";
import { addHarmony } from "./harmony.js";
import { getInstrument, mapSongToInstrument, mapNoteToInstrument } from "./instruments.js";
import {chooseMusicalMapping} from './musical-mapping.js';
import {arrangeMelody} from './melody-arrangement.js';
import {describeFullScore} from './score-arrangement.js';
import {focusTracks} from './track-focus.js';
import {arrangeReferenceLyre} from './reference-lyre.js';

const DEFAULT_OPTIONS = {
  transpose: 0,
  speed: 1,
  leadIn: 3,
  semitoneMode: "nearest",
  rangeMode: "fold",
  minVelocity: 0,
  startOffsetMs: 0,
  arrangementMode: "direct",
  harmonyMode: "none",
  playbackMode: "sustain",
  inputMethod: "background",
  ignorePercussion: true,
  dryRun: false,
  selectedTracks: null,
};

function clamp(value, min, max, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.min(max, Math.max(min, numeric)) : fallback;
}

export function normalizeOptions(options = {}) {
  const semitoneModes = new Set(["nearest", "lower", "upper", "skip"]);
  const rangeModes = new Set(["fold", "drop"]);
  const arrangementModes = new Set(["direct", "full", "focus", "smart", "exe", "auto", "melody", "reference"]);
  const playbackModes = new Set(["sustain", "score", "tap"]);
  const harmonyModes = new Set([
    "none",
    "octave",
    "fifth",
    "third",
    "thirdOctave",
    "fourthOctave",
    "fifthOctave",
    "ninthOctave",
    "power",
  ]);
  const inputMethods = new Set(["background", "scancode", "virtual"]);
  const selectedTracks = Array.isArray(options.selectedTracks)
    ? [...new Set(options.selectedTracks.map(Number).filter(Number.isInteger))]
    : null;

  return {
    ...DEFAULT_OPTIONS,
    cleanArtifacts: options.cleanArtifacts ?? !['full','focus'].includes(options.arrangementMode),
    transpose: Math.round(clamp(options.transpose, -24, 24, 0)),
    speed: clamp(options.speed, 0.5, 2.5, 1),
    leadIn: clamp(options.leadIn, 0, 15, 3),
    semitoneMode: semitoneModes.has(options.semitoneMode)
      ? options.semitoneMode
      : DEFAULT_OPTIONS.semitoneMode,
    rangeMode: rangeModes.has(options.rangeMode)
      ? options.rangeMode
      : DEFAULT_OPTIONS.rangeMode,
    minVelocity: Math.round(clamp(options.minVelocity, 0, 127, 0)),
    startOffsetMs: Math.round(clamp(options.startOffsetMs, 0, 24 * 60 * 60 * 1000, 0)),
    arrangementMode: arrangementModes.has(options.arrangementMode)
      ? options.arrangementMode
      : DEFAULT_OPTIONS.arrangementMode,
    harmonyMode: harmonyModes.has(options.harmonyMode)
      ? options.harmonyMode
      : DEFAULT_OPTIONS.harmonyMode,
    playbackMode: playbackModes.has(options.playbackMode)
      ? options.playbackMode
      : DEFAULT_OPTIONS.playbackMode,
    inputMethod: inputMethods.has(options.inputMethod)
      ? options.inputMethod
      : DEFAULT_OPTIONS.inputMethod,
    ignorePercussion: options.ignorePercussion !== false,
    dryRun: options.dryRun === true,
    selectedTracks,
  };
}

function arrangeScore(song, options, normalized) {
  // Only the trumpet keeps sounding while a key is held; plucked instruments
  // play a fixed pluck, so they tap each key briefly instead of holding it.
  if(options.instrumentId==='trumpet')normalized.playbackMode='sustain';
  else normalized.playbackMode='tap';
  const instrument = getInstrument(options.instrumentId);
  if(normalized.arrangementMode==='reference' && instrument.id!=='windsong-lyre') throw new Error('脚本执行器复刻目前仅支持风物之诗琴。');
  const referenceBase=['windsong-lyre','trumpet'].includes(instrument.id) && ['full','focus','reference'].includes(normalized.arrangementMode);
  if(referenceBase) {
    Object.assign(normalized,{cleanArtifacts:false,transpose:0,minVelocity:0,harmonyMode:'none',ignorePercussion:true});
  }
  const selectedTracks = normalized.selectedTracks;
  const selectedNotes = song.notes.filter((note) => {
    if (selectedTracks && !selectedTracks.includes(note.track)) return false;
    if (normalized.ignorePercussion && note.channel === 9) return false;
    return true;
  });
  const sourceNotes=selectedNotes.filter(note=>!normalized.cleanArtifacts || !(note.durationMs<25 && note.velocity<=40));
  const artifactsRemoved=selectedNotes.length-sourceNotes.length;
  const adapted =
    referenceBase
      ? arrangeReferenceLyre(sourceNotes, normalized.arrangementMode, {keyCount:instrument.id==='trumpet'?14:21,sustain:instrument.id==='trumpet'})
      : normalized.arrangementMode === 'focus'
      ? focusTracks(sourceNotes,note=>mapNoteToInstrument(note,instrument,normalized).outputMidi)
      : normalized.arrangementMode === 'full'
      ? {notes: sourceNotes, arrangement: describeFullScore(sourceNotes, instrument, normalized.transpose)}
      : normalized.arrangementMode === 'melody'
      ? arrangeMelody(sourceNotes,instrument,normalized)
      : normalized.arrangementMode === 'auto'
      ? chooseMusicalMapping(sourceNotes,instrument,normalized)
      : normalized.arrangementMode === "exe"
      ? { notes: sourceNotes, arrangement: { mode: "exe" } }
      : adaptNotesToKeyAndRange(sourceNotes, instrument, normalized);
  const mapped = mapSongToInstrument(
    adapted.notes,
    instrument,
    normalized.arrangementMode === 'melody'
      ? {...normalized,transpose:0,rangeMode:'drop'}
      : normalized.arrangementMode === "exe"
      ? { ...normalized, semitoneMode: "lower", rangeMode: "fold" }
      : normalized,
  );
  if(normalized.arrangementMode==='melody')mapped.stats.snapped=adapted.arrangement.snapped??0;
  if(referenceBase) {
    mapped.stats.snapped=adapted.arrangement.snapped??0;
    mapped.stats.folded=adapted.arrangement.folded??0;
  }
  if (adapted.arrangement?.selectedMode === 'layered') {
    let snapped=0, folded=0;
    for(const n of mapped.notes) {
      const delta=n.outputMidi-(n.originalMidi+adapted.arrangement.totalShiftSemitones+normalized.transpose);
      const pc=((delta%12)+12)%12;
      n.snapped=pc!==0;
      n.octaveFolded=Math.abs(delta)>1;
      snapped+=Number(n.snapped);folded+=Number(n.octaveFolded);
    }
    mapped.stats.snapped=snapped;mapped.stats.folded=folded;
    mapped.stats.arrangementOmitted=adapted.arrangement.omittedNotes;
  }
  const harmonized = addHarmony(mapped.notes, instrument, normalized.harmonyMode);
  return {
    instrument,
    arrangement: adapted.arrangement,
    options: normalized,
    notes: harmonized.notes,
    stats: {
      ...mapped.stats,
      artifactsRemoved,
      harmonyNotes: harmonized.added,
      source: sourceNotes.length,
      tracks: selectedTracks?.length ?? song.tracks.length,
    },
  };
}

function sliceScore(score, durationMs, requestedOffset, speed) {
  const startOffsetMs = Math.min(
    durationMs,
    Math.max(0, requestedOffset),
  );
  const referenceBase = score.arrangement?.baseMode === 'reference';
  const playbackNotes = [];

  for (const note of score.notes) {
    const noteEndMs = note.startMs + note.durationMs;
    if (noteEndMs <= startOffsetMs && !(referenceBase && note.startMs===startOffsetMs)) continue;
    if (note.startMs < startOffsetMs) {
      playbackNotes.push({
        ...note,
        startMs: 0,
        durationMs: noteEndMs - startOffsetMs,
      });
    } else {
      playbackNotes.push({
        ...note,
        startMs: note.startMs - startOffsetMs,
      });
    }
  }

  return {
    instrument:score.instrument, arrangement:score.arrangement, stats:score.stats,
    options:{...score.options,speed,startOffsetMs}, notes:playbackNotes,
    segment:{startOffsetMs,playable:playbackNotes.length,skipped:score.notes.length-playbackNotes.length}
  };
}

export function prepareMappedSong(song, options = {}) {
  const normalized=normalizeOptions(options);
  return sliceScore(arrangeScore(song,options,normalized),song.durationMs,normalized.startOffsetMs,normalized.speed);
}

// Keep only the current song and its two most recent arrangements (focus + full).
export class SongPreparationCache {
  #song;
  #scores=new Map();

  prepare(song, options, {cachedOnly=false}={}) {
    if(this.#song!==song) {
      this.#scores.clear();
      this.#song=song;
    }
    const normalized=normalizeOptions(options);
    const {speed,startOffsetMs,...arrangementOptions}=normalized;
    const key=JSON.stringify([options.instrumentId,arrangementOptions]);
    let score=this.#scores.get(key);
    if(!score) {
      if(cachedOnly)return null;
      score=arrangeScore(song,options,normalized);
      if(this.#scores.size>=2)this.#scores.delete(this.#scores.keys().next().value);
    }
    this.#scores.delete(key);
    this.#scores.set(key,score);
    return sliceScore(score,song.durationMs,startOffsetMs,speed);
  }
}
