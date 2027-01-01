// Leaf desktop shell: serves the bundled web app from a local http://localhost:<port> origin
// (so IndexedDB, the service worker and Firebase sign-in behave exactly like the hosted site)
// and shows it in a normal window. All offline-first logic lives in the web app itself.

const { app, BrowserWindow, dialog, shell, screen } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PORT = 47835; // fixed on purpose: a different port would be a different origin (and an empty database)
const ROOT = path.join(__dirname, 'app');

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
    '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.map': 'application/json',
    '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
};

function startServer() {
    const server = http.createServer((req, res) => {
        let pathname;
        try {
            pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        } catch {
            res.writeHead(400).end();
            return;
        }
        let file = path.normalize(path.join(ROOT, pathname));
        if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
            res.writeHead(403).end();
            return;
        }
        const stat = fs.existsSync(file) ? fs.statSync(file) : null;
        if (!stat) {
            // same rule as firebase.json: anything that is not a file opens the app
            file = path.join(ROOT, 'index.html');
        } else if (stat.isDirectory()) {
            const index = path.join(file, 'index.html');
            file = fs.existsSync(index) ? index : path.join(ROOT, 'index.html');
        }
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
        });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(PORT, 'localhost', () => resolve(server));
    });
}

const LLM_EXE = 'C:\\llama.cpp\\llama-server.exe';
const LLM_MODEL = 'D:\\AI\\LFM3-1.7B-Q5_K_M.gguf';
let llm = null;

async function startModel() {
    if (!fs.existsSync(LLM_EXE) || !fs.existsSync(LLM_MODEL)) return;
    const running = await fetch('http://127.0.0.1:8080/health', { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
    if (running) return;
    llm = spawn(LLM_EXE, ['-m', LLM_MODEL, '--alias', 'lfm3', '--host', '127.0.0.1', '--port', '8080', '-c', '16384', '-np', '1',
        '-t', '8', '-tb', '8', '-fa', 'on', '--reasoning', 'off', '--cache-reuse', '256', '--jinja'], { stdio: 'ignore', windowsHide: true });
    llm.on('error', () => { llm = null; });
}

// ── window position is remembered between launches ──────────────────────────
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
    const fallback = { width: 1360, height: 860 };
    try {
        const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
        const visible = screen.getAllDisplays().some(d => {
            const b = d.workArea;
            return s.x >= b.x - 50 && s.y >= b.y - 50 && s.x < b.x + b.width && s.y < b.y + b.height;
        });
        return visible ? s : { ...fallback, width: s.width || fallback.width, height: s.height || fallback.height };
    } catch {
        return fallback;
    }
}

function saveWindowState(win) {
    try {
        const maximized = win.isMaximized();
        const bounds = maximized ? win.getNormalBounds() : win.getBounds();
        fs.writeFileSync(stateFile(), JSON.stringify({ ...bounds, maximized }));
    } catch { /* not worth crashing for */ }
}

// Sign-in opens a popup (Firebase / GitHub). Everything else that wants a new window goes to the browser.
const POPUP_HOSTS = /(^|\.)(firebaseapp\.com|github\.com|google\.com|googleapis\.com|gstatic\.com)$/;

async function createWindow() {
    const state = loadWindowState();
    const win = new BrowserWindow({
        ...state,
        minWidth: 720,
        minHeight: 480,
        backgroundColor: '#1a1b1e',
        autoHideMenuBar: true,
        title: 'Leaf',
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
    });
    if (state.maximized) win.maximize();

    win.webContents.setWindowOpenHandler(({ url }) => {
        let host = '';
        try { host = new URL(url).hostname; } catch { /* handled below */ }
        if (POPUP_HOSTS.test(host)) return { action: 'allow' };
        if (/^https?:/.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
        if (new URL(url).origin === `http://localhost:${PORT}`) return;
        event.preventDefault();
        if (/^https?:/.test(url)) shell.openExternal(url);
    });

    win.on('close', () => saveWindowState(win));
    // F12 / Ctrl+Shift+I open the developer tools (handy for checking what the offline copy holds)
    win.webContents.on('before-input-event', (event, input) => {
        const f12 = input.type === 'keyDown' && input.key === 'F12';
        const combo = input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i';
        if (f12 || combo) {
            win.webContents.toggleDevTools();
            event.preventDefault();
        }
    });
    await win.webContents.session.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
    win.loadURL(`http://localhost:${PORT}/`);
    return win;
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    let win = null;
    app.on('second-instance', () => {
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.focus();
    });

    app.whenReady().then(async () => {
        try {
            await startServer();
        } catch (err) {
            dialog.showErrorBox('Leaf cannot start', err.code === 'EADDRINUSE'
                ? `Port ${PORT} is used by another program. Close it and start Leaf again.`
                : String(err.message || err));
            app.quit();
            return;
        }
        startModel();
        win = await createWindow();
    });

    app.on('window-all-closed', () => app.quit());
    app.on('will-quit', () => llm?.kill());
}
