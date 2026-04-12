// ═══════════════════════════════════════════════════════════════════════════════
// AUTO-SETUP.JS — Автоматически создаёт 'leafrepo' для новых GitHub-пользователей
//                 и мигрирует файлы из Sandbox в новый репозиторий.
// Зависит от: github.js, firestore.js, state.js, ui.js
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Вызывается когда у GitHub-пользователя нет ни одного vault'а.
 * 1. Получает GitHub username через API
 * 2. Создаёт репозиторий 'leafrepo' (если уже есть — пропускает)
 * 3. Регистрирует его как vault в Firestore + ставит активным
 * 4. Загружает файловое дерево
 * 5. Авто-открывает README.md (или первый файл)
 * 6. Мигрирует файлы из Sandbox (если есть)
 */
async function autoSetupLeafRepo() {
    const token = getTokenLocally();
    if (!token) {
        if (typeof showNoVaultsMessage === 'function') showNoVaultsMessage();
        return;
    }

    // Закрываем модал репозиториев если он вдруг открыт
    _closeAllModals();

    // Показываем лоадер в сайдбаре
    const fileTreeEl = document.getElementById('fileTree');
    if (fileTreeEl) {
        fileTreeEl.innerHTML = `
            <div class="loading fade-in" style="padding:24px 16px;text-align:center">
                <div class="spinner"></div>
                <div style="font-size:12px;opacity:.6;margin-top:10px;line-height:1.5">
                    Настраиваем ваше<br>хранилище…
                </div>
            </div>`;
    }

    // ── Шаг 1: Получаем GitHub username ──────────────────────────────────────
    let username;
    try {
        const res = await fetch('https://api.github.com/user', {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.github.v3+json'
            }
        });
        if (!res.ok) throw new Error(`GitHub /user: ${res.status}`);
        const data = await res.json();
        username = data.login;
    } catch (err) {
        console.error('[auto-setup] Не удалось получить GitHub username:', err);
        if (typeof showNoVaultsMessage === 'function') showNoVaultsMessage();
        return;
    }

    // ── Шаг 2: Создаём репозиторий leafrepo ──────────────────────────────────
    let repoCreated = false;
    try {
        const res = await fetch('https://api.github.com/user/repos', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Accept': 'application/vnd.github.v3+json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: 'leafrepo',
                description: '🍃 My notes — powered by Leaf',
                private: false,
                auto_init: true
            })
        });
        if (res.ok || res.status === 201) {
            repoCreated = true;
        } else if (res.status !== 422) {
            const e = await res.json();
            throw new Error(e.message || `HTTP ${res.status}`);
        }
        // 422 = уже существует — продолжаем
    } catch (err) {
        console.error('[auto-setup] Создание репо:', err);
    }

    // ── Шаг 3: Добавляем vault в Firestore + ставим активным ─────────────────
    const vault = await addVault(username, 'leafrepo', 'Leaf Notes');
    if (!vault) {
        if (typeof showNoVaultsMessage === 'function') showNoVaultsMessage();
        return;
    }

    await setActiveVault(vault.id);

    // Ставим активный vault СРАЗУ — до loadRepository()
    const vaultObj = { id: vault.id, owner: username, repo: 'leafrepo', name: 'Leaf Notes' };
    window.currentActiveVault = vaultObj;
    if (typeof updateVaultDisplay === 'function') updateVaultDisplay(vaultObj);

    if (repoCreated) {
        showToast('Репозиторий leafrepo создан ✓', 'success');
        // Ждём пока GitHub инициализирует initial commit
        await new Promise(r => setTimeout(r, 2000));
    }

    // ── Шаг 4: Загружаем репозиторий ─────────────────────────────────────────
    await loadRepository();

    // ── Шаг 5: Авто-открываем файл (README → первый .md → первый любой) ──────
    _autoOpenBestFile();

    // ── Шаг 6: Мигрируем файлы из Sandbox (если есть) ────────────────────────
    await _migrateSandboxToGitHub(username, 'leafrepo', token);
}

/**
 * Авто-открывает лучший файл из fileStructure:
 *   1. README.md в корне
 *   2. Первый .md файл
 *   3. Первый файл любого типа
 */
function _autoOpenBestFile() {
    if (!fileStructure || fileStructure.length === 0) return;
    const files = fileStructure.filter(f => f.type === 'blob');
    if (files.length === 0) return;

    // Приоритет 1: README.md в корне
    const readme = files.find(f => f.path.toLowerCase() === 'readme.md');
    if (readme) {
        setTimeout(() => openFileInTab(readme.path), 150);
        return;
    }

    // Приоритет 2: Любой .md файл
    const firstMd = files.find(f => /\.(md|markdown)$/i.test(f.path));
    if (firstMd) {
        setTimeout(() => openFileInTab(firstMd.path), 150);
        return;
    }

    // Приоритет 3: Первый файл вообще
    setTimeout(() => openFileInTab(files[0].path), 150);
}

/**
 * Закрывает все открытые модалы (vault, token, onboarding).
 */
function _closeAllModals() {
    ['vaultModal', 'tokenModal', 'onboardingModal'].forEach(id => {
        const el = document.getElementById(id);
        if (el && !el.classList.contains('hidden')) {
            el.classList.add('hidden');
        }
    });
}

/**
 * Загружает все sandbox-файлы из localStorage в GitHub-репозиторий,
 * затем очищает sandbox-данные.
 */
async function _migrateSandboxToGitHub(owner, repo, token) {
    const FS_KEY      = 'leaf_sandbox_files';
    const CONTENT_PFX = 'leaf_sandbox_cnt_';

    let sandboxFiles;
    try { sandboxFiles = JSON.parse(localStorage.getItem(FS_KEY) || '[]'); }
    catch { return; }

    const blobs = sandboxFiles.filter(f => f.type === 'blob');
    if (blobs.length === 0) return;

    showToast(`Переносим ${blobs.length} файл(ов) из Sandbox…`);

    const api     = `https://api.github.com/repos/${owner}/${repo}`;
    const headers = {
        'Authorization': `Bearer ${token}`,
        'Accept':        'application/vnd.github.v3+json',
        'Content-Type':  'application/json'
    };

    let uploaded = 0;
    for (const file of blobs) {
        const content = localStorage.getItem(CONTENT_PFX + file.path) || '';
        try {
            const res = await fetch(`${api}/contents/${file.path}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify({
                    message: `Import from Sandbox: ${file.path.split('/').pop()}`,
                    content: encodeBase64UTF8(content)
                })
            });
            if (res.ok || res.status === 201) uploaded++;
            else {
                const e = await res.json();
                console.warn(`[migrate] ${file.path}: ${e.message}`);
            }
        } catch (e) { console.warn('[migrate]', file.path, e); }
    }

    // Очищаем sandbox из localStorage
    localStorage.removeItem(FS_KEY);
    blobs.forEach(f => localStorage.removeItem(CONTENT_PFX + f.path));

    if (uploaded > 0) {
        showToast(`${uploaded} файл(ов) перенесено из Sandbox в leafrepo ✓`, 'success');
        await loadRepository();
        _autoOpenBestFile(); // Открываем лучший файл после миграции
    }
}

console.log('🚀 Auto-setup module loaded');
