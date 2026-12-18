import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Edit3,
  FolderPlus,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { formatPhoneDisplay, normalizePhoneNumber } from '../../shared/phone.ts';
import type { BulkParseSummary, Contact } from '../../shared/types.ts';
import { BulkPastePanel } from './BulkPastePanel.tsx';
import { ConfirmModal } from './ConfirmModal.tsx';

interface ContactsViewProps {
  contacts: Contact[];
  defaultCountryCode: string;
  whatsappReady: boolean;
  onDefaultCountryChange: (dialCode: string, iso: string) => void;
  onSyncContacts: () => Promise<void>;
  onSaveContact: (input: {
    id?: string;
    name: string;
    rawPhone: string;
    manualCountryCode?: string;
    region?: string;
    area?: string;
    tags?: string[];
    notes?: string;
    manuallyEdited?: boolean;
  }) => Promise<void>;
  onBulkImport: (
    entries: Array<{
      name?: string;
      rawPhone: string;
      manualCountryCode?: string;
      region?: string;
      area?: string;
      tags?: string[];
    }>
  ) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onBulkDelete: (ids: string[]) => Promise<void>;
  onCreateRegionalGroup: (input: {
    name: string;
    region?: string;
    area?: string;
    description?: string;
    members: Array<{
      contactId?: string;
      name: string;
      rawPhone: string;
      manualCountryCode?: string;
    }>;
  }) => Promise<void>;
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  contacts,
  defaultCountryCode,
  whatsappReady,
  onDefaultCountryChange,
  onSyncContacts,
  onSaveContact,
  onBulkImport,
  onDeleteContact,
  onBulkDelete,
  onCreateRegionalGroup,
}) => {
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);

  // Add / Edit Contact Drawer Modal
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [manualCCInput, setManualCCInput] = useState('');
  const [regionInput, setRegionInput] = useState('');
  const [areaInput, setAreaInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [contactFormError, setContactFormError] = useState<string | null>(null);

  // Bulk Paste Modal
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkOverrides, setBulkOverrides] = useState<Record<number, string>>({});
  const [bulkSummary, setBulkSummary] = useState<BulkParseSummary | null>(null);
  const [bulkRegionInput, setBulkRegionInput] = useState('');
  const [bulkAreaInput, setBulkAreaInput] = useState('');
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [importingBulk, setImportingBulk] = useState(false);

  // Save Regional Group from Filtered / Selected Contacts Modal
  const [regionalModalOpen, setRegionalModalOpen] = useState(false);
  const [regionalGroupName, setRegionalGroupName] = useState('');
  const [regionalGroupRegion, setRegionalGroupRegion] = useState('');
  const [regionalGroupArea, setRegionalGroupArea] = useState('');
  const [savingRegionalGroup, setSavingRegionalGroup] = useState(false);
  const [regionalGroupError, setRegionalGroupError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<
    { mode: 'single'; contact: Contact } | { mode: 'bulk'; ids: string[] } | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const existingPhones = useMemo(
    () => new Set(contacts.map((c) => c.normalizedPhone)),
    [contacts]
  );

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const c of contacts) {
      for (const t of c.tags) s.add(t);
    }
    return Array.from(s).sort();
  }, [contacts]);

  const allRegions = useMemo(() => {
    const s = new Set<string>();
    for (const c of contacts) {
      if (c.region?.trim()) s.add(c.region.trim());
    }
    return Array.from(s).sort();
  }, [contacts]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (tagFilter && !c.tags.includes(tagFilter)) return false;
      if (regionFilter && (c.region || '').trim() !== regionFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.normalizedPhone.toLowerCase().includes(q) ||
        c.rawPhone.toLowerCase().includes(q) ||
        (c.region || '').toLowerCase().includes(q) ||
        (c.area || '').toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        c.notes.toLowerCase().includes(q)
      );
    });
  }, [contacts, search, tagFilter, regionFilter]);

  const livePreview = useMemo(() => {
    if (!phoneInput.trim()) return null;
    return normalizePhoneNumber(phoneInput, defaultCountryCode, manualCCInput || undefined);
  }, [phoneInput, defaultCountryCode, manualCCInput]);

  const openAddModal = () => {
    setEditingContact(null);
    setNameInput('');
    setPhoneInput('');
    setManualCCInput('');
    setRegionInput('');
    setAreaInput('');
    setTagsInput('');
    setNotesInput('');
    setContactFormError(null);
    setContactModalOpen(true);
  };

  const openEditModal = (c: Contact) => {
    setEditingContact(c);
    setNameInput(c.name);
    setPhoneInput(c.normalizedPhone);
    setManualCCInput(c.countryCode);
    setRegionInput(c.region || '');
    setAreaInput(c.area || '');
    setTagsInput(c.tags.join(', '));
    setNotesInput(c.notes);
    setContactFormError(null);
    setContactModalOpen(true);
  };

  const handleSaveContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactFormError(null);
    if (!livePreview?.valid) {
      setContactFormError(livePreview?.errorReason || 'Please enter a valid phone number');
      return;
    }

    setSavingContact(true);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      await onSaveContact({
        id: editingContact?.id,
        name: nameInput.trim() || livePreview.normalizedPhone,
        rawPhone: phoneInput.trim(),
        manualCountryCode: manualCCInput.trim() || undefined,
        region: regionInput.trim(),
        area: areaInput.trim(),
        tags,
        notes: notesInput.trim(),
        manuallyEdited: true,
      });
      setContactModalOpen(false);
    } catch (err) {
      setContactFormError(err instanceof Error ? err.message : 'Failed to save contact');
    } finally {
      setSavingContact(false);
    }
  };

  const handleBulkImportSubmit = async () => {
    if (!bulkSummary) return;
    const validEntries = bulkSummary.items
      .filter((item) => item.status === 'valid' || item.status === 'duplicate_existing')
      .map((item) => ({
        name: item.name || undefined,
        rawPhone: item.normalizedPhone,
        manualCountryCode: item.countryCode,
        region: bulkRegionInput.trim() || undefined,
        area: bulkAreaInput.trim() || undefined,
        tags: bulkTagInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      }));

    if (validEntries.length === 0) return;

    setImportingBulk(true);
    try {
      await onBulkImport(validEntries);
      setBulkText('');
      setBulkOverrides({});
      setBulkRegionInput('');
      setBulkAreaInput('');
      setBulkTagInput('');
      setBulkModalOpen(false);
    } finally {
      setImportingBulk(false);
    }
  };

  const regionalCandidateContacts = useMemo(() => {
    if (selectedIds.size > 0) {
      return contacts.filter((c) => selectedIds.has(c.id));
    }
    return filteredContacts;
  }, [contacts, filteredContacts, selectedIds]);

  const openSaveRegionalModal = () => {
    const inferredRegion =
      regionFilter ||
      regionalCandidateContacts.find((c) => c.region?.trim())?.region?.trim() ||
      '';
    const inferredArea =
      regionalCandidateContacts.find((c) => c.area?.trim())?.area?.trim() || '';
    const defaultName = inferredRegion
      ? inferredArea
        ? `${inferredRegion} - ${inferredArea}`
        : `${inferredRegion} Contacts`
      : 'Regional Segment';

    setRegionalGroupName(defaultName);
    setRegionalGroupRegion(inferredRegion);
    setRegionalGroupArea(inferredArea);
    setRegionalGroupError(null);
    setRegionalModalOpen(true);
  };

  const handleCreateRegionalGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegionalGroupError(null);
    if (!regionalGroupName.trim()) {
      setRegionalGroupError('Group name is required');
      return;
    }
    if (regionalCandidateContacts.length === 0) {
      setRegionalGroupError('No contacts selected or matched');
      return;
    }
    setSavingRegionalGroup(true);
    try {
      await onCreateRegionalGroup({
        name: regionalGroupName.trim(),
        region: regionalGroupRegion.trim(),
        area: regionalGroupArea.trim(),
        description: `Regional list (${regionalCandidateContacts.length} numbers)`,
        members: regionalCandidateContacts.map((c) => ({
          contactId: c.id,
          name: c.name,
          rawPhone: c.normalizedPhone,
          manualCountryCode: c.countryCode,
        })),
      });
      setRegionalModalOpen(false);
    } catch (err) {
      setRegionalGroupError(
        err instanceof Error ? err.message : 'Failed to create regional group'
      );
    } finally {
      setSavingRegionalGroup(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.mode === 'single') {
        await onDeleteContact(deleteTarget.contact.id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(deleteTarget.contact.id);
          return next;
        });
      } else {
        await onBulkDelete(deleteTarget.ids);
        setSelectedIds(new Set());
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (filteredContacts.length === 0) return;
    const allSelected = filteredContacts.every((c) => selectedIds.has(c.id));
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredContacts.map((c) => c.id)));
  };

  const handleSyncClick = async () => {
    setSyncing(true);
    try {
      await onSyncContacts();
    } finally {
      setSyncing(false);
    }
  };

  const allVisibleSelected =
    filteredContacts.length > 0 && filteredContacts.every((c) => selectedIds.has(c.id));

  return (
    <div className="flex flex-col min-h-full">
      {/* CRM Action & Filter Bar */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E242E] bg-[#0C0E12] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter name, phone, region, area, tag..."
              className="w-full rounded-md border border-[#1E242E] bg-[#151921] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {allRegions.length > 0 && (
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              aria-label="Filter by region"
              className="rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All regions</option>
              {allRegions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          )}

          {allTags.length > 0 && (
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              aria-label="Filter by tag"
              className="rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}

          <span className="text-xs text-slate-500 tabular-nums">
            {filteredContacts.length} record{filteredContacts.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {regionalCandidateContacts.length > 0 && (selectedIds.size > 0 || regionFilter || search.trim()) && (
            <button
              type="button"
              onClick={openSaveRegionalModal}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Save as Regional Group ({regionalCandidateContacts.length})
            </button>
          )}

          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() => setDeleteTarget({ mode: 'bulk', ids: Array.from(selectedIds) })}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete ({selectedIds.size})
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleSyncClick()}
            disabled={syncing}
            title={
              whatsappReady
                ? 'Sync WhatsApp contacts into local JSON store'
                : 'Pair WhatsApp first to sync contacts'
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Sync Contacts
          </button>

          <button
            type="button"
            onClick={() => setBulkModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Bulk Paste
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Contact
          </button>
        </div>
      </div>

      {/* Edge-to-Edge CRM Data Table */}
      <div className="flex-1">
        {filteredContacts.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-24 text-center">
            <UserPlus className="h-8 w-8 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">
              {contacts.length === 0 ? 'No contacts in directory' : 'No matching contacts'}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              {contacts.length === 0
                ? 'Sync your WhatsApp contacts, paste a bulk list of numbers, or add an entry manually.'
                : 'Try clearing your search query, region filter, or tag filter.'}
            </p>
            {contacts.length === 0 ? (
              <div className="mt-5 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(true)}
                  className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Paste Bulk Numbers
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
                >
                  Add Contact
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setRegionFilter('');
                  setTagFilter('');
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
                  <th className="w-10 px-5 py-2.5 font-medium">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-slate-400 hover:text-slate-100 cursor-pointer"
                      aria-label={allVisibleSelected ? 'Deselect all' : 'Select all'}
                    >
                      {allVisibleSelected ? (
                        <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 font-medium">Name</th>
                  <th className="px-4 py-2.5 font-medium">Normalized Phone</th>
                  <th className="px-4 py-2.5 font-medium">Country</th>
                  <th className="px-4 py-2.5 font-medium">Region / Area</th>
                  <th className="px-4 py-2.5 font-medium">Tags</th>
                  <th className="px-4 py-2.5 font-medium">Origin</th>
                  <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#171C24]">
                {filteredContacts.map((contact) => {
                  const checked = selectedIds.has(contact.id);
                  const regionLabel = [contact.region, contact.area].filter(Boolean).join(' · ');
                  return (
                    <tr
                      key={contact.id}
                      onClick={() => openEditModal(contact)}
                      className="hover:bg-[#141820] transition-colors cursor-pointer"
                    >
                      <td className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => toggleSelect(contact.id)}
                          className="text-slate-400 hover:text-slate-100 cursor-pointer"
                          aria-label={`Select ${contact.name}`}
                        >
                          {checked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Square className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                        {contact.name}
                        {contact.manuallyEdited && (
                          <span className="ml-2 text-[11px] font-normal text-slate-500">
                            · Edited
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-200 tabular-nums whitespace-nowrap">
                        {formatPhoneDisplay(contact.normalizedPhone, contact.countryCode)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        +{contact.countryCode}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300 max-w-[180px] truncate">
                        {regionLabel || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300 max-w-[160px] truncate">
                        {contact.tags.length > 0 ? contact.tags.map((t) => `#${t}`).join(' ') : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                        {contact.source === 'whatsapp_sync'
                          ? 'WhatsApp Sync'
                          : contact.source === 'bulk_import'
                          ? 'Bulk Import'
                          : 'Manual'}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(contact)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-[#1E242E] hover:text-slate-100 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ mode: 'single', contact })}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/10 cursor-pointer"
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

      {/* Attio-style Right Slide-Over Drawer for Add / Edit Contact */}
      {contactModalOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/65">
          <div className="w-full max-w-md h-full overflow-y-auto border-l border-[#1E242E] bg-[#101318] p-6 shadow-2xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-[#1E242E] pb-4">
                <h3 className="text-sm font-semibold text-slate-100">
                  {editingContact ? 'Edit Contact Record' : 'New Contact Record'}
                </h3>
                <button
                  type="button"
                  onClick={() => setContactModalOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                  aria-label="Close drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form
                id="contact-drawer-form"
                onSubmit={(e) => void handleSaveContactSubmit(e)}
                className="mt-5 space-y-4"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="contact-name">
                    Full Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="e.g. Priya Nair"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-300" htmlFor="contact-phone">
                      Phone Number
                    </label>
                    <input
                      id="contact-phone"
                      type="text"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="9876543210 or +447911123456"
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300" htmlFor="contact-cc">
                      Code Override
                    </label>
                    <input
                      id="contact-cc"
                      type="text"
                      inputMode="numeric"
                      value={manualCCInput}
                      onChange={(e) => setManualCCInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder={`+${defaultCountryCode}`}
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                {livePreview && (
                  <div
                    className={`rounded-md border px-3 py-2 font-mono text-xs tabular-nums ${
                      livePreview.valid
                        ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-500/5 text-rose-300'
                    }`}
                  >
                    {livePreview.valid
                      ? `${livePreview.normalizedPhone} (+${livePreview.countryCode} · ${livePreview.nationalNumber})`
                      : livePreview.errorReason}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-300" htmlFor="contact-region">
                      Region / State
                    </label>
                    <input
                      id="contact-region"
                      type="text"
                      value={regionInput}
                      onChange={(e) => setRegionInput(e.target.value)}
                      placeholder="e.g. Maharashtra"
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300" htmlFor="contact-area">
                      Area / Zone
                    </label>
                    <input
                      id="contact-area"
                      type="text"
                      value={areaInput}
                      onChange={(e) => setAreaInput(e.target.value)}
                      placeholder="e.g. Andheri West"
                      className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="contact-tags">
                    Tags (comma-separated, preserved across WhatsApp sync)
                  </label>
                  <input
                    id="contact-tags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="vip, retail, mumbai"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="contact-notes">
                    Notes
                  </label>
                  <textarea
                    id="contact-notes"
                    rows={3}
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Account context or preferences..."
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {contactFormError && <p className="text-xs text-rose-400">{contactFormError}</p>}
              </form>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-[#1E242E] pt-4 mt-6">
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="contact-drawer-form"
                disabled={savingContact}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {savingContact && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingContact ? 'Save Changes' : 'Save Contact'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Paste Modal */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-lg border border-[#1E242E] bg-[#101318] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E242E] pb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Bulk Paste & Normalize Contacts
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Right-to-left country detection preserves explicit international numbers and applies your default country only when missing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <BulkPastePanel
                defaultCountryCode={defaultCountryCode}
                onDefaultCountryChange={onDefaultCountryChange}
                existingPhones={existingPhones}
                value={bulkText}
                onChange={setBulkText}
                manualOverrides={bulkOverrides}
                onManualOverridesChange={setBulkOverrides}
                onSummaryChange={setBulkSummary}
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="bulk-region">
                    Region / State (optional)
                  </label>
                  <input
                    id="bulk-region"
                    type="text"
                    value={bulkRegionInput}
                    onChange={(e) => setBulkRegionInput(e.target.value)}
                    placeholder="e.g. Maharashtra"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="bulk-area">
                    Area / Zone (optional)
                  </label>
                  <input
                    id="bulk-area"
                    type="text"
                    value={bulkAreaInput}
                    onChange={(e) => setBulkAreaInput(e.target.value)}
                    placeholder="e.g. South Zone"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="bulk-tags">
                    Tags (optional)
                  </label>
                  <input
                    id="bulk-tags"
                    type="text"
                    value={bulkTagInput}
                    onChange={(e) => setBulkTagInput(e.target.value)}
                    placeholder="e.g. newsletter, q4-leads"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#1E242E] pt-4">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    importingBulk ||
                    !bulkSummary ||
                    bulkSummary.validCount + bulkSummary.duplicateExistingCount === 0
                  }
                  onClick={() => void handleBulkImportSubmit()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {importingBulk && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Import {bulkSummary ? bulkSummary.validCount + bulkSummary.duplicateExistingCount : 0} Numbers
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Save Filtered / Selected Contacts as Regional Group Modal */}
      {regionalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#1E242E] bg-[#101318] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E242E] pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Save as Regional Number Group
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRegionalModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateRegionalGroupSubmit(e)}
              className="mt-4 space-y-4"
            >
              <p className="text-xs text-slate-400">
                Creates an editable regional broadcast group with{' '}
                <span className="font-mono text-slate-200">{regionalCandidateContacts.length}</span>{' '}
                {selectedIds.size > 0 ? 'selected' : 'filtered'} contacts.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="reg-grp-name">
                  Group Name
                </label>
                <input
                  id="reg-grp-name"
                  type="text"
                  required
                  value={regionalGroupName}
                  onChange={(e) => setRegionalGroupName(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="reg-grp-region">
                    Region / State
                  </label>
                  <input
                    id="reg-grp-region"
                    type="text"
                    value={regionalGroupRegion}
                    onChange={(e) => setRegionalGroupRegion(e.target.value)}
                    placeholder="e.g. Maharashtra"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="reg-grp-area">
                    Area / Zone
                  </label>
                  <input
                    id="reg-grp-area"
                    type="text"
                    value={regionalGroupArea}
                    onChange={(e) => setRegionalGroupArea(e.target.value)}
                    placeholder="e.g. Andheri West"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {regionalGroupError && <p className="text-xs text-rose-400">{regionalGroupError}</p>}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setRegionalModalOpen(false)}
                  className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRegionalGroup}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {savingRegionalGroup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create Regional Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.mode === 'bulk'
            ? `Delete ${deleteTarget.ids.length} Contacts?`
            : `Delete ${deleteTarget?.contact.name}?`
        }
        description={
          deleteTarget?.mode === 'bulk'
            ? 'Selected contacts will be permanently removed from your local JSON directory.'
            : `This removes ${deleteTarget?.contact.normalizedPhone} from your local contacts list.`
        }
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
