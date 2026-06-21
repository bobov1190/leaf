/**
 * command-palette.js — Leaf Command Palette (Ctrl+K / Ctrl+P)
 * Fuzzy-searches all open vault files + fixed action commands.
 */
(function () {
  'use strict';

  let activeIdx = -1;
  let filteredItems = [];

  // ── Built-in commands ──────────────────────────────────────────────────────
  const COMMANDS = [
    {
      type: 'action', id: 'new-tab',
      label: 'New tab', hint: 'Ctrl+T',
      icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>`,
      run: () => { if (window.createNewTab) createNewTab(); }
    },
    {
      type: 'action', id: 'open-vault',
      label: 'Manage repositories', hint: '',
      icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/></svg>`,
      run: () => { if (window.openVaultModal) openVaultModal(); }
    },
    {
      type: 'action', id: 'add-token',
      label: 'GitHub token', hint: '',
      icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"/></svg>`,
      run: () => { if (window.openTokenModal) openTokenModal(); }
    },
    {
      type: 'action', id: 'graph',
      label: 'Open link graph', hint: '',
      icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle cx="5" cy="12" r="2" stroke-width="1.8"/><circle cx="19" cy="5" r="2" stroke-width="1.8"/><circle cx="19" cy="19" r="2" stroke-width="1.8"/><line x1="7" y1="11" x2="17" y2="6" stroke-width="1.5"/><line x1="7" y1="13" x2="17" y2="18" stroke-width="1.5"/></svg>`,
      run: () => { if (window.openGraph) openGraph(); }
    },
    {
      type: 'action', id: 'refresh',
      label: 'Refresh repository', hint: 'Ctrl+R',
      icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>`,
      run: () => { if (window.refreshRepository) refreshRepository(); }
    },
    {
      type: 'action', id: 'signout',
      label: 'Sign out', hint: '',
      icon: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>`,
      run: () => { if (window.signOut) signOut(); }
    },
  ];

  // ── Helpers ────────────────────────────────────────────────────────────────
  function getFileIcon(name) {
    const ext = name.split('.').pop().toLowerCase();
    const colors = { md:'#a592ff', js:'#e8c56d', ts:'#4fa8d5', py:'#5aa9e6', css:'#61bfad', json:'#d19a66' };
    const color = colors[ext] || 'var(--text-muted)';
    return `<svg fill="none" stroke="${color}" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;
  }

  function fuzzyMatch(str, query) {
    if (!query) return { match: true, highlighted: escHtml(str) };
    const s = str.toLowerCase(), q = query.toLowerCase();
    if (!s.includes(q)) return { match: false };
    const i = s.indexOf(q);
    return {
      match: true,
      highlighted: escHtml(str.slice(0, i)) +
        '<mark>' + escHtml(str.slice(i, i + q.length)) + '</mark>' +
        escHtml(str.slice(i + q.length))
    };
  }

  function escHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  // ── Get all vault files ────────────────────────────────────────────────────
  function getVaultFiles() {
    if (!window.fileStructure || !Array.isArray(window.fileStructure)) return [];
    // GitHub tree API: type='blob' means file, type='tree' means folder
    return window.fileStructure
      .filter(item => item.type === 'blob')
      .map(item => ({
        name: item.path.split('/').pop(),
        path: item.path
      }));
  }

  // ── Render results ─────────────────────────────────────────────────────────
  function render(query) {
    const container = document.getElementById('cmdResults');
    if (!container) return;

    const files = getVaultFiles();
    filteredItems = [];

    // Files section
    const fileMatches = files
      .map(f => ({ ...f, ...fuzzyMatch(f.name, query) }))
      .filter(f => f.match)
      .slice(0, 8);

    // Commands section
    const cmdMatches = COMMANDS
      .map(c => ({ ...c, ...fuzzyMatch(c.label, query) }))
      .filter(c => c.match);

    if (!fileMatches.length && !cmdMatches.length) {
      container.innerHTML = `<div class="cmd-empty">No results for "${escHtml(query)}"</div>`;
      filteredItems = [];
      activeIdx = -1;
      return;
    }

    let html = '';

    if (fileMatches.length) {
      html += `<div class="cmd-section-label">Files</div>`;
      fileMatches.forEach((f, i) => {
        filteredItems.push({ type: 'file', data: f });
        const dir = f.path.includes('/') ? f.path.substring(0, f.path.lastIndexOf('/')) : '';
        html += `<div class="cmd-item" data-idx="${filteredItems.length - 1}">
          <div class="cmd-item-icon cmd-icon-file">${getFileIcon(f.name)}</div>
          <div class="cmd-item-body">
            <div class="cmd-item-name">${f.highlighted}</div>
            ${dir ? `<div class="cmd-item-path">${escHtml(dir)}</div>` : ''}
          </div>
        </div>`;
      });
    }

    if (cmdMatches.length) {
      html += `<div class="cmd-section-label">Commands</div>`;
      cmdMatches.forEach((c) => {
        filteredItems.push({ type: 'action', data: c });
        html += `<div class="cmd-item" data-idx="${filteredItems.length - 1}">
          <div class="cmd-item-icon cmd-icon-action">${c.icon}</div>
          <div class="cmd-item-body"><div class="cmd-item-name">${c.highlighted}</div></div>
          ${c.hint ? `<div class="cmd-item-shortcut"><kbd>${escHtml(c.hint)}</kbd></div>` : ''}
        </div>`;
      });
    }

    container.innerHTML = html;
    activeIdx = fileMatches.length > 0 ? 0 : -1;
    updateActive();

    // Click handlers
    container.querySelectorAll('.cmd-item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.idx, 10);
        runItem(filteredItems[idx]);
      });
      el.addEventListener('mouseenter', () => {
        activeIdx = parseInt(el.dataset.idx, 10);
        updateActive();
      });
    });
  }

  function updateActive() {
    document.querySelectorAll('#cmdResults .cmd-item').forEach((el, i) => {
      el.classList.toggle('cmd-active', parseInt(el.dataset.idx, 10) === activeIdx);
    });
  }

  function runItem(item) {
    if (!item) return;
    close();
    if (item.type === 'file') {
      if (window.openFileInTab) openFileInTab(item.data.path, false);
    } else if (item.type === 'action') {
      setTimeout(() => item.data.run(), 80);
    }
  }

  // ── Open / Close ───────────────────────────────────────────────────────────
  function open() {
    const overlay = document.getElementById('cmdOverlay');
    const input   = document.getElementById('cmdInput');
    if (!overlay || !input) return;
    overlay.classList.remove('hidden');
    input.value = '';
    input.focus();
    render('');
  }

  function close() {
    const overlay = document.getElementById('cmdOverlay');
    if (overlay) overlay.classList.add('hidden');
  }

  // ── Keyboard navigation ────────────────────────────────────────────────────
  function bindEvents() {
    const input = document.getElementById('cmdInput');
    if (!input) return;

    input.addEventListener('input', () => render(input.value.trim()));

    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = Math.min(activeIdx + 1, filteredItems.length - 1);
        updateActive();
        scrollActiveIntoView();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = Math.max(activeIdx - 1, 0);
        updateActive();
        scrollActiveIntoView();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const item = filteredItems[activeIdx];
        if (item) runItem(item);
        return;
      }
    });

    // Close on backdrop click
    document.getElementById('cmdOverlay').addEventListener('click', e => {
      if (e.target === document.getElementById('cmdOverlay')) close();
    });
  }

  function scrollActiveIntoView() {
    const el = document.querySelector('#cmdResults .cmd-active');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  // ── Global keyboard shortcut ───────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'p')) {
      const overlay = document.getElementById('cmdOverlay');
      if (!overlay) return;
      e.preventDefault();
      if (overlay.classList.contains('hidden')) {
        open();
      } else {
        close();
      }
    }
  }, true);

  // ── Init ───────────────────────────────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindEvents);
  } else {
    bindEvents();
  }

  // Expose open() globally so other modules can trigger it
  window.openCommandPalette = open;

})();
