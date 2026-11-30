
import assert from 'node:assert/strict';
import { createNotes } from '../js/modules/notes/index.js';
import { escapeHtml } from '../js/modules/notes/render.js';
import { createClient } from '../js/modules/sync/client.js';

// Minimal stand-in for marked: only passes text through, so tests see exactly what the module produced.
const notes = createNotes({ parse: s => s });

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok  ' + name); };

await test('escapeHtml covers & < > " \' and tolerates null', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    assert.equal(escapeHtml(null), '');
});

await test('extractLinks returns note names without labels, trimmed', () => {
    assert.deepEqual(notes.extractLinks('a [[ One ]] b [[Two|label]] c [[dir/Three]]'), ['One', 'Two', 'dir/Three']);
    assert.deepEqual(notes.extractLinks('no links, [single] and [[unclosed'), []);
});

await test('wiki links become anchors with name and label', () => {
    assert.equal(
        notes.wikiToHtml('see [[Note]] and [[Other| shown ]]'),
        'see <a href="#" class="wiki-link" data-note="Note">Note</a> and <a href="#" class="wiki-link" data-note="Other">shown</a>',
    );
});

await test('markup inside a link cannot break out of the attribute or the tag', () => {
    const html = notes.wikiToHtml('[[x" onmouseover="alert(1)]] [[a|<img src=x onerror=alert(1)>]]');
    assert.ok(!html.includes('" onmouseover'), html);
    assert.ok(!html.includes('<img'), html);
    assert.ok(html.includes('data-note="x&quot; onmouseover=&quot;alert(1)"'), html);
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), html);
});

await test('renderMarkdown wraps the parsed text and reports the links', () => {
    const calls = [];
    const r = createNotes({ parse: s => { calls.push(s); return `<p>${s}</p>`; } });
    const out = r.renderMarkdown('# t [[A]]');
    assert.equal(out.html, '<div class="markdown-content"><p># t <a href="#" class="wiki-link" data-note="A">A</a></p></div>');
    assert.deepEqual(out.links, ['A']);
    assert.equal(calls.length, 1);
});

await test('empty and link-free notes render without links', () => {
    assert.deepEqual(notes.renderMarkdown('').links, []);
    assert.equal(notes.renderMarkdown('plain').html, '<div class="markdown-content">plain</div>');
});

// ── client.createText ────────────────────────────────────────────────────────
function fakeGitHub() {
    const files = new Map();
    const res = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data });
    const log = [];
    return {
        files, log,
        fetch: async (url, opts = {}) => {
            const path = decodeURIComponent(url.split('/contents/')[1]);
            const body = opts.body ? JSON.parse(opts.body) : null;
            log.push({ method: opts.method, path, body });
            if (files.has(path) && !body.sha) return res(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
            files.set(path, Buffer.from(body.content, 'base64').toString('utf8'));
            return res(201, { content: { sha: 'sha' + files.size } });
        },
    };
}

await test('createText creates a utf-8 file with odd path and default message', async () => {
    const gh = fakeGitHub();
    const repo = createClient({ getToken: () => 't', fetch: gh.fetch }).repo('o/r');
    const r = await repo.createText({ path: 'папка/a #1.md', text: '# héllo\n' });
    assert.ok(r.sha);
    assert.equal(gh.files.get('папка/a #1.md'), '# héllo\n');
    assert.equal(gh.log[0].body.message, 'Create a #1.md');
});

await test('createText refuses to overwrite and reports kind "exists"', async () => {
    const gh = fakeGitHub();
    const repo = createClient({ getToken: () => 't', fetch: gh.fetch }).repo('o/r');
    gh.files.set('a.md', 'original');
    await assert.rejects(
        () => repo.createText({ path: 'a.md', text: 'new' }),
        err => err.kind === 'exists' && err.status === 422 && err.message === 'File already exists: a.md',
    );
    assert.equal(gh.files.get('a.md'), 'original');
});

await test('createText passes auth errors through unchanged', async () => {
    const repo = createClient({ getToken: () => 't', fetch: async () => ({ ok: false, status: 403, headers: { get: () => null }, json: async () => ({ message: 'forbidden' }) }) }).repo('o/r');
    await assert.rejects(() => repo.createText({ path: 'a.md', text: 'x' }), err => err.kind === 'auth' && err.status === 403);
});

console.log(`${passed} passed`);
