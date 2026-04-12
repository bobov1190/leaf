// ═══════════════════════════════════════════════════════════════════════════════
// UI.JS — Shared UI utilities: toast, dropdown, sidebar, vault/token modals,
//          global keyboard shortcuts
// Depends on: state.js, firestore.js, github.js, editor.js, tabs.js
// ═══════════════════════════════════════════════════════════════════════════════

// ── Toast Notifications ───────────────────────────────────────────────────────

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
    sidebarOpen = !sidebarOpen;
    document.getElementById('sidebar').classList.toggle('collapsed', !sidebarOpen);
    const toggle = document.getElementById('sidebarToggle');
    toggle.classList.toggle('sidebar-open', sidebarOpen);
    toggle.title = sidebarOpen ? 'Скрыть панель' : 'Показать панель';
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
                Нет сохранённых репозиториев.<br>Добавьте первый ниже ↓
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
                    ? `<span class="vault-active-badge">● Активен</span>`
                    : `<button class="vault-switch-btn" onclick="switchVault('${v.id}')">Открыть</button>`}
                <button class="vault-delete-btn" onclick="handleDeleteVault('${v.id}')" title="Удалить">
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
    if (!match) { showToast('Формат: owner/repo', 'error'); return; }

    const [, owner, repo] = match;
    const name = nameInput.value.trim() || `${owner}/${repo}`;

    const vaults = await getVaults();
    if (vaults.find(v => v.owner === owner && v.repo === repo)) {
        showToast('Репозиторий уже добавлен', 'error');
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
            fileStructure = [];
            currentFile   = null;

            updateVaultDisplay(vault);
            closeVaultModal();

            document.getElementById('contentArea').innerHTML = `
                <div class="welcome fade-in">
                    <div class="welcome-icon">📂</div>
                    <h2>Репозиторий переключён</h2>
                    <p>Выберите файл из боковой панели</p>
                </div>`;

            const fp = document.getElementById('navFilepath');
            if (fp) fp.innerHTML = `<span style="opacity:.5">Выберите файл</span>`;

            if (!getTokenLocally()) showNoTokenBanner();
            else loadRepository();
            if (window.refreshSetupGuide) setTimeout(refreshSetupGuide, 500);
        }
    } catch (error) {
        console.error('Error switching vault:', error);
        showToast('Ошибка переключения: ' + error.message, 'error');
    }
}

async function handleDeleteVault(vaultId) {
    if (!confirm('Удалить этот репозиторий из списка?')) return;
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
    if (el) el.textContent = vault ? `${vault.owner}/${vault.repo}` : 'Нет репозитория';
    window.currentActiveVault = vault;
}

function showNoVaultsMessage() {
    document.getElementById('fileTree').innerHTML = `
        <div style="padding:16px;font-size:12px;color:#9a9b9e;line-height:1.7;text-align:center;">
            <div style="font-size:32px;margin-bottom:8px;">📂</div>
            <div style="margin-bottom:8px;color:var(--text);">Нет репозиториев</div>
            Добавьте GitHub репозиторий через кнопку 📂 вверху
        </div>`;
}

// ── Token Modal ───────────────────────────────────────────────────────────────

async function onTokenSave() {
    const val = document.getElementById('tokenInput').value.trim();
    if (!val) return;
    try {
        await saveGithubToken(val);
        closeTokenModal();
        showToast('Токен сохранён ✓');
        if (window.refreshSetupGuide) refreshSetupGuide();
        fileCache.clear();
        linkCache.clear();
        loadRepository();
    } catch (error) {
        showToast('Ошибка сохранения: ' + error.message, 'error');
    }
}

function showNoTokenBanner() {
    document.getElementById('fileTree').innerHTML = `
        <div style="padding:16px;font-size:12px;color:#9a9b9e;line-height:1.7;">
            <div style="margin-bottom:8px;color:#e06c75;font-weight:600;">⚠ Нужен GitHub токен</div>
            Нажмите 🔑 вверху чтобы добавить токен и загрузить репозиторий.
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
        } else if (document.getElementById('graphPanel').classList.contains('open')) {
            closeGraph();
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
