import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const script = new URL('../scripts/github-release.mjs', import.meta.url).href;
async function run(t, scenario, mode) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sk-release-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(path.join(dir, 'package.json'), '{"version":"1.3.0","type":"module"}');
  await writeFile(path.join(dir, 'RELEASE_NOTES.md'), 'Verified release notes');
  await mkdir(path.join(dir, 'artifacts'));
  for (const name of ['SvoyKrug-Windows-x64.zip', 'SvoyKrug-source.zip', 'SHA256SUMS.txt']) await writeFile(path.join(dir, 'artifacts', name), 'verified ' + name);
  const fixture = `
    import { createHash } from 'node:crypto';
    const scenario = ${JSON.stringify(scenario)};
    const writes = [];
    const assets = [];
    const commit = process.env.GITHUB_SHA;
    const release = { id: 101, tag_name: 'v1.3.0', draft: scenario !== 'published', body: '<!-- svoy-krug-build:' + (scenario === 'foreign-draft' ? 'b'.repeat(40) : commit) + ' -->', assets, upload_url: 'https://uploads.github.com/repos/test/game/releases/101/assets{?name,label}', html_url: 'https://github.com/test/game/releases/tag/v1.3.0' };
    const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
    globalThis.fetch = async (url, options = {}) => {
      const u = new URL(url); const method = options.method || 'GET';
      if (method !== 'GET') writes.push(method + ' ' + u.pathname);
      if (method === 'GET' && u.pathname.endsWith('/releases/tags/v1.3.0')) return ['published', 'foreign-draft'].includes(scenario) ? response(release) : response({}, 404);
      if (method === 'GET' && u.pathname.endsWith('/releases')) return response([]);
      if (method === 'POST' && u.pathname.endsWith('/releases')) {
        const data = JSON.parse(options.body);
        if (data.draft !== true || data.target_commitish !== commit) throw new Error('Release must start as a draft at the tested commit');
        return response(release);
      }
      if (method === 'POST' && u.hostname === 'uploads.github.com') {
        const chunks = []; for await (const chunk of options.body) chunks.push(Buffer.from(chunk));
        const bytes = Buffer.concat(chunks);
        if (String(bytes.length) !== options.headers['Content-Length']) throw new Error('Upload length mismatch');
        assets.push({ id: assets.length + 1, name: u.searchParams.get('name'), state: 'uploaded', size: bytes.length, digest: 'sha256:' + (scenario === 'corrupt-upload' ? '0'.repeat(64) : createHash('sha256').update(bytes).digest('hex')) });
        return response(assets.at(-1));
      }
      if (method === 'GET' && u.pathname.endsWith('/releases/101')) return response(release);
      if (method === 'PATCH' && u.pathname.endsWith('/releases/101')) {
        if (assets.length !== 3 || JSON.parse(options.body).draft !== false) throw new Error('Publish only complete releases');
        return response({ ...release, draft: false });
      }
      throw new Error('Unexpected network request: ' + method + ' ' + url);
    };
    process.on('exit', () => console.log('WRITES:' + JSON.stringify(writes)));
    await import(${JSON.stringify(script)});
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', fixture, 'release-test', mode], { cwd: dir, encoding: 'utf8', env: { ...process.env, GH_TOKEN: 'mock-no-network', GITHUB_REPOSITORY: 'test/game', GITHUB_SHA: 'a'.repeat(40), GITHUB_OUTPUT: path.join(dir, 'output') } });
  const writes = JSON.parse(result.stdout.match(/WRITES:(.*)/)?.[1] || '[]');
  return { ...result, writes, output: await readFile(path.join(dir, 'output'), 'utf8').catch(() => '') };
}

test('published versions are skipped without overwriting assets', async t => {
  const r = await run(t, 'published', 'publish');
  assert.equal(r.status, 0, r.stderr); assert.deepEqual(r.writes, []);
});
test('release planning performs no writes and skips an already published version', async t => {
  const r = await run(t, 'published', 'plan');
  assert.equal(r.status, 0, r.stderr); assert.equal(r.output, 'publish=false\n'); assert.deepEqual(r.writes, []);
});
test('publication creates a draft and publishes only after all three assets match SHA-256', async t => {
  const r = await run(t, 'new', 'publish');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.writes[0], 'POST /repos/test/game/releases');
  assert.equal(r.writes.filter(w => w.includes('/assets')).length, 3);
  assert.equal(r.writes.at(-1), 'PATCH /repos/test/game/releases/101');
});
test('a corrupt uploaded asset never becomes a public release', async t => {
  const r = await run(t, 'corrupt-upload', 'publish');
  assert.notEqual(r.status, 0); assert.match(r.stderr, /Uploaded asset verification failed/);
  assert.equal(r.writes.some(w => w.startsWith('PATCH')), false);
});
test('a draft belonging to another commit is preserved', async t => {
  const r = await run(t, 'foreign-draft', 'publish');
  assert.notEqual(r.status, 0); assert.match(r.stderr, /Existing draft belongs to another commit/); assert.deepEqual(r.writes, []);
});
