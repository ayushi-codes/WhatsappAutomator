import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type AnyMessageContent,
  type Contact as BaileysContact,
  type WASocket,
} from '@whiskeysockets/baileys';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import pino from 'pino';
import QRCode from 'qrcode';
import { normalizePhoneNumber } from '../shared/phone.ts';
import type {
  MediaAttachment,
  ResolvedDeliveryTarget,
  SendProgressEvent,
  SyncedWhatsAppGroup,
  SyncedWhatsAppGroupParticipant,
  WhatsAppSessionState,
} from '../shared/types.ts';
import type { LocalJsonStore } from './storage.ts';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomBetween(min: number, max: number): number {
  const safeMin = Math.max(2000, min);
  const safeMax = Math.max(safeMin, max);
  return Math.floor(safeMin + Math.random() * (safeMax - safeMin + 1));
}

export function renderMessageVariables(
  templateBody: string,
  recipient: { name: string; normalizedPhone: string }
): string {
  return templateBody
    .replace(/\{\{\s*name\s*\}\}/gi, recipient.name || recipient.normalizedPhone)
    .replace(/\{\{\s*phone\s*\}\}/gi, recipient.normalizedPhone);
}

export function findBrowserExecutable(): string | null {
  return 'Pure WebSocket Engine (no browser required)';
}

interface CachedContact {
  whatsappId: string;
  name: string;
  rawPhone: string;
}

const ENGINE_LABEL = 'Pure WebSocket Engine (no browser required)';
const silentLogger = pino({ level: 'silent' });

export class WhatsAppManager extends EventEmitter {
  private readonly store: LocalJsonStore;
  private sock: WASocket | null = null;
  private connectLock = false;
  private intentionalDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private activeSendJobId: string | null = null;
  private completedJobKeys = new Set<string>();
  private cachedContacts = new Map<string, CachedContact>();
  private pendingPairingDigits: string | null = null;
  private hasIssuedPairingCode = false;
  private lastQrRaw: string | null = null;

  private state: WhatsAppSessionState = {
    status: 'disconnected',
    qrDataUrl: null,
    qrText: null,
    pairingCode: null,
    pairingPhone: null,
    loadingPercent: null,
    loadingMessage: null,
    connectedNumber: null,
    connectedName: null,
    lastError: null,
    browserPath: ENGINE_LABEL,
    reconnectAttempt: 0,
    updatedAt: new Date().toISOString(),
  };

  private progress: SendProgressEvent = {
    jobId: '',
    jobTitle: '',
    jobType: 'instant',
    total: 0,
    processed: 0,
    sent: 0,
    failed: 0,
    currentRecipient: null,
    currentPhone: null,
    currentAttempt: 0,
    phase: 'idle',
    message: 'Idle',
    updatedAt: new Date().toISOString(),
  };

  constructor(store: LocalJsonStore) {
    super();
    this.store = store;
    this.loadCachedContacts();
  }

  private get authDir(): string {
    return path.join(this.store.authDir, 'baileys_auth');
  }

  private get pairedMarkerPath(): string {
    return path.join(this.store.authDir, '.relaydesk-paired');
  }

  private get contactsCachePath(): string {
    return path.join(this.store.authDir, 'baileys-contacts.json');
  }

  private loadCachedContacts(): void {
    try {
      if (!fs.existsSync(this.contactsCachePath)) return;
      const list = JSON.parse(fs.readFileSync(this.contactsCachePath, 'utf8')) as CachedContact[];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item?.whatsappId && item?.rawPhone) {
            this.cachedContacts.set(item.whatsappId, item);
          }
        }
      }
    } catch {
      // ignore cache read errors
    }
  }

  private persistCachedContacts(): void {
    try {
      fs.mkdirSync(this.store.authDir, { recursive: true });
      fs.writeFileSync(
        this.contactsCachePath,
        JSON.stringify(Array.from(this.cachedContacts.values())),
        'utf8'
      );
    } catch {
      // ignore cache write errors
    }
  }

  private recordBaileysContacts(list: Partial<BaileysContact>[]): void {
    let changed = false;
    for (const c of list) {
      const id = c?.id;
      if (!id || (!id.endsWith('@s.whatsapp.net') && !id.endsWith('@c.us'))) continue;
      const digits = id.split('@')[0].split(':')[0].replace(/\D/g, '');
      if (!digits || digits.length < 7) continue;
      const existing = this.cachedContacts.get(id);
      const displayName = (
        c.name ||
        c.notify ||
        c.verifiedName ||
        existing?.name ||
        `+${digits}`
      ).trim();
      const next: CachedContact = {
        whatsappId: id,
        name: displayName,
        rawPhone: `+${digits}`,
      };
      if (!existing || existing.name !== next.name) {
        this.cachedContacts.set(id, next);
        changed = true;
      }
    }
    if (changed) {
      this.persistCachedContacts();
    }
  }

  public getState(): WhatsAppSessionState {
    return { ...this.state };
  }

  public getProgress(): SendProgressEvent {
    return { ...this.progress };
  }

  public hasSavedSession(): boolean {
    const credsPath = path.join(this.authDir, 'creds.json');
    return fs.existsSync(this.pairedMarkerPath) && fs.existsSync(credsPath);
  }

  private setState(patch: Partial<WhatsAppSessionState>): void {
    this.state = {
      ...this.state,
      ...patch,
      browserPath: ENGINE_LABEL,
      updatedAt: new Date().toISOString(),
    };
    this.emit('session', this.getState());
  }

  private setProgress(patch: Partial<SendProgressEvent>): void {
    this.progress = {
      ...this.progress,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.emit('progress', this.getProgress());
  }

  private closeSocketSafely(): void {
    const prev = this.sock;
    this.sock = null;
    if (!prev) return;
    try {
      prev.ev.removeAllListeners('connection.update');
      prev.ev.removeAllListeners('creds.update');
      prev.ev.removeAllListeners('contacts.upsert');
      prev.ev.removeAllListeners('contacts.update');
      prev.ev.removeAllListeners('messaging-history.set');
      prev.end(undefined);
    } catch {
      // ignore close errors
    }
  }

  private wipeAuthState(): void {
    try {
      fs.rmSync(this.pairedMarkerPath, { force: true });
    } catch {
      // ignore
    }
    try {
      fs.rmSync(this.authDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  private async renderQrDataUrl(rawQr: string): Promise<{ dataUrl: string; payload: string }> {
    const payload = rawQr.startsWith('http')
      ? rawQr
      : `https://wa.me/settings/linked_devices#${rawQr}`;
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 512,
      margin: 4,
      errorCorrectionLevel: 'L',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    return { dataUrl, payload };
  }

  private async requestPairingCodeNow(sock: WASocket, cleanDigits: string): Promise<boolean> {
    this.hasIssuedPairingCode = true;
    this.setState({
      pairingPhone: `+${cleanDigits}`,
      loadingPercent: 85,
      loadingMessage: `Requesting 8-character pairing code for +${cleanDigits}...`,
      lastError: null,
    });

    try {
      const code = await Promise.race([
        sock.requestPairingCode(cleanDigits),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error('WhatsApp timed out issuing a pairing code')), 20000)
        ),
      ]);
      if (code) {
        this.setState({
          status: 'pairing_code_ready',
          pairingCode: code,
          pairingPhone: `+${cleanDigits}`,
          qrDataUrl: null,
          qrText: null,
          loadingPercent: null,
          loadingMessage: null,
          lastError: null,
        });
        return true;
      }
    } catch (err) {
      this.hasIssuedPairingCode = false;
      const msg = err instanceof Error ? err.message : String(err || 'Pairing code request failed');
      if (this.lastQrRaw) {
        try {
          const { dataUrl, payload } = await this.renderQrDataUrl(this.lastQrRaw);
          this.setState({
            status: 'qr_ready',
            qrDataUrl: dataUrl,
            qrText: payload,
            pairingCode: null,
            loadingPercent: null,
            loadingMessage: null,
            lastError: `Phone pairing code failed (${msg}). Scan the QR code instead or retry.`,
          });
          return false;
        } catch {
          // fall through to error state
        }
      }
      this.setState({
        status: 'error',
        loadingPercent: null,
        loadingMessage: null,
        lastError: `Phone pairing code failed: ${msg}`,
      });
    }
    return false;
  }

  public async autoConnectIfSaved(): Promise<void> {
    if (this.hasSavedSession() && this.store.getSettings().autoReconnect) {
      await this.connect();
    }
  }

  public async connect(pairingPhoneNumber?: string): Promise<WhatsAppSessionState> {
    const cleanPairingDigits = pairingPhoneNumber ? pairingPhoneNumber.replace(/\D/g, '') : '';

    if (cleanPairingDigits && cleanPairingDigits.length < 7) {
      throw new Error('Enter a valid phone number with country code (e.g. +919876543210)');
    }

    // Instant switch: if already connected to WhatsApp QR socket, request pairing code directly
    if (cleanPairingDigits && this.sock && this.state.status === 'qr_ready') {
      this.pendingPairingDigits = cleanPairingDigits;
      await this.requestPairingCodeNow(this.sock, cleanPairingDigits);
      return this.getState();
    }

    if (this.connectLock) {
      if (cleanPairingDigits) {
        this.pendingPairingDigits = cleanPairingDigits;
      }
      return this.getState();
    }
    if (this.state.status === 'ready') {
      return this.getState();
    }
    if (this.state.status === 'qr_ready' && !cleanPairingDigits) {
      return this.getState();
    }
    if (
      this.state.status === 'pairing_code_ready' &&
      cleanPairingDigits &&
      this.state.pairingPhone === `+${cleanPairingDigits}`
    ) {
      return this.getState();
    }

    this.connectLock = true;
    this.intentionalDisconnect = false;
    this.pendingPairingDigits = cleanPairingDigits || null;
    this.hasIssuedPairingCode = false;
    this.lastQrRaw = null;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    try {
      this.setState({
        status: 'initializing',
        lastError: null,
        qrDataUrl: null,
        qrText: null,
        pairingCode: null,
        pairingPhone: cleanPairingDigits ? `+${cleanPairingDigits}` : null,
        loadingPercent: 25,
        loadingMessage: cleanPairingDigits
          ? 'Connecting to WhatsApp Web to request pairing code...'
          : 'Connecting to WhatsApp Web to generate QR code...',
      });

      this.closeSocketSafely();

      // Clear stale half-finished auth state when no pairing has completed yet
      if (!this.hasSavedSession() && fs.existsSync(this.authDir)) {
        this.wipeAuthState();
      }

      fs.mkdirSync(this.authDir, { recursive: true });
      const { state: authState, saveCreds } = await useMultiFileAuthState(this.authDir);

      let waVersion: [number, number, number] | undefined;
      try {
        const fetched = await Promise.race([
          fetchLatestBaileysVersion(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('version fetch timeout')), 6000)
          ),
        ]);
        waVersion = fetched.version;
      } catch {
        // Use Baileys bundled default WA Web version if fetch times out
      }

      const sock = makeWASocket({
        ...(waVersion ? { version: waVersion } : {}),
        logger: silentLogger,
        auth: {
          creds: authState.creds,
          keys: makeCacheableSignalKeyStore(authState.keys, silentLogger),
        },
        browser: Browsers.macOS('Chrome'),
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
      });

      this.sock = sock;

      sock.ev.on('creds.update', () => {
        void saveCreds().catch(() => undefined);
      });

      sock.ev.on('contacts.upsert', (contacts) => {
        this.recordBaileysContacts(contacts);
      });

      sock.ev.on('contacts.update', (contacts) => {
        this.recordBaileysContacts(contacts);
      });

      sock.ev.on('messaging-history.set', ({ contacts }) => {
        if (Array.isArray(contacts)) {
          this.recordBaileysContacts(contacts);
        }
      });

      sock.ev.on('connection.update', async (update) => {
        // Ignore stale events from replaced sockets
        if (this.sock !== sock) return;

        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.lastQrRaw = qr;

          // If user requested Phone Number Pairing, issue the 8-char code right now
          if (this.pendingPairingDigits && !this.hasIssuedPairingCode) {
            await this.requestPairingCodeNow(sock, this.pendingPairingDigits);
            return;
          }

          // Do not overwrite an active pairing code with rotating QR events
          if (this.state.status === 'pairing_code_ready') {
            return;
          }

          try {
            const { dataUrl, payload } = await this.renderQrDataUrl(qr);
            this.setState({
              status: 'qr_ready',
              qrDataUrl: dataUrl,
              qrText: payload,
              pairingCode: null,
              loadingPercent: null,
              loadingMessage: null,
              lastError: this.state.lastError?.includes('Phone pairing code')
                ? this.state.lastError
                : null,
            });
          } catch (err) {
            this.setState({
              status: 'error',
              loadingPercent: null,
              loadingMessage: null,
              lastError: err instanceof Error ? err.message : 'Failed to render QR code',
            });
          }
        }

        if (connection === 'open') {
          this.pendingPairingDigits = null;
          this.hasIssuedPairingCode = false;
          this.lastQrRaw = null;
          try {
            fs.mkdirSync(this.store.authDir, { recursive: true });
            fs.writeFileSync(this.pairedMarkerPath, new Date().toISOString(), 'utf8');
          } catch {
            // ignore marker write errors
          }

          const rawId = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
          const phoneDigits = rawId ? rawId.split('@')[0].split(':')[0].replace(/\D/g, '') : '';
          const widUser = phoneDigits ? `+${phoneDigits}` : null;

          this.setState({
            status: 'ready',
            qrDataUrl: null,
            qrText: null,
            pairingCode: null,
            pairingPhone: null,
            loadingPercent: 100,
            loadingMessage: null,
            connectedNumber: widUser,
            connectedName: sock.user?.name || 'WhatsApp Account',
            lastError: null,
            reconnectAttempt: 0,
          });

          // Automatically pull the user's joined WhatsApp groups on connect
          void this.syncGroups().catch(() => undefined);
        }

        if (connection === 'close') {
          const statusCode = (
            lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
          )?.output?.statusCode;
          const reasonMsg =
            lastDisconnect?.error instanceof Error
              ? lastDisconnect.error.message
              : 'Connection closed';

          this.closeSocketSafely();

          if (this.intentionalDisconnect) {
            return;
          }

          // WhatsApp always triggers restartRequired (515) immediately after QR/code pairing completes
          if (statusCode === DisconnectReason.restartRequired) {
            this.setState({
              status: 'authenticated',
              qrDataUrl: null,
              qrText: null,
              pairingCode: null,
              loadingPercent: 75,
              loadingMessage: 'Paired! Finishing encrypted WhatsApp session sync...',
              lastError: null,
              reconnectAttempt: 0,
            });
            try {
              fs.writeFileSync(this.pairedMarkerPath, new Date().toISOString(), 'utf8');
            } catch {
              // ignore
            }
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              void this.connect();
            }, 600);
            return;
          }

          if (statusCode === DisconnectReason.loggedOut) {
            this.wipeAuthState();
            this.setState({
              status: 'disconnected',
              connectedNumber: null,
              connectedName: null,
              qrDataUrl: null,
              qrText: null,
              pairingCode: null,
              pairingPhone: null,
              loadingPercent: null,
              loadingMessage: null,
              lastError: 'WhatsApp session was logged out from your phone. Pair again.',
              reconnectAttempt: 0,
            });
            return;
          }

          this.setState({
            status: 'reconnecting',
            connectedNumber: null,
            connectedName: null,
            qrDataUrl: null,
            pairingCode: null,
            loadingPercent: 30,
            loadingMessage: `Reconnecting (${reasonMsg})...`,
            lastError: reasonMsg,
          });
          this.scheduleReconnect();
        }
      });

      return this.getState();
    } catch (err) {
      this.closeSocketSafely();
      const rawMsg = err instanceof Error ? err.message : 'Failed to connect to WhatsApp Web';
      this.setState({
        status: 'error',
        loadingPercent: null,
        loadingMessage: null,
        lastError: rawMsg,
      });
      if (!this.intentionalDisconnect) {
        this.scheduleReconnect();
      }
      return this.getState();
    } finally {
      this.connectLock = false;
    }
  }

  private scheduleReconnect(): void {
    if (this.intentionalDisconnect || !this.store.getSettings().autoReconnect) return;
    if (this.reconnectTimer || this.connectLock) return;

    const nextAttempt = this.state.reconnectAttempt + 1;
    if (nextAttempt > 5) {
      this.setState({
        status: 'error',
        loadingPercent: null,
        loadingMessage: null,
        lastError:
          'Maximum automatic reconnect attempts reached. Click Connect & Show QR to retry.',
      });
      return;
    }

    const delayMs = Math.min(20000, 2000 * Math.pow(2, nextAttempt - 1));
    this.setState({
      status: 'reconnecting',
      reconnectAttempt: nextAttempt,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect(this.pendingPairingDigits || undefined);
    }, delayMs);
  }

  public async disconnect(logout = false): Promise<WhatsAppSessionState> {
    this.intentionalDisconnect = true;
    this.pendingPairingDigits = null;
    this.hasIssuedPairingCode = false;
    this.lastQrRaw = null;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const current = this.sock;
    if (current && logout) {
      try {
        await Promise.race([current.logout(), sleep(4000)]);
      } catch {
        // ignore logout error
      }
    }

    this.closeSocketSafely();

    if (logout) {
      this.wipeAuthState();
    }

    this.setState({
      status: 'disconnected',
      qrDataUrl: null,
      qrText: null,
      pairingCode: null,
      pairingPhone: null,
      loadingPercent: null,
      loadingMessage: null,
      connectedNumber: null,
      connectedName: null,
      lastError: null,
      reconnectAttempt: 0,
    });

    return this.getState();
  }

  public async syncContacts(): Promise<{
    added: number;
    updated: number;
    skipped: number;
    total: number;
  }> {
    if (!this.sock || this.state.status !== 'ready') {
      throw new Error('WhatsApp session is not connected. Pair your device first.');
    }

    // Also pull participant contacts from joined WhatsApp groups to maximize coverage
    try {
      await this.syncGroups();
    } catch {
      // non-fatal
    }

    const mapped = Array.from(this.cachedContacts.values());
    return this.store.upsertSyncedContacts(mapped);
  }

  public async syncGroups(): Promise<{
    total: number;
    added: number;
    updated: number;
  }> {
    if (!this.sock || this.state.status !== 'ready') {
      throw new Error('WhatsApp session is not connected. Pair your device first.');
    }

    const groupMap = await this.sock.groupFetchAllParticipating();
    const settings = this.store.getSettings();
    const now = new Date().toISOString();
    const mapped: SyncedWhatsAppGroup[] = [];

    for (const meta of Object.values(groupMap || {})) {
      if (!meta || !meta.id) continue;

      const rawParticipants = Array.isArray(meta.participants) ? meta.participants : [];
      const participants: SyncedWhatsAppGroupParticipant[] = [];
      const seenPhones = new Set<string>();

      for (const p of rawParticipants) {
        const rawJid = (p as { phoneNumber?: string; id?: string }).phoneNumber || p?.id || '';
        const digits = rawJid.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (!digits || digits.length < 7) continue;
        const norm = normalizePhoneNumber(`+${digits}`, settings.defaultCountryCode);
        if (!norm.valid || seenPhones.has(norm.normalizedPhone)) continue;
        seenPhones.add(norm.normalizedPhone);
        participants.push({
          whatsappId: `${digits}@s.whatsapp.net`,
          normalizedPhone: norm.normalizedPhone,
          countryCode: norm.countryCode,
          nationalNumber: norm.nationalNumber,
          isAdmin: Boolean(p?.admin === 'admin' || p?.admin === 'superadmin'),
        });
      }

      mapped.push({
        id: meta.id,
        name: (meta.subject || meta.id.split('@')[0] || 'WhatsApp Group').trim(),
        description: String(meta.desc || '').trim(),
        participantCount: rawParticipants.length || participants.length,
        participants,
        isReadOnly: Boolean(meta.announce),
        syncedAt: now,
      });
    }

    const summary = await this.store.upsertSyncedWhatsAppGroups(mapped);
    this.emit('groups_synced', this.store.getWhatsAppGroups());
    return summary;
  }

  public async sendBatch(params: {
    jobId: string;
    jobTitle: string;
    jobType: 'instant' | 'scheduled';
    recipients: ResolvedDeliveryTarget[];
    messageBody: string;
    mediaAttachment?: MediaAttachment | null;
    idempotencyKey?: string;
  }): Promise<{ sent: number; failed: number; total: number }> {
    if (this.activeSendJobId) {
      throw new Error(`Another send job ("${this.progress.jobTitle}") is already in progress`);
    }

    if (params.idempotencyKey && this.completedJobKeys.has(params.idempotencyKey)) {
      throw new Error('Duplicate send prevented for this job');
    }

    if (!this.sock || this.state.status !== 'ready') {
      throw new Error('WhatsApp client is not ready. Pair your WhatsApp session before sending.');
    }

    if (params.recipients.length === 0) {
      throw new Error('No valid recipients or WhatsApp groups provided');
    }

    this.activeSendJobId = params.jobId;
    const settings = this.store.getSettings();
    const minDelay = Math.max(2000, settings.minDelayMs);
    const maxDelay = Math.max(minDelay, settings.maxDelayMs);
    const maxRetries = Math.min(5, Math.max(1, settings.maxRetries || 3));

    const hasReadableMedia = Boolean(
      params.mediaAttachment && fs.existsSync(params.mediaAttachment.storedPath)
    );
    const mediaBuffer = hasReadableMedia
      ? fs.readFileSync(params.mediaAttachment!.storedPath)
      : null;
    const mediaMime = params.mediaAttachment?.mimeType || 'application/octet-stream';
    const mediaName = params.mediaAttachment?.filename || 'attachment';

    let sent = 0;
    let failed = 0;
    const total = params.recipients.length;

    this.setProgress({
      jobId: params.jobId,
      jobTitle: params.jobTitle,
      jobType: params.jobType,
      total,
      processed: 0,
      sent: 0,
      failed: 0,
      currentRecipient: null,
      currentPhone: null,
      currentAttempt: 0,
      phase: 'sending',
      message: `Starting delivery to ${total} target${total === 1 ? '' : 's'}`,
    });

    try {
      for (let i = 0; i < params.recipients.length; i++) {
        const recipient = params.recipients[i];
        const jid =
          recipient.kind === 'whatsapp_group'
            ? recipient.targetId
            : `${recipient.normalizedPhone.replace(/\D/g, '')}@s.whatsapp.net`;
        const personalizedBody = renderMessageVariables(params.messageBody, recipient);

        let delivered = false;
        let attempts = 0;
        let lastErrMsg = '';

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
          attempts = attempt;
          this.setProgress({
            currentRecipient: recipient.name,
            currentPhone:
              recipient.kind === 'whatsapp_group' ? 'WhatsApp Group' : recipient.normalizedPhone,
            currentAttempt: attempt,
            phase: attempt > 1 ? 'retrying' : 'sending',
            message:
              attempt > 1
                ? `Retrying ${recipient.name} (attempt ${attempt}/${maxRetries})`
                : `Sending to ${recipient.name}`,
          });

          try {
            if (!this.sock || this.state.status !== 'ready') {
              throw new Error('WhatsApp connection lost during delivery');
            }

            let content: AnyMessageContent;
            if (mediaBuffer) {
              if (mediaMime.startsWith('image/')) {
                content = {
                  image: mediaBuffer,
                  mimetype: mediaMime,
                  caption: personalizedBody || undefined,
                };
              } else if (mediaMime.startsWith('video/')) {
                content = {
                  video: mediaBuffer,
                  mimetype: mediaMime,
                  caption: personalizedBody || undefined,
                };
              } else if (mediaMime.startsWith('audio/')) {
                content = {
                  audio: mediaBuffer,
                  mimetype: mediaMime,
                };
              } else {
                content = {
                  document: mediaBuffer,
                  mimetype: mediaMime,
                  fileName: mediaName,
                  caption: personalizedBody || undefined,
                };
              }
            } else {
              content = { text: personalizedBody };
            }

            await this.sock.sendMessage(jid, content);

            delivered = true;
            break;
          } catch (err) {
            lastErrMsg = err instanceof Error ? err.message : 'Unknown send error';
            if (attempt < maxRetries) {
              const backoffMs = 2000 * Math.pow(2, attempt - 1);
              this.setProgress({
                phase: 'retrying',
                message: `Attempt ${attempt} failed for ${recipient.name}. Retrying in ${Math.round(backoffMs / 1000)}s...`,
              });
              await sleep(backoffMs);
            }
          }
        }

        if (delivered) {
          sent++;
        } else {
          failed++;
        }

        await this.store.appendLog({
          jobId: params.jobId,
          jobTitle: params.jobTitle,
          jobType: params.jobType,
          targetKind: recipient.kind,
          recipientName: recipient.name,
          normalizedPhone: recipient.normalizedPhone,
          messagePreview: personalizedBody.slice(0, 140),
          hasMedia: Boolean(params.mediaAttachment),
          mediaFilename: params.mediaAttachment?.filename,
          status: delivered ? 'sent' : 'failed',
          attempts,
          errorMessage: delivered ? undefined : lastErrMsg,
        });

        this.setProgress({
          processed: i + 1,
          sent,
          failed,
        });

        if (i < params.recipients.length - 1) {
          const waitMs = randomBetween(minDelay, maxDelay);
          this.setProgress({
            phase: 'waiting_delay',
            message: `Waiting ${(waitMs / 1000).toFixed(1)}s before next target (${i + 1}/${total})`,
          });
          await sleep(waitMs);
        }
      }

      if (params.idempotencyKey) {
        this.completedJobKeys.add(params.idempotencyKey);
      }

      this.setProgress({
        phase: failed === total ? 'failed' : 'completed',
        currentRecipient: null,
        currentPhone: null,
        currentAttempt: 0,
        message: `Finished: ${sent} sent, ${failed} failed out of ${total}`,
      });

      return { sent, failed, total };
    } finally {
      this.activeSendJobId = null;
    }
  }
}
