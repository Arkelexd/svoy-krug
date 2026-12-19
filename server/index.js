import express from 'express';
import multer from 'multer';
import { Server } from 'socket.io';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDemo, packageSummary } from './demo.js';
import { importSiq } from './siq.js';
import { Room, clean } from './game.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function startServer({ port = Number(process.env.PORT) || 3000, host = '0.0.0.0', dataDir = process.env.DATA_DIR || path.join(root, 'data'), development = false, downloadsDir = process.env.DOWNLOAD_DIR } = {}) {
  await mkdir(path.join(dataDir, 'uploads'), { recursive: true });
  await mkdir(path.join(dataDir, 'packages'), { recursive: true });
  const packs = new Map([['demo', makeDemo()]]);
  for (const file of await readdir(path.join(dataDir, 'packages'))) {
    if (!file.endsWith('.json')) continue;
    try { const p = JSON.parse(await readFile(path.join(dataDir, 'packages', file), 'utf8')); if (p.id && p.rounds?.length) packs.set(p.id, p); } catch { /* Ignore interrupted imports. */ }
  }
  const rooms = new Map(); const rate = new Map(); let importBusy = false;
  const app = express(); app.disable('x-powered-by');
  const http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 16 * 1024, pingTimeout: 20000 });
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    if (!development) res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
    next();
  });
  app.use('/api', express.json({ limit: '16kb' }));
  function limit(key, max = 30, ms = 60000) {
    const now = Date.now(); let item = rate.get(key);
    if (!item || now - item.at > ms) { item = { at: now, count: 0 }; rate.set(key, item); }
    if (++item.count > max) throw new Error('Слишком много запросов. Подождите немного.');
  }
  function auth(req) {
    const room = rooms.get(clean(req.params.id || req.body?.roomId, 6).toUpperCase());
    const member = room?.authenticate(req.headers.authorization?.replace(/^Bearer /, ''));
    if (!room || !member || member.id !== room.hostId) { const e = new Error('Нужны права ведущего.'); e.status = 403; throw e; }
    return room;
  }
  function broadcast(room) {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.roomId !== room.id) continue;
      const member = room.members.get(socket.data.memberId);
      if (!member) { socket.emit('revoked', 'Ведущий удалил вас из комнаты.'); socket.disconnect(true); }
      else socket.emit('state', room.view(member));
    }
  }
  app.get('/api/health', (req, res) => res.json({ ok: true, version: '1.4.0' }));
  // Enabled only on the preview server; no archives are bundled into the desktop app.
  if (downloadsDir) {
    app.get('/download.html', (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(root, 'delivery', 'download.html'));
    });
    const downloads = new Set(['SvoyKrug-Windows-x64.zip', 'SvoyKrug-source.zip', 'SvoyKrug-1.4.0-Windows-x64.zip', 'SvoyKrug-1.4.0-source.zip', 'SHA256SUMS.txt']);
    app.get('/downloads/:name', (req, res) => {
      if (!downloads.has(req.params.name)) return res.status(404).json({ error: 'Файл не найден.' });
      res.setHeader('Cache-Control', 'no-store');
      res.download(path.join(downloadsDir, req.params.name), req.params.name);
    });
  }
  app.get('/api/info', (req, res) => {
    const addresses = [];
    for (const [name, nets] of Object.entries(networkInterfaces())) for (const net of nets || []) {
      if (net.family === 'IPv4' && !net.internal) addresses.push({ name, ip: net.address, vpn: /^26\./.test(net.address) || /radmin/i.test(name), url: `http://${net.address}:${http.address()?.port || port}` });
    }
    res.json({ addresses, port: http.address()?.port || port });
  });
  app.get('/api/packages', (req, res) => res.json([...packs.values()].map(packageSummary)));
  app.get('/api/rooms', (req, res) => res.json([...rooms.values()].filter(r => r.phase !== 'finished').map(r => ({ id: r.id, name: r.name, locked: !!r.passwordHash, phase: r.phase, players: r.players.length }))));
  app.post('/api/rooms', (req, res) => {
    limit(`create:${req.ip}`, 12); if (rooms.size >= 30) throw new Error('Слишком много комнат. Перезапустите приложение ведущего.');
    const pack = packs.get(req.body.packageId || 'demo'); if (!pack) throw new Error('Пакет не найден.');
    const room = new Room({ ...req.body, pack }); rooms.set(room.id, room);
    res.json({ roomId: room.id, token: room.host.token });
  });
  app.post('/api/rooms/:id/join', (req, res) => {
    limit(`join:${req.ip}`, 20);
    const room = rooms.get(clean(req.params.id, 6).toUpperCase()); if (!room) throw new Error('Комната не найдена. Проверьте код и адрес ведущего.');
    const member = room.join(req.body); broadcast(room);
    res.json({ roomId: room.id, token: member.token });
  });
  app.put('/api/rooms/:id/package', (req, res) => {
    const room = auth(req); const pack = packs.get(req.body.packageId); if (!pack) throw new Error('Пакет не найден.');
    room.setPack(pack); broadcast(room); res.json(packageSummary(pack));
  });
  const upload = multer({ dest: path.join(dataDir, 'uploads'), limits: { fileSize: 200 * 1024 * 1024, files: 1, fields: 0 }, fileFilter: (req, file, cb) => cb(/\.siq$/i.test(file.originalname) ? null : new Error('Выберите файл с расширением .siq.'), /\.siq$/i.test(file.originalname)) });
  app.post('/api/rooms/:id/upload', (req, res, next) => {
    try {
      const room = auth(req); if (room.phase !== 'lobby') throw new Error('Загружать пакеты можно до начала игры.');
      if (importBusy) throw new Error('Другой пакет уже импортируется. Подождите.');
      limit(`upload:${req.ip}`, 10); req.gameRoom = room; importBusy = true; next();
    } catch (e) { next(e); }
  }, (req, res, next) => {
    upload.single('package')(req, res, err => { if (err) { importBusy = false; next(err); } else next(); });
  }, async (req, res, next) => {
    try {
      if (!req.file) throw new Error('Файл не выбран.');
      const pack = await importSiq(req.file.path, dataDir); packs.set(pack.id, pack);
      // A host may have started the game while a large archive was being parsed.
      if (req.gameRoom.phase === 'lobby') req.gameRoom.setPack(pack);
      broadcast(req.gameRoom); res.json(packageSummary(pack));
    } catch (e) { next(e); }
    finally { importBusy = false; if (req.file) await unlink(req.file.path).catch(() => {}); }
  });
  app.get('/packages/:name', (req, res) => {
    if (req.params.name !== 'Хорошая-компания.siq') return res.status(404).json({ error: 'Пакет не найден.' });
    res.download(path.join(root, 'packages', 'Хорошая-компания.siq'));
  });
  app.use('/media', (req, res, next) => { res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"); next(); }, express.static(path.join(dataDir, 'media'), { dotfiles: 'deny', fallthrough: false, maxAge: '7d', acceptRanges: true }));

  io.on('connection', socket => {
    socket.on('authenticate', (payload, ack) => {
      try {
        limit(`auth:${socket.handshake.address}`, 100);
        const room = rooms.get(clean(payload?.roomId, 6).toUpperCase()); const member = room?.authenticate(payload?.token);
        if (!room || !member) throw new Error('Сессия не найдена. Подключитесь к комнате заново.');
        if (socket.data.roomId) {
          const old = rooms.get(socket.data.roomId); const p = old?.members.get(socket.data.memberId); if (p) old.disconnect(p, socket.id);
        }
        socket.data.roomId = room.id; socket.data.memberId = member.id;
        room.connect(member, socket.id); broadcast(room); if (typeof ack === 'function') ack({ ok: true });
      } catch (e) { if (typeof ack === 'function') ack({ error: e.message }); }
    });
    socket.on('action', (payload, ack) => {
      try {
        limit(`socket:${socket.id}`, 100, 10000);
        const room = rooms.get(socket.data.roomId); const member = room?.members.get(socket.data.memberId);
        if (!room || !member) throw new Error('Сначала подключитесь к комнате.');
        room.action(member, payload?.type, payload?.data); broadcast(room);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (e) { if (typeof ack === 'function') ack({ error: e.message }); }
    });
    socket.on('disconnect', () => {
      const room = rooms.get(socket.data.roomId); const member = room?.members.get(socket.data.memberId);
      if (room && member) { room.disconnect(member, socket.id); broadcast(room); }
    });
  });
  const timer = setInterval(() => { for (const room of rooms.values()) if (room.tick()) broadcast(room); }, 200); timer.unref();
  const cleaner = setInterval(() => {
    const now = Date.now(); for (const [key, entry] of rate) if (now - entry.at > 120000) rate.delete(key);
    for (const [id, room] of rooms) if (now - room.lastActivity > 12 * 3600000 && ![...room.members.values()].some(p => p.sockets.size)) rooms.delete(id);
  }, 60000); cleaner.unref();

  let vite;
  if (development) {
    const { createServer: createVite } = await import('vite');
    vite = await createVite({ root, server: { middlewareMode: true, hmr: { server: http } }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(root, 'dist')));
    app.get('/{*path}', (req, res) => {
      if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Неизвестный запрос.' });
      res.sendFile(path.join(root, 'dist', 'index.html'));
    });
  }
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Пакет превышает лимит 200 МБ.' : err.message || 'Не удалось выполнить запрос.';
    res.status(err.status || 400).json({ error: message });
  });
  await new Promise((resolve, reject) => { http.once('error', reject); http.listen(port, host, resolve); });
  return { app, http, io, rooms, packs, port: http.address().port, close: async () => { clearInterval(timer); clearInterval(cleaner); if (vite) await vite.close(); await new Promise(resolve => io.close(resolve)); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startServer({ development: process.env.NODE_ENV !== 'production' });
  console.log(`Свой круг: http://localhost:${server.port} · сервер слушает все сетевые интерфейсы`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await server.close(); process.exit(0); });
}
