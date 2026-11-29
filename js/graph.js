// ═══════════════════════════════════════════════════════════════════════════════
// GRAPH.JS — D3 link graph view rendered inside a tab
// Depends on: state.js, github.js (getGithubAPI, authHeaders, decodeBase64UTF8)
//             tabs.js (openFileInTab, tabs, activeTabId, genTabId, renderTabBar)
// External:   d3 v7
// ═══════════════════════════════════════════════════════════════════════════════

let graphSimulation = null;

// ── Open ──────────────────────────────────────────────────────────────────────

/**
 * Opens the graph in a tab. If a graph tab already exists, switches to it.
 */
async function openGraph() {
    // Reuse existing graph tab if open
    const existing = tabs.find(t => t.path === '__graph__');
    if (existing) {
        switchTab(existing.id);
        return;
    }
    // Create new graph tab
    const id = genTabId();
    tabs.push({ id, path: '__graph__', scrollTop: 0 });
    notifyState('tabs');
    setState('activeTabId', id);
    renderTabBar();
    await showGraphInTab();
}

function closeGraph() {
    const graphTab = tabs.find(t => t.path === '__graph__');
    if (graphTab) closeTab(graphTab.id);
    if (graphSimulation) { graphSimulation.stop(); graphSimulation = null; }
}

// ── Show graph inside the active tab's contentArea ───────────────────────────

async function showGraphInTab() {
    const contentArea = document.getElementById('contentArea');
    if (!contentArea) return;

    // Update nav breadcrumb
    const fp = document.getElementById('navFilepath');
    if (fp) fp.innerHTML = `<span class="nav-fname">Graph View</span>`;

    // Stop any running simulation first
    if (graphSimulation) { graphSimulation.stop(); graphSimulation = null; }

    // Render skeleton immediately so the tab looks alive
    contentArea.innerHTML = `
        <div class="graph-tab-wrap">
            <svg id="graphTabSvg"></svg>
            <div class="graph-loading" id="graphTabLoading">
                <div class="spinner"></div>
                <span>Building connections…</span>
            </div>
        </div>`;

    // If no file structure loaded yet, just render empty graph
    const api = typeof getGithubAPI === 'function' ? getGithubAPI() : null;
    const mdFiles = (fileStructure || []).filter(i => i.type === 'blob' && isMarkdown(i.path));

    if (api && mdFiles.length > 0) {
        const total = mdFiles.length;
        let   loaded = 0;

        for (const f of mdFiles) {
            if (!linkCache.has(f.path)) {
                try {
                    const res = await fetch(`${api}/contents/${f.path}?_=${Date.now()}`, { headers: authHeaders() });
                    if (res.ok) {
                        const data  = await res.json();
                        const md    = decodeBase64UTF8(data.content);
                        const sha   = data.sha;
                        const links = [];
                        const re    = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
                        let m;
                        while ((m = re.exec(md)) !== null) links.push(m[1].trim());
                        linkCache.set(f.path, links);

                        if (!fileCache.has(f.path)) {
                            const fileName   = f.path.split('/').pop();
                            const folderPath = f.path.split('/').slice(0, -1).join(' / ');
                            const processed  = md.replace(/\[\[([^\]]+)\]\]/g, (_, link) => {
                                const [lp, dt] = link.split('|');
                                return `<a href="#" class="wiki-link" data-note="${lp.trim()}">${(dt || lp).trim()}</a>`;
                            });
                            fileCache.set(f.path, {
                                fileName, folderPath,
                                html: `<div class="markdown-content">${marked.parse(processed)}</div>`,
                                raw: md, sha,
                            });
                        }
                    }
                } catch (_) { /* skip */ }
            }
            loaded++;
            const sub = document.getElementById('graphSubtitle');
            if (sub) sub.textContent = `Loading… ${loaded}/${total}`;
        }
    }

    const loading = document.getElementById('graphTabLoading');
    if (loading) loading.style.display = 'none';

    renderGraph(mdFiles);
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderGraph(mdFiles) {
    const svgEl = document.getElementById('graphTabSvg');
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    const W   = svgEl.clientWidth  || 800;
    const H   = svgEl.clientHeight || 600;
    svg.selectAll('*').remove();

    // Map lowercase note-name → file path
    const nameToPath = {};
    mdFiles.forEach(f => {
        nameToPath[f.path.split('/').pop().replace(/\.(md|markdown)$/i, '').toLowerCase()] = f.path;
    });

    const nodes = mdFiles.map(f => ({
        id:        f.path,
        isCurrent: f.path === currentFile,
        name:      f.path.split('/').pop().replace(/\.(md|markdown)$/i, ''),
    }));

    // Edges (deduplicated, undirected)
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

    // Degree map for node sizing
    const degree = {};
    links.forEach(l => {
        degree[l.source] = (degree[l.source] || 0) + 1;
        degree[l.target] = (degree[l.target] || 0) + 1;
    });

    // Colour nodes by folder
    const folders  = [...new Set(mdFiles.map(f => f.path.split('/').slice(0, -1).join('/')))];
    const palette  = ['#7c6af7','#bb9af7','#3ec88c','#f7768e','#e0af68','#2ac3de','#ff9e64','#73daca'];
    const colorMap = {};
    folders.forEach((folder, i) => { colorMap[folder] = palette[i % palette.length]; });
    const nodeColor = d => colorMap[d.id.split('/').slice(0, -1).join('/')] || '#7c6af7';

    // Pan/zoom
    const g = svg.append('g');
    svg.call(d3.zoom().scaleExtent([0.1, 4]).on('zoom', e => g.attr('transform', e.transform)));

    const linkSel = g.append('g')
        .selectAll('line').data(links).join('line')
        .attr('class', 'graph-link')
        .attr('stroke-width', 1);

    const nodeSel = g.append('g')
        .selectAll('g').data(nodes).join('g')
        .attr('class', 'graph-node')
        .call(d3.drag()
            .on('start', (e, d) => { if (!e.active) sim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
            .on('drag',  (e, d) => { d.fx = e.x; d.fy = e.y; })
            .on('end',   (e, d) => { if (!e.active) sim.alphaTarget(0); d.fx = null; d.fy = null; })
        )
        // Click opens file in a NEW tab — graph tab stays open
        .on('click', (_, d) => openFileInTab(d.id, true));

    nodeSel.append('circle')
        .attr('r',            d => 4 + Math.sqrt((degree[d.id] || 0)) * 2)
        .attr('fill',         d => d.isCurrent ? '#f7768e' : nodeColor(d))
        .attr('fill-opacity', 0.9)
        .attr('stroke',       '#18181a')
        .attr('stroke-width', 1.5);

    nodeSel.append('text')
        .attr('class',       'graph-label')
        .attr('x',           0)
        .attr('y',           d => -(6 + Math.sqrt((degree[d.id] || 0)) * 2))
        .attr('text-anchor', 'middle')
        .text(d => d.name);

    const sim = d3.forceSimulation(nodes)
        .force('link',      d3.forceLink(links).id(d => d.id).distance(100).strength(0.35))
        .force('charge',    d3.forceManyBody().strength(-220))
        .force('center',    d3.forceCenter(W / 2, H / 2))
        .force('collision', d3.forceCollide(d => 10 + Math.sqrt((degree[d.id] || 0)) * 2.5))
        .on('tick', () => {
            linkSel
                .attr('x1', d => d.source.x).attr('y1', d => d.source.y)
                .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
            nodeSel.attr('transform', d => `translate(${d.x},${d.y})`);
        });

    graphSimulation = sim;

    // Update status bar with graph stats
    const statusLinks = document.getElementById('statusLinksText');
    const statusWords = document.getElementById('statusWordsText');
    if (statusLinks) statusLinks.textContent = `${nodes.length} notes`;
    if (statusWords) statusWords.textContent = `${links.length} connections`;


}
