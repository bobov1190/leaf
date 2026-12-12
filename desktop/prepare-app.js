// Copies the web app into desktop/app so the installer ships exactly what is on disk.
// Only runtime files: no scripts/, no tests, no node_modules, no deploy config.

const fs = require('node:fs');
const path = require('node:path');

const src = path.resolve(__dirname, '..');
const dest = path.join(__dirname, 'app');

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });

for (const name of ['index.html', 'landing.html', 'sw.js']) {
    if (fs.existsSync(path.join(src, name))) fs.copyFileSync(path.join(src, name), path.join(dest, name));
}
for (const dir of ['css', 'js']) {
    fs.cpSync(path.join(src, dir), path.join(dest, dir), { recursive: true });
}

const count = (d) => fs.readdirSync(d, { withFileTypes: true })
    .reduce((n, e) => n + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);
console.log(`app/ ready: ${count(dest)} files`);
