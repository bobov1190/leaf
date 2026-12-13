
// ═══════════════════════════════════════════════════════════════════════════════
// reports/client.js — GitHub REST access for the reports. Network only, no DOM.
//   host: { fetch, getToken(), sleep(ms) }   (+ now() — optional, used to wait out rate limits)
// ═══════════════════════════════════════════════════════════════════════════════

import { DAY, localDayKey } from './engine.js';

const API = 'https://api.github.com';
const MAX_PAGES = 10;
const SCAN_CONCURRENCY = 4;
const YEAR_CONCURRENCY = 4;
const MAX_BRANCH_PAGES = 5;

export function createClient(host) {
    const headers = () => {
        const h = { Accept: 'application/vnd.github+json' };
        const t = host.getToken();
        if (t) h.Authorization = `Bearer ${t}`;
        return h;
    };

    async function get(path) {
        const res = await host.fetch(API + path, { headers: headers() });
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
                if (!e.rateLimited || i >= 2) throw e;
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

    /**
     * Итоги года по ВСЕМ репозиториям.
     * Календарь вкладов и список репозиториев с вкладами (GraphQL) + свои коммиты по каждой ветке каждого
     * репозитория (REST). Репозитории берутся из объединения: всё, к чему есть доступ (владелец, коллаборатор,
     * организации), и всё, где GitHub засчитал коммиты (чужие репозитории, форки). Ничего не отбрасывается:
     * если репозиторий не удалось прочитать, он попадает в `failed`, а при лимите запросов отдаётся `partial`.
     * → { login, days, repos: {full: {день: n}}, totals: {full: n}, failed: [], partial, scanned }
     */
    async function yearData(year, onProgress) {
        if (!host.getToken()) throw new Error('Для итогов года нужен токен GitHub');
        const since = `${year}-01-01T00:00:00Z`, until = `${year}-12-31T23:59:59Z`;
        // Окно запроса шире года: коммит после rebase имеет другую дату коммитера. Год отбираем по дате автора.
        const winFrom = `${year - 1}-12-25T00:00:00Z`, winTo = `${year + 1}-01-07T23:59:59Z`;
        const res = await host.fetch(API + '/graphql', {
            method: 'POST', headers: headers(),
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
        const out = { v: 2, login, days: {}, repos: {}, totals: {}, failed: [], partial: false, scanned: 0 };
        for (const w of col.contributionCalendar.weeks)
            for (const d of w.contributionDays) if (d.contributionCount && d.date.startsWith(`${year}-`)) out.days[d.date] = d.contributionCount;
        for (const x of col.commitContributionsByRepository || []) out.totals[x.repository.nameWithOwner] = x.contributions.totalCount;

        // Коммиты, у которых e-mail автора не привязан к аккаунту, фильтр по логину не находит: ищем и по почте.
        const emails = new Set();
        try { for (const m of (await get('/user/emails')).data || []) if (m.email) emails.add(m.email); } catch { /* нет доступа к почте */ }

        const listed = (await pages('/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed', MAX_PAGES))
            .filter(r => r.pushed_at >= since).map(r => r.full_name);
        const queue = [...new Set([...listed, ...Object.keys(out.totals)])];
        const total = queue.length;
        let done = 0;
        onProgress?.(0, total);

        const commitsPath = (full, author, sha) =>
            `/repos/${full}/commits?author=${encodeURIComponent(author)}&since=${winFrom}&until=${winTo}${sha ? `&sha=${encodeURIComponent(sha)}` : ''}`;

        async function scanRepo(full) {
            const seen = new Set(), days = {};
            const branches = await pages(`/repos/${full}/branches?x=1`, MAX_BRANCH_PAGES);
            const jobs = [
                ...(branches.length ? branches.map(b => commitsPath(full, login, b.name)) : [commitsPath(full, login)]),
                ...[...emails].map(a => commitsPath(full, a)),
            ];
            for (const path of jobs) {
                for (const c of await pages(path)) {
                    const day = c.commit?.author?.date?.slice(0, 10);
                    if (!day || seen.has(c.sha) || !day.startsWith(`${year}-`)) continue;
                    seen.add(c.sha);
                    days[day] = (days[day] || 0) + 1;
                }
            }
            if (seen.size) out.repos[full] = days;
        }

        async function worker() {
            for (let full = queue.shift(); full; full = queue.shift()) {
                try {
                    await scanRepo(full);
                } catch (e) {
                    if (e.rateLimited) {            // лимит не снимается — отдаём то, что успели, и честно говорим об этом
                        out.partial = true;
                        out.failed.push(full, ...queue.splice(0));
                        break;
                    }
                    if (e.status !== 409) out.failed.push(full);   // 409 — пустой репозиторий, это не ошибка
                }
                onProgress?.(++done, total, full);
            }
        }
        await Promise.all(Array.from({ length: Math.min(YEAR_CONCURRENCY, total) }, worker));
        out.scanned = total - out.failed.length;
        return out;
    }

    return { listRepos, getProfile, deepScan, yearData };
}
