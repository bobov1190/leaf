// ═══════════════════════════════════════════════════════════════════════════════
// STATE.JS — Global application state, constants, and file-type helpers
// ═══════════════════════════════════════════════════════════════════════════════

// ── Auth & User ───────────────────────────────────────────────────────────────
let currentUser = null;

// ── File / Repo State ─────────────────────────────────────────────────────────
let fileStructure  = [];   // flat list from GitHub tree API
let currentFile    = null; // currently open file path
let currentFileSha = null; // SHA needed for GitHub PUT/DELETE
let isLoading      = false;
let isEditMode     = false;
let sidebarOpen    = false; // closed on start, Ctrl+\ or the edge button opens it
let showDotFiles   = localStorage.getItem('leaf_show_dot_files') === 'true'; // hidden by default

// ── Apply persisted UI settings at startup ────────────────────────────────────
(function _applyStoredSettings() {
    const fs = localStorage.getItem('leaf_font_size');
    if (fs) document.documentElement.style.setProperty('--editor-font-size', fs + 'px');
})();

// ── Tab State ─────────────────────────────────────────────────────────────────
let tabs        = [];
let activeTabId = null;

// ── Caches ────────────────────────────────────────────────────────────────────
const fileCache      = new Map(); // path → { fileName, folderPath, html, raw, sha }
const linkCache      = new Map(); // path → string[] of outgoing wiki-link targets
let collapsedFolders = new Set(); // set of folder paths collapsed in the tree

// ═══════════════════════════════════════════════════════════════════════════════
// REACTIVE STATE — minimal EventEmitter for cross-module coordination
// ═══════════════════════════════════════════════════════════════════════════════

const _stateListeners = {};

/**
 * Subscribe to changes on a named state key.
 * fn(newValue) is called synchronously after every setState() or notifyState().
 * @param {string} key
 * @param {function} fn
 */
function onStateChange(key, fn) {
    (_stateListeners[key] ??= []).push(fn);
}

/**
 * Set a global state variable and notify all subscribers for that key.
 * Also keeps window[key] in sync for backward-compat reads across modules.
 * @param {string} key
 * @param {*} value
 */
function setState(key, value) {
    switch (key) {
        case 'currentFile':    currentFile    = value; break;
        case 'currentFileSha': currentFileSha = value; break;
        case 'currentUser':    currentUser    = value; break;
        case 'fileStructure':  fileStructure  = value; break;
        case 'isLoading':      isLoading      = value; break;
        case 'isEditMode':     isEditMode     = value; break;
        case 'sidebarOpen':    sidebarOpen    = value; break;
        case 'tabs':           tabs           = value; break;
        case 'activeTabId':    activeTabId    = value; break;
        case 'showDotFiles':   showDotFiles   = value; break;
    }
    window[key] = value;
    (_stateListeners[key] || []).forEach(fn => {
        try { fn(value); } catch (e) { console.error('[state] listener error for "' + key + '":', e); }
    });
}

/**
 * Notify subscribers for a key whose value was mutated in-place
 * (e.g. array.push, Set.add). Call after modifying fileStructure,
 * tabs, collapsedFolders etc. without reassigning the variable.
 * @param {string} key
 */
function notifyState(key) {
    const lookup = {
        currentFile, currentFileSha, currentUser, fileStructure,
        isLoading, isEditMode, sidebarOpen, tabs, activeTabId,
        showDotFiles, collapsedFolders,
    };
    const value = lookup[key];
    window[key] = value;
    (_stateListeners[key] || []).forEach(fn => {
        try { fn(value); } catch (e) { console.error('[state] listener error for "' + key + '":', e); }
    });
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS — File type classification
// ═══════════════════════════════════════════════════════════════════════════════

/** Extensions we won't try to display as text */
const BINARY_EXTS = new Set([
    'png','jpg','jpeg','gif','webp','svg','ico','bmp',
    'woff','woff2','ttf','eot','otf',
    'zip','tar','gz','7z','pdf',
    'mp3','mp4','mov','avi','wav',
    'exe','dll','so','bin','lock',
    'pptx','ppt','docx','doc','xlsx','xls',
]);

/** Extensions handled by the binary viewer (PDF + PPTX) */
const VIEWER_EXTS = new Set(['pdf', 'pptx', 'ppt']);

/** Maps file extension → highlight.js language id */
const CODE_LANG_MAP = {
    js:'javascript', ts:'typescript', jsx:'javascript', tsx:'typescript',
    py:'python',     rb:'ruby',       go:'go',          rs:'rust',
    java:'java',     cpp:'cpp',       c:'c',            h:'c',
    cs:'csharp',     php:'php',       html:'html',      css:'css',
    scss:'scss',     less:'less',     json:'json',      yaml:'yaml',
    yml:'yaml',      toml:'toml',     xml:'xml',        sh:'bash',
    bash:'bash',     zsh:'bash',      sql:'sql',        swift:'swift',
    kt:'kotlin',     dart:'dart',     r:'r',            vue:'xml',
    svelte:'xml',    graphql:'graphql', md:'markdown',  markdown:'markdown',
    txt:'plaintext', env:'bash',
};

// ═══════════════════════════════════════════════════════════════════════════════
// FILE TYPE HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Returns the "real" extension of a file, ignoring trailing .part suffix.
 * e.g. "file.pptx.part" → "pptx", "file.pdf" → "pdf"
 */
function getRealExt(path) {
    if (!path) return '';
    // Strip .part before extracting the real extension
    const cleaned = path.replace(/\.part$/i, '');
    return cleaned.split('.').pop().toLowerCase();
}

function getFileLang(path) {
    return CODE_LANG_MAP[getRealExt(path)] || 'plaintext';
}

function isMarkdown(path) {
    const ext = getRealExt(path);
    return ext === 'md' || ext === 'markdown';
}

function isTextFile(path) {
    return !BINARY_EXTS.has(getRealExt(path));
}

function isPDF(path) {
    return getRealExt(path) === 'pdf';
}

function isPPTX(path) {
    const ext = getRealExt(path);
    return ext === 'pptx' || ext === 'ppt';
}

function isViewerFile(path) {
    return VIEWER_EXTS.has(getRealExt(path));
}

window.LeafSyncReady = new Promise(resolve => { window.leafSyncReady = resolve; });
