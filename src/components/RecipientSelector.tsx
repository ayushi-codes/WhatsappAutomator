import React, { useMemo, useState } from 'react';
import { CheckSquare, Search, Square } from 'lucide-react';
import { parseBulkNumbers } from '../../shared/phone.ts';
import type {
  Contact,
  ContactGroup,
  ScheduledMessage,
  SyncedWhatsAppGroup,
} from '../../shared/types.ts';
import { BulkPastePanel } from './BulkPastePanel.tsx';

interface RecipientSelectorProps {
  contacts: Contact[];
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  defaultCountryCode: string;
  onDefaultCountryChange: (dialCode: string, iso: string) => void;
  selectedContactIds: string[];
  onSelectedContactIdsChange: (ids: string[]) => void;
  selectedGroupIds: string[];
  onSelectedGroupIdsChange: (ids: string[]) => void;
  selectedWhatsAppGroupIds: string[];
  onSelectedWhatsAppGroupIdsChange: (ids: string[]) => void;
  pastedText: string;
  onPastedTextChange: (text: string) => void;
  manualOverrides: Record<number, string>;
  onManualOverridesChange: (next: Record<number, string>) => void;
}

export function resolveRecipientPreview(
  contacts: Contact[],
  groups: ContactGroup[],
  whatsappGroups: SyncedWhatsAppGroup[],
  selectedContactIds: string[],
  selectedGroupIds: string[],
  selectedWhatsAppGroupIds: string[],
  pastedText: string,
  defaultCountryCode: string,
  manualOverrides: Record<number, string>
): {
  recipientsPayload: ScheduledMessage['recipients'];
  resolvedList: Array<{ kind: 'contact' | 'whatsapp_group'; name: string; normalizedPhone: string }>;
} {
  const bulk = parseBulkNumbers(pastedText, defaultCountryCode, new Set(), manualOverrides);
  const validPasted = bulk.items
    .filter((i) => i.status === 'valid')
    .map((i) => ({
      name: i.name || undefined,
      normalizedPhone: i.normalizedPhone,
      countryCode: i.countryCode,
      nationalNumber: i.nationalNumber,
    }));

  const dedup = new Map<
    string,
    { kind: 'contact' | 'whatsapp_group'; name: string; normalizedPhone: string }
  >();

  for (const waGid of selectedWhatsAppGroupIds) {
    const wg = whatsappGroups.find((x) => x.id === waGid);
    if (wg && !dedup.has(wg.id)) {
      dedup.set(wg.id, {
        kind: 'whatsapp_group',
        name: wg.name,
        normalizedPhone: `${wg.participantCount} members (WhatsApp Group)`,
      });
    }
  }

  for (const cid of selectedContactIds) {
    const c = contacts.find((x) => x.id === cid);
    if (c && !dedup.has(c.normalizedPhone)) {
      dedup.set(c.normalizedPhone, {
        kind: 'contact',
        name: c.name,
        normalizedPhone: c.normalizedPhone,
      });
    }
  }

  for (const gid of selectedGroupIds) {
    const g = groups.find((x) => x.id === gid);
    if (g) {
      for (const m of g.members) {
        if (!dedup.has(m.normalizedPhone)) {
          dedup.set(m.normalizedPhone, {
            kind: 'contact',
            name: m.name,
            normalizedPhone: m.normalizedPhone,
          });
        }
      }
    }
  }

  for (const p of validPasted) {
    if (!dedup.has(p.normalizedPhone)) {
      dedup.set(p.normalizedPhone, {
        kind: 'contact',
        name: p.name || p.normalizedPhone,
        normalizedPhone: p.normalizedPhone,
      });
    }
  }

  return {
    recipientsPayload: {
      contactIds: selectedContactIds,
      groupIds: selectedGroupIds,
      whatsappGroupIds: selectedWhatsAppGroupIds,
      pastedNumbers: validPasted,
    },
    resolvedList: Array.from(dedup.values()),
  };
}

export const RecipientSelector: React.FC<RecipientSelectorProps> = ({
  contacts,
  groups,
  whatsappGroups,
  defaultCountryCode,
  onDefaultCountryChange,
  selectedContactIds,
  onSelectedContactIdsChange,
  selectedGroupIds,
  onSelectedGroupIdsChange,
  selectedWhatsAppGroupIds,
  onSelectedWhatsAppGroupIdsChange,
  pastedText,
  onPastedTextChange,
  manualOverrides,
  onManualOverridesChange,
}) => {
  const [sourceTab, setSourceTab] = useState<'contacts' | 'groups' | 'wa_groups' | 'paste'>(
    selectedWhatsAppGroupIds.length > 0
      ? 'wa_groups'
      : selectedGroupIds.length > 0
      ? 'groups'
      : 'contacts'
  );
  const [contactSearch, setContactSearch] = useState('');
  const [waGroupSearch, setWaGroupSearch] = useState('');

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.normalizedPhone.toLowerCase().includes(q) ||
        (c.region || '').toLowerCase().includes(q) ||
        (c.area || '').toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [contacts, contactSearch]);

  const filteredWaGroups = useMemo(() => {
    const q = waGroupSearch.trim().toLowerCase();
    if (!q) return whatsappGroups;
    return whatsappGroups.filter(
      (g) => g.name.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)
    );
  }, [whatsappGroups, waGroupSearch]);

  const toggleContact = (id: string) => {
    if (selectedContactIds.includes(id)) {
      onSelectedContactIdsChange(selectedContactIds.filter((x) => x !== id));
    } else {
      onSelectedContactIdsChange([...selectedContactIds, id]);
    }
  };

  const toggleGroup = (id: string) => {
    if (selectedGroupIds.includes(id)) {
      onSelectedGroupIdsChange(selectedGroupIds.filter((x) => x !== id));
    } else {
      onSelectedGroupIdsChange([...selectedGroupIds, id]);
    }
  };

  const toggleWaGroup = (id: string) => {
    if (selectedWhatsAppGroupIds.includes(id)) {
      onSelectedWhatsAppGroupIdsChange(selectedWhatsAppGroupIds.filter((x) => x !== id));
    } else {
      onSelectedWhatsAppGroupIdsChange([...selectedWhatsAppGroupIds, id]);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-[#1E242E] bg-[#151921] p-0.5">
          {(
            [
              ['contacts', `Contacts (${selectedContactIds.length})`],
              ['groups', `Regional Groups (${selectedGroupIds.length})`],
              ['wa_groups', `WA Groups (${selectedWhatsAppGroupIds.length})`],
              ['paste', 'Paste Numbers'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSourceTab(key)}
              className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                sourceTab === key
                  ? 'bg-[#222936] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {sourceTab === 'contacts' && (
        <div className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-2.5 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Filter contacts by name, number, or region..."
              className="w-full rounded border border-[#1E242E] bg-[#151921] py-1.5 pl-8 pr-3 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="max-h-44 overflow-y-auto divide-y divide-[#171C24]">
            {filteredContacts.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">No contacts found.</p>
            ) : (
              filteredContacts.map((c) => {
                const selected = selectedContactIds.includes(c.id);
                const loc = [c.region, c.area].filter(Boolean).join(' · ');
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleContact(c.id)}
                    className="flex w-full items-center justify-between px-2 py-2 text-left text-xs hover:bg-[#141820] cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {selected ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <Square className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                      <span className="truncate font-medium text-slate-200">{c.name}</span>
                      {loc && <span className="truncate text-[11px] text-slate-500">· {loc}</span>}
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums shrink-0 ml-2">
                      {c.normalizedPhone}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {sourceTab === 'groups' && (
        <div className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-2.5 max-h-52 overflow-y-auto divide-y divide-[#171C24]">
          {groups.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No regional groups created yet. Create them in Groups or Contacts.
            </p>
          ) : (
            groups.map((g) => {
              const selected = selectedGroupIds.includes(g.id);
              const loc = [g.region, g.area].filter(Boolean).join(' · ');
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleGroup(g.id)}
                  className="flex w-full items-center justify-between px-2 py-2 text-left text-xs hover:bg-[#141820] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0 pr-2">
                    {selected ? (
                      <CheckSquare className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <Square className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    )}
                    <span className="truncate font-medium text-slate-200">{g.name}</span>
                    {loc && <span className="truncate text-[11px] text-slate-500">· {loc}</span>}
                  </span>
                  <span className="text-slate-400 tabular-nums shrink-0">
                    {g.members.length} member{g.members.length === 1 ? '' : 's'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      {sourceTab === 'wa_groups' && (
        <div className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-2.5 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={waGroupSearch}
              onChange={(e) => setWaGroupSearch(e.target.value)}
              placeholder="Filter synced WhatsApp groups..."
              className="w-full rounded border border-[#1E242E] bg-[#151921] py-1.5 pl-8 pr-3 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="max-h-44 overflow-y-auto divide-y divide-[#171C24]">
            {filteredWaGroups.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                {whatsappGroups.length === 0
                  ? 'No WhatsApp groups synced yet. Pair WhatsApp and click Sync in Groups.'
                  : 'No matching WhatsApp groups.'}
              </p>
            ) : (
              filteredWaGroups.map((wg) => {
                const selected = selectedWhatsAppGroupIds.includes(wg.id);
                return (
                  <button
                    key={wg.id}
                    type="button"
                    onClick={() => toggleWaGroup(wg.id)}
                    className="flex w-full items-center justify-between px-2 py-2 text-left text-xs hover:bg-[#141820] cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0 pr-2">
                      {selected ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <Square className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                      <span className="truncate font-medium text-slate-200">{wg.name}</span>
                      {wg.isReadOnly && (
                        <span className="text-[11px] text-amber-400 shrink-0">· Admins only</span>
                      )}
                    </span>
                    <span className="text-slate-400 tabular-nums shrink-0">
                      {wg.participantCount} members
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {sourceTab === 'paste' && (
        <div className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-3">
          <BulkPastePanel
            defaultCountryCode={defaultCountryCode}
            onDefaultCountryChange={onDefaultCountryChange}
            value={pastedText}
            onChange={onPastedTextChange}
            manualOverrides={manualOverrides}
            onManualOverridesChange={onManualOverridesChange}
          />
        </div>
      )}
    </div>
  );
};
