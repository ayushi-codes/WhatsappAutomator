'use strict';
const { EventEmitter } = require('events');
const fs   = require('fs');

// Finds an installed browser the system allows to run
function findBrowser() {
  const candidates = [
    // Windows – Chrome
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
    // Windows – Edge (always present on Win10/11)
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    // Windows – Brave
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/microsoft-edge',
  ];
  for (const p of candidates) {
    try { if (p && fs.existsSync(p)) return p; } catch {}
  }
  return null; // fall back to Puppeteer bundled (works if policy allows it)
}

class WAClient extends EventEmitter {
  constructor(authDataPath) {
    super();
    this.authDataPath    = authDataPath;
    this.client          = null;
    this.isReady         = false;
    this._reconnecting   = false;
    this._reconnectTimer = null;
    this._attempts       = 0;
    this._destroyed      = false;
  }

  async initialize() {
    if (this._reconnecting || this._destroyed) return;

    try {
      const { Client, LocalAuth } = require('whatsapp-web.js');

      if (this.client) {
        try { await this.client.destroy(); } catch {}
        this.client = null;
      }

      this.isReady = false;
      this.emit('status', 'connecting');

      const browserPath = findBrowser();
      this.emit('browser', browserPath || 'bundled Puppeteer Chromium');

      const puppeteerOpts = {
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--disable-extensions',
        ],
      };

      // Use system browser to bypass Windows Application Control policies
      if (browserPath) puppeteerOpts.executablePath = browserPath;

      this.client = new Client({
        authStrategy: new LocalAuth({
          clientId : 'wa-automator',
          dataPath : this.authDataPath,
        }),
        webVersionCache: {
          type: 'remote',
          remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html',
        },
        puppeteer: puppeteerOpts,
      });

      this.client.on('qr', async (qr) => {
        try {
          const QRCode  = require('qrcode');
          const dataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
          this.emit('qr', dataUrl);
        } catch { this.emit('qr', qr); }
      });

      this.client.on('loading_screen', (pct, msg) => this.emit('loading', { pct, msg }));
      this.client.on('authenticated',  ()          => this.emit('authenticated'));

      this.client.on('ready', () => {
        this.isReady       = true;
        this._reconnecting = false;
        this._attempts     = 0;
        this.emit('ready');
        this.emit('status', 'connected');
      });

      this.client.on('disconnected', (reason) => {
        this.isReady = false;
        this.emit('disconnected', reason);
        this.emit('status', 'disconnected');
        if (!this._destroyed) this._scheduleReconnect();
      });

      this.client.on('auth_failure', (msg) => {
        this.isReady = false;
        this.emit('auth_failure', msg);
        this.emit('status', 'disconnected');
        if (!this._destroyed) this._scheduleReconnect(15000);
      });

      await this.client.initialize();

    } catch (err) {
      const msg = err.message || String(err);
      const isPolicy = msg.includes('Application Control') || msg.includes('DLL') || msg.includes('Code: 7');
      if (isPolicy) {
        this.emit('error', 'POLICY_BLOCK: Windows is blocking Puppeteer Chromium. Install Google Chrome or Microsoft Edge.');
      } else {
        this.emit('error', msg);
      }
      this.emit('status', 'disconnected');
      if (!this._destroyed) this._scheduleReconnect(isPolicy ? 60000 : 8000);
    }
  }

  _scheduleReconnect(baseDelay = 5000) {
    if (this._reconnecting || this._destroyed) return;
    this._reconnecting = true;
    this._attempts++;
    const delay = Math.min(baseDelay * this._attempts, 120000);
    this.emit('reconnecting', { attempt: this._attempts, delay });
    this.emit('status', 'reconnecting');
    clearTimeout(this._reconnectTimer);
    this._reconnectTimer = setTimeout(async () => {
      this._reconnecting = false;
      await this.initialize();
    }, delay);
  }

  async sendMessage(to, text, mediaPath = null) {
    if (!this.client || !this.isReady) throw new Error('WhatsApp is not connected');
    const chatId = to.includes('@') ? to : `${to}@c.us`;
    if (mediaPath) {
      const { MessageMedia } = require('whatsapp-web.js');
      const media = MessageMedia.fromFilePath(mediaPath);
      return await this.client.sendMessage(chatId, media, { caption: text || '' });
    }
    return await this.client.sendMessage(chatId, text);
  }

  getStatus() {
    if (this._destroyed)    return 'disconnected';
    if (this.isReady)       return 'connected';
    if (this._reconnecting) return 'reconnecting';
    if (this.client)        return 'connecting';
    return 'disconnected';
  }

  async destroy() {
    this._destroyed = true;
    clearTimeout(this._reconnectTimer);
    if (this.client) { try { await this.client.destroy(); } catch {} this.client = null; }
    this.isReady = false;
  }
}

module.exports = WAClient;
