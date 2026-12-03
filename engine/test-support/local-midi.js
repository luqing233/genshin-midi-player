import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('../test/fixtures/reference/', import.meta.url));
const names = JSON.parse(fs.readFileSync(path.join(reference, 'songs.json'), 'utf8'));
const localDirectory = process.env.MIDI_LIBRARY ||
  fileURLToPath(new URL('../test/fixtures/midi/', import.meta.url));

export function midiPath(name) {
  const local = path.join(localDirectory, name);
  const index = names.indexOf(name);
  if (fs.existsSync(local) || index === -1) return local;
  return path.join(reference, 'inputs', `${index}.mid`);
}

export function hasMidi(name) {
  return fs.existsSync(midiPath(name));
}
