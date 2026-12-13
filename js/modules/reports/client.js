// ═══════════════════════════════════════════════════════════════════════════════
// reports/client.js — GitHub REST access for the reports. Network only, no DOM.
//   host: { fetch, getToken(), sleep(ms) }
// ═══════════════════════════════════════════════════════════════════════════════

import { DAY, localDayKey } from './engine.js';

const API = 'https://api.github.com';
const MAX_PAGES = 10;
const SCAN_CONCURRENCY = 4;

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

    /** Календарь вкладов (GraphQL) + свои коммиты по каждому репозиторию и ветке (REST). */
    async function yearData(year) {
        if (!host.getToken()) throw new Error('Для итогов года нужен токен GitHub');
        const since = `${year}-01-01T00:00:00Z`, until = `${year}-12-31T23:59:59Z`;
        const res = await host.fetch(API + '/graphql', {
            method: 'POST', headers: headers(),
            body: JSON.stringify({
                query: `query($from:DateTime!,$to:DateTime!){viewer{login contributionsCollection(from:$from,to:$to){
                    contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`,
                variables: { from: since, to: until },
            }),
        });
        const json = res.ok ? await res.json() : null;
        if (!json?.data) throw new Error(json?.errors?.[0]?.message || `GitHub: ${res.status}`);
        const out = { login: json.data.viewer.login, days: {}, repos: {}, skipped: 0 };
        for (const w of json.data.viewer.contributionsCollection.contributionCalendar.weeks)
            for (const d of w.contributionDays) if (d.contributionCount && d.date.startsWith(`${year}-`)) out.days[d.date] = d.contributionCount;

        const pages = async (path, max = 30) => {
            const all = [];
            for (let page = 1; page <= max; page++) {
                const { data } = await get(`${path}&per_page=100&page=${page}`);
                all.push(...data);
                if (data.length < 100) break;
            }
            return all;
        };
        const queue = (await pages('/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed', MAX_PAGES))
            .filter(r => r.pushed_at >= since);
        async function worker() {
            for (let r = queue.shift(); r; r = queue.shift()) {
                try {
                    const seen = new Set(), days = {};
                    for (const br of await pages(`/repos/${r.full_name}/branches?x=1`, 1)) {
                        const list = await pages(`/repos/${r.full_name}/commits?author=${out.login}&since=${since}&until=${until}&sha=${encodeURIComponent(br.name)}`);
                        for (const c of list) {
                            const day = c.commit.author.date.slice(0, 10);
                            if (seen.has(c.sha) || !day.startsWith(`${year}-`)) continue;
                            seen.add(c.sha);
                            days[day] = (days[day] || 0) + 1;
                        }
                    }
                    if (seen.size) out.repos[r.full_name] = days;
                } catch (e) {
                    if (e.status === 403) { queue.length = 0; throw e; }
                    out.skipped++; // пустой или недоступный репозиторий
                }
            }
        }
        await Promise.all(Array.from({ length: 6 }, worker));
        return out;
    }

    return { listRepos, getProfile, deepScan, yearData };
}
