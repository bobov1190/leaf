// ═══════════════════════════════════════════════════════════════════════════════
// reports/view.js — the Reports overlay: rendering and DOM handlers.
// Talks to the data layer only through the `store` it is given.
// ═══════════════════════════════════════════════════════════════════════════════

import * as E from './engine.js';
import { createYear } from './year.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

const TABS = [['overview', 'Обзор'], ['repos', 'Репозитории'], ['activity', 'Активность'], ['clean', 'Уборка'], ['year', 'Итоги года']];
const MAX_ROWS = 200;
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const SHELL = `
<div class="rp-top">
  <div class="rp-brand">
    <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" stroke-width="1.8" stroke-linecap="round"/></svg>
    Reports
  </div>
  <div class="rp-tabs">${TABS.map(([id, t]) => `<button class="rp-tab" data-act="tab" data-v="${id}">${t}</button>`).join('')}</div>
  <div class="rp-right">
    <span class="rp-meta" id="rp-meta"></span>
    <button class="rp-ib" data-act="refresh" title="Обновить">
      <svg width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M4 4v5h.58m15.36 2A8 8 0 004.58 9m0 0H9m11 11v-5h-.58m0 0a8 8 0 01-15.36-2m15.36 2H15" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <button class="rp-ib" data-act="close" title="Закрыть (Esc)">
      <svg width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12" stroke-width="2" stroke-linecap="round"/></svg>
    </button>
  </div>
</div>
<div class="rp-body" id="rp-body"></div>`;

export function createView(store) {
    const S = { tab: 'overview', flt: 'all', lang: '', q: '', sort: { k: 'pushed_at', d: -1 }, picked: new Set() };
    let root = null;
    let wired = false;

    const isOpen = () => !!root && root.classList.contains('open');
    const now = () => store.now();

    // ── Small building blocks ──────────────────────────────────────────────
    const tile = (label, value, tone = '', sub = '') =>
        `<div class="rp-tile ${tone}"><div class="rp-tile-v">${value}</div><div class="rp-tile-l">${esc(label)}</div>${sub ? `<div class="rp-tile-s">${esc(sub)}</div>` : ''}</div>`;

    const card = (title, body, extra = '') =>
        `<section class="rp-card ${extra}"><header class="rp-card-h">${esc(title)}</header><div class="rp-card-b">${body}</div></section>`;

    const bar = (parts, total) => `<div class="rp-seg">${parts.filter(p => p.n > 0)
        .map(p => `<i style="width:${(p.n / total * 100).toFixed(2)}%;background:${p.c}" title="${esc(p.t)}: ${p.n}"></i>`).join('')}</div>`;

    const partsHtml = parts => parts.map(p => typeof p === 'string' ? esc(p) : `<b>${esc(p.b)}</b>`).join('');

    const repoLink = r => `<a class="rp-link" href="${esc(r.html_url)}" target="_blank" rel="noopener">${esc(r.name)}</a>`;

    // ── Overview ───────────────────────────────────────────────────────────
    function overview() {
        const { repos, profile, deep, demo } = store.state;
        const t = now();
        const s = E.repoStats(repos, t);
        const hm = E.heatmap({ repos, deep, weeks: 26, now: t });
        const maxLang = s.langs[0]?.[1] || 1;

        const tiles = `<div class="rp-tiles">
            ${tile('Репозиториев', E.fmt(s.total), '', `${s.pub} публичных · ${s.priv} приватных`)}
            ${tile('Звёзд', E.fmt(s.stars), 'amber', `${E.fmt(s.forks)} форков`)}
            ${tile('Активных за 30 дней', s.by.active, 'green', `${s.new30} новых`)}
            ${tile('Средний health', s.avgHealth + '%', s.avgHealth >= 60 ? 'green' : 'amber', E.fsize(s.size))}
        </div>`;

        const status = card('Состояние репозиториев',
            bar(E.STATUS_ORDER.map(k => ({ n: s.by[k], c: E.STATUS_COLOR[k], t: E.STATUS_LABEL[k] })), s.total || 1)
            + `<div class="rp-legend">${E.STATUS_ORDER.map(k => `<span><i style="background:${E.STATUS_COLOR[k]}"></i>${E.STATUS_LABEL[k]} <b>${s.by[k]}</b></span>`).join('')}</div>`);

        const langs = card('Языки', s.langs.slice(0, 8).map(([l, n]) =>
            `<div class="rp-row"><span class="rp-row-n"><i style="background:${E.langColor(l)}"></i>${esc(l)}</span>
             <span class="rp-meter"><i style="width:${n / maxLang * 100}%;background:${E.langColor(l)}"></i></span><b>${n}</b></div>`).join(''));

        const insights = card('Что видно', E.buildInsights(repos, s, t).map(i =>
            `<div class="rp-insight ${i.tone}"><span class="rp-dot"></span><div>${partsHtml(i.parts)}</div></div>`).join(''));

        const activity = card(hm.agg ? 'Коммиты за полгода' : 'Пуши за полгода', heatmapHtml(hm)
            + `<div class="rp-streaks">
                <span>Серия: <b>${hm.streak.cur}</b> ${E.pl(hm.streak.cur, ['день', 'дня', 'дней'])}</span>
                <span>Рекорд: <b>${hm.streak.best}</b></span>
                <span>Активных дней: <b>${hm.streak.act}</b></span></div>`, 'rp-span2');

        const who = profile ? `<div class="rp-who">${profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : '<div class="rp-avatar-ph"></div>'}
            <div><div class="rp-who-n">${esc(profile.name || profile.login)}</div><div class="rp-who-s">@${esc(profile.login)} · ${profile.followers ?? 0} подписчиков</div></div>
            ${demo ? '<span class="rp-badge">демо-данные</span>' : ''}</div>` : '';

        return who + tiles + `<div class="rp-grid">${status}${langs}${insights}${activity}</div>`;
    }

    function heatmapHtml(hm) {
        const lvl = v => v <= 0 ? 0 : Math.min(4, Math.ceil(v / hm.max * 4));
        const months = hm.months.map(m => `<span style="grid-column:${m.col}">${esc(m.label)}</span>`).join('');
        const cells = hm.cells.map(c => c
            ? `<i class="l${lvl(c.v)}" title="${esc(E.dstr(c.dt))}: ${c.v}"></i>` : '<i class="x"></i>').join('');
        return `<div class="rp-heat-wrap"><div class="rp-heat-months" style="grid-template-columns:repeat(${hm.weeks},1fr)">${months}</div>
            <div class="rp-heat" style="grid-template-columns:repeat(${hm.weeks},1fr)">${cells}</div></div>`;
    }

    // ── Repositories ───────────────────────────────────────────────────────
    function repos() {
        const { repos: all } = store.state;
        const langs = E.repoStats(all, now()).langs;
        return `<div class="rp-toolbar">
            <input class="rp-search" id="rp-q" placeholder="Поиск по названию, описанию, теме…" value="${esc(S.q)}">
            <select class="rp-select" id="rp-lang"><option value="">Все языки</option>${langs.map(([l, n]) =>
                `<option value="${esc(l)}" ${S.lang === l ? 'selected' : ''}>${esc(l)} (${n})</option>`).join('')}</select>
            <button class="rp-pill" data-act="csv">Экспорт CSV</button>
        </div>
        <div class="rp-filters">${E.FILTERS.map(f => `<button class="rp-pill ${S.flt === f[0] ? 'on' : ''}" data-act="flt" data-v="${f[0]}">${f[1]}</button>`).join('')}</div>
        <div class="rp-card"><div id="rp-table"></div></div>`;
    }

    function tableHtml() {
        const t = now();
        const list = E.filterRepos(store.state.repos, S, t);
        const th = (k, label) => `<th data-act="sort" data-v="${k}" class="${S.sort.k === k ? 'sorted' : ''}">${label}${S.sort.k === k ? (S.sort.d > 0 ? ' ↑' : ' ↓') : ''}</th>`;
        const rows = list.slice(0, MAX_ROWS).map(r => {
            const st = E.statusOf(r, t), h = E.health(r, t).score;
            return `<tr>
                <td><div class="rp-name">${repoLink(r)}${r.private ? '<span class="rp-tag">private</span>' : ''}${r.fork ? '<span class="rp-tag">fork</span>' : ''}</div>
                    <div class="rp-desc">${esc(r.description || '—')}</div></td>
                <td><span class="rp-lang"><i style="background:${E.langColor(r.language || '—')}"></i>${esc(r.language || '—')}</span></td>
                <td>${r.stargazers_count}</td>
                <td>${E.fsize(r.size)}</td>
                <td><span class="rp-st" style="--c:${E.STATUS_COLOR[st]}">${E.STATUS_LABEL[st]}</span><div class="rp-sub">${esc(E.ago(E.daysSince(r, t)))}</div></td>
                <td><span class="rp-health" style="--c:${E.healthColor(h)}">${h}</span></td>
            </tr>`;
        }).join('');
        return `<table class="rp-table"><thead><tr>${th('name', 'Название')}${th('language', 'Язык')}${th('stargazers_count', '★')}${th('size', 'Размер')}${th('pushed_at', 'Активность')}${th('health', 'Health')}</tr></thead>
            <tbody>${rows || '<tr><td colspan="6" class="rp-empty">Ничего не найдено</td></tr>'}</tbody></table>
            <div class="rp-foot">${list.length > MAX_ROWS ? `Показано ${MAX_ROWS} из ${list.length}` : `${list.length} ${E.pl(list.length, ['репозиторий', 'репозитория', 'репозиториев'])}`}</div>`;
    }

    // ── Activity ───────────────────────────────────────────────────────────
    function activity() {
        const { repos: all, deep, demo, scan } = store.state;
        const t = now();
        const hm = E.heatmap({ repos: all, deep, weeks: 52, now: t });
        const hg = E.hourGrid(all, deep);
        const weeks = E.weeklySums(deep, t);
        const top = E.deepPerRepo(deep).slice(0, 10);

        const scanBox = demo ? '<div class="rp-note">В демо-режиме сканирования нет. Добавь токен или открой репозиторий.</div>'
            : `<div class="rp-scan">
                <div><b>${deep ? 'Реальные коммиты' : 'Пока только даты последних пушей'}</b>
                <div class="rp-sub">${deep ? `Сканировано ${esc(E.ago((t - deep.at) / E.DAY))}` : 'Сканирование читает статистику коммитов по каждому своему репозиторию за год.'}</div></div>
                ${scan ? `<div class="rp-prog"><i style="width:${scan.total ? scan.done / scan.total * 100 : 5}%"></i><span>${scan.done}/${scan.total || '…'}</span></div>`
                    : `<button class="rp-pill on" data-act="scan">${deep ? 'Обновить' : 'Сканировать'}</button>`}</div>`;

        const hours = `<div class="rp-hours">${hg.grid.map((row, d) => `<div class="rp-hrow"><span>${WEEKDAYS[d]}</span>${row.map((v, h) =>
            `<i class="l${v <= 0 ? 0 : Math.min(4, Math.ceil(v / hg.max * 4))}" title="${WEEKDAYS[d]} ${h}:00 — ${v}"></i>`).join('')}</div>`).join('')}</div>`;

        const wmax = weeks ? Math.max(1, ...weeks.map(w => w.v)) : 1;
        const weekly = weeks ? `<div class="rp-bars">${weeks.map(w =>
            `<i style="height:${Math.max(2, w.v / wmax * 100)}%" title="${esc(E.dstr(w.start))}: ${w.v}"></i>`).join('')}</div>` : '<div class="rp-note">Появится после сканирования.</div>';

        const tops = top.length ? top.map(x => `<div class="rp-row"><span class="rp-row-n">${esc(x.k.split('/').pop())}</span>
            <span class="rp-meter"><i style="width:${x.total / top[0].total * 100}%"></i></span><b>${x.total}</b></div>`).join('')
            : '<div class="rp-note">Появится после сканирования.</div>';

        return scanBox + `<div class="rp-grid">
            ${card(hm.agg ? `Коммиты за год: ${hm.total}` : 'Пуши за год', heatmapHtml(hm), 'rp-span2')}
            ${card(hg.real ? 'Когда ты коммитишь' : 'Время последних пушей', hours)}
            ${card('Коммиты по неделям', weekly)}
            ${card('Самые живые репозитории', tops, 'rp-span2')}
        </div>`;
    }

    // ── Cleanup ────────────────────────────────────────────────────────────
    function clean() {
        const groups = E.cleanGroups(store.state.repos, now());
        const picked = S.picked.size;
        const groupsHtml = groups.map(g => `<section class="rp-card"><header class="rp-card-h">
            <span>${esc(g.t)} <b class="rp-count">${g.list.length}</b></span>
            ${g.list.length ? `<button class="rp-pill" data-act="pick-all" data-v="${g.id}">Выбрать все</button>` : ''}</header>
            <div class="rp-card-b"><div class="rp-sub" style="margin-bottom:8px">${esc(g.d)}</div>
            ${g.list.length ? g.list.slice(0, 40).map(r => `<label class="rp-check"><input type="checkbox" data-act="pick" data-v="${esc(r.full_name)}" ${S.picked.has(r.full_name) ? 'checked' : ''}>
                <span>${esc(r.name)}</span><span class="rp-sub">${esc(E.ago(E.daysSince(r, now())))}</span></label>`).join('')
                + (g.list.length > 40 ? `<div class="rp-sub">…и ещё ${g.list.length - 40}</div>` : '')
                : '<div class="rp-note">Всё чисто</div>'}</div></section>`).join('');
        return `<div class="rp-actionbar"><span>Выбрано: <b>${picked}</b></span>
            <button class="rp-pill" data-act="script" data-v="clone" ${picked ? '' : 'disabled'}>Скрипт: clone</button>
            <button class="rp-pill" data-act="script" data-v="archive" ${picked ? '' : 'disabled'}>Скрипт: archive</button>
            <button class="rp-pill danger" data-act="script" data-v="delete" ${picked ? '' : 'disabled'}>Скрипт: delete</button>
            <span class="rp-sub">Leaf ничего не удаляет сам — скрипт копируется в буфер, запускаешь его сам.</span></div>
            <div class="rp-grid">${groupsHtml}</div>`;
    }

    // ── Render ─────────────────────────────────────────────────────────────
    const yr = createYear(store, () => render());
    const VIEWS = { overview, repos, activity, clean, year: () => yr.html() };

    function render() {
        if (!isOpen()) return;
        const { status, error, at, demo } = store.state;
        root.querySelectorAll('.rp-tab').forEach(b => b.classList.toggle('active', b.dataset.v === S.tab));
        $('rp-meta').textContent = demo ? 'демо' : at ? `обновлено ${E.ago((now() - at) / E.DAY)}` : '';
        const body = $('rp-body');
        if (status === 'loading') { body.innerHTML = '<div class="rp-state"><div class="spinner"></div>Загружаю репозитории…</div>'; return; }
        if (status === 'error') { body.innerHTML = `<div class="rp-state">${esc(error)}<button class="rp-pill on" data-act="refresh">Повторить</button></div>`; return; }
        const top = body.scrollTop;
        body.innerHTML = `<div class="rp-view">${VIEWS[S.tab]()}</div>`;
        body.scrollTop = top;
        if (S.tab === 'repos') renderTable();
    }

    function renderTable() {
        const el = $('rp-table');
        if (el) el.innerHTML = tableHtml();
    }

    // ── Open / close / events ──────────────────────────────────────────────
    const ensureRoot = () => {
        if (root) return;
        root = document.createElement('div');
        root.id = 'reportsOverlay';
        root.innerHTML = SHELL;
        document.body.appendChild(root);
        wire();
    };

    async function open() {
        ensureRoot();
        root.classList.add('open');
        $('reportsBtn')?.classList.add('rp-open');
        render();
        await store.load();
    }

    const close = () => {
        root?.classList.remove('open');
        $('reportsBtn')?.classList.remove('rp-open');
    };

    const copy = async text => {
        try { await navigator.clipboard.writeText(text); store.toast('Скопировано в буфер', 'success'); }
        catch { store.toast('Не удалось скопировать', 'error'); }
    };

    const download = (name, text, type) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    const ACTIONS = {
        tab: v => { S.tab = v; render(); $('rp-body').scrollTop = 0; },
        close,
        refresh: () => store.load(true),
        scan: () => store.scan(),
        flt: v => { S.flt = v; render(); },
        sort: v => { S.sort = { k: v, d: S.sort.k === v ? -S.sort.d : (v === 'name' || v === 'language' ? 1 : -1) }; render(); },
        csv: () => download('repos.csv', E.reposCsv(E.filterRepos(store.state.repos, S, now()), now()), 'text/csv;charset=utf-8'),
        pick: (v, el) => { el.checked ? S.picked.add(v) : S.picked.delete(v); render(); },
        'pick-all': v => {
            const g = E.cleanGroups(store.state.repos, now()).find(x => x.id === v);
            g?.list.forEach(r => S.picked.add(r.full_name));
            render();
        },
        script: v => copy(E.script(v, [...S.picked], now())),
    };

    function wire() {
        if (wired) return;
        wired = true;
        root.addEventListener('click', e => {
            const el = e.target.closest('[data-act]');
            if (!el || el.disabled || el.tagName === 'TH' && e.target.closest('a')) return;
            if (el.tagName === 'INPUT') return;
            if (el.dataset.act.startsWith('y-')) yr.click(el.dataset.act, el.dataset.v);
            else ACTIONS[el.dataset.act]?.(el.dataset.v, el);
        });
        root.addEventListener('change', e => {
            const el = e.target;
            if (el.dataset.y) yr.input(el);
            else if (el.matches('input[data-act="pick"]')) ACTIONS.pick(el.dataset.v, el);
            else if (el.id === 'rp-lang') { S.lang = el.value; renderTable(); }
        });
        root.addEventListener('input', e => {
            if (e.target.id === 'rp-q') { S.q = e.target.value; renderTable(); }
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) close(); });
    }

    store.subscribe(() => { if (isOpen()) render(); });

    return { open, close };
}
