import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ZipFile } from 'yazl';
import { importSiq } from '../server/siq.js';

async function zip(dir, entries) {
  const file = path.join(dir, 'test.siq'); const z = new ZipFile();
  for (const [name, value] of Object.entries(entries)) z.addBuffer(Buffer.from(value), name);
  z.end(); await new Promise((resolve, reject) => z.outputStream.pipe(createWriteStream(file)).on('close', resolve).on('error', reject)); return file;
}
async function temp(t) { const dir = await mkdtemp(path.join(os.tmpdir(), 'sk-test-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; }

test('original demo is a real SIQ, round-trips with 60 questions and Cyrillic', async t => {
  const dir = await temp(t); const p = await importSiq(new URL('../packages/Хорошая-компания.siq', import.meta.url), dir);
  assert.equal(p.name, 'Хорошая компания'); assert.equal(p.rounds.length, 2);
  assert.equal(p.rounds.flatMap(r => r.themes.flatMap(t => t.questions)).length, 60);
  assert.equal(p.rounds[0].themes[0].questions[0].answers[0], 'Гарри Поттер'); assert.deepEqual(p.warnings, []);
});
test('legacy atoms split question and answer media at the marker; encoded Unicode filenames resolve', async t => {
  const dir = await temp(t);
  const xml = `<package name="Старый пакет" version="4"><rounds><round name="Один"><themes><theme name="Тема"><questions><question price="300"><scenario><atom>Кто это?</atom><atom type="image">@кот.png</atom><atom type="marker"/><atom>Это кот</atom></scenario><right><answer>Кот</answer><answer>Кошка</answer></right></question></questions></theme></themes></round></rounds></package>`;
  const file = await zip(dir, { 'content.xml': xml, [`Images/${encodeURIComponent('кот.png')}`]: 'mock image' });
  const p = await importSiq(file, dir); const q = p.rounds[0].themes[0].questions[0];
  assert.equal(q.content.length, 2); assert.equal(q.content[1].type, 'image'); assert.match(q.content[1].src, /^\/media\//);
  assert.deepEqual(q.answers, ['Кот', 'Кошка']); assert.equal(q.answerContent[0].value, 'Это кот');
  assert.equal((await readFile(path.join(dir, q.content[1].src))).toString(), 'mock image');
});
test('SIQ v5 content, answer media, special type warning, and host-only replication', async t => {
  const dir = await temp(t);
  const xml = `<package name="Новый" version="5"><rounds><round name="Один"><themes><theme name="Тема"><questions><question price="400" type="stake"><params><param name="question" type="content"><item>Текст</item><item placement="replic">Подсказка ведущему</item><item type="audio" isRef="True">clip.mp3</item></param><param name="answer" type="content"><item type="video" isRef="True">clip.mp4</item></param></params><right><answer>Ответ</answer></right></question></questions></theme></themes></round></rounds></package>`;
  const p = await importSiq(await zip(dir, { 'content.xml': xml, 'Audio/clip.mp3': 'audio', 'Video/clip.mp4': 'video' }), dir);
  const q = p.rounds[0].themes[0].questions[0]; assert.equal(q.content[1].placement, 'replic');
  assert.equal(q.content[2].type, 'audio'); assert.equal(q.answerContent[0].type, 'video'); assert.equal(p.warnings.length, 1);
});
test('malformed archives and XML entities are rejected; external media do not trigger requests', async t => {
  const dir = await temp(t); const broken = path.join(dir, 'broken.siq'); await writeFile(broken, 'hello');
  await assert.rejects(() => importSiq(broken, dir), /открыть SIQ/);
  const entity = await zip(dir, { 'content.xml': '<!DOCTYPE package [<!ENTITY x SYSTEM "file:///etc/passwd">]><package name="x">&x;</package>' });
  await assert.rejects(() => importSiq(entity, dir), /сущностями/);
  const empty = await zip(dir, { 'other.xml': '<package />' }); await assert.rejects(() => importSiq(empty, dir), /content.xml/);
  const remote = await zip(dir, { 'content.xml': '<package name="x"><rounds><round><themes><theme><questions><question price="100"><params><param name="question"><item type="image">https://example.invalid/image.png</item></param></params><right><answer>x</answer></right></question></questions></theme></themes></round></rounds></package>' });
  const p = await importSiq(remote, dir); assert.equal(p.rounds[0].themes[0].questions[0].content[0].type, 'notice'); assert.equal(p.warnings.length, 1);
});
