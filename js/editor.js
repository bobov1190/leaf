// ═══════════════════════════════════════════════════════════════════════════════
// EDITOR.JS — Edit mode (legacy textarea), file save, rename, wiki-link creation
// Depends on: state.js, github.js, renderer.js, filetree.js, ui.js
// ═══════════════════════════════════════════════════════════════════════════════

// ── Edit Mode (legacy textarea fallback) ─────────────────────────────────────

function toggleEditMode() {
    if (!getTokenLocally()) {
        openTokenModal();
        showToast('Сначала введите токен', 'error');
        return;
    }

    isEditMode = true;
    const cached  = fileCache.get(currentFile);
    const content = cached?.raw || '';

    document.getElementById('contentArea').innerHTML = `
        <div class="editor-wrap fade-in">
            <textarea id="mdEditor" spellcheck="false">${escapeHtml(content)}</textarea>
            <div class="editor-hint">Ctrl+S · Esc отмена</div>
        </div>`;

    document.getElementById('saveBtn').style.display   = 'flex';
    document.getElementById('cancelBtn').style.display = 'flex';
    setStatusMode('edit');

    const ta = document.getElementById('mdEditor');
    ta.focus();
    ta.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveFile(); }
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

// ── Save File to GitHub ───────────────────────────────────────────────────────

async function saveFile() {
    if (!getTokenLocally()) { openTokenModal(); return; }
    if (!currentFile || !currentFileSha) return;

    const ta = document.getElementById('mdEditor');
    if (!ta) return;

    const newContent = ta.value;
    const saveBtn    = document.getElementById('saveBtn');
    saveBtn.classList.add('loading');

    try {
        const api = getGithubAPI();
        const res = await fetch(`${api}/contents/${currentFile}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Update ${currentFile.split('/').pop()}`,
                content: encodeBase64UTF8(newContent),
                sha: currentFileSha,
            }),
        });

        if (!res.ok) {
            const e = await res.json();
            throw new Error(e.message || `HTTP ${res.status}`);
        }

        const data       = await res.json();
        const newSha     = data.content.sha;
        const fileName   = currentFile.split('/').pop();
        const folderPath = currentFile.split('/').slice(0, -1).join(' / ');

        // Re-render markdown (or code) for the new content
        let html;
        if (isMarkdown(currentFile)) {
            const links  = [];
            const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
            let m;
            while ((m = linkRe.exec(newContent)) !== null) links.push(m[1].trim());
            linkCache.set(currentFile, links);

            const processed = newContent.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                const [lp, dt] = link.split('|');
                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
            });
            html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
        } else {
            html = buildCodeView(newContent, currentFile);
        }

        fileCache.set(currentFile, { fileName, folderPath, html, raw: newContent, sha: newSha });
        currentFileSha = newSha;
        isEditMode     = false;
        displayContent(fileName, folderPath, html);
        setEditButtons(true);

        // Clear autosave draft after a successful GitHub save
        if (typeof AS !== 'undefined') AS.clear(currentFile);

        showToast('Сохранено ✓');
    } catch (err) {
        console.error(err);
        showToast(`Ошибка: ${err.message}`, 'error');
    } finally {
        saveBtn.classList.remove('loading');
    }
}

// ── Inline Rename ─────────────────────────────────────────────────────────────

/** Turns the filename breadcrumb into an editable input. */
function startInlineRename(fnameEl, fileName) {
    if (isEditMode) return;
    if (fnameEl.querySelector('input')) return; // already open

    const ext         = currentFile.split('.').pop();
    const displayName = (ext === 'md' || ext === 'markdown')
        ? fileName.replace(/\.(md|markdown)$/i, '')
        : fileName;

    const input       = document.createElement('input');
    input.type        = 'text';
    input.className   = 'nav-rename-input';
    input.value       = displayName;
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
        if (e.key === 'Enter')  { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        input.style.width = Math.max(80, input.value.length * 8 + 24) + 'px';
    });
    input.addEventListener('input', () => {
        input.style.width = Math.max(80, input.value.length * 8 + 24) + 'px';
    });
    input.addEventListener('blur', commit);
}

/**
 * Renames a file on GitHub by creating it at the new path then deleting the old one.
 * Updates fileStructure, fileCache, linkCache, tabs, and the active display.
 */
async function renameFile(oldPath, newFileName) {
    if (!getTokenLocally()) { openTokenModal(); return; }

    const folder  = oldPath.split('/').slice(0, -1).join('/');
    const newPath = folder ? `${folder}/${newFileName}` : newFileName;

    if (newPath === oldPath) return;

    const conflict = fileStructure.find(i =>
        i.path.toLowerCase() === newPath.toLowerCase() && i.type === 'blob'
    );
    if (conflict) {
        showToast(`Файл «${newFileName}» уже существует`, 'error');
        loadFile(oldPath, true);
        return;
    }

    const api = getGithubAPI();
    showToast('Переименование...');

    try {
        // 1. Read current content + SHA
        const cached = fileCache.get(oldPath);
        let raw = cached?.raw;
        let sha = cached?.sha || currentFileSha;

        if (!raw) {
            const res  = await fetch(`${api}/contents/${oldPath}?_=${Date.now()}`, { headers: authHeaders() });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            raw = decodeBase64UTF8(data.content);
            sha = data.sha;
        }

        // 2. Create at new path
        const createRes = await fetch(`${api}/contents/${newPath}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Rename ${oldPath.split('/').pop()} → ${newFileName}`,
                content: encodeBase64UTF8(raw),
            }),
        });
        if (!createRes.ok) {
            const e = await createRes.json();
            throw new Error(e.message || `Create failed: ${createRes.status}`);
        }
        const createData = await createRes.json();
        const newSha     = createData.content.sha;

        // 3. Delete old path
        const deleteRes = await fetch(`${api}/contents/${oldPath}`, {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Remove ${oldPath.split('/').pop()} (renamed)`,
                sha,
            }),
        });
        if (!deleteRes.ok) {
            const e = await deleteRes.json();
            throw new Error(e.message || `Delete failed: ${deleteRes.status}`);
        }

        // 4. Update local state
        const idx = fileStructure.findIndex(i => i.path === oldPath);
        if (idx !== -1) fileStructure[idx] = { path: newPath, type: 'blob', sha: newSha };

        if (fileCache.has(oldPath)) {
            const c = fileCache.get(oldPath);
            fileCache.delete(oldPath);
            fileCache.set(newPath, {
                ...c,
                fileName:   newPath.split('/').pop(),
                folderPath: newPath.split('/').slice(0, -1).join(' / '),
                sha:        newSha,
            });
        }
        if (linkCache.has(oldPath)) {
            linkCache.set(newPath, linkCache.get(oldPath));
            linkCache.delete(oldPath);
        }

        tabs.forEach(t => { if (t.path === oldPath) t.path = newPath; });
        currentFile    = newPath;
        currentFileSha = newSha;

        renderFileTree();
        const cached2 = fileCache.get(newPath);
        if (cached2) displayContent(cached2.fileName, cached2.folderPath, cached2.html);
        renderTabBar();

        setTimeout(() => {
            document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
            const ti = document.querySelector(`.tree-item[data-path="${newPath}"]`);
            if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        }, 50);

        showToast(`Переименовано → ${newFileName} ✓`);
    } catch (err) {
        console.error(err);
        showToast(`Ошибка: ${err.message}`, 'error');
        loadFile(oldPath);
    }
}

// ── Wiki Links ────────────────────────────────────────────────────────────────

/** Adds click handlers to all [[wiki-link]] anchors in the rendered content. */
function attachWikiLinkHandlers() {
    document.querySelectorAll('.wiki-link').forEach(link => {
        const name = link.getAttribute('data-note');
        const file = fileStructure.find(i =>
            i.path.split('/').pop().replace(/\.(md|markdown)$/i, '').toLowerCase() === name.toLowerCase()
            && i.type === 'blob'
        );

        // Style links to non-existent notes (like Obsidian)
        if (!file) {
            link.classList.add('wiki-link-unresolved');
            link.title = `Создать заметку: ${name}`;
        }

        link.addEventListener('click', async e => {
            e.preventDefault();
            if (file) {
                openFileInTab(file.path, e.ctrlKey || e.metaKey);
            } else {
                await createNoteFromWikiLink(name);
            }
        });
    });
}

/**
 * Creates a new empty markdown note on GitHub when clicking an unresolved
 * [[wiki-link]], then navigates to it — identical to Obsidian's behaviour.
 */
async function createNoteFromWikiLink(noteName) {
    if (!getTokenLocally()) {
        openTokenModal();
        showToast('Сначала введите токен для создания заметок', 'error');
        return;
    }

    const api      = getGithubAPI();
    if (!api) return;

    const folder   = currentFile ? currentFile.split('/').slice(0, -1).join('/') : '';
    const filePath = folder ? `${folder}/${noteName}.md` : `${noteName}.md`;

    // Guard against case-insensitive duplicates
    const exists = fileStructure.find(i =>
        i.path.toLowerCase() === filePath.toLowerCase() && i.type === 'blob'
    );
    if (exists) { loadFile(exists.path); return; }

    showToast(`Создаю заметку «${noteName}»...`);

    try {
        const initialContent = `# ${noteName}\n\n`;
        const res = await fetch(`${api}/contents/${filePath}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Create ${noteName}.md`,
                content: encodeBase64UTF8(initialContent),
            }),
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || `HTTP ${res.status}`);
        }

        const data       = await res.json();
        const fileName   = filePath.split('/').pop();
        const folderPath = filePath.split('/').slice(0, -1).join(' / ');
        const processed  = initialContent.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
            const [lp, dt] = link.split('|');
            return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
        });

        fileStructure.push({ path: filePath, type: 'blob', sha: data.content.sha });
        fileCache.set(filePath, {
            fileName, folderPath,
            html: `<div class="markdown-content">${marked.parse(processed)}</div>`,
            raw:  initialContent,
            sha:  data.content.sha,
        });
        linkCache.set(filePath, []);

        renderFileTree();
        loadFile(filePath);
        showToast(`Заметка «${noteName}» создана ✓`);

        setTimeout(() => {
            const ti = document.querySelector(`.tree-item[data-path="${filePath}"]`);
            if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        }, 100);
    } catch (err) {
        console.error(err);
        showToast(`Ошибка создания: ${err.message}`, 'error');
    }
}
