// ═══════════════════════════════════════════════════════════════════════════════
// FILETREE.JS — Sidebar file tree: build, render, and handle interactions
// Depends on: state.js, firestore.js (saveCollapsedState), github.js (loadFile)
// ═══════════════════════════════════════════════════════════════════════════════

/** Top-level entry point — re-renders the entire file tree. */
function renderFileTree() {
    document.getElementById('fileTree').innerHTML = renderTreeHTML(buildTree(fileStructure));
    attachTreeHandlers();
}

// ── Tree Data Structure ───────────────────────────────────────────────────────

function buildTree(items) {
    const tree = {};
    items.forEach(item => {
        const parts = item.path.split('/');
        let cur = tree;
        parts.forEach((part, i) => {
            if (!cur[part]) cur[part] = {
                name: part,
                path: parts.slice(0, i + 1).join('/'),
                type: i === parts.length - 1 ? item.type : 'tree',
                children: {},
            };
            cur = cur[part].children;
        });
    });
    return tree;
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
    Object.entries(tree)
        .sort((a, b) => {
            const aIsFolder = a[1].type === 'tree';
            const bIsFolder = b[1].type === 'tree';
            if (aIsFolder && !bIsFolder) return -1;
            if (!aIsFolder && bIsFolder) return 1;
            return a[0].localeCompare(b[0]);
        })
        .forEach(([, node]) => {
            const pad = `padding-left:${level * 16 + 10}px`;

            if (node.type === 'tree') {
                const isCollapsed = collapsedFolders.has(node.path);
                html += `
                    <div class="tree-item folder" style="${pad}" data-path="${node.path}"
                         droptarget="true">
                        <svg class="chevron-icon ${isCollapsed ? '' : 'open'}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                        </svg>
                        <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
                        </svg>
                        <span>${node.name}</span>
                    </div>
                    <div class="folder-children ${isCollapsed ? 'collapsed' : ''}" data-parent="${node.path}">
                        ${renderTreeHTML(node.children, level + 1)}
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
                    if (!confirm(`Delete "${name}"?\nThis cannot be undone.`)) return;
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
                    if (!confirm(`Delete folder "${name}" and all its contents?\nThis cannot be undone.`)) return;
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
        fileStructure = files;
        fileCache.delete(path);
        const ti = tabs.findIndex(t => t.path === path);
        if (ti !== -1) {
            tabs.splice(ti, 1);
            if (typeof renderTabBar === 'function') renderTabBar();
            if (!tabs.length) {
                currentFile = null;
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

        fileStructure = fileStructure.filter(i => i.path !== path);
        fileCache.delete(path);
        const ti = tabs.findIndex(t => t.path === path);
        if (ti !== -1) {
            tabs.splice(ti, 1);
            if (typeof renderTabBar === 'function') renderTabBar();
            if (!tabs.length) { currentFile = null; document.getElementById('contentArea').innerHTML = ''; }
            else openFileInTab(tabs[Math.max(0, ti - 1)].path);
        }
        renderFileTree();
        showToast(`"${name}" deleted ✓`);
    } catch (err) {
        showToast('Delete failed: ' + err.message, 'error');
    }
}

async function _deleteFolderGitHub(folderPath, isAnon) {
    const name = folderPath.split('/').pop();
    if (isAnon) {
        const files = JSON.parse(localStorage.getItem('leaf_sandbox_files') || '[]')
            .filter(f => !f.path.startsWith(folderPath + '/') && f.path !== folderPath);
        localStorage.setItem('leaf_sandbox_files', JSON.stringify(files));
        fileStructure = files;
        renderFileTree();
        showToast(`"${name}" deleted ✓`);
        return;
    }
    const toDelete = fileStructure.filter(i => i.type === 'blob' && i.path.startsWith(folderPath + '/'));
    if (!toDelete.length) {
        fileStructure = fileStructure.filter(i => !i.path.startsWith(folderPath + '/') && i.path !== folderPath);
        renderFileTree();
        showToast(`"${name}" removed ✓`);
        return;
    }
    showToast(`Deleting ${toDelete.length} file(s)…`);
    for (const item of toDelete) {
        await _deleteFile(item.path, false);
        await new Promise(r => setTimeout(r, 120));
    }
    fileStructure = fileStructure.filter(i => !i.path.startsWith(folderPath + '/') && i.path !== folderPath);
    renderFileTree();
    showToast(`Folder "${name}" deleted ✓`);
}

async function _promptAndCreateFile(parentPath) {
    const name = window.prompt('New file name (e.g. note.md):', 'note.md');
    if (!name?.trim()) return;
    const path = parentPath ? `${parentPath}/${name.trim()}` : name.trim();
    if (typeof createGitHubFile === 'function') await createGitHubFile(path, '');
}

async function _promptAndCreateFolder(parentPath) {
    const name = window.prompt('Folder name:', 'folder');
    if (!name?.trim()) return;
    const path = (parentPath ? `${parentPath}/${name.trim()}` : name.trim()) + '/.gitkeep';
    if (typeof createGitHubFile === 'function') await createGitHubFile(path, '');
}

// ── Event Handlers ────────────────────────────────────────────────────────────

function attachTreeHandlers() {
    // Folders — toggle collapsed state + context menu
    document.querySelectorAll('.tree-item.folder').forEach(item => {
        item.addEventListener('click', async () => {
            const path    = item.getAttribute('data-path');
            const childEl = document.querySelector(`.folder-children[data-parent="${path}"]`);
            const chev    = item.querySelector('.chevron-icon');

            if (collapsedFolders.has(path)) {
                collapsedFolders.delete(path);
                childEl.classList.remove('collapsed');
                chev.classList.add('open');
            } else {
                collapsedFolders.add(path);
                childEl.classList.add('collapsed');
                chev.classList.remove('open');
            }

            await saveCollapsedState();
        });

        item.addEventListener('contextmenu', e => {
            showContextMenu(e, item.getAttribute('data-path'), 'folder');
        });
    });

    // Files — open in current or new tab + context menu
    document.querySelectorAll('.tree-item.file').forEach(item => {
        item.addEventListener('click', e => {
            openFileInTab(item.getAttribute('data-path'), e.ctrlKey || e.metaKey);
        });
        item.addEventListener('mousedown', e => {
            if (e.button === 1) {
                e.preventDefault();
                openFileInTab(item.getAttribute('data-path'), true);
            }
        });
        item.addEventListener('contextmenu', e => {
            showContextMenu(e, item.getAttribute('data-path'), 'file');
        });
    });

    // Drag & drop (sandbox only)
    attachDragDrop();
}

// ── Drag & Drop (Sandbox + GitHub) ───────────────────────────────────────────

function attachDragDrop() {
    const isAnon = window.currentUser && window.currentUser.isAnonymous;

    let draggedPath = null;

    // ── Draggable files ───────────────────────────────────────────────────────
    document.querySelectorAll('.tree-item.file').forEach(item => {
        item.addEventListener('dragstart', e => {
            draggedPath = item.getAttribute('data-path');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', draggedPath);
            setTimeout(() => item.classList.add('dragging'), 0);
        });

        item.addEventListener('dragend', () => {
            item.classList.remove('dragging');
            document.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
            draggedPath = null;
        });
    });

    // ── Folder drop targets ───────────────────────────────────────────────────
    document.querySelectorAll('.tree-item.folder').forEach(folder => {
        folder.addEventListener('dragover', e => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            folder.classList.add('drag-over');
        });

        folder.addEventListener('dragleave', e => {
            if (!folder.contains(e.relatedTarget)) {
                folder.classList.remove('drag-over');
            }
        });

        folder.addEventListener('drop', e => {
            e.preventDefault();
            e.stopPropagation();
            folder.classList.remove('drag-over');
            const src = draggedPath || e.dataTransfer.getData('text/plain');
            if (!src) return;

            const targetFolder = folder.getAttribute('data-path');
            const fileName     = src.split('/').pop();
            const newPath      = `${targetFolder}/${fileName}`;

            if (newPath === src) return;

            if (isAnon) {
                if (typeof sandboxMoveFile === 'function') sandboxMoveFile(src, newPath);
            } else {
                moveFileGitHub(src, newPath);
            }
        });
    });

    // ── Root (file tree background) as drop target ────────────────────────────
    const fileTree = document.getElementById('fileTree');
    fileTree.addEventListener('dragover', e => {
        if (!e.target.closest('.tree-item')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            fileTree.classList.add('drag-over-root');
        }
    });

    fileTree.addEventListener('dragleave', e => {
        if (!fileTree.contains(e.relatedTarget)) {
            fileTree.classList.remove('drag-over-root');
        }
    });

    fileTree.addEventListener('drop', e => {
        fileTree.classList.remove('drag-over-root');
        if (e.target.closest('.tree-item')) return;
        e.preventDefault();
        const src = draggedPath || e.dataTransfer.getData('text/plain');
        if (!src) return;
        const fileName = src.split('/').pop();
        if (src === fileName) return;

        if (isAnon) {
            if (typeof sandboxMoveFile === 'function') sandboxMoveFile(src, fileName);
        } else {
            moveFileGitHub(src, fileName);
        }
    });
}
