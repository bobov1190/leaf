// ══════════════════════════════════════════════════════════════════
// AUTOSAVE — localStorage draft system
// Drafts are keyed by file path and auto-saved while typing.
// On file open: draft is restored if it differs from the saved file.
// On GitHub save: draft is cleared.
// ══════════════════════════════════════════════════════════════════

// Draft storage lives in js/modules/sync/drafts.js (per-vault keys); this is a thin bridge
// for the legacy scripts that still call AS.*
const AS = {
    save: (p, c) => window.LeafSync?.drafts.save(p, c),
    load: p => window.LeafSync?.drafts.load(p) ?? null,
    clear: p => window.LeafSync?.drafts.clear(p),
    hasPendingDraft: (p, c) => window.LeafSync?.drafts.hasPendingDraft(p, c) ?? false,
};

// ── Debounced auto-draft hook (called from live-editor on change) ──
let _asDraftTimer = null;

function asDraftOnChange(path, getContentFn) {
    clearTimeout(_asDraftTimer);
    // Respect the autosave toggle — default is ON
    if (localStorage.getItem('leaf_autosave') === 'false') return;
    _asDraftTimer = setTimeout(() => {
        const content = getContentFn();
        if (content !== null) AS.save(path, content);
    }, 1500);
}

console.log('💾 Autosave (draft) system loaded');
