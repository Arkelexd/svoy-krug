import { readFile, appendFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';

const mode = process.argv[2];
if (!['plan', 'publish'].includes(mode)) throw new Error('Use plan or publish');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable version X.Y.Z');
const repository = process.env.GITHUB_REPOSITORY;
const commit = process.env.GITHUB_SHA;
if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '') || !/^[a-f0-9]{40}$/.test(commit || '')) throw new Error('Missing GitHub repository/commit');
if (!process.env.GH_TOKEN) throw new Error('Missing GitHub Actions token');
const tag = `v${version}`;
const marker = `<!-- svoy-krug-build:${commit} -->`;
const base = `https://api.github.com/repos/${repository}`;
const headers = { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } });
  if (response.status === 404 && options.method === undefined) return null;
  if (!response.ok) throw new Error(`GitHub ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return response.status === 204 ? null : response.json();
}
let release = await api(`${base}/releases/tags/${tag}`);
if (!release) {
  // A draft may not yet have a tag. Find it before attempting to create another.
  const drafts = await api(`${base}/releases?per_page=100`);
  release = drafts?.find(r => r.tag_name === tag);
}
if (mode === 'plan') {
  const publish = !release || release.draft;
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `publish=${publish}\n`);
  console.log(publish ? `Prepare ${tag}` : `${tag} is already published; preserve its files`);
} else if (release && !release.draft) {
  console.log(`${tag} is already published; preserve its files`);
} else {
  if (release && !release.body?.includes(marker)) throw new Error('Existing draft belongs to another commit; preserve it');
  if (!release) {
    const notes = await readFile('RELEASE_NOTES.md', 'utf8');
    release = await api(`${base}/releases`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag_name: tag, target_commitish: commit, name: `Свой круг ${version}`, body: `${notes}\n\n${marker}`, draft: true, prerelease: false }) });
  }
  const names = ['SvoyKrug-Windows-x64.zip', 'SvoyKrug-source.zip', 'SHA256SUMS.txt'];
  const expected = new Map();
  for (const name of names) {
    const file = `artifacts/${name}`;
    const bytes = (await stat(file)).size;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    const digest = `sha256:${hash.digest('hex')}`;
    expected.set(name, { bytes, digest });
    const existing = release.assets.find(a => a.name === name);
    if (existing?.state === 'uploaded' && existing.size === bytes && existing.digest === digest) continue;
    if (existing) await api(`${base}/releases/assets/${existing.id}`, { method: 'DELETE' });
    await api(`${release.upload_url.split('{')[0]}?name=${encodeURIComponent(name)}`, {
      method: 'POST', duplex: 'half', body: createReadStream(file),
      headers: { 'Content-Type': name.endsWith('.zip') ? 'application/zip' : 'text/plain', 'Content-Length': String(bytes) }
    });
  }
  release = await api(`${base}/releases/${release.id}`);
  for (const [name, { bytes, digest }] of expected) {
    const asset = release.assets.find(a => a.name === name);
    if (asset?.state !== 'uploaded' || asset.size !== bytes || asset.digest !== digest) throw new Error(`Uploaded asset verification failed: ${name}`);
  }
  release = await api(`${base}/releases/${release.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draft: false, make_latest: 'true' }) });
  console.log(`Published ${release.html_url}`);
}
