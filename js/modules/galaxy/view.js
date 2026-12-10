// ═══════════════════════════════════════════════════════════════════════════════
// galaxy/view.js — the overlay: HUD, search, legend filters, info card, timeline.
// Talks to the outside only through `host`:
//   host: { loadThree(): Promise<THREE>, load(): Promise, snapshot(), subscribe(fn), toast(msg, type) }
// ═══════════════════════════════════════════════════════════════════════════════

import { layout, timeBounds, search, agoRu, sizeRu, countRu } from './engine.js';
import { createScene } from './scene.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (typeof u === 'string' && /^https:\/\/github\.com\//.test(u)) ? u : null;
const $ = id => document.getElementById(id);

const ICON = {
    galaxy: '<circle cx="12" cy="12" r="2.2"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(-30 12 12)"/>',
    close:  '<path d="M6 6l12 12M18 6L6 18"/>',
    reset:  '<path d="M4 12a8 8 0 108-8M4 4v5h5"/>',
    pause:  '<path d="M8 5v14M16 5v14"/>',
    play:   '<path d="M7 5l12 7-12 7z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
};
const svg = (name, size = 15) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;

const SHELL = `
<div class="gx-stage" id="gx-stage"></div>
<div class="gx-top">
  <div class="gx-brand">${svg('galaxy', 16)}<span>Галактика репозиториев</span><em id="gx-sub"></em></div>
  <div class="gx-search">
    ${svg('search', 14)}
    <input id="gx-q" type="text" placeholder="Найти репозиторий…" autocomplete="off" spellcheck="false">
    <div class="gx-results" id="gx-res"></div>
  </div>
  <div class="gx-right">
    <button class="gx-ib on" id="gx-b-labels" data-act="labels" title="Подписи">Aa</button>
    <button class="gx-ib" id="gx-b-pause" data-act="pause" title="Вращение галактики">${svg('pause')}</button>
    <button class="gx-ib" data-act="reset" title="Сбросить камеру (двойной клик)">${svg('reset')}</button>
    <button class="gx-ib" data-act="close" title="Закрыть (Esc)">${svg('close')}</button>
  </div>
</div>
<div class="gx-legend" id="gx-legend"></div>
<div class="gx-card" id="gx-card"></div>
<div class="gx-time" id="gx-time">
  <button class="gx-ib" id="gx-play" data-act="play" title="Показать, как росла галактика">${svg('play')}</button>
  <input id="gx-range" type="range" min="0" max="1000" value="1000">
  <span id="gx-date">Сегодня</span>
  <b id="gx-vis"></b>
</div>
<div class="gx-tip" id="gx-tip"></div>
<div class="gx-hint">Тяни — вращать · колесо — масштаб · правая кнопка — сдвиг · двойной клик — сброс</div>
<div class="gx-state" id="gx-state"></div>`;

export function createView(host) {
    let root = null, scene = null, galaxy = null, snap = null, wired = false, unsub = null, sig = '';
    let playRaf = 0, playLast = 0;
    const S = { arm: null, status: null, sel: null, playing: false };

    const isOpen = () => !!root && root.classList.contains('open');

    // ── states ─────────────────────────────────────────────────────────────
    function setState(kind, msg, retry) {
        const el = $('gx-state');
        if (!el) return;
        if (!kind) { el.className = 'gx-state'; el.innerHTML = ''; return; }
        el.className = 'gx-state show';
        el.innerHTML = `${kind === 'loading' ? '<div class="spinner"></div>' : ''}<p>${esc(msg)}</p>${retry ? '<button class="gx-pill on" data-act="retry">Повторить</button>' : ''}`;
    }

    // ── scene wiring ───────────────────────────────────────────────────────
    function initScene(THREE) {
        if (scene) return true;
        try {
            scene = createScene(THREE, $('gx-stage'), {
                onHover(body, x, y) {
                    const tip = $('gx-tip');
                    if (!body) { tip.classList.remove('show'); return; }
                    tip.innerHTML = `<b>${esc(body.name)}</b><span>${esc(body.language || 'без языка')} · ${agoRu(body.daysAgo)}</span>`;
                    tip.style.transform = `translate(${Math.round(x + 16)}px, ${Math.round(y + 16)}px)`;
                    tip.classList.add('show');
                },
                onPick(body) { S.sel = body ? body.id : null; renderCard(); },
            });
            return true;
        } catch (e) {
            console.error('[galaxy] WebGL init failed:', e);
            setState('error', 'Не удалось запустить 3D: WebGL недоступен в этом браузере.');
            return false;
        }
    }

    // ── data → scene ───────────────────────────────────────────────────────
    function refresh() {
        if (!scene) return;
        snap = host.snapshot();
        if (!snap.repos.length) {
            if (snap.status === 'error') return setState('error', 'Не получилось загрузить репозитории. Проверь токен (🔑) и сеть.', true);
            if (snap.status === 'ready') return setState('empty', 'Репозиториев пока нет.');
            return setState('loading', 'Загружаю репозитории…');
        }
        setState(null);
        const next = snap.repos.map(r => r.id + ':' + r.pushedAt).join('|');
        if (next === sig && galaxy) { renderSub(); return; }
        sig = next;

        galaxy = layout(snap);
        scene.setBodies(galaxy);
        scene.setCoreLabel(galaxy.core.label);
        if (S.sel && !galaxy.bodies.some(b => b.id === S.sel)) S.sel = null;
        if (S.arm != null && !galaxy.arms.some(a => a.index === S.arm)) S.arm = null;
        scene.select(S.sel);
        setupTimeline();
        applyFilter();
        applyTime();
        renderLegend();
        renderCard();
        renderSub();
    }

    const renderSub = () => {
        const n = galaxy ? galaxy.bodies.length : 0;
        $('gx-sub').textContent = `${countRu(n, ['репозиторий', 'репозитория', 'репозиториев'])}${snap?.demo ? ' · демо-данные: добавь токен 🔑 — увидишь свои' : ''}`;
    };

    // ── filters ────────────────────────────────────────────────────────────
    function applyFilter() {
        if (!scene) return;
        const { arm, status } = S;
        scene.setDim(arm == null && !status ? null : b => (arm == null || b.arm === arm) && (!status || b.status === status));
    }

    function renderLegend() {
        const el = $('gx-legend');
        if (!galaxy) { el.innerHTML = ''; return; }
        const counts = {};
        for (const b of galaxy.bodies) counts[b.status] = (counts[b.status] || 0) + 1;
        el.innerHTML = `
          <div class="gx-lg-t">Рукава — языки</div>
          ${galaxy.arms.map(a => `<button class="gx-lg ${S.arm === a.index ? 'on' : ''}" data-act="arm" data-v="${a.index}" title="${a.rest ? esc(a.rest.join(', ')) : ''}"><i style="background:${esc(a.color)}"></i>${esc(a.lang || 'Другие')}<span>${a.count}</span></button>`).join('')}
          <div class="gx-lg-t">Свежесть</div>
          ${snap.statuses.filter(s => counts[s.id]).map(s => `<button class="gx-lg ${S.status === s.id ? 'on' : ''}" data-act="status" data-v="${s.id}"><i style="background:${esc(s.color)}"></i>${esc(s.label)}<span>${counts[s.id]}</span></button>`).join('')}
          <p class="gx-lg-note">Ближе к центру — свежее пуш. Размер — вес репозитория. Свечение — health.</p>`;
    }

    // ── info card ──────────────────────────────────────────────────────────
    function renderCard() {
        const el = $('gx-card');
        const b = S.sel && galaxy ? galaxy.bodies.find(x => x.id === S.sel) : null;
        if (!b) { el.classList.remove('show'); return; }
        const st = snap.statuses.find(s => s.id === b.status);
        const url = safeUrl(b.url);
        const cell = (v, l, color) => `<div><b${color ? ` style="color:${esc(color)}"` : ''}>${v}</b><span>${l}</span></div>`;
        el.innerHTML = `
          <button class="gx-x" data-act="deselect" title="Закрыть">${svg('close', 12)}</button>
          <div class="gx-c-name"><i style="background:${esc(b.color)}"></i>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(b.name)}</a>` : esc(b.name)}</div>
          <div class="gx-c-full">${esc(b.fullName)}</div>
          <p class="gx-c-desc">${b.description ? esc(b.description) : 'Без описания'}</p>
          <div class="gx-c-tags">
            ${st ? `<span style="--c:${esc(st.color)}">${esc(st.label)}</span>` : ''}
            <span>${esc(b.language || 'без языка')}</span>
            ${b.fork ? '<span>fork</span>' : ''}${b.archived ? '<span>archived</span>' : ''}${b.private ? '<span>private</span>' : ''}
          </div>
          <div class="gx-c-grid">
            ${cell(agoRu(b.daysAgo), 'последний пуш')}
            ${cell(sizeRu(b.size), 'размер')}
            ${cell(b.stars, 'звёзд')}
            ${cell(b.forks, 'форков')}
            ${cell(b.commits || '—', 'коммитов за год')}
            ${cell(b.health + '/100', 'health', b.healthColor)}
          </div>
          ${url ? `<a class="gx-btn" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Открыть на GitHub</a>` : ''}`;
        el.classList.add('show');
    }

    // ── search ─────────────────────────────────────────────────────────────
    function renderResults() {
        const box = $('gx-res');
        const q = $('gx-q').value;
        if (!galaxy || !q.trim()) { box.classList.remove('show'); box.innerHTML = ''; return; }
        const list = search(galaxy.bodies, q);
        box.innerHTML = list.length
            ? list.map(b => `<button data-act="pick" data-v="${esc(b.id)}"><i style="background:${esc(b.color)}"></i>${esc(b.name)}<span>${esc(b.language || '')}</span></button>`).join('')
            : '<div class="gx-none">Ничего не найдено</div>';
        box.classList.add('show');
    }

    function pick(id) {
        if (!galaxy || !galaxy.bodies.some(b => b.id === id)) return;
        S.sel = id;
        scene.select(id, false);
        renderCard();
        $('gx-q').value = '';
        renderResults();
    }

    // ── timeline ───────────────────────────────────────────────────────────
    let tl = { min: 0, max: 1 };
    function setupTimeline() {
        tl = timeBounds(galaxy.bodies, snap.now);
        $('gx-time').classList.toggle('hide', tl.max - tl.min < 86400000);
    }

    function applyTime() {
        const v = +$('gx-range').value;
        const full = v >= 1000;
        const t = tl.min + (v / 1000) * (tl.max - tl.min);
        scene?.setTime(full ? null : t);
        $('gx-date').textContent = full ? 'Сегодня' : new Date(t).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' });
        const shown = galaxy ? galaxy.bodies.filter(b => full || b.createdAt <= t).length : 0;
        $('gx-vis').textContent = galaxy ? `${shown}/${galaxy.bodies.length}` : '';
    }

    function stopPlay() {
        S.playing = false;
        cancelAnimationFrame(playRaf);
        const b = $('gx-play');
        if (b) b.innerHTML = svg('play');
    }

    function togglePlay() {
        if (S.playing) { stopPlay(); return; }
        const range = $('gx-range');
        if (+range.value >= 1000) { range.value = 0; applyTime(); }
        S.playing = true; playLast = 0;
        $('gx-play').innerHTML = svg('pause');
        const tick = ts => {
            if (!S.playing) return;
            const dt = playLast ? ts - playLast : 16;
            playLast = ts;
            const v = Math.min(1000, +range.value + dt / 14);   // ≈14 s for the whole history
            range.value = v;
            applyTime();
            if (v >= 1000) { stopPlay(); return; }
            playRaf = requestAnimationFrame(tick);
        };
        playRaf = requestAnimationFrame(tick);
    }

    // ── open / close ───────────────────────────────────────────────────────
    function ensureRoot() {
        if (root) return;
        root = document.createElement('div');
        root.id = 'galaxyOverlay';
        root.innerHTML = SHELL;
        document.body.appendChild(root);
        wire();
    }

    async function open() {
        ensureRoot();
        root.classList.add('open');
        $('galaxyBtn')?.classList.add('gx-open');
        setState('loading', 'Запускаю галактику…');
        try {
            const [THREE] = await Promise.all([host.loadThree(), host.load()]);
            if (!isOpen()) return;
            if (!initScene(THREE)) return;
            unsub ||= host.subscribe(() => { if (isOpen()) refresh(); });
            refresh();
            scene.start();
        } catch (e) {
            console.error('[galaxy]', e);
            setState('error', `Не получилось запустить галактику: ${e.message}`, true);
        }
    }

    function close() {
        if (!root) return;
        stopPlay();
        scene?.stop();
        root.classList.remove('open');
        $('galaxyBtn')?.classList.remove('gx-open');
    }

    const ACTIONS = {
        close,
        retry: () => open(),
        labels: (_, el) => { scene?.setLabels(!scene.labels); el.classList.toggle('on', scene?.labels); },
        pause: (_, el) => { if (!scene) return; scene.setPaused(!scene.paused); el.innerHTML = svg(scene.paused ? 'play' : 'pause'); },
        reset: () => { scene?.resetView(); },
        play: togglePlay,
        deselect: () => { S.sel = null; scene?.select(null); renderCard(); },
        pick: v => pick(v),
        arm: v => { const i = +v; S.arm = S.arm === i ? null : i; applyFilter(); renderLegend(); },
        status: v => { S.status = S.status === v ? null : v; applyFilter(); renderLegend(); },
    };

    function wire() {
        if (wired) return;
        wired = true;
        root.addEventListener('click', e => {
            const el = e.target.closest('[data-act]');
            if (el) ACTIONS[el.dataset.act]?.(el.dataset.v, el);
        });
        root.addEventListener('input', e => {
            if (e.target.id === 'gx-q') renderResults();
            if (e.target.id === 'gx-range') { if (S.playing) stopPlay(); applyTime(); }
        });
        $('gx-q').addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                const first = $('gx-res').querySelector('[data-act="pick"]');
                if (first) pick(first.dataset.v);
            }
            if (e.key === 'Escape') { e.stopPropagation(); $('gx-q').value = ''; $('gx-q').blur(); renderResults(); }
        });
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !isOpen()) return;
            if (S.sel) ACTIONS.deselect(); else close();
        });
    }

    return { open, close };
}
