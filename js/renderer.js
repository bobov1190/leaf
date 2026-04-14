// ═══════════════════════════════════════════════════════════════════════════════
// RENDERER.JS — Content display, markdown/code rendering, status bar
// Depends on: state.js, github.js (fileCache, linkCache, currentFile)
//             editor.js (attachWikiLinkHandlers)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Marked.js Setup ───────────────────────────────────────────────────────────

/** Configure marked with highlight.js and GitHub-Flavored Markdown. */
function setupMarked() {
    marked.setOptions({
        highlight: (code, lang) => {
            if (lang && hljs.getLanguage(lang)) {
                try { return hljs.highlight(code, { language: lang }).value; } catch (_) {}
            }
            return hljs.highlightAuto(code).value;
        },
        breaks: true,
        gfm:    true,
    });
}

// ── Content Display ───────────────────────────────────────────────────────────

/**
 * Renders pre-built HTML into the content area and updates the nav breadcrumb.
 * If CodeMirror is available the live editor is used instead of static HTML.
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

    // ── Live Editor (CodeMirror) ──────────────────────────────────────────────
    if (cached && cached.raw !== undefined && window.CodeMirror) {
        contentArea.innerHTML = '';
        leCreate(contentArea, cached.raw, currentFile);
        // In live-editor mode the toolbar buttons are not needed
        document.getElementById('saveBtn').style.display   = 'none';
        document.getElementById('cancelBtn').style.display = 'none';
        isEditMode = false;
        updateStatusBar();
        syncTreeHighlight(currentFile);
        return;
    }

    // ── Static HTML fallback ──────────────────────────────────────────────────
    contentArea.innerHTML = `<div class="fade-in">${html}</div>`;
    attachWikiLinkHandlers();
    updateStatusBar();
    syncTreeHighlight(currentFile);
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
