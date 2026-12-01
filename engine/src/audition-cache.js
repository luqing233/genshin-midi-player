import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_BYTES = 512 * 1024 * 1024;

export function defaultCacheDir() {
  return path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'GenshinMidiPlayer', 'cache');
}

// Audition renders are disposable: expire old files, then trim oldest-first to
// the byte budget. Files the player still holds fail to unlink and stay until
// the next launch.
export function sweepCache(dir = defaultCacheDir(), {
  now = Date.now(),
  maxAgeMs = MAX_AGE_MS,
  maxBytes = MAX_BYTES,
} = {}) {
  let entries;
  try {
    entries = fs.readdirSync(dir, {withFileTypes: true});
  } catch {
    return {removed: 0, bytes: 0};
  }

  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/\.wav(\.json)?$/i.test(entry.name)) continue;
    try {
      const file = path.join(dir, entry.name);
      const stat = fs.statSync(file);
      files.push({file, size: stat.size, mtimeMs: stat.mtimeMs});
    } catch {}
  }
  files.sort((left, right) => left.mtimeMs - right.mtimeMs);

  let total = files.reduce((sum, item) => sum + item.size, 0);
  let removed = 0;
  let bytes = 0;
  for (const item of files) {
    if (item.mtimeMs >= now - maxAgeMs && total <= maxBytes) break;
    try {
      fs.unlinkSync(item.file);
      total -= item.size;
      bytes += item.size;
      removed += 1;
    } catch {}
  }
  return {removed, bytes};
}
