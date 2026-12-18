import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react';
import type { DeliveryLog } from '../../shared/types.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface LogsViewProps {
  logs: DeliveryLog[];
  onClearLogs: () => Promise<void>;
}

export const LogsView: React.FC<LogsViewProps> = ({ logs, onClearLogs }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'sent' | 'failed'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'instant' | 'scheduled'>('all');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const summary = useMemo(() => {
    const total = logs.length;
    const delivered = logs.filter((l) => l.status === 'sent').length;
    const failed = logs.filter((l) => l.status === 'failed').length;
    const totalAttempts = logs.reduce((acc, l) => acc + (l.attempts || 0), 0);
    const retries = logs.reduce((acc, l) => acc + Math.max(0, (l.attempts || 1) - 1), 0);
    const successRate = total > 0 ? Math.round((delivered / total) * 100) : 0;
    return { total, delivered, failed, totalAttempts, retries, successRate };
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      if (typeFilter !== 'all' && log.jobType !== typeFilter) return false;
      if (!q) return true;
      return (
        log.recipientName.toLowerCase().includes(q) ||
        log.normalizedPhone.toLowerCase().includes(q) ||
        log.jobTitle.toLowerCase().includes(q) ||
        log.messagePreview.toLowerCase().includes(q) ||
        (log.errorMessage || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, statusFilter, typeFilter]);

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'Job Title',
      'Type',
      'Recipient',
      'Phone',
      'Status',
      'Attempts',
      'Media',
      'Error',
      'Message Preview',
    ];
    const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map((l) =>
      [
        l.timestamp,
        l.jobTitle,
        l.jobType,
        l.recipientName,
        l.normalizedPhone,
        l.status,
        l.attempts,
        l.mediaFilename || '',
        l.errorMessage || '',
        l.messagePreview,
      ]
        .map(escape)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relaydesk-delivery-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      await onClearLogs();
      setClearConfirmOpen(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="flex flex-col min-h-full">
      {/* Sticky Filter & Export Bar */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E242E] bg-[#0C0E12] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search phone, recipient, job..."
              className="w-full rounded-md border border-[#1E242E] bg-[#151921] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-0.5 rounded-md border border-[#1E242E] bg-[#151921] p-0.5">
            {(['all', 'sent', 'failed'] as const).map((st) => (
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

          <div className="flex items-center gap-0.5 rounded-md border border-[#1E242E] bg-[#151921] p-0.5">
            {(['all', 'instant', 'scheduled'] as const).map((tp) => (
              <button
                key={tp}
                type="button"
                onClick={() => setTypeFilter(tp)}
                className={`rounded px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                  typeFilter === tp
                    ? 'bg-[#222936] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tp}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => setClearConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>
        </div>
      </div>

      {/* Hairline-Divided Delivery Analytics Summary */}
      {logs.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-[#1E242E] divide-y lg:divide-y-0 lg:divide-x divide-[#1E242E] bg-[#0F1217]">
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-400">Total Dispatched</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                {summary.total}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {filtered.length !== summary.total ? `${filtered.length} shown` : 'events'}
              </span>
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-400">Delivered</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">
                {summary.delivered}
              </span>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {summary.successRate}% rate
              </span>
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-400">Failed</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`font-mono text-lg font-semibold tabular-nums ${
                  summary.failed > 0 ? 'text-rose-400' : 'text-slate-300'
                }`}
              >
                {summary.failed}
              </span>
              <span className="text-xs text-slate-500">after retries</span>
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-[11px] font-medium text-slate-400">Attempts & Retries</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                {summary.totalAttempts}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {summary.retries} retr{summary.retries === 1 ? 'y' : 'ies'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Edge-to-Edge Event Log Table */}
      <div className="flex-1">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-24 text-center">
            <ScrollText className="h-8 w-8 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">
              {logs.length === 0 ? 'No delivery events logged' : 'No matching log entries'}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              {logs.length === 0
                ? 'Per-recipient attempts, retries, attachments, and delivery outcomes appear here.'
                : 'Try adjusting your search or filter criteria.'}
            </p>
            {logs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setTypeFilter('all');
                }}
                className="mt-4 rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-[#1E242E] bg-[#101318] text-slate-400">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium">Job</th>
                  <th className="px-4 py-2.5 font-medium">Recipient</th>
                  <th className="px-4 py-2.5 font-medium">Message Preview</th>
                  <th className="px-5 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171C24]">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-[#141820]">
                    <td className="px-5 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-200">{log.jobTitle}</div>
                      <div className="text-[11px] text-slate-500 capitalize">{log.jobType}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-200">{log.recipientName}</div>
                      <div className="font-mono text-slate-400 tabular-nums">
                        {log.targetKind === 'whatsapp_group' ? 'WhatsApp Group' : log.normalizedPhone}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 max-w-xs">
                      <div className="truncate text-slate-300" title={log.messagePreview}>
                        {log.messagePreview || '—'}
                      </div>
                      {log.hasMedia && (
                        <div className="text-[11px] text-slate-500">
                          Attachment: {log.mediaFilename || 'Media file'}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-2.5 whitespace-nowrap">
                      {log.status === 'sent' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400 tabular-nums">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Sent ({log.attempts} {log.attempts === 1 ? 'try' : 'tries'})
                        </span>
                      ) : (
                        <div>
                          <span className="inline-flex items-center gap-1.5 font-medium text-rose-400 tabular-nums">
                            <AlertCircle className="h-3.5 w-3.5" />
                            Failed ({log.attempts} tries)
                          </span>
                          {log.errorMessage && (
                            <p className="max-w-[220px] truncate text-[11px] text-rose-300/80" title={log.errorMessage}>
                              {log.errorMessage}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        open={clearConfirmOpen}
        title="Clear All Delivery Logs?"
        description="This permanently deletes all local delivery history records from store.json."
        confirmLabel="Clear Logs"
        loading={clearing}
        onConfirm={() => void handleConfirmClear()}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  );
};
