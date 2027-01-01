// modules/products — what each product is, where it stands, what to do next.
//   createProducts(host)  host: planner-style file port + { document, snapshot(), loadRepos() }
import { createStore, STAGES, FOCUS, READY, idleDays, warnings } from './store.js';
import { leadsHtml } from './leads.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const SEED = [['Yuppi', 'yuppinews yuppinewsletter'], ['YNews', 'mobile-ynews desktop-ynews newsfetcher kunuzparser'],
    ['Telephony AI', 'ai-callcenter phoneApi aisterisk aiphonecalling telephony-gen3'], ['Efira', 'efira'], ['Leaf', 'leaf'],
    ['yuppivibe + ycenter', 'ycenter yuppivibe'], ['AI-parking', ''], ['FADECODE', 'fadecode'], ['Voice MQTT', 'voice_mqtt_controller'],
    ['DOROTHY', 'dorothy'], ['CTRL+T', 'ctrl-t-full']];

export function createProducts(host) {
    const doc = host.document;
    const store = createStore(host);
    const alive = {};      // id → true/false: does the demo URL answer at all
    const opened = new Set();
    let root = null;

    const field = (p, k, label) => `<label>${label}<input data-k="${k}" value="${esc(p[k])}"></label>`;
    const select = (p, k, label, opts) => `<label>${label}<select data-k="${k}">${opts.map(([v, t]) => `<option value="${v}"${String(p[k]) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;

    function card(p, repos) {
        const idle = idleDays(p, repos), w = warnings(p, idle, host.now());
        const site = p.id in alive ? (alive[p.id] ? ' · демо отвечает' : ' · <b class="pr-bad">демо не отвечает</b>') : '';
        return `<details class="pr-card" data-id="${p.id}"${opened.has(p.id) ? ' open' : ''}>
<summary><strong>${esc(p.name)}</strong><span>${STAGES[p.stage]} · ${FOCUS[p.focus]} · готовность ${p.ready.length}/${READY.length}${idle === null ? '' : ` · пуш ${idle} дн. назад`}${site}</span>
<em>${p.next ? '→ ' + esc(p.next) : ''}</em>${w.length ? `<small class="pr-bad">${w.join(' · ')}</small>` : ''}</summary>
<div class="pr-form">${field(p, 'name', 'Название')}${field(p, 'next', 'Следующий шаг')}${field(p, 'offer', 'Что продаю и кому')}${field(p, 'price', 'Цена')}
${field(p, 'url', 'Ссылка на демо')}${field(p, 'repos', 'Репозитории через пробел')}${select(p, 'stage', 'Стадия', STAGES.map((s, i) => [i, s]))}${select(p, 'focus', 'Фокус', Object.entries(FOCUS))}
<fieldset>${READY.map(r => `<label><input type="checkbox" data-ready="${r}"${p.ready.includes(r) ? ' checked' : ''}> ${r}</label>`).join('')}</fieldset>
<button data-act="review">Проверил сегодня</button><button data-act="del">Удалить</button></div></details>`;
    }

    function render() {
        if (!root) return;
        const repos = host.snapshot();
        const rank = { main: 0, keep: 1, park: 2 };
        const list = store.list().sort((a, b) => rank[a.focus] - rank[b.focus] || b.stage - a.stage);
        root.innerHTML = `<div class="pr-box"><header><h2>Продукты</h2>
<span>${list.filter(p => p.stage >= 3).length} из ${list.length} готовы к продаже</span>
<button data-act="add">+ Продукт</button><button data-act="close">Закрыть</button></header>
${list.map(p => card(p, repos)).join('') || '<p>Пока пусто.</p><button data-act="seed">Добавить мои проекты из Reports</button>'}
${leadsHtml(store.leads(), list, host.now(), opened)}</div>`;
    }

    const find = el => store.list().find(p => p.id === el.closest('[data-id]')?.dataset.id);

    const findLead = el => store.leads().find(l => l.id === el.closest('[data-lead]')?.dataset.lead);

    function onClick(e) {
        const act = e.target.dataset?.act;
        if (!act) return;
        if (act === 'close') return root.remove(), root = null;
        if (act === 'add') store.put({ name: 'Новый продукт' });
        if (act === 'seed') SEED.forEach(([name, repos]) => store.put({ name, repos }));
        const lead = findLead(e.target);
        if (act === 'lead-add') { const id = 'c' + host.now().toString(36); opened.add(id); store.put({ id, kind: 'lead', name: '...', status: 0, product: '' }); }
        if (lead && act === 'lead-del') store.put({ ...lead, deleted: true });
        const p = find(e.target);
        if (p && act === 'review') store.put({ ...p, reviewedAt: host.now() });
        if (p && act === 'del') store.put({ ...p, deleted: true });
        render();
    }

    // no re-render here: it would steal focus from the next field
    function onChange(e) {
        const p = find(e.target), { k, ready } = e.target.dataset;
        const lead = findLead(e.target);
        if (lead) return store.put({ ...lead, [k]: k === 'status' ? +e.target.value : e.target.value.trim() });
        if (!p) return;
        if (ready) store.put({ ...p, ready: e.target.checked ? [...p.ready, ready] : p.ready.filter(r => r !== ready) });
        else if (k === 'focus' && e.target.value === 'main' && store.list().filter(x => x.focus === 'main' && x.id !== p.id).length >= 2) {
            e.target.value = p.focus;
            host.toast('В фокусе максимум 2 продукта. Сначала переведи один в поддержку', 'error');
        } else if (k) store.put({ ...p, [k]: k === 'stage' ? +e.target.value : e.target.value.trim() });
    }

    // no-cors: tells only whether the server answers, not the HTTP status
    const ping = () => Promise.all(store.list().filter(p => /^https?:\/\//.test(p.url || '')).map(async p => {
        try { await host.fetch(p.url, { mode: 'no-cors', signal: AbortSignal.timeout(8000) }); alive[p.id] = true; }
        catch { alive[p.id] = false; }
    }));

    return {
        async open() {
            if (root) return;
            root = doc.createElement('div');
            root.className = 'pr-overlay';
            root.addEventListener('click', onClick);
            root.addEventListener('change', onChange);
            root.addEventListener('toggle', e => { const id = e.target.dataset.id || e.target.dataset.lead; e.target.open ? opened.add(id) : opened.delete(id); }, true);
            doc.body.appendChild(root);
            root.innerHTML = '<div class="pr-box">Загрузка…</div>';
            await store.load();
            render();
            await Promise.allSettled([host.loadRepos(), ping()]);
            if (root && !root.contains(doc.activeElement)) render();
        },
    };
}
