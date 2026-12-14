const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
let server, window, quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(async () => {
    try {
      const { startServer } = await import('../server/index.js');
      for (let port = 3000; port <= 3010; port++) {
        try { server = await startServer({ port, dataDir: path.join(app.getPath('userData'), 'game-data') }); break; }
        catch (error) { if (error.code !== 'EADDRINUSE' || port === 3010) throw error; }
      }
      const home = `http://localhost:${server.port}`;
      window = new BrowserWindow({ width: 1440, height: 960, minWidth: 900, minHeight: 650, title: 'Свой круг — Своя игра с друзьями', backgroundColor: '#f6f7f3', icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, spellcheck: false } });
      window.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
      window.webContents.on('will-navigate', (event, url) => { if (!/^https?:\/\//i.test(url)) event.preventDefault(); });
      window.webContents.session.setPermissionRequestHandler((contents, permission, callback) => callback(false));
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { label: 'Игра', submenu: [{ label: 'Вернуться на свой сервер', accelerator: 'Ctrl+Home', click: () => window.loadURL(home) }, { type: 'separator' }, { label: 'Папка с пакетами', click: () => shell.openPath(path.join(app.getPath('userData'), 'game-data')) }, { type: 'separator' }, { label: 'Выход', click: () => window.close() }] },
        { label: 'Правка', submenu: [{ role: 'undo', label: 'Отменить' }, { role: 'redo', label: 'Повторить' }, { type: 'separator' }, { role: 'cut', label: 'Вырезать' }, { role: 'copy', label: 'Копировать' }, { role: 'paste', label: 'Вставить' }, { role: 'selectAll', label: 'Выделить всё' }] },
        { label: 'Вид', submenu: [{ role: 'reload', label: 'Обновить' }, { role: 'togglefullscreen', label: 'Во весь экран' }, { role: 'resetzoom', label: 'Масштаб 100%' }, { role: 'zoomin', label: 'Увеличить' }, { role: 'zoomout', label: 'Уменьшить' }] }
      ]));
      window.on('close', async event => {
        if (quitting || ![...server.rooms.values()].some(r => ['lobby', 'board', 'question', 'reveal'].includes(r.phase))) return;
        event.preventDefault();
        const result = await dialog.showMessageBox(window, { type: 'question', title: 'Закрыть Свой круг?', message: 'Сервер выключится, а текущие комнаты и очки будут потеряны.', detail: 'Загруженные пакеты останутся на компьютере. Друзья смогут вернуться после создания новой комнаты.', buttons: ['Продолжить играть', 'Закрыть приложение'], defaultId: 0, cancelId: 0 });
        if (result.response === 1) { quitting = true; window.close(); }
      });
      await window.loadURL(home);
    } catch (error) { dialog.showErrorBox('Не удалось запустить игру', error.message); app.quit(); }
  });
  app.on('window-all-closed', async () => { if (server) await server.close(); app.quit(); });
}
