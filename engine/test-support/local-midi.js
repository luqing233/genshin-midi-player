import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const fallback = fileURLToPath(new URL('../test/fixtures/midi/', import.meta.url));

// Song-level comparisons need local MIDI files that are not redistributed.
// Point MIDI_LIBRARY at a folder of .mid files to enable them.
export const midiDir = process.env.MIDI_LIBRARY || fallback;
export function midiPath(name) { return path.join(midiDir, name); }
export function hasMidi(name) { return fs.existsSync(midiPath(name)); }
