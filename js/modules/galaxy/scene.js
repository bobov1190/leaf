// ═══════════════════════════════════════════════════════════════════════════════
// galaxy/scene.js — the three.js scene. Knows nothing about GitHub: it draws `bodies`.
//   createScene(THREE, container, { onHover(body|null, x, y), onPick(body|null) })
// THREE is handed in by the composition root (loaded lazily), never imported here.
// ═══════════════════════════════════════════════════════════════════════════════

import { hash01, labelScore } from './engine.js';

const TAU = Math.PI * 2;
const BG = 0x0b0c0f;
const DIM = 0.13;

export function createScene(THREE, container, cb) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(BG, 1);
    const canvas = renderer.domElement;
    canvas.className = 'gx-canvas';
    container.appendChild(canvas);

    const labelLayer = document.createElement('div');
    labelLayer.className = 'gx-labels';
    container.appendChild(labelLayer);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 3000);
    scene.add(new THREE.AmbientLight(0x8a90ab, 0.62));
    const sun = new THREE.PointLight(0xffe2b8, 1.9, 260, 1);
    scene.add(sun);

    const gal = new THREE.Group();          // rotates as a whole, so spiral arms never wind up
    scene.add(gal);

    // ── textures ───────────────────────────────────────────────────────────
    const tex = [];
    const canvasTex = (size, draw) => {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        draw(c.getContext('2d'), size);
        const t = new THREE.CanvasTexture(c);
        tex.push(t);
        return t;
    };
    const glowTex = canvasTex(128, (x, s) => {
        const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.22, 'rgba(255,255,255,.55)');
        g.addColorStop(0.55, 'rgba(255,255,255,.12)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, s, s);
    });
    const ringTex = canvasTex(128, (x, s) => {
        x.strokeStyle = '#fff'; x.lineWidth = 5; x.shadowColor = '#fff'; x.shadowBlur = 10;
        x.beginPath(); x.arc(s / 2, s / 2, s * 0.38, 0, TAU); x.stroke();
    });

    const textSprite = text => {
        const c = document.createElement('canvas');
        const x = c.getContext('2d');
        const font = '500 22px "IBM Plex Sans", system-ui, sans-serif';
        x.font = font;
        const w = Math.ceil(x.measureText(text).width) + 16;
        c.width = w; c.height = 34;
        x.font = font; x.textBaseline = 'middle'; x.fillStyle = 'rgba(200,204,220,.55)';
        x.fillText(text, 8, 18);
        const t = new THREE.CanvasTexture(c);
        tex.push(t);
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false }));
        s.scale.set(w * 0.045, 34 * 0.045, 1);
        return s;
    };

    // ── static scenery ─────────────────────────────────────────────────────
    const disposables = [];
    const track = o => { disposables.push(o); return o; };

    // distant stars (do not rotate with the galaxy: gives parallax)
    const starPos = new Float32Array(2200 * 3);
    for (let i = 0; i < 2200; i++) {
        const r = 500 + Math.random() * 900, u = Math.random() * TAU, v = Math.acos(2 * Math.random() - 1);
        starPos[i * 3] = r * Math.sin(v) * Math.cos(u);
        starPos[i * 3 + 1] = r * Math.cos(v);
        starPos[i * 3 + 2] = r * Math.sin(v) * Math.sin(u);
    }
    const starGeo = track(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, track(new THREE.PointsMaterial({
        color: 0xaab0c8, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0.75, depthWrite: false,
    })));
    scene.add(stars);

    // dust along four log-spiral arms, purely decorative
    const DUST = 3200;
    const dustPos = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
        const rr = 6 + Math.pow(Math.random(), 0.75) * 74;
        const arm = Math.floor(Math.random() * 4);
        const ang = (arm / 4) * TAU + (rr - 10) * 0.075 + (Math.random() - 0.5) * (0.9 + 18 / rr);
        dustPos[i * 3] = Math.cos(ang) * rr;
        dustPos[i * 3 + 1] = (Math.random() - 0.5) * (1.6 + rr * 0.05);
        dustPos[i * 3 + 2] = Math.sin(ang) * rr;
    }
    const dustGeo = track(new THREE.BufferGeometry());
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    gal.add(new THREE.Points(dustGeo, track(new THREE.PointsMaterial({
        color: 0x8f82f7, size: 0.85, sizeAttenuation: true, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending,
    }))));

    // the core: a bright star + two soft halos
    const coreMesh = new THREE.Mesh(track(new THREE.SphereGeometry(2.6, 28, 20)), track(new THREE.MeshBasicMaterial({ color: 0xfff0d2 })));
    gal.add(coreMesh);
    const halo = (color, scale, opacity) => {
        const s = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })));
        s.scale.set(scale, scale, 1);
        gal.add(s);
        return s;
    };
    halo(0xffc98a, 24, 0.95);
    const haloOuter = halo(0x7c6af7, 70, 0.5);

    // guide rings (30 days / 6 months / 1 year)
    const ringGroup = new THREE.Group();
    gal.add(ringGroup);
    function setRings(rings) {
        for (const ch of [...ringGroup.children]) {
            ringGroup.remove(ch);
            ch.geometry?.dispose();
            ch.material?.map && ch.material.map.dispose();
            ch.material?.dispose();
        }
        for (const r of rings) {
            const pts = [];
            for (let i = 0; i < 160; i++) pts.push(new THREE.Vector3(Math.cos((i / 160) * TAU) * r.radius, 0, Math.sin((i / 160) * TAU) * r.radius));
            ringGroup.add(new THREE.LineLoop(
                new THREE.BufferGeometry().setFromPoints(pts),
                new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, depthWrite: false })
            ));
            const label = textSprite(r.label);
            label.position.set(r.radius * 0.72, 0.4, -r.radius * 0.69);
            ringGroup.add(label);
        }
    }

    // ── bodies ─────────────────────────────────────────────────────────────
    const sphereGeo = track(new THREE.SphereGeometry(1, 24, 16));
    let items = [];            // { body, mesh, glow, a, d, show, mat }
    const byId = new Map();
    let labelIds = new Set();

    const marker = (color, opacity) => {
        const s = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: ringTex, color, transparent: true, opacity, depthTest: false, depthWrite: false })));
        s.visible = false; s.renderOrder = 20;
        gal.add(s);
        return s;
    };
    const hoverMark = marker(0xffffff, 0.7);
    const selectMark = marker(0xa592ff, 1);

    function clearBodies() {
        for (const it of items) {
            gal.remove(it.mesh);
            it.mesh.material.dispose();
            it.glow.material.dispose();
        }
        items = []; byId.clear();
        hover = null; selId = null;
        hoverMark.visible = selectMark.visible = false;
    }

    function setBodies(model) {
        clearBodies();
        labelIds = new Set(model.labelIds);
        setRings(model.rings);
        for (const body of model.bodies) {
            const base = new THREE.Color(body.color);
            if (body.archived) base.lerp(new THREE.Color(0x777788), 0.65);
            const mat = new THREE.MeshStandardMaterial({
                color: base, emissive: base, emissiveIntensity: 0.2 + body.glow * 0.2, roughness: 0.72, metalness: 0.05, transparent: true,
            });
            const mesh = new THREE.Mesh(sphereGeo, mat);
            mesh.position.set(body.x, body.y, body.z);
            mesh.scale.setScalar(0.001);
            const glow = new THREE.Sprite(new THREE.SpriteMaterial({
                map: glowTex, color: base, transparent: true, opacity: 0.18 + body.glow * 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
            }));
            glow.scale.set(5, 5, 1);
            mesh.add(glow);
            gal.add(mesh);
            const it = { body, mesh, glow, mat, a: 0, d: 1, show: 1, dimTo: 1, glowBase: 0.18 + body.glow * 0.5, spin: 0.1 + hash01(body.id, 6) * 0.4 };
            items.push(it);
            byId.set(body.id, it);
        }
    }

    // ── state ──────────────────────────────────────────────────────────────
    let hover = null, selId = null, labelsOn = true, paused = false, running = false, raf = 0, last = 0, time = 0;
    const cam = { theta: 0.6, phi: 1.12, dist: 300, distGoal: 120 };
    const target = new THREE.Vector3(), targetGoal = new THREE.Vector3();
    const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
    const ptr = { x: 0, y: 0, inside: false, down: false, moved: 0, button: 0, id: -1, lx: 0, ly: 0 };
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let w = 1, h = 1;

    function resize() {
        w = Math.max(1, container.clientWidth);
        h = Math.max(1, container.clientHeight);
        renderer.setSize(w, h, false);
        canvas.style.width = '100%'; canvas.style.height = '100%';
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    function setHover(item, x, y) {
        const next = item ? item.body : null;
        const prev = hover ? hover.body : null;
        if (next === prev) { if (item) cb.onHover?.(item.body, x, y); return; }
        hover = item;
        hoverMark.visible = !!item;
        canvas.style.cursor = item ? 'pointer' : 'grab';
        cb.onHover?.(next, x, y);
    }

    function pickAt(clientX, clientY) {
        const r = canvas.getBoundingClientRect();
        ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        const meshes = [];
        for (const it of items) if (it.a > 0.5 && it.dimTo > 0.5) meshes.push(it.mesh);
        const hit = ray.intersectObjects(meshes, false)[0];
        if (!hit) return null;
        return items.find(it => it.mesh === hit.object) || null;
    }

    // ── input ──────────────────────────────────────────────────────────────
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
        ptr.down = true; ptr.moved = 0; ptr.button = e.button; ptr.id = e.pointerId; ptr.lx = e.clientX; ptr.ly = e.clientY;
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', e => {
        ptr.x = e.clientX; ptr.y = e.clientY; ptr.inside = true;
        if (!ptr.down) return;
        const dx = e.clientX - ptr.lx, dy = e.clientY - ptr.ly;
        ptr.lx = e.clientX; ptr.ly = e.clientY;
        ptr.moved += Math.abs(dx) + Math.abs(dy);
        if (ptr.button === 2 || e.shiftKey) {
            camera.updateMatrixWorld();
            camera.matrixWorld.extractBasis(tmp, tmp2, new THREE.Vector3());
            const k = cam.dist * 0.0017;
            targetGoal.addScaledVector(tmp, -dx * k).addScaledVector(tmp2, dy * k);
            target.copy(targetGoal);
            if (selId) { selId = null; selectMark.visible = false; cb.onPick?.(null); }
        } else {
            cam.theta -= dx * 0.0052;
            cam.phi = Math.min(Math.PI - 0.12, Math.max(0.12, cam.phi - dy * 0.0052));
        }
    });
    const release = e => {
        if (!ptr.down) return;
        ptr.down = false;
        try { canvas.releasePointerCapture(ptr.id); } catch { /* already released */ }
        canvas.style.cursor = hover ? 'pointer' : 'grab';
        if (ptr.moved < 5 && ptr.button === 0 && e.type === 'pointerup') {
            const it = pickAt(e.clientX, e.clientY);
            if (it) select(it.body.id, true);
            else if (selId) { select(null); cb.onPick?.(null); }
        }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => { ptr.inside = false; setHover(null); });
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        cam.distGoal = Math.min(260, Math.max(14, cam.distGoal * Math.exp(e.deltaY * 0.0011)));
    }, { passive: false });
    canvas.addEventListener('dblclick', () => resetView());

    // ── public actions ─────────────────────────────────────────────────────
    function select(id, notify = false) {
        const it = id ? byId.get(id) : null;
        selId = it ? id : null;
        selectMark.visible = !!it;
        if (it) cam.distGoal = Math.min(cam.distGoal, Math.max(16, it.body.rad * 9 + 6));
        else targetGoal.set(0, 0, 0);
        if (it && notify) cb.onPick?.(it.body);
    }

    function resetView() {
        selId = null; selectMark.visible = false;
        targetGoal.set(0, 0, 0);
        cam.distGoal = 120; cam.phi = 1.12;
        cb.onPick?.(null);
    }

    const setLabels = on => { labelsOn = on; if (!on) for (const el of labelEls.values()) el.style.display = 'none'; };
    const setPaused = p => { paused = p; };
    function setDim(pred) { for (const it of items) it.dimTo = !pred || pred(it.body) ? 1 : DIM; }
    function setTime(t) { for (const it of items) it.show = t == null || it.body.createdAt <= t ? 1 : 0; }

    // ── labels (DOM, projected each frame) ─────────────────────────────────
    const labelEls = new Map();
    const labelFor = (key, text, cls) => {
        let el = labelEls.get(key);
        if (!el) {
            el = document.createElement('div');
            el.className = 'gx-label ' + (cls || '');
            el.textContent = text;
            labelLayer.appendChild(el);
            labelEls.set(key, el);
        }
        return el;
    };
    let coreLabel = 'GitHub';
    const setCoreLabel = t => { coreLabel = t; const el = labelEls.get('__core'); if (el) el.textContent = t; };

    function placeLabel(key, text, cls, worldObj, lift, show) {
        const el = labelFor(key, text, cls);
        if (!show) { el.style.display = 'none'; return; }
        worldObj.getWorldPosition(tmp);
        tmp.project(camera);
        if (tmp.z > 1 || tmp.z < -1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) { el.style.display = 'none'; return; }
        el.style.display = 'block';
        el.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * h - lift).toFixed(1)}px) translate(-50%, -100%)`;
    }

    function updateLabels() {
        if (!labelsOn) { for (const el of labelEls.values()) el.style.display = 'none'; return; }
        placeLabel('__core', coreLabel, 'core', coreMesh, 22, true);
        for (const it of items) {
            const important = labelIds.has(it.body.id) || it === hover || it.body.id === selId;
            const show = important && it.a > 0.6 && it.d > 0.5;
            if (!show && !labelEls.has(it.body.id)) continue;
            placeLabel(it.body.id, it.body.name, it.body.id === selId ? 'sel' : '', it.mesh, 10 + it.body.rad * (h / (cam.dist * 1.15)) * 0.9, show);
        }
    }

    // ── frame ──────────────────────────────────────────────────────────────
    function frame(ts) {
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
        last = ts; time += dt;

        if (!paused && !ptr.down) gal.rotation.y += dt * 0.028;
        stars.rotation.y += dt * 0.0035;
        haloOuter.material.opacity = 0.42 + Math.sin(time * 0.8) * 0.08;

        const ka = 1 - Math.exp(-dt * 6), kd = 1 - Math.exp(-dt * 8);
        for (const it of items) {
            it.a += (it.show - it.a) * ka;
            it.d += (it.dimTo - it.d) * kd;
            const vis = it.a > 0.01;
            it.mesh.visible = vis;
            if (!vis) continue;
            it.mesh.scale.setScalar(it.body.rad * it.a);
            it.mesh.position.y = it.body.y + Math.sin(time * 0.6 + it.body.phase) * 0.18;
            it.mesh.rotation.y += dt * it.spin;
            it.mat.opacity = it.d;
            it.glow.material.opacity = it.glowBase * it.d;
        }

        // markers follow their body
        const place = (m, it, k) => { if (it) { m.position.copy(it.mesh.position); m.scale.setScalar(it.body.rad * it.a * k); } };
        const selIt = selId ? byId.get(selId) : null;
        if (selIt) { place(selectMark, selIt, 3.4 + Math.sin(time * 3) * 0.12); selectMark.visible = selIt.a > 0.2; }
        if (hover && hover !== selIt) place(hoverMark, hover, 3); else hoverMark.visible = false;

        // hover picking (skipped while dragging)
        if (ptr.inside && !ptr.down) {
            const it = pickAt(ptr.x, ptr.y);
            const r = canvas.getBoundingClientRect();
            setHover(it, ptr.x - r.left, ptr.y - r.top);
        }

        // camera: follow the selected body, ease distance
        if (selIt) { selIt.mesh.getWorldPosition(tmp); targetGoal.copy(tmp); }
        target.lerp(targetGoal, 1 - Math.exp(-dt * (selIt ? 7 : 4)));
        cam.dist += (cam.distGoal - cam.dist) * (1 - Math.exp(-dt * 3.2));
        const sp = Math.sin(cam.phi);
        camera.position.set(
            target.x + cam.dist * sp * Math.sin(cam.theta),
            target.y + cam.dist * Math.cos(cam.phi),
            target.z + cam.dist * sp * Math.cos(cam.theta)
        );
        camera.lookAt(target);

        renderer.render(scene, camera);
        updateLabels();
    }

    function start() {
        if (running) return;
        running = true; last = 0;
        resize();
        raf = requestAnimationFrame(frame);
    }
    function stop() {
        running = false;
        cancelAnimationFrame(raf);
        ptr.down = false; ptr.inside = false;
        setHover(null);
    }

    function dispose() {
        stop();
        ro.disconnect();
        clearBodies();
        setRings([]);
        disposables.forEach(o => o.dispose?.());
        tex.forEach(t => t.dispose());
        renderer.dispose();
        canvas.remove();
        labelLayer.remove();
    }

    return {
        setBodies, setDim, setTime, setLabels, setPaused, setCoreLabel, select, resetView, start, stop, resize, dispose,
        get paused() { return paused; },
        get labels() { return labelsOn; },
    };
}
