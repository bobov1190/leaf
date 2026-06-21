// ═══════════════════════════════════════════════════════════════════════════════
// PUBLISH.JS — Publish HTML files to GitHub Pages and get a shareable link
// Depends on: state.js, github.js (getTokenLocally, currentFile, currentActiveVault)
//             ui.js (showToast, openTokenModal)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Entry point ───────────────────────────────────────────────────────────────

async function publishCurrentFile() {
    if (!currentFile || !currentFile.endsWith('.html')) return;

    const token = getTokenLocally();
    if (!token) { openTokenModal(); return; }

    const vault = window.currentActiveVault;
    if (!vault) { showToast('No active repository', 'error'); return; }

    const { owner, repo } = vault;

    openPublishModal('loading');

    try {
        // 1. Enable Pages (idempotent — safe to call even if already enabled)
        await _enablePages(owner, repo, token);

        // 2. Get the Pages base URL
        const base = await _getPagesBase(owner, repo, token);

        // 3. Build the full file URL
        const fileUrl = base + '/' + currentFile;

        // 4. Show the shareable link
        openPublishModal('success', fileUrl);
    } catch (err) {
        console.error('[publish]', err);
        openPublishModal('error', null, err.message);
    }
}

// ── GitHub Pages API helpers ──────────────────────────────────────────────────

async function _enablePages(owner, repo, token) {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/pages`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/vnd.github+json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ source: { branch: 'main', path: '/' } }),
    });

    // 201 = just created  |  409 = already enabled  |  422 = already enabled (some repos)
    if (res.status === 201 || res.status === 409 || res.status === 422) return;

    if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || `GitHub Pages API error: ${res.status}`);
    }
}

async function _getPagesBase(owner, repo, token) {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/pages`, {
        headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/vnd.github+json',
        },
    });

    // Pages not yet fully provisioned — construct URL manually (will work once deployed)
    if (res.status === 404) {
        return `https://${owner}.github.io/${repo}`;
    }

    if (!res.ok) throw new Error(`Failed to read Pages info: ${res.status}`);

    const data = await res.json();
    // Remove trailing slash so we can safely append /path
    return (data.html_url || `https://${owner}.github.io/${repo}`).replace(/\/$/, '');
}

// ── Publish button visibility ─────────────────────────────────────────────────

/** Call whenever the active file changes to show/hide the Publish button. */
function updatePublishBtn() {
    const btn = document.getElementById('publishBtn');
    if (!btn) return;
    const isHtml = !!(currentFile && currentFile.endsWith('.html'));
    btn.style.display = isHtml ? '' : 'none';
}

// ── Modal helpers ─────────────────────────────────────────────────────────────

function openPublishModal(state, url, errorMsg) {
    const modal   = document.getElementById('publishModal');
    const loading = document.getElementById('publishLoading');
    const success = document.getElementById('publishSuccess');
    const error   = document.getElementById('publishError');

    if (!modal) return;

    loading.style.display = state === 'loading' ? 'flex' : 'none';
    success.style.display = state === 'success' ? 'block' : 'none';
    error.style.display   = state === 'error'   ? 'block' : 'none';

    if (state === 'success' && url) {
        document.getElementById('publishUrl').value = url;
    }
    if (state === 'error' && errorMsg) {
        document.getElementById('publishErrorText').textContent = errorMsg;
    }

    modal.classList.remove('hidden');
}

function closePublishModal() {
    const modal = document.getElementById('publishModal');
    if (modal) modal.classList.add('hidden');
}

function copyPublishUrl() {
    const url = document.getElementById('publishUrl')?.value;
    if (!url) return;
    navigator.clipboard.writeText(url).then(() => {
        showToast('Link copied! ✓');
        closePublishModal();
    }).catch(() => {
        // Fallback for browsers that block clipboard
        document.getElementById('publishUrl').select();
        document.execCommand('copy');
        showToast('Link copied! ✓');
        closePublishModal();
    });
}

function openPublishedLink() {
    const url = document.getElementById('publishUrl')?.value;
    if (url) window.open(url, '_blank');
}
