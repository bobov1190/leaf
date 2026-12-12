// ═══════════════════════════════════════════════════════════════════════════════
// AUTO-SETUP.JS — Automatically creates 'leafrepo' for new GitHub users
//                 and migrates files from Sandbox to the new repository.
// Depends on: github.js, firestore.js, state.js, ui.js
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Called when a GitHub user has no vaults yet.
 * 1. Gets the GitHub username via API
 * 2. Creates the 'leafrepo' repository (skips if it already exists)
 * 3. Registers it as a vault in Firestore and sets it as active
 * 4. Loads the file tree
 * 5. Auto-opens README.md (or the first file)
 * 6. Migrates files from Sandbox (if any)
 */
async function autoSetupLeafRepo() {
    const token = getTokenLocally();
    if (!token) {
        if (typeof showNoVaultsMessage === 'function') showNoVaultsMessage();
        return;
    }

    // Close the repository modal if it happens to be open
    _closeAllModals();

    // Show loader in the sidebar
    const fileTreeEl = document.getElementById('fileTree');
    if (fileTreeEl) {
        fileTreeEl.innerHTML = `
            <div class="loading fade-in" style="padding:24px 16px;text-align:center">
                <div class="spinner"></div>
                <div style="font-size:12px;opacity:.6;margin-top:10px;line-height:1.5">
                    Setting up your<br>storage…
                </div>
            </div>`;
    }

    // ── Step 1: Get GitHub username ───────────────────────────────────────────
    let username;
    try {
        const res = await fetch('https://api.github.com/user', {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.github.v3+json'
            }
        });
        if (!res.ok) throw new Error(`GitHub /user: ${res.status}`);
        const data = await res.json();
        username = data.login;
    } catch (err) {
        console.error('[auto-setup] Could not get GitHub username:', err);
        if (typeof showNoVaultsMessage === 'function') showNoVaultsMessage();
        return;
    }

    // ── Step 2: Create leafrepo repository ───────────────────────────────────
    let repoCreated = false;
    try {
        const res = await fetch('https://api.github.com/user/repos', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.github.v3+json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: 'leafrepo',
                description: '🍃 My notes — powered by Leaf',
                private: false,
                auto_init: true
            })
        });
        if (res.ok || res.status === 201) {
            repoCreated = true;
        } else if (res.status !== 422) {
            const e = await res.json();
            throw new Error(e.message || `HTTP ${res.status}`);
        }
        // 422 = already exists — continue
    } catch (err) {
        console.error('[auto-setup] Create repo:', err);
    }

    // ── Step 3: Add vault to Firestore and set as active ──────────────────────
    const vault = await addVault(username, 'leafrepo', 'Leaf Notes');
    if (!vault) {
        if (typeof showNoVaultsMessage === 'function') showNoVaultsMessage();
        return;
    }

    await setActiveVault(vault.id);

    // Set the active vault immediately — before loadRepository()
    const vaultObj = { id: vault.id, owner: username, repo: 'leafrepo', name: 'Leaf Notes' };
    window.currentActiveVault = vaultObj;
    if (typeof updateVaultDisplay === 'function') updateVaultDisplay(vaultObj);

    if (repoCreated) {
        showToast('Repository leafrepo created ✓', 'success');
        // Wait for GitHub to complete the initial commit
        await new Promise(r => setTimeout(r, 2000));
    }

    // ── Step 4: Load the repository ───────────────────────────────────────────
    await loadRepository();

    // ── Step 5: Auto-open the best file (README → first .md → first any) ─────
    _autoOpenBestFile();

    // ── Step 6: Migrate files from Sandbox (if any) ───────────────────────────
    await _migrateSandboxToGitHub(username, 'leafrepo', token);
}

/**
 * Auto-opens the best file from fileStructure:
 *   1. README.md at root
 *   2. First .md file
 *   3. First file of any type
 */
function _autoOpenBestFile() {
    if (!fileStructure || fileStructure.length === 0) return;
    const files = fileStructure.filter(f => f.type === 'blob');
    if (files.length === 0) return;

    // Priority 1: README.md at root
    const readme = files.find(f => f.path.toLowerCase() === 'readme.md');
    if (readme) {
        setTimeout(() => openFileInTab(readme.path), 150);
        return;
    }

    // Priority 2: Any .md file
    const firstMd = files.find(f => /\.(md|markdown)$/i.test(f.path));
    if (firstMd) {
        setTimeout(() => openFileInTab(firstMd.path), 150);
        return;
    }

    // Priority 3: First file of any type
    setTimeout(() => openFileInTab(files[0].path), 150);
}

/**
 * Closes all open modals (vault, token, onboarding).
 */
function _closeAllModals() {
    ['vaultModal', 'tokenModal', 'onboardingModal'].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.classList.contains('hidden')) {
            el.classList.add('hidden');
        }
    });
}

/**
 * Uploads all sandbox files from localStorage to the GitHub repository,
 * then clears the sandbox data.
 */
async function _migrateSandboxToGitHub(owner, repo, token) {
    const FS_KEY      = 'leaf_sandbox_files';
    const CONTENT_PFX = 'leaf_sandbox_cnt_';

    let sandboxFiles;
    try { sandboxFiles = JSON.parse(localStorage.getItem(FS_KEY) || '[]'); }
    catch { return; }

    const blobs = sandboxFiles.filter(f => f.type === 'blob');
    if (blobs.length === 0) return;

    showToast(`Migrating ${blobs.length} file(s) from Sandbox…`);

    const { createClient } = await import('./modules/sync/client.js');
    const { textToBase64 } = await import('./modules/sync/codec.js');
    const repoApi = createClient({ getToken: () => token }).repo(`${owner}/${repo}`);

    let uploaded = 0;
    const failed = new Set();
    for (const file of blobs) {
        const content = localStorage.getItem(CONTENT_PFX + file.path) || '';
        try {
            // No sha on purpose: an existing file in the repo is never overwritten (GitHub answers 422)
            await repoApi.putFile({
                path: file.path,
                base64: textToBase64(content),
                message: `Import from Sandbox: ${file.path.split('/').pop()}`,
            });
            uploaded++;
        } catch (e) { failed.add(file.path); console.warn('[migrate]', file.path, e.message || e); }
    }

    // Clear from the sandbox only what reached the repo; failed files stay so nothing is lost
    blobs.filter(f => !failed.has(f.path)).forEach(f => localStorage.removeItem(CONTENT_PFX + f.path));
    if (failed.size === 0) {
        localStorage.removeItem(FS_KEY);
    } else {
        localStorage.setItem(FS_KEY, JSON.stringify(
            sandboxFiles.filter(f => f.type !== 'blob' || failed.has(f.path))
        ));
        showToast(`${failed.size} file(s) could not be migrated and stay in the Sandbox`, 'error');
    }
    if (uploaded > 0) {
        showToast(`${uploaded} file(s) migrated from Sandbox to leafrepo ✓`, 'success');
        await loadRepository();
        _autoOpenBestFile(); // Open the best file after migration
    }
}

console.log('🚀 Auto-setup module loaded');
