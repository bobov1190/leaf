// ═══════════════════════════════════════════════════════════════════════════════
// publish/view.js — the publish modal and the toolbar button.
// ═══════════════════════════════════════════════════════════════════════════════

const $ = id => document.getElementById(id);

export function createView(host) {
    function show(state, { url, message } = {}) {
        const modal = $('publishModal');
        if (!modal) return;
        $('publishLoading').style.display = state === 'loading' ? 'flex' : 'none';
        $('publishSuccess').style.display = state === 'success' ? 'block' : 'none';
        $('publishError').style.display   = state === 'error'   ? 'block' : 'none';
        if (state === 'success' && url) $('publishUrl').value = url;
        if (state === 'error') $('publishErrorText').textContent = message || 'Unknown error';
        modal.classList.remove('hidden');
    }

    const close = () => $('publishModal')?.classList.add('hidden');

    async function copyUrl() {
        const input = $('publishUrl');
        if (!input?.value) return;
        try {
            await navigator.clipboard.writeText(input.value);
        } catch {
            input.select();                       // clipboard blocked: legacy path
            document.execCommand('copy');
        }
        host.toast('Link copied! ✓');
        close();
    }

    function openLink() {
        const url = $('publishUrl')?.value;
        if (url) window.open(url, '_blank', 'noopener');
    }

    /** Shows the toolbar button only while a publishable file is open. */
    function updateButton(visible) {
        const btn = $('publishBtn');
        if (btn) btn.style.display = visible ? '' : 'none';
    }

    return { show, close, copyUrl, openLink, updateButton };
}
