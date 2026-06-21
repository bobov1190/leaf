// ═══════════════════════════════════════════════════════════════════════════════
// MAIN.JS — App bootstrap: DOMContentLoaded + all event listener wiring
// This file runs last. All other modules must be loaded before it.
// ═══════════════════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
    // Apply persisted editor settings immediately (before any editor is created)
    const _savedFontSize = localStorage.getItem('leaf_font_size');
    if (_savedFontSize) {
        document.documentElement.style.setProperty('--editor-font-size', _savedFontSize + 'px');
    }
    // Apply compact sidebar class immediately so first paint is correct
    if (localStorage.getItem('leaf_compact_sidebar') === 'true') {
        document.documentElement.classList.add('sidebar-compact');
    }

    setupMarked();          // renderer.js — configure marked + highlight.js
    setupEventListeners();  // wire up every button / input
    initTabs();             // tabs.js — create the first empty tab
    initSettingsModal();    // auth.js — wire settings modal events

    // ── Click on content area → focus CM6 if active ───────────────────────────
    // Ensures that clicking the padding around the editor (not inside it)
    // still gives CM6 keyboard focus, so Ctrl+V / typing works immediately.
    document.getElementById('contentArea')?.addEventListener('click', e => {
        if (typeof _leView === 'undefined' || !_leView || _leView.destroyed) return;
        // Don't steal focus from modals, dropdowns, or other inputs
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
        if (!_leView.hasFocus) _leView.focus();
    });

    // ── Reactive state subscriptions ──────────────────────────────────────────
    // These fill coordination gaps where a module mutates state but forgets
    // to notify other modules that have already rendered with stale values.

    // AI context badge: always reflects the currently open file
    onStateChange('currentFile', () => {
        if (typeof updateAiContextBadge === 'function') updateAiContextBadge();
    });

    // Status bar: re-render when file or edit mode changes
    onStateChange('currentFile', () => {
        if (typeof updateStatusBar === 'function') updateStatusBar();
    });
    onStateChange('isEditMode', () => {
        if (typeof updateStatusBar === 'function') updateStatusBar();
    });

    // Firebase auth observer (auth.js) fires automatically after this point.
    // The auth modal stays visible until onAuthStateChanged receives a user.
});

// ── Event Listener Wiring ─────────────────────────────────────────────────────

function setupEventListeners() {

    // ── Auth ──────────────────────────────────────────────────────────────────
    document.getElementById('githubSignInBtn').addEventListener('click', signInWithGithub);
    document.getElementById('anonymousSignInBtn').addEventListener('click', signInAnonymously);
    document.getElementById('signOutBtn').addEventListener('click', signOut);

    // ── User Dropdown ─────────────────────────────────────────────────────────
    document.getElementById('userAvatarBtn').addEventListener('click', toggleUserDropdown);
    document.addEventListener('click', e => {
        const dropdown = document.getElementById('userDropdown');
        const avatarBtn = document.getElementById('userAvatarBtn');
        if (!dropdown.contains(e.target) && !avatarBtn.contains(e.target)) {
            dropdown.classList.remove('show');
        }
    });

    // ── Sidebar: + Create dropdown ────────────────────────────────────────────
    const createBtn      = document.getElementById('createBtn');
    const createDropdown = document.getElementById('createDropdown');

    createBtn?.addEventListener('click', () => {
        const isOpen = createDropdown.classList.toggle('show');
        createBtn.classList.toggle('open', isOpen);
        if (isOpen) {
            const rect = createBtn.getBoundingClientRect();
            createDropdown.style.top  = (rect.bottom + 6) + 'px';
            createDropdown.style.left = rect.left + 'px';
        }
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (!document.getElementById('createDropdownWrap')?.contains(e.target)) {
            createDropdown?.classList.remove('show');
            createBtn?.classList.remove('open');
        }
    });

    // Keyboard shortcuts inside the dropdown (F = new file, D = folder, U = upload)
    document.addEventListener('keydown', (e) => {
        if (!createDropdown?.classList.contains('show')) return;
        if (e.key === 'f' || e.key === 'F') { document.getElementById('newFileBtn')?.click(); }
        if (e.key === 'd' || e.key === 'D') { document.getElementById('newFolderBtn')?.click(); }
        if (e.key === 'u' || e.key === 'U') { document.getElementById('uploadBtn')?.click(); }
        if (e.key === 'Escape') {
            createDropdown?.classList.remove('show');
            createBtn?.classList.remove('open');
        }
    });

    // ── Sidebar: new file / new folder ────────────────────────────────────────
    document.getElementById('newFileBtn').addEventListener('click', async () => {
        createDropdown?.classList.remove('show');
        createBtn?.classList.remove('open');
        const isAnon = window.currentUser && window.currentUser.isAnonymous;
        const hasVault = !!window.currentActiveVault;

        if (isAnon) {
            if (typeof createSandboxFile === 'function') createSandboxFile('');
        } else if (hasVault) {
            const name = await showInputModal({
                title: 'New file',
                desc: 'Enter a name for the new file',
                placeholder: 'note.md',
                value: 'note.md',
                confirm: 'Create',
                icon: 'file',
            });
            if (!name) return;
            createGitHubFile(name, `# ${name.replace(/\.md$/i,'')}\n\n`);
        } else {
            showToast('Please add a repository first 📁', 'error');
            openVaultModal();
        }
    });

    document.getElementById('newFolderBtn').addEventListener('click', async () => {
        createDropdown?.classList.remove('show');
        createBtn?.classList.remove('open');
        const isAnon = window.currentUser && window.currentUser.isAnonymous;
        if (isAnon) {
            if (typeof createSandboxFolder === 'function') createSandboxFolder('');
        } else if (window.currentActiveVault) {
            const folderName = await showInputModal({
                title: 'New folder',
                desc: 'Enter a name for the new folder',
                placeholder: 'new-folder',
                value: 'new-folder',
                confirm: 'Create',
                icon: 'folder',
            });
            if (!folderName) return;
            const path = folderName.trim().replace(/^\/+|\/+$/g, '');
            createGitHubFile(`${path}/.gitkeep`, '');
        } else {
            showToast('Please add a repository first 📁', 'error');
            openVaultModal();
        }
    });

    document.getElementById('uploadBtn').addEventListener('click', () => {
        createDropdown?.classList.remove('show');
        createBtn?.classList.remove('open');
        if (typeof pickAndUploadFiles === 'function') pickAndUploadFiles();
    });

    // ── Focus Mode ────────────────────────────────────────────────────────────
    function toggleFocusMode() {
        const isActive = document.body.classList.toggle('focus-mode');
        const btn = document.getElementById('focusModeBtn');
        btn?.setAttribute('title', isActive ? 'Exit focus mode (F11)' : 'Focus mode (F11)');
        if (isActive) {
            showToast('Focus mode — press Esc or F11 to exit');
            // Slight delay so layout settles, then re-measure the CM6 editor
            setTimeout(() => { if (window.leInstance) window.leInstance.requestMeasure(); }, 300);
        }
    }

    document.getElementById('focusModeBtn')?.addEventListener('click', toggleFocusMode);
    document.getElementById('focusExitBtn')?.addEventListener('click', toggleFocusMode);

    document.addEventListener('keydown', (e) => {
        if (e.key === 'F11') { e.preventDefault(); toggleFocusMode(); }
        if (e.key === 'Escape' && document.body.classList.contains('focus-mode')) {
            // Only exit if no modal is open
            const anyModal = document.querySelector('.modal-overlay:not(.hidden)');
            if (!anyModal) toggleFocusMode();
        }
    });

    // ── Toolbar ───────────────────────────────────────────────────────────────
    document.getElementById('refreshBtn').addEventListener('click', refreshRepository);
    document.getElementById('saveBtn').addEventListener('click', saveFile);
    document.getElementById('cancelBtn').addEventListener('click', cancelEdit);
    document.getElementById('tokenBtn').addEventListener('click', openTokenModal);
    document.getElementById('tokenSaveBtn').addEventListener('click', onTokenSave);
    document.getElementById('tokenCancelBtn').addEventListener('click', closeTokenModal);
    document.getElementById('tokenModal').addEventListener('click', e => {
        if (e.target === document.getElementById('tokenModal')) closeTokenModal();
    });

    // ── Tabs ──────────────────────────────────────────────────────────────────
    document.getElementById('tabNewBtn').addEventListener('click', createNewTab);

    // ── Sidebar ───────────────────────────────────────────────────────────────
    document.getElementById('sidebarToggle').addEventListener('click', toggleSidebar);

    // ── Mobile sidebar hamburger ──────────────────────────────────────────────
    const mobileMenuBtn  = document.getElementById('mobileMenuBtn');
    const sidebarOverlay = document.getElementById('sidebarOverlay');
    const sidebar        = document.getElementById('sidebar');

    function openMobileSidebar() {
        sidebar.classList.add('mobile-open');
        sidebarOverlay.classList.add('show');
    }
    function closeMobileSidebar() {
        sidebar.classList.remove('mobile-open');
        sidebarOverlay.classList.remove('show');
    }
    if (mobileMenuBtn)  mobileMenuBtn.addEventListener('click', openMobileSidebar);
    if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeMobileSidebar);

    // ── Graph ─────────────────────────────────────────────────────────────────
    document.getElementById('graphBtn').addEventListener('click', async () => {
        try {
            if (window.ModuleLoader) await ModuleLoader.loadGraphModule();
            if (typeof openGraph === 'function') {
                await openGraph();
            } else {
                console.error('[Graph] openGraph not found after module load');
                showToast('Graph module failed to load', 'error');
            }
        } catch (err) {
            console.error('[Graph] Failed to open graph:', err);
            showToast('Could not load graph: ' + err.message, 'error');
        }
    });

    // ── AI Panel ──────────────────────────────────────────────────────────────
    async function _openAiWithLoad() {
        if (window.ModuleLoader) await ModuleLoader.loadAiChatModule();
        if (typeof toggleAiPanel === 'function') toggleAiPanel();
    }
    const aiPanelBtn    = document.getElementById('aiPanelBtn');
    const aiPanelToggle = document.getElementById('aiPanelToggle');
    if (aiPanelBtn)    aiPanelBtn.addEventListener('click', _openAiWithLoad);
    if (aiPanelToggle) aiPanelToggle.addEventListener('click', _openAiWithLoad);

    // ── Command Palette ───────────────────────────────────────────────────────
    const commandBtn = document.getElementById('commandBtn');
    if (commandBtn) commandBtn.addEventListener('click', async () => {
        if (window.ModuleLoader) await ModuleLoader.loadCommandPaletteModule();
        if (typeof openCommandPalette === 'function') openCommandPalette();
    });

    // ── Global keyboard shortcuts for lazy modules ────────────────────────────
    document.addEventListener('keydown', async e => {
        if (!(e.ctrlKey || e.metaKey)) return;
        // Ctrl+I — AI inline chat / panel
        if (e.key === 'i' || e.key === 'I') {
            e.preventDefault();
            // If CodeMirror editor is active, it already handles Ctrl+I via extraKeys
            // (live-editor.js loads the module and calls triggerInlineChat)
            // Here we only handle the case where no editor is open → open AI panel
            if (window.leInstance) return;
            if (window.ModuleLoader) await ModuleLoader.loadAiChatModule();
            if (typeof triggerInlineChat === 'function') triggerInlineChat();
            else if (typeof toggleAiPanel === 'function') toggleAiPanel();
        }
        // Ctrl+K — Command palette
        if (e.key === 'k' || e.key === 'K') {
            e.preventDefault();
            if (window.ModuleLoader) await ModuleLoader.loadCommandPaletteModule();
            if (typeof openCommandPalette === 'function') openCommandPalette();
        }
    });

    // ── Vaults ───────────────────────────────────────────────────────────────
    const _vaultBtn = document.getElementById('vaultBtn');
    if (_vaultBtn) _vaultBtn.addEventListener('click', openVaultModal);
    document.getElementById('vaultModalClose').addEventListener('click', closeVaultModal);
    document.getElementById('vaultModal').addEventListener('click', e => {
        if (e.target === document.getElementById('vaultModal')) closeVaultModal();
    });
    document.getElementById('vaultAddBtn').addEventListener('click', handleAddVault);
    document.getElementById('vaultRepoInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') handleAddVault();
    });
}

console.log('🌿 Leaf loaded');
