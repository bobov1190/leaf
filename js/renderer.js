// ═══════════════════════════════════════════════════════════════════════════════
// RENDERER.JS — Content display, markdown/code rendering, status bar
// Depends on: state.js, github.js (fileCache, linkCache, currentFile)
//             editor.js (attachWikiLinkHandlers)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Marked.js Setup ───────────────────────────────────────────────────────────

/** Configure marked with highlight.js and GitHub-Flavored Markdown. */
function setupMarked() {
    // marked v5+ removed the `highlight` option from setOptions.
    // Use marked.use() with a renderer override instead.
    try {
        marked.use({
            breaks: true,
            gfm:    true,
            renderer: {
                code(code, language) {
                    const lang = language && window.hljs && hljs.getLanguage(language)
                        ? language : null;
                    let highlighted;
                    try {
                        highlighted = lang
                            ? hljs.highlight(code, { language: lang }).value
                            : (window.hljs ? hljs.highlightAuto(code).value
                                           : escapeHtml(code));
                    } catch (_) {
                        highlighted = escapeHtml(code);
                    }
                    const cls = lang ? `language-${lang} hljs` : 'hljs';
                    return `<pre><code class="${cls}">${highlighted}</code></pre>\n`;
                }
            }
        });
    } catch (e) {
        // Fallback for very old marked versions still on CDN cache
        try {
            marked.setOptions({
                highlight: (code, lang) => {
                    if (lang && window.hljs && hljs.getLanguage(lang)) {
                        try { return hljs.highlight(code, { language: lang }).value; } catch (_) {}
                    }
                    return window.hljs ? hljs.highlightAuto(code).value : code;
                },
                breaks: true,
                gfm:    true,
            });
        } catch (_) {}
    }
}

/** HTML-escape a string. */
function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// ── Content Display ───────────────────────────────────────────────────────────

/**
 * Renders pre-built HTML into the content area and updates the nav breadcrumb.
 * If CodeMirror 6 is available (window.CM6) the live editor is used instead of static HTML.
 *
 * @param {string} fileName   — bare file name (e.g. "my-note.md")
 * @param {string} folderPath — slash-joined parent path (e.g. "notes / work")
 * @param {string} html       — pre-rendered HTML fallback
 */
function displayContent(fileName, folderPath, html) {
    // ── Breadcrumb nav ────────────────────────────────────────────────────────
    const fp = document.getElementById('navFilepath');
    if (fp) {
        if (folderPath) {
            fp.innerHTML = `
                <span style="opacity:.45">
                    ${folderPath.replace(/ \/ /g, ' <span class="nav-sep">/</span> ')}
                </span>
                <span class="nav-sep"> / </span>
                <span class="nav-fname" title="Click to rename">${fileName}</span>`;
        } else {
            fp.innerHTML = `<span class="nav-fname" title="Click to rename">${fileName}</span>`;
        }
        const fnameEl = fp.querySelector('.nav-fname');
        if (fnameEl && isMarkdown(currentFile)) {
            fnameEl.addEventListener('click', () => startInlineRename(fnameEl, fileName));
        }
    }

    const contentArea = document.getElementById('contentArea');
    const cached      = currentFile ? fileCache.get(currentFile) : null;

    // ── Always update AI context badge when file changes ─────────────────────
    if (typeof updateAiContextBadge === 'function') updateAiContextBadge();

    // ── Live Editor (CodeMirror 6) ────────────────────────────────────────────
    if (cached && cached.raw !== undefined && window.CM6 && typeof leCreate === 'function') {
        contentArea.innerHTML = '';
        leCreate(contentArea, cached.raw, currentFile);
        // In live-editor mode the toolbar buttons are not needed
        document.getElementById('saveBtn').style.display   = 'none';
        document.getElementById('cancelBtn').style.display = 'none';
        setState('isEditMode', false);
        updateStatusBar();
        syncTreeHighlight(currentFile);
        if (typeof updatePublishBtn      === 'function') updatePublishBtn();
        if (typeof updateHtmlViewToggle  === 'function') updateHtmlViewToggle();
        // Give CM6 focus after the phantom-scroll fix finishes (3 RAF frames).
        // Without this, Ctrl+V goes to the browser instead of the editor.
        setTimeout(() => { if (typeof leFocus === 'function') leFocus(); }, 60);
        return;
    }

    // ── Static HTML fallback ──────────────────────────────────────────────────
    contentArea.innerHTML = `<div class="fade-in">${html}</div>`;
    attachWikiLinkHandlers();
    updateStatusBar();
    syncTreeHighlight(currentFile);
    if (typeof updatePublishBtn === 'function') updatePublishBtn();
    if (typeof updateHtmlViewToggle === 'function') updateHtmlViewToggle();
}

/** Highlight the matching file row in the sidebar tree. */
function syncTreeHighlight(path) {
    if (!path) return;
    document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
    const ti = document.querySelector(`.tree-item[data-path="${path}"]`);
    if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
}

/** Show or hide the edit / save / cancel toolbar buttons. */
function setEditButtons(show) {
    document.getElementById('saveBtn').style.display   = 'none';
    document.getElementById('cancelBtn').style.display = 'none';
    setStatusMode(show ? 'read' : 'none');
}

// ── Code View Builder ─────────────────────────────────────────────────────────

/**
 * Builds a syntax-highlighted code block with a language badge and line count.
 * @param {string} raw   — raw source text
 * @param {string} path  — file path used to determine the language
 */
function buildCodeView(raw, path) {
    const lang = getFileLang(path);
    let highlighted;
    try {
        if (lang !== 'plaintext' && hljs.getLanguage(lang)) {
            highlighted = hljs.highlight(raw, { language: lang }).value;
        } else {
            highlighted = hljs.highlightAuto(raw).value;
        }
    } catch { highlighted = escapeHtml(raw); }

    const lines = raw.split('\n').length;
    return `<div class="code-view">
        <div class="code-header">
            <span class="code-lang-badge">${lang}</span>
            <span class="code-lines-badge">${lines} lines</span>
        </div>
        <pre class="hljs code-pre"><code>${highlighted}</code></pre>
    </div>`;
}

// ── Status Bar ────────────────────────────────────────────────────────────────

/** Refresh the word count and backlink count in the bottom status bar. */
function updateStatusBar() {
    // ── Reset viewer-mode status bar when switching to a regular file ─────
    // Only reset if we're leaving a viewer file (i.e. current file is NOT a viewer file).
    // This prevents updateStatusBar() from wiping out the PDF/PPTX status bar
    // that _injectPdfStatusBar / _injectPptxStatusBar just set up.
    if (window._leafViewerMode) {
        if (currentFile && typeof isViewerFile === 'function' && isViewerFile(currentFile)) {
            // Still on a viewer file — keep the injected viewer status bar, don't reset.
            return;
        }
        // Leaving a viewer file — restore normal status bar.
        window._leafViewerMode = false;
        const wordsItem = document.getElementById('statusWords');
        const statusSep = document.querySelector('#statusBar > .status-sep');
        const statusMode = document.getElementById('statusMode');
        if (wordsItem) wordsItem.style.display = '';
        if (statusSep)  statusSep.style.display = '';
        // Clear PDF-specific controls (zoom buttons / AI badge) from statusMode
        if (statusMode && statusMode.querySelector('.pdf-zoom-btn, .viewer-ai-badge')) {
            statusMode.classList.remove('editing');
            statusMode.innerHTML = '<span id="statusModeText">—</span>';
        }
    }

    // If a graph tab is active, let graph.js control the status bar
    const activeTab = tabs.find(t => t.id === activeTabId);
    if (activeTab && activeTab.path === '__graph__') return;

    const cached = currentFile ? fileCache.get(currentFile) : null;
    if (!cached) {
        document.getElementById('statusWordsText').textContent = '—';
        document.getElementById('statusLinksText').textContent = '0 backlinks';
        return;
    }

    const raw   = cached.raw || '';
    const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    const chars = raw.length;
    document.getElementById('statusWordsText').textContent = `${words} words  ·  ${chars} chars`;

    const links = linkCache.get(currentFile) || [];
    document.getElementById('statusLinksText').textContent = `${links.length} backlinks`;
}

/** Update the editing-mode indicator in the status bar. */
function setStatusMode(mode) {
    const el = document.getElementById('statusMode');
    if (!el) return;

    if (mode === 'edit') {
        el.classList.add('editing');
        el.innerHTML = `
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="11" height="11">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
            </svg>
            <span id="statusModeText">Editing</span>`;
    } else if (mode === 'read') {
        el.classList.remove('editing');
        el.innerHTML = `
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="11" height="11">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>
            </svg>
            <span id="statusModeText">Reading</span>`;
    } else {
        el.classList.remove('editing');
        el.innerHTML = `<span id="statusModeText">—</span>`;
    }
}

// ── CM6 ready: re-render current file if it loaded before CM6 was ready ──────
window.addEventListener('cm6:ready', () => {
    const cached = (typeof currentFile !== 'undefined' && currentFile)
        ? fileCache?.get(currentFile) : null;
    if (cached && cached.raw !== undefined && typeof leCreate === 'function') {
        const contentArea = document.getElementById('contentArea');
        // Only re-render if the editor wasn't created yet (still showing static HTML)
        if (contentArea && !contentArea.querySelector('.le-wrap')) {
            contentArea.innerHTML = '';
            leCreate(contentArea, cached.raw, currentFile);
            document.getElementById('saveBtn').style.display   = 'none';
            document.getElementById('cancelBtn').style.display = 'none';
            setState('isEditMode', false);
            updateStatusBar();
            syncTreeHighlight(currentFile);
            setTimeout(() => { if (typeof leFocus === 'function') leFocus(); }, 60);
        }
    }
});
