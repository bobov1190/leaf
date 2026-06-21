// ═══════════════════════════════════════════════════════════════
// AI-CHAT.JS  —  Right-panel AI assistant + Ctrl+I inline chat
// Depends on: state.js (currentFile, fileCache, fileStructure)
//             ui.js (escapeHtml, showToast)
// ═══════════════════════════════════════════════════════════════

// ── AI icon SVG (matches project's Heroicons stroke style) ───
const AI_ICON_SVG =
    `<svg class="ai-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813` +
    ` a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813` +
    ` a4.5 4.5 0 00-3.09 3.09z"/>` +
    `<path d="M18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6` +
    ` l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456` +
    ` L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z"/>` +
    `</svg>`;

// ── Module state ─────────────────────────────────────────────
let aiPanelOpen         = false;
let aiConversation      = [];    // { role:'user'|'assistant', content }[]
let aiInlineWidget      = null;
let aiExtraContextFiles = [];    // [{ path, name, content, type?, fileCount? }] added via @
let aiAtPickerActive    = false;
let aiContextExpanded   = false; // whether context pills are expanded

// Edit-intent keywords (Russian + English)
const AI_EDIT_RE = /\b(добавь|добавить|измени|изменить|удали|удалить|перепиши|переписать|вставь|вставить|дополни|дополнить|исправь|исправить|замени|заменить|add|insert|append|prepend|remove|delete|edit|change|rewrite|replace|fix|update|modify|put|write into|write to)\b/i;

// ── API key helpers ───────────────────────────────────────────
// Uses the same AES-GCM + IndexedDB scheme as the GitHub token.
// _aiKeyMemory is primed at startup by loadAiKeyToMemory() so
// getAiKey() stays synchronous (used in fetch call sites).

let _aiKeyMemory = '';

function getAiKey() {
    return _aiKeyMemory;
}

async function saveAiKey(k) {
    const trimmed = k.trim();
    _aiKeyMemory  = trimmed;                                // available immediately
    if (!window.TokenCrypto) return;                        // guard: loaded before this module?
    const { AI_KEY_STORAGE_KEY, AI_KEY_LEGACY_KEY } = TokenCrypto;
    if (!trimmed) {
        localStorage.removeItem(AI_KEY_STORAGE_KEY);
        localStorage.removeItem(AI_KEY_LEGACY_KEY);
        return;
    }
    try {
        const encrypted = await TokenCrypto.encryptToken(trimmed);
        localStorage.setItem(AI_KEY_STORAGE_KEY, encrypted);
        localStorage.removeItem(AI_KEY_LEGACY_KEY);        // remove old plaintext
    } catch (e) {
        console.error('[ai-chat] Key encryption failed — key kept only in memory:', e);
    }
}

// Called once at startup (inside initAiChat) to restore the key from localStorage.
async function loadAiKeyToMemory() {
    if (!window.TokenCrypto) return;
    const { AI_KEY_STORAGE_KEY, AI_KEY_LEGACY_KEY } = TokenCrypto;

    // 1. Try encrypted key
    const enc = localStorage.getItem(AI_KEY_STORAGE_KEY);
    if (enc) {
        const decrypted = await TokenCrypto.decryptToken(enc);
        if (decrypted) {
            _aiKeyMemory = decrypted;
            return;
        }
        // IDB key lost — remove stale ciphertext
        console.warn('[ai-chat] Could not decrypt cached AI key, removing stale entry');
        localStorage.removeItem(AI_KEY_STORAGE_KEY);
    }

    // 2. Migrate legacy plaintext key if present
    const plain = localStorage.getItem(AI_KEY_LEGACY_KEY);
    if (plain) {
        console.log('[ai-chat] Migrating plaintext AI key → encrypted storage');
        await saveAiKey(plain);
    }
}

// ── Panel open/close/toggle ───────────────────────────────────

function openAiPanel() {
    aiPanelOpen = true;
    const panel = document.getElementById('aiPanel');
    panel.classList.add('open');
    document.getElementById('aiPanelToggle')?.classList.add('active');

    // Restore saved width on desktop — set on :root so siblings (toggle) also see it
    if (window.innerWidth > 768) {
        const saved = localStorage.getItem('leaf_ai_panel_w');
        if (saved) {
            document.documentElement.style.setProperty('--ai-panel-w', saved + 'px');
        }
    }

    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
    setTimeout(() => document.getElementById('aiTextarea')?.focus(), 180);
}

function closeAiPanel() {
    aiPanelOpen = false;
    document.getElementById('aiPanel').classList.remove('open');
    document.getElementById('aiPanelToggle')?.classList.remove('active');
}

function toggleAiPanel() {
    aiPanelOpen ? closeAiPanel() : openAiPanel();
}

// ── Context badge ─────────────────────────────────────────────

function updateAiContextBadge() {
    const badge = document.getElementById('aiContextBadge');
    if (!badge) return;

    const n           = aiExtraContextFiles.length;
    const primaryName = currentFile ? currentFile.split('/').pop() : null;
    const primaryIcon = currentFile ? '📄' : '💭';
    const primaryLabel = primaryName || 'No file';

    // ── Header row ──────────────────────────────────────────────────────────
    let html = `<div class="ai-ctx-row">` +
        `<span class="ai-ctx-icon">${primaryIcon}</span>` +
        `<span class="ai-ctx-name">${escapeHtml(primaryLabel)}</span>`;

    if (n > 0) {
        if (aiContextExpanded) {
            html += `<span class="ai-ctx-files-label">${n} added</span>`;
        } else {
            html += `<span class="ai-ctx-count-badge">+${n}</span>`;
        }
        const chevronCls = aiContextExpanded ? 'ai-ctx-chevron ai-ctx-chevron-up' : 'ai-ctx-chevron';
        html += `<button class="ai-ctx-toggle" aria-label="Toggle context">` +
            `<svg class="${chevronCls}" viewBox="0 0 12 12" fill="none" stroke="currentColor">` +
            `<path d="M2 4l4 4 4-4" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>` +
            `</svg></button>`;
    }
    html += `</div>`;

    // ── Pills (expanded) ─────────────────────────────────────────────────────
    if (n > 0 && aiContextExpanded) {
        html += `<div class="ai-ctx-pills">`;
        for (const f of aiExtraContextFiles) {
            const icon = f.type === 'folder' ? '📁'
                : f.name.startsWith('[PDF]') ? '📎'
                : f.name.startsWith('[PPTX]') ? '📊'
                : '📄';
            const label = f.type === 'folder' ? `${f.name}/ ·  ${f.fileCount}` : f.name;
            html += `<span class="ai-ctx-pill" data-path="${escapeHtml(f.path)}">` +
                `<span class="ai-ctx-pill-icon">${icon}</span>` +
                `<span class="ai-ctx-pill-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>` +
                `<button class="ai-ctx-pill-rm" data-path="${escapeHtml(f.path)}">✕</button>` +
                `</span>`;
        }
        if (n > 1) {
            html += `<button class="ai-ctx-clear">Clear all</button>`;
        }
        html += `</div>`;
    }

    badge.innerHTML = html;

    // Expand / collapse
    badge.querySelector('.ai-ctx-toggle')?.addEventListener('click', () => {
        aiContextExpanded = !aiContextExpanded;
        updateAiContextBadge();
    });

    // Remove individual file / folder group
    badge.querySelectorAll('.ai-ctx-pill-rm').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const p = btn.dataset.path;
            aiExtraContextFiles = aiExtraContextFiles.filter(f => f.path !== p);
            if (!aiExtraContextFiles.length) aiContextExpanded = false;
            updateAiContextBadge();
        });
    });

    // Clear all
    badge.querySelector('.ai-ctx-clear')?.addEventListener('click', () => {
        aiExtraContextFiles = [];
        aiContextExpanded   = false;
        updateAiContextBadge();
    });
}

// ── File context helpers ──────────────────────────────────────

function getAiFileContext() {
    if (!currentFile) return null;

    // Binary viewers: use extracted text
    if (isViewerFile(currentFile)) {
        const cached = fileCache.get(currentFile);
        if (cached?.extractedText) {
            const label = isPDF(currentFile) ? '[PDF]' : '[PPTX]';
            return { name: `${label} ${currentFile.split('/').pop()}`, content: cached.extractedText };
        }
        return null;
    }

    if (window.leInstance && typeof leGetContent === 'function')
        return { name: currentFile.split('/').pop(), content: leGetContent() };
    const cached = fileCache.get(currentFile);
    if (cached?.raw != null)
        return { name: currentFile.split('/').pop(), content: cached.raw };
    return null;
}

// Silently fetch raw file content from GitHub without touching the editor or tabs
async function fetchRawContent(path) {
    if (typeof getGithubAPI !== 'function') return null;
    const api = getGithubAPI();
    if (!api) return null;
    try {
        // Encode each path segment separately to handle Cyrillic / special chars
        const encodedPath = path.split('/').map(encodeURIComponent).join('/');
        const res = await fetch(`${api}/contents/${encodedPath}?_=${Date.now()}`, { headers: authHeaders() });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data.content) return null;
        return decodeBase64UTF8(data.content);
    } catch {
        return null;
    }
}

// Load a file into extra context — NEVER opens it in editor/tabs
async function loadFileForContext(path) {
    const name = path.split('/').pop();
    if (aiExtraContextFiles.find(f => f.path === path)) return;

    let content = null;

    // ── Binary viewers: extract text without rendering ───────────────────
    if (isViewerFile(path)) {
        const cached = fileCache.get(path);
        if (cached?.extractedText) {
            content = cached.extractedText;
        } else {
            showToast(`⏳ Extracting text from ${name}…`);
            try {
                // Ensure viewer module (pdf.js + jszip + viewer) is loaded
                if (window.ModuleLoader) await ModuleLoader.loadViewerModule();
                const api = getGithubAPI();
                const res = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data        = await res.json();
                const arrayBuffer = base64ToArrayBuffer(data.content);
                content = isPDF(path)
                    ? await extractPDFText(arrayBuffer)
                    : await extractPPTXText(arrayBuffer);
                fileCache.set(path, {
                    raw: content, extractedText: content,
                    fileName: name, folderPath: path.split('/').slice(0, -1).join(' / '),
                    html: null, sha: data.sha, arrayBuffer,
                });
            } catch (e) {
                console.error(e);
                showToast(`⚠ Couldn't extract text from ${name}`);
                return;
            }
        }
        if (!content) { showToast(`⚠ No text found in ${name}`); return; }
        const label = isPDF(path) ? '[PDF]' : '[PPTX]';
        aiExtraContextFiles.push({ path, name: `${label} ${name}`, content });
        updateAiContextBadge();
        showToast(`✓ Added ${name} to context`);
        return;
    }

    // ── Text files (existing logic) ──────────────────────────────────────
    const cached = fileCache.get(path);
    if (cached?.raw != null) {
        content = cached.raw;
    } else {
        // Fetch silently without changing active tab or editor content
        const raw = await fetchRawContent(path);
        if (raw != null) {
            content = raw;
            if (!fileCache.has(path)) {
                fileCache.set(path, {
                    raw,
                    fileName: name,
                    folderPath: path.split('/').slice(0, -1).join(' / '),
                    html: null, sha: null,
                });
            }
        }
    }

    if (content == null) { showToast(`⚠ Couldn't load ${name}`); return; }
    aiExtraContextFiles.push({ path, name, content });
    updateAiContextBadge();
    showToast(`✓ Added ${name} to context`);
}

// Apply edit to the editor
function applyAiEdit(newContent) {
    if (typeof leSetContent === 'function' && window.leInstance) {
        leSetContent(newContent);
        if (currentFile && fileCache.has(currentFile)) {
            fileCache.get(currentFile).raw = newContent;
        }
        showToast('✓ Applied — Ctrl+S to save');
    } else {
        showToast('⚠ No active editor');
    }
}

// ── @ File Picker ─────────────────────────────────────────────

function getFileList() {
    const fs = (typeof fileStructure !== 'undefined') ? fileStructure : [];
    return fs
        .filter(f => f.type === 'blob' || f.type === 'tree')
        .map(f => ({
            path: f.path,
            name: f.path.split('/').pop(),
            type: f.type,
        }));
}

function showAtPicker(ta, query) {
    closeAtPicker();
    aiAtPickerActive = true;

    const all   = getFileList();
    const items = all.filter(f =>
        !query || f.name.toLowerCase().includes(query.toLowerCase())
    ).slice(0, 14);

    if (!items.length) return;

    const picker = document.createElement('div');
    picker.id        = 'aiAtPicker';
    picker.className = 'ai-at-picker';
    picker.innerHTML = items.map((f, i) => {
        const icon = f.type === 'tree' ? '📁' : '📄';
        return `<div class="ai-at-item ${i === 0 ? 'active' : ''}" data-path="${escapeHtml(f.path)}" data-type="${f.type}">` +
               `<span class="ai-at-icon">${icon}</span>` +
               `<span class="ai-at-name">${escapeHtml(f.name)}</span>` +
               `<span class="ai-at-path">${escapeHtml(f.path)}</span>` +
               `</div>`;
    }).join('');

    // ── Append to panel (not input-area) to escape overflow:hidden ────────
    const panel     = document.getElementById('aiPanel');
    const inputArea = document.querySelector('.ai-input-area');
    if (!panel || !inputArea) return;

    // Position just above the input area, inside the panel
    panel.style.position = 'relative'; // already set, but be safe
    picker.style.position = 'absolute';
    picker.style.left  = '0';
    picker.style.right = '0';

    // Calculate bottom offset from panel's bottom edge
    const panelRect = panel.getBoundingClientRect();
    const areaRect  = inputArea.getBoundingClientRect();
    const fromBottom = panelRect.bottom - areaRect.top;
    picker.style.bottom = fromBottom + 'px';
    picker.style.zIndex = '200';

    panel.appendChild(picker);

    picker.querySelectorAll('.ai-at-item').forEach(item => {
        item.addEventListener('mousedown', e => {
            e.preventDefault();
            selectAtFile(ta, item.dataset.path, query);
        });
        item.addEventListener('touchstart', e => {
            e.preventDefault();
            selectAtFile(ta, item.dataset.path, query);
        });
    });
}

function closeAtPicker() {
    aiAtPickerActive = false;
    document.getElementById('aiAtPicker')?.remove();
}

async function selectAtFile(ta, path, query) {
    const val = ta.value;
    const atIdx = val.lastIndexOf('@');
    if (atIdx !== -1) {
        ta.value = val.slice(0, atIdx);
    }
    closeAtPicker();

    // ── Detect folder: explicit type OR sandbox (no 'tree' entries, detect by children) ──
    const allFiles = getFileList();
    const item     = allFiles.find(f => f.path === path);
    const children = allFiles.filter(f => f.type === 'blob' && f.path.startsWith(path + '/'));
    const isFolder = item?.type === 'tree' || children.length > 0;

    if (isFolder) {
        if (!children.length) {
            showToast(`⚠ No files found in "${path.split('/').pop()}"`);
            ta.focus();
            return;
        }
        const folderName = path.split('/').pop();

        // Skip if this exact folder group already in context
        if (aiExtraContextFiles.find(f => f.path === path && f.type === 'folder')) {
            showToast(`"${folderName}" already in context`);
            ta.focus();
            return;
        }

        showToast(`⏳ Loading "${folderName}"…`);
        const isAnon = window.currentUser?.isAnonymous;

        const loaded = [];
        await Promise.all(children.slice(0, 20).map(async child => {
            try {
                const content = isAnon
                    ? (typeof sandboxGetContent === 'function' ? sandboxGetContent(child.path) : null)
                    : await fetchRawContent(child.path);
                if (content != null) {
                    loaded.push({ path: child.path, name: child.path.split('/').pop(), content });
                }
            } catch { /* skip */ }
        }));

        if (!loaded.length) {
            showToast(`⚠ Couldn't load files from "${folderName}"`);
            ta.focus();
            return;
        }

        // Remove any individually-added files from this folder
        aiExtraContextFiles = aiExtraContextFiles.filter(f => !f.path.startsWith(path + '/'));

        // Add as one grouped entry
        const groupContent = loaded
            .map(f => `### ${f.name}\n${f.content}`)
            .join('\n\n---\n\n');
        aiExtraContextFiles.push({
            path, name: folderName, content: groupContent,
            type: 'folder', fileCount: loaded.length,
        });
        updateAiContextBadge();
        showToast(`✓ Added "${folderName}" (${loaded.length} files)`);
    } else {
        loadFileForContext(path);
    }

    ta.focus();
}

// ── API key banner ────────────────────────────────────────────

function showAiKeyBanner() {
    const list = document.getElementById('aiMessagesList');
    if (list.querySelector('.ai-key-banner')) return;

    const banner = document.createElement('div');
    banner.className = 'ai-key-banner';
    banner.innerHTML =
        `<strong style="color:var(--text)">OpenRouter key required</strong><br>` +
        `<a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">Get a free key ↗</a>` +
        `<div class="ai-key-input-row">` +
          `<input class="ai-key-input" type="password" placeholder="sk-or-…" id="aiKeyInput" autocomplete="off">` +
          `<button class="ai-key-save-btn" id="aiKeySaveBtn">Save</button>` +
        `</div>`;
    list.prepend(banner);

    document.getElementById('aiKeySaveBtn').onclick = async () => {
        const val = document.getElementById('aiKeyInput').value.trim();
        if (!val) return;
        await saveAiKey(val);
        banner.remove();
        showToast('Key saved ✓');
    };
    document.getElementById('aiKeyInput').onkeydown = e => {
        if (e.key === 'Enter') document.getElementById('aiKeySaveBtn').click();
    };
}

// ── Diff helpers ──────────────────────────────────────────────

function _diffLines(oldArr, newArr) {
    const m = oldArr.length, n = newArr.length;
    // LCS table — cap to avoid perf issues on huge files
    if (m > 800 || n > 800) return null;
    const dp = [];
    for (let i = 0; i <= m; i++) dp[i] = new Int32Array(n + 1);
    for (let i = 1; i <= m; i++)
        for (let j = 1; j <= n; j++)
            dp[i][j] = oldArr[i-1] === newArr[j-1]
                ? dp[i-1][j-1] + 1
                : Math.max(dp[i-1][j], dp[i][j-1]);
    // Iterative backtrack
    const result = [];
    let i = m, j = n;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && oldArr[i-1] === newArr[j-1]) {
            result.push({ type: 'context', line: oldArr[i-1] }); i--; j--;
        } else if (j > 0 && (i === 0 || dp[i][j-1] >= dp[i-1][j])) {
            result.push({ type: 'add', line: newArr[j-1] }); j--;
        } else {
            result.push({ type: 'remove', line: oldArr[i-1] }); i--;
        }
    }
    return result.reverse();
}

function _extractHunks(diff, ctx = 3) {
    const changed = new Set();
    diff.forEach((d, i) => { if (d.type !== 'context') changed.add(i); });
    const visible = new Set();
    changed.forEach(i => {
        for (let k = Math.max(0, i - ctx); k <= Math.min(diff.length - 1, i + ctx); k++)
            visible.add(k);
    });
    const hunks = [];
    let hunk = null, prevIdx = -2;
    diff.forEach((d, i) => {
        if (!visible.has(i)) {
            if (hunk) { hunks.push(hunk); hunk = null; }
            return;
        }
        if (i !== prevIdx + 1 && hunk) { hunks.push(hunk); hunk = null; }
        if (!hunk) hunk = { gap: prevIdx >= 0 && i > prevIdx + 1, lines: [] };
        hunk.lines.push(d);
        prevIdx = i;
    });
    if (hunk) hunks.push(hunk);
    return hunks;
}

// ── Edit card ─────────────────────────────────────────────────
// targetFilePath: the file the AI is editing (captured at send time)
// If it's not the current open file, we open it first before applying.

function renderAiEditCard(newContent, container, targetFilePath) {
    const card = document.createElement('div');
    card.className = 'ai-edit-card';
    const newLines   = newContent.split('\n');
    const targetName = targetFilePath ? targetFilePath.split('/').pop() : null;
    const headerLabel = targetName ? escapeHtml(targetName) : 'Proposed edit';

    // Get current content for diff
    const oldContent = (() => {
        if (window.leInstance && typeof leGetContent === 'function') return leGetContent();
        const c = fileCache.get(currentFile);
        return c?.raw ?? null;
    })();

    // Build diff view
    let bodyHtml = '';
    let statsHtml = '';

    if (oldContent !== null && oldContent.length < 60000 && newContent.length < 60000) {
        const oldLines = oldContent.split('\n');
        const diff = _diffLines(oldLines, newLines);
        if (diff) {
            const added   = diff.filter(d => d.type === 'add').length;
            const removed = diff.filter(d => d.type === 'remove').length;
            if (added === 0 && removed === 0) {
                statsHtml = `<span class="ai-edit-stat-none">no changes</span>`;
            } else {
                statsHtml =
                    (added   ? `<span class="ai-edit-stat-add">+${added}</span>`   : '') +
                    (removed ? `<span class="ai-edit-stat-rm">−${removed}</span>` : '');
            }
            const hunks = _extractHunks(diff, 3);
            if (hunks.length === 0) {
                bodyHtml = `<div class="ai-diff-empty">No visible changes</div>`;
            } else {
                bodyHtml = '<div class="ai-diff-view">' +
                    hunks.map(hunk => {
                        let h = hunk.gap ? `<div class="diff-separator">⋯</div>` : '';
                        h += hunk.lines.map(d => {
                            const cls    = d.type === 'add' ? 'diff-add' : d.type === 'remove' ? 'diff-rm' : 'diff-ctx';
                            const prefix = d.type === 'add' ? '+' : d.type === 'remove' ? '−' : ' ';
                            return `<div class="diff-line ${cls}">` +
                                   `<span class="diff-prefix">${prefix}</span>` +
                                   `<span class="diff-text">${escapeHtml(d.line || ' ')}</span>` +
                                   `</div>`;
                        }).join('');
                        return h;
                    }).join('') +
                    '</div>';
            }
        }
    }

    // Fallback to plain preview if diff unavailable
    if (!bodyHtml) {
        const preview = newLines.slice(0, 10).join('\n') + (newLines.length > 10 ? '\n…' : '');
        bodyHtml  = `<pre class="ai-edit-preview">${escapeHtml(preview)}</pre>`;
        statsHtml = `<span class="ai-edit-stat-add">${newLines.length} lines</span>`;
    }

    card.innerHTML =
        `<div class="ai-edit-card-header">` +
          `<span class="ai-edit-card-icon">✏️</span>` +
          `<span class="ai-edit-card-title">${headerLabel}</span>` +
          `<div class="ai-edit-stats">${statsHtml}</div>` +
        `</div>` +
        bodyHtml +
        `<div class="ai-edit-actions">` +
          `<button class="ai-edit-apply">✓ Apply</button>` +
          `<button class="ai-edit-deny">✕ Discard</button>` +
        `</div>`;

    card.querySelector('.ai-edit-apply').onclick = async () => {
        if (targetFilePath && targetFilePath !== currentFile) {
            openFileInTab(targetFilePath, true);
            await new Promise(resolve => setTimeout(resolve, 650));
        }
        applyAiEdit(newContent);
        card.querySelector('.ai-edit-actions').innerHTML =
            `<span class="ai-edit-applied">✓ Applied — save with Ctrl+S</span>`;
    };
    card.querySelector('.ai-edit-deny').onclick = () => {
        card.querySelector('.ai-edit-actions').innerHTML =
            `<span class="ai-edit-denied">✕ Discarded</span>`;
    };

    container.appendChild(card);
}

// Parse assistant reply — split out leaf-edit blocks
function renderAssistantContent(content, bubble, msgDiv, targetFilePath) {
    const EDIT_RE = /```leaf-edit\r?\n([\s\S]*?)```/g;
    let last = 0, m, hasEdit = false;
    const parts = [];

    while ((m = EDIT_RE.exec(content)) !== null) {
        const before = content.slice(last, m.index).trim();
        if (before) parts.push({ t: 'text', v: before });
        parts.push({ t: 'edit', v: m[1] });
        last = m.index + m[0].length;
        hasEdit = true;
    }
    const tail = content.slice(last).trim();
    if (tail) parts.push({ t: 'text', v: tail });

    if (!hasEdit) {
        const rendered = typeof marked !== 'undefined'
            ? marked.parse(content)
            : escapeHtml(content).replace(/\n/g, '<br>');
        bubble.innerHTML = rendered;
        bubble.querySelectorAll('pre code').forEach(b => hljs?.highlightElement(b));
    } else {
        bubble.remove();
        for (const p of parts) {
            if (p.t === 'text') {
                const d = document.createElement('div');
                d.className = 'ai-msg-bubble';
                d.innerHTML = typeof marked !== 'undefined'
                    ? marked.parse(p.v)
                    : escapeHtml(p.v).replace(/\n/g, '<br>');
                d.querySelectorAll('pre code').forEach(b => hljs?.highlightElement(b));
                msgDiv.appendChild(d);
            } else {
                renderAiEditCard(p.v, msgDiv, targetFilePath);
            }
        }
    }
}

// ── Message rendering ─────────────────────────────────────────

function appendAiMessage(role, content, targetFilePath) {
    const list = document.getElementById('aiMessagesList');
    const div  = document.createElement('div');
    div.className = `ai-msg ai-msg-${role}`;

    if (role === 'user') {
        div.innerHTML = `<div class="ai-msg-bubble">${escapeHtml(content)}</div>`;
        list.appendChild(div);

    } else if (role === 'assistant') {
        div.innerHTML = `<div class="ai-msg-avatar">${AI_ICON_SVG}</div><div class="ai-msg-bubble"></div>`;
        list.appendChild(div);
        renderAssistantContent(content, div.querySelector('.ai-msg-bubble'), div, targetFilePath);

    } else if (role === 'error') {
        div.innerHTML = `<div class="ai-msg-error">⚠ ${escapeHtml(content)}</div>`;
        list.appendChild(div);
    }

    list.scrollTop = list.scrollHeight;
    return div;
}

function appendAiTyping() {
    const list = document.getElementById('aiMessagesList');
    const div  = document.createElement('div');
    div.id        = 'aiTypingIndicator';
    div.className = 'ai-msg ai-msg-assistant ai-msg-typing';
    div.innerHTML =
        `<div class="ai-msg-avatar">${AI_ICON_SVG}</div>` +
        `<div class="ai-msg-bubble">` +
          `<span class="ai-typing-dot"></span>` +
          `<span class="ai-typing-dot"></span>` +
          `<span class="ai-typing-dot"></span>` +
        `</div>`;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
}

function removeAiTyping() {
    document.getElementById('aiTypingIndicator')?.remove();
}

// ── Clear conversation ────────────────────────────────────────

function clearAiConversation() {
    aiConversation      = [];
    aiExtraContextFiles = [];
    aiContextExpanded   = false;
    document.getElementById('aiMessagesList').innerHTML = '';
    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
}

// ── Settings helpers (read from localStorage) ────────────────
function getAiModel() {
    return localStorage.getItem('leaf_ai_model') || 'nvidia/nemotron-3-super-120b-a12b:free';
}
function getAiTemperature() {
    return parseFloat(localStorage.getItem('leaf_ai_temp') || '0.7');
}
function getAiMaxTokens(fallback = 2000) {
    const saved = parseInt(localStorage.getItem('leaf_ai_max_tokens') || '0');
    return saved > 0 ? saved : fallback;
}
function getAiCustomSystemPrompt() {
    return localStorage.getItem('leaf_ai_system_prompt') || '';
}

// ── Build system prompt ───────────────────────────────────────

function buildSystemPrompt(isEditRequest) {
    const ctx     = getAiFileContext();
    const hasFile = !!ctx;
    const extras  = aiExtraContextFiles;

    if (!hasFile && !extras.length) {
        const custom = getAiCustomSystemPrompt();
        const base = 'You are an AI assistant in Leaf, a Markdown note editor. Be concise and helpful.';
        return custom ? `${custom}\n\n${base}` : base;
    }

    let prompt = `You are an AI assistant embedded in Leaf, a Markdown note editor.\n`;

    const custom = getAiCustomSystemPrompt();
    if (custom) prompt = `${custom}\n\n${prompt}`;

    if (hasFile) {
        prompt += `The user is viewing: "${ctx.name}"\n\n`;
        prompt += `<file_content name="${ctx.name}">\n${ctx.content.slice(0, 12000)}\n</file_content>\n\n`;
    }

    if (extras.length) {
        prompt += `Additional files for context:\n`;
        for (const ef of extras) {
            prompt += `\n<file_content name="${ef.name}">\n${ef.content.slice(0, 6000)}\n</file_content>\n`;
        }
        prompt += '\n';
    }

    if (isEditRequest && hasFile) {
        prompt +=
            `The user wants to EDIT the file "${ctx.name}". ` +
            `Output EXACTLY two things and nothing else:\n` +
            `1. One sentence describing what you changed (plain text, no markdown).\n` +
            `2. The COMPLETE new file content inside a leaf-edit block:\n` +
            `\`\`\`leaf-edit\n` +
            `<full new file content here>\n` +
            `\`\`\`\n` +
            `IMPORTANT: Do NOT add any other text. Do NOT wrap code in extra fences.`;
    } else {
        prompt +=
            `Help the user with questions about their notes. Be concise.\n` +
            `If asked to EDIT or MODIFY a file, output the full new content inside a leaf-edit block:\n` +
            `\`\`\`leaf-edit\n<complete new file content>\n\`\`\``;
    }

    return prompt;
}

// ── Detect edit intent ────────────────────────────────────────

function isEditIntent(msg) {
    // Binary viewer files (PDF, PPTX) are read-only — no in-editor edits
    if (currentFile && isViewerFile(currentFile)) return false;
    return !!getAiFileContext() && AI_EDIT_RE.test(msg);
}

// ── Detect agent (file management) intent ────────────────────

// NOTE: \b word boundary does NOT work with Cyrillic in JS regex.
// Cyrillic chars are \W, so \b never fires between space and Cyrillic.
// Solution: drop \b entirely — the patterns are specific enough.
const AI_AGENT_RE = /создай|создать|сделай папку|сделай файл|удали|удалить|переименуй|переименовать|перемести|переместить|скопируй|покажи файлы|список файлов|запиши|запишу|сохрани|добавь файл|новый файл|новая папка|create file|create folder|make folder|make file|delete file|remove file|rename file|move file|list files|show files|organize|restructure/i;

function isAgentIntent(msg) {
    return AI_AGENT_RE.test(msg) || /папк[уиаей]|folder|директори|\.md|\.txt|\.js|\.html/i.test(msg);
}

// ── Build agent system prompt ─────────────────────────────────

function buildAgentSystemPrompt() {
    const fileList = (typeof fileStructure !== 'undefined' && fileStructure.length)
        ? fileStructure.map(i => (i.type === 'tree' ? `📁 ${i.path}/` : `📄 ${i.path}`)).join('\n')
        : '(repository is empty)';

    let prompt = `You are a file management agent inside Leaf, a Markdown note editor backed by GitHub.\n\n`;
    prompt += `CRITICAL RULES — follow them without exception:\n`;
    prompt += `1. You MUST call a tool for EVERY file operation. NEVER respond with plain text when the user wants to create, delete, rename, move, or list files.\n`;
    prompt += `2. Do NOT describe what you would do — actually DO it by calling the provided tools.\n`;
    prompt += `3. Do NOT write file content in your reply text — put it inside the tool call.\n`;
    prompt += `4. When creating multiple files or folders, call the tools one by one in sequence.\n`;
    prompt += `5. After all tools complete, reply with a SHORT confirmation (1-2 sentences max).\n`;
    prompt += `6. If the user writes in Russian, still use tools — language does NOT affect tool usage.\n`;
    prompt += `7. ALWAYS call create_file or create_folder tool immediately — never just say you will do it.\n\n`;

    if (currentFile) {
        prompt += `Currently open file: ${currentFile}\n\n`;
    }

    prompt += `Current repository structure:\n\`\`\`\n${fileList.slice(0, 4000)}\n\`\`\`\n`;

    return prompt;
}

// ── Send message ──────────────────────────────────────────────

async function sendAiMessage() {
    const ta  = document.getElementById('aiTextarea');
    const msg = ta.value.trim();
    if (!msg) return;

    const key = getAiKey();
    if (!key) { showAiKeyBanner(); return; }

    ta.value = '';
    ta.style.height = 'auto';
    closeAtPicker();

    appendAiMessage('user', msg);

    const targetFilePath = currentFile;
    const sendBtn = document.getElementById('aiSendBtn');
    if (sendBtn) sendBtn.disabled = true;

    // ── Route: Agent mode (file management) ──────────────────────────────────
    if (isAgentIntent(msg) && typeof AGENT_TOOLS !== 'undefined') {
        await _runAgentLoop(msg, sendBtn);
        return;
    }

    // ── Route: Edit mode / Chat mode ──────────────────────────────────────────
    const editMode = isEditIntent(msg);
    const system   = buildSystemPrompt(editMode);

    const messages = editMode
        ? [{ role: 'system', content: system }, { role: 'user', content: msg }]
        : [{ role: 'system', content: system }, ...aiConversation, { role: 'user', content: msg }];

    if (!editMode) aiConversation.push({ role: 'user', content: msg });

    appendAiTyping();

    try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${key}`,
                'HTTP-Referer': window.location.origin,
                'X-Title': 'Leaf Notes',
            },
            body: JSON.stringify({
                model: getAiModel(),
                max_tokens: editMode ? Math.max(getAiMaxTokens(2000), 4000) : getAiMaxTokens(2000),
                temperature: getAiTemperature(),
                messages,
            }),
        });

        // Handle HTTP errors before touching the typing indicator
        if (!res.ok) {
            removeAiTyping();
            if (sendBtn) sendBtn.disabled = false;
            const err = await res.json().catch(() => ({}));
            if (res.status === 401) {
                _aiKeyMemory = '';
                if (window.TokenCrypto) {
                    localStorage.removeItem(TokenCrypto.AI_KEY_STORAGE_KEY);
                    localStorage.removeItem(TokenCrypto.AI_KEY_LEGACY_KEY);
                }
                showAiKeyBanner();
                throw new Error('Invalid key — re-enter it above.');
            }
            throw new Error(err.error?.message || `HTTP ${res.status}`);
        }

        const data  = await res.json();
        const reply = data.choices?.[0]?.message?.content || '(empty response)';

        if (!editMode) aiConversation.push({ role: 'assistant', content: reply });

        // ── FIX 1: Replace the typing indicator IN-PLACE — zero flicker ──────
        const typingEl = document.getElementById('aiTypingIndicator');
        if (typingEl) {
            typingEl.id = '';
            typingEl.className = 'ai-msg ai-msg-assistant';
            const bubble = typingEl.querySelector('.ai-msg-bubble');
            bubble.className = 'ai-msg-bubble';
            bubble.innerHTML = '';
            renderAssistantContent(reply, bubble, typingEl, targetFilePath);
            const list = document.getElementById('aiMessagesList');
            if (list) list.scrollTop = list.scrollHeight;
        } else {
            appendAiMessage('assistant', reply, targetFilePath);
        }
        if (sendBtn) sendBtn.disabled = false;

    } catch (err) {
        removeAiTyping();
        if (sendBtn) sendBtn.disabled = false;
        appendAiMessage('error', err.message);
        if (!editMode && aiConversation.at(-1)?.role === 'user') aiConversation.pop();
    }
}

// ── Agent tool-calling loop ───────────────────────────────────

async function _runAgentLoop(userMsg, sendBtn) {
    const key = getAiKey();
    appendAiTyping();

    // Create the assistant bubble early so we can append tool cards to it
    let assistantBubble = null;

    const messages = [
        { role: 'system',  content: buildAgentSystemPrompt() },
        ...aiConversation,
        { role: 'user',    content: userMsg }
    ];
    aiConversation.push({ role: 'user', content: userMsg });

    const MAX_ROUNDS = 8; // prevent infinite loops

    for (let round = 0; round < MAX_ROUNDS; round++) {
        try {
            const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${key}`,
                    'HTTP-Referer': window.location.origin,
                    'X-Title': 'Leaf Notes',
                },
                body: JSON.stringify({
                    model: getAiModel(),
                    max_tokens: getAiMaxTokens(2000),
                    temperature: getAiTemperature(),
                    tools: AGENT_TOOLS,
                    // On first round: force tool use. Later rounds: auto (to allow final text reply)
                    tool_choice: round === 0 ? 'required' : 'auto',
                    messages,
                }),
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                if (res.status === 401) {
                    _aiKeyMemory = '';
                    if (window.TokenCrypto) {
                        localStorage.removeItem(TokenCrypto.AI_KEY_STORAGE_KEY);
                        localStorage.removeItem(TokenCrypto.AI_KEY_LEGACY_KEY);
                    }
                    showAiKeyBanner();
                }
                throw new Error(errData.error?.message || `HTTP ${res.status}`);
            }

            const data    = await res.json();
            const choice  = data.choices?.[0];
            const message = choice?.message;

            if (!message) throw new Error('Empty response from AI');

            // Push assistant turn into messages history for multi-turn
            // NOTE: only include tool_calls if present — undefined breaks some APIs
            const assistantMsg = { role: 'assistant', content: message.content || '' };
            if (message.tool_calls && message.tool_calls.length > 0) {
                assistantMsg.tool_calls = message.tool_calls;
            }
            messages.push(assistantMsg);

            // ── No tool calls → final text response ──────────────────────────
            // Guard: on round 0, tool_choice was 'required' — if model returned only text,
            // it means the model failed to invoke tools (unsupported or misrouted).
            // Throw an error instead of showing the raw text as a "done" response.
            if (!message.tool_calls || message.tool_calls.length === 0) {
                if (round === 0) {
                    throw new Error('Модель не смогла выполнить действие. Попробуйте переформулировать запрос или проверьте ключ API.');
                }
                removeAiTyping();
                const reply = message.content || '✓ Done.';
                aiConversation.push({ role: 'assistant', content: reply });

                if (assistantBubble) {
                    // Finalize the tool group and append text reply
                    if (typeof finalizeToolGroup === 'function') finalizeToolGroup(assistantBubble);
                    const replyDiv = document.createElement('div');
                    replyDiv.style.marginTop = '8px';
                    renderAssistantContent(reply, replyDiv, null, null);
                    assistantBubble.appendChild(replyDiv);
                    const list = document.getElementById('aiMessagesList');
                    if (list) list.scrollTop = list.scrollHeight;
                } else {
                    appendAiMessage('assistant', reply, null);
                }
                if (sendBtn) sendBtn.disabled = false;
                return;
            }

            // ── Has tool calls → execute them ─────────────────────────────────

            // On first tool call: replace typing indicator with a real bubble
            if (!assistantBubble) {
                const typingEl = document.getElementById('aiTypingIndicator');
                if (typingEl) {
                    typingEl.id = '';
                    typingEl.className = 'ai-msg ai-msg-assistant';
                    const bbl = typingEl.querySelector('.ai-msg-bubble');
                    bbl.className = 'ai-msg-bubble';
                    bbl.innerHTML = '';
                    assistantBubble = bbl;
                } else {
                    const div = document.createElement('div');
                    div.className = 'ai-msg ai-msg-assistant';
                    div.innerHTML = `<div class="ai-msg-avatar">${AI_ICON_SVG}</div><div class="ai-msg-bubble"></div>`;
                    document.getElementById('aiMessagesList')?.appendChild(div);
                    assistantBubble = div.querySelector('.ai-msg-bubble');
                }
            }

            // Execute each tool call and collect results
            const toolResults = [];
            for (const tc of message.tool_calls) {
                const name = tc.function?.name;
                let args = {};
                try { args = JSON.parse(tc.function?.arguments || '{}'); } catch {}

                const card = appendToolCard(assistantBubble, name, args);

                const result = await executeAgentTool(name, args);

                const isErr = !!result.error;
                updateToolCard(card, isErr ? 'error' : 'success', result.message || result.error || '');

                toolResults.push({
                    role:         'tool',
                    tool_call_id: tc.id,
                    content:      JSON.stringify(result)
                });
            }

            // Push tool results back for next round
            messages.push(...toolResults);

        } catch (err) {
            removeAiTyping();
            if (sendBtn) sendBtn.disabled = false;
            appendAiMessage('error', err.message);
            if (aiConversation.at(-1)?.role === 'user') aiConversation.pop();
            return;
        }
    }

    // Reached MAX_ROUNDS without finishing
    removeAiTyping();
    if (assistantBubble && typeof finalizeToolGroup === 'function') finalizeToolGroup(assistantBubble);
    if (sendBtn) sendBtn.disabled = false;
}

// ── @ picker input handler ────────────────────────────────────

function handleAtInput(e) {
    const ta  = e.target;
    const val = ta.value;
    const pos = ta.selectionStart;

    const beforeCursor = val.slice(0, pos);
    const atIdx = beforeCursor.lastIndexOf('@');

    if (atIdx === -1) { closeAtPicker(); return; }

    const query = beforeCursor.slice(atIdx + 1);

    if (query.includes(' ') || query.includes('\n')) {
        closeAtPicker();
        return;
    }

    showAtPicker(ta, query);
}

function handleAtKeydown(e) {
    if (!aiAtPickerActive) return;
    const picker = document.getElementById('aiAtPicker');
    if (!picker) return;

    const items   = [...picker.querySelectorAll('.ai-at-item')];
    const current = picker.querySelector('.ai-at-item.active');
    let idx       = items.indexOf(current);

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[idx]?.classList.remove('active');
        items[(idx + 1) % items.length]?.classList.add('active');
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[idx]?.classList.remove('active');
        items[(idx - 1 + items.length) % items.length]?.classList.add('active');
    } else if (e.key === 'Enter' || e.key === 'Tab') {
        const active = picker.querySelector('.ai-at-item.active');
        if (active) {
            e.preventDefault();
            const ta = document.getElementById('aiTextarea');
            const val = ta.value;
            const atIdx = val.slice(0, ta.selectionStart).lastIndexOf('@');
            if (atIdx !== -1) ta.value = val.slice(0, atIdx);
            closeAtPicker();
            loadFileForContext(active.dataset.path);
            ta.focus();
        }
    } else if (e.key === 'Escape') {
        closeAtPicker();
    }
}

// ── Inline Chat (Ctrl+I) ──────────────────────────────────────

function triggerInlineChat() {
    const cm = window.leInstance;
    if (!cm) { openAiPanel(); return; }

    if (aiInlineWidget) {
        aiInlineWidget.clear();
        aiInlineWidget = null;
        cm.focus();
        return;
    }

    const cursor     = cm.getCursor();
    const lineNum    = cursor.line;
    const selection  = cm.getSelection();
    const lineText   = cm.getLine(lineNum) || '';
    const hintText   = selection
        ? selection.slice(0, 55) + (selection.length > 55 ? '…' : '')
        : lineText.trim().slice(0, 55) || `line ${lineNum + 1}`;

    const el = document.createElement('div');
    el.className = 'ai-inline-widget';
    el.innerHTML =
        `<div class="ai-inline-header">` +
          `<span class="ai-inline-icon">${AI_ICON_SVG}</span>` +
          `<span class="ai-inline-label">AI</span>` +
          `<span class="ai-inline-hint">${escapeHtml(hintText)}</span>` +
          `<button class="ai-inline-close">✕</button>` +
        `</div>` +
        `<div class="ai-inline-input-row">` +
          `<input class="ai-inline-input" type="text" placeholder="What to do with this text?" autocomplete="off">` +
          `<button class="ai-inline-send">` +
            `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/></svg>` +
          `</button>` +
        `</div>` +
        `<div class="ai-inline-result hidden">` +
          `<div class="ai-inline-result-text"></div>` +
          `<div class="ai-inline-actions">` +
            `<button class="ai-inline-accept">✓ Apply</button>` +
            `<button class="ai-inline-reject">✕ Discard</button>` +
          `</div>` +
        `</div>`;

    aiInlineWidget = cm.addLineWidget(lineNum, el, { coverGutter: false, noHScroll: true });
    cm.scrollIntoView({ line: lineNum, ch: 0 }, 80);

    const inputEl  = el.querySelector('.ai-inline-input');
    const sendEl   = el.querySelector('.ai-inline-send');
    const resultEl = el.querySelector('.ai-inline-result');
    const resultTx = el.querySelector('.ai-inline-result-text');

    setTimeout(() => inputEl.focus(), 50);

    const closeWidget = () => {
        aiInlineWidget?.clear();
        aiInlineWidget = null;
        cm.focus();
    };

    el.querySelector('.ai-inline-close').onclick = closeWidget;
    inputEl.addEventListener('keydown', e => { if (e.key === 'Escape') closeWidget(); });

    const ARROW_SVG = `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/></svg>`;

    const doSend = async () => {
        const prompt = inputEl.value.trim();
        if (!prompt) return;

        const key = getAiKey();
        if (!key) { openAiPanel(); showAiKeyBanner(); closeWidget(); return; }

        sendEl.disabled  = true;
        inputEl.disabled = true;
        sendEl.innerHTML = '<div class="ai-inline-spinner"></div>';

        const context = selection || lineText;

        try {
            const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${key}`,
                    'HTTP-Referer': window.location.origin,
                    'X-Title': 'Leaf Notes',
                },
                body: JSON.stringify({
                    model: getAiModel(),
                    max_tokens: Math.min(getAiMaxTokens(800), 1500),
                    temperature: getAiTemperature(),
                    messages: [
                        {
                            role: 'system',
                            content:
                                'You are a writing assistant in a Markdown editor. ' +
                                'The user gives you text and an instruction. ' +
                                'Reply ONLY with the rewritten text. No explanations, no code fences.',
                        },
                        { role: 'user', content: `Text:\n${context}\n\nInstruction: ${prompt}` },
                    ],
                }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error?.message || `HTTP ${res.status}`);
            }

            const data   = await res.json();
            const result = (data.choices?.[0]?.message?.content || '').trim();

            sendEl.disabled  = false;
            inputEl.disabled = false;
            sendEl.innerHTML = ARROW_SVG;

            resultTx.textContent = result;
            resultEl.classList.remove('hidden');
            aiInlineWidget?.changed();

            el.querySelector('.ai-inline-accept').onclick = () => {
                if (selection) {
                    cm.replaceSelection(result);
                } else {
                    const ln = cm.getLine(lineNum);
                    cm.replaceRange(result, { line: lineNum, ch: 0 }, { line: lineNum, ch: ln.length });
                }
                closeWidget();
            };
            el.querySelector('.ai-inline-reject').onclick = closeWidget;

        } catch (err) {
            sendEl.disabled  = false;
            inputEl.disabled = false;
            sendEl.innerHTML = ARROW_SVG;
            inputEl.value       = '';
            inputEl.placeholder = '⚠ ' + err.message;
        }
    };

    sendEl.onclick = doSend;
    inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') doSend(); });
}

// ── Init ──────────────────────────────────────────────────────

let _aiChatInited = false;

function initAiChat() {
    // Guard: never run twice (lazy load can trigger this more than once)
    if (_aiChatInited) return;
    _aiChatInited = true;

    // Prime the in-memory AI key cache from encrypted localStorage
    loadAiKeyToMemory();

    // NOTE: aiPanelToggle is already wired in main.js via _openAiWithLoad.
    // Adding another listener here would double-toggle the panel — don't do it.
    const clearBtn = document.getElementById('aiClearBtn');
    const sendBtn  = document.getElementById('aiSendBtn');
    const ta       = document.getElementById('aiTextarea');

    if (clearBtn) clearBtn.addEventListener('click', clearAiConversation);
    if (sendBtn)  sendBtn.addEventListener('click', sendAiMessage);

    if (!ta) return;

    ta.addEventListener('keydown', e => {
        handleAtKeydown(e);
        // Enter → send  |  Shift+Enter → newline (textarea default)
        if (e.key === 'Enter' && !e.shiftKey && !aiAtPickerActive) {
            e.preventDefault();
            sendAiMessage();
        }
    });

    ta.addEventListener('input', () => {
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
        handleAtInput({ target: ta });
    });

    // Close @ picker when clicking outside
    document.addEventListener('mousedown', e => {
        if (!e.target.closest('#aiAtPicker') && !e.target.closest('#aiTextarea')) {
            closeAtPicker();
        }
    });

    // Mobile: swipe-down to close AI panel
    let touchStartY = 0;
    document.getElementById('aiPanel').addEventListener('touchstart', e => {
        touchStartY = e.touches[0].clientY;
    }, { passive: true });
    document.getElementById('aiPanel').addEventListener('touchend', e => {
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (dy > 60 && aiPanelOpen) closeAiPanel();
    }, { passive: true });

    // Ctrl+I fallback (when CM not active)
    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'i' && !window.leInstance) {
            e.preventDefault();
            triggerInlineChat();
        }
    });

    // ── FIX 2: Resizable panel (desktop only) ─────────────────────────────────
    const panel  = document.getElementById('aiPanel');
    const handle = document.getElementById('aiResizeHandle');
    let _resizing = false, _startX = 0, _startW = 0;

    if (handle) {
        handle.addEventListener('mousedown', e => {
            if (window.innerWidth <= 768) return;
            _resizing = true;
            _startX   = e.clientX;
            _startW   = panel.offsetWidth;
            handle.classList.add('resizing');
            document.body.style.cursor     = 'col-resize';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        });
    }

    document.addEventListener('mousemove', e => {
        if (!_resizing) return;
        // Dragging leftward makes the panel wider
        const w = Math.min(Math.max(_startW + (_startX - e.clientX), 240), Math.floor(window.innerWidth * 0.55));
        // Set on :root so ALL elements (panel, toggle, etc.) can read the variable
        document.documentElement.style.setProperty('--ai-panel-w', w + 'px');
        localStorage.setItem('leaf_ai_panel_w', w);
    });

    document.addEventListener('mouseup', () => {
        if (!_resizing) return;
        _resizing = false;
        handle?.classList.remove('resizing');
        document.body.style.cursor     = '';
        document.body.style.userSelect = '';
    });

    // Expose globals
    window.openAiPanel           = openAiPanel;
    window.closeAiPanel          = closeAiPanel;
    window.toggleAiPanel         = toggleAiPanel;
    window.updateAiContextBadge  = updateAiContextBadge;
    window.triggerInlineChat     = triggerInlineChat;
}

// Works both when loaded statically (DOMContentLoaded fires) and lazily (already loaded)
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAiChat);
} else {
    initAiChat();
}
