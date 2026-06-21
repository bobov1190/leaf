// ═══════════════════════════════════════════════════════════════════════════════
// PDF-PPTX-VIEWER.JS — Binary file viewer: PDF (PDF.js) + PPTX (JSZip + XML)
//                      Also handles headless text extraction for AI context.
// Depends on: ui.js (escapeHtml), PDF.js CDN, JSZip CDN
// ═══════════════════════════════════════════════════════════════════════════════

const PDF_WORKER_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// ── Base64 → ArrayBuffer ──────────────────────────────────────────────────────

function base64ToArrayBuffer(b64) {
    const clean  = b64.replace(/\s/g, '');
    const binary = atob(clean);
    const buffer = new ArrayBuffer(binary.length);
    const view   = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i++) view[i] = binary.charCodeAt(i);
    return buffer;
}

// ── PDF: render to canvas + extract text ─────────────────────────────────────

/**
 * Renders a PDF into `container` using PDF.js, and extracts all text for AI.
 * @param {ArrayBuffer} arrayBuffer
 * @param {HTMLElement} container
 * @returns {Promise<string>} extracted text from all pages
 */
async function displayPDF(arrayBuffer, container) {
    if (typeof pdfjsLib === 'undefined') {
        container.innerHTML = '<div class="viewer-error">⚠ PDF.js not loaded — please refresh the page.</div>';
        return '';
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;

    container.innerHTML = `
        <div class="viewer-loading">
            <div class="spinner"></div>
            <div>Rendering PDF…</div>
        </div>`;

    try {
        // Copy the buffer so PDF.js doesn't detach it
        const pdfData    = arrayBuffer.slice(0);
        const pdf        = await pdfjsLib.getDocument({ data: pdfData }).promise;
        const totalPages = pdf.numPages;

        // ── Step 1: extract ALL text eagerly (fast, no canvas) ──────────────
        const pageTexts = new Array(totalPages);
        for (let i = 1; i <= totalPages; i++) {
            const page = await pdf.getPage(i);
            const tc   = await page.getTextContent();
            pageTexts[i - 1] = `--- Page ${i} ---\n${tc.items.map(it => it.str).join(' ')}`;
        }
        const allExtractedText = pageTexts.join('\n\n');

        // ── Step 2: build viewer shell (toolbar lives in the status bar) ────
        container.innerHTML = `
            <div class="pdf-viewer">
                <div class="pdf-pages" id="pdfPages"></div>
            </div>`;

        const pagesDiv   = container.querySelector('#pdfPages');
        let currentScale = 1.3;

        // Render a single page to its canvas
        async function renderPage(pageNum, canvas, scale) {
            const page     = await pdf.getPage(pageNum);
            const viewport = page.getViewport({ scale });
            canvas.width   = viewport.width;
            canvas.height  = viewport.height;
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        }

        // ── Step 3: build page placeholders + lazy render ────────────────────
        for (let i = 1; i <= totalPages; i++) {
            const wrapper  = document.createElement('div');
            wrapper.className        = 'pdf-page';
            wrapper.dataset.pageNum  = i;

            const numLabel = document.createElement('div');
            numLabel.className   = 'pdf-page-num';
            numLabel.textContent = `${i} / ${totalPages}`;

            const canvas  = document.createElement('canvas');
            canvas.className      = 'pdf-canvas';
            canvas.dataset.page   = i;
            canvas.dataset.status = 'pending';

            wrapper.appendChild(numLabel);
            wrapper.appendChild(canvas);
            pagesDiv.appendChild(wrapper);

            if (i <= 2) {
                // Render first two pages immediately
                canvas.dataset.status = 'rendered';
                await renderPage(i, canvas, currentScale);
            } else {
                // Lazy-render remaining pages via IntersectionObserver
                const io = new IntersectionObserver(async (entries) => {
                    for (const entry of entries) {
                        if (entry.isIntersecting && entry.target.dataset.status === 'pending') {
                            entry.target.dataset.status = 'rendering';
                            io.unobserve(entry.target);
                            await renderPage(parseInt(entry.target.dataset.page), entry.target, currentScale);
                            entry.target.dataset.status = 'rendered';
                        }
                    }
                }, { rootMargin: '300px' });
                io.observe(canvas);
            }
        }

        // ── Zoom controls ─────────────────────────────────────────────────────
        async function reRenderVisible(scale) {
            const zv = document.getElementById('pdfZoomVal');
            if (zv) zv.textContent = Math.round(scale * 100) + '%';
            const canvases = container.querySelectorAll('.pdf-canvas[data-status="rendered"]');
            for (const c of canvases) {
                await renderPage(parseInt(c.dataset.page), c, scale);
            }
        }

        // Inject PDF info into status bar, then wire up zoom buttons
        _injectPdfStatusBar(totalPages, currentScale);

        document.getElementById('pdfZoomIn').onclick = async () => {
            currentScale = Math.min(currentScale + 0.2, 3.0);
            await reRenderVisible(currentScale);
        };
        document.getElementById('pdfZoomOut').onclick = async () => {
            currentScale = Math.max(currentScale - 0.2, 0.5);
            await reRenderVisible(currentScale);
        };

        return allExtractedText;

    } catch (err) {
        console.error('[Leaf] PDF render error:', err);
        container.innerHTML = `<div class="viewer-error">⚠ Failed to render PDF: ${escapeHtml(err.message)}</div>`;
        return '';
    }
}

/**
 * Headless PDF text extraction — no DOM rendering.
 * Used when adding a PDF to AI context via @mention without opening it.
 */
async function extractPDFText(arrayBuffer) {
    if (typeof pdfjsLib === 'undefined') return '';
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
    try {
        const pdf   = await pdfjsLib.getDocument({ data: arrayBuffer.slice(0) }).promise;
        const texts = [];
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const tc   = await page.getTextContent();
            texts.push(`--- Page ${i} ---\n${tc.items.map(it => it.str).join(' ')}`);
        }
        return texts.join('\n\n');
    } catch (e) {
        console.error('[Leaf] PDF text extraction error:', e);
        return '';
    }
}

// ── PPTX: parse slides + extract text ────────────────────────────────────────

/**
 * Parses a PPTX ArrayBuffer into slide objects using JSZip + DOMParser.
 * Uses proper XML parsing to find title placeholders (p:ph type="title"|"ctrTitle").
 * @returns {Promise<Array<{num, title, body, notes}>>}
 */
async function parsePPTXSlides(arrayBuffer) {
    const zip = await JSZip.loadAsync(arrayBuffer);

    // ── Determine slide order from presentation.xml ──────────────────────────
    let slideFiles = [];
    try {
        const presXml  = await zip.files['ppt/presentation.xml']?.async('string') || '';
        const relsXml  = await zip.files['ppt/_rels/presentation.xml.rels']?.async('string') || '';
        const relMap   = {};
        for (const m of relsXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
            const target = m[2].startsWith('slides/') ? `ppt/${m[2]}` : m[2].replace('../', 'ppt/');
            relMap[m[1]] = target;
        }
        for (const m of presXml.matchAll(/r:id="([^"]+)"/g)) {
            const f = relMap[m[1]];
            if (f && /ppt\/slides\/slide\d+\.xml$/.test(f)) slideFiles.push(f);
        }
    } catch {}

    // Fallback: numeric sort
    if (!slideFiles.length) {
        slideFiles = Object.keys(zip.files)
            .filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f))
            .sort((a, b) => {
                const na = parseInt((a.match(/\d+/) || ['0'])[0]);
                const nb = parseInt((b.match(/\d+/) || ['0'])[0]);
                return na - nb;
            });
    }

    const slides  = [];
    const xmlParser = new DOMParser();

    // ── Extract all text runs from a txBody element ───────────────────────────
    function getParasFromTxBody(txBody) {
        const result = [];
        // querySelectorAll works even with namespaced tags in DOMParser output
        // but tag names include namespace prefix, so we match by local name
        const paras = txBody ? [...txBody.children].filter(n => n.localName === 'p') : [];
        for (const p of paras) {
            const text = getAllText(p).trim();
            if (text) result.push(text);
        }
        return result;
    }

    // Recursively gather all <a:t> text content from an element
    function getAllText(el) {
        let out = '';
        for (const child of el.children) {
            if (child.localName === 't') out += child.textContent;
            else out += getAllText(child);
        }
        return out;
    }

    // Find first descendant by local name (namespace-agnostic)
    function findFirst(el, localName) {
        for (const child of el.children) {
            if (child.localName === localName) return child;
            const found = findFirst(child, localName);
            if (found) return found;
        }
        return null;
    }

    // Find all descendants by local name
    function findAll(el, localName) {
        const results = [];
        for (const child of el.children) {
            if (child.localName === localName) results.push(child);
            results.push(...findAll(child, localName));
        }
        return results;
    }

    for (let idx = 0; idx < slideFiles.length; idx++) {
        const file = zip.files[slideFiles[idx]];
        if (!file) continue;

        const xmlStr = await file.async('string');
        let doc;
        try {
            doc = xmlParser.parseFromString(xmlStr, 'application/xml');
        } catch {
            slides.push({ num: idx + 1, title: '', body: [], notes: '' });
            continue;
        }

        let title = '';
        const bodyLines = [];

        // Each <p:sp> is a shape — check its placeholder type
        const shapes = findAll(doc.documentElement, 'sp');
        for (const sp of shapes) {
            const txBody = findFirst(sp, 'txBody');
            if (!txBody) continue;

            const ph     = findFirst(sp, 'ph');
            // idx="0" means title placeholder even when 'type' attribute is omitted
            const phType = ph
                ? (ph.getAttribute('type') || (ph.getAttribute('idx') === '0' ? 'title' : 'body'))
                : 'body';

            const paras = getParasFromTxBody(txBody);

            if (phType === 'title' || phType === 'ctrTitle') {
                // Title placeholder: join all paragraphs
                if (!title) title = paras.join(' ');
            } else {
                // Body / other placeholders
                bodyLines.push(...paras);
            }
        }

        // Fallback: if DOMParser found nothing (rare edge case), use regex
        if (!title && !bodyLines.length) {
            const allParas = [];
            for (const m of xmlStr.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)) {
                const runs = [...m[1].matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)]
                    .map(r => r[1]).join('').trim();
                if (runs) allParas.push(runs);
            }
            const [fb = '', ...rest] = allParas;
            title = fb;
            bodyLines.push(...rest);
        }

        // ── Extract slide images (handles image-only slides / embedded screenshots) ──
        const images = [];
        try {
            const slideFileName = slideFiles[idx].split('/').pop();
            const relsPath  = `ppt/slides/_rels/${slideFileName}.rels`;
            const relsXml   = await zip.files[relsPath]?.async('string') || '';
            const imgRelMap = {};
            for (const m of relsXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
                imgRelMap[m[1]] = m[2];
            }
            const R_NS  = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
            const picEls = findAll(doc.documentElement, 'pic');
            for (const pic of picEls) {
                const blip = findFirst(pic, 'blip');
                if (!blip) continue;
                const rId = blip.getAttributeNS(R_NS, 'embed') || blip.getAttribute('r:embed');
                if (!rId || !imgRelMap[rId]) continue;
                const target = imgRelMap[rId];
                // Resolve path relative to ppt/slides/
                let imgPath;
                if (target.startsWith('../'))      imgPath = 'ppt/' + target.slice(3);
                else if (target.startsWith('/'))   imgPath = target.slice(1);
                else                               imgPath = 'ppt/slides/' + target;
                const imgFile = zip.files[imgPath];
                if (!imgFile) continue;
                const imgData = await imgFile.async('base64');
                const ext  = imgPath.split('.').pop().toLowerCase();
                const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[ext] || 'image/png';
                images.push(`data:${mime};base64,${imgData}`);
            }
        } catch (e) {
            console.warn('[Leaf] PPTX image extraction:', e);
        }

        // Extract speaker notes
        let notes = '';
        try {
            const slideNum  = (slideFiles[idx].match(/slide(\d+)\.xml$/) || [])[1];
            const notesFile = zip.files[`ppt/notesSlides/notesSlide${slideNum}.xml`];
            if (notesFile) {
                const notesXml = await notesFile.async('string');
                const notesDoc = xmlParser.parseFromString(notesXml, 'application/xml');
                notes = findAll(notesDoc.documentElement, 't')
                    .map(t => t.textContent.trim()).filter(Boolean).join(' ');
            }
        } catch {}

        slides.push({ num: idx + 1, title, body: bodyLines, notes, images });
    }

    return slides;
}

/**
 * Renders a PPTX into `container` as slide cards + extracts text for AI.
 * @param {ArrayBuffer} arrayBuffer
 * @param {HTMLElement} container
 * @returns {Promise<string>} extracted text
 */
async function displayPPTX(arrayBuffer, container) {
    if (typeof JSZip === 'undefined') {
        container.innerHTML = '<div class="viewer-error">⚠ JSZip not loaded — please refresh the page.</div>';
        return '';
    }

    container.innerHTML = `
        <div class="viewer-loading">
            <div class="spinner"></div>
            <div>Parsing presentation…</div>
        </div>`;

    try {
        const slides = await parsePPTXSlides(arrayBuffer);

        if (!slides.length) {
            container.innerHTML = '<div class="viewer-error">⚠ No slides found in this presentation.</div>';
            return '';
        }

        const slidesHtml = slides.map(slide => {
            const hasImages = slide.images && slide.images.length > 0;
            const bodyHtml  = slide.body
                .map(line => `<div class="pptx-body-line">${escapeHtml(line)}</div>`)
                .join('');
            const imagesHtml = hasImages
                ? slide.images.map(src =>
                    `<img class="pptx-slide-img" src="${src}" loading="lazy" alt="Slide ${slide.num}">`
                  ).join('')
                : '';
            const notesHtml = slide.notes
                ? `<details class="pptx-notes">
                       <summary class="pptx-notes-label">🗒 Speaker notes</summary>
                       <div class="pptx-notes-body">${escapeHtml(slide.notes)}</div>
                   </details>`
                : '';
            const titleHtml = slide.title
                ? `<div class="pptx-slide-title">${escapeHtml(slide.title)}</div>`
                : (!hasImages ? `<div class="pptx-slide-title pptx-empty">(no title)</div>` : '');

            return `
                <div class="pptx-slide${hasImages ? ' pptx-slide--img' : ''}">
                    <div class="pptx-slide-header">
                        <span class="pptx-slide-badge">${slide.num}</span>
                        ${titleHtml}
                    </div>
                    ${imagesHtml}
                    ${bodyHtml ? `<div class="pptx-slide-body">${bodyHtml}</div>` : ''}
                    ${notesHtml}
                </div>`;
        }).join('');

        container.innerHTML = `
            <div class="pptx-viewer">
                <div class="pptx-slides">${slidesHtml}</div>
            </div>`;

        _injectPptxStatusBar(slides.length);

        // Build extracted text for AI
        const extractedText = slides.map(s => {
            const lines = [s.title, ...s.body].filter(Boolean);
            return `Slide ${s.num}:\n${lines.join('\n')}${s.notes ? '\nNotes: ' + s.notes : ''}`;
        }).join('\n\n');

        return extractedText;

    } catch (err) {
        console.error('[Leaf] PPTX parse error:', err);
        container.innerHTML = `<div class="viewer-error">⚠ Failed to parse PPTX: ${escapeHtml(err.message)}</div>`;
        return '';
    }
}

/**
 * Headless PPTX text extraction — no DOM rendering.
 */
async function extractPPTXText(arrayBuffer) {
    if (typeof JSZip === 'undefined') return '';
    try {
        const slides = await parsePPTXSlides(arrayBuffer);
        return slides.map(s => {
            const lines = [s.title, ...s.body].filter(Boolean);
            return `Slide ${s.num}:\n${lines.join('\n')}${s.notes ? '\nNotes: ' + s.notes : ''}`;
        }).join('\n\n');
    } catch (e) {
        console.error('[Leaf] PPTX text extraction error:', e);
        return '';
    }
}

// ── Status-bar helpers for viewer mode ────────────────────────────────────────

/**
 * Injects viewer info (page/slide count + zoom + AI badge) into the status bar.
 * Sets window._leafViewerMode = true so renderer.js can restore the bar on exit.
 */
function _injectViewerStatusBar(count, unit, extraHtml) {
    window._leafViewerMode = true;

    const linksText = document.getElementById('statusLinksText');
    const wordsItem = document.getElementById('statusWords');
    const statusSep = document.querySelector('#statusBar > .status-sep');
    const statusMode = document.getElementById('statusMode');

    if (linksText) linksText.textContent = `${count} ${unit}${count !== 1 ? 's' : ''}`;
    if (wordsItem)  wordsItem.style.display = 'none';
    if (statusSep)  statusSep.style.display = 'none';
    if (statusMode) {
        statusMode.classList.remove('editing');
        statusMode.innerHTML = extraHtml || '';
    }
}

function _injectPdfStatusBar(totalPages, initialScale) {
    _injectViewerStatusBar(
        totalPages, 'page',
        `<div class="pdf-zoom-controls" style="margin-right:6px">` +
            `<button class="pdf-zoom-btn" id="pdfZoomOut" title="Zoom out">−</button>` +
            `<span class="pdf-zoom-val" id="pdfZoomVal">${Math.round(initialScale * 100)}%</span>` +
            `<button class="pdf-zoom-btn" id="pdfZoomIn" title="Zoom in">+</button>` +
        `</div>` +
        `<span class="viewer-ai-badge">🤖 AI ready</span>`
    );
}

function _injectPptxStatusBar(slideCount) {
    _injectViewerStatusBar(
        slideCount, 'slide',
        `<span class="viewer-ai-badge">🤖 AI ready</span>`
    );
}
