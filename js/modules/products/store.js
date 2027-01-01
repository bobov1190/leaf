// products/store.js — product registry in `.leaf/products.json` of the open repo. No DOM.
export const DATA_PATH = '.leaf/products.json';
export const STAGES = ['Идея', 'Разработка', 'Работает', 'Готов к продаже', 'Продаётся'];
export const FOCUS = { main: 'В фокусе', keep: 'Поддержка', park: 'Заморожен' };
export const READY = ['Рабочее демо', 'Понятно кому и что решает', 'Цена', 'Скриншоты/видео', 'Кейс или README', 'Контакт для заказа'];
const DAY = 864e5;

/** Newer `updatedAt` wins; deleted items stay as tombstones. */
export function merge(a, b) {
    const map = new Map(a.map(x => [x.id, x]));
    for (const x of b) if (!map.has(x.id) || x.updatedAt >= map.get(x.id).updatedAt) map.set(x.id, x);
    return [...map.values()];
}

/** Days since the latest push among the product's repos, or null. */
export function idleDays(p, repos) {
    const names = (p.repos || '').toLowerCase().replace(/https?:\/\/github\.com\//g, '').replace(/\.git\b|\/(?=[\s,]|$)/g, '').split(/[\s,]+/).filter(Boolean);
    const d = repos.filter(r => names.includes(r.name.toLowerCase()) || names.includes(r.fullName.toLowerCase())).map(r => r.daysAgo);
    return d.length ? Math.floor(Math.min(...d)) : null;
}

export function warnings(p, idle, now) {
    const w = [];
    if (p.focus === 'park') return w;
    if (!p.next) w.push('нет следующего шага');
    if (p.focus === 'main' && idle > 7) w.push(`в фокусе, но тишина ${idle} дн.`);
    if (p.stage >= 3 && !p.price) w.push('нет цены');
    if (p.stage >= 2 && !p.url) w.push('нет ссылки на демо');
    if (p.reviewedAt && now - p.reviewedAt > 7 * DAY) w.push('не проверялся 7 дней');
    return w;
}

export function createStore(host) {
    const ls = host.localStorage;
    let items = [], repo = null, queue = Promise.resolve();
    const key = () => `leaf_products::${repo || 'sandbox'}`;
    const cache = () => { try { ls.setItem(key(), JSON.stringify(items)); } catch { /* quota */ } };

    async function push() {
        if (!repo || host.getRepo() !== repo) return;
        const remote = await host.readText(DATA_PATH);
        if (!remote && !items.length) return;
        if (remote) items = merge(items, JSON.parse(remote.text).products || []);
        const text = JSON.stringify({ version: 1, products: items }, null, 2) + '\n';
        cache();
        if (remote?.text !== text) await host.writeText(DATA_PATH, text, remote?.sha || null, 'products: update');
    }
    // one write at a time, so saves don't race on the file sha
    const save = () => (queue = queue.then(push).catch(e => host.toast(`Products: не сохранено в GitHub (${e.message})`, 'error')));

    return {
        async load() {
            repo = host.getRepo();
            try { items = JSON.parse(ls.getItem(key())) || []; } catch { items = []; }
            await save();
        },
        list: () => items.filter(p => !p.deleted && p.kind !== 'lead'),
        leads: () => items.filter(p => !p.deleted && p.kind === 'lead'),
        put(p) {
            const item = { stage: 1, focus: 'keep', ready: [], ...p, id: p.id || host.now().toString(36) + Math.random().toString(36).slice(2, 6), updatedAt: host.now() };
            items = merge(items, [item]);
            cache();
            save();
        },
    };
}
