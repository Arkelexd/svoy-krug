import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { ZipFile } from 'yazl';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = await mkdtemp('/tmp/sk13-features-');
await mkdir(path.join(root, 'test-results'), { recursive: true });
const z = new ZipFile();
z.addBuffer(Buffer.from('<package name="Проверка готовности" version="5"><rounds><round name="Первый"><themes><theme name="Проверка"><questions><question price="100"><params><param name="question"><item>Первый вопрос</item><item type="image" isRef="True">test.svg</item></param></params><right><answer>Первый ответ</answer></right></question><question price="200"><params><param name="question"><item>Второй вопрос</item></param></params><right><answer>Второй ответ</answer></right></question></questions></theme></themes></round></rounds></package>'), 'content.xml');
z.addBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="60"><rect width="140" height="60" fill="#768eaa"/></svg>'), 'Images/test.svg'); z.end();
const fixture = path.join(dir, 'ready.siq');
await new Promise((resolve, reject) => z.outputStream.pipe(createWriteStream(fixture)).on('close', resolve).on('error', reject));
const s = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(dir, 'data') }); const base = `http://127.0.0.1:${s.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = []; const violations = [];
async function page() { const c = await browser.newContext({ viewport: { width: 1440, height: 1050 }, colorScheme: 'dark' }); const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); return p; }
async function audit(p, label) { const r = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze(); if (r.violations.length) violations.push({ label, issues: r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, reason: n.failureSummary })) })) }); }
async function shot(p, name) { await p.screenshot({ path: path.join(root, 'test-results', name + '.png'), fullPage: true }); }
async function openTheme(p) { await p.getByRole('button', { name: 'Оформление', exact: true }).click(); }
async function join(id, name, setup, spectator = false) { const p = await page(); if (setup) await setup(p); await p.goto(`${base}/?room=${id}`); await p.getByLabel('Ваше имя').fill(name); if (spectator) await p.getByLabel('Зайти зрителем').check(); await p.getByRole('button', { name: 'Присоединиться', exact: true }).click(); if (!spectator) await p.getByRole('button', { name: 'Я готов!', exact: true }).click(); return p; }
try {
  const h = await page(); await h.goto(base); await openTheme(h);
  for (const name of ['Dark', 'Midnight', 'Amethyst', 'Forest', 'Светлая']) assert.equal(await h.getByRole('radio', { name, exact: true }).count(), 1);
  await h.getByRole('radio', { name: 'Своя палитра', exact: true }).check();
  await h.getByRole('button', { name: 'Выбрать цвет #ffaf68', exact: true }).click();
  await h.getByLabel('Цвет акцента: HEX', { exact: true }).fill('#ff5500');
  await h.getByLabel('Оттенок фона: HEX', { exact: true }).fill('#662299');
  await h.waitForFunction(() => JSON.parse(localStorage.getItem('sk-custom-theme')).accent === '#ff5500');
  await audit(h, 'custom dark editor'); await shot(h, 'custom-dark-editor');
  await h.getByLabel('Цвет акцента: HEX', { exact: true }).fill('#nope');
  assert.equal(await h.getByLabel('Цвет акцента: HEX', { exact: true }).getAttribute('aria-invalid'), 'true');
  await h.getByLabel('Цвет акцента: HEX', { exact: true }).press('Tab');
  await h.getByLabel('Основа своей темы').selectOption('light');
  assert.equal(await h.getByLabel('Цвет акцента: HEX', { exact: true }).inputValue(), '#ff5500');
  await audit(h, 'custom light editor');
  await h.getByRole('button', { name: 'Готово', exact: true }).click();
  await audit(h, 'custom light home'); await shot(h, 'custom-light-home');
  await h.reload(); await h.waitForFunction(() => document.documentElement.dataset.theme === 'custom' && document.documentElement.dataset.customMode === 'light');
  await openTheme(h); assert.equal(await h.getByLabel('Оттенок фона: HEX', { exact: true }).inputValue(), '#662299');
  await h.getByRole('radio', { name: 'Dark', exact: true }).check();
  await h.waitForFunction(() => document.documentElement.style.getPropertyValue('--t-bg') === '');
  await h.getByRole('radio', { name: 'Своя палитра', exact: true }).check();
  assert.equal(await h.getByLabel('Цвет акцента: HEX', { exact: true }).inputValue(), '#ff5500');
  await h.setViewportSize({ width: 320, height: 800 });
  assert.ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await shot(h, 'custom-editor-mobile');
  await h.getByRole('button', { name: 'Готово', exact: true }).click(); await h.setViewportSize({ width: 1440, height: 1050 });
  console.log('✓ five presets remain; custom dark/light palettes, swatches, HEX, invalid input, persistence, reset and mobile layout');

  await h.getByRole('button', { name: 'Создать комнату', exact: true }).click();
  assert.equal(await h.getByLabel('Открытие кнопок').inputValue(), 'players');
  await h.getByLabel('Как вас зовут').fill('Ведущий'); await h.locator('input[type=file]').setInputFiles(fixture);
  await h.getByRole('dialog').getByRole('button', { name: 'Создать комнату', exact: true }).click();
  await h.getByRole('status').filter({ hasText: 'готов: 2 вопросов' }).waitFor(); const id = await h.locator('.room-code>b').innerText();
  await h.getByLabel('Открытие кнопок').selectOption('host'); await h.waitForFunction(() => document.querySelector('select').value === 'host');
  await h.getByLabel('Открытие кнопок').selectOption('players');
  await h.waitForFunction(() => document.querySelector('select').value === 'players');
  const a = await join(id, 'Аня'); let release; const gate = new Promise(resolve => { release = resolve; });
  const b = await join(id, 'Борис', p => p.route('**/media/**', async route => { await gate; await route.continue(); }));
  const spectator = await join(id, 'Зритель', null, true);
  assert.equal(await a.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await h.getByRole('button', { name: 'Начать игру', exact: true }).click(); await h.getByRole('button', { name: 'Проверка, 100', exact: true }).click();
  await a.getByRole('button', { name: 'Готов — открыть кнопки', exact: true }).waitFor();
  await a.getByRole('button', { name: 'Готов — открыть кнопки', exact: true }).click();
  await a.getByRole('button', { name: 'Вы готовы — ждём загрузки остальных', exact: true }).waitFor();
  assert.equal(await a.getByRole('progressbar').count(), 0);
  assert.equal(await h.getByRole('button', { name: 'Открыть самому', exact: true }).isDisabled(), true);
  assert.equal(await spectator.getByRole('button', { name: 'Готов — открыть кнопки', exact: true }).count(), 0);
  await audit(a, 'queued player readiness'); await shot(a, 'player-ready-waiting');
  release(); await a.getByRole('button', { name: /Я знаю ответ/ }).waitFor(); await b.getByRole('button', { name: /Я знаю ответ/ }).waitFor();
  assert.equal(await a.getByRole('textbox', { name: 'Ваш ответ' }).count(), 0); await h.getByText('Кнопки открыл: Аня', { exact: true }).waitFor();
  await b.getByRole('button', { name: /Я знаю ответ/ }).click(); await b.getByRole('textbox', { name: 'Ваш ответ' }).fill('Первый ответ');
  await b.getByRole('button', { name: 'Ответить', exact: true }).click(); await h.getByRole('button', { name: 'Верно', exact: true }).click();
  await b.waitForFunction(() => document.querySelector('.player-self .score-button')?.textContent === '100');
  await h.getByRole('button', { name: 'К таблице', exact: true }).click(); await h.getByRole('button', { name: 'Проверка, 200', exact: true }).click();
  await a.getByRole('button', { name: 'Пас', exact: true }).click();
  await a.getByRole('button', { name: /Пас — вы пропускаете вопрос/ }).waitFor();
  assert.equal(await a.getByRole('button', { name: 'Готов — открыть кнопки', exact: true }).count(), 0);
  await b.getByRole('button', { name: 'Готов — открыть кнопки', exact: true }).click(); await b.getByRole('button', { name: /Я знаю ответ/ }).waitFor();
  await audit(h, 'custom light question'); await audit(b, 'players open question'); await shot(b, 'player-opens-buttons');
  await b.getByRole('button', { name: 'Пас', exact: true }).click(); await h.getByRole('heading', { name: 'Второй ответ', exact: true }).waitFor();
  assert.deepEqual(errors, []); assert.deepEqual(violations, [], 'Accessibility checks');
  console.log('✓ first ready opens for everyone after delayed media; host not required, other player can buzz, spectators excluded, pass and next question reset');
} finally { await browser.close(); await s.close(); await rm(dir, { recursive: true, force: true }); }
