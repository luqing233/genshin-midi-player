// Times in returned events already include rendering speed and segment trimming.
export function simulationFrame(view, audioTimeMs, playing) {
  const time = Math.max(0, audioTimeMs);
  const active = new Set();
  let noteIndex = 0;
  let totalNotes = 0;
  for (const event of view.events) {
    const voices = event.voices.slice(0, 8);
    totalNotes += voices.length;
    if (event.timeMs > time) continue;
    noteIndex += voices.length;
    if (!playing) continue;
    for (const voice of voices) {
      if (time < event.timeMs + Math.max(80, voice.durationMs)) active.add(voice.key);
    }
  }
  const sourceTimeMs = Math.min(view.sourceDurationMs, view.startOffsetMs + time * view.speed);
  return { sourceTimeMs, progress: sourceTimeMs / Math.max(1, view.sourceDurationMs),
    activeKeys: [...active], noteIndex, totalNotes };
}
