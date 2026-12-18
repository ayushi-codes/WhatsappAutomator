const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_CHANNELS = new Set([
  'bootstrap',
  'whatsapp:state',
  'whatsapp:connect',
  'whatsapp:disconnect',
  'whatsapp:sync-contacts',
  'whatsapp:sync-groups',
  'whatsapp:save-group-as-regional',
  'settings:update',
  'contacts:save',
  'contacts:bulk-import',
  'contacts:bulk-delete',
  'contacts:delete',
  'groups:save',
  'groups:member-save',
  'groups:member-delete',
  'groups:delete',
  'templates:save',
  'templates:delete',
  'media:save',
  'send:now',
  'schedules:save',
  'schedules:run-now',
  'schedules:delete',
  'logs:clear',
  'export:save-zip',
]);

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  invoke: (channel, payload) => {
    if (!ALLOWED_CHANNELS.has(channel)) {
      return Promise.reject(new Error(`Blocked IPC channel: ${channel}`));
    }
    return ipcRenderer.invoke(channel, payload);
  },
  onEvent: (eventName, callback) => {
    const allowedEvents = new Set(['session', 'progress', 'store_updated']);
    if (!allowedEvents.has(eventName)) return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(`relaydesk:${eventName}`, listener);
    return () => ipcRenderer.removeListener(`relaydesk:${eventName}`, listener);
  },
});
