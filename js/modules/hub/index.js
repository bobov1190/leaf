// modules/hub — the start screen: one command bar for everything, live lists, text nav.
//   host: { document, isReady(), summary(), snapshot(), loadRepos(), run(action),
//           files(), openFile(path), addTask(text), searchText(q), askAI(q) }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const APPS = [
    ['today', 'Заметка дня'], ['new', 'Новая заметка'], ['planner', 'Планер'], ['products', 'Продукты'],
    ['clients', 'Клиенты'], ['reports', 'Отчёты'], ['graph', 'Граф'], ['galaxy', 'Галактика'],
    ['search', 'Поиск'], ['ai', 'AI-чат'], ['commands', 'Команды'], ['upload', 'Загрузить'],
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
        const apps = APPS.filter(a => a[1].toLowerCase().includes(low))
            .map(([id, title]) => ({ title, hint: 'открыть', go: () => host.run(id) }));
        const files = host.files().filter(p => p.toLowerCase().includes(low)).slice(0, 5)
            .map(p => ({ title: p.split('/').pop(), hint: p.split('/').slice(0, -1).join(' / '), go: () => host.openFile(p) }));
        return [...apps, ...files,
            { title: `Добавить задачу «${text}»`, hint: 'tomorrow, fri, 19:30, !', go: () => host.addTask(text) },
            { title: 'Искать в тексте заметок', hint: text, go: () => host.searchText(text) },
            { title: 'Спросить AI', hint: text, go: () => host.askAI(text) }];
    }

    function drawOptions() {
        const box = doc.querySelector('.os-results');
        if (!box) return;
        box.innerHTML = options.map((o, i) => `<button data-opt="${i}" class="${i === active ? 'on' : ''}"><span>${esc(o.title)}</span><small>${esc(o.hint)}</small></button>`).join('');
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

    // ── lists ───────────────────────────────────────────────────────────────
    function fill() {
        const focusEl = doc.querySelector('.os-focus');
        if (!focusEl) return;
        const products = data?.products || [], leads = data?.leads || [];
        const today = localDay();

        const focus = products.filter(p => p.focus === 'main');
        focusEl.innerHTML = `<h3>В фокусе<button data-hub="products">Все продукты</button></h3>` + (focus.length
            ? focus.map(p => `<button class="os-prod" data-hub="products"><span><strong>${esc(p.name)}</strong><small>${esc(p.next || 'Следующий шаг не записан')}</small></span><em title="Готовность к продаже">${p.ready?.length || 0} из 6</em></button>`).join('')
            : `<button class="os-empty" data-hub="products">Выбери до двух продуктов, которые будешь продавать</button>`);

        const open = leads.filter(l => l.status < 4);
        const due = open.filter(l => !l.when || l.when <= today);
        const won = leads.filter(l => l.status === 4).reduce((sum, l) => sum + (+l.amount || 0), 0);
        doc.querySelector('.os-sales').innerHTML = `<h3>Продажи<button data-hub="clients">Клиенты</button></h3>
<dl class="os-nums"><div><dt>Получено</dt><dd>${money(won)}</dd></div><div><dt>Сделок в работе</dt><dd>${open.length}</dd></div><div class="${due.length ? 'hot' : ''}"><dt>Пора написать</dt><dd>${due.length}</dd></div></dl>`
            + (due.length
                ? due.slice(0, 3).map(l => `<button class="os-line" data-hub="clients"><span>${esc(l.name || 'Без имени')}</span><small>${esc(l.when || 'нет даты')}</small></button>`).join('')
                : `<button class="os-empty" data-hub="clients">${leads.length ? 'Сегодня писать некому' : 'Добавь первого клиента'}</button>`);

        const repos = [...host.snapshot()].sort((a, b) => a.daysAgo - b.daysAgo).slice(0, 5);
        doc.querySelector('.os-pulse').innerHTML = `<h3>Репозитории<button data-hub="reports">Отчёты</button></h3>` + (repos.length
            ? repos.map(r => `<button class="os-repo" data-hub="reports"><span>${esc(r.name)}</span><small>${r.daysAgo < 1 ? 'сегодня' : `${Math.floor(r.daysAgo)} дн.`}</small></button>`).join('')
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
        const date = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
        hero.innerHTML = `<h1>${esc(date[0].toUpperCase() + date.slice(1))}</h1>
<div class="os-cmd"><input type="text" autocomplete="off" spellcheck="false" aria-label="Команда" placeholder="Найти файл или добавить задачу"><kbd>/</kbd></div>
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
        root.querySelector('.os-dock').innerHTML = APPS.map(([id, title]) => `<button data-hub="${id}">${title}</button>`).join('');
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
