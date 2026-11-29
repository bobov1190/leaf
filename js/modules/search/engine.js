// ═══════════════════════════════════════════════════════════════════════════════
// search/engine.js — full-text index, query, snippets. No DOM, no globals:
// FlexSearch comes in through a getter so the module never touches window.
// ═══════════════════════════════════════════════════════════════════════════════

const INDEXABLE = /\.(md|markdown|txt|js|ts|py|css|html|json)$/i;
export const isIndexable = path => INDEXABLE.test(path);

export const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const titleOf = path => path.split('/').pop().replace(/\.(md|markdown|txt)$/i, '');

/** Strips markdown syntax so snippets read as plain text. */
export function toPlainText(raw) {
    return String(raw ?? '')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/\*(.+?)\*/g, '$1')
        .replace(/\[\[(.+?)\]\]/g, '$1')
        .replace(/\[(.+?)\]\(.+?\)/g, '$1')
        .replace(/`{1,3}[^`]*`{1,3}/g, '')
        .replace(/^\s*[-*+]\s+/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const queryWords = q => q.toLowerCase().trim().split(/\s+/).filter(Boolean);

/** Escapes `text` and wraps every query word in <mark>. Safe to assign to innerHTML. */
export function markUp(text, query) {
    const words = queryWords(query).sort((a, b) => b.length - a.length);
    if (!words.length) return escHtml(text);
    const re = new RegExp('(' + words.map(escRe).join('|') + ')', 'gi');
    return String(text).split(re).map((part, i) => i % 2 ? `<mark>${escHtml(part)}</mark>` : escHtml(part)).join('');
}

/** ~maxLen characters around the first hit, as safe HTML. */
export function snippet(content, query, maxLen = 160) {
    if (!content) return '';
    const lower = content.toLowerCase();
    let best = -1;
    for (const w of queryWords(query)) {
        const i = lower.indexOf(w);
        if (i !== -1 && (best === -1 || i < best)) best = i;
    }
    const start = best === -1 ? 0 : Math.max(0, best - 60);
    const text = content.slice(start, start + maxLen).replace(/\n/g, ' ');
    let html = markUp(text, query);
    if (start > 0) html = '…' + html;
    if (start + maxLen < content.length) html += '…';
    return html;
}

/**
 * getFlexSearch(): the FlexSearch global or undefined (the CDN script may be late).
 * The index is created on first use once FlexSearch exists.
 */
export function createEngine(getFlexSearch) {
    let index = null;
    const paths = new Set();

    const ensure = () => {
        if (index) return index;
        const FS = getFlexSearch();
        if (!FS) return null;
        index = new FS.Document({
            tokenize: 'forward',
            cache: 100,
            document: {
                id: 'path',
                index: [
                    { field: 'title',   tokenize: 'forward' },
                    { field: 'content', tokenize: 'forward', limit: 5000 },
                ],
                store: ['title', 'path', 'content'],
            },
        });
        return index;
    };

    return {
        get ready() { return !!ensure(); },
        get size() { return paths.size; },
        has: path => paths.has(path),
        add(path, raw) {
            const idx = ensure();
            if (!idx || paths.has(path)) return false;
            idx.add({ path, title: titleOf(path), content: toPlainText(raw) });
            paths.add(path);
            return true;
        },
        clear() { index = null; paths.clear(); },
        /** Best doc per path across fields, at most `limit` docs. */
        search(query, limit = 12) {
            const idx = ensure();
            if (!idx || !query.trim()) return [];
            const seen = new Map();
            for (const field of idx.search(query, { limit: 20, enrich: true })) {
                for (const item of field.result) if (!seen.has(item.id)) seen.set(item.id, item.doc);
            }
            return [...seen.values()].slice(0, limit);
        },
    };
}
