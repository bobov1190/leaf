// ═══════════════════════════════════════════════════════════════════════════════
// PLANNER.JS — Full planner app embedded in Leaf
// Storage: localStorage  |  No backend required
// ═══════════════════════════════════════════════════════════════════════════════

const Planner = (() => {
  // ── State ──────────────────────────────────────────────────────────────────
  const S = {
    view: 'overview',     // 'overview' | 'calendar' | 'todo'
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selectedDay: null,
    msgFilter: 'all',     // 'all' | 'unread' | 'important'
    todoFilter: 'all',    // 'all' | 'active' | 'done'
    editingEventId: null,
  };

  // ── LocalStorage helpers ───────────────────────────────────────────────────
  const LS = {
    get: (k, def) => { try { return JSON.parse(localStorage.getItem('leaf_planner_' + k)) ?? def; } catch { return def; } },
    set: (k, v)   => localStorage.setItem('leaf_planner_' + k, JSON.stringify(v)),
  };

  // ── Data ───────────────────────────────────────────────────────────────────
  const defaultEvents = [
    { id: 1, title: 'Global Summit 2025', status: 'Upcoming', date: '2025-12-20T08:05', location: '3890 Poplar Dr.', desc: '' },
    { id: 2, title: 'Elite Athlete Invitational', status: 'Cancelled', date: '2025-12-22T13:49', location: '8558 Green Rd.', desc: '' },
    { id: 3, title: 'World Design Challenge', status: 'Pending', date: '2025-12-25T12:10', location: '775 Rolling Green Rd.', desc: '' },
  ];
  const defaultMessages = [
    { id: 1, author: 'Savannah Nguyen', content: "Don't forget, practice starts at 6 PM sharp. Bring your gear!", time: '10:04 AM', unread: true,  important: false },
    { id: 2, author: 'Kristin Watson',  content: "Our next meeting is scheduled for Saturday. Please confirm your attendance.", time: '09:30 AM', unread: false, important: true },
    { id: 3, author: 'Jake Morrison',   content: "Files for the presentation have been uploaded to the shared drive.", time: '08:15 AM', unread: false, important: false },
  ];
  const defaultTodos = [
    { id: 1, task: 'Organize equipment inventory', date: 'Sep 01', done: false },
    { id: 2, task: 'Plan training drills',         date: null,     done: true  },
    { id: 3, task: 'Review game footage',          date: null,     done: false },
  ];
  const defaultTeam = [
    { id: 1, name: 'Alex Rivera',   role: 'Frontend Dev' },
    { id: 2, name: 'Jordan Kim',    role: 'Designer'     },
    { id: 3, name: 'Sam Patel',     role: 'Backend Dev'  },
    { id: 4, name: 'Casey Morgan',  role: 'PM'           },
  ];

  let events   = LS.get('events',   defaultEvents);
  let messages = LS.get('messages', defaultMessages);
  let todos    = LS.get('todos',    defaultTodos);
  const team   = defaultTeam;

  const save = () => {
    LS.set('events',   events);
    LS.set('messages', messages);
    LS.set('todos',    todos);
  };

  // ── IDs ────────────────────────────────────────────────────────────────────
  const uid = () => Date.now() + Math.floor(Math.random() * 1000);

  // ── SVG icons (inline, tiny) ───────────────────────────────────────────────
  const icon = (name, size = 14) => {
    const paths = {
      calendar: `<rect x="3" y="4" width="18" height="18" rx="2" stroke-width="1.7"/><path d="M16 2v4M8 2v4M3 10h18" stroke-width="1.7" stroke-linecap="round"/>`,
      plus:     `<path d="M12 4v16m8-8H4" stroke-width="2" stroke-linecap="round"/>`,
      x:        `<path d="M18 6 6 18M6 6l12 12" stroke-width="2" stroke-linecap="round"/>`,
      clock:    `<circle cx="12" cy="12" r="9" stroke-width="1.7"/><path d="M12 7v5l3 3" stroke-width="1.7" stroke-linecap="round"/>`,
      pin:      `<path d="M12 2C8.686 2 6 4.686 6 8c0 4.5 6 12 6 12s6-7.5 6-12c0-3.314-2.686-6-6-6z" stroke-width="1.7"/><circle cx="12" cy="8" r="2" stroke-width="1.7"/>`,
      check:    `<path d="M5 13l4 4L19 7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      trash:    `<path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" stroke-width="1.7" stroke-linecap="round"/>`,
      edit:     `<path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" stroke-width="1.7" stroke-linecap="round"/>`,
      mail:     `<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" stroke-width="1.7"/><path d="M22 6l-10 7L2 6" stroke-width="1.7"/>`,
      users:    `<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" stroke-width="1.7"/><circle cx="9" cy="7" r="4" stroke-width="1.7"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" stroke-width="1.7" stroke-linecap="round"/>`,
      send:     `<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
      chevL:    `<path d="M15 19l-7-7 7-7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      chevR:    `<path d="M9 5l7 7-7 7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      task:     `<path d="M9 11l3 3L22 4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" stroke-width="1.7" stroke-linecap="round"/>`,
    };
    return `<svg width="${size}" height="${size}" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">${paths[name] || ''}</svg>`;
  };

  // ── Rendering helpers ──────────────────────────────────────────────────────
  const badgeClass = s => ({ Upcoming: 'pl-badge-upcoming', Pending: 'pl-badge-pending', Cancelled: 'pl-badge-cancelled' }[s] || '');

  const fmtDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  };
  const fmtTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  // ── Calendar helpers ───────────────────────────────────────────────────────
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const DAYS   = ['Su','Mo','Tu','We','Th','Fr','Sa'];
  const DAYS_FULL = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const firstDayOfMonth = (y, m) => new Date(y, m, 1).getDay();

  const eventDatesInMonth = (y, m) => new Set(
    events
      .filter(e => { const d = new Date(e.date); return d.getFullYear() === y && d.getMonth() === m; })
      .map(e => new Date(e.date).getDate())
  );

  const eventsForDay = (y, m, d) => events.filter(e => {
    const dt = new Date(e.date);
    return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
  });

  // ── Render: Calendar (mini) ────────────────────────────────────────────────
  const renderCal = (gridId, titleId, prevId, nextId, full = false) => {
    const { calYear: y, calMonth: m } = S;
    const title = document.getElementById(titleId);
    if (title) title.textContent = `${MONTHS[m]} ${y}`;

    const grid = document.getElementById(gridId);
    if (!grid) return;

    const today = new Date();
    const dotDays = eventDatesInMonth(y, m);
    const dim = daysInMonth(y, m);
    const first = firstDayOfMonth(y, m);
    const prevDim = daysInMonth(y, m - 1 < 0 ? y - 1 : y, m - 1 < 0 ? 11 : m - 1);

    if (full) {
      // Full month grid
      let html = '';
      DAYS_FULL.forEach(d => html += `<div class="pl-cal-full-weekday">${d}</div>`);
      const total = Math.ceil((first + dim) / 7) * 7;
      for (let i = 0; i < total; i++) {
        let day, cls = 'pl-cal-full-day', other = false;
        if (i < first) { day = prevDim - first + i + 1; other = true; }
        else if (i >= first + dim) { day = i - first - dim + 1; other = true; }
        else { day = i - first + 1; }
        if (other) cls += ' other-month';
        const curY = other ? (i < first ? (m === 0 ? y-1 : y) : (m === 11 ? y+1 : y)) : y;
        const curM = other ? (i < first ? (m === 0 ? 11 : m-1) : (m === 11 ? 0 : m+1)) : m;
        const isToday = !other && day === today.getDate() && m === today.getMonth() && y === today.getFullYear();
        if (isToday) cls += ' today';
        const dayEvts = eventsForDay(curY, curM, day);
        const dotsHtml = dayEvts.slice(0, 2).map(e =>
          `<div class="pl-cal-full-event-dot">${e.title}</div>`
        ).join('');
        html += `<div class="${cls}" onclick="Planner.selectDay(${curY},${curM},${day})">
          <div class="pl-cal-full-num">${day}</div>
          ${dotsHtml}
        </div>`;
      }
      grid.innerHTML = html;
    } else {
      // Mini calendar
      let html = '';
      const total = Math.ceil((first + dim) / 7) * 7;
      for (let i = 0; i < total; i++) {
        let day, other = false;
        if (i < first) { day = prevDim - first + i + 1; other = true; }
        else if (i >= first + dim) { day = i - first - dim + 1; other = true; }
        else day = i - first + 1;
        const isToday = !other && day === today.getDate() && m === today.getMonth() && y === today.getFullYear();
        const isSel   = !other && S.selectedDay === day;
        const hasDot  = !other && dotDays.has(day);
        let cls = 'pl-cal-day';
        if (other)   cls += ' other-month';
        if (isToday) cls += ' today';
        if (isSel && !isToday) cls += ' selected';
        if (hasDot)  cls += ' has-event';
        html += `<div class="${cls}" onclick="Planner.selectDay(${y},${m},${other ? -1 : day})">${day}</div>`;
      }
      grid.innerHTML = html;
    }

    // wire prev/next
    const prev = document.getElementById(prevId);
    const next = document.getElementById(nextId);
    if (prev) { prev.onclick = () => { S.calMonth--; if (S.calMonth < 0) { S.calMonth = 11; S.calYear--; } render(); }; }
    if (next) { next.onclick = () => { S.calMonth++; if (S.calMonth > 11) { S.calMonth = 0; S.calYear++; } render(); }; }
  };

  // ── Render: Day events panel ───────────────────────────────────────────────
  const renderDayEvents = (panelId, labelId, listId) => {
    const panel = document.getElementById(panelId);
    const label = document.getElementById(labelId);
    const list  = document.getElementById(listId);
    if (!panel || !S.selectedDay || S.selectedDay < 0) { panel && panel.classList.remove('show'); return; }
    const dayEvts = eventsForDay(S.calYear, S.calMonth, S.selectedDay);
    label.textContent = `${MONTHS[S.calMonth]} ${S.selectedDay}`;
    if (dayEvts.length === 0) {
      list.innerHTML = `<div class="pl-empty" style="padding:10px 0">${icon('calendar',16)} No events</div>`;
    } else {
      list.innerHTML = dayEvts.map(e => renderEventRow(e)).join('');
    }
    panel.classList.add('show');
  };

  // ── Render: Event row ──────────────────────────────────────────────────────
  const renderEventRow = (e) => {
    const d = new Date(e.date);
    return `<div class="pl-event-item">
      <div class="pl-event-date-box">
        <div class="dow">${d.toLocaleDateString('en-US',{weekday:'short'})}</div>
        <div class="dom">${d.getDate()}</div>
      </div>
      <div class="pl-event-info">
        <div class="pl-event-title-text">${e.title}</div>
        <div class="pl-event-meta">
          <span class="pl-badge ${badgeClass(e.status)}">${e.status}</span>
          ${e.date ? `${icon('clock',10)} ${fmtTime(e.date)}` : ''}
          ${e.location ? `${icon('pin',10)} ${e.location}` : ''}
        </div>
      </div>
      <div class="pl-event-actions">
        <button class="pl-btn-icon" title="Edit" onclick="Planner.openEventModal(${e.id})">${icon('edit',13)}</button>
        <button class="pl-btn-icon" title="Delete" onclick="Planner.deleteEvent(${e.id})">${icon('trash',13)}</button>
      </div>
    </div>`;
  };

  // ── Render: Events card ────────────────────────────────────────────────────
  const renderEvents = () => {
    const el = document.getElementById('pl-events-list');
    if (!el) return;
    if (!events.length) { el.innerHTML = `<div class="pl-empty">${icon('calendar',22)}No events yet</div>`; return; }
    el.innerHTML = events.slice().sort((a,b) => new Date(a.date)-new Date(b.date)).map(renderEventRow).join('');
  };

  // ── Render: Messages ──────────────────────────────────────────────────────
  const renderMessages = () => {
    const el = document.getElementById('pl-messages-list');
    if (!el) return;
    let filtered = messages;
    if (S.msgFilter === 'unread')    filtered = messages.filter(m => m.unread);
    if (S.msgFilter === 'important') filtered = messages.filter(m => m.important);
    if (!filtered.length) { el.innerHTML = `<div class="pl-empty">${icon('mail',22)}No messages</div>`; return; }
    el.innerHTML = filtered.map(m => `
      <div class="pl-msg-item ${m.unread ? 'unread' : ''}" onclick="Planner.markRead(${m.id})">
        <div class="pl-msg-avatar">${m.author.charAt(0)}</div>
        <div class="pl-msg-content">
          <div class="pl-msg-header">
            <span class="pl-msg-author">${m.author}</span>
            <span class="pl-msg-time">${m.time}</span>
          </div>
          <div class="pl-msg-text">${m.content}</div>
        </div>
        ${m.important ? `<div class="pl-msg-important-dot" title="Important"></div>` : ''}
      </div>
    `).join('');
  };

  // ── Render: Todos ──────────────────────────────────────────────────────────
  const renderTodos = (listId = 'pl-todos-list') => {
    const el = document.getElementById(listId);
    if (!el) return;
    let filtered = todos;
    if (S.todoFilter === 'active') filtered = todos.filter(t => !t.done);
    if (S.todoFilter === 'done')   filtered = todos.filter(t => t.done);
    if (!filtered.length) { el.innerHTML = `<div class="pl-empty">${icon('task',22)}No tasks</div>`; return; }
    el.innerHTML = filtered.map(t => `
      <div class="pl-todo-item ${t.done ? 'done' : ''}" data-id="${t.id}">
        <input type="checkbox" class="pl-todo-checkbox" ${t.done ? 'checked' : ''}
          onchange="Planner.toggleTodo(${t.id})">
        <label class="pl-todo-label" onclick="Planner.toggleTodo(${t.id})">${t.task}</label>
        ${t.date ? `<span class="pl-todo-date-tag">${t.date}</span>` : ''}
        <div class="pl-todo-actions">
          <button class="pl-btn-icon" onclick="Planner.deleteTodo(${t.id})">${icon('trash',12)}</button>
        </div>
      </div>
    `).join('');
  };

  // ── Render: Team ──────────────────────────────────────────────────────────
  const renderTeam = () => {
    const el = document.getElementById('pl-team-list');
    if (!el) return;
    el.innerHTML = team.map(m => `
      <div class="pl-team-item">
        <div class="pl-team-avatar">${m.name.split(' ').map(n=>n[0]).join('')}</div>
        <span class="pl-team-name">${m.name}</span>
        <span class="pl-team-role">${m.role}</span>
      </div>
    `).join('');
  };

  // ── Render: Stats ─────────────────────────────────────────────────────────
  const renderStats = () => {
    const total   = todos.length;
    const done    = todos.filter(t => t.done).length;
    const upcoming = events.filter(e => e.status === 'Upcoming').length;
    const unread  = messages.filter(m => m.unread).length;
    const el = document.getElementById('pl-stats-row');
    if (!el) return;
    el.innerHTML = `
      <div class="pl-stat-card"><div class="pl-stat-value pl-stat-accent">${upcoming}</div><div class="pl-stat-label">Upcoming events</div></div>
      <div class="pl-stat-card"><div class="pl-stat-value pl-stat-green">${done}/${total}</div><div class="pl-stat-label">Tasks done</div></div>
      <div class="pl-stat-card"><div class="pl-stat-value pl-stat-yellow">${unread}</div><div class="pl-stat-label">Unread messages</div></div>
    `;
  };

  // ── Master render ──────────────────────────────────────────────────────────
  const render = () => {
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
  };

  // ── Public API ─────────────────────────────────────────────────────────────

  const open = () => {
    document.getElementById('plannerOverlay').classList.add('open');
    document.getElementById('plannerBtn')?.classList.add('planner-open');
    render();
  };

  const close = () => {
    document.getElementById('plannerOverlay').classList.remove('open');
    document.getElementById('plannerBtn')?.classList.remove('planner-open');
  };

  const setView = (v) => {
    S.view = v;
    document.querySelectorAll('.planner-view').forEach(el => el.classList.remove('active'));
    document.getElementById('pv-' + v)?.classList.add('active');
    document.querySelectorAll('.planner-nav-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector(`.planner-nav-btn[data-view="${v}"]`)?.classList.add('active');
    render();
  };

  const selectDay = (y, m, d) => {
    if (d < 0) return;
    S.calYear = y; S.calMonth = m; S.selectedDay = d;
    render();
  };

  // ── Events CRUD ────────────────────────────────────────────────────────────
  const openEventModal = (id = null) => {
    S.editingEventId = id;
    const modal = document.getElementById('pl-event-modal');
    const title = document.getElementById('pl-event-modal-title');
    const submitBtn = document.getElementById('pl-event-submit');
    if (id) {
      const ev = events.find(e => e.id === id);
      if (!ev) return;
      document.getElementById('pl-ev-title').value   = ev.title;
      document.getElementById('pl-ev-date').value    = ev.date;
      document.getElementById('pl-ev-status').value  = ev.status;
      document.getElementById('pl-ev-location').value = ev.location;
      document.getElementById('pl-ev-desc').value    = ev.desc;
      title.textContent   = 'Edit event';
      submitBtn.textContent = 'Save changes';
    } else {
      document.getElementById('pl-ev-title').value    = '';
      document.getElementById('pl-ev-date').value     = '';
      document.getElementById('pl-ev-status').value   = 'Upcoming';
      document.getElementById('pl-ev-location').value = '';
      document.getElementById('pl-ev-desc').value     = '';
      title.textContent   = 'Add event';
      submitBtn.textContent = 'Create event';
    }
    modal.classList.add('open');
  };

  const closeEventModal = () => {
    document.getElementById('pl-event-modal').classList.remove('open');
    S.editingEventId = null;
  };

  const submitEventModal = () => {
    const data = {
      title:    document.getElementById('pl-ev-title').value.trim(),
      date:     document.getElementById('pl-ev-date').value,
      status:   document.getElementById('pl-ev-status').value,
      location: document.getElementById('pl-ev-location').value.trim(),
      desc:     document.getElementById('pl-ev-desc').value.trim(),
    };
    if (!data.title || !data.date) return;
    if (S.editingEventId) {
      events = events.map(e => e.id === S.editingEventId ? { ...e, ...data } : e);
    } else {
      events.push({ id: uid(), ...data });
    }
    save();
    closeEventModal();
    render();
  };

  const deleteEvent = (id) => {
    events = events.filter(e => e.id !== id);
    save();
    render();
  };

  // ── Todos CRUD ─────────────────────────────────────────────────────────────
  const toggleTodo = (id) => {
    todos = todos.map(t => t.id === id ? { ...t, done: !t.done } : t);
    save();
    render();
  };

  const deleteTodo = (id) => {
    todos = todos.filter(t => t.id !== id);
    save();
    render();
  };

  const showTodoInput = (suffix = '') => {
    const row = document.getElementById('pl-todo-add-row' + suffix);
    row?.classList.add('show');
    document.getElementById('pl-todo-input' + suffix)?.focus();
  };

  const hideTodoInput = (suffix = '') => {
    const row = document.getElementById('pl-todo-add-row' + suffix);
    row?.classList.remove('show');
    const inp = document.getElementById('pl-todo-input' + suffix);
    const dt  = document.getElementById('pl-todo-date' + suffix);
    if (inp) inp.value = '';
    if (dt)  dt.value  = '';
  };

  const createTodo = (suffix = '') => {
    const task = document.getElementById('pl-todo-input' + suffix)?.value.trim();
    const date = document.getElementById('pl-todo-date' + suffix)?.value;
    if (!task) return;
    const dateLabel = date ? new Date(date).toLocaleDateString('en-US',{month:'short',day:'2-digit'}) : null;
    todos.push({ id: uid(), task, date: dateLabel, done: false });
    save();
    hideTodoInput(suffix);
    render();
  };

  const setTodoFilter = (f) => {
    S.todoFilter = f;
    document.querySelectorAll('.pl-todo-filter-btn').forEach(b => b.classList.remove('active'));
    document.querySelector(`.pl-todo-filter-btn[data-filter="${f}"]`)?.classList.add('active');
    render();
  };

  // ── Messages ───────────────────────────────────────────────────────────────
  const markRead = (id) => {
    messages = messages.map(m => m.id === id ? { ...m, unread: false } : m);
    save();
    render();
  };

  const setMsgFilter = (f) => {
    S.msgFilter = f;
    document.querySelectorAll('.pl-msg-filter-btn').forEach(b => b.classList.remove('active'));
    document.querySelector(`.pl-msg-filter-btn[data-filter="${f}"]`)?.classList.add('active');
    render();
  };

  const openComposeModal = () => {
    document.getElementById('pl-compose-author').value  = '';
    document.getElementById('pl-compose-content').value = '';
    document.getElementById('pl-compose-important').checked = false;
    document.getElementById('pl-compose-modal').classList.add('open');
    document.getElementById('pl-compose-author').focus();
  };

  const closeComposeModal = () => {
    document.getElementById('pl-compose-modal').classList.remove('open');
  };

  const submitCompose = () => {
    const author  = document.getElementById('pl-compose-author').value.trim();
    const content = document.getElementById('pl-compose-content').value.trim();
    const imp     = document.getElementById('pl-compose-important').checked;
    if (!author || !content) return;
    const now = new Date().toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});
    messages.unshift({ id: uid(), author, content, time: now, unread: true, important: imp });
    save();
    closeComposeModal();
    render();
  };

  // ── Init ───────────────────────────────────────────────────────────────────
  const init = () => {
    // Nav buttons
    document.querySelectorAll('.planner-nav-btn').forEach(btn => {
      btn.addEventListener('click', () => setView(btn.dataset.view));
    });
    // Close on Esc
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.getElementById('plannerOverlay')?.classList.contains('open')) {
        // Close modals first, then overlay
        const eventModal   = document.getElementById('pl-event-modal');
        const composeModal = document.getElementById('pl-compose-modal');
        if (eventModal?.classList.contains('open'))   { closeEventModal();   return; }
        if (composeModal?.classList.contains('open')) { closeComposeModal(); return; }
        close();
      }
    });
    // Filter buttons wiring (delegated)
    document.addEventListener('click', e => {
      const mf = e.target.closest('.pl-msg-filter-btn');
      if (mf) setMsgFilter(mf.dataset.filter);
      const tf = e.target.closest('.pl-todo-filter-btn');
      if (tf) setTodoFilter(tf.dataset.filter);
    });
    // Enter on todo inputs
    ['', '-full'].forEach(suffix => {
      const inp = document.getElementById('pl-todo-input' + suffix);
      if (inp) inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') createTodo(suffix);
        if (e.key === 'Escape') hideTodoInput(suffix);
      });
    });
  };

  // Auto-init after DOM
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    setTimeout(init, 0);
  }

  return { open, close, setView, selectDay, openEventModal, closeEventModal, submitEventModal, deleteEvent,
           toggleTodo, deleteTodo, showTodoInput, hideTodoInput, createTodo, setTodoFilter,
           markRead, setMsgFilter, openComposeModal, closeComposeModal, submitCompose };
})();
