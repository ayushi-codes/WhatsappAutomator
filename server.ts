import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import QRCode from 'qrcode';
import { fileURLToPath } from 'url';
import { AutomationScheduler } from './server/scheduler.ts';
import { LocalJsonStore } from './server/storage.ts';
import { WhatsAppManager } from './server/whatsapp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ServerHandle {
  app: express.Express;
  store: LocalJsonStore;
  whatsapp: WhatsAppManager;
  scheduler: AutomationScheduler;
  port: number;
  close: () => Promise<void>;
}

export async function createAppServer(options?: {
  port?: number;
  dataDir?: string;
  attachVite?: boolean;
}): Promise<ServerHandle> {
  const port = options?.port ?? Number(process.env.PORT || 3000);
  const attachVite = options?.attachVite ?? process.env.NODE_ENV !== 'production';

  const store = new LocalJsonStore(options?.dataDir);
  const whatsapp = new WhatsAppManager(store);
  const sseClients = new Set<express.Response>();

  const broadcast = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  const scheduler = new AutomationScheduler(store, whatsapp, () => {
    broadcast('store_updated', {
      schedules: store.getSchedules(),
      logs: store.getLogs(),
    });
  });

  whatsapp.on('session', (session) => broadcast('session', session));
  whatsapp.on('groups_synced', (whatsappGroups) => broadcast('store_updated', { whatsappGroups }));
  whatsapp.on('progress', (progress) => {
    broadcast('progress', progress);
    if (progress.phase === 'completed' || progress.phase === 'failed') {
      broadcast('store_updated', {
        logs: store.getLogs(),
      });
    }
  });

  const app = express();
  app.use(express.json({ limit: '35mb' }));

  // Allow Capacitor Android APK / mobile browser on LAN or hosted origins to call /api/*
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // SSE stream for real-time QR, pairing code, connection state, send progress, and schedule updates
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`event: session\ndata: ${JSON.stringify(whatsapp.getState())}\n\n`);
    res.write(`event: progress\ndata: ${JSON.stringify(whatsapp.getProgress())}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  const getLanAddresses = (): string[] => {
    const interfaces = os.networkInterfaces();
    const list: string[] = [];
    for (const group of Object.values(interfaces)) {
      for (const iface of group || []) {
        if (
          iface.family === 'IPv4' &&
          !iface.internal &&
          !iface.address.startsWith('169.254.')
        ) {
          list.push(iface.address);
        }
      }
    }
    return list;
  };

  // Bootstrap snapshot
  app.get('/api/bootstrap', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const data = store.load();
    const lanAddresses = getLanAddresses();

    res.json({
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
      },
    });
  });

  // Mobile pairing QR code so Android phone / APK can connect in one scan
  app.get('/api/mobile/pairing-info', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const lanUrls = getLanAddresses().map((ip) => `http://${ip}:${port}`);
      const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${port}`).split(',')[0].trim();
      const originUrl = `${protoHeader}://${hostHeader}`;
      const isLocalHost = hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1');
      const primaryUrl = isLocalHost && lanUrls[0] ? lanUrls[0] : originUrl;
      const qrDataUrl = await QRCode.toDataURL(primaryUrl, {
        width: 280,
        margin: 1,
        color: { dark: '#0C0E12', light: '#FFFFFF' },
      });
      res.json({
        primaryUrl,
        originUrl,
        lanUrls,
        qrDataUrl,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate pairing QR' });
    }
  });

  // WhatsApp Session Routes
  app.get('/api/whatsapp/state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(whatsapp.getState());
  });

  app.post('/api/whatsapp/connect', async (req, res) => {
    try {
      const phoneNumber =
        typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : undefined;
      if (phoneNumber && phoneNumber.replace(/\D/g, '').length < 7) {
        res.status(400).json({ error: 'Enter a valid phone number including country code' });
        return;
      }
      void whatsapp.connect(phoneNumber).catch(() => undefined);
      res.json(whatsapp.getState());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Connect failed' });
    }
  });

  app.post('/api/whatsapp/disconnect', async (req, res) => {
    try {
      const logout = Boolean(req.body?.logout);
      const state = await whatsapp.disconnect(logout);
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Disconnect failed' });
    }
  });

  app.post('/api/whatsapp/sync-contacts', async (_req, res) => {
    try {
      const summary = await whatsapp.syncContacts();
      res.json({ summary, contacts: store.getContacts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Contact sync failed' });
    }
  });

  app.post('/api/whatsapp/sync-groups', async (_req, res) => {
    try {
      const summary = await whatsapp.syncGroups();
      res.json({ summary, whatsappGroups: store.getWhatsAppGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Group sync failed' });
    }
  });

  app.post('/api/whatsapp/groups/:id/save-as-regional', async (req, res) => {
    try {
      const waGroup = store.getWhatsAppGroups().find((g) => g.id === req.params.id);
      if (!waGroup) {
        res.status(404).json({ error: 'Synced WhatsApp group not found' });
        return;
      }
      const groupName = (req.body?.name || waGroup.name).trim();
      const region = (req.body?.region || '').trim();
      const area = (req.body?.area || '').trim();
      const description =
        (req.body?.description || waGroup.description || `Imported from WhatsApp group "${waGroup.name}"`).trim();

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
        name: groupName,
        description,
        region,
        area,
        members,
      });

      res.json({ group, groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create regional group from WhatsApp group',
      });
    }
  });

  // Settings
  app.put('/api/settings', async (req, res) => {
    try {
      const settings = await store.updateSettings(req.body || {});
      res.json(settings);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update settings' });
    }
  });

  // Contacts
  app.post('/api/contacts', async (req, res) => {
    try {
      const result = await store.addOrUpdateContact(req.body);
      res.json({ ...result, contacts: store.getContacts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save contact' });
    }
  });

  app.put('/api/contacts/:id', async (req, res) => {
    try {
      const result = await store.addOrUpdateContact({ ...req.body, id: req.params.id, manuallyEdited: true });
      res.json({ ...result, contacts: store.getContacts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update contact' });
    }
  });

  app.post('/api/contacts/bulk-import', async (req, res) => {
    try {
      const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
      const summary = await store.bulkImportContacts(entries);
      res.json({ summary, contacts: store.getContacts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bulk import failed' });
    }
  });

  app.post('/api/contacts/bulk-delete', async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const deletedCount = await store.deleteContacts(ids);
      res.json({ deletedCount, contacts: store.getContacts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bulk delete failed' });
    }
  });

  app.delete('/api/contacts/:id', async (req, res) => {
    try {
      await store.deleteContacts([req.params.id]);
      res.json({ contacts: store.getContacts() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete contact failed' });
    }
  });

  // Groups
  app.post('/api/groups', async (req, res) => {
    try {
      const group = await store.createOrUpdateGroup(req.body);
      res.json({ group, groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create group' });
    }
  });

  app.put('/api/groups/:id', async (req, res) => {
    try {
      const group = await store.createOrUpdateGroup({ ...req.body, id: req.params.id });
      res.json({ group, groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update group' });
    }
  });

  app.post('/api/groups/:id/members', async (req, res) => {
    try {
      const group = await store.upsertGroupMember(req.params.id, req.body);
      res.json({ group, groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save member' });
    }
  });

  app.put('/api/groups/:id/members/:memberId', async (req, res) => {
    try {
      const group = await store.upsertGroupMember(req.params.id, {
        ...req.body,
        memberId: req.params.memberId,
      });
      res.json({ group, groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update member' });
    }
  });

  app.delete('/api/groups/:id/members/:memberId', async (req, res) => {
    try {
      const group = await store.removeGroupMember(req.params.id, req.params.memberId);
      res.json({ group, groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove member' });
    }
  });

  app.delete('/api/groups/:id', async (req, res) => {
    try {
      await store.deleteGroup(req.params.id);
      res.json({ groups: store.getGroups() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete group' });
    }
  });

  // Templates
  app.post('/api/templates', async (req, res) => {
    try {
      const template = await store.createOrUpdateTemplate(req.body);
      res.json({ template, templates: store.getTemplates() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save template' });
    }
  });

  app.put('/api/templates/:id', async (req, res) => {
    try {
      const template = await store.createOrUpdateTemplate({ ...req.body, id: req.params.id });
      res.json({ template, templates: store.getTemplates() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update template' });
    }
  });

  app.delete('/api/templates/:id', async (req, res) => {
    try {
      await store.deleteTemplate(req.params.id);
      res.json({ templates: store.getTemplates() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete template' });
    }
  });

  // Media Attachment Upload
  app.post('/api/media', (req, res) => {
    try {
      const { filename, mimeType, base64Data } = req.body || {};
      if (!filename || !base64Data) {
        res.status(400).json({ error: 'filename and base64Data are required' });
        return;
      }
      const media = store.saveMediaBase64(filename, mimeType, base64Data);
      res.json(media);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Media upload failed' });
    }
  });

  // Instant Send
  app.post('/api/send-now', async (req, res) => {
    try {
      const { title, recipients, messageBody, mediaAttachment, idempotencyKey } = req.body || {};
      const resolved = store.resolveRecipients(
        recipients || { contactIds: [], groupIds: [], whatsappGroupIds: [], pastedNumbers: [] }
      );
      if (resolved.length === 0) {
        res.status(400).json({ error: 'At least one valid recipient is required' });
        return;
      }
      if (!String(messageBody || '').trim() && !mediaAttachment) {
        res.status(400).json({ error: 'Message text or media attachment is required' });
        return;
      }

      const jobId = `instant-${Date.now()}`;
      const result = await whatsapp.sendBatch({
        jobId,
        jobTitle: (title || 'Instant Broadcast').trim(),
        jobType: 'instant',
        recipients: resolved,
        messageBody: String(messageBody || ''),
        mediaAttachment,
        idempotencyKey,
      });

      res.json({
        result,
        logs: store.getLogs(),
        progress: whatsapp.getProgress(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Instant send failed' });
    }
  });

  // Schedules
  app.post('/api/schedules', async (req, res) => {
    try {
      const schedule = await store.createOrUpdateSchedule(req.body);
      scheduler.refreshCustomCronJobs();
      res.json({ schedule, schedules: store.getSchedules() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create schedule' });
    }
  });

  app.put('/api/schedules/:id', async (req, res) => {
    try {
      const schedule = await store.createOrUpdateSchedule({ ...req.body, id: req.params.id });
      scheduler.refreshCustomCronJobs();
      res.json({ schedule, schedules: store.getSchedules() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update schedule' });
    }
  });

  app.post('/api/schedules/:id/run-now', async (req, res) => {
    try {
      void scheduler.executeSchedule(req.params.id);
      res.json({ ok: true, schedules: store.getSchedules() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to trigger schedule' });
    }
  });

  app.delete('/api/schedules/:id', async (req, res) => {
    try {
      await store.deleteSchedule(req.params.id);
      scheduler.refreshCustomCronJobs();
      res.json({ schedules: store.getSchedules() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete schedule' });
    }
  });

  // Logs
  app.delete('/api/logs', async (_req, res) => {
    await store.clearLogs();
    res.json({ logs: [] });
  });

  const httpServer = http.createServer(app);
  let viteServer: { close: () => Promise<void> } | null = null;

  // Frontend middleware / static serving
  if (attachVite) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  scheduler.start();
  void whatsapp.autoConnectIfSaved();

  await new Promise<void>((resolve) => {
    httpServer.listen(port, '0.0.0.0', () => {
      console.log(`RelayDesk server running on http://0.0.0.0:${port}`);
      resolve();
    });
  });

  return {
    app,
    store,
    whatsapp,
    scheduler,
    port,
    close: async () => {
      scheduler.stop();
      await whatsapp.disconnect(false);
      await viteServer?.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

// Direct CLI entrypoint
const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMainModule) {
  void createAppServer().then((handle) => {
    const shutdown = () => {
      void handle.close().finally(() => process.exit(0));
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  });
}
