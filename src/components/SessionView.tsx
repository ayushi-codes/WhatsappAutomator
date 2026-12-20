import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  LogOut,
  MessageSquareText,
  Phone,
  Power,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { normalizePhoneNumber } from '../../shared/phone.ts';
import type {
  Contact,
  ContactGroup,
  DeliveryLog,
  ScheduledMessage,
  SendProgressEvent,
  SyncedWhatsAppGroup,
  WhatsAppSessionState,
} from '../../shared/types.ts';

interface SessionViewProps {
  session: WhatsAppSessionState;
  progress: SendProgressEvent;
  contacts: Contact[];
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  schedules: ScheduledMessage[];
  logs: DeliveryLog[];
  defaultCountryCode: string;
  hasSavedSession: boolean;
  isStandaloneMobile?: boolean;
  onConnect: (phoneNumber?: string) => Promise<void>;
  onDisconnect: (logout: boolean) => Promise<void>;
  onSyncContacts: () => Promise<void>;
  onSyncGroups: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

function formatPairingCodeDisplay(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '');
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return code;
}

export const SessionView: React.FC<SessionViewProps> = ({
  session,
  progress,
  contacts,
  groups,
  whatsappGroups,
  schedules,
  logs,
  defaultCountryCode,
  hasSavedSession,
  isStandaloneMobile = false,
  onConnect,
  onDisconnect,
  onSyncContacts,
  onSyncGroups,
  onNavigate,
}) => {
  const [authMode, setAuthMode] = useState<'qr' | 'phone'>('qr');
  const [pairingPhoneInput, setPairingPhoneInput] = useState('');
  const [pairingInputError, setPairingInputError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'connect' | 'disconnect' | 'logout' | 'sync_contacts' | 'sync_groups' | null
  >(null);

  const pendingSchedules = schedules.filter((s) => s.status === 'pending').length;
  const sentLogsCount = logs.filter((l) => l.status === 'sent').length;
  const failedLogsCount = logs.filter((l) => l.status === 'failed').length;

  const handleConnect = async () => {
    setPairingInputError(null);
    let phoneArg: string | undefined;

    if (authMode === 'phone') {
      const norm = normalizePhoneNumber(pairingPhoneInput, defaultCountryCode);
      if (!norm.valid) {
        setPairingInputError(
          norm.errorReason || 'Enter a valid WhatsApp phone number including country code.'
        );
        return;
      }
      phoneArg = norm.normalizedPhone;
    }

    setBusyAction('connect');
    try {
      await onConnect(phoneArg);
    } catch (err) {
      setPairingInputError(err instanceof Error ? err.message : 'Failed to initiate connection');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async (logout: boolean) => {
    setBusyAction(logout ? 'logout' : 'disconnect');
    try {
      await onDisconnect(logout);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncContactsClick = async () => {
    setBusyAction('sync_contacts');
    try {
      await onSyncContacts();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncGroupsClick = async () => {
    setBusyAction('sync_groups');
    try {
      await onSyncGroups();
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyPairingCode = async () => {
    if (!session.pairingCode) return;
    try {
      await navigator.clipboard.writeText(session.pairingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const isConnecting =
    session.status === 'initializing' ||
    session.status === 'reconnecting' ||
    session.status === 'authenticated';

  const isAwaitingAuth =
    session.status === 'qr_ready' || session.status === 'pairing_code_ready';

  return (
    <div className="flex flex-col min-h-full">
      {/* Top Inline Summary Ledger */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#1E242E] divide-y lg:divide-y-0 lg:divide-x divide-[#1E242E] bg-[#0F1217]">
        {[
          {
            tab: 'contacts',
            label: 'Contacts',
            value: String(contacts.length),
            sub: 'Deduplicated E.164',
          },
          {
            tab: 'groups',
            label: 'Groups',
            value: String(whatsappGroups.length + groups.length),
            sub: `${whatsappGroups.length} WhatsApp · ${groups.length} Regional`,
          },
          {
            tab: 'schedules',
            label: 'Pending Schedules',
            value: String(pendingSchedules),
            sub: 'node-cron queue',
          },
          {
            tab: 'logs',
            label: 'Deliveries',
            value: String(sentLogsCount),
            sub: `${failedLogsCount} failed`,
          },
        ].map((metric) => (
          <button
            key={metric.tab}
            type="button"
            onClick={() => onNavigate(metric.tab)}
            className="group flex items-center justify-between px-5 py-4 text-left transition-colors hover:bg-[#141820] cursor-pointer"
          >
            <div>
              <div className="text-xs font-medium text-slate-400">{metric.label}</div>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono text-xl font-semibold text-slate-100 tabular-nums">
                  {metric.value}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">{metric.sub}</span>
              </div>
            </div>
            <ArrowUpRight className="h-4 w-4 text-slate-600 transition-colors group-hover:text-slate-300" />
          </button>
        ))}
      </div>

      {/* Main Two-Pane Session Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1E242E]">
        {/* Left: Connection, Pairing Controls & Diagnostics */}
        <div
          className={`lg:col-span-7 p-5 sm:p-6 space-y-6 ${
            isAwaitingAuth || isConnecting ? 'order-2 lg:order-1' : 'order-1'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                WhatsApp Client Connection
              </h2>
              <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                Link via QR scan or 8-character phone pairing code. Credentials persist locally and auto-reconnect.
              </p>
            </div>
            <div className="text-xs font-medium">
              {session.status === 'ready' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  Connected
                </span>
              ) : isConnecting ? (
                <span className="inline-flex items-center gap-1.5 text-amber-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {session.status === 'reconnecting'
                    ? `Reconnecting (${session.reconnectAttempt}/5)`
                    : session.status === 'authenticated'
                    ? 'Authenticated · Loading chats'
                    : 'Initializing browser'}
                </span>
              ) : session.status === 'qr_ready' ? (
                <span className="inline-flex items-center gap-1.5 text-sky-400">
                  <QrCode className="h-4 w-4" />
                  Awaiting QR Scan
                </span>
              ) : session.status === 'pairing_code_ready' ? (
                <span className="inline-flex items-center gap-1.5 text-sky-400">
                  <Phone className="h-4 w-4" />
                  Pairing Code Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <Power className="h-4 w-4" />
                  Disconnected
                </span>
              )}
            </div>
          </div>

          {/* Link Method Selector (when not connected) */}
          {session.status !== 'ready' && (
            <div className="border-t border-[#1E242E] pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">Pairing Method</span>
                <div className="flex items-center gap-0.5 rounded-md border border-[#1E242E] bg-[#151921] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('qr');
                      setPairingInputError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      authMode === 'qr'
                        ? 'bg-[#222936] text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Scan QR Code
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('phone');
                      setPairingInputError(null);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      authMode === 'phone'
                        ? 'bg-[#222936] text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Link with Phone Number
                  </button>
                </div>
              </div>

              {authMode === 'phone' ? (
                <div className="space-y-2">
                  <label className="block text-xs text-slate-400" htmlFor="pairing-phone">
                    Your WhatsApp Number (default +{defaultCountryCode} applied if omitted)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="pairing-phone"
                      type="tel"
                      value={pairingPhoneInput}
                      onChange={(e) => setPairingPhoneInput(e.target.value)}
                      placeholder={`+${defaultCountryCode} 9876543210`}
                      className="flex-1 min-w-[200px] rounded-md border border-[#1E242E] bg-[#151921] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Generates an 8-character code you enter under WhatsApp &gt; Linked Devices &gt; Link with phone number instead.
                  </p>
                  {pairingInputError && (
                    <p className="text-xs text-rose-400">{pairingInputError}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Launches headless Chromium locally and renders the WhatsApp Web QR code in the right pane.
                </p>
              )}
            </div>
          )}

          {/* Structured Key-Value Diagnostics Table */}
          <div className="border-y border-[#1E242E] divide-y divide-[#181D26] text-xs">
            <div className="flex items-center justify-between py-3">
              <span className="text-slate-400">Account</span>
              <span className="font-medium text-slate-200">
                {session.status === 'ready'
                  ? `${session.connectedName || 'WhatsApp User'} (${session.connectedNumber || 'Linked'})`
                  : session.pairingPhone
                  ? `Pairing ${session.pairingPhone}`
                  : 'Not paired'}
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-slate-400">Saved Credentials</span>
              <span className="font-mono text-slate-300">
                {hasSavedSession ? 'Present in local auth store' : 'None'}
              </span>
            </div>
            <div className="flex items-center justify-between py-3 gap-4">
              <span className="text-slate-400 shrink-0">Detected Browser</span>
              <span className="font-mono text-slate-300 truncate text-right" title={session.browserPath || ''}>
                {session.browserPath || 'Not found on host'}
              </span>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-slate-400">Rate & Retry Policy</span>
              <span className="font-mono text-slate-300 tabular-nums">
                Min 2.0s · Default 4–7s · 3 exponential retries
              </span>
            </div>
          </div>

          {/* Standalone Mobile Notice */}
          {isStandaloneMobile && (
            <div className="rounded-md border border-sky-500/30 bg-sky-500/5 p-4 text-xs text-sky-100 space-y-2">
              <div className="font-medium text-sky-300">
                Running in On-Device Standalone Mode
              </div>
              <p className="text-sky-200/80 leading-relaxed">
                WhatsApp QR pairing requires a running RelayDesk Website or Desktop Engine. Open Mobile &amp; APK to link your engine URL, or keep using Contacts, Groups, Templates, and Direct WhatsApp Send on this phone.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('mobile')}
                className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 cursor-pointer"
              >
                Open Mobile &amp; APK
              </button>
            </div>
          )}

          {/* Host Browser or Error Banner */}
          {!isStandaloneMobile && session.status === 'browser_missing' && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-200 space-y-1.5">
              <div className="flex items-center gap-2 font-medium text-amber-300">
                <Terminal className="h-4 w-4 shrink-0" />
                <span>Chrome / Chromium executable not detected on this host</span>
              </div>
              <p className="text-amber-200/80 leading-relaxed">
                {session.lastError}
              </p>
            </div>
          )}

          {session.status === 'error' && session.lastError && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/5 p-4 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
              <div>
                <div className="font-medium text-rose-300">Session Error</div>
                <p className="mt-0.5 text-rose-200/80">{session.lastError}</p>
              </div>
            </div>
          )}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            {session.status === 'ready' ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleSyncContactsClick()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {busyAction === 'sync_contacts' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Sync Contacts
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncGroupsClick()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-2 rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-[#1A202B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {busyAction === 'sync_groups' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MessageSquareText className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  Sync WhatsApp Groups
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnect(false)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-2 rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Disconnect
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnect(true)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Log Out Session
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleConnect()}
                  disabled={busyAction !== null || isConnecting}
                  className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {busyAction === 'connect' || isConnecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : authMode === 'phone' ? (
                    <Phone className="h-3.5 w-3.5" />
                  ) : (
                    <QrCode className="h-3.5 w-3.5" />
                  )}
                  {isConnecting
                    ? 'Connecting...'
                    : authMode === 'phone'
                    ? 'Get Pairing Code'
                    : hasSavedSession
                    ? 'Reconnect Saved Session'
                    : 'Connect & Show QR'}
                </button>

                {(isConnecting || isAwaitingAuth) && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnect(false)}
                    disabled={busyAction !== null}
                    className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                  >
                    Cancel
                  </button>
                )}

                {hasSavedSession && !isAwaitingAuth && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnect(true)}
                    disabled={busyAction !== null}
                    className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    Clear Saved Session
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>
              WhatsApp credentials are isolated in local app storage on this host.
            </span>
          </div>
        </div>

        {/* Right: QR / Pairing Code Viewport / Live Dispatch Progress */}
        <div
          className={`lg:col-span-5 p-5 sm:p-6 bg-[#0E1116] flex flex-col justify-between ${
            isAwaitingAuth || isConnecting ? 'order-1 lg:order-2' : 'order-2'
          }`}
        >
          {session.status === 'qr_ready' && session.qrDataUrl ? (
            <div className="my-auto flex flex-col items-center text-center py-2">
              <div className="text-sm font-semibold text-slate-100">Scan QR Code in WhatsApp</div>
              <p className="mt-1 text-xs text-slate-400">
                WhatsApp · Settings · Linked Devices · Link a Device
              </p>
              <div className="mt-4 rounded-lg bg-white p-3 shadow-md">
                <img
                  src={session.qrDataUrl}
                  alt="WhatsApp Web QR Pairing Code"
                  className="h-60 w-60 sm:h-64 sm:w-64 object-contain [image-rendering:pixelated]"
                />
              </div>
              {session.lastError && (
                <p className="mt-3 max-w-xs rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                  {session.lastError}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await handleDisconnect(false);
                    await onConnect();
                  }}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh QR
                </button>
              </div>
              <p className="mt-3 max-w-xs text-[11px] text-slate-500 leading-relaxed">
                You can scan with either WhatsApp &rarr; Linked Devices or your phone camera. If WhatsApp blocks pairing from a cloud IP, run RelayDesk locally on your computer (`npm run dev`).
              </p>
            </div>
          ) : session.status === 'pairing_code_ready' && session.pairingCode ? (
            <div className="my-auto flex flex-col items-center text-center max-w-sm mx-auto">
              <div className="text-sm font-semibold text-slate-100">Enter Pairing Code on Phone</div>
              <p className="mt-1 text-xs text-slate-400">
                Check the WhatsApp notification on <span className="font-mono text-slate-200">{session.pairingPhone}</span>, or open Linked Devices &gt; Link a Device &gt; Link with phone number instead.
              </p>

              <div className="mt-5 w-full rounded-md border border-emerald-500/30 bg-[#0C0E12] px-5 py-5">
                <div className="font-mono text-3xl font-bold tracking-[0.22em] text-emerald-400 tabular-nums">
                  {formatPairingCodeDisplay(session.pairingCode)}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyPairingCode()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Code
                  </>
                )}
              </button>
            </div>
          ) : isConnecting ? (
            <div className="my-auto flex flex-col items-center text-center max-w-xs mx-auto space-y-4">
              <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
              <div>
                <div className="text-sm font-semibold text-slate-100">
                  {session.status === 'authenticated'
                    ? 'Syncing WhatsApp Web Session'
                    : session.status === 'reconnecting'
                    ? `Reconnecting (Attempt ${session.reconnectAttempt}/5)`
                    : 'Initializing WhatsApp Web'}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {session.loadingMessage || 'Launching headless Chromium and establishing encrypted WebSocket...'}
                </p>
              </div>
              <div className="w-full space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1C212B]">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: `${Math.max(12, session.loadingPercent ?? 20)}%`,
                    }}
                  />
                </div>
                {session.loadingPercent !== null && (
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {session.loadingPercent}%
                  </div>
                )}
              </div>
            </div>
          ) : session.status !== 'ready' && !isStandaloneMobile ? (
            <div className="my-auto flex flex-col items-center text-center max-w-xs mx-auto py-8 space-y-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-[#2A3240] bg-[#141820]">
                <QrCode className="h-7 w-7 text-slate-400" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-100">Ready to Link WhatsApp</div>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Click below to start WhatsApp Web and display your scannable QR code here.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'connect' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <QrCode className="h-3.5 w-3.5" />
                )}
                Connect &amp; Show QR
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-[#1E242E] pb-3">
                <h3 className="text-sm font-semibold text-slate-100">Active Dispatch Queue</h3>
                <span className="font-mono text-xs text-slate-400 capitalize">
                  {progress.phase.replace('_', ' ')}
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">
                    {progress.jobTitle || 'No active batch'}
                  </span>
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

                <p className="text-xs text-slate-400 leading-relaxed">{progress.message}</p>

                {progress.total > 0 && (
                  <div className="flex items-center gap-4 border-t border-[#1E242E] pt-3 text-xs tabular-nums">
                    <span className="text-emerald-400">{progress.sent} sent</span>
                    <span className="text-rose-400">{progress.failed} failed</span>
                    {progress.currentAttempt > 0 && (
                      <span className="text-amber-400">Attempt {progress.currentAttempt}</span>
                    )}
                  </div>
                )}
              </div>

              {logs.length > 0 && (
                <div className="border-t border-[#1E242E] pt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-300">Recent Activity</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('logs')}
                      className="text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      View all logs
                    </button>
                  </div>
                  <div className="divide-y divide-[#181D26] text-xs">
                    {logs.slice(0, 4).map((l) => (
                      <div key={l.id} className="flex items-center justify-between py-2 gap-3">
                        <span className="truncate text-slate-300">
                          {l.recipientName}{' '}
                          <span className="font-mono text-slate-500">
                            {l.targetKind === 'whatsapp_group' ? '(WA Group)' : l.normalizedPhone}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 font-medium capitalize ${
                            l.status === 'sent' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {l.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
