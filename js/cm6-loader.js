// ═══════════════════════════════════════════════════════════════════
// CM6-LOADER.JS — Load CodeMirror 6 (ESM) and expose window.CM6
// Loaded as <script type="module"> in index.html
// ═══════════════════════════════════════════════════════════════════

import {
  EditorView, keymap, lineNumbers,
  highlightActiveLine, drawSelection, dropCursor,
  rectangularSelection, crosshairCursor,
  highlightActiveLineGutter, ViewPlugin,
  Decoration, WidgetType,
  gutter, GutterMarker
} from 'https://esm.sh/@codemirror/view@6';

import {
  EditorState, Compartment, StateField,
  StateEffect, RangeSetBuilder, Transaction,
  EditorSelection
} from 'https://esm.sh/@codemirror/state@6';

import {
  defaultKeymap, history, historyKeymap,
  indentWithTab, indentMore, indentLess,
  insertNewlineAndIndent, undo, redo,
} from 'https://esm.sh/@codemirror/commands@6';

import {
  bracketMatching, indentOnInput,
  syntaxHighlighting, HighlightStyle,
  foldGutter, StreamLanguage
} from 'https://esm.sh/@codemirror/language@6';

import { tags } from 'https://esm.sh/@lezer/highlight@1';

import {
  closeBrackets, closeBracketsKeymap,
  autocompletion, completionKeymap,
  CompletionContext, acceptCompletion, completionStatus,
  startCompletion
} from 'https://esm.sh/@codemirror/autocomplete@6';

import {
  searchKeymap, highlightSelectionMatches
} from 'https://esm.sh/@codemirror/search@6';

import { markdown, markdownLanguage } from 'https://esm.sh/@codemirror/lang-markdown@6';
import { javascript }                  from 'https://esm.sh/@codemirror/lang-javascript@6';
import { python }                      from 'https://esm.sh/@codemirror/lang-python@6';
import { html }                        from 'https://esm.sh/@codemirror/lang-html@6';
import { css as cssLang }              from 'https://esm.sh/@codemirror/lang-css@6';
import { json }                        from 'https://esm.sh/@codemirror/lang-json@6';
import { yaml }                        from 'https://esm.sh/@codemirror/lang-yaml@6';
import { xml }                         from 'https://esm.sh/@codemirror/lang-xml@6';
import { sql }                         from 'https://esm.sh/@codemirror/lang-sql@6';
import { rust }                        from 'https://esm.sh/@codemirror/lang-rust@6';
import { java }                        from 'https://esm.sh/@codemirror/lang-java@6';
import { cpp }                         from 'https://esm.sh/@codemirror/lang-cpp@6';
import { php }                         from 'https://esm.sh/@codemirror/lang-php@6';
import { vim }                         from 'https://esm.sh/@replit/codemirror-vim?deps=@codemirror/state@6,@codemirror/view@6,@codemirror/language@6,@codemirror/commands@6';

// ── Leaf markdown highlight style ──────────────────────────────────────────
const leafHighlight = HighlightStyle.define([
  { tag: tags.heading1,    fontSize:'1.9em',  fontWeight:'700', color:'#e8e9ea', lineHeight:'1.1' },
  { tag: tags.heading2,    fontSize:'1.4em',  fontWeight:'600', color:'#e0e1e2', lineHeight:'1.1' },
  { tag: tags.heading3,    fontSize:'1.15em', fontWeight:'600', color:'#d8dade', lineHeight:'1.1' },
  { tag: tags.heading,     fontWeight:'600',  color:'#d0d2d8',  lineHeight:'1.1' },
  { tag: tags.strong,      fontWeight:'700', color:'#e0e1e2' },
  { tag: tags.emphasis,    fontStyle:'italic',color:'#c9cdd6' },
  { tag: tags.strikethrough,textDecoration:'line-through',color:'#6b7280' },
  { tag: tags.link,        color:'#7c6af7', textDecoration:'underline' },
  { tag: tags.url,         color:'#5855a8' },
  { tag: tags.monospace,   fontFamily:"'JetBrains Mono',monospace",color:'#e07b7b' },
  { tag: tags.quote,       color:'#8b8fa8', fontStyle:'italic' },
  { tag: tags.comment,     color:'#555d6e', fontStyle:'italic' },
  { tag: tags.keyword,     color:'#c678dd' },
  { tag: tags.string,      color:'#98c379' },
  { tag: tags.number,      color:'#d19a66' },
  { tag: tags.bool,        color:'#d19a66' },
  { tag: tags.null,        color:'#d19a66' },
  { tag: tags.operator,    color:'#56b6c2' },
  { tag: tags.punctuation, color:'#abb2bf' },
  { tag: tags.className,   color:'#e5c07b' },
  { tag: tags.function(tags.variableName), color:'#61afef' },
  { tag: tags.definition(tags.variableName), color:'#e06c75' },
  { tag: tags.propertyName, color:'#e06c75' },
]);

// ── Leaf editor theme ───────────────────────────────────────────────────────
const leafTheme = EditorView.theme({
  '&': { background: 'transparent', color: '#c3c5cc' },
  '.cm-content':     { caretColor: '#7c6af7', fontFamily: "'JetBrains Mono',monospace",
                        fontSize: 'var(--editor-font-size,14.5px)', lineHeight: '1.85',
                        padding: '0 0 40px' },
  '.cm-cursor':      { borderLeftColor: '#7c6af7', borderLeftWidth: '2px' },
  '.cm-activeLine':  { backgroundColor: 'rgba(255,255,255,.025)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection':
                     { backgroundColor: 'rgba(124,106,247,.22)' },
  '.cm-gutters':     { background: '#1a1a1a', color: '#444', border: 'none',
                        borderRight: '1px solid #2a2a2a' },
  '.cm-lineNumbers .cm-gutterElement': { paddingLeft: '8px', paddingRight: '8px', minWidth:'36px' },
  '.cm-matchingBracket': { background: 'rgba(124,106,247,.3)', color: '#fff !important' },
  '.cm-foldPlaceholder': { background: 'rgba(124,106,247,.2)', color: '#c4b5fd',
                            borderRadius: '3px', padding: '0 4px' },
  '&.cm-focused':    { outline: 'none' },
  '.cm-scroller':    { fontFamily: 'inherit' },
}, { dark: true });

// ── window.CM6 bridge (for non-module scripts) ────────────────────────────
window.CM6 = {
  // Core
  EditorView, EditorState, Compartment,
  EditorSelection, Transaction,
  StateField, StateEffect, RangeSetBuilder,
  // View helpers
  keymap, ViewPlugin, Decoration, WidgetType,
  lineNumbers, highlightActiveLine, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor,
  highlightActiveLineGutter, gutter, GutterMarker,
  highlightSelectionMatches,
  // Commands
  history, historyKeymap, defaultKeymap,
  indentWithTab, indentMore, indentLess,
  insertNewlineAndIndent, undo, redo,
  // Language support
  bracketMatching, indentOnInput, foldGutter,
  syntaxHighlighting, HighlightStyle, StreamLanguage,
  tags,
  // Autocomplete
  autocompletion, completionKeymap,
  closeBrackets, closeBracketsKeymap,
  CompletionContext, acceptCompletion,
  startCompletion, completionStatus,
  // Search
  searchKeymap,
  // Vim
  vim,
  // Leaf theme (ready to use)
  leafTheme,
  leafHighlight,
  // Languages map
  langs: {
    md:       () => markdown({ base: markdownLanguage }),
    markdown: () => markdown({ base: markdownLanguage }),
    js:       () => javascript(),
    jsx:      () => javascript({ jsx: true }),
    ts:       () => javascript({ typescript: true }),
    tsx:      () => javascript({ jsx: true, typescript: true }),
    py:       () => python(),
    css:      () => cssLang(),
    scss:     () => cssLang(),
    less:     () => cssLang(),
    html:     () => html(),
    htm:      () => html(),
    xml:      () => xml(),
    vue:      () => html(),
    svelte:   () => html(),
    json:     () => json(),
    yaml:     () => yaml(),
    yml:      () => yaml(),
    sql:      () => sql(),
    rs:       () => rust(),
    java:     () => java(),
    cpp:      () => cpp(),
    cc:       () => cpp(),
    c:        () => cpp(),
    php:      () => php(),
  },
};

// Signal CM6 is ready
window.dispatchEvent(new Event('cm6:ready'));
console.log('✅ CodeMirror 6 loaded');
