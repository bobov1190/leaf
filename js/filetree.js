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

// ── Event Handlers ────────────────────────────────────────────────────────────

function attachTreeHandlers() {
    // Folders — toggle collapsed state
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
    });

    // Files — open in current or new tab
    document.querySelectorAll('.tree-item.file').forEach(item => {
        item.addEventListener('click', e => {
            openFileInTab(item.getAttribute('data-path'), e.ctrlKey || e.metaKey);
        });
        // Middle-click → always new tab
        item.addEventListener('mousedown', e => {
            if (e.button === 1) {
                e.preventDefault();
                openFileInTab(item.getAttribute('data-path'), true);
            }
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

            if (newPath === src) return; // already here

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
        if (e.target.closest('.tree-item')) return; // handled above
        e.preventDefault();
        const src = draggedPath || e.dataTransfer.getData('text/plain');
        if (!src) return;
        const fileName = src.split('/').pop();
        if (src === fileName) return; // already at root

        if (isAnon) {
            if (typeof sandboxMoveFile === 'function') sandboxMoveFile(src, fileName);
        } else {
            moveFileGitHub(src, fileName);
        }
    });
}
