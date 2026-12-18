import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { normalizePhoneNumber } from '../shared/phone.ts';
import type {
  AppDataStore,
  AppSettings,
  Contact,
  ContactGroup,
  DeliveryLog,
  GroupMember,
  MediaAttachment,
  MessageTemplate,
  ResolvedDeliveryTarget,
  ScheduledMessage,
  SyncedWhatsAppGroup,
} from '../shared/types.ts';

const DEFAULT_SETTINGS: AppSettings = {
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

export function extractTemplateVariables(body: string): string[] {
  const matches = body.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) || [];
  const vars = new Set<string>();
  for (const m of matches) {
    const clean = m.replace(/\{\{|\}\}/g, '').trim();
    if (clean) vars.add(clean);
  }
  return Array.from(vars);
}

export class LocalJsonStore {
  public readonly dataDir: string;
  public readonly storePath: string;
  public readonly mediaDir: string;
  public readonly authDir: string;
  private cache: AppDataStore | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(baseDataDir?: string) {
    this.dataDir = baseDataDir || path.join(os.homedir(), '.relaydesk-data');
    this.storePath = path.join(this.dataDir, 'store.json');
    this.mediaDir = path.join(this.dataDir, 'media');
    this.authDir = path.join(this.dataDir, 'wwebjs_auth');
    this.ensureDirectories();
  }

  private ensureDirectories(): void {
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.mediaDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.authDir, { recursive: true, mode: 0o700 });
  }

  private createInitialStore(): AppDataStore {
    return {
      version: 2,
      settings: { ...DEFAULT_SETTINGS },
      contacts: [],
      groups: [],
      whatsappGroups: [],
      templates: STARTER_TEMPLATES.map((t) => ({ ...t })),
      schedules: [],
      logs: [],
    };
  }

  public load(): AppDataStore {
    if (this.cache) return this.cache;
    this.ensureDirectories();

    if (!fs.existsSync(this.storePath)) {
      const initial = this.createInitialStore();
      this.cache = initial;
      this.persistSync(initial);
      return initial;
    }

    try {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AppDataStore>;
      const normalized: AppDataStore = {
        version: 2,
        settings: this.sanitizeSettings({ ...DEFAULT_SETTINGS, ...(parsed.settings || {}) }),
        contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
        groups: Array.isArray(parsed.groups) ? parsed.groups : [],
        whatsappGroups: Array.isArray(parsed.whatsappGroups) ? parsed.whatsappGroups : [],
        templates: Array.isArray(parsed.templates) ? parsed.templates : [],
        schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      };
      this.cache = normalized;
      return normalized;
    } catch (err) {
      const backupPath = `${this.storePath}.corrupt.${Date.now()}.bak`;
      try {
        fs.copyFileSync(this.storePath, backupPath);
      } catch {
        // ignore backup copy errors
      }
      console.error('Failed to parse store.json, backed up and reinitialized:', err);
      const initial = this.createInitialStore();
      this.cache = initial;
      this.persistSync(initial);
      return initial;
    }
  }

  private persistSync(data: AppDataStore): void {
    this.ensureDirectories();
    const tmpPath = `${this.storePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, this.storePath);
  }

  public async save(mutator: (draft: AppDataStore) => void): Promise<AppDataStore> {
    const op = this.writeQueue.then(() => {
      const current = this.load();
      mutator(current);
      this.persistSync(current);
      this.cache = current;
      return current;
    });
    this.writeQueue = op.then(
      () => undefined,
      () => undefined
    );
    return op;
  }

  private sanitizeSettings(input: AppSettings): AppSettings {
    const minDelay = Math.max(2000, Number(input.minDelayMs) || 4000);
    const maxDelay = Math.max(minDelay, Number(input.maxDelayMs) || 7000);
    const maxRetries = Math.min(5, Math.max(1, Number(input.maxRetries) || 3));
    return {
      defaultCountryCode: (input.defaultCountryCode || '91').replace(/\D/g, '') || '91',
      defaultCountryIso: input.defaultCountryIso || 'IN',
      minDelayMs: minDelay,
      maxDelayMs: maxDelay,
      maxRetries,
      autoReconnect: input.autoReconnect !== false,
      lanBridgeEnabled: Boolean(input.lanBridgeEnabled),
    };
  }

  // Settings
  public getSettings(): AppSettings {
    return this.load().settings;
  }

  public async updateSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    const updated = await this.save((store) => {
      store.settings = this.sanitizeSettings({ ...store.settings, ...partial });
    });
    return updated.settings;
  }

  // Contacts
  public getContacts(): Contact[] {
    return this.load().contacts;
  }

  public async addOrUpdateContact(input: {
    id?: string;
    name: string;
    rawPhone: string;
    manualCountryCode?: string;
    region?: string;
    area?: string;
    tags?: string[];
    notes?: string;
    source?: Contact['source'];
    manuallyEdited?: boolean;
  }): Promise<{ contact: Contact; deduplicated: boolean }> {
    const settings = this.getSettings();
    const norm = normalizePhoneNumber(
      input.rawPhone,
      settings.defaultCountryCode,
      input.manualCountryCode
    );
    if (!norm.valid) {
      throw new Error(norm.errorReason || 'Invalid phone number');
    }

    let resultContact!: Contact;
    let deduplicated = false;
    const now = new Date().toISOString();

    await this.save((store) => {
      const cleanTags = Array.from(
        new Set((input.tags || []).map((t) => t.trim()).filter(Boolean))
      );

      const existingById = input.id
        ? store.contacts.find((c) => c.id === input.id)
        : undefined;
      const existingByPhone = store.contacts.find(
        (c) => c.normalizedPhone === norm.normalizedPhone && c.id !== input.id
      );

      if (existingById) {
        if (existingByPhone) {
          throw new Error(`Another contact already uses ${norm.normalizedPhone}`);
        }
        existingById.name = input.name.trim() || existingById.name;
        existingById.rawPhone = input.rawPhone.trim();
        existingById.normalizedPhone = norm.normalizedPhone;
        existingById.countryCode = norm.countryCode;
        existingById.nationalNumber = norm.nationalNumber;
        existingById.region = (input.region ?? existingById.region ?? '').trim();
        existingById.area = (input.area ?? existingById.area ?? '').trim();
        existingById.tags = cleanTags;
        existingById.notes = (input.notes ?? existingById.notes).trim();
        existingById.manuallyEdited = input.manuallyEdited ?? true;
        existingById.updatedAt = now;
        resultContact = existingById;
        return;
      }

      if (existingByPhone) {
        deduplicated = true;
        const mergedTags = Array.from(new Set([...existingByPhone.tags, ...cleanTags]));
        if (!existingByPhone.manuallyEdited && input.name.trim()) {
          existingByPhone.name = input.name.trim();
        }
        if (input.region?.trim() && !existingByPhone.region) {
          existingByPhone.region = input.region.trim();
        }
        if (input.area?.trim() && !existingByPhone.area) {
          existingByPhone.area = input.area.trim();
        }
        existingByPhone.tags = mergedTags;
        if (input.notes?.trim() && !existingByPhone.notes) {
          existingByPhone.notes = input.notes.trim();
        }
        existingByPhone.updatedAt = now;
        resultContact = existingByPhone;
        return;
      }

      const created: Contact = {
        id: crypto.randomUUID(),
        name: input.name.trim() || norm.normalizedPhone,
        rawPhone: input.rawPhone.trim(),
        normalizedPhone: norm.normalizedPhone,
        countryCode: norm.countryCode,
        nationalNumber: norm.nationalNumber,
        region: (input.region || '').trim(),
        area: (input.area || '').trim(),
        tags: cleanTags,
        notes: (input.notes || '').trim(),
        source: input.source || 'manual',
        manuallyEdited: input.manuallyEdited ?? false,
        createdAt: now,
        updatedAt: now,
      };
      store.contacts.unshift(created);
      resultContact = created;
    });

    return { contact: resultContact, deduplicated };
  }

  public async bulkImportContacts(
    entries: Array<{
      name?: string;
      rawPhone: string;
      manualCountryCode?: string;
      region?: string;
      area?: string;
      tags?: string[];
    }>
  ): Promise<{ added: number; merged: number; invalid: number }> {
    const settings = this.getSettings();
    let added = 0;
    let merged = 0;
    let invalid = 0;
    const now = new Date().toISOString();

    await this.save((store) => {
      const byPhone = new Map(store.contacts.map((c) => [c.normalizedPhone, c]));

      for (const entry of entries) {
        const norm = normalizePhoneNumber(
          entry.rawPhone,
          settings.defaultCountryCode,
          entry.manualCountryCode
        );
        if (!norm.valid) {
          invalid++;
          continue;
        }
        const existing = byPhone.get(norm.normalizedPhone);
        const cleanTags = (entry.tags || []).map((t) => t.trim()).filter(Boolean);

        if (existing) {
          merged++;
          existing.tags = Array.from(new Set([...existing.tags, ...cleanTags]));
          if (!existing.manuallyEdited && entry.name?.trim() && existing.name === existing.normalizedPhone) {
            existing.name = entry.name.trim();
          }
          if (entry.region?.trim() && !existing.region) existing.region = entry.region.trim();
          if (entry.area?.trim() && !existing.area) existing.area = entry.area.trim();
          existing.updatedAt = now;
        } else {
          const contact: Contact = {
            id: crypto.randomUUID(),
            name: entry.name?.trim() || norm.normalizedPhone,
            rawPhone: entry.rawPhone.trim(),
            normalizedPhone: norm.normalizedPhone,
            countryCode: norm.countryCode,
            nationalNumber: norm.nationalNumber,
            region: (entry.region || '').trim(),
            area: (entry.area || '').trim(),
            tags: cleanTags,
            notes: '',
            source: 'bulk_import',
            manuallyEdited: false,
            createdAt: now,
            updatedAt: now,
          };
          store.contacts.unshift(contact);
          byPhone.set(norm.normalizedPhone, contact);
          added++;
        }
      }
    });

    return { added, merged, invalid };
  }

  public async upsertSyncedContacts(
    waContacts: Array<{ name: string; rawPhone: string; whatsappId: string }>
  ): Promise<{ added: number; updated: number; skipped: number; total: number }> {
    const settings = this.getSettings();
    let added = 0;
    let updated = 0;
    let skipped = 0;
    const now = new Date().toISOString();

    const store = await this.save((draft) => {
      const byPhone = new Map<string, Contact>();
      for (const c of draft.contacts) {
        byPhone.set(c.normalizedPhone, c);
      }

      const seenBatch = new Set<string>();

      for (const incoming of waContacts) {
        const norm = normalizePhoneNumber(incoming.rawPhone, settings.defaultCountryCode);
        if (!norm.valid || seenBatch.has(norm.normalizedPhone)) {
          skipped++;
          continue;
        }
        seenBatch.add(norm.normalizedPhone);

        const existing = byPhone.get(norm.normalizedPhone);
        if (existing) {
          let changed = false;
          if (!existing.manuallyEdited && incoming.name.trim() && existing.name !== incoming.name.trim()) {
            existing.name = incoming.name.trim();
            changed = true;
          }
          if (existing.whatsappId !== incoming.whatsappId) {
            existing.whatsappId = incoming.whatsappId;
            changed = true;
          }
          if (changed) {
            existing.updatedAt = now;
            updated++;
          }
        } else {
          const created: Contact = {
            id: crypto.randomUUID(),
            name: incoming.name.trim() || norm.normalizedPhone,
            rawPhone: incoming.rawPhone,
            normalizedPhone: norm.normalizedPhone,
            countryCode: norm.countryCode,
            nationalNumber: norm.nationalNumber,
            region: '',
            area: '',
            tags: [],
            notes: '',
            source: 'whatsapp_sync',
            manuallyEdited: false,
            whatsappId: incoming.whatsappId,
            createdAt: now,
            updatedAt: now,
          };
          draft.contacts.push(created);
          byPhone.set(norm.normalizedPhone, created);
          added++;
        }
      }
    });

    return {
      added,
      updated,
      skipped,
      total: store.contacts.length,
    };
  }

  public async deleteContacts(ids: string[]): Promise<number> {
    const idSet = new Set(ids);
    let deletedCount = 0;

    await this.save((store) => {
      const before = store.contacts.length;
      store.contacts = store.contacts.filter((c) => !idSet.has(c.id));
      deletedCount = before - store.contacts.length;
    });

    return deletedCount;
  }

  // Local / Regional Number Groups
  public getGroups(): ContactGroup[] {
    return this.load().groups;
  }

  public async createOrUpdateGroup(input: {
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
  }): Promise<ContactGroup> {
    if (!input.name.trim()) {
      throw new Error('Group name is required');
    }

    const settings = this.getSettings();
    const now = new Date().toISOString();
    let resultGroup!: ContactGroup;

    const normalizedMembers: GroupMember[] = [];
    const seenMemberPhones = new Set<string>();

    for (const m of input.members || []) {
      const norm = normalizePhoneNumber(
        m.rawPhone,
        settings.defaultCountryCode,
        m.manualCountryCode
      );
      if (!norm.valid) {
        throw new Error(`Invalid group member phone "${m.rawPhone}": ${norm.errorReason}`);
      }
      if (seenMemberPhones.has(norm.normalizedPhone)) continue;
      seenMemberPhones.add(norm.normalizedPhone);
      normalizedMembers.push({
        id: m.id || crypto.randomUUID(),
        contactId: m.contactId,
        name: m.name.trim() || norm.normalizedPhone,
        rawPhone: m.rawPhone.trim(),
        normalizedPhone: norm.normalizedPhone,
        countryCode: norm.countryCode,
        nationalNumber: norm.nationalNumber,
      });
    }

    await this.save((store) => {
      if (input.id) {
        const existing = store.groups.find((g) => g.id === input.id);
        if (!existing) throw new Error('Group not found');
        existing.name = input.name.trim();
        existing.description = (input.description ?? existing.description).trim();
        existing.region = (input.region ?? existing.region ?? '').trim();
        existing.area = (input.area ?? existing.area ?? '').trim();
        if (input.members !== undefined) {
          existing.members = normalizedMembers;
        }
        existing.updatedAt = now;
        resultGroup = existing;
      } else {
        const created: ContactGroup = {
          id: crypto.randomUUID(),
          name: input.name.trim(),
          description: (input.description || '').trim(),
          region: (input.region || '').trim(),
          area: (input.area || '').trim(),
          members: normalizedMembers,
          createdAt: now,
          updatedAt: now,
        };
        store.groups.unshift(created);
        resultGroup = created;
      }
    });

    return resultGroup;
  }

  public async upsertGroupMember(
    groupId: string,
    memberInput: {
      memberId?: string;
      contactId?: string;
      name: string;
      rawPhone: string;
      manualCountryCode?: string;
    }
  ): Promise<ContactGroup> {
    const settings = this.getSettings();
    const norm = normalizePhoneNumber(
      memberInput.rawPhone,
      settings.defaultCountryCode,
      memberInput.manualCountryCode
    );
    if (!norm.valid) {
      throw new Error(norm.errorReason || 'Invalid phone number');
    }

    let updatedGroup!: ContactGroup;
    const now = new Date().toISOString();

    await this.save((store) => {
      const group = store.groups.find((g) => g.id === groupId);
      if (!group) throw new Error('Group not found');

      if (memberInput.memberId) {
        const target = group.members.find((m) => m.id === memberInput.memberId);
        if (!target) throw new Error('Member not found');
        const duplicate = group.members.find(
          (m) => m.normalizedPhone === norm.normalizedPhone && m.id !== memberInput.memberId
        );
        if (duplicate) throw new Error(`${norm.normalizedPhone} is already in this group`);
        target.name = memberInput.name.trim() || norm.normalizedPhone;
        target.rawPhone = memberInput.rawPhone.trim();
        target.normalizedPhone = norm.normalizedPhone;
        target.countryCode = norm.countryCode;
        target.nationalNumber = norm.nationalNumber;
      } else {
        const duplicate = group.members.find((m) => m.normalizedPhone === norm.normalizedPhone);
        if (duplicate) throw new Error(`${norm.normalizedPhone} is already in this group`);
        group.members.push({
          id: crypto.randomUUID(),
          contactId: memberInput.contactId,
          name: memberInput.name.trim() || norm.normalizedPhone,
          rawPhone: memberInput.rawPhone.trim(),
          normalizedPhone: norm.normalizedPhone,
          countryCode: norm.countryCode,
          nationalNumber: norm.nationalNumber,
        });
      }
      group.updatedAt = now;
      updatedGroup = group;
    });

    return updatedGroup;
  }

  public async removeGroupMember(groupId: string, memberId: string): Promise<ContactGroup> {
    let updatedGroup!: ContactGroup;
    const now = new Date().toISOString();

    await this.save((store) => {
      const group = store.groups.find((g) => g.id === groupId);
      if (!group) throw new Error('Group not found');
      group.members = group.members.filter((m) => m.id !== memberId);
      group.updatedAt = now;
      updatedGroup = group;
    });

    return updatedGroup;
  }

  public async deleteGroup(groupId: string): Promise<void> {
    await this.save((store) => {
      store.groups = store.groups.filter((g) => g.id !== groupId);
    });
  }

  // Synced WhatsApp Groups (@g.us)
  public getWhatsAppGroups(): SyncedWhatsAppGroup[] {
    return this.load().whatsappGroups;
  }

  public async upsertSyncedWhatsAppGroups(
    incoming: SyncedWhatsAppGroup[]
  ): Promise<{ total: number; added: number; updated: number }> {
    let added = 0;
    let updated = 0;

    const store = await this.save((draft) => {
      const existingMap = new Map(draft.whatsappGroups.map((g) => [g.id, g]));
      for (const g of incoming) {
        if (existingMap.has(g.id)) {
          updated++;
        } else {
          added++;
        }
        existingMap.set(g.id, g);
      }
      draft.whatsappGroups = Array.from(existingMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
    });

    return { total: store.whatsappGroups.length, added, updated };
  }

  // Templates
  public getTemplates(): MessageTemplate[] {
    return this.load().templates;
  }

  public async createOrUpdateTemplate(input: {
    id?: string;
    name: string;
    category?: string;
    body: string;
  }): Promise<MessageTemplate> {
    if (!input.name.trim()) throw new Error('Template name is required');
    if (!input.body.trim()) throw new Error('Template message body is required');

    const now = new Date().toISOString();
    const variables = extractTemplateVariables(input.body);
    let resultTemplate!: MessageTemplate;

    await this.save((store) => {
      if (input.id) {
        const existing = store.templates.find((t) => t.id === input.id);
        if (!existing) throw new Error('Template not found');
        existing.name = input.name.trim();
        existing.category = (input.category || 'General').trim();
        existing.body = input.body;
        existing.variables = variables;
        existing.updatedAt = now;
        resultTemplate = existing;
      } else {
        const created: MessageTemplate = {
          id: crypto.randomUUID(),
          name: input.name.trim(),
          category: (input.category || 'General').trim(),
          body: input.body,
          variables,
          createdAt: now,
          updatedAt: now,
        };
        store.templates.unshift(created);
        resultTemplate = created;
      }
    });

    return resultTemplate;
  }

  public async deleteTemplate(id: string): Promise<void> {
    await this.save((store) => {
      store.templates = store.templates.filter((t) => t.id !== id);
    });
  }

  // Schedules & Target Resolution (Contacts + Regional Groups + Synced WhatsApp Groups + Pasted Numbers)
  public getSchedules(): ScheduledMessage[] {
    return this.load().schedules;
  }

  public resolveRecipients(input: ScheduledMessage['recipients']): ResolvedDeliveryTarget[] {
    const store = this.load();
    const resolved = new Map<string, ResolvedDeliveryTarget>();

    // 1. Synced WhatsApp Group Chats (@g.us)
    for (const waGroupId of input.whatsappGroupIds || []) {
      const waGroup = store.whatsappGroups.find((g) => g.id === waGroupId);
      if (waGroup && !resolved.has(waGroup.id)) {
        resolved.set(waGroup.id, {
          kind: 'whatsapp_group',
          name: waGroup.name,
          targetId: waGroup.id,
          normalizedPhone: waGroup.id,
        });
      }
    }

    // 2. Individual Saved Contacts
    for (const cid of input.contactIds || []) {
      const contact = store.contacts.find((c) => c.id === cid);
      if (contact && !resolved.has(contact.normalizedPhone)) {
        resolved.set(contact.normalizedPhone, {
          kind: 'contact',
          name: contact.name,
          targetId: contact.normalizedPhone,
          normalizedPhone: contact.normalizedPhone,
        });
      }
    }

    // 3. Regional / Area Number Groups
    for (const gid of input.groupIds || []) {
      const group = store.groups.find((g) => g.id === gid);
      if (group) {
        for (const member of group.members) {
          if (!resolved.has(member.normalizedPhone)) {
            resolved.set(member.normalizedPhone, {
              kind: 'contact',
              name: member.name,
              targetId: member.normalizedPhone,
              normalizedPhone: member.normalizedPhone,
            });
          }
        }
      }
    }

    // 4. Bulk Pasted Numbers
    for (const pasted of input.pastedNumbers || []) {
      if (pasted.normalizedPhone && !resolved.has(pasted.normalizedPhone)) {
        resolved.set(pasted.normalizedPhone, {
          kind: 'contact',
          name: pasted.name?.trim() || pasted.normalizedPhone,
          targetId: pasted.normalizedPhone,
          normalizedPhone: pasted.normalizedPhone,
        });
      }
    }

    return Array.from(resolved.values());
  }

  public async createOrUpdateSchedule(input: {
    id?: string;
    title: string;
    templateId?: string;
    messageBody: string;
    mediaAttachment?: MediaAttachment | null;
    recipients: ScheduledMessage['recipients'];
    scheduledAt: string;
    recurrence: ScheduledMessage['recurrence'];
    cronExpression?: string;
  }): Promise<ScheduledMessage> {
    if (!input.title.trim()) throw new Error('Schedule title is required');
    if (!input.messageBody.trim() && !input.mediaAttachment) {
      throw new Error('Message text or media attachment is required');
    }

    const safeRecipients: ScheduledMessage['recipients'] = {
      contactIds: input.recipients?.contactIds || [],
      groupIds: input.recipients?.groupIds || [],
      whatsappGroupIds: input.recipients?.whatsappGroupIds || [],
      pastedNumbers: input.recipients?.pastedNumbers || [],
    };

    const resolved = this.resolveRecipients(safeRecipients);
    if (resolved.length === 0) {
      throw new Error('At least one valid recipient or WhatsApp group is required');
    }

    const now = new Date().toISOString();
    let resultSchedule!: ScheduledMessage;

    await this.save((store) => {
      if (input.id) {
        const existing = store.schedules.find((s) => s.id === input.id);
        if (!existing) throw new Error('Schedule not found');
        if (existing.status === 'running') {
          throw new Error('Cannot edit a schedule that is currently executing');
        }
        existing.title = input.title.trim();
        existing.templateId = input.templateId;
        existing.messageBody = input.messageBody;
        existing.mediaAttachment = input.mediaAttachment ?? null;
        existing.recipients = safeRecipients;
        existing.resolvedRecipientCount = resolved.length;
        existing.scheduledAt = input.scheduledAt;
        existing.recurrence = input.recurrence;
        existing.cronExpression = input.cronExpression;
        existing.status = 'pending';
        existing.nextRunAt = input.scheduledAt;
        existing.updatedAt = now;
        resultSchedule = existing;
      } else {
        const created: ScheduledMessage = {
          id: crypto.randomUUID(),
          title: input.title.trim(),
          templateId: input.templateId,
          messageBody: input.messageBody,
          mediaAttachment: input.mediaAttachment ?? null,
          recipients: safeRecipients,
          resolvedRecipientCount: resolved.length,
          scheduledAt: input.scheduledAt,
          recurrence: input.recurrence,
          cronExpression: input.cronExpression,
          status: 'pending',
          nextRunAt: input.scheduledAt,
          createdAt: now,
          updatedAt: now,
        };
        store.schedules.unshift(created);
        resultSchedule = created;
      }
    });

    return resultSchedule;
  }

  public async updateScheduleStatus(
    id: string,
    patch: Partial<Pick<ScheduledMessage, 'status' | 'lastRunAt' | 'nextRunAt' | 'lastError'>>
  ): Promise<void> {
    await this.save((store) => {
      const target = store.schedules.find((s) => s.id === id);
      if (!target) return;
      Object.assign(target, patch, { updatedAt: new Date().toISOString() });
    });
  }

  public async deleteSchedule(id: string): Promise<void> {
    await this.save((store) => {
      store.schedules = store.schedules.filter((s) => s.id !== id);
    });
  }

  // Delivery Logs
  public getLogs(): DeliveryLog[] {
    return this.load().logs;
  }

  public async appendLog(entry: Omit<DeliveryLog, 'id' | 'timestamp'>): Promise<DeliveryLog> {
    const log: DeliveryLog = {
      ...entry,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    await this.save((store) => {
      store.logs.unshift(log);
      if (store.logs.length > 2000) {
        store.logs = store.logs.slice(0, 2000);
      }
    });
    return log;
  }

  public async clearLogs(): Promise<void> {
    await this.save((store) => {
      store.logs = [];
    });
  }

  // Media Attachments
  public saveMediaBase64(filename: string, mimeType: string, base64Data: string): MediaAttachment {
    const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_') || 'attachment';
    const id = crypto.randomUUID();
    const storedName = `${id}_${cleanName}`;
    const storedPath = path.join(this.mediaDir, storedName);

    const stripped = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length > 25 * 1024 * 1024) {
      throw new Error('Media attachment exceeds 25 MB limit');
    }

    fs.writeFileSync(storedPath, buffer);
    return {
      id,
      filename: cleanName,
      mimeType: mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
      storedPath,
    };
  }
}
