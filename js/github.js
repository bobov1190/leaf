// ═══════════════════════════════════════════════════════════════════════════════
// GITHUB.JS — GitHub API: repo loading, file fetching, token management
// Depends on: state.js, firestore.js (db, currentUser, collapsedFolders)
//             filetree.js (renderFileTree), ui.js (showToast)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Token Helpers (localStorage) ─────────────────────────────────────────────

function saveTokenLocally(token) {
    localStorage.setItem('github_token', token);
}

function getTokenLocally() {
    return localStorage.getItem('github_token') || '';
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
        if (!res.ok)            throw new Error(`GitHub API error: ${res.status}`);

        const data = await res.json();
        fileStructure = data.tree.filter(i =>
            i.type === 'tree' || (i.type === 'blob' && isTextFile(i.path))
        );

        // Restore collapsed-folder state from Firestore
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
            <small style="cursor:pointer;text-decoration:underline"
                   onclick="openTokenModal()">Настроить токен →</small></div>`;
    } finally {
        isLoading = false;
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
        currentFile    = path;
        currentFileSha = c.sha;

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
        `<div class="loading fade-in"><div class="spinner"></div><div>Загрузка...</div></div>`;

    try {
        const api = getGithubAPI();
        const res = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
        if (!res.ok) throw new Error(`Failed to load file: ${res.status}`);

        const data       = await res.json();
        const raw        = decodeBase64UTF8(data.content);
        const sha        = data.sha;
        const fileName   = path.split('/').pop();
        const folderPath = path.split('/').slice(0, -1).join(' / ');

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
        currentFileSha = sha;
        currentFile    = path;
        displayContent(fileName, folderPath, html);
        setEditButtons(true);
    } catch (err) {
        console.error(err);
        document.getElementById('contentArea').innerHTML =
            `<div class="error fade-in"><strong>Ошибка загрузки файла</strong><br>${err.message}</div>`;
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
        showToast(`Файл уже существует: ${destPath.split('/').pop()}`, 'error');
        return;
    }

    showToast('Перемещение...');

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
        if (currentFile === srcPath) {
            currentFile    = destPath;
            currentFileSha = newSha;
        }

        renderFileTree();
        if (typeof renderTabBar === 'function') renderTabBar();

        showToast(`Перемещено → ${destPath.split('/').pop()} ✓`);
    } catch (err) {
        console.error(err);
        showToast(`Ошибка перемещения: ${err.message}`, 'error');
    }
}

// ── Create new file in GitHub repo ───────────────────────────────────────────

async function createGitHubFile(path, content = '') {
    const api = getGithubAPI();
    if (!api) { showToast('Нет активного репозитория', 'error'); return; }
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
        showToast(`Файл «${path.split('/').pop()}» создан ✓`, 'success');
        await loadRepository();
        setTimeout(() => openFileInTab(path), 400);
    } catch (err) {
        console.error(err);
        showToast('Ошибка создания файла: ' + err.message, 'error');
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
