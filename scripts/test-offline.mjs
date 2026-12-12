// Offline-first sync: mirror, pull, local-wins conflicts, queued create/delete/move.
// Run:  node scripts/test-offline.mjs
import assert from 'node:assert/strict';
import { textToBase64, base64ToText } from '../js/modules/sync/codec.js';
import { createClient } from '../js/modules/sync/client.js';
import { createQueue } from '../js/modules/sync/queue.js';
import { createMirror } from '../js/modules/sync/mirror.js';
import { createPuller } from '../js/modules/sync/pull.js';
import { createOfflineClient } from '../js/modules/sync/offline-client.js';

function fakeGitHub() {
    const files = new Map();
    const log = [];
    const state = { offline: false, truncated: false };
    let n = 0;
    const json = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data });
    const wrap = b64 => b64.replace(/(.{60})/g, '$1\n');

    const seed = (repo, path, text) => {
        const sha = `sha${++n}`;
        files.set(`${repo}:${path}`, { sha, bytes: Buffer.from(text) });
        return sha;
    };
    const drop = (repo, path) => files.delete(`${repo}:${path}`);

    async function fetch(url, opts = {}) {
        if (state.offline) throw new TypeError('Failed to fetch');
        const method = opts.method || 'GET';
        const [, repo, rest] = url.match(/^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)(\/.*)$/);
        const body = opts.body ? JSON.parse(opts.body) : null;
        log.push({ method, rest, body });

        if (rest.startsWith('/git/trees/')) {
            const tree = [...files.entries()]
                .filter(([k]) => k.startsWith(`${repo}:`))
                .map(([k, f]) => ({ path: k.slice(repo.length + 1), type: 'blob', sha: f.sha, size: f.bytes.length }));
            return json(200, { tree, truncated: state.truncated });
        }
        const path = decodeURIComponent(rest.match(/^\/contents\/(.+)$/)[1]);
        const key = `${repo}:${path}`;
        const f = files.get(key);
        if (method === 'GET') {
            if (!f) return json(404, { message: 'Not Found' });
            return json(200, { sha: f.sha, size: f.bytes.length, content: wrap(f.bytes.toString('base64')) + '\n' });
        }
        if (method === 'PUT') {
            if (f && !body.sha) return json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
            if (f && body.sha !== f.sha) return json(409, { message: `${path} does not match ${f.sha}` });
            if (!f && body.sha) return json(404, { message: 'Not Found' });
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
    return { fetch, files, log, state, seed, drop, text };
}

function fakeStore() {
    const map = new Map();
    return {
        map,
        put: async r => { map.set(r.path, structuredClone(r)); },
        get: async k => (map.has(k) ? structuredClone(map.get(k)) : undefined),
        delete: async k => { map.delete(k); },
        getAll: async () => [...map.values()].map(r => structuredClone(r)),
        scan: async mapper => [...map.values()].map(r => mapper(structuredClone(r))).filter(x => x !== undefined),
    };
}

const V = 'o/r';

function setup({ policy = 'mine', online = true } = {}) {
    const gh = fakeGitHub();
    const env = { online, token: 'tok' };
    const events = { overwritten: [], pulled: [], deleted: [], errors: [] };
    let clock = 0;
    const now = () => ++clock;
    const store = fakeStore();
    const mirror = createMirror({ store: fakeStore(), meta: fakeStore(), now });
    const raw = createClient({ getToken: () => env.token, fetch: gh.fetch });
    const queue = createQueue({
        store,
        client: raw,
        mirror,
        getVault: () => ({ owner: 'o', repo: 'r' }),
        getToken: () => env.token,
        isOnline: () => env.online,
        conflictPolicy: () => policy,
        now,
        emit: {
            onOverwritten: i => events.overwritten.push(i.file),
            onDeleted: i => events.deleted.push(i.file),
            onError: e => events.errors.push(e.kind),
        },
    });
    const puller = createPuller({ mirror, client: raw, queue, isWanted: () => true, emit: { onPulled: r => events.pulled.push(r) } });
    const client = createOfflineClient({ client: raw, mirror, queue, isOnline: () => env.online });
    return { gh, env, events, store, mirror, queue, puller, client, api: client.repo(V) };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ── local wins ───────────────────────────────────────────────────────────────

test('local wins: a stale sha overwrites the remote change and logs what it replaced', async () => {
    const t = setup();
    const s0 = t.gh.seed(V, 'a.md', 'base');
    t.gh.drop(V, 'a.md');
    const s1 = t.gh.seed(V, 'a.md', 'remote edit');
    assert.notEqual(s0, s1);
    const res = await t.queue.save('a.md', 'my edit', s0);
    assert.equal(res.status, 'synced');
    assert.equal(t.gh.text(V, 'a.md'), 'my edit');
    assert.deepEqual(t.events.overwritten, ['a.md']);
    const log = await t.mirror.overwrites(V);
    assert.equal(log.length, 1);
    assert.equal(log[0].overwrittenSha, s1);
    assert.equal(t.store.map.size, 0);
});

test('local wins: a file deleted on GitHub is recreated from the local edit', async () => {
    const t = setup();
    const s0 = t.gh.seed(V, 'a.md', 'base');
    t.gh.drop(V, 'a.md');
    const res = await t.queue.save('a.md', 'my edit', s0);
    assert.equal(res.status, 'synced');
    assert.equal(t.gh.text(V, 'a.md'), 'my edit');
});

test('same content on both sides is not an overwrite', async () => {
    const t = setup();
    const s0 = t.gh.seed(V, 'a.md', 'base');
    t.gh.drop(V, 'a.md');
    t.gh.seed(V, 'a.md', 'same');
    await t.queue.save('a.md', 'same', s0);
    assert.deepEqual(t.events.overwritten, []);
});

test('the ask policy still parks the file as a conflict', async () => {
    const t = setup({ policy: 'ask' });
    const s0 = t.gh.seed(V, 'a.md', 'base');
    t.gh.drop(V, 'a.md');
    t.gh.seed(V, 'a.md', 'remote edit');
    const res = await t.queue.save('a.md', 'my edit', s0);
    assert.equal(res.status, 'conflict');
    assert.equal(t.gh.text(V, 'a.md'), 'remote edit');
});

// ── queued create / delete / move ────────────────────────────────────────────

test('delete wins even when the file changed on GitHub meanwhile', async () => {
    const t = setup();
    const s0 = t.gh.seed(V, 'a.md', 'base');
    t.gh.drop(V, 'a.md');
    t.gh.seed(V, 'a.md', 'remote edit');
    await t.queue.enqueue({ vault: V, file: 'a.md', kind: 'delete', sha: s0 });
    await t.queue.drain();
    assert.equal(t.gh.files.has(`${V}:a.md`), false);
    assert.equal(t.store.map.size, 0);
    assert.deepEqual(t.events.deleted, ['a.md']);
});

test('deleting a file that is already gone from GitHub just finishes', async () => {
    const t = setup();
    await t.queue.enqueue({ vault: V, file: 'ghost.md', kind: 'delete' });
    await t.queue.drain();
    assert.equal(t.store.map.size, 0);
});

test('offline: create is saved locally, shows in the tree, reads back, and drains later', async () => {
    const t = setup({ online: false });
    const res = await t.api.createText({ path: 'notes/new.md', text: '# hi' });
    assert.equal(res.queued, true);
    assert.deepEqual((await t.mirror.tree(V)).map(i => i.path), ['notes', 'notes/new.md']);
    assert.equal((await t.api.readText('notes/new.md')).text, '# hi');
    await assert.rejects(() => t.api.createText({ path: 'notes/new.md', text: 'again' }), e => e.kind === 'exists');
    assert.equal(t.gh.log.length, 0);

    t.env.online = true;
    await t.queue.drain();
    assert.equal(t.gh.text(V, 'notes/new.md'), '# hi');
    assert.equal(t.store.map.size, 0);
    assert.equal((await t.mirror.get(V, 'notes/new.md')).dirty, false);
});

test('offline: delete hides the file at once and removes it on GitHub later', async () => {
    const t = setup();
    t.gh.seed(V, 'a.md', 'x');
    await t.puller.pull(V);
    t.env.online = false;
    await t.api.deleteFile({ path: 'a.md', sha: (await t.mirror.get(V, 'a.md')).sha });
    assert.deepEqual(await t.mirror.tree(V), []);
    await assert.rejects(() => t.api.getFile('a.md'), e => e.kind === 'notfound');
    t.env.online = true;
    await t.queue.drain();
    assert.equal(t.gh.files.has(`${V}:a.md`), false);
    assert.equal((await t.mirror.list(V)).length, 0);
});

test('offline: move is a queued upload plus delete, delivered upload first', async () => {
    const t = setup();
    t.gh.seed(V, 'old.md', 'body');
    await t.puller.pull(V);
    t.env.online = false;
    await t.api.moveFile({ from: 'old.md', to: 'dir/new.md' });
    assert.deepEqual((await t.mirror.tree(V)).filter(i => i.type === 'blob').map(i => i.path), ['dir/new.md']);
    t.env.online = true;
    t.gh.log.length = 0;
    await t.queue.drain();
    const writes = t.gh.log.filter(c => c.method !== 'GET').map(c => `${c.method} ${decodeURIComponent(c.rest)}`);
    assert.deepEqual(writes, ['PUT /contents/dir/new.md', 'DELETE /contents/old.md']);
    assert.equal(t.gh.text(V, 'dir/new.md'), 'body');
    assert.equal(t.gh.files.has(`${V}:old.md`), false);
});

test('offline: moving a file whose body was never downloaded fails cleanly', async () => {
    const t = setup();
    await t.mirror.putRef(V, 'big.pdf', { sha: 'x', size: 99 });
    t.env.online = false;
    await assert.rejects(() => t.api.moveFile({ from: 'big.pdf', to: 'b.pdf' }), e => e.kind === 'network');
    assert.equal((await t.mirror.get(V, 'big.pdf')).deleted, false);
});

test('online with nothing waiting writes straight through and refreshes the mirror', async () => {
    const t = setup();
    const res = await t.api.createText({ path: 'a.md', text: 'one' });
    assert.ok(res.sha);
    assert.equal(t.gh.text(V, 'a.md'), 'one');
    assert.equal((await t.mirror.get(V, 'a.md')).dirty, false);
    assert.equal(t.store.map.size, 0);
});

test('a network failure during a direct write falls back to the queue', async () => {
    const t = setup();
    t.gh.state.offline = true;
    const res = await t.api.createText({ path: 'a.md', text: 'one' });
    assert.equal(res.queued, true);
    assert.equal(t.store.map.size, 1);
    await new Promise(r => setTimeout(r, 20)); // the background drain fails and leaves it queued
    t.gh.state.offline = false;
    await t.queue.drain();
    assert.equal(t.gh.text(V, 'a.md'), 'one');
});

test('while changes are waiting, new writes queue behind them instead of racing', async () => {
    const t = setup({ online: false });
    await t.api.createText({ path: 'a.md', text: 'one' });
    t.env.online = true;
    t.gh.state.offline = true;
    await t.api.createText({ path: 'b.md', text: 'two' });
    assert.equal(t.store.map.size, 2);
});

// ── reading ──────────────────────────────────────────────────────────────────

test('reads: online answers refresh the mirror, offline answers come from it', async () => {
    const t = setup();
    const sha = t.gh.seed(V, 'a.md', 'hello');
    assert.equal((await t.api.readText('a.md')).text, 'hello');
    t.gh.state.offline = true;
    const again = await t.api.readText('a.md');
    assert.deepEqual(again, { text: 'hello', sha });
    t.env.online = false;
    assert.equal((await t.api.readText('a.md')).text, 'hello');
    await assert.rejects(() => t.api.readText('never-opened.md'), e => e.kind === 'network');
});

test('reads: a local change is served before GitHub, even online', async () => {
    const t = setup();
    const sha = t.gh.seed(V, 'a.md', 'remote');
    await t.api.readText('a.md');
    t.env.online = false;
    await t.queue.save('a.md', 'local', sha);
    t.env.online = true;
    assert.equal((await t.api.readText('a.md')).text, 'local');
});

test('listing a folder offline comes from the mirror', async () => {
    const t = setup();
    t.gh.seed(V, 'docs/a.md', 'a');
    t.gh.seed(V, 'docs/sub/b.md', 'b');
    t.gh.seed(V, 'root.md', 'r');
    await t.puller.pull(V);
    t.env.online = false;
    const names = (await t.api.listDir('docs')).map(i => `${i.type}:${i.name}`).sort();
    assert.deepEqual(names, ['dir:sub', 'file:a.md']);
    assert.equal(await t.api.listDir('nope'), null);
});

// ── pull ─────────────────────────────────────────────────────────────────────

test('pull downloads new files, updates changed ones and removes deleted ones', async () => {
    const t = setup();
    t.gh.seed(V, 'keep.md', 'k');
    t.gh.seed(V, 'change.md', 'v1');
    t.gh.seed(V, 'gone.md', 'g');
    const first = await t.puller.pull(V);
    assert.deepEqual(first.added.sort(), ['change.md', 'gone.md', 'keep.md']);

    t.gh.drop(V, 'change.md');
    t.gh.seed(V, 'change.md', 'v2');
    t.gh.drop(V, 'gone.md');
    t.gh.seed(V, 'fresh.md', 'f');
    const second = await t.puller.pull(V);
    assert.deepEqual(second.added, ['fresh.md']);
    assert.deepEqual(second.updated, ['change.md']);
    assert.deepEqual(second.removed, ['gone.md']);
    assert.equal(base64ToText((await t.mirror.get(V, 'change.md')).base64), 'v2');
    assert.equal(await t.mirror.get(V, 'gone.md'), undefined);
});

test('an unchanged vault costs one request', async () => {
    const t = setup();
    t.gh.seed(V, 'a.md', 'a');
    t.gh.seed(V, 'b.md', 'b');
    await t.puller.pull(V);
    t.gh.log.length = 0;
    const again = await t.puller.pull(V);
    assert.equal(t.gh.log.length, 1);
    assert.equal(again.added.length + again.updated.length + again.removed.length, 0);
});

test('pull never touches a file with a local change, and never deletes a local create', async () => {
    const t = setup({ online: false });
    const sha = t.gh.seed(V, 'a.md', 'remote v1');
    t.env.online = true;
    await t.puller.pull(V);
    t.env.online = false;
    await t.queue.save('a.md', 'my edit', sha);
    await t.api.createText({ path: 'local-only.md', text: 'mine' });

    t.gh.drop(V, 'a.md');
    t.gh.seed(V, 'a.md', 'remote v2');
    t.env.online = true;
    const res = await t.puller.pull(V);
    assert.equal(res.skipped, 1);
    assert.equal(base64ToText((await t.mirror.get(V, 'a.md')).base64), 'my edit');
    assert.ok(await t.mirror.get(V, 'local-only.md'));
    assert.deepEqual(res.removed, []);

    await t.queue.drain();
    assert.equal(t.gh.text(V, 'a.md'), 'my edit');
    assert.equal(t.gh.text(V, 'local-only.md'), 'mine');
});

test('a truncated tree is never used to delete local files', async () => {
    const t = setup();
    t.gh.seed(V, 'a.md', 'a');
    t.gh.seed(V, 'b.md', 'b');
    await t.puller.pull(V);
    t.gh.drop(V, 'b.md');
    t.gh.state.truncated = true;
    const res = await t.puller.pull(V);
    assert.deepEqual(res.removed, []);
    assert.ok(await t.mirror.get(V, 'b.md'));
});

test('a given tree is reused without asking GitHub for it again', async () => {
    const t = setup();
    t.gh.seed(V, 'a.md', 'a');
    const tree = [{ path: 'a.md', type: 'blob', sha: t.gh.files.get(`${V}:a.md`).sha, size: 1 }];
    t.gh.log.length = 0;
    await t.puller.pull(V, { tree });
    assert.equal(t.gh.log.some(c => c.rest.startsWith('/git/trees/')), false);
});

test('files that are too big or unwanted are listed but not downloaded', async () => {
    const t = setup();
    const raw = createClient({ getToken: () => 'tok', fetch: t.gh.fetch });
    const puller = createPuller({ mirror: t.mirror, client: raw, queue: t.queue, isWanted: p => p.endsWith('.md') });
    t.gh.seed(V, 'a.md', 'a');
    t.gh.seed(V, 'pic.png', 'binary');
    await puller.pull(V);
    assert.equal((await t.mirror.get(V, 'a.md')).base64 != null, true);
    const pic = await t.mirror.get(V, 'pic.png');
    assert.equal(pic.base64, null);
    assert.ok(pic.sha);
});

test('a network failure in the middle of a pull is reported and keeps what is already saved', async () => {
    const t = setup();
    t.gh.seed(V, 'a.md', 'a');
    await t.puller.pull(V);
    t.gh.state.offline = true;
    await assert.rejects(() => t.puller.pull(V), e => e.kind === 'network');
    assert.ok(await t.mirror.get(V, 'a.md'));
});

test('a stale offline copy is replaced by GitHub only when there is no local change', async () => {
    const t = setup();
    const sha = t.gh.seed(V, 'a.md', 'v1');
    await t.puller.pull(V);
    t.env.online = false;
    t.gh.drop(V, 'a.md');
    t.gh.seed(V, 'a.md', 'v2 from another device');
    t.env.online = true;
    await t.puller.pull(V);
    assert.equal((await t.api.readText('a.md')).text, 'v2 from another device');
    assert.notEqual((await t.mirror.get(V, 'a.md')).sha, sha);
});

let failed = 0;
for (const [name, fn] of tests) {
    try {
        await fn();
        console.log(`ok    ${name}`);
    } catch (err) {
        failed++;
        console.log(`FAIL  ${name}\n      ${err.stack.split('\n').slice(0, 4).join('\n      ')}`);
    }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} passed`);
process.exit(failed ? 1 : 0);
