// ═══════════════════════════════════════════════════════════════════════════════
// EDITOR PATCH — Updated for Live CodeMirror 5 editor
// Overrides cancelEdit and saveFile to work with leGetContent()
// toggleEditMode is no longer used (files are always in CM5)
// ═══════════════════════════════════════════════════════════════════════════════

let _editorMode  = 'edit'; // kept for split-view compatibility
let _editorDirty = false;

// ── Toolbar HTML (shown when user wants explicit toolbar) ─────────────────────
function _buildToolbar() {
    return `<div class="editor-toolbar" id="editorToolbar">
        <button class="et-btn et-bold"   title="Bold (Ctrl+B)"   onclick="_fmt('**','**','bold text')">B</button>
        <button class="et-btn et-italic" title="Italic (Ctrl+I)" onclick="_fmt('*','*','italic text')"><i>I</i></button>
        <button class="et-btn et-strike" title="Strikethrough"   onclick="_fmt('~~','~~','text')">S</button>
        <div class="et-sep"></div>
        <button class="et-btn" title="H1" onclick="_fmtLine('# ')">H1</button>
        <button class="et-btn" title="H2" onclick="_fmtLine('## ')">H2</button>
        <button class="et-btn" title="H3" onclick="_fmtLine('### ')">H3</button>
        <div class="et-sep"></div>
        <button class="et-btn" title="Bullet list"  onclick="_fmtLine('- ')">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>
        </button>
        <button class="et-btn" title="Blockquote"   onclick="_fmtLine('> ')">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1zm12 0c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>
        </button>
        <button class="et-btn" title="Code block"   onclick="_fmtBlock()">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>
        </button>
        <button class="et-btn" title="Link (Ctrl+K)" onclick="_fmtLink()">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>
        </button>
        <button class="et-btn" title="Wiki Link" onclick="_fmt('[[',']]','note name')" style="font-size:11px">[[]]</button>
        <button class="et-btn" title="HR" onclick="_fmtLine('---', true)">—</button>
    </div>`;
}

// ── cancelEdit: revert CM5 content to last cached version ────────────────────
function cancelEdit() {
    isEditMode   = false;
    _editorDirty = false;

    const cached = currentFile ? fileCache.get(currentFile) : null;
    if (cached && window.leGetContent !== undefined) {
        // Revert CodeMirror to saved content
        if (typeof leSetContent === 'function') {
            leSetContent(cached.raw || '');
        }
    } else if (cached) {
        // Fallback: re-render
        displayContent(cached.fileName, cached.folderPath, cached.html);
    }

    // Hide save/cancel buttons (live mode)
    document.getElementById('saveBtn').style.display   = 'none';
    document.getElementById('cancelBtn').style.display = 'none';
    setStatusMode('read');

    const posEl = document.getElementById('statusEditorPos');
    if (posEl) { posEl.textContent = ''; posEl.classList.remove('visible'); }
}

// ── saveFile: get content from CM5, save to GitHub (or sandbox) ──────────────
async function saveFile() {
    // ── Sandbox mode: save to localStorage ────────────────────────────────────
    if (window.currentUser && window.currentUser.isAnonymous) {
        let newContent = typeof leGetContent === 'function' ? leGetContent() : null;
        if (newContent === null) {
            const ta = document.getElementById('mdEditor');
            if (ta) newContent = ta.value; else return;
        }
        if (newContent !== null && currentFile) {
            if (typeof sandboxSaveContent === 'function') sandboxSaveContent(currentFile, newContent);
            const fileName   = currentFile.split('/').pop();
            const folderPath = currentFile.split('/').slice(0, -1).join(' / ');
            let html;
            if (typeof isMarkdown === 'function' && isMarkdown(currentFile)) {
                const processed = newContent.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                    const [lp, dt] = link.split('|');
                    return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
                });
                html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
            } else {
                html = typeof buildCodeView === 'function' ? buildCodeView(newContent, currentFile) : `<pre>${newContent}</pre>`;
            }
            fileCache.set(currentFile, { fileName, folderPath, html, raw: newContent, sha: 'sandbox' });
            isEditMode = false; _editorDirty = false;
            if (typeof leMarkClean === 'function') leMarkClean();
            if (typeof renderTabBar === 'function') renderTabBar();
            showToast('Сохранено (Sandbox) ✓', 'success');
        }
        return;
    }

    if (!getTokenLocally()) { openTokenModal(); return; }
    if (!currentFile || !currentFileSha) return;

    // Get content from live CM5 editor (or fallback textarea)
    let newContent = typeof leGetContent === 'function' ? leGetContent() : null;
    if (newContent === null) {
        const ta = document.getElementById('mdEditor');
        if (ta) newContent = ta.value; else return;
    }

    const saveBtn = document.getElementById('saveBtn');
    if (saveBtn) saveBtn.classList.add('ib-loading');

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

        const data       = await res.json();
        const newSha     = data.content.sha;
        const fileName   = currentFile.split('/').pop();
        const folderPath = currentFile.split('/').slice(0, -1).join(' / ');

        // Rebuild HTML for cache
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
        isEditMode     = false;
        _editorDirty   = false;

        // Mark CM5 clean
        if (typeof leMarkClean === 'function') leMarkClean();

        // Update tab bar (remove unsaved indicator)
        if (typeof renderTabBar === 'function') renderTabBar();

        showToast('Сохранено ✓', 'success');
        if (typeof AS !== 'undefined') AS.clear(currentFile);
        updateStatusBar();

    } catch (err) {
        console.error(err);
        showToast(`Ошибка: ${err.message}`, 'error');
    } finally {
        if (saveBtn) saveBtn.classList.remove('ib-loading');
    }
}

// ── Inject cursor position into status bar ────────────────────────────────────
(function _patchStatusBar() {
    const bar = document.querySelector('.status-bar');
    if (!bar) return;
    const posSpan = document.createElement('span');
    posSpan.className = 'status-item';
    posSpan.id = 'statusEditorPos';
    posSpan.style.fontFamily = "'JetBrains Mono', monospace";
    posSpan.style.fontSize   = '11px';
    posSpan.style.opacity    = '0';
    posSpan.style.transition = 'opacity .15s';
    posSpan.addEventListener('transitionend', () => {});
    // Show when text is set
    const orig = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
    Object.defineProperty(posSpan, 'textContent', {
        set(v) {
            orig.set.call(this, v);
            this.style.opacity = v ? '1' : '0';
        },
        get() { return orig.get.call(this); }
    });
    const right = bar.querySelector('.status-right');
    if (right) right.insertBefore(posSpan, right.firstChild);
})();

console.log('✏️  Editor patch (CM5 live) loaded');
