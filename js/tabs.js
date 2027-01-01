// ═══════════════════════════════════════════════════════════════════════════════
// TABS.JS — Tab bar: create, switch, close, render
// Depends on: state.js (tabs, activeTabId, currentFile, isEditMode)
//             github.js (loadFile), editor.js (cancelEdit), renderer.js (setEditButtons)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Helpers ───────────────────────────────────────────────────────────────────

function genTabId() {
    return 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
}

// ── Init ──────────────────────────────────────────────────────────────────────

/** Called once on DOMContentLoaded to create the initial empty tab. */
function initTabs() {
    setState('tabs', []);
    setState('activeTabId', null);
    const id = genTabId();
    tabs.push({ id, path: null, scrollTop: 0 });
    notifyState('tabs');
    setState('activeTabId', id);
    renderTabBar();
}

// ── Create / Open ─────────────────────────────────────────────────────────────

function createNewTab() {
    const id = genTabId();
    tabs.push({ id, path: null, scrollTop: 0 });
    notifyState('tabs');
    setState('activeTabId', id);
    renderTabBar();
    showEmptyTab();
}

/**
 * Open a file path in a tab.
 * @param {string}  path    — file path to open
 * @param {boolean} newTab  — true to force a new tab (Ctrl+click / middle-click)
 */
function openFileInTab(path, newTab = false) {
    if (!path) { switchTab(tabs[0].id); return; }

    // Persist draft of the current file before navigating away
    if (currentFile && typeof AS !== 'undefined' && typeof leGetContent === 'function') {
        const content = leGetContent();
        if (content !== null) AS.save(currentFile, content);
    }

    if (isEditMode) cancelEdit();

    // If the current active tab is a graph tab, always open files in a new tab
    if (!newTab) {
        const activeTab = tabs.find(t => t.id === activeTabId);
        if (activeTab && activeTab.path === '__graph__') newTab = true;
    }

    if (newTab) {
        const id = genTabId();
        tabs.push({ id, path, scrollTop: 0 });
        notifyState('tabs');
        setState('activeTabId', id);
    } else {
        if (tabs.length === 0) {
            const id = genTabId();
            tabs.push({ id, path, scrollTop: 0 });
            notifyState('tabs');
            setState('activeTabId', id);
        } else {
            const active = tabs.find(t => t.id === activeTabId);
            if (active) { active.path = path; notifyState('tabs'); }
        }
    }

    renderTabBar();
    loadFile(path);
    // syncTreeHighlight is called inside displayContent
}

// ── Switch / Close ────────────────────────────────────────────────────────────

function switchTab(tabId) {
    // Persist draft before switching
    if (currentFile && typeof AS !== 'undefined' && typeof leGetContent === 'function') {
        const content = leGetContent();
        if (content !== null) AS.save(currentFile, content);
    }

    // Stop graph simulation when leaving a graph tab
    const leavingTab = tabs.find(t => t.id === activeTabId);
    if (leavingTab && leavingTab.path === '__graph__') {
        if (typeof graphSimulation !== 'undefined' && graphSimulation) {
            graphSimulation.stop();
        }
    }

    // Remember scroll position of the tab we're leaving
    if (activeTabId) {
        const body = document.querySelector('.content-body');
        const cur  = tabs.find(t => t.id === activeTabId);
        if (cur && body) cur.scrollTop = body.scrollTop;
    }

    setState('activeTabId', tabId);
    renderTabBar();

    const tab = tabs.find(t => t.id === tabId);
    if (tab && tab.path === '__graph__') {
        // Restore graph view
        if (typeof showGraphInTab === 'function') showGraphInTab();
    } else if (tab && tab.path) {
        loadFile(tab.path);
    } else {
        showEmptyTab();
        document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
    }
}

function closeTab(tabId) {
    const idx = tabs.findIndex(t => t.id === tabId);
    if (idx === -1 || tabs[idx].home) return;
    tabs.splice(idx, 1);
    notifyState('tabs');

    if (tabs.length === 0) { createNewTab(); return; }

    if (activeTabId === tabId) {
        switchTab(tabs[Math.min(idx, tabs.length - 1)].id);
    } else {
        renderTabBar();
    }
}

// ── Render ────────────────────────────────────────────────────────────────────

function keepHome() {
    let home = tabs.find(t => t.home);
    if (!home) {
        home = tabs.find(t => !t.path) || { id: genTabId(), path: null, scrollTop: 0 };
        home.home = true;
    }
    if (tabs[0] !== home) {
        const i = tabs.indexOf(home);
        if (i > 0) tabs.splice(i, 1);
        tabs.unshift(home);
    }
    if (!home.path) return;
    const path = home.path;
    home.path = null;
    let tab = tabs.find(t => t.path === path);
    if (!tab) {
        tab = { id: genTabId(), path, scrollTop: 0 };
        tabs.push(tab);
    }
    if (activeTabId === home.id) setState('activeTabId', tab.id);
    notifyState('tabs');
}

const shownTabs = new Set();
let shownActive = null;

function revealContent() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    document.getElementById('contentArea')?.animate(
        [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

function dismissTab(el) {
    const tab = tabs.find(t => t.id === el.dataset.tab);
    if (!tab || tab.home || el.classList.contains('out')) return;
    el.classList.add('out');
    setTimeout(() => closeTab(tab.id), 160);
}

function renderTabBar() {
    const list = document.getElementById('tabList');
    if (!list) return;
    keepHome();

    const addBtn = document.getElementById('tabNewBtn');

    list.innerHTML = tabs.map(tab => {
        let name;
        if (tab.path === '__graph__') {
            name = '⬡ Graph';
        } else {
            name = tab.path
                ? tab.path.split('/').pop().replace(/\.(md|markdown)$/i, '')
                : tab.home ? 'Home' : 'New tab';
        }
        const isActive = tab.id === activeTabId;
        return `
            <div class="tab-item ${isActive ? 'active' : ''} ${shownTabs.size && !shownTabs.has(tab.id) ? 'in' : ''}" data-tab="${tab.id}">
                <span class="tab-title">${escapeHtml(name)}</span>
                ${tab.home ? '' : `<button class="tab-close" data-tab="${tab.id}" title="Close (Ctrl+W)">×</button>`}
            </div>`;
    }).join('');

    if (addBtn) list.appendChild(addBtn);
    tabs.forEach(t => shownTabs.add(t.id));
    if (shownActive && shownActive !== activeTabId) revealContent();
    shownActive = activeTabId;

    // Click handlers
    list.querySelectorAll('.tab-item').forEach(el => {
        el.addEventListener('click', e => {
            if (!e.target.classList.contains('tab-close')) switchTab(el.dataset.tab);
        });
        el.addEventListener('mousedown', e => {
            if (e.button === 1) { e.preventDefault(); dismissTab(el); } // middle-click
        });
    });
    list.querySelectorAll('.tab-close').forEach(el => {
        el.addEventListener('click', e => { e.stopPropagation(); dismissTab(el.closest('.tab-item')); });
    });

    // Keep active tab visible
    const activeEl = list.querySelector('.tab-item.active');
    if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}

// ── Empty Tab UI ──────────────────────────────────────────────────────────────

function showEmptyTab() {
    setState('isEditMode', false);
    setState('currentFile', null);
    setState('currentFileSha', null);
    setEditButtons(false);

    const fp = document.getElementById('navFilepath');
    if (fp) fp.innerHTML = `<span style="opacity:.5">Select a file</span>`;

    if (window.LeafQuick) {
        // Working start screen (Today / recent files) — see quick-access.js
        document.getElementById('contentArea').innerHTML = LeafQuick.startScreen();
        updateStatusBar();
        return;
    }

    document.getElementById('contentArea').innerHTML = `
        <div class="welcome fade-in">
            <div class="welcome-icon">📝</div>
            <h2>New tab</h2>
            <p>Select a file из боковой панели или перейдите по вики-ссылке</p>
        </div>`;

    updateStatusBar();
}
