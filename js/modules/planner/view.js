// ═══════════════════════════════════════════════════════════════════════════════
// planner/view.js — the Planner overlay: rendering and DOM handlers.
// Talks to the data layer only through the `store` it is given.
// ═══════════════════════════════════════════════════════════════════════════════

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MONTHS    = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const ICONS = {
    calendar: `<rect x="3" y="4" width="18" height="18" rx="2" stroke-width="1.7"/><path d="M16 2v4M8 2v4M3 10h18" stroke-width="1.7" stroke-linecap="round"/>`,
    clock:    `<circle cx="12" cy="12" r="9" stroke-width="1.7"/><path d="M12 7v5l3 3" stroke-width="1.7" stroke-linecap="round"/>`,
    pin:      `<path d="M12 2C8.686 2 6 4.686 6 8c0 4.5 6 12 6 12s6-7.5 6-12c0-3.314-2.686-6-6-6z" stroke-width="1.7"/><circle cx="12" cy="8" r="2" stroke-width="1.7"/>`,
    trash:    `<path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" stroke-width="1.7" stroke-linecap="round"/>`,
    edit:     `<path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" stroke-width="1.7" stroke-linecap="round"/>`,
    task:     `<path d="M9 11l3 3L22 4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" stroke-width="1.7" stroke-linecap="round"/>`,
};
const icon = (name, size = 14) =>
    `<svg width="${size}" height="${size}" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">${ICONS[name] || ''}</svg>`;

const badgeClass = s => ({ Upcoming: 'pl-badge-upcoming', Pending: 'pl-badge-pending', Cancelled: 'pl-badge-cancelled' }[s] || '');
const fmtTime = iso => iso ? new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '';
const fmtShortDate = iso => {
    if (!iso) return '';
    const d = new Date(iso.length === 10 ? iso + 'T00:00' : iso);
    return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
};

const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const firstDayOfMonth = (y, m) => new Date(y, m, 1).getDay();
const $ = id => document.getElementById(id);

const SYNC_LABEL = {
    local:   ['Saved in this browser', ''],
    saving:  ['Saving…', 'saving'],
    synced:  ['Synced to GitHub', 'synced'],
    offline: ['Offline — will retry', 'offline'],
};

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (n, from = new Date()) => dayKey(new Date(from.getFullYear(), from.getMonth(), from.getDate() + n));
const WORDS = { today: 0, 'сегодня': 0, tomorrow: 1, 'завтра': 1, 'послезавтра': 2 };
const WEEKDAYS = { sunday: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, thursday: 4, thu: 4, friday: 5, fri: 5, saturday: 6,
    'вс': 0, 'пн': 1, 'вт': 2, 'ср': 3, 'чт': 4, 'пт': 5, 'сб': 6 };

/** "Fix bug tomorrow !" → { task, due, high }. Only words at the END of the line are read. */
export function parseTask(text, now = new Date()) {
    const words = String(text).trim().split(/\s+/).filter(Boolean);
    let due = null, high = false;
    while (words.length > 1) {
        const w = words[words.length - 1].toLowerCase();
        const dm = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/.exec(w);
        if (w === '!') high = true;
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
    return { task, due, high };
}

/** Pasted list → task lines without bullets, numbers and checkboxes. */
export const splitLines = text => String(text).split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\[[ xX]?\]\s*)?/, '').trim()).filter(Boolean);

export function createView(store, activity) {
    const S = {
        tab: localStorage.getItem('leaf_planner_tab') || 'events',
        calYear: new Date().getFullYear(),
        calMonth: new Date().getMonth(),
        selectedDay: null,
        todoFilter: 'all',
        editingEventId: null,
        high: false,
        editing: null,
        deleted: null,
        undoTimer: 0,
    };

    const isOpen = () => $('plannerOverlay')?.classList.contains('open');

    // ── Data access ────────────────────────────────────────────────────────
    const events   = () => store.list('events');
    const todos    = () => store.list('todos');

    const eventsForDay = (y, m, d) => events().filter(e => {
        const dt = new Date(e.date);
        return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
    });
    const eventDatesInMonth = (y, m) => new Set(events()
        .filter(e => { const d = new Date(e.date); return d.getFullYear() === y && d.getMonth() === m; })
        .map(e => new Date(e.date).getDate()));

    // ── Calendar ───────────────────────────────────────────────────────────
    const renderCal = (gridId, titleId, prevId, nextId) => {
        const { calYear: y, calMonth: m } = S;
        const title = $(titleId);
        if (title) title.textContent = `${MONTHS[m]} ${y}`;
        const grid = $(gridId);
        if (!grid) return;

        const today = new Date();
        const dotDays = eventDatesInMonth(y, m);
        const dim = daysInMonth(y, m);
        const first = firstDayOfMonth(y, m);
        const prevDim = daysInMonth(m - 1 < 0 ? y - 1 : y, m - 1 < 0 ? 11 : m - 1);
        const total = Math.ceil((first + dim) / 7) * 7;
        let html = '';

        for (let i = 0; i < total; i++) {
            let day, other = false;
            if (i < first) { day = prevDim - first + i + 1; other = true; }
            else if (i >= first + dim) { day = i - first - dim + 1; other = true; }
            else day = i - first + 1;
            const isToday = !other && day === today.getDate() && m === today.getMonth() && y === today.getFullYear();

            let cls = 'pl-cal-day';
            if (other) cls += ' other-month';
            if (isToday) cls += ' today';
            if (!other && S.selectedDay === day && !isToday) cls += ' selected';
            if (!other && dotDays.has(day)) cls += ' has-event';
            html += `<div class="${cls}" onclick="Planner.selectDay(${y},${m},${other ? -1 : day})">${day}</div>`;
        }
        grid.innerHTML = html;

        const prev = $(prevId), next = $(nextId);
        if (prev) prev.onclick = () => { S.calMonth--; if (S.calMonth < 0) { S.calMonth = 11; S.calYear--; } render(); };
        if (next) next.onclick = () => { S.calMonth++; if (S.calMonth > 11) { S.calMonth = 0; S.calYear++; } render(); };
    };

    const renderEventRow = e => {
        const d = new Date(e.date);
        return `<div class="pl-event-item">
          <div class="pl-event-date-box">
            <div class="dow">${d.toLocaleDateString('en-US', { weekday: 'short' })}</div>
            <div class="dom">${d.getDate()}</div>
          </div>
          <div class="pl-event-info">
            <div class="pl-event-title-text">${esc(e.title)}</div>
            <div class="pl-event-meta">
              <span class="pl-badge ${badgeClass(e.status)}">${esc(e.status)}</span>
              ${e.date ? `${icon('clock', 10)} ${fmtTime(e.date)}` : ''}
              ${e.location ? `${icon('pin', 10)} ${esc(e.location)}` : ''}
            </div>
          </div>
          <div class="pl-event-actions">
            <button class="pl-btn-icon" title="Edit" onclick="Planner.openEventModal('${e.id}')">${icon('edit', 13)}</button>
            <button class="pl-btn-icon" title="Delete" onclick="Planner.deleteEvent('${e.id}')">${icon('trash', 13)}</button>
          </div>
        </div>`;
    };

    const renderDayEvents = (panelId, labelId, listId) => {
        const panel = $(panelId), label = $(labelId), list = $(listId);
        if (!panel || !S.selectedDay || S.selectedDay < 0) { panel && panel.classList.remove('show'); return; }
        const dayEvts = eventsForDay(S.calYear, S.calMonth, S.selectedDay);
        label.textContent = `${MONTHS[S.calMonth]} ${S.selectedDay}`;
        list.innerHTML = dayEvts.length
            ? dayEvts.map(renderEventRow).join('')
            : `<div class="pl-empty" style="padding:10px 0">${icon('calendar', 16)} No events</div>`;
        panel.classList.add('show');
    };

    const renderEvents = () => {
        const el = $('pl-events-list');
        if (!el) return;
        const list = events();
        el.innerHTML = list.length
            ? list.slice().sort((a, b) => new Date(a.date) - new Date(b.date)).map(renderEventRow).join('')
            : `<div class="pl-empty">${icon('calendar', 22)}No events yet</div>`;
    };

    const dueLabel = t => {
        if (!t.due) return t.legacyDate || '';
        if (t.due === plusDays(0)) return 'Today';
        if (t.due === plusDays(1)) return 'Tomorrow';
        return (!t.done && t.due < plusDays(0) ? 'Overdue · ' : '') + fmtShortDate(t.due);
    };
    const bySchedule = (a, b) => a.done !== b.done ? (a.done ? 1 : -1)
        : a.done ? String(b.doneAt || '').localeCompare(String(a.doneAt || ''))
        : (a.due || '9999').localeCompare(b.due || '9999') || (b.high ? 1 : 0) - (a.high ? 1 : 0) || b.id.localeCompare(a.id);

    const renderEditor = () => {
        const e = S.editing;
        return `<div class="pl-todo-edit">
          <input class="pl-input" data-edit="task" value="${esc(e.task)}" aria-label="Task">
          <input class="pl-input" data-edit="due" type="date" value="${esc(e.due)}" aria-label="Due date">
          <button class="pl-chip${e.high ? ' active' : ''}" data-todo="edit-high">! High</button>
          <button class="pl-btn pl-btn-primary" data-todo="save">Save</button>
        </div>`;
    };

    const renderTodos = (listId = 'pl-todos-list') => {
        const el = $(listId);
        if (!el) return;
        const focused = el.contains(document.activeElement) ? document.activeElement.dataset.edit : null;
        let list = todos();
        if (S.todoFilter === 'active') list = list.filter(t => !t.done);
        if (S.todoFilter === 'done')   list = list.filter(t => t.done);
        el.innerHTML = list.length ? list.slice().sort(bySchedule).map(t => {
            if (S.editing?.id === t.id) return renderEditor();
            const tag = dueLabel(t);
            const late = !t.done && t.due && t.due < plusDays(0);
            return `<div class="pl-todo-item ${t.done ? 'done' : ''}${t.high ? ' high' : ''}" data-id="${t.id}">
              <input type="checkbox" class="pl-todo-checkbox" ${t.done ? 'checked' : ''} onchange="Planner.toggleTodo('${t.id}')" aria-label="Done">
              <span class="pl-todo-label" data-todo="edit" title="Click to edit">${esc(t.task)}</span>
              ${tag ? `<span class="pl-todo-date-tag${late ? ' late' : ''}">${esc(tag)}</span>` : ''}
              <div class="pl-todo-actions">
                <button class="pl-btn-icon" data-todo="edit" title="Edit">${icon('edit', 12)}</button>
                <button class="pl-btn-icon" title="Delete" onclick="Planner.deleteTodo('${t.id}')">${icon('trash', 12)}</button>
              </div>
            </div>`;
        }).join('') : `<div class="pl-empty">${icon('task', 22)}${S.todoFilter === 'done' ? 'Nothing done yet' : 'No tasks. Type one above and press Enter'}</div>`;
        if (focused) el.querySelector(`[data-edit="${focused}"]`)?.focus();
    };

    const renderStats = () => {
        const el = $('pl-stats-row');
        if (!el) return;
        const t = todos(), done = t.filter(x => x.done).length;
        const upcoming = events().filter(e => e.status === 'Upcoming').length;
        el.innerHTML = `
          <div class="pl-stat-card"><div class="pl-stat-value pl-stat-accent">${upcoming}</div><div class="pl-stat-label">Upcoming events</div></div>
          <div class="pl-stat-card"><div class="pl-stat-value pl-stat-green">${done}/${t.length}</div><div class="pl-stat-label">Tasks done</div></div>`;
    };

    const renderSync = () => {
        const el = $('pl-sync-status');
        if (!el) return;
        const [text, cls] = SYNC_LABEL[store.status] || SYNC_LABEL.local;
        el.textContent = store.repo ? text : 'Saved in this browser';
        el.className = 'pl-sync ' + (store.repo ? cls : '');
        el.title = store.repo ? `${store.repo}/.leaf/planner.json` : 'Open a repository to sync the planner to GitHub';
    };

    function render() {
        renderSync();
        renderStats();
        renderCal('pl-cal-grid', 'pl-cal-title', 'pl-cal-prev', 'pl-cal-next');
        renderDayEvents('pl-day-events', 'pl-day-events-label', 'pl-day-events-list');
        renderEvents();
        renderTodos('pl-todos-list');
        renderTabs();
        activity?.render();
    }

    function renderTabs() {
        document.querySelectorAll('.pl-seg [data-tab]').forEach(b => {
            b.classList.toggle('active', b.dataset.tab === S.tab);
            b.setAttribute('aria-selected', b.dataset.tab === S.tab);
        });
        document.querySelectorAll('.pl-switch-card [data-pane]').forEach(el => { el.hidden = el.dataset.pane !== S.tab; });
        $('pl-count-events').textContent = events().length || '';
        $('pl-count-tasks').textContent = todos().filter(t => !t.done).length || '';
    }

    store.subscribe(() => { if (isOpen()) render(); });

    // ── Open / close / navigation ──────────────────────────────────────────
    const open = async () => {
        $('plannerOverlay').classList.add('open');
        $('plannerBtn')?.classList.add('planner-open');
        render();
        activity?.render();
        await store.load();
        render();
    };

    const close = () => {
        $('plannerOverlay').classList.remove('open');
        $('plannerBtn')?.classList.remove('planner-open');
        store.flush();
    };

    const setTab = t => {
        S.tab = t;
        localStorage.setItem('leaf_planner_tab', t);
        renderTabs();
        activity?.render();
    };

    const selectDay = (y, m, d) => {
        if (d < 0) return;
        S.calYear = y; S.calMonth = m; S.selectedDay = d;
        render();
    };

    // ── Events ─────────────────────────────────────────────────────────────
    const openEventModal = (id = null) => {
        S.editingEventId = id;
        const set = (k, v) => { $(k).value = v; };
        if (id) {
            const ev = store.find('events', id);
            if (!ev) return;
            set('pl-ev-title', ev.title); set('pl-ev-date', ev.date); set('pl-ev-status', ev.status);
            set('pl-ev-location', ev.location || ''); set('pl-ev-desc', ev.desc || '');
            $('pl-event-modal-title').textContent = 'Edit event';
            $('pl-event-submit').textContent = 'Save changes';
        } else {
            set('pl-ev-title', ''); set('pl-ev-date', ''); set('pl-ev-status', 'Upcoming');
            set('pl-ev-location', ''); set('pl-ev-desc', '');
            $('pl-event-modal-title').textContent = 'Add event';
            $('pl-event-submit').textContent = 'Create event';
        }
        $('pl-event-modal').classList.add('open');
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
        if (S.editingEventId) store.update('events', S.editingEventId, data);
        else store.add('events', data);
        closeEventModal();
    };

    const deleteEvent = id => store.remove('events', id);

    // ── Todos ──────────────────────────────────────────────────────────────
    const toggleTodo = id => { const t = store.find('todos', id); if (t) store.update('todos', id, { done: !t.done, doneAt: t.done ? null : new Date().toISOString() }); };
    const deleteTodo = id => {
        const t = store.find('todos', id);
        if (!t) return;
        if (S.editing?.id === id) S.editing = null;
        store.remove('todos', id);
        S.deleted = t;
        $('pl-todo-undo').hidden = false;
        clearTimeout(S.undoTimer);
        S.undoTimer = setTimeout(() => { S.deleted = null; $('pl-todo-undo').hidden = true; }, 6000);
    };
    const undoDelete = () => {
        if (S.deleted) store.update('todos', S.deleted.id, { ...S.deleted, deleted: false });
        S.deleted = null;
        $('pl-todo-undo').hidden = true;
    };

    // What the composer is about to create: chips win over words typed in the line.
    const draft = () => {
        const raw = $('pl-todo-input').value.trim();
        const picked = $('pl-todo-date').value;
        const parsed = parseTask(raw);
        return {
            task: picked && parsed.due ? raw : parsed.task,
            due: picked || parsed.due,
            high: S.high || parsed.high,
        };
    };

    const renderComposer = () => {
        const d = draft(), picked = $('pl-todo-date').value;
        document.querySelectorAll('[data-due]').forEach(b => b.classList.toggle('active', !!d.due && d.due === plusDays(+b.dataset.due)));
        $('pl-todo-high').classList.toggle('active', d.high);
        $('pl-todo-date').classList.toggle('active', !!picked);
        $('pl-todo-hint').textContent = d.task && d.due ? 'Due ' + dueLabel({ due: d.due }) : '';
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
        if (S.todoFilter === 'done') setTodoFilter('all');
        store.add('todos', { ...d, done: false });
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
            store.add('todos', { task: p.task, due: picked || p.due, high: high || p.high, done: false });
        });
        resetComposer();
        $('pl-todo-hint').textContent = `Added ${lines.length} tasks`;
    };

    const startEdit = id => {
        const t = store.find('todos', id);
        if (!t) return;
        S.editing = { id, task: t.task, due: t.due || '', high: !!t.high };
        renderTodos();
        document.querySelector('[data-edit="task"]')?.focus();
    };
    const saveEdit = () => {
        const e = S.editing;
        if (!e || !e.task.trim()) return;
        S.editing = null;
        store.update('todos', e.id, { task: e.task.trim(), due: e.due || null, high: e.high });
    };
    const cancelEdit = () => { S.editing = null; renderTodos(); };

    const wireTodos = () => {
        const pane = $('pl-tasks-pane'), input = $('pl-todo-input');
        input.addEventListener('input', renderComposer);
        input.addEventListener('paste', pasteTodos);
        $('pl-todo-date').addEventListener('change', renderComposer);
        pane.addEventListener('keydown', e => {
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
        pane.addEventListener('input', e => { if (S.editing && e.target.dataset.edit) S.editing[e.target.dataset.edit] = e.target.value; });
        pane.addEventListener('click', e => {
            const due = e.target.closest('[data-due]');
            if (due) {
                const value = plusDays(+due.dataset.due);
                $('pl-todo-date').value = $('pl-todo-date').value === value ? '' : value;
                renderComposer();
                showTodoInput();
                return;
            }
            const act = e.target.closest('[data-todo]')?.dataset.todo;
            if (act === 'high') { S.high = !S.high; renderComposer(); showTodoInput(); }
            else if (act === 'add') createTodo();
            else if (act === 'edit') startEdit(e.target.closest('[data-id]').dataset.id);
            else if (act === 'edit-high') { S.editing.high = !S.editing.high; e.target.classList.toggle('active', S.editing.high); }
            else if (act === 'save') saveEdit();
            else if (act === 'undo') undoDelete();
        });
        renderComposer();
    };

    const setTodoFilter = f => {
        S.todoFilter = f;
        document.querySelectorAll('.pl-todo-filter-btn').forEach(b => b.classList.remove('active'));
        document.querySelector(`.pl-todo-filter-btn[data-filter="${f}"]`)?.classList.add('active');
        render();
    };

    // ── Wiring ─────────────────────────────────────────────────────────────
    let wired = false;
    const init = () => {
        if (wired) return;
        wired = true;
        document.querySelectorAll('.pl-seg [data-tab]').forEach(btn => btn.addEventListener('click', () => setTab(btn.dataset.tab)));
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !isOpen()) return;
            if ($('pl-event-modal')?.classList.contains('open'))   { closeEventModal(); return; }
            close();
        });
        document.addEventListener('click', e => {
            const tf = e.target.closest('.pl-todo-filter-btn');
            if (tf) setTodoFilter(tf.dataset.filter);
        });
        wireTodos();
        window.addEventListener('online', () => { if (store.dirty) store.flush(); });
        window.addEventListener('pagehide', () => { if (store.dirty) store.flush(); });
    };

    return {
        init, open, close, setTab, selectDay,
        openEventModal, closeEventModal, submitEventModal, deleteEvent,
        toggleTodo, deleteTodo, showTodoInput, createTodo, setTodoFilter,
    };
}
