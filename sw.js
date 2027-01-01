// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SW.JS â€” Service Worker: cache-first for assets, network-first for HTML
// Version bump the CACHE_NAME string to force a cache refresh.
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

// â”€â”€ Dev mode: set to true locally to disable caching â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// On prod this is always false (SW caches everything for speed/offline)
const DEV_MODE = false;

const CACHE_NAME = 'leaf-v90';

// Local app files to pre-cache on install
const PRECACHE = [
    '/',
    '/index.html',
    // CSS
    '/css/variables.css',
    '/css/layout.css',
    '/css/components.css',
    '/css/editor-styles.css',
    '/css/live-editor.css',
    '/css/command-palette.css',
    '/css/ai-chat.css',
    '/css/ai-chat-modern.css',
    '/css/ai-agent.css',
    '/css/viewers.css',
    // Core JS (always loaded)
    '/js/perf-utils.js',
    '/js/module-loader.js',
    '/js/tree-virtualizer.js',
    '/js/firebase-config.js',
    '/js/state.js',
    '/js/ui.js',
    '/js/firestore.js',
    '/js/github.js',
    '/js/token-crypto.js',
    '/js/auto-setup.js',
    '/js/filetree.js',
    '/js/renderer.js',
    '/js/editor.js',
    '/js/tabs.js',
    '/js/auth.js',
    '/js/editor-patch.js',
    '/js/autosave.js',
    '/js/main.js',
    '/js/setup-guide.js',
    '/js/onboarding.js',
    '/js/sandbox.js',
    '/js/upload.js',
    '/js/html-preview.js',
    // Planner module (ES modules composed in app/bootstrap.js)
    '/js/app/bootstrap.js',
    '/js/modules/planner/index.js',
    '/js/modules/planner/store.js',
    '/js/modules/planner/view.js',
    '/js/modules/planner/activity.js', '/js/modules/planner/home.js', '/js/modules/planner/tasks-api.js', '/js/ai-agent-planner.js',
    '/js/modules/reports/index.js',
    '/js/modules/reports/engine.js',
    '/js/modules/reports/client.js',
    '/js/modules/reports/store.js',
    '/js/modules/reports/view.js',
    '/js/modules/reports/cleanup.js',
    '/js/modules/reports/year.js',
    '/js/modules/reports/overview.js',
    '/js/modules/reports/presets.js', '/js/modules/products/index.js', '/js/modules/products/store.js', '/css/products.css', '/js/modules/hub/index.js', '/css/hub.css',
    '/js/modules/galaxy/index.js',
    '/js/modules/galaxy/engine.js',
    '/js/modules/galaxy/scene.js',
    '/js/modules/galaxy/view.js',
    '/js/modules/search/index.js',
    '/js/modules/search/engine.js',
    '/js/modules/search/indexer.js',
    '/js/modules/search/view.js',
    '/js/modules/notes/index.js',
    '/js/modules/notes/render.js',
    '/js/modules/publish/index.js',
    '/js/modules/publish/pages.js',
    '/js/modules/publish/view.js',
    '/js/modules/sync/index.js',
    '/js/modules/sync/client.js',
    '/js/modules/sync/codec.js',
    '/js/modules/sync/drafts.js',
    '/js/modules/sync/idb-store.js',
    '/js/modules/sync/mirror.js',
    '/js/modules/sync/offline-client.js',
    '/js/modules/sync/pull.js',
    '/js/modules/sync/queue.js',
    '/js/modules/sync/view.js',
    // Lazy-loaded modules (cached for offline)
    '/js/graph.js',
    '/js/ai-chat.js',
    '/js/ai-agent.js',
    '/js/md-live-preview.js',
    '/js/live-editor.js',
    '/js/command-palette.js',
    '/js/pdf-pptx-viewer.js',
    '/js/markdown-worker.js',
    '/css/planner.css',
    '/css/reports.css',
    '/css/galaxy.css',
    '/css/quick-access.css',
    '/js/quick-access.js', '/js/local-llm.js', '/js/voice-agent.js', '/css/voice.css'
];

// â”€â”€ Install: pre-cache app shell â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
self.addEventListener('install', event => {
    self.skipWaiting(); // activate immediately
    if (DEV_MODE) return; // skip precache in dev
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' }))))
    );
});

// â”€â”€ Activate: delete old caches â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

// â”€â”€ Fetch: cache strategy â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
self.addEventListener('fetch', event => {
    // DEV MODE: always fetch from network, never serve from cache
    if (DEV_MODE) {
        event.respondWith(fetch(event.request));
        return;
    }

    const req = event.request;
    const url = new URL(req.url);

    // Never intercept: GitHub API, Firebase, local LLM, auth flows
    if (
        url.hostname === 'api.github.com'       ||
        (url.hostname === '127.0.0.1' && url.port === '8080') ||
        url.hostname.includes('googleapis.com') ||
        url.hostname.includes('firebaseio.com') ||
        url.hostname.includes('firebaseapp.com') ||
        url.pathname.startsWith('/__/')          // Firebase auth redirect
    ) {
        return; // let browser handle normally
    }

    // HTML navigation â€” network-first (always get latest app shell)
    if (req.mode === 'navigate' || req.headers.get('Accept')?.includes('text/html')) {
        event.respondWith(
            fetch(req)
                .then(res => {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then(c => c.put(req, clone));
                    return res;
                })
                .catch(() => caches.match(req))
        );
        return;
    }

    // Everything else â€” cache-first, fill from network on miss
    event.respondWith(
        caches.match(req).then(cached => {
            if (cached) return cached;

            return fetch(req).then(res => {
                // Only cache successful responses from trusted CDNs and own origin
                if (res.ok && (
                    url.hostname === location.hostname            ||
                    url.hostname === 'cdnjs.cloudflare.com'      ||
                    url.hostname === 'cdn.jsdelivr.net'          ||
                    url.hostname === 'fonts.googleapis.com'      ||
                    url.hostname === 'fonts.gstatic.com'         ||
                    url.hostname === 'www.gstatic.com'
                )) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then(c => c.put(req, clone));
                }
                return res;
            });
        })
    );
});
