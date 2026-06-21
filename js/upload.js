// ═══════════════════════════════════════════════════════════════════════════════
// UPLOAD.JS — Upload files (PDF, PPTX, images, etc.) to the active GitHub repo
// Depends on: state.js, github.js (getGithubAPI, authHeaders, getTokenLocally)
//             firestore.js (getGithubToken), ui.js (showToast)
// ═══════════════════════════════════════════════════════════════════════════════

(function () {

    // GitHub Contents API hard limit for base64-encoded file uploads
    const MAX_UPLOAD_MB = 50;

    // ── Helpers ───────────────────────────────────────────────────────────────

    /** ArrayBuffer → base64 (chunked to avoid stack overflow on large files) */
    function bufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        let bin = '';
        const CHUNK = 8192;
        for (let i = 0; i < bytes.length; i += CHUNK) {
            bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
        }
        return btoa(bin);
    }

    /** Resolve the current GitHub token (localStorage → Firestore fallback) */
    async function resolveToken() {
        const local = localStorage.getItem('github_token');
        if (local) return local;
        if (typeof getGithubToken === 'function') return (await getGithubToken()) || '';
        return '';
    }

    // ── Core upload ───────────────────────────────────────────────────────────

    /**
     * Push one File to `repoPath` in the active GitHub repository.
     * Overwrites silently if the file already exists (fetches SHA first).
     */
    async function uploadFileToGitHub(file, repoPath) {
        const api = getGithubAPI();
        if (!api) throw new Error('No active repository selected.');

        const token = await resolveToken();
        if (!token) throw new Error('NO_TOKEN');

        const headers = {
            'Accept': 'application/vnd.github.v3+json',
            'Authorization': `Bearer ${token}`,
        };

        // Read existing SHA (needed to overwrite); 404 is fine — new file
        let existingSha = null;
        const checkRes = await fetch(`${api}/contents/${encodeURIComponent(repoPath).replace(/%2F/g, '/')}`, { headers });
        if (checkRes.ok) {
            existingSha = (await checkRes.json()).sha || null;
        } else if (checkRes.status === 401) {
            throw new Error('NO_TOKEN');
        } else if (checkRes.status === 403) {
            throw new Error('Access denied (403) — token is missing "repo" write permission.');
        } else if (checkRes.status !== 404) {
            throw new Error(`GitHub returned ${checkRes.status} while checking the file.`);
        }

        // Encode file content
        const b64 = bufferToBase64(await file.arrayBuffer());

        const body = {
            message: existingSha ? `Update ${file.name} via Leaf` : `Upload ${file.name} via Leaf`,
            content: b64,
        };
        if (existingSha) body.sha = existingSha;

        const putRes = await fetch(`${api}/contents/${encodeURIComponent(repoPath).replace(/%2F/g, '/')}`, {
            method:  'PUT',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body:    JSON.stringify(body),
        });

        if (!putRes.ok) {
            const err = await putRes.json().catch(() => ({}));
            if (putRes.status === 401) throw new Error('NO_TOKEN');
            if (putRes.status === 403) throw new Error('Access denied (403) — token is missing "repo" write permission.');
            if (putRes.status === 422) throw new Error('GitHub rejected the file (422). It may be too large or the path is invalid.');
            throw new Error(err.message || `Upload failed with status ${putRes.status}.`);
        }
    }

    // ── Entry point ───────────────────────────────────────────────────────────

    async function pickAndUploadFiles() {
        // 1. Pre-flight: token check
        const token = await resolveToken();
        if (!token) {
            showToast('Set a GitHub token first', 'error');
            if (typeof openTokenModal === 'function') openTokenModal();
            return;
        }

        // 2. Pre-flight: repo check
        if (!getGithubAPI()) {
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
