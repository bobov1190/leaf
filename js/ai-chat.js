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

// Edit-intent keywords (Russian + English)
const AI_EDIT_RE = /\b(добавь|добавить|измени|изменить|удали|удалить|перепиши|переписать|вставь|вставить|дополни|дополнить|исправь|исправить|замени|заменить|add|insert|append|prepend|remove|delete|edit|change|rewrite|replace|fix|update|modify|put|write into|write to)\b/i;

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

// Apply edit to the editor
function applyAiEdit(newContent) {
    if (window.leInstance?.setValue) {
        window.leInstance.setValue(newContent);
        if (currentFile && fileCache.has(currentFile)) {
            fileCache.get(currentFile).raw = newContent;
        }
        showToast('✓ Applied — Ctrl+S to save');
    } else {
        showToast('⚠ No active editor');
    }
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

    const files = getFileList().filter(f =>
        !query || f.name.toLowerCase().includes(query.toLowerCase())
    ).slice(0, 12);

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

// ── Edit card ─────────────────────────────────────────────────
// targetFilePath: the file the AI is editing (captured at send time)
// If it's not the current open file, we open it first before applying.

function renderAiEditCard(newContent, container, targetFilePath) {
    const card = document.createElement('div');
    card.className = 'ai-edit-card';
    const lines   = newContent.split('\n');
    const preview = lines.slice(0, 8).join('\n') + (lines.length > 8 ? '\n…' : '');
    const targetName = targetFilePath ? targetFilePath.split('/').pop() : null;
    const headerLabel = targetName
        ? `Proposed edit · ${lines.length} lines · ${escapeHtml(targetName)}`
        : `Proposed edit · ${lines.length} lines`;

    card.innerHTML =
        `<div class="ai-edit-card-header">` +
          `<span class="ai-edit-card-icon">✏️</span>` +
          `<span class="ai-edit-card-title">${headerLabel}</span>` +
        `</div>` +
        `<pre class="ai-edit-preview">${escapeHtml(preview)}</pre>` +
        `<div class="ai-edit-actions">` +
          `<button class="ai-edit-apply">✓ Apply</button>` +
          `<button class="ai-edit-deny">✕ Discard</button>` +
        `</div>`;

    card.querySelector('.ai-edit-apply').onclick = async () => {
        // If the target file is not currently open, open it in a new tab first
        if (targetFilePath && targetFilePath !== currentFile) {
            openFileInTab(targetFilePath, true);
            // Give the editor time to load the file
            await new Promise(resolve => setTimeout(resolve, 650));
        }
        applyAiEdit(newContent);
        card.querySelector('.ai-edit-actions').innerHTML =
            `<span class="ai-edit-applied">✓ Applied — save with Ctrl+S</span>`;
    };
    card.querySelector('.ai-edit-deny').onclick = () => {
        card.querySelector('.ai-edit-actions').innerHTML =
            `<span class="ai-edit-denied">✕ Discarded</span>`;
    };

    container.appendChild(card);
}

// Parse assistant reply — split out leaf-edit blocks
function renderAssistantContent(content, bubble, msgDiv, targetFilePath) {
    const EDIT_RE = /```leaf-edit\r?\n([\s\S]*?)```/g;
    let last = 0, m, hasEdit = false;
    const parts = [];

    while ((m = EDIT_RE.exec(content)) !== null) {
        const before = content.slice(last, m.index).trim();
        if (before) parts.push({ t: 'text', v: before });
        parts.push({ t: 'edit', v: m[1] });
        last = m.index + m[0].length;
        hasEdit = true;
    }
    const tail = content.slice(last).trim();
    if (tail) parts.push({ t: 'text', v: tail });

    if (!hasEdit) {
        const rendered = typeof marked !== 'undefined'
            ? marked.parse(content)
            : escapeHtml(content).replace(/\n/g, '<br>');
        bubble.innerHTML = rendered;
        bubble.querySelectorAll('pre code').forEach(b => hljs?.highlightElement(b));
    } else {
        bubble.remove();
        for (const p of parts) {
            if (p.t === 'text') {
                const d = document.createElement('div');
                d.className = 'ai-msg-bubble';
                d.innerHTML = typeof marked !== 'undefined'
                    ? marked.parse(p.v)
                    : escapeHtml(p.v).replace(/\n/g, '<br>');
                d.querySelectorAll('pre code').forEach(b => hljs?.highlightElement(b));
                msgDiv.appendChild(d);
            } else {
                renderAiEditCard(p.v, msgDiv, targetFilePath);
            }
        }
    }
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

// ── Clear conversation ────────────────────────────────────────

function clearAiConversation() {
    aiConversation      = [];
    aiExtraContextFiles = [];
    document.getElementById('aiMessagesList').innerHTML = '';
    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
}

// ── Build system prompt ───────────────────────────────────────

function buildSystemPrompt(isEditRequest) {
    const ctx     = getAiFileContext();
    const hasFile = !!ctx;
    const extras  = aiExtraContextFiles;

    if (!hasFile && !extras.length) {
        return 'You are an AI assistant in Leaf, a Markdown note editor. Be concise and helpful.';
    }

    let prompt = `You are an AI assistant embedded in Leaf, a Markdown note editor.\n`;

    if (hasFile) {
        prompt += `The user is viewing: "${ctx.name}"\n\n`;
        prompt += `<file_content name="${ctx.name}">\n${ctx.content.slice(0, 12000)}\n</file_content>\n\n`;
    }

    if (extras.length) {
        prompt += `Additional files for context:\n`;
        for (const ef of extras) {
            prompt += `\n<file_content name="${ef.name}">\n${ef.content.slice(0, 6000)}\n</file_content>\n`;
        }
        prompt += '\n';
    }

    if (isEditRequest && hasFile) {
        prompt +=
            `The user wants to EDIT the file "${ctx.name}". ` +
            `Output EXACTLY two things and nothing else:\n` +
            `1. One sentence describing what you changed (plain text, no markdown).\n` +
            `2. The COMPLETE new file content inside a leaf-edit block:\n` +
            `\`\`\`leaf-edit\n` +
            `<full new file content here>\n` +
            `\`\`\`\n` +
            `IMPORTANT: Do NOT add any other text. Do NOT wrap code in extra fences.`;
    } else {
        prompt +=
            `Help the user with questions about their notes. Be concise.\n` +
            `If asked to EDIT or MODIFY a file, output the full new content inside a leaf-edit block:\n` +
            `\`\`\`leaf-edit\n<complete new file content>\n\`\`\``;
    }

    return prompt;
}

// ── Detect edit intent ────────────────────────────────────────

function isEditIntent(msg) {
    return !!getAiFileContext() && AI_EDIT_RE.test(msg);
}

// ── Send message ──────────────────────────────────────────────

async function sendAiMessage() {
    const ta  = document.getElementById('aiTextarea');
    const msg = ta.value.trim();
    if (!msg) return;

    const key = getAiKey();
    if (!key) { showAiKeyBanner(); return; }

    ta.value = '';
    ta.style.height = 'auto';
    closeAtPicker();

    appendAiMessage('user', msg);

    // Capture which file is being edited AT THE TIME the message is sent
    const targetFilePath = currentFile;

    const editMode = isEditIntent(msg);
    const system   = buildSystemPrompt(editMode);

    const messages = editMode
        ? [{ role: 'system', content: system }, { role: 'user', content: msg }]
        : [{ role: 'system', content: system }, ...aiConversation, { role: 'user', content: msg }];

    if (!editMode) aiConversation.push({ role: 'user', content: msg });

    appendAiTyping();
    const sendBtn = document.getElementById('aiSendBtn');
    if (sendBtn) sendBtn.disabled = true;

    try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${key}`,
                'HTTP-Referer': window.location.origin,
                'X-Title': 'Leaf Notes',
            },
            body: JSON.stringify({
                model: 'nvidia/nemotron-3-super-120b-a12b:free',
                max_tokens: editMode ? 4000 : 2000,
                messages,
            }),
        });

        // Handle HTTP errors before touching the typing indicator
        if (!res.ok) {
            removeAiTyping();
            if (sendBtn) sendBtn.disabled = false;
            const err = await res.json().catch(() => ({}));
            if (res.status === 401) {
                localStorage.removeItem('leaf_openrouter_key');
                showAiKeyBanner();
                throw new Error('Invalid key — re-enter it above.');
            }
            throw new Error(err.error?.message || `HTTP ${res.status}`);
        }

        const data  = await res.json();
        const reply = data.choices?.[0]?.message?.content || '(empty response)';

        if (!editMode) aiConversation.push({ role: 'assistant', content: reply });

        // ── FIX 1: Replace the typing indicator IN-PLACE — zero flicker ──────
        const typingEl = document.getElementById('aiTypingIndicator');
        if (typingEl) {
            typingEl.id = '';
            typingEl.className = 'ai-msg ai-msg-assistant';
            const bubble = typingEl.querySelector('.ai-msg-bubble');
            bubble.className = 'ai-msg-bubble';
            bubble.innerHTML = '';
            renderAssistantContent(reply, bubble, typingEl, targetFilePath);
            const list = document.getElementById('aiMessagesList');
            if (list) list.scrollTop = list.scrollHeight;
        } else {
            appendAiMessage('assistant', reply, targetFilePath);
        }
        if (sendBtn) sendBtn.disabled = false;

    } catch (err) {
        removeAiTyping();
        if (sendBtn) sendBtn.disabled = false;
        appendAiMessage('error', err.message);
        if (!editMode && aiConversation.at(-1)?.role === 'user') aiConversation.pop();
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
        aiInlineWidget.clear();
        aiInlineWidget = null;
        cm.focus();
        return;
    }

    const cursor     = cm.getCursor();
    const lineNum    = cursor.line;
    const selection  = cm.getSelection();
    const lineText   = cm.getLine(lineNum) || '';
    const hintText   = selection
        ? selection.slice(0, 55) + (selection.length > 55 ? '…' : '')
        : lineText.trim().slice(0, 55) || `line ${lineNum + 1}`;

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

    setTimeout(() => inputEl.focus(), 50);

    const closeWidget = () => {
        aiInlineWidget?.clear();
        aiInlineWidget = null;
        cm.focus();
    };

    el.querySelector('.ai-inline-close').onclick = closeWidget;
    inputEl.addEventListener('keydown', e => { if (e.key === 'Escape') closeWidget(); });

    const ARROW_SVG = `<svg viewBox="0 0 16 16" fill="currentColor"><path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/></svg>`;

    const doSend = async () => {
        const prompt = inputEl.value.trim();
        if (!prompt) return;

        const key = getAiKey();
        if (!key) { openAiPanel(); showAiKeyBanner(); closeWidget(); return; }

        sendEl.disabled  = true;
        inputEl.disabled = true;
        sendEl.innerHTML = '<div class="ai-inline-spinner"></div>';

        const context = selection || lineText;

        try {
            const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${key}`,
                    'HTTP-Referer': window.location.origin,
                    'X-Title': 'Leaf Notes',
                },
                body: JSON.stringify({
                    model: 'nvidia/nemotron-3-super-120b-a12b:free',
                    max_tokens: 800,
                    messages: [
                        {
                            role: 'system',
                            content:
                                'You are a writing assistant in a Markdown editor. ' +
                                'The user gives you text and an instruction. ' +
                                'Reply ONLY with the rewritten text. No explanations, no code fences.',
                        },
                        { role: 'user', content: `Text:\n${context}\n\nInstruction: ${prompt}` },
                    ],
                }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error?.message || `HTTP ${res.status}`);
            }

            const data   = await res.json();
            const result = (data.choices?.[0]?.message?.content || '').trim();

            sendEl.disabled  = false;
            inputEl.disabled = false;
            sendEl.innerHTML = ARROW_SVG;

            resultTx.textContent = result;
            resultEl.classList.remove('hidden');
            aiInlineWidget?.changed();

            el.querySelector('.ai-inline-accept').onclick = () => {
                if (selection) {
                    cm.replaceSelection(result);
                } else {
                    const ln = cm.getLine(lineNum);
                    cm.replaceRange(result, { line: lineNum, ch: 0 }, { line: lineNum, ch: ln.length });
                }
                closeWidget();
            };
            el.querySelector('.ai-inline-reject').onclick = closeWidget;

        } catch (err) {
            sendEl.disabled  = false;
            inputEl.disabled = false;
            sendEl.innerHTML = ARROW_SVG;
            inputEl.value       = '';
            inputEl.placeholder = '⚠ ' + err.message;
        }
    };

    sendEl.onclick = doSend;
    inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') doSend(); });
}

// ── Init ──────────────────────────────────────────────────────

function initAiChat() {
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
