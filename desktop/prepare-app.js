const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const src = path.resolve(__dirname, '..');
const dest = path.join(__dirname, 'app');
const cache = path.join(__dirname, '.vendor-cache');
const CDN = /https:\/\/(?:cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/[^'"\`\s)<>]+/g;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const done = new Map();

const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

async function download(url) {
    const file = path.join(cache, hash(url));
    if (fs.existsSync(file)) return fs.readFileSync(file);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(res.status + ' ' + url);
    const data = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(file, data);
    return data;
}

function vendor(url) {
    if (done.has(url)) return done.get(url);
    const u = new URL(url);
    let name = u.pathname.slice(1);
    if (u.hostname === 'fonts.googleapis.com') name = 'css-' + hash(url) + '.css';
    const local = '/vendor/' + u.hostname + '/' + name;
    done.set(url, local);
    pending.push(save(url, local));
    return local;
}

const pending = [];
async function save(url, local) {
    let data = await download(url);
    if (local.endsWith('.css')) {
        data = data.toString('utf8').replace(/url\((['"]?)(?!data:)([^'")]+)\1\)/g, (m, q, ref) => 'url(' + vendor(new URL(ref, url).href) + ')');
    } else if (url.includes('/firebasejs/')) {
        data = data.toString('utf8').replace(CDN, vendor);
    }
    const file = path.join(dest, local);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
}

const walk = d => fs.readdirSync(d, { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

async function main() {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    for (const name of ['index.html', 'landing.html']) {
        if (fs.existsSync(path.join(src, name))) fs.copyFileSync(path.join(src, name), path.join(dest, name));
    }
    for (const dir of ['css', 'js']) fs.cpSync(path.join(src, dir), path.join(dest, dir), { recursive: true });

    for (const file of walk(dest).filter(f => /\.(html|js|css)$/.test(f))) {
        let text = fs.readFileSync(file, 'utf8');
        if (file.endsWith('.html')) {
            text = text.replace(/<link rel="(?:dns-prefetch|preconnect)"[^>]*>\s*/g, '')
                .replace(/\s(?:integrity|crossorigin)(?:="[^"]*")?(?=[\s>])/g, '');
        }
        fs.writeFileSync(file, text.replace(CDN, vendor));
    }
    for (let i = 0; i < pending.length; i++) await pending[i];

    fs.writeFileSync(path.join(dest, 'sw.js'), "self.addEventListener('install', () => self.skipWaiting());\n");
    console.log('app/ ready: ' + walk(dest).length + ' files, ' + done.size + ' libraries built in');
}

main().catch(e => { console.error(e.message); process.exit(1); });
