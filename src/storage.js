'use strict';

const fs = require('fs');
const path = require('path');

let dataDir = null;

function init(userDataPath) {
  dataDir = path.join(userDataPath, 'wa_automator_data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
}

const DEFAULTS = {
  contacts: [],
  groups: [],
  templates: [],
  scheduled: [],
  logs: [],
  settings: {
    defaultCountryCode: '91',
    minDelay: 2000,
    maxDelay: 7000,
    retries: 3,
  },
};

function filePath(key) {
  if (!dataDir) throw new Error('Storage not initialized');
  return path.join(dataDir, `${key}.json`);
}

function load(key) {
  const fp = filePath(key);
  if (!fs.existsSync(fp)) return JSON.parse(JSON.stringify(DEFAULTS[key] ?? []));
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return JSON.parse(JSON.stringify(DEFAULTS[key] ?? []));
  }
}

function save(key, data) {
  fs.writeFileSync(filePath(key), JSON.stringify(data, null, 2), 'utf8');
}

// ── Contacts ─────────────────────────────────────────────────────────────────
function getContacts() { return load('contacts'); }
function saveContacts(data) { save('contacts', data); }

// ── Groups ────────────────────────────────────────────────────────────────────
function getGroups() { return load('groups'); }
function saveGroups(data) { save('groups', data); }

// ── Templates ────────────────────────────────────────────────────────────────
function getTemplates() { return load('templates'); }
function saveTemplates(data) { save('templates', data); }

// ── Scheduled ────────────────────────────────────────────────────────────────
function getScheduled() { return load('scheduled'); }
function saveScheduled(data) { save('scheduled', data); }

// ── Logs ──────────────────────────────────────────────────────────────────────
function getLogs() { return load('logs'); }
function saveLogs(data) { save('logs', data); }

function appendLog(entry) {
  const logs = getLogs();
  logs.unshift(entry); // newest first
  // Keep last 5000 log entries
  if (logs.length > 5000) logs.length = 5000;
  saveLogs(logs);
}

// ── Settings ──────────────────────────────────────────────────────────────────
function getSettings() { return load('settings'); }
function saveSettings(data) { save('settings', data); }

module.exports = {
  init,
  getContacts, saveContacts,
  getGroups, saveGroups,
  getTemplates, saveTemplates,
  getScheduled, saveScheduled,
  getLogs, saveLogs, appendLog,
  getSettings, saveSettings,
};
