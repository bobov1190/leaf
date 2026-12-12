import { encodePath, base64ToText, base64ToBytes, bytesToBase64, textToBase64 } from './codec.js';

export class GitHubError extends Error {
    constructor(message, status, kind) {
        super(message);
        this.name = 'GitHubError';
        this.status = status;
        this.kind = kind;
    }
}

const REPO_RE = /^[^/\s]+\/[^/\s]+$/;

function kindOf(status, message, rateLeft) {
    if (status === 401) return 'auth';
    if (status === 403) return rateLeft === '0' ? 'rate' : 'auth';
    if (status === 404) return 'notfound';
    if (status === 409) return 'conflict';
    if (status === 422 && /\bsha\b/i.test(message)) return 'conflict';
    return 'http';
}

export function createClient({ getToken, fetch: fetchFn = (...a) => fetch(...a) }) {
    function headers(hasBody) {
        const h = { Accept: 'application/vnd.github+json' };
        if (hasBody) h['Content-Type'] = 'application/json';
        const token = getToken();
        if (token) h.Authorization = `Bearer ${token}`;
        return h;
    }

    async function request(repo, method, subpath, body) {
        if (!REPO_RE.test(String(repo || ''))) throw new GitHubError('No active repository', 0, 'norepo');
        let res;
        try {
            res = await fetchFn(`https://api.github.com/repos/${repo}${subpath}`, {
                method,
                headers: headers(!!body),
                body: body ? JSON.stringify(body) : undefined,
                cache: 'no-store',
            });
        } catch (err) {
            throw new GitHubError(err.message || 'Network error', 0, 'network');
        }
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            const message = data.message || `HTTP ${res.status}`;
            throw new GitHubError(message, res.status, kindOf(res.status, message, res.headers?.get?.('x-ratelimit-remaining')));
        }
        return res.json();
    }

    function repo(name) {
        async function getFile(path) {
            const data = await request(name, 'GET', `/contents/${encodePath(path)}`);
            if (Array.isArray(data)) throw new GitHubError(`${path} is a folder`, 0, 'http');
            let base64 = data.content || '';
            if (!base64 && data.size > 0) {
                base64 = (await request(name, 'GET', `/git/blobs/${data.sha}`)).content || '';
            }
            return { sha: data.sha, size: data.size, base64: base64.replace(/\s/g, '') };
        }

        async function readText(path) {
            const file = await getFile(path);
            return { text: base64ToText(file.base64), sha: file.sha };
        }

        async function getBytes(path) {
            return base64ToBytes((await getFile(path)).base64);
        }

        // Direct children of a folder. null when the folder does not exist (already gone).
        async function listDir(path) {
            try {
                const data = await request(name, 'GET', `/contents/${encodePath(path)}`);
                return Array.isArray(data) ? data : [];
            } catch (err) {
                if (err.kind === 'notfound') return null;
                throw err;
            }
        }

        async function putFile({ path, base64, sha, message }) {
            const body = { message, content: base64 };
            if (sha) body.sha = sha;
            const data = await request(name, 'PUT', `/contents/${encodePath(path)}`, body);
            return { sha: data.content.sha };
        }

        // sha of an existing file, or null if it does not exist. Does not need the file body.
        async function getSha(path) {
            try {
                const data = await request(name, 'GET', `/contents/${encodePath(path)}`);
                if (Array.isArray(data)) throw new GitHubError(`${path} is a folder`, 0, 'http');
                return data.sha || null;
            } catch (err) {
                if (err.kind === 'notfound') return null;
                throw err;
            }
        }

        // Upload raw bytes (Uint8Array). Overwrites an existing file using its current sha.
        async function putBytes({ path, bytes, message }) {
            const sha = await getSha(path);
            const fallback = `${sha ? 'Update' : 'Upload'} ${path.split('/').pop()} via Leaf`;
            return putFile({ path, base64: bytesToBase64(bytes), sha, message: message || fallback });
        }

        // Create a new text file. Never overwrites: GitHub answers 422 when the path exists,
        // which becomes a GitHubError with kind 'exists'.
        async function createText({ path, text, message }) {
            try {
                return await putFile({ path, base64: textToBase64(text), message: message || `Create ${path.split('/').pop()}` });
            } catch (err) {
                if (err.status === 422 && err.kind === 'conflict') throw new GitHubError(`File already exists: ${path}`, 422, 'exists');
                throw err;
            }
        }

        async function deleteFile({ path, sha, message }) {
            await request(name, 'DELETE', `/contents/${encodePath(path)}`, { message, sha });
        }

        async function moveFile({ from, to, message }) {
            const source = await getFile(from);
            const created = await putFile({ path: to, base64: source.base64, message: message || `Move ${from.split('/').pop()} → ${to}` });
            await deleteFile({ path: from, sha: source.sha, message: `Remove ${from.split('/').pop()} (moved)` });
            return { sha: created.sha };
        }

        // The whole repository tree in one request: [{ path, type, sha, size }]. `truncated` is
        // true when GitHub cut the list (very large repos); callers must not treat it as complete.
        async function getTree() {
            const data = await request(name, 'GET', '/git/trees/HEAD?recursive=1');
            return { tree: data.tree || [], truncated: !!data.truncated };
        }

        return { getFile, readText, getBytes, listDir, getSha, putFile, putBytes, createText, deleteFile, moveFile, getTree };
    }

    return { repo };
}
