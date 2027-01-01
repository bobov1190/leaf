// ═══════════════════════════════════════════════════════════════════════════════
// planner/view.js — the Planner overlay: rendering and DOM handlers.
// Talks to the data layer only through the `store` it is given.
// ═══════════════════════════════════════════════════════════════════════════════

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const ICONS = {
    edit:  `<path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" stroke-width="1.7" stroke-linecap="round"/>`,
    trash: `<path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" stroke-width="1.7" stroke-linecap="round"/>`,
    next:  `<path d="M5 12h14M13 6l6 6-6 6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
};
const icon = name => `<svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24">${ICONS[name]}</svg>`;

const $ = id => document.getElementById(id);

const SYNC_LABEL = {
    local:   ['not synced yet', ''],
    saving:  ['saving…', 'saving'],
    synced:  ['synced', 'synced'],
    offline: ['offline, will retry', 'offline'],
};

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (n, from = new Date()) => dayKey(new Date(from.getFullYear(), from.getMonth(), from.getDate() + n));
const WORDS = { today: 0, 'сегодня': 0, tomorrow: 1, 'завтра': 1, 'послезавтра': 2 };
const WEEKDAYS = { sunday: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, thursday: 4, thu: 4, friday: 5, fri: 5, saturday: 6,
    'вс': 0, 'пн': 1, 'вт': 2, 'ср': 3, 'чт': 4, 'пт': 5, 'сб': 6 };

const fmtDay = key => new Date(key + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const relDay = key => key === plusDays(0) ? 'Сегодня' : key === plusDays(1) ? 'Завтра' : fmtDay(key);
const eventDay = e => String(e.date || '').slice(0, 10);
const eventTime = e => String(e.date || '').slice(11, 16);

/** "Fix bug tomorrow 19:30 !" → { task, due, high, time }. Only words at the END of the line are read. */
export function parseTask(text, now = new Date()) {
    const words = String(text).trim().split(/\s+/).filter(Boolean);
    let due = null, high = false, time = null;
    while (words.length > 1) {
        const w = words[words.length - 1].toLowerCase();
        const dm = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/.exec(w);
        const tm = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(w);
        if (w === '!') high = true;
        else if (!time && tm) {
            time = `${tm[1].padStart(2, '0')}:${tm[2]}`;
            if (words.length > 2 && ['at', 'в'].includes(words[words.length - 2].toLowerCase())) words.pop();
        }
        else if (!due && w in WORDS) due = plusDays(WORDS[w], now);
        else if (!due && w in WEEKDAYS) due = plusDays((WEEKDAYS[w] - now.getDay() + 7) % 7 || 7, now);
        else if (!due && dm) {
            let y = +(dm[3] || now.getFullYear());
            let d = new Date(y, dm[2] - 1, +dm[1]);
            if (d.getMonth() !== dm[2] - 1) break;                    // 31.02 is not a date
            if (!dm[3] && dayKey(d) < dayKey(now)) d = new Date(y + 1, dm[2] - 1, +dm[1]);
            due = dayKey(d);
        } else break;
        words.pop();
    }
    let task = words.join(' ');
    if (/^!\s*\S/.test(task)) { high = true; task = task.replace(/^!\s*/, ''); }
    return time ? { task, due, high, time } : { task, due, high };
}

/** Pasted list → task lines without bullets, numbers and checkboxes. */
export const splitLines = text => String(text).split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\[[ xX]?\]\s*)?/, '').trim()).filter(Boolean);

export function createView(store, activity) {
    const S = {
        calYear: new Date().getFullYear(),
        calMonth: new Date().getMonth(),
        day: null,
        showDone: false,
        editingEventId: null,
        high: false,
        editing: null,
        deleted: null,
        undoTimer: 0,
    };

    const isOpen = () => $('plannerOverlay')?.classList.contains('open');
    const events = () => store.list('events');
    const todos  = () => store.list('todos');

    // ── Calendar ───────────────────────────────────────────────────────────
    const renderCal = () => {
        const { calYear: y, calMonth: m } = S;
        $('pl-cal-title').textContent = `${MONTHS[m]} ${y}`;
        const marked = new Set([...events().map(eventDay), ...todos().filter(t => !t.done && t.due).map(t => t.due)]);
        const first = (new Date(y, m, 1).getDay() + 6) % 7;
        const total = Math.ceil((first + new Date(y, m + 1, 0).getDate()) / 7) * 7;
        const today = plusDays(0);
        let html = '';
        for (let i = 0; i < total; i++) {
            const d = new Date(y, m, i - first + 1), key = dayKey(d);
            const cls = ['pl-cal-day',
                d.getMonth() !== m && 'other-month',
                key === today && 'today',
                key === S.day && 'selected',
                marked.has(key) && 'has-event'].filter(Boolean).join(' ');
            html += `<button class="${cls}" data-day="${key}" aria-pressed="${key === S.day}">${d.getDate()}</button>`;
        }
        $('pl-cal-grid').innerHTML = html;
    };

    const shiftMonth = n => {
        const d = new Date(S.calYear, S.calMonth + n, 1);
        S.calYear = d.getFullYear();
        S.calMonth = d.getMonth();
        renderCal();
    };

    const selectDay = key => {
        S.day = key && key !== S.day ? key : null;
        if (key) {
            const d = new Date(key + 'T00:00');
            S.calYear = d.getFullYear();
            S.calMonth = d.getMonth();
        }
        render();
        renderComposer();
    };

    // ── Agenda ─────────────────────────────────────────────────────────────
    const taskRow = (t, showDate) => {
        if (S.editing?.id === t.id) return renderEditor();
        const late = !t.done && t.due && t.due < plusDays(0);
        const date = t.due ? (showDate || late ? relDay(t.due) : '') : (t.legacyDate || '');
        return `<div class="pl-row${t.done ? ' done' : ''}${t.high ? ' high' : ''}" data-kind="todos" data-id="${t.id}">
          <span class="pl-row-lead"><input type="checkbox" class="pl-todo-checkbox" ${t.done ? 'checked' : ''} aria-label="Done: ${esc(t.task)}"></span>
          <button class="pl-row-title" data-act="edit">${esc(t.task)}</button>
          ${date ? `<span class="pl-row-meta${late ? ' late' : ''}">${esc(date)}</span>` : ''}
          <span class="pl-row-actions">
            ${t.done || t.due === plusDays(1) ? '' : `<button class="pl-btn-icon" data-act="tomorrow" title="Move to tomorrow" aria-label="Move to tomorrow">${icon('next')}</button>`}
            <button class="pl-btn-icon" data-act="edit" title="Edit" aria-label="Edit">${icon('edit')}</button>
            <button class="pl-btn-icon" data-act="delete" title="Delete" aria-label="Delete">${icon('trash')}</button>
          </span>
        </div>`;
    };

    const eventRow = (e, showDate) => {
        const meta = [showDate && eventDay(e) ? relDay(eventDay(e)) : '', e.location, e.status !== 'Upcoming' ? e.status : ''].filter(Boolean);
        return `<div class="pl-row event${e.status === 'Cancelled' ? ' done' : ''}" data-kind="events" data-id="${e.id}">
          <span class="pl-row-lead pl-row-time">${esc(eventTime(e) || 'Event')}</span>
          <button class="pl-row-title" data-act="edit">${esc(e.title)}</button>
          ${meta.length ? `<span class="pl-row-meta">${esc(meta.join(', '))}</span>` : ''}
          <span class="pl-row-actions">
            <button class="pl-btn-icon" data-act="edit" title="Edit" aria-label="Edit">${icon('edit')}</button>
            <button class="pl-btn-icon" data-act="delete" title="Delete" aria-label="Delete">${icon('trash')}</button>
          </span>
        </div>`;
    };

    const renderEditor = () => {
        const e = S.editing;
        return `<div class="pl-todo-edit" data-id="${e.id}">
          <input class="pl-input" data-edit="task" value="${esc(e.task)}" aria-label="Task">
          <input class="pl-input" data-edit="due" type="date" value="${esc(e.due)}" aria-label="Due date">
          <button class="pl-chip${e.high ? ' active' : ''}" data-act="edit-high">! High</button>
          <button class="pl-btn pl-btn-primary" data-act="save">Save</button>
          <button class="pl-btn pl-btn-ghost" data-act="cancel">Cancel</button>
        </div>`;
    };

    const byPriority = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.high ? 1 : 0) - (a.high ? 1 : 0) || a.id.localeCompare(b.id);
    const byTime = (a, b) => String(a.date).localeCompare(String(b.date));
    const byDoneAt = (a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || ''));

    const section = (title, rows, extra = '') => rows.length
        ? `<section class="pl-group"><header><h3>${title}</h3>${extra}</header>${rows.join('')}</section>` : '';

    const renderAgenda = () => {
        const el = $('pl-agenda');
        const focused = el.contains(document.activeElement) ? document.activeElement.dataset.edit : null;
        const today = plusDays(0), tomorrow = plusDays(1), week = plusDays(7);
        const open = todos().filter(t => !t.done).sort(byPriority);
        const done = todos().filter(t => t.done).sort(byDoneAt);
        const evs = events().slice().sort(byTime);
        let html = '';

        if (S.day) {
            const rows = [
                ...evs.filter(e => eventDay(e) === S.day).map(e => eventRow(e, false)),
                ...[...open, ...done].filter(t => t.due === S.day).map(t => taskRow(t, false)),
            ];
            const back = '<button class="pl-link" data-act="all">Все дни</button>';
            html = section(relDay(S.day), rows, back)
                || `<section class="pl-group"><header><h3>${relDay(S.day)}</h3>${back}</header><p class="pl-empty">Nothing on this day. Type above to add something to it.</p></section>`;
        } else {
            const upcoming = (test, showDate) => [
                ...evs.filter(e => eventDay(e) >= today && test(eventDay(e))).map(e => ({ day: eventDay(e), html: eventRow(e, showDate) })),
                ...open.filter(t => t.due && test(t.due)).map(t => ({ day: t.due, html: taskRow(t, showDate) })),
            ].sort((a, b) => a.day.localeCompare(b.day)).map(x => x.html);
            const overdue = open.filter(t => t.due && t.due < today).map(t => taskRow(t, true));

            html = section('Просрочено', overdue, '<button class="pl-link" data-act="all-today">Перенести на сегодня</button>')
                + section('Сегодня', upcoming(d => d === today, false))
                + section('Завтра', upcoming(d => d === tomorrow, false))
                + section('Ближайшие 7 дней', upcoming(d => d > tomorrow && d <= week, true))
                + section('Позже', upcoming(d => d > week, true))
                + section('Без даты', open.filter(t => !t.due).map(t => taskRow(t, false)));

            if (!html) html = '<p class="pl-empty">Пока пусто. Напиши задачу сверху и нажми Enter.</p>';

            const past = evs.filter(e => eventDay(e) < today).reverse();
            const count = done.length + past.length;
            if (count) {
                html += `<button class="pl-done-toggle" data-act="toggle-done" aria-expanded="${S.showDone}">${S.showDone ? 'Скрыть' : 'Показать'} выполненные и прошедшие (${count})</button>`;
                if (S.showDone) html += `<section class="pl-group">${done.map(t => taskRow(t, true)).join('')}${past.map(e => eventRow(e, true)).join('')}</section>`;
            }
        }

        el.innerHTML = html;
        if (focused) el.querySelector(`[data-edit="${focused}"]`)?.focus();
    };

    const renderSync = () => {
        const el = $('pl-sync-status');
        const [text, cls] = SYNC_LABEL[store.status] || SYNC_LABEL.local;
        el.textContent = store.repo ? `${store.repo} · ${text}` : 'No repository open, saved in this browser';
        el.className = 'pl-sync ' + (store.repo ? cls : '');
        el.title = store.repo ? 'Each repository has its own tasks and events' : 'Open a repository to sync the planner to GitHub';
    };

    function render() {
        renderSync();
        renderCal();
        renderAgenda();
        activity?.render();
    }

    store.subscribe(() => { if (isOpen()) render(); });

    // ── Open / close ───────────────────────────────────────────────────────
    const open = async () => {
        S.day = null;
        S.calYear = new Date().getFullYear();
        S.calMonth = new Date().getMonth();
        $('plannerOverlay').classList.add('open');
        $('plannerBtn')?.classList.add('planner-open');
        render();
        renderComposer();
        showTodoInput();
        await store.load();
        render();
    };

    const close = () => {
        $('plannerOverlay').classList.remove('open');
        $('plannerBtn')?.classList.remove('planner-open');
        store.flush();
    };

    // ── Events ─────────────────────────────────────────────────────────────
    const openEventModal = (id = null) => {
        const ev = id ? store.find('events', id) : null;
        if (id && !ev) return;
        S.editingEventId = id;
        const set = (k, v) => { $(k).value = v; };
        const typed = ev ? null : draft();
        const day = typed?.due || (typed?.time ? plusDays(0) : '');
        set('pl-ev-title', ev ? ev.title : typed.task);
        set('pl-ev-date', ev ? ev.date : day ? `${day}T${typed.time || '12:00'}` : '');
        set('pl-ev-status', ev?.status || 'Upcoming');
        set('pl-ev-location', ev?.location || '');
        set('pl-ev-desc', ev?.desc || '');
        $('pl-event-modal-title').textContent = ev ? 'Edit event' : 'Add event';
        $('pl-event-submit').textContent = ev ? 'Save changes' : 'Create event';
        $('pl-event-modal').classList.add('open');
        $('pl-ev-title').focus();
    };

    const closeEventModal = () => {
        $('pl-event-modal').classList.remove('open');
        S.editingEventId = null;
    };

    const submitEventModal = () => {
        const data = {
            title:    $('pl-ev-title').value.trim(),
            date:     $('pl-ev-date').value,
            status:   $('pl-ev-status').value,
            location: $('pl-ev-location').value.trim(),
            desc:     $('pl-ev-desc').value.trim(),
        };
        if (!data.title || !data.date) return;
        const creating = !S.editingEventId;
        if (creating) store.add('events', data);
        else store.update('events', S.editingEventId, data);
        closeEventModal();
        if (creating) resetComposer();
    };

    // ── Delete with undo ───────────────────────────────────────────────────
    const hideUndo = () => { S.deleted = null; $('pl-todo-undo').hidden = true; };
    const remove = (kind, id) => {
        const item = store.find(kind, id);
        if (!item) return;
        if (S.editing?.id === id) S.editing = null;
        store.remove(kind, id);
        S.deleted = { kind, item };
        $('pl-undo-text').textContent = kind === 'events' ? 'Event deleted' : 'Task deleted';
        $('pl-todo-undo').hidden = false;
        clearTimeout(S.undoTimer);
        S.undoTimer = setTimeout(hideUndo, 6000);
    };
    const undoDelete = () => {
        if (S.deleted) store.update(S.deleted.kind, S.deleted.item.id, { ...S.deleted.item, deleted: false });
        hideUndo();
    };

    // ── Composer ───────────────────────────────────────────────────────────
    // What is about to be created: date chips win over words typed in the line, then the selected day.
    const draft = () => {
        const raw = $('pl-todo-input').value.trim();
        const picked = $('pl-todo-date').value;
        const parsed = parseTask(raw);
        return {
            task: picked && parsed.due ? raw : parsed.task,
            due: picked || parsed.due || S.day,
            high: S.high || parsed.high,
            time: picked && parsed.due ? undefined : parsed.time,
        };
    };

    const addItem = ({ task, due, high, time }) => {
        if (time) store.add('events', { title: task, date: `${due || plusDays(0)}T${time}`, status: 'Upcoming', location: '', desc: '' });
        else store.add('todos', { task, due, high, done: false });
    };

    const renderComposer = () => {
        const d = draft(), picked = $('pl-todo-date').value;
        document.querySelectorAll('[data-due]').forEach(b => b.classList.toggle('active', !!d.due && d.due === plusDays(+b.dataset.due)));
        $('pl-todo-high').classList.toggle('active', d.high);
        $('pl-todo-date').classList.toggle('active', !!picked);
        $('pl-todo-hint').textContent = !d.task ? ''
            : d.time ? `Event: ${relDay(d.due || plusDays(0))}, ${d.time}`
            : d.due ? `Task for ${relDay(d.due)}` : 'Task without a date';
        $('pl-todo-submit').disabled = !d.task;
    };

    const resetComposer = () => {
        $('pl-todo-input').value = '';
        $('pl-todo-date').value = '';
        S.high = false;
        renderComposer();
    };

    const showTodoInput = () => $('pl-todo-input')?.focus();

    const createTodo = () => {
        const d = draft();
        if (!d.task) return;
        addItem(d);
        resetComposer();
        showTodoInput();
    };

    const pasteTodos = e => {
        const lines = splitLines(e.clipboardData?.getData('text') || '');
        if (lines.length < 2 || $('pl-todo-input').value.trim()) return;
        e.preventDefault();
        const picked = $('pl-todo-date').value, high = S.high;
        lines.forEach(line => {
            const p = parseTask(line);
            addItem({ ...p, due: picked || p.due || S.day, high: high || p.high });
        });
        resetComposer();
        $('pl-todo-hint').textContent = `Added ${lines.length} items`;
    };

    // ── Task editing ───────────────────────────────────────────────────────
    const startEdit = id => {
        const t = store.find('todos', id);
        if (!t) return;
        S.editing = { id, task: t.task, due: t.due || '', high: !!t.high };
        renderAgenda();
        document.querySelector('[data-edit="task"]')?.focus();
    };
    const saveEdit = () => {
        const e = S.editing;
        if (!e || !e.task.trim()) return;
        S.editing = null;
        store.update('todos', e.id, { task: e.task.trim(), due: e.due || null, high: e.high });
    };
    const cancelEdit = () => { S.editing = null; renderAgenda(); };

    const toggleTodo = id => { const t = store.find('todos', id); if (t) store.update('todos', id, { done: !t.done, doneAt: t.done ? null : new Date().toISOString() }); };

    const moveAllToToday = () => {
        const today = plusDays(0);
        todos().filter(t => !t.done && t.due && t.due < today).forEach(t => store.update('todos', t.id, { due: today }));
    };

    const onClick = e => {
        const day = e.target.closest('[data-day]');
        if (day) return selectDay(day.dataset.day);
        const due = e.target.closest('[data-due]');
        if (due) {
            const value = plusDays(+due.dataset.due);
            $('pl-todo-date').value = $('pl-todo-date').value === value ? '' : value;
            renderComposer();
            return showTodoInput();
        }
        const el = e.target.closest('[data-act]');
        if (!el) return;
        const row = el.closest('[data-id]');
        const { kind, id } = row?.dataset || {};
        switch (el.dataset.act) {
            case 'high':        S.high = !S.high; renderComposer(); showTodoInput(); break;
            case 'add':         createTodo(); break;
            case 'new-event':   openEventModal(); break;
            case 'edit':        kind === 'events' ? openEventModal(id) : startEdit(id); break;
            case 'delete':      remove(kind, id); break;
            case 'tomorrow':    store.update('todos', id, { due: plusDays(1) }); break;
            case 'save':        saveEdit(); break;
            case 'cancel':      cancelEdit(); break;
            case 'edit-high':   S.editing.high = !S.editing.high; el.classList.toggle('active', S.editing.high); break;
            case 'undo':        undoDelete(); break;
            case 'all':         selectDay(null); break;
            case 'all-today':   moveAllToToday(); break;
            case 'toggle-done': S.showDone = !S.showDone; renderAgenda(); break;
            case 'prev-month':  shiftMonth(-1); break;
            case 'next-month':  shiftMonth(1); break;
            case 'this-month':  S.calYear = new Date().getFullYear(); S.calMonth = new Date().getMonth(); renderCal(); break;
        }
    };

    // ── Wiring ─────────────────────────────────────────────────────────────
    let wired = false;
    const init = () => {
        if (wired) return;
        wired = true;
        const root = $('pv-overview'), input = $('pl-todo-input');
        root.addEventListener('click', onClick);
        root.addEventListener('change', e => {
            if (e.target.matches('.pl-row .pl-todo-checkbox')) toggleTodo(e.target.closest('[data-id]').dataset.id);
        });
        root.addEventListener('input', e => { if (S.editing && e.target.dataset.edit) S.editing[e.target.dataset.edit] = e.target.value; });
        input.addEventListener('input', renderComposer);
        input.addEventListener('paste', pasteTodos);
        $('pl-todo-date').addEventListener('change', renderComposer);
        root.addEventListener('keydown', e => {
            if (e.isComposing) return;
            const editing = e.target.dataset.edit;
            if (e.key === 'Enter' && e.target === input) createTodo();
            else if (e.key === 'Enter' && editing) saveEdit();
            else if (e.key === 'Escape' && editing) cancelEdit();
            else if (e.key === 'Escape' && e.target === input && (input.value || $('pl-todo-date').value || S.high)) resetComposer();
            else return;
            e.preventDefault();
            e.stopPropagation();          // Escape here must not close the whole Planner
        });
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !isOpen()) return;
            if ($('pl-event-modal')?.classList.contains('open')) closeEventModal();
            else if (S.day) selectDay(null);
            else close();
        });
        window.addEventListener('online', () => { if (store.dirty) store.flush(); });
        window.addEventListener('pagehide', () => { if (store.dirty) store.flush(); });
    };

    return { init, open, close, openEventModal, closeEventModal, submitEventModal, showTodoInput, createTodo };
}
