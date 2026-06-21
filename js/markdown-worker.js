// ══════════════════════════════════════════════════════════════════
// MARKDOWN-WORKER.JS — Web Worker for markdown parsing
// Offloads markdown rendering to background thread
// ══════════════════════════════════════════════════════════════════

// Import marked and highlight.js in worker context
importScripts(
    'https://cdn.jsdelivr.net/npm/marked/marked.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js'
);

// Configure marked — use marked.use() since setOptions({ highlight }) is removed in v5+
function _escHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

try {
    marked.use({
        breaks: true,
        gfm: true,
        renderer: {
            code(code, language) {
                const lang = language && self.hljs && self.hljs.getLanguage(language)
                    ? language : null;
                let highlighted;
                try {
                    highlighted = lang
                        ? self.hljs.highlight(code, { language: lang }).value
                        : (self.hljs ? self.hljs.highlightAuto(code).value : _escHtml(code));
                } catch (_) {
                    highlighted = _escHtml(code);
                }
                const cls = lang ? `language-${lang} hljs` : 'hljs';
                return `<pre><code class="${cls}">${highlighted}</code></pre>\n`;
            }
        }
    });
} catch (e) {
    // Fallback for old marked
    try {
        marked.setOptions({
            highlight: (code, lang) => {
                if (lang && self.hljs && self.hljs.getLanguage(lang)) {
                    try { return self.hljs.highlight(code, { language: lang }).value; } catch (_) {}
                }
                return self.hljs ? self.hljs.highlightAuto(code).value : code;
            },
            breaks: true,
            gfm: true
        });
    } catch (_) {}
}

/**
 * Process wiki-links [[...]] before parsing
 * @param {string} text - Raw markdown text
 * @returns {Object} { processed: string, links: string[] }
 */
function processWikiLinks(text) {
    const links = [];
    const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
    
    let match;
    while ((match = linkRe.exec(text)) !== null) {
        links.push(match[1].trim());
    }

    const processed = text.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
        const [linkPath, displayText] = link.split('|');
        return `<a href="#" class="wiki-link" data-note="${linkPath.trim()}">${(displayText || linkPath).trim()}</a>`;
    });

    return { processed, links };
}

/**
 * Parse markdown to HTML
 * @param {string} text - Raw markdown
 * @returns {Object} { html: string, links: string[] }
 */
function parseMarkdown(text) {
    const { processed, links } = processWikiLinks(text);
    const html = marked.parse(processed);
    return { html, links };
}

// Listen for messages from main thread
self.addEventListener('message', (event) => {
    const { id, text } = event.data;
    
    try {
        const result = parseMarkdown(text);
        self.postMessage({
            id,
            success: true,
            ...result
        });
    } catch (error) {
        self.postMessage({
            id,
            success: false,
            error: error.message
        });
    }
});

console.log('⚙️ Markdown worker ready');
