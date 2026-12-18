export type WhatsAppConnectionStatus =
  | 'disconnected'
  | 'initializing'
  | 'qr_ready'
  | 'pairing_code_ready'
  | 'authenticated'
  | 'ready'
  | 'reconnecting'
  | 'browser_missing'
  | 'error';

export interface CountryOption {
  iso: string;
  name: string;
  dialCode: string;
  sampleNationalLength: number;
}

export interface Contact {
  id: string;
  name: string;
  rawPhone: string;
  normalizedPhone: string; // E.164 format e.g. +919876543210
  countryCode: string; // Digits without +, e.g. "91"
  nationalNumber: string; // Usually last 10 digits
  region?: string; // e.g. "Maharashtra", "California", "London"
  area?: string; // e.g. "Andheri West", "Bay Area", "Zone 1"
  tags: string[];
  notes: string;
  source: 'manual' | 'whatsapp_sync' | 'bulk_import';
  manuallyEdited: boolean;
  whatsappId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroupMember {
  id: string;
  contactId?: string;
  name: string;
  rawPhone: string;
  normalizedPhone: string;
  countryCode: string;
  nationalNumber: string;
}

export interface ContactGroup {
  id: string;
  name: string;
  description: string;
  region?: string;
  area?: string;
  members: GroupMember[];
  createdAt: string;
  updatedAt: string;
}

export interface SyncedWhatsAppGroupParticipant {
  whatsappId: string;
  normalizedPhone: string;
  countryCode: string;
  nationalNumber: string;
  isAdmin: boolean;
}

export interface SyncedWhatsAppGroup {
  id: string; // WhatsApp JID e.g. 120363042123456@g.us
  name: string;
  description: string;
  participantCount: number;
  participants: SyncedWhatsAppGroupParticipant[];
  isReadOnly: boolean;
  syncedAt: string;
}

export interface MessageTemplate {
  id: string;
  name: string;
  category: string;
  body: string;
  variables: string[];
  createdAt: string;
  updatedAt: string;
}

export interface MediaAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storedPath: string;
}

export type ScheduleRecurrence = 'once' | 'daily' | 'weekly' | 'cron';

export type ScheduleStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'partial'
  | 'failed'
  | 'cancelled';

export interface ScheduleRecipientInput {
  contactIds: string[];
  groupIds: string[];
  whatsappGroupIds: string[];
  pastedNumbers: Array<{
    name?: string;
    normalizedPhone: string;
    countryCode: string;
    nationalNumber: string;
  }>;
}

export interface ResolvedDeliveryTarget {
  kind: 'contact' | 'whatsapp_group';
  name: string;
  targetId: string; // normalizedPhone for contact, @g.us JID for whatsapp_group
  normalizedPhone: string;
}

export interface ScheduledMessage {
  id: string;
  title: string;
  templateId?: string;
  messageBody: string;
  mediaAttachment?: MediaAttachment | null;
  recipients: ScheduleRecipientInput;
  resolvedRecipientCount: number;
  scheduledAt: string; // ISO timestamp
  recurrence: ScheduleRecurrence;
  cronExpression?: string;
  status: ScheduleStatus;
  lastRunAt?: string;
  nextRunAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export type DeliveryStatus = 'sent' | 'failed' | 'retrying' | 'skipped';

export interface DeliveryLog {
  id: string;
  jobId: string;
  jobTitle: string;
  jobType: 'instant' | 'scheduled';
  targetKind?: 'contact' | 'whatsapp_group';
  recipientName: string;
  normalizedPhone: string;
  messagePreview: string;
  hasMedia: boolean;
  mediaFilename?: string;
  status: DeliveryStatus;
  attempts: number;
  errorMessage?: string;
  timestamp: string;
}

export interface AppSettings {
  defaultCountryCode: string;
  defaultCountryIso: string;
  minDelayMs: number; // enforced >= 2000
  maxDelayMs: number; // default 4000-7000
  maxRetries: number; // default 3
  autoReconnect: boolean;
  lanBridgeEnabled: boolean;
}

export interface AppDataStore {
  version: number;
  settings: AppSettings;
  contacts: Contact[];
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  templates: MessageTemplate[];
  schedules: ScheduledMessage[];
  logs: DeliveryLog[];
}

export interface WhatsAppSessionState {
  status: WhatsAppConnectionStatus;
  qrDataUrl: string | null;
  qrText: string | null;
  pairingCode: string | null;
  pairingPhone: string | null;
  loadingPercent: number | null;
  loadingMessage: string | null;
  connectedNumber: string | null;
  connectedName: string | null;
  lastError: string | null;
  browserPath: string | null;
  reconnectAttempt: number;
  updatedAt: string;
}

export interface SendProgressEvent {
  jobId: string;
  jobTitle: string;
  jobType: 'instant' | 'scheduled';
  total: number;
  processed: number;
  sent: number;
  failed: number;
  currentRecipient: string | null;
  currentPhone: string | null;
  currentAttempt: number;
  phase: 'idle' | 'sending' | 'waiting_delay' | 'retrying' | 'completed' | 'failed';
  message: string;
  updatedAt: string;
}

export interface ParsedBulkLine {
  lineNumber: number;
  raw: string;
  name: string;
  countryCode: string;
  nationalNumber: string;
  normalizedPhone: string;
  detectionMethod: 'default_applied' | 'detected_rtl' | 'explicit_international' | 'manual_override' | 'invalid';
  status: 'valid' | 'duplicate_in_paste' | 'duplicate_existing' | 'invalid';
  errorReason?: string;
}

export interface BulkParseSummary {
  items: ParsedBulkLine[];
  validCount: number;
  duplicateInPasteCount: number;
  duplicateExistingCount: number;
  invalidCount: number;
}
