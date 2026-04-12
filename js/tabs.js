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
    tabs = [];
    activeTabId = null;
    const id = genTabId();
    tabs.push({ id, path: null, scrollTop: 0 });
    activeTabId = id;
    renderTabBar();
}

// ── Create / Open ─────────────────────────────────────────────────────────────

function createNewTab() {
    const id = genTabId();
    tabs.push({ id, path: null, scrollTop: 0 });
    activeTabId = id;
    renderTabBar();
    showEmptyTab();
}

/**
 * Open a file path in a tab.
 * @param {string}  path    — file path to open
 * @param {boolean} newTab  — true to force a new tab (Ctrl+click / middle-click)
 */
function openFileInTab(path, newTab = false) {
    // Persist draft of the current file before navigating away
    if (currentFile && typeof AS !== 'undefined' && typeof leGetContent === 'function') {
        const content = leGetContent();
        if (content !== null) AS.save(currentFile, content);
    }

    if (isEditMode) cancelEdit();

    if (newTab) {
        const id = genTabId();
        tabs.push({ id, path, scrollTop: 0 });
        activeTabId = id;
    } else {
        if (tabs.length === 0) {
            const id = genTabId();
            tabs.push({ id, path, scrollTop: 0 });
            activeTabId = id;
        } else {
            const active = tabs.find(t => t.id === activeTabId);
            if (active) active.path = path;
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

    // Remember scroll position of the tab we're leaving
    if (activeTabId) {
        const body = document.querySelector('.content-body');
        const cur  = tabs.find(t => t.id === activeTabId);
        if (cur && body) cur.scrollTop = body.scrollTop;
    }

    activeTabId = tabId;
    renderTabBar();

    const tab = tabs.find(t => t.id === tabId);
    if (tab && tab.path) {
        loadFile(tab.path);
    } else {
        showEmptyTab();
        document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
    }
}

function closeTab(tabId) {
    const idx = tabs.findIndex(t => t.id === tabId);
    if (idx === -1) return;
    tabs.splice(idx, 1);

    if (tabs.length === 0) { createNewTab(); return; }

    if (activeTabId === tabId) {
        switchTab(tabs[Math.min(idx, tabs.length - 1)].id);
    } else {
        renderTabBar();
    }
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderTabBar() {
    const list = document.getElementById('tabList');
    if (!list) return;

    // Сохраняем кнопку + перед очисткой innerHTML
    const addBtn = document.getElementById('tabNewBtn');

    list.innerHTML = tabs.map(tab => {
        const name     = tab.path
            ? tab.path.split('/').pop().replace(/\.(md|markdown)$/i, '')
            : 'Новая вкладка';
        const isActive = tab.id === activeTabId;
        return `
            <div class="tab-item ${isActive ? 'active' : ''}" data-tab="${tab.id}">
                <span class="tab-title">${escapeHtml(name)}</span>
                <button class="tab-close" data-tab="${tab.id}" title="Закрыть (Ctrl+W)">×</button>
            </div>`;
    }).join('');

    // Возвращаем кнопку + в конец списка вкладок
    if (addBtn) list.appendChild(addBtn);

    // Click handlers
    list.querySelectorAll('.tab-item').forEach(el => {
        el.addEventListener('click', e => {
            if (!e.target.classList.contains('tab-close')) switchTab(el.dataset.tab);
        });
        el.addEventListener('mousedown', e => {
            if (e.button === 1) { e.preventDefault(); closeTab(el.dataset.tab); } // middle-click
        });
    });
    list.querySelectorAll('.tab-close').forEach(el => {
        el.addEventListener('click', e => { e.stopPropagation(); closeTab(el.dataset.tab); });
    });

    // Keep active tab visible
    const activeEl = list.querySelector('.tab-item.active');
    if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}

// ── Empty Tab UI ──────────────────────────────────────────────────────────────

function showEmptyTab() {
    isEditMode     = false;
    currentFile    = null;
    currentFileSha = null;
    setEditButtons(false);

    const fp = document.getElementById('navFilepath');
    if (fp) fp.innerHTML = `<span style="opacity:.5">Выберите файл</span>`;

    document.getElementById('contentArea').innerHTML = `
        <div class="welcome fade-in">
            <div class="welcome-icon">📝</div>
            <h2>Новая вкладка</h2>
            <p>Выберите файл из боковой панели или перейдите по вики-ссылке</p>
        </div>`;

    updateStatusBar();
}
