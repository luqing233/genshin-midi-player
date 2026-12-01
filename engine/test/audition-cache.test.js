import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {sweepCache} from '../src/audition-cache.js';

function tempCache() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'audition-cache-'));
}

function write(file, bytes, mtimeMs) {
  fs.writeFileSync(file, Buffer.alloc(bytes, 1));
  fs.utimesSync(file, new Date(mtimeMs), new Date(mtimeMs));
}

test('sweep removes expired and budget-overflow audition files oldest first', () => {
  const dir = tempCache();
  try {
    const now = Date.now();
    const fresh = path.join(dir, 'fresh.wav');
    const freshJson = path.join(dir, 'fresh.wav.json');
    const stale = path.join(dir, 'stale.wav');
    const bigOld = path.join(dir, 'big-old.wav');
    const bigNew = path.join(dir, 'big-new.wav');
    write(fresh, 100, now - 1000);
    write(freshJson, 10, now - 1000);
    write(stale, 100, now - 25 * 60 * 60 * 1000);
    write(bigOld, 400, now - 60 * 1000);
    write(bigNew, 400, now - 30 * 1000);

    const result = sweepCache(dir, {now, maxBytes: 550});

    assert.equal(result.removed, 2);
    assert.equal(result.bytes, 500);
    assert.ok(!fs.existsSync(stale));
    assert.ok(!fs.existsSync(bigOld));
    assert.ok(fs.existsSync(bigNew));
    assert.ok(fs.existsSync(fresh));
    assert.ok(fs.existsSync(freshJson));
  } finally { fs.rmSync(dir, {recursive: true}); }
});

test('sweep keeps everything within age and budget and ignores unrelated files', () => {
  const dir = tempCache();
  try {
    const now = Date.now();
    write(path.join(dir, 'song.wav'), 100, now - 1000);
    write(path.join(dir, 'keep.txt'), 100, now - 25 * 60 * 60 * 1000);
    assert.deepEqual(sweepCache(dir, {now}), {removed: 0, bytes: 0});
    assert.ok(fs.existsSync(path.join(dir, 'song.wav')));
    assert.ok(fs.existsSync(path.join(dir, 'keep.txt')));
  } finally { fs.rmSync(dir, {recursive: true}); }
});

test('sweep tolerates a missing cache directory', () => {
  const dir = path.join(tempCache(), 'nested');
  assert.deepEqual(sweepCache(dir), {removed: 0, bytes: 0});
});
