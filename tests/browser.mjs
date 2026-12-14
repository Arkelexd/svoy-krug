import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = await mkdtemp(path.join(os.tmpdir(), 'sk-browser-'));
await mkdir(path.join(root, 'test-results'), { recursive: true });
const server = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir });
const base = `http://127.0.0.1:${server.port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [];
const accessibilityErrors = [];
const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1024 }, colorScheme: 'light' });
const host = await hostContext.newPage();
for (const context of [hostContext]) context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
host.on('pageerror', e => errors.push(e.message));
const shot = (page, file) => page.screenshot({ path: path.join(root, 'test-results', `${file}.png`), fullPage: true });
const overflow = async (page, label) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Horizontal overflow: ${label}`);
const accessibility = async (page, label) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  if (r.violations.length) accessibilityErrors.push({ label, issues: r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, reason: n.failureSummary })) })) });
};
const themeNames = { dark: 'Dark', midnight: 'Midnight', amethyst: 'Amethyst', forest: 'Forest', light: 'Светлая' };
async function chooseTheme(page, id) {
  await page.getByRole('button', { name: 'Оформление', exact: true }).click();
  await page.getByRole('radio', { name: themeNames[id], exact: true }).check();
  await page.waitForFunction(value => document.documentElement.dataset.theme === value, id);
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
}
try {
  const systemContext = await browser.newContext({ colorScheme: 'dark' });
  const systemPage = await systemContext.newPage(); await systemPage.goto(base);
  await systemPage.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await systemContext.close();
  await host.goto(base);
  await host.getByRole('heading', { name: 'Собирайте своих.' }).waitFor();
  for (const width of [320, 768, 1024, 1440]) {
    await host.setViewportSize({ width, height: 1024 }); await overflow(host, `home-${width}`); await shot(host, `home-${width}`);
  }
  await accessibility(host, 'home');
  const backgrounds = new Set();
  for (const id of ['dark', 'midnight', 'amethyst', 'forest', 'light']) {
    await chooseTheme(host, id);
    await accessibility(host, `${id} home`);
    backgrounds.add(await host.evaluate(() => getComputedStyle(document.documentElement).backgroundColor));
    await shot(host, `palette-${id}`);
  }
  assert.equal(backgrounds.size, 5);
  await chooseTheme(host, 'dark');
  await host.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await host.reload();
  await host.getByRole('button', { name: 'Оформление', exact: true }).waitFor();
  assert.equal(await host.evaluate(() => localStorage.getItem('sk-theme')), 'dark');
  await accessibility(host, 'dark home');
  await host.getByRole('button', { name: 'Оформление', exact: true }).click();
  assert.equal(await host.getByRole('radio', { name: 'Dark', exact: true }).isChecked(), true);
  await accessibility(host, 'theme picker'); await shot(host, 'theme-picker');
  await host.getByRole('button', { name: 'Готово', exact: true }).click();
  for (const width of [320, 768, 1024, 1440]) {
    await host.setViewportSize({ width, height: 1024 }); await overflow(host, `dark-home-${width}`); await shot(host, `home-dark-${width}`);
  }
  await host.getByRole('button', { name: 'Создать комнату', exact: true }).click();
  await accessibility(host, 'create dialog');
  await host.getByLabel('Как вас зовут').fill('Михаил'); await host.getByLabel('Открытие кнопок').selectOption('host'); await host.getByLabel('Название комнаты').fill('Пятница со своими');
  await host.getByRole('dialog').getByRole('button', { name: 'Создать комнату', exact: true }).click();
  await host.getByRole('heading', { name: 'Пятница со своими' }).waitFor();
  const roomId = await host.locator('.room-code>b').innerText();
  await host.locator('input[type="file"]').setInputFiles(path.join(root, 'packages', 'Хорошая-компания.siq'));
  await host.getByRole('status').filter({ hasText: 'готов: 60 вопросов' }).waitFor();
  console.log('✓ SIQ uploaded through real browser form');
  const players = [];
  for (const name of ['Аня', 'Борис']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' }); const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message)); await page.goto(`${base}/?room=${roomId}`);
    await page.getByLabel('Ваше имя').fill(name);
    await page.getByRole('button', { name: 'Присоединиться', exact: true }).click();
    await page.getByRole('button', { name: 'Я готов!', exact: true }).click(); players.push(page);
  }
  const [a, b] = players;
  assert.equal(await a.evaluate(() => document.documentElement.dataset.theme), 'light');
  await chooseTheme(a, 'dark');
  await a.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.equal(await b.evaluate(() => document.documentElement.dataset.theme), 'light');
  console.log('✓ theme follows system preference, toggles per player, and survives reload');
  await a.getByRole('textbox', { name: 'Сообщение в чат' }).fill('Привет, свои!');
  await a.getByRole('button', { name: 'Отправить сообщение' }).click(); await host.getByText('Привет, свои!').waitFor();
  await shot(host, 'lobby-host'); await shot(a, 'lobby-player');
  await accessibility(host, 'lobby');
  await accessibility(b, 'light lobby');
  await host.getByRole('button', { name: 'Начать игру', exact: true }).click();
  await host.getByRole('button', { name: 'Кино и сериалы, 100', exact: true }).click();
  await a.getByText('ЧИТАЕМ ВОПРОС', { exact: true }).waitFor();
  assert.equal(await a.getByText('Гарри Поттер', { exact: false }).count(), 0);
  await host.getByRole('button', { name: 'Открыть кнопки', exact: true }).click();
  await a.getByRole('progressbar', { name: 'Осталось времени', exact: true }).waitFor();
  await a.getByRole('button', { name: /Я знаю ответ/ }).waitFor(); await a.keyboard.press('Space');
  await a.getByRole('textbox', { name: 'Ваш ответ' }).waitFor();
  assert.equal(await b.getByRole('textbox', { name: 'Ваш ответ' }).count(), 0);
  await a.getByRole('textbox', { name: 'Ваш ответ' }).fill('Гарри Поттер');
  await a.getByRole('button', { name: 'Ответить', exact: true }).click();
  await host.getByText('«Гарри Поттер»', { exact: true }).waitFor();
  await shot(host, 'question-host'); await shot(a, 'question-player');
  await accessibility(host, 'host question');
  await accessibility(a, 'player question');
  await accessibility(b, 'light player question');
  await host.getByRole('button', { name: 'Неверно', exact: true }).click();
  await host.getByRole('button', { name: 'Отменить оценку', exact: true }).click();
  await a.waitForFunction(() => document.querySelector('.player-self .score-button')?.textContent === '0');
  await host.getByText('«Гарри Поттер»', { exact: true }).waitFor();
  assert.equal(await a.locator('.player-self .score-button').innerText(), '0');
  await host.getByRole('button', { name: 'Верно', exact: true }).click();
  await a.getByRole('heading', { name: 'Гарри Поттер', exact: true }).waitFor();
  assert.equal((await a.locator('.score-button').allTextContents()).some(v => v === '100'), true);
  await host.getByRole('button', { name: 'К таблице', exact: true }).click();
  await a.getByRole('button', { name: 'Наука рядом, 200', exact: true }).click();
  await host.getByRole('button', { name: 'Открыть кнопки', exact: true }).click();
  await b.getByRole('button', { name: /Я знаю ответ/ }).click();
  await host.getByRole('button', { name: 'Неверно', exact: true }).click();
  await a.getByRole('button', { name: /Я знаю ответ/ }).waitFor();
  await host.getByRole('button', { name: 'Пауза', exact: true }).click();
  await a.getByText('Игра на паузе', { exact: true }).waitFor();
  assert.equal(await a.getByRole('button', { name: /Я знаю ответ/ }).count(), 0);
  assert.equal(await a.getByRole('button', { name: 'Пас', exact: true }).isDisabled(), true);
  await host.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await a.getByRole('textbox', { name: 'Сообщение в чат' }).focus();
  await a.keyboard.press('p');
  assert.equal(await a.getByRole('button', { name: 'Пас', exact: true }).isEnabled(), true);
  await a.locator('.question-stage').click(); await a.keyboard.press('KeyP');
  await a.getByRole('heading', { name: 'Золото', exact: true }).waitFor();
  await host.getByRole('button', { name: 'К таблице', exact: true }).click();
  await host.getByRole('button', { name: 'Всё обо всём, 100', exact: true }).click();
  await a.getByRole('button', { name: 'Пас', exact: true }).click();
  await a.getByRole('button', { name: /Пас — вы пропускаете вопрос/ }).waitFor();
  assert.equal(await b.getByRole('heading', { name: '64', exact: true }).count(), 0);
  await a.reload(); await a.getByRole('button', { name: /Пас — вы пропускаете вопрос/ }).waitFor();
  assert.equal(await a.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await accessibility(a, 'passed question');
  await shot(a, 'passed-question-dark');
  await b.getByRole('button', { name: 'Пас', exact: true }).click();
  await host.getByRole('heading', { name: '64', exact: true }).waitFor();
  assert.equal((await a.locator('.score-button').allTextContents()).includes('100'), true);
  assert.equal((await b.locator('.score-button').allTextContents()).includes('-200'), true);
  await shot(host, 'everyone-passed-dark');
  await host.getByRole('button', { name: 'К таблице', exact: true }).click();
  await host.getByRole('button', { name: 'Вокруг света, 100', exact: true }).click();
  await host.getByRole('button', { name: 'Открыть кнопки', exact: true }).click();
  await a.getByRole('button', { name: /Я знаю ответ/ }).waitFor();
  await host.getByRole('button', { name: 'Показать ответ', exact: true }).click();
  await host.getByRole('button', { name: 'К таблице', exact: true }).click();
  await a.reload(); await a.getByRole('heading', { name: 'Пятница со своими' }).waitFor();
  assert.equal((await a.locator('.score-button').allTextContents()).includes('100'), true);
  console.log('✓ two players: chat, first buzzer, written answer, scoring, undo, pass/P, all-pass reveal, pause, reconnect');
  await shot(host, 'board-host');
  for (const width of [320, 768, 1024, 1440]) {
    await host.setViewportSize({ width, height: 1024 }); await overflow(host, `board-${width}`); await shot(host, `board-${width}`);
  }
  await accessibility(host, 'dark board');
  await chooseTheme(host, 'light');
  await host.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await accessibility(host, 'light board');
  for (const id of ['midnight', 'amethyst', 'forest']) {
    await chooseTheme(host, id); await accessibility(host, `${id} board`); await shot(host, `board-${id}`);
  }
  await chooseTheme(host, 'dark');
  await host.getByRole('button', { name: 'Завершить игру', exact: true }).click();
  await host.getByRole('dialog').getByRole('button', { name: 'Подвести итоги', exact: true }).click();
  await a.getByRole('heading', { name: 'Аня', exact: true }).waitFor(); await shot(host, 'results');
  await accessibility(host, 'results');
  await host.getByRole('button', { name: 'Сыграть ещё', exact: true }).click();
  await host.getByRole('button', { name: 'Начать игру', exact: true }).waitFor();
  await shot(host, 'reset-lobby');
  assert.deepEqual(errors, []);
  assert.deepEqual(accessibilityErrors, [], 'Accessibility checks');
  console.log('✓ responsive layout 320/768/1024/1440, results, reset, accessibility, no browser exceptions');
} finally { await browser.close(); await server.close(); await rm(dir, { recursive: true, force: true }); }
