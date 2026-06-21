// ═══════════════════════════════════════════════════════════════════
// MD LIVE PREVIEW — Obsidian-style live preview for CodeMirror 6
//
// Architecture: StateField + DecorationSet
// Supported: Headings, Bold/Italic/Strike, Inline code, Wiki links,
//   MD links, Images, Code fences (hljs), Tables, Task checkboxes,
//   Blockquote callouts, Block math (KaTeX), Inline math, Mermaid, HR
// ═══════════════════════════════════════════════════════════════════

(function () {
  'use strict';

  // ── Grab CM6 classes from window.CM6 ──────────────────────────────
  function getCM6() {
    return window.CM6 || null;
  }

  // ── Tiny helpers ──────────────────────────────────────────────────

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderInline(raw) {
    return escHtml(raw)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/__(.+?)__/g,     '<strong>$1</strong>')
      .replace(/\*([^*\n]+?)\*/g,'<em>$1</em>')
      .replace(/_([^_\n]+?)_/g,  '<em>$1</em>')
      .replace(/~~(.+?)~~/g,     '<del>$1</del>')
      .replace(/`([^`\n]+?)`/g,  '<code>$1</code>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g,
               '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }

  // ══════════════════════════════════════════════════════════════════
  //  WIDGET BUILDERS (same DOM as before, framework-independent)
  // ══════════════════════════════════════════════════════════════════

  // ── Code fence widget ─────────────────────────────────────────────

  function buildCodeWidget(codeLines, lang) {
    const code = codeLines.join('\n');
    if (lang === 'mermaid' && window.mermaid) return buildMermaidWidget(code);

    let highlighted = '';
    try {
      if (lang && window.hljs && hljs.getLanguage(lang)) {
        highlighted = hljs.highlight(code, { language: lang }).value;
      } else if (window.hljs) {
        highlighted = hljs.highlightAuto(code).value;
      } else {
        highlighted = escHtml(code);
      }
    } catch (_) { highlighted = escHtml(code); }

    const wrap   = document.createElement('div');
    wrap.className = 'lp-code-widget';
    const header = document.createElement('div');
    header.className = 'lp-code-header';
    const badge  = document.createElement('span');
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
    const pre    = document.createElement('pre');
    pre.className = 'lp-code-pre hljs';
    const codeEl = document.createElement('code');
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
    try {
      const result = window.mermaid.render(id, definition);
      if (result && typeof result.then === 'function') {
        result.then(({ svg }) => { wrap.innerHTML = svg; }).catch(e => { wrap.textContent = '⚠ Mermaid: ' + e.message; });
      } else if (typeof result === 'string') { wrap.innerHTML = result; }
    } catch (e) { wrap.textContent = '⚠ Mermaid: ' + e.message; }
    return wrap;
  }

  // ── Table widget ──────────────────────────────────────────────────

  function isTableRow(text)  { return /\|/.test(text.trim()) && text.trim().length > 1; }
  function isSepRow(text)    {
    return /\|/.test(text) && /\-/.test(text) &&
           /^\s*\|?[\s\|:\-]+\|?[\s\|:\-]+\s*$/.test(text) &&
           !/[a-zA-Z0-9]/.test(text.replace(/[|: \t-]/g,''));
  }
  function parseRow(text)    { return text.replace(/^\||\|$/g,'').split('|').map(c=>c.trim()); }

  function buildTableWidget(headerRow, sepRow, dataRows) {
    const headers = parseRow(headerRow);
    const aligns  = parseRow(sepRow).map(c => {
      c = c.trim();
      if (c.startsWith(':') && c.endsWith(':')) return 'center';
      if (c.endsWith(':'))                       return 'right';
      return 'left';
    });
    const table   = document.createElement('table');
    table.className = 'lp-table';
    const thead   = document.createElement('thead');
    const htr     = document.createElement('tr');
    headers.forEach((h, i) => {
      const th = document.createElement('th');
      th.style.textAlign = aligns[i]||'left';
      th.innerHTML = renderInline(h);
      htr.appendChild(th);
    });
    thead.appendChild(htr);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    dataRows.forEach(row => {
      const cells = parseRow(row);
      const tr = document.createElement('tr');
      cells.forEach((c, i) => {
        const td = document.createElement('td');
        td.style.textAlign = aligns[i]||'left';
        td.innerHTML = renderInline(c);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    const wrap = document.createElement('div');
    wrap.className = 'lp-table-wrap';
    wrap.appendChild(table);
    return wrap;
  }

  // ── Callout widget ────────────────────────────────────────────────

  const CALLOUT_MAP = {
    note:'ℹ️',info:'ℹ️',tip:'💡',hint:'💡',important:'📌',warning:'⚠️',caution:'⚠️',
    attention:'⚠️',danger:'🔥',error:'❌',bug:'🐛',example:'📋',quote:'💬',todo:'☑️',
    success:'✅',check:'✅',done:'✅',question:'❓',help:'❓',faq:'❓',
    abstract:'📄',summary:'📄',tldr:'📄',
  };
  const CALLOUT_COLORS = {
    note:'#3b82f6',info:'#3b82f6',tip:'#10b981',hint:'#10b981',important:'#8b5cf6',
    warning:'#f59e0b',caution:'#f59e0b',attention:'#f59e0b',danger:'#ef4444',error:'#ef4444',
    bug:'#ef4444',example:'#6366f1',quote:'#6b7280',todo:'#10b981',success:'#10b981',
    check:'#10b981',done:'#10b981',question:'#ec4899',help:'#ec4899',faq:'#ec4899',
    abstract:'#06b6d4',summary:'#06b6d4',tldr:'#06b6d4',
  };

  function buildCalloutWidget(type, title, bodyLines) {
    const icon  = CALLOUT_MAP[type]   || '📝';
    const color = CALLOUT_COLORS[type]|| '#7c6af7';
    const wrap  = document.createElement('div');
    wrap.className = 'lp-callout';
    wrap.style.setProperty('--co', color);
    const header = document.createElement('div');
    header.className = 'lp-callout-header';
    header.innerHTML = `<span class="lp-callout-icon">${icon}</span><span class="lp-callout-title">${escHtml(title)}</span>`;
    wrap.appendChild(header);
    if (bodyLines.length) {
      const body = document.createElement('div');
      body.className = 'lp-callout-body';
      body.innerHTML = bodyLines.map(l => renderInline(l)).join('<br>');
      wrap.appendChild(body);
    }
    return wrap;
  }

  // ── Math widget ───────────────────────────────────────────────────

  function buildMathBlockWidget(formula) {
    const wrap = document.createElement('div');
    wrap.className = 'lp-math-block';
    if (window.katex) {
      try { katex.render(formula.trim(), wrap, { displayMode: true, throwOnError: false }); }
      catch (_) { wrap.textContent = formula; }
    } else { wrap.textContent = formula; }
    return wrap;
  }

  // ══════════════════════════════════════════════════════════════════
  //  CM6 WIDGET TYPES
  // ══════════════════════════════════════════════════════════════════

  // We create these lazily after CM6 is loaded
  let _BlockWidget = null;
  let _CheckboxWidget = null;
  let _ImgWidget = null;
  let _InlineMathWidget = null;

  function ensureWidgetTypes() {
    if (_BlockWidget) return;
    const { WidgetType } = window.CM6;

    // Generic block replace widget (code fence, table, callout, math)
    _BlockWidget = class extends WidgetType {
      constructor(domFn, key, estHeight) { super(); this._domFn = domFn; this._key = key || ''; this._dom = null; this._estH = estHeight || 120; }
      get estimatedHeight() { return this._estH; }
      // If key matches, the source content hasn't changed — skip expensive DOM rebuild.
      // This prevents the editor from jumping on every keystroke when block widgets exist.
      eq(other) { return this._key !== '' && this._key === other._key; }
      toDOM()   { this._dom = this._domFn(); return this._dom; }
      ignoreEvent(e) { return e.type !== 'mousedown' && e.type !== 'click'; }
    };

    // Inline checkbox widget
    _CheckboxWidget = class extends WidgetType {
      constructor(checked, lineFrom, lineLen) {
        super();
        this.checked  = checked;
        this.lineFrom = lineFrom;
        this.lineLen  = lineLen;
      }
      eq(other) { return this.checked === other.checked; }
      toDOM(view) {
        const cb = document.createElement('input');
        cb.type    = 'checkbox';
        cb.checked = this.checked;
        cb.className = 'lp-task-cb';
        const lineFrom = this.lineFrom;
        const lineLen  = this.lineLen;
        const wasChecked = this.checked;
        cb.addEventListener('mousedown', e => {
          e.preventDefault();
          const raw = view.state.doc.lineAt(lineFrom).text;
          const next = wasChecked
            ? raw.replace(/\[[xX]\]/, '[ ]')
            : raw.replace(/\[ \]/,    '[x]');
          const line = view.state.doc.lineAt(lineFrom);
          view.dispatch({ changes: { from: line.from, to: line.to, insert: next } });
        });
        return cb;
      }
      ignoreEvent(e) { return e.type !== 'mousedown'; }
    };

    // Inline image widget
    _ImgWidget = class extends WidgetType {
      constructor(src, alt) { super(); this.src = src; this.alt = alt; }
      eq(o) { return this.src === o.src; }
      toDOM() {
        const img = document.createElement('img');
        img.src = this.src; img.alt = this.alt; img.className = 'lp-img';
        img.onerror = () => {
          const s = document.createElement('span');
          s.className = 'lp-img-broken';
          s.textContent = `🖼 ${this.alt || this.src}`;
          img.replaceWith(s);
        };
        return img;
      }
      ignoreEvent() { return false; }
    };

    // Inline math widget
    _InlineMathWidget = class extends WidgetType {
      constructor(formula) { super(); this.formula = formula; }
      eq(o) { return this.formula === o.formula; }
      toDOM() {
        const span = document.createElement('span');
        span.className = 'lp-math-inline';
        if (window.katex) {
          try { katex.render(this.formula, span, { throwOnError: false }); }
          catch (_) { span.textContent = this.formula; }
        } else { span.textContent = this.formula; }
        return span;
      }
      ignoreEvent() { return false; }
    };
  }

  // ══════════════════════════════════════════════════════════════════
  //  DECORATION BUILDER — converts doc lines to CM6 decorations
  //  All decorations must be added to RangeSetBuilder in sorted order.
  //  Strategy: collect all decoration ranges, sort by `from`, then add.
  // ══════════════════════════════════════════════════════════════════

  // Takes state (not view) so it can be called from a StateField
  function buildDecorations(state) {
    ensureWidgetTypes();
    const { Decoration, RangeSetBuilder } = window.CM6;
    const doc        = state.doc;
    const cursorPos  = state.selection.main.head;
    const activeLn   = doc.lineAt(cursorPos).number; // 1-based

    // Pending decorations: [{from, to, deco}]
    const pending = [];
    const skipLines = new Set(); // 1-based line numbers

    // ── Pass 1: multi-line blocks ─────────────────────────────────

    // Code fences
    const lineCount = doc.lines;
    let inFence = false, fenceStart = -1, fenceChar = '', fenceLang = '';

    for (let ln = 1; ln <= lineCount; ln++) {
      const text = doc.line(ln).text;
      const open = text.match(/^(`{3,}|~{3,})([\w-]*)\s*$/);
      if (!inFence) {
        if (open) { inFence = true; fenceStart = ln; fenceChar = open[1][0]; fenceLang = open[2]||''; }
      } else {
        if (open && open[1][0] === fenceChar) {
          const from  = doc.line(fenceStart).from;
          const to    = doc.line(ln).to;
          const lang  = fenceLang;
          const start = fenceStart;
          const end   = ln;
          for (let i = start; i <= end; i++) skipLines.add(i);
          if (!(activeLn >= start && activeLn <= end)) {
            const codeLines = [];
            for (let i = start + 1; i < end; i++) codeLines.push(doc.line(i).text);
            const domFn = () => buildCodeWidget(codeLines, lang);
            const key   = 'code:' + lang + ':' + codeLines.join('\n');
            const estH  = (codeLines.length + 3) * 22 + 36;
            pending.push({ from, to, deco: Decoration.replace({ widget: new _BlockWidget(domFn, key, estH), block: true }) });
          }
          inFence = false;
        }
      }
    }

    // Tables
    for (let ln = 1; ln <= lineCount - 1; ln++) {
      if (skipLines.has(ln)) continue;
      const t1 = doc.line(ln).text;
      const t2 = doc.line(ln + 1).text;
      if (isTableRow(t1) && isSepRow(t2)) {
        let end = ln + 1;
        while (end + 1 <= lineCount && isTableRow(doc.line(end + 1).text)) end++;
        const from = doc.line(ln).from;
        const to   = doc.line(end).to;
        for (let i = ln; i <= end; i++) skipLines.add(i);
        if (!(activeLn >= ln && activeLn <= end)) {
          const headerRow = t1;
          const sepRow    = t2;
          const dataRows  = [];
          for (let i = ln + 2; i <= end; i++) dataRows.push(doc.line(i).text);
          const domFn = () => buildTableWidget(headerRow, sepRow, dataRows);
          const key   = 'tbl:' + headerRow + ':' + dataRows.join('\n');
          const estH  = (dataRows.length + 2) * 34;
          pending.push({ from, to, deco: Decoration.replace({ widget: new _BlockWidget(domFn, key, estH), block: true }) });
        }
        ln = end;
      }
    }

    // Callouts
    for (let ln = 1; ln <= lineCount; ln++) {
      if (skipLines.has(ln)) continue;
      const text = doc.line(ln).text;
      const m    = text.match(/^>\s*\[!([\w-]+)\](.*)/);
      if (m) {
        const type  = m[1].toLowerCase();
        const title = m[2].trim() || (type.charAt(0).toUpperCase() + type.slice(1));
        let end     = ln;
        const bodyLines = [];
        while (end + 1 <= lineCount && /^>/.test(doc.line(end + 1).text)) {
          bodyLines.push(doc.line(end + 1).text.replace(/^>\s?/, ''));
          end++;
        }
        const from = doc.line(ln).from;
        const to   = doc.line(end).to;
        for (let i = ln; i <= end; i++) skipLines.add(i);
        if (!(activeLn >= ln && activeLn <= end)) {
          const t = type, ti = title, bl = bodyLines.slice();
          const domFn = () => buildCalloutWidget(t, ti, bl);
          const key   = 'callout:' + t + ':' + title + ':' + bodyLines.join('\n');
          const estH  = (bodyLines.length + 1) * 22 + 48;
          pending.push({ from, to, deco: Decoration.replace({ widget: new _BlockWidget(domFn, key, estH), block: true }) });
        }
        ln = end;
      }
    }

    // Block math
    for (let ln = 1; ln <= lineCount; ln++) {
      if (skipLines.has(ln)) continue;
      const text = doc.line(ln).text;
      if (/^\$\$\s*$/.test(text)) {
        let end = ln + 1;
        const flines = [];
        while (end <= lineCount && !/^\$\$\s*$/.test(doc.line(end).text)) {
          flines.push(doc.line(end).text);
          end++;
        }
        if (end <= lineCount) {
          const from = doc.line(ln).from;
          const to   = doc.line(end).to;
          for (let i = ln; i <= end; i++) skipLines.add(i);
          if (!(activeLn >= ln && activeLn <= end)) {
            const formula = flines.join('\n');
            const domFn = () => buildMathBlockWidget(formula);
            const key   = 'math:' + formula;
            pending.push({ from, to, deco: Decoration.replace({ widget: new _BlockWidget(domFn, key, 80), block: true }) });
          }
          ln = end;
        }
      } else if (/^\$\$.+\$\$\s*$/.test(text)) {
        const formula = text.match(/^\$\$(.+)\$\$/)[1];
        skipLines.add(ln);
        if (activeLn !== ln) {
          const from = doc.line(ln).from;
          const to   = doc.line(ln).to;
          const f    = formula;
          const domFn = () => buildMathBlockWidget(f);
          const key   = 'math1:' + f;
          pending.push({ from, to, deco: Decoration.replace({ widget: new _BlockWidget(domFn, key, 80), block: true }) });
        }
      }
    }

    // ── Pass 2: per-line inline decorations ───────────────────────

    for (let ln = 1; ln <= lineCount; ln++) {
      if (skipLines.has(ln) || ln === activeLn) continue;
      const line = doc.line(ln);
      const text = line.text;
      if (!text) continue;

      // Headings — replace `# ` prefix with nothing (zero width/height, no layout impact)
      const hm = text.match(/^(#{1,6}) /);
      if (hm) {
        pending.push({ from: line.from, to: line.from + hm[0].length,
          deco: Decoration.replace({}) });
        continue;
      }

      // Task list checkbox  - [ ] / - [x]
      const taskM = text.match(/^(\s*(?:[-*+]|\d+\.)\s)(\[[ xX]\])/);
      if (taskM) {
        const cbFrom    = line.from + taskM[1].length;
        const cbTo      = cbFrom + 3;
        const isChecked = /\[[xX]\]/.test(taskM[2]);
        pending.push({ from: cbFrom, to: cbTo,
          deco: Decoration.replace({ widget: new _CheckboxWidget(isChecked, line.from, line.length) }) });
      }

      // Blockquote prefix `> ` (non-callout)
      const bqM = text.match(/^(>\s)/);
      if (bqM && !text.match(/^>\s*\[!/)) {
        pending.push({ from: line.from, to: line.from + bqM[0].length,
          deco: Decoration.mark({ class: 'lp-hidden' }) });
      }

      // Images ![alt](url)
      const imgRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
      let im;
      while ((im = imgRe.exec(text)) !== null) {
        const src = im[2].split(' ')[0];
        pending.push({ from: line.from + im.index, to: line.from + im.index + im[0].length,
          deco: Decoration.replace({ widget: new _ImgWidget(src, im[1]) }) });
      }

      // Inline math $…$ (KaTeX)
      if (window.katex) {
        const mathRe = /(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g;
        let mm;
        while ((mm = mathRe.exec(text)) !== null) {
          pending.push({ from: line.from + mm.index, to: line.from + mm.index + mm[0].length,
            deco: Decoration.replace({ widget: new _InlineMathWidget(mm[1]) }) });
        }
      }

      // Inline syntax markers — hide delimiters
      addHideMarkers(pending, line.from, text, /\*\*(.+?)\*\*/g,    2, 2);
      addHideMarkers(pending, line.from, text, /__(.+?)__/g,         2, 2);
      addHideMarkers(pending, line.from, text, /(?<!\*)\*([^*\n]+?)\*(?!\*)/g, 1, 1);
      addHideMarkers(pending, line.from, text, /(?<!_)_([^_\n]+?)_(?!_)/g,    1, 1);
      addHideMarkers(pending, line.from, text, /~~(.+?)~~/g,         2, 2);
      addHideMarkers(pending, line.from, text, /`([^`\n]+?)`/g,      1, 1);
      addHideMarkers(pending, line.from, text, /\[\[([^\]]+?)\]\]/g, 2, 2);

      // MD links [text](url) — hide [ and ](url)
      const mdLinkRe = /(?<!!)\[([^\]]*)\]\(([^)]*)\)/g;
      let ml;
      while ((ml = mdLinkRe.exec(text)) !== null) {
        const base = line.from + ml.index;
        pending.push({ from: base, to: base + 1, deco: Decoration.mark({ class: 'lp-hidden' }) });
        const after = base + 1 + ml[1].length;
        pending.push({ from: after, to: after + 1 + ml[2].length + 1,
          deco: Decoration.mark({ class: 'lp-hidden' }) });
      }
    }

    // ── Sort and build RangeSet ────────────────────────────────────
    pending.sort((a, b) => a.from !== b.from ? a.from - b.from : a.to - b.to);

    // Deduplicate / remove overlapping ranges (keep first)
    const builder = new RangeSetBuilder();
    let lastTo = -1;
    for (const { from, to, deco } of pending) {
      if (from < lastTo) continue; // skip overlapping
      try {
        builder.add(from, to, deco);
        lastTo = to;
      } catch (_) {}
    }
    return builder.finish();
  }

  // ── Helper: add hide-marker pairs (open + close delimiters) ─────

  function addHideMarkers(pending, lineFrom, text, re, openLen, closeLen) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const s = lineFrom + m.index;
      const e = lineFrom + m.index + m[0].length;
      // open delimiter
      if (openLen > 0)  pending.push({ from: s, to: s + openLen, deco: getCM6().Decoration.mark({ class: 'lp-hidden' }) });
      // close delimiter
      const cs = e - closeLen;
      if (closeLen > 0) pending.push({ from: cs, to: e,          deco: getCM6().Decoration.mark({ class: 'lp-hidden' }) });
    }
  }

  // ══════════════════════════════════════════════════════════════════
  //  STATE FIELD (replaces ViewPlugin — CM6 requires StateField for
  //  block decorations; ViewPlugin throws "Block decorations may not
  //  be specified via plugins")
  // ══════════════════════════════════════════════════════════════════

  let _lpExtension = null; // the CM6 extension
  let _lastView    = null;

  function buildLpExtension() {
    const { StateField, EditorView } = window.CM6;

    return StateField.define({
      create(state) {
        return buildDecorations(state);
      },
      update(decorations, tr) {
        // Rebuild on doc change
        if (tr.docChanged) return buildDecorations(tr.state);
        // Rebuild only when cursor moves to a different line (not on every keystroke)
        if (tr.selection) {
          const prevLn = tr.startState.doc.lineAt(tr.startState.selection.main.head).number;
          const currLn = tr.state.doc.lineAt(tr.state.selection.main.head).number;
          if (prevLn !== currLn) return buildDecorations(tr.state);
        }
        return decorations;
      },
      provide(field) {
        return EditorView.decorations.from(field);
      },
    });
  }

  // ══════════════════════════════════════════════════════════════════
  //  PUBLIC API
  // ══════════════════════════════════════════════════════════════════

  /** Attach live-preview to a CM6 EditorView (kept for backward-compat;
   *  the extension is now injected at creation time via lpGetExtension()) */
  window.lpInit = function (view) {
    // view.state.reconfigure() does NOT exist in CM6 — dynamic reconfiguration
    // requires Compartments. The extension is already included in leCreate via
    // lpGetExtension(), so this function is intentionally a no-op.
    _lastView = view || _lastView;
  };

  /** Destroy live preview */
  window.lpDestroy = function () {
    _lpExtension = null;
    _lastView    = null;
  };

  /** Force re-render */
  window.lpRefresh = function (view) {
    // ViewPlugin re-renders automatically on doc/selection changes.
    // Manual trigger: dispatch a no-op to force update.
    const v = view || _lastView;
    if (v) v.dispatch({});
  };

  // Export the extension factory so live-editor.js can include it
  // directly in the initial extensions array (the correct CM6 approach)
  window.lpGetExtension = function () {
    if (!window.CM6) return [];
    if (!_lpExtension) _lpExtension = buildLpExtension();
    return _lpExtension;
  };

})();
