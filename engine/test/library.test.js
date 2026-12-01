import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {listLibrary, readLibrarySong} from '../src/library.js';

test('library lists MIDI only and rejects traversal', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'midi-library-'));
  try {
    fs.writeFileSync(path.join(root, '曲子.mid'), 'test');
    fs.writeFileSync(path.join(root, '谱.js'), 'ignored');
    assert.deepEqual(listLibrary(root), [{name:'曲子.mid', bytes:4}]);
    assert.equal(readLibrarySong('曲子.mid', root).toString(), 'test');
    for (const name of ['../曲子.mid', '..\\曲子.mid', '谱.js', null]) {
      assert.throws(() => readLibrarySong(name, root));
    }
  } finally { fs.rmSync(root, {recursive:true}); }
});
