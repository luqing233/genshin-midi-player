const MIN_HOLD_MS = 45;

export function buildNoteTimeline(notes, speed, minimumHoldMs = MIN_HOLD_MS) {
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
    const endMs = Math.max(startMs + minimumHoldMs, scaledEndMs);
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

