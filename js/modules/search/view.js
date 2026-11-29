// ═══════════════════════════════════════════════════════════════════════════════
// search/view.js — the Ctrl+Shift+F overlay. Talks to engine + indexer only.
// host: { openFile(path) }
// ═══════════════════════════════════════════════════════════════════════════════

import { escHtml, markUp, snippet } from './engine.js';

const $ = id => document.getElementById(id);

export function createView(host, engine, indexer) {
    let active = false;
    let activeIdx = -1;
    let results = [];
    let debounce = 0;

    // ── Status / progress ──────────────────────────────────────────────────
    function renderStatus() {
        const fill = $('searchIndexBarFill');
        if (fill) fill.style.width = (indexer.total ? Math.round(indexer.done / indexer.total * 100) : 0) + '%';
        const el = $('searchStatus');
        if (!el) return;
        el.textContent = indexer.running ? `Indexing ${indexer.done}/${indexer.total}…`
            : engine.size ? `${engine.size} files indexed` : '';
    }
    indexer.subscribe(renderStatus);

    // ── Results ────────────────────────────────────────────────────────────
    const syncActive = () => document.querySelectorAll('#searchResults .search-result')
        .forEach(el => el.classList.toggle('search-active', +el.dataset.idx === activeIdx));

    function run(query) {
        const box = $('searchResults');
        if (!box) return;
        renderStatus();

        if (!query.trim()) { box.innerHTML = ''; results = []; activeIdx = -1; return; }

        if (!engine.ready) {
            box.innerHTML = '<div class="search-empty">Search engine is not loaded (check the connection and reload).</div>';
            return;
        }
        if (!engine.size) {
            box.innerHTML = `<div class="search-empty">${indexer.running ? 'Indexing in progress…' : 'No files indexed yet. Open a vault first.'}</div>`;
            return;
        }

        results = engine.search(query, 12);
        activeIdx = results.length ? 0 : -1;
        if (!results.length) {
            box.innerHTML = `<div class="search-empty">No results for "<strong>${escHtml(query)}</strong>"</div>`;
            return;
        }

        box.innerHTML = results.map((doc, i) => {
            const slash = doc.path.lastIndexOf('/');
            const name = doc.path.slice(slash + 1);
            const dir = slash > -1 ? doc.path.slice(0, slash) : '';
            const snip = snippet(doc.content, query);
            return `<div class="search-result${i === 0 ? ' search-active' : ''}" data-idx="${i}">
                <div class="search-result-header">
                    <span class="search-result-name">${markUp(name, query)}</span>
                    ${dir ? `<span class="search-result-path">${escHtml(dir)}</span>` : ''}
                </div>
                ${snip ? `<div class="search-result-snippet">${snip}</div>` : ''}
            </div>`;
        }).join('');

        box.querySelectorAll('.search-result').forEach(el => {
            el.addEventListener('click', () => openResult(+el.dataset.idx));
            el.addEventListener('mouseenter', () => { activeIdx = +el.dataset.idx; syncActive(); });
        });
    }

    function openResult(idx) {
        const doc = results[idx];
        if (!doc) return;
        close();
        host.openFile(doc.path);
    }

    // ── Overlay ────────────────────────────────────────────────────────────
    function inject() {
        if ($('searchOverlay')) return;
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
        overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

        const input = $('searchInput');
        input.addEventListener('input', () => {
            clearTimeout(debounce);
            debounce = setTimeout(() => run(input.value.trim()), 120);
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Escape') { close(); return; }
            if (e.key === 'Enter') { e.preventDefault(); openResult(activeIdx >= 0 ? activeIdx : 0); return; }
            const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
            if (!dir) return;
            e.preventDefault();
            activeIdx = Math.max(0, Math.min(activeIdx + dir, results.length - 1));
            syncActive();
            document.querySelector('#searchResults .search-active')?.scrollIntoView({ block: 'nearest' });
        });
    }

    function open() {
        inject();
        const overlay = $('searchOverlay'), input = $('searchInput');
        overlay.classList.remove('hidden');
        input.value = '';
        input.focus();
        active = true;
        run('');
        if (!indexer.running && indexer.incomplete) indexer.start();
    }

    function close() {
        $('searchOverlay')?.classList.add('hidden');
        active = false;
    }

    const isOpen = () => active;

    function init() {
        inject();
        // capture phase: runs before the editor intercepts the shortcut
        document.addEventListener('keydown', e => {
            const key = e.key ? e.key.toLowerCase() : '';
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'f') {
                e.preventDefault(); e.stopPropagation();
                isOpen() ? close() : open();
            } else if (e.key === 'Escape' && isOpen()) {
                e.preventDefault(); close();
            }
        }, true);
    }

    return { init, open, close };
}
