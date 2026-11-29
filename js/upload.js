
// ═══════════════════════════════════════════════════════════════════════════════
// UPLOAD.JS — Upload files (PDF, PPTX, images, etc.) to the active GitHub repo
// Depends on: state.js, github.js (getTokenLocally, getActiveRepo), ui.js (showToast)
//             bootstrap.js (window.LeafSync.client)
// ═══════════════════════════════════════════════════════════════════════════════

(function () {

    // GitHub Contents API hard limit for base64-encoded file uploads
    const MAX_UPLOAD_MB = 50;

    // ── Core upload ───────────────────────────────────────────────────────────

    /**
     * Push one File to `repoPath` in the active GitHub repository.
     * Overwrites silently if the file already exists (the client looks up its sha).
     * Throws Error('NO_TOKEN') when the token is missing or rejected.
     */
    async function uploadFileToGitHub(file, repoPath) {
        const repoName = typeof getActiveRepo === 'function' ? getActiveRepo() : null;
        if (!repoName) throw new Error('No active repository selected.');

        const bytes = new Uint8Array(await file.arrayBuffer());

        try {
            await window.LeafSync.client.repo(repoName).putBytes({ path: repoPath, bytes });
        } catch (err) {
            if (err.kind === 'auth') {
                if (err.status === 401) throw new Error('NO_TOKEN');
                throw new Error('Access denied (403) — token is missing "repo" write permission.');
            }
            if (err.kind === 'rate') throw new Error('GitHub rate limit reached — try again in a few minutes.');
            if (err.kind === 'network') throw new Error('Network error — check your connection.');
            if (err.status === 422) throw new Error('GitHub rejected the file (422). It may be too large or the path is invalid.');
            throw err;
        }
    }

    // ── Entry point ───────────────────────────────────────────────────────────

    async function pickAndUploadFiles() {
        // 1. Pre-flight: token check (token lives in memory, restored at startup)
        if (!getTokenLocally()) {
            showToast('Set a GitHub token first', 'error');
            if (typeof openTokenModal === 'function') openTokenModal();
            return;
        }

        // 2. Pre-flight: repo check
        if (!getActiveRepo()) {
            showToast('No active repository selected', 'error');
            return;
        }

        // 3. Open file picker (reuse the hidden input to avoid duplicates)
        let input = document.getElementById('_leafUploadInput');
        if (!input) {
            input = document.createElement('input');
            input.type     = 'file';
            input.multiple = true;
            input.id       = '_leafUploadInput';
            input.style.display = 'none';
            document.body.appendChild(input);
        }
        input.value = '';  // allow re-selecting the same file

        input.onchange = async () => {
            const files = Array.from(input.files);
            if (!files.length) return;

            // Destination: folder of the currently open file, or repo root
            let folder = '';
            if (typeof currentFile === 'string' && currentFile.includes('/')) {
                folder = currentFile.split('/').slice(0, -1).join('/') + '/';
            }

            const btn = document.getElementById('uploadBtn');
            if (btn) btn.classList.add('uploading');

            let okCount = 0;

            for (const file of files) {
                // Clean up partial-download suffix (.pptx.part → .pptx)
                const cleanName = file.name.replace(/\.part$/i, '');
                const fileMB    = file.size / (1024 * 1024);

                // ── Size gate (shown immediately, no network call wasted) ──────
                if (file.size === 0) {
                    showToast(`"${cleanName}" is empty (0 bytes) — skipped`, 'error');
                    continue;
                }
                if (fileMB > MAX_UPLOAD_MB) {
                    showToast(
                        `"${cleanName}" is ${fileMB.toFixed(1)} MB — exceeds the ${MAX_UPLOAD_MB} MB GitHub API limit. Use the git CLI for large files.`,
                        'error'
                    );
                    continue;
                }

                // ── Upload ────────────────────────────────────────────────────
                const repoPath = folder + cleanName;
                showToast(`Uploading ${cleanName}${fileMB > 5 ? ` (${fileMB.toFixed(1)} MB)…` : '…'}`);

                try {
                    await uploadFileToGitHub(file, repoPath);
                    okCount++;
                } catch (err) {
                    console.error('[Leaf] Upload error:', err);
                    if (err.message === 'NO_TOKEN') {
                        showToast('GitHub token missing or expired — please update it', 'error');
                        if (typeof openTokenModal === 'function') openTokenModal();
                        if (btn) btn.classList.remove('uploading');
                        return;
                    }
                    showToast(`"${cleanName}": ${err.message}`, 'error');
                }
            }

            if (btn) btn.classList.remove('uploading');

            if (okCount > 0) {
                showToast(okCount === 1 ? `Uploaded ✓` : `Uploaded ${okCount} files ✓`, 'success');
                if (typeof loadRepository === 'function') await loadRepository();
            }
        };

        input.click();
    }

    window.pickAndUploadFiles = pickAndUploadFiles;
})();
