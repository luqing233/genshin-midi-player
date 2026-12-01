export function createDemoSong(songId = "demo") {
  const beat = 430;
  const melody = [
    [60, 0],
    [60, 1],
    [67, 2],
    [67, 3],
    [69, 4],
    [69, 5],
    [67, 6],
    [65, 8],
    [65, 9],
    [64, 10],
    [64, 11],
    [62, 12],
    [62, 13],
    [60, 14],
    [67, 16],
    [67, 17],
    [65, 18],
    [65, 19],
    [64, 20],
    [64, 21],
    [62, 22],
    [67, 24],
    [67, 25],
    [65, 26],
    [65, 27],
    [64, 28],
    [64, 29],
    [62, 30],
    [60, 32],
    [60, 33],
    [67, 34],
    [67, 35],
    [69, 36],
    [69, 37],
    [67, 38],
    [65, 40],
    [65, 41],
    [64, 42],
    [64, 43],
    [62, 44],
    [62, 45],
    [60, 46],
  ];
  const bass = [
    [48, 0],
    [55, 2],
    [53, 4],
    [48, 6],
    [53, 8],
    [48, 10],
    [55, 12],
    [48, 14],
  ];
  const notes = [];

  for (const [midi, beatIndex] of melody) {
    notes.push({
      midi,
      channel: 0,
      track: 0,
      velocity: 94,
      startMs: beatIndex * beat,
      durationMs: beat * 0.82,
      startTick: beatIndex * 480,
      endTick: beatIndex * 480 + 394,
    });
  }

  for (let repeat = 0; repeat < 3; repeat += 1) {
    for (const [midi, beatIndex] of bass) {
      const absoluteBeat = beatIndex + repeat * 16;
      notes.push({
        midi,
        channel: 1,
        track: 1,
        velocity: 68,
        startMs: absoluteBeat * beat,
        durationMs: beat * 1.4,
        startTick: absoluteBeat * 480,
        endTick: absoluteBeat * 480 + 672,
      });
    }
  }

  notes.sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
  const lastEnd = Math.max(...notes.map((note) => note.startMs + note.durationMs));

  return {
    id: songId,
    name: "小星星练习曲.mid",
    format: 1,
    ppq: 480,
    trackCount: 2,
    declaredTrackCount: 2,
    durationMs: Math.round(lastEnd),
    noteCount: notes.length,
    tracks: [
      {
        index: 0,
        name: "主旋律",
        noteCount: melody.length,
        channels: [0],
        hasPercussion: false,
      },
      {
        index: 1,
        name: "低音",
        noteCount: bass.length * 3,
        channels: [1],
        hasPercussion: false,
      },
    ],
    notes,
  };
}
