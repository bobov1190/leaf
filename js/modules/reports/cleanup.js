// reports/cleanup.js — вкладка «Уборка»: выбор репозиториев, подтверждение и выполнение действий на GitHub.
import * as E from './engine.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const KINDS = {
    archive: { t: 'Архивировать', done: 'в архиве', note: 'Репозиторий станет только для чтения. Это можно отменить.', ok: r => !r.archived },
    unarchive: { t: 'Разархивировать', done: 'разархивирован', note: 'Снова можно будет пушить.', ok: r => r.archived },
    private: { t: 'Сделать приватными', done: 'приватный', note: 'Публичные звёзды и подписчики пропадут, GitHub Pages на бесплатном тарифе отключится.', ok: r => !r.private && !r.archived && !r.fork },
    delete: { t: 'Удалить навсегда', done: 'удалён', note: 'Вместе с кодом пропадут issues, релизы и настройки. Отменить из Leaf нельзя.', ok: () => true },
};

export function createCleanup(store, rerender, copy) {
    let picked = new Set();
    let job = null;   // { kind, names, word, token, running, results: {full: true | 'ошибка'}, stopped }

    const repo = full => store.state.repos.find(r => r.full_name === full);
    const word = () => job.kind === 'delete' ? `удалить ${job.names.length}` : '';
    const ready = () => !job.running && job.names.length > 0 && job.word.trim().toLowerCase() === word();
    const emptyMark = full => {
        const v = store.state.emptiness?.[full];
        return v === true ? '<span class="rp-tag">коммитов нет</span>'
            : v === false ? '<span class="rp-tag rp-hot">есть коммиты</span>' : '';
    };

    function panel() {
        const k = KINDS[job.kind];
        const finished = job.results && !job.running;
        const rows = job.names.map(full => {
            const r = repo(full), res = job.results?.[full];
            const state = res === true ? `<span class="rp-ok">${k.done}</span>` : res ? `<span class="rp-err">${esc(res)}</span>`
                : job.results ? '<span class="rp-sub">не выполнено</span>'
                : r ? `<span class="rp-sub">${r.private ? 'приватный' : 'публичный'}${r.stargazers_count ? `, звёзд: ${r.stargazers_count}` : ''} ${job.kind === 'delete' ? emptyMark(full) : ''}</span>` : '';
            return `<li><span>${esc(full)}</span>${state}</li>`;
        }).join('');
        const form = finished ? `${job.stopped ? `<div class="rp-warn">${esc(job.stopped)}</div>` : ''}<button class="rp-pill on" data-act="c-cancel">Готово</button>`
            : job.running ? `<div class="rp-sub">Выполнено ${Object.keys(job.results).length} из ${job.names.length}…</div>`
            : `${job.kind === 'delete' ? `
                <label class="rp-field">Токен с правом delete_repo (нужен, если вход в Leaf его не даёт). Используется один раз и не сохраняется.
                    <input type="password" class="rp-search" data-c="token" autocomplete="off" value="${esc(job.token)}">
                    <a class="rp-link" href="https://github.com/settings/tokens/new?scopes=repo,delete_repo&description=Leaf%20cleanup" target="_blank" rel="noopener">Создать токен на GitHub</a></label>
                <label class="rp-field">Напиши «${word()}», чтобы подтвердить
                    <input class="rp-search" data-c="word" autocomplete="off" value="${esc(job.word)}"></label>
                <button class="rp-pill" data-act="c-script" data-v="clone">Сначала скопировать команды clone</button>` : ''}
                <button class="rp-pill ${job.kind === 'delete' ? 'danger' : 'on'}" data-act="c-run" ${ready() ? '' : 'disabled'}>${k.t}: ${job.names.length}</button>
                <button class="rp-pill" data-act="c-cancel">Отмена</button>`;
        return `<section class="rp-card rp-confirm"><header class="rp-card-h">${k.t}</header><div class="rp-card-b">
            <div class="rp-sub">${k.note}</div><ul class="rp-joblist">${rows}</ul><div class="rp-jobform">${form}</div></div></section>`;
    }

    function html() {
        const { repos, demo, profile } = store.state;
        const now = store.now();
        const exists = new Set(repos.map(r => r.full_name));
        picked = new Set([...picked].filter(f => exists.has(f)));
        const can = !demo && store.canWrite();
        const groups = E.cleanGroups(repos, now);
        store.verifyEmpty(groups.find(g => g.id === 'empty').list.map(r => r.full_name));

        const buttons = Object.entries(KINDS).map(([id, k]) => {
            const n = [...picked].filter(f => k.ok(repo(f))).length;
            return `<button class="rp-pill ${id === 'delete' ? 'danger' : ''}" data-act="c-ask" data-v="${id}" ${can && n && !job?.running ? '' : 'disabled'}>${k.t}${n ? ` (${n})` : ''}</button>`;
        }).join('');
        const why = demo ? 'В демо-режиме действия отключены.' : !store.canWrite() ? `Чтобы менять репозитории, нужен токен GitHub${profile ? ` аккаунта @${esc(profile.login)}` : ''}.` : '';

        const cards = groups.map(g => `<section class="rp-card"><header class="rp-card-h">
            <span>${esc(g.t)} <b class="rp-count">${g.list.length}</b></span>
            ${g.list.length ? `<button class="rp-pill" data-act="c-all" data-v="${g.id}">${g.list.every(r => picked.has(r.full_name)) ? 'Снять все' : 'Выбрать все'}</button>` : ''}</header>
            <div class="rp-card-b"><div class="rp-sub">${esc(g.d)}</div><div class="rp-checks">
            ${g.list.map(r => `<label class="rp-check"><input type="checkbox" data-c="pick" data-v="${esc(r.full_name)}" ${picked.has(r.full_name) ? 'checked' : ''}>
                <span><a class="rp-link" href="${esc(r.html_url)}" target="_blank" rel="noopener">${esc(r.name)}</a> ${g.id === 'empty' ? emptyMark(r.full_name) : ''}</span>
                <span class="rp-sub">${esc(E.ago(E.daysSince(r, now)))}</span></label>`).join('') || '<div class="rp-note">Здесь пусто</div>'}
            </div></div></section>`).join('');

        return `<div class="rp-actionbar"><span>Выбрано: <b>${picked.size}</b></span>${buttons}
            <button class="rp-pill" data-act="c-script" data-v="clone" ${picked.size ? '' : 'disabled'}>Скрипт clone</button>
            ${why ? `<span class="rp-sub">${why}</span>` : ''}</div>${job ? panel() : ''}<div class="rp-grid">${cards}</div>`;
    }

    async function run() {
        if (!job || !ready()) return;
        const current = job;
        current.running = true;
        current.results = {};
        rerender();
        current.stopped = await store.runAction(current.kind, current.names, current.token.trim(), (full, result) => {
            current.results[full] = result;
            if (result === true) picked.delete(full);
            rerender();
        });
        current.token = '';
        current.running = false;
        rerender();
    }

    return {
        html,
        click(act, v) {
            if (act === 'c-all') {
                const list = E.cleanGroups(store.state.repos, store.now()).find(g => g.id === v).list.map(r => r.full_name);
                // Из «пустых» массово берём только те, где отсутствие коммитов проверено.
                const able = list.filter(f => v !== 'empty' || store.state.emptiness?.[f] === true);
                const all = able.length > 0 && able.every(f => picked.has(f));
                (all ? list : able).forEach(f => all ? picked.delete(f) : picked.add(f));
            } else if (act === 'c-ask' && !job?.running) {
                const names = [...picked].filter(f => KINDS[v].ok(repo(f)));
                job = { kind: v, names, word: '', token: '' };
                if (v === 'delete') store.verifyEmpty(names);
            } else if (act === 'c-cancel') job = null;
            else if (act === 'c-run') return run();
            else if (act === 'c-script') return copy(E.script(v, job?.names || [...picked], store.now()));
            rerender();
        },
        change(el) {
            if (el.dataset.c !== 'pick') return;
            el.checked ? picked.add(el.dataset.v) : picked.delete(el.dataset.v);
            rerender();
        },
        type(el, root) {
            if (!job || el.dataset.c === 'pick') return;
            job[el.dataset.c] = el.value;
            const btn = root.querySelector('[data-act="c-run"]');
            if (btn) btn.disabled = !ready();
        },
    };
}
