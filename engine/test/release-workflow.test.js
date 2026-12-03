import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const releaseWorkflow = fs.readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const publishWorkflow = fs.readFileSync(new URL('../../.github/workflows/publish-release.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function embeddedNode(workflow) {
  const matches = [...workflow.matchAll(/^( +)node --input-type=module <<'NODE'\n([\s\S]*?)^\1NODE\s*$/gm)];
  assert.equal(matches.length, 1, 'Expected exactly one embedded Node script');
  const [, indent, body] = matches[0];
  const source = body.split('\n').map(line => {
    if (!line.trim()) return '';
    assert.ok(line.startsWith(indent), 'Heredoc must share its YAML indentation');
    return line.slice(indent.length);
  }).filter(line => !/^import .+;\s*$/.test(line)).join('\n');
  return new AsyncFunction('assert', 'fs', 'path', 'createHash', 'execFileSync', 'process', 'console', source);
}

const preflight = embeddedNode(releaseWorkflow);
const publisher = embeddedNode(publishWorkflow);
const version = '1.2.3';
const repo = 'fixture-owner/fixture-repo';
const commit = 'a'.repeat(40);
const runId = '12345';
const artifactId = '67890';
const tag = `v${version}`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function apiError(status) {
  return Object.assign(new Error(`GitHub API failed (${status})`), {
    status: 1, stdout: JSON.stringify({ message: 'Fixture API error', status })
  });
}

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-workflow-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const local = file => {
    assert.equal(typeof file, 'string');
    const relative = path.relative(root, path.resolve(file));
    assert.ok(relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative), 'Fixture IO must stay in the temporary directory');
    return file;
  };
  // Do not expose repository writes, a real process, or child_process to the scripts.
  const scopedFs = Object.fromEntries([
    'readFileSync', 'appendFileSync', 'openSync', 'statSync', 'createReadStream', 'readdirSync'
  ].map(method => [method, (file, ...args) => fs[method](local(file), ...args)]));
  scopedFs.closeSync = fd => fs.closeSync(fd);
  return { root, fs: scopedFs, local };
}

function execute(script, fixture) {
  return script(assert, fixture.fs, path, createHash, fixture.execFileSync,
    { env: fixture.env }, { log: message => fixture.logs.push(message) });
}

function preflightFixture(t) {
  const temp = temporary(t);
  const fixture = {
    ...temp,
    engineVersion: version,
    desktopXml: `<Project><PropertyGroup><Version>${version}</Version></PropertyGroup></Project>`,
    env: { GITHUB_REPOSITORY: repo, GITHUB_OUTPUT: path.join(temp.root, 'output') },
    calls: [], logs: [], responses: new Map()
  };
  fixture.fs = {
    ...temp.fs,
    readFileSync(file, encoding) {
      assert.equal(encoding, 'utf8');
      if (file === 'engine/package.json') return JSON.stringify({ version: fixture.engineVersion });
      if (file === 'desktop/GenshinMidiPlayer.csproj') return fixture.desktopXml;
      throw new Error(`Unexpected preflight read: ${file}`);
    }
  };
  fixture.execFileSync = (command, args, options) => {
    fixture.calls.push({ command, args });
    assert.equal(command, 'gh');
    assert.equal(options.encoding, 'utf8');
    assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe']);
    const endpoint = args[1];
    assert.deepEqual(args, ['api', endpoint]);
    assert.ok([`repos/${repo}/git/ref/tags/v${fixture.engineVersion}`, `repos/${repo}/releases/tags/v${fixture.engineVersion}`].includes(endpoint));
    const response = fixture.responses.get(endpoint) ?? apiError(404);
    if (response instanceof Error) throw response;
    return JSON.stringify(response);
  };
  return fixture;
}

function publisherFixture(t) {
  const temp = temporary(t);
  const base = `GenshinMidiPlayer-${version}-win-x64`;
  const names = [`${base}-Setup.exe`, `${base}-Portable.zip`, 'SHA256SUMS.txt'];
  const files = new Map([
    [names[0], Buffer.from('tiny setup bytes')],
    [names[1], Buffer.from('tiny portable bytes')]
  ]);
  files.set(names[2], Buffer.from(names.slice(0, 2).map(name => `${hash(files.get(name))}  ${name}\n`).join('')));
  const archive = Buffer.from('tiny artifact archive bytes');
  const fixture = {
    ...temp, names, files,
    env: {
      GITHUB_REPOSITORY: repo, GITHUB_SHA: commit, GITHUB_RUN_ID: runId,
      RELEASE_VERSION: version, RELEASE_ARTIFACT_ID: artifactId,
      RELEASE_ARTIFACT_DIGEST: hash(archive), RUNNER_TEMP: temp.root
    },
    // This is the current, still-running dispatch, not a user-supplied previous build.
    run: { id: Number(runId), workflow_id: 42, head_repository: { full_name: repo }, head_sha: commit, event: 'workflow_dispatch', status: 'in_progress', conclusion: null },
    artifact: { id: Number(artifactId), name: 'windows-x64-release', expired: false, workflow_run: { id: Number(runId), head_sha: commit }, digest: `sha256:${hash(archive)}`, size_in_bytes: archive.length },
    archive,
    entries: [`${version}/`, ...names.map(name => `${version}/${name}`)],
    packageVersion: version,
    apiErrors: new Map(), existing: null,
    uploads: new Map(), calls: [], logs: [], viewStates: [],
    created: false, public: false, corruptDraftDownload: false,
    mutateAssets: assets => assets
  };
  const directory = path.join(temp.root, 'verified-release', version);
  const archivePath = path.join(temp.root, 'verified-release.zip');
  const write = (folder, name, bytes) => {
    fs.mkdirSync(temp.local(folder), { recursive: true });
    fs.writeFileSync(temp.local(path.join(folder, name)), bytes);
  };
  fixture.execFileSync = (command, args, options = {}) => {
    fixture.calls.push({ command, args: [...args] });
    if (command === 'unzip') {
      if (args[0] === '-Z1') {
        assert.deepEqual(args, ['-Z1', archivePath]);
        assert.equal(options.encoding, 'utf8');
        return `${fixture.entries.join('\n')}\n`;
      }
      assert.deepEqual(args, ['-q', archivePath, '-d', path.dirname(directory)]);
      for (const [name, bytes] of fixture.files) write(directory, name, bytes);
      return '';
    }
    if (command === 'python3') {
      assert.equal(args.length, 4);
      assert.equal(args[0], '-c');
      assert.ok(args[1].includes('zipfile.ZipFile'));
      assert.ok(args[1].includes('n.replace(chr(92), "/")'));
      assert.equal(args[2], path.join(directory, names[1]));
      assert.equal(args[3], `GenshinMidiPlayer-${version}/engine/package.json`);
      assert.equal(options.encoding, 'utf8');
      return JSON.stringify({ version: fixture.packageVersion });
    }
    if (command !== 'gh') throw new Error(`Unexpected executable: ${command}`);
    if (args[0] === 'api') {
      const endpoint = args[1];
      if (fixture.apiErrors.has(endpoint)) throw fixture.apiErrors.get(endpoint);
      if (endpoint === `repos/${repo}/actions/artifacts/${artifactId}/zip`) {
        assert.deepEqual(args, ['api', endpoint]);
        assert.equal(options.stdio[0], 'ignore');
        assert.equal(typeof options.stdio[1], 'number');
        assert.equal(options.stdio[2], 'inherit');
        fs.writeSync(options.stdio[1], fixture.archive);
        return '';
      }
      if (endpoint === `repos/${repo}/git/refs`) {
        assert.deepEqual(args, ['api', endpoint, '--method', 'POST', '-f', `ref=refs/tags/${tag}`, '-f', `sha=${commit}`]);
        return JSON.stringify({ ref: `refs/tags/${tag}` });
      }
      assert.deepEqual(args, ['api', endpoint]);
      switch (endpoint) {
        case `repos/${repo}/actions/runs/${runId}`: return JSON.stringify(fixture.run);
        case `repos/${repo}/actions/workflows/release.yml`: return JSON.stringify({ id: 42 });
        case `repos/${repo}/actions/artifacts/${artifactId}`: return JSON.stringify(fixture.artifact);
        case `repos/${repo}/git/ref/tags/${tag}`:
          if (fixture.existing === 'tag') return JSON.stringify({ ref: `refs/tags/${tag}` });
          throw apiError(404);
        case `repos/${repo}/releases/tags/${tag}`:
          if (fixture.existing === 'release') return JSON.stringify({ tag_name: tag });
          throw apiError(404);
        case `repos/${repo}/commits/${tag}`: return JSON.stringify({ sha: fixture.tagCommit ?? commit });
        default: throw new Error(`Unexpected API endpoint: ${endpoint}`);
      }
    }
    if (args[0] !== 'release') throw new Error(`Unexpected gh command: ${args.join(' ')}`);
    assert.equal(args[2], tag);
    assert.equal(args[args.indexOf('--repo') + 1], repo);
    switch (args[1]) {
      case 'create':
        assert.equal(fixture.created, false);
        fixture.created = true;
        return '';
      case 'view': {
        assert.equal(fixture.created, true);
        fixture.viewStates.push(fixture.public ? 'public' : 'draft');
        const assets = [...fixture.uploads].map(([name, bytes]) => ({ name, state: 'uploaded', size: bytes.length, digest: `sha256:${hash(bytes)}` }));
        return JSON.stringify({ tagName: tag, isDraft: !fixture.public, assets: fixture.mutateAssets(assets), body: fixture.releaseBody ?? 'Generated changes for this release', url: `https://github.com/${repo}/releases/tag/${tag}` });
      }
      case 'upload':
        assert.equal(fixture.created, true);
        assert.equal(fixture.public, false);
        assert.deepEqual(args, ['release', 'upload', tag, ...names.map(name => path.join(directory, name)), '--repo', repo]);
        for (const name of names) fixture.uploads.set(name, fs.readFileSync(temp.local(path.join(directory, name))));
        return '';
      case 'download': {
        assert.equal(fixture.uploads.size, names.length);
        const folder = args[args.indexOf('--dir') + 1];
        assert.deepEqual(args, ['release', 'download', tag, '--repo', repo, '--dir', path.join(temp.root, fixture.public ? 'published-release' : 'draft-release'), '--pattern', '*']);
        for (const [name, bytes] of fixture.uploads) {
          write(folder, name, !fixture.public && fixture.corruptDraftDownload && name === names[0] ? Buffer.from('corrupted download') : bytes);
        }
        return '';
      }
      case 'edit':
        assert.deepEqual(args, ['release', 'edit', tag, '--repo', repo, '--target', commit, '--draft=false', '--latest']);
        fixture.public = true;
        return '';
      default: throw new Error(`Unexpected release operation: ${args[1]}`);
    }
  };
  return fixture;
}

const releaseCalls = (fixture, operation) => fixture.calls.filter(call => call.command === 'gh' && call.args[0] === 'release' && call.args[1] === operation);
function assertNoPublication(fixture, beforeDraft = true) {
  assert.equal(releaseCalls(fixture, 'edit').length, 0, 'Failed checks must not publish');
  assert.equal(fixture.public, false);
  if (beforeDraft) {
    assert.equal(releaseCalls(fixture, 'create').length, 0);
    assert.equal(releaseCalls(fixture, 'upload').length, 0);
    assert.equal(fixture.calls.some(call => call.args.includes('POST')), false, 'Failed verification must not create a tag');
  }
}

test('one manual release packages and verifies before calling the least-privileged reusable publisher', () => {
  const releaseHeader = releaseWorkflow.split('\njobs:\n')[0];
  const publishHeader = publishWorkflow.split('\njobs:\n')[0];
  assert.match(releaseHeader, /^on: workflow_dispatch$/m);
  assert.doesNotMatch(releaseHeader, /inputs:|workflow_call:|workflow_run:/);
  assert.match(publishHeader, /^on:\n  workflow_call:\n/m);
  assert.doesNotMatch(publishHeader, /workflow_dispatch|workflow_run/);
  assert.deepEqual([...publishHeader.matchAll(/^      (\w+):$/gm)].map(match => match[1]), ['version', 'artifact_id', 'artifact_digest']);
  assert.equal([...publishHeader.matchAll(/        type: string\n        required: true/g)].length, 3);
  assert.match(releaseHeader, /^permissions:\n  contents: read$/m);
  assert.match(publishHeader, /^permissions: \{\}$/m);
  for (const workflow of [releaseWorkflow, publishWorkflow]) {
    assert.equal([...workflow.matchAll(/contents: write/g)].length, 1);
    assert.doesNotMatch(workflow, /write-all|continue-on-error|always\(\)|if:.*success\(\)\s*\|\|/);
  }
  const packageJob = releaseWorkflow.split('\n  package:\n')[1].split('\n  publish:\n')[0];
  const publishJob = releaseWorkflow.split('\n  publish:\n')[1];
  assert.match(packageJob, /^    if: github.ref == 'refs\/heads\/main'$/m);
  assert.doesNotMatch(packageJob, /contents: write/);
  assert.match(publishWorkflow, /^    if: github.ref == 'refs\/heads\/main'$/m);
  assert.match(publishJob, /^    needs: package$/m);
  assert.match(publishJob, /^    uses: \.\/\.github\/workflows\/publish-release.yml$/m);
  assert.doesNotMatch(publishJob, /^    if:/m); // Preserve the default success dependency gate.
  for (const job of [publishJob, publishWorkflow]) {
    assert.match(job, /^    permissions:\n      actions: read\n      contents: write$/m);
  }
  for (const output of ['version', 'artifact_id', 'artifact_digest']) {
    assert.ok(publishJob.includes(`      ${output}: \${{ needs.package.outputs.${output} }}`));
  }
  assert.match(packageJob, /version: \$\{\{ steps.version.outputs.version \}\}/);
  assert.match(packageJob, /artifact_id: \$\{\{ steps.artifact.outputs.artifact-id \}\}/);
  assert.match(packageJob, /artifact_digest: \$\{\{ steps.artifact.outputs.artifact-digest \}\}/);
  const ordered = ['Check version and prevent duplicate releases', 'node scripts/check-rpc.mjs', './scripts/package.ps1', './scripts/verify-install.ps1', 'id: artifact'];
  let previous = -1;
  for (const step of ordered) {
    const index = packageJob.indexOf(step);
    assert.ok(index > previous, `Missing or out-of-order gate: ${step}`);
    previous = index;
  }
  assert.match(packageJob, /if \(\$LASTEXITCODE\) \{ exit \$LASTEXITCODE \}/);
  const artifactStep = packageJob.slice(packageJob.lastIndexOf('      - uses: actions/upload-artifact@v4'));
  assert.doesNotMatch(artifactStep, /\bif:/);
  assert.match(artifactStep, /name: windows-x64-release\n          path: dist\/releases\/\n          if-no-files-found: error/);
  assert.equal([...packageJob.matchAll(/^        if:/gm)].length, 1);
  assert.match(packageJob, /if: failure\(\)\n        with:\n          name: installation-diagnostics/);
  // checkout's default ref is the triggering ref/SHA, never a moving 'main' override.
  const checkout = packageJob.match(/      - uses: actions\/checkout@v4\n([\s\S]*?)(?=      - )/)[1];
  assert.match(checkout, /persist-credentials: false/);
  assert.doesNotMatch(checkout, /\bref:|\brepository:/);
  assert.doesNotMatch(publishWorkflow, /actions\/checkout@|build_run_id|source_run_id|workflow_dispatch:/);
  assert.match(publishWorkflow, /GITHUB_SHA: commit, GITHUB_RUN_ID: runId/);
});

test('preflight emits the matching version only after both duplicate checks return 404', async t => {
  const fixture = preflightFixture(t);
  await execute(preflight, fixture);
  assert.equal(fs.readFileSync(fixture.env.GITHUB_OUTPUT, 'utf8'), `version=${version}\n`);
  assert.deepEqual(fixture.calls.map(call => call.args), [
    ['api', `repos/${repo}/git/ref/tags/${tag}`],
    ['api', `repos/${repo}/releases/tags/${tag}`]
  ]);
});

for (const [name, change] of [
  ['mismatched desktop version', f => { f.desktopXml = '<Version>9.9.9</Version>'; }],
  ['missing desktop version', f => { f.desktopXml = '<Project />'; }],
  ['ambiguous desktop versions', f => { f.desktopXml = `<Version>${version}</Version><Version>${version}</Version>`; }],
  ...['v1.2.3', '1.2', '1.2.3-beta', '1.2.3\nversion=9.9.9', '../1.2.3', undefined].map(value => [
    `invalid version ${JSON.stringify(value)}`, f => { f.engineVersion = value; }
  ])
]) {
  test(`preflight rejects ${name} without querying or emitting outputs`, async t => {
    const fixture = preflightFixture(t);
    change(fixture);
    await assert.rejects(execute(preflight, fixture), { name: 'AssertionError' });
    assert.equal(fixture.calls.length, 0);
    assert.equal(fs.existsSync(fixture.env.GITHUB_OUTPUT), false);
  });
}

for (const endpoint of [`git/ref/tags/${tag}`, `releases/tags/${tag}`]) {
  for (const status of ['existing', 401, 403, 500, 'malformed']) {
    test(`preflight rejects ${status} at ${endpoint} without version output`, async t => {
      const fixture = preflightFixture(t);
      const response = status === 'existing' ? {} : status === 'malformed'
        ? Object.assign(new Error('Invalid API response'), { stdout: 'not JSON' }) : apiError(status);
      fixture.responses.set(`repos/${repo}/${endpoint}`, response);
      await assert.rejects(execute(preflight, fixture), status === 'existing' ? /already exists; refusing to overwrite/ : status === 'malformed' ? { name: 'SyntaxError' } : response);
      assert.equal(fs.existsSync(fixture.env.GITHUB_OUTPUT), false);
    });
  }
}

test('publisher auto-tags the dispatch SHA, generates notes, verifies draft download, then publishes and verifies public download', async t => {
  const fixture = publisherFixture(t);
  await execute(publisher, fixture);
  assert.equal(fixture.public, true);
  assert.deepEqual(fixture.calls.filter(call => call.command === 'gh' && call.args[0] === 'api').slice(0, 4).map(call => call.args[1]), [
    `repos/${repo}/actions/runs/${runId}`, `repos/${repo}/actions/workflows/release.yml`,
    `repos/${repo}/actions/artifacts/${artifactId}`, `repos/${repo}/actions/artifacts/${artifactId}/zip`
  ]);
  assert.deepEqual(fixture.calls.filter(call => call.args.includes('POST')).map(call => call.args), [
    ['api', `repos/${repo}/git/refs`, '--method', 'POST', '-f', `ref=refs/tags/${tag}`, '-f', `sha=${commit}`]
  ]);
  assert.deepEqual(releaseCalls(fixture, 'create').map(call => call.args), [
    ['release', 'create', tag, '--repo', repo, '--verify-tag', '--target', commit, '--draft', '--generate-notes', '--title', `风物琴师 ${tag}`]
  ]);
  assert.deepEqual(fixture.calls.filter(call => call.command === 'gh' && call.args[0] === 'release').map(call => call.args[1]), [
    'create', 'view', 'upload', 'view', 'download', 'edit', 'view', 'download'
  ]);
  assert.deepEqual(fixture.viewStates, ['draft', 'draft', 'public']);
  const draftDownload = releaseCalls(fixture, 'download')[0];
  const edit = releaseCalls(fixture, 'edit')[0];
  const tagCheck = fixture.calls.find(call => call.args[1] === `repos/${repo}/commits/${tag}`);
  assert.ok(fixture.calls.indexOf(draftDownload) < fixture.calls.indexOf(tagCheck));
  assert.ok(fixture.calls.indexOf(tagCheck) < fixture.calls.indexOf(edit));
  for (const folder of ['draft-release', 'published-release']) {
    for (const [name, bytes] of fixture.files) assert.deepEqual(fs.readFileSync(path.join(fixture.root, folder, name)), bytes);
  }
  assert.equal(fixture.logs.length, 1);
  assert.deepEqual(JSON.parse(fixture.logs[0]), {
    url: `https://github.com/${repo}/releases/tag/${tag}`, commit,
    assets: Object.fromEntries([...fixture.files].map(([name, bytes]) => [name, hash(bytes)])),
    publicDownloadVerified: true
  });
});

for (const [key, value] of [
  ['RELEASE_VERSION', '../1.2.3'], ['RELEASE_VERSION', '1.2.3-beta'],
  ['GITHUB_SHA', 'main'], ['GITHUB_SHA', 'A'.repeat(40)],
  ['GITHUB_RUN_ID', 'previous-run'], ['GITHUB_RUN_ID', ''],
  ['RELEASE_ARTIFACT_ID', '67890/zip'], ['RELEASE_ARTIFACT_ID', '-1'],
  ['RELEASE_ARTIFACT_DIGEST', 'sha256:' + 'a'.repeat(64)], ['RELEASE_ARTIFACT_DIGEST', 'a'.repeat(63)]
]) {
  test(`publisher rejects unsafe ${key}=${JSON.stringify(value)} before any command`, async t => {
    const fixture = publisherFixture(t);
    fixture.env[key] = value;
    await assert.rejects(execute(publisher, fixture), { name: 'AssertionError' });
    assert.equal(fixture.calls.length, 0);
    assertNoPublication(fixture);
  });
}

for (const [name, change] of [
  ['wrong source workflow', f => { f.run.workflow_id++; }],
  ['foreign source repository', f => { f.run.head_repository.full_name = 'foreign/repo'; }],
  ['wrong dispatch SHA', f => { f.run.head_sha = 'b'.repeat(40); }],
  ['non-manual source event', f => { f.run.event = 'push'; }],
  ['wrong artifact name', f => { f.artifact.name = 'installation-diagnostics'; }],
  ['expired artifact', f => { f.artifact.expired = true; }],
  ['artifact from another run', f => { f.artifact.workflow_run.id++; }],
  ['artifact from another SHA', f => { f.artifact.workflow_run.head_sha = 'b'.repeat(40); }],
  ['wrong artifact metadata digest', f => { f.artifact.digest = `sha256:${'0'.repeat(64)}`; }]
]) {
  test(`publisher rejects ${name} before downloading or publishing`, async t => {
    const fixture = publisherFixture(t);
    change(fixture);
    await assert.rejects(execute(publisher, fixture), { name: 'AssertionError' });
    assert.equal(fixture.calls.some(call => call.args[1]?.endsWith('/zip')), false);
    assertNoPublication(fixture);
  });
}

for (const [name, change] of [
  ['wrong archive size', f => { f.artifact.size_in_bytes++; }],
  ['wrong archive digest', f => { f.archive = Buffer.from(f.archive); f.archive[0] ^= 1; }],
  ['unexpected archive file', f => { f.entries.push(`${version}/extra.exe`); }],
  ['duplicate archive file', f => { f.entries.push(f.entries[1]); }],
  ['missing archive file', f => { f.entries.pop(); }],
  ['path traversal in archive', f => { f.entries[1] = '../escape.exe'; }],
  ['unexpected archive directory', f => { f.entries.push('../'); }],
  ['wrong version directory', f => { f.entries = f.entries.map(entry => entry.replace(version, '9.9.9')); }],
  ['invalid checksum line', f => { f.files.set('SHA256SUMS.txt', Buffer.from(`invalid\n${hash(f.files.get(f.names[1]))}  ${f.names[1]}\n`)); }],
  ['duplicate checksum entry', f => { f.files.set('SHA256SUMS.txt', Buffer.from(`${hash(f.files.get(f.names[0]))}  ${f.names[0]}\n`.repeat(2))); }],
  ['missing checksum entry', f => { f.files.set('SHA256SUMS.txt', Buffer.from(`${hash(f.files.get(f.names[0]))}  ${f.names[0]}\n`)); }],
  ['unknown checksum filename', f => { f.files.set('SHA256SUMS.txt', Buffer.from(f.files.get('SHA256SUMS.txt').toString().replace(f.names[0], '../escape.exe'))); }],
  ['binary not matching manifest', f => { f.files.set(f.names[0], Buffer.from('tampered setup')); }],
  ['wrong packaged engine version', f => { f.packageVersion = '9.9.9'; }]
]) {
  test(`publisher rejects ${name} without creating a tag or release`, async t => {
    const fixture = publisherFixture(t);
    change(fixture);
    await assert.rejects(execute(publisher, fixture), { name: 'AssertionError' });
    assertNoPublication(fixture);
  });
}

for (const existing of ['tag', 'release']) {
  test(`publisher refuses an existing ${existing} without modifying it`, async t => {
    const fixture = publisherFixture(t);
    fixture.existing = existing;
    await assert.rejects(execute(publisher, fixture), /already exists; refusing to overwrite/);
    assertNoPublication(fixture);
  });
}

for (const endpoint of [`actions/runs/${runId}`, `actions/artifacts/${artifactId}`, `git/ref/tags/${tag}`, `releases/tags/${tag}`]) {
  for (const status of [401, 403, 500]) {
    test(`publisher fails closed on API ${status} for ${endpoint}`, async t => {
      const fixture = publisherFixture(t);
      const error = apiError(status);
      fixture.apiErrors.set(`repos/${repo}/${endpoint}`, error);
      await assert.rejects(execute(publisher, fixture), error);
      assertNoPublication(fixture);
    });
  }
}

for (const [name, change] of [
  ['empty generated notes', f => { f.releaseBody = '  '; }],
  ['bad uploaded asset digest', f => { f.mutateAssets = assets => assets.map(asset => ({ ...asset, digest: `sha256:${'0'.repeat(64)}` })); }],
  ['bad uploaded asset size', f => { f.mutateAssets = assets => assets.map(asset => ({ ...asset, size: asset.size + 1 })); }],
  ['incomplete asset upload', f => { f.mutateAssets = assets => assets.map(asset => ({ ...asset, state: 'new' })); }],
  ['missing uploaded asset', f => { f.mutateAssets = assets => assets.slice(0, 1); }],
  ['corrupted draft download', f => { f.corruptDraftDownload = true; }],
  ['tag moved away from dispatch SHA', f => { f.tagCommit = 'b'.repeat(40); }]
]) {
  test(`publisher never makes the draft public after ${name}`, async t => {
    const fixture = publisherFixture(t);
    change(fixture);
    await assert.rejects(execute(publisher, fixture), { name: 'AssertionError' });
    assert.equal(releaseCalls(fixture, 'create').length, 1);
    assertNoPublication(fixture, false);
    assert.equal(fixture.logs.length, 0);
    assert.equal(releaseCalls(fixture, 'download').some(call => call.args.includes(path.join(fixture.root, 'published-release'))), false);
    if (name === 'corrupted draft download') {
      assert.equal(releaseCalls(fixture, 'upload').length, 1);
      assert.equal(releaseCalls(fixture, 'download').length, 1);
    }
  });
}
