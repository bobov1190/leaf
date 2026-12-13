// reports/year.js — «Итоги года»: календарь вкладов и главы-проекты, обведённые маркером.
// Данные берёт только из переданного store.

import { presetChapters } from './presets.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 864e5;
const STEP = 17, CELL = 13, LEFT = 40, TOP = 112, W = 960;
const COLORS = ['#22262d', '#0e4429', '#006d32', '#26a641', '#39d353'];
const RED = '#ff4d4d';
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

const ms = key => Date.parse(key + 'T00:00:00Z');
const keyOf = t => new Date(t).toISOString().slice(0, 10);
const nice = key => `${+key.slice(8)} ${MONTHS[+key.slice(5, 7) - 1]}`;

function geometry(year) {
    const first = ms(`${year}-01-01`);
    const offset = new Date(first).getUTCDay();
    const pos = key => {
        const n = Math.round((ms(key) - first) / DAY) + offset;
        return { x: LEFT + Math.floor(n / 7) * STEP, y: TOP + (n % 7) * STEP };
    };
    const days = [];
    for (let t = first; t <= ms(`${year}-12-31`); t += DAY) days.push(keyOf(t));
    return { pos, days };
}

export function yearStats(days, keys) {
    const s = { total: 0, active: 0, streak: 0, best: null, months: Array(12).fill(0) };
    let run = 0;
    for (const k of keys) {
        const v = days[k] || 0;
        s.total += v;
        s.months[+k.slice(5, 7) - 1] += v;
        run = v ? run + 1 : 0;
        if (v) s.active++;
        if (run > s.streak) s.streak = run;
        if (v && (!s.best || v > s.best.v)) s.best = { k, v };
    }
    return s;
}

/** Главы по умолчанию: самые активные проекты, края (5% коммитов) отрезаны от случайных правок. */
export function autoChapters(repos) {
    return Object.entries(repos).map(([name, days]) => {
        const list = Object.entries(days).sort();
        const total = list.reduce((a, d) => a + d[1], 0);
        const at = share => { let sum = 0; return (list.find(d => (sum += d[1]) >= total * share) || list[0])[0]; };
        return { name: name.split('/').pop(), from: at(0.05), to: at(0.95), total };
    }).filter(c => ms(c.to) - ms(c.from) >= 2 * DAY).sort((a, b) => b.total - a.total).slice(0, 8)
        .sort((a, b) => a.from.localeCompare(b.from))
        .map(({ name, from, to }) => ({ name, from, to }));
}

// Дрожащая линия «от руки»; детерминированная, чтобы не прыгала при перерисовке.
function scribble(points, seed) {
    let d = '';
    points.forEach(([x, y], i) => {
        if (!i) { d = `M${x} ${y}`; return; }
        const [px, py] = points[i - 1];
        const j = Math.sin(seed * 91 + i * 47) * 3;
        d += ` Q${(px + x) / 2 + j} ${(py + y) / 2 - j} ${x} ${y}`;
    });
    return `<path d="${d}" fill="none" stroke="${RED}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export function posterSvg({ year, login, days, chapters, undated = [], sel = -1, anchor = null }) {
    const g = geometry(year);
    const s = yearStats(days, g.days);
    const max = s.best?.v || 1;
    const gridEnd = TOP + 7 * STEP;

    const cells = g.days.map(k => {
        const { x, y } = g.pos(k), v = days[k] || 0;
        const lvl = v ? Math.min(4, Math.ceil(Math.sqrt(v / max) * 4)) : 0;
        return `<rect data-act="y-day" data-v="${k}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${COLORS[lvl]}"${anchor === k ? ' stroke="#fff" stroke-width="2"' : ''}><title>${nice(k)}: ${v}</title></rect>`;
    }).join('');
    const months = MONTHS.map((m, i) => `<text x="${g.pos(`${year}-${String(i + 1).padStart(2, '0')}-01`).x}" y="${TOP - 10}" fill="#8a8c98">${m}</text>`).join('');

    // Раскладываем главы по дорожкам, чтобы пересекающиеся не налезали друг на друга.
    const lanes = [];
    const marks = chapters.map((c, i) => {
        const a = g.pos(c.from).x, b = g.pos(c.to).x + CELL;
        const label = c.name.length * 12;
        const tx = Math.max(LEFT, Math.min((a + b) / 2 - label / 2, W - label - 8));
        const left = Math.min(a, tx), right = Math.max(b, tx + label);
        let lane = lanes.findIndex(end => end + 14 < left);
        if (lane < 0) lane = lanes.length;
        lanes[lane] = right;
        const y = gridEnd + 22 + lane * 54;
        let circle = '';
        if (i === sel) {
            const t = TOP - 5, u = gridEnd + 2;
            circle = scribble([[a - 3, t + 2], [(a + b) / 2, t - 3], [b + 3, t], [b + 5, u], [(a + b) / 2, u + 3], [a - 5, u - 1], [a - 2, t - 2]], i);
        }
        return `<g data-act="y-sel" data-v="${i}" style="cursor:pointer" opacity="${sel < 0 || sel === i ? 1 : 0.35}">
            <rect x="${left}" y="${y - 8}" width="${right - left}" height="46" fill="transparent"/>
            ${scribble([[a, y - 6], [a + 2, y + 2], [(a + b) / 2, y + 4], [b - 2, y + 1], [b, y - 7]], i + 1)}
            <text x="${tx}" y="${y + 30}" fill="${RED}" font-size="21" font-family="'Segoe Print','Comic Sans MS',cursive">${esc(c.name)}</text></g>${circle}`;
    }).join('');

    const laneEnd = gridEnd + 40 + Math.max(1, lanes.length) * 54;
    const rest = undated.length ? `<text x="${LEFT}" y="${laneEnd}" font-size="19" fill="${RED}" font-family="'Segoe Print','Comic Sans MS',cursive">ещё в этом году: ${esc(undated.join(', '))}</text>` : '';
    const height = laneEnd + (rest ? 24 : 0);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" font-family="'Segoe UI',system-ui,sans-serif" font-size="12">
        <rect width="${W}" height="${height}" rx="14" fill="#0d1117"/>
        <text x="${LEFT}" y="50" font-size="32" font-weight="700" fill="#f0f2f5">${s.total.toLocaleString('ru-RU')} вкладов за ${year}</text>
        <text x="${LEFT}" y="74" font-size="14" fill="#8a8c98">@${esc(login)}, ${s.active} активных дней, лучшая серия: ${s.streak}</text>
        ${months}<text x="10" y="${TOP + STEP + 10}" fill="#8a8c98">пн</text><text x="10" y="${TOP + 3 * STEP + 10}" fill="#8a8c98">ср</text><text x="10" y="${TOP + 5 * STEP + 10}" fill="#8a8c98">пт</text>
        ${cells}${marks}${rest}</svg>`;
}

export function createYear(store, rerender) {
    const S = { year: new Date(store.now()).getFullYear(), sel: -1, anchor: null };
    const data = () => store.state.years?.[S.year];
    const preset = () => presetChapters(data()?.login, S.year, data()?.repos || {});
    const chapters = () => store.chapters(S.year) || preset()?.list || autoChapters(data()?.repos || {});
    const poster = extra => posterSvg({ year: S.year, login: data().login, days: data().days, chapters: chapters(), undated: preset()?.undated, ...extra });
    const change = list => { store.saveChapters(S.year, list); rerender(); };

    function html() {
        const d = data();
        if (!d) {
            if (!store.state.yearError) store.loadYear(S.year);
            return store.state.yearError
                ? `<div class="rp-state">${esc(store.state.yearError)}<button class="rp-pill on" data-act="y-retry">Повторить</button></div>`
                : '<div class="rp-state"><div class="spinner"></div>Читаю коммиты по всем репозиториям, это около минуты…</div>';
        }
        const list = chapters();
        const s = yearStats(d.days, geometry(S.year).days);
        const mmax = Math.max(1, ...s.months);
        const now = new Date(store.now()).getFullYear();
        const rows = list.map((c, i) => `<div class="rp-ch"><input data-y="name" data-i="${i}" value="${esc(c.name)}" aria-label="Название">
            <input type="date" data-y="start" data-i="${i}" value="${c.from}" aria-label="Начало">
            <input type="date" data-y="end" data-i="${i}" value="${c.to}" aria-label="Конец">
            <button class="rp-pill" data-act="y-del" data-v="${i}">Удалить</button></div>`).join('');

        return `<div class="rp-toolbar">${[now, now - 1, now - 2].map(y => `<button class="rp-pill ${y === S.year ? 'on' : ''}" data-act="y-year" data-v="${y}">${y}</button>`).join('')}
                <button class="rp-pill" data-act="y-png">Скачать PNG</button>
                <button class="rp-pill" data-act="y-auto">Собрать главы заново</button></div>
            <div class="rp-poster">${poster({ sel: S.sel, anchor: S.anchor })}</div>
            <p class="rp-sub">${S.anchor ? `Начало: ${nice(S.anchor)}. Теперь нажми на последний день главы.` : 'Нажми на два дня в календаре, чтобы добавить главу. Нажми на название, чтобы обвести период.'}</p>
            <div class="rp-grid">
                <section class="rp-card rp-span2"><header class="rp-card-h">Главы года</header><div class="rp-card-b">${rows || '<div class="rp-note">Пока пусто.</div>'}</div></section>
                <section class="rp-card"><header class="rp-card-h">По месяцам</header><div class="rp-card-b"><div class="rp-bars">${s.months.map((v, i) => `<i style="height:${Math.max(2, v / mmax * 100)}%" title="${MONTHS[i]}: ${v}"></i>`).join('')}</div></div></section>
                <section class="rp-card"><header class="rp-card-h">Рекорды</header><div class="rp-card-b">
                    <p>Самый мощный день: <b>${s.best ? `${nice(s.best.k)}, ${s.best.v}` : 'нет'}</b></p>
                    <p>Самый мощный месяц: <b>${s.total ? MONTHS[s.months.indexOf(mmax)] : 'нет'}</b></p></div></section>
            </div>`;
    }

    function png() {
        const img = new Image();
        img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width * 2; c.height = img.height * 2;
            const x = c.getContext('2d');
            x.scale(2, 2); x.drawImage(img, 0, 0);
            const a = document.createElement('a');
            a.href = c.toDataURL('image/png');
            a.download = `leaf-${S.year}.png`;
            a.click();
        };
        img.onerror = () => store.toast('Не удалось собрать картинку', 'error');
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(poster());
    }

    const ACTIONS = {
        'y-year': v => { Object.assign(S, { year: +v, sel: -1, anchor: null }); store.clearYearError(); rerender(); },
        'y-retry': () => { store.clearYearError(); rerender(); },
        'y-sel': v => { S.sel = S.sel === +v ? -1 : +v; rerender(); },
        'y-day': k => {
            if (!S.anchor) { S.anchor = k; rerender(); return; }
            const [from, to] = [S.anchor, k].sort();
            S.anchor = null;
            const list = [...chapters(), { name: 'Новая глава', from, to }];
            S.sel = list.length - 1;
            change(list);
        },
        'y-del': v => { S.sel = -1; change(chapters().filter((_, i) => i !== +v)); },
        'y-auto': () => { S.sel = -1; change(null); },
        'y-png': png,
    };

    return {
        html,
        click: (act, v) => ACTIONS[act]?.(v),
        input(el) {
            const list = chapters().map(c => ({ ...c }));
            const c = list[el.dataset.i];
            const v = el.value.trim();
            if (!c || !v || (el.dataset.y !== 'name' && !v.startsWith(`${S.year}-`))) return rerender();
            c[{ name: `name`, start: `from`, end: `to` }[el.dataset.y]] = v;
            if (c.from > c.to) [c.from, c.to] = [c.to, c.from];
            change(list);
        },
    };
}
