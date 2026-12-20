import type {
  AppSettings,
  Contact,
  ContactGroup,
  DeliveryLog,
  MediaAttachment,
  MessageTemplate,
  ScheduledMessage,
  SendProgressEvent,
  SyncedWhatsAppGroup,
  WhatsAppSessionState,
} from '../../shared/types.ts';
import {
  getMobileBootstrap,
  getMobileProgress,
  getMobileSession,
  mobileBulkImportContacts,
  mobileClearLogs,
  mobileDeleteContacts,
  mobileDeleteGroup,
  mobileDeleteSchedule,
  mobileDeleteTemplate,
  mobileRecordDirectWhatsAppLog,
  mobileRemoveGroupMember,
  mobileSaveContact,
  mobileSaveGroup,
  mobileSaveGroupMember,
  mobileSaveSchedule,
  mobileSaveTemplate,
  mobileUpdateSettings,
} from './mobileStore.ts';

export interface MobilePairingInfo {
  primaryUrl: string;
  originUrl: string;
  lanUrls: string[];
  qrDataUrl: string;
}

export interface BootstrapPayload {
  settings: AppSettings;
  contacts: Contact[];
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  templates: MessageTemplate[];
  schedules: ScheduledMessage[];
  logs: DeliveryLog[];
  session: WhatsAppSessionState;
  progress: SendProgressEvent;
  runtime: {
    platform: string;
    arch: string;
    hasSavedSession: boolean;
    lanAddresses: string[];
    port: number;
    isElectron?: boolean;
    isStandaloneMobile?: boolean;
  };
}

interface ElectronBridge {
  isElectron: boolean;
  platform: string;
  invoke: <T = unknown>(channel: string, payload?: unknown) => Promise<T>;
  onEvent: (eventName: 'session' | 'progress' | 'store_updated', cb: (data: unknown) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronBridge;
  }
}

const REMOTE_ENGINE_KEY = 'relaydesk_remote_engine_url';
const STANDALONE_MOBILE_KEY = 'relaydesk_standalone_mobile_mode';
export const DEFAULT_CLOUD_ENGINE_URL =
  'https://ais-pre-f7ratjj4v677kjqmcd25xw-310676082803.asia-southeast1.run.app';
let standaloneRuntimeActive = false;

// Check URL query param ?engine=https://... (from scanning Website QR code)
if (typeof window !== 'undefined') {
  try {
    const params = new URLSearchParams(window.location.search);
    const engineParam = params.get('engine');
    if (engineParam) {
      const clean = engineParam.trim().replace(/\/+$/, '');
      if (/^https?:\/\//i.test(clean)) {
        localStorage.setItem(REMOTE_ENGINE_KEY, clean);
        localStorage.removeItem(STANDALONE_MOBILE_KEY);
      }
      params.delete('engine');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
      );
    }
  } catch {
    // ignore URL errors
  }
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  if (typeof w.Capacitor?.isNativePlatform === 'function') {
    return w.Capacitor.isNativePlatform();
  }
  return window.location.protocol === 'capacitor:';
}

export function getRemoteEngineUrl(): string {
  try {
    const saved = localStorage.getItem(REMOTE_ENGINE_KEY) || '';
    if (saved) return saved;
    if (isCapacitorNative() && localStorage.getItem(STANDALONE_MOBILE_KEY) !== '1') {
      return DEFAULT_CLOUD_ENGINE_URL;
    }
    return '';
  } catch {
    return isCapacitorNative() ? DEFAULT_CLOUD_ENGINE_URL : '';
  }
}

export function setRemoteEngineUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(REMOTE_ENGINE_KEY, clean);
      localStorage.removeItem(STANDALONE_MOBILE_KEY);
      standaloneRuntimeActive = false;
    } else {
      localStorage.removeItem(REMOTE_ENGINE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function setStandaloneMobileMode(enabled: boolean): void {
  standaloneRuntimeActive = enabled;
  try {
    if (enabled) {
      localStorage.setItem(STANDALONE_MOBILE_KEY, '1');
      localStorage.removeItem(REMOTE_ENGINE_KEY);
    } else {
      localStorage.removeItem(STANDALONE_MOBILE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isStandaloneMobileMode(): boolean {
  if (standaloneRuntimeActive) return true;
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(STANDALONE_MOBILE_KEY) === '1') return true;
  } catch {
    // ignore
  }
  return false;
}

function getApiBase(): string {
  const override = getRemoteEngineUrl();
  return override || '';
}

export function isElectronEnv(): boolean {
  return Boolean(typeof window !== 'undefined' && window.electronAPI?.isElectron);
}

async function httpJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    cache: 'no-store',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new Error(`Request failed (${res.status})`);
    }
    throw new Error('Expected JSON API response');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  async bootstrap(): Promise<BootstrapPayload> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke<BootstrapPayload>('bootstrap');
    }
    if (isStandaloneMobileMode()) {
      standaloneRuntimeActive = true;
      return getMobileBootstrap();
    }
    try {
      return await httpJson<BootstrapPayload>('/api/bootstrap');
    } catch (err) {
      // Automatically activate on-device mobile mode if launched inside Capacitor APK or without a server
      if (isCapacitorNative() || !getRemoteEngineUrl()) {
        standaloneRuntimeActive = true;
        return getMobileBootstrap();
      }
      throw err;
    }
  },

  async getMobilePairingInfo(): Promise<MobilePairingInfo> {
    return httpJson<MobilePairingInfo>('/api/mobile/pairing-info');
  },

  async getWhatsAppState(): Promise<WhatsAppSessionState> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke<WhatsAppSessionState>('whatsapp:state');
    }
    if (isStandaloneMobileMode()) return getMobileSession();
    return httpJson<WhatsAppSessionState>('/api/whatsapp/state');
  },

  async connectWhatsApp(phoneNumber?: string): Promise<WhatsAppSessionState> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke<WhatsAppSessionState>('whatsapp:connect', { phoneNumber });
    }
    if (isStandaloneMobileMode()) {
      throw new Error('Link your Website or Desktop Engine URL in Mobile & APK to enable live WhatsApp phone pairing.');
    }
    return httpJson<WhatsAppSessionState>('/api/whatsapp/connect', {
      method: 'POST',
      body: JSON.stringify(phoneNumber ? { phoneNumber } : {}),
    });
  },

  async disconnectWhatsApp(logout = false): Promise<WhatsAppSessionState> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke<WhatsAppSessionState>('whatsapp:disconnect', { logout });
    }
    if (isStandaloneMobileMode()) return getMobileSession();
    return httpJson<WhatsAppSessionState>('/api/whatsapp/disconnect', {
      method: 'POST',
      body: JSON.stringify({ logout }),
    });
  },

  async syncContacts(): Promise<{
    summary: { added: number; updated: number; skipped: number; total: number };
    contacts: Contact[];
  }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('whatsapp:sync-contacts');
    }
    if (isStandaloneMobileMode()) {
      throw new Error('Connect to your Desktop/Website Engine to sync WhatsApp contacts automatically.');
    }
    return httpJson('/api/whatsapp/sync-contacts', { method: 'POST' });
  },

  async syncWhatsAppGroups(): Promise<{
    summary: { total: number; added: number; updated: number };
    whatsappGroups: SyncedWhatsAppGroup[];
  }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('whatsapp:sync-groups');
    }
    if (isStandaloneMobileMode()) {
      throw new Error('Connect to your Desktop/Website Engine to sync joined WhatsApp groups.');
    }
    return httpJson('/api/whatsapp/sync-groups', { method: 'POST' });
  },

  async saveWhatsAppGroupAsRegional(
    groupId: string,
    options?: { name?: string; region?: string; area?: string; description?: string }
  ): Promise<{ group: ContactGroup; groups: ContactGroup[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('whatsapp:save-group-as-regional', {
        groupId,
        ...(options || {}),
      });
    }
    if (isStandaloneMobileMode()) {
      throw new Error('Connect to your Desktop/Website Engine to import WhatsApp group members.');
    }
    return httpJson(`/api/whatsapp/groups/${encodeURIComponent(groupId)}/save-as-regional`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    });
  },

  async updateSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('settings:update', settings);
    }
    if (isStandaloneMobileMode()) {
      return mobileUpdateSettings(settings);
    }
    return httpJson('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  async saveContact(input: {
    id?: string;
    name: string;
    rawPhone: string;
    manualCountryCode?: string;
    region?: string;
    area?: string;
    tags?: string[];
    notes?: string;
    manuallyEdited?: boolean;
  }): Promise<{ contact: Contact; deduplicated: boolean; contacts: Contact[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('contacts:save', input);
    }
    if (isStandaloneMobileMode()) {
      return mobileSaveContact(input);
    }
    if (input.id) {
      return httpJson(`/api/contacts/${encodeURIComponent(input.id)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return httpJson('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async bulkImportContacts(
    entries: Array<{
      name?: string;
      rawPhone: string;
      manualCountryCode?: string;
      region?: string;
      area?: string;
      tags?: string[];
    }>
  ): Promise<{ summary: { added: number; merged: number; invalid: number }; contacts: Contact[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('contacts:bulk-import', { entries });
    }
    if (isStandaloneMobileMode()) {
      return mobileBulkImportContacts(entries);
    }
    return httpJson('/api/contacts/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ entries }),
    });
  },

  async bulkDeleteContacts(ids: string[]): Promise<{ deletedCount: number; contacts: Contact[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('contacts:bulk-delete', { ids });
    }
    if (isStandaloneMobileMode()) {
      return mobileDeleteContacts(ids);
    }
    return httpJson('/api/contacts/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async deleteContact(id: string): Promise<{ contacts: Contact[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('contacts:delete', { id });
    }
    if (isStandaloneMobileMode()) {
      return { contacts: mobileDeleteContacts([id]).contacts };
    }
    return httpJson(`/api/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async saveGroup(input: {
    id?: string;
    name: string;
    description?: string;
    region?: string;
    area?: string;
    members?: Array<{
      id?: string;
      contactId?: string;
      name: string;
      rawPhone: string;
      manualCountryCode?: string;
    }>;
  }): Promise<{ group: ContactGroup; groups: ContactGroup[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('groups:save', input);
    }
    if (isStandaloneMobileMode()) {
      return mobileSaveGroup(input);
    }
    if (input.id) {
      return httpJson(`/api/groups/${encodeURIComponent(input.id)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return httpJson('/api/groups', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async saveGroupMember(
    groupId: string,
    member: {
      memberId?: string;
      contactId?: string;
      name: string;
      rawPhone: string;
      manualCountryCode?: string;
    }
  ): Promise<{ group: ContactGroup; groups: ContactGroup[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('groups:member-save', { groupId, member });
    }
    if (isStandaloneMobileMode()) {
      return mobileSaveGroupMember(groupId, member);
    }
    if (member.memberId) {
      return httpJson(
        `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(member.memberId)}`,
        {
          method: 'PUT',
          body: JSON.stringify(member),
        }
      );
    }
    return httpJson(`/api/groups/${encodeURIComponent(groupId)}/members`, {
      method: 'POST',
      body: JSON.stringify(member),
    });
  },

  async removeGroupMember(groupId: string, memberId: string): Promise<{ group: ContactGroup; groups: ContactGroup[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('groups:member-delete', { groupId, memberId });
    }
    if (isStandaloneMobileMode()) {
      return mobileRemoveGroupMember(groupId, memberId);
    }
    return httpJson(
      `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    );
  },

  async deleteGroup(id: string): Promise<{ groups: ContactGroup[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('groups:delete', { id });
    }
    if (isStandaloneMobileMode()) {
      return mobileDeleteGroup(id);
    }
    return httpJson(`/api/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async saveTemplate(input: {
    id?: string;
    name: string;
    category?: string;
    body: string;
  }): Promise<{ template: MessageTemplate; templates: MessageTemplate[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('templates:save', input);
    }
    if (isStandaloneMobileMode()) {
      return mobileSaveTemplate(input);
    }
    if (input.id) {
      return httpJson(`/api/templates/${encodeURIComponent(input.id)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return httpJson('/api/templates', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async deleteTemplate(id: string): Promise<{ templates: MessageTemplate[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('templates:delete', { id });
    }
    if (isStandaloneMobileMode()) {
      return mobileDeleteTemplate(id);
    }
    return httpJson(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async uploadMedia(file: File): Promise<MediaAttachment> {
    if (isStandaloneMobileMode()) {
      throw new Error('Media attachments require a connected Website or Desktop Engine.');
    }
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read attachment file'));
      reader.readAsDataURL(file);
    });

    const payload = {
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      base64Data,
    };

    if (isElectronEnv()) {
      return window.electronAPI!.invoke<MediaAttachment>('media:save', payload);
    }
    return httpJson<MediaAttachment>('/api/media', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  recordMobileDirectLog(entry: {
    jobTitle: string;
    recipientName: string;
    normalizedPhone: string;
    messagePreview: string;
  }): DeliveryLog[] {
    return mobileRecordDirectWhatsAppLog(entry);
  },

  async sendNow(input: {
    title: string;
    recipients: ScheduledMessage['recipients'];
    messageBody: string;
    mediaAttachment?: MediaAttachment | null;
    idempotencyKey: string;
  }): Promise<{ result: { sent: number; failed: number; total: number }; logs: DeliveryLog[]; progress: SendProgressEvent }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('send:now', input);
    }
    if (isStandaloneMobileMode()) {
      throw new Error('Use the Direct WhatsApp Queue on mobile, or connect your Website/Desktop Engine for hands-free bulk sending.');
    }
    return httpJson('/api/send-now', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async saveSchedule(input: {
    id?: string;
    title: string;
    templateId?: string;
    messageBody: string;
    mediaAttachment?: MediaAttachment | null;
    recipients: ScheduledMessage['recipients'];
    scheduledAt: string;
    recurrence: ScheduledMessage['recurrence'];
    cronExpression?: string;
  }): Promise<{ schedule: ScheduledMessage; schedules: ScheduledMessage[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('schedules:save', input);
    }
    if (isStandaloneMobileMode()) {
      return mobileSaveSchedule(input);
    }
    if (input.id) {
      return httpJson(`/api/schedules/${encodeURIComponent(input.id)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return httpJson('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async runScheduleNow(id: string): Promise<{ ok: boolean; schedules: ScheduledMessage[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('schedules:run-now', { id });
    }
    if (isStandaloneMobileMode()) {
      throw new Error('Background cron execution requires a connected Website or Desktop Engine.');
    }
    return httpJson(`/api/schedules/${encodeURIComponent(id)}/run-now`, { method: 'POST' });
  },

  async deleteSchedule(id: string): Promise<{ schedules: ScheduledMessage[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('schedules:delete', { id });
    }
    if (isStandaloneMobileMode()) {
      return mobileDeleteSchedule(id);
    }
    return httpJson(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async clearLogs(): Promise<{ logs: DeliveryLog[] }> {
    if (isElectronEnv()) {
      return window.electronAPI!.invoke('logs:clear');
    }
    if (isStandaloneMobileMode()) {
      return mobileClearLogs();
    }
    return httpJson('/api/logs', { method: 'DELETE' });
  },

  subscribeEvents(handlers: {
    onSession?: (session: WhatsAppSessionState) => void;
    onProgress?: (progress: SendProgressEvent) => void;
    onStoreUpdated?: (payload: {
      schedules?: ScheduledMessage[];
      logs?: DeliveryLog[];
      whatsappGroups?: SyncedWhatsAppGroup[];
    }) => void;
  }): () => void {
    if (isElectronEnv()) {
      const u1 = window.electronAPI!.onEvent('session', (d) =>
        handlers.onSession?.(d as WhatsAppSessionState)
      );
      const u2 = window.electronAPI!.onEvent('progress', (d) =>
        handlers.onProgress?.(d as SendProgressEvent)
      );
      const u3 = window.electronAPI!.onEvent('store_updated', (d) =>
        handlers.onStoreUpdated?.(
          d as {
            schedules?: ScheduledMessage[];
            logs?: DeliveryLog[];
            whatsappGroups?: SyncedWhatsAppGroup[];
          }
        )
      );
      return () => {
        u1();
        u2();
        u3();
      };
    }

    if (isStandaloneMobileMode()) {
      handlers.onSession?.(getMobileSession());
      handlers.onProgress?.(getMobileProgress());
      return () => undefined;
    }

    const es = new EventSource(`${getApiBase()}/api/events`);
    es.addEventListener('session', (ev) => {
      try {
        handlers.onSession?.(JSON.parse((ev as MessageEvent).data) as WhatsAppSessionState);
      } catch {
        // ignore parse error
      }
    });
    es.addEventListener('progress', (ev) => {
      try {
        handlers.onProgress?.(JSON.parse((ev as MessageEvent).data) as SendProgressEvent);
      } catch {
        // ignore parse error
      }
    });
    es.addEventListener('store_updated', (ev) => {
      try {
        handlers.onStoreUpdated?.(
          JSON.parse((ev as MessageEvent).data) as {
            schedules?: ScheduledMessage[];
            logs?: DeliveryLog[];
            whatsappGroups?: SyncedWhatsAppGroup[];
          }
        );
      } catch {
        // ignore parse error
      }
    });
    return () => es.close();
  },
};
