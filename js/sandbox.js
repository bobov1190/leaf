// ═══════════════════════════════════════════════════════════════════════════════
// SANDBOX.JS — Local (anonymous) file storage using localStorage
// Provides: createSandboxFile, createSandboxFolder, loadSandboxFiles,
//           sandboxGetContent, sandboxSaveContent, sandboxMoveFile
// Patches:  loadFile → intercepts calls for anonymous users
// ═══════════════════════════════════════════════════════════════════════════════

(function () {
    'use strict';

    const FS_KEY      = 'leaf_sandbox_files';    // JSON array of {path, type, sha}
    const CONTENT_PFX = 'leaf_sandbox_cnt_';     // content per file path

    // ── Storage helpers ───────────────────────────────────────────────────────

    function sbGetFiles() {
        try { return JSON.parse(localStorage.getItem(FS_KEY) || '[]'); } catch { return []; }
    }

    function sbSaveFiles(arr) {
        try { localStorage.setItem(FS_KEY, JSON.stringify(arr)); } catch {}
    }

    window.sandboxGetContent = function (path) {
        return localStorage.getItem(CONTENT_PFX + path) || '';
    };

    window.sandboxSaveContent = function (path, content) {
        try { localStorage.setItem(CONTENT_PFX + path, content); } catch {}
    };

    // ── Load sandbox tree into global fileStructure and render ────────────────

    window.loadSandboxFiles = function () {
        // FIX: assign to the `let fileStructure` from state.js, NOT window.fileStructure
        fileStructure = sbGetFiles();

        // Show sandbox label in footer
        const footer = document.getElementById('vaultSubtitle');
        if (footer) footer.textContent = 'Sandbox (локально)';

        renderFileTree();
    };

    // ── Create file ───────────────────────────────────────────────────────────

    window.createSandboxFile = function (parentPath) {
        const name = window.prompt('Имя файла (например note.md):', 'note.md');
        if (!name || !name.trim()) return;
        const clean = name.trim();
        const path  = parentPath ? `${parentPath}/${clean}` : clean;

        const files = sbGetFiles();
        if (files.find(f => f.path === path)) {
            showToast('Файл уже существует', 'error');
            return;
        }

        const defaultContent = clean.match(/\.(md|markdown)$/i)
            ? `# ${clean.replace(/\.(md|markdown)$/i, '')}\n\n`
            : '';

        files.push({ path, type: 'blob', sha: 'sandbox' });
        sbSaveFiles(files);
        sandboxSaveContent(path, defaultContent);

        fileStructure = files; // FIX: update the actual let variable
        renderFileTree();

        // Open immediately
        setTimeout(() => openFileInTab(path), 100);
    };

    // ── Create folder ─────────────────────────────────────────────────────────

    window.createSandboxFolder = function (parentPath) {
        const name = window.prompt('Имя папки:', 'folder');
        if (!name || !name.trim()) return;
        const clean = name.trim();
        const path  = parentPath ? `${parentPath}/${clean}` : clean;

        const files = sbGetFiles();
        if (files.find(f => f.path === path)) {
            showToast('Папка уже существует', 'error');
            return;
        }

        files.push({ path, type: 'tree', sha: 'sandbox' });
        sbSaveFiles(files);

        fileStructure = files; // FIX: update the actual let variable
        renderFileTree();
        showToast(`Папка «${clean}» создана`);
    };

    // ── Move file (drag & drop support) ──────────────────────────────────────

    window.sandboxMoveFile = function (oldPath, newPath) {
        const files = sbGetFiles();
        const idx = files.findIndex(f => f.path === oldPath);
        if (idx === -1) return;

        if (files.find(f => f.path === newPath)) {
            showToast('Файл с таким именем уже существует в этой папке', 'error');
            return;
        }

        // Move content in localStorage
        const content = localStorage.getItem(CONTENT_PFX + oldPath) || '';
        localStorage.setItem(CONTENT_PFX + newPath, content);
        localStorage.removeItem(CONTENT_PFX + oldPath);

        // Update path in structure
        files[idx] = { ...files[idx], path: newPath };
        sbSaveFiles(files);
        fileStructure = files; // FIX: update the actual let variable

        // Update currentFile reference if open
        if (currentFile === oldPath) {
            currentFile = newPath;
        }

        renderFileTree();
        showToast('Файл перемещён');
    };

    // ── Render a sandbox file in the editor ───────────────────────────────────

    function renderSandboxFile(path) {
        const content    = sandboxGetContent(path);
        const fileName   = path.split('/').pop();
        const folderPath = path.split('/').slice(0, -1).join(' / ');

        let html;
        if (typeof isMarkdown === 'function' && isMarkdown(path)) {
            const processed = content.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                const [lp, dt] = link.split('|');
                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
            });
            html = `<div class="markdown-content">${marked.parse(processed)}</div>`;
        } else if (typeof buildCodeView === 'function') {
            html = buildCodeView(content, path);
        } else {
            html = `<pre style="padding:20px">${content}</pre>`;
        }

        fileCache.set(path, { fileName, folderPath, html, raw: content, sha: 'sandbox' });
        currentFile    = path;    // FIX: use let var from state.js
        currentFileSha = 'sandbox';

        displayContent(fileName, folderPath, html);
    }

    // ── Patch loadFile to intercept sandbox calls ─────────────────────────────

    const _origLoadFile = window.loadFile;
    window.loadFile = async function (path, forceReload) {
        if (window.currentUser && window.currentUser.isAnonymous) {
            return renderSandboxFile(path);
        }
        if (typeof _origLoadFile === 'function') {
            return _origLoadFile(path, forceReload);
        }
    };

    console.log('🗂️  Sandbox module loaded');
})();
