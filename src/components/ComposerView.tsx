import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  ExternalLink,
  Loader2,
  Paperclip,
  Send,
  Trash2,
} from 'lucide-react';
import { buildWhatsAppDirectUrl } from '../lib/mobileStore.ts';
import type {
  AppSettings,
  Contact,
  ContactGroup,
  MediaAttachment,
  MessageTemplate,
  ScheduledMessage,
  SendProgressEvent,
  SyncedWhatsAppGroup,
  WhatsAppSessionState,
} from '../../shared/types.ts';
import { RecipientSelector, resolveRecipientPreview } from './RecipientSelector.tsx';

interface ComposerViewProps {
  contacts: Contact[];
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  templates: MessageTemplate[];
  settings: AppSettings;
  session: WhatsAppSessionState;
  progress: SendProgressEvent;
  initialMessageBody?: string;
  initialSelectedGroupIds?: string[];
  initialSelectedWaGroupIds?: string[];
  seedNonce?: number;
  isStandaloneMobile?: boolean;
  onMobileDirectLog?: (entry: {
    jobTitle: string;
    recipientName: string;
    normalizedPhone: string;
    messagePreview: string;
  }) => void;
  onDefaultCountryChange: (dialCode: string, iso: string) => void;
  onUploadMedia: (file: File) => Promise<MediaAttachment>;
  onSendNow: (input: {
    title: string;
    recipients: ScheduledMessage['recipients'];
    messageBody: string;
    mediaAttachment?: MediaAttachment | null;
    idempotencyKey: string;
  }) => Promise<void>;
}

export const ComposerView: React.FC<ComposerViewProps> = ({
  contacts,
  groups,
  whatsappGroups,
  templates,
  settings,
  session,
  progress,
  initialMessageBody = '',
  initialSelectedGroupIds = [],
  initialSelectedWaGroupIds = [],
  seedNonce = 0,
  isStandaloneMobile = false,
  onMobileDirectLog,
  onDefaultCountryChange,
  onUploadMedia,
  onSendNow,
}) => {
  const [title, setTitle] = useState('Instant Dispatch');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(initialSelectedGroupIds);
  const [selectedWhatsAppGroupIds, setSelectedWhatsAppGroupIds] = useState<string[]>(
    initialSelectedWaGroupIds
  );
  const [pastedText, setPastedText] = useState('');
  const [manualOverrides, setManualOverrides] = useState<Record<number, string>>({});
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [messageBody, setMessageBody] = useState(initialMessageBody);
  const [mediaAttachment, setMediaAttachment] = useState<MediaAttachment | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedPhones, setOpenedPhones] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (seedNonce > 0) {
      if (initialMessageBody) setMessageBody(initialMessageBody);
      if (initialSelectedGroupIds.length > 0) setSelectedGroupIds(initialSelectedGroupIds);
      if (initialSelectedWaGroupIds.length > 0) {
        setSelectedWhatsAppGroupIds(initialSelectedWaGroupIds);
      }
    }
  }, [seedNonce, initialMessageBody, initialSelectedGroupIds, initialSelectedWaGroupIds]);

  const { recipientsPayload, resolvedList } = useMemo(
    () =>
      resolveRecipientPreview(
        contacts,
        groups,
        whatsappGroups,
        selectedContactIds,
        selectedGroupIds,
        selectedWhatsAppGroupIds,
        pastedText,
        settings.defaultCountryCode,
        manualOverrides
      ),
    [
      contacts,
      groups,
      whatsappGroups,
      selectedContactIds,
      selectedGroupIds,
      selectedWhatsAppGroupIds,
      pastedText,
      settings.defaultCountryCode,
      manualOverrides,
    ]
  );

  const firstRecipient = resolvedList[0] || {
    kind: 'contact' as const,
    name: 'Recipient Name',
    normalizedPhone: `+${settings.defaultCountryCode}9876543210`,
  };

  const renderedPreview = useMemo(() => {
    return messageBody
      .replace(/\{\{\s*name\s*\}\}/gi, firstRecipient.name)
      .replace(/\{\{\s*phone\s*\}\}/gi, firstRecipient.normalizedPhone);
  }, [messageBody, firstRecipient]);

  const handleTemplateSelect = (id: string) => {
    setSelectedTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (tpl) setMessageBody(tpl.body);
  };

  const handleMediaPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingMedia(true);
    try {
      const uploaded = await onUploadMedia(file);
      setMediaAttachment(uploaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach media');
    } finally {
      setUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (resolvedList.length === 0) {
      setError('Select at least one contact, regional group, WhatsApp group, or valid number.');
      return;
    }
    if (!messageBody.trim() && !mediaAttachment) {
      setError('Enter a message or attach a media file.');
      return;
    }
    if (isStandaloneMobile) {
      setError('On-device mobile mode uses the Direct WhatsApp Queue on the right — tap Open in WhatsApp next to each recipient.');
      return;
    }
    if (session.status !== 'ready') {
      setError('WhatsApp session must be connected before sending.');
      return;
    }

    setSending(true);
    try {
      await onSendNow({
        title: title.trim() || 'Instant Dispatch',
        recipients: recipientsPayload,
        messageBody,
        mediaAttachment,
        idempotencyKey: `instant-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const isBatchBusy =
    sending ||
    progress.phase === 'sending' ||
    progress.phase === 'waiting_delay' ||
    progress.phase === 'retrying';

  return (
    <form
      onSubmit={(e) => void handleSend(e)}
      className="grid grid-cols-1 xl:grid-cols-12 min-h-full divide-y xl:divide-y-0 xl:divide-x divide-[#1E242E]"
    >
      {/* Left Pane: Recipients & Message Editor */}
      <div className="xl:col-span-7 flex flex-col divide-y divide-[#1E242E]">
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">Recipients & Groups</h2>
            <span className="font-mono text-xs text-emerald-400 tabular-nums">
              {resolvedList.length} target{resolvedList.length === 1 ? '' : 's'}
            </span>
          </div>

          <RecipientSelector
            contacts={contacts}
            groups={groups}
            whatsappGroups={whatsappGroups}
            defaultCountryCode={settings.defaultCountryCode}
            onDefaultCountryChange={onDefaultCountryChange}
            selectedContactIds={selectedContactIds}
            onSelectedContactIdsChange={setSelectedContactIds}
            selectedGroupIds={selectedGroupIds}
            onSelectedGroupIdsChange={setSelectedGroupIds}
            selectedWhatsAppGroupIds={selectedWhatsAppGroupIds}
            onSelectedWhatsAppGroupIdsChange={setSelectedWhatsAppGroupIds}
            pastedText={pastedText}
            onPastedTextChange={setPastedText}
            manualOverrides={manualOverrides}
            onManualOverridesChange={setManualOverrides}
          />
        </div>

        <div className="p-5 space-y-4 flex-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-400" htmlFor="dispatch-title">
                Dispatch Label
              </label>
              <input
                id="dispatch-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400" htmlFor="compose-template">
                Insert from Template
              </label>
              <select
                id="compose-template"
                value={selectedTemplateId}
                onChange={(e) => handleTemplateSelect(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Custom message...</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-400" htmlFor="compose-body">
                Message Body
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMessageBody((p) => (p ? `${p} {{name}}` : '{{name}}'))}
                  className="rounded border border-[#1E242E] bg-[#151921] px-2 py-0.5 font-mono text-[11px] text-emerald-300 hover:bg-[#1A202B] cursor-pointer"
                >
                  + {'{{name}}'}
                </button>
                <button
                  type="button"
                  onClick={() => setMessageBody((p) => (p ? `${p} {{phone}}` : '{{phone}}'))}
                  className="rounded border border-[#1E242E] bg-[#151921] px-2 py-0.5 font-mono text-[11px] text-emerald-300 hover:bg-[#1A202B] cursor-pointer"
                >
                  + {'{{phone}}'}
                </button>
              </div>
            </div>
            <textarea
              id="compose-body"
              rows={6}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder="Write your WhatsApp message..."
              className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0F1217] px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none leading-relaxed"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                onChange={(e) => void handleMediaPick(e)}
                className="hidden"
                id="compose-media-input"
              />
              {mediaAttachment ? (
                <div className="inline-flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-1.5 text-xs text-emerald-300">
                  <Paperclip className="h-3.5 w-3.5" />
                  <span className="max-w-[220px] truncate">{mediaAttachment.filename}</span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    ({Math.max(1, Math.round(mediaAttachment.sizeBytes / 1024))} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => setMediaAttachment(null)}
                    className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    aria-label="Remove attachment"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingMedia}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] disabled:opacity-50 cursor-pointer"
                >
                  {uploadingMedia ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Paperclip className="h-3.5 w-3.5" />
                  )}
                  Attach Media
                </button>
              )}
            </div>

            {isStandaloneMobile ? (
              <span className="text-xs text-sky-400 font-medium">
                Use the WhatsApp Queue →
              </span>
            ) : (
              <button
                type="submit"
                disabled={isBatchBusy}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {isBatchBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send Now ({resolvedList.length})
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>

      {/* Right Pane: Messaging Thread Preview & Live Queue */}
      <div className="xl:col-span-5 bg-[#0E1116] flex flex-col divide-y divide-[#1E242E]">
        <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-[#1E242E] pb-3">
            <div>
              <div className="text-xs font-semibold text-slate-200">
                Preview · {firstRecipient.name}
              </div>
              <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                {firstRecipient.normalizedPhone}
              </div>
            </div>
            <span className="text-[11px] text-slate-500">
              {(settings.minDelayMs / 1000).toFixed(1)}–{(settings.maxDelayMs / 1000).toFixed(1)}s delay
            </span>
          </div>

          {/* Authentic Message Bubble Preview */}
          <div className="flex-1 flex flex-col justify-end rounded-md border border-[#1E242E] bg-[#090B0E] p-4 min-h-[220px]">
            <div className="ml-auto max-w-[88%] rounded-lg rounded-tr-xs border border-[#1E3A31] bg-[#122620] px-3.5 py-2.5 text-sm text-slate-100 space-y-2">
              {mediaAttachment && (
                <div className="flex items-center gap-2 rounded border border-[#1E3A31] bg-[#0C1C17] px-2.5 py-1.5 text-xs text-emerald-300">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{mediaAttachment.filename}</span>
                </div>
              )}
              <div className="whitespace-pre-wrap text-[13px] leading-relaxed">
                {renderedPreview || (
                  <span className="text-slate-400">
                    Compose a message on the left to inspect the exact recipient view.
                  </span>
                )}
              </div>
              <div className="flex items-center justify-end gap-1 text-[10px] font-mono text-emerald-300/70">
                <span>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <CheckCheck className="h-3 w-3" />
              </div>
            </div>
          </div>

          {!isStandaloneMobile && session.status !== 'ready' && (
            <p className="text-xs text-amber-400">
              WhatsApp is currently {session.status.replace('_', ' ')}. Pair your session before dispatching.
            </p>
          )}
        </div>

        {/* Direct WhatsApp Handoff Queue (On-Device Mobile Mode) OR Live Progress Footer */}
        {isStandaloneMobile ? (
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">Direct WhatsApp Queue</span>
              <span className="font-mono text-slate-400 tabular-nums">
                {openedPhones.size} / {resolvedList.filter((r) => r.kind === 'contact').length} launched
              </span>
            </div>
            {resolvedList.length === 0 ? (
              <p className="text-xs text-slate-500">
                Select contacts, a regional group, or paste numbers to launch WhatsApp messages directly from your phone.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-[#181D26] border-y border-[#1E242E]">
                {resolvedList
                  .filter((r) => r.kind === 'contact')
                  .map((r) => {
                    const personalized = messageBody
                      .replace(/\{\{\s*name\s*\}\}/gi, r.name)
                      .replace(/\{\{\s*phone\s*\}\}/gi, r.normalizedPhone);
                    const href = buildWhatsAppDirectUrl(r.normalizedPhone, personalized);
                    const done = openedPhones.has(r.normalizedPhone);
                    return (
                      <div key={r.normalizedPhone} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-200">{r.name}</div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">{r.normalizedPhone}</div>
                        </div>
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => {
                            setOpenedPhones((prev) => new Set(prev).add(r.normalizedPhone));
                            onMobileDirectLog?.({
                              jobTitle: title.trim() || 'Mobile WhatsApp Handoff',
                              recipientName: r.name,
                              normalizedPhone: r.normalizedPhone,
                              messagePreview: personalized,
                            });
                          }}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                            done
                              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'bg-emerald-600 text-white hover:bg-emerald-500'
                          }`}
                        >
                          {done ? <Check className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
                          {done ? 'Opened' : 'Open WhatsApp'}
                        </a>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">Delivery Progress</span>
              <span className="font-mono text-slate-400 tabular-nums">
                {progress.processed} / {progress.total}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1C212B]">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{
                  width:
                    progress.total > 0
                      ? `${Math.round((progress.processed / progress.total) * 100)}%`
                      : '0%',
                }}
              />
            </div>
            <p className="text-xs text-slate-400">{progress.message}</p>
          </div>
        )}
      </div>
    </form>
  );
};
