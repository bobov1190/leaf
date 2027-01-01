// modules/products — what each product is, who may buy it, what to do next.
//   createProducts(host)  host: planner-style file port + { document, snapshot(), loadRepos() }
import { createStore, STAGES, FOCUS, READY, idleDays } from './store.js';

const LEADS = ['Новый', 'Написал', 'Обсуждаем', 'Отправил цену', 'Оплачено', 'Отказ'];
const SEED = [['Yuppi', 'yuppinews yuppinewsletter'], ['YNews', 'mobile-ynews desktop-ynews newsfetcher kunuzparser'],
    ['Telephony AI', 'ai-callcenter phoneApi aisterisk aiphonecalling telephony-gen3'], ['Efira', 'efira'], ['Leaf', 'leaf'],
    ['yuppivibe + ycenter', 'ycenter yuppivibe'], ['AI-parking', ''], ['FADECODE', 'fadecode'], ['Voice MQTT', 'voice_mqtt_controller'],
    ['DOROTHY', 'dorothy'], ['CTRL+T', 'ctrl-t-full']];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function createProducts(host) {
    const doc = host.document;
    const store = createStore(host);
    const alive = {};
    let root = null, tab = 'products', sel = null, filter = -1;

    const isP = () => tab === 'products';
    const items = () => isP() ? store.list() : store.leads();
    const current = () => items().find(x => x.id === sel);
    const $ = s => root.querySelector(s);
    const due = l => l.status < 4 && (!l.when || l.when <= day(host.now()));

    // one grid of cards: stage and next step are edited right on the card
    function listHtml() {
        const repos = isP() ? host.snapshot() : [];
        const names = isP() ? STAGES : LEADS, key = isP() ? 'stage' : 'status';
        const all = items().sort((a, b) => isP()
            ? (b.focus === 'main') - (a.focus === 'main') || b.stage - a.stage || (idleDays(a, repos) ?? 1e9) - (idleDays(b, repos) ?? 1e9)
            : String(a.when).localeCompare(String(b.when)));
        const chips = [[-1, 'Все', all.length], ...names.map((n, i) => [i, n, all.filter(x => x[key] === i).length])]
            .map(([i, n, count]) => `<button data-filter="${i}" class="${i === filter ? 'on' : ''}">${n} <span>${count}</span></button>`).join('');
        const draw = x => {
            const select = `<select data-q="${key}" aria-label="Этап">${names.map((n, i) => `<option value="${i}"${x[key] === i ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
            const line = (k, text) => `<input class="pr-next" data-q="${k}" value="${esc(x[k])}" placeholder="${text}" aria-label="${text}">`;
            if (!isP()) return `<article class="pr-card${due(x) ? ' due' : ''}" data-id="${x.id}">
<header><button class="pr-name" data-sel="${x.id}">${esc(x.name || 'Без имени')}</button>${select}</header>${line('note', 'О чём договорились')}
<footer><span>${esc(x.amount || 'без суммы')}</span><span>${due(x) ? 'пора написать' : esc(x.when)}</span></footer></article>`;
            const idle = idleDays(x, repos), main = x.focus === 'main';
            return `<article class="pr-card${main ? ' main' : ''}" data-id="${x.id}">
<header><button class="pr-star" data-star="${x.id}" title="В фокусе" aria-pressed="${main}">${main ? '★' : '☆'}</button><button class="pr-name" data-sel="${x.id}">${esc(x.name)}</button>${select}</header>
${line('next', 'Следующий шаг…')}
<footer><span>${esc(x.price || 'нет цены')}</span><span>${alive[x.id] === false ? 'демо не отвечает' : idle === null ? 'нет репо' : idle ? `пуш ${idle} дн. назад` : 'пуш сегодня'}</span><span title="Готовность к продаже">${x.ready.length}/${READY.length}</span></footer>
<i><i style="width:${x.ready.length / READY.length * 100}%"></i></i></article>`;
        };
        const seed = isP() && !all.length ? '<button class="pr-main" data-act="seed">Добавить мои проекты</button>' : '';
        return `<nav class="pr-filter">${chips}</nav><div class="pr-cards">${all.filter(x => filter < 0 || x[key] === filter).map(draw).join('')}${seed}</div>`;
    }

    const input = (x, k, label, attrs = '') => `<label>${label}<input data-k="${k}" value="${esc(x[k])}" ${attrs}></label>`;
    const pills = (x, k, pairs) => `<div class="pr-pills">${pairs.map(([v, t]) => `<button data-set="${k}" data-v="${v}" class="${String(x[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;

    function detailHtml() {
        const x = current();
        if (!x) return `<div class="pr-empty">${items().length ? 'Выбери слева' : isP()
            ? '<p>Продуктов пока нет</p><button class="pr-main" data-act="seed">Добавить мои проекты</button>'
            : '<p>Клиентов пока нет</p><button class="pr-main" data-act="add">Добавить первого</button>'}</div>`;
        const body = isP() ? `${pills(x, 'stage', STAGES.map((s, i) => [i, s]))}
${input(x, 'next', 'Следующий шаг', 'class="pr-big" placeholder="Одно конкретное действие"')}
${pills(x, 'focus', Object.entries(FOCUS))}
<div class="pr-grid">${input(x, 'offer', 'Что продаю и кому')}${input(x, 'price', 'Цена')}${input(x, 'url', 'Ссылка на демо', 'placeholder="https://"')}${input(x, 'repos', 'Репозитории через пробел')}</div>
<h4>Готовность к продаже <span>${x.ready.length}/${READY.length}</span></h4>
<div class="pr-pills">${READY.map(r => `<button data-ready="${r}" class="${x.ready.includes(r) ? 'on' : ''}">${x.ready.includes(r) ? '✓ ' : ''}${r}</button>`).join('')}</div>`
            : `${pills(x, 'status', LEADS.map((s, i) => [i, s]))}
${input(x, 'note', 'Заметка', 'class="pr-big" placeholder="О чём договорились"')}
<div class="pr-grid">${input(x, 'contact', 'Telegram, телефон или email')}<label>Продукт<select data-k="product"><option value="">не выбран</option>${store.list().map(p => `<option value="${p.id}"${p.id === x.product ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
${input(x, 'amount', 'Сумма', 'type="number"')}${input(x, 'when', 'Когда написать', 'type="date"')}</div>`;
        return `<button class="pr-back" data-act="back">✕ Закрыть</button>
<input class="pr-title" data-k="name" value="${esc(x.name)}" placeholder="${isP() ? 'Название' : 'Кто'}">${body}
<footer>${isP() ? '<button class="pr-main" data-act="review">Проверил сегодня</button>' : ''}<button class="pr-del" data-act="del">Удалить</button></footer>`;
    }

    function renderList() {
        const ps = store.list(), ls = store.leads();
        $('.pr-meta').textContent = isP() ? `${ps.filter(p => p.stage >= 3).length} из ${ps.length} готовы к продаже`
            : `получено ${ls.filter(l => l.status === 4).reduce((a, l) => a + (+l.amount || 0), 0)}`;
        $('.pr-list').innerHTML = listHtml();
    }

    function render() {
        if (!root) return;
        root.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
        root.classList.toggle('picked', !!current());
        renderList();
        $('.pr-detail').innerHTML = detailHtml();
    }

    const close = () => { root?.remove(); root = null; host.onClose?.(); doc.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };

    function toggleFocus(id) {
        const p = store.list().find(x => x.id === id);
        if (p.focus !== 'main' && store.list().filter(x => x.focus === 'main').length >= 2)
            return host.toast('В фокусе максимум 2 продукта', 'error');
        store.put({ ...p, focus: p.focus === 'main' ? 'keep' : 'main' });
        render();
    }

    function onClick(e) {
        let el = e.target.closest('button');
        // a click on the empty part of a card opens it
        if (!el && !e.target.closest('input, select')) el = e.target.closest('.pr-card')?.querySelector('[data-sel]');
        if (!el) return;
        if (el.dataset.star) return toggleFocus(el.dataset.star);
        if (el.dataset.filter) { filter = +el.dataset.filter; return renderList(); }
        const { act, tab: t, sel: s, set, v, ready } = el.dataset;
        const x = current();
        if (act === 'close') return close();
        if (t) { tab = t; sel = null; filter = -1; }
        if (s) sel = s;
        if (act === 'back') sel = null;
        if (act === 'seed') SEED.forEach(([name, repos]) => store.put({ name, repos }));
        if (act === 'add') {
            filter = -1;
            sel = 'n' + host.now().toString(36);
            store.put(isP() ? { id: sel, name: 'Новый продукт' } : { id: sel, kind: 'lead', name: '', status: 0 });
        }
        if (x && act === 'del') {
            // second click confirms: no browser dialogs
            if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Точно удалить?'; return; }
            store.put({ ...x, deleted: true });
            sel = null;
        }
        if (x && act === 'review') { store.put({ ...x, reviewedAt: host.now() }); host.toast('Отмечено', 'success'); }
        if (x && set === 'focus' && v === 'main' && store.list().filter(p => p.focus === 'main' && p.id !== x.id).length >= 2)
            return host.toast('В фокусе максимум 2 продукта', 'error');
        if (x && set) store.put({ ...x, [set]: set === 'focus' ? v : +v });
        if (x && ready) store.put({ ...x, ready: x.ready.includes(ready) ? x.ready.filter(r => r !== ready) : [...x.ready, ready] });
        render();
    }

    // only the list is redrawn, so focus stays in the form
    function onChange(e) {
        const q = e.target.dataset.q;
        if (q) {
            const item = items().find(i => i.id === e.target.closest('.pr-card').dataset.id);
            const text = q === 'next' || q === 'note';
            store.put({ ...item, [q]: text ? e.target.value.trim() : +e.target.value });
            // no redraw after typing: it would take the focus from the next field
            if (!text) render();
            return;
        }
        const x = current(), k = e.target.dataset.k;
        if (!x || !k) return;
        store.put({ ...x, [k]: e.target.value.trim() });
        renderList();
    }

    const ping = () => Promise.all(store.list().filter(p => /^https?:\/\//.test(p.url || '')).map(async p => {
        try { await host.fetch(p.url, { mode: 'no-cors', signal: AbortSignal.timeout(8000) }); alive[p.id] = true; }
        catch { alive[p.id] = false; }
    }));

    return {
        async summary() { await store.load(); return { products: store.list(), leads: store.leads() }; },
        close,
        async open(view = 'products') {
            if (root) return;
            tab = view; sel = null;
            root = doc.createElement('div');
            root.id = 'productsOverlay';
            root.innerHTML = `<div class="pr-top"><b>Products</b><nav><button data-tab="products">Продукты</button><button data-tab="clients">Клиенты</button></nav>
<span class="pr-meta">Загрузка…</span><button class="pr-main" data-act="add">+ Добавить</button><button data-act="close" title="Закрыть">✕</button></div>
<div class="pr-body"><aside class="pr-list"></aside><section class="pr-detail"></section></div>`;
            root.addEventListener('click', onClick);
            root.addEventListener('change', onChange);
            doc.addEventListener('keydown', onKey);
            doc.body.appendChild(root);
            await store.load();
            render();
            await Promise.allSettled([host.loadRepos(), ping()]);
            if (root && !doc.activeElement?.classList.contains('pr-next')) renderList();
        },
    };
}
