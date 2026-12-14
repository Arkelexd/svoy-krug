import { packager } from '@electron/packager';
import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const outputs = await packager({
  dir: root, out: path.join(root, 'release'), name: 'SvoyKrug', appVersion: version,
  platform: 'win32', arch: 'x64', overwrite: true, asar: true, prune: true,
  icon: path.join(root, 'desktop', 'icon.ico'),
  ignore: [/^\/release($|\/)/, /^\/delivery($|\/)/, /^\/src($|\/)/, /^\/tests($|\/)/, /^\/test-results($|\/)/, /^\/data($|\/)/, /^\/scripts($|\/)/, /^\/\.git/, /^\/\.agents/, /^\/test-home.png$/, /^\/VALIDATION.json$/, /\/vite.config.js$/, /\/package-lock.json$/],
  // Packager 19 edits PE resources in JavaScript and needs no Wine.
  windowsSign: false,
  win32metadata: { CompanyName: 'Svoy Krug', FileDescription: 'Svoy Krug — LAN quiz game', ProductName: 'Svoy Krug' }
});
for (const dir of outputs) {
  await cp(path.join(root, 'README.md'), path.join(dir, 'НАЧНИТЕ-ЗДЕСЬ.txt'));
  await cp(path.join(root, 'TESTING.md'), path.join(dir, 'ПРОВЕРКИ.txt'));
  await cp(path.join(root, 'RELEASE_NOTES.md'), path.join(dir, 'ЧТО-НОВОГО.txt'));
  await cp(path.join(root, 'packages'), path.join(dir, 'Пакеты'), { recursive: true });
  await writeFile(path.join(dir, 'ЗАПУСТИТЬ.cmd'), '@echo off\r\ncd /d "%~dp0"\r\nstart "" "%~dp0SvoyKrug.exe"\r\n');
  console.log(`Готово: ${dir}`);
}
