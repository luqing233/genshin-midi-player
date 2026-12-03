import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const midi = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'engine/test/fixtures/reference/inputs/4.mid');
const child = spawn(process.execPath, ['engine/src/desktop-rpc.js'], {
  cwd: root,
  env: {...process.env, NO_INPUT: '1', LOCALAPPDATA: path.join(root, 'artifacts/rpc-check')},
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'inherit'],
});
const closed = once(child, 'close');
const responses = readline.createInterface({input: child.stdout})[Symbol.asyncIterator]();
let sequence = 0;

async function call(method, params = {}) {
  const id = ++sequence;
  child.stdin.write(JSON.stringify({id, method, params}) + '\n');
  const {value, done} = await responses.next();
  assert.ok(!done, `Engine stopped while handling ${method}`);
  const reply = JSON.parse(value);
  assert.equal(reply.id, id);
  if (reply.error) throw new Error(reply.error);
  return reply.result;
}

const timer = setTimeout(() => child.kill(), 120000);
try {
  const init = await call('init');
  assert.equal(init.offline, true);
  assert.equal(init.instruments.length, 4);
  const song = await call('load', {path: midi});
  assert.ok(song.notes.length);
  const options = {songId: song.id, instrumentId: 'windsong-lyre', arrangementMode: 'focus'};
  const preview = await call('preview', options);
  assert.ok(preview.notes.length);
  assert.ok(preview.displayNotes.length >= preview.notes.length);
  for (const method of ['play', 'resume', 'seek', 'restart']) {
    await assert.rejects(call(method, options), /禁止/);
  }
  const wave = await call('simulate', options);
  assert.equal(fs.readFileSync(wave.path).toString('ascii', 0, 4), 'RIFF');
  await call('shutdown');
} finally {
  child.stdin.end();
  try {
    const [code] = await closed;
    assert.equal(code, 0, 'Engine terminated unsuccessfully');
  } finally {
    clearTimeout(timer);
  }
}
console.log('RPC load, preview, sample rendering, offline input guard and shutdown passed.');
