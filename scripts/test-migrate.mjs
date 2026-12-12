
// Runs _migrateSandboxToGitHub from js/auto-setup.js (real file, real sync client) over a fake GitHub.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { createClient } from '../js/modules/sync/client.js';

const files = new Map();
const puts = [];
const res = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data });
globalThis.fetch = async (url, opts = {}) => {
    const path = decodeURIComponent(url.split('/contents/')[1]);
    const body = JSON.parse(opts.body);
    puts.push({ url, path, auth: opts.headers.Authorization, body });
    if (files.has(path)) return res(422, { message: '"sha" wasn\'t supplied.' });
    files.set(path, Buffer.from(body.content, 'base64').toString('utf8'));
    return res(201, { content: { sha: 'sha' + files.size } });
};

const ls = new Map();
const toasts = [];
let loaded = 0;
const sandbox = {
    console, JSON, Promise,
    fileStructure: [],   // the real _autoOpenBestFile returns early on an empty tree
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) },
    showToast: (m, t) => toasts.push({ m, t }),
    loadRepository: async () => { loaded++; },
};
vm.createContext(sandbox);
const file = new URL('../js/auto-setup.js', import.meta.url);
const script = new vm.Script(fs.readFileSync(file, 'utf8') + '\nglobalThis.__m = _migrateSandboxToGitHub;', {
    filename: file.href,
    importModuleDynamically: vm.constants?.USE_MAIN_CONTEXT_DEFAULT_LOADER,
});
script.runInContext(sandbox);

ls.set('leaf_sandbox_files', JSON.stringify([
    { type: 'blob', path: 'Welcome #1.md' },
    { type: 'blob', path: 'dir/старая.md' },
    { type: 'tree', path: 'dir' },
]));
ls.set('leaf_sandbox_cnt_Welcome #1.md', 'héllo');
ls.set('leaf_sandbox_cnt_dir/старая.md', 'two');
files.set('dir/старая.md', 'ALREADY IN REPO');

await sandbox.__m('o', 'r', 'secret-token');

assert.equal(puts.length, 2);
assert.ok(puts[0].url.startsWith('https://api.github.com/repos/o/r/contents/Welcome%20%231.md'));
assert.equal(puts[0].auth, 'Bearer secret-token');
assert.equal(puts[0].body.sha, undefined);
assert.equal(files.get('Welcome #1.md'), 'héllo');
assert.equal(files.get('dir/старая.md'), 'ALREADY IN REPO', 'existing repo file must not be overwritten');
assert.equal(loaded, 1);
assert.match(toasts.at(-1).m, /^1 file\(s\) migrated/);
// the migrated file leaves the sandbox, the one that failed stays (with its folder entry and content)
const left = JSON.parse(ls.get('leaf_sandbox_files'));
assert.deepEqual(left.map(f => f.path).sort(), ['dir', 'dir/старая.md']);
assert.equal(ls.has('leaf_sandbox_cnt_Welcome #1.md'), false);
assert.equal(ls.get('leaf_sandbox_cnt_dir/старая.md'), 'two');
assert.ok(toasts.some(t => /1 file\(s\) could not be migrated/.test(t.m) && t.t === 'error'));

// second run: everything succeeds, the sandbox is cleared completely
files.delete('dir/старая.md');
await sandbox.__m('o', 'r', 'secret-token');
assert.equal(files.get('dir/старая.md'), 'two');
assert.equal(ls.has('leaf_sandbox_files'), false);
assert.equal(ls.has('leaf_sandbox_cnt_dir/старая.md'), false);
console.log('ok  sandbox migration: odd names, token passed, no overwrite, failed files stay until they upload');
