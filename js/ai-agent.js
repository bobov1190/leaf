// ═══════════════════════════════════════════════════════════════
// AI-AGENT.JS — File-system tools for the AI agent
// Depends on: state.js, github.js (getGithubAPI, authHeaders,
//   encodeBase64UTF8, decodeBase64UTF8, fileStructure, fileCache)
//   ui.js (showToast), filetree.js (renderFileTree)
// ═══════════════════════════════════════════════════════════════

// ── Tool definitions (OpenRouter / OpenAI function-calling schema) ──────────

const AGENT_TOOLS = [
    {
        type: 'function',
        function: {
            name: 'create_file',
            description: 'Create a new file in the repository with the given content. Use for creating notes, code files, configs, etc.',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Full file path relative to repo root. Example: "projects/backend/README.md"'
                    },
                    content: {
                        type: 'string',
                        description: 'Text content to write into the file. Can be Markdown, code, or plain text.'
                    }
                },
                required: ['path', 'content']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'create_folder',
            description: 'Create a new folder (directory) in the repository. GitHub requires at least one file inside, so a .gitkeep placeholder is created automatically.',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Folder path relative to repo root. Example: "projects/backend"'
                    }
                },
                required: ['path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'delete_file',
            description: 'Permanently delete a file from the repository.',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Full file path to delete. Example: "old-notes/draft.md"'
                    }
                },
                required: ['path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'rename_file',
            description: 'Rename a file (keeps it in the same folder, just changes the name).',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Current full path of the file.'
                    },
                    new_name: {
                        type: 'string',
                        description: 'New filename only (not the full path). Example: "architecture.md"'
                    }
                },
                required: ['path', 'new_name']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'move_file',
            description: 'Move a file to a different folder in the repository.',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Current full path of the file.'
                    },
                    new_path: {
                        type: 'string',
                        description: 'New full path including filename. Example: "archive/2024/old-note.md"'
                    }
                },
                required: ['path', 'new_path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'read_file',
            description: 'Read the content of a specific file. Use this to understand existing files before modifying them.',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Full file path to read. Example: "README.md"'
                    }
                },
                required: ['path']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'update_file',
            description: 'Update/overwrite the complete content of an existing file.',
            parameters: {
                type: 'object',
                properties: {
                    path: {
                        type: 'string',
                        description: 'Full path of the file to update.'
                    },
                    content: {
                        type: 'string',
                        description: 'The new complete content for the file.'
                    }
                },
                required: ['path', 'content']
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'list_files',
            description: 'List all files and folders in the repository or in a specific folder.',
            parameters: {
                type: 'object',
                properties: {
                    folder: {
                        type: 'string',
                        description: 'Optional folder path to list. Leave empty or omit to list everything.'
                    }
                },
                required: []
            }
        }
    }
];

// ── Tool dispatcher ───────────────────────────────────────────────────────────

async function executeAgentTool(name, args) {
    switch (name) {
        case 'create_file':   return await agentCreateFile(args.path, args.content || '');
        case 'create_folder': return await agentCreateFolder(args.path);
        case 'delete_file':   return await agentDeleteFile(args.path);
        case 'rename_file':   return await agentRenameFile(args.path, args.new_name);
        case 'move_file':     return await agentMoveFile(args.path, args.new_path);
        case 'read_file':     return await agentReadFile(args.path);
        case 'update_file':   return await agentUpdateFile(args.path, args.content || '');
        case 'list_files':    return agentListFiles(args.folder || '');
        default:              return { error: `Unknown tool: ${name}` };
    }
}

// ── Tool implementations ──────────────────────────────────────────────────────

async function agentCreateFile(path, content) {
    const api = getGithubAPI();
    if (!api) return { error: 'No active repository' };

    if (fileStructure.find(i => i.path === path && i.type === 'blob')) {
        return { error: `File already exists: ${path}` };
    }

    try {
        const res = await fetch(`${api}/contents/${_encodePath(path)}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `AI: Create ${path.split('/').pop()}`,
                content: encodeBase64UTF8(content)
            })
        });
        if (!res.ok) {
            const e = await res.json().catch(() => ({}));
            return { error: e.message || `HTTP ${res.status}` };
        }
        const data = await res.json();
        const sha  = data.content?.sha;

        fileStructure.push({ path, type: 'blob', sha });
        fileCache.set(path, {
            raw: content, html: null, sha,
            fileName: path.split('/').pop(),
            folderPath: path.split('/').slice(0, -1).join(' / ')
        });
        _ensureFolderEntries(path);
        notifyState('fileStructure');
        renderFileTree();

        return { success: true, path, message: `Created "${path}"` };
    } catch (err) {
        return { error: err.message };
    }
}

async function agentCreateFolder(folderPath) {
    const keepPath = folderPath.replace(/\/+$/, '') + '/.gitkeep';
    const result   = await agentCreateFile(keepPath, '');
    if (result.error) return result;
    return { success: true, path: folderPath, message: `Created folder "${folderPath}"` };
}

async function agentDeleteFile(path) {
    const api = getGithubAPI();
    if (!api) return { error: 'No active repository' };

    let sha = fileCache.get(path)?.sha;
    if (!sha) {
        const entry = fileStructure.find(i => i.path === path);
        sha = entry?.sha;
    }
    if (!sha) {
        try {
            const r = await fetch(`${api}/contents/${_encodePath(path)}`, { headers: authHeaders() });
            if (!r.ok) return { error: `File not found: ${path}` };
            const d = await r.json();
            sha = d.sha;
        } catch (err) {
            return { error: err.message };
        }
    }

    try {
        const res = await fetch(`${api}/contents/${_encodePath(path)}`, {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `AI: Delete ${path.split('/').pop()}`,
                sha
            })
        });
        if (!res.ok) {
            const e = await res.json().catch(() => ({}));
            return { error: e.message || `HTTP ${res.status}` };
        }

        const idx = fileStructure.findIndex(i => i.path === path);
        if (idx !== -1) fileStructure.splice(idx, 1);
        notifyState('fileStructure');
        fileCache.delete(path);
        linkCache.delete(path);
        if (currentFile === path) setState('currentFile', null);

        renderFileTree();
        return { success: true, path, message: `Deleted "${path}"` };
    } catch (err) {
        return { error: err.message };
    }
}

async function agentRenameFile(path, newName) {
    const folder  = path.split('/').slice(0, -1).join('/');
    const newPath = folder ? `${folder}/${newName}` : newName;
    return agentMoveFile(path, newPath);
}

async function agentMoveFile(srcPath, destPath) {
    const api = getGithubAPI();
    if (!api) return { error: 'No active repository' };

    if (fileStructure.find(i => i.path === destPath && i.type === 'blob')) {
        return { error: `Destination already exists: ${destPath}` };
    }

    try {
        let raw = fileCache.get(srcPath)?.raw;
        let sha = fileCache.get(srcPath)?.sha;
        if (!raw) {
            const r = await fetch(`${api}/contents/${_encodePath(srcPath)}?_=${Date.now()}`, { headers: authHeaders() });
            if (!r.ok) return { error: `Source not found: ${srcPath}` };
            const d = await r.json();
            raw = decodeBase64UTF8(d.content);
            sha = d.sha;
        }

        const createRes = await fetch(`${api}/contents/${_encodePath(destPath)}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `AI: Move ${srcPath.split('/').pop()} to ${destPath}`,
                content: encodeBase64UTF8(raw)
            })
        });
        if (!createRes.ok) {
            const e = await createRes.json().catch(() => ({}));
            return { error: e.message || `Create failed: ${createRes.status}` };
        }
        const cd     = await createRes.json();
        const newSha = cd.content?.sha;

        const delRes = await fetch(`${api}/contents/${_encodePath(srcPath)}`, {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: `AI: Remove ${srcPath} (moved)`, sha })
        });
        if (!delRes.ok) {
            const e = await delRes.json().catch(() => ({}));
            return { error: e.message || `Delete failed: ${delRes.status}` };
        }

        const idx = fileStructure.findIndex(i => i.path === srcPath);
        if (idx !== -1) fileStructure[idx] = { path: destPath, type: 'blob', sha: newSha };
        else fileStructure.push({ path: destPath, type: 'blob', sha: newSha });
        notifyState('fileStructure');

        if (fileCache.has(srcPath)) {
            const c = fileCache.get(srcPath);
            fileCache.delete(srcPath);
            fileCache.set(destPath, {
                ...c,
                fileName:   destPath.split('/').pop(),
                folderPath: destPath.split('/').slice(0, -1).join(' / '),
                sha:        newSha
            });
        }
        if (linkCache.has(srcPath)) { linkCache.set(destPath, linkCache.get(srcPath)); linkCache.delete(srcPath); }
        tabs.forEach(t => { if (t.path === srcPath) t.path = destPath; });
        notifyState('tabs');
        if (currentFile === srcPath) {
            setState('currentFile', destPath);
            setState('currentFileSha', newSha);
        }
        _ensureFolderEntries(destPath);
        notifyState('fileStructure');
        renderFileTree();
        if (typeof renderTabBar === 'function') renderTabBar();

        return { success: true, from: srcPath, to: destPath, message: `Moved to "${destPath}"` };
    } catch (err) {
        return { error: err.message };
    }
}

async function agentReadFile(path) {
    const cached = fileCache.get(path);
    if (cached?.raw != null) return { success: true, path, content: cached.raw };

    const api = getGithubAPI();
    if (!api) return { error: 'No active repository' };

    try {
        const res = await fetch(`${api}/contents/${_encodePath(path)}?_=${Date.now()}`, { headers: authHeaders() });
        if (!res.ok) return { error: `File not found: ${path}` };
        const data    = await res.json();
        const content = decodeBase64UTF8(data.content);
        fileCache.set(path, {
            raw: content, html: null, sha: data.sha,
            fileName: path.split('/').pop(),
            folderPath: path.split('/').slice(0, -1).join(' / ')
        });
        return { success: true, path, content };
    } catch (err) {
        return { error: err.message };
    }
}

async function agentUpdateFile(path, content) {
    const api = getGithubAPI();
    if (!api) return { error: 'No active repository' };

    let sha = fileCache.get(path)?.sha;
    if (!sha) {
        try {
            const r = await fetch(`${api}/contents/${_encodePath(path)}?_=${Date.now()}`, { headers: authHeaders() });
            if (!r.ok) return agentCreateFile(path, content);
            const d = await r.json();
            sha = d.sha;
        } catch (err) { return { error: err.message }; }
    }

    try {
        const res = await fetch(`${api}/contents/${_encodePath(path)}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `AI: Update ${path.split('/').pop()}`,
                content: encodeBase64UTF8(content),
                sha
            })
        });
        if (!res.ok) {
            const e = await res.json().catch(() => ({}));
            return { error: e.message || `HTTP ${res.status}` };
        }
        const data   = await res.json();
        const newSha = data.content?.sha;

        const c = fileCache.get(path) || {};
        fileCache.set(path, { ...c, raw: content, sha: newSha });
        const idx = fileStructure.findIndex(i => i.path === path);
        if (idx !== -1) fileStructure[idx].sha = newSha;
        notifyState('fileStructure');

        if (currentFile === path && window.leInstance?.setValue) window.leInstance.setValue(content);

        return { success: true, path, message: `Updated "${path}"` };
    } catch (err) {
        return { error: err.message };
    }
}

function agentListFiles(folder) {
    const prefix = folder ? folder.replace(/\/+$/, '') + '/' : '';
    const items  = fileStructure.filter(i => prefix ? i.path.startsWith(prefix) : true);

    if (!items.length) return {
        success: true, files: [], folders: [],
        message: folder ? `Folder "${folder}" is empty or does not exist` : 'Repository is empty'
    };

    const files   = items.filter(i => i.type === 'blob').map(i => i.path);
    const folders = [...new Set(
        items.map(i => {
            const parts = i.path.slice(prefix.length).split('/');
            return parts.length > 1 ? prefix + parts[0] : null;
        }).filter(Boolean)
    )];

    return { success: true, files, folders, total: items.length };
}

// ── Private helpers ───────────────────────────────────────────────────────────

function _encodePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
}

function _ensureFolderEntries(filePath) {
    const parts = filePath.split('/');
    for (let i = 1; i < parts.length; i++) {
        const folderPath = parts.slice(0, i).join('/');
        if (!fileStructure.find(x => x.path === folderPath && x.type === 'tree')) {
            fileStructure.push({ path: folderPath, type: 'tree' });
        }
    }
}

// ── UI: Tool action cards in the chat bubble ──────────────────────────────────

function createToolCard(toolName, args, status, resultMsg) {
    const card = document.createElement('div');
    card.className = `agent-tool-card agent-tool-${status}`;

    const icons  = { create_file:'📄', create_folder:'📁', delete_file:'🗑', rename_file:'✏️', move_file:'📦', read_file:'👁', update_file:'💾', list_files:'📋' };
    const labels = { create_file:'Create file', create_folder:'Create folder', delete_file:'Delete file', rename_file:'Rename', move_file:'Move', read_file:'Read file', update_file:'Update file', list_files:'List files' };

    let argsStr = args.path || '';
    if (args.new_path) argsStr += ` → ${args.new_path}`;
    if (args.new_name) argsStr += ` → ${args.new_name}`;
    if (!args.path && args.folder !== undefined) argsStr = args.folder || '/';

    const statusIcon = status === 'running'
        ? '<span class="agent-spinner"></span>'
        : status === 'success' ? '✓' : '✕';

    card.innerHTML =
        `<span class="agent-tool-icon">${icons[toolName] || '🔧'}</span>` +
        `<span class="agent-tool-label">${labels[toolName] || toolName}</span>` +
        (argsStr ? `<code class="agent-tool-args">${escapeHtml(argsStr)}</code>` : '') +
        `<span class="agent-tool-status">${statusIcon}` +
        (resultMsg && status !== 'running' ? ` <span class="agent-tool-result">${escapeHtml(resultMsg)}</span>` : '') +
        `</span>`;

    return card;
}

function appendToolCard(bubble, toolName, args) {
    // Wrap first tool card in a group container
    let group = bubble.querySelector('.agent-tool-group');
    if (!group) {
        group = document.createElement('div');
        group.className = 'agent-tool-group';
        const lbl = document.createElement('div');
        lbl.className = 'agent-tool-group-label';
        lbl.textContent = 'Working…';
        group.appendChild(lbl);
        bubble.appendChild(group);
    }
    const card = createToolCard(toolName, args, 'running', '');
    group.appendChild(card);
    const list = document.getElementById('aiMessagesList');
    if (list) list.scrollTop = list.scrollHeight;
    return card;
}

function updateToolCard(card, status, resultMsg) {
    card.className = `agent-tool-card agent-tool-${status}`;
    const statusEl = card.querySelector('.agent-tool-status');
    if (!statusEl) return;
    const icon = status === 'success' ? '✓' : '✕';
    statusEl.innerHTML = icon + (resultMsg ? ` <span class="agent-tool-result">${escapeHtml(resultMsg)}</span>` : '');
}

function finalizeToolGroup(bubble) {
    const group = bubble.querySelector('.agent-tool-group');
    if (!group) return;
    const lbl = group.querySelector('.agent-tool-group-label');
    const hasError = group.querySelector('.agent-tool-error');
    if (lbl) lbl.textContent = hasError ? 'Some actions failed' : 'Done';
}
