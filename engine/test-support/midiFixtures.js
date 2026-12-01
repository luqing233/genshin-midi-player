function variableLength(value) {
  let buffer = Buffer.from([value & 0x7f]);
  value >>>= 7;
  while (value > 0) {
    buffer = Buffer.from([(value & 0x7f) | 0x80, ...buffer]);
    value >>>= 7;
  }
  return buffer;
}

function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.write(type, 0, "ascii");
  header.writeUInt32BE(data.length, 4);
  return Buffer.concat([header, data]);
}

function track(events) {
  const body = Buffer.concat(events);
  return chunk("MTrk", body);
}

function event(delta, ...bytes) {
  return Buffer.concat([variableLength(delta), Buffer.from(bytes)]);
}

function meta(delta, type, data = Buffer.alloc(0)) {
  return Buffer.concat([
    variableLength(delta),
    Buffer.from([0xff, type]),
    variableLength(data.length),
    data,
  ]);
}

function tempo(delta, microsecondsPerQuarter) {
  const data = Buffer.alloc(3);
  data.writeUIntBE(microsecondsPerQuarter, 0, 3);
  return meta(delta, 0x51, data);
}

function trackName(delta, name) {
  return meta(delta, 0x03, Buffer.from(name, "utf8"));
}

function endOfTrack(delta = 0) {
  return meta(delta, 0x2f);
}

function midiFile({ format = 0, division = 480, tracks }) {
  const header = Buffer.alloc(14);
  header.write("MThd", 0, "ascii");
  header.writeUInt32BE(6, 4);
  header.writeUInt16BE(format, 8);
  header.writeUInt16BE(tracks.length, 10);
  header.writeUInt16BE(division, 12);
  return Buffer.concat([header, ...tracks.map(track)]);
}

export {
  endOfTrack,
  event,
  meta,
  midiFile,
  tempo,
  track,
  trackName,
  variableLength,
};
