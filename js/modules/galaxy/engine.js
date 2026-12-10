// ═══════════════════════════════════════════════════════════════════════════════
// galaxy/engine.js — pure layout: repositories → bodies of a spiral galaxy.
// No DOM, no THREE, no globals.
//
//   arm (direction)  = programming language
//   distance to core = freshness of the last push (log scale)
//   body size        = repository size
//   glow             = repository health score
// ═══════════════════════════════════════════════════════════════════════════════

const TAU = Math.PI * 2;

export const R_MIN = 10;
export const R_MAX = 66;
export const MAX_DAYS = 1000;
const MAX_ARMS = 6;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Stable pseudo-random 0..1 from a string (+ salt), so the layout never jumps between reloads. */
export function hash01(str, salt = 0) {
    let h = (2166136261 ^ salt) >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
}

export const langLabel = r => r.language || 'Other';

/** Distance from the core for a given age in days (also used to draw the guide rings). */
export const ringRadius = days => R_MIN + clamp(Math.log1p(Math.max(0, days)) / Math.log1p(MAX_DAYS), 0, 1) * (R_MAX - R_MIN);

export const bodyRadius = sizeKb => 0.6 + clamp(Math.log10(Math.max(0, sizeKb) + 10) - 1, 0, 4) * 0.42;

/** Which bodies deserve a permanent text label. */
export const labelScore = b => b.stars * 4 + Math.log10(b.size + 10) * 2 + (b.status === 'active' ? 3 : 0) + b.commits / 50;

export function layout(snapshot) {
    const repos = snapshot.repos;

    // arms: the most common languages, everything else shares the last arm
    const counts = new Map();
    for (const r of repos) counts.set(langLabel(r), (counts.get(langLabel(r)) || 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const armLangs = ranked.slice(0, MAX_ARMS).map(x => x[0]);
    const hasRest = ranked.length > MAX_ARMS;
    const armCount = Math.max(1, armLangs.length + (hasRest ? 1 : 0));
    const armOf = r => { const i = armLangs.indexOf(langLabel(r)); return i < 0 ? armLangs.length : i; };

    const bodies = repos.map(r => {
        const t = clamp(Math.log1p(r.daysAgo) / Math.log1p(MAX_DAYS), 0, 1);
        const radial = R_MIN + t * (R_MAX - R_MIN) + (hash01(r.id, 3) - 0.5) * 4;
        const arm = armOf(r);
        const twist = (radial - R_MIN) * 0.075;
        const spread = (hash01(r.id, 1) - 0.5) * 0.6 * (1 + (1 - t) * 0.7);
        const angle = (arm / armCount) * TAU + twist + spread;
        return {
            ...r,
            arm, rad: bodyRadius(r.size), glow: clamp(r.health / 100, 0, 1),
            phase: hash01(r.id, 4) * TAU,
            x: Math.cos(angle) * radial,
            y: (hash01(r.id, 2) - 0.5) * (1.4 + radial * 0.06),
            z: Math.sin(angle) * radial,
        };
    });

    // relaxation: nudge overlapping bodies apart in the disk plane
    const iters = bodies.length > 400 ? 8 : 30;
    for (let k = 0; k < iters; k++) {
        let moved = false;
        for (let i = 0; i < bodies.length; i++) {
            for (let j = i + 1; j < bodies.length; j++) {
                const a = bodies[i], b = bodies[j];
                let dx = b.x - a.x, dz = b.z - a.z;
                let d = Math.hypot(dx, dz);
                const min = (a.rad + b.rad) * 1.15 + 0.9;
                if (d >= min) continue;
                if (d < 1e-6) { dx = hash01(a.id, 9) - 0.5; dz = hash01(b.id, 9) - 0.5; d = Math.hypot(dx, dz) || 1; }
                const push = (min - d) / 2 / d;
                a.x -= dx * push; a.z -= dz * push;
                b.x += dx * push; b.z += dz * push;
                moved = true;
            }
        }
        if (!moved) break;
    }

    // keep everything outside the core
    for (const b of bodies) {
        const d = Math.hypot(b.x, b.z);
        if (d < R_MIN - 3) { const f = (R_MIN - 3) / (d || 1); b.x *= f; b.z *= f; }
    }

    // arms legend; colour of an arm = colour of its first language
    const arms = armLangs.map((lang, i) => ({
        index: i, lang, count: counts.get(lang),
        color: (repos.find(r => langLabel(r) === lang) || {}).color || '#8f8fa3',
    }));
    if (hasRest) {
        const rest = ranked.slice(MAX_ARMS);
        arms.push({ index: armLangs.length, lang: null, count: rest.reduce((n, x) => n + x[1], 0), color: '#8f8fa3', rest: rest.map(x => x[0]) });
    }

    const byScore = [...bodies].sort((a, b) => labelScore(b) - labelScore(a));
    return {
        bodies, arms,
        labelIds: byScore.slice(0, 10).map(b => b.id),
        core: { label: snapshot.profile?.name || snapshot.profile?.login || 'GitHub', count: bodies.length },
        rings: [{ days: 30, label: '30 дн.' }, { days: 180, label: '6 мес.' }, { days: 365, label: '1 год' }].map(r => ({ ...r, radius: ringRadius(r.days) })),
    };
}

export function timeBounds(bodies, now) {
    let min = now;
    for (const b of bodies) if (b.createdAt < min) min = b.createdAt;
    return { min, max: now };
}

/** Name search: prefix matches first, then substring matches, then description. */
export function search(bodies, q, limit = 8) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const scored = [];
    for (const b of bodies) {
        const n = b.name.toLowerCase();
        let s = 0;
        if (n === q) s = 100; else if (n.startsWith(q)) s = 80; else if (n.includes(q)) s = 60;
        else if (b.description.toLowerCase().includes(q)) s = 20;
        if (s) scored.push([s + labelScore(b) * 0.01, b]);
    }
    return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1]);
}

// ── Formatting (Russian) ────────────────────────────────────────────────────

const plural = (n, f) => {
    n = Math.abs(n);
    const a = n % 10, b = n % 100;
    return f[b > 10 && b < 20 ? 2 : a > 1 && a < 5 ? 1 : a === 1 ? 0 : 2];
};

export function agoRu(days) {
    days = Math.floor(Math.max(0, days));
    if (days < 1) return 'сегодня';
    if (days < 31) return `${days} ${plural(days, ['день', 'дня', 'дней'])} назад`;
    if (days < 365) { const m = Math.floor(days / 30.4); return `${m} ${plural(m, ['месяц', 'месяца', 'месяцев'])} назад`; }
    const y = Math.floor(days / 365);
    return `${y} ${plural(y, ['год', 'года', 'лет'])} назад`;
}

export function sizeRu(kb) {
    if (kb >= 1024 * 1024) return (kb / 1024 / 1024).toFixed(1) + ' ГБ';
    if (kb >= 1024) return (kb / 1024).toFixed(kb >= 10240 ? 0 : 1) + ' МБ';
    return kb + ' КБ';
}

export const countRu = (n, f) => `${n} ${plural(n, f)}`;
