// ══════════════════════════════════════════════════════════════════
// TREE-VIRTUALIZER.JS — Virtual scroll для больших деревьев файлов.
// Активируется только при THRESHOLD+ файлах. Для малых деревьев —
// renderFileTree() в filetree.js работает как обычно.
// ══════════════════════════════════════════════════════════════════

const TreeVirtualizer = (() => {

    // ── Константы ────────────────────────────────────────────────
    const ITEM_HEIGHT = 28;   // px — высота одной строки дерева
    const BUFFER      = 6;    // дополнительных строк сверху/снизу
    const THRESHOLD   = 500;  // минимум файлов для активации

    // ── Состояние ────────────────────────────────────────────────
    let _active   = false;
    let _items    = [];   // плоский массив всех видимых узлов
    let _el       = null; // .file-tree контейнер
    let _spacer   = null; // div, задающий общую высоту
    let _list     = null; // div с видимыми элементами
    let _raf      = null; // requestAnimationFrame id
    let _ro       = null; // ResizeObserver
    let _scrollY  = 0;
    let _viewH    = 0;

    // ── Инициализация ─────────────────────────────────────────────
    function init(containerEl) {
        _teardown();
        _el = containerEl;

        if (typeof buildTree === 'undefined' || typeof fileStructure === 'undefined') return;
        if (fileStructure.length < THRESHOLD) { _active = false; return; }

        _items  = _flatten(buildTree(fileStructure), 0);
        _viewH  = _el.clientHeight;
        _active = true;

        _buildDOM();
        _scheduleRender();

        _el.addEventListener('scroll', _onScroll, { passive: true });

        _ro = new ResizeObserver(() => {
            _viewH = _el.clientHeight;
            _scheduleRender();
        });
        _ro.observe(_el);
    }


    // ── DOM ───────────────────────────────────────────────────────
    function _buildDOM() {
        // Очищаем контейнер
        _el.innerHTML = '';
        _scrollY = _el.scrollTop;

        // Внешний div: position:relative, высота = всё дерево
        _spacer = document.createElement('div');
        _spacer.style.cssText = `position:relative;width:100%;height:${_items.length * ITEM_HEIGHT}px`;

        // Внутренний div: видимые строки, смещается через translateY
        _list = document.createElement('div');
        _list.style.cssText = 'position:absolute;top:0;left:0;right:0;will-change:transform';

        _spacer.appendChild(_list);
        _el.appendChild(_spacer);

        // Перехватываем клики здесь, пока virtualizer активен
        _el.addEventListener('click', _onClick);
        _el.addEventListener('contextmenu', _onContextMenu);
        _el.addEventListener('mousedown', _onMiddleClick);
    }

    // ── Scroll handler ────────────────────────────────────────────
    function _onScroll() {
        _scrollY = _el.scrollTop;
        _scheduleRender();
    }

    function _scheduleRender() {
        if (_raf) return;
        _raf = requestAnimationFrame(() => {
            _raf = null;
            _render();
        });
    }

    // ── Рендер видимых элементов ──────────────────────────────────
    function _render() {
        if (!_active || !_spacer || !_list) return;

        const startIdx = Math.max(0, Math.floor(_scrollY / ITEM_HEIGHT) - BUFFER);
        const endIdx   = Math.min(
            _items.length,
            Math.ceil((_scrollY + _viewH) / ITEM_HEIGHT) + BUFFER
        );

        // Смещаем список на startIdx строк вниз
        _list.style.transform = `translateY(${startIdx * ITEM_HEIGHT}px)`;

        let html = '';
        for (let i = startIdx; i < endIdx; i++) {
            html += _renderItem(_items[i]);
        }
        _list.innerHTML = html;
    }


    // ── Рендер одного элемента ────────────────────────────────────
    function _renderItem(node) {
        const pad = `padding-left:${node.depth * 16 + 10}px`;
        const h   = `height:${ITEM_HEIGHT}px`;

        if (node.type === 'tree') {
            const collapsed = collapsedFolders.has(node.path);
            return `<div class="tree-item folder" style="${pad};${h}" data-path="${node.path}"
                droptarget="true" draggable="true">
                <svg class="chevron-icon ${collapsed ? '' : 'open'}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/>
                </svg>
                <svg class="tree-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                          d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
                </svg>
                <span>${node.name}</span>
            </div>`;
        }

        const ext         = node.name.split('.').pop().toLowerCase();
        const displayName = (ext === 'md' || ext === 'markdown')
            ? node.name.replace(/\.(md|markdown)$/i, '')
            : node.name;

        return `<div class="tree-item file ${currentFile === node.path ? 'active' : ''}"
            style="${pad};${h}" data-path="${node.path}" draggable="true">
            ${typeof getFileIcon === 'function' ? getFileIcon(node.name) : ''}
            <span>${displayName}</span>
        </div>`;
    }

    // ── Клик: папка (toggle) или файл (open) ──────────────────────
    function _onClick(e) {
        if (!_active) return;
        const item = e.target.closest('.tree-item');
        if (!item) return;
        e.stopPropagation();

        const path = item.getAttribute('data-path');

        if (item.classList.contains('folder')) {
            if (collapsedFolders.has(path)) {
                collapsedFolders.delete(path);
            } else {
                collapsedFolders.add(path);
            }
            if (typeof saveCollapsedState === 'function') saveCollapsedState();
            update(); // пересобираем flatList и перерисовываем
        } else if (item.classList.contains('file')) {
            if (typeof openFileInTab === 'function') {
                openFileInTab(path, e.ctrlKey || e.metaKey);
            }
        }
    }


    // ── Средняя кнопка мыши — открыть в новой вкладке ────────────
    function _onMiddleClick(e) {
        if (!_active || e.button !== 1) return;
        const item = e.target.closest('.tree-item.file');
        if (!item) return;
        e.preventDefault();
        if (typeof openFileInTab === 'function') {
            openFileInTab(item.getAttribute('data-path'), true);
        }
    }

    // ── Контекстное меню ──────────────────────────────────────────
    function _onContextMenu(e) {
        if (!_active) return;
        const item = e.target.closest('.tree-item');
        if (!item) return;
        const path = item.getAttribute('data-path');
        const kind = item.classList.contains('folder') ? 'folder' : 'file';
        if (typeof showContextMenu === 'function') showContextMenu(e, path, kind);
    }

    // ── Flatten: дерево → плоский массив ─────────────────────────
    function _flatten(tree, depth) {
        const result    = [];
        const sortOrder = localStorage.getItem('leaf_sort_order') || 'folders-first';

        Object.entries(tree)
            .sort(([, a], [, b]) => {
                const aF = a.type === 'tree';
                const bF = b.type === 'tree';
                if (sortOrder === 'folders-first') {
                    if (aF && !bF) return -1;
                    if (!aF && bF) return 1;
                } else if (sortOrder === 'files-first') {
                    if (!aF && bF) return -1;
                    if (aF && !bF) return 1;
                }
                return a.name.localeCompare(b.name);
            })
            .forEach(([, node]) => {
                result.push({ ...node, depth });
                // Раскрытые папки — рекурсивно добавляем детей
                if (node.type === 'tree' && !collapsedFolders.has(node.path)) {
                    result.push(..._flatten(node.children, depth + 1));
                }
            });

        return result;
    }

    // ── Обновление после изменения структуры/состояния ───────────
    function update() {
        if (!_active) return;
        _items = _flatten(buildTree(fileStructure), 0);

        // Обновляем высоту spacer
        if (_spacer) _spacer.style.height = `${_items.length * ITEM_HEIGHT}px`;

        _scheduleRender();
    }

    // ── Очистка ───────────────────────────────────────────────────
    function _teardown() {
        if (_el) {
            _el.removeEventListener('scroll', _onScroll);
            _el.removeEventListener('click', _onClick);
            _el.removeEventListener('contextmenu', _onContextMenu);
            _el.removeEventListener('mousedown', _onMiddleClick);
        }
        if (_ro)  { _ro.disconnect(); _ro = null; }
        if (_raf) { cancelAnimationFrame(_raf); _raf = null; }
        _spacer = null;
        _list   = null;
        _active = false;
    }

    // ── Public API ────────────────────────────────────────────────
    return {
        init,
        update,
        isActive:          () => _active,
        renderVisibleItems: () => _scheduleRender(),
    };

})();

window.TreeVirtualizer = TreeVirtualizer;
console.log('🌳 TreeVirtualizer ready');
