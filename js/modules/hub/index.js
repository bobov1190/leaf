// modules/hub — the start screen: one command bar for everything, live tiles, app dock.
//   host: { document, isReady(), summary(), snapshot(), loadRepos(), run(action),
//           files(), openFile(path), addTask(text), searchText(q), askAI(q) }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const APPS = [
    ['today', '📅', 'Заметка дня', 265], ['new', '✏️', 'Новая заметка', 210], ['planner', '✅', 'Планер', 150],
    ['products', '📦', 'Продукты', 30], ['clients', '🤝', 'Клиенты', 345], ['reports', '📊', 'Отчёты', 190],
    ['graph', '🕸️', 'Граф', 285], ['galaxy', '🌌', 'Галактика', 240], ['search', '🔍', 'Поиск', 55],
    ['ai', '✨', 'AI-чат', 315], ['commands', '⌘', 'Команды', 120], ['upload', '⬆️', 'Загрузить', 15],
];

export function createHub(host) {
    const doc = host.document;
    let data = null, busy = false, query = '', options = [], active = 0;

    const localDay = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
    const money = n => n.toLocaleString('ru-RU');

    // ── command bar ─────────────────────────────────────────────────────────
    function buildOptions(q) {
        const text = q.trim(), low = text.toLowerCase();
        if (!text) return [];
        const apps = APPS.filter(a => a[2].toLowerCase().includes(low))
            .map(([id, icon, title]) => ({ icon, title, hint: 'открыть', go: () => host.run(id) }));
        const files = host.files().filter(p => p.toLowerCase().includes(low)).slice(0, 5)
            .map(p => ({ icon: '📄', title: p.split('/').pop(), hint: p.split('/').slice(0, -1).join(' / '), go: () => host.openFile(p) }));
        return [...apps, ...files,
            { icon: '➕', title: `Задача: ${text}`, hint: 'tomorrow, fri, 19:30, !', go: () => host.addTask(text) },
            { icon: '🔍', title: 'Искать в тексте заметок', hint: text, go: () => host.searchText(text) },
            { icon: '✨', title: 'Спросить AI', hint: text, go: () => host.askAI(text) }];
    }

    function drawOptions() {
        const box = doc.querySelector('.os-results');
        if (!box) return;
        box.innerHTML = options.map((o, i) => `<button data-opt="${i}" class="${i === active ? 'on' : ''}"><i>${o.icon}</i><span>${esc(o.title)}</span><small>${esc(o.hint)}</small></button>`).join('');
    }

    function choose(i) {
        const option = options[i];
        if (!option) return;
        query = ''; options = [];
        const input = doc.querySelector('.os-cmd input');
        if (input) input.value = '';
        drawOptions();
        option.go();
    }

    // ── tiles ───────────────────────────────────────────────────────────────
    function fill() {
        const focusEl = doc.querySelector('.os-focus');
        if (!focusEl) return;
        const products = data?.products || [], leads = data?.leads || [];
        const today = localDay();

        const focus = products.filter(p => p.focus === 'main');
        focusEl.innerHTML = `<h3>В фокусе<button data-hub="products">все продукты →</button></h3>` + (focus.length
            ? focus.map(p => {
                const pct = Math.round((p.ready?.length || 0) / 6 * 100);
                return `<button class="os-prod" data-hub="products"><i style="--p:${pct}"><b>${pct}%</b></i><span><strong>${esc(p.name)}</strong><small>${esc(p.next || 'впиши следующий шаг')}</small></span></button>`;
            }).join('')
            : `<button class="os-empty" data-hub="products">Выбери до двух продуктов, которые будешь продавать</button>`);

        const open = leads.filter(l => l.status < 4);
        const due = open.filter(l => !l.when || l.when <= today);
        const won = leads.filter(l => l.status === 4).reduce((sum, l) => sum + (+l.amount || 0), 0);
        doc.querySelector('.os-sales').innerHTML = `<h3>Продажи<button data-hub="clients">клиенты →</button></h3>
<div class="os-nums"><span><b>${money(won)}</b>получено</span><span><b>${open.length}</b>в работе</span><span class="${due.length ? 'hot' : ''}"><b>${due.length}</b>написать</span></div>`
            + (due.length
                ? due.slice(0, 3).map(l => `<button class="os-line" data-hub="clients"><span>${esc(l.name || 'Без имени')}</span><small>${esc(l.when || 'нет даты')}</small></button>`).join('')
                : `<button class="os-empty" data-hub="clients">${leads.length ? 'Сегодня писать некому' : 'Добавь первого клиента'}</button>`);

        const repos = [...host.snapshot()].sort((a, b) => a.daysAgo - b.daysAgo).slice(0, 6);
        doc.querySelector('.os-pulse').innerHTML = `<h3>Пульс кода<button data-hub="reports">отчёты →</button></h3>` + (repos.length
            ? repos.map(r => `<button class="os-repo" data-hub="reports"><span>${esc(r.name)}</span><i><i style="width:${Math.max(4, 100 - r.daysAgo * 100 / 30)}%"></i></i><small>${r.daysAgo < 1 ? 'сегодня' : `${Math.floor(r.daysAgo)} дн.`}</small></button>`).join('')
            : '<p class="os-note">Загружаю репозитории…</p>');
    }

    async function refresh() {
        if (busy || !host.isReady()) return;
        busy = true;
        try {
            data = await host.summary();
            fill();
            await host.loadRepos();
            fill();
        } catch (e) { console.warn('[hub]', e); }
        finally { busy = false; }
    }

    // ── mounting ────────────────────────────────────────────────────────────
    function mountHero(hero) {
        const now = new Date(), h = now.getHours();
        const hello = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
        hero.innerHTML = `<p>${esc(now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
<h1>${hello}. Что делаем?</h1>
<div class="os-cmd"><input type="text" autocomplete="off" spellcheck="false" aria-label="Команда" placeholder="Найти файл, добавить задачу, спросить AI…"><kbd>/</kbd></div>
<div class="os-results"></div>`;
        const input = hero.querySelector('input');
        input.value = query;
        input.addEventListener('input', () => { query = input.value; options = buildOptions(query); active = 0; drawOptions(); });
        input.addEventListener('keydown', e => {
            if (e.isComposing) return;
            if (e.key === 'Enter') { e.preventDefault(); choose(active); }
            else if (e.key === 'Escape') { input.value = query = ''; options = []; drawOptions(); }
            else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
                e.preventDefault();
                active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
                drawOptions();
            }
        });
        drawOptions();
    }

    function mount() {
        const root = doc.querySelector('.qs-start.os');
        if (!root) return;
        const hero = root.querySelector('.os-hero');
        if (hero && !hero.firstChild) mountHero(hero);
        if (root.querySelector('.os-focus')) return;
        root.querySelector('.os-grid').insertAdjacentHTML('beforeend',
            '<section class="os-tile os-focus"></section><section class="os-tile os-sales"></section><section class="os-tile os-pulse"></section>');
        root.querySelector('.os-dock').innerHTML = APPS.map(([id, icon, title, hue]) =>
            `<button data-hub="${id}" style="--h:${hue}"><i>${icon}</i><span>${title}</span></button>`).join('');
        fill();
        refresh();
    }

    function onClick(e) {
        const option = e.target.closest('[data-opt]');
        const tile = e.target.closest('[data-hub]');
        if (!option && !tile) return;
        e.stopPropagation();   // menus close on outside clicks, and some actions open them
        if (option) choose(+option.dataset.opt);
        else host.run(tile.dataset.hub);
    }

    function onSlash(e) {
        if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .CodeMirror')) return;
        const input = doc.querySelector('.os-cmd input');
        if (!input || !input.offsetParent) return;
        e.preventDefault();
        input.focus();
    }

    return {
        refresh,
        init() {
            const area = doc.getElementById('contentArea');
            if (area) {
                new MutationObserver(mount).observe(area, { childList: true, subtree: true });
                area.addEventListener('click', onClick);
            }
            doc.addEventListener('keydown', onSlash);
            mount();
            // the vault is chosen some time after start
            const wait = setInterval(() => { if (data) clearInterval(wait); else if (doc.querySelector('.os-focus')) refresh(); }, 1500);
        },
    };
}
