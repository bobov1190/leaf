#!/usr/bin/env node
// Leaf MCP server (stdio, no dependencies): notes and Planner of the notes repo for Claude Desktop etc.
// Env: LEAF_REPO (owner/name), GITHUB_TOKEN (falls back to `gh auth token`).
import { execSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createStore } from '../js/modules/planner/store.js';
import { TASK_TOOLS, runTaskTool } from '../js/modules/planner/tasks-api.js';

const REPO = process.env.LEAF_REPO || 'bobov1190/notesld';
const TOKEN = process.env.GITHUB_TOKEN || execSync('gh auth token').toString().trim();

async function gh(url, init = {}) {
    const res = await fetch(`https://api.github.com/${url}`, {
        ...init, headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw Object.assign(new Error(`GitHub HTTP ${res.status}`), { status: res.status });
    return res.json();
}
const fileUrl = path => `repos/${REPO}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
const readText = async path => {
    try {
        const j = await gh(fileUrl(path));
        return { text: Buffer.from(j.content, 'base64').toString('utf8'), sha: j.sha };
    } catch (e) { if (e.status === 404) return null; throw e; }
};
const writeText = async (path, text, sha, message) => {
    const j = await gh(fileUrl(path), { method: 'PUT', body: JSON.stringify({ message, sha: sha || undefined, content: Buffer.from(text).toString('base64') }) });
    return { sha: j.content.sha };
};

async function tasks(name, args) {
    const store = createStore({ getRepo: () => REPO, readText, writeText, toast() {}, localStorage: { getItem: () => null, setItem() {} } });
    await store.load();
    if (store.status === 'offline') throw new Error('Could not load the Planner from GitHub');
    const result = runTaskTool(store, name, args);
    await store.flush();
    if (store.dirty) throw new Error('Could not save the Planner to GitHub');
    return result;
}

const str = d => ({ type: 'string', description: d });
const tool = (name, description, props, required) => ({ name, description, inputSchema: { type: 'object', properties: props, required } });
const NOTE_TOOLS = [
    tool('search_notes', 'Find notes by a part of the path. Empty query lists all.', { query: str('Part of the file path') }, []),
    tool('read_note', 'Read a note.', { path: str('Path in the repository') }, ['path']),
    tool('append_note', 'Append text to a note, creating it if missing.', { path: str('Path ending in .md'), text: str('Markdown to add') }, ['path', 'text']),
];

async function call(name, a = {}) {
    if (TASK_TOOLS.some(t => t.name === name)) return tasks(name, a);
    if (name === 'search_notes') {
        const { tree } = await gh(`repos/${REPO}/git/trees/HEAD?recursive=1`);
        const q = (a.query || '').toLowerCase();
        return tree.filter(i => i.type === 'blob' && i.path.endsWith('.md') && i.path.toLowerCase().includes(q)).map(i => i.path).slice(0, 200);
    }
    if (!/\.md$/i.test(a.path || '')) throw new Error('path must be a .md file');
    const file = await readText(a.path);
    if (name === 'read_note') return file ? file.text : { error: 'Note not found' };
    if (name === 'append_note') {
        await writeText(a.path, `${file ? file.text.replace(/\n*$/, '\n\n') : ''}${a.text}\n`, file?.sha, 'mcp: append note');
        return { message: `Saved ${a.path}` };
    }
    throw new Error(`Unknown tool: ${name}`);
}

const send = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
let queue = Promise.resolve();   // one call at a time, so writes don't race
createInterface({ input: process.stdin }).on('line', line => {
    let m;
    try { m = JSON.parse(line); } catch { return; }
    if (m.id === undefined) return;
    queue = queue.then(async () => {
        if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'leaf', version: '1.0.0' } } });
        if (m.method === 'ping') return send({ id: m.id, result: {} });
        if (m.method === 'tools/list') return send({ id: m.id, result: { tools: [...TASK_TOOLS, ...NOTE_TOOLS] } });
        if (m.method !== 'tools/call') return send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
        try {
            const r = await call(m.params.name, m.params.arguments);
            send({ id: m.id, result: { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r) }], isError: !!r?.error } });
        } catch (e) {
            send({ id: m.id, result: { content: [{ type: 'text', text: e.message }], isError: true } });
        }
    });
});
