// ═══════════════════════════════════════════════════════════════════════════════
// QUICK-ACCESS.JS — everyday-comfort layer on top of the core modules
//   • "Today" button + Alt+T  → opens / creates the daily note in one action
//   • Auto-expand the file tree down to the open file (and to today's note)
//   • Pinned + Recent strip above the tree (per repository)
//   • Working start screen instead of the "Select a file" stub
//   • Restore open tabs after reload, Ctrl+Shift+T reopens a closed tab
//   • Resizable sidebar (drag the edge, double-click resets), Ctrl+\ toggles it
//
// Loaded after sandbox.js. Wraps a few globals instead of editing their files
// (same pattern as sandbox.js wrapping loadFile).
// Depends on: state.js, filetree.js, tabs.js, github.js, ui.js
// ═══════════════════════════════════════════════════════════════════════════════

(function () {
    'use strict';

    const RECENT_STORED = 12;   // how many recent paths we remember
    const RECENT_SHOWN  = 5;    // how many we show in the sidebar strip
    const START_SHOWN   = 6;    // how many we show on the start screen
    const SIDEBAR_MIN   = 180;
    const SIDEBAR_MAX   = 520;
    const SIDEBAR_DEF   = 252;

    // ── Small helpers ─────────────────────────────────────────────────────────

    const isAnon  = () => !!(window.currentUser && window.currentUser.isAnonymous);
    const repoKey = () => isAnon()
        ? 'sandbox'
        : ((typeof getActiveRepo === 'function' && getActiveRepo()) || 'none');

    const KEY = {
        recent: () => 'leaf_recent:' + repoKey(),
        pinned: () => 'leaf_pinned:' + repoKey(),
        tabs:   () => 'leaf_tabs:'   + repoKey(),
    };

    function lsGet(key, fallback) {
        try {
            const v = JSON.parse(localStorage.getItem(key));
            return v == null ? fallback : v;
        } catch { return fallback; }
    }
    function lsSet(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
    }

    const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = s => String(s).replace(/[&<>"']/g, c => ESC_MAP[c]);

    const exists = path => fileStructure.some(i => i.type === 'blob' && i.path === path);

    function stripName(path) {
        return path.split('/').pop().replace(/\.(md|markdown)$/i, '');
    }

    // ── Icons ─────────────────────────────────────────────────────────────────

    function svg(d, size = 14) {
        return `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="${size}" height="${size}"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${d}"/></svg>`;
    }
    const ICON = {
        cal:  svg('M8 7V3m8 4V3M5 11h14M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z'),
        plus: svg('M12 4v16m8-8H4'),
        check: svg('M9 12l2 2 4-4M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z'),
        pin:  svg('M12 17v5M9 3h6l-1 7 3 3v2H7v-2l3-3-1-7z', 12),
        chev: svg('M9 5l7 7-7 7', 10),
    };

    // ── Recent / Pinned storage ───────────────────────────────────────────────

    const getRecent = () => lsGet(KEY.recent(), []);
    const getPinned = () => lsGet(KEY.pinned(), []);
    const isPinned  = path => getPinned().includes(path);

    function addRecent(path) {
        if (!path || path === '__graph__') return;
        const list = getRecent();
        // Already visible near the top → keep the order stable (no jumping list)
        if (list.slice(0, RECENT_SHOWN).includes(path)) return;
        const next = [path, ...list.filter(p => p !== path)].slice(0, RECENT_STORED);
        lsSet(KEY.recent(), next);
    }

    function togglePin(path) {
        const pinned = getPinned();
        const next = pinned.includes(path) ? pinned.filter(p => p !== path) : [...pinned, path];
        lsSet(KEY.pinned(), next);
        refreshStrip();
        refreshStartScreen();
    }

    /** Pinned first, then recent, unique, only files that still exist. */
    function visibleLists() {
        const known = fileStructure.length > 0;       // don't hide everything while the repo is loading
        const keep  = p => !known || exists(p);
        const pinned = getPinned().filter(keep);
        const recent = getRecent().filter(p => keep(p) && !pinned.includes(p));
        return { pinned, recent };
    }

    // ── Daily note ────────────────────────────────────────────────────────────

    /** Top-level folder that holds daily notes ("01 - Daily"), or the default. */
    function dailyRoot() {
        const tops = fileStructure.filter(i => i.type === 'tree' && !i.path.includes('/') && /daily/i.test(i.path));
        const numbered = tops.find(i => /^\d/.test(i.path));
        return (numbered || tops[0] || { path: '01 - Daily' }).path;
    }

    /** 01 - Daily/2026/12.2026/12_11_2026.md */
    function todayPath(d = new Date()) {
        const pad = n => String(n).padStart(2, '0');
        const y = d.getFullYear(), m = pad(d.getMonth() + 1), day = pad(d.getDate());
        return `${dailyRoot()}/${y}/${m}.${y}/${m}_${day}_${y}.md`;
    }

    function sandboxCreate(path, content) {
        const FS = 'leaf_sandbox_files';
        let files = [];
        try { files = JSON.parse(localStorage.getItem(FS) || '[]'); } catch {}
        const parts = path.split('/');
        for (let i = 1; i < parts.length; i++) {
            const folder = parts.slice(0, i).join('/');
            if (!files.some(f => f.path === folder)) files.push({ path: folder, type: 'tree', sha: 'sandbox' });
        }
        files.push({ path, type: 'blob', sha: 'sandbox' });
        localStorage.setItem(FS, JSON.stringify(files));
        localStorage.setItem('leaf_sandbox_cnt_' + path, content);
        setState('fileStructure', files);
        renderFileTree();
    }

    const plannerOpen = () => !!document.getElementById('plannerOverlay')?.classList.contains('open');

    function togglePlanner() {
        if (!window.Planner) return;
        if (plannerOpen()) window.Planner.close();
        else window.Planner.open();
    }

    /** Planner is the home screen: open it on launch. A reload keeps it closed if you closed it. */
    function initPlannerHome() {
        const overlay = document.getElementById('plannerOverlay');
        if (!overlay) return;
        const KEEP = 'leaf_planner_open';
        const wanted = sessionStorage.getItem(KEEP) !== '0';
        let touched = false;

        new MutationObserver(() => {
            touched = true;
            sessionStorage.setItem(KEEP, plannerOpen() ? '1' : '0');
        }).observe(overlay, { attributes: true, attributeFilter: ['class'] });

        if (!wanted) return;
        let tries = 0;
        const timer = setInterval(() => {
            const ready = window.Planner && (window.currentActiveVault || isAnon());
            if (touched || ++tries > 100) clearInterval(timer);
            else if (ready) { clearInterval(timer); window.Planner.open(); }
        }, 200);
    }

    async function openToday() {
        if (plannerOpen()) window.Planner.close();
        if (!isAnon() && !window.currentActiveVault) {
            showToast('Add a repository first 📁', 'error');
            if (typeof openVaultModal === 'function') openVaultModal();
            return;
        }
        if (window.isLoading) { showToast('Repository is still loading…', 'error'); return; }

        const path = todayPath();
        if (exists(path)) { openPath(path); return; }

        const body = `# ${stripName(path)}\n\n`;
        if (isAnon()) {
            sandboxCreate(path, body);
            reveal(path);
            openFileInTab(path);
            return;
        }
        // createGitHubFile reloads the repo and opens the new file by itself
        await createGitHubFile(path, body);
        if (exists(path)) reveal(path);
    }

    function newNote() {
        document.getElementById('newFileBtn')?.click();
    }

    // ── Tree: reveal / auto-expand ────────────────────────────────────────────

    /** Expand every ancestor folder of `path` and highlight it. */
    function reveal(path) {
        if (!path || path === '__graph__') return;
        const parts = path.split('/');
        let changed = false;
        for (let i = 1; i < parts.length; i++) {
            const folder = parts.slice(0, i).join('/');
            if (collapsedFolders.has(folder)) { collapsedFolders.delete(folder); changed = true; }
        }
        if (changed) {
            notifyState('collapsedFolders');
            if (!window.isLoading) renderFileTree();   // while loading, loadRepository renders at its end
            if (typeof window.saveCollapsedState === 'function') {
                Promise.resolve(window.saveCollapsedState()).catch(() => {});
            }
        }
        if (typeof syncTreeHighlight === 'function') syncTreeHighlight(path);
    }

    /** Once per repo: open the chain down to today, fold the rest of the daily archive. */
    function focusDailyTree() {
        const root = dailyRoot();
        if (!fileStructure.some(i => i.type === 'tree' && i.path === root)) return;

        const keep  = new Set();
        const parts = todayPath().split('/');
        for (let i = 1; i < parts.length; i++) keep.add(parts.slice(0, i).join('/'));

        let changed = false;
        fileStructure.forEach(i => {
            if (i.type !== 'tree' || !i.path.startsWith(root + '/')) return;
            if (!keep.has(i.path) && !collapsedFolders.has(i.path)) { collapsedFolders.add(i.path); changed = true; }
        });
        keep.forEach(p => {
            if (collapsedFolders.has(p)) { collapsedFolders.delete(p); changed = true; }
        });
        if (changed) { notifyState('collapsedFolders'); renderFileTree(); }
    }

    // ── Tabs: persist / restore / reopen ──────────────────────────────────────

    let tabsReady = false;       // don't save until the first restore attempt is done
    const closedPaths = [];

    function saveTabs() {
        if (!tabsReady) return;
        const paths  = tabs.filter(t => t.path && t.path !== '__graph__').map(t => t.path);
        const active = tabs.find(t => t.id === activeTabId);
        lsSet(KEY.tabs(), { paths, active: active ? active.path : null });
    }

    function restoreTabs() {
        const saved = lsGet(KEY.tabs(), null);
        if (!saved || !Array.isArray(saved.paths) || !saved.paths.length) return;
        // Only restore into a pristine session: a single empty tab, nothing open yet
        if (tabs.length !== 1 || tabs[0].path || currentFile) return;

        const paths = saved.paths.filter(exists);
        if (!paths.length) return;

        const restored = paths.map(p => ({ id: genTabId(), path: p, scrollTop: 0 }));
        const active   = restored.find(t => t.path === saved.active) || restored[restored.length - 1];
        setState('tabs', restored);
        setState('activeTabId', active.id);
        renderTabBar();
        loadFile(active.path);
    }

    function reopenClosedTab() {
        while (closedPaths.length) {
            const path = closedPaths.pop();
            if (exists(path)) { openFileInTab(path, true); return; }
        }
        showToast('No closed tabs to reopen', 'error');
    }

    // ── Opening files from the strip / start screen ───────────────────────────

    function openPath(path, newTab = false) {
        if (!exists(path)) {
            showToast('File no longer exists', 'error');
            lsSet(KEY.recent(), getRecent().filter(p => p !== path));
            lsSet(KEY.pinned(), getPinned().filter(p => p !== path));
            refreshStrip();
            refreshStartScreen();
            return;
        }
        openFileInTab(path, newTab);
        reveal(path);
    }

    // ── Sidebar strip (Today / Pinned / Recent) ───────────────────────────────

    function itemHTML(path) {
        const name   = stripName(path);
        const dir    = path.split('/').slice(0, -1).pop() || '';
        const pinned = isPinned(path);
        return `
            <div class="qs-item${path === window.currentFile ? ' active' : ''}" data-qs-open="${esc(path)}" title="${esc(path)}">
                <span class="qs-name">${esc(name)}</span>
                ${dir ? `<span class="qs-dir">${esc(dir)}</span>` : ''}
                <button class="qs-pin${pinned ? ' on' : ''}" data-qs-pin="${esc(path)}" title="${pinned ? 'Unpin' : 'Pin to top'}">${ICON.pin}</button>
            </div>`;
    }

    function buildStrip() {
        const strip = document.createElement('div');
        strip.className = 'qs hidden';
        strip.id = 'quickStrip';
        const tree = document.getElementById('fileTree');
        if (!tree || !tree.parentNode) return;
        tree.parentNode.insertBefore(strip, tree);
    }

    function refreshStrip() {
        const el = document.getElementById('quickStrip');
        if (!el) return;

        const usable = !!(window.currentActiveVault || isAnon());
        el.classList.toggle('hidden', !usable);
        if (!usable) return;

        const { pinned, recent } = visibleLists();
        const recentCollapsed = localStorage.getItem('leaf_qs_recent_collapsed') === 'true';
        const shownRecent = recent.slice(0, RECENT_SHOWN);

        el.innerHTML = `
            <div class="qs-actions">
                <button class="qs-today" data-qs-act="planner" title="Planner (Alt+P)">
                    ${ICON.check}<span>Planner</span>
                </button>
                <button class="qs-today secondary" data-qs-act="today" title="Open or create today's note (Alt+T)">
                    ${ICON.cal}<span>Today</span>
                </button>
                <button class="qs-add" data-qs-act="new" title="New note">${ICON.plus}</button>
            </div>
            ${pinned.length ? `
                <div class="qs-label">Pinned</div>
                <div class="qs-list">${pinned.map(itemHTML).join('')}</div>` : ''}
            ${shownRecent.length ? `
                <div class="qs-label qs-label-toggle${recentCollapsed ? ' collapsed' : ''}" data-qs-act="toggle-recent">
                    ${ICON.chev}<span>Recent</span>
                </div>
                ${recentCollapsed ? '' : `<div class="qs-list">${shownRecent.map(itemHTML).join('')}</div>`}` : ''}
        `;
    }

    // ── Start screen ──────────────────────────────────────────────────────────

    function startScreen() {
        const { pinned, recent } = visibleLists();
        const list = [...pinned, ...recent].slice(0, START_SHOWN);
        const dateLabel = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
        const todayExists = exists(todayPath());

        return `
        <div class="qs-start-wrap fade-in">
            <div class="qs-start">
                <div class="qs-start-date">${esc(dateLabel)}</div>
                <div class="qs-start-actions">
                    <button class="qs-start-btn primary" data-qs-act="planner">
                        ${ICON.check}<span>Planner</span><kbd>Alt+P</kbd>
                    </button>
                    <button class="qs-start-btn" data-qs-act="today">
                        ${ICON.cal}<span>${todayExists ? "Today's note" : "Create today's note"}</span>
                    </button>
                    <button class="qs-start-btn" data-qs-act="new">${ICON.plus}<span>New note</span></button>
                </div>
                ${list.length ? `
                    <div class="qs-start-label">Continue where you left off</div>
                    <div class="qs-start-list">
                        ${list.map(p => `
                            <div class="qs-start-item" data-qs-open="${esc(p)}" title="${esc(p)}">
                                <span class="qs-name">${esc(stripName(p))}</span>
                                <span class="qs-dir">${esc(p.split('/').slice(0, -1).join(' / '))}</span>
                            </div>`).join('')}
                    </div>` : ''}
                <div class="qs-start-keys">
                    <span><kbd>Ctrl+K</kbd> Search</span>
                    <span><kbd>Alt+P</kbd> Planner</span>
                    <span><kbd>Alt+T</kbd> Today</span>
                    <span><kbd>Ctrl+T</kbd> New tab</span>
                    <span><kbd>Ctrl+\\</kbd> Sidebar</span>
                    <span><kbd>Ctrl+Shift+T</kbd> Reopen tab</span>
                </div>
            </div>
        </div>`;
    }

    /** Re-render the start screen if it is what's currently on screen. */
    function refreshStartScreen() {
        const ca = document.getElementById('contentArea');
        if (ca && ca.querySelector('.qs-start')) ca.innerHTML = startScreen();
    }

    // ── Wrappers around core functions ────────────────────────────────────────

    let autoDoneFor  = null;
    let inAfterRender = false;

    function afterRender() {
        if (inAfterRender) return;
        if (!fileStructure.length) { refreshStrip(); return; }

        const rk = repoKey();
        if (autoDoneFor !== rk) {
            autoDoneFor   = rk;
            inAfterRender = true;
            try {
                focusDailyTree();
                restoreTabs();
            } finally {
                inAfterRender = false;
                tabsReady = true;
                saveTabs();
            }
        }
        refreshStrip();
        refreshStartScreen();
    }

    function installWrappers() {
        const _render = window.renderFileTree;
        if (typeof _render === 'function') {
            window.renderFileTree = function () {
                const r = _render.apply(this, arguments);
                try { afterRender(); } catch (e) { console.error('[quick-access]', e); }
                return r;
            };
        }

        const _renderTabs = window.renderTabBar;
        if (typeof _renderTabs === 'function') {
            window.renderTabBar = function () {
                const r = _renderTabs.apply(this, arguments);
                try { saveTabs(); } catch (e) { console.error('[quick-access]', e); }
                return r;
            };
        }

        const _close = window.closeTab;
        if (typeof _close === 'function') {
            window.closeTab = function (tabId) {
                const t = tabs.find(x => x.id === tabId);
                if (t && t.path && t.path !== '__graph__') closedPaths.push(t.path);
                return _close.apply(this, arguments);
            };
        }

        // Right-click menu: add "Pin to top / Unpin" right under "Open in new tab"
        const _ctx = window.showContextMenu;
        if (typeof _ctx === 'function') {
            window.showContextMenu = function (e, path, kind) {
                const r = _ctx.apply(this, arguments);
                if (kind === 'file') {
                    const menu = document.getElementById('ctxMenu');
                    if (menu) {
                        const btn = document.createElement('button');
                        btn.className = 'ctx-item';
                        btn.innerHTML = `<span class="ctx-icon">${ICON.pin}</span><span>${isPinned(path) ? 'Unpin' : 'Pin to top'}</span>`;
                        btn.addEventListener('click', () => {
                            if (typeof removeContextMenu === 'function') removeContextMenu();
                            togglePin(path);
                        });
                        const first = menu.firstElementChild;
                        if (first) first.after(btn); else menu.prepend(btn);
                    }
                }
                return r;
            };
        }
    }

    // ── Sidebar resize ────────────────────────────────────────────────────────

    function initSidebarResize() {
        const sidebar = document.getElementById('sidebar');
        if (!sidebar) return;
        const root = document.documentElement;

        const saved = parseInt(localStorage.getItem('leaf_sidebar_w'), 10);
        if (saved >= SIDEBAR_MIN && saved <= SIDEBAR_MAX) root.style.setProperty('--sidebar-w', saved + 'px');

        const handle = document.createElement('div');
        handle.className = 'qs-resize';
        handle.title = 'Drag to resize · double-click to reset';
        sidebar.appendChild(handle);

        let dragging = false;

        handle.addEventListener('mousedown', e => {
            if (window.innerWidth <= 768) return;
            dragging = true;
            document.body.classList.add('qs-resizing');
            e.preventDefault();
        });
        document.addEventListener('mousemove', e => {
            if (!dragging) return;
            const left = sidebar.getBoundingClientRect().left;
            const w = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.round(e.clientX - left)));
            root.style.setProperty('--sidebar-w', w + 'px');
        });
        document.addEventListener('mouseup', () => {
            if (!dragging) return;
            dragging = false;
            document.body.classList.remove('qs-resizing');
            const w = parseInt(getComputedStyle(root).getPropertyValue('--sidebar-w'), 10);
            if (w) localStorage.setItem('leaf_sidebar_w', String(w));
            window.leInstance?.refresh?.();
        });
        handle.addEventListener('dblclick', () => {
            root.style.setProperty('--sidebar-w', SIDEBAR_DEF + 'px');
            localStorage.removeItem('leaf_sidebar_w');
            window.leInstance?.refresh?.();
        });
    }

    // ── Events ────────────────────────────────────────────────────────────────

    function onClick(e) {
        const pin = e.target.closest('[data-qs-pin]');
        if (pin) { e.stopPropagation(); togglePin(pin.dataset.qsPin); return; }

        const open = e.target.closest('[data-qs-open]');
        if (open) { openPath(open.dataset.qsOpen, e.ctrlKey || e.metaKey); return; }

        const act = e.target.closest('[data-qs-act]');
        if (!act) return;
        switch (act.dataset.qsAct) {
            case 'planner': window.Planner?.open(); break;
            case 'today': openToday(); break;
            case 'new':   newNote();   break;
            case 'toggle-recent': {
                const next = localStorage.getItem('leaf_qs_recent_collapsed') !== 'true';
                localStorage.setItem('leaf_qs_recent_collapsed', String(next));
                refreshStrip();
                break;
            }
        }
    }

    function onMouseDown(e) {
        if (e.button !== 1) return;                        // middle click → new tab
        const open = e.target.closest('[data-qs-open]');
        if (!open) return;
        e.preventDefault();
        openPath(open.dataset.qsOpen, true);
    }

    function onKeyDown(e) {
        const mod = e.ctrlKey || e.metaKey;
        // Alt+T — Today (e.code so it also works on the Russian layout)
        if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyT') {
            e.preventDefault();
            openToday();
            return;
        }
        // Alt+P — Planner, open / close
        if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyP') {
            e.preventDefault();
            togglePlanner();
            return;
        }
        // Ctrl+\ — toggle sidebar
        if (mod && !e.altKey && !e.shiftKey && e.code === 'Backslash') {
            e.preventDefault();
            if (typeof toggleSidebar === 'function') toggleSidebar();
            return;
        }
        // Ctrl+Shift+T — reopen last closed tab (browsers may reserve this combo)
        if (mod && e.shiftKey && !e.altKey && e.code === 'KeyT') {
            e.preventDefault();
            reopenClosedTab();
        }
    }

    // ── Init ──────────────────────────────────────────────────────────────────

    function init() {
        buildStrip();
        installWrappers();
        initSidebarResize();

        document.addEventListener('click', onClick);
        document.addEventListener('mousedown', onMouseDown);
        document.addEventListener('keydown', onKeyDown);

        // Every opened file: remember it and make sure the tree shows it
        onStateChange('currentFile', path => {
            if (!path) return;
            addRecent(path);
            reveal(path);
            refreshStrip();
        });

        refreshStrip();
        initPlannerHome();
    }

    window.LeafQuick = {
        today: openToday,
        newNote,
        open: openPath,
        reveal,
        togglePin,
        isPinned,
        startScreen,
        refresh: () => { refreshStrip(); refreshStartScreen(); },
    };

    init();
    console.log('⚡ Quick access loaded');
})();
