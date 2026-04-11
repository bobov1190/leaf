// ═══════════════════════════════════════════════════════════════════
// MD LIVE PREVIEW — Obsidian-style: inactive lines render markdown,
//                   active line shows raw syntax (CodeMirror 5)
// ═══════════════════════════════════════════════════════════════════

(function () {
    'use strict';

    let _marks   = [];
    let _timer   = null;
    let _lastCm  = null;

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
        const m = cm.markText(
            { line: ln, ch: from },
            { line: ln, ch: to },
            { collapsed: true, replacedWith: hiddenSpan(), handleMouseEvents: true }
        );
        _marks.push(m);
    }

    function clearMarks() {
        _marks.forEach(m => { try { m.clear(); } catch (_) {} });
        _marks = [];
    }

    // ── main render pass ─────────────────────────────────────────────

    function applyPreview(cm) {
        clearMarks();

        const activeLine = cm.getCursor().line;
        const count      = cm.lineCount();

        cm.operation(() => {
            for (let ln = 0; ln < count; ln++) {
                if (ln === activeLine) continue;   // raw edit mode on active line
                renderLine(cm, ln);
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

        // ── Horizontal rule: leave as-is ─────────────────────────────
        if (/^[-*_]{3,}\s*$/.test(text)) return;

        // ── Inline patterns ──────────────────────────────────────────
        // Bold **text**
        hideWrapped(cm, ln, text, /\*\*(.+?)\*\*/g, 2, 2);

        // Bold __text__
        hideWrapped(cm, ln, text, /__(.+?)__/g, 2, 2);

        // Italic *text* (not preceded/followed by *)
        hideWrapped(cm, ln, text, /(?<!\*)\*([^*\n]+?)\*(?!\*)/g, 1, 1);

        // Italic _text_ (not preceded/followed by _)
        hideWrapped(cm, ln, text, /(?<!_)_([^_\n]+?)_(?!_)/g, 1, 1);

        // Strikethrough ~~text~~
        hideWrapped(cm, ln, text, /~~(.+?)~~/g, 2, 2);

        // Inline code `code`
        hideWrapped(cm, ln, text, /`([^`\n]+?)`/g, 1, 1);

        // Wiki links [[text]] — hide outer brackets only
        hideWrapped(cm, ln, text, /\[\[([^\]]+?)\]\]/g, 2, 2);

        // Markdown links [text](url) — hide [, ](url)
        hideMdLink(cm, ln, text);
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
