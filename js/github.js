// ═══════════════════════════════════════════════════════════════════════════════
// GITHUB.JS — GitHub API: repo loading, file fetching, token management
// Depends on: state.js, firestore.js (db, currentUser, collapsedFolders)
//             filetree.js (renderFileTree), ui.js (showToast)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Token Helpers (encrypted localStorage + in-memory cache) ─────────────────
//
// _tokenMemory holds the decrypted token at runtime so getTokenLocally()
// stays synchronous (used inside authHeaders → fetch calls).
// saveTokenLocally() is async: it sets _tokenMemory immediately, then
// encrypts and persists to localStorage via TokenCrypto.
// loadTokenToMemory() should be called once at startup to prime the cache.

let _tokenMemory = '';

async function saveTokenLocally(token) {
    _tokenMemory = token || '';                             // sync — available immediately
    const { TOKEN_STORAGE_KEY, TOKEN_LEGACY_KEY } = TokenCrypto;
    if (!token) {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem(TOKEN_LEGACY_KEY);
        return;
    }
    try {
        const encrypted = await TokenCrypto.encryptToken(token);
        localStorage.setItem(TOKEN_STORAGE_KEY, encrypted);
        localStorage.removeItem(TOKEN_LEGACY_KEY);         // remove old plaintext
    } catch (e) {
        console.error('[github] Token encryption failed — token kept only in memory:', e);
    }
}

function getTokenLocally() {
    return _tokenMemory;
}

// Called once at startup (from firestore.js → loadUserData) to restore the
// cached token from localStorage without waiting for Firestore.
async function loadTokenToMemory() {
    const { TOKEN_STORAGE_KEY, TOKEN_LEGACY_KEY } = TokenCrypto;

    // 1. Try encrypted token
    const enc = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (enc) {
        const decrypted = await TokenCrypto.decryptToken(enc);
        if (decrypted) {
            _tokenMemory = decrypted;
            return;
        }
        // Key lost (e.g. IDB cleared) — remove stale ciphertext
        console.warn('[github] Could not decrypt cached token, removing stale entry');
        localStorage.removeItem(TOKEN_STORAGE_KEY);
    }

    // 2. Migrate legacy plaintext token if present
    const plain = localStorage.getItem(TOKEN_LEGACY_KEY);
    if (plain) {
        console.log('[github] Migrating plaintext token → encrypted storage');
        await saveTokenLocally(plain);
    }
}

// ── Active Repo Helpers ───────────────────────────────────────────────────────

function getActiveRepo() {
    const v = window.currentActiveVault;
    return v ? `${v.owner}/${v.repo}` : null;
}

/** Returns the base API URL for the active repo, or null if none set. */
function getGithubAPI() {
    const r = getActiveRepo();
    return r ? `https://api.github.com/repos/${r}` : null;
}

/** Build request headers, attaching Bearer token when available. */
function authHeaders(extra = {}) {
    const h = { 'Accept': 'application/vnd.github.v3+json', ...extra };
    const t = getTokenLocally();
    if (t) h['Authorization'] = `Bearer ${t}`;
    return h;
}

// ── Repository Loading ────────────────────────────────────────────────────────

/** Clears caches and reloads the repo tree + current file. */
async function refreshRepository() {
    const btn  = document.getElementById('refreshBtn');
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

/** Fetches the full file tree from GitHub and renders the sidebar. */
async function loadRepository() {
    if (isLoading) return;
    const api = getGithubAPI();
    if (!api) { openVaultModal(); return; }

    setState('isLoading', true);
    document.getElementById('fileTree').innerHTML =
        `<div class="loading"><div class="spinner"></div><div>Loading...</div></div>`;

    try {
        const res = await fetch(
            `${api}/git/trees/main?recursive=1&_=${Date.now()}`,
            { headers: authHeaders() }
        );

        if (res.status === 401) throw new Error('Token is invalid (401).');
        if (res.status === 403) throw new Error('Access denied (403). Please add a token.');
        if (res.status === 404) throw new Error('Repository not found (404).');
        if (!res.ok)            throw new Error(`GitHub API error: ${res.status}`);

        const data = await res.json();
        setState('fileStructure', data.tree.filter(i =>
            i.type === 'tree' || (i.type === 'blob' && (isTextFile(i.path) || isViewerFile(i.path)))
        ));

        // Hide dotfiles/system entries (e.g. .obsidian, .gitkeep) unless user enabled them
        if (!showDotFiles) {
            setState('fileStructure', fileStructure.filter(i =>
                !i.path.split('/').some(seg => seg.startsWith('.'))
            ));
        }

        // Restore collapsed-folder state from Firestore
        if (currentUser) await loadCollapsedState();

        renderFileTree();
    } catch (err) {
        console.error(err);
        document.getElementById('fileTree').innerHTML = `
            <div class="error">${err.message}<br><br>
            <small style="cursor:pointer;text-decoration:underline"
                   onclick="openTokenModal()">Configure token →</small></div>`;
    } finally {
        setState('isLoading', false);
    }
}

// ── File Fetching ─────────────────────────────────────────────────────────────

/**
 * Load a file by path. Uses fileCache unless forceReload is true.
 * Renders the content and updates the active tab's path.
 */
async function loadFile(path, forceReload = false) {
    setEditButtons(false);

    // Keep the active tab in sync
    const activeTab = tabs.find(t => t.id === activeTabId);
    if (activeTab && activeTab.path !== path) {
        activeTab.path = path;
        renderTabBar();
    }

    // ── Cache hit ──────────────────────────────────────────────────────────────
    if (!forceReload && fileCache.has(path)) {
        const c = fileCache.get(path);
        setState('currentFile', path);
        setState('currentFileSha', c.sha);

        // ── Binary viewer: re-render from cached arrayBuffer ──────────────
        if (isViewerFile(path)) {
            const fp = document.getElementById('navFilepath');
            if (fp) {
                fp.innerHTML = c.folderPath
                    ? `<span style="opacity:.45">${c.folderPath.replace(/ \/ /g, ' <span class="nav-sep">/</span> ')}</span><span class="nav-sep"> / </span><span class="nav-fname">${c.fileName}</span>`
                    : `<span class="nav-fname">${c.fileName}</span>`;
            }
            document.getElementById('saveBtn').style.display   = 'none';
            document.getElementById('cancelBtn').style.display = 'none';
            setState('isEditMode', false);
            if (typeof updateAiContextBadge === 'function') updateAiContextBadge();
            if (c.arrayBuffer && c.arrayBuffer.byteLength > 0) {
                const contentArea = document.getElementById('contentArea');
                if (isPDF(path)) await displayPDF(c.arrayBuffer, contentArea);
                else             await displayPPTX(c.arrayBuffer, contentArea);
            } else {
                // Cache hit but empty buffer — force reload from network
                await loadFile(path, true);
                return;
            }
            if (typeof updateStatusBar   === 'function') updateStatusBar();
            if (typeof syncTreeHighlight === 'function') syncTreeHighlight(path);
            return;
        }

        // Ensure live-editor (and other required modules) are loaded before rendering
        if (window.ModuleLoader) await ModuleLoader.loadModulesForFile(path);

        // Restore unsaved draft if present
        if (typeof AS !== 'undefined' && AS.hasPendingDraft(path, c.raw)) {
            const draft = AS.load(path);
            displayContent(c.fileName, c.folderPath, c.html);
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
        // Restore scroll position for this tab
        const body = document.querySelector('.content-body');
        if (body && activeTab) setTimeout(() => { body.scrollTop = activeTab.scrollTop || 0; }, 0);
        return;
    }

    // ── Fetch from GitHub ──────────────────────────────────────────────────────
    document.getElementById('contentArea').innerHTML =
        `<div class="loading fade-in"><div class="spinner"></div><div>Loading...</div></div>`;

    try {
        const api = getGithubAPI();
        const res = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
        if (!res.ok) throw new Error(`Failed to load file: ${res.status}`);

        const data       = await res.json();
        const sha        = data.sha;
        const fileName   = path.split('/').pop();
        const folderPath = path.split('/').slice(0, -1).join(' / ');

        // ── Binary viewers: PDF / PPTX ────────────────────────────────────────
        if (isViewerFile(path)) {
            // Ensure pdf-pptx-viewer.js (+ PDF.js + JSZip) is loaded before use
            if (window.ModuleLoader) await ModuleLoader.loadViewerModule();
            setState('currentFileSha', sha);
            setState('currentFile', path);

            // Update nav breadcrumb
            const fp = document.getElementById('navFilepath');
            if (fp) {
                fp.innerHTML = folderPath
                    ? `<span style="opacity:.45">${folderPath.replace(/ \/ /g, ' <span class="nav-sep">/</span> ')}</span><span class="nav-sep"> / </span><span class="nav-fname">${fileName}</span>`
                    : `<span class="nav-fname">${fileName}</span>`;
            }

            // Hide edit controls — binary files are read-only
            document.getElementById('saveBtn').style.display   = 'none';
            document.getElementById('cancelBtn').style.display = 'none';
            setState('isEditMode', false);

            // ── Resolve ArrayBuffer ───────────────────────────────────────────
            // GitHub Contents API returns inline base64 only for files ≤ 1 MB.
            // Larger files have content === "" — use download_url for raw bytes.
            let arrayBuffer;
            if (data.content && data.content.replace(/\s/g, '').length > 0) {
                // Small file: decode inline base64
                arrayBuffer = base64ToArrayBuffer(data.content);
            } else if (data.download_url) {
                // Large file (> 1 MB): use download_url — it's a pre-signed raw URL
                // that already carries auth. Do NOT add an Authorization header here
                // or GitHub's raw server will reject it with 401.
                document.getElementById('contentArea').innerHTML = `
                    <div class="loading fade-in">
                        <div class="spinner"></div>
                        <div>Downloading file…</div>
                    </div>`;
                const rawRes = await fetch(data.download_url);
                if (!rawRes.ok) throw new Error(`Download failed: ${rawRes.status}`);
                arrayBuffer = await rawRes.arrayBuffer();
            } else {
                throw new Error('File content unavailable from GitHub API.');
            }

            // Pre-cache so AI context badge updates correctly
            fileCache.set(path, { fileName, folderPath, html: null, raw: null, sha, arrayBuffer, extractedText: null });
            if (typeof updateAiContextBadge === 'function') updateAiContextBadge();

            // Render and extract text
            const contentArea   = document.getElementById('contentArea');
            const extractedText = isPDF(path)
                ? await displayPDF(arrayBuffer, contentArea)
                : await displayPPTX(arrayBuffer, contentArea);

            // Store extracted text for AI
            const cached = fileCache.get(path);
            if (cached) {
                cached.extractedText = extractedText;
                cached.raw           = extractedText;   // used by statusBar + AI
            }

            if (typeof updateAiContextBadge === 'function') updateAiContextBadge();
            if (typeof updateStatusBar      === 'function') updateStatusBar();
            if (typeof syncTreeHighlight    === 'function') syncTreeHighlight(path);
            // Update active-tab path
            const activeTab = tabs.find(t => t.id === activeTabId);
            if (activeTab) renderTabBar();
            return;
        }

        const raw        = decodeBase64UTF8(data.content);

        let html;
        if (isMarkdown(path)) {
            const links  = [];
            const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
            let m;
            while ((m = linkRe.exec(raw)) !== null) links.push(m[1].trim());
            linkCache.set(path, links);

            const processed = raw.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                const [lp, dt] = link.split('|');
                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
            });
            html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
        } else {
            html = buildCodeView(raw, path);
        }

        fileCache.set(path, { fileName, folderPath, html, raw, sha });
        setState('currentFileSha', sha);
        setState('currentFile', path);
        if (window.ModuleLoader) await ModuleLoader.loadModulesForFile(path);
        displayContent(fileName, folderPath, html);
        setEditButtons(true);
    } catch (err) {
        console.error(err);
        document.getElementById('contentArea').innerHTML =
            `<div class="error fade-in"><strong>Error loading file</strong><br>${err.message}</div>`;
    }
}

// ── Base64 Encoding / Decoding ────────────────────────────────────────────────

// ── Move file in GitHub repo (create at new path, delete old) ────────────────

async function moveFileGitHub(srcPath, destPath) {
    if (!getTokenLocally()) { openTokenModal(); return; }
    const api = getGithubAPI();
    if (!api) return;

    // Check for conflict
    const conflict = fileStructure.find(i =>
        i.path.toLowerCase() === destPath.toLowerCase() && i.type === 'blob'
    );
    if (conflict) {
        showToast(`File already exists: ${destPath.split('/').pop()}`, 'error');
        return;
    }

    showToast('Moving...');

    try {
        // 1. Read current content + SHA
        const cached = fileCache.get(srcPath);
        let raw = cached?.raw;
        let sha = cached?.sha;

        if (!raw) {
            const res  = await fetch(`${api}/contents/${srcPath}?_=${Date.now()}`, { headers: authHeaders() });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            raw = decodeBase64UTF8(data.content);
            sha = data.sha;
        }

        // 2. Create at new path
        const createRes = await fetch(`${api}/contents/${destPath}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Move ${srcPath.split('/').pop()} → ${destPath}`,
                content: encodeBase64UTF8(raw),
            }),
        });
        if (!createRes.ok) {
            const e = await createRes.json();
            throw new Error(e.message || `Create failed: ${createRes.status}`);
        }
        const createData = await createRes.json();
        const newSha = createData.content.sha;

        // 3. Delete old path
        const deleteRes = await fetch(`${api}/contents/${srcPath}`, {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Remove ${srcPath.split('/').pop()} (moved)`,
                sha,
            }),
        });
        if (!deleteRes.ok) {
            const e = await deleteRes.json();
            throw new Error(e.message || `Delete failed: ${deleteRes.status}`);
        }

        // 4. Update local state
        const idx = fileStructure.findIndex(i => i.path === srcPath);
        if (idx !== -1) fileStructure[idx] = { path: destPath, type: 'blob', sha: newSha };
        notifyState('fileStructure');

        if (fileCache.has(srcPath)) {
            const c = fileCache.get(srcPath);
            fileCache.delete(srcPath);
            fileCache.set(destPath, {
                ...c,
                fileName:   destPath.split('/').pop(),
                folderPath: destPath.split('/').slice(0, -1).join(' / '),
                sha:        newSha,
            });
        }
        if (linkCache.has(srcPath)) {
            linkCache.set(destPath, linkCache.get(srcPath));
            linkCache.delete(srcPath);
        }

        // Update open tabs
        tabs.forEach(t => { if (t.path === srcPath) t.path = destPath; });
        notifyState('tabs');
        if (currentFile === srcPath) {
            setState('currentFile', destPath);
            setState('currentFileSha', newSha);
        }

        renderFileTree();
        if (typeof renderTabBar === 'function') renderTabBar();

        showToast(`Moved → ${destPath.split('/').pop()} ✓`);
    } catch (err) {
        console.error(err);
        showToast(`Move error: ${err.message}`, 'error');
    }
}

// ── Create new file in GitHub repo ───────────────────────────────────────────

async function createGitHubFile(path, content = '') {
    const api = getGithubAPI();
    if (!api) { showToast('No active repository', 'error'); return; }
    try {
        const res = await fetch(`${api}/contents/${path}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Create ${path.split('/').pop()}`,
                content: encodeBase64UTF8(content)
            })
        });
        if (!res.ok) {
            const e = await res.json();
            throw new Error(e.message || `HTTP ${res.status}`);
        }
        showToast(`File "${path.split('/').pop()}" created ✓`, 'success');
        await loadRepository();
        // Don't auto-open .gitkeep — it's an internal placeholder, not a real note
        if (!path.endsWith('.gitkeep')) {
            setTimeout(() => openFileInTab(path), 400);
        }
    } catch (err) {
        console.error(err);
        showToast('Error creating file: ' + err.message, 'error');
    }
}

function decodeBase64UTF8(b64) {
    const clean  = b64.replace(/\s/g, '');
    const binary = atob(clean);
    const bytes  = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
}

function encodeBase64UTF8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => (bin += String.fromCharCode(b)));
    return btoa(bin);
}
