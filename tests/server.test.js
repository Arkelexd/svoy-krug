import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';

test('trial SIQ downloads as the original archive through a URL-encoded Cyrillic filename', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sk-trial-siq-'));
  const server = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir });
  t.after(async () => { await server.close(); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.port}`;
  const response = await fetch(`${base}/packages/${encodeURIComponent('Хорошая-компания.siq')}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /attachment/);
  const expected = await readFile(new URL('../packages/Хорошая-компания.siq', import.meta.url));
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(expected), 'download must contain the SIQ ZIP, not the HTML fallback');
  assert.equal((await fetch(`${base}/packages/private.siq`)).status, 404);
});

test('two real Socket.IO clients: authenticated state, protected upload, scoring, and reconnection', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sk-server-'));
  const server = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir });
  t.after(async () => { await server.close(); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.port}`;
  async function post(url, body, method = 'POST', token) { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json() }; }
  const made = await post('/api/rooms', { name: 'С друзьями', hostName: 'Ведущий', password: 'friend' }); const host = made.data;
  assert.equal(made.status, 200);
  assert.equal((await post(`/api/rooms/${host.roomId}/join`, { name: 'Аня', password: 'wrong' })).status, 400);
  const player = (await post(`/api/rooms/${host.roomId}/join`, { name: 'Аня', password: 'friend' })).data;
  assert.equal((await post(`/api/rooms/${host.roomId}/package`, { packageId: 'demo' }, 'PUT', player.token)).status, 403);
  const h = io(base, { autoConnect: false, transports: ['websocket'] }); const p = io(base, { autoConnect: false, transports: ['websocket'] });
  t.after(() => { h.disconnect(); p.disconnect(); });
  let hs, ps; h.on('state', s => { hs = s; }); p.on('state', s => { ps = s; });
  const request = (socket, event, data) => new Promise((resolve, reject) => socket.timeout(3000).emit(event, data, (err, result) => err ? reject(err) : resolve(result)));
  const connect = socket => new Promise(resolve => { socket.once('connect', resolve); socket.connect(); });
  await Promise.all([connect(h), connect(p)]);
  assert.equal((await request(h, 'authenticate', host)).ok, true); assert.equal((await request(p, 'authenticate', player)).ok, true);
  const action = (s, type, data = {}) => request(s, 'action', { type, data });
  await action(h, 'start'); await action(h, 'select', { id: 'r0t0q0' }); await action(h, 'openBuzz');
  // Acknowledgement follows state emission on each socket, so wait for the target client's state.
  await new Promise(r => setTimeout(r, 25)); assert.equal(ps.question.answers, undefined); assert.equal(hs.question.answers[0], 'Гарри Поттер');
  await action(p, 'buzz'); await action(p, 'answer', { text: 'Гарри Поттер' }); await action(h, 'judge', { correct: true });
  await new Promise(r => setTimeout(r, 25)); assert.equal(ps.phase, 'reveal'); assert.equal(ps.members.find(m => m.role === 'player').score, 100);
  p.disconnect(); await connect(p); await request(p, 'authenticate', player);
  assert.equal(ps.members.find(m => m.role === 'player').score, 100);
  const summaries = await (await fetch(base + '/api/packages')).json(); assert.equal(JSON.stringify(summaries).includes('Гарри Поттер'), false);
  const upload = new FormData(); upload.append('package', new Blob(['bad']), 'bad.siq');
  const forbidden = await fetch(`${base}/api/rooms/${host.roomId}/upload`, { method: 'POST', body: upload }); assert.equal(forbidden.status, 403);
});

test('download page survives builds; only allowed files are sent as attachments with range support', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sk-download-'));
  await writeFile(path.join(dir, 'SvoyKrug-1.4.0-Windows-x64.zip'), Buffer.from('PK-test-archive'));
  await writeFile(path.join(dir, 'private.txt'), 'not a release');
  const server = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'data'), downloadsDir: dir });
  t.after(async () => { await server.close(); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.port}`;
  const page = await fetch(`${base}/download.html`); assert.equal(page.status, 200);
  assert.match(await page.text(), /Обновление 1\.4\.0/i);
  const zip = await fetch(`${base}/downloads/SvoyKrug-1.4.0-Windows-x64.zip`);
  assert.equal(zip.status, 200); assert.match(zip.headers.get('content-disposition'), /attachment/);
  assert.equal(zip.headers.get('cache-control'), 'no-store'); assert.equal(await zip.text(), 'PK-test-archive');
  const partial = await fetch(`${base}/downloads/SvoyKrug-1.4.0-Windows-x64.zip`, { headers: { range: 'bytes=0-1' } });
  assert.equal(partial.status, 206); assert.equal(await partial.text(), 'PK');
  assert.equal((await fetch(`${base}/downloads/private.txt`)).status, 404);
});
