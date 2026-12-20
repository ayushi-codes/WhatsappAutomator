import { normalizePhoneNumber } from '../../shared/phone.ts';
import type {
  AppDataStore,
  AppSettings,
  Contact,
  ContactGroup,
  DeliveryLog,
  GroupMember,
  MessageTemplate,
  ScheduledMessage,
  SendProgressEvent,
  WhatsAppSessionState,
} from '../../shared/types.ts';

const MOBILE_STORE_KEY = 'relaydesk_mobile_ondevice_store_v1';

const DEFAULT_MOBILE_SETTINGS: AppSettings = {
  defaultCountryCode: '91',
  defaultCountryIso: 'IN',
  minDelayMs: 4000,
  maxDelayMs: 7000,
  maxRetries: 3,
  autoReconnect: true,
  lanBridgeEnabled: false,
};

const STARTER_TEMPLATES: MessageTemplate[] = [
  {
    id: 'tpl-appointment-reminder',
    name: 'Appointment Reminder',
    category: 'Reminders',
    body: 'Hi {{name}}, this is a quick reminder for your upcoming appointment scheduled tomorrow. Reply here if you need to reschedule.',
    variables: ['name'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'tpl-follow-up',
    name: 'Follow-Up Check-In',
    category: 'Follow-up',
    body: 'Hello {{name}}, following up on our earlier message. Let me know if you have any questions or would like to proceed.',
    variables: ['name'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function extractVars(body: string): string[] {
  const matches = body.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) || [];
  const vars = new Set<string>();
  for (const m of matches) {
    const clean = m.replace(/\{\{|\}\}/g, '').trim();
    if (clean) vars.add(clean);
  }
  return Array.from(vars);
}

function createInitial(): AppDataStore {
  return {
    version: 2,
    settings: { ...DEFAULT_MOBILE_SETTINGS },
    contacts: [],
    groups: [],
    whatsappGroups: [],
    templates: STARTER_TEMPLATES.map((t) => ({ ...t })),
    schedules: [],
    logs: [],
  };
}

function loadStore(): AppDataStore {
  try {
    const raw = localStorage.getItem(MOBILE_STORE_KEY);
    if (!raw) {
      const init = createInitial();
      saveStore(init);
      return init;
    }
    const parsed = JSON.parse(raw) as Partial<AppDataStore>;
    return {
      version: 2,
      settings: { ...DEFAULT_MOBILE_SETTINGS, ...(parsed.settings || {}) },
      contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
      whatsappGroups: Array.isArray(parsed.whatsappGroups) ? parsed.whatsappGroups : [],
      templates: Array.isArray(parsed.templates) ? parsed.templates : STARTER_TEMPLATES,
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
  } catch {
    return createInitial();
  }
}

function saveStore(store: AppDataStore): void {
  try {
    localStorage.setItem(MOBILE_STORE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function getMobileSession(): WhatsAppSessionState {
  return {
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
}

export function getMobileProgress(): SendProgressEvent {
  return {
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
    message: 'On-device mobile mode ready · use direct WhatsApp handoff or link your Website/Desktop engine',
    updatedAt: new Date().toISOString(),
  };
}

export function getMobileBootstrap() {
  const data = loadStore();
  return {
    settings: data.settings,
    contacts: data.contacts,
    groups: data.groups,
    whatsappGroups: data.whatsappGroups,
    templates: data.templates,
    schedules: data.schedules,
    logs: data.logs,
    session: getMobileSession(),
    progress: getMobileProgress(),
    runtime: {
      platform: 'android',
      arch: 'mobile',
      hasSavedSession: false,
      lanAddresses: [] as string[],
      port: 0,
      isStandaloneMobile: true,
    },
  };
}

export function mobileUpdateSettings(partial: Partial<AppSettings>): AppSettings {
  const store = loadStore();
  const minDelayMs = Math.max(2000, Number(partial.minDelayMs ?? store.settings.minDelayMs) || 4000);
  const maxDelayMs = Math.max(minDelayMs, Number(partial.maxDelayMs ?? store.settings.maxDelayMs) || 7000);
  store.settings = {
    ...store.settings,
    ...partial,
    minDelayMs,
    maxDelayMs,
    maxRetries: Math.min(5, Math.max(1, Number(partial.maxRetries ?? store.settings.maxRetries) || 3)),
  };
  saveStore(store);
  return store.settings;
}

export function mobileSaveContact(input: {
  id?: string;
  name: string;
  rawPhone: string;
  manualCountryCode?: string;
  region?: string;
  area?: string;
  tags?: string[];
  notes?: string;
  manuallyEdited?: boolean;
}): { contact: Contact; deduplicated: boolean; contacts: Contact[] } {
  const store = loadStore();
  const norm = normalizePhoneNumber(
    input.rawPhone,
    store.settings.defaultCountryCode,
    input.manualCountryCode
  );
  if (!norm.valid) {
    throw new Error(norm.errorReason || 'Invalid phone number');
  }

  const now = new Date().toISOString();
  const existing = store.contacts.find(
    (c) => (input.id && c.id === input.id) || c.normalizedPhone === norm.normalizedPhone
  );

  if (existing) {
    const mergedTags = Array.from(
      new Set([...(input.tags ?? existing.tags)].map((t) => t.trim()).filter(Boolean))
    );
    const updated: Contact = {
      ...existing,
      name: input.name.trim() || existing.name,
      rawPhone: input.rawPhone.trim(),
      normalizedPhone: norm.normalizedPhone,
      countryCode: norm.countryCode,
      nationalNumber: norm.nationalNumber,
      region: input.region !== undefined ? input.region.trim() : existing.region,
      area: input.area !== undefined ? input.area.trim() : existing.area,
      tags: mergedTags,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      manuallyEdited: input.manuallyEdited ?? true,
      updatedAt: now,
    };
    store.contacts = store.contacts.map((c) => (c.id === existing.id ? updated : c));
    saveStore(store);
    return { contact: updated, deduplicated: !input.id || existing.id !== input.id, contacts: store.contacts };
  }

  const contact: Contact = {
    id: uid('cnt'),
    name: input.name.trim() || norm.normalizedPhone,
    rawPhone: input.rawPhone.trim(),
    normalizedPhone: norm.normalizedPhone,
    countryCode: norm.countryCode,
    nationalNumber: norm.nationalNumber,
    region: input.region?.trim() || '',
    area: input.area?.trim() || '',
    tags: Array.from(new Set((input.tags || []).map((t) => t.trim()).filter(Boolean))),
    notes: input.notes?.trim() || '',
    source: 'manual',
    manuallyEdited: input.manuallyEdited ?? true,
    createdAt: now,
    updatedAt: now,
  };
  store.contacts = [contact, ...store.contacts];
  saveStore(store);
  return { contact, deduplicated: false, contacts: store.contacts };
}

export function mobileBulkImportContacts(
  entries: Array<{
    name?: string;
    rawPhone: string;
    manualCountryCode?: string;
    region?: string;
    area?: string;
    tags?: string[];
  }>
): { summary: { added: number; merged: number; invalid: number }; contacts: Contact[] } {
  let added = 0;
  let merged = 0;
  let invalid = 0;
  for (const e of entries) {
    try {
      const res = mobileSaveContact({
        name: e.name || e.rawPhone,
        rawPhone: e.rawPhone,
        manualCountryCode: e.manualCountryCode,
        region: e.region,
        area: e.area,
        tags: e.tags,
        manuallyEdited: false,
      });
      if (res.deduplicated) merged += 1;
      else added += 1;
    } catch {
      invalid += 1;
    }
  }
  return { summary: { added, merged, invalid }, contacts: loadStore().contacts };
}

export function mobileDeleteContacts(ids: string[]): { deletedCount: number; contacts: Contact[] } {
  const store = loadStore();
  const idSet = new Set(ids);
  const before = store.contacts.length;
  store.contacts = store.contacts.filter((c) => !idSet.has(c.id));
  saveStore(store);
  return { deletedCount: before - store.contacts.length, contacts: store.contacts };
}

export function mobileSaveGroup(input: {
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
}): { group: ContactGroup; groups: ContactGroup[] } {
  const store = loadStore();
  const now = new Date().toISOString();
  const existing = input.id ? store.groups.find((g) => g.id === input.id) : undefined;

  let members: GroupMember[] = existing ? [...existing.members] : [];
  if (Array.isArray(input.members)) {
    const dedup = new Map<string, GroupMember>();
    for (const m of input.members) {
      const norm = normalizePhoneNumber(m.rawPhone, store.settings.defaultCountryCode, m.manualCountryCode);
      if (!norm.valid) continue;
      dedup.set(norm.normalizedPhone, {
        id: m.id || uid('mem'),
        contactId: m.contactId,
        name: m.name.trim() || norm.normalizedPhone,
        rawPhone: m.rawPhone.trim(),
        normalizedPhone: norm.normalizedPhone,
        countryCode: norm.countryCode,
        nationalNumber: norm.nationalNumber,
      });
    }
    members = Array.from(dedup.values());
  }

  const group: ContactGroup = existing
    ? {
        ...existing,
        name: input.name.trim() || existing.name,
        description: input.description !== undefined ? input.description.trim() : existing.description,
        region: input.region !== undefined ? input.region.trim() : existing.region,
        area: input.area !== undefined ? input.area.trim() : existing.area,
        members,
        updatedAt: now,
      }
    : {
        id: uid('grp'),
        name: input.name.trim() || 'Untitled Group',
        description: input.description?.trim() || '',
        region: input.region?.trim() || '',
        area: input.area?.trim() || '',
        members,
        createdAt: now,
        updatedAt: now,
      };

  store.groups = existing
    ? store.groups.map((g) => (g.id === existing.id ? group : g))
    : [group, ...store.groups];
  saveStore(store);
  return { group, groups: store.groups };
}

export function mobileSaveGroupMember(
  groupId: string,
  member: {
    memberId?: string;
    contactId?: string;
    name: string;
    rawPhone: string;
    manualCountryCode?: string;
  }
): { group: ContactGroup; groups: ContactGroup[] } {
  const store = loadStore();
  const group = store.groups.find((g) => g.id === groupId);
  if (!group) throw new Error('Group not found');
  const norm = normalizePhoneNumber(
    member.rawPhone,
    store.settings.defaultCountryCode,
    member.manualCountryCode
  );
  if (!norm.valid) throw new Error(norm.errorReason || 'Invalid phone number');

  const entry: GroupMember = {
    id: member.memberId || uid('mem'),
    contactId: member.contactId,
    name: member.name.trim() || norm.normalizedPhone,
    rawPhone: member.rawPhone.trim(),
    normalizedPhone: norm.normalizedPhone,
    countryCode: norm.countryCode,
    nationalNumber: norm.nationalNumber,
  };

  if (member.memberId) {
    group.members = group.members.map((m) => (m.id === member.memberId ? entry : m));
  } else {
    group.members = [
      ...group.members.filter((m) => m.normalizedPhone !== norm.normalizedPhone),
      entry,
    ];
  }
  group.updatedAt = new Date().toISOString();
  saveStore(store);
  return { group, groups: store.groups };
}

export function mobileRemoveGroupMember(
  groupId: string,
  memberId: string
): { group: ContactGroup; groups: ContactGroup[] } {
  const store = loadStore();
  const group = store.groups.find((g) => g.id === groupId);
  if (!group) throw new Error('Group not found');
  group.members = group.members.filter((m) => m.id !== memberId);
  group.updatedAt = new Date().toISOString();
  saveStore(store);
  return { group, groups: store.groups };
}

export function mobileDeleteGroup(id: string): { groups: ContactGroup[] } {
  const store = loadStore();
  store.groups = store.groups.filter((g) => g.id !== id);
  saveStore(store);
  return { groups: store.groups };
}

export function mobileSaveTemplate(input: {
  id?: string;
  name: string;
  category?: string;
  body: string;
}): { template: MessageTemplate; templates: MessageTemplate[] } {
  const store = loadStore();
  const now = new Date().toISOString();
  const existing = input.id ? store.templates.find((t) => t.id === input.id) : undefined;
  const template: MessageTemplate = existing
    ? {
        ...existing,
        name: input.name.trim() || existing.name,
        category: input.category?.trim() || 'General',
        body: input.body,
        variables: extractVars(input.body),
        updatedAt: now,
      }
    : {
        id: uid('tpl'),
        name: input.name.trim() || 'Untitled Template',
        category: input.category?.trim() || 'General',
        body: input.body,
        variables: extractVars(input.body),
        createdAt: now,
        updatedAt: now,
      };
  store.templates = existing
    ? store.templates.map((t) => (t.id === existing.id ? template : t))
    : [template, ...store.templates];
  saveStore(store);
  return { template, templates: store.templates };
}

export function mobileDeleteTemplate(id: string): { templates: MessageTemplate[] } {
  const store = loadStore();
  store.templates = store.templates.filter((t) => t.id !== id);
  saveStore(store);
  return { templates: store.templates };
}

export function mobileSaveSchedule(input: {
  id?: string;
  title: string;
  templateId?: string;
  messageBody: string;
  recipients: ScheduledMessage['recipients'];
  scheduledAt: string;
  recurrence: ScheduledMessage['recurrence'];
  cronExpression?: string;
}): { schedule: ScheduledMessage; schedules: ScheduledMessage[] } {
  const store = loadStore();
  const now = new Date().toISOString();
  const count = resolveMobileRecipients(store, input.recipients).length;
  const existing = input.id ? store.schedules.find((s) => s.id === input.id) : undefined;
  const schedule: ScheduledMessage = existing
    ? {
        ...existing,
        title: input.title.trim() || existing.title,
        templateId: input.templateId,
        messageBody: input.messageBody,
        recipients: input.recipients,
        resolvedRecipientCount: count,
        scheduledAt: input.scheduledAt,
        recurrence: input.recurrence,
        cronExpression: input.cronExpression,
        updatedAt: now,
      }
    : {
        id: uid('sch'),
        title: input.title.trim() || 'Mobile Reminder',
        templateId: input.templateId,
        messageBody: input.messageBody,
        recipients: input.recipients,
        resolvedRecipientCount: count,
        scheduledAt: input.scheduledAt,
        recurrence: input.recurrence,
        cronExpression: input.cronExpression,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
  store.schedules = existing
    ? store.schedules.map((s) => (s.id === existing.id ? schedule : s))
    : [schedule, ...store.schedules];
  saveStore(store);
  return { schedule, schedules: store.schedules };
}

export function mobileDeleteSchedule(id: string): { schedules: ScheduledMessage[] } {
  const store = loadStore();
  store.schedules = store.schedules.filter((s) => s.id !== id);
  saveStore(store);
  return { schedules: store.schedules };
}

export function mobileRecordDirectWhatsAppLog(entry: {
  jobTitle: string;
  recipientName: string;
  normalizedPhone: string;
  messagePreview: string;
}): DeliveryLog[] {
  const store = loadStore();
  const log: DeliveryLog = {
    id: uid('log'),
    jobId: uid('mobile-wa'),
    jobTitle: entry.jobTitle || 'WhatsApp Mobile Handoff',
    jobType: 'instant',
    targetKind: 'contact',
    recipientName: entry.recipientName,
    normalizedPhone: entry.normalizedPhone,
    messagePreview: entry.messagePreview.slice(0, 180),
    hasMedia: false,
    status: 'sent',
    attempts: 1,
    timestamp: new Date().toISOString(),
  };
  store.logs = [log, ...store.logs].slice(0, 500);
  saveStore(store);
  return store.logs;
}

export function mobileClearLogs(): { logs: DeliveryLog[] } {
  const store = loadStore();
  store.logs = [];
  saveStore(store);
  return { logs: [] };
}

function resolveMobileRecipients(
  store: AppDataStore,
  recipients: ScheduledMessage['recipients']
): Array<{ name: string; normalizedPhone: string }> {
  const map = new Map<string, { name: string; normalizedPhone: string }>();
  for (const id of recipients.contactIds || []) {
    const c = store.contacts.find((x) => x.id === id);
    if (c) map.set(c.normalizedPhone, { name: c.name, normalizedPhone: c.normalizedPhone });
  }
  for (const gid of recipients.groupIds || []) {
    const g = store.groups.find((x) => x.id === gid);
    if (g) {
      for (const m of g.members) {
        map.set(m.normalizedPhone, { name: m.name, normalizedPhone: m.normalizedPhone });
      }
    }
  }
  for (const p of recipients.pastedNumbers || []) {
    map.set(p.normalizedPhone, { name: p.name || p.normalizedPhone, normalizedPhone: p.normalizedPhone });
  }
  return Array.from(map.values());
}

export function buildWhatsAppDirectUrl(normalizedPhone: string, message: string): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  const text = encodeURIComponent(message);
  return `https://wa.me/${digits}?text=${text}`;
}
