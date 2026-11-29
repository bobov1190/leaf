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

// ── Wiki-link autocomplete ────────────────────────────────────────────────────

let _wikiDropdown  = null;
let _wikiSelected  = -1;
let _wikiItems     = [];
let _wikiApplying  = false;   // guard: skip _wikiShow while replaceRange is running

function _wikiDestroy() {
    if (_wikiDropdown) {
        _wikiDropdown.remove();
        _wikiDropdown = null;
    }
    _wikiSelected = -1;
    _wikiItems    = [];
    // Always reset the apply-guard so stale true never blocks the next editor
    _wikiApplying = false;
}

/** Returns { query, startCh, line } if cursor is inside [[ ... (not yet closed), else null */
function _wikiCtx(cm) {
    try {
        const cur  = cm.getCursor();
        const line = cm.getLine(cur.line);
        if (!line) return null;
        const sub = line.substring(0, cur.ch);
        const m   = sub.match(/\[\[([^\][]*)$/);
        if (!m) return null;
        return { query: m[1], startCh: cur.ch - m[1].length, line: cur.line };
    } catch (_) { return null; }
}

function _wikiSuggest(query) {
    const fs = (typeof fileStructure !== 'undefined') ? fileStructure : [];
    const q  = query.toLowerCase();
    return fs
        .filter(f => f.type === 'blob' && isMarkdown(f.path))
        .map(f => ({
            name:   f.path.split('/').pop().replace(/\.(md|markdown)$/i, ''),
            folder: f.path.split('/').slice(0, -1).join('/'),
        }))
        .filter(item => !q || item.name.toLowerCase().includes(q))
        .sort((a, b) => {
            const aStarts = a.name.toLowerCase().startsWith(q);
            const bStarts = b.name.toLowerCase().startsWith(q);
            if (aStarts !== bStarts) return aStarts ? -1 : 1;
            return a.name.localeCompare(b.name);
        })
        .slice(0, 12);
}

function _wikiSetSel(idx) {
    _wikiSelected = idx;
    if (!_wikiDropdown) return;
    _wikiDropdown.querySelectorAll('.wdd-item').forEach((el, i) => {
        el.classList.toggle('wdd-active', i === idx);
        if (i === idx) el.scrollIntoView({ block: 'nearest' });
    });
}

function _wikiShow(cm) {
    // Don't re-trigger while we're inserting a suggestion
    if (_wikiApplying) return;

    const ctx = _wikiCtx(cm);
    if (!ctx) { _wikiDestroy(); return; }

    const items = _wikiSuggest(ctx.query);
    if (!items.length) { _wikiDestroy(); return; }

    // Rebuild only if items changed
    const key = items.map(i => i.name).join(',');
    if (_wikiDropdown && _wikiDropdown.dataset.key === key) return;

    _wikiDestroy();
    _wikiItems    = items;
    _wikiSelected = 0;

    // Inject one-time styles
    if (!document.getElementById('wdd-style')) {
        const s = document.createElement('style');
        s.id = 'wdd-style';
        s.textContent = [
            '.wdd-item{padding:6px 12px;cursor:pointer;display:flex;align-items:center;',
            'gap:8px;color:var(--text,#e0e0e0);white-space:nowrap;overflow:hidden}',
            '.wdd-item.wdd-active,.wdd-item:hover{background:rgba(124,106,247,.18);color:#c4b5fd}',
            '.wdd-item .wdd-name{flex:1;overflow:hidden;text-overflow:ellipsis}',
            '.wdd-item .wdd-folder{opacity:.35;font-size:11px;flex-shrink:0;',
            'overflow:hidden;text-overflow:ellipsis;max-width:90px}',
            '.wdd-hint{padding:3px 12px 5px;font-size:11px;opacity:.35;',
            'border-top:1px solid var(--border,rgba(255,255,255,.06));margin-top:3px}',
        ].join('');
        document.head.appendChild(s);
    }

    const dd = document.createElement('div');
    dd.dataset.key = key;
    // Off-screen initially so we can measure it after render
    dd.style.cssText = [
        'position:fixed',
        'left:-9999px',
        'top:-9999px',
        'z-index:9999',
        'background:var(--surface,#252629)',
        'border:1px solid var(--border-med,rgba(255,255,255,0.11))',
        'border-radius:7px',
        'box-shadow:0 8px 32px rgba(0,0,0,.55)',
        'padding:4px 0',
        'min-width:200px',
        'max-width:340px',
        'max-height:252px',
        'overflow-y:auto',
        'font-size:13px',
        'font-family:var(--font-sans,inherit)',
    ].join(';');

    const iconSvg = `<svg width="12" height="12" fill="none" stroke="currentColor" viewBox="0 0 24 24" style="opacity:.45;flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;

    items.forEach((item, i) => {
        const el = document.createElement('div');
        el.className = 'wdd-item' + (i === 0 ? ' wdd-active' : '');
        el.innerHTML = `${iconSvg}<span class="wdd-name">${item.name}</span>${item.folder ? `<span class="wdd-folder">${item.folder}</span>` : ''}`;
        el.addEventListener('mousedown', e => { e.preventDefault(); _wikiApply(cm, i); });
        el.addEventListener('mousemove', () => _wikiSetSel(i));
        dd.appendChild(el);
    });

    const hint = document.createElement('div');
    hint.className = 'wdd-hint';
    hint.textContent = '↑↓ navigate  ·  Tab/Enter select  ·  Esc dismiss';
    dd.appendChild(hint);

    document.body.appendChild(dd);
    _wikiDropdown = dd;

    // Wait one animation frame so the browser fully renders the element,
    // then measure and position it correctly.
    requestAnimationFrame(() => {
        // Guard: element might have been destroyed while we waited
        if (!_wikiDropdown || _wikiDropdown !== dd) return;

        let x = 100, y = 100;
        try {
            const coords = cm.cursorCoords(cm.getCursor(), 'window');
            x = coords.left;
            y = coords.bottom + 4;
        } catch (_) {}

        // offsetWidth/offsetHeight force a synchronous reflow → real dimensions
        const dw = dd.offsetWidth  || 220;
        const dh = dd.offsetHeight || 200;

        // Clamp to viewport
        if (x + dw > window.innerWidth  - 8) x = window.innerWidth  - dw - 8;
        if (y + dh > window.innerHeight - 8) y = y - dh - 8; // flip above cursor
        x = Math.max(4, x);
        y = Math.max(4, y);

        dd.style.left = x + 'px';
        dd.style.top  = y + 'px';
    });
}

function _wikiApply(cm, idx) {
    const item = _wikiItems[idx != null ? idx : _wikiSelected];
    if (!item) { _wikiDestroy(); return; }
    const ctx = _wikiCtx(cm);
    if (!ctx) { _wikiDestroy(); return; }

    _wikiApplying = true;
    _wikiDestroy();

    try {
        const cur = cm.getCursor();
        // Replace the [[query text with [[name]]
        // ctx.startCh points right after [[, so we replace from there
        cm.replaceRange(
            item.name + ']]',
            { line: ctx.line, ch: ctx.startCh },
            { line: cur.line, ch: cur.ch },
            '+wiki'   // custom origin so we can skip in change handler
        );
    } finally {
        _wikiApplying = false;
    }
    cm.focus();
}

// ── End wiki-link autocomplete ────────────────────────────────────────────────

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
        lineWrapping:      localStorage.getItem('leaf_word_wrap') !== 'false',
        tabSize:           parseInt(localStorage.getItem('leaf_tab_size') || '4'),
        indentWithTabs:    false,
        autofocus:         false,
        styleActiveLine:   localStorage.getItem('leaf_active_line') !== 'false',
        keyMap:            localStorage.getItem('leaf_vim_mode') === 'true' ? 'vim' : 'default',
        matchBrackets:     !isMd,
        autoCloseBrackets: !isMd,
        lineNumbers:       (localStorage.getItem('leaf_line_numbers') === 'true') ? true
                           : (localStorage.getItem('leaf_line_numbers') === 'false') ? false
                           : !isMd,
        showCursorWhenSelecting: true,
        extraKeys: {
            'Ctrl-S': () => { if (typeof saveFile === 'function') saveFile(); },
            'Cmd-S':  () => { if (typeof saveFile === 'function') saveFile(); },
            'Ctrl-B': () => { if (typeof _fmt === 'function') _fmt('**','**','bold text'); },
            'Cmd-B':  () => { if (typeof _fmt === 'function') _fmt('**','**','bold text'); },
            'Ctrl-I': () => {
                if (typeof triggerInlineChat === 'function') {
                    triggerInlineChat();
                } else if (window.ModuleLoader) {
                    window.ModuleLoader.loadAiChatModule().then(() => {
                        if (typeof triggerInlineChat === 'function') triggerInlineChat();
                    });
                }
            },
            'Cmd-I':  () => {
                if (typeof triggerInlineChat === 'function') {
                    triggerInlineChat();
                } else if (window.ModuleLoader) {
                    window.ModuleLoader.loadAiChatModule().then(() => {
                        if (typeof triggerInlineChat === 'function') triggerInlineChat();
                    });
                }
            },
            'Ctrl-K': () => { if (typeof _fmtLink === 'function') _fmtLink(); },
            'Cmd-K':  () => { if (typeof _fmtLink === 'function') _fmtLink(); },
            'Tab': cm => {
                if (_wikiDropdown && _wikiItems.length) { _wikiApply(cm); return; }
                if (cm.somethingSelected()) return cm.indentSelection('add');
                return cm.replaceSelection('    ');
            },
            'Shift-Tab': cm => cm.indentSelection('subtract'),
            'Down': cm => {
                if (!_wikiDropdown || !_wikiItems.length) return CodeMirror.Pass;
                _wikiSetSel((_wikiSelected + 1) % _wikiItems.length);
            },
            'Up': cm => {
                if (!_wikiDropdown || !_wikiItems.length) return CodeMirror.Pass;
                _wikiSetSel((_wikiSelected - 1 + _wikiItems.length) % _wikiItems.length);
            },
            'Escape': cm => {
                if (_wikiDropdown) { _wikiDestroy(); return; }
                return CodeMirror.Pass;
            },
            'Enter': isMd ? cm => {
                if (_wikiDropdown && _wikiItems.length) { _wikiApply(cm); return; }
                return _leAutoList(cm);
            } : CodeMirror.Pass,
        },
    });
    window.leInstance = _leInstance;

    _leInstance.setSize('100%', '100%');
    _leDirty = false;

    // Apply spell check setting to the underlying textarea
    if (localStorage.getItem('leaf_spell_check') === 'true') {
        const cmTa = wrap.querySelector('textarea');
        if (cmTa) cmTa.spellcheck = true;
    }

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

    // Forward wheel/scroll events from dead zones (padding area around le-wrap)
    // to CodeMirror's own scroller so the whole content area is scrollable
    const _scrollTarget  = _leInstance.getScrollerElement();
    const _scrollArea    = container.closest('#contentArea') || document.getElementById('contentArea');
    const _wheelForward  = e => {
        // Only forward if the event didn't originate inside CodeMirror itself
        if (!_scrollTarget.contains(e.target)) {
            _scrollTarget.scrollTop += e.deltaY;
            e.preventDefault();
        }
    };
    if (_scrollArea) {
        _scrollArea.addEventListener('wheel', _wheelForward, { passive: false });
        _leInstance._wheelForward = _wheelForward;
        _leInstance._wheelArea    = _scrollArea;
    }

    // Wiki-link autocomplete (markdown only)
    if (isMd) {
        _leInstance.on('change', (cm, change) => {
            // Skip on programmatic set or our own insertion
            if (change.origin === 'setValue' || change.origin === '+wiki') {
                _wikiDestroy();
                return;
            }
            _wikiShow(cm);
        });
        _leInstance.on('cursorActivity', cm => {
            // Close dropdown when cursor moves outside [[ context
            if (_wikiDropdown && !_wikiCtx(cm)) _wikiDestroy();
        });
        _leInstance.on('blur', () => {
            // Close if editor loses focus (unless clicking inside dropdown)
            setTimeout(() => {
                if (_wikiDropdown && !_wikiDropdown.contains(document.activeElement)) {
                    _wikiDestroy();
                }
            }, 100);
        });

        // Close when clicking anywhere outside the dropdown
        const _wikiOutsideHandler = (e) => {
            if (_wikiDropdown && !_wikiDropdown.contains(e.target)) {
                _wikiDestroy();
            }
        };
        document.addEventListener('mousedown', _wikiOutsideHandler, true);
        // Clean up the listener when editor is destroyed
        _leInstance._wikiOutsideHandler = _wikiOutsideHandler;
    }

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
    _wikiDestroy();
    window.leInstance = null;
    if (typeof lpDestroy === 'function') lpDestroy();
    if (_leInstance) {
        // Clean up outside-click handler if registered
        if (_leInstance._wikiOutsideHandler) {
            document.removeEventListener('mousedown', _leInstance._wikiOutsideHandler, true);
            _leInstance._wikiOutsideHandler = null;
        }
        // Clean up wheel forwarder
        if (_leInstance._wheelForward && _leInstance._wheelArea) {
            _leInstance._wheelArea.removeEventListener('wheel', _leInstance._wheelForward);
            _leInstance._wheelForward = null;
            _leInstance._wheelArea    = null;
        }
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
        dot.title = 'Unsaved changes — Ctrl+S to save';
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
    setState('isEditMode', true);
}

function _leOnClean() {
    const dot = document.getElementById('leUnsavedDot');
    if (dot) dot.classList.remove('visible');

    const saveBtn   = document.getElementById('saveBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    if (saveBtn)   saveBtn.style.display   = 'none';
    if (cancelBtn) cancelBtn.style.display = 'none';

    if (typeof setStatusMode === 'function') setStatusMode('read');
    setState('isEditMode', false);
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
