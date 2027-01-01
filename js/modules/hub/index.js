// modules/hub — the start screen as a control panel for every Leaf feature.
//   host: { document, isReady(), summary(), snapshot(), loadRepos(), run(action) }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const TILES = [['today', '📅', 'Заметка дня'], ['new', '✏️', 'Новая заметка'], ['search', '🔍', 'Поиск'], ['commands', '⌘', 'Команды'],
    ['planner', '✅', 'Планер'], ['products', '📦', 'Продукты'], ['clients', '🤝', 'Клиенты'], ['reports', '📊', 'Отчёты'],
    ['graph', '🕸️', 'Граф заметок'], ['galaxy', '🌌', 'Галактика'], ['ai', '✨', 'AI-чат'], ['upload', '⬆️', 'Загрузить']];

export function createHub(host) {
    const doc = host.document;
    let data = null, busy = false;

    const card = (title, action, rows, empty) => `<section><h3>${title}<button data-hub="${action}">открыть →</button></h3>
${rows.length ? rows.slice(0, 4).map(([a, b]) => `<button class="hub-line" data-hub="${action}"><span>${esc(a)}</span><small>${esc(b)}</small></button>`).join('') : `<p>${empty}</p>`}</section>`;

    function fill() {
        const el = doc.querySelector('#plHome .hub-cards');
        if (!el) return;
        const { products = [], leads = [] } = data || {};
        const d = new Date(), today = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        const focus = products.filter(p => p.focus === 'main');
        const due = leads.filter(l => l.status < 4 && (!l.when || l.when <= today));
        const repos = [...host.snapshot()].sort((a, b) => a.daysAgo - b.daysAgo);
        el.innerHTML = card('Фокус', 'products', focus.map(p => [p.name, p.next || 'впиши следующий шаг']), 'Выбери до двух главных продуктов')
            + card('Написать клиентам', 'clients', due.map(l => [l.name || 'Без имени', l.when || 'нет даты']), 'Сегодня никому')
            + card('Где шла работа', 'reports', repos.map(r => [r.name, r.daysAgo < 1 ? 'сегодня' : `${Math.floor(r.daysAgo)} дн. назад`]), 'Загружаю репозитории…');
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

    function mount() {
        const root = doc.getElementById('plHome');
        if (!root?.querySelector('.hm-top') || root.querySelector('.hub')) return;
        const el = doc.createElement('div');
        el.className = 'hub';
        el.innerHTML = `<nav>${TILES.map(([a, i, t]) => `<button data-hub="${a}"><i>${i}</i><span>${t}</span></button>`).join('')}</nav><div class="hub-cards"></div>`;
        el.addEventListener('click', e => {
            const b = e.target.closest('[data-hub]');
            if (!b) return;
            e.stopPropagation();   // menus close on outside clicks, and some tiles open them
            host.run(b.dataset.hub);
        });
        root.prepend(el);
        fill();
        refresh();
    }

    return {
        refresh,
        init() {
            const area = doc.getElementById('contentArea');
            if (area) new MutationObserver(mount).observe(area, { childList: true, subtree: true });
            mount();
            // the vault is chosen some time after start
            const wait = setInterval(() => { if (data) clearInterval(wait); else if (doc.querySelector('.hub')) refresh(); }, 1500);
        },
    };
}
