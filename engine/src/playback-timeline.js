const MIN_HOLD_MS = 45;
// Plucked instruments ignore key hold length in game, so a click only needs
// enough separation for the game to register key-down and key-up frames.
export const TAP_HOLD_MS = 60;

export function buildNoteTimeline(notes, speed, minimumHoldMs = MIN_HOLD_MS, maximumHoldMs = Infinity) {
  const eventMap = new Map();

  const addEvent = (timeMs, type, key) => {
    let event = eventMap.get(timeMs);
    if (!event) {
      event = { onCounts: new Map(), offCounts: new Map() };
      eventMap.set(timeMs, event);
    }
    const counts = type === "on" ? event.onCounts : event.offCounts;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };

  for (const note of notes) {
    const startMs = Math.max(0, Math.round(note.startMs / speed));
    const scaledEndMs = Math.round((note.startMs + note.durationMs) / speed);
    const endMs = Math.max(
      startMs + minimumHoldMs,
      Math.min(scaledEndMs, startMs + maximumHoldMs),
    );
    addEvent(startMs, "on", note.key);
    addEvent(endMs, "off", note.key);
  }

  return [...eventMap.entries()]
    .sort(([left], [right]) => left - right)
    .map(([timeMs, event]) => ({
      timeMs,
      onKeys: [...event.onCounts.keys()],
      offKeys: [...event.offCounts.keys()],
      onCounts: event.onCounts,
      offCounts: event.offCounts,
      onNoteCount: [...event.onCounts.values()].reduce((sum, count) => sum + count, 0),
    }));
}

export function buildScoreTimeline(notes, speed, groupWindowMs = 10) {
  const groups = new Map();
  for (const note of notes) {
    const timeMs = Math.round(note.startMs / speed / groupWindowMs) * groupWindowMs;
    const group = groups.get(timeMs) ?? {
      timeMs,
      keys: new Set(),
      noteCount: 0,
      finalHoldMs: MIN_HOLD_MS,
    };
    group.keys.add(note.key);
    group.noteCount += 1;
    group.finalHoldMs = Math.max(group.finalHoldMs, note.durationMs / speed);
    groups.set(timeMs, group);
  }

  const timeline = [...groups.values()]
    .sort((left, right) => left.timeMs - right.timeMs)
    .map((group) => ({
      timeMs: group.timeMs,
      keys: [...group.keys],
      noteCount: group.noteCount,
    }));

  const finalGroup = [...groups.values()].sort((left, right) => right.timeMs - left.timeMs)[0];
  if (finalGroup) {
    timeline.push({
      timeMs: finalGroup.timeMs + Math.max(MIN_HOLD_MS, Math.min(2000, finalGroup.finalHoldMs)),
      keys: [],
      noteCount: 0,
    });
  }
  return timeline;
}

// Tap playback caps every key hold, but the timeline still spans the whole
// song: the trailing event keeps progress, pause and seek aligned with the
// score even though the last key is released right after its onset.
export function buildTapTimeline(notes, speed, tapHoldMs = TAP_HOLD_MS) {
  const timeline = buildNoteTimeline(notes, speed, MIN_HOLD_MS, tapHoldMs);
  const endMs = notes.reduce(
    (end, note) => Math.max(end, Math.round((note.startMs + note.durationMs) / speed)),
    0,
  );
  const last = timeline.at(-1);
  if (!last || endMs > last.timeMs) {
    timeline.push({
      timeMs: Math.max(endMs, last?.timeMs ?? 0),
      onKeys: [],
      offKeys: [],
      onCounts: new Map(),
      offCounts: new Map(),
      onNoteCount: 0,
    });
  }
  return timeline;
}

