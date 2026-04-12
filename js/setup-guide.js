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
        if (isAnon) {
            ca.innerHTML = `
            <div class="sg-wrap fade-in">
                <div class="sg-header">
                    <div class="sg-logo">${LEAF_SVG}</div>
                    <h1 class="sg-title">Sandbox режим</h1>
                    <p class="sg-subtitle">Создавайте заметки прямо сейчас — всё сохраняется локально в браузере</p>
                </div>
                <div class="sg-steps">
                    <div class="sg-step sg-active">
                        <div class="sg-step-aside">
                            <div class="sg-badge">${FILE_ICON}</div>
                        </div>
                        <div class="sg-step-content">
                            <div class="sg-step-header">
                                <span class="sg-step-name">Создайте первую заметку</span>
                                <span class="sg-tag-active">Начните здесь</span>
                            </div>
                            <p class="sg-step-desc">Нажмите кнопку <strong>«Новый файл»</strong> на панели слева, или воспользуйтесь кнопкой ниже.</p>
                            <button class="sg-btn" onclick="createSandboxFile('')">${FILE_ICON} Новый файл</button>
                        </div>
                    </div>
                    <div class="sg-step sg-locked">
                        <div class="sg-step-aside">
                            <div class="sg-badge">${FOLDER_ICON}</div>
                        </div>
                        <div class="sg-step-content">
                            <div class="sg-step-header">
                                <span class="sg-step-name">Синхронизация с GitHub</span>
                                <span class="sg-tag-locked">Только для GitHub-аккаунтов</span>
                            </div>
                            <p class="sg-step-desc">Войдите через GitHub, чтобы хранить заметки в репозитории и получить доступ к ним с любого устройства.</p>
                            <button class="sg-btn" onclick="const m=document.getElementById('authModal');m.classList.remove('hidden');m.style.display=''">
                                Войти через GitHub →
                            </button>
                        </div>
                    </div>
                </div>
                <div class="sg-tip">💡 Sandbox-данные хранятся только в этом браузере. Для надёжного хранения войдите через GitHub.</div>
            </div>`;
            return;
        }

        // ── GitHub user: only need to add a repo ─────────────────────────────
        if (hasVault) {
            ca.innerHTML = `
            <div class="sg-wrap fade-in">
                <div class="sg-done-state">
                    <div class="sg-done-icon">${LEAF_SVG}</div>
                    <div class="sg-done-title">Всё готово!</div>
                    <div class="sg-done-sub">Выберите файл из панели слева чтобы начать</div>
                    <div class="sg-shortcuts-row">
                        <kbd>Ctrl+K</kbd><span>Быстрый поиск</span>
                        <kbd>Ctrl+T</kbd><span>Новая вкладка</span>
                        <kbd>Ctrl+S</kbd><span>Сохранить</span>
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
                <h1 class="sg-title">Почти готово!</h1>
                <p class="sg-subtitle">GitHub подключён — осталось добавить репозиторий с заметками</p>
            </div>
            <div class="sg-steps">
                <div class="sg-step sg-done">
                    <div class="sg-step-aside">
                        <div class="sg-badge">${CHECK}</div>
                        <div class="sg-connector"></div>
                    </div>
                    <div class="sg-step-content">
                        <div class="sg-step-header">
                            <span class="sg-step-name">GitHub подключён</span>
                            <span class="sg-tag-done">Выполнено ✓</span>
                        </div>
                        <div class="sg-confirmed">${CHECK} Токен получен автоматически через OAuth</div>
                    </div>
                </div>
                <div class="sg-step sg-active">
                    <div class="sg-step-aside">
                        <div class="sg-badge">1</div>
                    </div>
                    <div class="sg-step-content">
                        <div class="sg-step-header">
                            <span class="sg-step-name">Добавьте репозиторий</span>
                            <span class="sg-tag-active">Нужно сделать</span>
                        </div>
                        <p class="sg-step-desc">Укажите GitHub репозиторий где будут храниться ваши <code>.md</code> заметки. Можно использовать любой существующий репозиторий.</p>
                        <div class="sg-howto">
                            <div class="sg-howto-row"><span class="sg-num">1</span><span>Нажмите кнопку 📁 <strong>«Репозитории»</strong> в левой панели (или кнопку ниже)</span></div>
                            <div class="sg-howto-row"><span class="sg-num">2</span><span>Введите адрес репозитория: <code>username/repo-name</code></span></div>
                            <div class="sg-howto-row"><span class="sg-num">3</span><span>Нажмите <strong>Добавить</strong>, затем <strong>Открыть</strong> — файлы загрузятся в панель слева</span></div>
                        </div>
                        <button class="sg-btn" onclick="openVaultModal()">${FOLDER_ICON} Добавить репозиторий</button>
                    </div>
                </div>
            </div>
            <div class="sg-tip">💡 Нет репозитория с заметками? <a href="https://github.com/new" target="_blank">Создайте новый</a> на GitHub, затем добавьте его сюда.</div>
        </div>`;
    }

    window.showSetupGuide    = showSetupGuide;
    window.refreshSetupGuide = function () {
        const ca = document.getElementById('contentArea');
        if (ca && ca.querySelector('.sg-wrap')) showSetupGuide();
    };
})();
