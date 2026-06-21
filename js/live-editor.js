// ═══════════════════════════════════════════════════════════════════
// LIVE EDITOR — CodeMirror 6 smart editor
// Public API unchanged: leCreate, leDestroy, leGetContent, leSetContent,
//   leMarkClean, leIsDirty, leRefresh, leFocus, _fmt, _fmtLine, _fmtBlock, _fmtLink
// ═══════════════════════════════════════════════════════════════════

let _leView      = null;   // EditorView
let _leDirty     = false;

// Compartments for dynamic reconfiguration
let _cLang       = null;   // language
let _cVim        = null;   // vim mode
let _cWrap       = null;   // line wrapping
let _cNumbers    = null;   // line numbers
let _cActiveLine = null;   // active line highlight
let _cBrackets   = null;   // close brackets
let _cTabSize    = null;   // tab size

// Extension → CM6 language factory
function _leGetLang(path) {
  if (!window.CM6) return [];
  const ext = (path || '').split('.').pop().toLowerCase();
  const factory = window.CM6.langs[ext];
  return factory ? factory() : [];
}

function leIsMarkdown(path) {
  const ext = (path || '').split('.').pop().toLowerCase();
  return ext === 'md' || ext === 'markdown';
}

// ── Wiki-link autocomplete (CM6 autocompletion API) ─────────────────────────

function _wikiCompletion(context) {
  const match = context.matchBefore(/\[\[[^\]]*$/);
  if (!match) return null;
  const query = match.text.slice(2).toLowerCase();

  const fs = (typeof fileStructure !== 'undefined') ? fileStructure : [];
  const options = fs
    .filter(f => f.type === 'blob' && /\.(md|markdown)$/i.test(f.path))
    .map(f => ({
      label:  f.path.split('/').pop().replace(/\.(md|markdown)$/i, ''),
      folder: f.path.split('/').slice(0, -1).join('/'),
    }))
    .filter(item => !query || item.label.toLowerCase().includes(query))
    .sort((a, b) => {
      const aS = a.label.toLowerCase().startsWith(query);
      const bS = b.label.toLowerCase().startsWith(query);
      if (aS !== bS) return aS ? -1 : 1;
      return a.label.localeCompare(b.label);
    })
    .slice(0, 12)
    .map(item => ({
      label:        item.label,
      displayLabel: item.label,
      detail:       item.folder || undefined,
      apply: (view, completion, from, to) => {
        view.dispatch({ changes: { from, to, insert: completion.label + ']]' } });
      },
    }));

  if (!options.length) return null;
  return { from: match.from + 2, options, validFor: /^[^\]]*$/ };
}

// ── Wiki-link click navigation ──────────────────────────────────────────────

function _wikiClickHandler(event, view) {
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos == null) return false;
  const line = view.state.doc.lineAt(pos);
  const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  let m;
  while ((m = re.exec(line.text)) !== null) {
    const absFrom = line.from + m.index;
    const absTo   = line.from + m.index + m[0].length;
    if (pos >= absFrom && pos <= absTo) {
      const noteName = m[1].split('|')[0].trim();
      const fs   = (typeof fileStructure !== 'undefined') ? fileStructure : [];
      const file = fs.find(f =>
        f.type === 'blob' &&
        f.path.split('/').pop().replace(/\.(md|markdown)$/i, '').toLowerCase() === noteName.toLowerCase()
      );
      if (file && typeof openFileInTab === 'function') {
        event.preventDefault();
        openFileInTab(file.path, event.ctrlKey || event.metaKey);
      } else if (typeof createNoteFromWikiLink === 'function') {
        event.preventDefault();
        createNoteFromWikiLink(noteName);
      }
      return true;
    }
  }
  return false;
}

// ── Auto-continue lists on Enter (markdown) ────────────────────────────────

function _leAutoList(view) {
  const cursor = view.state.selection.main.head;
  const line   = view.state.doc.lineAt(cursor);
  const text   = line.text;
  const match  = text.match(/^(\s*)([-*+]|\d+\.)\s/);
  if (!match) return false;
  const body = text.substring(match[0].length);
  if (!body.trim()) {
    view.dispatch({ changes: { from: line.from, to: cursor, insert: '\n' } });
    return true;
  }
  let prefix = match[0];
  const numMatch = prefix.match(/^(\s*)(\d+)\.\s/);
  if (numMatch) prefix = `${numMatch[1]}${parseInt(numMatch[2]) + 1}. `;
  view.dispatch({ changes: { from: cursor, to: cursor, insert: '\n' + prefix } });
  return true;
}

// ── leCreate: build the CM6 editor ─────────────────────────────────────────

function leCreate(container, content, path) {
  leDestroy();
  if (!window.CM6) { console.error('CM6 not ready'); return null; }

  const {
    EditorView, EditorState, Compartment,
    keymap, history, historyKeymap, defaultKeymap,
    indentWithTab, indentMore, indentLess,
    bracketMatching, indentOnInput, syntaxHighlighting,
    closeBrackets, closeBracketsKeymap,
    autocompletion, completionKeymap,
    lineNumbers, highlightActiveLine, drawSelection,
    highlightSelectionMatches, searchKeymap, foldGutter,
    vim, leafTheme, leafHighlight,
  } = window.CM6;

  const isMd = leIsMarkdown(path);
  const showLN = localStorage.getItem('leaf_line_numbers') === 'true'  ? true
               : localStorage.getItem('leaf_line_numbers') === 'false' ? false
               : !isMd;
  const useVim  = localStorage.getItem('leaf_vim_mode')   === 'true';
  const useWrap = localStorage.getItem('leaf_word_wrap')  !== 'false';
  const tabSz   = parseInt(localStorage.getItem('leaf_tab_size') || '4');

  _cLang       = new Compartment();
  _cVim        = new Compartment();
  _cWrap       = new Compartment();
  _cNumbers    = new Compartment();
  _cActiveLine = new Compartment();
  _cBrackets   = new Compartment();
  _cTabSize    = new Compartment();

  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'le-wrap' + (isMd ? '' : ' le-wrap-code');
  container.appendChild(wrap);

  const extensions = [
    // History
    history(),
    // Highlight syntax
    syntaxHighlighting(leafHighlight),
    // Draw selection (multi-cursor etc.)
    drawSelection(),
    // Match brackets highlighting
    bracketMatching(),
    // Search highlight
    highlightSelectionMatches(),
    // Tab size (dynamic via Compartment)
    _cTabSize.of(EditorState.tabSize.of(tabSz)),    // Language (dynamic)
    _cLang.of(_leGetLang(path)),
    // Line wrapping (dynamic)
    _cWrap.of(useWrap ? EditorView.lineWrapping : []),
    // Line numbers (dynamic)
    _cNumbers.of(showLN ? lineNumbers() : []),
    // Active line (dynamic)
    _cActiveLine.of(localStorage.getItem('leaf_active_line') !== 'false' ? highlightActiveLine() : []),
    // Fold gutter for code files (not markdown)
    ...(!isMd ? [foldGutter()] : []),
    // Close brackets for code files (dynamic)
    _cBrackets.of(!isMd ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []),
    // Vim mode (dynamic)
    _cVim.of(useVim ? vim() : []),
    // Indent on input
    indentOnInput(),
    // Leaf visual theme
    leafTheme,
    // Wiki-link autocompletion (markdown only)
    ...(isMd ? [autocompletion({ override: [_wikiCompletion] })] : []),
    // Live preview ViewPlugin (markdown only — loaded from md-live-preview.js)
    ...(isMd && typeof lpGetExtension === 'function' ? [lpGetExtension()] : []),
    // Event handlers
    EditorView.domEventHandlers({ mousedown: _wikiClickHandler }),
    // Update listener
    EditorView.updateListener.of(update => {
      if (update.docChanged) _leOnDocChanged(update);
      if (update.selectionSet || update.docChanged) _leUpdateStatusBar(update.view);
    }),
  ];

  // Keymap (added last so it composes cleanly with vim)
  extensions.push(keymap.of([
    ...historyKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...completionKeymap,
    { key: 'Ctrl-s', run: () => { if (typeof saveFile === 'function') saveFile(); return true; } },
    { key: 'Mod-s',  run: () => { if (typeof saveFile === 'function') saveFile(); return true; } },
    { key: 'Ctrl-b', run: () => { _fmt('**','**','bold text'); return true; } },
    { key: 'Mod-b',  run: () => { _fmt('**','**','bold text'); return true; } },
    { key: 'Ctrl-i', run: () => { _fmt('*','*','italic text'); return true; } },
    { key: 'Mod-i',  run: () => { _fmt('*','*','italic text'); return true; } },
    { key: 'Ctrl-Shift-i', run: () => {
      if (typeof triggerInlineChat === 'function') { triggerInlineChat(); return true; }
      if (window.ModuleLoader) { window.ModuleLoader.loadAiChatModule().then(() => { if (typeof triggerInlineChat === 'function') triggerInlineChat(); }); }
      return true;
    }},
    { key: 'Mod-Shift-i',  run: () => {
      if (typeof triggerInlineChat === 'function') { triggerInlineChat(); return true; }
      if (window.ModuleLoader) { window.ModuleLoader.loadAiChatModule().then(() => { if (typeof triggerInlineChat === 'function') triggerInlineChat(); }); }
      return true;
    }},
    { key: 'Ctrl-k', run: () => { _fmtLink(); return true; } },
    { key: 'Mod-k',  run: () => { _fmtLink(); return true; } },
    { key: 'Tab', run: view => {
      if (!view.state.selection.main.empty) { indentMore(view); return true; }
      view.dispatch(view.state.replaceSelection('    ')); return true;
    }},
    { key: 'Shift-Tab', run: view => { indentLess(view); return true; } },
    ...(isMd ? [{ key: 'Enter', run: _leAutoList }] : []),
  ]));

  _leView = new EditorView({
    state: EditorState.create({ doc: content || '', extensions }),
    parent: wrap,
  });
  window.leInstance = _leView; // backward compat alias

  _leDirty = false;

  // Spell check (access underlying textarea via contentDOM)
  if (localStorage.getItem('leaf_spell_check') === 'true') {
    _leView.contentDOM.spellcheck = true;
  }

  // Fix phantom scroll from CM6 height-oracle overestimation.
  // Must be called here (before first paint) so the scroll dance is invisible.
  if (leIsMarkdown(path)) _leFixPhantomScroll(_leView);

  return _leView;
}

// ── Internal update handlers ────────────────────────────────────────────────

function _leOnDocChanged(update) {
  // Skip setValue transactions
  if (update.transactions.some(tr => tr.annotation(window.CM6.Transaction.remote))) return;
  // Auto-draft
  const p = (typeof currentFile !== 'undefined') ? currentFile : null;
  if (p && typeof asDraftOnChange === 'function') {
    asDraftOnChange(p, () => leGetContent());
  }
  // Mark dirty
  if (!_leDirty) { _leDirty = true; _leOnDirty(); }
}

function _leUpdateStatusBar(view) {
  const cursor = view.state.selection.main;
  const line   = view.state.doc.lineAt(cursor.head);
  const col    = cursor.head - line.from;
  const el     = document.getElementById('statusEditorPos');
  if (el) { el.textContent = `Ln ${line.number}  Col ${col + 1}`; el.classList.add('visible'); }
}

// ── Public API ──────────────────────────────────────────────────────────────

function leDestroy() {
  if (typeof lpDestroy === 'function') lpDestroy();
  window.leInstance = null;
  if (_leView) {
    try { _leView.destroy(); } catch (_) {}
    _leView = null;
  }
  _leDirty = false;
  _leOnClean();
}

function leGetContent() {
  return _leView ? _leView.state.doc.toString() : null;
}

function leSetContent(content) {
  if (!_leView) return;
  const { Transaction, EditorSelection } = window.CM6;
  // Preserve cursor position so the view doesn't jump to line 0
  const prevHead = _leView.state.selection.main.head;
  const newHead  = Math.min(prevHead, content.length);
  _leView.dispatch({
    changes:    { from: 0, to: _leView.state.doc.length, insert: content },
    selection:  EditorSelection.cursor(newHead),
    annotations: Transaction.remote.of(true),
    scrollIntoView: true,
  });
  _leDirty = false;
  _leOnClean();
  if (typeof lpRefresh === 'function') lpRefresh(_leView);
}

function leMarkClean() {
  _leDirty = false;
  _leOnClean();
}

function leIsDirty()  { return _leDirty; }

function leRefresh() {
  if (_leView) setTimeout(() => _leView.requestMeasure(), 10);
}

// ── Fix phantom scroll ──────────────────────────────────────────────────────
// Root cause: CM6's height oracle measures the first rendered lines (headings
// with large font) and uses that height to estimate ALL off-screen lines.
// H1 at 1.9em ≈ 51px per line; normal text ≈ 27px → oracle overestimates by ~1.9×.
//
// Fix: right after editor creation (before first paint), hide the element,
// jump to the end so CM6 renders & measures the actual bottom lines, then
// snap back to position 0. The whole operation happens while the editor is
// visibility:hidden so the user never sees the scroll flash.
function _leFixPhantomScroll(view) {
  if (!view || !view.scrollDOM) return;
  const scroller = view.scrollDOM;
  const wrap = scroller.closest('.le-wrap');
  if (!wrap) return;

  // Hide immediately — called before first paint so user never sees blank
  wrap.style.visibility = 'hidden';
  scroller.style.scrollBehavior = 'auto'; // no smooth animation

  requestAnimationFrame(() => {
    // Frame 1 — jump to bottom, triggers CM6 scroll event → schedules measure
    scroller.scrollTop = scroller.scrollHeight;

    requestAnimationFrame(() => {
      // Frame 2 — CM6 renders bottom content and measures real heights
      if (view) view.requestMeasure();

      requestAnimationFrame(() => {
        // Frame 3 — height map updated, snap back to top
        if (view && view.scrollDOM) {
          view.scrollDOM.scrollTop = 0;
          view.scrollDOM.style.scrollBehavior = '';
          view.requestMeasure();
        }
        wrap.style.visibility = '';   // reveal — now with correct scroll height
        // Restore focus so Ctrl+V / typing works immediately without a click
        if (view && !view.destroyed) view.focus();
      });
    });
  });
}

function leFocus() {
  if (_leView) _leView.focus();
}

// ── Dirty / clean UI handlers ───────────────────────────────────────────────

function _leOnDirty() {
  let dot = document.getElementById('leUnsavedDot');
  if (!dot) {
    dot = document.createElement('span');
    dot.id = 'leUnsavedDot';
    dot.className = 'le-unsaved-dot';
    dot.title = 'Unsaved changes — Ctrl+S to save';
    const fp = document.getElementById('navFilepath');
    if (fp) fp.insertAdjacentElement('beforebegin', dot);
  }
  dot.classList.add('visible');
  if (typeof setEditButtons === 'function') setEditButtons(false);
  const saveBtn   = document.getElementById('saveBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  if (saveBtn)   saveBtn.style.display   = 'flex';
  if (cancelBtn) cancelBtn.style.display = 'flex';
  if (typeof setStatusMode === 'function') setStatusMode('edit');
  setState('isEditMode', true);
}

function _leOnClean() {
  const dot = document.getElementById('leUnsavedDot');
  if (dot) dot.classList.remove('visible');
  const saveBtn   = document.getElementById('saveBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  if (saveBtn)   saveBtn.style.display   = 'none';
  if (cancelBtn) cancelBtn.style.display = 'none';
  if (typeof setStatusMode === 'function') setStatusMode('read');
  setState('isEditMode', false);
}

// ── Toolbar format helpers (CM6 API) ───────────────────────────────────────

function _fmt(before, after, placeholder) {
  if (!_leView) return;
  const sel  = _leView.state.selection.main;
  const text = _leView.state.sliceDoc(sel.from, sel.to) || placeholder;
  _leView.dispatch(_leView.state.replaceSelection(before + text + after));
  _leView.focus();
}

function _fmtLine(prefix, standalone) {
  if (!_leView) return;
  const cursor = _leView.state.selection.main.head;
  const line   = _leView.state.doc.lineAt(cursor);
  if (standalone) {
    _leView.dispatch({ changes: { from: cursor, to: cursor, insert: '\n' + prefix + '\n' } });
  } else if (line.text.startsWith(prefix)) {
    _leView.dispatch({ changes: { from: line.from, to: line.to, insert: line.text.slice(prefix.length) } });
  } else {
    const clean = line.text.replace(/^#+\s|^[-*+]\s|^\d+\.\s|^>\s/, '');
    _leView.dispatch({ changes: { from: line.from, to: line.to, insert: prefix + clean } });
  }
  _leView.focus();
}

function _fmtBlock() {
  if (!_leView) return;
  const sel  = _leView.state.selection.main;
  const text = _leView.state.sliceDoc(sel.from, sel.to) || 'code';
  _leView.dispatch(_leView.state.replaceSelection('\n```\n' + text + '\n```\n'));
  _leView.focus();
}

function _fmtLink() {
  if (!_leView) return;
  const sel   = _leView.state.selection.main;
  const text  = _leView.state.sliceDoc(sel.from, sel.to);
  const isURL = /^https?:\/\//.test(text);
  const label = isURL ? 'link text' : (text || 'link text');
  const url   = isURL ? text : 'https://';
  _leView.dispatch(_leView.state.replaceSelection(`[${label}](${url})`));
  _leView.focus();
}

// ── Live settings reconfiguration (called from auth.js settings panel) ────────

function leApplySetting(key, value) {
  if (!_leView || !window.CM6) return;
  const { EditorView, EditorState, lineNumbers, highlightActiveLine, vim,
          closeBrackets, closeBracketsKeymap, keymap } = window.CM6;

  switch (key) {
    case 'vim':
      _leView.dispatch({ effects: _cVim.reconfigure(value ? vim() : []) });
      break;
    case 'word_wrap':
      _leView.dispatch({ effects: _cWrap.reconfigure(value ? EditorView.lineWrapping : []) });
      break;
    case 'line_numbers':
      _leView.dispatch({ effects: _cNumbers.reconfigure(value ? lineNumbers() : []) });
      break;
    case 'active_line':
      _leView.dispatch({ effects: _cActiveLine.reconfigure(value ? highlightActiveLine() : []) });
      break;
    case 'close_brackets':
      _leView.dispatch({ effects: _cBrackets.reconfigure(value ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []) });
      break;
    case 'spell_check':
      if (_leView.contentDOM) _leView.contentDOM.spellcheck = !!value;
      break;
    case 'tab_size':
      _leView.dispatch({ effects: _cTabSize.reconfigure(EditorState.tabSize.of(parseInt(value) || 4)) });
      break;
    case 'font_size':
      // Applied via CSS variable — just trigger a layout re-measure
      setTimeout(() => _leView.requestMeasure(), 30);
      break;
  }
}

console.log('📝 Live editor (CodeMirror 6) loaded');

// ── Global paste interceptor ────────────────────────────────────────────────
// If CM6 is alive but the focus landed somewhere outside it (e.g. user clicked
// the file tree then hit Ctrl+V), grab focus and re-dispatch the paste so CM6
// handles it. This eliminates the "paste doesn't work until I click" problem.
document.addEventListener('paste', e => {
  if (!_leView || _leView.destroyed) return;

  // If CM6 already has focus, do nothing — it handles the event natively.
  if (_leView.hasFocus) return;

  // Ignore if the user is typing in an actual input / textarea elsewhere.
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  e.preventDefault();
  _leView.focus();

  const text = e.clipboardData?.getData('text/plain');
  if (!text) return;

  // Insert via CM6 API so undo history is preserved.
  _leView.dispatch(_leView.state.replaceSelection(text));
}, true); // capture phase — fires before anything else
