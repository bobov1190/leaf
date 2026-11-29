// ══════════════════════════════════════════════════════════════════
// AUTOSAVE — localStorage draft system
// Drafts are keyed by file path and auto-saved while typing.
// On file open: draft is restored if it differs from the saved file.
// On GitHub save: draft is cleared.
// ══════════════════════════════════════════════════════════════════

const AS = (() => {
    const PREFIX = 'notesld:draft:';

    function key(path) {
        return PREFIX + (path || '');
    }

    /** Save draft to localStorage */
    function save(path, content) {
        if (!path) return;
        try {
            localStorage.setItem(key(path), JSON.stringify({ content, ts: Date.now() }));
        } catch (_) { /* storage full */ }
    }

    /** Load draft. Returns { content, ts } or null. */
    function load(path) {
        if (!path) return null;
        try {
            const raw = localStorage.getItem(key(path));
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    /** Delete draft for a path */
    function clear(path) {
        if (!path) return;
        try { localStorage.removeItem(key(path)); } catch (_) {}
    }

    /** True if a draft exists AND its content differs from savedContent */
    function hasPendingDraft(path, savedContent) {
        const d = load(path);
        return d !== null && d.content !== savedContent;
    }

    return { save, load, clear, hasPendingDraft };
})();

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
