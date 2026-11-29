// ═══════════════════════════════════════════════════════════════════════════════
// planner/view.js — the Planner overlay: rendering and DOM handlers.
// Talks to the data layer only through the `store` it is given.
// ═══════════════════════════════════════════════════════════════════════════════

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MONTHS    = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAYS_FULL = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

const ICONS = {
    calendar: `<rect x="3" y="4" width="18" height="18" rx="2" stroke-width="1.7"/><path d="M16 2v4M8 2v4M3 10h18" stroke-width="1.7" stroke-linecap="round"/>`,
    clock:    `<circle cx="12" cy="12" r="9" stroke-width="1.7"/><path d="M12 7v5l3 3" stroke-width="1.7" stroke-linecap="round"/>`,
    pin:      `<path d="M12 2C8.686 2 6 4.686 6 8c0 4.5 6 12 6 12s6-7.5 6-12c0-3.314-2.686-6-6-6z" stroke-width="1.7"/><circle cx="12" cy="8" r="2" stroke-width="1.7"/>`,
    trash:    `<path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" stroke-width="1.7" stroke-linecap="round"/>`,
    edit:     `<path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" stroke-width="1.7" stroke-linecap="round"/>`,
    mail:     `<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" stroke-width="1.7"/><path d="M22 6l-10 7L2 6" stroke-width="1.7"/>`,
    task:     `<path d="M9 11l3 3L22 4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" stroke-width="1.7" stroke-linecap="round"/>`,
    users:    `<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" stroke-width="1.7"/><circle cx="9" cy="7" r="4" stroke-width="1.7"/>`,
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

export function createView(store) {
    const S = {
        view: 'overview',
        calYear: new Date().getFullYear(),
        calMonth: new Date().getMonth(),
        selectedDay: null,
        msgFilter: 'all',
        todoFilter: 'all',
        editingEventId: null,
    };

    const isOpen = () => $('plannerOverlay')?.classList.contains('open');

    // ── Data access ────────────────────────────────────────────────────────
    const events   = () => store.list('events');
    const messages = () => store.list('messages');
    const todos    = () => store.list('todos');

    const eventsForDay = (y, m, d) => events().filter(e => {
        const dt = new Date(e.date);
        return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
    });
    const eventDatesInMonth = (y, m) => new Set(events()
        .filter(e => { const d = new Date(e.date); return d.getFullYear() === y && d.getMonth() === m; })
        .map(e => new Date(e.date).getDate()));

    // ── Calendar ───────────────────────────────────────────────────────────
    const renderCal = (gridId, titleId, prevId, nextId, full = false) => {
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

        if (full) DAYS_FULL.forEach(d => html += `<div class="pl-cal-full-weekday">${d}</div>`);

        for (let i = 0; i < total; i++) {
            let day, other = false;
            if (i < first) { day = prevDim - first + i + 1; other = true; }
            else if (i >= first + dim) { day = i - first - dim + 1; other = true; }
            else day = i - first + 1;
            const isToday = !other && day === today.getDate() && m === today.getMonth() && y === today.getFullYear();

            if (full) {
                const curY = other ? (i < first ? (m === 0 ? y - 1 : y) : (m === 11 ? y + 1 : y)) : y;
                const curM = other ? (i < first ? (m === 0 ? 11 : m - 1) : (m === 11 ? 0 : m + 1)) : m;
                let cls = 'pl-cal-full-day' + (other ? ' other-month' : '') + (isToday ? ' today' : '');
                const dots = eventsForDay(curY, curM, day).slice(0, 2)
                    .map(e => `<div class="pl-cal-full-event-dot">${esc(e.title)}</div>`).join('');
                html += `<div class="${cls}" onclick="Planner.selectDay(${curY},${curM},${day})"><div class="pl-cal-full-num">${day}</div>${dots}</div>`;
            } else {
                let cls = 'pl-cal-day';
                if (other) cls += ' other-month';
                if (isToday) cls += ' today';
                if (!other && S.selectedDay === day && !isToday) cls += ' selected';
                if (!other && dotDays.has(day)) cls += ' has-event';
                html += `<div class="${cls}" onclick="Planner.selectDay(${y},${m},${other ? -1 : day})">${day}</div>`;
            }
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

    const renderMessages = () => {
        const el = $('pl-messages-list');
        if (!el) return;
        let list = messages();
        if (S.msgFilter === 'unread')    list = list.filter(m => m.unread);
        if (S.msgFilter === 'important') list = list.filter(m => m.important);
        el.innerHTML = list.length ? list.map(m => `
          <div class="pl-msg-item ${m.unread ? 'unread' : ''}" onclick="Planner.markRead('${m.id}')">
            <div class="pl-msg-avatar">${esc((m.author || '?').charAt(0))}</div>
            <div class="pl-msg-content">
              <div class="pl-msg-header"><span class="pl-msg-author">${esc(m.author)}</span><span class="pl-msg-time">${esc(m.time)}</span></div>
              <div class="pl-msg-text">${esc(m.content)}</div>
            </div>
            ${m.important ? `<div class="pl-msg-important-dot" title="Important"></div>` : ''}
          </div>`).join('') : `<div class="pl-empty">${icon('mail', 22)}No messages</div>`;
    };

    const renderTodos = (listId = 'pl-todos-list') => {
        const el = $(listId);
        if (!el) return;
        let list = todos();
        if (S.todoFilter === 'active') list = list.filter(t => !t.done);
        if (S.todoFilter === 'done')   list = list.filter(t => t.done);
        el.innerHTML = list.length ? list.map(t => {
            const tag = t.due ? fmtShortDate(t.due) : (t.legacyDate || '');
            return `<div class="pl-todo-item ${t.done ? 'done' : ''}" data-id="${t.id}">
              <input type="checkbox" class="pl-todo-checkbox" ${t.done ? 'checked' : ''} onchange="Planner.toggleTodo('${t.id}')">
              <label class="pl-todo-label" onclick="Planner.toggleTodo('${t.id}')">${esc(t.task)}</label>
              ${tag ? `<span class="pl-todo-date-tag">${esc(tag)}</span>` : ''}
              <div class="pl-todo-actions"><button class="pl-btn-icon" onclick="Planner.deleteTodo('${t.id}')">${icon('trash', 12)}</button></div>
            </div>`;
        }).join('') : `<div class="pl-empty">${icon('task', 22)}No tasks</div>`;
    };

    const renderTeam = () => {
        const el = $('pl-team-list');
        if (!el) return;
        const list = store.list('team');
        el.innerHTML = list.length ? list.map(m => `
          <div class="pl-team-item">
            <div class="pl-team-avatar">${esc((m.name || '?').split(' ').map(n => n[0]).join(''))}</div>
            <span class="pl-team-name">${esc(m.name)}</span>
            <span class="pl-team-role">${esc(m.role)}</span>
          </div>`).join('') : `<div class="pl-empty">${icon('users', 22)}No team members yet</div>`;
    };

    const renderStats = () => {
        const el = $('pl-stats-row');
        if (!el) return;
        const t = todos(), done = t.filter(x => x.done).length;
        const upcoming = events().filter(e => e.status === 'Upcoming').length;
        const unread = messages().filter(m => m.unread).length;
        el.innerHTML = `
          <div class="pl-stat-card"><div class="pl-stat-value pl-stat-accent">${upcoming}</div><div class="pl-stat-label">Upcoming events</div></div>
          <div class="pl-stat-card"><div class="pl-stat-value pl-stat-green">${done}/${t.length}</div><div class="pl-stat-label">Tasks done</div></div>
          <div class="pl-stat-card"><div class="pl-stat-value pl-stat-yellow">${unread}</div><div class="pl-stat-label">Unread messages</div></div>`;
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
        renderCal('pl-cal-full-grid', 'pl-cal-full-title', 'pl-cal-full-prev', 'pl-cal-full-next', true);
        renderDayEvents('pl-day-events', 'pl-day-events-label', 'pl-day-events-list');
        renderDayEvents('pl-day-events-full', 'pl-day-events-full-label', 'pl-day-events-full-list');
        renderEvents();
        renderMessages();
        renderTodos('pl-todos-list');
        renderTodos('pl-todos-list-full');
        renderTeam();
    }

    store.subscribe(() => { if (isOpen()) render(); });

    // ── Open / close / navigation ──────────────────────────────────────────
    const open = async () => {
        $('plannerOverlay').classList.add('open');
        $('plannerBtn')?.classList.add('planner-open');
        render();
        await store.load();
        render();
    };

    const close = () => {
        $('plannerOverlay').classList.remove('open');
        $('plannerBtn')?.classList.remove('planner-open');
        store.flush();
    };

    const setView = v => {
        S.view = v;
        document.querySelectorAll('.planner-view').forEach(el => el.classList.remove('active'));
        $('pv-' + v)?.classList.add('active');
        document.querySelectorAll('.planner-nav-btn').forEach(btn => btn.classList.remove('active'));
        document.querySelector(`.planner-nav-btn[data-view="${v}"]`)?.classList.add('active');
        render();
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
    const toggleTodo = id => { const t = store.find('todos', id); if (t) store.update('todos', id, { done: !t.done }); };
    const deleteTodo = id => store.remove('todos', id);

    const showTodoInput = (suffix = '') => {
        $('pl-todo-add-row' + suffix)?.classList.add('show');
        $('pl-todo-input' + suffix)?.focus();
    };

    const hideTodoInput = (suffix = '') => {
        $('pl-todo-add-row' + suffix)?.classList.remove('show');
        const inp = $('pl-todo-input' + suffix), dt = $('pl-todo-date' + suffix);
        if (inp) inp.value = '';
        if (dt) dt.value = '';
    };

    const createTodo = (suffix = '') => {
        const task = $('pl-todo-input' + suffix)?.value.trim();
        const due  = $('pl-todo-date' + suffix)?.value || null;
        if (!task) return;
        store.add('todos', { task, due, done: false });
        hideTodoInput(suffix);
    };

    const setTodoFilter = f => {
        S.todoFilter = f;
        document.querySelectorAll('.pl-todo-filter-btn').forEach(b => b.classList.remove('active'));
        document.querySelector(`.pl-todo-filter-btn[data-filter="${f}"]`)?.classList.add('active');
        render();
    };

    // ── Messages ───────────────────────────────────────────────────────────
    const markRead = id => store.update('messages', id, { unread: false });

    const setMsgFilter = f => {
        S.msgFilter = f;
        document.querySelectorAll('.pl-msg-filter-btn').forEach(b => b.classList.remove('active'));
        document.querySelector(`.pl-msg-filter-btn[data-filter="${f}"]`)?.classList.add('active');
        render();
    };

    const openComposeModal = () => {
        $('pl-compose-author').value = '';
        $('pl-compose-content').value = '';
        $('pl-compose-important').checked = false;
        $('pl-compose-modal').classList.add('open');
        $('pl-compose-author').focus();
    };

    const closeComposeModal = () => $('pl-compose-modal').classList.remove('open');

    const submitCompose = () => {
        const author = $('pl-compose-author').value.trim();
        const content = $('pl-compose-content').value.trim();
        if (!author || !content) return;
        const time = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        store.prepend('messages', { author, content, time, unread: true, important: $('pl-compose-important').checked });
        closeComposeModal();
    };

    // ── Wiring ─────────────────────────────────────────────────────────────
    let wired = false;
    const init = () => {
        if (wired) return;
        wired = true;
        document.querySelectorAll('.planner-nav-btn').forEach(btn => btn.addEventListener('click', () => setView(btn.dataset.view)));
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !isOpen()) return;
            if ($('pl-event-modal')?.classList.contains('open'))   { closeEventModal(); return; }
            if ($('pl-compose-modal')?.classList.contains('open')) { closeComposeModal(); return; }
            close();
        });
        document.addEventListener('click', e => {
            const mf = e.target.closest('.pl-msg-filter-btn');
            if (mf) setMsgFilter(mf.dataset.filter);
            const tf = e.target.closest('.pl-todo-filter-btn');
            if (tf) setTodoFilter(tf.dataset.filter);
        });
        ['', '-full'].forEach(suffix => {
            $('pl-todo-input' + suffix)?.addEventListener('keydown', e => {
                if (e.key === 'Enter') createTodo(suffix);
                if (e.key === 'Escape') hideTodoInput(suffix);
            });
        });
        window.addEventListener('online', () => { if (store.dirty) store.flush(); });
        window.addEventListener('pagehide', () => { if (store.dirty) store.flush(); });
    };

    return {
        init, open, close, setView, selectDay,
        openEventModal, closeEventModal, submitEventModal, deleteEvent,
        toggleTodo, deleteTodo, showTodoInput, hideTodoInput, createTodo, setTodoFilter,
        markRead, setMsgFilter, openComposeModal, closeComposeModal, submitCompose,
    };
}
