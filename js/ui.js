// ═══════════════════════════════════════════════════════════════════════════════
// UI.JS — Shared UI utilities: toast, dropdown, sidebar, vault/token modals,
//          global keyboard shortcuts
// Depends on: state.js, firestore.js, github.js, editor.js, tabs.js
// ═══════════════════════════════════════════════════════════════════════════════

// ── Custom Input Modal (replaces window.prompt) ───────────────────────────────

const FILE_ICON_SVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;
const FOLDER_ICON_SVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 13h6m-3-3v6M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/></svg>`;

/**
 * Beautiful async modal that replaces window.prompt().
 * @param {Object} opts
 * @param {string} opts.title       - Modal title
 * @param {string} [opts.desc]      - Subtitle/description
 * @param {string} [opts.placeholder]
 * @param {string} [opts.value]     - Pre-filled value
 * @param {string} [opts.confirm]   - Confirm button label
 * @param {'file'|'folder'} [opts.icon]
 * @returns {Promise<string|null>}  - Resolved value or null if cancelled
 */
function showInputModal({ title, desc = '', placeholder = '', value = '', confirm = 'Create', icon = 'file' }) {
    return new Promise((resolve) => {
        const modal     = document.getElementById('inputModal');
        const iconEl    = document.getElementById('inputModalIcon');
        const titleEl   = document.getElementById('inputModalTitle');
        const descEl    = document.getElementById('inputModalDesc');
        const field     = document.getElementById('inputModalField');
        const btnOk     = document.getElementById('inputModalConfirm');
        const btnCancel = document.getElementById('inputModalCancel');
        const extPicker = document.getElementById('inputModalExtPicker');

        iconEl.innerHTML    = icon === 'folder' ? FOLDER_ICON_SVG : FILE_ICON_SVG;
        titleEl.textContent = title;
        descEl.textContent  = desc;
        btnOk.textContent   = confirm;

        const EXTS = ['.md', '.html', '.js', '.py', '.css', '.txt'];
        let selectedExt = '.md';

        if (icon === 'file') {
            // Strip known extension from pre-filled value, use it to pre-select chip
            let baseValue = value || '';
            const dotIdx = baseValue.lastIndexOf('.');
            if (dotIdx > 0) {
                const detectedExt = baseValue.slice(dotIdx);
                if (EXTS.includes(detectedExt)) {
                    selectedExt = detectedExt;
                    baseValue   = baseValue.slice(0, dotIdx);
                }
            }
            field.value       = baseValue;
            field.placeholder = (placeholder || 'filename').replace(/\.[a-z]+$/i, '');

            // Build chips
            extPicker.innerHTML = EXTS.map(e =>
                `<button type="button" class="ext-chip${e === selectedExt ? ' active' : ''}" data-ext="${e}">${e}</button>`
            ).join('');
            extPicker.style.display = 'flex';

            extPicker.querySelectorAll('.ext-chip').forEach(btn => {
                btn.addEventListener('click', () => {
                    selectedExt = btn.dataset.ext;
                    extPicker.querySelectorAll('.ext-chip').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    field.focus();
                });
            });

            // If user types their own extension, deselect chips; otherwise restore
            field.addEventListener('input', () => {
                const hasDot = field.value.indexOf('.') >= 0;
                extPicker.querySelectorAll('.ext-chip').forEach(b =>
                    b.classList.toggle('active', !hasDot && b.dataset.ext === selectedExt));
            });
        } else {
            extPicker.style.display = 'none';
            field.value       = value;
            field.placeholder = placeholder;
        }

        modal.classList.remove('hidden');
        setTimeout(() => { field.focus(); field.select(); }, 60);

        function close(result) {
            modal.classList.add('hidden');
            btnOk.removeEventListener('click', onConfirm);
            btnCancel.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onOutside);
            document.removeEventListener('keydown', onKey);
            resolve(result);
        }

        function onConfirm() {
            let v = field.value.trim();
            if (!v) return;
            // Append selected extension only if user didn't type one themselves
            if (icon === 'file' && v.indexOf('.') < 0) v += selectedExt;
            close(v);
        }
        function onCancel()   { close(null); }
        function onOutside(e) { if (e.target === modal) close(null); }
        function onKey(e) {
            if (e.key === 'Enter')  { e.preventDefault(); onConfirm(); }
            if (e.key === 'Escape') { close(null); }
        }

        btnOk.addEventListener('click', onConfirm);
        btnCancel.addEventListener('click', onCancel);
        modal.addEventListener('click', onOutside);
        document.addEventListener('keydown', onKey);
    });
}



const TRASH_ICON_SVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M10 11v6M14 11v6M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>`;

/**
 * Beautiful async confirm modal that replaces window.confirm() for destructive actions.
 * @param {Object} opts
 * @param {string} opts.title       - Modal title
 * @param {string} [opts.desc]      - Subtitle/description
 * @param {string} [opts.confirm]   - Confirm button label
 * @returns {Promise<boolean>}      - true if confirmed, false if cancelled
 */
function showConfirmModal({ title, desc = '', confirm = 'Delete' }) {
    return new Promise((resolve) => {
        const modal     = document.getElementById('confirmModal');
        const iconEl    = document.getElementById('confirmModalIcon');
        const titleEl   = document.getElementById('confirmModalTitle');
        const descEl    = document.getElementById('confirmModalDesc');
        const btnOk     = document.getElementById('confirmModalConfirm');
        const btnCancel = document.getElementById('confirmModalCancel');

        iconEl.innerHTML    = TRASH_ICON_SVG;
        titleEl.textContent = title;
        descEl.textContent  = desc;
        btnOk.textContent   = confirm;

        modal.classList.remove('hidden');
        setTimeout(() => btnOk.focus(), 60);

        function close(result) {
            modal.classList.add('hidden');
            btnOk.removeEventListener('click', onConfirm);
            btnCancel.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onOutside);
            document.removeEventListener('keydown', onKey);
            resolve(result);
        }

        function onConfirm()  { close(true); }
        function onCancel()   { close(false); }
        function onOutside(e) { if (e.target === modal) close(false); }
        function onKey(e) {
            if (e.key === 'Enter')  { e.preventDefault(); onConfirm(); }
            if (e.key === 'Escape') { close(false); }
        }

        btnOk.addEventListener('click', onConfirm);
        btnCancel.addEventListener('click', onCancel);
        modal.addEventListener('click', onOutside);
        document.addEventListener('keydown', onKey);
    });
}

/**
 * Show a brief notification at the bottom-right of the screen.
 * @param {string} msg   — message text
 * @param {'success'|'error'} type
 */
function showToast(msg, type = 'success') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = `toast ${type} show`;
    setTimeout(() => t.classList.remove('show'), 3000);
}

// ── Tiny Utility ─────────────────────────────────────────────────────────────

function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// ── User Dropdown ─────────────────────────────────────────────────────────────

function toggleUserDropdown() {
    document.getElementById('userDropdown').classList.toggle('show');
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

function toggleSidebar() {
    setState('sidebarOpen', !sidebarOpen);
    document.getElementById('sidebar').classList.toggle('collapsed', !sidebarOpen);
    const toggle = document.getElementById('sidebarToggle');
    toggle.classList.toggle('sidebar-open', sidebarOpen);
    toggle.title = sidebarOpen ? 'Hide sidebar' : 'Show sidebar';
}

// ── Vault Manager Modal ───────────────────────────────────────────────────────

async function openVaultModal() {
    await renderVaultList();
    document.getElementById('vaultModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('vaultRepoInput').focus(), 50);
}

function closeVaultModal() {
    document.getElementById('vaultModal').classList.add('hidden');
}

async function renderVaultList() {
    const vaults    = await getVaults();
    const active    = window.currentActiveVault;
    const container = document.getElementById('vaultList');

    if (!vaults.length) {
        container.innerHTML = `
            <div style="padding:16px 0;color:var(--text-muted);font-size:12px;text-align:center;opacity:.7;">
                No saved repositories.<br>Add your first one below ↓
            </div>`;
        return;
    }

    container.innerHTML = vaults.map(v => `
        <div class="vault-item ${active && v.id === active.id ? 'vault-active' : ''}">
            <div class="vault-item-icon">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                        d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
                </svg>
            </div>
            <div class="vault-item-info">
                <div class="vault-item-name">${escapeHtml(v.name)}</div>
                <div class="vault-item-repo">${escapeHtml(v.owner)}/${escapeHtml(v.repo)}</div>
            </div>
            <div class="vault-item-actions">
                ${active && v.id === active.id
                    ? `<span class="vault-active-badge">● Active</span>`
                    : `<button class="vault-switch-btn" onclick="switchVault('${v.id}')">Open</button>`}
                <button class="vault-delete-btn" onclick="handleDeleteVault('${v.id}')" title="Remove">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="12" height="12">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
                    </svg>
                </button>
            </div>
        </div>`).join('');
}

async function handleAddVault() {
    const input     = document.getElementById('vaultRepoInput');
    const nameInput = document.getElementById('vaultNameInput');
    const raw       = input.value.trim();

    if (!raw) return;

    const match = raw.match(/^([a-zA-Z0-9_.\-]+)\/([a-zA-Z0-9_.\-]+)$/);
    if (!match) { showToast('Format: owner/repo', 'error'); return; }

    const [, owner, repo] = match;
    const name = nameInput.value.trim() || `${owner}/${repo}`;

    const vaults = await getVaults();
    if (vaults.find(v => v.owner === owner && v.repo === repo)) {
        showToast('Repository already added', 'error');
        return;
    }

    const vault = await addVault(owner, repo, name);
    if (!vault) return;

    input.value = '';
    nameInput.value = '';
    await renderVaultList();

    // Auto-switch if this is the first vault
    const all = await getVaults();
    if (all.length === 1) await switchVault(vault.id);
}

async function switchVault(vaultId) {
    try {
        await setActiveVault(vaultId);
        const vaults = await getVaults();
        const vault  = vaults.find(v => v.id === vaultId);

        if (vault) {
            window.currentActiveVault = vault;
            fileCache.clear();
            linkCache.clear();
            setState('fileStructure', []);
            setState('currentFile',   null);

            updateVaultDisplay(vault);
            closeVaultModal();

            document.getElementById('contentArea').innerHTML = `
                <div class="welcome fade-in">
                    <div class="welcome-icon">📂</div>
                    <h2>Repository switched</h2>
                    <p>Select a file from the sidebar</p>
                </div>`;

            const fp = document.getElementById('navFilepath');
            if (fp) fp.innerHTML = `<span style="opacity:.5">Select a file</span>`;

            if (!getTokenLocally()) showNoTokenBanner();
            else loadRepository();
            if (window.refreshSetupGuide) setTimeout(refreshSetupGuide, 500);
        }
    } catch (error) {
        console.error('Error switching vault:', error);
        showToast('Switch error: ' + error.message, 'error');
    }
}

async function handleDeleteVault(vaultId) {
    if (!confirm('Remove this repository from the list?')) return;
    await deleteVault(vaultId);
    await renderVaultList();

    if (window.currentActiveVault && window.currentActiveVault.id === vaultId) {
        const vaults = await getVaults();
        if (vaults.length > 0) {
            await switchVault(vaults[0].id);
        } else {
            window.currentActiveVault = null;
            updateVaultDisplay(null);
            showNoVaultsMessage();
        }
    }
}

function updateVaultDisplay(vault) {
    const el = document.getElementById('vaultSubtitle');
    if (el) el.textContent = vault ? `${vault.owner}/${vault.repo}` : 'No repository';
    window.currentActiveVault = vault;

    // Offline-first: remember the active vault so the app can open it without Firestore next time
    if (vault && vault.owner && vault.repo) {
        try {
            localStorage.setItem('leaf:lastVault', JSON.stringify({
                uid: (typeof currentUser !== 'undefined' && currentUser?.uid) || null,
                vault: { id: vault.id, owner: vault.owner, repo: vault.repo, name: vault.name },
            }));
        } catch { /* storage full or blocked */ }
    }
}

function showNoVaultsMessage() {
    document.getElementById('fileTree').innerHTML = `
        <div style="padding:16px;font-size:12px;color:#9a9b9e;line-height:1.7;text-align:center;">
            <div style="font-size:32px;margin-bottom:8px;">📂</div>
            <div style="margin-bottom:8px;color:var(--text);">No repositories</div>
            Add a GitHub repository using the 📂 button above
        </div>`;
}

// ── Token Modal ───────────────────────────────────────────────────────────────

async function onTokenSave() {
    const val = document.getElementById('tokenInput').value.trim();
    if (!val) return;
    try {
        await saveGithubToken(val);
        closeTokenModal();
        showToast('Token saved ✓');
        if (window.refreshSetupGuide) refreshSetupGuide();
        fileCache.clear();
        linkCache.clear();
        loadRepository();
    } catch (error) {
        showToast('Save error: ' + error.message, 'error');
    }
}

function showNoTokenBanner() {
    document.getElementById('fileTree').innerHTML = `
        <div style="padding:16px;font-size:12px;color:#9a9b9e;line-height:1.7;">
            <div style="margin-bottom:8px;color:#e06c75;font-weight:600;">⚠ GitHub token required</div>
            Click 🔑 above to add a token and load the repository.
        </div>`;
}

function updateTokenStatus() {
    document.getElementById('tokenDot').classList.toggle('active', !!getTokenLocally());
}

function openTokenModal() {
    document.getElementById('tokenInput').value = getTokenLocally();
    document.getElementById('tokenModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('tokenInput').focus(), 50);
}

function closeTokenModal() {
    document.getElementById('tokenModal').classList.add('hidden');
    updateTokenStatus();
}

// ── Keyboard Shortcuts ────────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
    // Escape — dismiss whatever is open
    if (e.key === 'Escape') {
        if (isEditMode) {
            cancelEdit();
        } else if (!document.getElementById('vaultModal').classList.contains('hidden')) {
            closeVaultModal();
        } else if (!document.getElementById('tokenModal').classList.contains('hidden')) {
            closeTokenModal();
        }
        // Auth modal: intentionally NOT closeable with Escape
    }

    // Ctrl/Cmd+R — refresh repo
    if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !isEditMode) {
        e.preventDefault();
        refreshRepository();
    }

    // Ctrl/Cmd+T — new tab
    if ((e.ctrlKey || e.metaKey) && e.key === 't') {
        e.preventDefault();
        createNewTab();
    }

    // Ctrl/Cmd+W — close active tab
    if ((e.ctrlKey || e.metaKey) && e.key === 'w' && !isEditMode) {
        e.preventDefault();
        if (activeTabId) closeTab(activeTabId);
    }
});
