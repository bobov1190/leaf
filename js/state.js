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
let sidebarOpen    = true;

// ── Tab State ─────────────────────────────────────────────────────────────────
let tabs        = [];
let activeTabId = null;

// ── Caches ────────────────────────────────────────────────────────────────────
const fileCache      = new Map(); // path → { fileName, folderPath, html, raw, sha }
const linkCache      = new Map(); // path → string[] of outgoing wiki-link targets
let collapsedFolders = new Set(); // set of folder paths collapsed in the tree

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
