const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

let mainWindow = null;
let serverHandle = null;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getProtectedDataDir() {
  return path.join(app.getPath('userData'), 'relaydesk-data');
}

function registerIpcHandlers(handle) {
  const { store, whatsapp, scheduler, port } = handle;
  const projectRoot = path.resolve(__dirname, '..');

  ipcMain.handle('bootstrap', () => {
    const data = store.load();
    const interfaces = os.networkInterfaces();
    const lanAddresses = [];
    for (const group of Object.values(interfaces)) {
      for (const iface of group || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          lanAddresses.push(iface.address);
        }
      }
    }
    return {
      settings: data.settings,
      contacts: data.contacts,
      groups: data.groups,
      whatsappGroups: data.whatsappGroups,
      templates: data.templates,
      schedules: data.schedules,
      logs: data.logs,
      session: whatsapp.getState(),
      progress: whatsapp.getProgress(),
      runtime: {
        platform: os.platform(),
        arch: os.arch(),
        hasSavedSession: whatsapp.hasSavedSession(),
        lanAddresses,
        port,
        isElectron: true,
      },
    };
  });

  ipcMain.handle('whatsapp:state', () => {
    return whatsapp.getState();
  });

  ipcMain.handle('whatsapp:connect', async (_e, payload) => {
    const phoneNumber =
      payload && typeof payload.phoneNumber === 'string' ? payload.phoneNumber.trim() : undefined;
    void whatsapp.connect(phoneNumber).catch(() => undefined);
    return whatsapp.getState();
  });

  ipcMain.handle('whatsapp:disconnect', async (_e, payload) => {
    return whatsapp.disconnect(Boolean(payload && payload.logout));
  });

  ipcMain.handle('whatsapp:sync-contacts', async () => {
    const summary = await whatsapp.syncContacts();
    return { summary, contacts: store.getContacts() };
  });

  ipcMain.handle('whatsapp:sync-groups', async () => {
    const summary = await whatsapp.syncGroups();
    return { summary, whatsappGroups: store.getWhatsAppGroups() };
  });

  ipcMain.handle('whatsapp:save-group-as-regional', async (_e, payload) => {
    const waGroup = store.getWhatsAppGroups().find((g) => g.id === payload?.groupId);
    if (!waGroup) {
      throw new Error('Synced WhatsApp group not found');
    }
    const savedContacts = store.getContacts();
    const byPhone = new Map(savedContacts.map((c) => [c.normalizedPhone, c]));
    const members = waGroup.participants.map((p) => {
      const contact = byPhone.get(p.normalizedPhone);
      return {
        contactId: contact?.id,
        name: contact?.name || p.normalizedPhone,
        rawPhone: p.normalizedPhone,
        manualCountryCode: p.countryCode,
      };
    });
    const group = await store.createOrUpdateGroup({
      name: (payload?.name || waGroup.name).trim(),
      description: (payload?.description || waGroup.description || `Imported from "${waGroup.name}"`).trim(),
      region: (payload?.region || '').trim(),
      area: (payload?.area || '').trim(),
      members,
    });
    return { group, groups: store.getGroups() };
  });

  ipcMain.handle('settings:update', async (_e, payload) => {
    return store.updateSettings(payload || {});
  });

  ipcMain.handle('contacts:save', async (_e, payload) => {
    const result = await store.addOrUpdateContact(payload);
    return { ...result, contacts: store.getContacts() };
  });

  ipcMain.handle('contacts:bulk-import', async (_e, payload) => {
    const summary = await store.bulkImportContacts(Array.isArray(payload?.entries) ? payload.entries : []);
    return { summary, contacts: store.getContacts() };
  });

  ipcMain.handle('contacts:bulk-delete', async (_e, payload) => {
    const deletedCount = await store.deleteContacts(Array.isArray(payload?.ids) ? payload.ids : []);
    return { deletedCount, contacts: store.getContacts() };
  });

  ipcMain.handle('contacts:delete', async (_e, payload) => {
    await store.deleteContacts([payload.id]);
    return { contacts: store.getContacts() };
  });

  ipcMain.handle('groups:save', async (_e, payload) => {
    const group = await store.createOrUpdateGroup(payload);
    return { group, groups: store.getGroups() };
  });

  ipcMain.handle('groups:member-save', async (_e, payload) => {
    const group = await store.upsertGroupMember(payload.groupId, payload.member);
    return { group, groups: store.getGroups() };
  });

  ipcMain.handle('groups:member-delete', async (_e, payload) => {
    const group = await store.removeGroupMember(payload.groupId, payload.memberId);
    return { group, groups: store.getGroups() };
  });

  ipcMain.handle('groups:delete', async (_e, payload) => {
    await store.deleteGroup(payload.id);
    return { groups: store.getGroups() };
  });

  ipcMain.handle('templates:save', async (_e, payload) => {
    const template = await store.createOrUpdateTemplate(payload);
    return { template, templates: store.getTemplates() };
  });

  ipcMain.handle('templates:delete', async (_e, payload) => {
    await store.deleteTemplate(payload.id);
    return { templates: store.getTemplates() };
  });

  ipcMain.handle('media:save', (_e, payload) => {
    return store.saveMediaBase64(payload.filename, payload.mimeType, payload.base64Data);
  });

  ipcMain.handle('send:now', async (_e, payload) => {
    const resolved = store.resolveRecipients(
      payload?.recipients || { contactIds: [], groupIds: [], whatsappGroupIds: [], pastedNumbers: [] }
    );
    const result = await whatsapp.sendBatch({
      jobId: `instant-${Date.now()}`,
      jobTitle: (payload?.title || 'Instant Broadcast').trim(),
      jobType: 'instant',
      recipients: resolved,
      messageBody: String(payload?.messageBody || ''),
      mediaAttachment: payload?.mediaAttachment,
      idempotencyKey: payload?.idempotencyKey,
    });
    return { result, logs: store.getLogs(), progress: whatsapp.getProgress() };
  });

  ipcMain.handle('schedules:save', async (_e, payload) => {
    const schedule = await store.createOrUpdateSchedule(payload);
    scheduler.refreshCustomCronJobs();
    return { schedule, schedules: store.getSchedules() };
  });

  ipcMain.handle('schedules:run-now', async (_e, payload) => {
    void scheduler.executeSchedule(payload.id);
    return { ok: true, schedules: store.getSchedules() };
  });

  ipcMain.handle('schedules:delete', async (_e, payload) => {
    await store.deleteSchedule(payload.id);
    scheduler.refreshCustomCronJobs();
    return { schedules: store.getSchedules() };
  });

  ipcMain.handle('logs:clear', async () => {
    await store.clearLogs();
    return { logs: [] };
  });

  ipcMain.handle('export:save-zip', async () => {
    const serverBundle = await import(pathToFileURL(path.join(projectRoot, 'server.js')).href);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Clean RelayDesk ZIP Package',
      defaultPath: 'relaydesk-whatsapp-automation.zip',
      filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };

    const buffer = await serverBundle.buildCleanProjectZip?.(projectRoot);
    if (!buffer) {
      // Fallback HTTP fetch from local server
      const resp = await fetch(`http://127.0.0.1:${port}/api/export-zip`);
      const arr = Buffer.from(await resp.arrayBuffer());
      fs.writeFileSync(res.filePath, arr);
    } else {
      fs.writeFileSync(res.filePath, buffer);
    }
    return { canceled: false, filePath: res.filePath };
  });

  whatsapp.on('session', (session) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('relaydesk:session', session);
    }
  });

  whatsapp.on('groups_synced', (whatsappGroups) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('relaydesk:store_updated', { whatsappGroups });
    }
  });

  whatsapp.on('progress', (progress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('relaydesk:progress', progress);
    }
  });
}

async function createWindow() {
  const projectRoot = path.resolve(__dirname, '..');
  const serverEntry = path.join(projectRoot, 'server.js');

  if (!fs.existsSync(serverEntry)) {
    throw new Error('Compiled server.js not found. Run "npm run build" before launching Electron.');
  }

  const serverModule = await import(pathToFileURL(serverEntry).href);
  const dataDir = getProtectedDataDir();
  const port = Number(process.env.RELAYDESK_PORT || 3847);

  serverHandle = await serverModule.createAppServer({
    port,
    dataDir,
    attachVite: false,
  });

  registerIpcHandlers(serverHandle);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#090C10',
    title: 'RelayDesk — Local WhatsApp Automation',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

app.whenReady().then(() => {
  createWindow().catch((err) => {
    console.error('Failed to launch RelayDesk Electron window:', err);
    dialog.showErrorBox('RelayDesk Startup Error', err instanceof Error ? err.message : String(err));
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  if (serverHandle) {
    try {
      await serverHandle.close();
    } catch {
      // ignore close errors
    }
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
