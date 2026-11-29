// ═══════════════════════════════════════════════════════════════════
// MD LIVE PREVIEW — Obsidian-style live preview for CodeMirror 5
//
// Supported structures:
//   • Headings (#, ##, …)         • Bold / Italic / Strikethrough
//   • Inline code                 • [[Wiki links]]
//   • Markdown links              • Images ![alt](url)
//   • Code fences (with hljs)     • Tables
//   • Task list checkboxes        • Blockquote > callouts ([!NOTE] etc.)
//   • Block math $$…$$            • Inline math $…$  (KaTeX if available)
//   • Mermaid diagrams            • Horizontal rules
// ═══════════════════════════════════════════════════════════════════

(function () {
    'use strict';

    let _marks       = [];
    let _lineWidgets = [];
    let _timer       = null;
    let _lastCm      = null;

    // ── Tiny helpers ──────────────────────────────────────────────────

    function escHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    /** Create a 0-width invisible span (used to collapse markdown syntax markers) */
    function hiddenSpan() {
        const s = document.createElement('span');
        s.className = 'lp-hidden';
        return s;
    }

    /** Collapse characters [from, to) on line ln with a 0-width span */
    function hide(cm, ln, from, to) {
        if (from >= to) return;
        const m = cm.markText(
            { line: ln, ch: from },
            { line: ln, ch: to },
            { collapsed: true, replacedWith: hiddenSpan(), handleMouseEvents: true }
        );
        _marks.push(m);
    }

    /** Clear all marks and line-widgets created by this module */
    function clearMarks() {
        _marks.forEach(m => { try { m.clear(); } catch (_) {} });
        _marks = [];
        _lineWidgets.forEach(w => { try { w.clear(); } catch (_) {} });
        _lineWidgets = [];
    }

    // ── Inline markdown → HTML helper (for use inside widgets) ────────

    function renderInline(raw) {
        return escHtml(raw)
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/__(.+?)__/g, '<strong>$1</strong>')
            .replace(/\*([^*\n]+?)\*/g, '<em>$1</em>')
            .replace(/_([^_\n]+?)_/g, '<em>$1</em>')
            .replace(/~~(.+?)~~/g, '<del>$1</del>')
            .replace(/`([^`\n]+?)`/g, '<code>$1</code>')
            .replace(/\[([^\]]+)\]\(([^)]+)\)/g,
                     '<a href="$2" target="_blank" rel="noopener">$1</a>');
    }

    // ══════════════════════════════════════════════════════════════════
    //  MULTI-LINE BLOCK HANDLERS
    // ══════════════════════════════════════════════════════════════════

    // ── Code Fences ───────────────────────────────────────────────────

    /** Find all ``` / ~~~ fenced code blocks, returns [{from, to, lang}] */
    function findCodeFences(cm) {
        const fences = [];
        const count  = cm.lineCount();
        let inFence  = false, start = -1, fence = '', lang = '';

        for (let ln = 0; ln < count; ln++) {
            const text = cm.getLine(ln);
            const open = text.match(/^(`{3,}|~{3,})([\w-]*)\s*$/);
            if (!inFence) {
                if (open) {
                    inFence = true;
                    start   = ln;
                    fence   = open[1][0]; // ` or ~
                    lang    = open[2] || '';
                }
            } else {
                // Closing fence must start with the same char
                if (open && open[1][0] === fence) {
                    fences.push({ from: start, to: ln, lang });
                    inFence = false;
                }
            }
        }
        return fences;
    }

    function buildCodeWidget(codeLines, lang) {
        const code = codeLines.join('\n');

        // Mermaid special case
        if (lang === 'mermaid' && window.mermaid) {
            return buildMermaidWidget(code);
        }

        // Syntax highlighting
        let highlighted = '';
        try {
            if (lang && window.hljs && hljs.getLanguage(lang)) {
                highlighted = hljs.highlight(code, { language: lang }).value;
            } else if (window.hljs) {
                highlighted = hljs.highlightAuto(code).value;
            } else {
                highlighted = escHtml(code);
            }
        } catch (_) {
            highlighted = escHtml(code);
        }

        const wrap   = document.createElement('div');
        wrap.className = 'lp-code-widget';

        const header = document.createElement('div');
        header.className = 'lp-code-header';

        const badge = document.createElement('span');
        badge.className = 'lp-code-badge';
        badge.textContent = lang || 'code';
        header.appendChild(badge);

        const copyBtn = document.createElement('button');
        copyBtn.className = 'lp-code-copy';
        copyBtn.textContent = 'Copy';
        copyBtn.addEventListener('mousedown', e => {
            e.preventDefault();
            navigator.clipboard.writeText(code).then(() => {
                copyBtn.textContent = '✓ Copied';
                setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1600);
            }).catch(() => {});
        });
        header.appendChild(copyBtn);
        wrap.appendChild(header);

        const pre     = document.createElement('pre');
        pre.className = 'lp-code-pre hljs';
        const codeEl  = document.createElement('code');
        if (lang) codeEl.className = `language-${lang}`;
        codeEl.innerHTML = highlighted;
        pre.appendChild(codeEl);
        wrap.appendChild(pre);

        return wrap;
    }

    function buildMermaidWidget(definition) {
        const wrap = document.createElement('div');
        wrap.className = 'lp-mermaid';
        wrap.textContent = '⟳ Rendering diagram…';

        const id = 'mermaid-lp-' + Math.random().toString(36).slice(2);
        // mermaid.render returns a promise (v10+) or uses callback (v9)
        try {
            const result = window.mermaid.render(id, definition);
            if (result && typeof result.then === 'function') {
                result.then(({ svg }) => {
                    wrap.innerHTML = svg;
                }).catch(e => {
                    wrap.textContent = '⚠ Mermaid: ' + e.message;
                });
            } else if (typeof result === 'string') {
                wrap.innerHTML = result; // v9 sync
            }
        } catch (e) {
            wrap.textContent = '⚠ Mermaid: ' + e.message;
        }
        return wrap;
    }

    function renderCodeFences(cm, activeLine, skipLines) {
        const fences = findCodeFences(cm);

        for (const { from, to, lang } of fences) {
            // All lines in the fence are managed here — skip in per-line pass
            for (let ln = from; ln <= to; ln++) skipLines.add(ln);

            // Cursor inside → show raw, don't collapse
            if (activeLine >= from && activeLine <= to) continue;

            // Collect body lines
            const codeLines = [];
            for (let ln = from + 1; ln < to; ln++) codeLines.push(cm.getLine(ln));

            const widget = buildCodeWidget(codeLines, lang);
            const mark   = cm.markText(
                { line: from, ch: 0 },
                { line: to,   ch: cm.getLine(to).length },
                { collapsed: true, replacedWith: widget, handleMouseEvents: true }
            );
            _marks.push(mark);
        }
    }

    // ── Tables ────────────────────────────────────────────────────────

    function isTableRow(text) {
        const t = text.trim();
        // Must contain at least one | with content on either side
        return /\|/.test(t) && t.length > 1;
    }

    function isSeparatorRow(text) {
        // Separator: cells are `:---:`, `---`, `---:`, `:-` etc.
        return /^\s*\|?[\s\|:\-]+\|?[\s\|:\-]+\s*$/.test(text)
            && /\|/.test(text) && /\-/.test(text)
            && !/[a-zA-Z0-9]/.test(text.replace(/[|: \t-]/g, ''));
    }

    function findTables(cm) {
        const tables = [];
        const count  = cm.lineCount();
        let i = 0;

        while (i < count) {
            const line = cm.getLine(i);
            const next = i + 1 < count ? cm.getLine(i + 1) : '';
            // A table starts with a row, immediately followed by a separator
            if (isTableRow(line) && isSeparatorRow(next)) {
                const start = i;
                let end = i + 1; // separator row
                while (end + 1 < count && isTableRow(cm.getLine(end + 1))) end++;
                tables.push({ from: start, to: end });
                i = end + 1;
            } else {
                i++;
            }
        }
        return tables;
    }

    function parseRow(text) {
        return text.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    }

    function buildTableWidget(cm, from, to) {
        const rows     = [];
        for (let ln = from; ln <= to; ln++) rows.push(cm.getLine(ln));

        const headers  = parseRow(rows[0]);
        const sepRow   = rows[1] || '';
        const aligns   = sepRow.replace(/^\||\|$/g, '').split('|').map(c => {
            c = c.trim();
            if (c.startsWith(':') && c.endsWith(':')) return 'center';
            if (c.endsWith(':'))                       return 'right';
            return 'left';
        });

        const table    = document.createElement('table');
        table.className = 'lp-table';

        const thead    = document.createElement('thead');
        const headerTr = document.createElement('tr');
        headers.forEach((h, i) => {
            const th = document.createElement('th');
            th.style.textAlign = aligns[i] || 'left';
            th.innerHTML = renderInline(h);
            headerTr.appendChild(th);
        });
        thead.appendChild(headerTr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        for (let r = 2; r < rows.length; r++) {
            const cells = parseRow(rows[r]);
            const tr    = document.createElement('tr');
            cells.forEach((c, i) => {
                const td = document.createElement('td');
                td.style.textAlign = aligns[i] || 'left';
                td.innerHTML = renderInline(c);
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);

        const wrap = document.createElement('div');
        wrap.className = 'lp-table-wrap';
        wrap.appendChild(table);
        return wrap;
    }

    function renderTables(cm, activeLine, skipLines) {
        const tables = findTables(cm);

        for (const { from, to } of tables) {
            for (let ln = from; ln <= to; ln++) skipLines.add(ln);
            if (activeLine >= from && activeLine <= to) continue;

            const widget = buildTableWidget(cm, from, to);
            const mark   = cm.markText(
                { line: from, ch: 0 },
                { line: to,   ch: cm.getLine(to).length },
                { collapsed: true, replacedWith: widget, handleMouseEvents: true }
            );
            _marks.push(mark);
        }
    }

    // ── Callouts (Obsidian-style) ─────────────────────────────────────
    // Syntax:  > [!NOTE] Optional title
    //          > body line 1
    //          > body line 2

    const CALLOUT_MAP = {
        note:      { icon: 'ℹ️',  color: '#3b82f6' },
        info:      { icon: 'ℹ️',  color: '#3b82f6' },
        tip:       { icon: '💡', color: '#10b981' },
        hint:      { icon: '💡', color: '#10b981' },
        important: { icon: '📌', color: '#8b5cf6' },
        warning:   { icon: '⚠️',  color: '#f59e0b' },
        caution:   { icon: '⚠️',  color: '#f59e0b' },
        attention: { icon: '⚠️',  color: '#f59e0b' },
        danger:    { icon: '🔥', color: '#ef4444' },
        error:     { icon: '❌', color: '#ef4444' },
        bug:       { icon: '🐛', color: '#ef4444' },
        example:   { icon: '📋', color: '#6366f1' },
        quote:     { icon: '💬', color: '#6b7280' },
        todo:      { icon: '☑️',  color: '#10b981' },
        success:   { icon: '✅', color: '#10b981' },
        check:     { icon: '✅', color: '#10b981' },
        done:      { icon: '✅', color: '#10b981' },
        question:  { icon: '❓', color: '#ec4899' },
        help:      { icon: '❓', color: '#ec4899' },
        faq:       { icon: '❓', color: '#ec4899' },
        abstract:  { icon: '📄', color: '#06b6d4' },
        summary:   { icon: '📄', color: '#06b6d4' },
        tldr:      { icon: '📄', color: '#06b6d4' },
    };

    function findCallouts(cm) {
        const callouts = [];
        const count    = cm.lineCount();
        let i = 0;

        while (i < count) {
            const text = cm.getLine(i);
            const m    = text.match(/^>\s*\[!([\w-]+)\](.*)/);
            if (m) {
                const type  = m[1].toLowerCase();
                const title = m[2].trim() ||
                    type.charAt(0).toUpperCase() + type.slice(1);
                const start     = i;
                const bodyLines = [];
                let j = i + 1;
                while (j < count && /^>/.test(cm.getLine(j))) {
                    bodyLines.push(cm.getLine(j).replace(/^>\s?/, ''));
                    j++;
                }
                callouts.push({ from: start, to: j - 1, type, title, bodyLines });
                i = j;
            } else {
                i++;
            }
        }
        return callouts;
    }

    function buildCalloutWidget(type, title, bodyLines) {
        const def  = CALLOUT_MAP[type] || { icon: '📝', color: '#7c6af7' };

        const wrap = document.createElement('div');
        wrap.className = 'lp-callout';
        wrap.style.setProperty('--co', def.color);

        const header = document.createElement('div');
        header.className = 'lp-callout-header';
        header.innerHTML =
            `<span class="lp-callout-icon">${def.icon}</span>` +
            `<span class="lp-callout-title">${escHtml(title)}</span>`;
        wrap.appendChild(header);

        if (bodyLines.length) {
            const body = document.createElement('div');
            body.className = 'lp-callout-body';
            body.innerHTML = bodyLines.map(l => renderInline(l)).join('<br>');
            wrap.appendChild(body);
        }

        return wrap;
    }

    function renderCallouts(cm, activeLine, skipLines) {
        const callouts = findCallouts(cm);

        for (const { from, to, type, title, bodyLines } of callouts) {
            for (let ln = from; ln <= to; ln++) skipLines.add(ln);
            if (activeLine >= from && activeLine <= to) continue;

            const widget = buildCalloutWidget(type, title, bodyLines);
            const mark   = cm.markText(
                { line: from, ch: 0 },
                { line: to,   ch: cm.getLine(to).length },
                { collapsed: true, replacedWith: widget, handleMouseEvents: true }
            );
            _marks.push(mark);
        }
    }

    // ── Block Math ($$…$$) ────────────────────────────────────────────

    function findBlockMath(cm) {
        const blocks = [];
        const count  = cm.lineCount();
        let i = 0;

        while (i < count) {
            const text = cm.getLine(i);
            if (/^\$\$\s*$/.test(text) || text === '$$') {
                // Multi-line $$ block
                const start = i;
                let j = i + 1;
                const lines = [];
                while (j < count && !/^\$\$\s*$/.test(cm.getLine(j))) {
                    lines.push(cm.getLine(j));
                    j++;
                }
                if (j < count) {
                    blocks.push({ from: start, to: j, formula: lines.join('\n') });
                    i = j + 1;
                } else { i++; }
            } else if (/^\$\$.+\$\$\s*$/.test(text)) {
                // Inline-style block: $$formula$$
                const formula = text.match(/^\$\$(.+)\$\$/)[1];
                blocks.push({ from: i, to: i, formula });
                i++;
            } else { i++; }
        }
        return blocks;
    }

    function buildMathBlockWidget(formula) {
        const wrap = document.createElement('div');
        wrap.className = 'lp-math-block';
        if (window.katex) {
            try {
                katex.render(formula.trim(), wrap,
                    { displayMode: true, throwOnError: false });
            } catch (_) {
                wrap.textContent = formula;
            }
        } else {
            wrap.textContent = formula;
        }
        return wrap;
    }

    function renderBlockMath(cm, activeLine, skipLines) {
        const blocks = findBlockMath(cm);

        for (const { from, to, formula } of blocks) {
            for (let ln = from; ln <= to; ln++) skipLines.add(ln);
            if (activeLine >= from && activeLine <= to) continue;

            const widget = buildMathBlockWidget(formula);
            const mark   = cm.markText(
                { line: from, ch: 0 },
                { line: to,   ch: cm.getLine(to).length },
                { collapsed: true, replacedWith: widget, handleMouseEvents: true }
            );
            _marks.push(mark);
        }
    }

    // ══════════════════════════════════════════════════════════════════
    //  SINGLE-LINE HANDLER
    // ══════════════════════════════════════════════════════════════════

    function renderLine(cm, ln) {
        const text = cm.getLine(ln);
        if (!text) return;

        // ── Headings: hide `# ` prefix ────────────────────────────────
        const hm = text.match(/^(#{1,6}) /);
        if (hm) {
            hide(cm, ln, 0, hm[0].length);
            return; // headings rarely have inline marks worth dimming
        }

        // ── Horizontal rule ───────────────────────────────────────────
        if (/^([-*_] ?){3,}\s*$/.test(text)) return;

        // ── Task list checkbox: - [ ] / - [x] ────────────────────────
        const taskM = text.match(/^(\s*(?:[-*+]|\d+\.)\s)(\[[ xX]\])/);
        if (taskM) {
            const cbStart   = taskM[1].length;   // position of `[`
            const cbEnd     = cbStart + 3;        // position just after `]`
            const isChecked = /\[[xX]\]/.test(taskM[2]);

            const cb = document.createElement('input');
            cb.type    = 'checkbox';
            cb.checked = isChecked;
            cb.className = 'lp-task-cb';
            cb.addEventListener('mousedown', e => {
                e.preventDefault();
                const raw = cm.getLine(ln);
                cm.replaceRange(
                    isChecked
                        ? raw.replace(/\[[xX]\]/, '[ ]')
                        : raw.replace(/\[ \]/, '[x]'),
                    { line: ln, ch: 0 },
                    { line: ln, ch: raw.length }
                );
            });

            const mark = cm.markText(
                { line: ln, ch: cbStart },
                { line: ln, ch: cbEnd },
                { collapsed: true, replacedWith: cb, handleMouseEvents: true }
            );
            _marks.push(mark);
        }

        // ── Regular blockquote `> ` (non-callout) ────────────────────
        const bqM = text.match(/^(>\s)/);
        if (bqM && !text.match(/^>\s*\[!/)) {
            hide(cm, ln, 0, bqM[0].length);
        }

        // ── Images ![alt](url) → inline image widget ──────────────────
        renderInlineImages(cm, ln, text);

        // ── Inline math $…$ (KaTeX) ───────────────────────────────────
        if (window.katex) renderInlineMath(cm, ln, text);

        // ── Standard inline markers ───────────────────────────────────
        hideWrapped(cm, ln, text, /\*\*(.+?)\*\*/g, 2, 2);
        hideWrapped(cm, ln, text, /__(.+?)__/g, 2, 2);
        hideWrapped(cm, ln, text, /(?<!\*)\*([^*\n]+?)\*(?!\*)/g, 1, 1);
        hideWrapped(cm, ln, text, /(?<!_)_([^_\n]+?)_(?!_)/g, 1, 1);
        hideWrapped(cm, ln, text, /~~(.+?)~~/g, 2, 2);
        hideWrapped(cm, ln, text, /`([^`\n]+?)`/g, 1, 1);
        hideWrapped(cm, ln, text, /\[\[([^\]]+?)\]\]/g, 2, 2);
        hideMdLink(cm, ln, text);
    }

    // ── Images ────────────────────────────────────────────────────────

    function renderInlineImages(cm, ln, text) {
        const re = /!\[([^\]]*)\]\(([^)]+)\)/g;
        let m;
        while ((m = re.exec(text)) !== null) {
            const alt = m[1];
            const url = m[2].split(' ')[0]; // strip optional title

            const img  = document.createElement('img');
            img.src    = url;
            img.alt    = alt;
            img.title  = alt;
            img.className = 'lp-img';
            img.onerror   = () => {
                // Fall back to showing alt text
                const span = document.createElement('span');
                span.className = 'lp-img-broken';
                span.textContent = `🖼 ${alt || url}`;
                if (img.parentNode) img.parentNode.replaceChild(span, img);
            };

            const mark = cm.markText(
                { line: ln, ch: m.index },
                { line: ln, ch: m.index + m[0].length },
                { collapsed: true, replacedWith: img, handleMouseEvents: true }
            );
            _marks.push(mark);
        }
    }

    // ── Inline Math ───────────────────────────────────────────────────

    function renderInlineMath(cm, ln, text) {
        // Match $formula$ but not $$
        const re = /(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g;
        let m;
        while ((m = re.exec(text)) !== null) {
            try {
                const span = document.createElement('span');
                span.className = 'lp-math-inline';
                katex.render(m[1], span, { throwOnError: false });
                const mark = cm.markText(
                    { line: ln, ch: m.index },
                    { line: ln, ch: m.index + m[0].length },
                    { collapsed: true, replacedWith: span, handleMouseEvents: true }
                );
                _marks.push(mark);
            } catch (_) {}
        }
    }

    // ── Inline marker helpers ─────────────────────────────────────────

    function hideWrapped(cm, ln, text, re, openLen, closeLen) {
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(text)) !== null) {
            hide(cm, ln, m.index, m.index + openLen);
            const cs = m.index + m[0].length - closeLen;
            hide(cm, ln, cs, cs + closeLen);
        }
    }

    function hideMdLink(cm, ln, text) {
        // [text](url)  — but NOT ![text](url) (those are images, handled above)
        const re = /(?<!!)\[([^\]]*)\]\(([^)]*)\)/g;
        let m;
        while ((m = re.exec(text)) !== null) {
            hide(cm, ln, m.index, m.index + 1);                          // hide [
            const after = m.index + 1 + m[1].length;
            hide(cm, ln, after, after + 1 + m[2].length + 1);            // hide ](url)
        }
    }

    // ══════════════════════════════════════════════════════════════════
    //  MAIN RENDER PASS
    // ══════════════════════════════════════════════════════════════════

    function applyPreview(cm) {
        clearMarks();

        const activeLine = cm.getCursor().line;
        const count      = cm.lineCount();

        cm.operation(() => {
            const skipLines = new Set();

            // Pass 1 — multi-line blocks
            renderCodeFences(cm, activeLine, skipLines);
            renderTables(cm, activeLine, skipLines);
            renderCallouts(cm, activeLine, skipLines);
            renderBlockMath(cm, activeLine, skipLines);

            // Pass 2 — single-line elements
            for (let ln = 0; ln < count; ln++) {
                if (ln === activeLine) continue;   // raw on active line
                if (skipLines.has(ln))  continue;   // already handled above
                renderLine(cm, ln);
            }
        });
    }

    // ══════════════════════════════════════════════════════════════════
    //  PUBLIC API
    // ══════════════════════════════════════════════════════════════════

    /** Attach live-preview to a CodeMirror instance */
    window.lpInit = function (cm) {
        if (!cm) return;
        _lastCm = cm;

        cm.on('cursorActivity', () => applyPreview(cm));

        cm.on('change', () => {
            clearTimeout(_timer);
            _timer = setTimeout(() => applyPreview(cm), 80);
        });

        setTimeout(() => applyPreview(cm), 100);
    };

    /** Call when destroying the editor */
    window.lpDestroy = function () {
        clearMarks();
        if (_timer) clearTimeout(_timer);
        _lastCm = null;
    };

    /** Force a re-render (e.g. after programmatic content set) */
    window.lpRefresh = function (cm) {
        const target = cm || _lastCm;
        if (target) setTimeout(() => applyPreview(target), 30);
    };

})();
