// ═══════════════════════════════════════════════════════════════════════════════
// NOTES GARDEN - App with Firebase Integration
// ═══════════════════════════════════════════════════════════════════════════════

// ── Global State ──────────────────────────────────────────────────────────────
let currentUser = null;
let fileStructure  = [];
let currentFile    = null;
let currentFileSha = null;
let isLoading      = false;
let isEditMode     = false;
let sidebarOpen    = true;

// ── Tab State ─────────────────────────────────────────────────────────────────
let tabs        = [];
let activeTabId = null;

const fileCache      = new Map();
const linkCache      = new Map();
let collapsedFolders = new Set();

// ── File Types ────────────────────────────────────────────────────────────────
const BINARY_EXTS = new Set([
    'png','jpg','jpeg','gif','webp','svg','ico','bmp',
    'woff','woff2','ttf','eot','otf',
    'zip','tar','gz','7z','pdf',
    'mp3','mp4','mov','avi','wav',
    'exe','dll','so','bin','lock'
]);
const CODE_LANG_MAP = {
    js:'javascript', ts:'typescript', jsx:'javascript', tsx:'typescript',
    py:'python',     rb:'ruby',       go:'go',          rs:'rust',
    java:'java',     cpp:'cpp',       c:'c',            h:'c',
    cs:'csharp',     php:'php',       html:'html',      css:'css',
    scss:'scss',     less:'less',     json:'json',      yaml:'yaml',
    yml:'yaml',      toml:'toml',     xml:'xml',        sh:'bash',
    bash:'bash',     zsh:'bash',      sql:'sql',        swift:'swift',
    kt:'kotlin',     dart:'dart',     r:'r',            vue:'xml',
    svelte:'xml',    graphql:'graphql', md:'markdown',  markdown:'markdown',
    txt:'plaintext', env:'bash',
};

function getFileLang(path) {
    const ext = path.split('.').pop().toLowerCase();
    return CODE_LANG_MAP[ext] || 'plaintext';
}

function isMarkdown(path) {
    const ext = path.split('.').pop().toLowerCase();
    return ext === 'md' || ext === 'markdown';
}

function isTextFile(path) {
    const ext = path.split('.').pop().toLowerCase();
    return !BINARY_EXTS.has(ext);
}

// ══════════════════════════════════════════════════════════════════════════════
// FIREBASE AUTH
// ══════════════════════════════════════════════════════════════════════════════

// ── Auth State Observer ───────────────────────────────────────────────────────
auth.onAuthStateChanged(async (user) => {
    if (user) {
        currentUser = user;
        console.log('✅ User signed in:', user.email || user.uid);
        
        // Hide auth modal
        document.getElementById('authModal').classList.add('hidden');
        
        // Update UI
        updateUserDisplay(user);
        
        // Load user data
        await loadUserData();
        
        // Show welcome message
        showToast(`Привет, ${user.displayName || 'Пользователь'}! 👋`);
        
    } else {
        currentUser = null;
        console.log('❌ User signed out');
        
        // Show auth modal
        document.getElementById('authModal').classList.remove('hidden');
        
        // Clear UI
        clearUserDisplay();
        clearContent();
    }
});

// ── Sign In Methods ───────────────────────────────────────────────────────────
async function signInWithGoogle() {
    try {
        showToast('Вход через Google...');
        await auth.signInWithPopup(googleProvider);
    } catch (error) {
        console.error('Google sign in error:', error);
        if (error.code !== 'auth/popup-closed-by-user') {
            showToast('Ошибка входа: ' + error.message, 'error');
        }
    }
}

async function signInWithGithub() {
    try {
        showToast('Вход через GitHub...');
        await auth.signInWithPopup(githubProvider);
    } catch (error) {
        console.error('GitHub sign in error:', error);
        if (error.code !== 'auth/popup-closed-by-user') {
            showToast('Ошибка входа: ' + error.message, 'error');
        }
    }
}

async function signInAnonymously() {
    try {
        showToast('Анонимный вход...');
        await auth.signInAnonymously();
    } catch (error) {
        console.error('Anonymous sign in error:', error);
        showToast('Ошибка входа: ' + error.message, 'error');
    }
}

async function signOut() {
    try {
        await auth.signOut();
        showToast('Вы вышли из аккаунта');
    } catch (error) {
        console.error('Sign out error:', error);
        showToast('Ошибка выхода: ' + error.message, 'error');
    }
}

// ── UI Updates ────────────────────────────────────────────────────────────────
function updateUserDisplay(user) {
    const avatarBtn = document.getElementById('userAvatarBtn');
    const dropdownName = document.getElementById('dropdownUserName');
    const dropdownEmail = document.getElementById('dropdownUserEmail');
    
    // Update avatar
    if (user.photoURL) {
        avatarBtn.innerHTML = `<img src="${user.photoURL}" alt="${user.displayName || 'User'}">`;
    } else {
        const initial = (user.displayName || user.email || '?')[0].toUpperCase();
        avatarBtn.innerHTML = `<div class="user-avatar-placeholder">${initial}</div>`;
    }
    
    // Update dropdown
    dropdownName.textContent = user.displayName || 'Пользователь';
    dropdownEmail.textContent = user.email || user.uid.slice(0, 16) + '...';
}

function clearUserDisplay() {
    const avatarBtn = document.getElementById('userAvatarBtn');
    avatarBtn.innerHTML = `<div class="user-avatar-placeholder">?</div>`;
}

function clearContent() {
    document.getElementById('fileTree').innerHTML = `
        <div class="welcome fade-in">
            <div class="welcome-icon">🔒</div>
            <h2>Войдите чтобы начать</h2>
        </div>`;
    document.getElementById('contentArea').innerHTML = `
        <div class="welcome fade-in">
            <div class="welcome-icon">📝</div>
            <h2>Notes Garden</h2>
            <p>Войдите чтобы начать работу</p>
        </div>`;
}

// ══════════════════════════════════════════════════════════════════════════════
// FIRESTORE OPERATIONS
// ══════════════════════════════════════════════════════════════════════════════

// ── Load User Data ────────────────────────────────────────────────────────────
async function loadUserData() {
    if (!currentUser) return;
    
    try {
        // Load vaults
        const vaultsSnap = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .orderBy('createdAt', 'desc')
            .get();
        
        if (vaultsSnap.empty) {
            // No vaults - show welcome
            updateVaultDisplay(null);
            showNoVaultsMessage();
        } else {
            // Load active vault or first one
            const userDoc = await db.collection('users').doc(currentUser.uid).get();
            const activeVaultId = userDoc.data()?.activeVaultId;
            
            let activeVault = null;
            if (activeVaultId) {
                const vaultDoc = vaultsSnap.docs.find(doc => doc.id === activeVaultId);
                activeVault = vaultDoc ? { id: vaultDoc.id, ...vaultDoc.data() } : null;
            }
            
            if (!activeVault) {
                const firstDoc = vaultsSnap.docs[0];
                activeVault = { id: firstDoc.id, ...firstDoc.data() };
                await setActiveVault(activeVault.id);
            }
            
            updateVaultDisplay(activeVault);
            
            // Load GitHub token if exists
            const githubToken = userDoc.data()?.githubToken;
            if (githubToken) {
                saveTokenLocally(githubToken);
                updateTokenStatus();
                loadRepository();
            } else {
                showNoTokenBanner();
            }
        }
        
    } catch (error) {
        console.error('Error loading user data:', error);
        showToast('Ошибка загрузки данных: ' + error.message, 'error');
    }
}

// ── Vault Operations ──────────────────────────────────────────────────────────
async function getVaults() {
    if (!currentUser) return [];
    
    try {
        const snapshot = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .orderBy('createdAt', 'desc')
            .get();
        
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
        console.error('Error getting vaults:', error);
        return [];
    }
}

async function addVault(owner, repo, name) {
    if (!currentUser) return null;
    
    try {
        const vaultData = {
            owner,
            repo,
            name,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        
        const docRef = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .add(vaultData);
        
        showToast(`${owner}/${repo} добавлен ✓`);
        return { id: docRef.id, ...vaultData };
        
    } catch (error) {
        console.error('Error adding vault:', error);
        showToast('Ошибка добавления: ' + error.message, 'error');
        return null;
    }
}

async function deleteVault(vaultId) {
    if (!currentUser) return;
    
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .doc(vaultId)
            .delete();
        
        showToast('Репозиторий удалён');
        
    } catch (error) {
        console.error('Error deleting vault:', error);
        showToast('Ошибка удаления: ' + error.message, 'error');
    }
}

async function setActiveVault(vaultId) {
    if (!currentUser) return;
    
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .set({ activeVaultId: vaultId }, { merge: true });
        
    } catch (error) {
        console.error('Error setting active vault:', error);
    }
}

async function getActiveVault() {
    if (!currentUser) return null;
    
    try {
        const userDoc = await db.collection('users').doc(currentUser.uid).get();
        const activeVaultId = userDoc.data()?.activeVaultId;
        
        if (!activeVaultId) return null;
        
        const vaultDoc = await db.collection('users')
            .doc(currentUser.uid)
            .collection('vaults')
            .doc(activeVaultId)
            .get();
        
        if (!vaultDoc.exists) return null;
        
        return { id: vaultDoc.id, ...vaultDoc.data() };
        
    } catch (error) {
        console.error('Error getting active vault:', error);
        return null;
    }
}

// ── GitHub Token ──────────────────────────────────────────────────────────────
async function saveGithubToken(token) {
    if (!currentUser) return;
    
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .set({ githubToken: token }, { merge: true });
        
        saveTokenLocally(token);
        updateTokenStatus();
        
    } catch (error) {
        console.error('Error saving GitHub token:', error);
        throw error;
    }
}

async function getGithubToken() {
    // First try localStorage for instant access
    const localToken = localStorage.getItem('github_token');
    if (localToken) return localToken;
    
    // Then try Firestore
    if (!currentUser) return null;
    
    try {
        const userDoc = await db.collection('users').doc(currentUser.uid).get();
        return userDoc.data()?.githubToken || null;
    } catch (error) {
        console.error('Error getting GitHub token:', error);
        return null;
    }
}

function saveTokenLocally(token) {
    localStorage.setItem('github_token', token);
}

function getTokenLocally() {
    return localStorage.getItem('github_token') || '';
}

// ── Helper Functions ──────────────────────────────────────────────────────────
function getActiveRepo() {
    const v = window.currentActiveVault;
    return v ? `${v.owner}/${v.repo}` : null;
}

function getGithubAPI() {
    const r = getActiveRepo();
    return r ? `https://api.github.com/repos/${r}` : null;
}

function authHeaders(extra = {}) {
    const h = { 'Accept': 'application/vnd.github.v3+json', ...extra };
    const t = getTokenLocally();
    if (t) h['Authorization'] = `Bearer ${t}`;
    return h;
}

// ══════════════════════════════════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
    setupMarked();
    setupEventListeners();
    initTabs();
    
    // Auth modal is shown by default until user signs in
    // Firebase will call onAuthStateChanged automatically
});

function setupEventListeners() {
    // Auth
    document.getElementById('googleSignInBtn').addEventListener('click', signInWithGoogle);
    document.getElementById('githubSignInBtn').addEventListener('click', signInWithGithub);
    document.getElementById('anonymousSignInBtn').addEventListener('click', signInAnonymously);
    document.getElementById('signOutBtn').addEventListener('click', signOut);
    
    // User dropdown
    document.getElementById('userAvatarBtn').addEventListener('click', toggleUserDropdown);
    document.addEventListener('click', (e) => {
        const dropdown = document.getElementById('userDropdown');
        const avatarBtn = document.getElementById('userAvatarBtn');
        if (!dropdown.contains(e.target) && !avatarBtn.contains(e.target)) {
            dropdown.classList.remove('show');
        }
    });
    
    // Toolbar
    document.getElementById('refreshBtn').addEventListener('click', refreshRepository);
    document.getElementById('editBtn').addEventListener('click', toggleEditMode);
    document.getElementById('saveBtn').addEventListener('click', saveFile);
    document.getElementById('cancelBtn').addEventListener('click', cancelEdit);
    document.getElementById('tokenBtn').addEventListener('click', openTokenModal);
    document.getElementById('tokenSaveBtn').addEventListener('click', onTokenSave);
    document.getElementById('tokenCancelBtn').addEventListener('click', closeTokenModal);
    document.getElementById('tokenModal').addEventListener('click', e => {
        if (e.target === document.getElementById('tokenModal')) closeTokenModal();
    });

    // Tabs
    document.getElementById('tabNewBtn').addEventListener('click', createNewTab);
    
    // Sidebar
    document.getElementById('sidebarToggle').addEventListener('click', toggleSidebar);
    
    // Graph
    document.getElementById('graphBtn').addEventListener('click', openGraph);
    document.getElementById('graphCloseBtn').addEventListener('click', closeGraph);
    
    // Vaults
    document.getElementById('vaultBtn').addEventListener('click', openVaultModal);
    document.getElementById('vaultModalClose').addEventListener('click', closeVaultModal);
    document.getElementById('vaultModal').addEventListener('click', e => {
        if (e.target === document.getElementById('vaultModal')) closeVaultModal();
    });
    document.getElementById('vaultAddBtn').addEventListener('click', handleAddVault);
    document.getElementById('vaultRepoInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') handleAddVault();
    });
}

// ── UI Actions ────────────────────────────────────────────────────────────────
function toggleUserDropdown() {
    const dropdown = document.getElementById('userDropdown');
    dropdown.classList.toggle('show');
}

function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
    const sidebar = document.getElementById('sidebar');
    const toggle  = document.getElementById('sidebarToggle');
    sidebar.classList.toggle('collapsed', !sidebarOpen);
    toggle.classList.toggle('sidebar-open', sidebarOpen);
    toggle.title = sidebarOpen ? 'Скрыть панель' : 'Показать панель';
}

// ══════════════════════════════════════════════════════════════════════════════
// VAULT MANAGER
// ══════════════════════════════════════════════════════════════════════════════

async function openVaultModal() {
    await renderVaultList();
    document.getElementById('vaultModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('vaultRepoInput').focus(), 50);
}

function closeVaultModal() {
    document.getElementById('vaultModal').classList.add('hidden');
}

async function renderVaultList() {
    const vaults = await getVaults();
    const active = window.currentActiveVault;
    const container = document.getElementById('vaultList');
    
    if (!vaults.length) {
        container.innerHTML = `<div style="padding:16px 0;color:var(--text-muted);font-size:12px;text-align:center;opacity:.7;">
            Нет сохранённых репозиториев.<br>Добавьте первый ниже ↓</div>`;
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
                ${active && v.id !== active.id
                    ? `<button class="vault-switch-btn" onclick="switchVault('${v.id}')">Открыть</button>`
                    : active && v.id === active.id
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
    const raw = input.value.trim();
    
    if (!raw) return;
    
    const match = raw.match(/^([a-zA-Z0-9_.\-]+)\/([a-zA-Z0-9_.\-]+)$/);
    if (!match) {
        showToast('Формат: owner/repo', 'error');
        return;
    }
    
    const [, owner, repo] = match;
    const name = nameInput.value.trim() || `${owner}/${repo}`;
    
    // Check if already exists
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
    
    // Auto-switch if it's the first vault
    const allVaults = await getVaults();
    if (allVaults.length === 1) {
        await switchVault(vault.id);
    }
}

async function switchVault(vaultId) {
    try {
        await setActiveVault(vaultId);
        
        const vaults = await getVaults();
        const vault = vaults.find(v => v.id === vaultId);
        
        if (vault) {
            window.currentActiveVault = vault;
            fileCache.clear();
            linkCache.clear();
            fileStructure = [];
            currentFile = null;
            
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
    
    // If deleted current vault, switch to another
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

// ══════════════════════════════════════════════════════════════════════════════
// TOKEN MANAGEMENT
// ══════════════════════════════════════════════════════════════════════════════

async function onTokenSave() {
    const val = document.getElementById('tokenInput').value.trim();
    if (!val) return;
    
    try {
        await saveGithubToken(val);
        closeTokenModal();
        showToast('Токен сохранён ✓');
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

// ══════════════════════════════════════════════════════════════════════════════
// REPOSITORY LOADING
// ══════════════════════════════════════════════════════════════════════════════

async function refreshRepository() {
    const btn = document.getElementById('refreshBtn');
    const icon = btn.querySelector('svg');
    btn.style.pointerEvents = 'none';
    if (icon) icon.style.animation = 'spin .7s linear infinite';
    
    fileCache.clear();
    linkCache.clear();
    await loadRepository();
    if (currentFile) await loadFile(currentFile, true);
    
    btn.style.pointerEvents = '';
    if (icon) icon.style.animation = '';
}

async function loadRepository() {
    if (isLoading) return;
    const api = getGithubAPI();
    if (!api) {
        openVaultModal();
        return;
    }
    
    isLoading = true;
    document.getElementById('fileTree').innerHTML =
        `<div class="loading"><div class="spinner"></div><div>Загрузка...</div></div>`;
    
    try {
        const res = await fetch(
            `${api}/git/trees/main?recursive=1&_=${Date.now()}`,
            { headers: authHeaders() }
        );
        
        if (res.status === 401) throw new Error('Токен недействителен (401).');
        if (res.status === 403) throw new Error('Доступ запрещён (403). Добавьте токен.');
        if (res.status === 404) throw new Error('Репозиторий не найден (404).');
        if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
        
        const data = await res.json();
        fileStructure = data.tree.filter(i =>
            i.type === 'tree' || (i.type === 'blob' && isTextFile(i.path))
        );
        
        // Load collapsed state from user prefs
        if (currentUser) {
            try {
                const userDoc = await db.collection('users').doc(currentUser.uid).get();
                const savedState = userDoc.data()?.collapsedFolders || [];
                collapsedFolders = new Set(savedState);
            } catch (e) {
                console.error('Error loading collapsed state:', e);
            }
        }
        
        renderFileTree();
    } catch (err) {
        console.error(err);
        document.getElementById('fileTree').innerHTML = `
            <div class="error">${err.message}<br><br>
            <small style="cursor:pointer;text-decoration:underline" onclick="openTokenModal()">Настроить токен →</small></div>`;
    } finally {
        isLoading = false;
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// FILE TREE
// ══════════════════════════════════════════════════════════════════════════════

function renderFileTree() {
    document.getElementById('fileTree').innerHTML = renderTreeHTML(buildTree(fileStructure));
    attachTreeHandlers();
}

function buildTree(items) {
    const tree = {};
    items.forEach(item => {
        const parts = item.path.split('/');
        let cur = tree;
        parts.forEach((part, i) => {
            if (!cur[part]) cur[part] = {
                name: part,
                path: parts.slice(0, i + 1).join('/'),
                type: i === parts.length - 1 ? item.type : 'tree',
                children: {}
            };
            cur = cur[part].children;
        });
    });
    return tree;
}

function getFileIcon(name) {
    const ext = name.split('.').pop().toLowerCase();
    const codeExts = new Set(['js','ts','jsx','tsx','py','rb','go','rs','java','cpp','c','h','cs','php','swift','kt','dart','r']);
    const webExts  = new Set(['html','css','scss','less','xml','vue','svelte']);
    const dataExts = new Set(['json','yaml','yml','toml','sql','graphql']);
    
    if (ext === 'md' || ext === 'markdown')
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;
    if (codeExts.has(ext))
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>`;
    if (webExts.has(ext))
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`;
    if (dataExts.has(ext))
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7v10c0 2 1 3 3 3h10c2 0 3-1 3-3V7c0-2-1-3-3-3H7C5 4 4 5 4 7z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16"/></svg>`;
    
    return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>`;
}

function renderTreeHTML(tree, level = 0) {
    let html = '';
    Object.entries(tree)
        .sort((a, b) => {
            const aF = a[1].type === 'tree', bF = b[1].type === 'tree';
            if (aF && !bF) return -1;
            if (!aF && bF) return 1;
            return a[0].localeCompare(b[0]);
        })
        .forEach(([, node]) => {
            const pad = `padding-left:${level * 16 + 10}px`;
            if (node.type === 'tree') {
                const col = collapsedFolders.has(node.path);
                html += `
                    <div class="tree-item folder" style="${pad}" data-path="${node.path}">
                        <svg class="chevron-icon ${col?'':'open'}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
                        <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/></svg>
                        <span>${node.name}</span>
                    </div>
                    <div class="folder-children ${col?'collapsed':''}" data-parent="${node.path}">${renderTreeHTML(node.children, level+1)}</div>`;
            } else {
                const ext = node.name.split('.').pop().toLowerCase();
                const displayName = (ext === 'md' || ext === 'markdown') ? node.name.replace(/\.(md|markdown)$/i, '') : node.name;
                html += `
                    <div class="tree-item file ${currentFile===node.path?'active':''}" style="${pad}" data-path="${node.path}">
                        ${getFileIcon(node.name)}
                        <span>${displayName}</span>
                    </div>`;
            }
        });
    return html;
}

async function saveCollapsedState() {
    if (!currentUser) return;
    
    try {
        await db.collection('users')
            .doc(currentUser.uid)
            .set({ collapsedFolders: [...collapsedFolders] }, { merge: true });
    } catch (error) {
        console.error('Error saving collapsed state:', error);
    }
}

function attachTreeHandlers() {
    document.querySelectorAll('.tree-item.folder').forEach(item => {
        item.addEventListener('click', async () => {
            const path = item.getAttribute('data-path');
            const childEl = document.querySelector(`.folder-children[data-parent="${path}"]`);
            const chev    = item.querySelector('.chevron-icon');
            
            if (collapsedFolders.has(path)) {
                collapsedFolders.delete(path);
                childEl.classList.remove('collapsed');
                chev.classList.add('open');
            } else {
                collapsedFolders.add(path);
                childEl.classList.add('collapsed');
                chev.classList.remove('open');
            }
            
            await saveCollapsedState();
        });
    });
    
    document.querySelectorAll('.tree-item.file').forEach(item => {
        item.addEventListener('click', e => {
            const path = item.getAttribute('data-path');
            openFileInTab(path, e.ctrlKey || e.metaKey);
        });
        // Middle-click → new tab
        item.addEventListener('mousedown', e => {
            if (e.button === 1) {
                e.preventDefault();
                const path = item.getAttribute('data-path');
                openFileInTab(path, true);
            }
        });
    });
}

// ══════════════════════════════════════════════════════════════════════════════
// MARKED SETUP
// ══════════════════════════════════════════════════════════════════════════════

function setupMarked() {
    marked.setOptions({
        highlight: (code, lang) => {
            if (lang && hljs.getLanguage(lang)) {
                try { return hljs.highlight(code, { language: lang }).value; } catch {}
            }
            return hljs.highlightAuto(code).value;
        },
        breaks: true,
        gfm: true
    });
}

// [ПРОДОЛЖЕНИЕ СЛЕДУЕТ В ЧАСТИ 2...]// ══════════════════════════════════════════════════════════════════════════════
// LOAD FILE
// ══════════════════════════════════════════════════════════════════════════════

async function loadFile(path, forceReload = false) {
    setEditButtons(false);

    // Update active tab's path
    const activeTab = tabs.find(t => t.id === activeTabId);
    if (activeTab && activeTab.path !== path) {
        activeTab.path = path;
        renderTabBar();
    }

    if (!forceReload && fileCache.has(path)) {
        const c = fileCache.get(path);
        // ── FIX: set currentFile BEFORE displayContent so CM renders the right file ──
        currentFile    = path;
        currentFileSha = c.sha;

        // Check for a pending draft and restore it if present
        if (typeof AS !== 'undefined' && AS.hasPendingDraft(path, c.raw)) {
            const draft = AS.load(path);
            // Load draft into editor but keep GitHub version in cache
            displayContent(c.fileName, c.folderPath, c.html);
            // After editor is created, inject draft content
            setTimeout(() => {
                if (typeof leSetContent === 'function' && currentFile === path) {
                    leSetContent(draft.content);
                    _leDirty = true;
                    if (typeof _leOnDirty === 'function') _leOnDirty();
                }
            }, 80);
        } else {
            displayContent(c.fileName, c.folderPath, c.html);
        }

        setEditButtons(true);
        setEditButtons(true);
        // Restore scroll position
        const body = document.querySelector('.content-body');
        if (body && activeTab) setTimeout(() => { body.scrollTop = activeTab.scrollTop || 0; }, 0);
        return;
    }
    
    document.getElementById('contentArea').innerHTML =
        `<div class="loading fade-in"><div class="spinner"></div><div>Загрузка...</div></div>`;
    
    try {
        const api = getGithubAPI();
        const res = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
        
        if (!res.ok) throw new Error(`Failed to load file: ${res.status}`);
        
        const data = await res.json();
        const raw  = decodeBase64UTF8(data.content);
        const sha  = data.sha;
        const fileName   = path.split('/').pop();
        const folderPath = path.split('/').slice(0, -1).join(' / ');

        let html;
        if (isMarkdown(path)) {
            const links = [];
            const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
            let m;
            while ((m = linkRe.exec(raw)) !== null) links.push(m[1].trim());
            linkCache.set(path, links);
            
            const processed = raw.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                const [lp, dt] = link.split('|');
                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
            });
            html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
        } else {
            html = buildCodeView(raw, path);
        }

        fileCache.set(path, { fileName, folderPath, html, raw, sha });
        currentFileSha = sha;
        currentFile = path;
        displayContent(fileName, folderPath, html);
        setEditButtons(true);
    } catch (err) {
        console.error(err);
        document.getElementById('contentArea').innerHTML =
            `<div class="error fade-in"><strong>Ошибка загрузки файла</strong><br>${err.message}</div>`;
    }
}

function buildCodeView(raw, path) {
    const lang = getFileLang(path);
    let highlighted;
    try {
        if (lang !== 'plaintext' && hljs.getLanguage(lang)) {
            highlighted = hljs.highlight(raw, { language: lang }).value;
        } else {
            highlighted = hljs.highlightAuto(raw).value;
        }
    } catch { highlighted = escapeHtml(raw); }
    
    const lines = raw.split('\n').length;
    return `<div class="code-view">
        <div class="code-header">
            <span class="code-lang-badge">${lang}</span>
            <span class="code-lines-badge">${lines} lines</span>
        </div>
        <pre class="hljs code-pre"><code>${highlighted}</code></pre>
    </div>`;
}

function decodeBase64UTF8(b64) {
    const clean = b64.replace(/\s/g, '');
    const binary = atob(clean);
    const bytes  = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
}

function encodeBase64UTF8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => bin += String.fromCharCode(b));
    return btoa(bin);
}

// ══════════════════════════════════════════════════════════════════════════════
// DISPLAY
// ══════════════════════════════════════════════════════════════════════════════

function displayContent(fileName, folderPath, html) {
    const fp = document.getElementById('navFilepath');
    if (fp) {
        if (folderPath) {
            fp.innerHTML = `<span style="opacity:.45">${folderPath.replace(/ \/ /g,' <span class="nav-sep">/</span> ')}</span><span class="nav-sep"> / </span><span class="nav-fname" title="Нажмите чтобы переименовать">${fileName}</span>`;
        } else {
            fp.innerHTML = `<span class="nav-fname" title="Нажмите чтобы переименовать">${fileName}</span>`;
        }
        const fnameEl = fp.querySelector('.nav-fname');
        if (fnameEl && isMarkdown(currentFile)) {
            fnameEl.addEventListener('click', () => startInlineRename(fnameEl, fileName));
        }
    }

    const contentArea = document.getElementById('contentArea');
    const cached = currentFile ? fileCache.get(currentFile) : null;

    // ── Live Editor mode: use CodeMirror for all editable files ──
    if (cached && cached.raw !== undefined && window.CodeMirror) {
        contentArea.innerHTML = '';
        leCreate(contentArea, cached.raw, currentFile);
        // Edit button not needed — always editable
        document.getElementById('editBtn').style.display   = 'none';
        document.getElementById('saveBtn').style.display   = 'none';
        document.getElementById('cancelBtn').style.display = 'none';
        isEditMode = false;
        updateStatusBar();
        syncTreeHighlight(currentFile);   // ← always sync after render
        return;
    }

    // ── Fallback: static HTML ──
    contentArea.innerHTML = `<div class="fade-in">${html}</div>`;
    attachWikiLinkHandlers();
    updateStatusBar();
    syncTreeHighlight(currentFile);       // ← always sync after render
}

// ── Sync sidebar tree highlight to match the currently open file ──
function syncTreeHighlight(path) {
    if (!path) return;
    document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
    const ti = document.querySelector(`.tree-item[data-path="${path}"]`);
    if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
}

function setEditButtons(show) {
    document.getElementById('editBtn').style.display   = show ? 'flex' : 'none';
    document.getElementById('saveBtn').style.display   = 'none';
    document.getElementById('cancelBtn').style.display = 'none';
    setStatusMode(show ? 'read' : 'none');
}

// ══════════════════════════════════════════════════════════════════════════════
// STATUS BAR
// ══════════════════════════════════════════════════════════════════════════════

function updateStatusBar() {
    const cached = currentFile ? fileCache.get(currentFile) : null;
    if (!cached) {
        document.getElementById('statusWordsText').textContent = '—';
        document.getElementById('statusLinksText').textContent = '0 backlinks';
        return;
    }
    
    const raw = cached.raw || '';
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    const chars = raw.length;
    document.getElementById('statusWordsText').textContent = `${words} words  ·  ${chars} chars`;
    
    const links = linkCache.get(currentFile) || [];
    document.getElementById('statusLinksText').textContent = `${links.length} backlinks`;
}

function setStatusMode(mode) {
    const el   = document.getElementById('statusMode');
    const text = document.getElementById('statusModeText');
    if (!el || !text) return;
    
    if (mode === 'edit') {
        el.classList.add('editing');
        el.innerHTML = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="11" height="11"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg><span id="statusModeText">Editing</span>`;
    } else if (mode === 'read') {
        el.classList.remove('editing');
        el.innerHTML = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="11" height="11"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg><span id="statusModeText">Reading</span>`;
    } else {
        el.classList.remove('editing');
        el.innerHTML = `<span id="statusModeText">—</span>`;
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// EDIT MODE
// ══════════════════════════════════════════════════════════════════════════════

function toggleEditMode() {
    if (!getTokenLocally()) {
        openTokenModal();
        showToast('Сначала введите токен', 'error');
        return;
    }
    
    isEditMode = true;
    const cached = fileCache.get(currentFile);
    const content = cached?.raw || '';
    
    document.getElementById('contentArea').innerHTML = `
        <div class="editor-wrap fade-in">
            <textarea id="mdEditor" spellcheck="false">${escapeHtml(content)}</textarea>
            <div class="editor-hint">Ctrl+S · Esc отмена</div>
        </div>`;
    
    document.getElementById('editBtn').style.display   = 'none';
    document.getElementById('saveBtn').style.display   = 'flex';
    document.getElementById('cancelBtn').style.display = 'flex';
    setStatusMode('edit');
    
    const ta = document.getElementById('mdEditor');
    ta.focus();
    ta.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            saveFile();
        }
        if (e.key === 'Tab') {
            e.preventDefault();
            const s = ta.selectionStart, en = ta.selectionEnd;
            ta.value = ta.value.substring(0, s) + '    ' + ta.value.substring(en);
            ta.selectionStart = ta.selectionEnd = s + 4;
        }
    });
}

function cancelEdit() {
    isEditMode = false;
    const c = fileCache.get(currentFile);
    if (c) displayContent(c.fileName, c.folderPath, c.html);
    setEditButtons(true);
}

async function saveFile() {
    if (!getTokenLocally()) {
        openTokenModal();
        return;
    }
    if (!currentFile || !currentFileSha) return;
    
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    
    const newContent = ta.value;
    const saveBtn = document.getElementById('saveBtn');
    saveBtn.classList.add('loading');
    
    try {
        const api = getGithubAPI();
        const res = await fetch(`${api}/contents/${currentFile}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Update ${currentFile.split('/').pop()}`,
                content: encodeBase64UTF8(newContent),
                sha: currentFileSha
            })
        });
        
        if (!res.ok) {
            const e = await res.json();
            throw new Error(e.message || `HTTP ${res.status}`);
        }
        
        const data     = await res.json();
        const newSha   = data.content.sha;
        const fileName   = currentFile.split('/').pop();
        const folderPath = currentFile.split('/').slice(0, -1).join(' / ');

        let html;
        if (isMarkdown(currentFile)) {
            const links = [];
            const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
            let m;
            while ((m = linkRe.exec(newContent)) !== null) links.push(m[1].trim());
            linkCache.set(currentFile, links);
            
            const processed = newContent.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                const [lp, dt] = link.split('|');
                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
            });
            html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
        } else {
            html = buildCodeView(newContent, currentFile);
        }

        fileCache.set(currentFile, { fileName, folderPath, html, raw: newContent, sha: newSha });
        currentFileSha = newSha;
        isEditMode = false;
        displayContent(fileName, folderPath, html);
        setEditButtons(true);
        showToast('Сохранено ✓');
    } catch (err) {
        console.error(err);
        showToast(`Ошибка: ${err.message}`, 'error');
    } finally {
        saveBtn.classList.remove('loading');
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// RENAME FILE
// ══════════════════════════════════════════════════════════════════════════════

function startInlineRename(fnameEl, fileName) {
    if (isEditMode) return; // don't rename while editing content
    if (fnameEl.querySelector('input')) return; // already editing

    // Strip .md extension for display
    const ext = currentFile.split('.').pop();
    const displayName = (ext === 'md' || ext === 'markdown')
        ? fileName.replace(/\.(md|markdown)$/i, '')
        : fileName;

    // Replace span content with input
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'nav-rename-input';
    input.value = displayName;

    // Size input to content
    input.style.width = Math.max(80, displayName.length * 8 + 24) + 'px';

    fnameEl.textContent = '';
    fnameEl.appendChild(input);
    input.focus();
    input.select();

    let committed = false;

    function commit() {
        if (committed) return;
        committed = true;
        const newName = input.value.trim();
        if (!newName || newName === displayName) {
            // Restore original
            fnameEl.textContent = fileName;
            fnameEl.addEventListener('click', () => startInlineRename(fnameEl, fileName));
            return;
        }
        renameFile(currentFile, newName + (ext === 'md' || ext === 'markdown' ? '.md' : '.' + ext));
    }

    function cancel() {
        if (committed) return;
        committed = true;
        fnameEl.textContent = fileName;
        fnameEl.addEventListener('click', () => startInlineRename(fnameEl, fileName));
    }

    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        // Auto-resize
        input.style.width = Math.max(80, input.value.length * 8 + 24) + 'px';
    });
    input.addEventListener('input', () => {
        input.style.width = Math.max(80, input.value.length * 8 + 24) + 'px';
    });
    input.addEventListener('blur', commit);
}

async function renameFile(oldPath, newFileName) {
    if (!getTokenLocally()) { openTokenModal(); return; }

    const folder     = oldPath.split('/').slice(0, -1).join('/');
    const newPath    = folder ? `${folder}/${newFileName}` : newFileName;

    if (newPath === oldPath) return;

    // Check if name already taken
    const conflict = fileStructure.find(i =>
        i.path.toLowerCase() === newPath.toLowerCase() && i.type === 'blob'
    );
    if (conflict) {
        showToast(`Файл «${newFileName}» уже существует`, 'error');
        loadFile(oldPath, true); // re-render to restore nav
        return;
    }

    const api = getGithubAPI();
    showToast(`Переименование...`);

    try {
        // 1. Get current content (need raw + sha)
        const cached = fileCache.get(oldPath);
        let raw = cached?.raw;
        let sha = cached?.sha || currentFileSha;

        if (!raw) {
            const res = await fetch(`${api}/contents/${oldPath}?_=${Date.now()}`, { headers: authHeaders() });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            raw = decodeBase64UTF8(data.content);
            sha = data.sha;
        }

        // 2. Create file at new path
        const createRes = await fetch(`${api}/contents/${newPath}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Rename ${oldPath.split('/').pop()} → ${newFileName}`,
                content: encodeBase64UTF8(raw)
            })
        });
        if (!createRes.ok) {
            const e = await createRes.json();
            throw new Error(e.message || `Create failed: ${createRes.status}`);
        }
        const createData = await createRes.json();
        const newSha = createData.content.sha;

        // 3. Delete old file
        const deleteRes = await fetch(`${api}/contents/${oldPath}`, {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Remove ${oldPath.split('/').pop()} (renamed)`,
                sha
            })
        });
        if (!deleteRes.ok) {
            const e = await deleteRes.json();
            throw new Error(e.message || `Delete failed: ${deleteRes.status}`);
        }

        // 4. Update local state
        // Remove old entry, add new
        const idx = fileStructure.findIndex(i => i.path === oldPath);
        if (idx !== -1) fileStructure[idx] = { path: newPath, type: 'blob', sha: newSha };

        // Migrate cache
        if (fileCache.has(oldPath)) {
            const c = fileCache.get(oldPath);
            const newFName = newPath.split('/').pop();
            const newFolderPath = newPath.split('/').slice(0, -1).join(' / ');
            fileCache.delete(oldPath);
            fileCache.set(newPath, { ...c, fileName: newFName, folderPath: newFolderPath, sha: newSha });
        }
        if (linkCache.has(oldPath)) {
            const links = linkCache.get(oldPath);
            linkCache.delete(oldPath);
            linkCache.set(newPath, links);
        }

        // Update any tabs pointing to old path
        tabs.forEach(t => { if (t.path === oldPath) t.path = newPath; });

        // Update currentFile
        currentFile = newPath;
        currentFileSha = newSha;

        // Re-render tree
        renderFileTree();

        // Re-display with new name
        const cached2 = fileCache.get(newPath);
        if (cached2) displayContent(cached2.fileName, cached2.folderPath, cached2.html);

        renderTabBar();

        // Highlight new tree item
        setTimeout(() => {
            document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
            const ti = document.querySelector(`.tree-item[data-path="${newPath}"]`);
            if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        }, 50);

        showToast(`Переименовано → ${newFileName} ✓`);

    } catch (err) {
        console.error(err);
        showToast(`Ошибка: ${err.message}`, 'error');
        // Restore nav
        loadFile(oldPath);
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// TABS
// ══════════════════════════════════════════════════════════════════════════════

function genTabId() {
    return 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}

function initTabs() {
    tabs = [];
    activeTabId = null;
    const id = genTabId();
    tabs.push({ id, path: null, scrollTop: 0 });
    activeTabId = id;
    renderTabBar();
}

function createNewTab() {
    const id = genTabId();
    tabs.push({ id, path: null, scrollTop: 0 });
    activeTabId = id;
    renderTabBar();
    showEmptyTab();
}

function openFileInTab(path, newTab = false) {
    // Auto-save draft of current file before leaving
    if (currentFile && typeof AS !== 'undefined' && typeof leGetContent === 'function') {
        const content = leGetContent();
        if (content !== null) AS.save(currentFile, content);
    }

    if (isEditMode) cancelEdit();

    if (newTab) {
        const id = genTabId();
        tabs.push({ id, path, scrollTop: 0 });
        activeTabId = id;
    } else {
        if (tabs.length === 0) {
            const id = genTabId();
            tabs.push({ id, path, scrollTop: 0 });
            activeTabId = id;
        } else {
            const active = tabs.find(t => t.id === activeTabId);
            if (active) active.path = path;
        }
    }

    renderTabBar();
    loadFile(path);
    // Tree highlight is handled inside displayContent via syncTreeHighlight()
}

function switchTab(tabId) {
    // Save draft of current file before switching
    if (currentFile && typeof AS !== 'undefined' && typeof leGetContent === 'function') {
        const content = leGetContent();
        if (content !== null) AS.save(currentFile, content);
    }

    // Save scroll position of current tab
    if (activeTabId) {
        const body = document.querySelector('.content-body');
        const cur = tabs.find(t => t.id === activeTabId);
        if (cur && body) cur.scrollTop = body.scrollTop;
    }

    activeTabId = tabId;
    renderTabBar();

    const tab = tabs.find(t => t.id === tabId);
    if (tab && tab.path) {
        loadFile(tab.path);
        // Tree highlight handled by displayContent → syncTreeHighlight
    } else {
        showEmptyTab();
        document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
    }
}

function closeTab(tabId) {
    const idx = tabs.findIndex(t => t.id === tabId);
    if (idx === -1) return;
    tabs.splice(idx, 1);

    if (tabs.length === 0) {
        createNewTab();
        return;
    }

    if (activeTabId === tabId) {
        const newIdx = Math.min(idx, tabs.length - 1);
        switchTab(tabs[newIdx].id);
    } else {
        renderTabBar();
    }
}

function renderTabBar() {
    const list = document.getElementById('tabList');
    if (!list) return;

    list.innerHTML = tabs.map(tab => {
        const name = tab.path
            ? tab.path.split('/').pop().replace(/\.(md|markdown)$/i, '')
            : 'Новая вкладка';
        const isActive = tab.id === activeTabId;
        return `<div class="tab-item ${isActive ? 'active' : ''}" data-tab="${tab.id}">
            <span class="tab-title">${escapeHtml(name)}</span>
            <button class="tab-close" data-tab="${tab.id}" title="Закрыть (Ctrl+W)">×</button>
        </div>`;
    }).join('');

    list.querySelectorAll('.tab-item').forEach(el => {
        el.addEventListener('click', e => {
            if (!e.target.classList.contains('tab-close')) switchTab(el.dataset.tab);
        });
        // Middle-click closes tab
        el.addEventListener('mousedown', e => {
            if (e.button === 1) { e.preventDefault(); closeTab(el.dataset.tab); }
        });
    });
    list.querySelectorAll('.tab-close').forEach(el => {
        el.addEventListener('click', e => { e.stopPropagation(); closeTab(el.dataset.tab); });
    });

    // Scroll active tab into view
    const activeEl = list.querySelector('.tab-item.active');
    if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}

function showEmptyTab() {
    isEditMode = false;
    currentFile = null;
    currentFileSha = null;
    setEditButtons(false);
    const fp = document.getElementById('navFilepath');
    if (fp) fp.innerHTML = `<span style="opacity:.5">Выберите файл</span>`;
    document.getElementById('contentArea').innerHTML = `
        <div class="welcome fade-in">
            <div class="welcome-icon">📝</div>
            <h2>Новая вкладка</h2>
            <p>Выберите файл из боковой панели или перейдите по вики-ссылке</p>
        </div>`;
    updateStatusBar();
}

// ══════════════════════════════════════════════════════════════════════════════
// WIKI LINKS
// ══════════════════════════════════════════════════════════════════════════════

function attachWikiLinkHandlers() {
    document.querySelectorAll('.wiki-link').forEach(link => {
        const name = link.getAttribute('data-note');
        const file = fileStructure.find(i =>
            i.path.split('/').pop().replace(/\.(md|markdown)$/i,'').toLowerCase() === name.toLowerCase()
            && i.type === 'blob'
        );

        // Style unresolved links differently (like Obsidian)
        if (!file) {
            link.classList.add('wiki-link-unresolved');
            link.title = `Создать заметку: ${name}`;
        }

        link.addEventListener('click', async e => {
            e.preventDefault();
            if (file) {
                // Navigate to existing note (Ctrl+click → new tab)
                openFileInTab(file.path, e.ctrlKey || e.metaKey);
            } else {
                // Create new note (like Obsidian)
                await createNoteFromWikiLink(name);
            }
        });
    });
}

async function createNoteFromWikiLink(noteName) {
    if (!getTokenLocally()) {
        openTokenModal();
        showToast('Сначала введите токен для создания заметок', 'error');
        return;
    }

    const api = getGithubAPI();
    if (!api) return;

    // Determine path — put in root or same folder as current file
    const folder = currentFile ? currentFile.split('/').slice(0, -1).join('/') : '';
    const filePath = folder ? `${folder}/${noteName}.md` : `${noteName}.md`;

    // Check it really doesn't exist (case-insensitive)
    const exists = fileStructure.find(i =>
        i.path.toLowerCase() === filePath.toLowerCase() && i.type === 'blob'
    );
    if (exists) {
        loadFile(exists.path);
        return;
    }

    showToast(`Создаю заметку «${noteName}»...`);

    try {
        const initialContent = `# ${noteName}\n\n`;
        const res = await fetch(`${api}/contents/${filePath}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Create ${noteName}.md`,
                content: encodeBase64UTF8(initialContent)
            })
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || `HTTP ${res.status}`);
        }

        const data = await res.json();
        showToast(`Заметка «${noteName}» создана ✓`);

        // Add to fileStructure so it appears in tree immediately
        fileStructure.push({ path: filePath, type: 'blob', sha: data.content.sha });

        // Pre-cache it
        const fileName   = filePath.split('/').pop();
        const folderPath = filePath.split('/').slice(0, -1).join(' / ');
        const processed  = initialContent.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
            const [lp, dt] = link.split('|');
            return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
        });
        fileCache.set(filePath, {
            fileName, folderPath,
            html: `<div class="markdown-content">${marked.parse(processed)}</div>`,
            raw: initialContent,
            sha: data.content.sha
        });
        linkCache.set(filePath, []);

        // Re-render tree and navigate
        renderFileTree();
        loadFile(filePath);
        setTimeout(() => {
            const ti = document.querySelector(`.tree-item[data-path="${filePath}"]`);
            if (ti) {
                ti.classList.add('active');
                ti.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }, 100);

    } catch (err) {
        console.error(err);
        showToast(`Ошибка создания: ${err.message}`, 'error');
    }
}

// ══════════════════════════════════════════════════════════════════════════════
// GRAPH VIEW
// ══════════════════════════════════════════════════════════════════════════════

let graphSimulation = null;

async function openGraph() {
    const panel = document.getElementById('graphPanel');
    panel.classList.add('open');
    document.getElementById('graphLoading').style.display = 'flex';
    document.getElementById('graphSubtitle').textContent  = 'Загрузка заметок...';

    const api     = getGithubAPI();
    const mdFiles = fileStructure.filter(i => i.type === 'blob' && isMarkdown(i.path));

    let loaded = 0, total = mdFiles.length;
    for (const f of mdFiles) {
        if (!linkCache.has(f.path)) {
            try {
                const res = await fetch(`${api}/contents/${f.path}?_=${Date.now()}`, { headers: authHeaders() });
                if (res.ok) {
                    const data = await res.json();
                    const md   = decodeBase64UTF8(data.content);
                    const sha  = data.sha;
                    const links = [];
                    const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
                    let m;
                    while ((m = re.exec(md)) !== null) links.push(m[1].trim());
                    linkCache.set(f.path, links);
                    
                    if (!fileCache.has(f.path)) {
                        const fileName   = f.path.split('/').pop();
                        const folderPath = f.path.split('/').slice(0, -1).join(' / ');
                        const processed  = md.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                            const [lp, dt] = link.split('|');
                            return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
                        });
                        fileCache.set(f.path, {
                            fileName,
                            folderPath,
                            html: `<div class="markdown-content">${marked.parse(processed)}</div>`,
                            raw: md,
                            sha
                        });
                    }
                }
            } catch {}
        }
        loaded++;
        document.getElementById('graphSubtitle').textContent = `Загрузка... ${loaded}/${total}`;
    }
    
    document.getElementById('graphLoading').style.display = 'none';
    renderGraph(mdFiles);
}

function closeGraph() {
    document.getElementById('graphPanel').classList.remove('open');
    if (graphSimulation) {
        graphSimulation.stop();
        graphSimulation = null;
    }
    d3.select('#graphSvg').selectAll('*').remove();
}

function renderGraph(mdFiles) {
    const svg = d3.select('#graphSvg');
    const W   = svg.node().clientWidth  || window.innerWidth;
    const H   = svg.node().clientHeight || window.innerHeight - 52;
    svg.selectAll('*').remove();

    const nameToPath = {};
    mdFiles.forEach(f => {
        nameToPath[f.path.split('/').pop().replace(/\.(md|markdown)$/i,'').toLowerCase()] = f.path;
    });

    const nodes = mdFiles.map(f => ({
        id: f.path,
        isCurrent: f.path === currentFile,
        name: f.path.split('/').pop().replace(/\.(md|markdown)$/i,'')
    }));

    const links = [];
    const seen = new Set();
    linkCache.forEach((linkedNames, sourcePath) => {
        linkedNames.forEach(name => {
            const targetPath = nameToPath[name.toLowerCase()];
            if (targetPath && targetPath !== sourcePath) {
                const key = [sourcePath, targetPath].sort().join('→');
                if (!seen.has(key)) {
                    seen.add(key);
                    links.push({ source: sourcePath, target: targetPath });
                }
            }
        });
    });

    const degree = {};
    links.forEach(l => {
        degree[l.source] = (degree[l.source] || 0) + 1;
        degree[l.target] = (degree[l.target] || 0) + 1;
    });

    const folders = [...new Set(mdFiles.map(f => f.path.split('/').slice(0,-1).join('/')))];
    const palette = ['#7aa2f7','#bb9af7','#9ece6a','#f7768e','#e0af68','#2ac3de','#ff9e64','#73daca'];
    const colorMap = {};
    folders.forEach((folder, i) => {
        colorMap[folder] = palette[i % palette.length];
    });
    const nodeColor = d => colorMap[d.id.split('/').slice(0,-1).join('/')] || '#7aa2f7';

    const g = svg.append('g');
    svg.call(d3.zoom().scaleExtent([.1, 4]).on('zoom', e => g.attr('transform', e.transform)));

    const linkSel = g.append('g').selectAll('line').data(links).join('line')
        .attr('class', 'graph-link').attr('stroke-width', 1);

    const nodeSel = g.append('g').selectAll('g').data(nodes).join('g').attr('class', 'graph-node')
        .call(d3.drag()
            .on('start', (e, d) => {
                if (!e.active) sim.alphaTarget(.3).restart();
                d.fx = d.x;
                d.fy = d.y;
            })
            .on('drag',  (e, d) => {
                d.fx = e.x;
                d.fy = e.y;
            })
            .on('end',   (e, d) => {
                if (!e.active) sim.alphaTarget(0);
                d.fx = null;
                d.fy = null;
            }))
        .on('click', (e, d) => {
            closeGraph();
            openFileInTab(d.id, e.ctrlKey || e.metaKey);
        });

    nodeSel.append('circle')
        .attr('r', d => 4 + Math.sqrt((degree[d.id] || 0)) * 2)
        .attr('fill', d => d.isCurrent ? '#f7768e' : nodeColor(d))
        .attr('fill-opacity', .9)
        .attr('stroke', '#18181a')
        .attr('stroke-width', 1.5);

    nodeSel.append('text')
        .attr('class', 'graph-label')
        .attr('x', 0)
        .attr('y', d => -(6 + Math.sqrt((degree[d.id] || 0)) * 2))
        .attr('text-anchor', 'middle')
        .text(d => d.name);

    const sim = d3.forceSimulation(nodes)
        .force('link',      d3.forceLink(links).id(d => d.id).distance(80).strength(.4))
        .force('charge',    d3.forceManyBody().strength(-180))
        .force('center',    d3.forceCenter(W / 2, H / 2))
        .force('collision', d3.forceCollide(d => 8 + Math.sqrt((degree[d.id] || 0)) * 2))
        .on('tick', () => {
            linkSel
                .attr('x1', d => d.source.x)
                .attr('y1', d => d.source.y)
                .attr('x2', d => d.target.x)
                .attr('y2', d => d.target.y);
            nodeSel.attr('transform', d => `translate(${d.x},${d.y})`);
        });

    graphSimulation = sim;
    document.getElementById('graphSubtitle').textContent = `${nodes.length} заметок · ${links.length} связей`;
}

// ══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════════════════════

function showToast(msg, type = 'success') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = `toast ${type} show`;
    setTimeout(() => t.classList.remove('show'), 3000);
}

function escapeHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ══════════════════════════════════════════════════════════════════════════════
// KEYBOARD SHORTCUTS
// ══════════════════════════════════════════════════════════════════════════════

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        if (isEditMode) cancelEdit();
        else if (document.getElementById('graphPanel').classList.contains('open')) closeGraph();
        else if (!document.getElementById('vaultModal').classList.contains('hidden')) closeVaultModal();
        else if (!document.getElementById('tokenModal').classList.contains('hidden')) closeTokenModal();
        else if (!document.getElementById('authModal').classList.contains('hidden')) {
            // Do nothing - don't allow closing auth modal with Escape
        }
    }
    
    if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !isEditMode) {
        e.preventDefault();
        refreshRepository();
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 't') {
        e.preventDefault();
        createNewTab();
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'w' && !isEditMode) {
        e.preventDefault();
        if (activeTabId) closeTab(activeTabId);
    }
});

console.log('🚀 Notes Garden with Firebase loaded successfully!');
