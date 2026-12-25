// planner/activity.js — год активности GitHub (квадратики) внизу Planner.
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const nice = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function createActivity({ getToken, fetch: fetchFn = (...a) => fetch(...a) }) {
    const cache = new Map();   // token::year → { at, years, cal }
    let year = 0;              // 0 = последние 12 месяцев
    let seq = 0;
    const $ = id => document.getElementById(id);

    async function load(token, y) {
        const key = token + '::' + y, hit = cache.get(key);
        if (hit && Date.now() - hit.at < 5 * 60000) return hit;
        const range = y ? `(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z")` : '';
        const res = await fetchFn('https://api.github.com/graphql', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: `{viewer{all:contributionsCollection{contributionYears} c:contributionsCollection${range}{contributionCalendar{totalContributions weeks{contributionDays{date weekday contributionCount contributionLevel}}}}}}` }),
        });
        const json = res.ok ? await res.json() : null;
        if (!json?.data) throw new Error(json?.errors?.[0]?.message || `GitHub answered ${res.status}`);
        const v = json.data.viewer;
        const out = { at: Date.now(), years: v.all.contributionYears, cal: v.c.contributionCalendar };
        cache.set(key, out);
        return out;
    }

    function draw({ years, cal }) {
        const days = cal.weeks.flatMap(w => w.contributionDays);
        let run = 0, longest = 0, active = 0, best = null;
        for (const d of days) {
            run = d.contributionCount ? run + 1 : 0;
            if (run > longest) longest = run;
            if (d.contributionCount) { active++; if (!best || d.contributionCount > best.contributionCount) best = d; }
        }
        // текущая серия: пустой сегодняшний день её ещё не обрывает
        let i = days.length - 1, current = 0;
        if (i >= 0 && !days[i].contributionCount) i--;
        while (i >= 0 && days[i].contributionCount) { current++; i--; }

        let month = '', lastCol = -9;
        const months = cal.weeks.map((w, col) => {
            const d = w.contributionDays[0].date, m = d.slice(0, 7);
            if (m === month) return '';
            month = m;
            if (col - lastCol < 3) return '';
            lastCol = col;
            return `<span style="grid-column:${col + 1}">${new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'short' })}</span>`;
        }).join('');
        const cells = cal.weeks.map((w, col) => w.contributionDays.map(d =>
            `<i class="l${LEVEL[d.contributionLevel] || 0}" style="grid-area:${d.weekday + 1}/${col + 1}" title="${d.contributionCount} contributions on ${nice(d.date)}"></i>`).join('')).join('');

        $('pl-act-total').textContent = `${cal.totalContributions.toLocaleString('en-US')} contributions ${year ? 'in ' + year : 'in the last year'}`;
        $('pl-act-years').innerHTML = [0, ...years].slice(0, 6).map(y =>
            `<button class="${y === year ? 'active' : ''}" data-year="${y}">${y || 'Last 12 months'}</button>`).join('');
        const stats = [['Active days', active], ['Longest streak', longest + ' days'],
            ...(year && year !== new Date().getFullYear() ? [] : [['Current streak', current + ' days']]),
            ['Best day', best ? `${best.contributionCount} on ${nice(best.date)}` : '—']];
        $('pl-act-body').innerHTML = `
            <div class="pl-act-months" style="--weeks:${cal.weeks.length}">${months}</div>
            <div class="pl-act-grid" style="--weeks:${cal.weeks.length}">${cells}</div>
            <div class="pl-act-foot">
                ${stats.map(([k, v]) => `<span>${k}: <b>${v}</b></span>`).join('')}
                <span class="pl-act-legend">Less <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> More</span>
            </div>`;
    }

    async function render() {
        const body = $('pl-act-body'), token = getToken(), mine = ++seq;
        if (!body) return;
        const note = text => { $('pl-act-total').textContent = 'GitHub activity'; body.innerHTML = `<div class="pl-empty">${text}</div>`; };
        if (!token) return note('Add your GitHub token to see your activity');
        if (!body.querySelector('.pl-act-grid')) note('Loading…');
        try {
            const data = await load(token, year);
            if (mine === seq) draw(data);
        } catch (e) {
            if (mine === seq) note('Could not load activity. Reopen Planner to retry.');
            console.warn('planner activity:', e);
        }
    }

    document.addEventListener('click', e => {
        const b = e.target.closest('#pl-act-years [data-year]');
        if (b) { year = +b.dataset.year; render(); }
    });

    return { render };
}
