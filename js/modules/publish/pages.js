// ═══════════════════════════════════════════════════════════════════════════════
// publish/pages.js — GitHub Pages API. No DOM, no window; HTTP goes through
// `fetchFn` (defaults to the global fetch) so it can be tested with a fake.
// ═══════════════════════════════════════════════════════════════════════════════

export const canPublish = path => !!path && /\.html$/i.test(path);

const encodePath = path => path.split('/').map(encodeURIComponent).join('/');

/** Shareable URL of `path` under a Pages base URL; path segments are URL-encoded. */
export const fileUrl = (base, path) => base.replace(/\/$/, '') + '/' + encodePath(path);

const headers = token => ({
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
});

async function errorFrom(res, fallback) {
    const data = await res.json().catch(() => ({}));
    return new Error(data.message || `${fallback}: ${res.status}`);
}

export function createPages(fetchFn = (...a) => fetch(...a)) {
    /** Enables Pages for the repo. Safe to call when already enabled. */
    async function enable(owner, repo, token) {
        const res = await fetchFn(`https://api.github.com/repos/${owner}/${repo}/pages`, {
            method: 'POST',
            headers: { ...headers(token), 'Content-Type': 'application/json' },
            body: JSON.stringify({ source: { branch: 'main', path: '/' } }),
        });
        // 201 created · 409 / 422 already enabled
        if (res.status === 201 || res.status === 409 || res.status === 422) return;
        if (!res.ok) throw await errorFrom(res, 'GitHub Pages API error');
    }

    /** Pages base URL without a trailing slash. */
    async function baseUrl(owner, repo, token) {
        const fallback = `https://${owner}.github.io/${repo}`;
        const res = await fetchFn(`https://api.github.com/repos/${owner}/${repo}/pages`, { headers: headers(token) });
        if (res.status === 404) return fallback;      // not provisioned yet: URL works once deployed
        if (!res.ok) throw new Error(`Failed to read Pages info: ${res.status}`);
        const data = await res.json();
        return (data.html_url || fallback).replace(/\/$/, '');
    }

    return {
        async publish({ owner, repo, path, token }) {
            await enable(owner, repo, token);
            return fileUrl(await baseUrl(owner, repo, token), path);
        },
    };
}
