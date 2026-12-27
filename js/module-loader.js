// ══════════════════════════════════════════════════════════════════
// MODULE-LOADER.JS — Smart lazy loading system for all optional modules
// Loads modules on-demand to minimize initial bundle size
// ══════════════════════════════════════════════════════════════════

const ModuleLoader = (() => {
    const loadedModules = new Set();
    const loadingPromises = new Map();

    /**
     * Load a script dynamically and cache the promise
     * @param {string} src - Script source URL or path
     * @returns {Promise<void>}
     */
    function loadScript(src) {
        // Already loaded
        if (document.querySelector(`script[src="${src}"]`)) {
            return Promise.resolve();
        }

        // Currently loading
        if (loadingPromises.has(src)) {
            return loadingPromises.get(src);
        }

        // Start loading
        const promise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = () => {
                loadedModules.add(src);
                resolve();
            };
            script.onerror = () => reject(new Error(`Failed to load: ${src}`));
            document.head.appendChild(script);
        });

        loadingPromises.set(src, promise);
        return promise;
    }

    /**
     * Lazy load modules for Graph View (D3 + graph.js)
     */
    async function loadGraphModule() {
        if (loadedModules.has('graph')) return;
        
        // Load D3 if not already available
        if (typeof d3 === 'undefined') {
            try {
                await loadScript('https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js');
            } catch (e) {
                // CDN fallback
                await loadScript('https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js');
            }
        }
        await loadScript('js/graph.js');
        loadedModules.add('graph');
    }

    /**
     * Lazy load AI Chat module (+ AI Agent tools)
     */
    async function loadAiChatModule() {
        if (loadedModules.has('ai-chat')) return;

        // Load agent tools first so AGENT_TOOLS is defined before ai-chat.js runs
        await loadScript('js/ai-agent.js');
        await loadScript('js/ai-chat.js');
    await loadScript('js/ai-agent-planner.js');
        loadedModules.add('ai-chat');
    }

    /**
     * Lazy load PDF/PPTX viewer (pdf.js + JSZip + viewer)
     */
    async function loadViewerModule() {
        if (loadedModules.has('viewer')) return;
        
        await Promise.all([
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'),
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js')
        ]);
        await loadScript('js/pdf-pptx-viewer.js');
        loadedModules.add('viewer');
    }

    /**
     * Lazy load Live Editor (CodeMirror modes + live-editor.js)
     */
    async function loadLiveEditorModule() {
        if (loadedModules.has('live-editor')) return;
        
        // Load CodeMirror modes in parallel
        await Promise.all([
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/markdown/markdown.min.js'),
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/javascript/javascript.min.js'),
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/python/python.min.js'),
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/css/css.min.js'),
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/xml/xml.min.js'),
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/mode/htmlmixed/htmlmixed.min.js')
        ]);
        await loadScript('js/md-live-preview.js');
        await loadScript('js/live-editor.js');
        loadedModules.add('live-editor');
    }

    /**
     * Lazy load Command Palette
     */
    async function loadCommandPaletteModule() {
        if (loadedModules.has('command-palette')) return;
        
        await loadScript('js/command-palette.js');
        loadedModules.add('command-palette');
    }

    /**
     * Load all required modules for a file type
     * @param {string} filePath - Path to the file being opened
     */
    async function loadModulesForFile(filePath) {
        const ext = filePath.split('.').pop().toLowerCase();
        const promises = [];

        // Always load live editor for markdown/code
        if (['md', 'markdown', 'js', 'ts', 'py', 'css', 'html', 'json'].includes(ext)) {
            promises.push(loadLiveEditorModule());
        }

        // Load viewer for PDFs and presentations
        if (['pdf', 'pptx', 'ppt'].includes(ext)) {
            promises.push(loadViewerModule());
        }

        await Promise.all(promises);
    }

    // Public API
    return {
        loadGraphModule,
        loadAiChatModule,
        loadViewerModule,
        loadLiveEditorModule,
        loadCommandPaletteModule,
        loadModulesForFile,
        isLoaded: (module) => loadedModules.has(module)
    };
})();

// Make it globally available
window.ModuleLoader = ModuleLoader;

console.log('⚡ Module loader initialized');
