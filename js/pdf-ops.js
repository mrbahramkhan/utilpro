/*! UtilPro PDF operations — thin wrappers around pdf-lib.
 *  Browser: load libs/pdf-lib.min.js first (global PDFLib).  Node: require('pdf-lib').
 *  Every function takes and returns Uint8Array and never touches the DOM,
 *  so the same code is unit-tested in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('pdf-lib'));
  else root.PdfOps = factory(root.PDFLib);
}(typeof self !== 'undefined' ? self : this, function (PDFLib) {
  'use strict';
  const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;

  class OpError extends Error { constructor(m) { super(m); this.name = 'OpError'; } }
  const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);

  async function loadDoc(bytes, label) {
    const prefix = label ? label + ': ' : '';
    try { return await PDFDocument.load(bytes, { updateMetadata: false }); }
    catch (e) {
      if (/encrypt/i.test(String(e && e.message))) {
        throw new OpError(prefix + 'this PDF is password-protected. Remove the password first.');
      }
      throw new OpError(prefix + 'could not read this PDF (the file may be damaged or not a PDF).');
    }
  }

  /** "1-3, 5, 8-10" -> [0,1,2,4,7,8,9] (0-based). */
  function parsePageList(str, total, opts) {
    const allowRepeat = !!(opts && opts.allowRepeat);
    if (!str || !String(str).trim()) throw new OpError('Enter page numbers, for example 1-3, 5, 8-10.');
    const out = []; const seen = new Set();
    for (const raw of String(str).split(',')) {
      const tok = raw.trim(); if (!tok) continue;
      const m = tok.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!m) throw new OpError('"' + tok + '" is not a valid page or range.');
      const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
      if (a < 1 || b < 1 || a > total || b > total) throw new OpError('Page ' + Math.max(a, b) + ' is outside this document (it has ' + total + ' pages).');
      if (a > b) throw new OpError('Range "' + tok + '" is backwards.');
      for (let p = a; p <= b; p++) { if (allowRepeat || !seen.has(p)) { seen.add(p); out.push(p - 1); } }
    }
    if (!out.length) throw new OpError('No pages selected.');
    return out;
  }

  async function subsetDoc(src, indices) {
    const out = await PDFDocument.create();
    const pages = await out.copyPages(src, indices);
    pages.forEach(function (p) { out.addPage(p); });
    return out;
  }

  /* ---------- organise ---------- */
  async function mergePdfs(list) {
    if (!list || list.length < 2) throw new OpError('Add at least two PDF files to merge.');
    const out = await PDFDocument.create();
    for (const item of list) {
      const src = await loadDoc(item.bytes, item.name);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach(function (p) { out.addPage(p); });
    }
    return out.save();
  }

  /** mode: 'ranges' (each comma-separated range becomes one file) | 'every' | 'all' | 'half'. */
  async function splitPdf(bytes, mode, value) {
    const src = await loadDoc(bytes); const n = src.getPageCount();
    const groups = [];
    if (mode === 'ranges') {
      const toks = String(value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      if (!toks.length) throw new OpError('Enter ranges such as 1-3, 4-7.');
      toks.forEach(function (t) { groups.push({ label: t.replace(/\s+/g, ''), idx: parsePageList(t, n) }); });
    } else if (mode === 'every') {
      const k = parseInt(value, 10);
      if (!(k >= 1)) throw new OpError('Pages per file must be 1 or more.');
      for (let s = 0; s < n; s += k) { const e = Math.min(s + k, n); groups.push({ label: (s + 1 === e) ? String(e) : (s + 1) + '-' + e, idx: range(s, e) }); }
    } else if (mode === 'all') {
      for (let i = 0; i < n; i++) groups.push({ label: String(i + 1), idx: [i] });
    } else if (mode === 'half') {
      if (n < 2) throw new OpError('This PDF has only one page.');
      const h = Math.ceil(n / 2);
      groups.push({ label: '1-' + h, idx: range(0, h) }, { label: (h + 1) + '-' + n, idx: range(h, n) });
    } else throw new OpError('Unknown split mode.');
    const outputs = [];
    for (let i = 0; i < groups.length; i++) {
      const d = await subsetDoc(src, groups[i].idx);
      outputs.push({ name: 'part-' + (i + 1) + '_pages-' + groups[i].label + '.pdf', bytes: await d.save() });
    }
    return outputs;
  }

  async function extractPages(bytes, str) {
    const src = await loadDoc(bytes);
    return (await subsetDoc(src, parsePageList(str, src.getPageCount()))).save();
  }

  async function deletePages(bytes, str) {
    const src = await loadDoc(bytes); const n = src.getPageCount();
    const drop = new Set(parsePageList(str, n));
    const keep = range(0, n).filter(function (i) { return !drop.has(i); });
    if (!keep.length) throw new OpError('You cannot delete every page.');
    return (await subsetDoc(src, keep)).save();
  }

  async function reorderPages(bytes, str) {
    const src = await loadDoc(bytes); const n = src.getPageCount();
    const order = parsePageList(str, n, { allowRepeat: true });
    if (order.length !== n || new Set(order).size !== n) throw new OpError('List every page from 1 to ' + n + ' exactly once, in the new order.');
    return (await subsetDoc(src, order)).save();
  }

  async function rotatePages(bytes, deg, scope, rangeStr) {
    const doc = await loadDoc(bytes); const n = doc.getPageCount();
    let idx;
    if (scope === 'odd') idx = range(0, n).filter(function (i) { return i % 2 === 0; });
    else if (scope === 'even') idx = range(0, n).filter(function (i) { return i % 2 === 1; });
    else if (scope === 'range') idx = parsePageList(rangeStr, n);
    else idx = range(0, n);
    if (!idx.length) throw new OpError('No pages match that selection.');
    idx.forEach(function (i) {
      const p = doc.getPage(i);
      p.setRotation(degrees((((p.getRotation().angle + deg) % 360) + 360) % 360));
    });
    return doc.save();
  }

  /* ---------- geometry: place text at a point of the VISIBLE page, even if the page is rotated ---------- */
  function pageRotation(page) { return ((page.getRotation().angle % 360) + 360) % 360; }
  function visibleSize(page) {
    const mb = page.getMediaBox(); const R = pageRotation(page);
    return (R === 90 || R === 270) ? { w: mb.height, h: mb.width } : { w: mb.width, h: mb.height };
  }
  function toUnrotated(page, vx, vy) {
    const mb = page.getMediaBox(); const W = mb.width, H = mb.height; const R = pageRotation(page);
    let x, y;
    if (R === 0) { x = vx; y = vy; }
    else if (R === 90) { x = W - vy; y = vx; }
    else if (R === 180) { x = W - vx; y = H - vy; }
    else { x = vy; y = H - vx; }
    return { x: mb.x + x, y: mb.y + y };
  }
  /** anchor: 'left' | 'center' | 'right' (relative to the text); angle = degrees counter-clockwise as seen by the reader. */
  function drawVisibleText(page, text, font, size, o) {
    const w = font.widthOfTextAtSize(text, size);
    const ax = o.anchor === 'center' ? w / 2 : o.anchor === 'right' ? w : 0;
    const ay = o.anchor === 'center' ? size * 0.3 : 0;
    const total = (o.angle || 0) + pageRotation(page);
    const t = total * Math.PI / 180;
    const p = toUnrotated(page, o.vx, o.vy);
    page.drawText(text, {
      x: p.x - (ax * Math.cos(t) - ay * Math.sin(t)),
      y: p.y - (ax * Math.sin(t) + ay * Math.cos(t)),
      size: size, font: font, color: o.color, opacity: o.opacity, rotate: degrees(total)
    });
  }
  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    const v = m ? parseInt(m[1], 16) : 0x999999;
    return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
  }

  /* ---------- edit ---------- */
  /** position: bc | br | bl | tc | tr | tl; format: n | dash | page | of */
  async function addPageNumbers(bytes, o) {
    o = o || {};
    const position = o.position || 'bc', format = o.format || 'n';
    const start = parseInt(o.start, 10) >= 0 ? parseInt(o.start, 10) : 1;
    const size = parseInt(o.size, 10) || 10;
    const doc = await loadDoc(bytes); const font = await doc.embedFont(StandardFonts.Helvetica);
    const n = doc.getPageCount(); const M = 28; const color = rgb(0.15, 0.15, 0.15);
    doc.getPages().forEach(function (page, i) {
      const num = start + i; const vis = visibleSize(page);
      const label = format === 'dash' ? '\u2013 ' + num + ' \u2013' : format === 'page' ? 'Page ' + num
        : format === 'of' ? num + ' of ' + (start + n - 1) : String(num);
      const horiz = position.charAt(1), top = position.charAt(0) === 't';
      const vx = horiz === 'l' ? M : horiz === 'r' ? vis.w - M : vis.w / 2;
      const vy = top ? vis.h - M - size : M;
      drawVisibleText(page, label, font, size, { vx: vx, vy: vy, anchor: horiz === 'l' ? 'left' : horiz === 'r' ? 'right' : 'center', color: color, opacity: 1 });
    });
    return doc.save();
  }

  /** position: center | top-left | top-right | bottom-left | bottom-right | tile */
  async function addWatermark(bytes, o) {
    o = o || {};
    const text = String(o.text || '').trim();
    if (!text) throw new OpError('Enter the watermark text.');
    const position = o.position || 'center';
    const opacity = Math.min(1, Math.max(0.05, Number(o.opacity) || 0.3));
    const color = hexToRgb(o.color);
    const doc = await loadDoc(bytes); const font = await doc.embedFont(StandardFonts.HelveticaBold);
    let base;
    try { base = font.widthOfTextAtSize(text, 1); }
    catch (e) { throw new OpError('Watermark text supports Latin letters, numbers and common symbols only.'); }
    doc.getPages().forEach(function (page) {
      const vis = visibleSize(page);
      if (position === 'center') {
        const s = o.fontSize || Math.max(12, Math.min(120, (Math.min(vis.w, vis.h) * Math.SQRT2 * 0.8) / base));
        drawVisibleText(page, text, font, s, { vx: vis.w / 2, vy: vis.h / 2, angle: 45, anchor: 'center', color: color, opacity: opacity });
      } else if (position === 'tile') {
        const s = o.fontSize || 22, w = base * s, stepX = w + 90, stepY = 110; let count = 0;
        for (let y = 40, row = 0; y < vis.h + stepY && count < 400; y += stepY, row++) {
          for (let x = (row % 2) * stepX / 2 - stepX / 2; x < vis.w + stepX && count < 400; x += stepX) {
            drawVisibleText(page, text, font, s, { vx: x, vy: y, angle: 30, anchor: 'left', color: color, opacity: opacity }); count++;
          }
        }
      } else {
        const M = 36, s = o.fontSize || 28;
        const spots = {
          'top-left': [M, vis.h - M - s, 'left'], 'top-right': [vis.w - M, vis.h - M - s, 'right'],
          'bottom-left': [M, M, 'left'], 'bottom-right': [vis.w - M, M, 'right']
        };
        const sp = spots[position] || spots['bottom-right'];
        drawVisibleText(page, text, font, s, { vx: sp[0], vy: sp[1], anchor: sp[2], color: color, opacity: opacity });
      }
    });
    return doc.save();
  }

  /** Lossless clean-up: re-writes the file structure. Savings depend entirely on the file, so callers must show the real numbers. */
  async function optimizePdf(bytes) {
    const doc = await loadDoc(bytes);
    const out = await doc.save({ useObjectStreams: true });
    return { bytes: out, before: bytes.length, after: out.length };
  }

  /** images: [{bytes:Uint8Array, kind:'jpg'|'png'}] */
  async function imagesToPdf(images, o) {
    o = o || {};
    if (!images || !images.length) throw new OpError('Add at least one image.');
    const size = o.size || 'a4', orientation = o.orientation || 'auto';
    const M = ({ none: 0, small: 28, medium: 57 })[o.margin || 'small'];
    const SIZES = { a4: [595.28, 841.89], letter: [612, 792], a3: [841.89, 1190.55] };
    const doc = await PDFDocument.create();
    for (const im of images) {
      const img = im.kind === 'png' ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes);
      let pw, ph, dw, dh;
      if (size === 'fit') {
        dw = Math.min(img.width * 0.75, 14000); dh = dw * img.height / img.width;
        if (dh > 14000) { dh = 14000; dw = dh * img.width / img.height; }
        pw = dw + 2 * M; ph = dh + 2 * M;
      } else {
        pw = (SIZES[size] || SIZES.a4)[0]; ph = (SIZES[size] || SIZES.a4)[1];
        const landscape = orientation === 'landscape' || (orientation === 'auto' && img.width > img.height);
        if (landscape !== (pw > ph)) { const t = pw; pw = ph; ph = t; }
        const s = Math.min((pw - 2 * M) / img.width, (ph - 2 * M) / img.height);
        dw = img.width * s; dh = img.height * s;
      }
      const page = doc.addPage([pw, ph]);
      page.drawImage(img, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
    }
    return doc.save();
  }

  async function pdfInfo(bytes) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
    const version = (head.match(/%PDF-(\d\.\d)/) || [])[1] || 'unknown';
    let doc;
    try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); }
    catch (e) {
      if (/encrypt/i.test(String(e && e.message))) return { version: version, encrypted: true, size: bytes.length };
      throw new OpError('This does not look like a readable PDF.');
    }
    const n = doc.getPageCount(); let first = null;
    if (n) { const s = doc.getPage(0).getSize(); first = { w: Math.round(s.width), h: Math.round(s.height) }; }
    return {
      version: version, encrypted: false, size: bytes.length, pages: n, firstPage: first,
      title: doc.getTitle() || '', author: doc.getAuthor() || '', subject: doc.getSubject() || '',
      creator: doc.getCreator() || '', producer: doc.getProducer() || '',
      created: doc.getCreationDate() || null, modified: doc.getModificationDate() || null
    };
  }

  return {
    OpError: OpError, parsePageList: parsePageList, mergePdfs: mergePdfs, splitPdf: splitPdf,
    extractPages: extractPages, deletePages: deletePages, reorderPages: reorderPages, rotatePages: rotatePages,
    addPageNumbers: addPageNumbers, addWatermark: addWatermark, optimizePdf: optimizePdf,
    imagesToPdf: imagesToPdf, pdfInfo: pdfInfo
  };
}));
