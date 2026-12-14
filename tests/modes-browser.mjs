import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { ZipFile } from 'yazl';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startServer } from '../server/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = await mkdtemp('/tmp/sk-modes-browser-');
await mkdir(path.join(root, 'test-results'), { recursive: true });
const zip = new ZipFile();
zip.addBuffer(Buffer.from(`<package name="Проверка загрузки" version="5"><rounds><round name="Тест"><themes><theme name="Тестовая тема"><questions>${[1, 2, 3].map(n => `<question price="${n * 100}"><params><param name="question" type="content"><item>Тестовый вопрос ${n}</item>${n === 1 ? '<item type="image" isRef="True">test.svg</item>' : n === 3 ? '<item type="image" isRef="True">missing.svg</item>' : ''}</param></params><right><answer>Ответ ${n}</answer></right></question>`).join('')}</questions></theme></themes></round></rounds></package>`), 'content.xml');
zip.addBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="50"><rect width="120" height="50" fill="#8bac56"/></svg>'), 'Images/test.svg');
zip.end(); const fixture = path.join(dir, 'media.siq');
await new Promise((resolve, reject) => zip.outputStream.pipe(createWriteStream(fixture)).on('close', resolve).on('error', reject));
const server = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'data') });
const base = `http://127.0.0.1:${server.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: true });
const errors = []; const contexts = [];
async function page() { const c = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark' }); contexts.push(c); const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); return p; }
async function audit(p) { const result = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze(); assert.deepEqual(result.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })), []); }
async function create(mode, file) {
  const h = await page(); await h.goto(base);
  await h.getByRole('button', { name: 'Создать комнату', exact: true }).click();
  await h.getByLabel('Как вас зовут').fill('Ведущий'); await h.getByLabel('Открытие кнопок').selectOption('host'); await h.getByLabel('Режим игры').selectOption(mode);
  if (mode === 'blitz') await h.getByLabel('Длина блица').selectOption('5');
  if (file) await h.locator('input[type="file"]').setInputFiles(file);
  await audit(h); await h.getByRole('dialog').getByRole('button', { name: 'Создать комнату', exact: true }).click();
  await h.locator('.room-code>b').waitFor();
  if (file) await h.getByRole('status').filter({ hasText: 'готов: 3 вопросов' }).waitFor();
  return { h, id: await h.locator('.room-code>b').innerText() };
}
async function join(id, name, before) {
  const p = await page(); if (before) await before(p);
  await p.goto(`${base}/?room=${id}`); await p.getByLabel('Ваше имя').fill(name);
  await p.getByRole('button', { name: 'Присоединиться', exact: true }).click();
  await p.getByRole('button', { name: 'Я готов!', exact: true }).click(); return p;
}
try {
  const { h, id } = await create('risk', fixture);
  const a = await join(id, 'Аня');
  let release; const gate = new Promise(resolve => { release = resolve; });
  const b = await join(id, 'Борис', async p => p.route('**/media/**', async route => { await gate; await route.continue(); }));
  await h.getByRole('button', { name: 'Начать игру', exact: true }).click();
  await h.getByRole('button', { name: 'Тестовая тема, 100', exact: true }).click();
  await h.getByText('Вопрос загружен: 1/2', { exact: true }).waitFor();
  assert.equal(await h.getByRole('button', { name: 'Открыть кнопки', exact: true }).isDisabled(), true);
  await h.screenshot({ path: path.join(root, 'test-results', 'waiting-for-player.png'), fullPage: true });
  release(); await h.getByText('Вопрос загружен: 2/2', { exact: true }).waitFor();
  // The checked state is confirmed by the server, after the click's DOM event.
  await a.getByRole('checkbox', { name: 'Риск ×2', exact: true }).click();
  await a.waitForFunction(() => document.querySelector('input[aria-label="Риск ×2"]')?.checked === true);
  await h.getByRole('button', { name: 'Открыть кнопки', exact: true }).click();
  await a.getByRole('button', { name: /Я знаю ответ/ }).click();
  await a.getByRole('textbox', { name: 'Ваш ответ' }).fill('Ответ 1'); await a.getByRole('button', { name: 'Ответить', exact: true }).click();
  await h.getByText('Игрок включил риск ×2:', { exact: false }).waitFor();
  await audit(h); await audit(a);
  await h.getByRole('button', { name: 'Верно', exact: true }).click();
  await a.waitForFunction(() => document.querySelector('.player-self .score-button')?.textContent === '200');
  await h.getByRole('button', { name: 'Отменить оценку', exact: true }).click();
  await h.getByRole('button', { name: 'Неверно', exact: true }).click();
  await a.waitForFunction(() => document.querySelector('.player-self .score-button')?.textContent === '-200');
  await b.getByRole('button', { name: /Я знаю ответ/ }).click();
  await h.getByRole('button', { name: 'Верно', exact: true }).click();
  await b.waitForFunction(() => document.querySelector('.player-self .score-button')?.textContent === '100');
  await h.getByRole('button', { name: 'К таблице', exact: true }).click();
  await h.getByRole('button', { name: 'Тестовая тема, 200', exact: true }).click();
  assert.equal(await a.getByRole('checkbox', { name: 'Риск ×2', exact: true }).isChecked(), false);
  await a.getByRole('button', { name: 'Пас', exact: true }).click(); await b.getByRole('button', { name: 'Пас', exact: true }).click();
  await h.getByRole('heading', { name: 'Ответ 2', exact: true }).waitFor();
  await a.screenshot({ path: path.join(root, 'test-results', 'risk-mode.png'), fullPage: true });
  await h.getByRole('button', { name: 'К таблице', exact: true }).click();
  await h.getByRole('button', { name: 'Тестовая тема, 300', exact: true }).click();
  await h.getByText('Вопрос загружен: 0/2', { exact: true }).waitFor();
  await h.getByText('Аня — ошибка медиа', { exact: false }).waitFor();
  assert.equal(await h.getByRole('button', { name: 'Открыть кнопки', exact: true }).isDisabled(), true);
  h.once('dialog', dialog => dialog.accept());
  await h.getByRole('button', { name: 'Открыть без ожидания', exact: true }).click();
  await a.getByRole('button', { name: /Я знаю ответ/ }).waitFor();
  console.log('✓ delayed image blocks buzzing until both players load; risk doubles score and penalty, undo/pass remain correct');

  const blitz = await create('blitz'); const x = await join(blitz.id, 'Блиц А'); const y = await join(blitz.id, 'Блиц Б');
  await blitz.h.getByRole('button', { name: 'Начать игру', exact: true }).click();
  await blitz.h.getByText('БЛИЦ · ВОПРОС 1 ИЗ 5', { exact: false }).waitFor();
  assert.equal(await blitz.h.locator('.game-board').count(), 0);
  await blitz.h.getByRole('button', { name: 'Открыть кнопки', exact: true }).click();
  assert.equal(await x.getByRole('progressbar', { name: 'Осталось времени' }).getAttribute('max'), '15');
  await x.getByRole('button', { name: /Я знаю ответ/ }).click();
  await x.getByRole('textbox', { name: 'Ваш ответ' }).waitFor();
  assert.equal(await x.getByRole('progressbar', { name: 'Осталось времени' }).getAttribute('max'), '10');
  await x.getByRole('textbox', { name: 'Ваш ответ' }).fill('Ответ для ручной оценки'); await x.getByRole('button', { name: 'Ответить', exact: true }).click();
  await blitz.h.getByRole('button', { name: 'Верно', exact: true }).click();
  await blitz.h.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  for (let i = 2; i <= 5; i++) {
    await blitz.h.getByText(`БЛИЦ · ВОПРОС ${i} ИЗ 5`, { exact: false }).waitFor();
    if (i === 2) { await audit(blitz.h); await audit(x); await blitz.h.screenshot({ path: path.join(root, 'test-results', 'blitz-mode.png'), fullPage: true }); }
    await x.getByRole('button', { name: 'Пас', exact: true }).click(); await y.getByRole('button', { name: 'Пас', exact: true }).click();
    await blitz.h.getByRole('button', { name: i === 5 ? 'Подвести итоги' : 'Следующий вопрос', exact: true }).click();
  }
  await blitz.h.locator('.results-panel').waitFor();
  await blitz.h.getByRole('button', { name: 'Сыграть ещё', exact: true }).click();
  await blitz.h.getByRole('button', { name: 'Начать игру', exact: true }).waitFor();
  assert.deepEqual(errors, []); console.log('✓ five-question blitz without table, fixed timers, automatic selection, results and replay');
} finally { await browser.close(); await server.close(); await rm(dir, { recursive: true, force: true }); }
