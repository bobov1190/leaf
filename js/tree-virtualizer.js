// ══════════════════════════════════════════════════════════════════
// TREE-VIRTUALIZER.JS — Virtual scrolling for large file trees
// Renders only visible items for instant performance with 10k+ files
// ══════════════════════════════════════════════════════════════════

const TreeVirtualizer = (() => {
    const ITEM_HEIGHT = 28; // Height of each tree item in pixels
    const BUFFER_SIZE = 10; // Extra items to render above/below viewport
    
    let flatList = []; // Flattened tree structure
    let container = null;
    let viewport = null;
    let scrollTop = 0;
    let containerHeight = 0;
    let isVirtualized = false;

    /**
     * Flatten tree structure into a linear list with depth info
     * @param {Object} tree - Nested tree structure
     * @param {number} depth - Current depth level
     * @returns {Array} Flattened list of nodes
     */
    function flattenTree(tree, depth = 0) {
        const result = [];
        
        Object.entries(tree)
            .sort((a, b) => {
                const aIsFolder = a[1].type === 'tree';
                const bIsFolder = b[1].type === 'tree';
                if (aIsFolder && !bIsFolder) return -1;
                if (!aIsFolder && bIsFolder) return 1;
                return a[0].localeCompare(b[0]);
            })
            .forEach(([, node]) => {
                result.push({ ...node, depth });
                
                if (node.type === 'tree' && !collapsedFolders.has(node.path)) {
                    result.push(...flattenTree(node.children, depth + 1));
                }
            });
        
        return result;
    }

    /**
     * Calculate which items should be visible based on scroll position
     */
    function getVisibleRange() {
        const startIndex = Math.max(0, Math.floor(scrollTop / ITEM_HEIGHT) - BUFFER_SIZE);
        const visibleCount = Math.ceil(containerHeight / ITEM_HEIGHT) + (BUFFER_SIZE * 2);
        const endIndex = Math.min(flatList.length, startIndex + visibleCount);
        
        return { startIndex, endIndex };
    }

    /**
     * Render only visible items
     */
    function renderVisibleItems() {
        if (!isVirtualized || flatList.length < 500) {
            // For small trees, render normally without virtualization
            return renderFullTree();
        }

        const { startIndex, endIndex } = getVisibleRange();
        const totalHeight = flatList.length * ITEM_HEIGHT;
        const offsetY = startIndex * ITEM_HEIGHT;
        
        let html = '';
        
        for (let i = startIndex; i < endIndex; i++) {
            const node = flatList[i];
            const pad = `padding-left:${node.depth * 16 + 10}px`;
            
            if (node.type === 'tree') {
                const isCollapsed = collapsedFolders.has(node.path);
                html += `
                    <div class="tree-item folder" style="${pad};position:absolute;top:${i * ITEM_HEIGHT}px;left:0;right:0;height:${ITEM_HEIGHT}px" 
                         data-path="${node.path}" droptarget="true">
                        <svg class="chevron-icon ${isCollapsed ? '' : 'open'}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                        </svg>
                        <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" 
                                  d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
                        </svg>
                        <span>${node.name}</span>
                    </div>`;
            } else {
                const ext = node.name.split('.').pop().toLowerCase();
                const displayName = (ext === 'md' || ext === 'markdown')
                    ? node.name.replace(/\.(md|markdown)$/i, '')
                    : node.name;
                
                html += `
                    <div class="tree-item file ${currentFile === node.path ? 'active' : ''}"
                         style="${pad};position:absolute;top:${i * ITEM_HEIGHT}px;left:0;right:0;height:${ITEM_HEIGHT}px" 
                         data-path="${node.path}" draggable="true">
                        ${getFileIcon(node.name)}
                        <span>${displayName}</span>
                    </div>`;
            }
        }

        
        viewport.innerHTML = html;
        viewport.style.height = `${totalHeight}px`;
        viewport.style.position = 'relative';
        
        return html;
    }

    /**
     * Fallback: render full tree without virtualization
     */
    function renderFullTree() {
        // Use original rendering logic from filetree.js
        if (typeof renderTreeHTML === 'function') {
            return renderTreeHTML(buildTree(fileStructure));
        }
        return '';
    }

    /**
     * Initialize virtualizer
     * @param {HTMLElement} containerEl - File tree container
     */
    function init(containerEl) {
        container = containerEl;
        containerHeight = container.clientHeight;
        
        // Only virtualize if tree is large enough
        isVirtualized = fileStructure.length > 500;
        
        if (!isVirtualized) return;
        
        // Create viewport if needed
        if (!viewport) {
            viewport = document.createElement('div');
            viewport.className = 'tree-viewport';
            container.appendChild(viewport);
        }
        
        // Flatten tree
        flatList = flattenTree(buildTree(fileStructure));
        
        // Setup scroll listener with debounce
        container.addEventListener('scroll', debounce(() => {
            scrollTop = container.scrollTop;
            renderVisibleItems();
            attachTreeHandlers();
        }, 16)); // ~60fps
        
        // Initial render
        renderVisibleItems();
    }

    /**
     * Update tree when structure changes
     */
    function update() {
        if (!isVirtualized) return;
        
        flatList = flattenTree(buildTree(fileStructure));
        renderVisibleItems();
    }

    // Public API
    return {
        init,
        update,
        renderVisibleItems,
        isActive: () => isVirtualized
    };
})();

// Make it globally available
window.TreeVirtualizer = TreeVirtualizer;

console.log('🌳 Tree virtualizer initialized');
