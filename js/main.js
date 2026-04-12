// ═══════════════════════════════════════════════════════════════════════════════
// MAIN.JS — App bootstrap: DOMContentLoaded + all event listener wiring
// This file runs last. All other modules must be loaded before it.
// ═══════════════════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
    setupMarked();          // renderer.js — configure marked + highlight.js
    setupEventListeners();  // wire up every button / input
    initTabs();             // tabs.js — create the first empty tab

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

    // ── Sidebar: новый файл / новая папка ────────────────────────────────────
    document.getElementById('newFileBtn').addEventListener('click', () => {
        const isAnon = window.currentUser && window.currentUser.isAnonymous;
        const hasVault = !!window.currentActiveVault;

        if (isAnon) {
            // Sandbox mode: create locally
            if (typeof createSandboxFile === 'function') createSandboxFile('');
        } else if (hasVault) {
            // GitHub mode: prompt and create via API
            const name = window.prompt('Имя нового файла:', 'note.md');
            if (!name || !name.trim()) return;
            const path = name.trim();
            createGitHubFile(path, `# ${path.replace(/\.md$/i,'')}\n\n`);
        } else {
            showToast('Сначала добавьте репозиторий 📁', 'error');
            openVaultModal();
        }
    });

    document.getElementById('newFolderBtn').addEventListener('click', () => {
        const isAnon = window.currentUser && window.currentUser.isAnonymous;
        if (isAnon) {
            if (typeof createSandboxFolder === 'function') createSandboxFolder('');
        } else if (window.currentActiveVault) {
            const folderName = window.prompt('Имя новой папки:', 'new-folder');
            if (!folderName || !folderName.trim()) return;
            const path = folderName.trim().replace(/^\/+|\/+$/g, '');
            createGitHubFile(`${path}/.gitkeep`, '');
        } else {
            showToast('Сначала добавьте репозиторий 📁', 'error');
            openVaultModal();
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
    document.getElementById('graphBtn').addEventListener('click', openGraph);
    document.getElementById('graphCloseBtn').addEventListener('click', closeGraph);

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
