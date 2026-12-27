// planner/home.js — day dashboard on the start screen (#plHome) and the Planner button badge.
import { parseTask } from './view.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = n => { const d = new Date(); return key(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
const fmt = (k, opts) => new Date(k + 'T00:00').toLocaleDateString('en-US', opts);
const label = k => fmt(k, { weekday: 'short', month: 'short', day: 'numeric' });
const LIMIT = 8;

export function createHome(store, { isReady, getRepo }) {
    let draft = '';
    let picked = null;      // day chosen in the week strip, null = today
    let removed = null;     // last deleted task, for undo
    let loading = false;
    let loadedFor;

    const collect = () => {
        const today = plus(0);
        const todos = store.list('todos');
        const open = todos.filter(t => !t.done)
            .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.high ? 1 : 0) - (a.high ? 1 : 0));
        const events = store.list('events')
            .map(e => ({ ...e, day: String(e.date || '').slice(0, 10), time: String(e.date || '').slice(11, 16) }))
            .sort((a, b) => String(a.date).localeCompare(String(b.date)));
        const done = todos.filter(t => t.done && t.doneAt);
        const doneOn = day => done.filter(t => key(new Date(t.doneAt)) === day);
        return { today, open, events, doneOn, overdue: open.filter(t => t.due && t.due < today) };
    };

    const task = (t, meta, today) => `
        <div class="hm-row${t.done ? ' done' : ''}${!t.done && t.due && t.due < today ? ' late' : ''}${t.high ? ' high' : ''}">
            <label><input type="checkbox" data-hm="toggle" data-id="${esc(t.id)}"${t.done ? ' checked' : ''}><span>${esc(t.task)}</span></label>
            <small>${esc(meta)}</small>
            ${t.done ? '' : `<b class="hm-act">
                <button data-hm="later" data-id="${esc(t.id)}" title="Move to tomorrow">→</button>
                <button data-hm="high" data-id="${esc(t.id)}" title="Priority">!</button>
                <button data-hm="del" data-id="${esc(t.id)}" title="Delete">×</button></b>`}
        </div>`;
    const event = (e, meta) => `
        <button class="hm-row" data-hm="open"><i></i><span>${esc(e.title)}</span><small>${esc(meta)}</small></button>`;

    const column = (title, rows, empty, extra = '') => `
        <section><h3>${esc(title)}${extra}</h3>
            ${rows.length ? rows.slice(0, LIMIT).join('') : `<p class="hm-empty">${empty}</p>`}
            ${rows.length > LIMIT ? `<button class="hm-more" data-hm="open">${rows.length - LIMIT} more in Planner</button>` : ''}
        </section>`;

    function renderList(root) {
        const d = collect();
        const day = picked && picked > d.today ? picked : d.today;
        const isToday = day === d.today;

        const onDay = [
            ...d.events.filter(e => e.day === day).map(e => event(e, e.time)),
            ...d.open.filter(t => t.due && (isToday ? t.due <= day : t.due === day)).map(t => task(t, t.due < d.today ? label(t.due) : '', d.today)),
            ...d.doneOn(day).map(t => task(t, '', d.today)),
        ];
        const next = [
            ...d.events.filter(e => e.day > day).map(e => ({ day: e.day, html: event(e, label(e.day)) })),
            ...d.open.filter(t => t.due > day).map(t => ({ day: t.due, html: task(t, label(t.due), d.today) })),
            ...d.open.filter(t => !t.due).map(t => ({ day: '9999', html: task(t, 'no date', d.today) })),
        ].sort((a, b) => a.day.localeCompare(b.day)).map(r => r.html);

        const done = d.doneOn(d.today).length;
        const left = d.open.filter(t => t.due && t.due <= d.today).length;
        const total = done + left;

        const week = Array.from({ length: 7 }, (_, i) => {
            const k = plus(i);
            const n = d.open.filter(t => t.due && (i ? t.due === k : t.due <= k)).length + d.events.filter(e => e.day === k).length;
            return `<button data-hm="day" data-day="${k}" class="${k === day ? 'on' : ''}" aria-pressed="${k === day}">
                <span>${i ? fmt(k, { weekday: 'short' }) : 'Today'}</span><strong>${+k.slice(8)}</strong><em>${n || ''}</em></button>`;
        }).join('');

        root.querySelector('.hm-top').innerHTML = `
            <div class="hm-progress">
                <span>${total ? (left ? `${done} of ${total} done, ${left} to go` : 'All done for today 🎉') : 'A clear day. What matters most?'}</span>
                <progress max="${total || 1}" value="${done}"></progress>
            </div>
            <div class="hm-week">${week}</div>`;
        root.querySelector('.hm-add input').placeholder = `New task for ${isToday ? 'today' : label(day)}… (tomorrow, fri, 19:30, !)`;
        root.querySelector('.hm-cols').innerHTML =
            column(isToday ? 'Today' : label(day), onDay, 'Nothing here yet. Type a task above.',
                isToday && d.overdue.length ? `<button class="hm-more" data-hm="catchup">Move ${d.overdue.length} overdue to today</button>` : '') +
            column('Next', next, 'Nothing planned yet.') +
            (removed ? `<p class="hm-undo">Task deleted <button class="hm-more" data-hm="undo">Undo</button></p>` : '');
    }

    function badge() {
        const btn = document.querySelector('#quickStrip [data-qs-act="planner"]');
        if (!btn) return;
        const d = collect();
        const n = d.open.filter(t => t.due && t.due <= d.today).length + d.events.filter(e => e.day === d.today).length;
        let el = btn.querySelector('.hm-badge');
        if (!n) { el?.remove(); return; }
        if (!el) { el = document.createElement('b'); btn.appendChild(el); }
        const cls = 'hm-badge' + (d.overdue.length ? ' late' : '');
        if (el.className !== cls) el.className = cls;
        if (el.textContent !== String(n)) el.textContent = String(n);
    }

    function act(action, id, day) {
        const t = id && store.find('todos', id);
        if (action === 'open') window.Planner.open();
        else if (action === 'day') { picked = day; refresh(); }
        else if (action === 'catchup') collect().overdue.forEach(x => store.update('todos', x.id, { due: plus(0) }));
        else if (action === 'undo' && removed) { const r = removed; removed = null; store.update('todos', r.id, { ...r, deleted: false }); }
        else if (!t) return;
        else if (action === 'later') store.update('todos', id, { due: plus(1) });
        else if (action === 'high') store.update('todos', id, { high: !t.high });
        else if (action === 'del') { removed = { ...t }; store.remove('todos', id); }
    }

    function mount() {
        const root = document.getElementById('plHome');
        if (!root || root.firstChild) return;
        root.innerHTML = `
            <div class="hm-top"></div>
            <form class="hm-add"><input type="text" autocomplete="off" aria-label="New task"></form>
            <div class="hm-cols"></div>`;
        const input = root.querySelector('input');
        input.value = draft;
        input.addEventListener('input', () => { draft = input.value; });
        root.querySelector('form').addEventListener('submit', e => {
            e.preventDefault();
            if (!input.value.trim()) return;
            const { task: title, due, high, time } = parseTask(input.value);
            const day = due || (picked && picked > plus(0) ? picked : plus(0));
            input.value = draft = '';
            if (time) store.add('events', { title, date: `${day}T${time}`, status: 'Upcoming', location: '', desc: '' });
            else store.add('todos', { task: title, due: day, high, done: false });
        });
        root.addEventListener('change', e => {
            const t = store.find('todos', e.target.dataset.id);
            if (t) store.update('todos', t.id, { done: !t.done, doneAt: t.done ? null : new Date().toISOString() });
        });
        root.addEventListener('click', e => {
            const el = e.target.closest('[data-hm]');
            if (el && el.dataset.hm !== 'toggle') act(el.dataset.hm, el.dataset.id, el.dataset.day);
        });
        renderList(root);
        if (matchMedia('(pointer: fine)').matches) input.focus();
    }

    function refresh() {
        const root = document.getElementById('plHome');
        if (root?.querySelector('.hm-cols')) renderList(root);
        badge();
    }

    async function keepLoaded() {
        if (loading || !isReady()) return;
        const repo = getRepo();
        if (loadedFor === repo) return;
        loading = true;
        try { await store.load(); loadedFor = repo; } finally { loading = false; }
        refresh();
    }

    function init() {
        store.subscribe(refresh);
        const watch = (id, fn) => {
            const el = document.getElementById(id);
            if (el) new MutationObserver(fn).observe(el, { childList: true, subtree: true });
        };
        watch('contentArea', mount);
        watch('sidebar', badge);
        mount();
        setInterval(keepLoaded, 1000);
    }

    return { init };
}
