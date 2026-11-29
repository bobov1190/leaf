// ══════════════════════════════════════════════════════════════════
// LAZY.JS — Deferred loading of heavy optional modules
// Must be the FIRST app script loaded (before state.js etc.).
// Provides: _leafLoadScript, _ensureD3, _leafEnsurePDFLibs,
//           base64ToArrayBuffer, debounce
// ══════════════════════════════════════════════════════════════════

// ── Script injection utility ──────────────────────────────────────

/**
 * Dynamically inject a <script> tag.
 * Returns a Promise that resolves when the script is loaded.
 * Deduplicates: if the src is already in the document, resolves immediately.
 */
function _leafLoadScript(src) {
    return new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) {
            resolve();
            return;
        }
        const s     = document.createElement('script');
        s.src       = src;
        s.onload    = resolve;
        s.onerror   = () => reject(new Error('Failed to load: ' + src));
        document.head.appendChild(s);
    });
}

// ── D3 lazy loader ────────────────────────────────────────────────

let _d3Promise = null;

/**
 * Ensure D3.js is loaded (~273 KB, loaded only on first graph open).
 * Called by openGraph() in graph.js.
 */
window._ensureD3 = function () {
    if (!_d3Promise) {
        _d3Promise = _leafLoadScript(
            'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js'
        );
    }
    return _d3Promise;
};

// ── PDF / PPTX lazy loader ────────────────────────────────────────

let _pdfLibsPromise = null;

/**
 * Ensure pdf.js, JSZip, and pdf-pptx-viewer.js are loaded.
 * Call before rendering or extracting text from a PDF or PPTX file.
 */
window._leafEnsurePDFLibs = function () {
    if (!_pdfLibsPromise) {
        _pdfLibsPromise = (async () => {
            await _leafLoadScript(
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'
            );
            await _leafLoadScript(
                'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'
            );
            await _leafLoadScript('js/pdf-pptx-viewer.js');
        })();
    }
    return _pdfLibsPromise;
};

// ── base64 → ArrayBuffer ──────────────────────────────────────────
// Defined here so github.js and ai-chat.js can call it without
// pdf-pptx-viewer.js being loaded yet.
// pdf-pptx-viewer.js may re-declare the same function — that's harmless.

function base64ToArrayBuffer(base64) {
    const bin  = atob(base64.replace(/\s/g, ''));
    const buf  = new ArrayBuffer(bin.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
    return buf;
}

// ── Shared debounce utility ───────────────────────────────────────

function debounce(fn, wait) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), wait);
    };
}

console.log('\u26a1 Lazy loader ready');
