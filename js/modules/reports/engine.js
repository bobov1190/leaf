// ═══════════════════════════════════════════════════════════════════════════════
// reports/engine.js — pure analytics over a list of GitHub repositories.
// No DOM, no globals, no clock of its own: every function that depends on "today"
// takes `now` (ms) as an argument, so results are deterministic and testable.
// ═══════════════════════════════════════════════════════════════════════════════

export const DAY = 864e5;

// ── Formatting (Russian plural rules, same as the rest of the UI copy) ──────
export const pl = (n, f) => {
    n = Math.abs(n);
    const a = n % 10, b = n % 100;
    return f[b > 10 && b < 20 ? 2 : a > 1 && a < 5 ? 1 : a === 1 ? 0 : 2];
};
export const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M'
    : n >= 1e4 ? (n / 1e3).toFixed(1) + 'k'
    : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
export const fsize = kb => kb >= 1024 * 1024 ? (kb / 1048576).toFixed(1) + ' ГБ'
    : kb >= 1024 ? (kb / 1024).toFixed(1) + ' МБ'
    : kb + ' КБ';
export const ago = d => {
    d = Math.floor(Math.max(0, d));
    if (d < 1) return 'сегодня';
    if (d < 31) return d + ' дн. назад';
    if (d < 365) return Math.floor(d / 30.4) + ' мес. назад';
    const y = Math.floor(d / 365), m = Math.floor((d % 365) / 30.4);
    return y + ' г.' + (m ? ' ' + m + ' мес.' : '') + ' назад';
};
export const dstr = s => new Date(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const hashf = s => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 100000) / 100000;
};

/** Local calendar day as YYYY-MM-DD (avoids UTC/local off-by-one bugs). */
export const localDayKey = dt => {
    const d = dt instanceof Date ? dt : new Date(dt);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// ── Languages ───────────────────────────────────────────────────────────────
const LANG_COLORS = {
    JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', HTML: '#e34c26', CSS: '#7c5dfa', SCSS: '#c6538c',
    Java: '#b07219', Kotlin: '#A97BFF', Swift: '#F05138', Go: '#00ADD8', Rust: '#dea584', 'C++': '#f34b7d', C: '#7a7a85',
    'C#': '#4ab04a', PHP: '#8892bf', Ruby: '#cc342d', Shell: '#89e051', Dart: '#00B4AB', Vue: '#41b883',
    Jupyter: '#DA5B0B', 'Jupyter Notebook': '#DA5B0B', Lua: '#6a6ae0', PowerShell: '#5391fe', Batchfile: '#C1F12E',
    Dockerfile: '#384d54', Svelte: '#ff3e00', Other: '#5a5a64', '—': '#3a3a42',
};
export const langColor = l => LANG_COLORS[l] || '#8f8fa3';

// ── Repository status & health ──────────────────────────────────────────────
export const STATUS_ORDER = ['active', 'warm', 'cooling', 'sleeping', 'archived'];
export const STATUS_LABEL = { active: 'Активен', warm: 'Тёплый', cooling: 'Остывает', sleeping: 'Спит', archived: 'Архив' };
export const STATUS_COLOR = { active: '#3ec88c', warm: '#c8bd65', cooling: '#f0935f', sleeping: '#7c8ce0', archived: '#5a5b66' };

export const daysSince = (r, now) => Math.max(0, (now - new Date(r.pushed_at || r.created_at)) / DAY);

export const statusOf = (r, now) => {
    if (r.archived) return 'archived';
    const d = daysSince(r, now);
    return d < 30 ? 'active' : d < 180 ? 'warm' : d < 365 ? 'cooling' : 'sleeping';
};

export function health(r, now) {
    const d = daysSince(r, now);
    const checks = [
        ['Есть описание', !!(r.description && r.description.trim()), 20],
        ['Заданы темы (topics)', (r.topics || []).length > 0, 15],
        ['Указана лицензия', !!r.license, 10],
        ['Репозиторий не пустой', r.size > 0, 15],
        ['Активность за последние 180 дней', d < 180, 25],
        ['Есть homepage / сайт', !!(r.homepage && r.homepage.trim()), 5],
        ['Есть звёзды или форки', (r.stargazers_count + r.forks_count) > 0, 10],
    ];
    return { score: checks.reduce((a, c) => a + (c[1] ? c[2] : 0), 0), checks };
}
export const healthColor = s => s >= 75 ? '#3ec88c' : s >= 45 ? '#c8bd65' : '#f0935f';

/** Keeps only the fields the reports use, from either the REST payload or a cached copy. */
export function normalizeRepo(r) {
    return {
        name: r.name, full_name: r.full_name, owner: r.owner?.login || (typeof r.owner === 'string' ? r.owner : ''), description: r.description,
        html_url: r.html_url, language: r.language, stargazers_count: r.stargazers_count || 0, forks_count: r.forks_count || 0,
        open_issues_count: r.open_issues_count || 0, size: r.size || 0, private: !!r.private, fork: !!r.fork, archived: !!r.archived,
        pushed_at: r.pushed_at, created_at: r.created_at, updated_at: r.updated_at, topics: r.topics || [],
        license: r.license?.spdx_id || r.license?.name || (typeof r.license === 'string' ? r.license : null),
        homepage: r.homepage, default_branch: r.default_branch,
    };
}

// ── Collection statistics ───────────────────────────────────────────────────
export function repoStats(repos, now) {
    const o = { total: repos.length };
    o.stars = repos.reduce((a, r) => a + r.stargazers_count, 0);
    o.forks = repos.reduce((a, r) => a + r.forks_count, 0);
    o.size = repos.reduce((a, r) => a + r.size, 0);
    o.pub = repos.filter(r => !r.private).length;
    o.priv = o.total - o.pub;
    o.forked = repos.filter(r => r.fork).length;
    o.arch = repos.filter(r => r.archived).length;
    o.by = { active: 0, warm: 0, cooling: 0, sleeping: 0, archived: 0 };
    repos.forEach(r => o.by[statusOf(r, now)]++);
    const L = {}, T = {}, Y = {};
    repos.forEach(r => {
        const k = r.language || '—'; L[k] = (L[k] || 0) + 1;
        (r.topics || []).forEach(t => { T[t] = (T[t] || 0) + 1; });
        const y = new Date(r.created_at).getFullYear(); Y[y] = (Y[y] || 0) + 1;
    });
    o.langs = Object.entries(L).sort((a, b) => b[1] - a[1]);
    o.topics = Object.entries(T).sort((a, b) => b[1] - a[1]);
    o.years = Y;
    o.new30 = repos.filter(r => (now - new Date(r.created_at)) / DAY < 30).length;
    o.avgHealth = repos.length ? Math.round(repos.reduce((a, r) => a + health(r, now).score, 0) / repos.length) : 0;
    return o;
}

export function cleanGroups(repos, now) {
    return [
        { id: 'sleeping', t: 'Спят больше года', d: 'Нет пушей 365+ дней. Кандидаты на архив.', ic: 'moon', list: repos.filter(r => !r.archived && daysSince(r, now) >= 365) },
        { id: 'empty', t: 'Пустые репозитории', d: 'Размер 0 — внутри ничего нет.', ic: 'box', list: repos.filter(r => !r.archived && r.size === 0) },
        { id: 'nodesc', t: 'Без описания', d: 'Свои проекты без описания — через месяц сам не вспомнишь, что это.', ic: 'code', list: repos.filter(r => !r.archived && !r.fork && !(r.description && r.description.trim())) },
        { id: 'forks', t: 'Забытые форки', d: 'Форк без звёзд и без активности 180+ дней.', ic: 'fork', list: repos.filter(r => r.fork && !r.archived && r.stargazers_count === 0 && daysSince(r, now) >= 180) },
        { id: 'archived', t: 'Уже в архиве', d: 'Можно удалить совсем или оставить как есть.', ic: 'archive', list: repos.filter(r => r.archived) },
    ];
}

// ── Filtering & sorting of the repository table ─────────────────────────────
export const FILTERS = [
    ['all', 'Все', () => true],
    ['pub', 'Публичные', r => !r.private],
    ['priv', 'Приватные', r => r.private],
    ['own', 'Свои', r => !r.fork],
    ['fork', 'Форки', r => r.fork],
    ['active', 'Активные', (r, now) => statusOf(r, now) === 'active'],
    ['warm', 'Тёплые', (r, now) => statusOf(r, now) === 'warm'],
    ['cooling', 'Остывают', (r, now) => statusOf(r, now) === 'cooling'],
    ['sleeping', 'Спящие', (r, now) => statusOf(r, now) === 'sleeping'],
    ['archived', 'Архив', r => r.archived],
    ['nodesc', 'Без описания', r => !(r.description || '').trim()],
];

export function filterRepos(repos, { flt = 'all', lang = '', q = '', sort = { k: 'pushed_at', d: -1 } } = {}, now) {
    const f = FILTERS.find(x => x[0] === flt) || FILTERS[0];
    const needle = q.trim().toLowerCase();
    let list = repos.filter(r => f[2](r, now));
    if (lang) list = list.filter(r => (r.language || '—') === lang);
    if (needle) {
        list = list.filter(r => (r.name + ' ' + (r.description || '') + ' ' + (r.language || '') + ' ' + (r.topics || []).join(' '))
            .toLowerCase().includes(needle));
    }
    const { k, d } = sort;
    return list.sort((a, b) => {
        if (k === 'name') return d * a.name.localeCompare(b.name);
        if (k === 'language') return d * (a.language || '~').localeCompare(b.language || '~');
        let x, y;
        if (k === 'health') { x = health(a, now).score; y = health(b, now).score; }
        else if (k === 'pushed_at' || k === 'created_at') { x = new Date(a[k]); y = new Date(b[k]); }
        else { x = a[k]; y = b[k]; }
        return d * (x > y ? 1 : x < y ? -1 : 0);
    });
}

// ── Deep scan data (real commits) ───────────────────────────────────────────
// deep = { at, v:2, repos:{ full_name: number | [[weekTs, d0..d6], …] }, days:{ 'YYYY-MM-DD': n }, hours: 7×24 }

export function deepDayMap(deep) {
    if (!deep) return null;
    if (deep.days) return deep.days;
    // caches written by the old v1 scan only had per-week arrays
    const out = {};
    for (const k in deep.repos) {
        const val = deep.repos[k];
        if (!Array.isArray(val)) continue;
        for (const w of val) {
            for (let i = 0; i < 7; i++) {
                const cnt = w[i + 1] || 0;
                if (cnt > 0) {
                    const dk = localDayKey(new Date(w[0] * 1000 + i * DAY + 12 * 3600 * 1000));
                    out[dk] = (out[dk] || 0) + cnt;
                }
            }
        }
    }
    return out;
}

export function deepPerRepo(deep) {
    if (!deep) return [];
    return Object.entries(deep.repos).map(([k, v]) => {
        const total = typeof v === 'number' ? v : Array.isArray(v) ? v.reduce((a, w) => a + w.slice(1).reduce((x, y) => x + y, 0), 0) : 0;
        return { k, total };
    }).filter(x => x.total > 0).sort((a, b) => b.total - a.total);
}

// ── Activity heatmap, hour grid, weekly bars ────────────────────────────────

export function heatmap({ repos, deep, weeks, now }) {
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const start = new Date(today); start.setDate(start.getDate() - start.getDay() - (weeks - 1) * 7);
    const dayMap = deepDayMap(deep);
    const pushMap = {};
    if (!dayMap) for (const r of repos) { const k = localDayKey(r.pushed_at); pushMap[k] = (pushMap[k] || 0) + 1; }

    const cells = [];
    let max = 1, total = 0;
    for (let w = 0; w < weeks; w++) for (let d = 0; d < 7; d++) {
        const dt = new Date(start); dt.setDate(start.getDate() + w * 7 + d);
        if (dt > today) { cells.push(null); continue; }
        const key = localDayKey(dt);
        const v = dayMap ? (dayMap[key] || 0) : (pushMap[key] || 0);
        cells.push({ dt, key, v });
        if (v > max) max = v;
        total += v;
    }

    const real = cells.filter(Boolean);
    let best = 0, run = 0, act = 0, peak = null, cur = 0;
    for (const c of real) {
        if (c.v > 0) { run++; act++; if (run > best) best = run; } else run = 0;
        if (!peak || c.v > peak.v) peak = c;
    }
    let ix = real.length - 1;
    if (ix >= 0 && real[ix].v === 0) ix--;      // today may still be empty
    while (ix >= 0 && real[ix].v > 0) { cur++; ix--; }

    const months = [];
    for (let w = 0; w < weeks; w++) {
        const dt = new Date(start); dt.setDate(start.getDate() + w * 7);
        if (w === 0 || dt.getDate() <= 7) months.push({ col: w + 1, label: dt.toLocaleDateString('ru-RU', { month: 'short' }) });
    }
    return { cells, weeks, max, total, agg: !!dayMap, months, streak: { cur, best, act, peak } };
}

export function hourGrid(repos, deep) {
    const real = !!(deep && Array.isArray(deep.hours) && deep.hours.some(r => r.some(v => v > 0)));
    const grid = real ? deep.hours : Array.from({ length: 7 }, () => Array(24).fill(0));
    if (!real) for (const r of repos) { const d = new Date(r.pushed_at); grid[(d.getDay() + 6) % 7][d.getHours()]++; }
    let max = 1;
    grid.forEach(row => row.forEach(v => { if (v > max) max = v; }));
    return { grid, real, max };
}

export function weeklySums(deep, now, weeks = 52) {
    const dayMap = deepDayMap(deep);
    if (!dayMap) return null;
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const start = new Date(today); start.setDate(start.getDate() - start.getDay() - (weeks - 1) * 7);
    const out = [];
    for (let w = 0; w < weeks; w++) {
        const ws = new Date(start); ws.setDate(start.getDate() + w * 7);
        let sum = 0;
        for (let d = 0; d < 7; d++) {
            const dt = new Date(ws); dt.setDate(ws.getDate() + d);
            if (dt <= today) sum += dayMap[localDayKey(dt)] || 0;
        }
        out.push({ start: ws, v: sum });
    }
    return out;
}

/** Plain-language findings. `parts` hold strings and {b} segments, so the view can escape everything. */
export function buildInsights(repos, s, now) {
    const out = [];
    const lang = s.langs.find(l => l[0] !== '—');
    if (lang) out.push({ tone: 'info', icon: 'code', parts: ['Главный язык — ', { b: lang[0] }, `: ${lang[1]} ${pl(lang[1], ['репозиторий', 'репозитория', 'репозиториев'])} (${Math.round(lang[1] / s.total * 100)}%).`] });
    const sleepPct = s.total ? Math.round(s.by.sleeping / s.total * 100) : 0;
    out.push({ tone: sleepPct > 40 ? 'warn' : 'good', icon: 'moon', parts: [{ b: String(s.by.sleeping) }, ` из ${s.total} репозиториев не трогали больше года (${sleepPct}%). ${sleepPct > 40 ? 'Самое время разобрать их во вкладке «Уборка».' : 'Неплохо держишь порядок.'}`] });
    const nd = repos.filter(r => !r.fork && !(r.description || '').trim()).length;
    if (nd) out.push({ tone: 'warn', icon: 'spark', parts: ['У ', { b: String(nd) }, ' своих репозиториев нет описания — по ним сложно понять, что внутри.'] });
    out.push(s.by.active
        ? { tone: 'good', icon: 'bolt', parts: ['За последние 30 дней ты работал в ', { b: String(s.by.active) }, ' ' + pl(s.by.active, ['репозитории', 'репозиториях', 'репозиториях']) + '.'] }
        : { tone: 'good', icon: 'bolt', parts: ['За последний месяц пушей не было — вернись в ритм!'] });
    const emp = repos.filter(r => r.size === 0).length;
    if (emp) out.push({ tone: 'warn', icon: 'box', parts: [{ b: String(emp) }, ` ${pl(emp, ['пустой репозиторий', 'пустых репозитория', 'пустых репозиториев'])} — можно удалить без потерь.`] });
    const top = [...repos].sort((a, b) => b.stargazers_count - a.stargazers_count)[0];
    if (top && top.stargazers_count > 0) out.push({ tone: 'good', icon: 'star', parts: ['Самый популярный — ', { b: top.name }, ` (★ ${top.stargazers_count}).`] });
    return out;
}

// ── Exports & scripts ───────────────────────────────────────────────────────

/** Shell script for the selected repositories. Leaf never deletes anything itself. */
export function script(kind, names, now) {
    if (kind === 'clone') return names.map(n => `git clone https://github.com/${n}.git`).join('\n');
    const head = `# Leaf Reports · ${new Date(now).toLocaleString('ru-RU')}\n# Нужен GitHub CLI: https://cli.github.com  (gh auth login)\n`
        + (kind === 'delete' ? '# Для удаления: gh auth refresh -h github.com -s delete_repo\n# ВНИМАНИЕ: удаление необратимо!\n' : '');
    return head + names.map(n => kind === 'delete' ? `gh repo delete ${n} --yes` : `gh repo archive ${n} --yes`).join('\n');
}

export function reposCsv(repos, now) {
    const rows = [['name', 'private', 'fork', 'archived', 'language', 'stars', 'forks', 'size_kb', 'created', 'pushed', 'status', 'health']]
        .concat(repos.map(r => [r.full_name, r.private, r.fork, r.archived, r.language || '', r.stargazers_count, r.forks_count, r.size, r.created_at, r.pushed_at, statusOf(r, now), health(r, now).score]));
    return '\ufeff' + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
}

// ── Demo data (deterministic, so the empty state can still show something) ──
export function makeDemo(now) {
    let seed = 42;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const pick = a => a[Math.floor(rnd() * a.length)];
    const base = ['dnn-designer', 'portfolio', 'telegram-bot', 'dotfiles', 'todo-app', 'weather-widget', 'landing-page', 'shop-api', 'chat-server', 'pixel-art', 'ml-playground', 'notes-cli', 'budget-tracker', 'react-sandbox', 'vue-admin', 'algo-practice', 'parser-lab', 'game-jam', 'snake-game', 'tetris-js', 'css-tricks', 'blog-engine', 'auth-service', 'docker-lab', 'crypto-watch', 'image-resizer', 'file-sync', 'markdown-editor', 'kanban-board', 'quiz-maker', 'habit-tracker', 'url-shortener', 'music-player', 'dashboard-kit', 'resume-site', 'flask-api', 'django-shop', 'express-starter', 'rust-learn', 'go-microservice'];
    const langs = ['JavaScript', 'JavaScript', 'JavaScript', 'TypeScript', 'TypeScript', 'Python', 'Python', 'Python', 'HTML', 'HTML', 'CSS', 'Java', 'Kotlin', 'C#', 'Go', 'Rust', 'Shell', 'PHP', 'C++', 'Dart', null];
    const tops = ['react', 'nodejs', 'api', 'bot', 'cli', 'ui', 'learning', 'pet-project', 'vue', 'tailwind', 'docker', 'telegram', 'game', 'ml', 'dashboard', 'css'];
    const descs = ['Мой экспериментальный проект', 'Простое приложение для практики', 'Админ-панель с графиками', 'Бот для автоматизации рутины', 'Учебный проект', 'Небольшая утилита командной строки', 'Лендинг для клиента', 'REST API с авторизацией', null, null, null];
    const repos = [];
    for (let i = 0; i < 116; i++) {
        const b = base[i % base.length] + (i >= base.length ? '-' + (Math.floor(i / base.length) + 1) : '');
        const age = Math.floor(rnd() * rnd() * 1500) + 3;
        const created = now - (age + Math.floor(rnd() * 500)) * DAY;
        const hot = rnd() < 0.22;
        const push = hot ? now - Math.floor(rnd() * 60) * DAY - Math.floor(rnd() * DAY) : Math.max(created, now - age * DAY * rnd() - Math.floor(rnd() * 30) * DAY);
        const lang = pick(langs);
        const topics = rnd() < .4 ? [pick(tops), pick(tops)].filter((v, k, a) => a.indexOf(v) === k) : [];
        const st = rnd() < .06 ? Math.floor(rnd() * 60) : 0;
        repos.push({
            name: b, full_name: 'demo-dev/' + b, owner: 'demo-dev', description: pick(descs), html_url: 'https://github.com/demo-dev/' + b,
            language: lang, stargazers_count: st, forks_count: st > 10 ? Math.floor(st / 5) : 0, open_issues_count: rnd() < .15 ? Math.floor(rnd() * 6) : 0,
            size: rnd() < .07 ? 0 : Math.floor(rnd() * rnd() * 40000) + 12, private: rnd() < .25, fork: rnd() < .18, archived: rnd() < .05,
            pushed_at: new Date(push).toISOString(), created_at: new Date(created).toISOString(), updated_at: new Date(push).toISOString(),
            topics, license: rnd() < .3 ? 'MIT' : null, homepage: rnd() < .1 ? 'https://example.com' : null, default_branch: 'main',
        });
    }
    return {
        login: 'demo-dev',
        profile: { login: 'demo-dev', name: 'Demo Developer', avatar: null, followers: 38, following: 21, created_at: new Date(now - 1700 * DAY).toISOString(), bio: 'Демо-режим', html_url: '#' },
        repos,
    };
}
