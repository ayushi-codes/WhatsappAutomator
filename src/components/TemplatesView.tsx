import React, { useMemo, useState } from 'react';
import { Edit3, FileText, Loader2, Plus, Search, Send, Trash2, X } from 'lucide-react';
import type { MessageTemplate } from '../../shared/types.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface TemplatesViewProps {
  templates: MessageTemplate[];
  onSaveTemplate: (input: {
    id?: string;
    name: string;
    category?: string;
    body: string;
  }) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onUseTemplate?: (template: MessageTemplate) => void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  templates,
  onSaveTemplate,
  onDeleteTemplate,
  onUseTemplate,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(templates[0]?.id || null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MessageTemplate | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('General');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MessageTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.body.toLowerCase().includes(q)
    );
  }, [templates, search]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedId) || templates[0] || null,
    [templates, selectedId]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCategory('General');
    setBody('');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (tpl: MessageTemplate) => {
    setEditing(tpl);
    setName(tpl.name);
    setCategory(tpl.category);
    setBody(tpl.body);
    setError(null);
    setModalOpen(true);
  };

  const insertToken = (token: string) => {
    setBody((prev) => (prev ? `${prev} ${token}` : token));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Template name is required');
      return;
    }
    if (!body.trim()) {
      setError('Message body is required');
      return;
    }

    setSaving(true);
    try {
      await onSaveTemplate({
        id: editing?.id,
        name: name.trim(),
        category: category.trim() || 'General',
        body,
      });
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteTemplate(deleteTarget.id);
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col md:flex-row min-h-full">
      {/* Left Pane: Template Directory */}
      <div className="w-full md:w-80 shrink-0 border-b md:border-b-0 md:border-r border-[#1E242E] bg-[#0E1116] flex flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-[#1E242E] px-4 py-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates..."
              className="w-full rounded-md border border-[#1E242E] bg-[#151921] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#171C24]">
          {filteredTemplates.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              No templates found.
            </div>
          ) : (
            filteredTemplates.map((tpl) => {
              const active = selectedTemplate?.id === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedId(tpl.id)}
                  className={`flex w-full items-start justify-between px-4 py-3 text-left transition-colors cursor-pointer ${
                    active ? 'bg-[#181E28] text-slate-100' : 'text-slate-300 hover:bg-[#131820]'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate text-xs font-medium">{tpl.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{tpl.category}</div>
                  </div>
                  {tpl.variables.length > 0 && (
                    <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                      {tpl.variables.length} var{tpl.variables.length === 1 ? '' : 's'}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Pane: Template Detail & Sample Preview */}
      <div className="flex-1 min-w-0 flex flex-col">
        {!selectedTemplate ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
            <FileText className="h-8 w-8 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-100">No template selected</h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Create reusable WhatsApp message templates with dynamic {'{{name}}'} and {'{{phone}}'} placeholders.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
            >
              Create Template
            </button>
          </div>
        ) : (
          <div className="p-6 space-y-6 max-w-3xl">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E242E] pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">{selectedTemplate.name}</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Category: {selectedTemplate.category}
                  {selectedTemplate.variables.length > 0 && (
                    <> · Variables: {selectedTemplate.variables.map((v) => `{{${v}}}`).join(', ')}</>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onUseTemplate && (
                  <button
                    type="button"
                    onClick={() => onUseTemplate(selectedTemplate)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Use in Composer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(selectedTemplate)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#1E242E] bg-[#151921] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1A202B] cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedTemplate)}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-400 mb-2">Template Body</div>
              <pre className="whitespace-pre-wrap rounded-md border border-[#1E242E] bg-[#0F1217] p-4 font-sans text-sm text-slate-100 leading-relaxed">
                {selectedTemplate.body}
              </pre>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-400 mb-2">
                Rendered Sample (Aarav Mehta · +919876543210)
              </div>
              <div className="rounded-md border border-[#1E242E] bg-[#090B0E] p-4 text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                {selectedTemplate.body
                  .replace(/\{\{\s*name\s*\}\}/gi, 'Aarav Mehta')
                  .replace(/\{\{\s*phone\s*\}\}/gi, '+919876543210')}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Template Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xl rounded-lg border border-[#1E242E] bg-[#101318] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E242E] pb-3">
              <h3 className="text-sm font-semibold text-slate-100">
                {editing ? 'Edit Template' : 'New Template'}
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

            <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="tpl-name">
                    Template Name
                  </label>
                  <input
                    id="tpl-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Payment Reminder"
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300" htmlFor="tpl-cat">
                    Category
                  </label>
                  <input
                    id="tpl-cat"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="General, Reminders, Updates..."
                    className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-300" htmlFor="tpl-body">
                    Message Body
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => insertToken('{{name}}')}
                      className="rounded border border-[#1E242E] bg-[#151921] px-2 py-0.5 font-mono text-[11px] text-emerald-300 hover:bg-[#1A202B] cursor-pointer"
                    >
                      + {'{{name}}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => insertToken('{{phone}}')}
                      className="rounded border border-[#1E242E] bg-[#151921] px-2 py-0.5 font-mono text-[11px] text-emerald-300 hover:bg-[#1A202B] cursor-pointer"
                    >
                      + {'{{phone}}'}
                    </button>
                  </div>
                </div>
                <textarea
                  id="tpl-body"
                  rows={5}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Hi {{name}}, ..."
                  className="mt-1.5 w-full rounded-md border border-[#1E242E] bg-[#0C0E12] px-3 py-2 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none leading-relaxed"
                />
              </div>

              {error && <p className="text-xs text-rose-400">{error}</p>}

              <div className="flex items-center justify-end gap-2.5 pt-2">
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
                  {editing ? 'Save Changes' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete Template "${deleteTarget?.name}"?`}
        description="This template will be removed from your library."
        confirmLabel="Delete Template"
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
