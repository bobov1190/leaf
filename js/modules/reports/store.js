// ═══════════════════════════════════════════════════════════════════════════════
// reports/store.js — loading, caching and scan state. No DOM, no globals.
//   host: { localStorage, fetch, now(), sleep(ms), getToken(), getOwner(), toast(msg, type) }
// ═══════════════════════════════════════════════════════════════════════════════

import { normalizeRepo, makeDemo } from './engine.js';
import { createClient } from './client.js';

const CACHE_PREFIX = 'leaf_reports_cache::';
const FRESH_MS = 6 * 3600 * 1000;

export function createStore(host) {
    const client = createClient(host);
    const ls = host.localStorage;
    const listeners = new Set();
    let st = { status: 'idle', repos: [], profile: null, deep: null, error: null, scan: null, at: 0, demo: false };
    let owner = null;

    const emit = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    const key = () => CACHE_PREFIX + (owner || 'me');
    const save = () => {
        try { ls.setItem(key(), JSON.stringify({ repos: st.repos, profile: st.profile, deep: st.deep, at: st.at })); } catch { /* quota */ }
    };
    const readCache = () => { try { return JSON.parse(ls.getItem(key())); } catch { return null; } };

    async function load(force = false) {
        const nextOwner = host.getOwner() || null;
        const hasAccess = !!(host.getToken() || nextOwner);
        if (!force && st.status === 'ready' && owner === nextOwner && !st.demo === hasAccess) return;
        owner = nextOwner;

        if (!hasAccess) {
            const d = makeDemo(host.now());
            st = { ...st, status: 'ready', demo: true, repos: d.repos, profile: d.profile, deep: null, error: null, at: 0 };
            emit();
            return;
        }

        const cached = readCache();
        st = { ...st, demo: false, error: null, scan: null };
        if (cached?.repos?.length) {
            st = { ...st, status: 'ready', repos: cached.repos, profile: cached.profile, deep: cached.deep || null, at: cached.at || 0 };
        } else {
            st = { ...st, status: 'loading', repos: [], profile: null, deep: null, at: 0 };
        }
        emit();
        if (cached && !force && host.now() - (cached.at || 0) < FRESH_MS) return;

        try {
            const [repos, profile] = await Promise.all([client.listRepos(owner), client.getProfile(owner)]);
            st = { ...st, status: 'ready', repos: repos.map(normalizeRepo), profile, at: host.now(), error: null };
            save();
        } catch (e) {
            st = { ...st, status: st.repos.length ? 'ready' : 'error', error: e.message };
            host.toast(`Reports: ${e.message}`, 'error');
        }
        emit();
    }

    async function scan() {
        if (st.demo || st.scan || !st.repos.length) return;
        st = { ...st, scan: { done: 0, total: 0 } };
        emit();
        try {
            const deep = await client.deepScan(st.repos, host.now(), (done, total) => {
                st = { ...st, scan: { done, total } };
                emit();
            });
            st = { ...st, deep, scan: null };
            save();
            host.toast('Reports: данные по коммитам обновлены', 'success');
        } catch (e) {
            st = { ...st, scan: null };
            host.toast(`Reports: сканирование остановлено — ${e.message}`, 'error');
        }
        emit();
    }

    const pending = new Set();
    const chaptersKey = year => `leaf_year::${owner || 'me'}::${year}`;
    // Ручные периоды репозиториев: { 'owner/repo': { from, to } } — GitHub знает только день заливки, а не реальную работу.
    const overridesKey = year => `leaf_year_ov::${owner || 'me'}::${year}`;
    const readOverrides = year => { try { return JSON.parse(ls.getItem(overridesKey(year))) || {}; } catch { return {}; } };

    async function loadYear(year, force = false) {
        if (pending.has(year)) return;
        pending.add(year);
        // v2: данные теперь по всем репозиториям (старый кэш v1 их неполный).
        const cacheKey = `leaf_year_data5::${owner || 'me'}::${year}`;
        if (force) st = { ...st, years: { ...st.years, [year]: undefined }, yearError: null };
        try {
            let data = null;
            if (!force) { try { data = JSON.parse(ls.getItem(cacheKey)); } catch { /* битый кэш */ } }
            if (!data || host.now() - data.at > FRESH_MS) {
                data = { ...await client.yearData(year, (done, total) => {
                    st = { ...st, yearProgress: { year, done, total } };
                    emit();
                }), at: host.now() };
                // Неполные данные (упёрлись в лимит) не кэшируем: следующий заход дочитает остальное.
                if (!data.partial) { try { ls.setItem(cacheKey, JSON.stringify(data)); } catch { /* quota */ } }
            }
            st = { ...st, years: { ...st.years, [year]: data }, yearError: null };
        } catch (e) {
            st = { ...st, yearError: e.message };
        }
        st = { ...st, yearProgress: null };
        pending.delete(year);
        emit();
    }

    async function verifyEmpty(names) {
        const known = st.emptiness || {};
        const todo = st.demo ? [] : names.filter(f => !(f in known));
        if (!todo.length) return;
        st = { ...st, emptiness: { ...known, ...Object.fromEntries(todo.map(f => [f, null])) } };
        for (const full of todo) {
            const has = await client.hasCommits(full);
            st = { ...st, emptiness: { ...st.emptiness, [full]: has === null ? null : !has } };
        }
        emit();
    }

    /** Выполняет действие по очереди. Возвращает причину досрочной остановки или null. */
    async function runAction(kind, names, token, onResult) {
        for (const [i, full] of names.entries()) {
            try {
                if (i) await host.sleep(1000);   // GitHub просит не слать изменения пачкой
                await client.change(kind, full, token);
                const patch = { archive: { archived: true }, unarchive: { archived: false }, private: { private: true } }[kind];
                st = { ...st, repos: kind === 'delete' ? st.repos.filter(r => r.full_name !== full)
                    : st.repos.map(r => r.full_name === full ? { ...r, ...patch } : r) };
                save();
                onResult(full, true);
            } catch (e) {
                onResult(full, e.message);
                if (e.stop) { emit(); return `Остановлено: ${e.message}. Остальные репозитории не тронуты.`; }
            }
        }
        emit();
        return null;
    }

    return {
        load, scan, loadYear, verifyEmpty, runAction,
        canWrite: () => !!host.getToken(),
        reloadYear: year => loadYear(year, true),
        hidden(year) { try { return JSON.parse(ls.getItem(`leaf_year_hidden::${owner || 'me'}::${year}`)) || []; } catch { return []; } },
        saveHidden(year, list) {
            try { ls.setItem(`leaf_year_hidden::${owner || 'me'}::${year}`, JSON.stringify(list)); }
            catch { host.toast('Не удалось сохранить', 'error'); }
        },
        async loadRepo(year, full) {
            const data = st.years?.[year];
            if (!data) return;
            host.toast(`Читаю ${full}…`, 'success');
            try {
                const days = await client.repoDays(year, full, data.login, await client.myEmails());
                if (!Object.keys(days).length) return;
                const next = { ...data, repos: { ...data.repos, [full]: days } };
                st = { ...st, years: { ...st.years, [year]: next } };
                try { ls.setItem(`leaf_year_data5::${owner || 'me'}::${year}`, JSON.stringify(next)); } catch { /* quota */ }
                emit();
            } catch (e) { host.toast(`${full}: ${e.message}`, 'error'); }
        },
        overrides: readOverrides,
        saveOverride(year, full, value) {
            const all = readOverrides(year);
            if (value && (value.from || value.to)) all[full] = value; else delete all[full];
            try { ls.setItem(overridesKey(year), JSON.stringify(all)); }
            catch { host.toast('Не удалось сохранить период', 'error'); }
        },
        clearYearError() { st = { ...st, yearError: null }; },
        chapters(year) { try { return JSON.parse(ls.getItem(chaptersKey(year))); } catch { return null; } },
        saveChapters(year, list) {
            try { list ? ls.setItem(chaptersKey(year), JSON.stringify(list)) : ls.removeItem(chaptersKey(year)); }
            catch { host.toast('Не удалось сохранить главы', 'error'); }
        },
        get state() { return st; },
        now: () => host.now(),
        toast: (m, t) => host.toast(m, t),
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
}
