
// ═══════════════════════════════════════════════════════════════════
// MD LIVE PREVIEW — Obsidian-style: inactive lines render markdown,
//                   active line shows raw syntax (CodeMirror 5)
//
// Renders: headings, bold/italic/strike/inline-code, links, wiki-links,
//          tables, task checkboxes (clickable), bullets, blockquotes,
//          horizontal rules, fenced code blocks.
// ═══════════════════════════════════════════════════════════════════

(function () {
    'use strict';

    let _marks     = [];
    let _lineCls   = [];   // [lineHandle, where, className]
    let _timer     = null;
    let _lastCm    = null;

    // ── helpers ──────────────────────────────────────────────────────

    /** Create a 0-width invisible replacement element */
    function hiddenSpan() {
        const s = document.createElement('span');
        s.className = 'lp-hidden';
        return s;
    }

    /** Collapse a character range by replacing it with a 0-width span */
    function hide(cm, ln, from, to) {
        if (from >= to) return;
        try {
            const m = cm.markText(
                { line: ln, ch: from },
                { line: ln, ch: to },
                { collapsed: true, replacedWith: hiddenSpan(), handleMouseEvents: true }
            );
            _marks.push(m);
        } catch (_) { /* overlapping marker — skip */ }
    }

    /** Replace a character range with a custom element */
    function replaceWith(cm, ln, from, to, el) {
        try {
            const m = cm.markText(
                { line: ln, ch: from },
                { line: ln, ch: to },
                { collapsed: true, replacedWith: el }
            );
            _marks.push(m);
        } catch (_) { /* overlapping marker — skip */ }
    }

    function lineClass(cm, ln, where, cls) {
        try {
            const h = cm.addLineClass(ln, where, cls);
            _lineCls.push([h, where, cls]);
        } catch (_) {}
    }

    function clearMarks() {
        _marks.forEach(m => { try { m.clear(); } catch (_) {} });
        _marks = [];
        if (_lastCm) {
            _lineCls.forEach(([h, where, cls]) => {
                try { _lastCm.removeLineClass(h, where, cls); } catch (_) {}
            });
        }
        _lineCls = [];
    }

    function esc(s) {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    /** Tiny inline-markdown → HTML (used inside table cells) */
    function inlineHtml(s) {
        s = esc(s);
        s = s.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
        s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
        s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        s = s.replace(/__(.+?)__/g, '<strong>$1</strong>');
        s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
        s = s.replace(/~~(.+?)~~/g, '<del>$1</del>');
        s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
            (m, a, b) => '<span class="lp-wiki">' + (b || a) + '</span>');
        s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<span class="lp-link">$1</span>');
        return s;
    }

    // ── block scanning: frontmatter + fenced code ────────────────────

    function scanBlocks(cm) {
        const n    = cm.lineCount();
        const info = new Array(n).fill(null);   // 'front' | 'fence' | 'code'
        let i = 0;

        if (n > 1 && cm.getLine(0).trim() === '---') {
            for (let j = 1; j < n; j++) {
                if (/^(---|\.\.\.)\s*$/.test(cm.getLine(j))) {
                    for (let k = 0; k <= j; k++) info[k] = 'front';
                    i = j + 1;
                    break;
                }
            }
        }

        let inFence = false, mark = '';
        for (; i < n; i++) {
            const t  = cm.getLine(i);
            const fm = t.match(/^\s*(```+|~~~+)/);
            if (fm) {
                if (!inFence) {
                    inFence = true; mark = fm[1][0]; info[i] = 'fence';
                } else if (fm[1][0] === mark && /^\s*(```+|~~~+)\s*$/.test(t)) {
                    inFence = false; info[i] = 'fence';
                } else {
                    info[i] = 'code';
                }
                continue;
            }
            if (inFence) info[i] = 'code';
        }
        return info;
    }

    // ── tables ───────────────────────────────────────────────────────

    function splitRow(t) {
        t = t.trim();
        if (t.startsWith('|')) t = t.slice(1);
        if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
        const cells = [];
        let cur = '';
        for (let i = 0; i < t.length; i++) {
            if (t[i] === '\\' && t[i + 1] === '|') { cur += '|'; i++; }
            else if (t[i] === '|') { cells.push(cur.trim()); cur = ''; }
            else cur += t[i];
        }
        cells.push(cur.trim());
        return cells;
    }

    function isSepRow(t) {
        return /^[\s|:\-]+$/.test(t) && t.includes('-') && t.includes('|');
    }

    /** Detect a GFM table starting at line `ln`; returns {start,end} or null */
    function detectTable(cm, ln, n, info) {
        const head = cm.getLine(ln);
        if (!head || !head.includes('|') || ln + 1 >= n) return null;
        if (info[ln + 1] === 'fence' || info[ln + 1] === 'code') return null;
        if (!isSepRow(cm.getLine(ln + 1))) return null;
        let end = ln + 1;
        for (let j = ln + 2; j < n; j++) {
            const t = cm.getLine(j);
            if (!t || !t.trim() || !t.includes('|') || info[j]) break;
            end = j;
        }
        return { start: ln, end };
    }

    function renderTable(cm, t) {
        const header = splitRow(cm.getLine(t.start));
        const aligns = splitRow(cm.getLine(t.start + 1)).map(c => {
            const l = c.startsWith(':'), r = c.endsWith(':');
            return l && r ? 'center' : r ? 'right' : 'left';
        });

        const wrap  = document.createElement('div');
        wrap.className = 'lp-table-wrap';
        const table = document.createElement('table');

        const thead = document.createElement('thead');
        const htr   = document.createElement('tr');
        header.forEach((c, i) => {
            const th = document.createElement('th');
            th.style.textAlign = aligns[i] || 'left';
            th.innerHTML = inlineHtml(c);
            htr.appendChild(th);
        });
        thead.appendChild(htr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        for (let j = t.start + 2; j <= t.end; j++) {
            const cells = splitRow(cm.getLine(j));
            const tr = document.createElement('tr');
            for (let i = 0; i < header.length; i++) {
                const td = document.createElement('td');
                td.style.textAlign = aligns[i] || 'left';
                td.innerHTML = inlineHtml(cells[i] || '');
                tr.appendChild(td);
            }
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        wrap.appendChild(table);

        // Click → drop the cursor into the table so raw markdown shows up for editing
        wrap.addEventListener('mousedown', e => {
            e.preventDefault();
            cm.focus();
            cm.setCursor({ line: t.start, ch: 0 });
        });

        try {
            const m = cm.markText(
                { line: t.start, ch: 0 },
                { line: t.end,   ch: cm.getLine(t.end).length },
                { collapsed: true, replacedWith: wrap }
            );
            _marks.push(m);
        } catch (_) {}
    }

    function selectionTouches(cm, from, to) {
        return cm.listSelections().some(s => {
            const lo = Math.min(s.anchor.line, s.head.line);
            const hi = Math.max(s.anchor.line, s.head.line);
            return lo <= to && hi >= from;
        });
    }

    // ── main render pass ─────────────────────────────────────────────

    function applyPreview(cm) {
        clearMarks();

        const activeLine = cm.getCursor().line;
        const count      = cm.lineCount();
        const info       = scanBlocks(cm);

        cm.operation(() => {
            let ln = 0;
            while (ln < count) {
                const kind = info[ln];

                if (kind === 'front') { ln++; continue; }

                if (kind === 'fence' || kind === 'code') {
                    lineClass(cm, ln, 'wrap', kind === 'fence' ? 'lp-fence' : 'lp-code');
                    ln++;
                    continue;
                }

                const tbl = detectTable(cm, ln, count, info);
                if (tbl) {
                    if (!selectionTouches(cm, tbl.start, tbl.end)) renderTable(cm, tbl);
                    ln = tbl.end + 1;
                    continue;
                }

                if (ln !== activeLine) renderLine(cm, ln);   // raw edit mode on active line
                ln++;
            }
        });
    }

    function renderLine(cm, ln) {
        const text = cm.getLine(ln);
        if (!text) return;

        // ── Headings: hide `# ` prefix ──────────────────────────────
        const hm = text.match(/^(#{1,6}) /);
        if (hm) {
            hide(cm, ln, 0, hm[0].length);
            return; // headings rarely mix with other inline marks
        }

        // ── Horizontal rule ─────────────────────────────────────────
        if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(text)) {
            hide(cm, ln, 0, text.length);
            lineClass(cm, ln, 'wrap', 'lp-hr');
            return;
        }

        // `scan` is same length as `text`, with block markers masked out
        // so the inline regexes below don't mistake them for emphasis.
        let scan = text;
        const mask = (from, to) => {
            scan = scan.slice(0, from) + ' '.repeat(to - from) + scan.slice(to);
        };

        // ── Blockquote ──────────────────────────────────────────────
        const qm = text.match(/^(\s*>+\s?)/);
        if (qm) {
            hide(cm, ln, 0, qm[0].length);
            lineClass(cm, ln, 'wrap', 'lp-quote');
            mask(0, qm[0].length);
        }

        // ── Task list: "- [ ] " / "- [x] " → clickable checkbox ─────
        const tm = text.match(/^(\s*)([-*+])\s\[([ xX])\]\s/);
        if (tm) {
            const start   = tm[1].length;
            const innerCh = start + 3;
            const checked = tm[3] !== ' ';

            const box = document.createElement('span');
            box.className   = 'lp-checkbox' + (checked ? ' checked' : '');
            box.textContent = checked ? '✓' : '';
            box.addEventListener('mousedown', e => {
                e.preventDefault();
                e.stopPropagation();
                cm.replaceRange(
                    checked ? ' ' : 'x',
                    { line: ln, ch: innerCh },
                    { line: ln, ch: innerCh + 1 }
                );
            });
            replaceWith(cm, ln, start, start + 5, box);
            mask(start, start + 5);
            if (checked) lineClass(cm, ln, 'text', 'lp-done');
        } else {
            // ── Bullet list: "- " / "* " / "+ " → • ─────────────────
            const bm = text.match(/^(\s*)([-*+])\s/);
            if (bm) {
                const b = document.createElement('span');
                b.className   = 'lp-bullet';
                b.textContent = '•';
                replaceWith(cm, ln, bm[1].length, bm[1].length + 1, b);
                mask(bm[1].length, bm[1].length + 1);
            }
        }

        // ── Inline patterns ──────────────────────────────────────────
        // Bold **text**
        hideWrapped(cm, ln, scan, /\*\*(.+?)\*\*/g, 2, 2);

        // Bold __text__
        hideWrapped(cm, ln, scan, /__(.+?)__/g, 2, 2);

        // Italic *text* (not preceded/followed by *)
        hideWrapped(cm, ln, scan, /(?<!\*)\*([^*\n]+?)\*(?!\*)/g, 1, 1);

        // Italic _text_ (not preceded/followed by _)
        hideWrapped(cm, ln, scan, /(?<!_)_([^_\n]+?)_(?!_)/g, 1, 1);

        // Strikethrough ~~text~~
        hideWrapped(cm, ln, scan, /~~(.+?)~~/g, 2, 2);

        // Inline code `code`
        hideWrapped(cm, ln, scan, /`([^`\n]+?)`/g, 1, 1);

        // Wiki links [[text]] — hide outer brackets only
        hideWrapped(cm, ln, scan, /\[\[([^\]]+?)\]\]/g, 2, 2);

        // Markdown links [text](url) — hide [, ](url)
        hideMdLink(cm, ln, scan);
    }

    /** Hide opening/closing markers around a matched group */
    function hideWrapped(cm, ln, text, re, openLen, closeLen) {
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(text)) !== null) {
            hide(cm, ln, m.index, m.index + openLen);
            const closeStart = m.index + m[0].length - closeLen;
            hide(cm, ln, closeStart, closeStart + closeLen);
        }
    }

    /** [text](url) → show only "text", hide [ ](url) */
    function hideMdLink(cm, ln, text) {
        const re = /\[([^\]]*)\]\(([^)]*)\)/g;
        let m;
        while ((m = re.exec(text)) !== null) {
            hide(cm, ln, m.index, m.index + 1);           // hide [
            const afterText = m.index + 1 + m[1].length;
            hide(cm, ln, afterText, afterText + 1 + m[2].length + 1); // hide ](url)
        }
    }


    // ── Public API ───────────────────────────────────────────────────

    /** Attach live-preview to a CodeMirror instance */
    window.lpInit = function (cm) {
        if (!cm) return;
        _lastCm = cm;

        // Re-render on cursor move
        cm.on('cursorActivity', () => applyPreview(cm));

        // Re-render on content change (debounced)
        cm.on('change', () => {
            clearTimeout(_timer);
            _timer = setTimeout(() => applyPreview(cm), 60);
        });

        // Initial pass
        setTimeout(() => applyPreview(cm), 80);
    };

    /** Call when destroying the editor */
    window.lpDestroy = function () {
        clearMarks();
        if (_timer) clearTimeout(_timer);
        _lastCm = null;
    };

    /** Force a re-render pass (e.g. after content set) */
    window.lpRefresh = function (cm) {
        const target = cm || _lastCm;
        if (target) setTimeout(() => applyPreview(target), 30);
    };

})();
