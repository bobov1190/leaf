// products/leads.js — who may buy, when to contact them, what was paid. Returns HTML only.
export const LEAD_STAGES = ['Новый', 'Написал', 'Обсуждаем', 'Отправил цену', 'Оплачено', 'Отказ'];
const PAID = 4, LOST = 5;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const day = ms => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export function leadsHtml(leads, products, now, opened) {
    const today = day(now);
    const open = l => l.status < PAID;
    const due = l => open(l) && (!l.when || l.when <= today);
    const sum = list => list.reduce((a, l) => a + (+l.amount || 0), 0);
    const opts = (pairs, cur) => pairs.map(([v, t]) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const input = (l, k, label, type = 'text') => `<label>${label}<input type="${type}" data-k="${k}" value="${esc(l[k])}"></label>`;

    const card = l => `<details class="pr-card" data-lead="${l.id}"${opened.has(l.id) ? ' open' : ''}>
<summary><strong>${esc(l.name)}</strong><span>${LEAD_STAGES[l.status]} · ${esc(products.find(p => p.id === l.product)?.name || 'без продукта')}${l.amount ? ' · ' + esc(l.amount) : ''}</span>
${due(l) ? `<small class="pr-bad">${l.when ? 'пора написать (' + l.when + ')' : 'не назначена дата контакта'}</small>` : ''}</summary>
<div class="pr-form">${input(l, 'name', 'Кто')}${input(l, 'contact', 'Telegram / телефон / email')}
<label>Продукт<select data-k="product">${opts([['', '—'], ...products.map(p => [p.id, p.name])], l.product)}</select></label>
<label>Этап<select data-k="status">${opts(LEAD_STAGES.map((s, i) => [i, s]), l.status)}</select></label>
${input(l, 'amount', 'Сумма (число, одна валюта)', 'number')}${input(l, 'when', 'Когда написать', 'date')}${input(l, 'note', 'Заметка')}
<button data-act="lead-del">Удалить</button></div></details>`;

    // overdue first, then open ones by date, paid and lost last
    const sorted = [...leads].sort((a, b) => due(b) - due(a) || open(b) - open(a) || String(a.when).localeCompare(String(b.when)));
    return `<header><h2>Клиенты</h2><span>получено ${sum(leads.filter(l => l.status === PAID))} · в работе ${sum(leads.filter(open))} · отказов ${leads.filter(l => l.status === LOST).length}</span>
<button data-act="lead-add">+ Клиент</button></header>${sorted.map(card).join('') || '<p>Клиентов пока нет. Добавь первого, даже если это просто знакомый, которому ты хочешь показать продукт.</p>'}`;
}
