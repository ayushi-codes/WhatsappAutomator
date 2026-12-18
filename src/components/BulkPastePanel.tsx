import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, CopyCheck, RotateCcw } from 'lucide-react';
import { COUNTRIES, parseBulkNumbers } from '../../shared/phone.ts';
import type { BulkParseSummary, ParsedBulkLine } from '../../shared/types.ts';

interface BulkPastePanelProps {
  defaultCountryCode: string;
  onDefaultCountryChange?: (dialCode: string, iso: string) => void;
  existingPhones?: Set<string>;
  value: string;
  onChange: (val: string) => void;
  manualOverrides: Record<number, string>;
  onManualOverridesChange: (next: Record<number, string>) => void;
  onSummaryChange?: (summary: BulkParseSummary) => void;
  placeholder?: string;
}

const METHOD_LABELS: Record<ParsedBulkLine['detectionMethod'], string> = {
  default_applied: 'Default code added',
  detected_rtl: 'Detected from right (10-digit)',
  explicit_international: 'Explicit international preserved',
  manual_override: 'Manual override',
  invalid: 'Invalid format',
};

export const BulkPastePanel: React.FC<BulkPastePanelProps> = ({
  defaultCountryCode,
  onDefaultCountryChange,
  existingPhones,
  value,
  onChange,
  manualOverrides,
  onManualOverridesChange,
  onSummaryChange,
  placeholder = 'Paste numbers (one per line, or comma/semicolon separated).\nExamples:\n9876543210\nAarav Mehta, 919811223344\n+1 415 555 0199\n447911123456',
}) => {
  const [filterView, setFilterView] = useState<'all' | 'valid' | 'duplicates' | 'invalid'>('all');

  const summary = useMemo(() => {
    return parseBulkNumbers(
      value,
      defaultCountryCode,
      existingPhones || new Set(),
      manualOverrides
    );
  }, [value, defaultCountryCode, existingPhones, manualOverrides]);

  useEffect(() => {
    onSummaryChange?.(summary);
  }, [summary, onSummaryChange]);

  const filteredItems = useMemo(() => {
    if (filterView === 'valid') return summary.items.filter((i) => i.status === 'valid');
    if (filterView === 'duplicates') {
      return summary.items.filter(
        (i) => i.status === 'duplicate_in_paste' || i.status === 'duplicate_existing'
      );
    }
    if (filterView === 'invalid') return summary.items.filter((i) => i.status === 'invalid');
    return summary.items;
  }, [summary.items, filterView]);

  const totalDuplicates = summary.duplicateInPasteCount + summary.duplicateExistingCount;

  const handleOverride = (lineNumber: number, cc: string) => {
    const digits = cc.replace(/\D/g, '').slice(0, 4);
    const next = { ...manualOverrides };
    if (digits === '') {
      delete next[lineNumber];
    } else {
      next[lineNumber] = digits;
    }
    onManualOverridesChange(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <label className="text-xs font-medium text-slate-300" htmlFor="bulk-default-country">
            Default Country (used when code is missing)
          </label>
          <select
            id="bulk-default-country"
            value={defaultCountryCode}
            onChange={(e) => {
              const chosen = COUNTRIES.find((c) => c.dialCode === e.target.value);
              onDefaultCountryChange?.(e.target.value, chosen?.iso || 'IN');
            }}
            className="rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1 text-xs font-medium text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            {COUNTRIES.map((c) => (
              <option key={`${c.iso}-${c.dialCode}`} value={c.dialCode}>
                {c.name} (+{c.dialCode})
              </option>
            ))}
          </select>
        </div>

        {Object.keys(manualOverrides).length > 0 && (
          <button
            type="button"
            onClick={() => onManualOverridesChange({})}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1 text-xs text-slate-300 hover:bg-[#1A202B] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Manual Overrides
          </button>
        )}
      </div>

      <textarea
        rows={5}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
      />

      {summary.items.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[#1E242E] py-2">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {summary.validCount} Valid
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                <CopyCheck className="h-3.5 w-3.5" />
                {totalDuplicates} Duplicate{totalDuplicates === 1 ? '' : 's'}
                {summary.duplicateInPasteCount > 0 && summary.duplicateExistingCount > 0
                  ? ` (${summary.duplicateInPasteCount} in paste, ${summary.duplicateExistingCount} existing)`
                  : ''}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-rose-400 font-medium">
                <AlertCircle className="h-3.5 w-3.5" />
                {summary.invalidCount} Invalid
              </span>
            </div>

            <div className="flex items-center gap-0.5 rounded-md bg-[#0C0E12] p-0.5 border border-[#1E242E]">
              {(
                [
                  ['all', `All (${summary.items.length})`],
                  ['valid', `Valid (${summary.validCount})`],
                  ['duplicates', `Dupes (${totalDuplicates})`],
                  ['invalid', `Invalid (${summary.invalidCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterView(key)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    filterView === key
                      ? 'bg-[#222936] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-64 overflow-auto rounded-md border border-[#1E242E] bg-[#0C0E12]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#151921] text-slate-400 border-b border-[#1E242E]">
                <tr>
                  <th className="px-3 py-2 font-medium w-10">#</th>
                  <th className="px-3 py-2 font-medium">Input</th>
                  <th className="px-3 py-2 font-medium">Country Code</th>
                  <th className="px-3 py-2 font-medium">Normalized</th>
                  <th className="px-3 py-2 font-medium">Detection / Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171C24]">
                {filteredItems.map((item) => {
                  const isManual = manualOverrides[item.lineNumber] !== undefined;
                  return (
                    <tr key={`${item.lineNumber}-${item.raw}`} className="hover:bg-[#141820]">
                      <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">
                        {item.lineNumber}
                      </td>
                      <td className="px-3 py-2 max-w-[180px] truncate text-slate-300" title={item.raw}>
                        {item.name ? (
                          <span>
                            <span className="font-medium text-slate-100">{item.name}</span>
                            <span className="text-slate-500"> · </span>
                            <span className="font-mono text-slate-400">{item.raw}</span>
                          </span>
                        ) : (
                          <span className="font-mono">{item.raw}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="inline-flex items-center rounded border border-[#1E242E] bg-[#151921] px-1.5 py-0.5">
                          <span className="font-mono text-slate-400">+</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Country code for line ${item.lineNumber}`}
                            value={isManual ? manualOverrides[item.lineNumber] : item.countryCode}
                            onChange={(e) => handleOverride(item.lineNumber, e.target.value)}
                            placeholder={defaultCountryCode}
                            className="w-11 bg-transparent pl-0.5 font-mono text-xs text-slate-100 focus:outline-none tabular-nums"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-100">
                        {item.normalizedPhone || '—'}
                      </td>
                      <td className="px-3 py-2">
                        {item.status === 'valid' && (
                          <span className="text-emerald-400">
                            Valid · {METHOD_LABELS[item.detectionMethod]}
                          </span>
                        )}
                        {item.status === 'duplicate_in_paste' && (
                          <span className="text-amber-400">
                            Duplicate in paste · skipped
                          </span>
                        )}
                        {item.status === 'duplicate_existing' && (
                          <span className="text-amber-400">
                            Already in contacts · will merge
                          </span>
                        )}
                        {item.status === 'invalid' && (
                          <span className="text-rose-400">
                            Invalid · {item.errorReason || 'Check format'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
