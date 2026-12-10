// ═══════════════════════════════════════════════════════════════════════════════
// modules/reports — public entry. GitHub repository reports inside Leaf.
//
//   createReports(host) → { open, close, load, subscribe, snapshot }   (see store.js for `host`)
//
// `snapshot()` is the read-only view other features (the galaxy) use: plain data,
// already enriched with status / health / colour, so they never import reports internals.
// ═══════════════════════════════════════════════════════════════════════════════

import { createStore } from './store.js';
import { createView } from './view.js';
import * as E from './engine.js';

export function createReports(host) {
    const store = createStore(host);
    const view = createView(store);

    function snapshot() {
        const now = store.now();
        const { repos, profile, deep, demo, status } = store.state;
        return {
            now, demo, status,
            profile: profile ? { login: profile.login, name: profile.name, avatar: profile.avatar, url: profile.html_url } : null,
            statuses: E.STATUS_ORDER.map(id => ({ id, label: E.STATUS_LABEL[id], color: E.STATUS_COLOR[id] })),
            repos: repos.map(r => {
                const st = E.statusOf(r, now);
                const h = E.health(r, now).score;
                return {
                    id: r.full_name, name: r.name, fullName: r.full_name, description: r.description || '', url: r.html_url,
                    language: r.language || null, color: E.langColor(r.language),
                    stars: r.stargazers_count, forks: r.forks_count, size: r.size,
                    createdAt: r.created_at ? Date.parse(r.created_at) : now,
                    pushedAt: r.pushed_at ? Date.parse(r.pushed_at) : (r.created_at ? Date.parse(r.created_at) : now),
                    daysAgo: E.daysSince(r, now),
                    status: st, health: h, healthColor: E.healthColor(h),
                    fork: r.fork, archived: r.archived, private: r.private,
                    commits: deep?.repos?.[r.full_name] || 0,
                };
            }),
        };
    }

    return {
        ...view,
        load: force => store.load(force),
        subscribe: fn => store.subscribe(fn),
        snapshot,
    };
}
