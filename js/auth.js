// ═══════════════════════════════════════════════════════════════════════════════
// AUTH.JS — Firebase Authentication (sign-in, sign-out, UI updates)
// Depends on: firebase-config.js (auth, db, githubProvider)
//             state.js (currentUser)
//             firestore.js (loadUserData, saveGithubToken)
//             ui.js (showToast)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Auth State Observer ───────────────────────────────────────────────────────
auth.onAuthStateChanged(async (user) => {
    if (user) {
        currentUser = user;
        window.currentUser = user;
        console.log('✅ User signed in:', user.email || user.uid);

        const authModal = document.getElementById('authModal');
        authModal.classList.add('hidden');
        authModal.style.display = '';
        updateUserDisplay(user);

        const ca = document.getElementById('contentArea');
        if (ca && ca.querySelector('.welcome-cta')) {
            ca.innerHTML = `
            <div class="welcome fade-in">
                <div class="welcome-logo">
                    <svg viewBox="0 0 44 44" fill="none"><rect x="4" y="11" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.12)" stroke="rgba(124,106,247,0.35)" stroke-width="1.5"/><rect x="9" y="6" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.85)"/><line x1="15" y1="15" x2="29" y2="15" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="21" x2="29" y2="21" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="27" x2="24" y2="27" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/></svg>
                </div>
                <h2 class="welcome-brand">Leaf</h2>
                <p class="welcome-tagline" style="opacity:.5">Выберите файл из панели слева</p>
            </div>`;
        }

        if (user.isAnonymous) {
            showSandboxBanner();
        } else {
            hideSandboxBanner();
        }

        await loadUserData();
        if (window.showSetupGuide) setTimeout(showSetupGuide, 200);

        const name = user.isAnonymous ? 'Гость' : (user.displayName || 'Пользователь');
        showToast(`Привет, ${name}! 👋`);
    } else {
        currentUser = null;
        window.currentUser = null;
        console.log('❌ User signed out');
        document.getElementById('authModal').classList.remove('hidden');
        clearUserDisplay();
        clearContent();
    }
});

// ── Sign-In Methods ───────────────────────────────────────────────────────────

async function signInWithGithub() {
    try {
        showToast('Вход через GitHub...');
        const result = await auth.signInWithPopup(githubProvider);
        const token = result.credential?.accessToken;
        if (token) {
            await saveGithubToken(token);
            console.log('✅ GitHub token saved automatically via OAuth');
        } else {
            console.warn('⚠️ GitHub token not returned from OAuth');
        }
    } catch (error) {
        console.error('GitHub sign in error:', error);
        if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') return;
        if (error.code === 'auth/account-exists-with-different-credential') {
            showToast('Этот email уже привязан к другому аккаунту.', 'error');
            return;
        }
        showToast('Ошибка входа: ' + error.message, 'error');
    }
}

async function signInAnonymously() {
    try {
        showToast('Входим в режим Sandbox...');
        await auth.signInAnonymously();
    } catch (error) {
        console.error('Anonymous sign in error:', error);
        showToast('Ошибка входа: ' + error.message, 'error');
    }
}

async function signOut() {
    try {
        localStorage.removeItem('github_token');
        await auth.signOut();
        showToast('Вы вышли из аккаунта');
    } catch (error) {
        console.error('Sign out error:', error);
        showToast('Ошибка выхода: ' + error.message, 'error');
    }
}

// ── Sandbox Banner ────────────────────────────────────────────────────────────

function showSandboxBanner() {
    if (document.getElementById('sandboxBanner')) return;
    const banner = document.createElement('div');
    banner.id = 'sandboxBanner';
    banner.style.cssText = `
        position: fixed; bottom: 0; left: 0; right: 0; z-index: 200;
        background: linear-gradient(90deg, rgba(124,106,247,0.15), rgba(124,106,247,0.08));
        border-top: 1px solid rgba(124,106,247,0.25);
        padding: 10px 20px;
        display: flex; align-items: center; justify-content: space-between;
        gap: 12px; font-size: 13px; color: #a592ff;
        backdrop-filter: blur(8px);
    `;
    banner.innerHTML = `
        <span>
            🧪 <strong>Sandbox режим</strong> — изменения сохраняются только в браузере.
            Войдите через GitHub чтобы синхронизировать заметки с репозиторием.
        </span>
        <button onclick="
            const m=document.getElementById('authModal');
            m.classList.remove('hidden'); m.style.display='';
            document.getElementById('sandboxBanner').remove();
        " style="
            background:rgba(124,106,247,0.25);border:1px solid rgba(124,106,247,0.4);
            color:#a592ff;border-radius:5px;padding:5px 14px;
            font-size:12px;cursor:pointer;white-space:nowrap;font-family:inherit;
        ">Войти через GitHub →</button>
    `;
    document.body.appendChild(banner);
}

function hideSandboxBanner() {
    const b = document.getElementById('sandboxBanner');
    if (b) b.remove();
}

// ── Avatar & User Info UI ─────────────────────────────────────────────────────

function updateUserDisplay(user) {
    const avatarBtn     = document.getElementById('userAvatarBtn');
    const dropdownName  = document.getElementById('dropdownUserName');
    const dropdownEmail = document.getElementById('dropdownUserEmail');
    const vaultBtn      = document.getElementById('vaultBtn');
    const tokenBtn      = document.getElementById('tokenBtn');

    if (user.isAnonymous) {
        avatarBtn.innerHTML = `<div class="user-avatar-placeholder" style="background:rgba(124,106,247,0.2);font-size:14px">🧪</div>`;
        dropdownName.textContent  = 'Sandbox (Гость)';
        dropdownEmail.textContent = 'Данные только в браузере';
        if (vaultBtn) vaultBtn.style.display = 'none';
        if (tokenBtn) tokenBtn.style.display = 'none';
        if (typeof loadSandboxFiles === 'function') loadSandboxFiles();
        return;
    }

    if (vaultBtn) vaultBtn.style.display = '';
    if (tokenBtn) tokenBtn.style.display = '';

    if (user.photoURL) {
        avatarBtn.innerHTML = `<img src="${user.photoURL}" alt="${user.displayName || 'User'}">`;
    } else {
        const initial = (user.displayName || user.email || '?')[0].toUpperCase();
        avatarBtn.innerHTML = `<div class="user-avatar-placeholder">${initial}</div>`;
    }

    dropdownName.textContent  = user.displayName || 'Пользователь';
    dropdownEmail.textContent = user.email || user.uid.slice(0, 16) + '...';
}

function clearUserDisplay() {
    document.getElementById('userAvatarBtn').innerHTML =
        `<div class="user-avatar-placeholder">?</div>`;
}

function clearContent() {
    // FIX: fully reset state so old GitHub files never leak into sandbox
    fileStructure  = [];
    currentFile    = null;
    currentFileSha = null;
    window.currentActiveVault = null;
    fileCache.clear();
    linkCache.clear();
    collapsedFolders.clear();

    const fileTreeEl    = document.getElementById('fileTree');
    const contentAreaEl = document.getElementById('contentArea');

    if (fileTreeEl) fileTreeEl.innerHTML = `
    <div class="welcome fade-in">
        <div class="welcome-logo" style="width:40px;height:40px;margin:0 auto 12px">
            <svg viewBox="0 0 44 44" fill="none"><rect x="4" y="11" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.12)" stroke="rgba(124,106,247,0.35)" stroke-width="1.5"/><rect x="9" y="6" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.85)"/><line x1="15" y1="15" x2="29" y2="15" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="21" x2="29" y2="21" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="27" x2="24" y2="27" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/></svg>
        </div>
        <h2 style="font-size:15px;color:var(--text-dim)">Войдите чтобы начать</h2>
    </div>`;

    if (contentAreaEl) contentAreaEl.innerHTML = `
    <div class="welcome fade-in">
        <div class="welcome-logo">
            <svg viewBox="0 0 44 44" fill="none"><rect x="4" y="11" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.12)" stroke="rgba(124,106,247,0.35)" stroke-width="1.5"/><rect x="9" y="6" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.85)"/><line x1="15" y1="15" x2="29" y2="15" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="21" x2="29" y2="21" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="27" x2="24" y2="27" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/></svg>
        </div>
        <h2 class="welcome-brand">Leaf</h2>
        <p class="welcome-tagline">Ваш второй мозг — на GitHub</p>
    </div>`;

    const vaultBtn = document.getElementById('vaultBtn');
    const tokenBtn = document.getElementById('tokenBtn');
    if (vaultBtn) vaultBtn.style.display = '';
    if (tokenBtn) tokenBtn.style.display = '';
}
