// ═══════════════════════════════════════════════════════════════
// AI-CHAT.JS  —  Right-panel AI assistant + Ctrl+I inline chat
// Depends on: state.js (currentFile, fileCache), ui.js (escapeHtml, showToast)
// ═══════════════════════════════════════════════════════════════

// ── Module state ─────────────────────────────────────────────
let aiPanelOpen    = false;
let aiConversation = [];      // { role: 'user'|'assistant', content: string }[]
let aiInlineWidget = null;    // current CM line widget

// ── API key helpers ───────────────────────────────────────────

function getAiKey() {
    return localStorage.getItem('leaf_ai_key') || '';
}

function saveAiKey(key) {
    localStorage.setItem('leaf_ai_key', key.trim());
}

// ── Panel open/close/toggle ───────────────────────────────────

function openAiPanel() {
    aiPanelOpen = true;
    document.getElementById('aiPanel').classList.add('open');
    const tog = document.getElementById('aiPanelToggle');
    tog.classList.add('active');
    tog.style.right = '280px';
    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
    setTimeout(() => {
        const ta = document.getElementById('aiTextarea');
        if (ta) ta.focus();
    }, 180);
}

function closeAiPanel() {
    aiPanelOpen = false;
    document.getElementById('aiPanel').classList.remove('open');
    const tog = document.getElementById('aiPanelToggle');
    tog.classList.remove('active');
    tog.style.right = '0';
}

function toggleAiPanel() {
    aiPanelOpen ? closeAiPanel() : openAiPanel();
}

// ── Context badge  ────────────────────────────────────────────

function updateAiContextBadge() {
    const badge = document.getElementById('aiContextBadge');
    if (!badge) return;
    if (currentFile) {
        const name = currentFile.split('/').pop();
        badge.innerHTML =
            `<span class="ai-ctx-icon">📄</span>` +
            `<span class="ai-ctx-name">${escapeHtml(name)}</span>`;
    } else {
        badge.innerHTML =
            `<span class="ai-ctx-icon">💭</span>` +
            `<span class="ai-ctx-name">No file — general chat</span>`;
    }
}

// ── Get raw content of the current file  ─────────────────────

function getAiFileContext() {
    if (!currentFile) return null;
    // Live CodeMirror instance has the freshest version
    if (window.leInstance && typeof window.leInstance.getValue === 'function') {
        return { name: currentFile.split('/').pop(), content: window.leInstance.getValue() };
    }
    const cached = fileCache.get(currentFile);
    if (cached && cached.raw != null) {
        return { name: currentFile.split('/').pop(), content: cached.raw };
    }
    return null;
}

// ── API key banner (first-time setup) ─────────────────────────

function showAiKeyBanner() {
    const list = document.getElementById('aiMessagesList');
    // Don't double-add
    if (list.querySelector('.ai-key-banner')) return;

    const banner = document.createElement('div');
    banner.className = 'ai-key-banner';
    banner.innerHTML =
        `<strong style="color:var(--text)">API key required</strong><br>` +
        `Enter your Anthropic key to enable the AI assistant.  ` +
        `<a href="https://console.anthropic.com/account/keys" target="_blank" rel="noreferrer">Get a key ↗</a>` +
        `<div class="ai-key-input-row">` +
          `<input class="ai-key-input" type="password" placeholder="sk-ant-…" id="aiKeyInput" autocomplete="off">` +
          `<button class="ai-key-save-btn" id="aiKeySaveBtn">Save</button>` +
        `</div>`;
    list.prepend(banner);

    document.getElementById('aiKeySaveBtn').addEventListener('click', () => {
        const val = document.getElementById('aiKeyInput').value.trim();
        if (!val) return;
        saveAiKey(val);
        banner.remove();
        showToast('API key saved ✓');
    });
    document.getElementById('aiKeyInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') document.getElementById('aiKeySaveBtn').click();
    });
}

// ── Render a message into the list  ──────────────────────────

function appendAiMessage(role, content) {
    const list = document.getElementById('aiMessagesList');

    // Remove empty state if present
    const empty = list.querySelector('.ai-empty-state');
    if (empty) empty.remove();

    const div = document.createElement('div');
    div.className = `ai-msg ai-msg-${role}`;

    if (role === 'user') {
        div.innerHTML =
            `<div class="ai-msg-bubble">${escapeHtml(content)}</div>`;

    } else if (role === 'assistant') {
        const rendered = (typeof marked !== 'undefined')
            ? marked.parse(content)
            : escapeHtml(content).replace(/\n/g, '<br>');
        div.innerHTML =
            `<div class="ai-msg-avatar">✨</div>` +
            `<div class="ai-msg-bubble">${rendered}</div>`;
        div.querySelectorAll('pre code').forEach(block => {
            if (typeof hljs !== 'undefined') hljs.highlightElement(block);
        });

    } else if (role === 'error') {
        div.innerHTML = `<div class="ai-msg-error">⚠ ${escapeHtml(content)}</div>`;
    }

    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
    return div;
}

function appendAiTyping() {
    const list = document.getElementById('aiMessagesList');
    const div = document.createElement('div');
    div.className = 'ai-msg ai-msg-assistant ai-msg-typing';
    div.id = 'aiTypingIndicator';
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
    const el = document.getElementById('aiTypingIndicator');
    if (el) el.remove();
}

// ── Clear conversation ────────────────────────────────────────

function clearAiConversation() {
    aiConversation = [];
    const list = document.getElementById('aiMessagesList');
    list.innerHTML = '';
    renderAiEmptyState();
    updateAiContextBadge();
    if (!getAiKey()) showAiKeyBanner();
}

function renderAiEmptyState() {
    const list = document.getElementById('aiMessagesList');
    const hints = [
        'Summarize this note',
        'Find action items',
        'Improve the writing',
        'Explain this to me',
    ];
    const hintHtml = hints.map(h =>
        `<div class="ai-empty-hint-pill" data-hint="${escapeHtml(h)}">${escapeHtml(h)}</div>`
    ).join('');
    list.innerHTML =
        `<div class="ai-empty-state">` +
          `<div class="ai-empty-icon">✨</div>` +
          `<div class="ai-empty-title">AI Assistant</div>` +
          `<div class="ai-empty-sub">Ask anything about your notes — or just chat.</div>` +
          `<div class="ai-empty-hints">${hintHtml}</div>` +
        `</div>`;
    // Hint pills → pre-fill textarea
    list.querySelectorAll('.ai-empty-hint-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            const ta = document.getElementById('aiTextarea');
            if (!ta) return;
            ta.value = pill.dataset.hint;
            ta.focus();
            ta.dispatchEvent(new Event('input'));
        });
    });
}

// ── Send message to Anthropic API ────────────────────────────

async function sendAiMessage() {
    const ta = document.getElementById('aiTextarea');
    const msg = ta.value.trim();
    if (!msg) return;

    let apiKey = getAiKey();
    if (!apiKey) {
        showAiKeyBanner();
        return;
    }

    // Reset textarea
    ta.value = '';
    ta.style.height = 'auto';

    // Add user bubble
    appendAiMessage('user', msg);
    aiConversation.push({ role: 'user', content: msg });

    // Build system prompt with file context
    const ctx = getAiFileContext();
    let system =
        'You are an AI assistant embedded in Leaf, a Markdown note editor. ' +
        'Be concise and helpful. Format responses in Markdown when useful.';
    if (ctx) {
        system =
            `You are an AI assistant embedded in Leaf, a Markdown note editor.\n` +
            `The user is viewing: "${ctx.name}"\n\n` +
            `<file_content>\n${ctx.content.slice(0, 12000)}\n</file_content>\n\n` +
            `Help the user with questions about their note — writing, editing, ideas, summaries. Be concise.`;
    }

    // Show typing + disable send
    appendAiTyping();
    const sendBtn = document.getElementById('aiSendBtn');
    if (sendBtn) sendBtn.disabled = true;

    try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01',
                'anthropic-dangerous-allow-browser': 'true',
            },
            body: JSON.stringify({
                model: 'claude-sonnet-4-20250514',
                max_tokens: 1500,
                system,
                messages: aiConversation,
            }),
        });

        removeAiTyping();
        if (sendBtn) sendBtn.disabled = false;

        if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            if (res.status === 401) {
                localStorage.removeItem('leaf_ai_key');
                showAiKeyBanner();
                throw new Error('Invalid API key — please re-enter it above.');
            }
            throw new Error(errBody.error?.message || `HTTP ${res.status}`);
        }

        const data = await res.json();
        const reply = data.content?.[0]?.text || '(empty response)';
        aiConversation.push({ role: 'assistant', content: reply });
        appendAiMessage('assistant', reply);

    } catch (err) {
        removeAiTyping();
        if (sendBtn) sendBtn.disabled = false;
        appendAiMessage('error', err.message);
        // Pop the failed user turn
        if (aiConversation.at(-1)?.role === 'user') aiConversation.pop();
    }
}

// ── Ctrl+I Inline Chat ────────────────────────────────────────

function triggerInlineChat() {
    const cm = window.leInstance;
    if (!cm) {
        // Not in CodeMirror — fall back to opening the side panel
        openAiPanel();
        return;
    }

    // Toggle: if widget already open, close it
    if (aiInlineWidget) {
        aiInlineWidget.clear();
        aiInlineWidget = null;
        cm.focus();
        return;
    }

    const cursor       = cm.getCursor();
    const lineNumber   = cursor.line;
    const selectedText = cm.getSelection();

    // Build the widget element
    const el = document.createElement('div');
    el.className = 'ai-inline-widget';

    const hintText = selectedText
        ? `"${selectedText.slice(0, 50)}${selectedText.length > 50 ? '…' : ''}"`
        : `line ${lineNumber + 1}`;

    el.innerHTML =
        `<div class="ai-inline-header">` +
          `<span class="ai-inline-icon">✨</span>` +
          `<span class="ai-inline-label">AI Edit</span>` +
          `<span class="ai-inline-hint">${escapeHtml(hintText)}</span>` +
          `<button class="ai-inline-close" title="Close (Esc)">✕</button>` +
        `</div>` +
        `<div class="ai-inline-input-row">` +
          `<input class="ai-inline-input" type="text" placeholder="Describe what to change…" autocomplete="off">` +
          `<button class="ai-inline-send" title="Send (Enter)">` +
            `<svg viewBox="0 0 16 16" fill="currentColor">` +
              `<path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/>` +
            `</svg>` +
          `</button>` +
        `</div>` +
        `<div class="ai-inline-result hidden">` +
          `<div class="ai-inline-result-text"></div>` +
          `<div class="ai-inline-actions">` +
            `<button class="ai-inline-accept">✓ Accept</button>` +
            `<button class="ai-inline-reject">✕ Discard</button>` +
          `</div>` +
        `</div>`;

    aiInlineWidget = cm.addLineWidget(lineNumber, el, {
        coverGutter: false,
        noHScroll: true,
    });

    const inputEl  = el.querySelector('.ai-inline-input');
    const sendEl   = el.querySelector('.ai-inline-send');
    const resultEl = el.querySelector('.ai-inline-result');
    const resultTx = el.querySelector('.ai-inline-result-text');

    setTimeout(() => inputEl.focus(), 40);

    // Close helpers
    const closeWidget = () => {
        if (aiInlineWidget) { aiInlineWidget.clear(); aiInlineWidget = null; }
        cm.focus();
    };

    el.querySelector('.ai-inline-close').addEventListener('click', closeWidget);
    inputEl.addEventListener('keydown', e => { if (e.key === 'Escape') closeWidget(); });

    // Send logic
    const doSend = async () => {
        const prompt = inputEl.value.trim();
        if (!prompt) return;

        let apiKey = getAiKey();
        if (!apiKey) {
            openAiPanel();
            showAiKeyBanner();
            closeWidget();
            return;
        }

        sendEl.disabled   = true;
        inputEl.disabled  = true;
        sendEl.innerHTML  = '<div class="ai-inline-spinner"></div>';

        const lineContent = cm.getLine(lineNumber) || '';
        const context     = selectedText || lineContent;

        try {
            const res = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                    'anthropic-dangerous-allow-browser': 'true',
                },
                body: JSON.stringify({
                    model: 'claude-sonnet-4-20250514',
                    max_tokens: 800,
                    system:
                        'You are an AI writing assistant in a Markdown editor. ' +
                        'The user will give you a piece of text and an instruction. ' +
                        'Reply ONLY with the edited/replacement text — no explanations, ' +
                        'no preamble, no outer code fence. Return the text directly.',
                    messages: [{ role: 'user', content: `Text:\n${context}\n\nInstruction: ${prompt}` }],
                }),
            });

            // Restore send button
            sendEl.disabled  = false;
            inputEl.disabled = false;
            sendEl.innerHTML =
                `<svg viewBox="0 0 16 16" fill="currentColor">` +
                `<path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/>` +
                `</svg>`;

            if (!res.ok) {
                const errBody = await res.json().catch(() => ({}));
                throw new Error(errBody.error?.message || `HTTP ${res.status}`);
            }

            const data   = await res.json();
            const result = data.content?.[0]?.text || '';

            // Show result
            resultTx.textContent = result;
            resultEl.classList.remove('hidden');

            // Accept → replace text in editor
            el.querySelector('.ai-inline-accept').addEventListener('click', () => {
                if (selectedText) {
                    cm.replaceSelection(result);
                } else {
                    const line = cm.getLine(lineNumber);
                    cm.replaceRange(result, { line: lineNumber, ch: 0 }, { line: lineNumber, ch: line.length });
                }
                closeWidget();
            });

            // Reject → just close
            el.querySelector('.ai-inline-reject').addEventListener('click', closeWidget);

        } catch (err) {
            sendEl.disabled  = false;
            inputEl.disabled = false;
            sendEl.innerHTML =
                `<svg viewBox="0 0 16 16" fill="currentColor">` +
                `<path d="M.5 1.163A1 1 0 0 1 1.97.28l12.868 6.837a1 1 0 0 1 0 1.766L1.969 15.72A1 1 0 0 1 .5 14.836V10.33a1 1 0 0 1 .816-.983L8.5 8 1.316 6.653A1 1 0 0 1 .5 5.67V1.163Z"/>` +
                `</svg>`;
            inputEl.value       = '';
            inputEl.placeholder = '⚠ ' + err.message;
        }
    };

    sendEl.addEventListener('click', doSend);
    inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') doSend(); });
}

// ── Init ──────────────────────────────────────────────────────

function initAiChat() {
    // Buttons
    document.getElementById('aiPanelToggle').addEventListener('click', toggleAiPanel);
    document.getElementById('aiCloseBtn').addEventListener('click', closeAiPanel);
    document.getElementById('aiClearBtn').addEventListener('click', clearAiConversation);
    document.getElementById('aiSendBtn').addEventListener('click', sendAiMessage);

    // Textarea: Enter = send, Shift+Enter = newline
    const ta = document.getElementById('aiTextarea');
    ta.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAiMessage(); }
    });
    ta.addEventListener('input', () => {
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    });

    // Ctrl+I shortcut
    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'i') {
            e.preventDefault();
            triggerInlineChat();
        }
    });

    // Initial empty state
    renderAiEmptyState();

    // Expose for external modules
    window.openAiPanel         = openAiPanel;
    window.closeAiPanel        = closeAiPanel;
    window.toggleAiPanel       = toggleAiPanel;
    window.updateAiContextBadge = updateAiContextBadge;
}

document.addEventListener('DOMContentLoaded', initAiChat);
