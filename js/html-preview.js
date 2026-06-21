// ═══════════════════════════════════════════════════════════════════════════════
// HTML-PREVIEW.JS — Source / Live preview toggle for .html files
// Depends on: state.js, github.js (fileCache, currentFile), renderer.js (displayContent)
// ═══════════════════════════════════════════════════════════════════════════════

let _htmlPreviewMode     = 'source'; // 'source' | 'live'
let _htmlPreviewLastFile = null;

// ── Toggle visibility & active state ─────────────────────────────────────────

/**
 * Show/hide the Source|Live pill and sync active button styles.
 * Called every time the active file changes (from renderer.js).
 */
function updateHtmlViewToggle() {
    const wrap = document.getElementById('htmlViewToggle');
    if (!wrap) return;

    const isHtml = !!(currentFile && currentFile.endsWith('.html'));

    // Reset to Source when the user navigates to a different file
    if (currentFile !== _htmlPreviewLastFile) {
        // If we were in live-preview mode, clean up the overflow:hidden override
        if (_htmlPreviewMode === 'live') {
            const _cb = document.querySelector('.content-body');
            if (_cb) _cb.style.cssText = '';
            const _ca = document.getElementById('contentArea');
            if (_ca) _ca.style.cssText = '';
        }
        _htmlPreviewMode    = 'source';
        _htmlPreviewLastFile = currentFile;
    }

    wrap.style.display = isHtml ? 'flex' : 'none';

    document.getElementById('htmlViewSourceBtn')
        ?.classList.toggle('hvt-active', _htmlPreviewMode === 'source');
    document.getElementById('htmlViewLiveBtn')
        ?.classList.toggle('hvt-active', _htmlPreviewMode === 'live');
}

// ── Mode switch ───────────────────────────────────────────────────────────────

function setHtmlViewMode(mode) {
    if (_htmlPreviewMode === mode) return;
    _htmlPreviewMode = mode;
    updateHtmlViewToggle();          // sync button highlights

    if (mode === 'live') {
        _renderHtmlLive();
    } else {
        _renderHtmlSource();
    }
}

// ── Renderers ─────────────────────────────────────────────────────────────────

function _renderHtmlLive() {
    const cached = currentFile ? fileCache.get(currentFile) : null;
    if (!cached || !cached.raw) {
        showToast('No content to preview', 'error');
        return;
    }

    const contentBody = document.querySelector('.content-body');
    const contentArea = document.getElementById('contentArea');

    // Strip padding from content-body and make contentArea fill as flex column for iframe
    if (contentBody) {
        contentBody.style.cssText += ';padding:0!important;';
    }
    if (contentArea) {
        contentArea.style.cssText +=
            ';overflow:hidden!important;padding:0!important;margin:0!important;' +
            'display:flex!important;flex-direction:column!important;';
    }

    // Inject a thin styled scrollbar into the previewed HTML
    const scrollbarCss = `<style id="__leaf-scrollbar">
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb {
            background: rgba(124,106,247,0.45);
            border-radius: 10px;
        }
        ::-webkit-scrollbar-thumb:hover {
            background: rgba(124,106,247,0.75);
        }
        * { scrollbar-width: thin; scrollbar-color: rgba(124,106,247,0.45) transparent; }
    </style>`;

    // Inject before </head> if present, otherwise prepend
    let html = cached.raw;
    if (/<\/head>/i.test(html)) {
        html = html.replace(/<\/head>/i, scrollbarCss + '</head>');
    } else {
        html = scrollbarCss + html;
    }

    const blob    = new Blob([html], { type: 'text/html' });
    const blobUrl = URL.createObjectURL(blob);

    contentArea.innerHTML = '';

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'flex:1;width:100%;border:none;display:block;min-height:0;';
    iframe.src    = blobUrl;
    iframe.onload = () => URL.revokeObjectURL(blobUrl);

    contentArea.appendChild(iframe);
}

function _renderHtmlSource() {
    // Fully reset any inline overrides we added
    const contentBody = document.querySelector('.content-body');
    if (contentBody) contentBody.style.cssText = '';

    const contentArea = document.getElementById('contentArea');
    if (contentArea)  contentArea.style.cssText = '';

    const cached = currentFile ? fileCache.get(currentFile) : null;
    if (!cached) return;

    displayContent(cached.fileName, cached.folderPath, cached.html);
}
