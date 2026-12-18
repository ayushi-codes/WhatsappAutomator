import React, { useMemo, useState } from 'react';
import {
  Edit3,
  FolderPlus,
  Loader2,
  MapPin,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatPhoneDisplay, normalizePhoneNumber } from '../../shared/phone.ts';
import type {
  BulkParseSummary,
  Contact,
  ContactGroup,
  GroupMember,
  SyncedWhatsAppGroup,
} from '../../shared/types.ts';
import { BulkPastePanel } from './BulkPastePanel.tsx';
import { ConfirmModal } from './ConfirmModal.tsx';

interface GroupsViewProps {
  groups: ContactGroup[];
  whatsappGroups: SyncedWhatsAppGroup[];
  contacts: Contact[];
  defaultCountryCode: string;
  whatsappReady: boolean;
  onDefaultCountryChange: (dialCode: string, iso: string) => void;
  onSyncWhatsAppGroups: () => Promise<void>;
  onSaveWhatsAppGroupAsRegional: (
    groupId: string,
    options: { name: string; region: string; area: string }
  ) => Promise<ContactGroup>;
  onUseWhatsAppGroupInComposer: (groupId: string) => void;
  onUseRegionalGroupInComposer: (groupId: string) => void;
  onSaveGroup: (input: {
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
  }) => Promise<ContactGroup>;
  onSaveMember: (
    groupId: string,
    member: {
      memberId?: string;
      contactId?: string;
      name: string;
      rawPhone: string;
      manualCountryCode?: string;
    }
  ) => Promise<ContactGroup>;
  onRemoveMember: (groupId: string, memberId: string) => Promise<ContactGroup>;
  onDeleteGroup: (id: string) => Promise<void>;
}

export const GroupsView: React.FC<GroupsViewProps> = ({
  groups,
  whatsappGroups,
  contacts,
  defaultCountryCode,
  whatsappReady,
  onDefaultCountryChange,
  onSyncWhatsAppGroups,
  onSaveWhatsAppGroupAsRegional,
  onUseWhatsAppGroupInComposer,
  onUseRegionalGroupInComposer,
  onSaveGroup,
  onSaveMember,
  onRemoveMember,
  onDeleteGroup,
}) => {
  const [directoryTab, setDirectoryTab] = useState<'whatsapp' | 'regional'>(
    whatsappGroups.length > 0 ? 'whatsapp' : 'regional'
  );
  const [groupSearch, setGroupSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('');
  const [selectedRegionalId, setSelectedRegionalId] = useState<string | null>(groups[0]?.id || null);
  const [selectedWaGroupId, setSelectedWaGroupId] = useState<string | null>(
    whatsappGroups[0]?.id || null
  );
  const [syncingWaGroups, setSyncingWaGroups] = useState(false);

  // Import WhatsApp Group to Regional Group Modal
  const [importModalWaGroup, setImportModalWaGroup] = useState<SyncedWhatsAppGroup | null>(null);
  const [importName, setImportName] = useState('');
  const [importRegion, setImportRegion] = useState('');
  const [importArea, setImportArea] = useState('');
  const [importingToRegional, setImportingToRegional] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Create / Rename Regional Group Modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ContactGroup | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupRegion, setGroupRegion] = useState('');
  const [groupArea, setGroupArea] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  // Editable Group Members Modal
  const [membersModalGroupId, setMembersModalGroupId] = useState<string | null>(null);
  const [memberMode, setMemberMode] = useState<'single' | 'contact' | 'bulk'>('single');
  const [editingMember, setEditingMember] = useState<GroupMember | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberManualCC, setMemberManualCC] = useState('');
  const [selectedContactId, setSelectedContactId] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [bulkOverrides, setBulkOverrides] = useState<Record<number, string>>({});
  const [bulkSummary, setBulkSummary] = useState<BulkParseSummary | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ContactGroup | null>(null);
  const [deletingGroup, setDeletingGroup] = useState(false);

  const contactsByPhone = useMemo(
    () => new Map(contacts.map((c) => [c.normalizedPhone, c])),
    [contacts]
  );

  const allRegions = useMemo(() => {
    const s = new Set<string>();
    for (const g of groups) {
      if (g.region?.trim()) s.add(g.region.trim());
    }
    return Array.from(s).sort();
  }, [groups]);

  const filteredRegionalGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    return groups.filter((g) => {
      if (regionFilter && (g.region || '').trim() !== regionFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        (g.region || '').toLowerCase().includes(q) ||
        (g.area || '').toLowerCase().includes(q)
      );
    });
  }, [groups, groupSearch, regionFilter]);

  const filteredWaGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return whatsappGroups;
    return whatsappGroups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q)
    );
  }, [whatsappGroups, groupSearch]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedRegionalId) || groups[0] || null,
    [groups, selectedRegionalId]
  );

  const selectedWaGroup = useMemo(
    () => whatsappGroups.find((g) => g.id === selectedWaGroupId) || whatsappGroups[0] || null,
    [whatsappGroups, selectedWaGroupId]
  );

  const modalGroup = useMemo(
    () => groups.find((g) => g.id === membersModalGroupId) || null,
    [groups, membersModalGroupId]
  );

  const modalGroupPhoneSet = useMemo(
    () => new Set((modalGroup?.members || []).map((m) => m.normalizedPhone)),
    [modalGroup]
  );

  const memberPreview = useMemo(() => {
    if (!memberPhone.trim()) return null;
    return normalizePhoneNumber(memberPhone, defaultCountryCode, memberManualCC || undefined);
  }, [memberPhone, defaultCountryCode, memberManualCC]);

  const handleSyncWaGroups = async () => {
    setSyncingWaGroups(true);
    try {
      await onSyncWhatsAppGroups();
    } finally {
      setSyncingWaGroups(false);
    }
  };

  const openImportToRegional = (waGroup: SyncedWhatsAppGroup) => {
    setImportModalWaGroup(waGroup);
    setImportName(`${waGroup.name} (Regional)`);
    setImportRegion('');
    setImportArea('');
    setImportError(null);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importModalWaGroup) return;
    if (!importName.trim()) {
      setImportError('Group name is required');
      return;
    }
    setImportingToRegional(true);
    setImportError(null);
    try {
      const created = await onSaveWhatsAppGroupAsRegional(importModalWaGroup.id, {
        name: importName.trim(),
        region: importRegion.trim(),
        area: importArea.trim(),
      });
      setImportModalWaGroup(null);
      setDirectoryTab('regional');
      setSelectedRegionalId(created.id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to save regional group');
    } finally {
      setImportingToRegional(false);
    }
  };

  const openCreateGroup = () => {
    setEditingGroup(null);
    setGroupName('');
    setGroupRegion(regionFilter || '');
    setGroupArea('');
    setGroupDesc('');
    setGroupError(null);
    setGroupModalOpen(true);
  };

  const openEditGroup = (g: ContactGroup) => {
    setEditingGroup(g);
    setGroupName(g.name);
    setGroupRegion(g.region || '');
    setGroupArea(g.area || '');
    setGroupDesc(g.description);
    setGroupError(null);
    setGroupModalOpen(true);
  };

  const handleSaveGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupError(null);
    if (!groupName.trim()) {
      setGroupError('Group name is required');
      return;
    }

    setSavingGroup(true);
    try {
      const saved = await onSaveGroup({
        id: editingGroup?.id,
        name: groupName.trim(),
        region: groupRegion.trim(),
        area: groupArea.trim(),
        description: groupDesc.trim(),
      });
      setDirectoryTab('regional');
      setSelectedRegionalId(saved.id);
      setGroupModalOpen(false);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Failed to save group');
    } finally {
      setSavingGroup(false);
    }
  };

  const openMembersModal = (g: ContactGroup, initialTab: 'single' | 'contact' | 'bulk' = 'single') => {
    setMembersModalGroupId(g.id);
    setMemberMode(initialTab);
    setEditingMember(null);
    setMemberName('');
    setMemberPhone('');
    setMemberManualCC('');
    setSelectedContactId('');
    setBulkText('');
    setBulkOverrides({});
    setMemberError(null);
  };

  const startEditMember = (g: ContactGroup, m: GroupMember) => {
    setMembersModalGroupId(g.id);
    setMemberMode('single');
    setEditingMember(m);
    setMemberName(m.name);
    setMemberPhone(m.normalizedPhone);
    setMemberManualCC(m.countryCode);
    setMemberError(null);
  };

  const cancelEditMember = () => {
    setEditingMember(null);
    setMemberName('');
    setMemberPhone('');
    setMemberManualCC('');
    setMemberError(null);
  };

  const handleSaveMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalGroup) return;
    setMemberError(null);

    if (memberMode === 'contact') {
      const chosen = contacts.find((c) => c.id === selectedContactId);
      if (!chosen) {
        setMemberError('Select a contact first');
        return;
      }
      setMemberBusy(true);
      try {
        await onSaveMember(modalGroup.id, {
          contactId: chosen.id,
          name: chosen.name,
          rawPhone: chosen.normalizedPhone,
          manualCountryCode: chosen.countryCode,
        });
        setSelectedContactId('');
      } catch (err) {
        setMemberError(err instanceof Error ? err.message : 'Failed to add contact');
      } finally {
        setMemberBusy(false);
      }
      return;
    }

    if (!memberPreview?.valid) {
      setMemberError(memberPreview?.errorReason || 'Enter a valid phone number');
      return;
    }

    setMemberBusy(true);
    try {
      await onSaveMember(modalGroup.id, {
        memberId: editingMember?.id,
        name: memberName.trim() || memberPreview.normalizedPhone,
        rawPhone: memberPhone.trim(),
        manualCountryCode: memberManualCC.trim() || undefined,
      });
      cancelEditMember();
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Failed to save member');
    } finally {
      setMemberBusy(false);
    }
  };

  const handleBulkAddMembers = async () => {
    if (!modalGroup || !bulkSummary) return;
    const valid = bulkSummary.items.filter((i) => i.status === 'valid');
    if (valid.length === 0) return;

    setMemberBusy(true);
    setMemberError(null);
    try {
      const mergedMembers = [
        ...modalGroup.members.map((m) => ({
          id: m.id,
          contactId: m.contactId,
          name: m.name,
          rawPhone: m.normalizedPhone,
          manualCountryCode: m.countryCode,
        })),
        ...valid.map((v) => ({
          name: v.name || v.normalizedPhone,
          rawPhone: v.normalizedPhone,
          manualCountryCode: v.countryCode,
        })),
      ];
      await onSaveGroup({
        id: modalGroup.id,
        name: modalGroup.name,
        region: modalGroup.region,
        area: modalGroup.area,
        description: modalGroup.description,
        members: mergedMembers,
      });
      setBulkText('');
      setBulkOverrides({});
      setMemberMode('single');
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Bulk add failed');
    } finally {
      setMemberBusy(false);
    }
  };

  const handleRemoveMemberClick = async (groupId: string, memberId: string) => {
    setMemberBusy(true);
    try {
      await onRemoveMember(groupId, memberId);
      if (editingMember?.id === memberId) cancelEditMember();
    } finally {
      setMemberBusy(false);
    }
  };

  const handleConfirmDeleteGroup = async () => {
    if (!deleteTarget) return;
    setDeletingGroup(true);
    try {
      await onDeleteGroup(deleteTarget.id);
      if (membersModalGroupId === deleteTarget.id) setMembersModalGroupId(null);
      if (selectedRegionalId === deleteTarget.id) setSelectedRegionalId(null);
      setDeleteTarget(null);
    } finally {
      setDeletingGroup(false);
    }
  };

  return (
    <div className="flex flex-col md:flex-row min-h-full">
      {/* Left Pane: Dual Group Index (Synced WhatsApp Groups + Regional Number Groups) */}
      <div className="w-full md:w-80 shrink-0 border-b md:border-b-0 md:border-r border-[#1E242E] bg-[#0E1116] flex flex-col">
        <div className="border-b border-[#1E242E] p-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-1 rounded-md border border-[#1E242E] bg-[#0C0E12] p-0.5">
            <button
              type="button"
              onClick={() => setDirectoryTab('whatsapp')}
              className={`inline-flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium cursor-pointer ${
                directoryTab === 'whatsapp'
                  ? 'bg-[#1D2430] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5 text-emerald-400" />
              WA Groups ({whatsappGroups.length})
            </button>
            <button
              type="button"
              onClick={() => setDirectoryTab('regional')}
              className={`inline-flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs font-medium cursor-pointer ${
                directoryTab === 'regional'
                  ? 'bg-[#1D2430] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 text-sky-400" />
              Regional ({groups.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder={
                  directoryTab === 'whatsapp' ? 'Search WhatsApp groups...' : 'Search regional groups...'
                }
                className="w-full rounded-md border border-[#1E242E] bg-[#151921] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {directoryTab === 'whatsapp' ? (
              <button
                type="button"
                disabled={syncingWaGroups}
                onClick={() => void handleSyncWaGroups()}
                title={
                  whatsappReady
                    ? 'Sync joined WhatsApp group chats'
                    : 'Connect WhatsApp session first to sync your groups'
                }
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {syncingWaGroups ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sync
              </button>
            ) : (
              <button
                type="button"
                onClick={openCreateGroup}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New
              </button>
            )}
          </div>

          {directoryTab === 'regional' && allRegions.length > 0 && (
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              aria-label="Filter regional groups"
              className="w-full rounded-md border border-[#1E242E] bg-[#151921] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="">All regions</option>
              {allRegions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Left Index Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#171C24]">
          {directoryTab === 'whatsapp' ? (
            filteredWaGroups.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 space-y-2">
                <p>
                  {whatsappGroups.length === 0
                    ? 'No synced WhatsApp groups yet.'
                    : 'No matching WhatsApp groups.'}
                </p>
                {whatsappGroups.length === 0 && (
                  <p className="text-[11px] text-slate-500">
                    {whatsappReady
                      ? 'Click Sync above to import the WhatsApp groups you belong to.'
                      : 'Pair your WhatsApp account in Session, then click Sync.'}
                  </p>
                )}
              </div>
            ) : (
              filteredWaGroups.map((wg) => {
                const active = selectedWaGroup?.id === wg.id;
                return (
                  <button
                    key={wg.id}
                    type="button"
                    onClick={() => setSelectedWaGroupId(wg.id)}
                    className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors cursor-pointer ${
                      active ? 'bg-[#181E28] text-slate-100' : 'text-slate-300 hover:bg-[#131820]'
                    }`}
                  >
                    <div className="min-w-0 pr-3">
                      <div className="truncate text-xs font-medium">{wg.name}</div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {wg.isReadOnly ? 'Admin-only announcements' : 'Direct WhatsApp group chat'}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                      {wg.participantCount}
                    </span>
                  </button>
                );
              })
            )
          ) : filteredRegionalGroups.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              {groups.length === 0 ? 'No regional groups created yet.' : 'No matching regional groups.'}
            </div>
          ) : (
            filteredRegionalGroups.map((g) => {
              const active = selectedGroup?.id === g.id;
              const locLabel = [g.region, g.area].filter(Boolean).join(' · ');
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedRegionalId(g.id)}
                  className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-[#181E28] text-slate-100' : 'text-slate-300 hover:bg-[#131820]'
                  }`}
                >
                  <div className="min-w-0 pr-3">
                    <div className="truncate text-xs font-medium">{g.name}</div>
                    {(locLabel || g.description) && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {locLabel || g.description}
                      </div>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                    {g.members.length}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Pane: Detail Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {directoryTab === 'whatsapp' ? (
          !selectedWaGroup ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
              <MessageSquareText className="h-8 w-8 text-slate-600" />
              <h3 className="mt-3 text-sm font-semibold text-slate-100">
                No WhatsApp group synced yet
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-400 leading-relaxed">
                Sync your joined WhatsApp groups to send bulk announcements directly inside group chats, or extract their members into regional number groups.
              </p>
              <button
                type="button"
                disabled={syncingWaGroups}
                onClick={() => void handleSyncWaGroups()}
                className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                {syncingWaGroups ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sync WhatsApp Groups
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E242E] px-6 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <h2 className="truncate text-base font-semibold text-slate-100">
                      {selectedWaGroup.name}
                    </h2>
                    {selectedWaGroup.isReadOnly && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Admins only
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                    {selectedWaGroup.participantCount} members ·{' '}
                    <span className="font-mono text-slate-500">{selectedWaGroup.id}</span>
                  </p>
                  {selectedWaGroup.description && (
                    <p className="mt-1 text-xs text-slate-500 max-w-2xl line-clamp-2">
                      {selectedWaGroup.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onUseWhatsAppGroupInComposer(selectedWaGroup.id)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Message Group
                  </button>
                  <button
                    type="button"
                    onClick={() => openImportToRegional(selectedWaGroup)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer whitespace-nowrap"
                  >
                    <MapPin className="h-3.5 w-3.5 text-sky-400" />
                    Save as Regional Group
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="border-b border-[#1E242E] bg-[#101318] text-slate-400">
                    <tr>
                      <th className="px-6 py-2.5 font-medium">Participant</th>
                      <th className="px-4 py-2.5 font-medium">Normalized Phone</th>
                      <th className="px-4 py-2.5 font-medium">Country</th>
                      <th className="px-4 py-2.5 font-medium">Region / Area</th>
                      <th className="px-6 py-2.5 text-right font-medium">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#171C24]">
                    {selectedWaGroup.participants.map((p) => {
                      const matched = contactsByPhone.get(p.normalizedPhone);
                      const loc = matched
                        ? [matched.region, matched.area].filter(Boolean).join(' · ')
                        : '';
                      return (
                        <tr key={p.whatsappId} className="hover:bg-[#141820]">
                          <td className="px-6 py-2.5 font-medium text-slate-100">
                            {matched ? matched.name : p.normalizedPhone}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-200 tabular-nums">
                            {formatPhoneDisplay(p.normalizedPhone, p.countryCode)}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums">
                            +{p.countryCode}
                          </td>
                          <td className="px-4 py-2.5 text-slate-400">{loc || '—'}</td>
                          <td className="px-6 py-2.5 text-right text-slate-400">
                            {p.isAdmin ? (
                              <span className="text-emerald-400 font-medium">Admin</span>
                            ) : (
                              'Member'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : !selectedGroup ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
            <Users className="h-8 w-8 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">No regional group selected</h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Create a regional or area number group to manage individual numbers and target bulk sends by location.
            </p>
            <button
              type="button"
              onClick={openCreateGroup}
              className="mt-5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
            >
              Create Regional Group
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E242E] px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">{selectedGroup.name}</h2>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  {selectedGroup.members.length} member{selectedGroup.members.length === 1 ? '' : 's'}
                  {(selectedGroup.region || selectedGroup.area) &&
                    ` · ${[selectedGroup.region, selectedGroup.area].filter(Boolean).join(' / ')}`}
                  {selectedGroup.description ? ` · ${selectedGroup.description}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onUseRegionalGroupInComposer(selectedGroup.id)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send to Group
                </button>
                <button
                  type="button"
                  onClick={() => openMembersModal(selectedGroup, 'single')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Edit Members
                </button>
                <button
                  type="button"
                  onClick={() => openEditGroup(selectedGroup)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit Group
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedGroup)}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>

            {selectedGroup.members.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
                <p className="text-xs text-slate-400">This regional group has no members yet.</p>
                <button
                  type="button"
                  onClick={() => openMembersModal(selectedGroup, 'bulk')}
                  className="mt-3 rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Add or Paste Members
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="border-b border-[#1E242E] bg-[#101318] text-slate-400">
                    <tr>
                      <th className="px-6 py-2.5 font-medium">Member Name</th>
                      <th className="px-4 py-2.5 font-medium">Normalized Phone</th>
                      <th className="px-4 py-2.5 font-medium">Country Code</th>
                      <th className="px-6 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#171C24]">
                    {selectedGroup.members.map((member) => (
                      <tr key={member.id} className="hover:bg-[#141820]">
                        <td className="px-6 py-2.5 font-medium text-slate-100">{member.name}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-200 tabular-nums">
                          {formatPhoneDisplay(member.normalizedPhone, member.countryCode)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums">
                          +{member.countryCode}
                        </td>
                        <td className="px-6 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditMember(selectedGroup, member)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-[#1E242E] hover:text-slate-100 cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={memberBusy}
                              onClick={() => void handleRemoveMemberClick(selectedGroup.id, member.id)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Save WhatsApp Group as Editable Regional Group Modal */}
      {importModalWaGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#1E242E] bg-[#101318] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E242E] pb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Save Participants as Regional Group
              </h3>
              <button
                type="button"
                onClick={() => setImportModalWaGroup(null)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleImportSubmit(e)} className="mt-4 space-y-4">
              <p className="text-xs text-slate-400">
                Copies all {importModalWaGroup.participants.length} normalized member numbers from{' '}
                <span className="text-slate-200">{importModalWaGroup.name}</span> into a regional number group you can edit independently.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="imp-name">
                  Regional Group Name
                </label>
                <input
                  id="imp-name"
                  type="text"
                  required
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="imp-region">
                    Region / State
                  </label>
                  <input
                    id="imp-region"
                    type="text"
                    value={importRegion}
                    onChange={(e) => setImportRegion(e.target.value)}
                    placeholder="e.g. Karnataka"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="imp-area">
                    Area / Zone
                  </label>
                  <input
                    id="imp-area"
                    type="text"
                    value={importArea}
                    onChange={(e) => setImportArea(e.target.value)}
                    placeholder="e.g. Indiranagar"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {importError && <p className="text-xs text-rose-400">{importError}</p>}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setImportModalWaGroup(null)}
                  className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={importingToRegional}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {importingToRegional && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Regional Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create / Edit Regional Group Modal */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#1E242E] bg-[#101318] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E242E] pb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                {editingGroup ? 'Edit Regional Group' : 'Create Regional Group'}
              </h3>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveGroupSubmit(e)} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="group-name">
                  Group Name
                </label>
                <input
                  id="group-name"
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Mumbai West Dealers"
                  className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="group-region">
                    Region / State
                  </label>
                  <input
                    id="group-region"
                    type="text"
                    value={groupRegion}
                    onChange={(e) => setGroupRegion(e.target.value)}
                    placeholder="e.g. Maharashtra"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="group-area">
                    Area / Zone
                  </label>
                  <input
                    id="group-area"
                    type="text"
                    value={groupArea}
                    onChange={(e) => setGroupArea(e.target.value)}
                    placeholder="e.g. Andheri West"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300" htmlFor="group-desc">
                  Description (optional)
                </label>
                <textarea
                  id="group-desc"
                  rows={2}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Regional segment notes..."
                  className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {groupError && <p className="text-xs text-rose-400">{groupError}</p>}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(false)}
                  className="rounded-md border border-[#1E242E] bg-[#151921] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGroup}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                >
                  {savingGroup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {editingGroup ? 'Save Changes' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Editable Group Members Modal */}
      {modalGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-lg border border-[#1E242E] bg-[#101318] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#1E242E] pb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  {modalGroup.name} · Edit Members ({modalGroup.members.length})
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Add, edit, bulk paste, or remove individual numbers inside this regional group.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMembersModalGroupId(null)}
                className="rounded p-1 text-slate-400 hover:bg-[#1A202B] hover:text-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#1E242E] bg-[#0C0E12] p-1 w-fit">
                {(
                  [
                    ['single', editingMember ? 'Editing Member' : 'Add / Edit Number'],
                    ['contact', 'Pick Saved Contact'],
                    ['bulk', 'Bulk Paste'],
                  ] as const
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setMemberMode(tab);
                      if (tab !== 'single') cancelEditMember();
                    }}
                    className={`rounded px-3 py-1 text-xs font-medium cursor-pointer ${
                      memberMode === tab
                        ? 'bg-[#1A202B] text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {memberMode === 'single' && (
                <form
                  onSubmit={(e) => void handleSaveMemberSubmit(e)}
                  className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <label className="block text-xs text-slate-400" htmlFor="member-name">
                        Member Name
                      </label>
                      <input
                        id="member-name"
                        type="text"
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        placeholder="Optional name"
                        className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-xs text-slate-400" htmlFor="member-phone">
                        Phone Number
                      </label>
                      <input
                        id="member-phone"
                        type="text"
                        required
                        value={memberPhone}
                        onChange={(e) => setMemberPhone(e.target.value)}
                        placeholder="9876543210 or +14155550100"
                        className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs text-slate-400" htmlFor="member-cc">
                        Country Code
                      </label>
                      <input
                        id="member-cc"
                        type="text"
                        inputMode="numeric"
                        value={memberManualCC}
                        onChange={(e) => setMemberManualCC(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder={`+${defaultCountryCode}`}
                        className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-end">
                      <button
                        type="submit"
                        disabled={memberBusy}
                        className="w-full inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                      >
                        {memberBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        {editingMember ? 'Update' : 'Add'}
                      </button>
                    </div>
                  </div>

                  {editingMember && (
                    <div className="flex items-center justify-between text-xs text-amber-300">
                      <span>Editing {editingMember.normalizedPhone}</span>
                      <button
                        type="button"
                        onClick={cancelEditMember}
                        className="underline hover:text-amber-200 cursor-pointer"
                      >
                        Cancel edit
                      </button>
                    </div>
                  )}

                  {memberPreview && (
                    <p
                      className={`text-xs font-mono tabular-nums ${
                        memberPreview.valid ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {memberPreview.valid
                        ? `Normalized: ${memberPreview.normalizedPhone}`
                        : memberPreview.errorReason}
                    </p>
                  )}

                  {memberError && <p className="text-xs text-rose-400">{memberError}</p>}
                </form>
              )}

              {memberMode === 'contact' && (
                <form
                  onSubmit={(e) => void handleSaveMemberSubmit(e)}
                  className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-4 flex flex-wrap items-end gap-3"
                >
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs text-slate-400" htmlFor="pick-contact">
                      Select Saved Contact
                    </label>
                    <select
                      id="pick-contact"
                      value={selectedContactId}
                      onChange={(e) => setSelectedContactId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">Choose a contact...</option>
                      {contacts
                        .filter((c) => !modalGroupPhoneSet.has(c.normalizedPhone))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.normalizedPhone}
                            {c.region ? ` · ${c.region}` : ''})
                          </option>
                        ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={memberBusy || !selectedContactId}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                  >
                    {memberBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Add to Group
                  </button>
                  {memberError && <p className="w-full text-xs text-rose-400">{memberError}</p>}
                </form>
              )}

              {memberMode === 'bulk' && (
                <div className="rounded-md border border-[#1E242E] bg-[#0C0E12] p-4 space-y-3">
                  <BulkPastePanel
                    defaultCountryCode={defaultCountryCode}
                    onDefaultCountryChange={onDefaultCountryChange}
                    existingPhones={modalGroupPhoneSet}
                    value={bulkText}
                    onChange={setBulkText}
                    manualOverrides={bulkOverrides}
                    onManualOverridesChange={setBulkOverrides}
                    onSummaryChange={setBulkSummary}
                  />
                  {memberError && <p className="text-xs text-rose-400">{memberError}</p>}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={memberBusy || !bulkSummary || bulkSummary.validCount === 0}
                      onClick={() => void handleBulkAddMembers()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                    >
                      {memberBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Add {bulkSummary?.validCount || 0} Valid Numbers
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-hidden rounded-md border border-[#1E242E] bg-[#0C0E12]">
                {modalGroup.members.length === 0 ? (
                  <p className="px-4 py-8 text-center text-xs text-slate-500">
                    No members in this group yet.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#1E242E] bg-[#151921] text-slate-400">
                      <tr>
                        <th className="px-4 py-2 font-medium">Name</th>
                        <th className="px-4 py-2 font-medium">Normalized Phone</th>
                        <th className="px-4 py-2 font-medium">Country</th>
                        <th className="px-4 py-2 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#171C24]">
                      {modalGroup.members.map((member) => (
                        <tr key={member.id} className="hover:bg-[#141820]">
                          <td className="px-4 py-2 font-medium text-slate-100">{member.name}</td>
                          <td className="px-4 py-2 font-mono text-slate-200 tabular-nums">
                            {formatPhoneDisplay(member.normalizedPhone, member.countryCode)}
                          </td>
                          <td className="px-4 py-2 font-mono text-slate-400 tabular-nums">
                            +{member.countryCode}
                          </td>
                          <td className="px-4 py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEditMember(modalGroup, member)}
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-[#1E242E] cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={memberBusy}
                                onClick={() => void handleRemoveMemberClick(modalGroup.id, member.id)}
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-rose-400 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end border-t border-[#1E242E] pt-4">
              <button
                type="button"
                onClick={() => setMembersModalGroupId(null)}
                className="rounded-md border border-[#1E242E] bg-[#151921] px-4 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete Group "${deleteTarget?.name}"?`}
        description="This removes the regional group and its member list. Saved contacts in your directory remain untouched."
        confirmLabel="Delete Group"
        loading={deletingGroup}
        onConfirm={() => void handleConfirmDeleteGroup()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
