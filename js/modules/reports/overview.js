// reports/overview.js — вкладка «Обзор»: всё на одном экране.
import * as E from './engine.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LANGS = 6, RECENT = 6, INSIGHTS = 4;

export function overviewHtml({ repos, profile, deep, demo }, t, heatmapHtml) {
    const s = E.repoStats(repos, t);
    const hm = E.heatmap({ repos, deep, weeks: 26, now: t });
    const total = s.total || 1;
    const pct = n => Math.round(n / total * 100);

    const tile = (label, value, tone, sub) =>
        `<div class="rp-tile ${tone}"><div class="rp-tile-v">${value}</div><div class="rp-tile-l">${label}</div><div class="rp-tile-s">${sub}</div></div>`;
    const card = (title, body, cls = '') =>
        `<section class="rp-card ${cls}"><header class="rp-card-h">${title}</header><div class="rp-card-b">${body}</div></section>`;
    const row = (go, color, name, n, max, note = '') => {
        const tag = go ? 'button' : 'div';
        return `<${tag} class="rp-row rp-ov-row"${go ? ` data-act="go" data-v="${esc(go)}"` : ''}><span class="rp-row-n"><i style="background:${color}"></i>${esc(name)}</span>
            <span class="rp-meter"><i style="width:${n / max * 100}%;background:${color}"></i></span><b>${n}</b><small>${note}</small></${tag}>`;
    };

    const who = profile ? `<div class="rp-who">${profile.avatar ? `<img src="${esc(profile.avatar)}" alt="">` : '<div class="rp-avatar-ph"></div>'}
        <div><div class="rp-who-n">${esc(profile.name || profile.login)}</div><div class="rp-who-s">@${esc(profile.login)} · ${profile.followers ?? 0} подписчиков</div>
        ${demo ? '<span class="rp-badge">демо-данные</span>' : ''}</div></div>` : '<div></div>';

    const head = `<div class="rp-ov-head">${who}
        ${tile('Репозиториев', E.fmt(s.total), '', `${s.pub} публ. · ${s.priv} прив.`)}
        ${tile('Активных за 30 дней', s.by.active, 'green', `${pct(s.by.active)}% от всех`)}
        ${tile('Создано за 30 дней', s.new30, '', `${s.forked} форков среди всех`)}
        ${tile('Звёзд', E.fmt(s.stars), 'amber', `тебя форкнули: ${E.fmt(s.forks)}`)}
        ${tile('Средний health', s.avgHealth + '%', s.avgHealth >= 60 ? 'green' : 'amber', `объём ${E.fsize(s.size)}`)}
    </div>`;

    const status = card('Состояние',
        E.STATUS_ORDER.map(k => row(`flt:${k}`, E.STATUS_COLOR[k], E.STATUS_LABEL[k], s.by[k], total, pct(s.by[k]) + '%')).join(''));

    const top = s.langs.slice(0, LANGS);
    const rest = s.langs.slice(LANGS).reduce((a, [, n]) => a + n, 0);
    const maxLang = Math.max(1, top[0]?.[1] || 0, rest);
    const langs = card('Языки',
        top.map(([l, n]) => row(`lang:${l}`, E.langColor(l), l === '—' ? 'Не определён' : l, n, maxLang, pct(n) + '%')).join('')
        + (rest ? row('', E.langColor('Other'), `Ещё ${s.langs.length - LANGS}`, rest, maxLang, pct(rest) + '%') : ''));

    // Из чего складывается health: у скольких репозиториев не выполнен каждый пункт.
    const missing = {};
    repos.forEach(r => E.health(r, t).checks.forEach(([name, ok]) => { if (!ok) missing[name] = (missing[name] || 0) + 1; }));
    const names = {
        'Есть описание': 'Нет описания', 'Заданы темы (topics)': 'Нет тем (topics)', 'Указана лицензия': 'Нет лицензии',
        'Репозиторий не пустой': 'Пустые', 'Активность за последние 180 дней': 'Тишина 180+ дней',
        'Есть homepage / сайт': 'Нет ссылки на сайт', 'Есть звёзды или форки': 'Без звёзд и форков',
    };
    const gaps = card('Что тянет health вниз', Object.entries(missing).sort((a, b) => b[1] - a[1]).slice(0, 7)
        .map(([k, n]) => row('', '#f0935f', names[k] || k, n, total, pct(n) + '%')).join('') || '<div class="rp-note">Всё заполнено.</div>');

    const years = Object.entries(s.years).sort().slice(-5).map(([y, n]) => `<span>${y}: <b>${n}</b></span>`).join('');
    const foot = hm.agg
        ? `<span>Серия: <b>${hm.streak.cur}</b></span><span>Рекорд: <b>${hm.streak.best}</b></span><span>Активных дней: <b>${hm.streak.act}</b></span>`
        : '<span>Только даты последних пушей.</span><button class="rp-ov-link" data-act="tab" data-v="activity">Сканировать коммиты</button>';
    const activity = card(hm.agg ? 'Коммиты за полгода' : 'Пуши за полгода',
        `${heatmapHtml(hm)}<div class="rp-streaks">${foot}</div><div class="rp-streaks"><span>Создано по годам</span>${years}</div>`, 'rp-ov-wide');

    const recent = card('Последние пуши', [...repos].sort((a, b) => E.daysSince(a, t) - E.daysSince(b, t)).slice(0, RECENT).map(r =>
        `<a class="rp-ov-repo" href="${esc(r.html_url)}" target="_blank" rel="noopener"><i style="background:${E.langColor(r.language || '—')}"></i>
         <span>${esc(r.name)}</span><small>${esc(E.ago(E.daysSince(r, t)))}</small></a>`).join(''));

    const insights = card('Что видно', E.buildInsights(repos, s, t).slice(0, INSIGHTS).map(i =>
        `<div class="rp-insight ${i.tone}"><span class="rp-dot"></span><div>${i.parts.map(p => typeof p === 'string' ? esc(p) : `<b>${esc(p.b)}</b>`).join('')}</div></div>`).join(''));

    return `<div class="rp-ov">${head}<div class="rp-ov-grid">${status}${langs}${gaps}${activity}${recent}${insights}</div></div>`;
}
