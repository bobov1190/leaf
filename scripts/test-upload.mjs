
// Runs js/upload.js in a vm with stubbed browser globals and the real sync client over a fake GitHub.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createClient } from '../js/modules/sync/client.js';

const files = new Map();   // path -> { sha, bytes }
const calls = [];
const toasts = [];
const state = { putStatus: null, token: 'tok', repo: 'o/r', loaded: 0, tokenModal: 0 };
let n = 0;
const res = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data });

async function fetch(url, opts = {}) {
    const method = opts.method || 'GET';
    const path = decodeURIComponent(url.split('/contents/')[1]);
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method, path, body });
    const f = files.get(path);
    if (method === 'GET') return f ? res(200, { sha: f.sha, size: f.bytes.length, content: '' }) : res(404, { message: 'Not Found' });
    if (state.putStatus) return res(state.putStatus, { message: 'forced' });
    if (f && body.sha !== f.sha) return res(409, { message: 'sha mismatch' });
    const sha = 'sha' + (++n);
    files.set(path, { sha, bytes: Buffer.from(body.content, 'base64') });
    return res(200, { content: { sha } });
}

const client = createClient({ getToken: () => state.token, fetch });
const input = { style: {}, click() { this.done = this.onchange(); } };
const sandbox = {
    console, Uint8Array, Math,
    window: { LeafSync: { client } },
    document: {
        getElementById: id => (id === '_leafUploadInput' ? input : null),
        createElement: () => input,
        body: { appendChild() {} },
    },
    getTokenLocally: () => state.token,
    getActiveRepo: () => state.repo,
    currentFile: 'notes/open.md',
    showToast: (msg, type) => toasts.push({ msg, type }),
    openTokenModal: () => { state.tokenModal++; },
    loadRepository: async () => { state.loaded++; },
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('../js/upload.js', import.meta.url), 'utf8'), sandbox);
const pick = sandbox.window.pickAndUploadFiles;

const fakeFile = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer });
const bigFile = (name, size) => ({ name, size, arrayBuffer: async () => { throw new Error('must not be read'); } });

async function run(list) {
    calls.length = 0; toasts.length = 0; state.loaded = 0; state.tokenModal = 0;
    input.files = list;
    await pick();
    await input.done;
}
const reset = () => { files.clear(); state.putStatus = null; state.token = 'tok'; state.repo = 'o/r'; };

let passed = 0;
const test = async (name, fn) => { reset(); await fn(); passed++; console.log('ok  ' + name); };

await test('uploads binary bytes into the folder of the open file, odd name, reloads the tree', async () => {
    const bytes = Array.from({ length: 70000 }, (_, i) => (i * 13) % 256);
    await run([fakeFile('отчёт #1 100%.pdf.part', bytes)]);
    const stored = files.get('notes/отчёт #1 100%.pdf');
    assert.ok(stored, 'file stored under the cleaned name');
    assert.deepEqual([...stored.bytes], bytes);
    assert.equal(state.loaded, 1);
    assert.equal(toasts.at(-1).msg, 'Uploaded ✓');
});

await test('overwrites an existing file with its current sha', async () => {
    files.set('notes/a.pptx', { sha: 'old', bytes: Buffer.from([1]) });
    await run([fakeFile('a.pptx', [5, 6, 7])]);
    assert.equal(calls.find(c => c.method === 'PUT').body.sha, 'old');
    assert.deepEqual([...files.get('notes/a.pptx').bytes], [5, 6, 7]);
});

await test('a file at the repo root goes to the root when nothing nested is open', async () => {
    sandbox.currentFile = 'root.md';
    await run([fakeFile('x.png', [1, 2])]);
    sandbox.currentFile = 'notes/open.md';
    assert.ok(files.has('x.png'));
});

await test('401 shows the token message, opens the token modal and stops the batch', async () => {
    state.putStatus = 401;
    await run([fakeFile('a.pdf', [1]), fakeFile('b.pdf', [2])]);
    assert.equal(state.tokenModal, 1);
    assert.equal(calls.filter(c => c.method === 'PUT').length, 1);
    assert.match(toasts.at(-1).msg, /token missing or expired/);
    assert.equal(state.loaded, 0);
});

await test('403 reports missing write permission and continues with the next file', async () => {
    state.putStatus = 403;
    await run([fakeFile('a.pdf', [1]), fakeFile('b.pdf', [2])]);
    assert.equal(calls.filter(c => c.method === 'PUT').length, 2);
    assert.equal(toasts.filter(t => /Access denied \(403\)/.test(t.msg)).length, 2);
    assert.equal(state.tokenModal, 0);
});

await test('empty and oversized files are skipped without any network call', async () => {
    await run([fakeFile('empty.pdf', []), bigFile('huge.pdf', 51 * 1024 * 1024)]);
    assert.equal(calls.length, 0);
    assert.equal(toasts.filter(t => t.type === 'error').length, 2);
    assert.equal(state.loaded, 0);
});

await test('without a token it opens the token modal and never shows the file picker', async () => {
    state.token = '';
    input.done = undefined;
    toasts.length = 0; state.tokenModal = 0;
    await pick();
    assert.equal(input.done, undefined);
    assert.equal(state.tokenModal, 1);
    assert.equal(toasts.at(-1).msg, 'Set a GitHub token first');
});

console.log(`${passed} passed`);
