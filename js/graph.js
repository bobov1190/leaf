// ═══════════════════════════════════════════════════════════════════════════════
// GRAPH.JS — D3 link graph view (note connections visualisation)
// Depends on: state.js, github.js (getGithubAPI, authHeaders, decodeBase64UTF8)
//             renderer.js (displayContent)
// External:   d3 v7
// ═══════════════════════════════════════════════════════════════════════════════

let graphSimulation = null;

// ── Open / Close ──────────────────────────────────────────────────────────────

/**
 * Opens the graph panel and pre-loads link data for all markdown files.
 * Files already in linkCache are skipped for speed.
 */
async function openGraph() {
    const panel = document.getElementById('graphPanel');
    panel.classList.add('open');
    document.getElementById('graphLoading').style.display = 'flex';
    document.getElementById('graphSubtitle').textContent  = 'Загрузка заметок...';

    const api     = getGithubAPI();
    const mdFiles = fileStructure.filter(i => i.type === 'blob' && isMarkdown(i.path));

    let loaded = 0;
    const total = mdFiles.length;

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

                    // Pre-populate file cache as a side-effect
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
            } catch (_) { /* skip unreadable files silently */ }
        }
        loaded++;
        document.getElementById('graphSubtitle').textContent = `Загрузка... ${loaded}/${total}`;
    }

    document.getElementById('graphLoading').style.display = 'none';
    renderGraph(mdFiles);
}

function closeGraph() {
    document.getElementById('graphPanel').classList.remove('open');
    if (graphSimulation) {
        graphSimulation.stop();
        graphSimulation = null;
    }
    d3.select('#graphSvg').selectAll('*').remove();
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderGraph(mdFiles) {
    const svg = d3.select('#graphSvg');
    const W   = svg.node().clientWidth  || window.innerWidth;
    const H   = svg.node().clientHeight || window.innerHeight - 52;
    svg.selectAll('*').remove();

    // Map lowercase note-name → file path for link resolution
    const nameToPath = {};
    mdFiles.forEach(f => {
        nameToPath[f.path.split('/').pop().replace(/\.(md|markdown)$/i, '').toLowerCase()] = f.path;
    });

    // Nodes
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
                if (!seen.has(key)) {
                    seen.add(key);
                    links.push({ source: sourcePath, target: targetPath });
                }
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

    // SVG setup with pan/zoom
    const g = svg.append('g');
    svg.call(
        d3.zoom().scaleExtent([0.1, 4]).on('zoom', e => g.attr('transform', e.transform))
    );

    // Links
    const linkSel = g.append('g')
        .selectAll('line').data(links).join('line')
        .attr('class', 'graph-link')
        .attr('stroke-width', 1);

    // Nodes
    const nodeSel = g.append('g')
        .selectAll('g').data(nodes).join('g')
        .attr('class', 'graph-node')
        .call(d3.drag()
            .on('start', (e, d) => { if (!e.active) sim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
            .on('drag',  (e, d) => { d.fx = e.x; d.fy = e.y; })
            .on('end',   (e, d) => { if (!e.active) sim.alphaTarget(0); d.fx = null; d.fy = null; })
        )
        .on('click', (_, d) => { closeGraph(); openFileInTab(d.id); });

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

    // Force simulation
    const sim = d3.forceSimulation(nodes)
        .force('link',      d3.forceLink(links).id(d => d.id).distance(100).strength(0.35))
        .force('charge',    d3.forceManyBody().strength(-220))
        .force('center',    d3.forceCenter(W / 2, H / 2))
        .force('collision', d3.forceCollide(d => 10 + Math.sqrt((degree[d.id] || 0)) * 2.5))
        .on('tick', () => {
            linkSel
                .attr('x1', d => d.source.x)
                .attr('y1', d => d.source.y)
                .attr('x2', d => d.target.x)
                .attr('y2', d => d.target.y);
            nodeSel.attr('transform', d => `translate(${d.x},${d.y})`);
        });

    graphSimulation = sim;
    document.getElementById('graphSubtitle').textContent =
        `${nodes.length} заметок · ${links.length} связей`;
}
