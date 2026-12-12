const BADGE_STYLE = [
    'position:fixed', 'bottom:34px', 'right:18px', 'z-index:9999', 'padding:7px 13px',
    'border-radius:var(--r,6px)', 'font-size:12px', 'font-weight:500', 'font-family:inherit',
    'pointer-events:none', 'opacity:0', 'transform:translateY(8px)',
    'transition:opacity .2s, transform .2s', 'box-shadow:0 6px 20px rgba(0,0,0,.45)',
    'backdrop-filter:blur(8px)', '-webkit-backdrop-filter:blur(8px)',
    'background:var(--surface2,#1e1f22)', 'border:1px solid var(--border-med,rgba(255,255,255,.1))',
].join(';');

const STATES = {
    synced: { text: '✓ Synced', color: 'var(--green,#3ec88c)', hide: true },
    local: { text: '💾 Saved locally', color: 'var(--text,#e0e0e0)' },
    syncing: { text: '↑ Syncing…', color: 'var(--accent-text,#c4b8ff)' },
    pulling: { text: '↓ Updating from GitHub…', color: 'var(--accent-text,#c4b8ff)' },
    offline: { text: '📴 Offline · changes are saved on this device', color: 'var(--text,#e0e0e0)' },
    error: { text: '✗ Sync failed', color: 'var(--red,#e05870)', hide: true },
    conflict: { text: '⚠ Sync conflict', color: 'var(--red,#e05870)' },
};

const PANEL_STYLE = 'max-width:420px;width:calc(100% - 32px);padding:20px;border-radius:10px;background:var(--surface2,#1e1f22);color:var(--text,#e0e0e0);border:1px solid var(--border-med,rgba(255,255,255,.1));box-shadow:0 12px 40px rgba(0,0,0,.5);font-size:13px;line-height:1.5';
const BUTTON_STYLE = 'padding:7px 12px;border-radius:6px;font:inherit;cursor:pointer;border:1px solid var(--border-med,rgba(255,255,255,.15));background:transparent;color:inherit';

export function createView(host) {
    const doc = host.document;
    const waiting = [];
    const seen = new Set();
    let badge = null;
    let hideTimer = null;
    let dialog = null;

    function node(tag, style, text) {
        const n = doc.createElement(tag);
        if (style) n.style.cssText = style;
        if (text) n.textContent = text;
        return n;
    }

    function setStatus(state) {
        if (!badge) {
            badge = node('div', BADGE_STYLE);
            badge.id = 'offlineBadge';
            doc.body.appendChild(badge);
        }
        const { text, color, hide } = STATES[state] || STATES.synced;
        badge.textContent = text;
        badge.style.color = color;
        badge.style.opacity = '1';
        badge.style.transform = 'translateY(0)';
        clearTimeout(hideTimer);
        if (hide) {
            hideTimer = setTimeout(() => {
                badge.style.opacity = '0';
                badge.style.transform = 'translateY(8px)';
            }, 3000);
        }
    }

    function close() {
        dialog?.remove();
        dialog = null;
        showNext();
    }

    async function choose(record, choice, buttons) {
        buttons.forEach(b => { b.disabled = true; });
        seen.delete(record.path);
        try {
            await host.resolve(record.path, choice);
        } catch (err) {
            host.toast(`Could not resolve conflict: ${err.message}`, 'error');
            seen.add(record.path);
        }
        close();
    }

    function showNext() {
        if (dialog || !waiting.length) return;
        const record = waiting.shift();
        dialog = node('div', 'position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55)');
        const panel = node('div', PANEL_STYLE);
        panel.appendChild(node('div', 'font-weight:600;font-size:14px;margin-bottom:8px', 'Sync conflict'));
        panel.appendChild(node('div', 'margin-bottom:16px', `“${record.file}” was changed on GitHub after you opened it, and your saved version is different. Which one should win?`));
        const row = node('div', 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap');
        const later = node('button', BUTTON_STYLE, 'Decide later');
        const theirs = node('button', BUTTON_STYLE, 'Use GitHub version');
        const mine = node('button', `${BUTTON_STYLE};background:var(--accent,#7c6af7);border-color:transparent;color:#fff`, 'Keep my version');
        const buttons = [later, theirs, mine];
        later.onclick = close;
        theirs.onclick = () => choose(record, 'theirs', buttons);
        mine.onclick = () => choose(record, 'mine', buttons);
        row.append(later, theirs, mine);
        panel.appendChild(row);
        dialog.appendChild(panel);
        doc.body.appendChild(dialog);
    }

    function showConflict(record) {
        if (seen.has(record.path)) return;
        seen.add(record.path);
        waiting.push(record);
        showNext();
    }

    return { setStatus, showConflict };
}
