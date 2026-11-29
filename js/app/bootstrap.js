// ═══════════════════════════════════════════════════════════════════════════════
// app/bootstrap.js — composition root.
// The only place that knows both the feature modules and the legacy globals
// (github.js, ui.js). Modules get what they need as a plain `host` object.
// ═══════════════════════════════════════════════════════════════════════════════

import { createPlanner } from '../modules/planner/index.js';

const g = name => window[name];

function apiUrl(path) {
    const base = g('getGithubAPI')?.();
    return base ? `${base}/contents/${path.split('/').map(encodeURIComponent).join('/')}` : null;
}

function httpError(res, what) {
    const e = new Error(`${what}: HTTP ${res.status}`);
    e.status = res.status;
    return e;
}

let warnedAuth = false;
const warnAuth = () => {
    if (warnedAuth) return;
    warnedAuth = true;
    g('showToast')?.('Planner: GitHub refused the save. Check the token and that it can write to this repository', 'error');
};

const plannerHost = {
    localStorage: window.localStorage,
    now: () => Date.now(),
    getRepo: () => g('getActiveRepo')?.() || null,
    toast: (msg, type) => g('showToast')?.(msg, type),

    async readText(path) {
        const url = apiUrl(path);
        if (!url) return null;
        const res = await fetch(url, { headers: g('authHeaders')(), cache: 'no-store' });
        if (res.status === 404) return null;
        if (!res.ok) throw httpError(res, 'read');
        const json = await res.json();
        return { text: g('decodeBase64UTF8')(String(json.content || '').replace(/\n/g, '')), sha: json.sha };
    },

    async writeText(path, text, sha, message) {
        const url = apiUrl(path);
        if (!url) throw new Error('No active repository');
        const body = { message, content: g('encodeBase64UTF8')(text) };
        if (sha) body.sha = sha;
        const res = await fetch(url, {
            method: 'PUT',
            headers: g('authHeaders')({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            if (res.status === 401 || res.status === 403 || res.status === 404) warnAuth();
            throw httpError(res, 'write');
        }
        const json = await res.json();
        return { sha: json.content?.sha || null };
    },
};

const Planner = createPlanner(plannerHost);
window.Planner = Planner;   // inline onclick="Planner.…" handlers in index.html use this
Planner.init();
