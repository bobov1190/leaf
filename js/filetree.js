// ═══════════════════════════════════════════════════════════════════════════════
// FILETREE.JS — Sidebar file tree: build, render, and handle interactions
// Depends on: state.js, firestore.js (saveCollapsedState), github.js (loadFile)
// ═══════════════════════════════════════════════════════════════════════════════

// Invalidate buildTree() memo-cache whenever fileStructure is replaced via setState()
if (typeof onStateChange === 'function') {
    onStateChange('fileStructure', () => invalidateTreeCache());
}

/** Top-level entry point — re-renders the entire file tree. */
function renderFileTree() {
    const el = document.getElementById('fileTree');

    // Если виртуализатор уже активен — просто обновляем его
    if (typeof TreeVirtualizer !== 'undefined' && TreeVirtualizer.isActive()) {
        TreeVirtualizer.update();
        return;
    }

    // Попробуем инициализировать виртуализатор (для 500+ файлов)
    if (typeof TreeVirtualizer !== 'undefined' && fileStructure.length >= 500) {
        TreeVirtualizer.init(el);
        if (TreeVirtualizer.isActive()) return;
    }

    // Стандартный рендер для малых деревьев
    el.innerHTML = renderTreeHTML(buildTree(fileStructure));
    initTreeHandlers(); // idempotent — attaches delegation listeners only once
}

// ── Tree Data Structure ───────────────────────────────────────────────────────

// Memoization cache for buildTree — invalidated by invalidateTreeCache()
let _cachedTree          = null;
let _cachedStructureRef  = null;
// Flat map path → node for O(1) lookup during lazy rendering
let _treeNodeMap         = new Map();

/** Invalidate the buildTree cache (call after fileStructure changes). */
function invalidateTreeCache() {
    _cachedTree         = null;
    _cachedStructureRef = null;
    _treeNodeMap.clear();
}

function buildTree(items) {
    // Return cached result if fileStructure array reference hasn't changed
    if (items === _cachedStructureRef && _cachedTree !== null) return _cachedTree;

    const tree = {};
    _treeNodeMap.clear();

    items.forEach(item => {
        const parts = item.path.split('/');
        let cur = tree;
        parts.forEach((part, i) => {
            if (!cur[part]) {
                const node = {
                    name: part,
                    path: parts.slice(0, i + 1).join('/'),
                    type: i === parts.length - 1 ? item.type : 'tree',
                    children: {},
                };
                cur[part] = node;
                _treeNodeMap.set(node.path, node);
            }
            cur = cur[part].children;
        });
    });

    _cachedStructureRef = items;
    _cachedTree         = tree;
    return tree;
}

/** O(1) node lookup by path — used by lazy folder rendering. */
function findTreeNode(path) {
    return _treeNodeMap.get(path) || null;
}

// ── Icon Helpers ──────────────────────────────────────────────────────────────

function getFileIcon(name) {
    const ext      = name.split('.').pop().toLowerCase();
    const codeExts = new Set(['js','ts','jsx','tsx','py','rb','go','rs','java','cpp','c','h','cs','php','swift','kt','dart','r']);
    const webExts  = new Set(['html','css','scss','less','xml','vue','svelte']);
    const dataExts = new Set(['json','yaml','yml','toml','sql','graphql']);

    if (ext === 'md' || ext === 'markdown')
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;
    if (ext === 'pdf')
        return `<svg class="tree-icon tree-icon-pdf" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 13h1a1 1 0 001-1v-1a1 1 0 00-1-1H9v4m4-4h2m-2 2h2"/></svg>`;
    if (ext === 'pptx' || ext === 'ppt')
        return `<svg class="tree-icon tree-icon-pptx" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/><rect x="8" y="12" width="5" height="4" rx="1" stroke-width="1.5"/><line x1="15" y1="13" x2="15" y2="17" stroke-width="2" stroke-linecap="round"/></svg>`;
    if (codeExts.has(ext))
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>`;
    if (webExts.has(ext))
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>`;
    if (dataExts.has(ext))
        return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7v10c0 2 1 3 3 3h10c2 0 3-1 3-3V7c0-2-1-3-3-3H7C5 4 4 5 4 7z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16"/></svg>`;

    return `<svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>`;
}

// ── HTML Rendering ────────────────────────────────────────────────────────────

function renderTreeHTML(tree, level = 0) {
    let html = '';
    const _sortOrder = localStorage.getItem('leaf_sort_order') || 'folders-first';
    Object.entries(tree)
        .sort((a, b) => {
            const aIsFolder = a[1].type === 'tree';
            const bIsFolder = b[1].type === 'tree';
            if (_sortOrder === 'folders-first') {
                if (aIsFolder && !bIsFolder) return -1;
                if (!aIsFolder && bIsFolder) return 1;
            } else if (_sortOrder === 'files-first') {
                if (!aIsFolder && bIsFolder) return -1;
                if (aIsFolder && !bIsFolder) return 1;
            }
            // 'alpha' or tie-break: straight alphabetical
            return a[0].localeCompare(b[0]);
        })
        .forEach(([, node]) => {
            const pad = `padding-left:${level * 16 + 10}px`;

            if (node.type === 'tree') {
                const isCollapsed = collapsedFolders.has(node.path);
                html += `
                    <div class="tree-item folder" style="${pad}" data-path="${node.path}"
                         droptarget="true" draggable="true">
                        <svg class="chevron-icon ${isCollapsed ? '' : 'open'}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                        </svg>
                        <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
                        </svg>
                        <span>${node.name}</span>
                    </div>
                    <div class="folder-children ${isCollapsed ? 'collapsed' : ''}"
                         data-parent="${node.path}"
                         ${isCollapsed ? 'data-lazy="true"' : 'data-loaded="true"'}>
                        ${isCollapsed ? '' : renderTreeHTML(node.children, level + 1)}
                    </div>`;
            } else {
                const ext         = node.name.split('.').pop().toLowerCase();
                const displayName = (ext === 'md' || ext === 'markdown')
                    ? node.name.replace(/\.(md|markdown)$/i, '')
                    : node.name;
                html += `
                    <div class="tree-item file ${currentFile === node.path ? 'active' : ''}"
                         style="${pad}" data-path="${node.path}" draggable="true">
                        ${getFileIcon(node.name)}
                        <span>${displayName}</span>
                    </div>`;
            }
        });
    return html;
}

// ── Context Menu ─────────────────────────────────────────────────────────────

/**
 * Shows a right-click context menu for a file or folder tree item.
 * @param {MouseEvent} e
 * @param {string} path  — data-path of the item
 * @param {'file'|'folder'} kind
 */
function showContextMenu(e, path, kind) {
    e.preventDefault();
    e.stopPropagation();

    removeContextMenu();

    const isAnon = window.currentUser && window.currentUser.isAnonymous;
    const name   = path.split('/').pop();

    let items = [];

    const SVG = {
        openTab:   `<svg viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
        move:      `<svg viewBox="0 0 24 24"><path d="M5 9l4-4 4 4"/><path d="M9 5v11a4 4 0 004 4h5"/><path d="M19 16l3 3-3 3"/></svg>`,
        rename:    `<svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
        copyPath:  `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`,
        download:  `<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
        trash:     `<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>`,
        newFile:   `<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>`,
        newFolder: `<svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>`,
    };

    if (kind === 'file') {
        items = [
            {
                icon: SVG.openTab,
                label: 'Open in new tab',
                action: () => openFileInTab(path, true),
            },
            { type: 'sep' },
            {
                icon: SVG.rename,
                label: 'Rename',
                action: () => {
                    if (currentFile === path) {
                        const fnameEl = document.querySelector('.nav-fname');
                        if (fnameEl && typeof startInlineRename === 'function') {
                            startInlineRename(fnameEl, name);
                        }
                    } else {
                        openFileInTab(path, false);
                        setTimeout(() => {
                            const fnameEl = document.querySelector('.nav-fname');
                            if (fnameEl && typeof startInlineRename === 'function') {
                                startInlineRename(fnameEl, name);
                            }
                        }, 600);
                    }
                },
            },
            {
                icon: SVG.copyPath,
                label: 'Copy path',
                action: () => {
                    navigator.clipboard.writeText(path).then(() => showToast('Path copied ✓'));
                },
            },
            {
                icon: SVG.download,
                label: 'Download',
                action: async () => {
                    try {
                        const cached = fileCache.get(path);
                        if (isViewerFile(path) && cached?.arrayBuffer) {
                            _downloadBlob(new Blob([cached.arrayBuffer]), name);
                            return;
                        }
                        let raw = cached?.raw;
                        if (!raw) {
                            const api = getGithubAPI();
                            if (!api && isAnon) {
                                raw = typeof sandboxGetContent === 'function' ? sandboxGetContent(path) : '';
                            } else if (api) {
                                const res  = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
                                const data = await res.json();
                                raw = decodeBase64UTF8(data.content);
                            }
                        }
                        _downloadBlob(new Blob([raw || ''], { type: 'text/plain' }), name);
                    } catch (err) {
                        showToast('Download failed: ' + err.message, 'error');
                    }
                },
            },
            { type: 'sep' },
            {
                icon: SVG.trash,
                label: 'Delete',
                danger: true,
                action: async () => {
                    const ok = await showConfirmModal({
                        title: `Delete "${name}"?`,
                        desc: 'This cannot be undone.',
                        confirm: 'Delete',
                    });
                    if (!ok) return;
                    await _deleteFile(path, isAnon);
                },
            },
        ];
    } else {
        items = [
            {
                icon: SVG.newFile,
                label: 'New file here',
                action: () => {
                    if (isAnon) {
                        if (typeof createSandboxFile === 'function') createSandboxFile(path);
                    } else {
                        _promptAndCreateFile(path);
                    }
                },
            },
            {
                icon: SVG.newFolder,
                label: 'New folder here',
                action: () => {
                    if (isAnon) {
                        if (typeof createSandboxFolder === 'function') createSandboxFolder(path);
                    } else {
                        _promptAndCreateFolder(path);
                    }
                },
            },
            { type: 'sep' },
            {
                icon: SVG.rename,
                label: 'Rename folder',
                action: () => _promptRenameFolder(path),
            },
            {
                icon: SVG.move,
                label: 'Move folder',
                action: () => _promptMoveFolder(path),
            },
            { type: 'sep' },
            {
                icon: SVG.copyPath,
                label: 'Copy path',
                action: () => {
                    navigator.clipboard.writeText(path).then(() => showToast('Path copied ✓'));
                },
            },
            { type: 'sep' },
            {
                icon: SVG.trash,
                label: 'Delete folder',
                danger: true,
                action: async () => {
                    const ok = await showConfirmModal({
                        title: `Delete "${name}"?`,
                        desc: 'This will delete the folder and all its contents. This cannot be undone.',
                        confirm: 'Delete',
                    });
                    if (!ok) return;
                    await _deleteFolderGitHub(path, isAnon);
                },
            },
        ];
    }

    const menu = document.createElement('div');
    menu.id        = 'ctxMenu';
    menu.className = 'ctx-menu';

    items.forEach(item => {
        if (item.type === 'sep') {
            const sep = document.createElement('div');
            sep.className = 'ctx-sep';
            menu.appendChild(sep);
            return;
        }
        const btn = document.createElement('button');
        btn.className = 'ctx-item' + (item.danger ? ' ctx-danger' : '');
        btn.innerHTML = `<span class="ctx-icon">${item.icon}</span><span>${item.label}</span>`;
        btn.addEventListener('click', () => {
            removeContextMenu();
            item.action();
        });
        menu.appendChild(btn);
    });

    document.body.appendChild(menu);

    // Position — keep inside viewport
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x = e.clientX, y = e.clientY;
    menu.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;display:block';
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    menu.style.visibility = '';
    if (x + mw > vw) x = vw - mw - 8;
    if (y + mh > vh) y = vh - mh - 8;
    menu.style.left = x + 'px';
    menu.style.top  = y + 'px';

    setTimeout(() => {
        document.addEventListener('mousedown', _ctxOutside);
        document.addEventListener('keydown',   _ctxEscape);
    }, 0);
}

function _ctxOutside(e) {
    const menu = document.getElementById('ctxMenu');
    if (menu && !menu.contains(e.target)) removeContextMenu();
}

function _ctxEscape(e) {
    if (e.key === 'Escape') removeContextMenu();
}

function removeContextMenu() {
    const menu = document.getElementById('ctxMenu');
    if (menu) menu.remove();
    document.removeEventListener('mousedown', _ctxOutside);
    document.removeEventListener('keydown',   _ctxEscape);
}

// ── Context Menu Action Helpers ───────────────────────────────────────────────

function _downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a   = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click(); a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloaded "${filename}" ✓`);
}

async function _deleteFile(path, isAnon) {
    const name = path.split('/').pop();
    if (isAnon) {
        let files = JSON.parse(localStorage.getItem('leaf_sandbox_files') || '[]')
            .filter(f => f.path !== path);
        localStorage.setItem('leaf_sandbox_files', JSON.stringify(files));
        localStorage.removeItem('leaf_sandbox_cnt_' + path);
        setState('fileStructure', files);
        fileCache.delete(path);
        const ti = tabs.findIndex(t => t.path === path);
        if (ti !== -1) {
            tabs.splice(ti, 1);
            notifyState('tabs');
            if (typeof renderTabBar === 'function') renderTabBar();
            if (!tabs.length) {
                setState('currentFile', null);
                document.getElementById('contentArea').innerHTML = '';
            } else {
                openFileInTab(tabs[Math.max(0, ti - 1)].path);
            }
        }
        renderFileTree();
        showToast(`"${name}" deleted ✓`);
        return;
    }

    const api = getGithubAPI();
    if (!api) return;
    showToast('Deleting...');
    try {
        const cached = fileCache.get(path);
        let sha = cached?.sha;
        if (!sha) {
            const res  = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
            const data = await res.json();
            sha = data.sha;
        }
        const res = await fetch(`${api}/contents/${path}`, {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: `Delete ${name}`, sha }),
        });
        if (!res.ok) { const e = await res.json(); throw new Error(e.message || `HTTP ${res.status}`); }

        setState('fileStructure', fileStructure.filter(i => i.path !== path));
        fileCache.delete(path);
        const ti = tabs.findIndex(t => t.path === path);
        if (ti !== -1) {
            tabs.splice(ti, 1);
            notifyState('tabs');
            if (typeof renderTabBar === 'function') renderTabBar();
            if (!tabs.length) { setState('currentFile', null); document.getElementById('contentArea').innerHTML = ''; }
            else openFileInTab(tabs[Math.max(0, ti - 1)].path);
        }
        renderFileTree();
        showToast(`"${name}" deleted ✓`);
    } catch (err) {
        showToast('Delete failed: ' + err.message, 'error');
    }
}

/**
 * Recursively delete all files in a GitHub folder, including nested subfolders.
 * Uses GitHub Contents API — fetches direct children, recurses into dirs, deletes files.
 */
async function _deleteGitHubFolderRecursive(api, folderPath) {
    const res = await fetch(`${api}/contents/${encodeURIComponent(folderPath)}?_=${Date.now()}`, { headers: authHeaders() });
    if (!res.ok) {
        // 404 means folder doesn't exist on GitHub (already gone) — not an error
        if (res.status === 404) return;
        throw new Error(`GitHub API error ${res.status} for ${folderPath}`);
    }
    const items = await res.json();
    if (!Array.isArray(items)) return;

    for (const item of items) {
        if (item.type === 'dir') {
            // Recurse into subfolder first
            await _deleteGitHubFolderRecursive(api, item.path);
        } else if (item.type === 'file') {
            await fetch(`${api}/contents/${item.path}`, {
                method: 'DELETE',
                headers: { ...authHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: `Delete ${item.name}`, sha: item.sha }),
            });
            // Small delay to avoid GitHub secondary rate limits
            await new Promise(r => setTimeout(r, 100));
        }
    }
}

async function _deleteFolderGitHub(folderPath, isAnon) {
    const name = folderPath.split('/').pop();
    if (isAnon) {
        const files = JSON.parse(localStorage.getItem('leaf_sandbox_files') || '[]')
            .filter(f => !f.path.startsWith(folderPath + '/') && f.path !== folderPath);
        localStorage.setItem('leaf_sandbox_files', JSON.stringify(files));
        setState('fileStructure', files);
        renderFileTree();
        showToast(`"${name}" deleted ✓`);
        return;
    }
    // Recursively delete all files inside a folder via GitHub API
    // This handles nested subfolders correctly by walking the tree depth-first
    const api = getGithubAPI();
    if (api) {
        showToast('Deleting folder…');
        try {
            await _deleteGitHubFolderRecursive(api, folderPath);
        } catch (err) {
            console.warn('[deleteFolderGitHub] error:', err);
            showToast('Delete failed: ' + err.message, 'error');
            return;
        }
    }
    setState('fileStructure', fileStructure.filter(i =>
        !i.path.startsWith(folderPath + '/') && i.path !== folderPath
    ));
    renderFileTree();
    showToast(`Folder "${name}" deleted ✓`);
}

async function _promptAndCreateFile(parentPath) {
    const defaultExt  = localStorage.getItem('leaf_default_ext') || '.md';
    const defaultName = `note${defaultExt}`;
    const name = await showInputModal({
        title: 'New file',
        desc: parentPath ? `Inside: ${parentPath}` : 'In root',
        placeholder: defaultName,
        value: defaultName,
        confirm: 'Create',
        icon: 'file',
    });
    if (!name) return;
    const path = parentPath ? `${parentPath}/${name}` : name;
    if (typeof createGitHubFile === 'function') await createGitHubFile(path, '');
}

async function _promptAndCreateFolder(parentPath) {
    const name = await showInputModal({
        title: 'New folder',
        desc: parentPath ? `Inside: ${parentPath}` : 'In root',
        placeholder: 'folder',
        value: 'folder',
        confirm: 'Create',
        icon: 'folder',
    });
    if (!name) return;
    const path = (parentPath ? `${parentPath}/${name}` : name) + '/.gitkeep';
    if (typeof createGitHubFile === 'function') await createGitHubFile(path, '');
}

// ── Folder Rename / Move ──────────────────────────────────────────────────────

async function _promptRenameFolder(folderPath) {
    const oldName = folderPath.split('/').pop();
    const newName = await showInputModal({
        title: 'Rename folder',
        desc: `Current name: ${oldName}`,
        placeholder: oldName,
        value: oldName,
        confirm: 'Rename',
        icon: 'folder',
    });
    if (!newName || newName === oldName) return;

    const parentPath = folderPath.split('/').slice(0, -1).join('/');
    const destPath   = parentPath ? `${parentPath}/${newName}` : newName;

    // Check for conflict
    if (fileStructure.find(i => i.type === 'tree' && i.path === destPath)) {
        showToast(`Folder "${newName}" already exists`, 'error');
        return;
    }

    await _moveFolderGitHub(folderPath, destPath);
}

async function _promptMoveFolder(folderPath) {
    const name        = folderPath.split('/').pop();
    const parentPath  = folderPath.split('/').slice(0, -1).join('/');
    const currentLoc  = parentPath || '(root)';

    const newParent = await showInputModal({
        title: 'Move folder',
        desc: `"${name}" is in: ${currentLoc}\nEnter new parent path (empty = root):`,
        placeholder: 'new/parent/path',
        value: parentPath,
        confirm: 'Move',
        icon: 'folder',
    });
    if (newParent === null) return; // cancelled

    const trimmed = newParent.trim().replace(/^\/|\/$/g, '');
    const destPath = trimmed ? `${trimmed}/${name}` : name;

    if (destPath === folderPath) return;

    await _moveFolderGitHub(folderPath, destPath);
}

/**
 * Move/rename a whole folder by iterating its files.
 * @param {string} srcFolder   e.g. "Проекты/EcoPlit"
 * @param {string} destFolder  e.g. "Проекты/EcoSplit"
 */
async function _moveFolderGitHub(srcFolder, destFolder) {
    if (!getTokenLocally()) { openTokenModal(); return; }
    const api = getGithubAPI();
    if (!api) return;

    const files = fileStructure.filter(
        i => i.type === 'blob' && i.path.startsWith(srcFolder + '/')
    );

    if (!files.length) {
        showToast('Folder is empty — nothing to move', 'error');
        return;
    }

    showToast(`Moving ${files.length} file(s)…`);

    let moved = 0;
    for (const item of files) {
        const relPath = item.path.slice(srcFolder.length + 1); // path inside folder
        const newPath = `${destFolder}/${relPath}`;
        try {
            await moveFileGitHub(item.path, newPath);
            moved++;
        } catch (err) {
            console.error('[moveFolderGitHub]', err);
        }
        // small delay to avoid GitHub secondary rate limits
        await new Promise(r => setTimeout(r, 150));
    }

    // Clean up gitkeep if present
    const keepPath = `${srcFolder}/.gitkeep`;
    const keepItem = fileStructure.find(i => i.path === keepPath);
    if (keepItem) {
        try { await _deleteFile(keepPath, false); } catch (_) {}
    }

    // Purge stale `type:'tree'` entries for the old folder —
    // moveFileGitHub only updates blobs, so the old folder node
    // lingers and renders as a ghost duplicate.
    setState('fileStructure', fileStructure.filter(i =>
        !(i.type === 'tree' &&
          (i.path === srcFolder || i.path.startsWith(srcFolder + '/')))
    ));

    showToast(`Moved to "${destFolder.split('/').pop()}" ✓ (${moved}/${files.length} files)`);

    // Full refresh — ensures tree entries for the new path exist
    // and no stale state survives from the per-file moveFileGitHub calls.
    if (typeof loadRepository === 'function') {
        await loadRepository();
    } else {
        renderFileTree();
    }
}

// ── Event Handlers (delegated) ────────────────────────────────────────────────

/**
 * Attach all tree interaction via a single set of delegated listeners on #fileTree.
 * Idempotent — safe to call on every renderFileTree(), only binds once.
 */
function initTreeHandlers() {
    const fileTree = document.getElementById('fileTree');
    if (!fileTree || fileTree._leafHandlersAttached) return;
    fileTree._leafHandlersAttached = true;

    // ── Click: folder toggle / file open ─────────────────────────────────────
    fileTree.addEventListener('click', async e => {
        const item = e.target.closest('.tree-item');
        if (!item) return;
        const path = item.getAttribute('data-path');

        if (item.classList.contains('folder')) {
            const childEl = document.querySelector(`.folder-children[data-parent="${path}"]`);
            const chev    = item.querySelector('.chevron-icon');
            if (collapsedFolders.has(path)) {
                collapsedFolders.delete(path);
                // Lazy-render: inject children HTML only on first expand
                if (childEl && childEl.dataset.lazy === 'true') {
                    const node  = findTreeNode(path);
                    const level = path.split('/').length; // depth of this folder
                    if (node) childEl.innerHTML = renderTreeHTML(node.children, level);
                    childEl.dataset.lazy   = 'false';
                    childEl.dataset.loaded = 'true';
                }
                childEl?.classList.remove('collapsed');
                chev?.classList.add('open');
            } else {
                collapsedFolders.add(path);
                childEl?.classList.add('collapsed');
                chev?.classList.remove('open');
            }
            await saveCollapsedState();
        } else if (item.classList.contains('file')) {
            openFileInTab(path, e.ctrlKey || e.metaKey);
        }
    });

    // ── Middle click: open file in new tab ────────────────────────────────────
    fileTree.addEventListener('mousedown', e => {
        if (e.button !== 1) return;
        const item = e.target.closest('.tree-item.file');
        if (!item) return;
        e.preventDefault();
        openFileInTab(item.getAttribute('data-path'), true);
    });

    // ── Context menu ──────────────────────────────────────────────────────────
    fileTree.addEventListener('contextmenu', e => {
        const item = e.target.closest('.tree-item');
        if (!item) return;
        const path = item.getAttribute('data-path');
        const kind = item.classList.contains('folder') ? 'folder' : 'file';
        showContextMenu(e, path, kind);
    });

    // ── Drag & drop ───────────────────────────────────────────────────────────
    _attachDragDropDelegated(fileTree);
}

/** Legacy shim — initTreeHandlers() is idempotent so this is a safe alias. */
function attachTreeHandlers() {
    initTreeHandlers();
}

// ── Drag & Drop (delegated — single listener set on #fileTree) ────────────────

function _attachDragDropDelegated(fileTree) {
    const isAnon = () => window.currentUser && window.currentUser.isAnonymous;
    let draggedPath = null;
    let draggedKind = null; // 'file' | 'folder'

    fileTree.addEventListener('dragstart', e => {
        const item = e.target.closest('.tree-item');
        if (!item) return;
        draggedPath = item.getAttribute('data-path');
        draggedKind = item.classList.contains('folder') ? 'folder' : 'file';
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', draggedPath);
        if (draggedKind === 'folder') e.stopPropagation();
        setTimeout(() => item.classList.add('dragging'), 0);
    });

    fileTree.addEventListener('dragend', e => {
        e.target.closest('.tree-item')?.classList.remove('dragging');
        document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        fileTree.classList.remove('drag-over-root');
        draggedPath = null;
        draggedKind = null;
    });

    fileTree.addEventListener('dragover', e => {
        const folder = e.target.closest('.tree-item.folder');
        if (folder) {
            e.preventDefault();
            e.stopPropagation();
            const tp = folder.getAttribute('data-path');
            if (draggedKind === 'folder' && draggedPath &&
                (tp === draggedPath || tp.startsWith(draggedPath + '/'))) {
                e.dataTransfer.dropEffect = 'none';
                return;
            }
            e.dataTransfer.dropEffect = 'move';
            document.querySelectorAll('.drag-over').forEach(el => {
                if (el !== folder) el.classList.remove('drag-over');
            });
            folder.classList.add('drag-over');
        } else if (!e.target.closest('.tree-item')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            fileTree.classList.add('drag-over-root');
        }
    });

    fileTree.addEventListener('dragleave', e => {
        const folder = e.target.closest('.tree-item.folder');
        if (folder && !folder.contains(e.relatedTarget)) folder.classList.remove('drag-over');
        if (!fileTree.contains(e.relatedTarget)) {
            fileTree.classList.remove('drag-over-root');
            document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        }
    });

    fileTree.addEventListener('drop', e => {
        e.preventDefault();
        const src    = draggedPath || e.dataTransfer.getData('text/plain');
        const kind   = draggedKind || 'file';
        const folder = e.target.closest('.tree-item.folder');
        document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
        fileTree.classList.remove('drag-over-root');
        if (!src) return;

        if (folder) {
            e.stopPropagation();
            const targetFolder = folder.getAttribute('data-path');
            if (kind === 'folder') {
                if (targetFolder === src || targetFolder.startsWith(src + '/')) return;
                const newPath = `${targetFolder}/${src.split('/').pop()}`;
                if (newPath === src) return;
                isAnon()
                    ? showToast('Folder move not supported in sandbox mode', 'error')
                    : _moveFolderGitHub(src, newPath);
            } else {
                const newPath = `${targetFolder}/${src.split('/').pop()}`;
                if (newPath === src) return;
                isAnon()
                    ? (typeof sandboxMoveFile === 'function' && sandboxMoveFile(src, newPath))
                    : moveFileGitHub(src, newPath);
            }
        } else if (!e.target.closest('.tree-item')) {
            // Drop on root
            if (kind === 'folder') {
                const name = src.split('/').pop();
                if (src === name) return;
                isAnon()
                    ? showToast('Folder move not supported in sandbox mode', 'error')
                    : _moveFolderGitHub(src, name);
            } else {
                const name = src.split('/').pop();
                if (src === name) return;
                isAnon()
                    ? (typeof sandboxMoveFile === 'function' && sandboxMoveFile(src, name))
                    : moveFileGitHub(src, name);
            }
        }
    });
}

/** @deprecated — use _attachDragDropDelegated via initTreeHandlers() */
function attachDragDrop() { /* no-op: handled by _attachDragDropDelegated */ }
