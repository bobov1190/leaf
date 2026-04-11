// ── Config ────────────────────────────────────────────────────────────────────
const GITHUB_REPO = 'bobov1190/notesld';
const GITHUB_API  = `https://api.github.com/repos/${GITHUB_REPO}`;

// ── State ─────────────────────────────────────────────────────────────────────
let fileStructure  = [];
let currentFile    = null;
let currentFileSha = null;
let isLoading      = false;
let isEditMode     = false;
let sidebarOpen    = true;

const fileCache      = new Map();
const linkCache      = new Map(); // path → [linked note names]
let collapsedFolders = new Set(JSON.parse(localStorage.getItem('collapsedFolders') || '[]'));

function saveCollapsedState() {
    localStorage.setItem('collapsedFolders', JSON.stringify([...collapsedFolders]));
}

// ── Auth ──────────────────────────────────────────────────────────────────────
function getToken() { return localStorage.getItem('github_token') || ''; }
function saveToken(t) { localStorage.setItem('github_token', t.trim()); }

function authHeaders(extra = {}) {
    const h = { 'Accept': 'application/vnd.github.v3+json', ...extra };
    const t = getToken();
    if (t) h['Authorization'] = `Bearer ${t}`;
    return h;
}

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    setupMarked();
    setupEventListeners();
    updateTokenStatus();
    if (!getToken()) showNoTokenBanner();
    else loadRepository();
});

function setupEventListeners() {
    document.getElementById('refreshBtn')   .addEventListener('click', refreshRepository);
    document.getElementById('editBtn')      .addEventListener('click', toggleEditMode);
    document.getElementById('saveBtn')      .addEventListener('click', saveFile);
    document.getElementById('cancelBtn')    .addEventListener('click', cancelEdit);
    document.getElementById('tokenBtn')     .addEventListener('click', openTokenModal);
    document.getElementById('tokenSaveBtn') .addEventListener('click', onTokenSave);
    document.getElementById('tokenCancelBtn').addEventListener('click', closeTokenModal);
    document.getElementById('tokenModal')   .addEventListener('click', e => {
        if (e.target === document.getElementById('tokenModal')) closeTokenModal();
    });
    document.getElementById('sidebarToggle').addEventListener('click', toggleSidebar);
    document.getElementById('graphBtn')     .addEventListener('click', openGraph);
    document.getElementById('graphCloseBtn').addEventListener('click', closeGraph);
}

// ── Sidebar Toggle ────────────────────────────────────────────────────────────
function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
    const sidebar = document.getElementById('sidebar');
    const toggle  = document.getElementById('sidebarToggle');
    sidebar.classList.toggle('collapsed', !sidebarOpen);
    toggle.classList.toggle('sidebar-open', sidebarOpen);
    toggle.title = sidebarOpen ? 'Скрыть панель' : 'Показать панель';
}

// ── Token ─────────────────────────────────────────────────────────────────────
function onTokenSave() {
    const val = document.getElementById('tokenInput').value.trim();
    if (!val) return;
    saveToken(val);
    closeTokenModal();
    showToast('Токен сохранён ✓');
    fileCache.clear(); linkCache.clear();
    loadRepository();
}

function showNoTokenBanner() {
    document.getElementById('fileTree').innerHTML = `
        <div style="padding:16px;font-size:12px;color:#9a9b9e;line-height:1.7;">
            <div style="margin-bottom:8px;color:#e06c75;font-weight:600;">⚠ Нужен GitHub токен</div>
            Нажмите 🔑 вверху чтобы добавить токен и загрузить репозиторий.
        </div>`;
}

function updateTokenStatus() {
    document.getElementById('tokenDot').classList.toggle('active', !!getToken());
}

function openTokenModal() {
    document.getElementById('tokenInput').value = getToken();
    document.getElementById('tokenModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('tokenInput').focus(), 50);
}

function closeTokenModal() {
    document.getElementById('tokenModal').classList.add('hidden');
    updateTokenStatus();
}

// ── Marked ────────────────────────────────────────────────────────────────────
function setupMarked() {
    marked.setOptions({
        highlight: (code, lang) => {
            if (lang && hljs.getLanguage(lang)) {
                try { return hljs.highlight(code, { language: lang }).value; } catch {}
            }
            return hljs.highlightAuto(code).value;
        },
        breaks: true, gfm: true
    });
}

// ── Repository ────────────────────────────────────────────────────────────────
async function refreshRepository() {
    const btn = document.getElementById('refreshBtn');
    btn.classList.add('loading');
    fileCache.clear(); linkCache.clear();
    await loadRepository();
    if (currentFile) await loadFile(currentFile, true);
    btn.classList.remove('loading');
}

async function loadRepository() {
    if (isLoading) return;
    isLoading = true;
    document.getElementById('fileTree').innerHTML =
        `<div class="loading"><div class="spinner"></div><div>Загрузка...</div></div>`;
    try {
        const res = await fetch(
            `${GITHUB_API}/git/trees/main?recursive=1&_=${Date.now()}`,
            { headers: authHeaders() }
        );
        if (res.status === 401) throw new Error('Токен недействителен (401).');
        if (res.status === 403) throw new Error('Доступ запрещён (403). Добавьте токен.');
        if (res.status === 404) throw new Error('Репозиторий не найден (404).');
        if (!res.ok) throw new Error(`GitHub API error: ${res.status}`);
        const data = await res.json();
        fileStructure = data.tree.filter(i =>
            i.type === 'tree' || (i.type === 'blob' && i.path.endsWith('.md'))
        );
        renderFileTree();
    } catch (err) {
        console.error(err);
        document.getElementById('fileTree').innerHTML = `
            <div class="error">${err.message}<br><br>
            <small style="cursor:pointer;text-decoration:underline" onclick="openTokenModal()">Настроить токен →</small></div>`;
    } finally {
        isLoading = false;
    }
}

// ── File Tree ─────────────────────────────────────────────────────────────────
function renderFileTree() {
    document.getElementById('fileTree').innerHTML = renderTreeHTML(buildTree(fileStructure));
    attachTreeHandlers();
}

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
                children: {}
            };
            cur = cur[part].children;
        });
    });
    return tree;
}

function renderTreeHTML(tree, level = 0) {
    let html = '';
    Object.entries(tree)
        .sort((a, b) => {
            const aF = a[1].type === 'tree', bF = b[1].type === 'tree';
            if (aF && !bF) return -1; if (!aF && bF) return 1;
            return a[0].localeCompare(b[0]);
        })
        .forEach(([, node]) => {
            const pad = `padding-left:${level * 16 + 10}px`;
            if (node.type === 'tree') {
                const col = collapsedFolders.has(node.path);
                html += `
                    <div class="tree-item folder" style="${pad}" data-path="${node.path}">
                        <svg class="chevron-icon ${col?'':'open'}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
                        <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/></svg>
                        <span>${node.name}</span>
                    </div>
                    <div class="folder-children ${col?'collapsed':''}" data-parent="${node.path}">${renderTreeHTML(node.children, level+1)}</div>`;
            } else if (node.name.endsWith('.md')) {
                html += `
                    <div class="tree-item file ${currentFile===node.path?'active':''}" style="${pad}" data-path="${node.path}">
                        <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                        <span>${node.name.replace('.md','')}</span>
                    </div>`;
            }
        });
    return html;
}

function attachTreeHandlers() {
    document.querySelectorAll('.tree-item.folder').forEach(item => {
        item.addEventListener('click', () => {
            const path = item.getAttribute('data-path');
            const childEl = document.querySelector(`.folder-children[data-parent="${path}"]`);
            const chev = item.querySelector('.chevron-icon');
            if (collapsedFolders.has(path)) {
                collapsedFolders.delete(path); childEl.classList.remove('collapsed'); chev.classList.add('open');
            } else {
                collapsedFolders.add(path); childEl.classList.add('collapsed'); chev.classList.remove('open');
            }
            saveCollapsedState();
        });
    });
    document.querySelectorAll('.tree-item.file').forEach(item => {
        item.addEventListener('click', () => {
            if (isEditMode) cancelEdit();
            const path = item.getAttribute('data-path');
            loadFile(path);
            document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
        });
    });
}

// ── Load File ─────────────────────────────────────────────────────────────────
async function loadFile(path, forceReload = false) {
    setEditButtons(false);
    if (!forceReload && fileCache.has(path)) {
        const c = fileCache.get(path);
        displayContent(c.fileName, c.folderPath, c.html);
        currentFileSha = c.sha; currentFile = path;
        setEditButtons(true); return;
    }
    document.getElementById('contentArea').innerHTML =
        `<div class="loading fade-in"><div class="spinner"></div><div>Загрузка...</div></div>`;
    try {
        const res = await fetch(
            `${GITHUB_API}/contents/${path}?_=${Date.now()}`,
            { headers: authHeaders() }
        );
        if (!res.ok) throw new Error(`Failed to load file: ${res.status}`);
        const data = await res.json();
        const markdown  = decodeBase64UTF8(data.content);
        const sha       = data.sha;
        const fileName  = path.split('/').pop().replace('.md', '');
        const folderPath = path.split('/').slice(0,-1).join(' / ');

        // Extract wiki links for graph
        const links = [];
        const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
        let m;
        while ((m = linkRe.exec(markdown)) !== null) links.push(m[1].trim());
        linkCache.set(path, links);

        const processed = markdown.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
            const [lp, dt] = link.split('|');
            return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
        });
        const html = marked.parse(processed);
        fileCache.set(path, { fileName, folderPath, html, markdown, sha });
        currentFileSha = sha; currentFile = path;
        displayContent(fileName, folderPath, html);
        setEditButtons(true);
    } catch (err) {
        console.error(err);
        document.getElementById('contentArea').innerHTML =
            `<div class="error fade-in"><strong>Ошибка загрузки файла</strong><br>${err.message}</div>`;
    }
}

function decodeBase64UTF8(b64) {
    const clean = b64.replace(/\s/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
}

function encodeBase64UTF8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => bin += String.fromCharCode(b));
    return btoa(bin);
}

// ── Display ───────────────────────────────────────────────────────────────────
function displayContent(fileName, folderPath, html) {
    document.getElementById('breadcrumb').textContent = folderPath || 'Home';
    document.getElementById('pageTitle').textContent  = fileName;
    document.getElementById('contentArea').innerHTML  =
        `<div class="markdown-content fade-in">${html}</div>`;
    attachWikiLinkHandlers();
}

function setEditButtons(show) {
    document.getElementById('editBtn').style.display   = show ? 'flex' : 'none';
    document.getElementById('saveBtn').style.display   = 'none';
    document.getElementById('cancelBtn').style.display = 'none';
}

// ── Edit ──────────────────────────────────────────────────────────────────────
function toggleEditMode() {
    if (!getToken()) { openTokenModal(); showToast('Сначала введите токен', 'error'); return; }
    isEditMode = true;
    const cached = fileCache.get(currentFile);
    document.getElementById('contentArea').innerHTML = `
        <div class="editor-wrap fade-in">
            <textarea id="mdEditor" spellcheck="false">${escapeHtml(cached?.markdown || '')}</textarea>
            <div class="editor-hint">Markdown · Ctrl+S сохранить · Esc отмена</div>
        </div>`;
    document.getElementById('editBtn').style.display   = 'none';
    document.getElementById('saveBtn').style.display   = 'flex';
    document.getElementById('cancelBtn').style.display = 'flex';
    const ta = document.getElementById('mdEditor');
    ta.focus();
    ta.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveFile(); }
        if (e.key === 'Tab') {
            e.preventDefault();
            const s = ta.selectionStart, en = ta.selectionEnd;
            ta.value = ta.value.substring(0, s) + '    ' + ta.value.substring(en);
            ta.selectionStart = ta.selectionEnd = s + 4;
        }
    });
}

function cancelEdit() {
    isEditMode = false;
    const c = fileCache.get(currentFile);
    if (c) displayContent(c.fileName, c.folderPath, c.html);
    setEditButtons(true);
}

async function saveFile() {
    if (!getToken()) { openTokenModal(); return; }
    if (!currentFile || !currentFileSha) return;
    const ta = document.getElementById('mdEditor');
    if (!ta) return;
    const newContent = ta.value;
    const saveBtn = document.getElementById('saveBtn');
    saveBtn.classList.add('loading');
    saveBtn.querySelector('span').textContent = 'Сохранение...';
    try {
        const res = await fetch(`${GITHUB_API}/contents/${currentFile}`, {
            method: 'PUT',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `Update ${currentFile.split('/').pop()}`,
                content: encodeBase64UTF8(newContent),
                sha: currentFileSha
            })
        });
        if (!res.ok) { const e = await res.json(); throw new Error(e.message || `HTTP ${res.status}`); }
        const data = await res.json();
        const newSha = data.content.sha;
        const fileName  = currentFile.split('/').pop().replace('.md','');
        const folderPath = currentFile.split('/').slice(0,-1).join(' / ');

        // Update link cache
        const links = [];
        const linkRe = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
        let m;
        while ((m = linkRe.exec(newContent)) !== null) links.push(m[1].trim());
        linkCache.set(currentFile, links);

        const processed = newContent.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
            const [lp, dt] = link.split('|');
            return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
        });
        const html = marked.parse(processed);
        fileCache.set(currentFile, { fileName, folderPath, html, markdown: newContent, sha: newSha });
        currentFileSha = newSha; isEditMode = false;
        displayContent(fileName, folderPath, html);
        setEditButtons(true);
        showToast('Сохранено ✓');
    } catch (err) {
        console.error(err); showToast(`Ошибка: ${err.message}`, 'error');
    } finally {
        saveBtn.classList.remove('loading');
        saveBtn.querySelector('span').textContent = 'Сохранить';
    }
}

// ── Wiki Links ────────────────────────────────────────────────────────────────
function attachWikiLinkHandlers() {
    document.querySelectorAll('.wiki-link').forEach(link => {
        link.addEventListener('click', e => {
            e.preventDefault();
            const name = link.getAttribute('data-note');
            const file = fileStructure.find(i =>
                i.path.split('/').pop().replace('.md','').toLowerCase() === name.toLowerCase() && i.type === 'blob'
            );
            if (file) {
                loadFile(file.path);
                document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
                const ti = document.querySelector(`.tree-item[data-path="${file.path}"]`);
                if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior:'smooth', block:'nearest' }); }
            }
        });
    });
}

// ── Graph View ────────────────────────────────────────────────────────────────
let graphSimulation = null;

async function openGraph() {
    const panel = document.getElementById('graphPanel');
    panel.classList.add('open');
    document.getElementById('graphLoading').style.display = 'flex';
    document.getElementById('graphSubtitle').textContent = 'Загрузка заметок...';

    // Get all .md files
    const mdFiles = fileStructure.filter(i => i.type === 'blob' && i.path.endsWith('.md'));

    // Load files not yet in linkCache (fetch content to extract links)
    let loaded = 0;
    const total = mdFiles.length;
    for (const f of mdFiles) {
        if (!linkCache.has(f.path)) {
            try {
                const res = await fetch(
                    `${GITHUB_API}/contents/${f.path}?_=${Date.now()}`,
                    { headers: authHeaders() }
                );
                if (res.ok) {
                    const data = await res.json();
                    const md   = decodeBase64UTF8(data.content);
                    const sha  = data.sha;
                    const links = [];
                    const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
                    let m;
                    while ((m = re.exec(md)) !== null) links.push(m[1].trim());
                    linkCache.set(f.path, links);
                    // Also cache full file data if not cached
                    if (!fileCache.has(f.path)) {
                        const fileName   = f.path.split('/').pop().replace('.md','');
                        const folderPath = f.path.split('/').slice(0,-1).join(' / ');
                        const processed  = md.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                            const [lp, dt] = link.split('|');
                            return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt||lp).trim()}</a>`;
                        });
                        fileCache.set(f.path, { fileName, folderPath, html: marked.parse(processed), markdown: md, sha });
                    }
                }
            } catch {}
        }
        loaded++;
        document.getElementById('graphSubtitle').textContent =
            `Загрузка заметок... ${loaded}/${total}`;
    }

    document.getElementById('graphLoading').style.display = 'none';
    renderGraph(mdFiles);
}

function closeGraph() {
    document.getElementById('graphPanel').classList.remove('open');
    if (graphSimulation) { graphSimulation.stop(); graphSimulation = null; }
    d3.select('#graphSvg').selectAll('*').remove();
}

function renderGraph(mdFiles) {
    const svg   = d3.select('#graphSvg');
    const W     = svg.node().clientWidth  || window.innerWidth;
    const H     = svg.node().clientHeight || window.innerHeight - 52;

    svg.selectAll('*').remove();

    // Build name → path map
    const nameToPath = {};
    mdFiles.forEach(f => {
        const name = f.path.split('/').pop().replace('.md','').toLowerCase();
        nameToPath[name] = f.path;
    });

    // Build nodes
    const nodes = mdFiles.map(f => ({
        id: f.path,
        name: f.path.split('/').pop().replace('.md',''),
        isCurrent: f.path === currentFile
    }));

    // Build edges from linkCache
    const links = [];
    const seen  = new Set();
    linkCache.forEach((linkedNames, sourcePath) => {
        linkedNames.forEach(name => {
            const targetPath = nameToPath[name.toLowerCase()];
            if (targetPath && targetPath !== sourcePath) {
                const key = [sourcePath, targetPath].sort().join('→');
                if (!seen.has(key)) { seen.add(key); links.push({ source: sourcePath, target: targetPath }); }
            }
        });
    });

    // Count connections per node for sizing
    const degree = {};
    links.forEach(l => {
        degree[l.source] = (degree[l.source] || 0) + 1;
        degree[l.target] = (degree[l.target] || 0) + 1;
    });

    // Colour by folder
    const folders = [...new Set(mdFiles.map(f => f.path.split('/').slice(0,-1).join('/')))];
    const palette = ['#7aa2f7','#bb9af7','#9ece6a','#f7768e','#e0af68','#2ac3de','#ff9e64','#73daca'];
    const colorMap = {};
    folders.forEach((folder, i) => { colorMap[folder] = palette[i % palette.length]; });

    const nodeColor = (d) => {
        const folder = d.id.split('/').slice(0,-1).join('/');
        return colorMap[folder] || '#7aa2f7';
    };

    // Zoom
    const g = svg.append('g');
    svg.call(d3.zoom().scaleExtent([.1, 4]).on('zoom', e => g.attr('transform', e.transform)));

    // Links
    const linkSel = g.append('g')
        .selectAll('line')
        .data(links)
        .join('line')
        .attr('class', 'graph-link')
        .attr('stroke-width', 1);

    // Nodes
    const nodeSel = g.append('g')
        .selectAll('g')
        .data(nodes)
        .join('g')
        .attr('class', 'graph-node')
        .call(d3.drag()
            .on('start', (e, d) => { if (!e.active) sim.alphaTarget(.3).restart(); d.fx = d.x; d.fy = d.y; })
            .on('drag',  (e, d) => { d.fx = e.x; d.fy = e.y; })
            .on('end',   (e, d) => { if (!e.active) sim.alphaTarget(0); d.fx = null; d.fy = null; })
        )
        .on('click', (e, d) => {
            closeGraph();
            loadFile(d.id);
            document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
            const ti = document.querySelector(`.tree-item[data-path="${d.id}"]`);
            if (ti) { ti.classList.add('active'); ti.scrollIntoView({ behavior:'smooth', block:'nearest' }); }
        });

    nodeSel.append('circle')
        .attr('r', d => 4 + Math.sqrt((degree[d.id] || 0)) * 2)
        .attr('fill', d => d.isCurrent ? '#f7768e' : nodeColor(d))
        .attr('fill-opacity', .9)
        .attr('stroke', '#18181a')
        .attr('stroke-width', 1.5);

    nodeSel.append('text')
        .attr('class', 'graph-label')
        .attr('x', 0)
        .attr('y', d => -(6 + Math.sqrt((degree[d.id] || 0)) * 2))
        .attr('text-anchor', 'middle')
        .text(d => d.name);

    // Simulation
    const sim = d3.forceSimulation(nodes)
        .force('link',   d3.forceLink(links).id(d => d.id).distance(80).strength(.4))
        .force('charge', d3.forceManyBody().strength(-180))
        .force('center', d3.forceCenter(W / 2, H / 2))
        .force('collision', d3.forceCollide(d => 8 + Math.sqrt((degree[d.id] || 0)) * 2))
        .on('tick', () => {
            linkSel
                .attr('x1', d => d.source.x).attr('y1', d => d.source.y)
                .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
            nodeSel.attr('transform', d => `translate(${d.x},${d.y})`);
        });

    graphSimulation = sim;

    const count = nodes.length;
    const edgeCount = links.length;
    document.getElementById('graphSubtitle').textContent =
        `${count} заметок · ${edgeCount} связей`;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function showToast(msg, type = 'success') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className   = `toast ${type} show`;
    setTimeout(() => t.classList.remove('show'), 3000);
}

function escapeHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Keyboard ──────────────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        if (isEditMode) cancelEdit();
        else if (document.getElementById('graphPanel').classList.contains('open')) closeGraph();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !isEditMode) {
        e.preventDefault(); refreshRepository();
    }
});
