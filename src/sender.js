'use strict';
const { normalizePhone } = require('./phoneUtils');

class Sender {
  constructor(store) {
    this.store = store;
  }

  // ── Utilities ─────────────────────────────────────────────────────────────
  _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  _jitteredDelay(minMs, maxMs) {
    minMs = Math.max(2000, Number(minMs) || 2000);
    maxMs = Math.max(minMs, Number(maxMs) || minMs);
    return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  }

  // ── Recipient Resolution ──────────────────────────────────────────────────
  resolveRecipients(recipientConfig, defaultCC) {
    const phones = new Set();

    if (recipientConfig.type === 'contacts') {
      const contacts = this.store.getContacts();
      for (const id of (recipientConfig.ids || [])) {
        const c = contacts.find(x => x.id === id);
        if (c) phones.add(normalizePhone(c.phone, defaultCC));
      }

    } else if (recipientConfig.type === 'group') {
      const groups = this.store.getGroups();
      const g = groups.find(x => x.id === recipientConfig.id);
      if (g) {
        for (const n of (g.numbers || [])) {
          phones.add(normalizePhone(n, defaultCC));
        }
      }

    } else if (recipientConfig.type === 'raw') {
      for (const n of (recipientConfig.numbers || [])) {
        phones.add(normalizePhone(n, defaultCC));
      }
    }

    return [...phones].filter(p => p.length >= 7);
  }

  // ── Single send with retry + exponential backoff ──────────────────────────
  async sendWithRetry(waClient, to, text, mediaPath = null, maxRetries = 3) {
    let lastErr = null;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        await waClient.sendMessage(to, text, mediaPath);
        return { success: true };
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries - 1) {
          await this._sleep(Math.pow(2, attempt) * 1500); // 1.5 s → 3 s → 6 s
        }
      }
    }
    return { success: false, error: lastErr ? lastErr.message : 'Unknown error' };
  }

  // ── Bulk send with delay, progress callback, and logging ─────────────────
  async bulkSend(waClient, recipients, text, mediaPath = null, delayMs = null, onProgress = null) {
    const settings = this.store.getSettings();
    const results  = [];

    for (let i = 0; i < recipients.length; i++) {
      const phone = recipients[i];

      // Enforce minimum 2 s between messages
      if (i > 0) {
        const delay = delayMs != null
          ? Math.max(2000, delayMs)
          : this._jitteredDelay(settings.minDelay || 4000, settings.maxDelay || 7000);
        await this._sleep(delay);
      }

      const result = await this.sendWithRetry(waClient, phone, text, mediaPath);
      results.push({ phone, ...result });

      this.store.addLog({
        to       : phone,
        message  : text ? text.substring(0, 200) : '[media]',
        status   : result.success ? 'sent' : 'failed',
        error    : result.error   || null,
        hasMedia : !!mediaPath,
        timestamp: new Date().toISOString(),
      });

      if (onProgress) onProgress(i + 1, recipients.length, { phone, ...result });
    }

    return results;
  }
}

module.exports = Sender;
