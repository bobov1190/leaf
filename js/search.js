// ═══════════════════════════════════════════════════════════════════════════════
// SEARCH.JS — Full-text search across all vault files
// Shortcut : Ctrl+Shift+F
// Engine   : FlexSearch (loaded from CDN in index.html)
// Strategy : Progressive background indexing — IDBCache first, GitHub API as
//            fallback. Persists index metadata in localStorage so re-opens are
//            instant when files haven't changed.
// ═══════════════════════════════════════════════════════════════════════════════

const LeafSearch = (() => {
    'use strict';

    // ── State ──────────────────────────────────────────────────────────────────
    let index          = null;   // FlexSearch Document index
    let indexedPaths   = new Set();
    let indexTotal     = 0;
    let indexDone      = 0;
    let isIndexing     = false;
    let searchActive   = false;
    let activeIdx      = -1;
    let currentResults = [];
    let _inputDebounce = null;

    const BATCH_SIZE   = 8;    // files per batch when fetching from GitHub
    const BATCH_DELAY  = 300;  // ms between batches (respect rate limits)
    const INDEXED_KEY  = 'leaf_search_indexed_sha'; // localStorage key

    // ── FlexSearch index ───────────────────────────────────────────────────────
    function buildIndex() {
        index = new FlexSearch.Document({
            tokenize: 'forward',
            cache: 100,
            document: {
                id: 'path',
                index: [
                    { field: 'title',   tokenize: 'forward' },
                    { field: 'content', tokenize: 'forward', limit: 5000 }
                ],
                store: ['title', 'path', 'content']
            }
        });
        indexedPaths.clear();
    }

    // ── Index a single file ────────────────────────────────────────────────────
    function addToIndex(path, raw) {
        if (!index || indexedPaths.has(path)) return;
        const title = path.split('/').pop().replace(/\.(md|markdown|txt)$/i, '');
        // Strip markdown syntax for cleaner snippet extraction
        const content = raw
            .replace(/^#{1,6}\s+/gm, '')      // headings
            .replace(/\*\*(.+?)\*\*/g, '$1')  // bold
            .replace(/\*(.+?)\*/g, '$1')      // italic
            .replace(/\[\[(.+?)\]\]/g, '$1')  // wiki links
            .replace(/\[(.+?)\]\(.+?\)/g, '$1') // md links
            .replace(/`{1,3}[^`]*`{1,3}/g, '') // code
            .replace(/^\s*[-*+]\s+/gm, '')    // lists
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        index.add({ path, title, content });
        indexedPaths.add(path);
    }

    // ── Get all indexable file paths ───────────────────────────────────────────
    function getIndexablePaths() {
        if (!window.fileStructure) return [];
        return window.fileStructure
            .filter(i => i.type === 'blob' && /\.(md|markdown|txt|js|ts|py|css|html|json)$/i.test(i.path))
            .map(i => i.path);
    }


    // ── Background indexing ────────────────────────────────────────────────────
    async function startIndexing() {
        if (isIndexing) return;
        const paths = getIndexablePaths();
        if (!paths.length) return;

        isIndexing  = true;
        indexTotal  = paths.length;
        indexDone   = 0;

        updateProgressBar();

        // Process in batches
        for (let i = 0; i < paths.length; i += BATCH_SIZE) {
            const batch = paths.slice(i, i + BATCH_SIZE);

            await Promise.all(batch.map(async (path) => {
                if (indexedPaths.has(path)) { indexDone++; return; }

                try {
                    // 1. Try IDB cache first (free, instant)
                    const cached = await IDBCache.getCachedFile(path);
                    if (cached && cached.content) {
                        addToIndex(path, cached.content);
                        indexDone++;
                        updateProgressBar();
                        return;
                    }

                    // 2. Try in-memory fileCache (already decoded, also free)
                    if (window.fileCache && fileCache.has(path)) {
                        const fc = fileCache.get(path);
                        if (fc.raw) {
                            addToIndex(path, fc.raw);
                            indexDone++;
                            updateProgressBar();
                            return;
                        }
                    }

                    // 3. Fetch from GitHub API (costs rate limit)
                    const api = window.getGithubAPI ? getGithubAPI() : null;
                    if (!api) { indexDone++; return; }

                    const res = await fetch(
                        `${api}/contents/${encodeURIComponent(path)}`,
                        { headers: window.authHeaders ? authHeaders() : {} }
                    );
                    if (!res.ok) { indexDone++; return; }

                    const data = await res.json();
                    if (!data.content) { indexDone++; return; }

                    const raw = decodeURIComponent(escape(atob(data.content.replace(/\s/g, ''))));
                    addToIndex(path, raw);
                    indexDone++;
                    updateProgressBar();

                } catch {
                    indexDone++;
                }
            }));

            // Yield between batches to keep UI responsive
            if (i + BATCH_SIZE < paths.length) {
                await new Promise(r => setTimeout(r, BATCH_DELAY));
            }
        }

        isIndexing = false;
        updateProgressBar();
        updateStatusLabel();
        console.log(`[search] Indexed ${indexedPaths.size} files`);
    }


    // ── Progress bar ───────────────────────────────────────────────────────────
    function updateProgressBar() {
        const fill = document.getElementById('searchIndexBarFill');
        if (!fill) return;
        const pct = indexTotal > 0 ? Math.round((indexDone / indexTotal) * 100) : 0;
        fill.style.width = pct + '%';
    }

    function updateStatusLabel() {
        const el = document.getElementById('searchStatus');
        if (!el) return;
        if (isIndexing) {
            el.textContent = `Indexing ${indexDone}/${indexTotal}…`;
        } else if (indexedPaths.size > 0) {
            el.textContent = `${indexedPaths.size} files indexed`;
        } else {
            el.textContent = '';
        }
    }

    // ── Snippet extraction ─────────────────────────────────────────────────────
    function getSnippet(content, query, maxLen = 160) {
        if (!content) return '';
        const lower   = content.toLowerCase();
        const qLower  = query.toLowerCase().trim();
        const words   = qLower.split(/\s+/).filter(Boolean);

        let bestIdx = -1;
        for (const word of words) {
            const idx = lower.indexOf(word);
            if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) bestIdx = idx;
        }

        let start = bestIdx === -1 ? 0 : Math.max(0, bestIdx - 60);
        let snippet = content.slice(start, start + maxLen).replace(/\n/g, ' ');
        if (start > 0) snippet = '…' + snippet;
        if (start + maxLen < content.length) snippet += '…';

        // Highlight query words in snippet
        for (const word of words) {
            if (!word) continue;
            snippet = snippet.replace(
                new RegExp(escRe(word), 'gi'),
                m => `<mark>${escHtml(m)}</mark>`
            );
        }
        return snippet;
    }

    function highlightTitle(title, query) {
        const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
        let result = escHtml(title);
        for (const word of words) {
            result = result.replace(
                new RegExp(escRe(word), 'gi'),
                m => `<mark>${m}</mark>`
            );
        }
        return result;
    }

    function escHtml(s) {
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function escRe(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }


    // ── Search execution ───────────────────────────────────────────────────────
    function doSearch(query) {
        const results = document.getElementById('searchResults');
        if (!results) return;

        updateStatusLabel();

        if (!query.trim()) {
            results.innerHTML = '';
            currentResults = [];
            activeIdx = -1;
            return;
        }

        if (!index || indexedPaths.size === 0) {
            results.innerHTML = `<div class="search-empty">${isIndexing ? 'Indexing in progress…' : 'No files indexed yet. Open a vault first.'}</div>`;
            return;
        }

        // FlexSearch returns matches per field; merge and deduplicate
        const rawResults = index.search(query, { limit: 20, enrich: true });
        const seen  = new Map(); // path → best result

        for (const fieldResult of rawResults) {
            for (const item of fieldResult.result) {
                if (!seen.has(item.id)) {
                    seen.set(item.id, item.doc);
                }
            }
        }

        currentResults = [...seen.values()].slice(0, 12);
        activeIdx = currentResults.length > 0 ? 0 : -1;

        if (!currentResults.length) {
            results.innerHTML = `<div class="search-empty">No results for "<strong>${escHtml(query)}</strong>"</div>`;
            return;
        }

        results.innerHTML = currentResults.map((doc, i) => {
            const name    = doc.path.split('/').pop();
            const dir     = doc.path.includes('/')
                ? doc.path.substring(0, doc.path.lastIndexOf('/'))
                : '';
            const snippet = getSnippet(doc.content, query);
            return `
            <div class="search-result${i === 0 ? ' search-active' : ''}" data-idx="${i}">
                <div class="search-result-header">
                    <span class="search-result-name">${highlightTitle(name, query)}</span>
                    ${dir ? `<span class="search-result-path">${escHtml(dir)}</span>` : ''}
                </div>
                ${snippet ? `<div class="search-result-snippet">${snippet}</div>` : ''}
            </div>`;
        }).join('');

        // Attach click handlers
        results.querySelectorAll('.search-result').forEach(el => {
            el.addEventListener('click', () => openResult(parseInt(el.dataset.idx, 10)));
            el.addEventListener('mouseenter', () => {
                activeIdx = parseInt(el.dataset.idx, 10);
                syncActive();
            });
        });
    }

    function openResult(idx) {
        const doc = currentResults[idx];
        if (!doc) return;
        close();
        if (window.openFileInTab) openFileInTab(doc.path, false);
    }

    function syncActive() {
        document.querySelectorAll('#searchResults .search-result').forEach((el, i) => {
            el.classList.toggle('search-active', parseInt(el.dataset.idx, 10) === activeIdx);
        });
    }


    // ── Open / close overlay ───────────────────────────────────────────────────
    function open() {
        // Ensure UI exists (idempotent)
        injectUI();

        // Ensure index exists (FlexSearch may have loaded after init)
        if (!index && typeof FlexSearch !== 'undefined') buildIndex();

        const overlay = document.getElementById('searchOverlay');
        const input   = document.getElementById('searchInput');
        if (!overlay || !input) return;

        overlay.classList.remove('hidden');
        input.value = '';
        input.focus();
        searchActive = true;

        doSearch('');
        updateStatusLabel();

        // Kick off indexing if not yet started (or if fileStructure changed)
        const paths = getIndexablePaths();
        if (!isIndexing && indexedPaths.size < paths.length) {
            startIndexing();
        }
    }

    function close() {
        const overlay = document.getElementById('searchOverlay');
        if (overlay) overlay.classList.add('hidden');
        searchActive = false;
    }

    // ── HTML injection ─────────────────────────────────────────────────────────
    function injectUI() {
        if (document.getElementById('searchOverlay')) return; // already exists

        const overlay = document.createElement('div');
        overlay.id = 'searchOverlay';
        overlay.className = 'hidden';
        overlay.innerHTML = `
        <div id="searchDialog">
            <div id="searchInputWrap">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input id="searchInput" type="text" placeholder="Search all notes…" autocomplete="off" spellcheck="false">
                <span id="searchStatus"></span>
            </div>
            <div id="searchIndexBar"><div id="searchIndexBarFill"></div></div>
            <div id="searchResults"></div>
            <div id="searchFooter">
                <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
                <span><kbd>Enter</kbd> open</span>
                <span><kbd>Esc</kbd> close</span>
            </div>
        </div>`;

        document.body.appendChild(overlay);

        // Backdrop click → close
        overlay.addEventListener('click', e => {
            if (e.target === overlay) close();
        });

        // Input handler
        const input = document.getElementById('searchInput');
        input.addEventListener('input', () => {
            clearTimeout(_inputDebounce);
            _inputDebounce = setTimeout(() => doSearch(input.value.trim()), 120);
        });

        // Keyboard navigation
        input.addEventListener('keydown', e => {
            if (e.key === 'Escape') { close(); return; }
            if (e.key === 'Enter') {
                e.preventDefault();
                openResult(activeIdx >= 0 ? activeIdx : 0);
                return;
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                activeIdx = Math.min(activeIdx + 1, currentResults.length - 1);
                syncActive();
                document.querySelector('#searchResults .search-active')?.scrollIntoView({ block: 'nearest' });
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                activeIdx = Math.max(activeIdx - 1, 0);
                syncActive();
                document.querySelector('#searchResults .search-active')?.scrollIntoView({ block: 'nearest' });
                return;
            }
        });
    }


    // ── Re-index when vault changes ────────────────────────────────────────────
    function onVaultChanged() {
        buildIndex();
        if (window.fileStructure && fileStructure.length > 0) {
            // Start indexing with a small delay so the tree renders first
            setTimeout(startIndexing, 1500);
        }
    }

    // ── Global keyboard shortcut ───────────────────────────────────────────────
    document.addEventListener('keydown', e => {
        // Ctrl+Shift+F — case-insensitive, works on all keyboard layouts
        const key = e.key ? e.key.toLowerCase() : '';
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'f') {
            e.preventDefault();
            e.stopPropagation();
            const overlay = document.getElementById('searchOverlay');
            if (!overlay || overlay.classList.contains('hidden')) {
                open();
            } else {
                close();
            }
            return;
        }
        // Escape closes even when input not focused
        if (e.key === 'Escape' && searchActive) {
            e.preventDefault();
            close();
        }
    }, true); // capture=true → runs before editor/CM intercept

    // ── Init ───────────────────────────────────────────────────────────────────
    function init() {
        // Always inject UI so Ctrl+Shift+F works even before FlexSearch loads
        injectUI();

        if (typeof FlexSearch === 'undefined') {
            console.warn('[search] FlexSearch not loaded yet — will retry in 2s');
            // Retry once after 2s in case CDN was slow
            setTimeout(() => {
                if (typeof FlexSearch !== 'undefined') {
                    buildIndex();
                    console.log('[search] FlexSearch loaded on retry ✓');
                    // Auto-start indexing if vault is ready
                    if (window.fileStructure && fileStructure.length > 0) {
                        setTimeout(startIndexing, 500);
                    }
                } else {
                    console.error('[search] FlexSearch failed to load — search disabled');
                }
            }, 2000);
            return;
        }

        buildIndex();
        injectUI();

        // Listen for vault/repo changes
        if (window.onStateChange) {
            onStateChange('fileStructure', () => onVaultChanged());
        }

        // If fileStructure is already populated (e.g. page reload with cached state),
        // start indexing immediately
        if (window.fileStructure && fileStructure.length > 0) {
            setTimeout(startIndexing, 2000);
        }

        console.log('[search] Full-text search ready (Ctrl+Shift+F)');
    }

    // Public API
    return { init, open, close, reindex: onVaultChanged };

})(); // end LeafSearch IIFE

// ── Bootstrap ──────────────────────────────────────────────────────────────────
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => LeafSearch.init());
} else {
    LeafSearch.init();
}

window.LeafSearch = LeafSearch;
