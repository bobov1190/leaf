// ═══════════════════════════════════════════════════════════════════
// LIVE EDITOR — CodeMirror 5 always-on smart editor
// Replaces static HTML view + textarea for all file types
// ═══════════════════════════════════════════════════════════════════

let _leInstance = null;
let _leDirty    = false;

// Extension → CodeMirror mode
const _LE_MODES = {
    md: 'markdown', markdown: 'markdown',
    js: 'javascript', jsx: 'javascript',
    ts: { name: 'javascript', typescript: true },
    tsx: { name: 'javascript', typescript: true },
    py: 'python',
    css: 'css', scss: 'css', less: 'css',
    html: 'htmlmixed', htm: 'htmlmixed',
    xml: 'xml', vue: 'xml', svelte: 'xml',
    json: { name: 'javascript', json: true },
    yaml: 'yaml', yml: 'yaml',
    sql: 'sql',
    sh: 'shell', bash: 'shell', zsh: 'shell',
    java: 'text/x-java',
    cpp: 'text/x-c++src', cc: 'text/x-c++src',
    c: 'text/x-csrc', h: 'text/x-csrc',
    cs: 'text/x-csharp',
    rb: 'text/x-ruby',
    php: 'text/x-php',
    kt: 'text/x-kotlin',
    swift: 'swift',
    rs: 'rust',
    go: 'go',
    r: 'r',
    txt: 'text/plain',
};

function leGetMode(path) {
    const ext = (path || '').split('.').pop().toLowerCase();
    return _LE_MODES[ext] || 'text/plain';
}

function leIsMarkdown(path) {
    const ext = (path || '').split('.').pop().toLowerCase();
    return ext === 'md' || ext === 'markdown';
}

// Create CodeMirror editor in the given container
function leCreate(container, content, path) {
    leDestroy();
    if (!window.CodeMirror) return null;

    const mode  = leGetMode(path);
    const isMd  = leIsMarkdown(path);

    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'le-wrap' + (isMd ? '' : ' le-wrap-code');
    container.appendChild(wrap);

    _leInstance = CodeMirror(wrap, {
        value:             content,
        mode:              mode,
        theme:             'notesld',
        lineWrapping:      true,
        tabSize:           4,
        indentWithTabs:    false,
        autofocus:         false,
        styleActiveLine:   true,
        matchBrackets:     !isMd,
        autoCloseBrackets: !isMd,
        lineNumbers:       !isMd,
        showCursorWhenSelecting: true,
        extraKeys: {
            'Ctrl-S': () => { if (typeof saveFile === 'function') saveFile(); },
            'Cmd-S':  () => { if (typeof saveFile === 'function') saveFile(); },
            'Ctrl-B': () => { if (typeof _fmt === 'function') _fmt('**','**','bold text'); },
            'Cmd-B':  () => { if (typeof _fmt === 'function') _fmt('**','**','bold text'); },
            'Ctrl-I': () => { if (typeof _fmt === 'function') _fmt('*','*','italic text'); },
            'Cmd-I':  () => { if (typeof _fmt === 'function') _fmt('*','*','italic text'); },
            'Ctrl-K': () => { if (typeof _fmtLink === 'function') _fmtLink(); },
            'Cmd-K':  () => { if (typeof _fmtLink === 'function') _fmtLink(); },
            'Tab': cm => cm.somethingSelected()
                ? cm.indentSelection('add')
                : cm.replaceSelection('    '),
            'Shift-Tab': cm => cm.indentSelection('subtract'),
            'Enter': isMd ? _leAutoList : CodeMirror.Pass,
        },
    });

    _leInstance.setSize('100%', '100%');
    _leDirty = false;

    // Auto-draft: save to localStorage on every change
    _leInstance.on('change', (cm, change) => {
        if (change.origin === 'setValue') return;
        const path = (typeof currentFile !== 'undefined') ? currentFile : null;
        if (path && typeof asDraftOnChange === 'function') {
            asDraftOnChange(path, () => cm.getValue());
        }
    });

    // Wiki-link navigation: click on [[notename]] → open file
    _leInstance.on('mousedown', (cm, e) => {
        const pos  = cm.coordsChar({ left: e.clientX, top: e.clientY });
        const line = cm.getLine(pos.line);
        if (!line) return;
        const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
        let m;
        while ((m = re.exec(line)) !== null) {
            if (pos.ch >= m.index && pos.ch <= m.index + m[0].length) {
                const noteName = m[1].split('|')[0].trim();
                // fileStructure is a let-var in app.js — accessible by name, NOT via window.*
                const fs = (typeof fileStructure !== 'undefined') ? fileStructure : [];
                const file = fs.find(f =>
                    f.type === 'blob' &&
                    f.path.split('/').pop().replace(/\.(md|markdown)$/i,'').toLowerCase() === noteName.toLowerCase()
                );
                if (file && typeof openFileInTab === 'function') {
                    e.preventDefault();
                    openFileInTab(file.path, e.ctrlKey || e.metaKey);
                } else if (typeof createNoteFromWikiLink === 'function') {
                    e.preventDefault();
                    createNoteFromWikiLink(noteName);
                }
                return;
            }
        }
    });

    // Live preview — markdown-only Obsidian-style
    if (isMd && typeof lpInit === 'function') lpInit(_leInstance);

    // Dirty tracking
    _leInstance.on('change', (cm, change) => {
        if (change.origin === 'setValue') return;
        if (!_leDirty) { _leDirty = true; _leOnDirty(); }
    });

    // Cursor position in status bar
    _leInstance.on('cursorActivity', () => {
        const c = _leInstance.getCursor();
        const el = document.getElementById('statusEditorPos');
        if (el) { el.textContent = `Ln ${c.line+1}  Col ${c.ch+1}`; el.classList.add('visible'); }
    });

    return _leInstance;
}

// Auto-continue lists on Enter
function _leAutoList(cm) {
    const cursor = cm.getCursor();
    const line   = cm.getLine(cursor.line);
    const match  = line.match(/^(\s*)([-*+]|\d+\.)\s/);
    if (!match) return CodeMirror.Pass;
    const body = line.substring(match[0].length);
    if (!body.trim()) {
        // Empty item → break list
        cm.replaceRange('\n', { line: cursor.line, ch: 0 }, cursor);
        return;
    }
    let prefix = match[0];
    const numMatch = prefix.match(/^(\s*)(\d+)\.\s/);
    if (numMatch) prefix = `${numMatch[1]}${parseInt(numMatch[2]) + 1}. `;
    cm.replaceRange('\n' + prefix, cursor);
}

// Destroy current editor
function leDestroy() {
    if (typeof lpDestroy === 'function') lpDestroy();
    if (_leInstance) {
        try {
            const w = _leInstance.getWrapperElement();
            if (w && w.parentNode) w.parentNode.removeChild(w);
        } catch {}
        _leInstance = null;
    }
    _leDirty = false;
    _leOnClean();
}

// Get current editor value
function leGetContent() {
    return _leInstance ? _leInstance.getValue() : null;
}

// Set content without marking dirty
function leSetContent(content) {
    if (!_leInstance) return;
    _leInstance.setValue(content);
    _leDirty = false;
    _leOnClean();
}

// Mark clean after save
function leMarkClean() {
    _leDirty = false;
    _leOnClean();
}

function leIsDirty() { return _leDirty; }

function leRefresh() {
    if (_leInstance) setTimeout(() => _leInstance.refresh(), 10);
}

function leFocus() {
    if (_leInstance) _leInstance.focus();
}

// ── Dirty / clean UI handlers ─────────────────────────────────────

function _leOnDirty() {
    // Show unsaved dot in nav
    let dot = document.getElementById('leUnsavedDot');
    if (!dot) {
        dot = document.createElement('span');
        dot.id = 'leUnsavedDot';
        dot.className = 'le-unsaved-dot';
        dot.title = 'Несохранённые изменения — Ctrl+S для сохранения';
        const fp = document.getElementById('navFilepath');
        if (fp) fp.insertAdjacentElement('beforebegin', dot);
    }
    dot.classList.add('visible');

    // Show Save + Cancel buttons
    if (typeof setEditButtons === 'function') setEditButtons(false);
    const saveBtn   = document.getElementById('saveBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    if (saveBtn)   saveBtn.style.display   = 'flex';
    if (cancelBtn) cancelBtn.style.display = 'flex';

    if (typeof setStatusMode === 'function') setStatusMode('edit');
    isEditMode = true;
}

function _leOnClean() {
    const dot = document.getElementById('leUnsavedDot');
    if (dot) dot.classList.remove('visible');

    const saveBtn   = document.getElementById('saveBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    if (saveBtn)   saveBtn.style.display   = 'none';
    if (cancelBtn) cancelBtn.style.display = 'none';
    const editBtn = document.getElementById('editBtn');
    if (editBtn)   editBtn.style.display   = 'none'; // not needed in live mode

    if (typeof setStatusMode === 'function') setStatusMode('read');
    isEditMode = false;
}

// ── Toolbar helpers (CM5 versions of _fmt, _fmtLine, etc.) ───────
// These override the textarea-based helpers from editor-patch.js

function _fmt(before, after, placeholder) {
    if (!_leInstance) return;
    const doc = _leInstance.getDoc();
    const from = doc.getCursor('from');
    const to   = doc.getCursor('to');
    const sel  = doc.getSelection() || placeholder;

    // Toggle: if already wrapped, unwrap
    const lineFrom = doc.getLine(from.line);
    if (from.ch >= before.length &&
        lineFrom.substring(from.ch - before.length, from.ch) === before) {
        doc.replaceRange(sel, { line: from.line, ch: from.ch - before.length },
                              { line: to.line,   ch: to.ch + after.length });
        doc.setSelection({ line: from.line, ch: from.ch - before.length },
                         { line: from.line, ch: from.ch - before.length + sel.length });
    } else {
        doc.replaceSelection(before + sel + after, 'around');
        doc.setSelection({ line: from.line, ch: from.ch + before.length },
                         { line: from.line, ch: from.ch + before.length + sel.length });
    }
    _leInstance.focus();
}

function _fmtLine(prefix, standalone) {
    if (!_leInstance) return;
    const doc    = _leInstance.getDoc();
    const cursor = doc.getCursor();
    const lineNo = cursor.line;
    const line   = doc.getLine(lineNo);

    if (standalone) {
        doc.replaceRange('\n' + prefix + '\n', cursor);
    } else if (line.startsWith(prefix)) {
        doc.replaceRange(line.substring(prefix.length),
            { line: lineNo, ch: 0 }, { line: lineNo, ch: line.length });
    } else {
        const clean = line.replace(/^#+\s|^[-*+]\s|^\d+\.\s|^>\s/, '');
        doc.replaceRange(prefix + clean,
            { line: lineNo, ch: 0 }, { line: lineNo, ch: line.length });
    }
    _leInstance.focus();
}

function _fmtBlock() {
    if (!_leInstance) return;
    const doc = _leInstance.getDoc();
    const sel = doc.getSelection() || 'code';
    doc.replaceSelection('\n```\n' + sel + '\n```\n');
    _leInstance.focus();
}

function _fmtLink() {
    if (!_leInstance) return;
    const doc = _leInstance.getDoc();
    const sel = doc.getSelection();
    const isURL = /^https?:\/\//.test(sel);
    const text  = isURL ? 'link text' : (sel || 'link text');
    const url   = isURL ? sel : 'https://';
    doc.replaceSelection(`[${text}](${url})`);
    _leInstance.focus();
}

console.log('📝 Live editor (CodeMirror 5) loaded');
