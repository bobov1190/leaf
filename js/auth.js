// ═══════════════════════════════════════════════════════════════════════════════
// AUTH.JS — Firebase Authentication (sign-in, sign-out, UI updates)
// Modular Firebase v9 API — no -compat
// ═══════════════════════════════════════════════════════════════════════════════

import { auth, githubProvider } from './firebase-config.js';
import {
    onAuthStateChanged,
    signInWithPopup,
    signInAnonymously as _signInAnonymously,
    signOut as _signOut,
} from 'https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js';

// ── Auth State Observer ───────────────────────────────────────────────────────
onAuthStateChanged(auth, async (user) => {
    if (user) {
        setState('currentUser', user);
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
                <p class="welcome-tagline" style="opacity:.5">Select a file from the left panel</p>
            </div>`;
        }

        if (user.isAnonymous) {
            showSandboxBanner();
        } else {
            hideSandboxBanner();
        }

        await loadUserData();
        if (window.showSetupGuide) setTimeout(showSetupGuide, 200);

        const name = user.isAnonymous ? 'Guest' : (user.displayName || 'User');
        showToast(`Hello, ${name}! 👋`);
    } else {
        setState('currentUser', null);
        console.log('❌ User signed out');
        document.getElementById('authModal').classList.remove('hidden');
        clearUserDisplay();
        clearContent();
    }
});

// ── Sign-In Methods ───────────────────────────────────────────────────────────

async function signInWithGithub() {
    try {
        showToast('Signing in with GitHub...');
        const result = await signInWithPopup(auth, githubProvider);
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
            showToast('This email is already linked to another account.', 'error');
            return;
        }
        showToast('Sign-in error: ' + error.message, 'error');
    }
}

async function signInAnonymously() {
    try {
        showToast('Entering Sandbox mode...');
        await _signInAnonymously(auth);
    } catch (error) {
        console.error('Anonymous sign in error:', error);
        showToast('Sign-in error: ' + error.message, 'error');
    }
}

async function signOut() {
    try {
        localStorage.removeItem('github_token');
        localStorage.removeItem('github_token_enc');
        localStorage.removeItem('leaf_voice_groq_enc');
        localStorage.removeItem('leaf_voice_eleven_enc');
        await _signOut(auth);
        showToast('You have signed out');
    } catch (error) {
        console.error('Sign out error:', error);
        showToast('Sign-out error: ' + error.message, 'error');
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
            🧪 <strong>Sandbox mode</strong> — changes are saved in the browser only.
            Sign in with GitHub to sync your notes to a repository.
        </span>
        <button onclick="
            const m=document.getElementById('authModal');
            m.classList.remove('hidden'); m.style.display='';
            document.getElementById('sandboxBanner').remove();
        " style="
            background:rgba(124,106,247,0.25);border:1px solid rgba(124,106,247,0.4);
            color:#a592ff;border-radius:5px;padding:5px 14px;
            font-size:12px;cursor:pointer;white-space:nowrap;font-family:inherit;
        ">Sign in with GitHub →</button>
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
        dropdownName.textContent  = 'Sandbox (Guest)';
        dropdownEmail.textContent = 'Data stored in browser only';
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

    dropdownName.textContent  = user.displayName || 'User';
    dropdownEmail.textContent = user.email || user.uid.slice(0, 16) + '...';
}

function clearUserDisplay() {
    document.getElementById('userAvatarBtn').innerHTML =
        `<div class="user-avatar-placeholder">?</div>`;
}

// ── Settings Modal ────────────────────────────────────────────────────────────

function openSettingsModal() {
    document.getElementById('userDropdown')?.classList.remove('show');
    const modal = document.getElementById('settingsModal');
    if (!modal) return;
    modal.classList.remove('hidden');

    const user = window.currentUser;
    if (user && !user.isAnonymous) {
        const avatarEl = document.getElementById('settingsUserAvatar');
        const nameEl   = document.getElementById('settingsUserName');
        const emailEl  = document.getElementById('settingsUserEmail');
        if (avatarEl) {
            avatarEl.innerHTML = user.photoURL
                ? `<img src="${user.photoURL}" alt="avatar">`
                : `<span>${(user.displayName || user.email || '?')[0].toUpperCase()}</span>`;
        }
        if (nameEl)  nameEl.textContent  = user.displayName || 'User';
        if (emailEl) emailEl.textContent = user.email || user.uid.slice(0, 20) + '...';
    }

    const ghpInput = document.getElementById('settingsGhpInput');
    if (ghpInput) {
        const token = (typeof getTokenLocally === 'function' ? getTokenLocally() : '') || '';
        ghpInput.value = token;
        updateSettingsTokenStatus(token);
    }

    const aiInput = document.getElementById('settingsAiKeyInput');
    if (aiInput) aiInput.value = window.LeafKey.get();

    const fontSize = parseInt(localStorage.getItem('leaf_font_size') || '14');
    const fontVal = document.getElementById('settingsFontVal');
    if (fontVal) fontVal.textContent = fontSize;

    const autosaveEl = document.getElementById('settingsAutosave');
    if (autosaveEl) autosaveEl.checked = localStorage.getItem('leaf_autosave') !== 'false';

    const lineNumEl = document.getElementById('settingsLineNumbers');
    if (lineNumEl) lineNumEl.checked = localStorage.getItem('leaf_line_numbers') === 'true';

    const wordWrapEl = document.getElementById('settingsWordWrap');
    if (wordWrapEl) wordWrapEl.checked = localStorage.getItem('leaf_word_wrap') !== 'false';

    const tabSizeEl = document.getElementById('settingsTabSize');
    if (tabSizeEl) tabSizeEl.value = localStorage.getItem('leaf_tab_size') || '4';

    const dotFilesEl = document.getElementById('settingsShowDotFiles');
    if (dotFilesEl) dotFilesEl.checked = showDotFiles;

    const sortEl = document.getElementById('settingsSortOrder');
    if (sortEl) sortEl.value = localStorage.getItem('leaf_sort_order') || 'folders-first';

    // ── New: editor extras ────────────────────────────────────────────────────
    const vimModeEl = document.getElementById('settingsVimMode');
    if (vimModeEl) vimModeEl.checked = localStorage.getItem('leaf_vim_mode') === 'true';

    const spellEl = document.getElementById('settingsSpellCheck');
    if (spellEl) spellEl.checked = localStorage.getItem('leaf_spell_check') === 'true';

    const activeLineEl = document.getElementById('settingsActiveLine');
    if (activeLineEl) activeLineEl.checked = localStorage.getItem('leaf_active_line') !== 'false';

    // ── New: files extras ─────────────────────────────────────────────────────
    const defaultExtEl = document.getElementById('settingsDefaultExt');
    if (defaultExtEl) defaultExtEl.value = localStorage.getItem('leaf_default_ext') || '.md';

    const compactEl = document.getElementById('settingsCompactSidebar');
    if (compactEl) compactEl.checked = localStorage.getItem('leaf_compact_sidebar') === 'true';

    // ── New: GitHub extras ────────────────────────────────────────────────────
    const commitStyleEl = document.getElementById('settingsCommitStyle');
    if (commitStyleEl) commitStyleEl.value = localStorage.getItem('leaf_commit_style') || 'update';

    // ── New: AI extras ────────────────────────────────────────────────────────
    const aiModelEl = document.getElementById('settingsAiModel');
    if (aiModelEl) aiModelEl.value = localStorage.getItem('leaf_ai_model') || 'nvidia/nemotron-3-super-120b-a12b:free';

    const aiTempEl  = document.getElementById('settingsAiTemp');
    const aiTempVal = document.getElementById('settingsAiTempVal');
    if (aiTempEl) {
        aiTempEl.value = localStorage.getItem('leaf_ai_temp') || '0.7';
        if (aiTempVal) aiTempVal.textContent = parseFloat(aiTempEl.value).toFixed(1);
    }

    const aiMaxTokEl  = document.getElementById('settingsAiMaxTokens');
    const aiMaxTokVal = document.getElementById('settingsAiMaxTokensVal');
    if (aiMaxTokEl) {
        aiMaxTokEl.value = localStorage.getItem('leaf_ai_max_tokens') || '2000';
        if (aiMaxTokVal) aiMaxTokVal.textContent = aiMaxTokEl.value;
    }

    const aiAutoCtxEl = document.getElementById('settingsAiAutoContext');
    if (aiAutoCtxEl) aiAutoCtxEl.checked = localStorage.getItem('leaf_ai_auto_context') !== 'false';

    const aiInlineEl = document.getElementById('settingsAiInlineSuggestions');
    if (aiInlineEl) aiInlineEl.checked = localStorage.getItem('leaf_ai_inline_suggestions') === 'true';

    const aiSysEl = document.getElementById('settingsAiSystemPrompt');
    if (aiSysEl) aiSysEl.value = localStorage.getItem('leaf_ai_system_prompt') || '';

    // Live-update AI key status badge
    updateSettingsAiKeyStatus(document.getElementById('settingsAiKeyInput')?.value || '');
}

function closeSettingsModal() {
    document.getElementById('settingsModal')?.classList.add('hidden');
}

function updateSettingsTokenStatus(token) {
    const el = document.getElementById('settingsTokenStatus');
    if (!el) return;
    if (!token) {
        el.textContent = '';
        el.className = 'settings-token-status';
    } else if (token.startsWith('ghp_') || token.startsWith('github_pat_')) {
        el.textContent = '✓ Token looks valid';
        el.className = 'settings-token-status ok';
    } else {
        el.textContent = '⚠ Token format looks unusual';
        el.className = 'settings-token-status bad';
    }
}

function updateSettingsAiKeyStatus(key) {
    const el = document.getElementById('settingsAiKeyStatus');
    if (!el) return;
    if (!key) {
        el.textContent = '';
        el.className = 'settings-token-status';
    } else if (key.startsWith('sk-or-')) {
        el.textContent = '✓ Key format looks valid';
        el.className = 'settings-token-status ok';
    } else {
        el.textContent = '⚠ Expected a key starting with sk-or-…';
        el.className = 'settings-token-status bad';
    }
}

function initSettingsModal() {
    document.getElementById('settingsModalClose')?.addEventListener('click', closeSettingsModal);

    document.getElementById('settingsModal')?.addEventListener('click', (e) => {
        if (e.target === document.getElementById('settingsModal')) closeSettingsModal();
    });

    document.querySelectorAll('.settings-tab').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.settings-tab').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.settings-pane').forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            const pane = document.getElementById('settings-pane-' + btn.dataset.tab);
            if (pane) pane.classList.add('active');
        });
    });

    document.getElementById('settingsGhpEyeBtn')?.addEventListener('click', () => {
        const inp = document.getElementById('settingsGhpInput');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('settingsGhpInput')?.addEventListener('input', (e) => {
        updateSettingsTokenStatus(e.target.value.trim());
    });

    document.getElementById('settingsGhpSaveBtn')?.addEventListener('click', async () => {
        const val = document.getElementById('settingsGhpInput')?.value.trim();
        if (!val) return;
        if (typeof saveTokenLocally === 'function') await saveTokenLocally(val);
        if (typeof updateTokenStatus === 'function') updateTokenStatus();
        updateSettingsTokenStatus(val);
        if (typeof showToast === 'function') showToast('GitHub token saved ✓');
    });

    document.getElementById('settingsAiEyeBtn')?.addEventListener('click', () => {
        const inp = document.getElementById('settingsAiKeyInput');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('settingsAiKeyInput')?.addEventListener('input', (e) => {
        updateSettingsAiKeyStatus(e.target.value.trim());
    });

    document.getElementById('settingsAiKeySaveBtn')?.addEventListener('click', async () => {
        const val = document.getElementById('settingsAiKeyInput')?.value.trim();
        if (!val) return;
        if (typeof saveAiKey === 'function') {
            await saveAiKey(val);
        } else {
            await window.LeafKey.set(val);
        }
        updateSettingsAiKeyStatus(val);
        if (typeof showToast === 'function') showToast('AI key saved ✓');
    });

    let currentFontSize = parseInt(localStorage.getItem('leaf_font_size') || '14');
    const fontVal = document.getElementById('settingsFontVal');

    document.getElementById('settingsFontInc')?.addEventListener('click', () => {
        if (currentFontSize >= 24) return;
        currentFontSize++;
        if (fontVal) fontVal.textContent = currentFontSize;
        localStorage.setItem('leaf_font_size', currentFontSize);
        document.documentElement.style.setProperty('--editor-font-size', currentFontSize + 'px');
        if (window.leInstance) setTimeout(() => window.leInstance.refresh(), 50);
    });
    document.getElementById('settingsFontDec')?.addEventListener('click', () => {
        if (currentFontSize <= 10) return;
        currentFontSize--;
        if (fontVal) fontVal.textContent = currentFontSize;
        localStorage.setItem('leaf_font_size', currentFontSize);
        document.documentElement.style.setProperty('--editor-font-size', currentFontSize + 'px');
        if (window.leInstance) setTimeout(() => window.leInstance.refresh(), 50);
    });

    document.getElementById('settingsAutosave')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_autosave', e.target.checked);
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Autosave enabled' : 'Autosave disabled');
    });

    document.getElementById('settingsLineNumbers')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_line_numbers', e.target.checked);
        if (window.leInstance) window.leInstance.setOption('lineNumbers', e.target.checked);
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Line numbers on' : 'Line numbers off');
    });

    document.getElementById('settingsWordWrap')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_word_wrap', e.target.checked);
        if (window.leInstance) window.leInstance.setOption('lineWrapping', e.target.checked);
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Word wrap on' : 'Word wrap off');
    });

    document.getElementById('settingsTabSize')?.addEventListener('change', (e) => {
        const size = parseInt(e.target.value);
        localStorage.setItem('leaf_tab_size', size);
        if (window.leInstance) window.leInstance.setOption('tabSize', size);
        if (typeof showToast === 'function') showToast(`Tab size: ${size} spaces`);
    });

    document.getElementById('settingsShowDotFiles')?.addEventListener('change', (e) => {
        setState('showDotFiles', e.target.checked);
        localStorage.setItem('leaf_show_dot_files', showDotFiles);
        if (typeof loadRepository === 'function') loadRepository();
        if (typeof showToast === 'function') showToast(showDotFiles ? 'Hidden files visible' : 'Hidden files hidden');
    });

    document.getElementById('settingsSortOrder')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_sort_order', e.target.value);
        if (typeof renderFileTree === 'function') renderFileTree();
        if (typeof showToast === 'function') showToast('Sort order updated');
    });

    // ── AI model ──────────────────────────────────────────────────────────────
    document.getElementById('settingsAiModel')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_ai_model', e.target.value);
        if (typeof showToast === 'function') showToast(`Model: ${e.target.options[e.target.selectedIndex].text}`);
    });

    // ── AI temperature slider ─────────────────────────────────────────────────
    document.getElementById('settingsAiTemp')?.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value).toFixed(1);
        const badge = document.getElementById('settingsAiTempVal');
        if (badge) badge.textContent = v;
        localStorage.setItem('leaf_ai_temp', v);
    });

    // ── AI max tokens slider ──────────────────────────────────────────────────
    document.getElementById('settingsAiMaxTokens')?.addEventListener('input', (e) => {
        const v = e.target.value;
        const badge = document.getElementById('settingsAiMaxTokensVal');
        if (badge) badge.textContent = v;
        localStorage.setItem('leaf_ai_max_tokens', v);
    });

    // ── AI context / inline toggles ───────────────────────────────────────────
    document.getElementById('settingsAiAutoContext')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_ai_auto_context', e.target.checked);
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Auto-context on' : 'Auto-context off');
    });

    document.getElementById('settingsAiInlineSuggestions')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_ai_inline_suggestions', e.target.checked);
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Inline suggestions on' : 'Inline suggestions off');
    });

    // ── AI system prompt ──────────────────────────────────────────────────────
    document.getElementById('settingsAiSystemPromptSave')?.addEventListener('click', () => {
        const val = document.getElementById('settingsAiSystemPrompt')?.value.trim();
        localStorage.setItem('leaf_ai_system_prompt', val || '');
        if (typeof showToast === 'function') showToast(val ? 'Custom instructions saved ✓' : 'Instructions cleared');
    });

    document.getElementById('settingsAiSystemPromptReset')?.addEventListener('click', () => {
        const el = document.getElementById('settingsAiSystemPrompt');
        if (el) el.value = '';
        localStorage.removeItem('leaf_ai_system_prompt');
        if (typeof showToast === 'function') showToast('System prompt reset to default');
    });

    // ── GitHub: test connection ───────────────────────────────────────────────
    document.getElementById('settingsGhpTestBtn')?.addEventListener('click', async () => {
        const token = document.getElementById('settingsGhpInput')?.value.trim()
            || (typeof getTokenLocally === 'function' ? getTokenLocally() : '');
        if (!token) { if (typeof showToast === 'function') showToast('Enter a token first', 'error'); return; }
        const btn = document.getElementById('settingsGhpTestBtn');
        if (btn) btn.textContent = 'Testing…';
        try {
            const res = await fetch('https://api.github.com/user', {
                headers: { Authorization: `token ${token}` }
            });
            if (res.ok) {
                const data = await res.json();
                if (typeof showToast === 'function') showToast(`✓ Connected as ${data.login}`);
            } else {
                if (typeof showToast === 'function') showToast('Connection failed — check your token', 'error');
            }
        } catch {
            if (typeof showToast === 'function') showToast('Network error', 'error');
        } finally {
            if (btn) btn.textContent = 'Test connection';
        }
    });

    // ── GitHub: commit style ──────────────────────────────────────────────────
    document.getElementById('settingsCommitStyle')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_commit_style', e.target.value);
        if (typeof showToast === 'function') showToast('Commit message style saved');
    });

    // ── Editor: vim mode ──────────────────────────────────────────────────────
    document.getElementById('settingsVimMode')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_vim_mode', e.target.checked);
        if (window.leInstance && window.leInstance.setOption) {
            window.leInstance.setOption('keyMap', e.target.checked ? 'vim' : 'default');
        }
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Vim mode on — press i to insert' : 'Vim mode off');
    });

    // ── Editor: spell check ───────────────────────────────────────────────────
    document.getElementById('settingsSpellCheck')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_spell_check', e.target.checked);
        // Apply to the CodeMirror textarea (native browser spell check)
        const cmTextarea = document.querySelector('.CodeMirror textarea');
        if (cmTextarea) cmTextarea.spellcheck = e.target.checked;
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Spell check on' : 'Spell check off');
    });

    // ── Editor: active line highlight ─────────────────────────────────────────
    document.getElementById('settingsActiveLine')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_active_line', e.target.checked);
        if (window.leInstance && window.leInstance.setOption) {
            window.leInstance.setOption('styleActiveLine', e.target.checked);
        }
    });

    // ── Files: default extension ──────────────────────────────────────────────
    document.getElementById('settingsDefaultExt')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_default_ext', e.target.value);
        if (typeof showToast === 'function') showToast(`Default format: ${e.target.value}`);
    });

    // ── Files: compact sidebar ────────────────────────────────────────────────
    document.getElementById('settingsCompactSidebar')?.addEventListener('change', (e) => {
        localStorage.setItem('leaf_compact_sidebar', e.target.checked);
        document.documentElement.classList.toggle('sidebar-compact', e.target.checked);
        if (typeof showToast === 'function') showToast(e.target.checked ? 'Compact sidebar on' : 'Compact sidebar off');
    });
}

function clearContent() {
    setState('fileStructure', []);
    setState('currentFile', null);
    setState('currentFileSha', null);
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
        <h2 style="font-size:15px;color:var(--text-dim)">Sign in to get started</h2>
    </div>`;

    if (contentAreaEl) contentAreaEl.innerHTML = `
    <div class="welcome fade-in">
        <div class="welcome-logo">
            <svg viewBox="0 0 44 44" fill="none"><rect x="4" y="11" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.12)" stroke="rgba(124,106,247,0.35)" stroke-width="1.5"/><rect x="9" y="6" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.85)"/><line x1="15" y1="15" x2="29" y2="15" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="21" x2="29" y2="21" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/><line x1="15" y1="27" x2="24" y2="27" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/></svg>
        </div>
        <h2 class="welcome-brand">Leaf</h2>
        <p class="welcome-tagline">Your second brain — on GitHub</p>
    </div>`;

    const vaultBtn = document.getElementById('vaultBtn');
    const tokenBtn = document.getElementById('tokenBtn');
    if (vaultBtn) vaultBtn.style.display = '';
    if (tokenBtn) tokenBtn.style.display = '';
}

// ── Expose to global scope for non-module scripts (main.js, HTML onclick) ────
window.signInWithGithub  = signInWithGithub;
window.signInAnonymously = signInAnonymously;
window.signOut           = signOut;
window.openSettingsModal = openSettingsModal;
window.closeSettingsModal = closeSettingsModal;
window.initSettingsModal  = initSettingsModal;
window.clearContent       = clearContent;
window.updateSettingsAiKeyStatus = updateSettingsAiKeyStatus;
