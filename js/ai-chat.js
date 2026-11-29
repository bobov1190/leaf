// ═══════════════════════════════════════════════════════════════
// AI-CHAT.JS  —  Right-panel AI assistant + Ctrl+I inline chat
// Depends on: state.js (currentFile, fileCache, fileStructure)
//             ui.js (escapeHtml, showToast)
// ═══════════════════════════════════════════════════════════════

// ── Module state ─────────────────────────────────────────────
let aiPanelOpen         = false;
let aiConversation      = [];    // { role:'user'|'assistant', content }[]
let aiInlineWidget      = null;
let aiExtraContextFiles = [];    // [{ path, name, content }] added via @
let aiAtPickerActive    = false;

// ── API key helpers ───────────────────────────────────────────

function getAiKey() {
    return localStorage.getItem('leaf_openrouter_key') || '';
}
function saveAiKey(k) {
    localStorage.setItem('leaf_openrouter_key', k.trim());
}

// ── Panel open/close/toggle ───────────────────────────────────

function openAiPanel() {
    aiPanelOpen = true;
    const panel = document.getElementById('aiPanel');
    panel.classList.add('open');
    document.getElementById('aiPanelToggle')?.classList.add('active');

    // Restore saved width on desktop
    if (window.innerWidth > 768) {
        const saved = localStorage.getItem('leaf_ai_panel_w');
        if (saved) {
            panel.style.setProperty('--ai-panel-w', saved + 'px');
            const toggle = document.getElementById('aiPanelToggle');
            if (toggle) toggle.style.right = saved + 'px';
        }
    }

    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
    setTimeout(() => document.getElementById('aiTextarea')?.focus(), 180);
}

function closeAiPanel() {
    aiPanelOpen = false;
    document.getElementById('aiPanel').classList.remove('open');
    document.getElementById('aiPanelToggle')?.classList.remove('active');
    // Reset toggle position
    const toggle = document.getElementById('aiPanelToggle');
    if (toggle) toggle.style.right = '';
}

function toggleAiPanel() {
    aiPanelOpen ? closeAiPanel() : openAiPanel();
}

// ── Context badge ─────────────────────────────────────────────

function updateAiContextBadge() {
    const badge = document.getElementById('aiContextBadge');
    if (!badge) return;

    const extras = aiExtraContextFiles.map(f =>
        `<span class="ai-ctx-extra" data-path="${escapeHtml(f.path)}" title="Remove ${escapeHtml(f.name)}">` +
        `📄 ${escapeHtml(f.name)}<button class="ai-ctx-extra-remove">✕</button></span>`
    ).join('');

    if (currentFile) {
        const name = currentFile.split('/').pop();
        badge.innerHTML =
            `<span class="ai-ctx-icon">📄</span>` +
            `<span class="ai-ctx-name">${escapeHtml(name)}</span>` +
            extras;
    } else {
        badge.innerHTML =
            `<span class="ai-ctx-icon">💭</span>` +
            `<span class="ai-ctx-name">No file</span>` +
            extras;
    }

    // Remove buttons on extra files
    badge.querySelectorAll('.ai-ctx-extra-remove').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            const path = btn.closest('.ai-ctx-extra').dataset.path;
            aiExtraContextFiles = aiExtraContextFiles.filter(f => f.path !== path);
            updateAiContextBadge();
        });
    });
}

// ── File context helpers ──────────────────────────────────────

function getAiFileContext() {
    if (!currentFile) return null;

    // Binary viewers: use extracted text
    if (isViewerFile(currentFile)) {
        const cached = fileCache.get(currentFile);
        if (cached?.extractedText) {
            const label = isPDF(currentFile) ? '[PDF]' : '[PPTX]';
            return { name: `${label} ${currentFile.split('/').pop()}`, content: cached.extractedText };
        }
        return null;
    }

    if (window.leInstance?.getValue)
        return { name: currentFile.split('/').pop(), content: window.leInstance.getValue() };
    const cached = fileCache.get(currentFile);
    if (cached?.raw != null)
        return { name: currentFile.split('/').pop(), content: cached.raw };
    return null;
}

// Silently fetch raw file content from GitHub without touching the editor or tabs
async function fetchRawContent(path) {
    if (typeof getGithubAPI !== 'function') return null;
    const api = getGithubAPI();
    if (!api) return null;
    try {
        const res = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
        if (!res.ok) return null;
        const data = await res.json();
        return decodeBase64UTF8(data.content);
    } catch {
        return null;
    }
}

// Load a file into extra context — NEVER opens it in editor/tabs
async function loadFileForContext(path) {
    const name = path.split('/').pop();
    if (aiExtraContextFiles.find(f => f.path === path)) return;

    let content = null;

    // ── Binary viewers: extract text without rendering ───────────────────
    if (isViewerFile(path)) {
        const cached = fileCache.get(path);
        if (cached?.extractedText) {
            content = cached.extractedText;
        } else {
            showToast(`⏳ Extracting text from ${name}…`);
            try {
                const api = getGithubAPI();
                const res = await fetch(`${api}/contents/${path}?_=${Date.now()}`, { headers: authHeaders() });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data        = await res.json();
                const arrayBuffer = base64ToArrayBuffer(data.content);
                content = isPDF(path)
                    ? await extractPDFText(arrayBuffer)
                    : await extractPPTXText(arrayBuffer);
                fileCache.set(path, {
                    raw: content, extractedText: content,
                    fileName: name, folderPath: path.split('/').slice(0, -1).join(' / '),
                    html: null, sha: data.sha, arrayBuffer,
                });
            } catch (e) {
                console.error(e);
                showToast(`⚠ Couldn't extract text from ${name}`);
                return;
            }
        }
        if (!content) { showToast(`⚠ No text found in ${name}`); return; }
        const label = isPDF(path) ? '[PDF]' : '[PPTX]';
        aiExtraContextFiles.push({ path, name: `${label} ${name}`, content });
        updateAiContextBadge();
        showToast(`✓ Added ${name} to context`);
        return;
    }

    // ── Text files (existing logic) ──────────────────────────────────────
    const cached = fileCache.get(path);
    if (cached?.raw != null) {
        content = cached.raw;
    } else {
        // Fetch silently without changing active tab or editor content
        const raw = await fetchRawContent(path);
        if (raw != null) {
            content = raw;
            if (!fileCache.has(path)) {
                fileCache.set(path, {
                    raw,
                    fileName: name,
                    folderPath: path.split('/').slice(0, -1).join(' / '),
                    html: null, sha: null,
                });
            }
        }
    }

    if (content == null) { showToast(`⚠ Couldn't load ${name}`); return; }
    aiExtraContextFiles.push({ path, name, content });
    updateAiContextBadge();
    showToast(`✓ Added ${name} to context`);
}

// Apply edit to the editor (minimal change keeps cursor, scroll and undo history)
function setEditorText(cm, next) {
    const prev = cm.getValue();
    if (prev === next) return;
    const max = Math.min(prev.length, next.length);
    let s = 0;
    while (s < max && prev.charCodeAt(s) === next.charCodeAt(s)) s++;
    let e = 0;
    while (e < max - s && prev.charCodeAt(prev.length - 1 - e) === next.charCodeAt(next.length - 1 - e)) e++;
    cm.replaceRange(next.slice(s, next.length - e), cm.posFromIndex(s), cm.posFromIndex(prev.length - e));
}

// ── @ File Picker ─────────────────────────────────────────────

function getFileList() {
    const fs = (typeof fileStructure !== 'undefined') ? fileStructure : [];
    return fs.filter(f => f.type === 'blob').map(f => ({
        path: f.path,
        name: f.path.split('/').pop(),
    }));
}

function showAtPicker(ta, query) {
    closeAtPicker();
    aiAtPickerActive = true;

    const files = rankFiles(getFileList(), query).slice(0, 12);

    if (!files.length) return;

    const picker = document.createElement('div');
    picker.id = 'aiAtPicker';
    picker.className = 'ai-at-picker';
    picker.innerHTML = files.map((f, i) =>
        `<div class="ai-at-item ${i === 0 ? 'active' : ''}" data-path="${escapeHtml(f.path)}">` +
        `<span class="ai-at-icon">📄</span>` +
        `<span class="ai-at-name">${escapeHtml(f.name)}</span>` +
        `<span class="ai-at-path">${escapeHtml(f.path)}</span>` +
        `</div>`
    ).join('');

    const area = document.querySelector('.ai-input-area');
    area.style.position = 'relative';
    area.appendChild(picker);

    picker.querySelectorAll('.ai-at-item').forEach(item => {
        item.addEventListener('mousedown', e => {
            e.preventDefault();
            selectAtFile(ta, item.dataset.path, query);
        });
        item.addEventListener('touchstart', e => {
            e.preventDefault();
            selectAtFile(ta, item.dataset.path, query);
        });
    });
}

function closeAtPicker() {
    aiAtPickerActive = false;
    document.getElementById('aiAtPicker')?.remove();
}

function selectAtFile(ta, path, query) {
    const val = ta.value;
    const atIdx = val.lastIndexOf('@');
    if (atIdx !== -1) {
        ta.value = val.slice(0, atIdx);
    }
    closeAtPicker();
    loadFileForContext(path);
    ta.focus();
}

// ── API key banner ────────────────────────────────────────────

function showAiKeyBanner() {
    const list = document.getElementById('aiMessagesList');
    if (list.querySelector('.ai-key-banner')) return;

    const banner = document.createElement('div');
    banner.className = 'ai-key-banner';
    banner.innerHTML =
        `<strong style="color:var(--text)">OpenRouter key required</strong><br>` +
        `<a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">Get a free key ↗</a>` +
        `<div class="ai-key-input-row">` +
          `<input class="ai-key-input" type="password" placeholder="sk-or-…" id="aiKeyInput" autocomplete="off">` +
          `<button class="ai-key-save-btn" id="aiKeySaveBtn">Save</button>` +
        `</div>`;
    list.prepend(banner);

    document.getElementById('aiKeySaveBtn').onclick = () => {
        const val = document.getElementById('aiKeyInput').value.trim();
        if (!val) return;
        saveAiKey(val);
        banner.remove();
        showToast('Key saved ✓');
    };
    document.getElementById('aiKeyInput').onkeydown = e => {
        if (e.key === 'Enter') document.getElementById('aiKeySaveBtn').click();
    };
}

// ── Request layer ─────────────────────────────────────────────

const AI_MODELS = [
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'nvidia/nemotron-3-super-120b-a12b:free',
].filter(m => m.endsWith(':free'));
const AI_ENDPOINT      = 'https://openrouter.ai/api/v1/chat/completions';
const AI_MAX_TOKENS    = 8000;
const AI_INLINE_TOKENS = 3000;
const AI_CTX_LIMIT     = 30000;
const AI_EXTRA_LIMIT   = 8000;
const AI_HISTORY_LIMIT = 14;
const AI_MAX_READ_STEPS = 4;
const AI_STOP_SVG = '<svg viewBox="0 0 16 16" fill="currentColor"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/></svg>';

let aiBusy        = false;
let aiAbort       = null;
let aiInlineAbort = null;

function aiSleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function cleanReply(raw) {
    return (raw || '')
        .replace(/<think>[\s\S]*?<\/think>\s*/g, '')
        .replace(/^\s*<think>[\s\S]*$/, '')
        .trim();
}

function aiMd(t) {
    return typeof marked !== 'undefined'
        ? marked.parse(t)
        : escapeHtml(t).replace(/\n/g, '<br>');
}

function aiHighlight(root) {
    if (typeof hljs === 'undefined') return;
    root.querySelectorAll('pre code').forEach(b => hljs.highlightElement(b));
}

async function aiRequestOnce(model, messages, maxTokens, onDelta, signal) {
    const res = await fetch(AI_ENDPOINT, {
        method: 'POST',
        signal,
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${getAiKey()}`,
            'HTTP-Referer': window.location.origin,
            'X-Title': 'Leaf Notes',
        },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages, stream: !!onDelta }),
    });

    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const e = new Error(err.error?.message || `HTTP ${res.status}`);
        e.status = res.status;
        if (res.status === 401) {
            e.badKey = true;
            e.message = 'Invalid key — re-enter it above.';
        }
        e.retryable = res.status >= 500 || res.status === 408;
        throw e;
    }

    if (!onDelta || !res.body) {
        const data = await res.json();
        return {
            text:   data.choices?.[0]?.message?.content || '',
            finish: data.choices?.[0]?.finish_reason || null,
        };
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', text = '', finish = null;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            let j;
            try { j = JSON.parse(payload); } catch { continue; }
            if (j.error) {
                if (text) return { text, finish: 'error' };
                const e = new Error(j.error.message || 'Stream error');
                e.retryable = true;
                throw e;
            }
            const ch = j.choices?.[0];
            const d  = ch?.delta?.content;
            if (d) { text += d; onDelta(text); }
            if (ch?.finish_reason) finish = ch.finish_reason;
        }
    }
    return { text, finish };
}

// Tries each model in order, retries transient failures, streams when onDelta is given
async function aiRequest({ messages, maxTokens, onDelta, signal }) {
    let lastErr = null;
    for (const model of AI_MODELS) {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const out = await aiRequestOnce(model, messages, maxTokens, onDelta, signal);
                if (!cleanReply(out.text)) {
                    const e = new Error(out.finish === 'length'
                        ? 'The model ran out of tokens while thinking.'
                        : 'Empty response from the model.');
                    e.retryable = true;
                    throw e;
                }
                return out;
            } catch (e) {
                if (e.name === 'AbortError') throw e;
                lastErr = e;
                if (e.badKey) {
                    localStorage.removeItem('leaf_openrouter_key');
                    showAiKeyBanner();
                    throw e;
                }
                if (e.status === undefined && e.retryable === undefined) e.retryable = true;
                if (!e.retryable) break;
                await aiSleep(600 * (attempt + 1));
            }
        }
    }
    if (lastErr?.status === 429) lastErr.message = 'Free model rate limit reached — try again in a minute.';
    throw lastErr || new Error('Request failed');
}

function setAiBusy(on) {
    aiBusy = on;
    const btn = document.getElementById('aiSendBtn');
    if (!btn) return;
    btn.disabled = false;
    if (on) {
        btn.dataset.idle = btn.innerHTML;
        btn.innerHTML = AI_STOP_SVG;
        btn.title = 'Stop';
    } else {
        if (btn.dataset.idle) btn.innerHTML = btn.dataset.idle;
        delete btn.dataset.idle;
        btn.title = '';
    }
}

// ── Styles for diff cards and streaming ───────────────────────

function injectAiStyles() {
    if (document.getElementById('aiExtraStyles')) return;
    const s = document.createElement('style');
    s.id = 'aiExtraStyles';
    s.textContent =
        '.ai-diff{white-space:pre-wrap;word-break:break-word}' +
        '.ai-diff-line{display:block;padding:0 6px;margin:0 -6px}' +
        '.ai-diff-add{background:rgba(80,200,120,.16);color:#8fe3a8}' +
        '.ai-diff-del{background:rgba(255,95,95,.14);color:#f39a9a}' +
        '.ai-diff-ctx{opacity:.5}' +
        '.ai-diff-more,.ai-diff-sep{display:block;opacity:.45;font-style:italic}' +
        '.ai-edit-warn{padding:6px 12px;font-size:12px;color:#e8b86a}' +
        '.ai-edit-undo{margin-left:10px;background:transparent;border:1px solid currentColor;border-radius:6px;padding:2px 8px;color:inherit;cursor:pointer;font-size:12px;opacity:.8}' +
        '.ai-edit-undo:hover{opacity:1}' +
        '.ai-edit-apply:disabled{opacity:.4;cursor:not-allowed}' +
        '.ai-stream-status{opacity:.6;font-size:12.5px;margin-top:4px}' +
        '.ai-edit-summary{padding:8px 12px 0;font-size:12.5px;opacity:.85}' +
        '.ai-rev-del{background:rgba(255,95,95,.16)}' +
        '.ai-rev-del-text{text-decoration:line-through;text-decoration-color:rgba(255,130,130,.7);opacity:.75}' +
        '.ai-hunk{margin:2px 0 8px;border-left:3px solid #4fcf80;background:rgba(80,200,120,.10);border-radius:0 6px 6px 0;font-size:13px;overflow:hidden}' +
        '.ai-hunk-del{border-left-color:#e5675f;background:rgba(255,95,95,.08)}' +
        '.ai-hunk-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 8px;font-size:11.5px}' +
        '.ai-hunk-label{opacity:.7}' +
        '.ai-hunk-btns{display:flex;gap:6px}' +
        '.ai-hunk-btns button{border-radius:5px;padding:2px 10px;font-size:11.5px;cursor:pointer;border:1px solid transparent}' +
        '.ai-hunk-accept{background:#2f9e60;color:#fff}' +
        '.ai-hunk-accept:hover{background:#38b36e}' +
        '.ai-hunk-reject{background:transparent;color:inherit;border-color:rgba(255,255,255,.25)!important;opacity:.85}' +
        '.ai-hunk-reject:hover{opacity:1}' +
        '.ai-hunk-add{margin:0;padding:2px 10px 8px;white-space:pre-wrap;word-break:break-word;color:#9be8b3;font:inherit;background:transparent}';
    document.head.appendChild(s);
}

// ── Edit parsing ──────────────────────────────────────────────
// Reply formats:
//  <leaf-patch> SEARCH/REPLACE blocks </leaf-patch>   (preferred, small and precise)
//  <leaf-edit> full new file </leaf-edit>              (up to the LAST closing tag)
//  ```leaf-edit ... ```                                (legacy, closing fence = LAST fence-only line)
// An unterminated block (cut off by max_tokens) returns null, so a truncated
// file can never be offered as an edit.

function splitEditBlock(content) {
    const tagM = content.match(/<leaf-edit>\r?\n?([\s\S]*)<\/leaf-edit>/);
    if (tagM) {
        return {
            before: content.slice(0, tagM.index),
            edit:   tagM[1].replace(/\r?\n$/, ''),
            after:  content.slice(tagM.index + tagM[0].length),
        };
    }

    const openM = content.match(/`{3,}leaf-edit[ \t]*\r?\n/);
    if (!openM) return null;
    const lines = content.slice(openM.index + openM[0].length).split('\n');
    let closeIdx = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
        if (/^`{3,}\s*$/.test(lines[i])) { closeIdx = i; break; }
    }
    if (closeIdx === -1) return null;
    return {
        before: content.slice(0, openM.index),
        edit:   lines.slice(0, closeIdx).join('\n').replace(/\r$/, ''),
        after:  lines.slice(closeIdx + 1).join('\n'),
    };
}

function parsePatchBlocks(body) {
    const blocks = [];
    const re = /<{7} SEARCH[ \t]*\r?\n([\s\S]*?)\r?\n?={7}[ \t]*\r?\n([\s\S]*?)>{7} REPLACE/g;
    let m;
    while ((m = re.exec(body))) {
        blocks.push({
            search:  m[1].replace(/\r/g, ''),
            replace: m[2].replace(/\r/g, '').replace(/\n$/, ''),
        });
    }
    return blocks;
}

function parseAiEdit(content) {
    const pm = content.match(/<leaf-patch>\r?\n?([\s\S]*)<\/leaf-patch>/);
    if (pm) {
        const blocks = parsePatchBlocks(pm[1]);
        if (blocks.length) {
            return {
                kind: 'patch', blocks,
                before: content.slice(0, pm.index),
                after:  content.slice(pm.index + pm[0].length),
            };
        }
    }
    const full = splitEditBlock(content);
    if (full) return { kind: 'full', content: full.edit, before: full.before, after: full.after };
    return null;
}

function patchApplyOne(text, search, replace) {
    if (!search.trim()) return null;
    const idx = text.indexOf(search);
    if (idx !== -1) return text.slice(0, idx) + replace + text.slice(idx + search.length);

    const lines = text.split('\n');
    const sl = search.split('\n').map(s => s.trim());
    for (let i = 0; i + sl.length <= lines.length; i++) {
        let ok = true;
        for (let j = 0; j < sl.length; j++) {
            if (lines[i + j].trim() !== sl[j]) { ok = false; break; }
        }
        if (ok) {
            lines.splice(i, sl.length, ...replace.split('\n'));
            return lines.join('\n');
        }
    }
    return null;
}

function applyPatchBlocks(text, blocks) {
    let out = text, applied = 0;
    const failed = [];
    blocks.forEach((b, i) => {
        if (!b.search.trim()) {
            out = out.trim() ? out.replace(/\s+$/, '') + '\n\n' + b.replace : b.replace;
            applied++;
            return;
        }
        const r = patchApplyOne(out, b.search, b.replace);
        if (r === null) failed.push(i);
        else { out = r; applied++; }
    });
    return { text: out, applied, failed };
}

async function waitForEditor(path) {
    const t0 = Date.now();
    while (Date.now() - t0 < 4000) {
        if (currentFile === path && window.leInstance?.getValue) {
            await aiSleep(80);
            return true;
        }
        await aiSleep(80);
    }
    return false;
}

// ── Inline review (changes shown in the note itself) ──────────
// The document stays untouched while reviewing: removed lines are highlighted red,
// added lines appear as green blocks under them, each with its own Accept / Reject.
// Saving during review therefore always saves the original plus accepted hunks only.

let aiReview = null;

function computeHunks(oldText, newText) {
    const A = oldText.split('\n'), B = newText.split('\n');
    let s = 0;
    while (s < A.length && s < B.length && A[s] === B[s]) s++;
    let e = 0;
    while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
    const a = A.slice(s, A.length - e), b = B.slice(s, B.length - e);
    const n = a.length, m = b.length;
    const hunks = [];
    if (!n && !m) return hunks;
    if (!n || !m || n * m > 4e6) return [{ a: s, b: s + n, add: b }];

    const W  = m + 1;
    const dp = new Uint32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            dp[i * W + j] = a[i] === b[j]
                ? dp[(i + 1) * W + j + 1] + 1
                : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
        }
    }

    let i = 0, j = 0, cur = null;
    const flush = () => { if (cur) { hunks.push(cur); cur = null; } };
    while (i < n || j < m) {
        if (i < n && j < m && a[i] === b[j]) {
            flush(); i++; j++;
        } else if (j < m && (i === n || dp[i * W + j + 1] >= dp[(i + 1) * W + j])) {
            cur = cur || { a: s + i, b: s + i, add: [] };
            cur.add.push(b[j]); j++;
        } else {
            cur = cur || { a: s + i, b: s + i, add: [] };
            i++; cur.b = s + i;
        }
    }
    flush();
    return hunks;
}

function decorateHunk(session, h) {
    const cm = session.cm;
    h.state = 'pending';
    h.handles = [];
    h.marker = null;
    h.bookmark = null;
    h.atEnd = false;

    let anchor, above = false;
    if (h.b > h.a) {
        const last = h.b - 1;
        h.marker = cm.markText(
            { line: h.a, ch: 0 },
            { line: last, ch: cm.getLine(last).length },
            { className: 'ai-rev-del-text', clearWhenEmpty: false, inclusiveLeft: false, inclusiveRight: false }
        );
        for (let l = h.a; l < h.b; l++) {
            const hd = cm.getLineHandle(l);
            cm.addLineClass(hd, 'background', 'ai-rev-del');
            h.handles.push(hd);
        }
        anchor = cm.getLineHandle(last);
    } else {
        const lastLine = cm.lastLine();
        if (h.a > lastLine) {
            h.atEnd = true;
            h.bookmark = cm.setBookmark({ line: lastLine, ch: cm.getLine(lastLine).length });
            anchor = cm.getLineHandle(lastLine);
        } else {
            h.bookmark = cm.setBookmark({ line: h.a, ch: 0 }, { insertLeft: true });
            if (h.a > 0) anchor = cm.getLineHandle(h.a - 1);
            else { anchor = cm.getLineHandle(0); above = true; }
        }
    }
    h.anchor = anchor;

    const del = h.b - h.a, add = h.add.length;
    const el = document.createElement('div');
    el.className = 'ai-hunk' + (add ? '' : ' ai-hunk-del');
    el.innerHTML =
        `<div class="ai-hunk-bar">` +
          `<span class="ai-hunk-label">✨ ${del ? '−' + del : ''}${del && add ? ' ' : ''}${add ? '+' + add : ''}</span>` +
          `<span class="ai-hunk-btns">` +
            `<button class="ai-hunk-accept">✓ Accept</button>` +
            `<button class="ai-hunk-reject">✕ Reject</button>` +
          `</span>` +
        `</div>` +
        (add ? `<pre class="ai-hunk-add">${escapeHtml(h.add.join('\n'))}</pre>` : '');
    el.querySelector('.ai-hunk-accept').onclick = () => { resolveHunk(session, h, true);  afterResolve(session); };
    el.querySelector('.ai-hunk-reject').onclick = () => { resolveHunk(session, h, false); afterResolve(session); };
    h.widget = cm.addLineWidget(anchor, el, { above, coverGutter: false, noHScroll: true });
}

function clearHunk(session, h) {
    try { h.marker?.clear(); } catch {}
    try { h.bookmark?.clear(); } catch {}
    try { h.widget?.clear(); } catch {}
    for (const hd of h.handles || []) {
        try { session.cm.removeLineClass(hd, 'background', 'ai-rev-del'); } catch {}
    }
}

function resolveHunk(session, h, accept) {
    if (h.state !== 'pending') return;
    const cm = session.cm;
    cm.operation(() => {
        if (accept) {
            if (h.marker) {
                const r = h.marker.find();
                if (r) {
                    const a = r.from.line, b = r.to.line;
                    if (h.add.length) {
                        cm.replaceRange(h.add.join('\n'), { line: a, ch: 0 }, { line: b, ch: cm.getLine(b).length });
                    } else if (b < cm.lastLine()) {
                        cm.replaceRange('', { line: a, ch: 0 }, { line: b + 1, ch: 0 });
                    } else if (a > 0) {
                        cm.replaceRange('', { line: a - 1, ch: cm.getLine(a - 1).length }, { line: b, ch: cm.getLine(b).length });
                    } else {
                        cm.replaceRange('', { line: 0, ch: 0 }, { line: b, ch: cm.getLine(b).length });
                    }
                }
            } else if (h.bookmark) {
                const p = h.bookmark.find();
                if (p) {
                    cm.replaceRange(h.atEnd ? '\n' + h.add.join('\n') : h.add.join('\n') + '\n', p);
                }
            }
        }
        clearHunk(session, h);
    });
    h.state = accept ? 'accepted' : 'rejected';
}

function afterResolve(session) {
    if (session.cm === window.leInstance && currentFile && fileCache.has(currentFile)) {
        fileCache.get(currentFile).raw = session.cm.getValue();
    }
    if (session.hunks.every(h => h.state !== 'pending')) {
        session.active = false;
        if (aiReview === session) aiReview = null;
        session.handlers.onDone(session);
    } else {
        session.handlers.onProgress(session);
    }
}

function resolveAllHunks(session, accept) {
    const pending = session.hunks.filter(h => h.state === 'pending');
    for (let i = pending.length - 1; i >= 0; i--) resolveHunk(session, pending[i], accept);
    afterResolve(session);
    if (accept) showToast('✓ Applied — Ctrl+S to save');
}

function isReviewLive(session) {
    return !!session && session.active && aiReview === session &&
           session.cm === window.leInstance && currentFile === session.path;
}

function focusFirstHunk(session) {
    const h = session.hunks.find(x => x.state === 'pending');
    if (!h) return;
    const n = session.cm.getLineNumber(h.anchor);
    if (n != null) session.cm.scrollIntoView({ line: n, ch: 0 }, 140);
}

function endAiReview(reason) {
    const s = aiReview;
    if (!s) return;
    aiReview = null;
    s.active = false;
    try {
        s.cm.operation(() => s.hunks.forEach(h => { if (h.state === 'pending') { clearHunk(s, h); h.state = 'skipped'; } }));
    } catch {}
    s.handlers.onEnd?.(reason);
}

function startAiReview(cm, path, next, handlers) {
    endAiReview('superseded');
    const base  = cm.getValue();
    const hunks = computeHunks(base, next);
    if (!hunks.length) return null;
    const session = { cm, path, base, hunks, handlers, active: true };
    cm.operation(() => hunks.forEach(h => decorateHunk(session, h)));
    aiReview = session;
    return session;
}

// ── Edit card ─────────────────────────────────────────────────
// The card is the control panel; the actual changes are shown inside the note.
// targetFilePath: the file the AI is editing (captured at send time)

function renderAiEditCard(parsed, container, targetFilePath) {
    const card = document.createElement('div');
    card.className = 'ai-edit-card';
    const name = targetFilePath ? escapeHtml(targetFilePath.split('/').pop()) : '';

    card.innerHTML =
        `<div class="ai-edit-card-header">` +
          `<span class="ai-edit-card-icon">✏️</span>` +
          `<span class="ai-edit-card-title">Proposed edit${name ? ' · ' + name : ''}</span>` +
        `</div>` +
        `<div class="ai-edit-summary"></div>` +
        `<div class="ai-edit-warn" hidden></div>` +
        `<div class="ai-edit-actions"></div>`;

    const summary = card.querySelector('.ai-edit-summary');
    const warn    = card.querySelector('.ai-edit-warn');
    const actions = card.querySelector('.ai-edit-actions');
    let session = null;

    const buttons = list => {
        actions.innerHTML = '';
        list.forEach(b => {
            const el = document.createElement('button');
            el.className = b.cls;
            el.textContent = b.label;
            el.onclick = b.fn;
            actions.appendChild(el);
        });
    };
    const status = (cls, text) => {
        actions.innerHTML = '';
        const s = document.createElement('span');
        s.className = cls;
        s.textContent = text;
        actions.appendChild(s);
        return s;
    };

    const begin = async () => {
        summary.textContent = 'Preparing…';
        if (targetFilePath && targetFilePath !== currentFile) {
            openFileInTab(targetFilePath, true);
            await waitForEditor(targetFilePath);
        }
        const cm = window.leInstance;
        if (!cm?.getValue) {
            summary.textContent = '';
            showToast('⚠ No active editor');
            buttons([{ cls: 'ai-edit-apply', label: '👁 Review in note', fn: begin }]);
            return false;
        }

        const base = cm.getValue();
        let next;
        if (parsed.kind === 'patch') {
            const r = applyPatchBlocks(base, parsed.blocks);
            if (!r.applied) {
                summary.textContent = '';
                warn.hidden = false;
                warn.textContent = "⚠ Can't find the text to change in the current note.";
                buttons([{ cls: 'ai-edit-deny', label: '✕ Dismiss', fn: () => { warn.hidden = true; status('ai-edit-denied', '✕ Dismissed'); } }]);
                return false;
            }
            if (r.failed.length) {
                warn.hidden = false;
                warn.textContent = `⚠ ${r.failed.length} of ${parsed.blocks.length} changes can't be matched and were skipped`;
            } else {
                warn.hidden = true;
            }
            next = r.text;
        } else {
            warn.hidden = true;
            next = parsed.content;
        }

        session = startAiReview(cm, targetFilePath || currentFile, next, handlers);
        if (!session) {
            summary.textContent = 'No changes — the note already matches this proposal.';
            buttons([]);
            return false;
        }
        showReviewing(session);
        focusFirstHunk(session);
        return true;
    };

    const live = async fn => {
        if (!isReviewLive(session) && !(await begin())) return;
        fn();
    };

    const showReviewing = s => {
        const pending = s.hunks.filter(h => h.state === 'pending');
        const add = pending.reduce((n, h) => n + h.add.length, 0);
        const del = pending.reduce((n, h) => n + (h.b - h.a), 0);
        summary.textContent =
            `${pending.length} change${pending.length === 1 ? '' : 's'} marked in the note · +${add} −${del}. ` +
            `Accept or reject each one there, or all at once:`;
        buttons([
            { cls: 'ai-edit-apply', label: '✓ Accept all', fn: () => live(() => resolveAllHunks(session, true)) },
            { cls: 'ai-edit-deny',  label: '✕ Reject all', fn: () => live(() => resolveAllHunks(session, false)) },
            { cls: 'ai-edit-undo',  label: '↓ Show',       fn: () => live(() => focusFirstHunk(session)) },
        ]);
    };

    const handlers = {
        onProgress: s => showReviewing(s),
        onDone: s => {
            summary.textContent = '';
            const acc = s.hunks.filter(h => h.state === 'accepted').length;
            const rej = s.hunks.filter(h => h.state === 'rejected').length;
            if (!acc) { status('ai-edit-denied', '✕ Discarded'); return; }
            const fin = s.cm.getValue();
            status('ai-edit-applied', `✓ Applied ${acc}${rej ? ` · rejected ${rej}` : ''} — save with Ctrl+S`);
            const undo = document.createElement('button');
            undo.className = 'ai-edit-undo';
            undo.textContent = '↶ Undo';
            undo.onclick = () => {
                const cm2 = window.leInstance;
                if (!cm2?.getValue || currentFile !== s.path) { showToast('⚠ Open the note to undo'); return; }
                if (cm2.getValue() !== fin && !confirm('The note changed after this edit. Revert to the version before it anyway?')) return;
                setEditorText(cm2, s.base);
                if (fileCache.has(currentFile)) fileCache.get(currentFile).raw = s.base;
                status('ai-edit-denied', '↶ Reverted');
            };
            actions.appendChild(undo);
        },
        onEnd: reason => {
            summary.textContent = '';
            status('ai-edit-denied', reason === 'superseded' ? 'Replaced by a newer proposal' : 'Closed');
        },
    };

    container.appendChild(card);

    if (!targetFilePath || targetFilePath === currentFile) {
        setTimeout(begin, 0);
    } else {
        summary.textContent = 'This edit is for another note.';
        buttons([{ cls: 'ai-edit-apply', label: '👁 Open & review', fn: begin }]);
    }
}

// ── Reply rendering ───────────────────────────────────────────

function visibleText(raw, truncated) {
    let t = cleanReply(raw);
    let note = '';
    const m = t.match(/<leaf-(?:edit|patch)>|<leaf-create[\s>]|`{3,}leaf-edit/);
    if (m) {
        t = t.slice(0, m.index);
        note = truncated ? '⚠ The edit was cut off, so nothing was proposed. Ask again.' : '⚠ Leaf could not read that edit, so nothing was proposed. Ask again.';
    }
    t = t.replace(/<leaf-read>[\s\S]*?<\/leaf-read>/g, '').replace(/<leaf-read>[\s\S]*$/, '').trim();
    if (!note && truncated) note = '⚠ The reply was cut off.';
    if (!t && !note) note = '⚠ The model returned no text. Ask again.';
    return note ? `${t}\n\n*${note}*`.trim() : t;
}

function appendTextBubble(msgDiv, md) {
    const d = document.createElement('div');
    d.className = 'ai-msg-bubble';
    d.innerHTML = aiMd(md);
    aiHighlight(d);
    msgDiv.appendChild(d);
}

// ── New-note proposals ────────────────────────────────────────
// <leaf-create path="dir/name.md">content</leaf-create> renders a card.
// Nothing is written to the repo until the user presses "Create note".

function normalizeNewPath(p) {
    const parts = String(p || '').replace(/\\/g, '/').split('/').map(x => x.trim()).filter(Boolean);
    if (!parts.length || parts.some(x => x === '.' || x === '..')) return null;
    if (!/\.[A-Za-z0-9]{1,8}$/.test(parts[parts.length - 1])) parts[parts.length - 1] += '.md';
    return parts.join('/');
}

function extractCreates(content) {
    const creates = [];
    const rest = content.replace(
        /<leaf-create\s+path\s*=\s*["']([^"'\n]+)["']\s*>\r?\n?([\s\S]*?)<\/leaf-create>/g,
        (_, p, body) => {
            const path = normalizeNewPath(p);
            if (path) creates.push({ path, content: body.replace(/\r/g, '').replace(/\n$/, '') });
            return '';
        }
    );
    return { creates, rest };
}

function renderCreateCard(item, container) {
    const name  = item.path.split('/').pop();
    const lines = item.content ? item.content.split('\n').length : 0;
    const card  = document.createElement('div');
    card.className = 'ai-edit-card';
    card.innerHTML =
        `<div class="ai-edit-card-header">` +
          `<span class="ai-edit-card-icon">\u{1F4C4}</span>` +
          `<span class="ai-edit-card-title"></span>` +
        `</div>` +
        `<div class="ai-edit-summary"></div>` +
        `<div class="ai-edit-warn" hidden></div>` +
        `<details class="ai-create-preview"><summary>Preview</summary><pre></pre></details>` +
        `<div class="ai-edit-actions"></div>`;
    card.querySelector('.ai-edit-card-title').textContent = 'New note \u00b7 ' + name;
    card.querySelector('.ai-edit-summary').textContent = `${item.path} \u00b7 ${lines} line${lines === 1 ? '' : 's'}`;
    const pre = card.querySelector('pre');
    pre.textContent = item.content;
    pre.style.cssText = 'max-height:200px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:12px;margin:6px 0 0;opacity:.85';
    const warn    = card.querySelector('.ai-edit-warn');
    const actions = card.querySelector('.ai-edit-actions');

    const buttons = list => {
        actions.innerHTML = '';
        list.forEach(b => {
            const el = document.createElement('button');
            el.className = b.cls;
            el.textContent = b.label;
            el.onclick = b.fn;
            actions.appendChild(el);
        });
    };
    const status = (cls, text) => {
        actions.innerHTML = '';
        const el = document.createElement('span');
        el.className = cls;
        el.textContent = text;
        actions.appendChild(el);
    };
    const dismiss = () => { warn.hidden = true; status('ai-edit-denied', '\u2715 Dismissed'); };

    function showInitial() {
        buttons([
            { cls: 'ai-edit-apply', label: '\u2713 Create note', fn: create },
            { cls: 'ai-edit-deny',  label: '\u2715 Dismiss',     fn: dismiss },
        ]);
    }

    async function create() {
        warn.hidden = true;
        const taken = getFileList().some(f => f.path.toLowerCase() === item.path.toLowerCase());
        if (taken) {
            warn.hidden = false;
            warn.textContent = '\u26A0 A note with this path already exists.';
            buttons([{ cls: 'ai-edit-deny', label: '\u2715 Dismiss', fn: dismiss }]);
            return;
        }
        status('ai-edit-applied', 'Creating\u2026');
        const ok = typeof createGitHubFile === 'function' ? await createGitHubFile(item.path, item.content) : false;
        if (ok) {
            status('ai-edit-applied', '\u2713 Created');
        } else {
            warn.hidden = false;
            warn.textContent = '\u26A0 Could not create the note. Check the repository and token.';
            showInitial();
        }
    }

    container.appendChild(card);
    showInitial();
}

function renderAssistantContent(content, bubble, msgDiv, targetFilePath, truncated) {
    const { creates, rest } = extractCreates(content);
    const parsed = parseAiEdit(rest);
    if (!parsed) {
        if (!creates.length) {
            bubble.innerHTML = aiMd(visibleText(content, truncated));
            aiHighlight(bubble);
            return;
        }
        const leftover = /<leaf-(?:edit|patch|create)|`{3,}leaf-edit/.test(rest);
        const text = (leftover || truncated)
            ? visibleText(rest, truncated)
            : cleanReply(rest).replace(/<leaf-read>[\s\S]*?<\/leaf-read>/g, '').trim();
        if (text) { bubble.innerHTML = aiMd(text); aiHighlight(bubble); } else bubble.remove();
        creates.forEach(c => renderCreateCard(c, msgDiv));
        return;
    }
    bubble.remove();
    const before = parsed.before.trim();
    if (before) appendTextBubble(msgDiv, before);
    renderAiEditCard(parsed, msgDiv, targetFilePath);
    const tail = parsed.after.trim();
    if (tail) appendTextBubble(msgDiv, tail);
    creates.forEach(c => renderCreateCard(c, msgDiv));
}

// ── Message rendering ─────────────────────────────────────────

function appendAiMessage(role, content, targetFilePath) {
    const list = document.getElementById('aiMessagesList');
    const div  = document.createElement('div');
    div.className = `ai-msg ai-msg-${role}`;

    if (role === 'user') {
        div.innerHTML = `<div class="ai-msg-bubble">${escapeHtml(content)}</div>`;
        list.appendChild(div);

    } else if (role === 'assistant') {
        div.innerHTML = `<div class="ai-msg-avatar">✨</div><div class="ai-msg-bubble"></div>`;
        list.appendChild(div);
        renderAssistantContent(content, div.querySelector('.ai-msg-bubble'), div, targetFilePath);

    } else if (role === 'error') {
        div.innerHTML = `<div class="ai-msg-error">⚠ ${escapeHtml(content)}</div>`;
        list.appendChild(div);
    }

    list.scrollTop = list.scrollHeight;
    return div;
}

function appendAiTyping() {
    const list = document.getElementById('aiMessagesList');
    const div  = document.createElement('div');
    div.id        = 'aiTypingIndicator';
    div.className = 'ai-msg ai-msg-assistant ai-msg-typing';
    div.innerHTML =
        `<div class="ai-msg-avatar">✨</div>` +
        `<div class="ai-msg-bubble">` +
          `<span class="ai-typing-dot"></span>` +
          `<span class="ai-typing-dot"></span>` +
          `<span class="ai-typing-dot"></span>` +
        `</div>`;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
}

function removeAiTyping() {
    document.getElementById('aiTypingIndicator')?.remove();
}

// Turns the typing indicator into the live assistant bubble in place — no flicker
function takeAssistantBubble() {
    let el = document.getElementById('aiTypingIndicator');
    if (!el) {
        el = document.createElement('div');
        el.innerHTML = `<div class="ai-msg-avatar">✨</div><div class="ai-msg-bubble"></div>`;
        document.getElementById('aiMessagesList').appendChild(el);
    }
    el.id = '';
    el.className = 'ai-msg ai-msg-assistant';
    const bubble = el.querySelector('.ai-msg-bubble');
    bubble.className = 'ai-msg-bubble';
    bubble.innerHTML = '';
    return { msgEl: el, bubble, raw: '', raf: 0, done: false };
}

function streamingView(raw) {
    let t = raw.replace(/<think>[\s\S]*?<\/think>\s*/g, '');
    const open = t.indexOf('<think>');
    if (open !== -1) t = t.slice(0, open);

    let status = '';
    const tag = t.search(/<leaf-(?:edit|patch|read|create)/);
    if (tag !== -1) {
        status = t.slice(tag).startsWith('<leaf-read') ? '🔎 Reading note…' : '✏️ Preparing edit…';
        if (t.slice(tag).startsWith('<leaf-create')) status = '\u{1F4C4} Preparing note.';
        t = t.slice(0, tag);
    }
    t = t.trim();
    if (!t && !status) status = '💭 Thinking…';
    return (t ? aiMd(t) : '') + (status ? `<div class="ai-stream-status">${status}</div>` : '');
}

function renderStreaming(live, raw) {
    live.raw = raw;
    if (live.done || live.raf) return;
    live.raf = requestAnimationFrame(() => {
        live.raf = 0;
        if (live.done) return;
        live.bubble.innerHTML = streamingView(live.raw);
        const list = document.getElementById('aiMessagesList');
        if (list) list.scrollTop = list.scrollHeight;
    });
}

function stopLive(live) {
    if (!live) return;
    live.done = true;
    if (live.raf) { cancelAnimationFrame(live.raf); live.raf = 0; }
}

// ── Clear conversation ────────────────────────────────────────

function clearAiConversation() {
    aiAbort?.abort();
    aiConversation      = [];
    aiExtraContextFiles = [];
    document.getElementById('aiMessagesList').innerHTML = '';
    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
}

// ── Context for the model ─────────────────────────────────────

function getEditorFocus() {
    const cm = window.leInstance;
    if (!cm?.getCursor || (currentFile && isViewerFile(currentFile))) return null;
    const cur = cm.getCursor();
    return {
        line:      cur.line + 1,
        lineText:  cm.getLine(cur.line) || '',
        selection: cm.somethingSelected() ? cm.getSelection() : '',
    };
}

function buildSystemPrompt(noRead) {
    const ctx     = getAiFileContext();
    const extras  = aiExtraContextFiles;
    const focus   = getEditorFocus();
    const files   = getFileList().map(f => f.path);
    const today   = new Date().toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const readOnly = !!(currentFile && isViewerFile(currentFile));
    const canEdit  = !!ctx && !readOnly;
    const cut      = !!ctx && ctx.content.length > AI_CTX_LIMIT;

    let p =
        `You are Leaf AI, a sharp and practical assistant inside Leaf, a Markdown note editor. Today is ${today}.\n\n` +
        `How to answer:\n` +
        `- Reply in the language of the user's latest message.\n` +
        `- Be direct and concrete. Lead with the answer or the result, skip filler, never restate the question.\n` +
        `- Ground everything in the user's real notes: refer to their actual items instead of generic advice.\n` +
        `- If the user replies briefly ("yes", "да", "давай", "ok") to something you proposed, carry out your last proposal right away.\n` +
        `- If a request is ambiguous, choose the most likely meaning and act. Ask one short question only when you are truly blocked.\n\n`;

    if (ctx) {
        p += `The user has open: "${ctx.name}"\n<file_content name="${ctx.name}">\n${ctx.content.slice(0, AI_CTX_LIMIT)}\n</file_content>\n`;
        if (cut) p += `(The note is longer than ${AI_CTX_LIMIT} characters, only the beginning is shown.)\n`;
        p += '\n';
    }

    if (focus?.selection) {
        p += `The user selected this text in the note (they may call it "this" or "the selection"):\n<selection>\n${focus.selection.slice(0, 4000)}\n</selection>\n\n`;
    } else if (focus && focus.lineText.trim()) {
        p += `The editor cursor is on line ${focus.line}: "${focus.lineText.slice(0, 200)}"\n\n`;
    }

    if (extras.length) {
        p += `Additional notes loaded into context:\n`;
        for (const ef of extras) {
            p += `<file_content name="${ef.name}">\n${ef.content.slice(0, AI_EXTRA_LIMIT)}\n</file_content>\n`;
        }
        p += '\n';
    }

    if (files.length) {
        p += `Notes in the workspace (${files.length}):\n${files.slice(0, 250).join('\n')}${files.length > 250 ? '\n…' : ''}\n\n`;
    }

    p += `Tools. Write a tag exactly as shown, never inside a code fence.\n`;

    if (canEdit) {
        p +=
            `1. Edit the open note. Do it only when the user asks for a change or confirms your proposal; questions get plain answers. ` +
            `Write one short sentence about what you change, then:\n` +
            `<leaf-patch>\n` +
            `<<<<<<< SEARCH\n` +
            `exact text that is currently in the note\n` +
            `=======\n` +
            `replacement text\n` +
            `>>>>>>> REPLACE\n` +
            `</leaf-patch>\n` +
            `Patch rules: SEARCH must be copied character for character from the note and be unique (add a neighbouring line if needed). ` +
            `Use several blocks for several places. To insert, SEARCH an anchor line and REPLACE it with the anchor plus the new text. ` +
            `To delete, leave the replacement empty. Never touch text the user did not ask about. ` +
            `Match the note's existing language, tone and formatting (checkbox syntax, heading level, bullets).\n` +
            (cut
                ? `The open note is cut off above, so use patches only, never <leaf-edit>.\n`
                : `Use <leaf-edit>the complete new note</leaf-edit> only when most of the note changes (rewrite, restructure, translate); copy any code fences inside the note unchanged.\n`);
        if (!ctx.content.trim()) p += `The open note is empty: write its content with <leaf-edit>the complete note</leaf-edit>, not <leaf-patch>.\n`;
    } else if (readOnly) {
        p += `The open file is read-only (PDF or presentation), so do not output edit tags.\n`;
    }

    let toolNo = canEdit ? 1 : 0;
    p +=
        `${++toolNo}. Create a NEW note. Use it when the user asks to create, make or add a note or file, or confirms your proposal. ` +
        `Write one short sentence, then:\n` +
        `<leaf-create path="Folder/Subfolder/name.md">\n` +
        `full content of the new note\n` +
        `</leaf-create>\n` +
        `Rules: the path is relative to the workspace root, uses "/" separators and ends in .md. Pick the folder and file name that match how the notes list is already organised ` +
        `(a daily note goes next to the other daily notes and follows their naming). Never reuse a path that is already in the notes list. ` +
        `Never use <leaf-patch> or <leaf-edit> to make a new file: they only change the open note. ` +
        `The user confirms creation with a button, so say the note is prepared, not that it already exists. ` +
        `You may write several <leaf-create> tags in one reply. If the new note should carry over items from another note, copy them into its content.\n`;
    if (files.length && !noRead) {
        p += `${++toolNo}. Read other notes: reply with only <leaf-read>path</leaf-read> tags, one tag per note, several in one reply if you need several, using paths from the list above. Their content is then added to your context. Never ask the user to load files and never say you cannot open them: use this tool.\n`;
    }

    return p;
}

function compactForHistory(text) {
    return text
        .replace(/<leaf-create\s+path\s*=\s*["']([^"'\n]*)["']\s*>[\s\S]*?<\/leaf-create>/g, '<leaf-create path="$1">[note content omitted]</leaf-create>')
        .replace(/<leaf-edit>[\s\S]*<\/leaf-edit>/, '<leaf-edit>[full note omitted]</leaf-edit>')
        .replace(/`{3,}leaf-edit[ \t]*\r?\n[\s\S]*$/, '[full note omitted]');
}

function historyForModel() {
    const h = aiConversation.slice(-AI_HISTORY_LIMIT);
    while (h.length && h[0].role !== 'user') h.shift();
    return h.map(m => ({ role: m.role, content: m.content }));
}

function extractReadPaths(text) {
    return [...text.matchAll(/<leaf-read>\s*([^<\n]+?)\s*<\/leaf-read>/g)].map(m => m[1]);
}

function resolveNotePath(p) {
    const files = getFileList();
    const q = p.replace(/^\/+/, '').toLowerCase();
    const exact = files.find(f => f.path.toLowerCase() === q) || files.find(f => f.name.toLowerCase() === q);
    if (exact) return exact.path;
    const part = files.filter(f => f.path.toLowerCase().includes(q));
    return part.length === 1 ? part[0].path : null;
}

// ── File picker ranking ───────────────────────────────────────

function isSubsequence(q, s) {
    let i = 0;
    for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) i++;
    return i === q.length;
}

function rankFiles(files, query) {
    const q = (query || '').toLowerCase().trim();
    if (!q) return files;
    const scored = [];
    for (const f of files) {
        const n = f.name.toLowerCase(), p = f.path.toLowerCase();
        let s = -1;
        if (n === q) s = 100;
        else if (n.startsWith(q)) s = 80;
        else if (n.includes(q)) s = 60;
        else if (p.includes(q)) s = 40;
        else if (isSubsequence(q, n)) s = 20;
        if (s >= 0) scored.push({ f, s: s - n.length / 100 });
    }
    return scored.sort((a, b) => b.s - a.s).map(x => x.f);
}

// ── Conversation turn ─────────────────────────────────────────

async function runAiTurn(turn, signal) {
    const startLen = aiConversation.length;
    for (let step = 0; ; step++) {
        const messages = [{ role: 'system', content: buildSystemPrompt(step >= AI_MAX_READ_STEPS) }, ...historyForModel()];
        let res;
        try {
            res = await aiRequest({
                messages, signal, maxTokens: AI_MAX_TOKENS,
                onDelta: raw => {
                    turn.live = turn.live || takeAssistantBubble();
                    renderStreaming(turn.live, raw);
                },
            });
        } catch (e) {
            if (e.name === 'AbortError' && turn.live?.raw?.trim()) {
                const text = cleanReply(turn.live.raw);
                aiConversation.push({ role: 'assistant', content: compactForHistory(text) });
                return { text, truncated: true };
            }
            aiConversation.length = startLen - 1;
            throw e;
        }

        const text   = cleanReply(res.text);
        const wanted = step < AI_MAX_READ_STEPS ? extractReadPaths(text) : [];

        if (wanted.length) {
            aiConversation.push({ role: 'assistant', content: text });
            turn.live = turn.live || takeAssistantBubble();
            if (turn.live.raf) { cancelAnimationFrame(turn.live.raf); turn.live.raf = 0; }
            turn.live.raw = '';
            const ok = [], bad = [];
            for (const w of wanted.slice(0, 10)) {
                const path = resolveNotePath(w);
                turn.live.bubble.innerHTML =
                    `<div class="ai-stream-status">🔎 Reading ${escapeHtml(path ? path.split('/').pop() : w)}…</div>`;
                if (path) await loadFileForContext(path);
                if (path && aiExtraContextFiles.some(f => f.path === path)) ok.push(path);
                else bad.push(w);
            }
            aiConversation.push({
                role: 'user',
                content:
                    '[Leaf] ' +
                    (ok.length  ? `Now in your context: ${ok.join(', ')}. ` : '') +
                    (bad.length ? `Could not read: ${bad.join(', ')} (use only paths from the notes list). ` : '') +
                    `Continue with the user's request.`,
            });
            continue;
        }

        aiConversation.push({ role: 'assistant', content: compactForHistory(text) });
        return { text, truncated: res.finish === 'length' || res.finish === 'error' };
    }
}

function finalizeAiReply(turn, out, targetFilePath) {
    stopLive(turn.live);
    const live = turn.live || takeAssistantBubble();
    live.bubble.innerHTML = '';
    renderAssistantContent(out.text, live.bubble, live.msgEl, targetFilePath, out.truncated);
    const list = document.getElementById('aiMessagesList');
    if (list) list.scrollTop = list.scrollHeight;
}

// ── Send message ──────────────────────────────────────────────

// ── Agent mode: file management through tool calls (ported from the local version) ──
// Creating a note stays with <leaf-create> (confirm button). The agent handles what tags
// cannot do: delete, rename, move, copy, folders, listing.

const AI_AGENT_RE = /удали|удалить|переименуй|переименовать|перемести|переместить|скопируй|скопировать|сделай папку|создай папку|новая папка|покажи файлы|список файлов|реорганизуй|(delete|remove|rename|move|copy)\s+(the\s+|this\s+|my\s+)?(file|note|folder|directory)s?|(create|make|add)\s+(a\s+|new\s+)?(folder|directory)|list\s+(all\s+)?(files|notes)|show\s+(all\s+)?files|organi[sz]e|restructure/i;

function isAgentIntent(msg) {
    return typeof AGENT_TOOLS !== 'undefined' && typeof executeAgentTool === 'function' && AI_AGENT_RE.test(msg);
}

function buildAgentSystemPrompt() {
    const fs = (typeof fileStructure !== 'undefined' && fileStructure.length) ? fileStructure : [];
    const fileList = fs.length
        ? fs.map(i => (i.type === 'tree' ? `📁 ${i.path}/` : `📄 ${i.path}`)).join('\n')
        : '(repository is empty)';

    let p = `You are a file management agent inside Leaf, a Markdown note editor backed by GitHub.\n\n`;
    p += `CRITICAL RULES — follow them without exception:\n`;
    p += `1. You MUST call a tool for EVERY file operation. NEVER answer with plain text when the user wants to create a folder, delete, rename, move, copy or list files.\n`;
    p += `2. Do NOT describe what you would do — actually DO it by calling the provided tools.\n`;
    p += `3. Do NOT write file content in your reply text — put it inside the tool call.\n`;
    p += `4. When several operations are needed, call the tools one by one.\n`;
    p += `5. After all tools complete, reply with a SHORT confirmation (1-2 sentences).\n`;
    p += `6. If the user writes in Russian, still use tools — language does not affect tool usage.\n\n`;
    if (typeof currentFile !== 'undefined' && currentFile) p += `Currently open file: ${currentFile}\n\n`;
    p += `Current repository structure:\n\`\`\`\n${fileList.slice(0, 4000)}\n\`\`\`\n`;
    return p;
}

async function agentRequest(messages, toolChoice, signal) {
    let lastErr = null;
    for (const model of AI_MODELS) {
        try {
            const res = await fetch(AI_ENDPOINT, {
                method: 'POST',
                signal,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getAiKey()}`,
                    'HTTP-Referer': window.location.origin,
                    'X-Title': 'Leaf Notes',
                },
                body: JSON.stringify({
                    model, max_tokens: 2000, messages,
                    tools: AGENT_TOOLS, tool_choice: toolChoice,
                }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                if (res.status === 401) {
                    localStorage.removeItem('leaf_openrouter_key');
                    showAiKeyBanner();
                    throw Object.assign(new Error('Invalid key — re-enter it above.'), { fatal: true });
                }
                lastErr = new Error(err.error?.message || `HTTP ${res.status}`);
                if (res.status === 429) lastErr.message = 'Free model rate limit reached — try again in a minute.';
                continue;
            }
            const data = await res.json();
            if (data.choices?.[0]?.message) return data;
            lastErr = new Error('Empty response from the model.');
        } catch (e) {
            if (e.name === 'AbortError' || e.fatal) throw e;
            lastErr = e;
        }
    }
    throw lastErr || new Error('AI request failed.');
}

async function runAgentTurn(turn, signal) {
    const messages = [{ role: 'system', content: buildAgentSystemPrompt() }, ...historyForModel()];
    const MAX_ROUNDS = 8;
    const done = [];
    let live = null;
    const list = () => document.getElementById('aiMessagesList');
    const ensureLive = () => {
        if (!live) { live = takeAssistantBubble(); turn.live = live; }
        return live;
    };

    try {
        for (let round = 0; round < MAX_ROUNDS; round++) {
            const data = await agentRequest(messages, round === 0 ? 'required' : 'auto', signal);
            const message = data.choices[0].message;

            const asst = { role: 'assistant', content: message.content || '' };
            if (message.tool_calls?.length) asst.tool_calls = message.tool_calls;
            messages.push(asst);

            if (!message.tool_calls?.length) {
                if (round === 0) throw new Error('The model did not run any file action. Rephrase the request or try again.');
                const reply = cleanReply(message.content) || '✓ Done.';
                const l = ensureLive();
                if (typeof finalizeToolGroup === 'function') finalizeToolGroup(l.bubble);
                const div = document.createElement('div');
                div.style.marginTop = '8px';
                div.innerHTML = aiMd(reply);
                aiHighlight(div);
                l.bubble.appendChild(div);
                if (list()) list().scrollTop = list().scrollHeight;
                aiConversation.push({ role: 'assistant', content: reply });
                return;
            }

            const l = ensureLive();
            for (const tc of message.tool_calls) {
                const name = tc.function?.name;
                let args = {};
                try { args = JSON.parse(tc.function?.arguments || '{}'); } catch {}
                const card = appendToolCard(l.bubble, name, args);
                const result = await executeAgentTool(name, args);
                updateToolCard(card, result.error ? 'error' : 'success', result.message || result.error || '');
                if (!result.error) done.push(`${name} ${args.path || args.folder_path || args.folder || ''}`.trim());
                messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });
            }
            if (list()) list().scrollTop = list().scrollHeight;
        }
        // Round limit reached without a final text reply
        if (live && typeof finalizeToolGroup === 'function') finalizeToolGroup(live.bubble);
        aiConversation.push({ role: 'assistant', content: done.length ? `Done: ${done.join('; ')}` : 'Stopped after too many steps.' });
    } catch (err) {
        removeAiTyping();
        if (live && typeof finalizeToolGroup === 'function') finalizeToolGroup(live.bubble);
        if (done.length) aiConversation.push({ role: 'assistant', content: `Done before the error: ${done.join('; ')}` });
        else if (aiConversation.at(-1)?.role === 'user') aiConversation.pop();
        if (err.name === 'AbortError') showToast('Stopped');
        else appendAiMessage('error', err.message);
    }
}

async function sendAiMessage(ev) {
    const ta = document.getElementById('aiTextarea');

    if (aiBusy) {
        if (ev && ev.type === 'click') aiAbort?.abort();
        return;
    }

    const msg = ta.value.trim();
    if (!msg) return;

    if (!getAiKey()) { showAiKeyBanner(); return; }

    ta.value = '';
    ta.style.height = 'auto';
    closeAtPicker();

    appendAiMessage('user', msg);

    const targetFilePath = currentFile;
    aiConversation.push({ role: 'user', content: msg });

    const turn = { live: null };
    aiAbort = new AbortController();
    setAiBusy(true);
    appendAiTyping();

    try {
        if (isAgentIntent(msg)) { await runAgentTurn(turn, aiAbort.signal); return; }
        const out = await runAiTurn(turn, aiAbort.signal);
        finalizeAiReply(turn, out, targetFilePath);
    } catch (err) {
        stopLive(turn.live);
        removeAiTyping();
        turn.live?.msgEl.remove();
        if (err.name === 'AbortError') showToast('Stopped');
        else appendAiMessage('error', err.message);
    } finally {
        setAiBusy(false);
        aiAbort = null;
    }
}

// ── @ picker input handler ────────────────────────────────────

function handleAtInput(e) {
    const ta  = e.target;
    const val = ta.value;
    const pos = ta.selectionStart;

    const beforeCursor = val.slice(0, pos);
    const atIdx = beforeCursor.lastIndexOf('@');

    if (atIdx === -1) { closeAtPicker(); return; }

    const query = beforeCursor.slice(atIdx + 1);

    if (query.includes(' ') || query.includes('\n')) {
        closeAtPicker();
        return;
    }

    showAtPicker(ta, query);
}

function handleAtKeydown(e) {
    if (!aiAtPickerActive) return;
    const picker = document.getElementById('aiAtPicker');
    if (!picker) return;

    const items   = [...picker.querySelectorAll('.ai-at-item')];
    const current = picker.querySelector('.ai-at-item.active');
    let idx       = items.indexOf(current);

    if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[idx]?.classList.remove('active');
        items[(idx + 1) % items.length]?.classList.add('active');
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[idx]?.classList.remove('active');
        items[(idx - 1 + items.length) % items.length]?.classList.add('active');
    } else if (e.key === 'Enter' || e.key === 'Tab') {
        const active = picker.querySelector('.ai-at-item.active');
        if (active) {
            e.preventDefault();
            const ta = document.getElementById('aiTextarea');
            const val = ta.value;
            const atIdx = val.slice(0, ta.selectionStart).lastIndexOf('@');
            if (atIdx !== -1) ta.value = val.slice(0, atIdx);
            closeAtPicker();
            loadFileForContext(active.dataset.path);
            ta.focus();
        }
    } else if (e.key === 'Escape') {
        closeAtPicker();
    }
}

// ── Inline Chat (Ctrl+I) ──────────────────────────────────────

function triggerInlineChat() {
    const cm = window.leInstance;
    if (!cm) { openAiPanel(); return; }

    if (aiInlineWidget) {
        aiInlineAbort?.abort();
        aiInlineWidget.clear();
        aiInlineWidget = null;
        cm.focus();
        return;
    }

    const lineNum = cm.getCursor().line;
    const hasSel  = cm.somethingSelected();
    const from0   = hasSel ? cm.getCursor('from') : { line: lineNum, ch: 0 };
    const to0     = hasSel ? cm.getCursor('to')   : { line: lineNum, ch: (cm.getLine(lineNum) || '').length };
    const context = cm.getRange(from0, to0);

    const lastBefore = Math.max(0, from0.line - 8);
    const lastAfter  = Math.min(cm.lastLine(), to0.line + 8);
    const ctxBefore  = cm.getRange({ line: lastBefore, ch: 0 }, from0).slice(-1000);
    const ctxAfter   = cm.getRange(to0, { line: lastAfter, ch: (cm.getLine(lastAfter) || '').length }).slice(0, 1000);
    const fileName   = currentFile ? currentFile.split('/').pop() : 'note';

    const hintText = hasSel
        ? context.slice(0, 55) + (context.length > 55 ? '…' : '')
        : context.trim().slice(0, 55) || `line ${lineNum + 1}`;

    const bmFrom = cm.setBookmark(from0, { insertLeft: true });
    const bmTo   = cm.setBookmark(to0);

    const el = document.createElement('div');
    el.className = 'ai-inline-widget';
    el.innerHTML =
        `<div class="ai-inline-header">` +
          `<span class="ai-inline-icon">✨</span>` +
          `<span class="ai-inline-label">AI</span>` +
          `<span class="ai-inline-hint">${escapeHtml(hintText)}</span>` +
          `<button class="ai-inline-close">✕</button>` +
        `</div>` +
        `<div class="ai-inline-input-row">` +
          `<input class="ai-inline-input" type="text" placeholder="What to do with this text?" autocomplete="off">` +
          `<button class="ai-inline-send">` +
            `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/></svg>` +
          `</button>` +
        `</div>` +
        `<div class="ai-inline-result hidden">` +
          `<div class="ai-inline-result-text"></div>` +
          `<div class="ai-inline-actions">` +
            `<button class="ai-inline-accept">✓ Apply</button>` +
            `<button class="ai-inline-reject">✕ Discard</button>` +
          `</div>` +
        `</div>`;

    aiInlineWidget = cm.addLineWidget(lineNum, el, { coverGutter: false, noHScroll: true });
    cm.scrollIntoView({ line: lineNum, ch: 0 }, 80);

    const inputEl  = el.querySelector('.ai-inline-input');
    const sendEl   = el.querySelector('.ai-inline-send');
    const resultEl = el.querySelector('.ai-inline-result');
    const resultTx = el.querySelector('.ai-inline-result-text');
    const acceptEl = el.querySelector('.ai-inline-accept');
    resultTx.style.whiteSpace = 'pre-wrap';

    setTimeout(() => inputEl.focus(), 50);

    const closeWidget = () => {
        aiInlineAbort?.abort();
        bmFrom.clear();
        bmTo.clear();
        aiInlineWidget?.clear();
        aiInlineWidget = null;
        cm.focus();
    };

    el.querySelector('.ai-inline-close').onclick = closeWidget;
    el.querySelector('.ai-inline-reject').onclick = closeWidget;

    const ARROW_SVG = sendEl.innerHTML;
    let finalText = null;
    let rafPending = false;

    const accept = () => {
        if (finalText == null) return;
        const a = bmFrom.find(), b = bmTo.find();
        if (a && b) cm.replaceRange(finalText, a, b);
        closeWidget();
    };
    acceptEl.onclick = accept;

    const finish = text => {
        let out = text.trim();
        if (/^```/.test(out) && /```$/.test(out) && !/^```/.test(context.trim())) {
            out = out.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
        }
        if (context.trim()) {
            const lead  = context.match(/^\s*/)[0];
            const trail = context.match(/\s*$/)[0];
            out = lead + out.replace(/^\s+/, '').replace(/\s+$/, '') + trail;
        }
        return out;
    };

    const doSend = async () => {
        const prompt = inputEl.value.trim();
        if (!prompt) return;

        if (!getAiKey()) { openAiPanel(); showAiKeyBanner(); closeWidget(); return; }

        aiInlineAbort?.abort();
        aiInlineAbort = new AbortController();
        const signal = aiInlineAbort.signal;

        finalText = null;
        acceptEl.disabled = true;
        sendEl.disabled   = true;
        inputEl.disabled  = true;
        sendEl.innerHTML  = '<div class="ai-inline-spinner"></div>';

        const messages = [
            {
                role: 'system',
                content:
                    `You are an inline writing assistant inside a Markdown note editor (file: ${fileName}). ` +
                    `You receive TEXT to transform, an INSTRUCTION and the surrounding note for context. ` +
                    `Output ONLY the final replacement for TEXT: no preface, no explanation, no quotes around it, ` +
                    `no code fences unless TEXT itself is code. ` +
                    `Keep the language of TEXT unless told to translate. Keep Markdown structure (lists, checkboxes, headings, links, indentation) ` +
                    `and change only what the instruction requires. ` +
                    `If the instruction asks to continue or add something, return TEXT followed by the addition.`,
            },
            {
                role: 'user',
                content:
                    `<before>\n${ctxBefore}\n</before>\n` +
                    `<text>\n${context}\n</text>\n` +
                    `<after>\n${ctxAfter}\n</after>\n\n` +
                    `Instruction: ${prompt}`,
            },
        ];

        const showPartial = raw => {
            const visible = cleanReply(raw);
            if (!visible) return;
            resultTx.textContent = visible;
            resultEl.classList.remove('hidden');
            if (!rafPending) {
                rafPending = true;
                requestAnimationFrame(() => { rafPending = false; aiInlineWidget?.changed(); });
            }
        };

        try {
            const out = await aiRequest({ messages, maxTokens: AI_INLINE_TOKENS, signal, onDelta: showPartial });
            finalText = finish(cleanReply(out.text));
            resultTx.textContent = finalText.trim();
            resultEl.classList.remove('hidden');
            acceptEl.disabled = false;
            aiInlineWidget?.changed();
            acceptEl.focus();
        } catch (err) {
            if (err.name === 'AbortError') return;
            inputEl.value       = '';
            inputEl.placeholder = '⚠ ' + err.message;
            resultEl.classList.add('hidden');
            aiInlineWidget?.changed();
        } finally {
            if (aiInlineWidget) {
                sendEl.disabled  = false;
                inputEl.disabled = false;
                sendEl.innerHTML = ARROW_SVG;
            }
        }
    };

    sendEl.onclick = doSend;
    inputEl.addEventListener('keydown', e => {
        if (e.key === 'Escape') closeWidget();
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && finalText != null) accept();
        else if (e.key === 'Enter') doSend();
    });
    acceptEl.addEventListener('keydown', e => { if (e.key === 'Escape') closeWidget(); });
}

// ── Init ──────────────────────────────────────────────────────

function initAiChat() {
    injectAiStyles();
    document.getElementById('aiPanelToggle').addEventListener('click', toggleAiPanel);
    document.getElementById('aiClearBtn').addEventListener('click', clearAiConversation);
    document.getElementById('aiSendBtn').addEventListener('click', sendAiMessage);

    const ta = document.getElementById('aiTextarea');

    ta.addEventListener('keydown', e => {
        handleAtKeydown(e);
        if (e.key === 'Enter' && !e.shiftKey && !aiAtPickerActive) {
            e.preventDefault();
            sendAiMessage();
        }
    });

    ta.addEventListener('input', e => {
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
        handleAtInput(e);
    });

    // Close picker on click outside
    document.addEventListener('mousedown', e => {
        if (!e.target.closest('#aiAtPicker') && !e.target.closest('#aiTextarea')) {
            closeAtPicker();
        }
    });

    // Mobile: swipe-down to close AI panel
    let touchStartY = 0;
    document.getElementById('aiPanel').addEventListener('touchstart', e => {
        touchStartY = e.touches[0].clientY;
    }, { passive: true });
    document.getElementById('aiPanel').addEventListener('touchend', e => {
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (dy > 60 && aiPanelOpen) closeAiPanel();
    }, { passive: true });

    // Ctrl+I fallback (when CM not active)
    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'i' && !window.leInstance) {
            e.preventDefault();
            triggerInlineChat();
        }
    });

    // ── FIX 2: Resizable panel (desktop only) ─────────────────────────────────
    const panel  = document.getElementById('aiPanel');
    const handle = document.getElementById('aiResizeHandle');
    let _resizing = false, _startX = 0, _startW = 0;

    if (handle) {
        handle.addEventListener('mousedown', e => {
            if (window.innerWidth <= 768) return;
            _resizing = true;
            _startX   = e.clientX;
            _startW   = panel.offsetWidth;
            handle.classList.add('resizing');
            document.body.style.cursor     = 'col-resize';
            document.body.style.userSelect = 'none';
            e.preventDefault();
        });
    }

    document.addEventListener('mousemove', e => {
        if (!_resizing) return;
        // Dragging leftward makes the panel wider
        const w = Math.min(Math.max(_startW + (_startX - e.clientX), 240), Math.floor(window.innerWidth * 0.55));
        panel.style.setProperty('--ai-panel-w', w + 'px');
        const toggle = document.getElementById('aiPanelToggle');
        if (toggle && aiPanelOpen) toggle.style.right = w + 'px';
        localStorage.setItem('leaf_ai_panel_w', w);
    });

    document.addEventListener('mouseup', () => {
        if (!_resizing) return;
        _resizing = false;
        handle?.classList.remove('resizing');
        document.body.style.cursor     = '';
        document.body.style.userSelect = '';
    });

    // Expose globals
    window.openAiPanel           = openAiPanel;
    window.closeAiPanel          = closeAiPanel;
    window.toggleAiPanel         = toggleAiPanel;
    window.updateAiContextBadge  = updateAiContextBadge;
    window.triggerInlineChat     = triggerInlineChat;
}

document.addEventListener('DOMContentLoaded', initAiChat);
