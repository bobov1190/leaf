// modules/products — what each product is, who may buy it, what to do next.
//   createProducts(host)  host: planner-style file port + { document, snapshot(), loadRepos() }
import { createStore, STAGES, FOCUS, READY, idleDays, warnings } from './store.js';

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
    let root = null, tab = 'products', sel = null, drag = null;

    const isP = () => tab === 'products';
    const items = () => isP() ? store.list() : store.leads();
    const current = () => items().find(x => x.id === sel);
    const $ = s => root.querySelector(s);
    const due = l => l.status < 4 && (!l.when || l.when <= day(host.now()));

    const card = (x, title, sub, hint, bar) => `<button class="pr-row${x.id === sel ? ' active' : ''}" draggable="true" data-sel="${x.id}">
<b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}${bar === undefined ? '' : `<i><i style="width:${bar}%"></i></i>`}${hint ? `<em>${esc(hint)}</em>` : ''}</button>`;

    // a board: columns are stages, cards are dragged between them
    function listHtml() {
        const repos = isP() ? host.snapshot() : [];
        const all = items().sort((a, b) => isP() ? (a.focus !== 'main') - (b.focus !== 'main') : String(a.when).localeCompare(String(b.when)));
        const draw = x => {
            if (!isP()) return card(x, x.name || 'Без имени', [x.amount, x.when].filter(Boolean).join(' · '), due(x) ? 'пора написать' : '');
            const idle = idleDays(x, repos);
            return card(x, (x.focus === 'main' ? '★ ' : '') + x.name, [x.price, idle === null ? '' : `пуш ${idle} дн. назад`].filter(Boolean).join(' · '),
                alive[x.id] === false ? 'демо не отвечает' : x.next ? '→ ' + x.next : warnings(x, idle, host.now())[0], x.ready.length / READY.length * 100);
        };
        const seed = isP() && !all.length ? '<button class="pr-main" data-act="seed">Добавить мои проекты</button>' : '';
        return (isP() ? STAGES : LEADS).map((title, i) => {
            const col = all.filter(x => x[isP() ? 'stage' : 'status'] === i);
            return `<div class="pr-col" data-col="${i}"><h4>${title} <span>${col.length}</span></h4>${col.map(draw).join('')}${i ? '' : seed}</div>`;
        }).join('');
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

    function onClick(e) {
        const el = e.target.closest('button');
        if (!el) return;
        const { act, tab: t, sel: s, set, v, ready } = el.dataset;
        const x = current();
        if (act === 'close') return close();
        if (t) { tab = t; sel = null; }
        if (s) sel = s;
        if (act === 'back') sel = null;
        if (act === 'seed') SEED.forEach(([name, repos]) => store.put({ name, repos }));
        if (act === 'add') {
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
            root.addEventListener('dragstart', e => { drag = e.target.dataset.sel; e.dataTransfer.setData('text', drag); });
            root.addEventListener('dragover', e => { if (e.target.closest('[data-col]')) e.preventDefault(); });
            root.addEventListener('drop', e => {
                const col = e.target.closest('[data-col]'), x = items().find(i => i.id === drag);
                if (!col || !x) return;
                e.preventDefault();
                store.put({ ...x, [isP() ? 'stage' : 'status']: +col.dataset.col });
                render();
            });
            doc.addEventListener('keydown', onKey);
            doc.body.appendChild(root);
            await store.load();
            render();
            await Promise.allSettled([host.loadRepos(), ping()]);
            if (root) renderList();
        },
    };
}
