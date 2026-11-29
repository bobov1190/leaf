// Runs js/ai-agent.js in a vm with stubbed browser globals and the real sync client over a fake GitHub.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createClient } from '../js/modules/sync/client.js';
import { textToBase64, base64ToText } from '../js/modules/sync/codec.js';

const files = new Map();   // path -> { sha, text }
const calls = [];
let n = 0;
const res = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data });

async function fetch(url, opts = {}) {
    const method = opts.method || 'GET';
    const path = decodeURIComponent(url.split('/contents/')[1]);
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method, url, path });
    const f = files.get(path);
    if (method === 'GET') return f ? res(200, { sha: f.sha, size: f.text.length, content: textToBase64(f.text) }) : res(404, { message: 'Not Found' });
    if (method === 'PUT') {
        if (f && body.sha !== f.sha) return res(409, { message: 'sha mismatch' });
        if (!f && body.sha) return res(422, { message: 'sha wasn\'t supplied' });
        const sha = 'sha' + (++n);
        files.set(path, { sha, text: base64ToText(body.content) });
        return res(200, { content: { sha } });
    }
    if (method === 'DELETE') {
        if (!f || f.sha !== body.sha) return res(409, { message: 'sha mismatch' });
        files.delete(path);
        return res(200, {});
    }
}

const client = createClient({ getToken: () => 't', fetch });
const fileStructure = [];
const fileCache = new Map();
const sandbox = {
    console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    window: { LeafSync: { client }, leInstance: null },
    document: { getElementById: () => null, querySelector: () => null, addEventListener() {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, addEventListener() {} }) },
    getGithubAPI: () => 'https://api.github.com/repos/o/r',
    getActiveRepo: () => 'o/r',
    authHeaders: () => ({}),
    encodeBase64UTF8: textToBase64,
    decodeBase64UTF8: base64ToText,
    fileStructure, fileCache, linkCache: new Map(),
    currentFile: null, notifyState() {}, setState() {}, renderFileTree() {}, renderTabBar() {}, showToast() {},
    tabs: [],
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('../js/ai-agent.js', import.meta.url), 'utf8') + '\nglobalThis.__t = { agentCreateFile, agentUpdateFile, agentReadFile, agentDeleteFile };', sandbox);
const t = sandbox.__t;

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok  ' + name); };

await test('create writes through the client and encodes odd names', async () => {
    const r = await t.agentCreateFile('notes/a#b.md', 'héllo');
    assert.equal(r.success, true);
    assert.equal(files.get('notes/a#b.md').text, 'héllo');
    assert.ok(calls.at(-1).url.endsWith('/contents/notes/a%23b.md'));
    assert.equal((await t.agentCreateFile('notes/a#b.md', 'x')).error, 'File already exists: notes/a#b.md');
});

await test('update without cache fetches the sha, update of a missing file creates it', async () => {
    files.set('x.md', { sha: 'old', text: 'v1' });
    fileCache.delete('x.md');
    assert.equal((await t.agentUpdateFile('x.md', 'v2')).success, true);
    assert.equal(files.get('x.md').text, 'v2');
    assert.equal((await t.agentUpdateFile('fresh.md', 'new')).success, true);
    assert.equal(files.get('fresh.md').text, 'new');
});

await test('stale cached sha returns the GitHub error instead of overwriting', async () => {
    files.set('s.md', { sha: 'remote', text: 'remote text' });
    fileCache.set('s.md', { sha: 'stale', raw: 'old' });
    const r = await t.agentUpdateFile('s.md', 'mine');
    assert.ok(r.error);
    assert.equal(files.get('s.md').text, 'remote text');
});

await test('read: cache first, then GitHub, not found message', async () => {
    files.set('r.md', { sha: 'r1', text: 'body' });
    assert.equal((await t.agentReadFile('r.md')).content, 'body');
    assert.equal(fileCache.get('r.md').sha, 'r1');
    assert.equal((await t.agentReadFile('nope.md')).error, 'File not found: nope.md');
});

await test('delete: finds the sha itself, reports missing files', async () => {
    files.set('d.md', { sha: 'd1', text: 'bye' });
    assert.equal((await t.agentDeleteFile('d.md')).success, true);
    assert.equal(files.has('d.md'), false);
    assert.equal((await t.agentDeleteFile('d.md')).error, 'File not found: d.md');
});

console.log(`${passed} passed`);
