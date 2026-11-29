import assert from 'node:assert/strict';
import { bytesToBase64, base64ToBytes, textToBase64, base64ToText } from '../js/modules/sync/codec.js';
import { createClient } from '../js/modules/sync/client.js';
import { createQueue } from '../js/modules/sync/queue.js';

function fakeGitHub() {
    const files = new Map();
    const log = [];
    const state = { offline: false, putStatus: null };
    let n = 0;
    const json = (status, data, headers = {}) => ({ ok: status < 400, status, headers: { get: k => headers[k] ?? null }, json: async () => data });
    const wrap = b64 => b64.replace(/(.{60})/g, '$1\n');

    function seed(repo, path, bytes) {
        const sha = `sha${++n}`;
        files.set(`${repo}:${path}`, { sha, bytes: Buffer.from(bytes) });
        return sha;
    }

    async function fetch(url, opts = {}) {
        if (state.offline) throw new TypeError('Failed to fetch');
        const method = opts.method || 'GET';
        const [, repo, rest] = url.match(/^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)(\/.*)$/);
        const body = opts.body ? JSON.parse(opts.body) : null;
        log.push({ method, repo, rest, headers: opts.headers, cache: opts.cache, body });
        const blob = rest.match(/^\/git\/blobs\/(.+)$/);
        if (blob) {
            const f = [...files.values()].find(x => x.sha === blob[1]);
            return f ? json(200, { content: wrap(f.bytes.toString('base64')) }) : json(404, { message: 'Not Found' });
        }
        const path = decodeURIComponent(rest.match(/^\/contents\/(.+)$/)[1]);
        const key = `${repo}:${path}`;
        const f = files.get(key);
        if (method === 'GET') {
            if (!f) return json(404, { message: 'Not Found' });
            const big = f.bytes.length > 1000;
            return json(200, { sha: f.sha, size: f.bytes.length, content: big ? '' : wrap(f.bytes.toString('base64')) + '\n' });
        }
        if (state.putStatus) return json(state.putStatus, { message: 'forced' });
        if (method === 'PUT') {
            if (f && !body.sha) return json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
            if (f && body.sha !== f.sha) return json(409, { message: `${path} does not match ${f.sha}` });
            const sha = `sha${++n}`;
            files.set(key, { sha, bytes: Buffer.from(body.content, 'base64') });
            return json(f ? 200 : 201, { content: { sha } });
        }
        if (!f) return json(404, { message: 'Not Found' });
        if (body.sha !== f.sha) return json(409, { message: 'does not match' });
        files.delete(key);
        return json(200, {});
    }

    const text = (repo, path) => files.get(`${repo}:${path}`)?.bytes.toString('utf8');
    return { fetch, files, log, state, seed, text };
}

function fakeStore() {
    const map = new Map();
    return {
        map,
        put: async r => { map.set(r.path, structuredClone(r)); },
        get: async k => (map.has(k) ? structuredClone(map.get(k)) : undefined),
        delete: async k => { map.delete(k); },
        getAll: async () => [...map.values()].map(r => structuredClone(r)),
    };
}

function setup({ vault = 'o/r', online = true, token = 'tok' } = {}) {
    const gh = fakeGitHub();
    const store = fakeStore();
    const env = { vault, online, token };
    const events = { status: [], conflicts: [], synced: [], taken: [], drained: [], errors: [] };
    let clock = 0;
    const client = createClient({ getToken: () => env.token, fetch: gh.fetch });
    const queue = createQueue({
        store,
        client,
        getVault: () => (env.vault ? { owner: env.vault.split('/')[0], repo: env.vault.split('/')[1] } : null),
        getToken: () => env.token,
        isOnline: () => env.online,
        now: () => ++clock,
        emit: {
            onStatus: s => events.status.push(s),
            onConflict: r => events.conflicts.push(r.file),
            onSynced: i => events.synced.push(i.file),
            onRemoteTaken: i => events.taken.push(i.file),
            onDrained: c => events.drained.push(c),
            onError: e => events.errors.push(e.kind),
        },
    });
    return { gh, store, env, events, queue };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const putCalls = gh => gh.log.filter(c => c.method === 'PUT').length;

test('codec keeps bytes and unicode intact', () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 256);
    assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
    const text = 'Привет, мир — 🌿 «заметка»';
    assert.equal(base64ToText(textToBase64(text)), text);
    assert.equal(base64ToText('0K/QsQ==\n'), 'Яб');
});

test('client encodes the path, sends the token and bypasses the http cache', async () => {
    const gh = fakeGitHub();
    gh.seed('o/r', 'папка/моя заметка.md', 'hi');
    const api = createClient({ getToken: () => 'tok', fetch: gh.fetch }).repo('o/r');
    const file = await api.readText('папка/моя заметка.md');
    assert.equal(file.text, 'hi');
    const call = gh.log[0];
    assert.equal(call.rest, `/contents/${encodeURIComponent('папка')}/${encodeURIComponent('моя заметка.md')}`);
    assert.equal(call.headers.Authorization, 'Bearer tok');
    assert.equal(call.cache, 'no-store');
});

test('client maps failures to error kinds', async () => {
    const gh = fakeGitHub();
    const sha = gh.seed('o/r', 'a.md', 'x');
    const api = createClient({ getToken: () => 'tok', fetch: gh.fetch }).repo('o/r');
    await assert.rejects(api.getFile('nope.md'), e => e.kind === 'notfound' && e.status === 404);
    await assert.rejects(api.putFile({ path: 'a.md', base64: 'eA==', sha: 'wrong', message: 'm' }), e => e.kind === 'conflict');
    await assert.rejects(api.putFile({ path: 'a.md', base64: 'eA==', message: 'm' }), e => e.kind === 'conflict');
    gh.state.putStatus = 401;
    await assert.rejects(api.putFile({ path: 'a.md', base64: 'eA==', sha, message: 'm' }), e => e.kind === 'auth');
    gh.state.putStatus = null;
    gh.state.offline = true;
    await assert.rejects(api.getFile('a.md'), e => e.kind === 'network');
    await assert.rejects(createClient({ getToken: () => '', fetch: gh.fetch }).repo('default').getFile('a.md'), e => e.kind === 'norepo');

    const limited = status => createClient({
        getToken: () => 't',
        fetch: async () => ({ ok: false, status, headers: { get: () => (status === 403 ? '0' : null) }, json: async () => ({ message: 'x' }) }),
    }).repo('o/r').getFile('a.md');
    await assert.rejects(limited(403), e => e.kind === 'rate');
});

test('client reads files over 1 MB through the blob endpoint', async () => {
    const gh = fakeGitHub();
    const bytes = Uint8Array.from({ length: 2500 }, (_, i) => (i * 7) % 256);
    gh.seed('o/r', 'big.bin', bytes);
    const file = await createClient({ getToken: () => 't', fetch: gh.fetch }).repo('o/r').getFile('big.bin');
    assert.deepEqual(base64ToBytes(file.base64), bytes);
    assert.ok(gh.log.some(c => c.rest.startsWith('/git/blobs/')));
});

test('moveFile keeps binary bytes identical and creates before deleting', async () => {
    const gh = fakeGitHub();
    const bytes = Uint8Array.from([0x25, 0x50, 0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]);
    gh.seed('o/r', 'a.pdf', bytes);
    const api = createClient({ getToken: () => 't', fetch: gh.fetch }).repo('o/r');
    await api.moveFile({ from: 'a.pdf', to: 'folder/a.pdf' });
    assert.deepEqual(new Uint8Array(gh.files.get('o/r:folder/a.pdf').bytes), bytes);
    assert.equal(gh.files.has('o/r:a.pdf'), false);
    const methods = gh.log.map(c => c.method);
    assert.ok(methods.indexOf('PUT') < methods.indexOf('DELETE'));
});

test('getBytes returns exact binary content', async () => {
    const gh = fakeGitHub();
    const bytes = Uint8Array.from([0x25, 0x50, 0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]);
    gh.seed('o/r', 'a.pdf', bytes);
    const api = createClient({ getToken: () => 't', fetch: gh.fetch }).repo('o/r');
    assert.deepEqual(await api.getBytes('a.pdf'), bytes);
});

test('listDir returns children, [] for a file path and null when the folder is missing', async () => {
    const res = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data });
    const fetch = async url => {
        if (url.endsWith('/contents/notes')) return res(200, [{ type: 'file', path: 'notes/a.md', name: 'a.md', sha: 's1' }]);
        if (url.endsWith('/contents/a%20b.md')) return res(200, { sha: 'x', content: '' });
        return res(404, { message: 'Not Found' });
    };
    const api = createClient({ getToken: () => 't', fetch }).repo('o/r');
    assert.equal((await api.listDir('notes'))[0].name, 'a.md');
    assert.deepEqual(await api.listDir('a b.md'), []);
    assert.equal(await api.listDir('gone'), null);
});

test('moveFile onto an existing file fails and keeps the source', async () => {
    const gh = fakeGitHub();
    gh.seed('o/r', 'a.md', 'source');
    gh.seed('o/r', 'b.md', 'target');
    const api = createClient({ getToken: () => 't', fetch: gh.fetch }).repo('o/r');
    await assert.rejects(api.moveFile({ from: 'a.md', to: 'b.md' }), e => e.kind === 'conflict');
    assert.equal(gh.text('o/r', 'a.md'), 'source');
    assert.equal(gh.text('o/r', 'b.md'), 'target');
});

test('save online pushes to GitHub and clears the queue', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'old');
    const res = await t.queue.save('a.md', 'new', s0, 'my message');
    assert.equal(res.status, 'synced');
    assert.ok(res.sha && res.sha !== s0);
    assert.equal(t.gh.text('o/r', 'a.md'), 'new');
    assert.equal(t.store.map.size, 0);
    assert.deepEqual(t.events.status, ['local', 'syncing', 'synced']);
    assert.deepEqual(t.events.synced, ['a.md']);
    assert.equal(t.gh.log.find(c => c.method === 'PUT').body.message, 'my message');
});

test('offline save is queued and drained after reconnect', async () => {
    const t = setup({ online: false });
    const s0 = t.gh.seed('o/r', 'a.md', 'old');
    const res = await t.queue.save('a.md', 'new', s0);
    assert.equal(res.status, 'queued');
    assert.equal(t.store.map.size, 1);
    assert.equal(t.gh.log.length, 0);
    t.env.online = true;
    await t.queue.drain();
    assert.equal(t.gh.text('o/r', 'a.md'), 'new');
    assert.equal(t.store.map.size, 0);
    assert.deepEqual(t.events.drained, [1]);
});

test('drain pushes only the active vault and the same path in two vaults does not collide', async () => {
    const t = setup({ vault: 'o/a', online: false });
    const sa = t.gh.seed('o/a', 'x.md', 'A0');
    const sb = t.gh.seed('o/b', 'x.md', 'B0');
    await t.queue.save('x.md', 'A1', sa);
    t.env.vault = 'o/b';
    await t.queue.save('x.md', 'B1', sb);
    assert.equal(t.store.map.size, 2);
    t.env.online = true;
    t.env.vault = 'o/a';
    await t.queue.drain();
    assert.equal(t.gh.text('o/a', 'x.md'), 'A1');
    assert.equal(t.gh.text('o/b', 'x.md'), 'B0');
    assert.deepEqual([...t.store.map.values()].map(r => r.vault), ['o/b']);
});

test('a stale sha becomes a conflict and nothing is overwritten', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'base');
    t.gh.seed('o/r', 'a.md', 'remote edit');
    const res = await t.queue.save('a.md', 'mine', s0);
    assert.equal(res.status, 'conflict');
    assert.equal(t.gh.text('o/r', 'a.md'), 'remote edit');
    const record = [...t.store.map.values()][0];
    assert.equal(record.status, 'conflict');
    assert.equal(record.content, 'mine');
    assert.deepEqual(t.events.conflicts, ['a.md']);
    assert.equal(t.events.status.at(-1), 'conflict');

    t.gh.log.length = 0;
    await t.queue.drain();
    assert.equal(putCalls(t.gh), 0);
    assert.equal(t.events.conflicts.length, 2);
});

test('resolving with "mine" overwrites GitHub with the local version', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'base');
    t.gh.seed('o/r', 'a.md', 'remote edit');
    await t.queue.save('a.md', 'mine', s0);
    const key = [...t.store.map.keys()][0];
    const res = await t.queue.resolve(key, 'mine');
    assert.equal(res.status, 'synced');
    assert.equal(t.gh.text('o/r', 'a.md'), 'mine');
    assert.equal(t.store.map.size, 0);
});

test('resolving with "theirs" drops the local version', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'base');
    t.gh.seed('o/r', 'a.md', 'remote edit');
    await t.queue.save('a.md', 'mine', s0);
    const key = [...t.store.map.keys()][0];
    const res = await t.queue.resolve(key, 'theirs');
    assert.equal(res.status, 'theirs');
    assert.equal(t.gh.text('o/r', 'a.md'), 'remote edit');
    assert.equal(t.store.map.size, 0);
    assert.deepEqual(t.events.taken, ['a.md']);
});

test('a stale sha with identical remote content counts as synced', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'base');
    const s1 = t.gh.seed('o/r', 'a.md', 'same');
    const res = await t.queue.save('a.md', 'same', s0);
    assert.equal(res.status, 'synced');
    assert.equal(res.sha, s1);
    assert.equal(t.store.map.size, 0);
    assert.deepEqual(t.events.conflicts, []);
});

test('two quick saves of one file do not conflict with each other', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'base');
    const [r1, r2] = await Promise.all([t.queue.save('a.md', 'c1', s0), t.queue.save('a.md', 'c2', s0)]);
    assert.equal(r1.status, 'synced');
    assert.equal(r2.status, 'synced');
    assert.equal(t.gh.text('o/r', 'a.md'), 'c2');
    assert.equal(t.store.map.size, 0);
    assert.deepEqual(t.events.conflicts, []);
});

test('records from the old queue format still drain', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'old');
    await t.store.put({ path: 'a.md', content: 'legacy new', sha: s0, vault: 'o/r', ts: 1 });
    await t.queue.drain();
    assert.equal(t.gh.text('o/r', 'a.md'), 'legacy new');
    assert.equal(t.store.map.size, 0);
});

test('drain does nothing without a token, a vault or a connection', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'old');
    await t.store.put({ path: 'o/r\u0000a.md', file: 'a.md', content: 'x', sha: s0, vault: 'o/r', ts: 1, status: 'pending' });
    t.gh.log.length = 0;
    t.env.token = '';
    await t.queue.drain();
    t.env.token = 'tok';
    t.env.vault = null;
    await t.queue.drain();
    t.env.vault = 'o/r';
    t.env.online = false;
    await t.queue.drain();
    assert.equal(t.gh.log.length, 0);
    assert.equal(t.store.map.size, 1);
});

test('a network failure keeps the record and the next drain delivers it', async () => {
    const t = setup();
    const s0 = t.gh.seed('o/r', 'a.md', 'old');
    t.gh.state.offline = true;
    const res = await t.queue.save('a.md', 'n', s0);
    assert.equal(res.status, 'queued');
    assert.equal(res.kind, 'network');
    assert.equal(t.store.map.size, 1);
    assert.deepEqual(t.events.errors, ['network']);
    t.gh.state.offline = false;
    await t.queue.drain();
    assert.equal(t.gh.text('o/r', 'a.md'), 'n');
    assert.equal(t.store.map.size, 0);
});

test('an auth failure keeps records pending and stops the drain after the first one', async () => {
    const t = setup();
    const sa = t.gh.seed('o/r', 'a.md', 'a');
    const sb = t.gh.seed('o/r', 'b.md', 'b');
    t.gh.state.putStatus = 401;
    const r1 = await t.queue.save('a.md', 'a2', sa);
    await t.queue.save('b.md', 'b2', sb);
    assert.equal(r1.kind, 'auth');
    assert.deepEqual([...t.store.map.values()].map(r => r.status), ['pending', 'pending']);
    t.gh.log.length = 0;
    await t.queue.drain();
    assert.equal(putCalls(t.gh), 1);
    assert.equal(t.store.map.size, 2);
});

test('putBytes uploads a new binary file byte-for-byte, path with # ? % and spaces', async () => {
    const gh = fakeGitHub();
    const repo = createClient({ getToken: () => 'tok', fetch: gh.fetch }).repo('o/r');
    const bytes = new Uint8Array(70000).map((_, i) => (i * 7) % 256);
    const path = 'папка/my #1 100%?.pdf';
    const res = await repo.putBytes({ path, bytes });
    assert.ok(res.sha);
    assert.deepEqual(new Uint8Array(gh.files.get(`o/r:${path}`).bytes), bytes);
    const put = gh.log.find(c => c.method === 'PUT');
    assert.equal(put.body.sha, undefined);
    assert.equal(put.body.message, 'Upload my #1 100%?.pdf via Leaf');
});

test('putBytes overwrites an existing file using its current sha', async () => {
    const gh = fakeGitHub();
    const repo = createClient({ getToken: () => 'tok', fetch: gh.fetch }).repo('o/r');
    const old = gh.seed('o/r', 'a.pptx', new Uint8Array([1, 2, 3]));
    await repo.putBytes({ path: 'a.pptx', bytes: new Uint8Array([9, 8, 7]) });
    const put = gh.log.find(c => c.method === 'PUT');
    assert.equal(put.body.sha, old);
    assert.equal(put.body.message, 'Update a.pptx via Leaf');
    assert.deepEqual([...gh.files.get('o/r:a.pptx').bytes], [9, 8, 7]);
});

test('getSha: null for a missing file, sha for a big file without its body', async () => {
    const gh = fakeGitHub();
    const repo = createClient({ getToken: () => 'tok', fetch: gh.fetch }).repo('o/r');
    assert.equal(await repo.getSha('nope.md'), null);
    const big = gh.seed('o/r', 'big.bin', new Uint8Array(5000));
    assert.equal(await repo.getSha('big.bin'), big);
});

test('putBytes reports 401 and 403 as auth errors with their status', async () => {
    for (const status of [401, 403]) {
        const gh = fakeGitHub();
        const repo = createClient({ getToken: () => 'tok', fetch: gh.fetch }).repo('o/r');
        gh.state.putStatus = status;
        await assert.rejects(
            () => repo.putBytes({ path: 'x.pdf', bytes: new Uint8Array([1]) }),
            err => err.kind === 'auth' && err.status === status,
        );
    }
});

let failed = 0;
for (const [name, fn] of tests) {
    try {
        await fn();
        console.log('ok    ' + name);
    } catch (err) {
        failed++;
        console.log('FAIL  ' + name);
        console.log(err);
    }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} passed`);
process.exit(failed ? 1 : 0);
