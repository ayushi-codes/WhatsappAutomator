/* ============================================================
   WhatsApp Automator — Renderer / Frontend
   ============================================================ */
'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
const S = {
  contacts   : [],
  groups     : [],
  templates  : [],
  scheduled  : [],
  settings   : { defaultCountryCode:'91', minDelay:4000, maxDelay:7000 },
  waStatus   : 'disconnected',
  // modal
  modalSave  : null,
  // send-now
  sendMediaPath: null,
  sendRtype  : 'contacts',
  sendSelContacts: new Set(),
  sendGroupId: null,
  sendRawText: '',
};

// ── Boot ──────────────────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
  initNav();
  initActionDelegation();
  initQRHandlers();
  initModalHandlers();
  await loadAll();
  initDashboard();
  initContactsView();
  initGroupsView();
  initTemplatesView();
  initScheduleView();
  initSendNowView();
  initLogsView();
  initSettingsView();
  wireSchedulerEvents();
  renderAll();
});

function initActionDelegation() {
  document.getElementById('app').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;

    const { action, id } = button.dataset;
    if (action === 'edit-contact') openContactModal(id);
    if (action === 'delete-contact') deleteContact(id);
    if (action === 'edit-group') openGroupModal(id);
    if (action === 'delete-group') deleteGroup(id);
    if (action === 'edit-template') openTemplateModal(id);
    if (action === 'delete-template') deleteTemplate(id);
    if (action === 'edit-scheduled') openScheduleModal(id);
    if (action === 'delete-scheduled') deleteScheduled(id);
    if (action === 'remove-number') button.closest('.number-row')?.remove();
  });
}

// ── Load all data ─────────────────────────────────────────────────────────────
async function loadAll() {
  [S.contacts, S.groups, S.templates, S.scheduled, S.settings] = await Promise.all([
    api.contacts.getAll(),
    api.groups.getAll(),
    api.templates.getAll(),
    api.scheduled.getAll(),
    api.settings.get(),
  ]);
  S.waStatus = await api.wa.getStatus();
  updateStatusUI(S.waStatus);
}

function renderAll() {
  renderContacts();
  renderGroups();
  renderTemplates();
  renderScheduled();
  renderDashboard();
}

// ── Navigation ─────────────────────────────────────────────────────────────────
function initNav() {
  document.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', () => {
      const view = el.dataset.view;
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      el.classList.add('active');
      document.getElementById(`view-${view}`).classList.add('active');
      if (view === 'logs')     refreshLogs();
      if (view === 'dashboard') renderDashboard();
    });
  });
}

// ── WhatsApp status ───────────────────────────────────────────────────────────
function updateStatusUI(status) {
  S.waStatus = status;
  const dot  = document.getElementById('status-dot');
  const text = document.getElementById('status-text');
  dot.className = `status-dot ${status}`;
  const labels = { connected:'Connected', connecting:'Connecting…', reconnecting:'Reconnecting…', disconnected:'Disconnected' };
  text.textContent = labels[status] || status;
}

function initQRHandlers() {
  // ── Connect view elements ──────────────────────────────────────────────────
  const qrImg      = () => document.getElementById('connect-qr-img');
  const qrHint     = () => document.getElementById('connect-qr-hint');
  const statusIcon = () => document.getElementById('connect-status-icon');
  const statusMsg  = () => document.getElementById('connect-status-msg');
  const logEl      = () => document.getElementById('connect-log');
  const progWrap   = () => document.getElementById('connect-progress-wrap');
  const progBar    = () => document.getElementById('connect-progress-bar');

  function connectLog(msg) {
    const el = logEl();
    if (!el) return;
    const t = new Date().toLocaleTimeString();
    el.innerHTML += `<div>[${t}] ${esc(msg)}</div>`;
    el.scrollTop = el.scrollHeight;
  }

  function setConnectState(state, extra = '') {
    const icon = statusIcon(); const msg = statusMsg();
    const img  = qrImg();     const hint = qrHint();
    if (!icon) return;
    const map = {
      idle         : { ico:'📱',  txt:'Click <strong>Start / Refresh</strong> to begin', showQr:false },
      connecting   : { ico:'⏳',  txt:'Starting WhatsApp Web… please wait', showQr:false },
      qr           : { ico:'',    txt:'<strong style="color:var(--accent)">Scan the QR code with your phone</strong>', showQr:true },
      loading      : { ico:'⏳',  txt:`Loading WhatsApp… ${extra}`, showQr:false },
      authenticated: { ico:'🔐',  txt:'Authenticated! Loading chats…', showQr:false },
      connected    : { ico:'✅',  txt:'<strong style="color:var(--accent)">Connected!</strong> You can now send messages.', showQr:false },
      disconnected : { ico:'❌',  txt:'Disconnected. Click <strong>Start / Refresh</strong> to reconnect.', showQr:false },
      reconnecting : { ico:'🔄',  txt:`Reconnecting… ${extra}`, showQr:false },
    };
    const s = map[state] || map.idle;
    icon.textContent  = s.ico;
    msg.innerHTML     = s.txt;
    img.style.display = s.showQr ? '' : 'none';
    hint.style.display= s.showQr ? '' : 'none';
    if (!s.showQr) { img.src = ''; }
  }

  // ── WA events ──────────────────────────────────────────────────────────────
  api.wa.on('wa:qr', (url) => {
    qrImg().src = url;
    setConnectState('qr');
    updateStatusUI('connecting');
    connectLog('QR code received — scan now');
    // Auto-navigate to connect view if not already there
    const connectNav = document.querySelector('[data-view="connect"]');
    if (connectNav && !document.getElementById('view-connect').classList.contains('active')) {
      toast('📱 QR code ready — click Connect WA to scan', 'warn');
    }
  });

  api.wa.on('wa:loading', ({ pct, msg: m }) => {
    updateStatusUI('connecting');
    setConnectState('loading', `${pct}%`);
    progWrap().style.display = '';
    progBar().style.width = pct + '%';
    connectLog(`Loading: ${pct}% ${m || ''}`);
  });

  api.wa.on('wa:authenticated', () => {
    setConnectState('authenticated');
    progWrap().style.display = 'none';
    connectLog('Authenticated ✓');
    toast('Authenticated ✓', 'success');
  });

  api.wa.on('wa:ready', () => {
    setConnectState('connected');
    progWrap().style.display = 'none';
    updateStatusUI('connected');
    connectLog('Connected and ready ✓');
    toast('WhatsApp connected ✓', 'success');
    renderDashboard();
  });

  api.wa.on('wa:disconnected', (reason) => {
    setConnectState('disconnected');
    updateStatusUI('disconnected');
    connectLog(`Disconnected: ${reason || 'unknown'}`);
    toast('WhatsApp disconnected', 'error');
  });

  api.wa.on('wa:reconnecting', (d) => {
    setConnectState('reconnecting', `attempt ${d.attempt}`);
    updateStatusUI('reconnecting');
    connectLog(`Reconnecting — attempt ${d.attempt}`);
  });

  api.wa.on('wa:auth_failure', () => {
    setConnectState('disconnected');
    updateStatusUI('disconnected');
    connectLog('Auth failure — use Logout & Re-scan');
    toast('Auth failed — use Logout & Re-scan', 'error');
  });

  api.wa.on('wa:browser', (b) => {
    connectLog(`Using browser: ${b}`);
    const hint = document.getElementById('connect-browser-hint');
    if (hint) hint.textContent = '🌐 Browser: ' + b;
  });

  api.wa.on('wa:error', (e) => {
    if (e && e.includes('POLICY_BLOCK')) {
      connectLog('❌ Windows blocked Puppeteer Chromium (App Control policy)');
      connectLog('✅ Fix: Install Google Chrome or Microsoft Edge, then click Start / Refresh');
      setConnectState('disconnected');
      document.getElementById('connect-policy-warn').style.display = '';
    } else {
      connectLog('Error: ' + e);
    }
    toast('WA Error: ' + e.replace('POLICY_BLOCK: ',''), 'error');
  });

  // ── Buttons ────────────────────────────────────────────────────────────────
  document.getElementById('btn-reconnect').addEventListener('click', () => {
    api.wa.reconnect();
    toast('Reconnecting…');
  });

  document.getElementById('btn-start-connect').addEventListener('click', () => {
    setConnectState('connecting');
    connectLog('Initialising WhatsApp Web…');
    api.wa.reconnect();
  });

  document.getElementById('btn-logout-wa').addEventListener('click', async () => {
    if (!confirm('This will delete your saved session and force a full re-scan.\nContinue?')) return;
    await api.wa.logout();
    setConnectState('idle');
    connectLog('Session cleared — click Start to get a new QR');
    toast('Logged out. Click Start / Refresh to re-scan.', 'warn');
  });

  // Show initial state
  setConnectState(S.waStatus === 'connected' ? 'connected' : 'idle');
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
function initDashboard() {}

async function renderDashboard() {
  const logs = await api.logs.getAll();
  const sent = logs.filter(l => l.status === 'sent').length;
  const fail = logs.filter(l => l.status === 'failed').length;
  const pending = S.scheduled.filter(s => s.status === 'pending').length;

  document.getElementById('stats-grid').innerHTML = `
    <div class="stat-card"><div class="stat-num">${S.contacts.length}</div><div class="stat-lbl">Contacts</div></div>
    <div class="stat-card"><div class="stat-num">${S.groups.length}</div><div class="stat-lbl">Groups</div></div>
    <div class="stat-card"><div class="stat-num">${S.templates.length}</div><div class="stat-lbl">Templates</div></div>
    <div class="stat-card"><div class="stat-num">${pending}</div><div class="stat-lbl">Scheduled</div></div>
    <div class="stat-card"><div class="stat-num text-accent">${sent}</div><div class="stat-lbl">Messages Sent</div></div>
    <div class="stat-card"><div class="stat-num text-danger">${fail}</div><div class="stat-lbl">Failed</div></div>
  `;

  const recent = logs.slice(0, 10);
  if (recent.length === 0) {
    document.getElementById('dash-logs').innerHTML = '<p class="text-dim">No activity yet</p>';
  } else {
    document.getElementById('dash-logs').innerHTML = `
      <table style="width:100%;font-size:13px">
        <thead><tr><th style="padding:6px 10px;text-align:left;color:var(--text2)">Time</th>
          <th style="padding:6px 10px;text-align:left;color:var(--text2)">To</th>
          <th style="padding:6px 10px;text-align:left;color:var(--text2)">Status</th>
          <th style="padding:6px 10px;text-align:left;color:var(--text2)">Message</th></tr></thead>
        <tbody>${recent.map(l => `
          <tr style="border-bottom:1px solid var(--border)">
            <td style="padding:6px 10px;color:var(--text2);white-space:nowrap">${fmtTime(l.timestamp)}</td>
            <td style="padding:6px 10px;font-family:var(--mono)">${esc(l.to)}</td>
            <td style="padding:6px 10px">${badge(l.status)}</td>
            <td style="padding:6px 10px;color:var(--text1);max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l.message)}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  }
}

// ── Contacts ──────────────────────────────────────────────────────────────────
function initContactsView() {
  document.getElementById('btn-add-contact').addEventListener('click', () => openContactModal(null));
  document.getElementById('contact-search').addEventListener('input', renderContacts);
  document.getElementById('contact-tag-filter').addEventListener('change', renderContacts);
  document.getElementById('contact-select-all').addEventListener('change', (e) => {
    document.querySelectorAll('.contact-check').forEach(cb => cb.checked = e.target.checked);
    toggleBulkDelete();
  });
  document.getElementById('btn-bulk-delete-contacts').addEventListener('click', bulkDeleteContacts);
}

function renderContacts() {
  const q   = document.getElementById('contact-search').value.toLowerCase();
  const tag = document.getElementById('contact-tag-filter').value;
  let list  = S.contacts;
  if (q)   list = list.filter(c => c.name.toLowerCase().includes(q) || c.phone.includes(q) || (c.tag||'').toLowerCase().includes(q));
  if (tag) list = list.filter(c => c.tag === tag);

  // Refresh tag filter options
  const tags = [...new Set(S.contacts.map(c => c.tag).filter(Boolean))];
  const tf = document.getElementById('contact-tag-filter');
  const cur = tf.value;
  tf.innerHTML = `<option value="">All Tags</option>` + tags.map(t => `<option value="${esc(t)}" ${t===cur?'selected':''}>${esc(t)}</option>`).join('');

  const tbody = document.getElementById('contacts-tbody');
  document.getElementById('contacts-empty').classList.toggle('hidden', list.length > 0);

  tbody.innerHTML = list.map(c => `
    <tr>
      <td><input type="checkbox" class="contact-check" data-id="${c.id}" onchange="toggleBulkDelete()"/></td>
      <td>${esc(c.name)}</td>
      <td class="text-mono">${esc(c.phone)}</td>
      <td>${c.tag ? `<span class="badge badge-tag">${esc(c.tag)}</span>` : ''}</td>
      <td class="nowrap text-dim">${fmtDate(c.createdAt)}</td>
      <td class="td-actions">
        <button class="btn btn-secondary btn-sm" data-action="edit-contact" data-id="${esc(c.id)}">✏️ Edit</button>
        <button class="btn btn-danger btn-sm" data-action="delete-contact" data-id="${esc(c.id)}">🗑</button>
      </td>
    </tr>`).join('');
}

function toggleBulkDelete() {
  const checked = document.querySelectorAll('.contact-check:checked').length;
  document.getElementById('btn-bulk-delete-contacts').style.display = checked > 0 ? '' : 'none';
}

function openContactModal(id) {
  const c = id ? S.contacts.find(x => x.id === id) : null;
  openModal(c ? 'Edit Contact' : 'Add Contact', `
    <div class="form-group"><label>Name</label><input type="text" id="cm-name" value="${esc(c?.name||'')}"/></div>
    <div class="form-group"><label>Phone</label><input type="text" id="cm-phone" placeholder="+91… or 9876543210" value="${esc(c?.phone||'')}"/></div>
    <div class="form-group"><label>Tag (optional)</label><input type="text" id="cm-tag" placeholder="e.g. Customer, VIP" value="${esc(c?.tag||'')}"/></div>
  `, async () => {
    const name  = q('cm-name').value.trim();
    const phone = q('cm-phone').value.trim();
    const tag   = q('cm-tag').value.trim();
    if (!name || !phone) { toast('Name and phone required', 'error'); return false; }
    if (id) {
      await api.contacts.update(id, { name, phone, tag });
    } else {
      await api.contacts.add({ name, phone, tag });
    }
    S.contacts = await api.contacts.getAll();
    renderContacts();
    return true;
  });
}

async function deleteContact(id) {
  if (!confirm('Delete this contact?')) return;
  try {
    await api.contacts.delete(id);
    S.contacts = await api.contacts.getAll();
    renderContacts();
    toast('Contact deleted');
  } catch (error) { toast(`Could not delete contact: ${error.message}`, 'error'); }
}

async function bulkDeleteContacts() {
  const ids = [...document.querySelectorAll('.contact-check:checked')].map(cb => cb.dataset.id);
  if (!ids.length || !confirm(`Delete ${ids.length} contact(s)?`)) return;
  await api.contacts.bulkDelete(ids);
  S.contacts = await api.contacts.getAll();
  renderContacts();
  document.getElementById('contact-select-all').checked = false;
  toggleBulkDelete();
  toast(`${ids.length} contact(s) deleted`);
}

// ── Groups ────────────────────────────────────────────────────────────────────
function initGroupsView() {
  document.getElementById('btn-add-group').addEventListener('click', () => openGroupModal(null));
}

function renderGroups() {
  const container = document.getElementById('groups-list');
  document.getElementById('groups-empty').classList.toggle('hidden', S.groups.length > 0);
  container.innerHTML = S.groups.map(g => `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <div>
          <strong>${esc(g.name)}</strong>
          <span class="text-dim" style="margin-left:10px">${g.numbers.length} number(s)</span>
        </div>
        <div class="td-actions">
          <button class="btn btn-secondary btn-sm" data-action="edit-group" data-id="${esc(g.id)}">✏️ Edit</button>
          <button class="btn btn-danger btn-sm" data-action="delete-group" data-id="${esc(g.id)}">🗑 Delete</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${g.numbers.slice(0,12).map(n => `<span class="badge badge-tag text-mono">${esc(n)}</span>`).join('')}
        ${g.numbers.length > 12 ? `<span class="badge badge-tag">+${g.numbers.length-12} more</span>` : ''}
      </div>
    </div>`).join('');
}

function openGroupModal(id) {
  const g = id ? S.groups.find(x => x.id === id) : null;
  const numbersHtml = (g?.numbers || []).map((n,i) => numberRowHtml(n, i)).join('');

  openModal(g ? 'Edit Group' : 'New Group', `
    <div class="form-group">
      <label>Group Name</label>
      <input type="text" id="gm-name" value="${esc(g?.name||'')}" placeholder="e.g. Customers India"/>
    </div>
    <div class="form-group">
      <label>Paste Bulk Numbers (one per line, or comma-separated)</label>
      <textarea id="gm-bulk" rows="4" placeholder="Paste numbers in any format; spaces, commas, or new lines work"></textarea>
      <div class="parse-counter" id="gm-counter">
        <span>Paste numbers above to parse</span>
      </div>
      <button class="btn btn-secondary btn-sm mt8" id="gm-parse-btn" type="button">➕ Add Parsed Numbers</button>
    </div>
    <div class="form-group">
      <label>Numbers in Group</label>
      <div class="numbers-list" id="gm-numbers">${numbersHtml}</div>
      <button class="btn btn-secondary btn-sm mt8" id="gm-add-row" type="button">＋ Add Row</button>
    </div>
  `, async () => {
    const name = q('gm-name').value.trim();
    if (!name) { toast('Group name required', 'error'); return false; }
    const numbers = [...document.querySelectorAll('.gm-number-input')]
      .map(i => i.value.trim()).filter(Boolean);
    if (numbers.length === 0) { toast('Add at least one number', 'error'); return false; }
    if (id) {
      await api.groups.update(id, { name, numbers });
    } else {
      await api.groups.add({ name, numbers });
    }
    S.groups = await api.groups.getAll();
    renderGroups();
    return true;
  }, 'modal-lg');

  // Wire bulk parse in modal
  const bulkTA = q('gm-bulk');
  const counter = q('gm-counter');
  bulkTA.addEventListener('input', async () => {
    if (!bulkTA.value.trim()) { counter.innerHTML = '<span>Paste numbers above to parse</span>'; return; }
    const r = await api.util.parseBulk(bulkTA.value);
    counter.innerHTML = `<span class="cnt-valid">✓ ${r.valid.length} valid and normalized</span>
      ${r.invalid.length ? `<span class="cnt-invalid">✗ ${r.invalid.length} invalid</span>` : ''}
      <span>/ ${r.total} total</span>${r.valid.length ? `<br><button type="button" class="btn btn-secondary btn-sm" id="gm-format-btn">Format pasted list</button>` : ''}`;
    document.getElementById('gm-format-btn')?.addEventListener('click', () => { bulkTA.value = r.formatted; });
  });

  q('gm-parse-btn').addEventListener('click', async () => {
    const r = await api.util.parseBulk(bulkTA.value);
    if (r.valid.length === 0) { toast('No valid numbers found', 'warn'); return; }
    const nl = q('gm-numbers');
    const existing = new Set([...document.querySelectorAll('.gm-number-input')].map(i => i.value.trim()));
    r.valid.filter(n => !existing.has(n)).forEach((n, idx) => {
      const div = document.createElement('div');
      const totalRows = document.querySelectorAll('.gm-number-input').length;
      div.innerHTML = numberRowHtml(n, totalRows + idx);
      nl.appendChild(div.firstElementChild);
    });
    bulkTA.value = '';
    counter.innerHTML = `<span class="cnt-valid">Added ${r.valid.length} number(s)</span>`;
    toast(`Added ${r.valid.length} numbers`, 'success');
  });

  q('gm-add-row').addEventListener('click', () => {
    const nl = q('gm-numbers');
    const totalRows = document.querySelectorAll('.gm-number-input').length;
    const div = document.createElement('div');
    div.innerHTML = numberRowHtml('', totalRows);
    nl.appendChild(div.firstElementChild);
  });
}

function numberRowHtml(value, idx) {
  return `<div class="number-row" data-idx="${idx}">
    <input type="text" class="gm-number-input" value="${esc(value)}" placeholder="+91… or bare number"/>
    <button class="btn btn-icon btn-danger" type="button" data-action="remove-number">✕</button>
  </div>`;
}

async function deleteGroup(id) {
  if (!confirm('Delete this group?')) return;
  try {
    await api.groups.delete(id);
    S.groups = await api.groups.getAll();
    renderGroups();
    toast('Group deleted');
  } catch (error) { toast(`Could not delete group: ${error.message}`, 'error'); }
}

// ── Templates ─────────────────────────────────────────────────────────────────
function initTemplatesView() {
  document.getElementById('btn-add-template').addEventListener('click', () => openTemplateModal(null));
}

function renderTemplates() {
  const tbody = document.getElementById('templates-tbody');
  document.getElementById('templates-empty').classList.toggle('hidden', S.templates.length > 0);
  tbody.innerHTML = S.templates.map(t => `
    <tr>
      <td><strong>${esc(t.name)}</strong></td>
      <td><div class="full-msg" style="max-height:80px;overflow:hidden">${esc(t.body)}</div></td>
      <td class="td-actions">
        <button class="btn btn-secondary btn-sm" data-action="edit-template" data-id="${esc(t.id)}">✏️ Edit</button>
        <button class="btn btn-danger btn-sm" data-action="delete-template" data-id="${esc(t.id)}">🗑</button>
      </td>
    </tr>`).join('');
}

function openTemplateModal(id) {
  const t = id ? S.templates.find(x => x.id === id) : null;
  openModal(t ? 'Edit Template' : 'New Template', `
    <div class="form-group"><label>Template Name</label><input type="text" id="tm-name" value="${esc(t?.name||'')}" placeholder="e.g. Welcome Message"/></div>
    <div class="form-group"><label>Message Body</label><textarea id="tm-body" rows="8" placeholder="Hello {name}, …">${esc(t?.body||'')}</textarea></div>
  `, async () => {
    const name = q('tm-name').value.trim();
    const body = q('tm-body').value.trim();
    if (!name || !body) { toast('Name and body required', 'error'); return false; }
    if (id) {
      await api.templates.update(id, { name, body });
    } else {
      await api.templates.add({ name, body });
    }
    S.templates = await api.templates.getAll();
    renderTemplates();
    refreshTemplatePickers();
    return true;
  });
}

async function deleteTemplate(id) {
  if (!confirm('Delete this template?')) return;
  try {
    await api.templates.delete(id);
    S.templates = await api.templates.getAll();
    renderTemplates();
    refreshTemplatePickers();
    toast('Template deleted');
  } catch (error) { toast(`Could not delete template: ${error.message}`, 'error'); }
}

function refreshTemplatePickers() {
  ['send-template-select', 'sched-template-select'].forEach(selId => {
    const el = document.getElementById(selId);
    if (!el) return;
    const cur = el.value;
    el.innerHTML = `<option value="">— type custom message —</option>` +
      S.templates.map(t => `<option value="${t.id}" ${t.id===cur?'selected':''}>${esc(t.name)}</option>`).join('');
  });
}

// ── Schedule ──────────────────────────────────────────────────────────────────
function initScheduleView() {
  document.getElementById('btn-add-schedule').addEventListener('click', () => openScheduleModal(null));
}

function renderScheduled() {
  const tbody = document.getElementById('schedule-tbody');
  document.getElementById('schedule-empty').classList.toggle('hidden', S.scheduled.length > 0);
  const sorted = [...S.scheduled].sort((a,b) => new Date(a.scheduledAt) - new Date(b.scheduledAt));
  tbody.innerHTML = sorted.map(s => {
    const recipLabel = recipientLabel(s.recipients);
    return `
      <tr>
        <td class="nowrap">${fmtDateTime(s.scheduledAt)}</td>
        <td>${esc(recipLabel)}</td>
        <td><div class="full-msg">${esc(s.message)}</div></td>
        <td>${s.mediaPath ? `<span class="media-badge">📎 ${esc(mediaName(s.mediaPath))}</span>` : ''}</td>
        <td>${badge(s.status)}</td>
        <td class="td-actions">
          ${s.status === 'pending' ? `<button class="btn btn-secondary btn-sm" data-action="edit-scheduled" data-id="${esc(s.id)}">✏️ Edit</button>` : ''}
          <button class="btn btn-danger btn-sm" data-action="delete-scheduled" data-id="${esc(s.id)}">🗑</button>
        </td>
      </tr>`;
  }).join('');
}

function recipientLabel(r) {
  if (!r) return '?';
  if (r.type === 'contacts') {
    const names = (r.ids||[]).map(id => S.contacts.find(c=>c.id===id)?.name || id);
    return names.length > 2 ? `${names.slice(0,2).join(', ')} +${names.length-2}` : names.join(', ');
  }
  if (r.type === 'group') {
    const g = S.groups.find(x=>x.id===r.id);
    return g ? `Group: ${g.name}` : 'Group';
  }
  if (r.type === 'raw') return `${(r.numbers||[]).length} number(s)`;
  return '?';
}

function mediaName(p) {
  if (!p) return '';
  return p.split(/[/\\]/).pop();
}

function openScheduleModal(id) {
  const s = id ? S.scheduled.find(x => x.id === id) : null;
  const minDt = new Date().toISOString().slice(0,16);

  openModal(s ? 'Edit Scheduled Message' : 'Schedule a Message', `
    <div class="form-group">
      <label>Schedule Date & Time</label>
      <input type="datetime-local" id="sm-dt" min="${minDt}" value="${s?.scheduledAt?.slice(0,16)||''}"/>
    </div>
    <div class="form-group">
      <label>Recipients</label>
      ${recipientPickerHtml('sm', s?.recipients)}
    </div>
    <hr class="divider"/>
    <div class="form-group">
      <label>Message Template</label>
      <select id="sched-template-select">
        <option value="">— type custom message —</option>
        ${S.templates.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label>Message Body</label>
      <textarea id="sm-message" rows="6" placeholder="Type your message…">${esc(s?.message||'')}</textarea>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Attach Media (optional)</label>
        <div style="display:flex;gap:8px;align-items:center">
          <button class="btn btn-secondary btn-sm" id="sm-pick-media" type="button">📎 Choose File</button>
          <span id="sm-media-name" class="text-dim">${s?.mediaPath ? mediaName(s.mediaPath) : 'No file'}</span>
          <button class="btn btn-sm btn-danger" id="sm-clear-media" type="button" style="${s?.mediaPath?'':'display:none'}">✕</button>
        </div>
        <input type="hidden" id="sm-media-path" value="${esc(s?.mediaPath||'')}"/>
      </div>
      <div class="form-group">
        <label>Delay Between Sends (ms)</label>
        <input type="number" id="sm-delay" value="${s?.delayMs||''}" placeholder="Default 4-7s random" min="2000"/>
      </div>
    </div>
  `, async () => {
    const dt = q('sm-dt').value;
    if (!dt) { toast('Pick a date/time', 'error'); return false; }
    if (new Date(dt) <= new Date()) { toast('Scheduled time must be in the future', 'error'); return false; }
    const msg = q('sm-message').value.trim();
    if (!msg && !q('sm-media-path').value) { toast('Message or media required', 'error'); return false; }
    const recipients = getRecipientPickerValue('sm');
    if (!recipients) { toast('Select at least one recipient', 'error'); return false; }
    const data = {
      scheduledAt : new Date(dt).toISOString(),
      recipients,
      message     : msg,
      mediaPath   : q('sm-media-path').value || null,
      delayMs     : parseInt(q('sm-delay').value) || null,
    };
    if (id) {
      await api.scheduled.update(id, data);
    } else {
      await api.scheduled.add(data);
    }
    S.scheduled = await api.scheduled.getAll();
    renderScheduled();
    return true;
  }, 'modal-lg');

  // Wire template picker
  wireTemplateSelect('sched-template-select', 'sm-message');
  // Wire recipient tabs
  wireRecipientPicker('sm', s?.recipients);
  // Wire media picker
  let smMediaPath = s?.mediaPath || '';
  q('sm-pick-media').addEventListener('click', async () => {
    const p = await api.dialog.openFile();
    if (p) {
      smMediaPath = p;
      q('sm-media-path').value = p;
      q('sm-media-name').textContent = mediaName(p);
      q('sm-clear-media').style.display = '';
    }
  });
  q('sm-clear-media').addEventListener('click', () => {
    smMediaPath = '';
    q('sm-media-path').value = '';
    q('sm-media-name').textContent = 'No file';
    q('sm-clear-media').style.display = 'none';
  });
}

async function deleteScheduled(id) {
  if (!confirm('Delete this scheduled message?')) return;
  await api.scheduled.delete(id);
  S.scheduled = await api.scheduled.getAll();
  renderScheduled();
  toast('Scheduled message deleted');
}

// ── Send Now ──────────────────────────────────────────────────────────────────
function initSendNowView() {
  // Recipient tabs
  document.querySelectorAll('#send-rtabs .rtab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#send-rtabs .rtab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      S.sendRtype = tab.dataset.type;
      renderSendRecipientPanel();
    });
  });

  // Template select
  document.getElementById('send-template-select').addEventListener('change', () => {
    const id = document.getElementById('send-template-select').value;
    if (id) {
      const t = S.templates.find(x => x.id === id);
      if (t) document.getElementById('send-message').value = t.body;
    }
  });

  // Media pick
  document.getElementById('send-pick-media').addEventListener('click', async () => {
    const p = await api.dialog.openFile();
    if (p) {
      S.sendMediaPath = p;
      document.getElementById('send-media-name').textContent = mediaName(p);
      document.getElementById('send-clear-media').style.display = '';
    }
  });
  document.getElementById('send-clear-media').addEventListener('click', () => {
    S.sendMediaPath = null;
    document.getElementById('send-media-name').textContent = 'No file selected';
    document.getElementById('send-clear-media').style.display = 'none';
  });

  // Send button
  document.getElementById('btn-send-now').addEventListener('click', doSendNow);

  // Initial render
  renderSendRecipientPanel();
  refreshTemplatePickers();
}

function renderSendRecipientPanel() {
  const panel = document.getElementById('send-recipient-panel');
  panel.innerHTML = '';

  if (S.sendRtype === 'contacts') {
    const div = document.createElement('div');
    div.className = 'contact-list-select';
    S.contacts.forEach(c => {
      const row = document.createElement('div');
      row.className = `clrow ${S.sendSelContacts.has(c.id) ? 'checked' : ''}`;
      row.innerHTML = `<input type="checkbox" class="send-contact-check" data-id="${c.id}" ${S.sendSelContacts.has(c.id)?'checked':''}/>
        <div><strong>${esc(c.name)}</strong> <span class="text-dim text-mono">${esc(c.phone)}</span></div>`;
      row.addEventListener('change', () => {
        const cb = row.querySelector('input');
        if (cb.checked) S.sendSelContacts.add(c.id); else S.sendSelContacts.delete(c.id);
        row.classList.toggle('checked', cb.checked);
      });
      div.appendChild(row);
    });
    if (S.contacts.length === 0) div.innerHTML = '<p class="text-dim" style="padding:12px">No contacts yet</p>';
    panel.appendChild(div);

  } else if (S.sendRtype === 'group') {
    const sel = document.createElement('select');
    sel.id = 'send-group-sel';
    sel.innerHTML = `<option value="">— select group —</option>` +
      S.groups.map(g => `<option value="${g.id}" ${g.id===S.sendGroupId?'selected':''}>${esc(g.name)} (${g.numbers.length})</option>`).join('');
    sel.addEventListener('change', () => S.sendGroupId = sel.value);
    if (S.groups.length === 0) sel.innerHTML = '<option value="">No groups yet</option>';
    panel.appendChild(sel);

  } else {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<textarea id="send-raw" rows="5" placeholder="Paste numbers (one per line or comma-separated)…">${S.sendRawText}</textarea>
      <div class="parse-counter" id="send-raw-counter"><span>Paste numbers to see count</span></div>`;
    panel.appendChild(wrap);
    const ta = panel.querySelector('#send-raw');
    const counter = panel.querySelector('#send-raw-counter');
    ta.addEventListener('input', async () => {
      S.sendRawText = ta.value;
      if (!ta.value.trim()) { counter.innerHTML = '<span>Paste numbers to see count</span>'; return; }
      const r = await api.util.parseBulk(ta.value);
      counter.innerHTML = `<span class="cnt-valid">✓ ${r.valid.length} valid</span>
        ${r.invalid.length ? `<span class="cnt-invalid">✗ ${r.invalid.length} invalid</span>` : ''}
        <span>/ ${r.total} total</span>`;
    });
  }
}

async function doSendNow() {
  const message    = document.getElementById('send-message').value.trim();
  const delayRaw   = document.getElementById('send-delay').value;
  const delayMs    = delayRaw ? Math.max(2000, parseInt(delayRaw)) : null;

  if (!message && !S.sendMediaPath) { toast('Message or media required', 'error'); return; }

  // Build recipients config
  let recipients;
  if (S.sendRtype === 'contacts') {
    const ids = [...S.sendSelContacts];
    if (ids.length === 0) { toast('Select at least one contact', 'error'); return; }
    recipients = { type: 'contacts', ids };
  } else if (S.sendRtype === 'group') {
    const id = document.getElementById('send-group-sel')?.value;
    if (!id) { toast('Select a group', 'error'); return; }
    recipients = { type: 'group', id };
  } else {
    const r = await api.util.parseBulk(S.sendRawText);
    if (r.valid.length === 0) { toast('No valid numbers found', 'error'); return; }
    recipients = { type: 'raw', numbers: r.valid };
  }

  // Show progress
  const btn = document.getElementById('btn-send-now');
  btn.disabled = true;
  btn.textContent = '⏳ Sending…';
  const progressWrap  = document.getElementById('send-progress-wrap');
  const progressBar   = document.getElementById('send-progress-bar');
  const progressLabel = document.getElementById('send-progress-label');
  const progressRes   = document.getElementById('send-progress-results');
  progressWrap.style.display = '';
  progressBar.style.width = '0%';
  progressLabel.textContent = '0 / ?';
  progressRes.textContent = '';

  api.send.offAll();
  api.send.onProgress(({ current, total, result }) => {
    const pct = Math.round((current / total) * 100);
    progressBar.style.width = pct + '%';
    progressLabel.textContent = `${current} / ${total}`;
    const icon = result.success ? '✓' : '✗';
    const color = result.success ? 'var(--accent)' : 'var(--danger)';
    progressRes.innerHTML += `<div style="color:${color}">${icon} ${result.phone}</div>`;
  });
  api.send.onDone(({ total, results }) => {
    const sent = results.filter(r => r.success).length;
    toast(`Done: ${sent}/${total} sent`, sent===total?'success':'warn');
    btn.disabled = false;
    btn.textContent = '🚀 Send Now';
    api.send.offAll();
    renderDashboard();
  });

  try {
    await api.send.now({ recipients, message, mediaPath: S.sendMediaPath, delayMs });
  } catch (e) {
    toast('Send failed: ' + e.message, 'error');
    btn.disabled = false;
    btn.textContent = '🚀 Send Now';
    api.send.offAll();
  }
}

// ── Logs ──────────────────────────────────────────────────────────────────────
function initLogsView() {
  document.getElementById('btn-filter-logs').addEventListener('click', refreshLogs);
  document.getElementById('btn-clear-logs').addEventListener('click', async () => {
    if (!confirm('Clear all logs?')) return;
    await api.logs.clear();
    refreshLogs();
    toast('Logs cleared');
  });
  document.getElementById('log-search').addEventListener('keydown', e => { if (e.key==='Enter') refreshLogs(); });
}

async function refreshLogs() {
  const filters = {
    search : document.getElementById('log-search').value,
    status : document.getElementById('log-status-filter').value,
    from   : document.getElementById('log-date-from').value,
    to     : document.getElementById('log-date-to').value,
  };
  const logs  = await api.logs.getAll(filters);
  const tbody = document.getElementById('logs-tbody');
  document.getElementById('logs-empty').classList.toggle('hidden', logs.length > 0);
  tbody.innerHTML = logs.map(l => `
    <tr>
      <td class="nowrap text-dim">${fmtTime(l.timestamp)}</td>
      <td class="text-mono">${esc(l.to)}</td>
      <td>${badge(l.status)}</td>
      <td>${l.hasMedia ? '<span class="media-badge">📎</span>' : ''}</td>
      <td><div class="full-msg" style="max-width:400px">${esc(l.message)}</div></td>
      <td class="text-danger" style="font-size:12px">${esc(l.error||'')}</td>
    </tr>`).join('');
}

// ── Settings ──────────────────────────────────────────────────────────────────
function initSettingsView() {
  document.getElementById('set-cc').value       = S.settings.defaultCountryCode || '91';
  document.getElementById('set-min-delay').value = S.settings.minDelay || 4000;
  document.getElementById('set-max-delay').value = S.settings.maxDelay || 7000;

  document.getElementById('btn-save-settings').addEventListener('click', async () => {
    const cc  = document.getElementById('set-cc').value.trim().replace(/\D/g,'');
    const min = parseInt(document.getElementById('set-min-delay').value) || 4000;
    const max = parseInt(document.getElementById('set-max-delay').value) || 7000;
    if (!cc) { toast('Country code required', 'error'); return; }
    if (min < 2000 || max < 2000) { toast('Minimum delay is 2000ms', 'error'); return; }
    if (min > max) { toast('Min delay must be ≤ max delay', 'error'); return; }
    S.settings = await api.settings.update({ defaultCountryCode: cc, minDelay: min, maxDelay: max });
    toast('Settings saved ✓', 'success');
  });
}

// ── Scheduler live events ──────────────────────────────────────────────────────
function wireSchedulerEvents() {
  api.scheduler.on(async (evt) => {
    if (evt.type === 'sent' || evt.type === 'failed') {
      S.scheduled = await api.scheduled.getAll();
      renderScheduled();
      renderDashboard();
      toast(evt.type === 'sent' ? 'Scheduled message sent ✓' : `Scheduled send failed: ${evt.error}`,
            evt.type === 'sent' ? 'success' : 'error');
    }
  });
}

// ── Recipient picker widget ────────────────────────────────────────────────────
function recipientPickerHtml(prefix, existing) {
  const type = existing?.type || 'contacts';
  return `
    <div class="recipient-tabs" id="${prefix}-rtabs">
      <div class="rtab ${type==='contacts'?'active':''}" data-type="contacts">📇 Contacts</div>
      <div class="rtab ${type==='group'?'active':''}" data-type="group">📋 Group</div>
      <div class="rtab ${type==='raw'?'active':''}" data-type="raw">📱 Paste Numbers</div>
    </div>
    <div id="${prefix}-rpanel"></div>`;
}

function wireRecipientPicker(prefix, existing) {
  const type = existing?.type || 'contacts';
  renderRecipientPanel(prefix, type, existing);

  document.querySelectorAll(`#${prefix}-rtabs .rtab`).forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll(`#${prefix}-rtabs .rtab`).forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      renderRecipientPanel(prefix, tab.dataset.type, null);
    });
  });
}

function renderRecipientPanel(prefix, type, existing) {
  const panel = q(`${prefix}-rpanel`);
  if (!panel) return;
  panel.innerHTML = '';

  if (type === 'contacts') {
    const selIds = new Set(existing?.ids || []);
    const div = document.createElement('div');
    div.className = 'contact-list-select';
    S.contacts.forEach(c => {
      const row = document.createElement('div');
      row.className = `clrow ${selIds.has(c.id) ? 'checked' : ''}`;
      row.innerHTML = `<input type="checkbox" class="${prefix}-contact-check" data-id="${c.id}" ${selIds.has(c.id)?'checked':''}/>
        <div><strong>${esc(c.name)}</strong> <span class="text-dim text-mono">${esc(c.phone)}</span></div>`;
      row.addEventListener('change', () => {
        const cb = row.querySelector('input');
        if (cb.checked) selIds.add(c.id); else selIds.delete(c.id);
        row.classList.toggle('checked', cb.checked);
      });
      div.appendChild(row);
    });
    if (S.contacts.length === 0) div.innerHTML = '<p class="text-dim" style="padding:12px">No contacts yet</p>';
    panel.appendChild(div);

  } else if (type === 'group') {
    const sel = document.createElement('select');
    sel.id = `${prefix}-group-sel`;
    sel.innerHTML = `<option value="">— select group —</option>` +
      S.groups.map(g => `<option value="${g.id}" ${existing?.id===g.id?'selected':''}>${esc(g.name)} (${g.numbers.length})</option>`).join('');
    if (S.groups.length === 0) sel.innerHTML = '<option>No groups yet</option>';
    panel.appendChild(sel);

  } else {
    const rawNums = (existing?.numbers || []).join('\n');
    const wrap = document.createElement('div');
    wrap.innerHTML = `<textarea id="${prefix}-raw" rows="4" placeholder="Paste numbers…">${esc(rawNums)}</textarea>
      <div class="parse-counter" id="${prefix}-rawcnt"></div>`;
    panel.appendChild(wrap);
    const ta = wrap.querySelector(`#${prefix}-raw`);
    const cnt = wrap.querySelector(`#${prefix}-rawcnt`);
    ta.addEventListener('input', async () => {
      if (!ta.value.trim()) { cnt.innerHTML=''; return; }
      const r = await api.util.parseBulk(ta.value);
      cnt.innerHTML = `<span class="cnt-valid">✓ ${r.valid.length} valid</span>
        ${r.invalid.length ? `<span class="cnt-invalid"> ✗ ${r.invalid.length} invalid</span>` : ''}`;
    });
  }
}

function getRecipientPickerValue(prefix) {
  const activeTab = document.querySelector(`#${prefix}-rtabs .rtab.active`);
  if (!activeTab) return null;
  const type = activeTab.dataset.type;

  if (type === 'contacts') {
    const ids = [...document.querySelectorAll(`.${prefix}-contact-check:checked`)].map(cb => cb.dataset.id);
    if (ids.length === 0) return null;
    return { type: 'contacts', ids };
  } else if (type === 'group') {
    const id = document.getElementById(`${prefix}-group-sel`)?.value;
    if (!id) return null;
    return { type: 'group', id };
  } else {
    const raw = document.getElementById(`${prefix}-raw`)?.value || '';
    const nums = raw.split(/[\n,;]+/).map(n=>n.trim()).filter(Boolean);
    if (nums.length === 0) return null;
    return { type: 'raw', numbers: nums };
  }
}

// ── Modal system ──────────────────────────────────────────────────────────────
function openModal(title, bodyHtml, onSave, extraClass = '') {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-box').className = `modal ${extraClass}`;
  document.getElementById('modal-overlay').classList.remove('hidden');
  S.modalSave = onSave;
}

function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  S.modalSave = null;
}

function initModalHandlers() {
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === document.getElementById('modal-overlay')) closeModal();
  });
  document.getElementById('modal-save').addEventListener('click', async () => {
    if (S.modalSave) {
      const button = document.getElementById('modal-save');
      button.disabled = true;
      try {
        const ok = await S.modalSave();
        if (ok !== false) closeModal();
      } catch (error) {
        toast(`Could not save: ${error.message}`, 'error');
      } finally {
        button.disabled = false;
      }
    }
  });
}

function wireTemplateSelect(selId, textareaId) {
  const sel = document.getElementById(selId);
  if (!sel) return;
  sel.addEventListener('change', () => {
    if (sel.value) {
      const t = S.templates.find(x => x.id === sel.value);
      if (t) document.getElementById(textareaId).value = t.body;
    }
  });
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function toast(msg, type = 'info') {
  const icons = { success:'✅', error:'❌', warn:'⚠️', info:'ℹ️' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-icon">${icons[type]||'ℹ️'}</span><span>${esc(msg)}</span>`;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function q(id)     { return document.getElementById(id); }
function esc(str)  { return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function badge(status) {
  const cls = { sent:'badge-sent', failed:'badge-failed', pending:'badge-pending', processing:'badge-processing' }[status] || 'badge-tag';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}
function fmtDate(d)     { return d ? new Date(d).toLocaleDateString() : ''; }
function fmtTime(d)     { return d ? new Date(d).toLocaleString() : ''; }
function fmtDateTime(d) { return d ? new Date(d).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}) : ''; }
