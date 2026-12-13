
// ═══════════════════════════════════════════════════════════════════════════════
// reports/client.js — GitHub REST access for the reports. Network only, no DOM.
//   host: { fetch, getToken(), sleep(ms) }   (+ now() — optional, used to wait out rate limits)
// ═══════════════════════════════════════════════════════════════════════════════

import { DAY, localDayKey } from './engine.js';

const API = 'https://api.github.com';
const MAX_PAGES = 10;
const SCAN_CONCURRENCY = 4;
const YEAR_CONCURRENCY = 4;
const MAX_BRANCHES = 100;
const TOP_REPOS = 10;          // столько крупнейших репозиториев изучается сразу, остальные — по кнопке
const TIMEOUT = 20000;

export function createClient(host) {
    const headers = () => {
        const h = { Accept: 'application/vnd.github+json' };
        const t = host.getToken();
        if (t) h.Authorization = `Bearer ${t}`;
        return h;
    };

    async function get(path) {
        const res = await host.fetch(API + path, { headers: headers(), signal: AbortSignal.timeout(TIMEOUT) });
        if (res.status === 202) return { pending: true };
        if (!res.ok) {
            const e = new Error(res.status === 401 ? 'Токен недействителен (401)'
                : res.status === 403 ? 'Лимит запросов или нет доступа (403)'
                : res.status === 404 ? 'Не найдено (404)' : `GitHub: ${res.status}`);
            e.status = res.status;
            // Лимит (основной или вторичный) отличаем от «нет доступа»: после паузы запрос можно повторить.
            const h = name => res.headers?.get?.(name);
            if ((res.status === 403 || res.status === 429) && (h('x-ratelimit-remaining') === '0' || h('retry-after'))) {
                const retry = +h('retry-after') * 1000, reset = +h('x-ratelimit-reset') * 1000;
                e.rateLimited = true;
                e.waitMs = retry || (reset ? reset - (host.now?.() ?? Date.now()) : 60000);
            }
            throw e;
        }
        return { data: await res.json() };
    }

    async function listRepos(owner) {
        const hasToken = !!host.getToken();
        if (!hasToken && !owner) throw new Error('Нужен токен или открытый репозиторий');
        const base = hasToken
            ? '/user/repos?affiliation=owner&sort=pushed&per_page=100'
            : `/users/${encodeURIComponent(owner)}/repos?sort=pushed&per_page=100`;
        const out = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
            const { data } = await get(`${base}&page=${page}`);
            out.push(...data);
            if (data.length < 100) break;
        }
        return out;
    }

    async function getProfile(owner) {
        const hasToken = !!host.getToken();
        const { data } = await get(hasToken ? '/user' : `/users/${encodeURIComponent(owner)}`);
        return {
            login: data.login, name: data.name, avatar: data.avatar_url, followers: data.followers, following: data.following,
            created_at: data.created_at, bio: data.bio, html_url: data.html_url,
        };
    }

    async function stat(fullName, kind) {
        for (let i = 0; i < 4; i++) {
            const r = await get(`/repos/${fullName}/stats/${kind}`);
            if (!r.pending) return Array.isArray(r.data) ? r.data : [];
            await host.sleep(1500);
        }
        return null;
    }

    /** Real commit counts for the last year: per day, per repo and an hour-of-week grid. */
    async function deepScan(repos, now, onProgress) {
        const cutoff = now - 365 * DAY;
        const targets = repos.filter(r => !r.fork && !r.archived && r.size > 0 && new Date(r.pushed_at) > cutoff);
        const deep = { at: now, v: 2, repos: {}, days: {}, hours: Array.from({ length: 7 }, () => Array(24).fill(0)) };
        let done = 0, next = 0;

        async function worker() {
            while (next < targets.length) {
                const r = targets[next++];
                try {
                    const weeks = await stat(r.full_name, 'commit_activity');
                    let total = 0;
                    for (const w of weeks || []) {
                        for (let i = 0; i < 7; i++) {
                            const n = w.days[i] || 0;
                            if (!n) continue;
                            const key = localDayKey(new Date(w.week * 1000 + i * DAY + 12 * 3600 * 1000));
                            deep.days[key] = (deep.days[key] || 0) + n;
                            total += n;
                        }
                    }
                    if (total) deep.repos[r.full_name] = total;
                    const punch = await stat(r.full_name, 'punch_card');
                    for (const [day, hour, n] of punch || []) deep.hours[(day + 6) % 7][hour] += n;
                } catch (e) {
                    if (e.status === 403) { next = targets.length; throw e; }
                }
                done++;
                onProgress?.(done, targets.length);
            }
        }

        await Promise.all(Array.from({ length: Math.min(SCAN_CONCURRENCY, targets.length) }, worker));
        return deep;
    }

    /** Повторяет запрос после паузы, если GitHub попросил подождать (лимит запросов). */
    async function retry(fn) {
        for (let i = 0; ; i++) {
            try { return await fn(); }
            catch (e) {
                if (!e.rateLimited || i >= 2 || e.waitMs > 60000) throw e;
                await host.sleep(Math.min(Math.max(e.waitMs || 0, 2000), 90000));
            }
        }
    }

    async function pages(path, max = 30) {
        const all = [];
        for (let page = 1; page <= max; page++) {
            const { data } = await retry(() => get(`${path}&per_page=100&page=${page}`));
            all.push(...data);
            if (data.length < 100) break;
        }
        return all;
    }

    async function myEmails() {
        try { return ((await get('/user/emails')).data || []).map(m => m.email).filter(Boolean); } catch { return []; }
    }

    /** Свои коммиты одного репозитория за год по веткам → { день: n }. */
    async function repoDays(year, full, login, emails) {
        // Окно запроса шире года: коммит после rebase имеет другую дату коммитера. Год отбираем по дате автора.
        const winFrom = `${year - 1}-12-25T00:00:00Z`, winTo = `${year + 1}-01-07T23:59:59Z`;
        const path = (author, sha) => `/repos/${full}/commits?author=${encodeURIComponent(author)}&since=${winFrom}&until=${winTo}${sha ? `&sha=${encodeURIComponent(sha)}` : ''}`;
        const seen = new Set(), days = {};
        const branches = (await pages(`/repos/${full}/branches?x=1`, 1)).slice(0, MAX_BRANCHES);
        const jobs = [path(login), ...branches.map(b => path(login, b.name)), ...emails.map(a => path(a))];
        for (const job of jobs) {
            for (const c of await pages(job, 10)) {
                const at = c.commit?.author?.date;
                const day = at ? localDayKey(new Date(at)) : null;   // день по местному времени, не по UTC
                if (!day || seen.has(c.sha) || !day.startsWith(`${year}-`)) continue;
                seen.add(c.sha);
                days[day] = (days[day] || 0) + 1;
            }
        }
        return days;
    }

    /**
     * Итоги года: календарь и список репозиториев сразу, коммиты по веткам — только у TOP_REPOS крупнейших
     * (плюс репозитории из `extra`). Остальные видны в таблице и читаются по кнопке (repoDays).
     * → { login, days, repos: {full: {день: n}}, totals: {full: n}, failed: [], partial, scanned }
     */
    async function yearData(year, onProgress, extra = []) {
        if (!host.getToken()) throw new Error('Для итогов года нужен токен GitHub');
        const since = `${year}-01-01T00:00:00Z`, until = `${year}-12-31T23:59:59Z`;
        const res = await host.fetch(API + '/graphql', {
            method: 'POST', headers: headers(), signal: AbortSignal.timeout(TIMEOUT),
            body: JSON.stringify({
                query: `query($from:DateTime!,$to:DateTime!){viewer{login contributionsCollection(from:$from,to:$to){
                    contributionCalendar{weeks{contributionDays{date contributionCount}}}
                    commitContributionsByRepository(maxRepositories:100){repository{nameWithOwner} contributions{totalCount}}}}}`,
                variables: { from: since, to: until },
            }),
        });
        const json = res.ok ? await res.json() : null;
        if (!json?.data) throw new Error(json?.errors?.[0]?.message || `GitHub: ${res.status}`);
        const { login, contributionsCollection: col } = json.data.viewer;
        const out = { v: 3, login, days: {}, repos: {}, totals: {}, failed: [], partial: false, scanned: 0 };
        for (const w of col.contributionCalendar.weeks)
            for (const d of w.contributionDays) if (d.contributionCount && d.date.startsWith(`${year}-`)) out.days[d.date] = d.contributionCount;
        for (const x of col.commitContributionsByRepository || []) out.totals[x.repository.nameWithOwner] = x.contributions.totalCount;

        const listed = (await pages('/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed', MAX_PAGES))
            .filter(r => r.pushed_at >= since).map(r => r.full_name);
        for (const full of listed) out.totals[full] ??= 0;

        // Крупнейшие по коммитам; при равенстве — те, что пушились позже.
        const ranked = Object.keys(out.totals).sort((a, b) => out.totals[b] - out.totals[a] || (listed.indexOf(a) >>> 0) - (listed.indexOf(b) >>> 0));
        const wanted = new Set(extra.map(n => n.toLowerCase()));
        const queue = [...new Set([...ranked.slice(0, TOP_REPOS), ...ranked.filter(f => wanted.has(f.split('/').pop().toLowerCase()))])];
        const total = queue.length;
        let done = 0;
        onProgress?.(0, total);
        const emails = await myEmails();

        async function worker() {
            for (let full = queue.shift(); full; full = queue.shift()) {
                try {
                    const days = await repoDays(year, full, login, emails);
                    if (Object.keys(days).length) out.repos[full] = days;
                } catch (e) {
                    if (e.rateLimited) {            // лимит не снимается — отдаём то, что успели
                        out.partial = true;
                        out.failed.push(full, ...queue.splice(0));
                        break;
                    }
                    if (e.status !== 409) out.failed.push(full);   // 409 — пустой репозиторий
                }
                onProgress?.(++done, total, full);
            }
        }
        await Promise.all(Array.from({ length: Math.min(YEAR_CONCURRENCY, total) }, worker));
        out.scanned = total - out.failed.length;
        return out;
    }

    return { listRepos, getProfile, deepScan, yearData, repoDays, myEmails };
}
