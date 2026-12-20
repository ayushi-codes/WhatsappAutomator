import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  FileText,
  Heart,
  Loader2,
  Menu,
  MessageSquareText,
  Phone,
  QrCode,
  ScrollText,
  Send,
  Settings,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { COUNTRIES } from '../shared/phone.ts';
import type {
  AppSettings,
  Contact,
  ContactGroup,
  DeliveryLog,
  MessageTemplate,
  ScheduledMessage,
  SendProgressEvent,
  SyncedWhatsAppGroup,
  WhatsAppSessionState,
} from '../shared/types.ts';
import { ComposerView } from './components/ComposerView.tsx';
import { ContactsView } from './components/ContactsView.tsx';
import { GroupsView } from './components/GroupsView.tsx';
import { LogsView } from './components/LogsView.tsx';
import { MobileAppView } from './components/MobileAppView.tsx';
import { SchedulesView } from './components/SchedulesView.tsx';
import { SessionView } from './components/SessionView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TemplatesView } from './components/TemplatesView.tsx';
import { ToastStack, type ToastMessage } from './components/Toast.tsx';
import { api } from './lib/api.ts';
import { OfflineIndicator, PWAInstallButton } from './lib/usePWAInstall.tsx';

type NavTab =
  | 'overview'
  | 'contacts'
  | 'groups'
  | 'composer'
  | 'schedules'
  | 'templates'
  | 'logs'
  | 'mobile'
  | 'settings';

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    label: 'Workspace',
    items: [
      { id: 'overview', label: 'Session', icon: QrCode },
      { id: 'composer', label: 'Send Message', icon: Send },
      { id: 'schedules', label: 'Schedules', icon: CalendarClock },
    ],
  },
  {
    label: 'Directory',
    items: [
      { id: 'contacts', label: 'Contacts', icon: Users },
      { id: 'groups', label: 'Groups', icon: MessageSquareText },
      { id: 'templates', label: 'Templates', icon: FileText },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'logs', label: 'Delivery Logs', icon: ScrollText },
      { id: 'mobile', label: 'Mobile & APK', icon: Smartphone },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [settings, setSettings] = useState<AppSettings>({
    defaultCountryCode: '91',
    defaultCountryIso: 'IN',
    minDelayMs: 4000,
    maxDelayMs: 7000,
    maxRetries: 3,
    autoReconnect: true,
    lanBridgeEnabled: false,
  });
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [whatsappGroups, setWhatsappGroups] = useState<SyncedWhatsAppGroup[]>([]);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [schedules, setSchedules] = useState<ScheduledMessage[]>([]);
  const [logs, setLogs] = useState<DeliveryLog[]>([]);
  const [session, setSession] = useState<WhatsAppSessionState>({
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
  });
  const [progress, setProgress] = useState<SendProgressEvent>({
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
    message: 'Idle',
    updatedAt: new Date().toISOString(),
  });
  const [runtime, setRuntime] = useState<{
    hasSavedSession: boolean;
    lanAddresses: string[];
    port: number;
    isStandaloneMobile?: boolean;
  }>({ hasSavedSession: false, lanAddresses: [], port: 3000, isStandaloneMobile: false });

  const [composerSeedBody, setComposerSeedBody] = useState('');
  const [composerSeedGroupIds, setComposerSeedGroupIds] = useState<string[]>([]);
  const [composerSeedWaGroupIds, setComposerSeedWaGroupIds] = useState<string[]>([]);
  const [composerSeedNonce, setComposerSeedNonce] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.bootstrap();
      setSettings(data.settings);
      setContacts(data.contacts);
      setGroups(data.groups);
      setWhatsappGroups(data.whatsappGroups || []);
      setTemplates(data.templates);
      setSchedules(data.schedules);
      setLogs(data.logs);
      setSession(data.session);
      setProgress(data.progress);
      setRuntime({
        hasSavedSession: data.runtime.hasSavedSession,
        lanAddresses: data.runtime.lanAddresses,
        port: data.runtime.port,
        isStandaloneMobile: Boolean(data.runtime.isStandaloneMobile),
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load workspace data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
    const unsubscribe = api.subscribeEvents({
      onSession: (nextSession) => setSession(nextSession),
      onProgress: (nextProgress) => setProgress(nextProgress),
      onStoreUpdated: (patch) => {
        if (patch.schedules) setSchedules(patch.schedules);
        if (patch.logs) setLogs(patch.logs);
        if (patch.whatsappGroups) setWhatsappGroups(patch.whatsappGroups);
      },
    });
    return unsubscribe;
  }, [loadBootstrap]);

  // Polling fallback for WhatsApp pairing/QR state (resilient against proxy SSE buffering)
  useEffect(() => {
    if (runtime.isStandaloneMobile) return;
    const activeAuthStates = new Set([
      'initializing',
      'qr_ready',
      'pairing_code_ready',
      'authenticated',
      'reconnecting',
    ]);
    const shouldPoll = activeTab === 'overview' || activeAuthStates.has(session.status);
    if (!shouldPoll) return;

    const intervalMs = activeAuthStates.has(session.status) ? 1200 : 2500;
    const timer = setInterval(() => {
      void api
        .getWhatsAppState()
        .then((nextState) => setSession(nextState))
        .catch(() => undefined);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [activeTab, runtime.isStandaloneMobile, session.status]);

  const handleDefaultCountryChange = async (dialCode: string, iso: string) => {
    try {
      const updated = await api.updateSettings({
        defaultCountryCode: dialCode,
        defaultCountryIso: iso,
      });
      setSettings(updated);
      pushToast('info', `Default country updated to +${dialCode}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to update default country');
    }
  };

  const handleSyncContacts = async () => {
    try {
      const res = await api.syncContacts();
      setContacts(res.contacts);
      pushToast(
        'success',
        `Synced contacts: ${res.summary.added} added, ${res.summary.updated} updated (${res.summary.total} total)`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Contact sync failed');
    }
  };

  const handleSyncWhatsAppGroups = async () => {
    try {
      const res = await api.syncWhatsAppGroups();
      setWhatsappGroups(res.whatsappGroups);
      pushToast(
        'success',
        `Synced WhatsApp groups: ${res.summary.total} groups (${res.summary.added} new)`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'WhatsApp group sync failed');
    }
  };

  const activeNavItem = ALL_NAV_ITEMS.find((n) => n.id === activeTab)!;
  const pendingCount = schedules.filter((s) => s.status === 'pending').length;

  const renderSidebarNav = (onSelect?: () => void) => (
    <div className="flex flex-1 flex-col justify-between overflow-y-auto px-2.5 py-3">
      <div className="space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const count =
                  item.id === 'contacts'
                    ? contacts.length
                    : item.id === 'groups'
                    ? whatsappGroups.length + groups.length
                    : item.id === 'schedules'
                    ? pendingCount
                    : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      onSelect?.();
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1A202B] text-slate-100'
                        : 'text-slate-400 hover:bg-[#151A23] hover:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 whitespace-nowrap">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    {count > 0 && (
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-[#1E242E] pt-3">
        <PWAInstallButton compact />
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] overflow-hidden bg-[#0C0E12] text-slate-100 flex">
      {/* Desktop Sidebar (228px, Linear-style clean navigation) */}
      <aside className="hidden lg:flex w-[228px] shrink-0 flex-col border-r border-[#1E242E] bg-[#101318]">
        <div className="flex h-12 shrink-0 items-center border-b border-[#1E242E] px-4">
          <span className="font-display text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            RelayDesk
          </span>
        </div>
        {renderSidebarNav()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-60 flex-col border-r border-[#1E242E] bg-[#101318] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#1E242E] px-4">
              <span className="font-display text-sm font-semibold text-slate-100 whitespace-nowrap">
                RelayDesk
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] cursor-pointer"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderSidebarNav(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact 48px Header Bar with Android/iOS Safe-Area Top Inset */}
        <header className="shrink-0 border-b border-[#1E242E] bg-[#0C0E12] pt-[env(safe-area-inset-top)]">
          <div className="flex h-12 items-center justify-between gap-4 px-4 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md border border-[#1E242E] bg-[#151921] p-1.5 text-slate-300 lg:hidden cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate font-display text-sm font-semibold text-slate-100 whitespace-nowrap">
              {activeNavItem.label}
            </h1>
          </div>

          <div className="hidden md:flex items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <label htmlFor="header-country" className="text-slate-500 whitespace-nowrap">
                Default Country
              </label>
              <select
                id="header-country"
                value={settings.defaultCountryCode}
                onChange={(e) => {
                  const chosen = COUNTRIES.find((c) => c.dialCode === e.target.value);
                  void handleDefaultCountryChange(e.target.value, chosen?.iso || 'IN');
                }}
                className="rounded-md border border-[#1E242E] bg-[#151921] px-2 py-1 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                {COUNTRIES.map((c) => (
                  <option key={`${c.iso}-${c.dialCode}`} value={c.dialCode}>
                    {c.iso} (+{c.dialCode})
                  </option>
                ))}
              </select>
            </div>

            <span className="h-3.5 w-px bg-[#1E242E]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setActiveTab(runtime.isStandaloneMobile ? 'mobile' : 'overview')}
              className="inline-flex items-center gap-1.5 text-xs font-medium hover:text-slate-100 cursor-pointer whitespace-nowrap"
            >
              {runtime.isStandaloneMobile ? (
                <span className="inline-flex items-center gap-1.5 text-sky-400">
                  <Smartphone className="h-3.5 w-3.5" />
                  On-device · Standalone
                </span>
              ) : session.status === 'ready' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Connected · {session.connectedNumber || 'WhatsApp Ready'}
                </span>
              ) : (
                <span className="text-slate-400">
                  Session · {session.status.replace('_', ' ')}
                </span>
              )}
            </button>
          </div>

          <div className="shrink-0">
            {activeTab !== 'composer' && (
              <button
                type="button"
                onClick={() => setActiveTab('composer')}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                Compose
              </button>
            )}
          </div>
          </div>
        </header>

        {/* Workspace Viewport — each view controls its own full-bleed layout */}
        <main className="flex-1 min-h-0 overflow-y-auto pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-12">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400 gap-2.5">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              Loading local workspace...
            </div>
          ) : loadError ? (
            <div className="p-6">
              <div className="max-w-lg rounded-md border border-rose-500/30 bg-rose-500/5 p-5 text-sm text-rose-200">
                <p className="font-semibold">Unable to load local engine</p>
                <p className="mt-1 text-xs text-rose-300">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void loadBootstrap()}
                  className="mt-4 rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500 cursor-pointer"
                >
                  Retry Connection
                </button>
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <SessionView
                  session={session}
                  progress={progress}
                  contacts={contacts}
                  groups={groups}
                  whatsappGroups={whatsappGroups}
                  schedules={schedules}
                  logs={logs}
                  defaultCountryCode={settings.defaultCountryCode}
                  hasSavedSession={runtime.hasSavedSession}
                  isStandaloneMobile={Boolean(runtime.isStandaloneMobile)}
                  onConnect={async (phoneNumber) => {
                    const next = await api.connectWhatsApp(phoneNumber);
                    setSession(next);
                  }}
                  onDisconnect={async (logout) => {
                    const next = await api.disconnectWhatsApp(logout);
                    setSession(next);
                    pushToast('info', logout ? 'Logged out and cleared WhatsApp session' : 'Disconnected WhatsApp client');
                  }}
                  onSyncContacts={handleSyncContacts}
                  onSyncGroups={handleSyncWhatsAppGroups}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
                />
              )}

              {activeTab === 'contacts' && (
                <ContactsView
                  contacts={contacts}
                  defaultCountryCode={settings.defaultCountryCode}
                  whatsappReady={session.status === 'ready'}
                  onDefaultCountryChange={(dial, iso) => void handleDefaultCountryChange(dial, iso)}
                  onSyncContacts={handleSyncContacts}
                  onSaveContact={async (input) => {
                    const res = await api.saveContact(input);
                    setContacts(res.contacts);
                    pushToast(
                      'success',
                      res.deduplicated
                        ? `Merged with existing contact (${res.contact.normalizedPhone})`
                        : `Saved contact ${res.contact.name}`
                    );
                  }}
                  onBulkImport={async (entries) => {
                    const res = await api.bulkImportContacts(entries);
                    setContacts(res.contacts);
                    pushToast(
                      'success',
                      `Bulk import complete: ${res.summary.added} added, ${res.summary.merged} deduplicated`
                    );
                  }}
                  onDeleteContact={async (id) => {
                    const res = await api.deleteContact(id);
                    setContacts(res.contacts);
                    pushToast('info', 'Contact deleted');
                  }}
                  onBulkDelete={async (ids) => {
                    const res = await api.bulkDeleteContacts(ids);
                    setContacts(res.contacts);
                    pushToast('info', `Deleted ${res.deletedCount} contacts`);
                  }}
                  onCreateRegionalGroup={async (input) => {
                    const res = await api.saveGroup(input);
                    setGroups(res.groups);
                    pushToast('success', `Created regional group "${res.group.name}"`);
                  }}
                />
              )}

              {activeTab === 'groups' && (
                <GroupsView
                  groups={groups}
                  whatsappGroups={whatsappGroups}
                  contacts={contacts}
                  defaultCountryCode={settings.defaultCountryCode}
                  whatsappReady={session.status === 'ready'}
                  onDefaultCountryChange={(dial, iso) => void handleDefaultCountryChange(dial, iso)}
                  onSyncWhatsAppGroups={handleSyncWhatsAppGroups}
                  onSaveWhatsAppGroupAsRegional={async (groupId, options) => {
                    const res = await api.saveWhatsAppGroupAsRegional(groupId, options);
                    setGroups(res.groups);
                    pushToast('success', `Saved regional group "${res.group.name}"`);
                    return res.group;
                  }}
                  onUseWhatsAppGroupInComposer={(waGroupId) => {
                    setComposerSeedWaGroupIds([waGroupId]);
                    setComposerSeedGroupIds([]);
                    setComposerSeedNonce((n) => n + 1);
                    setActiveTab('composer');
                  }}
                  onUseRegionalGroupInComposer={(groupId) => {
                    setComposerSeedGroupIds([groupId]);
                    setComposerSeedWaGroupIds([]);
                    setComposerSeedNonce((n) => n + 1);
                    setActiveTab('composer');
                  }}
                  onSaveGroup={async (input) => {
                    const res = await api.saveGroup(input);
                    setGroups(res.groups);
                    pushToast('success', `Saved group "${res.group.name}"`);
                    return res.group;
                  }}
                  onSaveMember={async (groupId, member) => {
                    const res = await api.saveGroupMember(groupId, member);
                    setGroups(res.groups);
                    pushToast('success', 'Group member saved');
                    return res.group;
                  }}
                  onRemoveMember={async (groupId, memberId) => {
                    const res = await api.removeGroupMember(groupId, memberId);
                    setGroups(res.groups);
                    pushToast('info', 'Member removed from group');
                    return res.group;
                  }}
                  onDeleteGroup={async (id) => {
                    const res = await api.deleteGroup(id);
                    setGroups(res.groups);
                    pushToast('info', 'Group deleted');
                  }}
                />
              )}

              {activeTab === 'composer' && (
                <ComposerView
                  contacts={contacts}
                  groups={groups}
                  whatsappGroups={whatsappGroups}
                  templates={templates}
                  settings={settings}
                  session={session}
                  progress={progress}
                  initialMessageBody={composerSeedBody}
                  initialSelectedGroupIds={composerSeedGroupIds}
                  initialSelectedWaGroupIds={composerSeedWaGroupIds}
                  seedNonce={composerSeedNonce}
                  isStandaloneMobile={Boolean(runtime.isStandaloneMobile)}
                  onMobileDirectLog={(entry) => {
                    const nextLogs = api.recordMobileDirectLog(entry);
                    setLogs(nextLogs);
                  }}
                  onDefaultCountryChange={(dial, iso) => void handleDefaultCountryChange(dial, iso)}
                  onUploadMedia={(file) => api.uploadMedia(file)}
                  onSendNow={async (input) => {
                    const res = await api.sendNow(input);
                    setLogs(res.logs);
                    setProgress(res.progress);
                    pushToast(
                      res.result.failed > 0 ? 'info' : 'success',
                      `Dispatch complete: ${res.result.sent} sent, ${res.result.failed} failed`
                    );
                  }}
                />
              )}

              {activeTab === 'schedules' && (
                <SchedulesView
                  schedules={schedules}
                  contacts={contacts}
                  groups={groups}
                  whatsappGroups={whatsappGroups}
                  templates={templates}
                  settings={settings}
                  onDefaultCountryChange={(dial, iso) => void handleDefaultCountryChange(dial, iso)}
                  onUploadMedia={(file) => api.uploadMedia(file)}
                  onSaveSchedule={async (input) => {
                    const res = await api.saveSchedule(input);
                    setSchedules(res.schedules);
                    pushToast('success', `Saved schedule "${res.schedule.title}"`);
                  }}
                  onRunNow={async (id) => {
                    const res = await api.runScheduleNow(id);
                    setSchedules(res.schedules);
                    pushToast('info', 'Scheduled job triggered now');
                  }}
                  onDeleteSchedule={async (id) => {
                    const res = await api.deleteSchedule(id);
                    setSchedules(res.schedules);
                    pushToast('info', 'Schedule deleted');
                  }}
                />
              )}

              {activeTab === 'templates' && (
                <TemplatesView
                  templates={templates}
                  onSaveTemplate={async (input) => {
                    const res = await api.saveTemplate(input);
                    setTemplates(res.templates);
                    pushToast('success', `Saved template "${res.template.name}"`);
                  }}
                  onDeleteTemplate={async (id) => {
                    const res = await api.deleteTemplate(id);
                    setTemplates(res.templates);
                    pushToast('info', 'Template deleted');
                  }}
                  onUseTemplate={(tpl) => {
                    setComposerSeedBody(tpl.body);
                    setComposerSeedNonce((n) => n + 1);
                    setActiveTab('composer');
                  }}
                />
              )}

              {activeTab === 'logs' && (
                <LogsView
                  logs={logs}
                  onClearLogs={async () => {
                    const res = await api.clearLogs();
                    setLogs(res.logs);
                    pushToast('info', 'Delivery logs cleared');
                  }}
                />
              )}

              {activeTab === 'mobile' && (
                <MobileAppView
                  isStandaloneMobile={Boolean(runtime.isStandaloneMobile)}
                  lanAddresses={runtime.lanAddresses}
                  serverPort={runtime.port}
                  onNotify={pushToast}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  settings={settings}
                  lanAddresses={runtime.lanAddresses}
                  serverPort={runtime.port}
                  onOpenMobileHub={() => setActiveTab('mobile')}
                  onSaveSettings={async (partial) => {
                    const updated = await api.updateSettings(partial);
                    setSettings(updated);
                    pushToast('success', 'Settings saved');
                  }}
                />
              )}
            </>
          )}
          <div className="flex justify-center px-4 pt-6 pb-2 lg:hidden">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#1E242E] bg-[#101318] px-3 py-1 text-[11px] text-slate-300 max-w-full">
              <Heart className="h-3 w-3 shrink-0 text-rose-400 fill-rose-400/30" />
              <span className="truncate">Made with love for AIESEC in Jalandhar by Ayushi Sharma</span>
            </div>
          </div>
        </main>
      </div>

      {/* Native-feeling Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 border-t border-[#1E242E] bg-[#101318]/98 backdrop-blur-md lg:hidden pb-[env(safe-area-inset-bottom)]"
      >
        {(
          [
            { id: 'overview', label: 'Session', icon: Phone },
            { id: 'contacts', label: 'Contacts', icon: Users },
            { id: 'composer', label: 'Send', icon: Send },
            { id: 'groups', label: 'Groups', icon: MessageSquareText },
            { id: 'mobile', label: 'Mobile', icon: Smartphone },
          ] as Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors cursor-pointer ${
                active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="hidden lg:inline-flex fixed bottom-3 right-4 z-30 items-center gap-1.5 rounded-full border border-[#1E242E] bg-[#101318]/95 px-3 py-1 text-[11px] text-slate-300 shadow-lg backdrop-blur-sm">
        <Heart className="h-3 w-3 shrink-0 text-rose-400 fill-rose-400/30" />
        <span className="whitespace-nowrap">Made with love for AIESEC in Jalandhar by Ayushi Sharma</span>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
      <OfflineIndicator />
    </div>
  );
}
