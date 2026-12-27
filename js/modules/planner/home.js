// planner/home.js — day dashboard on the start screen (#plHome) and the Planner button badge.
import { parseTask } from './view.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const label = k => new Date(k + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const LIMIT = 8;

export function createHome(store, { isReady, getRepo }) {
    let draft = '';
    let loading = false;
    let loadedFor;

    const collect = () => {
        const today = key(new Date());
        const todos = store.list('todos');
        const open = todos.filter(t => !t.done)
            .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.high ? 1 : 0) - (a.high ? 1 : 0));
        const events = store.list('events')
            .map(e => ({ ...e, day: String(e.date || '').slice(0, 10), time: String(e.date || '').slice(11, 16) }))
            .filter(e => e.day >= today)
            .sort((a, b) => String(a.date).localeCompare(String(b.date)));
        return {
            today,
            due: open.filter(t => t.due && t.due <= today),
            later: open.filter(t => t.due && t.due > today),
            undated: open.filter(t => !t.due),
            done: todos.filter(t => t.done && t.doneAt && key(new Date(t.doneAt)) === today),
            now: events.filter(e => e.day === today),
            next: events.filter(e => e.day > today),
        };
    };

    const task = (t, meta, late) => `
        <label class="hm-row${t.done ? ' done' : ''}${late ? ' late' : ''}${t.high ? ' high' : ''}">
            <input type="checkbox" data-hm-id="${esc(t.id)}"${t.done ? ' checked' : ''}>
            <span>${esc(t.task)}</span><small>${esc(meta)}</small>
        </label>`;
    const event = (e, meta) => `
        <button class="hm-row" data-hm-open><i></i><span>${esc(e.title)}</span><small>${esc(meta)}</small></button>`;

    const column = (title, rows, empty) => `
        <section><h3>${title}</h3>
            ${rows.length ? rows.slice(0, LIMIT).join('') : `<p class="hm-empty">${empty}</p>`}
            ${rows.length > LIMIT ? `<button class="hm-more" data-hm-open>${rows.length - LIMIT} more in Planner</button>` : ''}
        </section>`;

    function renderList(root) {
        const d = collect();
        const todayRows = [
            ...d.now.map(e => event(e, e.time)),
            ...d.due.map(t => task(t, t.due < d.today ? label(t.due) : '', t.due < d.today)),
            ...d.done.map(t => task(t, '', false)),
        ];
        const nextRows = [
            ...[...d.next.map(e => ({ day: e.day, html: event(e, label(e.day)) })),
                ...d.later.map(t => ({ day: t.due, html: task(t, label(t.due)) }))]
                .sort((a, b) => a.day.localeCompare(b.day)).map(r => r.html),
            ...d.undated.map(t => task(t, 'no date')),
        ];
        root.querySelector('.hm-cols').innerHTML =
            column('Today', todayRows, 'Nothing for today. Type a task above.') +
            column('Next', nextRows, 'Nothing planned yet.');
    }

    function badge() {
        const btn = document.querySelector('#quickStrip [data-qs-act="planner"]');
        if (!btn) return;
        const d = collect();
        const n = d.due.length + d.now.length;
        let el = btn.querySelector('.hm-badge');
        if (!n) { el?.remove(); return; }
        if (!el) { el = document.createElement('b'); el.className = 'hm-badge'; btn.appendChild(el); }
        const cls = 'hm-badge' + (d.due.some(t => t.due < d.today) ? ' late' : '');
        if (el.className !== cls) el.className = cls;
        if (el.textContent !== String(n)) el.textContent = String(n);
    }

    function mount() {
        const root = document.getElementById('plHome');
        if (!root || root.firstChild) return;
        root.innerHTML = `
            <form class="hm-add"><input type="text" autocomplete="off" aria-label="New task"
                placeholder="New task… (tomorrow, fri, 19:30, !)"></form>
            <div class="hm-cols"></div>`;
        const input = root.querySelector('input');
        input.value = draft;
        input.addEventListener('input', () => { draft = input.value; });
        root.querySelector('form').addEventListener('submit', e => {
            e.preventDefault();
            if (!input.value.trim()) return;
            const { task: title, due, high, time } = parseTask(input.value);
            const day = due || key(new Date());
            if (time) store.add('events', { title, date: `${day}T${time}`, status: 'Upcoming', location: '', desc: '' });
            else store.add('todos', { task: title, due: day, high, done: false });
            input.value = draft = '';
        });
        root.addEventListener('change', e => {
            const t = store.find('todos', e.target.dataset.hmId);
            if (t) store.update('todos', t.id, { done: !t.done, doneAt: t.done ? null : new Date().toISOString() });
        });
        root.addEventListener('click', e => {
            if (e.target.closest('[data-hm-open]')) window.Planner.open();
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
