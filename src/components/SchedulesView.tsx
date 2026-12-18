import React, { useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Edit3,
  Loader2,
  Paperclip,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Contact,
  ContactGroup,
  MediaAttachment,
  MessageTemplate,
  ScheduledMessage,
  ScheduleRecurrence,
  SyncedWhatsAppGroup,
} from '../../shared/types.ts';
import { ConfirmModal } from './ConfirmModal.tsx';
import { RecipientSelector, resolveRecipientPreview } from './RecipientSelector.tsx';

interface SchedulesViewProps {
  schedules: ScheduledMessage[];
  contacts: Contact[];
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  templates: MessageTemplate[];
  settings: AppSettings;
  onDefaultCountryChange: (dialCode: string, iso: string) => void;
  onUploadMedia: (file: File) => Promise<MediaAttachment>;
  onSaveSchedule: (input: {
    id?: string;
    title: string;
    templateId?: string;
    messageBody: string;
    mediaAttachment?: MediaAttachment | null;
    recipients: ScheduledMessage['recipients'];
    scheduledAt: string;
    recurrence: ScheduleRecurrence;
    cronExpression?: string;
  }) => Promise<void>;
  onRunNow: (id: string) => Promise<void>;
  onDeleteSchedule: (id: string) => Promise<void>;
}

function toLocalDateTimeInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 15 * 60 * 1000);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const SchedulesView: React.FC<SchedulesViewProps> = ({
  schedules,
  contacts,
  groups,
  whatsappGroups,
  templates,
  settings,
  onDefaultCountryChange,
  onUploadMedia,
  onSaveSchedule,
  onRunNow,
  onDeleteSchedule,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed' | 'failed'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledMessage | null>(null);

  const [title, setTitle] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [recurrence, setRecurrence] = useState<ScheduleRecurrence>('once');
  const [cronExpression, setCronExpression] = useState('0 9 * * 1-5');
  const [templateId, setTemplateId] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [mediaAttachment, setMediaAttachment] = useState<MediaAttachment | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedWhatsAppGroupIds, setSelectedWhatsAppGroupIds] = useState<string[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [manualOverrides, setManualOverrides] = useState<Record<number, string>>({});

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ScheduledMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filteredSchedules = useMemo(() => {
    if (statusFilter === 'all') return schedules;
    return schedules.filter((s) => s.status === statusFilter);
  }, [schedules, statusFilter]);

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

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setScheduledLocal(toLocalDateTimeInputValue());
    setRecurrence('once');
    setCronExpression('0 9 * * 1-5');
    setTemplateId('');
    setMessageBody('');
    setMediaAttachment(null);
    setSelectedContactIds([]);
    setSelectedGroupIds([]);
    setSelectedWhatsAppGroupIds([]);
    setPastedText('');
    setManualOverrides({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (sch: ScheduledMessage) => {
    setEditing(sch);
    setTitle(sch.title);
    setScheduledLocal(toLocalDateTimeInputValue(sch.scheduledAt));
    setRecurrence(sch.recurrence);
    setCronExpression(sch.cronExpression || '0 9 * * 1-5');
    setTemplateId(sch.templateId || '');
    setMessageBody(sch.messageBody);
    setMediaAttachment(sch.mediaAttachment || null);
    setSelectedContactIds(sch.recipients.contactIds || []);
    setSelectedGroupIds(sch.recipients.groupIds || []);
    setSelectedWhatsAppGroupIds(sch.recipients.whatsappGroupIds || []);
    setPastedText(
      (sch.recipients.pastedNumbers || [])
        .map((p) =>
          p.name && p.name !== p.normalizedPhone
            ? `${p.name}, ${p.normalizedPhone}`
            : p.normalizedPhone
        )
        .join('\n')
    );
    setManualOverrides({});
    setFormError(null);
    setModalOpen(true);
  };

  const handleMediaPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    try {
      const uploaded = await onUploadMedia(file);
      setMediaAttachment(uploaded);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingMedia(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Schedule title is required');
      return;
    }
    if (resolvedList.length === 0) {
      setFormError('Select at least one contact, group, or valid pasted phone number');
      return;
    }
    if (!messageBody.trim() && !mediaAttachment) {
      setFormError('Enter message text or attach media');
      return;
    }

    const isoDate = new Date(scheduledLocal).toISOString();
    if (Number.isNaN(new Date(isoDate).getTime())) {
      setFormError('Choose a valid date and time');
      return;
    }

    setSaving(true);
    try {
      await onSaveSchedule({
        id: editing?.id,
        title: title.trim(),
        templateId: templateId || undefined,
        messageBody,
        mediaAttachment,
        recipients: recipientsPayload,
        scheduledAt: isoDate,
        recurrence,
        cronExpression: recurrence === 'cron' ? cronExpression.trim() : undefined,
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save schedule');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNowClick = async (id: string) => {
    setRunningId(id);
    try {
      await onRunNow(id);
    } finally {
      setRunningId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteSchedule(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col min-h-full">
      {/* Workflow Toolbar */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E242E] bg-[#0C0E12] px-5 py-3">
        <div className="flex items-center gap-1 rounded-md border border-[#1E242E] bg-[#151921] p-0.5">
          {(['all', 'pending', 'completed', 'failed'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#222936] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          New Schedule
        </button>
      </div>

      {/* Edge-to-Edge Schedules Table */}
      <div className="flex-1">
        {filteredSchedules.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-24 text-center">
            <CalendarClock className="h-8 w-8 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">
              {schedules.length === 0 ? 'No scheduled workflows' : 'No matching schedules'}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              {schedules.length === 0
                ? 'Automate one-time dispatches or recurring reminders powered by local node-cron.'
                : 'Adjust the status filter to view other schedules.'}
            </p>
            {schedules.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
              >
                Create Schedule
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-[#1E242E] bg-[#101318] text-slate-400">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Workflow</th>
                  <th className="px-4 py-2.5 font-medium">Trigger & Schedule</th>
                  <th className="px-4 py-2.5 font-medium">Audience</th>
                  <th className="px-4 py-2.5 font-medium">State</th>
                  <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171C24]">
                {filteredSchedules.map((sch) => {
                  const statusColor =
                    sch.status === 'completed'
                      ? 'text-emerald-400'
                      : sch.status === 'running'
                      ? 'text-sky-400'
                      : sch.status === 'failed'
                      ? 'text-rose-400'
                      : sch.status === 'partial'
                      ? 'text-amber-400'
                      : 'text-slate-200';

                  return (
                    <tr key={sch.id} className="hover:bg-[#141820]">
                      <td className="px-5 py-2.5 max-w-xs">
                        <div className="font-medium text-slate-100">{sch.title}</div>
                        <div className="mt-0.5 truncate text-slate-400">
                          {sch.messageBody || (sch.mediaAttachment ? `[Media: ${sch.mediaAttachment.filename}]` : '')}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        <div>{new Date(sch.nextRunAt || sch.scheduledAt).toLocaleString()}</div>
                        <div className="text-[11px] text-slate-500">
                          {sch.recurrence === 'cron'
                            ? `Cron: ${sch.cronExpression}`
                            : `Repeat: ${sch.recurrence}`}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {sch.resolvedRecipientCount} recipient{sch.resolvedRecipientCount === 1 ? '' : 's'}
                        {sch.mediaAttachment && (
                          <span className="ml-2 text-[11px] text-slate-500">
                            · {sch.mediaAttachment.filename}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`font-medium capitalize ${statusColor}`}>{sch.status}</span>
                        {sch.lastError && (
                          <div className="max-w-[200px] truncate text-[11px] text-rose-400" title={sch.lastError}>
                            {sch.lastError}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={sch.status === 'running' || runningId === sch.id}
                            onClick={() => void handleRunNowClick(sch.id)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50 cursor-pointer"
                          >
                            {runningId === sch.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Play className="h-3 w-3" />
                            )}
                            Run
                          </button>
                          <button
                            type="button"
                            disabled={sch.status === 'running'}
                            onClick={() => openEdit(sch)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-[#1E242E] disabled:opacity-50 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={sch.status === 'running'}
                            onClick={() => setDeleteTarget(sch)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Two-Column Workflow Editor Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-lg border border-[#1E242E] bg-[#101318] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E242E] px-6 py-4">
              <h3 className="text-sm font-semibold text-slate-100">
                {editing ? 'Edit Scheduled Workflow' : 'Create Scheduled Workflow'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)}>
              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1E242E]">
                {/* Left: Trigger + Audience */}
                <div className="lg:col-span-7 p-6 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300" htmlFor="sch-title">
                      Workflow Name
                    </label>
                    <input
                      id="sch-title"
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Morning Renewal Alert"
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-300" htmlFor="sch-time">
                        Run Date & Time
                      </label>
                      <input
                        id="sch-time"
                        type="datetime-local"
                        required
                        value={scheduledLocal}
                        onChange={(e) => setScheduledLocal(e.target.value)}
                        className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300" htmlFor="sch-rec">
                        Recurrence
                      </label>
                      <select
                        id="sch-rec"
                        value={recurrence}
                        onChange={(e) => setRecurrence(e.target.value as ScheduleRecurrence)}
                        className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                      >
                        <option value="once">Run Once</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="cron">Custom Cron</option>
                      </select>
                    </div>
                  </div>

                  {recurrence === 'cron' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-300" htmlFor="sch-cron">
                        node-cron Expression
                      </label>
                      <input
                        id="sch-cron"
                        type="text"
                        value={cronExpression}
                        onChange={(e) => setCronExpression(e.target.value)}
                        placeholder="0 9 * * 1-5"
                        className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="pt-1">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-slate-300">Target Audience</span>
                      <span className="font-mono text-xs text-emerald-400 tabular-nums">
                        {resolvedList.length} selected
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
                </div>

                {/* Right: Message, Media & Preview */}
                <div className="lg:col-span-5 p-6 bg-[#0E1116] space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300" htmlFor="sch-tpl">
                      Template (optional)
                    </label>
                    <select
                      id="sch-tpl"
                      value={templateId}
                      onChange={(e) => {
                        setTemplateId(e.target.value);
                        const t = templates.find((x) => x.id === e.target.value);
                        if (t) setMessageBody(t.body);
                      }}
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">Custom message...</option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300" htmlFor="sch-body">
                      Message Body
                    </label>
                    <textarea
                      id="sch-body"
                      rows={5}
                      value={messageBody}
                      onChange={(e) => setMessageBody(e.target.value)}
                      placeholder="Hi {{name}}, ..."
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none leading-relaxed"
                    />
                  </div>

                  <div>
                    <input
                      ref={fileRef}
                      type="file"
                      onChange={(e) => void handleMediaPick(e)}
                      className="hidden"
                    />
                    {mediaAttachment ? (
                      <div className="flex items-center justify-between rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-300">
                        <span className="inline-flex items-center gap-2 truncate">
                          <Paperclip className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{mediaAttachment.filename}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setMediaAttachment(null)}
                          className="text-rose-300 hover:text-rose-200 cursor-pointer"
                          aria-label="Remove attachment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={uploadingMedia}
                        onClick={() => fileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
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

                  {messageBody.trim() && (
                    <div className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-3">
                      <p className="text-[11px] font-medium text-slate-400">
                        Sample Preview ({resolvedList[0]?.name || 'Recipient'})
                      </p>
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-slate-200 leading-relaxed">
                        {messageBody
                          .replace(/\{\{\s*name\s*\}\}/gi, resolvedList[0]?.name || 'Aarav Mehta')
                          .replace(
                            /\{\{\s*phone\s*\}\}/gi,
                            resolvedList[0]?.normalizedPhone || `+${settings.defaultCountryCode}9876543210`
                          )}
                      </p>
                    </div>
                  )}

                  {formError && <p className="text-xs text-rose-400">{formError}</p>}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#1E242E] px-6 py-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {editing ? 'Save Changes' : 'Create Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete Schedule "${deleteTarget?.title}"?`}
        description="This schedule will be removed permanently."
        confirmLabel="Delete Schedule"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
