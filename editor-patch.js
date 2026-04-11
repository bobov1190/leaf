// ═══════════════════════════════════════════════════════════════════════════════
// EDITOR PATCH — Rich Markdown Editor
// Loads after app.js and overrides toggleEditMode / cancelEdit / saveFile
// ═══════════════════════════════════════════════════════════════════════════════

let _editorMode     = localStorage.getItem('editorMode') || 'edit'; // 'edit' | 'split'
let _editorDirty    = false;
let _resizerActive  = false;

// ── Toolbar HTML ───────────────────────────────────────────────────────────────
function _buildToolbar() {
    return `<div class="editor-toolbar" id="editorToolbar">
        <button class="et-btn et-bold"   title="Bold (Ctrl+B)"        onclick="_fmt('**','**','bold text')">B</button>
        <button class="et-btn et-italic" title="Italic (Ctrl+I)"      onclick="_fmt('*','*','italic text')"><i>I</i></button>
        <button class="et-btn et-strike" title="Strikethrough"        onclick="_fmt('~~','~~','text')">S</button>
        <div class="et-sep"></div>
        <button class="et-btn" title="Heading 1"  onclick="_fmtLine('# ')">H1</button>
        <button class="et-btn" title="Heading 2"  onclick="_fmtLine('## ')">H2</button>
        <button class="et-btn" title="Heading 3"  onclick="_fmtLine('### ')">H3</button>
        <div class="et-sep"></div>
        <button class="et-btn" title="Bullet list"    onclick="_fmtLine('- ')">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>
        </button>
        <button class="et-btn" title="Ordered list"   onclick="_fmtLine('1. ')">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg>
        </button>
        <button class="et-btn" title="Blockquote"     onclick="_fmtLine('> ')">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1zm12 0c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>
        </button>
        <button class="et-btn" title="Inline code"    onclick="_fmt('\`','\`','code')">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>
        </button>
        <button class="et-btn" title="Code block"     onclick="_fmtBlock()">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" stroke-width="2"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 9l-3 3 3 3M15 9l3 3-3 3"/></svg>
        </button>
        <button class="et-btn" title="Link (Ctrl+K)"  onclick="_fmtLink()">
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>
        </button>
        <button class="et-btn" title="Horizontal rule" onclick="_fmtLine('---', true)">—</button>
        <div class="et-sep"></div>
        <button class="et-btn" title="Wiki Link [[note]]" onclick="_fmt('[[',']]','note name')" style="font-size:11px;letter-spacing:0">[[]]</button>

        <div class="et-modes">
            <button class="et-mode-btn ${_editorMode === 'edit' ? 'active' : ''}"
                    id="etBtnEdit" onclick="_setEditorMode('edit')" title="Editor only">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                </svg>
                Edit
            </button>
            <button class="et-mode-btn ${_editorMode === 'split' ? 'active' : ''}"
                    id="etBtnSplit" onclick="_setEditorMode('split')" title="Split view">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <rect x="3" y="3" width="18" height="18" rx="2" stroke-width="2"/>
                    <line x1="12" y1="3" x2="12" y2="21" stroke-width="2"/>
                </svg>
                Split
            </button>
        </div>
    </div>`;
}

// ── Override toggleEditMode ────────────────────────────────────────────────────
function toggleEditMode() {
    if (!getTokenLocally()) {
        openTokenModal();
        showToast('Сначала введите токен', 'error');
        return;
    }

    isEditMode  = true;
    _editorDirty = false;
    const cached  = fileCache.get(currentFile);
    const content = cached?.raw || '';

    // Make content-body a flex container
    const cb = document.querySelector('.content-body');
    if (cb) cb.classList.add('editor-mode');

    document.getElementById('contentArea').innerHTML = `
        <div class="editor-container" id="editorContainer">
            ${_buildToolbar()}
            <div class="editor-split" id="editorSplit">
                <div class="editor-pane" id="editorPane">
                    <div class="editor-pane-header">
                        <span class="editor-pane-label">Markdown</span>
                        <span class="editor-unsaved" id="editorUnsaved">
                            <span class="editor-unsaved-dot"></span>unsaved
                        </span>
                    </div>
                    <textarea id="mdEditor" spellcheck="false">${escapeHtml(content)}</textarea>
                </div>
                <div class="editor-resizer" id="editorResizer"></div>
                <div class="preview-pane markdown-content" id="previewPane"></div>
            </div>
        </div>`;

    document.getElementById('editBtn').style.display   = 'none';
    document.getElementById('saveBtn').style.display   = 'flex';
    document.getElementById('cancelBtn').style.display = 'flex';
    setStatusMode('edit');

    const ta = document.getElementById('mdEditor');
    ta.focus();
    ta.setSelectionRange(0, 0);

    // Apply saved mode
    _setEditorMode(_editorMode, true);

    // Events
    ta.addEventListener('input', _onEditorInput);
    ta.addEventListener('keydown', _onEditorKeydown);
    ta.addEventListener('keyup', _onEditorCursorMove);
    ta.addEventListener('click', _onEditorCursorMove);

    // Resizer drag
    _initResizer();

    // Initial word count
    _updateWordCount(ta);
}

// ── Editor Events ─────────────────────────────────────────────────────────────
function _onEditorInput() {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    _editorDirty = true;
    const ud = document.getElementById('editorUnsaved');
    if (ud) ud.classList.add('visible');
    if (_editorMode === 'split') _updatePreview(ta);
    _updateWordCount(ta);
}

function _onEditorKeydown(e) {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveFile(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'b') { e.preventDefault(); _fmt('**','**','bold text'); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'i') { e.preventDefault(); _fmt('*','*','italic text'); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); _fmtLink(); return; }
    if (e.key === 'Tab') {
        e.preventDefault();
        const s = ta.selectionStart, en = ta.selectionEnd;
        if (s === en) {
            // Simple indent
            ta.value = ta.value.substring(0, s) + '    ' + ta.value.substring(en);
            ta.selectionStart = ta.selectionEnd = s + 4;
        } else {
            // Indent selection lines
            const before = ta.value.substring(0, s);
            const sel    = ta.value.substring(s, en);
            const after  = ta.value.substring(en);
            const indented = sel.replace(/^/gm, '    ');
            ta.value = before + indented + after;
            ta.selectionStart = s;
            ta.selectionEnd   = s + indented.length;
        }
        ta.dispatchEvent(new Event('input'));
    }
    if (e.key === 'Enter') {
        // Auto-continue list items
        const s = ta.selectionStart;
        const lineStart = ta.value.lastIndexOf('\n', s - 1) + 1;
        const line = ta.value.substring(lineStart, s);
        const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s/);
        if (listMatch) {
            e.preventDefault();
            const prefix = listMatch[0];
            // If line is only the prefix (empty item), break the list
            if (line.trim() === listMatch[0].trim()) {
                ta.value = ta.value.substring(0, lineStart) + '\n' + ta.value.substring(s);
                ta.selectionStart = ta.selectionEnd = lineStart + 1;
            } else {
                // Continue with next item
                let nextPrefix = prefix;
                // If numbered list, increment
                const numMatch = prefix.match(/^(\s*)(\d+)\.\s/);
                if (numMatch) {
                    nextPrefix = `${numMatch[1]}${parseInt(numMatch[2]) + 1}. `;
                }
                ta.value = ta.value.substring(0, s) + '\n' + nextPrefix + ta.value.substring(s);
                ta.selectionStart = ta.selectionEnd = s + 1 + nextPrefix.length;
            }
            ta.dispatchEvent(new Event('input'));
        }
    }
}

function _onEditorCursorMove() {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    const pos   = ta.selectionStart;
    const lines = ta.value.substring(0, pos).split('\n');
    const line  = lines.length;
    const col   = lines[lines.length - 1].length + 1;
    const el    = document.getElementById('statusEditorPos');
    if (el) {
        el.textContent = `Ln ${line}, Col ${col}`;
        el.classList.add('visible');
    }
}

// ── Editor Mode (edit / split) ─────────────────────────────────────────────────
function _setEditorMode(mode, noSave) {
    _editorMode = mode;
    if (!noSave) localStorage.setItem('editorMode', mode);

    const preview  = document.getElementById('previewPane');
    const resizer  = document.getElementById('editorResizer');
    const btnEdit  = document.getElementById('etBtnEdit');
    const btnSplit = document.getElementById('etBtnSplit');
    if (!preview) return;

    if (mode === 'split') {
        preview.classList.add('visible');
        if (resizer) resizer.style.display = '';
        btnEdit?.classList.remove('active');
        btnSplit?.classList.add('active');
        const ta = document.getElementById('mdEditor');
        if (ta) _updatePreview(ta);
    } else {
        preview.classList.remove('visible');
        if (resizer) resizer.style.display = 'none';
        btnEdit?.classList.add('active');
        btnSplit?.classList.remove('active');
    }
}

// ── Live Preview ───────────────────────────────────────────────────────────────
function _updatePreview(ta) {
    const preview = document.getElementById('previewPane');
    if (!preview || !ta) return;
    const processed = ta.value.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
        const [lp, dt] = link.split('|');
        return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
    });
    preview.innerHTML = marked.parse(processed);
    preview.querySelectorAll('pre code').forEach(b => hljs.highlightElement(b));
}

// ── Word Count ─────────────────────────────────────────────────────────────────
function _updateWordCount(ta) {
    if (!ta) return;
    const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
    const chars = ta.value.length;
    const el = document.getElementById('statusWordsText');
    if (el) el.textContent = `${words} words · ${chars} chars`;
}

// ── Resizer Drag ───────────────────────────────────────────────────────────────
function _initResizer() {
    const resizer  = document.getElementById('editorResizer');
    const pane     = document.getElementById('editorPane');
    const preview  = document.getElementById('previewPane');
    const split    = document.getElementById('editorSplit');
    if (!resizer || !pane || !preview || !split) return;

    let startX = 0, startW = 0;

    resizer.addEventListener('mousedown', e => {
        _resizerActive = true;
        startX = e.clientX;
        startW = pane.offsetWidth;
        resizer.classList.add('dragging');
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
    });

    document.addEventListener('mousemove', e => {
        if (!_resizerActive) return;
        const dx      = e.clientX - startX;
        const total   = split.offsetWidth;
        const newW    = Math.max(200, Math.min(total - 200, startW + dx));
        const pct     = (newW / total * 100).toFixed(2);
        pane.style.flex = `0 0 ${pct}%`;
        preview.style.flex = `1`;
    });

    document.addEventListener('mouseup', () => {
        if (!_resizerActive) return;
        _resizerActive = false;
        resizer.classList.remove('dragging');
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
    });
}

// ── Formatting Helpers ─────────────────────────────────────────────────────────
function _fmt(before, after, placeholder) {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    ta.focus();
    const s = ta.selectionStart, e = ta.selectionEnd;
    const selected = ta.value.substring(s, e) || placeholder;
    // Toggle: if already wrapped, unwrap
    if (ta.value.substring(s - before.length, s) === before &&
        ta.value.substring(e, e + after.length) === after) {
        ta.value = ta.value.substring(0, s - before.length) + selected + ta.value.substring(e + after.length);
        ta.selectionStart = s - before.length;
        ta.selectionEnd   = s - before.length + selected.length;
    } else {
        ta.value = ta.value.substring(0, s) + before + selected + after + ta.value.substring(e);
        ta.selectionStart = s + before.length;
        ta.selectionEnd   = s + before.length + selected.length;
    }
    ta.dispatchEvent(new Event('input'));
}

function _fmtLine(prefix, standalone) {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    ta.focus();
    const s = ta.selectionStart;
    const lineStart = ta.value.lastIndexOf('\n', s - 1) + 1;
    const lineEnd   = ta.value.indexOf('\n', s);
    const eol       = lineEnd === -1 ? ta.value.length : lineEnd;
    const line      = ta.value.substring(lineStart, eol);

    if (standalone) {
        // Insert on new line
        const ins = '\n' + prefix + '\n';
        ta.value = ta.value.substring(0, s) + ins + ta.value.substring(s);
        ta.selectionStart = ta.selectionEnd = s + ins.length;
    } else if (line.startsWith(prefix)) {
        // Toggle off
        ta.value = ta.value.substring(0, lineStart) + line.substring(prefix.length) + ta.value.substring(eol);
        ta.selectionStart = ta.selectionEnd = Math.max(lineStart, s - prefix.length);
    } else {
        // Toggle on (remove other heading/list prefix first)
        const clean = line.replace(/^#+\s|^[-*+]\s|^\d+\.\s|^>\s/, '');
        const stripped = line.length - clean.length;
        ta.value = ta.value.substring(0, lineStart) + prefix + clean + ta.value.substring(eol);
        ta.selectionStart = ta.selectionEnd = s - stripped + prefix.length;
    }
    ta.dispatchEvent(new Event('input'));
}

function _fmtBlock() {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    const selected = ta.value.substring(s, e);
    const block = '\n```\n' + (selected || 'code') + '\n```\n';
    ta.value = ta.value.substring(0, s) + block + ta.value.substring(e);
    ta.selectionStart = s + 5;
    ta.selectionEnd   = s + 5 + (selected || 'code').length;
    ta.dispatchEvent(new Event('input'));
    ta.focus();
}

function _fmtLink() {
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    const selected = ta.value.substring(s, e);
    const isURL = /^https?:\/\//.test(selected);
    const linkText = isURL ? 'link text' : (selected || 'link text');
    const url      = isURL ? selected : 'https://';
    const ins = `[${linkText}](${url})`;
    ta.value = ta.value.substring(0, s) + ins + ta.value.substring(e);
    if (isURL) {
        ta.selectionStart = s + 1;
        ta.selectionEnd   = s + 1 + linkText.length;
    } else {
        ta.selectionStart = s + ins.length - url.length - 1;
        ta.selectionEnd   = s + ins.length - 1;
    }
    ta.dispatchEvent(new Event('input'));
    ta.focus();
}

// ── Override cancelEdit ────────────────────────────────────────────────────────
function cancelEdit() {
    isEditMode   = false;
    _editorDirty = false;
    const cb = document.querySelector('.content-body');
    if (cb) cb.classList.remove('editor-mode');
    const c = fileCache.get(currentFile);
    if (c) displayContent(c.fileName, c.folderPath, c.html);
    setEditButtons(true);
    // Remove cursor pos from status bar
    const el = document.getElementById('statusEditorPos');
    if (el) { el.textContent = ''; el.classList.remove('visible'); }
}

// ── Override saveFile to also clean up editor mode ────────────────────────────
const _origSaveFile = saveFile;
async function saveFile() {
    if (!getTokenLocally()) { openTokenModal(); return; }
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

        const data       = await res.json();
        const newSha     = data.content.sha;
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
                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
            });
            html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
        } else {
            html = buildCodeView(newContent, currentFile);
        }

        fileCache.set(currentFile, { fileName, folderPath, html, raw: newContent, sha: newSha });
        currentFileSha = newSha;
        isEditMode     = false;
        _editorDirty   = false;

        // Clean up editor mode
        const cb = document.querySelector('.content-body');
        if (cb) cb.classList.remove('editor-mode');
        const posEl = document.getElementById('statusEditorPos');
        if (posEl) { posEl.textContent = ''; posEl.classList.remove('visible'); }

        displayContent(fileName, folderPath, html);
        setEditButtons(true);
        showToast('Сохранено ✓', 'success');

    } catch (err) {
        console.error(err);
        showToast(`Ошибка: ${err.message}`, 'error');
    } finally {
        saveBtn.classList.remove('loading');
    }
}

// ── Inject cursor position into status bar ────────────────────────────────────
(function _patchStatusBar() {
    const bar = document.querySelector('.status-bar');
    if (!bar) return;
    const posSpan = document.createElement('span');
    posSpan.className = 'status-item edit-cursor-pos';
    posSpan.id = 'statusEditorPos';
    posSpan.style.fontFamily = "'JetBrains Mono', monospace";
    posSpan.style.fontSize = '11px';
    const right = bar.querySelector('.status-right');
    if (right) right.insertBefore(posSpan, right.firstChild);
})();

console.log('✏️  Editor patch loaded');
