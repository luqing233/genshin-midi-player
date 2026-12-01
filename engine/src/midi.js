const DEFAULT_TEMPO = 500_000;

export class MidiParseError extends Error {
  constructor(message) {
    super(message);
    this.name = "MidiParseError";
  }
}

function readAscii(bytes, offset, length) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function assertAvailable(offset, length, total, context) {
  if (offset + length > total) {
    throw new MidiParseError(`Unexpected end of MIDI data while reading ${context}.`);
  }
}

function readUint32(bytes, offset) {
  assertAvailable(offset, 4, bytes.length, "a 32-bit integer");
  return (
    (bytes[offset] * 0x1000000 +
      (bytes[offset + 1] << 16) +
      (bytes[offset + 2] << 8) +
      bytes[offset + 3]) >>>
    0
  );
}

function readUint16(bytes, offset) {
  assertAvailable(offset, 2, bytes.length, "a 16-bit integer");
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readVariableLength(bytes, state, end) {
  let value = 0;
  for (let count = 0; count < 4; count += 1) {
    if (state.offset >= end) {
      throw new MidiParseError("Unexpected end of track while reading a variable-length value.");
    }
    const byte = bytes[state.offset++];
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  throw new MidiParseError("Invalid variable-length value in MIDI track.");
}

function readChunkHeader(bytes, offset) {
  assertAvailable(offset, 8, bytes.length, "a MIDI chunk header");
  const type = readAscii(bytes, offset, 4);
  const length = readUint32(bytes, offset + 4);
  assertAvailable(offset + 8, length, bytes.length, `${type} chunk`);
  return { type, length, dataOffset: offset + 8 };
}

function parseTrack(bytes, chunk, trackIndex) {
  const end = chunk.dataOffset + chunk.length;
  const state = { offset: chunk.dataOffset };
  const notes = [];
  const tempoEvents = [];
  const openNotes = new Map();
  const channels = new Set();
  let tick = 0;
  let runningStatus = null;
  let name = `Track ${trackIndex + 1}`;
  let lastTick = 0;

  const closeNote = (channel, midi, endTick) => {
    const stackKey = `${channel}:${midi}`;
    const stack = openNotes.get(stackKey);
    if (!stack || stack.length === 0) return;
    const note = stack.shift();
    if (stack.length === 0) openNotes.delete(stackKey);
    notes.push({
      midi,
      channel,
      track: trackIndex,
      velocity: note.velocity,
      startTick: note.startTick,
      endTick: Math.max(endTick, note.startTick + 1),
    });
  };

  while (state.offset < end) {
    const delta = readVariableLength(bytes, state, end);
    tick += delta;
    lastTick = Math.max(lastTick, tick);

    if (state.offset >= end) break;
    let status = bytes[state.offset++];
    let firstData = null;

    if (status < 0x80) {
      if (runningStatus === null) {
        throw new MidiParseError(
          `Track ${trackIndex + 1} uses running status before any status byte.`,
        );
      }
      firstData = status;
      status = runningStatus;
    } else if (status < 0xf0) {
      runningStatus = status;
    }

    if (status === 0xff) {
      if (state.offset >= end) throw new MidiParseError("Missing MIDI meta event type.");
      const type = bytes[state.offset++];
      const length = readVariableLength(bytes, state, end);
      assertAvailable(state.offset, length, end, "a MIDI meta event");
      const dataOffset = state.offset;
      state.offset += length;

      if (type === 0x03 && length > 0) {
        const rawName = bytes.subarray(dataOffset, dataOffset + length);
        if (![...rawName].includes(0)) {
          const decoded = new TextDecoder("utf-8", { fatal: false }).decode(rawName).trim();
          if (decoded) name = decoded;
        }
      } else if (type === 0x51 && length === 3) {
        const microseconds = (bytes[dataOffset] << 16) | (bytes[dataOffset + 1] << 8) | bytes[dataOffset + 2];
        if (microseconds > 0) {
          tempoEvents.push({
            tick,
            microseconds,
            track: trackIndex,
            order: tempoEvents.length,
          });
        }
      }
      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      const length = readVariableLength(bytes, state, end);
      assertAvailable(state.offset, length, end, "a SysEx event");
      state.offset += length;
      continue;
    }

    if (status < 0x80) {
      throw new MidiParseError(`Unsupported MIDI status 0x${status.toString(16)}.`);
    }

    const command = status & 0xf0;
    const channel = status & 0x0f;
    channels.add(channel);
    if (firstData === null) {
      assertAvailable(state.offset, 1, end, "a MIDI data byte");
    }
    const data1 = firstData ?? bytes[state.offset++];
    let data2 = 0;
    if (command !== 0xc0 && command !== 0xd0) {
      assertAvailable(state.offset, 1, end, "a MIDI data byte");
      data2 = bytes[state.offset++];
    }

    if (command === 0x90 && data2 > 0) {
      const stackKey = `${channel}:${data1}`;
      const stack = openNotes.get(stackKey) ?? [];
      stack.push({ startTick: tick, velocity: data2 });
      openNotes.set(stackKey, stack);
    } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
      closeNote(channel, data1, tick);
    }
  }

  for (const [stackKey, stack] of openNotes) {
    const [channel, midi] = stackKey.split(":").map(Number);
    for (const note of stack) {
      notes.push({
        midi,
        channel,
        track: trackIndex,
        velocity: note.velocity,
        startTick: note.startTick,
        endTick: Math.max(lastTick, note.startTick + 1),
      });
    }
  }

  return {
    index: trackIndex,
    name,
    notes,
    tempoEvents,
    channels: [...channels].sort((a, b) => a - b),
    endTick: lastTick,
  };
}

function buildTempoMap(tempoEvents, ppq) {
  const sorted = [...tempoEvents].sort(
    (a, b) => a.tick - b.tick || a.track - b.track || a.order - b.order,
  );
  const changes = [];
  let elapsedMs = 0;
  let tick = 0;
  let tempo = DEFAULT_TEMPO;

  for (const event of sorted) {
    if (event.tick < tick) continue;
    elapsedMs += ((event.tick - tick) * tempo) / ppq / 1000;
    tick = event.tick;
    tempo = event.microseconds;
    if (changes.at(-1)?.tick === tick) {
      changes[changes.length - 1] = {
        tick,
        milliseconds: elapsedMs,
        tempo,
      };
    } else {
      changes.push({ tick, milliseconds: elapsedMs, tempo });
    }
  }

  return (targetTick) => {
    let current = { tick: 0, milliseconds: 0, tempo: DEFAULT_TEMPO };
    for (const change of changes) {
      if (change.tick > targetTick) break;
      current = change;
    }
    return current.milliseconds + ((targetTick - current.tick) * current.tempo) / ppq / 1000;
  };
}

export function parseMidi(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 14) {
    throw new MidiParseError("The file is too small to be a MIDI file.");
  }
  if (readAscii(bytes, 0, 4) !== "MThd") {
    throw new MidiParseError("Missing MIDI header. The file must start with MThd.");
  }

  const headerLength = readUint32(bytes, 4);
  if (headerLength < 6) {
    throw new MidiParseError("Invalid MIDI header length.");
  }
  assertAvailable(8, headerLength, bytes.length, "the MIDI header");

  const format = readUint16(bytes, 8);
  const declaredTrackCount = readUint16(bytes, 10);
  const division = readUint16(bytes, 12);
  if (format < 0 || format > 2) {
    throw new MidiParseError(`Unsupported MIDI format ${format}.`);
  }
  if ((division & 0x8000) !== 0) {
    throw new MidiParseError("SMPTE-timed MIDI files are not supported.");
  }
  if (division === 0) {
    throw new MidiParseError("MIDI timing division cannot be zero.");
  }

  let offset = 8 + headerLength;
  const tracks = [];
  while (offset + 8 <= bytes.length && tracks.length < declaredTrackCount) {
    const chunk = readChunkHeader(bytes, offset);
    offset = chunk.dataOffset + chunk.length;
    if (chunk.type === "MTrk") {
      tracks.push(parseTrack(bytes, chunk, tracks.length));
    }
  }

  if (tracks.length === 0) {
    throw new MidiParseError("No MIDI tracks were found.");
  }

  const tempoEvents = tracks.flatMap((track) => track.tempoEvents);
  const tickToMilliseconds = buildTempoMap(tempoEvents, division);
  // Match pretty_midi's seconds-per-tick arithmetic for converter compatibility.
  const referenceTempos = tracks[0].tempoEvents.slice().sort((a,b)=>a.tick-b.tick||a.order-b.order);
  const referenceClock = [{tick:0,seconds:0,scale:0.5/division}];
  for(const event of referenceTempos) {
    const previous=referenceClock.at(-1);
    const scale=event.microseconds*1e-6/division;
    if(scale===previous.scale) continue;
    referenceClock.push({tick:event.tick,seconds:previous.seconds+(event.tick-previous.tick)*previous.scale,scale});
  }
  const referenceSeconds=tick=>{
    let entry=referenceClock[0];
    for(const item of referenceClock) {if(item.tick>tick)break;entry=item;}
    return entry.seconds+(tick-entry.tick)*entry.scale;
  };
  const notes = tracks
    .flatMap((track) =>
      track.notes.map((note) => ({
        midi: note.midi,
        channel: note.channel,
        track: note.track,
        velocity: note.velocity,
        startMs: Math.round(tickToMilliseconds(note.startTick)),
        referenceStartSeconds: referenceSeconds(note.startTick),
        durationMs: Math.max(
          1,
          Math.round(tickToMilliseconds(note.endTick) - tickToMilliseconds(note.startTick)),
        ),
        startTick: note.startTick,
        endTick: note.endTick,
      })),
    )
    .sort((a, b) => a.startMs - b.startMs || a.midi - b.midi || a.track - b.track);

  const endTick = Math.max(...tracks.map((track) => track.endTick), 0);
  const durationMs = Math.round(tickToMilliseconds(endTick));
  const trackSummaries = tracks.map((track) => ({
    index: track.index,
    name: track.name,
    noteCount: track.notes.length,
    channels: track.channels,
    hasPercussion: track.channels.includes(9),
  }));

  return {
    format,
    ppq: division,
    trackCount: tracks.length,
    declaredTrackCount,
    durationMs,
    noteCount: notes.length,
    tracks: trackSummaries,
    notes,
  };
}
