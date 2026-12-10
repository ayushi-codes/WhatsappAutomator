'use strict';
const cron = require('node-cron');

class Scheduler {
  constructor(store, sender, waClient, emit) {
    this.store     = store;
    this.sender    = sender;
    this.waClient  = waClient;
    this.emit      = emit;          // (channel, data) → mainWindow.webContents.send
    this._running  = false;
    this._task     = null;
  }

  start() {
    // Recover from crashed session — reset 'processing' → 'pending'
    this.store.resetProcessingToQueue();

    // Poll every 30 seconds
    this._task = cron.schedule('*/30 * * * * *', () => this._tick());
    console.log('[Scheduler] started');
  }

  stop() {
    if (this._task) { this._task.stop(); this._task = null; }
  }

  async _tick() {
    if (this._running) return;
    if (!this.waClient.isReady) return;

    const now     = new Date();
    const pending = this.store.getScheduled().filter(
      s => s.status === 'pending' && new Date(s.scheduledAt) <= now
    );

    if (pending.length === 0) return;

    this._running = true;

    try {
      for (const item of pending) {
        // Mark as processing to prevent double-fire
        this.store.updateScheduled(item.id, { status: 'processing' });

        try {
          const settings    = this.store.getSettings();
          const recipients  = this.sender.resolveRecipients(item.recipients, settings.defaultCountryCode);

          if (recipients.length === 0) {
            this.store.updateScheduled(item.id, { status: 'failed', error: 'No valid recipients' });
            this.emit('scheduler:event', { type: 'failed', id: item.id, error: 'No valid recipients' });
            continue;
          }

          this.emit('scheduler:event', { type: 'started', id: item.id, total: recipients.length });

          await this.sender.bulkSend(
            this.waClient,
            recipients,
            item.message,
            item.mediaPath || null,
            item.delayMs   || null,
            (current, total, result) => {
              this.emit('scheduler:event', { type: 'progress', id: item.id, current, total, result });
            }
          );

          this.store.updateScheduled(item.id, {
            status        : 'sent',
            sentAt        : new Date().toISOString(),
            recipientCount: recipients.length,
          });

          this.emit('scheduler:event', { type: 'sent', id: item.id });

        } catch (err) {
          const msg = err.message || String(err);
          this.store.updateScheduled(item.id, { status: 'failed', error: msg });
          this.emit('scheduler:event', { type: 'failed', id: item.id, error: msg });
        }
      }
    } finally {
      this._running = false;
    }
  }
}

module.exports = Scheduler;
