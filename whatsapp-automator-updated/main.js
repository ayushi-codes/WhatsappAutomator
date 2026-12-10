'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');

// ── Services ─────────────────────────────────────────────────────────────────
const Store     = require('./src/store');
const WAClient  = require('./src/whatsapp');
const Sender    = require('./src/sender');
const Scheduler = require('./src/scheduler');
const { parseBulkNumbers } = require('./src/phoneUtils');

function getWritableAppData() {
  const preferred = path.join(app.getPath('userData'), 'data');
  const fallback  = path.join(app.getAppPath(), '.app-data');

  for (const [dir, isFallback] of [[preferred, false], [fallback, true]]) {
    try {
      require('fs').mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, '.write-test');
      require('fs').writeFileSync(probe, 'ok', 'utf-8');
      require('fs').unlinkSync(probe);
      if (isFallback) {
        app.setPath('userData', fallback);
        app.setPath('cache', path.join(fallback, 'Cache'));
        app.setPath('sessionData', path.join(fallback, 'Session'));
      }
      return dir;
    } catch {}
  }

  throw new Error('Unable to create a writable app data directory');
}

const dataDir      = getWritableAppData();
const authDataPath = path.join(path.dirname(dataDir), '.wwebjs_auth');
const store        = new Store(dataDir);
const waClient     = new WAClient(authDataPath);
const sender    = new Sender(store);

let mainWindow;
let scheduler;

// ── Window ────────────────────────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width           : 1280,
    height          : 820,
    minWidth        : 900,
    minHeight       : 600,
    backgroundColor : '#0f1117',
    show            : false,
    webPreferences  : {
      preload            : path.join(__dirname, 'preload.js'),
      contextIsolation   : true,
      nodeIntegration    : false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    // Start WhatsApp after the window is visible
    initWhatsApp();
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ── WhatsApp client wiring ────────────────────────────────────────────────────
function push(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

let lastBrowser = 'unknown';
function initWhatsApp() {
  waClient.on('browser',       (b)   => { lastBrowser = b; push('wa:browser', b); });
  waClient.on('qr',            (url) => push('wa:qr',            url));
  waClient.on('loading',       (d)   => push('wa:loading',       d));
  waClient.on('authenticated', ()    => push('wa:authenticated',  null));
  waClient.on('ready',         ()    => push('wa:ready',          null));
  waClient.on('disconnected',  (r)   => push('wa:disconnected',   r));
  waClient.on('reconnecting',  (d)   => push('wa:reconnecting',   d));
  waClient.on('auth_failure',  (m)   => push('wa:auth_failure',   m));
  waClient.on('error',         (e)   => push('wa:error',          e));

  scheduler = new Scheduler(store, sender, waClient, push);
  scheduler.start();

  waClient.initialize();
}

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(createWindow);

app.on('window-all-closed', async () => {
  if (scheduler) scheduler.stop();
  await waClient.destroy();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ── IPC: WhatsApp ─────────────────────────────────────────────────────────────
ipcMain.handle('wa:browser',   () => lastBrowser);
ipcMain.handle('wa:status',    () => waClient.getStatus());
ipcMain.handle('wa:reconnect', () => waClient.initialize());
ipcMain.handle('wa:logout', async () => {
  // Destroy session, delete auth folder, then re-init to get fresh QR
  await waClient.destroy();
  const fs   = require('fs');
  const authPath = authDataPath;
  if (fs.existsSync(authPath)) fs.rmSync(authPath, { recursive: true, force: true });
  waClient._destroyed  = false;
  waClient._attempts   = 0;
  await waClient.initialize();
  return true;
});

// ── IPC: Contacts ─────────────────────────────────────────────────────────────
ipcMain.handle('contacts:getAll',     ()          => store.getContacts());
ipcMain.handle('contacts:add',        (_, d)      => store.addContact(d));
ipcMain.handle('contacts:update',     (_, id, d)  => store.updateContact(id, d));
ipcMain.handle('contacts:delete',     (_, id)     => store.deleteContact(id));
ipcMain.handle('contacts:bulkDelete', (_, ids)    => store.bulkDeleteContacts(ids));

// ── IPC: Groups ───────────────────────────────────────────────────────────────
ipcMain.handle('groups:getAll',  ()         => store.getGroups());
ipcMain.handle('groups:add',     (_, d)     => store.addGroup(d));
ipcMain.handle('groups:update',  (_, id, d) => store.updateGroup(id, d));
ipcMain.handle('groups:delete',  (_, id)    => store.deleteGroup(id));

// ── IPC: Templates ────────────────────────────────────────────────────────────
ipcMain.handle('templates:getAll',  ()         => store.getTemplates());
ipcMain.handle('templates:add',     (_, d)     => store.addTemplate(d));
ipcMain.handle('templates:update',  (_, id, d) => store.updateTemplate(id, d));
ipcMain.handle('templates:delete',  (_, id)    => store.deleteTemplate(id));

// ── IPC: Scheduled ────────────────────────────────────────────────────────────
ipcMain.handle('scheduled:getAll',  ()         => store.getScheduled());
ipcMain.handle('scheduled:add',     (_, d)     => store.addScheduled(d));
ipcMain.handle('scheduled:update',  (_, id, d) => store.updateScheduled(id, d));
ipcMain.handle('scheduled:delete',  (_, id)    => store.deleteScheduled(id));

// ── IPC: Send Now ─────────────────────────────────────────────────────────────
ipcMain.handle('send:now', async (_, { recipients, message, mediaPath, delayMs }) => {
  const settings = store.getSettings();
  const phones   = sender.resolveRecipients(recipients, settings.defaultCountryCode);
  if (phones.length === 0) throw new Error('No valid recipients resolved');

  const results = await sender.bulkSend(
    waClient,
    phones,
    message,
    mediaPath || null,
    delayMs   || null,
    (current, total, result) => push('send:progress', { current, total, result })
  );

  push('send:done', { total: phones.length, results });
  return results;
});

// ── IPC: Parse bulk numbers ───────────────────────────────────────────────────
ipcMain.handle('util:parseBulk', (_, text) => {
  const settings = store.getSettings();
  return parseBulkNumbers(text, settings.defaultCountryCode);
});

// ── IPC: Logs ─────────────────────────────────────────────────────────────────
ipcMain.handle('logs:getAll', (_, filters) => {
  let logs = store.getLogs();
  if (filters) {
    if (filters.status) logs = logs.filter(l => l.status === filters.status);
    if (filters.search) {
      const q = filters.search.toLowerCase();
      logs = logs.filter(l =>
        (l.to      && l.to.includes(q)) ||
        (l.message && l.message.toLowerCase().includes(q))
      );
    }
    if (filters.from) logs = logs.filter(l => new Date(l.timestamp) >= new Date(filters.from));
    if (filters.to)   logs = logs.filter(l => new Date(l.timestamp) <= new Date(filters.to));
  }
  return logs;
});
ipcMain.handle('logs:clear', () => store.clearLogs());

// ── IPC: Settings ─────────────────────────────────────────────────────────────
ipcMain.handle('settings:get',    ()     => store.getSettings());
ipcMain.handle('settings:update', (_, d) => store.updateSettings(d));

// ── IPC: File dialog ──────────────────────────────────────────────────────────
ipcMain.handle('dialog:openFile', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title      : 'Select Media File',
    properties : ['openFile'],
    filters    : [
      { name: 'Media', extensions: ['jpg','jpeg','png','gif','webp','mp4','pdf','mp3','ogg'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  return canceled ? null : filePaths[0];
});
