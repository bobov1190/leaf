#!/usr/bin/env node
// Architecture check: feature modules may only import from their own folder.
//   js/modules/<name>/**  →  imports must resolve inside js/modules/<name>/
// Data-layer files (store.js) must not touch the DOM or window.
// Cross-module needs go through the composition root (js/app/bootstrap.js) via `host`.
//
// Run:  node scripts/check-boundaries.js        (exit code 1 on violations)

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', 'js', 'modules');
const violations = [];

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
    });
}

if (!fs.existsSync(root)) { console.log('no js/modules folder, nothing to check'); process.exit(0); }

for (const mod of fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory())) {
    const modDir = path.join(root, mod.name);
    for (const file of walk(modDir)) {
        const src = fs.readFileSync(file, 'utf8');
        const rel = path.relative(path.resolve(__dirname, '..'), file).replace(/\\/g, '/');

        const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
        for (const s of specs) {
            if (!s.startsWith('.')) { violations.push(`${rel}: imports "${s}" (modules must not import packages or URLs)`); continue; }
            const target = path.resolve(path.dirname(file), s);
            if (!(target + path.sep).startsWith(modDir + path.sep)) {
                violations.push(`${rel}: imports "${s}", which is outside module "${mod.name}"`);
            }
        }

        if (['store.js', 'engine.js', 'indexer.js', 'pages.js', 'client.js', 'codec.js', 'queue.js', 'idb-store.js', 'mirror.js', 'pull.js', 'offline-client.js', 'render.js'].includes(path.basename(file)) && /\b(document|window|localStorage)\s*[.[]/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/host\.localStorage/g, ''))) {
            violations.push(`${rel}: data layer touches document/window/localStorage directly (use the host port)`);
        }
    }
}

if (violations.length) {
    console.error('Boundary violations:\n  ' + violations.join('\n  '));
    process.exit(1);
}
console.log('Module boundaries OK');
