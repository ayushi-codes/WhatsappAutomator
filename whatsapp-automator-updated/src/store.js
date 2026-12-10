'use strict';
const fs   = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.files = {
      contacts  : path.join(dataDir, 'contacts.json'),
      groups    : path.join(dataDir, 'groups.json'),
      templates : path.join(dataDir, 'templates.json'),
      scheduled : path.join(dataDir, 'scheduled.json'),
      logs      : path.join(dataDir, 'logs.json'),
      settings  : path.join(dataDir, 'settings.json'),
    };
    this._ensureDir();
    this._initFiles();
  }

  _ensureDir() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  _initFiles() {
    const defaults = {
      contacts  : [],
      groups    : [],
      templates : [],
      scheduled : [],
      logs      : [],
      settings  : {
        defaultCountryCode : '91',
        minDelay           : 4000,
        maxDelay           : 7000,
      },
    };
    for (const [key, val] of Object.entries(defaults)) {
      if (!fs.existsSync(this.files[key])) {
        this._write(this.files[key], val);
      }
    }
  }

  _read(filePath) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch { return null; }
  }

  _write(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  // ── Contacts ─────────────────────────────────────────────────────────────
  getContacts()       { return this._read(this.files.contacts) || []; }

  addContact(data) {
    const list = this.getContacts();
    const item = { id: uuidv4(), name: '', phone: '', tag: '', ...data, createdAt: new Date().toISOString() };
    list.push(item);
    this._write(this.files.contacts, list);
    return item;
  }

  updateContact(id, data) {
    const list = this.getContacts();
    const idx  = list.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('Contact not found');
    list[idx] = { ...list[idx], ...data, updatedAt: new Date().toISOString() };
    this._write(this.files.contacts, list);
    return list[idx];
  }

  deleteContact(id) {
    this._write(this.files.contacts, this.getContacts().filter(c => c.id !== id));
    return true;
  }

  bulkDeleteContacts(ids) {
    const set = new Set(ids);
    this._write(this.files.contacts, this.getContacts().filter(c => !set.has(c.id)));
    return true;
  }

  // ── Groups ────────────────────────────────────────────────────────────────
  getGroups()         { return this._read(this.files.groups) || []; }

  addGroup(data) {
    const list = this.getGroups();
    const item = { id: uuidv4(), name: '', numbers: [], ...data, createdAt: new Date().toISOString() };
    list.push(item);
    this._write(this.files.groups, list);
    return item;
  }

  updateGroup(id, data) {
    const list = this.getGroups();
    const idx  = list.findIndex(g => g.id === id);
    if (idx === -1) throw new Error('Group not found');
    list[idx] = { ...list[idx], ...data, updatedAt: new Date().toISOString() };
    this._write(this.files.groups, list);
    return list[idx];
  }

  deleteGroup(id) {
    this._write(this.files.groups, this.getGroups().filter(g => g.id !== id));
    return true;
  }

  // ── Templates ─────────────────────────────────────────────────────────────
  getTemplates()      { return this._read(this.files.templates) || []; }

  addTemplate(data) {
    const list = this.getTemplates();
    const item = { id: uuidv4(), name: '', body: '', ...data, createdAt: new Date().toISOString() };
    list.push(item);
    this._write(this.files.templates, list);
    return item;
  }

  updateTemplate(id, data) {
    const list = this.getTemplates();
    const idx  = list.findIndex(t => t.id === id);
    if (idx === -1) throw new Error('Template not found');
    list[idx] = { ...list[idx], ...data, updatedAt: new Date().toISOString() };
    this._write(this.files.templates, list);
    return list[idx];
  }

  deleteTemplate(id) {
    this._write(this.files.templates, this.getTemplates().filter(t => t.id !== id));
    return true;
  }

  // ── Scheduled ─────────────────────────────────────────────────────────────
  getScheduled()      { return this._read(this.files.scheduled) || []; }

  addScheduled(data) {
    const list = this.getScheduled();
    const item = { id: uuidv4(), ...data, status: 'pending', createdAt: new Date().toISOString() };
    list.push(item);
    this._write(this.files.scheduled, list);
    return item;
  }

  updateScheduled(id, data) {
    const list = this.getScheduled();
    const idx  = list.findIndex(s => s.id === id);
    if (idx === -1) throw new Error('Scheduled item not found');
    list[idx] = { ...list[idx], ...data };
    this._write(this.files.scheduled, list);
    return list[idx];
  }

  deleteScheduled(id) {
    this._write(this.files.scheduled, this.getScheduled().filter(s => s.id !== id));
    return true;
  }

  resetProcessingToQueue() {
    const list = this.getScheduled().map(s =>
      s.status === 'processing' ? { ...s, status: 'pending' } : s
    );
    this._write(this.files.scheduled, list);
  }

  // ── Logs ──────────────────────────────────────────────────────────────────
  getLogs()           { return this._read(this.files.logs) || []; }

  addLog(data) {
    const list = this.getLogs();
    const item = { id: uuidv4(), ...data, timestamp: data.timestamp || new Date().toISOString() };
    list.unshift(item);
    if (list.length > 2000) list.splice(2000);
    this._write(this.files.logs, list);
    return item;
  }

  clearLogs() {
    this._write(this.files.logs, []);
    return true;
  }

  // ── Settings ──────────────────────────────────────────────────────────────
  getSettings() {
    return this._read(this.files.settings) || {
      defaultCountryCode: '91', minDelay: 4000, maxDelay: 7000,
    };
  }

  updateSettings(data) {
    const settings = { ...this.getSettings(), ...data };
    this._write(this.files.settings, settings);
    return settings;
  }
}

module.exports = Store;
