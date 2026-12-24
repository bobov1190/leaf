// reports/year.js — «Итоги года»: календарь вкладов и главы-проекты, обведённые маркером.
// Данные берёт только из переданного store.

import { presetChapters, segments, PAUSE } from './presets.js';
import { localDayKey } from './engine.js';

export { segments };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 864e5;
const STEP = 17, CELL = 13, LEFT = 40, TOP = 112, W = 960;
const COLORS = ['#22262d', '#0e4429', '#006d32', '#26a641', '#39d353'];
const RED = '#ff4d4d';
const MAX_AUTO = 10;        // столько проектов обводится на плакате автоматически, остальные идут строкой «ещё»
const REST_LINE = 74;       // символов в строке «ещё в этом году»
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

/** Главы по умолчанию: самые активные репозитории, даты точные, без обрезки краёв. */
export function autoChapters(repos) {
    return Object.entries(repos).map(([full, days]) => ({
        name: full.split('/').pop(), keys: Object.keys(days).sort(), total: Object.values(days).reduce((a, n) => a + n, 0),
    })).filter(c => c.keys.length && ms(c.keys[c.keys.length - 1]) - ms(c.keys[0]) >= 2 * DAY)
        .sort((a, b) => b.total - a.total).slice(0, MAX_AUTO)
        .flatMap(c => segments(c.keys).map(([from, to]) => ({ name: c.name, from, to })))
        .sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * Что вообще было в году: каждый репозиторий с коммитами (из сканирования веток и из учёта GitHub),
 * в какую главу он вошёл, и список имён для строки «ещё в этом году» — всё, что не вошло ни в одну главу.
 */
export function coverage(data, chapters, pre, overrides = {}, hidden = []) {
    const lc = s => String(s).toLowerCase();
    const named = new Set(chapters.map(c => lc(c.name)));
    const present = new Set([...named, ...(pre?.undated || []).map(lc)]);
    const claimed = new Set();
    for (const g of pre?.groups || []) if (present.has(lc(g.name))) g.repos.forEach(r => claimed.add(lc(r)));

    const repos = data?.repos || {}, totals = data?.totals || {};
    const rows = [...new Set([...Object.keys(repos), ...Object.keys(totals)])].map(full => {
        const short = full.split('/').pop();
        const days = Object.keys(repos[full] || {}).sort();
        const scanned = days.reduce((a, d) => a + repos[full][d], 0);
        // Заливка: вся история уложилась в 1–2 дня (архив залили разом) — это дата загрузки, а не период работы.
        const o = overrides[full] || {};
        const manual = !!(o.from || o.to);
        let eFrom = o.from || days[0] || null, eTo = o.to || days[days.length - 1] || null;
        if (eFrom && eTo && eFrom > eTo) [eFrom, eTo] = [eTo, eFrom];
        return {
            full, short, days, from: days[0] || null, to: days[days.length - 1] || null,
            eFrom: eFrom && eTo ? eFrom : null, eTo: eFrom && eTo ? eTo : null,
            hidden: hidden.includes(full),
            manual, dump: !manual && days.length > 0 && days.length <= 2,
            total: scanned || totals[full] || 0,
            inChapter: named.has(lc(short)) || claimed.has(lc(short)),
        };
    }).sort((a, b) => b.total - a.total || a.full.localeCompare(b.full));

    // У каждого репозитория вне глав — своя скобка с периодом на плакате; текстом остаются только те, у кого нет дат.
    const extras = rows.filter(r => !r.inChapter && !r.hidden && r.eFrom)
        .flatMap(r => (r.manual ? [[r.eFrom, r.eTo]] : segments(r.days))
            .map(([from, to]) => ({ name: r.short, full: r.full, from, to, minor: true, dump: r.dump, manual: r.manual })))
        .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    const rest = [...new Set([
        ...(pre?.undated || []).filter(n => !named.has(lc(n))),
    ])];
    return { rows, rest, extras };
}

export function projects(chapters, extras, data, pre) {
    const lc = s => String(s).toLowerCase();
    const repos = data?.repos || {};
    const byShort = name => {
        const names = new Set([name, ...(pre?.groups.find(g => g.name === name)?.repos || [])].map(lc));
        return Object.keys(repos).filter(full => names.has(lc(full.split('/').pop())));
    };
    const twins = new Set(extras.filter(e => extras.some(o => o.full !== e.full && lc(o.name) === lc(e.name))).map(e => e.full));
    const map = new Map();
    for (const c of [...chapters, ...extras]) {
        const name = c.full && twins.has(c.full) ? c.full : c.name;
        const p = map.get(name) || { name, minor: !!c.minor, spans: [], repos: new Set() };
        p.spans.push({ from: c.from, to: c.to, dump: !!c.dump, manual: !!c.manual });
        (c.full ? [c.full] : byShort(c.name)).forEach(r => p.repos.add(r));
        map.set(name, p);
    }
    return [...map.values()].map(p => {
        p.spans.sort((a, b) => a.from.localeCompare(b.from));
        const all = [...p.repos].flatMap(r => Object.entries(repos[r] || {}))
            .filter(([d]) => p.spans.some(s => d >= s.from && d <= s.to));
        return { ...p, repos: [...p.repos], days: [...new Set(all.map(([d]) => d))].sort(), commits: all.reduce((a, [, n]) => a + n, 0) };
    }).sort((a, b) => a.spans[0].from.localeCompare(b.spans[0].from));
}

function scribble(points, seed, dash = false) {
    let d = '';
    points.forEach(([x, y], i) => {
        if (!i) { d = `M${x} ${y}`; return; }
        const [px, py] = points[i - 1];
        const j = Math.sin(seed * 91 + i * 47) * 2.5;
        d += ` Q${(px + x) / 2 + j} ${(py + y) / 2 - j} ${x} ${y}`;
    });
    return `<path d="${d}" fill="none" stroke="${RED}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"${dash ? ' stroke-dasharray="3 7"' : ' class="ink" pathLength="1"'}/>`;
}

export function posterSvg({ year, login, days, list = [], undated = [], sel = null, anchor = null, today = null, stamp = null }) {
    const g = geometry(year);
    const s = yearStats(days, g.days);
    const max = s.best?.v || 1;
    const gridEnd = TOP + 7 * STEP;
    const picked = list.find(p => p.name === sel);
    const lit = picked && new Set(picked.days);

    const cells = g.days.map(k => {
        const { x, y } = g.pos(k), v = days[k] || 0;
        const lvl = v ? Math.min(4, Math.ceil(Math.sqrt(v / max) * 4)) : 0;
        const future = today && k > today;
        const stroke = anchor === k ? ' stroke="#fff" stroke-width="2"' : lit?.has(k) ? ` stroke="${RED}" stroke-width="2"` : future ? ' stroke="#22262d"' : '';
        return `<rect data-act="y-day" data-v="${k}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${future ? 'none' : COLORS[lvl]}"${stroke}${lit && !lit.has(k) ? ' opacity=".3"' : ''}><title>${nice(k)}: ${v}</title></rect>`;
    }).join('');
    const months = MONTHS.map((m, i) => `<text x="${g.pos(`${year}-${String(i + 1).padStart(2, '0')}-01`).x}" y="${TOP - 10}" fill="#8a8c98">${m}</text>`).join('');

    const lanes = [];
    const marks = list.map((p, i) => {
        const spans = p.spans.map(sp => ({ ...sp, a: g.pos(sp.from).x, b: g.pos(sp.to).x + CELL }));
        const a = spans[0].a, b = Math.max(...spans.map(sp => sp.b));
        const fs = p.minor ? 16 : 20;
        const count = p.days.length ? `${p.days.length} дн.` : '';
        const label = p.name.length * fs * 0.56 + (count ? count.length * 6.5 + 8 : 0);
        const tx = Math.max(LEFT, Math.min((a + b) / 2 - label / 2, W - label - 8));
        const left = Math.min(a, tx), right = Math.max(b, tx + label);
        let lane = lanes.findIndex(row => row.every(([l, r]) => r + 12 < left || right + 12 < l));
        if (lane < 0) lane = lanes.length;
        (lanes[lane] ||= []).push([left, right]);
        const y = gridEnd + 24 + lane * 50;
        const gaps = spans.slice(1).map((sp, j) => `<path d="M${spans[j].b} ${y + 3}L${sp.a} ${y + 3}" stroke="${RED}" stroke-opacity=".3" stroke-dasharray="1 5" stroke-linecap="round"/>`).join('');
        const lines = spans.map((sp, j) => {
            const soft = sp.dump || sp.manual;
            return sp.b - sp.a < 30
                ? `<circle cx="${(sp.a + sp.b) / 2}" cy="${y + 3}" r="5" fill="${soft ? 'none' : RED}" stroke="${RED}" stroke-width="2"/>`
                : scribble([[sp.a, y - 5], [sp.a + 2, y + 2], [(sp.a + sp.b) / 2, y + 4], [sp.b - 2, y + 2], [sp.b, y - 6]], i + j + 1, soft);
        }).join('');
        const dots = [...new Set(p.days.map(d => g.pos(d).x + CELL / 2))].map(x => `<circle cx="${x}" cy="${y + 9}" r="1.8" fill="#ffb0b0"/>`).join('');
        const tip = `${p.name}: ${p.spans.map(sp => `${nice(sp.from)} — ${nice(sp.to)}`).join('; ')}${p.days.length ? `. Дней с коммитами: ${p.days.length}, коммитов: ${p.commits}` : '. Коммиты не подтверждают период'}`;
        return `<g data-act="y-sel" data-v="${esc(p.name)}" style="cursor:pointer" opacity="${!picked || picked === p ? 1 : 0.3}"><title>${esc(tip)}</title>
            <rect x="${left}" y="${y - 8}" width="${right - left}" height="46" fill="transparent"/>${gaps}${lines}${dots}
            <text x="${tx}" y="${y + 30}" fill="${RED}" font-size="${fs}" font-family="'Segoe Print','Comic Sans MS',cursive">${esc(p.name)}<tspan dx="8" font-size="11" fill="#8a8c98" font-family="'Segoe UI',sans-serif">${count}</tspan></text></g>`;
    }).join('');

    let y = gridEnd + 30 + Math.max(1, lanes.length) * 50;
    const restLines = [];
    if (undated.length) {
        let line = 'ещё в этом году: ';
        undated.forEach((name, i) => {
            const piece = name + (i < undated.length - 1 ? ', ' : '');
            if (line.length + piece.length > REST_LINE && !line.endsWith(': ')) { restLines.push(line.trimEnd()); line = ''; }
            line += piece;
        });
        restLines.push(line.trimEnd());
    }
    const rest = restLines.map(t => {
        const out = `<text x="${LEFT}" y="${y + 6}" font-size="18" fill="${RED}" font-family="'Segoe Print','Comic Sans MS',cursive">${esc(t)}</text>`;
        y += 26;
        return out;
    }).join('');
    const notes = [
        'Клетки — вклады по календарю GitHub. Точки под скобкой — недели с моими коммитами.',
        `Паузы дольше ${PAUSE} дней разрывают скобку. Пунктир и кольцо — даты вручную или всего 1–2 дня коммитов.`,
        stamp ? `Данные GitHub на ${stamp}` : '',
    ].filter(Boolean);
    const foot = notes.map((t, i) => `<text x="${LEFT}" y="${y + 14 + i * 16}" font-size="11" fill="#6b6e7a">${esc(t)}</text>`).join('');
    const height = y + 14 + notes.length * 16;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" font-family="'Segoe UI',system-ui,sans-serif" font-size="12">
        <rect width="${W}" height="${height}" rx="14" fill="#0d1117"/>
        <text x="${LEFT}" y="50" font-size="32" font-weight="700" fill="#f0f2f5">${s.total.toLocaleString('ru-RU')} вкладов за ${year}</text>
        <text x="${LEFT}" y="74" font-size="14" fill="#8a8c98">@${esc(login)}, ${s.active} активных дней, лучшая серия: ${s.streak}</text>
        ${months}<text x="10" y="${TOP + STEP + 10}" fill="#8a8c98">пн</text><text x="10" y="${TOP + 3 * STEP + 10}" fill="#8a8c98">ср</text><text x="10" y="${TOP + 5 * STEP + 10}" fill="#8a8c98">пт</text>
        ${cells}${marks}${rest}${foot}</svg>`;
}

export function createYear(store, rerender) {
    const S = { year: new Date(store.now()).getFullYear(), sel: null, anchor: null, drawn: null };
    const data = () => store.state.years?.[S.year];
    const preset = () => presetChapters(data()?.login, S.year, data()?.repos || {});
    const chapters = () => store.chapters(S.year) || preset()?.list || autoChapters(data()?.repos || {});
    const cover = () => coverage(data(), chapters(), preset(), store.overrides(S.year), store.hidden(S.year));
    const hide = full => store.saveHidden(S.year, [...new Set([...store.hidden(S.year), full])]);
    const unhide = full => store.saveHidden(S.year, store.hidden(S.year).filter(f => f !== full));
    const built = () => { const cov = cover(); return { cov, list: projects(chapters(), cov.extras, data(), preset()) }; };
    const stampOf = at => at ? new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;
    const poster = extra => { const { cov, list } = built(); return posterSvg({ year: S.year, login: data().login, days: data().days, list, undated: cov.rest, today: localDayKey(new Date(store.now())), stamp: stampOf(data().at), ...extra }); };
    const change = list => { store.saveChapters(S.year, list); rerender(); };
    // Все годы с создания аккаунта (но не больше десяти), а не только последние три.
    const years = () => {
        const now = new Date(store.now()).getFullYear();
        const born = new Date(store.state.profile?.created_at || 0).getFullYear();
        const first = Math.max(born || now - 2, now - 9);
        return Array.from({ length: now - Math.min(first, now - 2) + 1 }, (_, i) => now - i);
    };

    const dateInputs = (full, from, to) => `<input type="date" class="rp-date" data-y="ov-s" data-full="${esc(full)}" value="${from || ''}" aria-label="Начало">
        <input type="date" class="rp-date" data-y="ov-e" data-full="${esc(full)}" value="${to || ''}" aria-label="Конец">`;

    function repoTable(rows) {
        const body = rows.map(r => {
            const tag = r.inChapter ? 'в главе' : r.hidden ? 'убран' : !r.eFrom ? 'не изучен' : r.manual ? 'вручную' : r.dump ? '1–2 дня' : 'скобка';
            const period = r.inChapter
                ? `<span class="rp-sub">${r.from ? `${nice(r.from)} — ${nice(r.to)}` : 'даты не прочитаны'}</span>`
                : dateInputs(r.full, r.eFrom, r.eTo);
            const own = chapters().some(c => c.name.toLowerCase() === r.short.toLowerCase());
            const acts = r.inChapter
                ? (own ? `<button class="rp-pill" data-act="y-drop" data-v="${esc(r.full)}">Убрать</button>` : '')
                : `<button class="rp-pill" data-act="y-add" data-v="${esc(r.full)}">В главы</button>${r.eFrom && !r.hidden ? `<button class="rp-pill" data-act="y-hide" data-v="${esc(r.full)}">Убрать</button>` : ''}${r.manual ? `<button class="rp-pill" data-act="y-ovx" data-v="${esc(r.full)}" title="Вернуть период по коммитам">Сброс</button>` : ''}`;
            return `<tr>
                <td><a class="rp-link" href="https://github.com/${esc(r.full)}" target="_blank" rel="noopener">${esc(r.full)}</a></td>
                <td${r.days.length ? '' : ' title="Оценка GitHub, ветки не прочитаны"'}>${r.total ? (r.days.length ? r.total : '≈' + r.total) : '—'}</td>
                <td>${period}</td>
                <td><span class="rp-tag"${r.dump ? ' title="Все коммиты за 1–2 дня: это день загрузки, а не период работы — задай настоящий"' : ''}>${tag}</span></td>
                <td>${acts}</td></tr>`;
        }).join('');
        return `<div class="rp-scroll"><table class="rp-table"><thead><tr><th>Репозиторий</th><th>Коммитов</th><th>Период</th><th>Где</th><th></th></tr></thead>
            <tbody>${body || '<tr><td colspan="5" class="rp-empty">Коммитов за год нет</td></tr>'}</tbody></table></div>`;
    }

    function html() {
        const d = data();
        if (!d) {
            if (!store.state.yearError) store.loadYear(S.year);
            const p = store.state.yearProgress;
            return store.state.yearError
                ? `<div class="rp-state">${esc(store.state.yearError)}<button class="rp-pill on" data-act="y-retry">Повторить</button></div>`
                : `<div class="rp-state"><div class="spinner"></div>${p && p.year === S.year && p.total ? `Читаю репозитории: ${p.done} из ${p.total}` : 'Получаю список репозиториев'}…</div>`;
        }
        const list = chapters();
        const { cov, list: marks } = built();
        const sel = marks.find(p => p.name === S.sel);
        const own = sel ? list.map((c, i) => [c, i]).filter(([c]) => c.name === sel.name) : [];
        const extra = sel && !own.length ? cov.extras.find(e => e.name === sel.name || e.full === sel.name) : null;
        const info = sel ? `<b>${esc(sel.name)}</b><span class="rp-sub">${sel.days.length} дн. с коммитами · ${sel.commits} коммитов · ${sel.repos.map(r => `<a class="rp-link" href="https://github.com/${esc(r)}" target="_blank" rel="noopener">${esc(r)}</a>`).join(', ') || 'репозиториев нет, даты вручную'}</span>` : '';
        const edits = own.map(([c, i]) => `<div class="rp-ch"><input data-y="name" data-i="${i}" value="${esc(c.name)}" aria-label="Название">
            <input type="date" data-y="start" data-i="${i}" value="${c.from}" aria-label="Начало">
            <input type="date" data-y="end" data-i="${i}" value="${c.to}" aria-label="Конец">
            <button class="rp-pill" data-act="y-del" data-v="${i}">Убрать</button></div>`).join('');
        const manual = extra ? `<div class="rp-ch">${dateInputs(extra.full, extra.from, extra.to)}
            <button class="rp-pill" data-act="y-hide" data-v="${esc(extra.full)}">Убрать</button>
            ${extra.manual ? `<button class="rp-pill" data-act="y-ovx" data-v="${esc(extra.full)}">Сброс</button>` : ''}</div>` : '';
        const bar = sel ? `<div class="rp-pick"><div class="rp-pick-h">${info}</div>${edits}${manual}</div>` : '';
        const s = yearStats(d.days, geometry(S.year).days);
        const mmax = Math.max(1, ...s.months);
        const rows = list.map((c, i) => `<div class="rp-ch"><input data-y="name" data-i="${i}" value="${esc(c.name)}" aria-label="Название">
            <input type="date" data-y="start" data-i="${i}" value="${c.from}" aria-label="Начало">
            <input type="date" data-y="end" data-i="${i}" value="${c.to}" aria-label="Конец">
            <button class="rp-pill" data-act="y-del" data-v="${i}">Удалить</button>${c.dump ? '<span class="rp-tag" title="Всего 1–2 дня коммитов: возможно, это заливка, а не период работы">1–2 дня</span>' : ''}</div>`).join('');
        const failed = d.failed || [];
        const cut = d.truncated || [];
        const short = names => esc(names.slice(0, 12).map(f => f.split('/').pop()).join(', ')) + (names.length > 12 ? '…' : '');
        const warn = [
            d.partial ? 'GitHub ограничил частоту запросов — прочитана только часть репозиториев.' : '',
            failed.length ? `Не прочитано: <b>${failed.length}</b> (${short(failed)}). Нажми «Пересканировать» через пару минут.` : '',
            cut.length ? `Прочитаны не все ветки или коммиты (слишком много): ${short(cut)}.` : '',
        ].filter(Boolean).map(t => `<div class="rp-warn">${t}</div>`).join('');
        const fresh = S.drawn !== S.year;
        S.drawn = S.year;

        return `<div class="rp-toolbar">${years().map(y => `<button class="rp-pill ${y === S.year ? 'on' : ''}" data-act="y-year" data-v="${y}">${y}</button>`).join('')}
                <button class="rp-pill" data-act="y-png">Скачать PNG</button>
                <button class="rp-pill" data-act="y-auto">Собрать главы заново</button>
                <button class="rp-pill" data-act="y-refresh">Пересканировать</button></div>
            ${warn}
            <div class="rp-poster${fresh ? ' rp-anim' : ''}">${poster({ sel: S.sel, anchor: S.anchor })}</div>
            ${S.anchor
                ? `<div class="rp-hint on">Начало главы: ${nice(S.anchor)}. Нажми на последний день.<button class="rp-pill" data-act="y-cancel">Отмена</button></div>`
                : bar || '<div class="rp-hint">Нажми на проект: подсветятся его дни и откроется редактор. Два дня в календаре — новая глава.</div>'}
            <div class="rp-grid">
                <section class="rp-card rp-span2"><header class="rp-card-h">Главы года</header><div class="rp-card-b">${rows || '<div class="rp-note">Пока пусто.</div>'}</div></section>
                <section class="rp-card rp-span2"><header class="rp-card-h"><span>Все репозитории года <b class="rp-count">${cov.rows.length}</b></span></header>
                    <div class="rp-card-b">${repoTable(cov.rows)}</div></section>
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
        'y-year': v => { Object.assign(S, { year: +v, sel: null, anchor: null }); store.clearYearError(); rerender(); },
        'y-retry': () => { store.clearYearError(); rerender(); },
        'y-sel': v => { S.sel = S.sel === v ? null : v; rerender(); },
        'y-day': k => {
            if (!S.anchor) { S.anchor = k; rerender(); return; }
            const [from, to] = [S.anchor, k].sort();
            S.anchor = null;
            const list = [...chapters(), { name: 'Новая глава', from, to }];
            S.sel = 'Новая глава';
            change(list);
        },
        'y-del': v => {
            const gone = chapters()[+v];
            if (!gone) return;
            const lc = s => s.toLowerCase();
            const names = new Set([gone.name, ...(preset()?.groups.find(g => g.name === gone.name)?.repos || [])].map(lc));
            if (!chapters().some((c, i) => i !== +v && c.name === gone.name)) cover().rows.filter(r => names.has(lc(r.short))).forEach(r => hide(r.full));
            S.sel = null;
            change(chapters().filter((_, i) => i !== +v));
        },
        'y-cancel': () => { S.anchor = null; rerender(); },
        'y-hide': full => { S.sel = null; hide(full); rerender(); },
        'y-drop': full => {
            const short = full.split('/').pop().toLowerCase();
            S.sel = null;
            hide(full);
            change(chapters().filter(c => c.name.toLowerCase() !== short));
        },
        'y-auto': () => { S.sel = null; store.saveHidden(S.year, []); change(null); },
        'y-refresh': () => { S.sel = null; S.anchor = null; store.reloadYear(S.year); rerender(); },
        'y-add': async full => {
            const year = S.year;
            let r = cover().rows.find(x => x.full === full);
            if (r && !r.eFrom) { await store.loadRepo(year, full); if (S.year !== year) return; r = cover().rows.find(x => x.full === full); }
            if (!r?.eFrom) return store.toast('Коммитов за год не нашлось — впиши даты вручную', 'error');
            unhide(full);
            const spans = r.manual ? [[r.eFrom, r.eTo]] : segments(r.days);
            const list = [...chapters(), ...spans.map(([from, to]) => ({ name: full.split('/').pop(), from, to }))];
            S.sel = full.split('/').pop();
            change(list);
        },
        'y-ovx': full => { store.saveOverride(S.year, full, null); rerender(); },
        'y-png': png,
    };

    return {
        html,
        click: (act, v) => ACTIONS[act]?.(v),
        input(el) {
            if (el.dataset.y === 'ov-s' || el.dataset.y === 'ov-e') {
                // Ручной период репозитория: хранится отдельно от глав и переживает пересканирование.
                const full = el.dataset.full, isStart = el.dataset.y === 'ov-s';
                const keep = document.querySelector('.rp-scroll')?.scrollTop || 0;
                if (!el.value || el.value.startsWith(`${S.year}-`)) {
                    const cur = { ...(store.overrides(S.year)[full] || {}) };
                    if (isStart) { if (el.value) cur.from = el.value; else delete cur.from; }
                    else if (el.value) cur.to = el.value; else delete cur.to;
                    store.saveOverride(S.year, full, cur);
                }
                rerender();
                const box = document.querySelector('.rp-scroll');
                if (box) box.scrollTop = keep;
                return;
            }
            const list = chapters().map(c => ({ ...c }));
            const c = list[el.dataset.i];
            const v = el.value.trim();
            if (!c || !v || (el.dataset.y !== 'name' && !v.startsWith(`${S.year}-`))) return rerender();
            c[{ name: `name`, start: `from`, end: `to` }[el.dataset.y]] = v;
            if (el.dataset.y === 'name') S.sel = v; else { delete c.dump; c.manual = true; }
            if (c.from > c.to) [c.from, c.to] = [c.to, c.from];
            change(list);
        },
    };
}
