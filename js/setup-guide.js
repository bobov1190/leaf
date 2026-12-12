/**
 * setup-guide.js — Visual "get started" checklist shown in the main
 * content area after sign-in until the user finishes setup.
 * Now sandbox-aware: anonymous users see a different welcome state.
 */
(function () {
    'use strict';

    function icon(path) {
        return `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${path}"/></svg>`;
    }
    const CHECK       = icon('M5 13l4 4L19 7');
    const FOLDER_ICON = icon('M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z');
    const FILE_ICON   = icon('M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z');
    const LEAF_SVG    = `<svg viewBox="0 0 44 44" fill="none" width="48" height="48">
    <rect x="4" y="11" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.12)" stroke="rgba(124,106,247,0.35)" stroke-width="1.5"/>
    <rect x="9" y="6" width="26" height="30" rx="3.5" fill="rgba(124,106,247,0.85)"/>
    <line x1="15" y1="15" x2="29" y2="15" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="15" y1="21" x2="29" y2="21" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="15" y1="27" x2="24" y2="27" stroke="rgba(255,255,255,0.65)" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`;

    function showSetupGuide() {
        const ca = document.getElementById('contentArea');
        if (!ca) return;
        if (ca.querySelector('.markdown-content') || ca.querySelector('.le-wrap') || ca.querySelector('.le-wrap-code')) return;

        const isAnon  = !!(window.currentUser && window.currentUser.isAnonymous);
        const hasVault = !!(window.currentActiveVault);

        // ── Sandbox (anonymous) state ─────────────────────────────────────────
        if (isAnon && !(window.fileStructure && window.fileStructure.length)) {
            ca.innerHTML = `
            <div class="sg-wrap fade-in">
                <div class="sg-header">
                    <div class="sg-logo">${LEAF_SVG}</div>
                    <h1 class="sg-title">Sandbox mode</h1>
                    <p class="sg-subtitle">Create notes right now — everything is saved locally in the browser</p>
                </div>
                <div class="sg-steps">
                    <div class="sg-step sg-active">
                        <div class="sg-step-aside">
                            <div class="sg-badge">${FILE_ICON}</div>
                        </div>
                        <div class="sg-step-content">
                            <div class="sg-step-header">
                                <span class="sg-step-name">Create your first note</span>
                                <span class="sg-tag-active">Start here</span>
                            </div>
                            <p class="sg-step-desc">Click the <strong>"New file"</strong> button in the left panel, or use the button below.</p>
                            <button class="sg-btn" onclick="createSandboxFile('')">${FILE_ICON} New file</button>
                        </div>
                    </div>
                    <div class="sg-step sg-locked">
                        <div class="sg-step-aside">
                            <div class="sg-badge">${FOLDER_ICON}</div>
                        </div>
                        <div class="sg-step-content">
                            <div class="sg-step-header">
                                <span class="sg-step-name">GitHub sync</span>
                                <span class="sg-tag-locked">GitHub accounts only</span>
                            </div>
                            <p class="sg-step-desc">Sign in with GitHub to store your notes in a repository and access them from any device.</p>
                            <button class="sg-btn" onclick="const m=document.getElementById('authModal');m.classList.remove('hidden');m.style.display=''">
                                Sign in with GitHub →
                            </button>
                        </div>
                    </div>
                </div>
                <div class="sg-tip">💡 Sandbox data is stored in this browser only. Sign in with GitHub for reliable storage.</div>
            </div>`;
            return;
        }

        // ── GitHub user: only need to add a repo ─────────────────────────────
        if (hasVault || isAnon) {
            // Working start screen (Today / recent files) — see quick-access.js
            if (window.LeafQuick) { ca.innerHTML = LeafQuick.startScreen(); return; }
            ca.innerHTML = `
            <div class="sg-wrap fade-in">
                <div class="sg-done-state">
                    <div class="sg-done-icon">${LEAF_SVG}</div>
                    <div class="sg-done-title">All set!</div>
                    <div class="sg-done-sub">Select a file from the left panel to get started</div>
                    <div class="sg-shortcuts-row">
                        <kbd>Ctrl+K</kbd><span>Quick search</span>
                        <kbd>Ctrl+T</kbd><span>New tab</span>
                        <kbd>Ctrl+S</kbd><span>Save</span>
                    </div>
                </div>
            </div>`;
            return;
        }

        // GitHub user, no vault yet → show only the repo step
        ca.innerHTML = `
        <div class="sg-wrap fade-in">
            <div class="sg-header">
                <div class="sg-logo">${LEAF_SVG}</div>
                <h1 class="sg-title">Almost there!</h1>
                <p class="sg-subtitle">GitHub connected — just add a notes repository to get started</p>
            </div>
            <div class="sg-steps">
                <div class="sg-step sg-done">
                    <div class="sg-step-aside">
                        <div class="sg-badge">${CHECK}</div>
                        <div class="sg-connector"></div>
                    </div>
                    <div class="sg-step-content">
                        <div class="sg-step-header">
                            <span class="sg-step-name">GitHub connected</span>
                            <span class="sg-tag-done">Done ✓</span>
                        </div>
                        <div class="sg-confirmed">${CHECK} Token obtained automatically via OAuth</div>
                    </div>
                </div>
                <div class="sg-step sg-active">
                    <div class="sg-step-aside">
                        <div class="sg-badge">1</div>
                    </div>
                    <div class="sg-step-content">
                        <div class="sg-step-header">
                            <span class="sg-step-name">Add a repository</span>
                            <span class="sg-tag-active">To do</span>
                        </div>
                        <p class="sg-step-desc">Specify a GitHub repository where your <code>.md</code> notes will be stored. You can use any existing repository.</p>
                        <div class="sg-howto">
                            <div class="sg-howto-row"><span class="sg-num">1</span><span>Click the 📁 <strong>"Repositories"</strong> button in the left panel (or the button below)</span></div>
                            <div class="sg-howto-row"><span class="sg-num">2</span><span>Enter the repository address: <code>username/repo-name</code></span></div>
                            <div class="sg-howto-row"><span class="sg-num">3</span><span>Click <strong>Add</strong>, then <strong>Open</strong> — files will load in the left panel</span></div>
                        </div>
                        <button class="sg-btn" onclick="openVaultModal()">${FOLDER_ICON} Add repository</button>
                    </div>
                </div>
            </div>
            <div class="sg-tip">💡 No notes repository? <a href="https://github.com/new" target="_blank">Create a new one</a> on GitHub, then add it here.</div>
        </div>`;
    }

    window.showSetupGuide    = showSetupGuide;
    window.refreshSetupGuide = function () {
        const ca = document.getElementById('contentArea');
        if (ca && ca.querySelector('.sg-wrap')) showSetupGuide();
    };
})();
