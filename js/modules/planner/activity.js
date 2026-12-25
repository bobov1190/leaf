// planner/activity.js — год выполненных тасков квадратиками внизу Planner.
const dayTitle = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const level = n => n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Когда таск закрыт. У старых нет doneAt — берём последнее изменение; у импортированных дата неизвестна. */
export function doneDate(t) {
    if (!t.done) return null;
    const at = t.doneAt || (String(t.id).startsWith('l') ? null : t.updatedAt);
    return at ? new Date(at) : null;
}

/** → { days: [{date, n}], total, active, longest, current, best } за год `year` (0 = последние 12 месяцев). */
export function summarize(tasks, year, today = new Date()) {
    const counts = new Map();
    for (const t of tasks) {
        const d = doneDate(t);
        if (d) counts.set(key(d), (counts.get(key(d)) || 0) + 1);
    }
    const y = today.getFullYear(), m = today.getMonth(), dd = today.getDate();
    const from = year ? new Date(year, 0, 1) : new Date(y, m, dd - 364);
    if (!year) from.setDate(from.getDate() - from.getDay());
    const to = year ? new Date(year, 11, 31) : new Date(y, m, dd);

    const days = [];
    let total = 0, active = 0, run = 0, longest = 0, best = null;
    for (const d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
        const day = { date: new Date(d), n: counts.get(key(d)) || 0 };
        days.push(day);
        total += day.n;
        run = day.n ? run + 1 : 0;
        longest = Math.max(longest, run);
        if (day.n) { active++; if (!best || day.n > best.n) best = day; }
    }
    // текущая серия: пустой сегодняшний день её ещё не обрывает
    let current = 0, i = days.findIndex(d => key(d.date) === key(today));
    if (i >= 0 && !days[i].n) i--;
    while (i >= 0 && days[i].n) { current++; i--; }
    return { days, total, active, longest, current, best };
}

export function createActivity({ getTasks }) {
    let year = 0;
    const $ = id => document.getElementById(id);

    function render() {
        const body = $('pl-act-body');
        if (!body) return;
        const tasks = getTasks(), now = new Date();
        const past = tasks.map(t => doneDate(t)?.getFullYear()).filter(Boolean);
        const years = [...new Set([now.getFullYear(), ...past])].sort((a, b) => b - a);
        const s = summarize(tasks, year, now);
        const offset = s.days[0].date.getDay();
        const weeks = Math.ceil((s.days.length + offset) / 7);
        const col = i => Math.floor((i + offset) / 7) + 1;

        let month = -1, lastCol = -9, months = '';
        s.days.forEach(({ date }, i) => {
            if (date.getMonth() === month) return;
            month = date.getMonth();
            const c = col(i);
            if (c - lastCol < 3) return;
            lastCol = c;
            months += `<span style="grid-column:${c}">${date.toLocaleDateString('en-US', { month: 'short' })}</span>`;
        });
        const cells = s.days.map(({ date, n }, i) =>
            `<i class="l${level(n)}" style="grid-area:${date.getDay() + 1}/${col(i)}" title="${plural(n, 'task')} completed on ${dayTitle(date)}"></i>`).join('');

        $('pl-act-total').textContent = `${plural(s.total, 'task')} completed ${year ? 'in ' + year : 'in the last year'}`;
        $('pl-act-years').innerHTML = [0, ...years].slice(0, 6).map(y =>
            `<button class="${y === year ? 'active' : ''}" data-year="${y}">${y || 'Last 12 months'}</button>`).join('');
        const stats = [['Active days', s.active], ['Longest streak', plural(s.longest, 'day')],
            ...(year && year !== now.getFullYear() ? [] : [['Current streak', plural(s.current, 'day')]]),
            ['Best day', s.best ? `${s.best.n} on ${dayTitle(s.best.date)}` : '—']];
        body.innerHTML = `
            <div class="pl-act-months" style="--weeks:${weeks}">${months}</div>
            <div class="pl-act-grid" style="--weeks:${weeks}">${cells}</div>
            <div class="pl-act-foot">
                ${stats.map(([k, v]) => `<span>${k}: <b>${v}</b></span>`).join('')}
                <span class="pl-act-legend">Less <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> More</span>
            </div>`;
    }

    globalThis.document?.addEventListener('click', e => {
        const b = e.target.closest('#pl-act-years [data-year]');
        if (b) { year = +b.dataset.year; render(); }
    });

    return { render };
}
