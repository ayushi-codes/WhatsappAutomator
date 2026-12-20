import { EventEmitter } from 'events';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import QRCode from 'qrcode';
import pkg from 'whatsapp-web.js';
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

const { Client, LocalAuth, MessageMedia } = pkg;
const require = createRequire(import.meta.url);

type WhatsAppClientInstance = InstanceType<typeof Client>;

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
  const envCandidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.CHROMIUM_PATH,
  ].filter(Boolean) as string[];

  for (const candidate of envCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  try {
    const puppeteerPkg = require('puppeteer') as { executablePath?: () => string };
    const execPath = puppeteerPkg?.executablePath?.();
    if (execPath && fs.existsSync(execPath)) {
      return execPath;
    }
  } catch {
    // fallback to OS and cache scan below
  }

  const platform = os.platform();
  const candidates: string[] = [];

  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    candidates.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
    );
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
      '/usr/bin/microsoft-edge',
      '/usr/bin/brave-browser'
    );
  }

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }

  // Check Puppeteer cache directory if downloaded
  const cacheBase = path.join(os.homedir(), '.cache', 'puppeteer');
  if (fs.existsSync(cacheBase)) {
    try {
      const walk = (dir: string, depth: number): string | null => {
        if (depth > 4) return null;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (
            entry.isFile() &&
            (entry.name === 'chrome' || entry.name === 'chrome.exe' || entry.name === 'headless_shell')
          ) {
            return full;
          }
          if (entry.isDirectory()) {
            const found = walk(full, depth + 1);
            if (found) return found;
          }
        }
        return null;
      };
      const cached = walk(cacheBase, 0);
      if (cached) return cached;
    } catch {
      // ignore cache scan errors
    }
  }

  return null;
}

export class WhatsAppManager extends EventEmitter {
  private readonly store: LocalJsonStore;
  private client: WhatsAppClientInstance | null = null;
  private connectLock = false;
  private intentionalDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private activeSendJobId: string | null = null;
  private completedJobKeys = new Set<string>();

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
    browserPath: null,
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
    this.state.browserPath = findBrowserExecutable();
  }

  public getState(): WhatsAppSessionState {
    return { ...this.state };
  }

  public getProgress(): SendProgressEvent {
    return { ...this.progress };
  }

  private get sessionDir(): string {
    return path.join(this.store.authDir, 'session-relaydesk-primary');
  }

  private get pairedMarkerPath(): string {
    return path.join(this.store.authDir, '.relaydesk-paired');
  }

  public hasSavedSession(): boolean {
    return fs.existsSync(this.pairedMarkerPath) && fs.existsSync(this.sessionDir);
  }

  private terminateOrphanBrowser(): void {
    const lockPath = path.join(this.sessionDir, 'SingletonLock');
    try {
      const target = fs.readlinkSync(lockPath);
      const match = /-(\d+)$/.exec(target);
      if (match) {
        const pid = Number(match[1]);
        if (Number.isInteger(pid) && pid > 1 && pid !== process.pid) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // process already exited
          }
        }
      }
    } catch {
      // no symlink lock file
    }
    for (const lockName of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
      const p = path.join(this.sessionDir, lockName);
      try {
        if (fs.existsSync(p) || fs.lstatSync(p).isSymbolicLink()) {
          fs.rmSync(p, { force: true });
        }
      } catch {
        // ignore missing lock files
      }
    }
  }

  private async renderWhatsAppQrDataUrl(client: WhatsAppClientInstance, rawQr: string): Promise<{
    dataUrl: string;
    payload: string;
  }> {
    let domRef: string | null = null;
    try {
      const page = (
        client as unknown as {
          pupPage?: { evaluate: <T>(fn: () => T) => Promise<T> };
        }
      ).pupPage;
      if (page) {
        domRef = await page.evaluate(
          () => document.querySelector('[data-ref]')?.getAttribute('data-ref') || null
        );
      }
    } catch {
      // fall back to raw qr
    }
    // Modern WhatsApp Web uses the official wa.me prefix so both the in-app scanner and native phone camera work
    const payload =
      domRef && domRef.includes('#')
        ? domRef
        : rawQr.startsWith('http')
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

  private async destroyClientSafely(client: WhatsAppClientInstance | null): Promise<void> {
    if (!client) return;
    const browserProc = (
      client as unknown as {
        pupBrowser?: { process?: () => { pid?: number; kill?: (sig?: string) => boolean } | null };
      }
    ).pupBrowser?.process?.();
    try {
      await Promise.race([client.destroy(), sleep(4000)]);
    } catch {
      // ignore destroy errors
    }
    if (browserProc?.pid) {
      try {
        browserProc.kill?.('SIGKILL');
      } catch {
        // already exited
      }
    }
  }

  private setState(patch: Partial<WhatsAppSessionState>): void {
    this.state = {
      ...this.state,
      ...patch,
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

    // Instant switch: if WhatsApp Web is already open on the QR screen, request the pairing code right away
    if (cleanPairingDigits && this.client && this.state.status === 'qr_ready') {
      this.setState({
        pairingPhone: `+${cleanPairingDigits}`,
        loadingPercent: 85,
        loadingMessage: `Requesting 8-character pairing code for +${cleanPairingDigits}...`,
        lastError: null,
      });
      try {
        const code = await Promise.race([
          this.client.requestPairingCode(cleanPairingDigits, true, 180000),
          new Promise<string>((_, reject) =>
            setTimeout(() => reject(new Error('WhatsApp timed out issuing a pairing code')), 20000)
          ),
        ]);
        if (code) {
          this.setState({
            status: 'pairing_code_ready',
            pairingCode: code,
            pairingPhone: `+${cleanPairingDigits}`,
            qrDataUrl: null,
            qrText: null,
            loadingPercent: null,
            loadingMessage: null,
            lastError: null,
          });
          return this.getState();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || 'Pairing code request failed');
        this.setState({
          loadingPercent: null,
          loadingMessage: null,
          lastError: `Phone pairing code failed (${msg}). Scan the QR code instead or try again.`,
        });
        return this.getState();
      }
    }

    if (this.connectLock) {
      return this.getState();
    }
    if (this.state.status === 'ready') {
      return this.getState();
    }
    if (this.state.status === 'initializing' && !cleanPairingDigits) {
      return this.getState();
    }

    // Allow seamless switching between QR and Phone Number Pairing modes
    const isAlreadyAwaitingPair =
      this.state.status === 'qr_ready' || this.state.status === 'pairing_code_ready';
    if (isAlreadyAwaitingPair) {
      const requestedPhone = cleanPairingDigits ? `+${cleanPairingDigits}` : null;
      if (
        (this.state.status === 'qr_ready' && !requestedPhone) ||
        (this.state.status === 'pairing_code_ready' && this.state.pairingPhone === requestedPhone)
      ) {
        return this.getState();
      }
    }

    this.connectLock = true;
    this.intentionalDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    try {
      const browserPath = findBrowserExecutable();
      this.setState({ browserPath });

      if (!browserPath) {
        this.setState({
          status: 'browser_missing',
          qrDataUrl: null,
          qrText: null,
          pairingCode: null,
          pairingPhone: null,
          lastError:
            'No Chromium/Chrome executable found on this host. Install Chrome/Edge/Chromium locally (or set CHROME_PATH) to initialize WhatsApp Web.',
        });
        return this.getState();
      }

      this.setState({
        status: 'initializing',
        lastError: null,
        qrDataUrl: null,
        qrText: null,
        pairingCode: null,
        pairingPhone: cleanPairingDigits ? `+${cleanPairingDigits}` : null,
        loadingPercent: 0,
        loadingMessage: cleanPairingDigits
          ? 'Launching WhatsApp Web to request pairing code...'
          : 'Launching WhatsApp Web to generate QR code...',
      });

      if (this.client) {
        const prev = this.client;
        this.client = null;
        await this.destroyClientSafely(prev);
      }

      this.terminateOrphanBrowser();
      // If no WhatsApp login has ever completed, start with a clean Chromium profile
      // so interrupted or timed-out attempts never poison subsequent QR generation.
      if (!this.hasSavedSession() && fs.existsSync(this.sessionDir)) {
        try {
          fs.rmSync(this.sessionDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup errors
        }
      }

      const clientOptions: ConstructorParameters<typeof Client>[0] = {
        authStrategy: new LocalAuth({
          clientId: 'relaydesk-primary',
          dataPath: this.store.authDir,
        }),
        authTimeoutMs: 45000,
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        puppeteer: {
          executablePath: browserPath,
          headless: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-extensions',
            '--disable-blink-features=AutomationControlled',
          ],
        },
      };

      const client = new Client(clientOptions);
      this.client = client;

      let requestedPairingCode = false;
      let pairingCodeTimer: NodeJS.Timeout | null = null;
      client.on('qr', async (qr: string) => {
        if (cleanPairingDigits && !requestedPairingCode) {
          requestedPairingCode = true;
          this.setState({
            loadingPercent: 85,
            loadingMessage: `Requesting 8-character pairing code for +${cleanPairingDigits}...`,
            lastError: null,
          });
          pairingCodeTimer = setTimeout(() => {
            pairingCodeTimer = null;
            if (this.state.status !== 'pairing_code_ready' && this.state.status !== 'ready') {
              void this.renderWhatsAppQrDataUrl(client, qr)
                .then(({ dataUrl, payload }) => {
                  this.setState({
                    status: 'qr_ready',
                    qrDataUrl: dataUrl,
                    qrText: payload,
                    pairingCode: null,
                    loadingPercent: null,
                    loadingMessage: null,
                    lastError:
                      'WhatsApp did not return a phone pairing code in time (common on cloud/datacenter IPs). Scan the QR code instead.',
                  });
                })
                .catch(() => undefined);
            }
          }, 18000);
          try {
            const code = await Promise.race([
              client.requestPairingCode(cleanPairingDigits, true, 180000),
              new Promise<string>((_, reject) =>
                setTimeout(() => reject(new Error('WhatsApp timed out issuing a pairing code')), 20000)
              ),
            ]);
            if (pairingCodeTimer) {
              clearTimeout(pairingCodeTimer);
              pairingCodeTimer = null;
            }
            if (code) {
              this.setState({
                status: 'pairing_code_ready',
                pairingCode: code,
                pairingPhone: `+${cleanPairingDigits}`,
                qrDataUrl: null,
                qrText: null,
                loadingPercent: null,
                loadingMessage: null,
                lastError: null,
              });
              return;
            }
          } catch (err) {
            if (pairingCodeTimer) {
              clearTimeout(pairingCodeTimer);
              pairingCodeTimer = null;
            }
            const msg = err instanceof Error ? err.message : String(err || 'Pairing code request failed');
            try {
              const { dataUrl, payload } = await this.renderWhatsAppQrDataUrl(client, qr);
              this.setState({
                status: 'qr_ready',
                qrDataUrl: dataUrl,
                qrText: payload,
                pairingCode: null,
                loadingPercent: null,
                loadingMessage: null,
                lastError: `Phone pairing code unavailable (${msg}). Scan this QR code instead, or run RelayDesk on your own computer/Wi-Fi.`,
              });
            } catch {
              this.setState({
                status: 'error',
                loadingPercent: null,
                loadingMessage: null,
                lastError: `Phone pairing code failed: ${msg}`,
              });
            }
            return;
          }
        }

        // If already showing an active pairing code, do not overwrite it with rotating QR events
        if (this.state.status === 'pairing_code_ready') {
          return;
        }

        try {
          const { dataUrl, payload } = await this.renderWhatsAppQrDataUrl(client, qr);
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
            lastError: err instanceof Error ? err.message : 'Failed to render QR code',
          });
        }
      });

      client.on('code', (code: string) => {
        this.setState({
          status: 'pairing_code_ready',
          pairingCode: code,
          pairingPhone: cleanPairingDigits ? `+${cleanPairingDigits}` : this.state.pairingPhone,
          qrDataUrl: null,
          qrText: null,
          loadingPercent: null,
          loadingMessage: null,
          lastError: null,
        });
      });

      client.on('loading_screen', (percent: number, message: string) => {
        this.setState({
          loadingPercent: typeof percent === 'number' ? percent : null,
          loadingMessage: message ? String(message) : null,
        });
      });

      client.on('authenticated', () => {
        this.setState({
          status: 'authenticated',
          qrDataUrl: null,
          qrText: null,
          pairingCode: null,
          loadingPercent: 65,
          loadingMessage: 'Authenticated. Loading chats & groups...',
          lastError: null,
          reconnectAttempt: 0,
        });
      });

      client.on('ready', () => {
        try {
          fs.writeFileSync(this.pairedMarkerPath, new Date().toISOString(), 'utf8');
        } catch {
          // ignore marker write errors
        }
        const info = client.info;
        const widUser = info?.wid?.user ? `+${info.wid.user}` : null;
        this.setState({
          status: 'ready',
          qrDataUrl: null,
          qrText: null,
          pairingCode: null,
          pairingPhone: null,
          loadingPercent: 100,
          loadingMessage: null,
          connectedNumber: widUser,
          connectedName: info?.pushname || 'WhatsApp Account',
          lastError: null,
          reconnectAttempt: 0,
        });
        // Automatically pull the user's joined WhatsApp groups on ready
        void this.syncGroups().catch(() => undefined);
      });

      client.on('auth_failure', (msg: string) => {
        this.setState({
          status: 'error',
          qrDataUrl: null,
          pairingCode: null,
          loadingPercent: null,
          loadingMessage: null,
          lastError: `Authentication failed: ${msg}`,
        });
        this.scheduleReconnect();
      });

      client.on('disconnected', (reason: string) => {
        this.setState({
          status: this.intentionalDisconnect ? 'disconnected' : 'reconnecting',
          connectedNumber: null,
          connectedName: null,
          qrDataUrl: null,
          pairingCode: null,
          loadingPercent: null,
          loadingMessage: null,
          lastError: this.intentionalDisconnect ? null : `Disconnected: ${reason}`,
        });
        if (!this.intentionalDisconnect) {
          this.scheduleReconnect();
        }
      });

      await client.initialize();
      return this.getState();
    } catch (err) {
      const failedClient = this.client;
      this.client = null;
      await this.destroyClientSafely(failedClient);
      this.terminateOrphanBrowser();
      if (!this.hasSavedSession() && fs.existsSync(this.sessionDir)) {
        try {
          fs.rmSync(this.sessionDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup errors
        }
      }
      this.setState({
        status: 'error',
        loadingPercent: null,
        loadingMessage: null,
        lastError: err instanceof Error ? err.message : 'Failed to initialize WhatsApp Web client',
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
        lastError: 'Maximum automatic reconnect attempts reached. Click Connect WhatsApp to retry.',
      });
      return;
    }

    const delayMs = Math.min(30000, 3000 * Math.pow(2, nextAttempt - 1));
    this.setState({
      status: 'reconnecting',
      reconnectAttempt: nextAttempt,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }

  public async disconnect(logout = false): Promise<WhatsAppSessionState> {
    this.intentionalDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.client) {
      const current = this.client;
      this.client = null;
      try {
        if (logout) {
          await Promise.race([current.logout(), sleep(4000)]);
        }
      } catch {
        // ignore logout error
      }
      await this.destroyClientSafely(current);
    }
    this.terminateOrphanBrowser();

    if (logout) {
      try {
        fs.rmSync(this.pairedMarkerPath, { force: true });
      } catch {
        // ignore
      }
      try {
        fs.rmSync(this.sessionDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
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
    if (!this.client || this.state.status !== 'ready') {
      throw new Error('WhatsApp session is not connected. Pair your device first.');
    }

    const rawContacts = await this.client.getContacts();
    const mapped: Array<{ name: string; rawPhone: string; whatsappId: string }> = [];

    for (const contact of rawContacts) {
      if (!contact || contact.isGroup || !contact.id || contact.id.server !== 'c.us') {
        continue;
      }
      const userDigits = contact.number || contact.id.user;
      if (!userDigits || userDigits.length < 7) continue;

      const displayName = (
        contact.name ||
        contact.pushname ||
        contact.shortName ||
        `+${userDigits}`
      ).trim();

      mapped.push({
        name: displayName,
        rawPhone: `+${userDigits.replace(/\D/g, '')}`,
        whatsappId: contact.id._serialized,
      });
    }

    return this.store.upsertSyncedContacts(mapped);
  }

  public async syncGroups(): Promise<{
    total: number;
    added: number;
    updated: number;
  }> {
    if (!this.client || this.state.status !== 'ready') {
      throw new Error('WhatsApp session is not connected. Pair your device first.');
    }

    const chats = await this.client.getChats();
    const settings = this.store.getSettings();
    const now = new Date().toISOString();
    const mapped: SyncedWhatsAppGroup[] = [];

    for (const chat of chats) {
      if (!chat || !chat.isGroup || !chat.id?._serialized) continue;

      const groupChat = chat as unknown as {
        id: { _serialized: string; user?: string };
        name?: string;
        description?: string;
        isReadOnly?: boolean;
        groupMetadata?: { desc?: string };
        participants?: Array<{
          id?: { _serialized?: string; user?: string };
          isAdmin?: boolean;
          isSuperAdmin?: boolean;
        }>;
      };

      const rawParticipants = Array.isArray(groupChat.participants) ? groupChat.participants : [];
      const participants: SyncedWhatsAppGroupParticipant[] = [];
      const seenPhones = new Set<string>();

      for (const p of rawParticipants) {
        const digits = (p?.id?.user || '').replace(/\D/g, '');
        if (!digits || digits.length < 7) continue;
        const norm = normalizePhoneNumber(`+${digits}`, settings.defaultCountryCode);
        if (!norm.valid || seenPhones.has(norm.normalizedPhone)) continue;
        seenPhones.add(norm.normalizedPhone);
        participants.push({
          whatsappId: p?.id?._serialized || `${digits}@c.us`,
          normalizedPhone: norm.normalizedPhone,
          countryCode: norm.countryCode,
          nationalNumber: norm.nationalNumber,
          isAdmin: Boolean(p?.isAdmin || p?.isSuperAdmin),
        });
      }

      const description = groupChat.description || groupChat.groupMetadata?.desc || '';
      mapped.push({
        id: groupChat.id._serialized,
        name: (groupChat.name || groupChat.id.user || 'WhatsApp Group').trim(),
        description: String(description || '').trim(),
        participantCount: rawParticipants.length || participants.length,
        participants,
        isReadOnly: Boolean(groupChat.isReadOnly),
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

    if (!this.client || this.state.status !== 'ready') {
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

    let mediaPayload: InstanceType<typeof MessageMedia> | null = null;
    if (params.mediaAttachment && fs.existsSync(params.mediaAttachment.storedPath)) {
      mediaPayload = MessageMedia.fromFilePath(params.mediaAttachment.storedPath);
    }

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
            : `${recipient.normalizedPhone.replace(/\D/g, '')}@c.us`;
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
            if (!this.client || this.state.status !== 'ready') {
              throw new Error('WhatsApp connection lost during delivery');
            }

            if (mediaPayload) {
              await this.client.sendMessage(jid, mediaPayload, {
                caption: personalizedBody || undefined,
              });
            } else {
              await this.client.sendMessage(jid, personalizedBody);
            }

            delivered = true;
            break;
          } catch (err) {
            lastErrMsg = err instanceof Error ? err.message : 'Unknown send error';
            if (attempt < maxRetries) {
              const backoffMs = 2000 * Math.pow(2, attempt - 1); // 2s, 4s, 8s exponential backoff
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

        // Enforce randomized delay between targets (minimum 2s, default 4-7s)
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
