import assert from 'node:assert/strict';
import { createDrafts } from '../js/modules/sync/drafts.js';

function memStorage(init = {}) {
    const m = new Map(Object.entries(init));
    return {
        getItem: k => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: k => m.delete(k),
        keys: () => [...m.keys()],
    };
}

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };

test('same path in two vaults keeps separate drafts', () => {
    const s = memStorage();
    let vault = 'A';
    const d = createDrafts({ storage: s, getVaultId: () => vault });
    d.save('note.md', 'from A');
    vault = 'B';
    assert.equal(d.load('note.md'), null);
    d.save('note.md', 'from B');
    assert.equal(d.load('note.md').content, 'from B');
    vault = 'A';
    assert.equal(d.load('note.md').content, 'from A');
});

test('old unscoped draft is still readable', () => {
    const s = memStorage({ 'notesld:draft:old.md': JSON.stringify({ content: 'legacy', ts: 1 }) });
    const d = createDrafts({ storage: s, getVaultId: () => 'A' });
    assert.equal(d.load('old.md').content, 'legacy');
});

test('clear removes scoped and old key, other vault untouched', () => {
    const s = memStorage({ 'notesld:draft:x.md': JSON.stringify({ content: 'legacy', ts: 1 }) });
    let vault = 'A';
    const d = createDrafts({ storage: s, getVaultId: () => vault });
    d.save('x.md', 'a');
    vault = 'B';
    d.save('x.md', 'b');
    d.clear('x.md');
    assert.equal(d.load('x.md'), null);
    vault = 'A';
    assert.equal(d.load('x.md').content, 'a');
});

test('hasPendingDraft compares with saved text', () => {
    const d = createDrafts({ storage: memStorage(), getVaultId: () => 'A' });
    d.save('p.md', 'new');
    assert.equal(d.hasPendingDraft('p.md', 'new'), false);
    assert.equal(d.hasPendingDraft('p.md', 'old'), true);
    assert.equal(d.hasPendingDraft('none.md', 'old'), false);
});

test('broken JSON and failing storage do not throw', () => {
    const s = memStorage({ 'notesld:draft:v:A:bad.md': '{oops' });
    const d = createDrafts({ storage: s, getVaultId: () => 'A' });
    assert.equal(d.load('bad.md'), null);
    const full = { getItem: () => null, setItem() { throw new Error('quota'); }, removeItem() {} };
    createDrafts({ storage: full, getVaultId: () => 'A' }).save('q.md', 'x');
});

test('no vault falls back to the plain key', () => {
    const s = memStorage();
    const d = createDrafts({ storage: s, getVaultId: () => null });
    d.save('n.md', 'x');
    assert.deepEqual(s.keys(), ['notesld:draft:n.md']);
});

console.log(`${passed} passed`);
