#!/usr/bin/env node
/**
 * patch-sri.js — Verify & refresh all SRI hashes in index.html
 * ─────────────────────────────────────────────────────────────
 * Downloads every CDN resource used in index.html, recomputes the SHA-384
 * Subresource Integrity hash from the live bytes, and patches index.html.
 *
 * Run this whenever you upgrade any library version:
 *   node patch-sri.js
 *
 * Requirements: Node.js ≥ 14, no external dependencies.
 */

'use strict';

const https  = require('https');
const http   = require('http');
const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');

// ── CDN resources ─────────────────────────────────────────────────────────────
const RESOURCES = [
  // Firebase (gstatic)
  { url: 'https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js',       type: 'script' },
  { url: 'https://www.gstatic.com/firebasejs/9.22.0/firebase-auth-compat.js',      type: 'script' },
  { url: 'https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore-compat.js', type: 'script' },

  // Marked (jsdelivr / npm)
  { url: 'https://cdn.jsdelivr.net/npm/marked@12.0.0/marked.min.js', type: 'script' },

  // Highlight.js (cdnjs)
  { url: 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/github-dark.min.css', type: 'link'   },
  { url: 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js',           type: 'script' },

  // KaTeX (jsdelivr / npm)
  { url: 'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.css', type: 'link'   },
  { url: 'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.js',  type: 'script' },

  // Mermaid (jsdelivr / npm)
  { url: 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js', type: 'script' },

  // CodeMirror (jsdelivr / npm) — exact npm package files, no cdnjs minification quirks
  { url: 'https://cdn.jsdelivr.net/npm/codemirror@5.65.16/lib/codemirror.css',            type: 'link'   },
  { url: 'https://cdn.jsdelivr.net/npm/codemirror@5.65.16/lib/codemirror.js',             type: 'script' },
  { url: 'https://cdn.jsdelivr.net/npm/codemirror@5.65.16/addon/edit/closebrackets.js',   type: 'script' },
  { url: 'https://cdn.jsdelivr.net/npm/codemirror@5.65.16/addon/edit/matchbrackets.js',   type: 'script' },
  { url: 'https://cdn.jsdelivr.net/npm/codemirror@5.65.16/addon/selection/active-line.js',type: 'script' },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function fetch(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    if (!redirects) return reject(new Error('Too many redirects: ' + url));
    const client = url.startsWith('https') ? https : http;
    client.get(url, { headers: { 'User-Agent': 'patch-sri/2.0' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location)
        return resolve(fetch(res.headers.location, redirects - 1));
      if (res.statusCode !== 200)
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

function sriHash(buf) {
  return 'sha384-' + crypto.createHash('sha384').update(buf).digest('base64');
}

function escRE(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function patchTag(html, url, hash) {
  // Match <script src="URL"> or <link ... href="URL"> regardless of attribute order/whitespace
  const re = new RegExp(
    `(<(?:script|link)(?=[^>]* (?:src|href)=["']${escRE(url)}["'])[^>]*?)` +
    `(\\s+integrity="[^"]*")?` +
    `(\\s+crossorigin(?:="[^"]*")?)?` +
    `(\\s*/?>)`,
    'g'
  );
  let found = false;
  const out = html.replace(re, (_, tag, _int, _co, close) => {
    found = true;
    return `${tag} integrity="${hash}" crossorigin="anonymous"${close}`;
  });
  if (!found) console.warn(`  ⚠  No tag found for ${url}`);
  return out;
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const indexPath = path.join(__dirname, 'index.html');
  if (!fs.existsSync(indexPath)) {
    console.error('❌  index.html not found. Run from the project root.');
    process.exit(1);
  }

  console.log('🔒  patch-sri.js — Refreshing SRI hashes in index.html\n');

  let html = fs.readFileSync(indexPath, 'utf8');

  for (const { url } of RESOURCES) {
    const short = url.replace(/^https?:\/\//, '').slice(0, 75);
    process.stdout.write(`  ↓  ${short} ... `);
    let buf;
    try {
      buf = await fetch(url);
    } catch (e) {
      process.stdout.write('\n');
      console.error(`  ❌  ${e.message}`);
      process.exit(1);
    }
    const hash = sriHash(buf);
    html = patchTag(html, url, hash);
    console.log(`✓  ${hash.slice(0, 32)}…`);
  }

  fs.copyFileSync(indexPath, indexPath + '.bak');
  fs.writeFileSync(indexPath, html, 'utf8');
  console.log('\n✅  Done! All 14 CDN resources now have integrity hashes.');
  console.log('   Original backed up as index.html.bak');
}

main().catch(e => { console.error(e); process.exit(1); });
