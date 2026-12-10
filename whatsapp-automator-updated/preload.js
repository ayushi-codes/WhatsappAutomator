'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {

  // ── WhatsApp ───────────────────────────────────────────────────────────────
  wa: {
    getStatus  : ()  => ipcRenderer.invoke('wa:status'),
    reconnect  : ()  => ipcRenderer.invoke('wa:reconnect'),
    logout     : ()  => ipcRenderer.invoke('wa:logout'),
    on         : (evt, cb) => ipcRenderer.on(evt, (_, data) => cb(data)),
    off        : (evt, cb) => {
      if (cb) ipcRenderer.removeListener(evt, cb);
      else ipcRenderer.removeAllListeners(evt);
    },
    getBrowser : ()        => ipcRenderer.invoke('wa:browser'),
  },

  // ── Contacts ──────────────────────────────────────────────────────────────
  contacts: {
    getAll      : ()          => ipcRenderer.invoke('contacts:getAll'),
    add         : (d)         => ipcRenderer.invoke('contacts:add', d),
    update      : (id, d)     => ipcRenderer.invoke('contacts:update', id, d),
    delete      : (id)        => ipcRenderer.invoke('contacts:delete', id),
    bulkDelete  : (ids)       => ipcRenderer.invoke('contacts:bulkDelete', ids),
  },

  // ── Groups ────────────────────────────────────────────────────────────────
  groups: {
    getAll : ()         => ipcRenderer.invoke('groups:getAll'),
    add    : (d)        => ipcRenderer.invoke('groups:add', d),
    update : (id, d)    => ipcRenderer.invoke('groups:update', id, d),
    delete : (id)       => ipcRenderer.invoke('groups:delete', id),
  },

  // ── Templates ─────────────────────────────────────────────────────────────
  templates: {
    getAll : ()         => ipcRenderer.invoke('templates:getAll'),
    add    : (d)        => ipcRenderer.invoke('templates:add', d),
    update : (id, d)    => ipcRenderer.invoke('templates:update', id, d),
    delete : (id)       => ipcRenderer.invoke('templates:delete', id),
  },

  // ── Scheduled ─────────────────────────────────────────────────────────────
  scheduled: {
    getAll : ()         => ipcRenderer.invoke('scheduled:getAll'),
    add    : (d)        => ipcRenderer.invoke('scheduled:add', d),
    update : (id, d)    => ipcRenderer.invoke('scheduled:update', id, d),
    delete : (id)       => ipcRenderer.invoke('scheduled:delete', id),
  },

  // ── Send Now ──────────────────────────────────────────────────────────────
  send: {
    now        : (d)   => ipcRenderer.invoke('send:now', d),
    onProgress : (cb)  => ipcRenderer.on('send:progress', (_, d) => cb(d)),
    onDone     : (cb)  => ipcRenderer.on('send:done',     (_, d) => cb(d)),
    offAll     : ()    => {
      ipcRenderer.removeAllListeners('send:progress');
      ipcRenderer.removeAllListeners('send:done');
    },
  },

  // ── Scheduler events ──────────────────────────────────────────────────────
  scheduler: {
    on  : (cb) => ipcRenderer.on('scheduler:event', (_, d) => cb(d)),
    off : ()   => ipcRenderer.removeAllListeners('scheduler:event'),
  },

  // ── Utilities ─────────────────────────────────────────────────────────────
  util: {
    parseBulk : (text) => ipcRenderer.invoke('util:parseBulk', text),
  },

  // ── Logs ──────────────────────────────────────────────────────────────────
  logs: {
    getAll : (f) => ipcRenderer.invoke('logs:getAll', f),
    clear  : ()  => ipcRenderer.invoke('logs:clear'),
  },

  // ── Settings ──────────────────────────────────────────────────────────────
  settings: {
    get    : ()    => ipcRenderer.invoke('settings:get'),
    update : (d)   => ipcRenderer.invoke('settings:update', d),
  },

  // ── File dialog ───────────────────────────────────────────────────────────
  dialog: {
    openFile : () => ipcRenderer.invoke('dialog:openFile'),
  },
});
