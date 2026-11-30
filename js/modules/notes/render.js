
// Pure note rendering: markdown text -> { html, links }. No DOM, no window.
// `parse` (marked.parse) is injected through the host.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);

// [[Note]] and [[Note|label]] -> the note names (without labels)
export function extractLinks(raw) {
    const links = [];
    const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
    let m;
    while ((m = re.exec(raw)) !== null) links.push(m[1].trim());
    return links;
}

// Replaces [[Note|label]] with an anchor. Name and label are escaped: they come from the file.
export function wikiToHtml(raw) {
    return raw.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
        const [target, label] = link.split('|');
        return `<a href="#" class="wiki-link" data-note="${escapeHtml(target.trim())}">${escapeHtml((label || target).trim())}</a>`;
    });
}

export function createRenderer({ parse }) {
    function renderMarkdown(raw) {
        const html = `<div class="markdown-content">${parse(wikiToHtml(raw))}</div>`;
        return { html, links: extractLinks(raw) };
    }
    return { renderMarkdown, extractLinks, wikiToHtml, escapeHtml };
}
