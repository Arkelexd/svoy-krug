import yauzl from 'yauzl';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const list = x => x == null ? [] : Array.isArray(x) ? x : [x];
const str = x => typeof x === 'object' && x !== null ? String(x['#text'] ?? '') : String(x ?? '');
const text = x => str(x).trim();
const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true, parseTagValue: false, trimValues: false, processEntities: true, htmlEntities: false });
const mediaTypes = {
  image: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.svg'],
  audio: ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.opus'],
  video: ['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.avi', '.wmv']
};
const MAX_XML = 12 * 1024 * 1024;
const MAX_TOTAL = 600 * 1024 * 1024;

async function readZip(file) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, decodeStrings: true }, (error, zip) => {
      if (error) return reject(new Error('Не удалось открыть SIQ. Нужен корректный ZIP-пакет с файлом content.xml.'));
      const files = new Map(); let total = 0; let count = 0; let stopped = false;
      const fail = err => { if (!stopped) { stopped = true; zip.close(); reject(err); } };
      zip.on('error', fail);
      zip.on('entry', entry => {
        if (stopped) return;
        const name = decode(entry.fileName).replaceAll('\\', '/');
        if (++count > 5000 || name.split('/').some(p => p === '..') || name.startsWith('/') || /^[a-z]:/i.test(name)) return fail(new Error('Небезопасная структура архива SIQ.'));
        if (/\/$/.test(name)) { zip.readEntry(); return; }
        total += entry.uncompressedSize;
        if (total > MAX_TOTAL || entry.uncompressedSize > 200 * 1024 * 1024) return fail(new Error('Распакованный пакет слишком большой (лимит 600 МБ, один файл — 200 МБ).'));
        const isXml = name.toLowerCase() === 'content.xml';
        const isMedia = Object.values(mediaTypes).flat().includes(path.extname(name).toLowerCase());
        if (!isXml && !isMedia) { zip.readEntry(); return; }
        if (isXml && entry.uncompressedSize > MAX_XML) return fail(new Error('Описание пакета слишком большое.'));
        zip.openReadStream(entry, (err, stream) => {
          if (err) return fail(err);
          const chunks = []; let size = 0;
          stream.on('data', chunk => { size += chunk.length; if (size > entry.uncompressedSize || size > MAX_TOTAL) { stream.destroy(); fail(new Error('Неверный размер файла в архиве.')); } else chunks.push(chunk); });
          stream.on('error', fail);
          stream.on('end', () => { if (stopped) return; files.set(name.toLowerCase(), { name, buffer: Buffer.concat(chunks) }); zip.readEntry(); });
        });
      });
      zip.on('end', () => { if (!stopped) resolve(files); });
      zip.readEntry();
    });
  });
}

export async function importSiq(file, dataDir) {
  const files = await readZip(file);
  const xml = files.get('content.xml')?.buffer.toString('utf8');
  if (!xml) throw new Error('В архиве отсутствует content.xml — это не пакет SIQ.');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('XML с внешними сущностями не поддерживается.');
  if (XMLValidator.validate(xml) !== true) throw new Error('В content.xml найдена ошибка XML.');
  const root = parser.parse(xml)?.package;
  if (!root) throw new Error('Не найдено описание пакета вопросов.');
  const id = randomUUID();
  const dir = path.join(dataDir, 'media', id);
  const warnings = new Set(); const saved = new Map();
  await mkdir(dir, { recursive: true });
  try {
    async function contentItem(atom) {
      const type = atom?.['@_type'] || 'text';
      const value = text(atom);
      if (type === 'marker') return null;
      if (type === 'text' || type === 'oral') return value ? { type: 'text', value, placement: atom?.['@_placement'] || 'screen' } : null;
      if (!mediaTypes[type]) { warnings.add('HTML, исполняемые сценарии и нестандартные типы контента пропущены.'); return { type: 'notice', value: `Контент типа «${type}» не поддерживается.` }; }
      const prefix = { image: 'Images', audio: 'Audio', video: 'Video' }[type];
      const ref = decode(value.replace(/^@/, '')).replaceAll('\\', '/');
      const candidates = [`${prefix}/${ref}`, ref];
      const entry = candidates.map(n => files.get(n.toLowerCase())).find(Boolean);
      if (!entry) { warnings.add('Часть медиа не найдена в архиве. Внешние ссылки не загружаются.'); return { type: 'notice', value: `Медиафайл недоступен: ${value}` }; }
      const ext = path.extname(entry.name).toLowerCase();
      if (!mediaTypes[type].includes(ext)) { warnings.add('Неподдерживаемые расширения медиа пропущены.'); return null; }
      if (!saved.has(entry.name)) {
        const name = createHash('sha256').update(entry.name).digest('hex').slice(0, 24) + ext;
        await writeFile(path.join(dir, name), entry.buffer);
        saved.set(entry.name, `/media/${id}/${name}`);
      }
      if (['.avi', '.wmv', '.mov'].includes(ext)) warnings.add('Для AVI, WMV и некоторых MOV может понадобиться преобразование в MP4/WebM.');
      return { type, src: saved.get(entry.name), value: entry.name, placement: atom?.['@_placement'] || 'screen' };
    }
    const rounds = [];
    for (const [r, round] of list(root.rounds?.round).entries()) {
      const themes = [];
      for (const [t, theme] of list(round.themes?.theme).entries()) {
        const questions = [];
        for (const [q, question] of list(theme.questions?.question).entries()) {
          if (Number(question['@_price']) < 0) continue;
          const type = question['@_type'] || question.type?.['@_name'] || 'simple';
          const params = list(question.params?.param);
          let before = []; let after = [];
          if (question.scenario) {
            let answer = false;
            for (const atom of list(question.scenario.atom)) {
              if (atom?.['@_type'] === 'marker') { answer = true; continue; }
              (answer ? after : before).push(atom);
            }
          } else {
            before = list(params.find(p => p['@_name'] === 'question')?.item);
            after = list(params.find(p => p['@_name'] === 'answer')?.item);
          }
          if (type !== 'simple' || question.script) warnings.add('Аукционы, «кот в мешке», финалы и авторские сценарии играются как обычные вопросы; ведущий может вручную изменить очки.');
          const content = (await Promise.all(before.map(contentItem))).filter(Boolean);
          const answerContent = (await Promise.all(after.map(contentItem))).filter(Boolean);
          if (!content.length) warnings.add('Некоторые вопросы не содержат стандартного текста или медиа.');
          questions.push({
            id: `r${r}t${t}q${q}`, price: Math.max(0, Number(question['@_price']) || 0), type,
            content: content.length ? content : [{ type: 'notice', value: 'У вопроса нет стандартного содержимого. Ведущий может пропустить его.' }],
            answers: list(question.right?.answer).map(text).filter(Boolean), answerContent,
            comments: text(question.info?.comments).slice(0, 10000),
            hostComments: text(question.info?.showmanComments).slice(0, 10000)
          });
        }
        if (questions.length) themes.push({ id: `r${r}t${t}`, name: text(theme['@_name']) || `Тема ${t + 1}`, questions });
      }
      if (themes.length) rounds.push({ id: `r${r}`, name: text(round['@_name']) || `Раунд ${r + 1}`, type: round['@_type'] || 'standard', themes });
    }
    if (!rounds.length) throw new Error('В пакете нет вопросов с неотрицательной стоимостью.');
    const totalQuestions = rounds.reduce((s, r) => s + r.themes.reduce((n, t) => n + t.questions.length, 0), 0);
    if (rounds.length > 100 || totalQuestions > 10000) throw new Error('В пакете слишком много раундов или вопросов.');
    const pack = { id, name: text(root['@_name']) || 'Без названия', version: text(root['@_version']), author: list(root.info?.authors?.author).map(text).join(', '), description: text(root.info?.comments).slice(0, 10000), warnings: [...warnings], createdAt: Date.now(), rounds };
    await mkdir(path.join(dataDir, 'packages'), { recursive: true });
    await writeFile(path.join(dataDir, 'packages', `${id}.json`), JSON.stringify(pack));
    return pack;
  } catch (e) { await rm(dir, { recursive: true, force: true }); throw e; }
}
