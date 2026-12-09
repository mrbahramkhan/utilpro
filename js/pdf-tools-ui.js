/*! UtilPro — PDF tools page controller.
 *  Wires the panels to PdfOps (pdf-lib) and PdfConvert (PDF.js / SheetJS / JSZip).
 *  Everything here runs in the visitor's browser; no file is uploaded by these tools. */
(function () {
  'use strict';
  var Ops = window.PdfOps, Conv = window.PdfConvert;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmtSize = function (n) { return n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(2) + ' MB'; };
  var val = function (id) { var e = $(id); return e ? e.value : ''; };
  var stem = function (f) { return String(f.name || 'file').replace(/\.[^.]+$/, ''); };

  /* ---------- tool catalogue ---------- */
  var T = {
    merge:    { i: '🔗', bg: '#dbeafe', t: 'Merge PDF', s: 'Combine several PDFs into one. Use the arrows to set the order.', g: ['Any number of files', 'Set the order', 'Private'], k: 'pdf', multi: true, min: 2, btn: '🔗 Merge PDFs' },
    split:    { i: '✂️', bg: '#ffedd5', t: 'Split PDF', s: 'Split by page ranges, every N pages, one page per file, or in half.', g: ['Page ranges', 'Every N pages', 'ZIP download'], k: 'pdf', btn: '✂️ Split PDF' },
    extract:  { i: '📑', bg: '#dcfce7', t: 'Extract Pages', s: 'Keep only the pages you list, in the order you list them.', g: ['Ranges like 1-3, 7', 'Private'], k: 'pdf', btn: '📑 Extract pages' },
    reorder:  { i: '🔀', bg: '#fef3c7', t: 'Reorder Pages', s: 'Type the page numbers in the order you want. Every page must appear once.', g: ['Custom order', 'Private'], k: 'pdf', btn: '🔀 Reorder pages' },
    delete:   { i: '🗑️', bg: '#fee2e2', t: 'Delete Pages', s: 'Remove pages you do not need. Your original file is not changed.', g: ['Ranges like 2, 4-6', 'Private'], k: 'pdf', btn: '🗑️ Delete pages' },
    img2pdf:  { i: '🖼️', bg: '#ede9fe', t: 'Images to PDF', s: 'Turn JPG, PNG, WebP, GIF or BMP images into one PDF, one image per page.', g: ['A4 / Letter / A3 / fit', 'Set the order', 'Private'], k: 'img', multi: true, min: 1, btn: '📄 Create PDF' },
    pdf2jpg:  { i: '📸', bg: '#fce7f3', t: 'PDF to JPG', s: 'Render every page as a JPG image and download them as a ZIP.', g: ['72–300 DPI', 'ZIP download', 'Private'], k: 'pdf', btn: '📸 Convert to JPG' },
    pdf2png:  { i: '🖼️', bg: '#e0e7ff', t: 'PDF to PNG', s: 'Render every page as a PNG image and download them as a ZIP.', g: ['72–300 DPI', 'ZIP download', 'Private'], k: 'pdf', btn: '🖼️ Convert to PNG' },
    pdf2word: { i: '📄', bg: '#dbeafe', t: 'PDF to Word', s: 'Extracts text and detected tables into an editable .docx. Images and exact layout are not kept.', g: ['Editable DOCX', 'Tables detected', 'Private'], k: 'pdf', btn: '📄 Convert to Word' },
    pdf2excel:{ i: '📊', bg: '#dcfce7', t: 'PDF to Excel', s: 'Detects tables from the text positions and writes an .xlsx. Scanned PDFs need OCR and are not supported.', g: ['Table detection', 'Numbers as numbers', 'Private'], k: 'pdf', btn: '📊 Convert to Excel' },
    pdf2txt:  { i: '📋', bg: '#fef3c7', t: 'PDF to Text', s: 'Extracts the selectable text. Table rows are separated by tabs.', g: ['Copy or download', 'Private'], k: 'pdf', btn: '📋 Extract text' },
    compress: { i: '🗜️', bg: '#dcfce7', t: 'Compress PDF', s: 'Lossless clean-up of the PDF structure. It shrinks files with redundant data; image-heavy PDFs often stay the same size.', g: ['Lossless', 'Real before/after size', 'Private'], k: 'pdf', btn: '🗜️ Optimize PDF' },
    rotate:   { i: '🔄', bg: '#ccfbf1', t: 'Rotate PDF', s: 'Rotate all, odd, even or selected pages by 90°, 180° or 270°.', g: ['Page selection', 'Private'], k: 'pdf', btn: '🔄 Rotate PDF' },
    watermark:{ i: '💧', bg: '#fce7f3', t: 'Add Watermark', s: 'Stamp a text watermark on every page (Latin letters, numbers and common symbols).', g: ['Position', 'Opacity', 'Colour'], k: 'pdf', btn: '💧 Add watermark' },
    pagenums: { i: '🔢', bg: '#fef3c7', t: 'Add Page Numbers', s: 'Number every page, including rotated ones.', g: ['Position', 'Format', 'Start number'], k: 'pdf', btn: '🔢 Add page numbers' },
    info:     { i: 'ℹ️', bg: '#e0e7ff', t: 'PDF Info', s: 'Pages, size, PDF version, author, dates and encryption status.', g: ['Instant', 'Private'], k: 'pdf', btn: 'ℹ️ Show PDF info' },
    protect:  { i: '🔐', bg: '#fee2e2', t: 'Protect PDF', s: 'Password protection.', soon: true },
    unlock:   { i: '🔓', bg: '#dcfce7', t: 'Unlock PDF', s: 'Remove a password you know.', soon: true },
    word2pdf: { i: '📝', bg: '#dbeafe', t: 'Word to PDF', s: 'Convert .docx to PDF.', ext: true },
    excel2pdf:{ i: '📊', bg: '#dcfce7', t: 'Excel to PDF', s: 'Convert spreadsheets to PDF.', ext: true },
    html2pdf: { i: '🌐', bg: '#ede9fe', t: 'HTML to PDF', s: 'Convert a web page to PDF.', ext: true },
    pdf2ppt:  { i: '📽️', bg: '#ffedd5', t: 'PDF to PowerPoint', s: 'Convert PDF to slides.', ext: true },
    sign:     { i: '✍️', bg: '#fce7f3', t: 'Sign PDF', s: 'Add a signature.', ext: true },
    redact:   { i: '⬛', bg: '#f1f5f9', t: 'Redact PDF', s: 'Permanently black out content.', ext: true },
    crop:     { i: '✂️', bg: '#cffafe', t: 'Crop PDF', s: 'Crop page margins.', ext: true },
    repair:   { i: '🔧', bg: '#f8fafc', t: 'Repair PDF', s: 'Fix damaged PDF files.', ext: true }
  };
  var EXT_LINKS = [['SmallPDF', 'https://smallpdf.com'], ['iLovePDF', 'https://www.ilovepdf.com'], ['PDF24 Tools', 'https://tools.pdf24.org']];
  var COLORS = ['#999999', '#dc2626', '#1a73e8', '#000000'];

  /* ---------- state ---------- */
  var files = {}, meta = {}, urls = {}, current = 'merge';

  /* ---------- panel markup ---------- */
  function shell(id, inner) {
    var t = T[id];
    return '<div class="tool-card"><div class="tool-header"><div class="tool-icon-wrap" style="background:' + t.bg + '">' + t.i + '</div><div>' +
      '<h2 style="margin:0 0 3px">' + esc(t.t) + '</h2><p style="margin:0;color:var(--text-light);font-size:.86rem">' + esc(t.s) + '</p>' +
      (t.g ? '<div class="feat-tags">' + t.g.map(function (g) { return '<span class="feat-tag">' + esc(g) + '</span>'; }).join('') + '</div>' : '') +
      '</div></div><div class="tool-body">' + inner + '</div></div>';
  }
  function drop(id) {
    var t = T[id], img = t.k === 'img';
    return '<div class="dropzone" id="dz-' + id + '"><input type="file" id="in-' + id + '" accept="' + (img ? 'image/*' : '.pdf,application/pdf') + '"' + (t.multi ? ' multiple' : '') + '>' +
      '<div class="dz-icon">📂</div><div class="dz-title">Drop ' + (img ? 'images' : (t.multi ? 'PDF files' : 'a PDF')) + ' here or click to browse</div>' +
      '<div class="dz-sub">' + (img ? 'JPG, PNG, WebP, GIF, BMP' : 'PDF files only') + ' · processed in your browser</div><div class="dz-btn">Browse files</div></div>' +
      '<div class="file-list" id="fl-' + id + '"></div>';
  }
  function opt(label, inner, hint) { return '<div class="opt"><label>' + label + '</label>' + inner + (hint ? '<p style="font-size:.76rem;color:var(--text-light);margin:4px 0 0">' + hint + '</p>' : '') + '</div>'; }
  function sel(id, items, def) { return '<select id="' + id + '">' + items.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === def ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>'; }
  function runBlock(id) {
    return '<button class="action-btn" id="btn-' + id + '" onclick="PdfUI.run(\'' + id + '\')" disabled>' + T[id].btn + '</button>' +
      '<div class="status" id="st-' + id + '" role="status" aria-live="polite"></div><div id="res-' + id + '"></div>' +
      '<div class="sec-note">🔒 <span>This tool runs inside your browser. Your file is not uploaded.</span></div>';
  }
  var OPTS = {
    split: function () {
      return '<div class="opts">' + opt('Split method', sel('split-method', [['ranges', 'Custom ranges (one file per range)'], ['every', 'Every N pages'], ['all', 'One file per page'], ['half', 'Split in half']], 'ranges')) +
        opt('Ranges / N', '<input type="text" id="split-value" placeholder="e.g. 1-3, 4-7">', 'Separate ranges with commas. Ignored for “one file per page” and “half”.') + '</div>';
    },
    extract: function () { return '<div class="opts">' + opt('Pages to keep', '<input type="text" id="pages-value" placeholder="e.g. 1, 3-5, 8">', 'Comma-separated pages or ranges.') + '</div>'; },
    delete: function () { return '<div class="opts">' + opt('Pages to delete', '<input type="text" id="pages-value" placeholder="e.g. 2, 4-6">', 'These pages are removed from the new file.') + '</div>'; },
    reorder: function () { return '<div class="opts">' + opt('New page order', '<input type="text" id="pages-value" placeholder="e.g. 3, 1, 2, 4">', 'List every page exactly once. The page count is shown next to your file.') + '</div>'; },
    rotate: function () {
      return '<div class="opts">' + opt('Angle', sel('rot-angle', [['90', '90° clockwise'], ['180', '180°'], ['270', '90° counter-clockwise']], '90')) +
        opt('Pages', sel('rot-scope', [['all', 'All pages'], ['odd', 'Odd pages'], ['even', 'Even pages'], ['range', 'Custom range']], 'all')) +
        opt('Range (if custom)', '<input type="text" id="rot-range" placeholder="e.g. 1, 3, 5-8">') + '</div>';
    },
    watermark: function () {
      return '<div class="opts">' + opt('Watermark text', '<input type="text" id="wm-text" value="CONFIDENTIAL" maxlength="60">', 'Latin letters, numbers and common symbols.') +
        opt('Position', sel('wm-pos', [['center', 'Centre (diagonal)'], ['tile', 'Tiled'], ['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right']], 'center')) +
        opt('Opacity: <span id="wm-op-val">30%</span>', '<input type="range" id="wm-op" min="5" max="80" value="30" oninput="document.getElementById(\'wm-op-val\').textContent=this.value+\'%\'">') +
        opt('Colour', '<div style="display:flex;gap:8px;align-items:center">' + COLORS.map(function (c) { return '<button type="button" title="' + c + '" onclick="document.getElementById(\'wm-color\').value=\'' + c + '\'" style="width:28px;height:28px;border-radius:6px;border:2px solid var(--border);background:' + c + ';cursor:pointer"></button>'; }).join('') +
          '<input type="color" id="wm-color" value="#999999" style="width:34px;height:30px;padding:0;border:2px solid var(--border);border-radius:6px"></div>') + '</div>';
    },
    pagenums: function () {
      return '<div class="opts">' + opt('Position', sel('pn-pos', [['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']], 'bc')) +
        opt('Format', sel('pn-fmt', [['n', '1, 2, 3…'], ['dash', '– 1 –, – 2 –…'], ['page', 'Page 1, Page 2…'], ['of', '1 of 10, 2 of 10…']], 'n')) +
        opt('Start number', '<input type="number" id="pn-start" value="1" min="0">') +
        opt('Font size', sel('pn-size', [['9', '9 pt'], ['10', '10 pt'], ['12', '12 pt'], ['14', '14 pt']], '10')) + '</div>';
    },
    img2pdf: function () {
      return '<div class="opts">' + opt('Page size', sel('i2p-size', [['a4', 'A4'], ['letter', 'US Letter'], ['a3', 'A3'], ['fit', 'Fit to image']], 'a4')) +
        opt('Orientation', sel('i2p-orient', [['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], 'auto')) +
        opt('Margin', sel('i2p-margin', [['none', 'None'], ['small', 'Small (10 mm)'], ['medium', 'Medium (20 mm)']], 'small')) + '</div>';
    },
    pdf2jpg: function () {
      return '<div class="opts">' + opt('Resolution', sel('img-dpi', [['72', '72 DPI (screen)'], ['150', '150 DPI (standard)'], ['200', '200 DPI'], ['300', '300 DPI (print)']], '150')) +
        opt('JPG quality: <span id="img-q-val">90%</span>', '<input type="range" id="img-q" min="50" max="100" value="90" oninput="document.getElementById(\'img-q-val\').textContent=this.value+\'%\'">') + '</div>';
    },
    pdf2png: function () { return '<div class="opts">' + opt('Resolution', sel('img-dpi', [['72', '72 DPI (screen)'], ['150', '150 DPI (standard)'], ['200', '200 DPI'], ['300', '300 DPI (print)']], '150'), 'High DPI on long PDFs needs a lot of memory.') + '</div>'; },
    pdf2excel: function () {
      return '<div class="opts">' + opt('Sheets', sel('xl-sheets', [['one', 'All pages on one sheet'], ['multi', 'One sheet per page']], 'one')) +
        opt('Numbers', sel('xl-num', [['yes', 'Convert number-like text to numbers'], ['no', 'Keep everything as text']], 'yes'), 'IDs with leading zeros and long digit strings (phone, CNIC) always stay text.') + '</div>';
    }
  };
  function panelHtml(id) {
    var t = T[id];
    if (t.soon) {
      return shell(id, '<div class="delegate-box"><div class="big-icon">🚧</div><h3 style="margin-bottom:8px">Not available yet</h3>' +
        '<p style="color:var(--text-light);font-size:.9rem;max-width:460px;margin:0 auto">Real PDF encryption needs a dedicated library that this site does not include yet. ' +
        'We would rather leave the tool out than give you a file that only looks protected.</p></div>');
    }
    if (t.ext) {
      return shell(id, '<div class="delegate-box"><div class="big-icon">🔗</div><h3 style="margin-bottom:8px">' + esc(t.t) + ' is not built into UtilPro</h3>' +
        '<p style="color:var(--text-light);font-size:.9rem;max-width:460px;margin:0 auto">This needs server-side processing. Independent services offer it — your file is uploaded to them, and their own limits and privacy terms apply.</p>' +
        '<div class="ext-links">' + EXT_LINKS.map(function (l, i) { return '<a class="ext-link" rel="noopener noreferrer" target="_blank" href="' + l[1] + '" style="background:' + ['#e55959', '#e74c3c', '#2c3e50'][i] + '">' + l[0] + ' →</a>'; }).join('') + '</div></div>');
    }
    var intro = id === 'compress' ? '<div class="warning-box"><p>Expect small savings. This is a lossless clean-up, not image re-compression: a file that is already compact will not shrink, and the tool will tell you so instead of inventing a percentage.</p></div>' : '';
    return shell(id, drop(id) + intro + (OPTS[id] ? OPTS[id]() : '') + runBlock(id));
  }

  /* ---------- files ---------- */
  function accept(id, f) {
    return T[id].k === 'img' ? /^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|bmp)$/i.test(f.name) : f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  }
  function addFiles(id, list) {
    var t = T[id], rejected = 0;
    if (!files[id]) files[id] = [];
    Array.prototype.forEach.call(list, function (f) {
      if (!accept(id, f)) { rejected++; return; }
      if (!t.multi) { files[id] = [f]; meta[id] = {}; return; }
      if (!files[id].some(function (x) { return x.name === f.name && x.size === f.size && x.lastModified === f.lastModified; })) files[id].push(f);
    });
    if (rejected) toast('Skipped ' + rejected + ' file' + (rejected > 1 ? 's' : '') + ' that ' + (rejected > 1 ? 'are' : 'is') + ' not ' + (t.k === 'img' ? 'an image' : 'a PDF') + '.');
    clearOutput(id); renderFiles(id); annotate(id);
  }
  async function annotate(id) {
    if (T[id].k !== 'pdf' || T[id].multi) return;
    var f = (files[id] || [])[0]; if (!f) return;
    meta[id] = meta[id] || {};
    try {
      var info = await Ops.pdfInfo(new Uint8Array(await f.arrayBuffer()));
      meta[id][f.name] = info.encrypted ? 'password-protected (not supported)' : info.pages + ' page' + (info.pages === 1 ? '' : 's');
    } catch (e) { meta[id][f.name] = 'not a readable PDF'; }
    if (current === id) renderFiles(id);
  }
  function renderFiles(id) {
    var el = $('fl-' + id), list = files[id] || [], t = T[id]; if (!el) return;
    var ordered = t.multi && list.length > 1;
    el.innerHTML = list.map(function (f, i) {
      var m = meta[id] && meta[id][f.name];
      return '<div class="file-item"><span>' + (t.k === 'img' ? '🖼️' : '📄') + '</span><span class="fi-name">' + esc(f.name) + '</span>' +
        '<span class="fi-size">' + fmtSize(f.size) + (m ? ' · ' + esc(m) : '') + '</span>' +
        (ordered ? '<button class="fi-rm" title="Move up" onclick="PdfUI.move(\'' + id + '\',' + i + ',-1)"' + (i === 0 ? ' disabled' : '') + '>↑</button><button class="fi-rm" title="Move down" onclick="PdfUI.move(\'' + id + '\',' + i + ',1)"' + (i === list.length - 1 ? ' disabled' : '') + '>↓</button>' : '') +
        '<button class="fi-rm" title="Remove" onclick="PdfUI.remove(\'' + id + '\',' + i + ')">✕</button></div>';
    }).join('');
    var b = $('btn-' + id); if (b) b.disabled = list.length < (t.min || 1);
  }
  function move(id, i, d) { var l = files[id], j = i + d; if (j < 0 || j >= l.length) return; var x = l[i]; l[i] = l[j]; l[j] = x; clearOutput(id); renderFiles(id); }
  function remove(id, i) { files[id].splice(i, 1); clearOutput(id); renderFiles(id); }

  /* ---------- output ---------- */
  function clearOutput(id) {
    (urls[id] || []).forEach(function (u) { URL.revokeObjectURL(u); }); urls[id] = [];
    var r = $('res-' + id), s = $('st-' + id); if (r) r.innerHTML = ''; if (s) s.textContent = '';
  }
  function mk(id, blobOrBytes, mime) {
    var b = blobOrBytes instanceof Blob ? blobOrBytes : new Blob([blobOrBytes], { type: mime || 'application/pdf' });
    var u = URL.createObjectURL(b); (urls[id] = urls[id] || []).push(u); return u;
  }
  async function showResult(id, r) {
    var html = '<div class="result-ok show"><h4>✅ ' + esc(r.title || 'Done') + '</h4>' + (r.info ? '<p style="font-size:.88rem;color:var(--text-mid);margin-bottom:6px">' + r.info + '</p>' : '') + (r.html || '');
    var outs = r.outputs || [];
    if (outs.length) {
      html += '<div class="out-list">' + outs.map(function (o) {
        return '<a class="dl-btn" href="' + mk(id, o.blob || o.bytes, o.mime) + '" download="' + esc(o.name) + '">⬇️ ' + esc(o.name) + '</a>';
      }).join('') + '</div>';
      if (outs.length > 1 && window.JSZip) {
        var z = new window.JSZip(); outs.forEach(function (o) { z.file(o.name, o.blob || o.bytes, { createFolders: false }); });
        var zb = await z.generateAsync({ type: 'blob', compression: 'STORE' });
        html += '<div class="out-list" style="margin-top:8px"><a class="dl-btn" style="background:#1a73e8" href="' + mk(id, zb, 'application/zip') + '" download="' + esc(r.zipName || 'utilpro-files.zip') + '">⬇️ Download all (ZIP)</a></div>';
      }
    }
    $('res-' + id).innerHTML = html + '</div>';
    if (window.gtag) { try { window.gtag('event', 'tool_used', { tool_name: id }); } catch (e) { /* analytics must never break a tool */ } }
  }
  function showError(id, msg) { $('res-' + id).innerHTML = '<div class="result-err">❌ ' + esc(msg) + '</div>'; }
  function status(id, msg) { var s = $('st-' + id); if (s) s.textContent = msg; }
  function toast(msg) {
    var old = document.querySelector('.toast'); if (old) old.remove();
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; setTimeout(function () { t.remove(); }, 300); }, 3200);
  }

  /* ---------- actions ---------- */
  var bytes = async function (f) { return new Uint8Array(await f.arrayBuffer()); };
  var named = function (f, suffix) { return stem(f) + suffix; };
  var PDF = 'application/pdf';

  async function prepareImage(file) {
    var b = await bytes(file);
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return { bytes: b, kind: 'png' };
    // Re-draw through a canvas so the browser applies the photo's EXIF rotation (PDF viewers ignore it) and non-JPEG formats become JPEG.
    var bmp = typeof createImageBitmap === 'function' ? await createImageBitmap(file) : await new Promise(function (res, rej) {
      var im = new Image(), u = URL.createObjectURL(file); im.onload = function () { URL.revokeObjectURL(u); res(im); }; im.onerror = function () { rej(new Error('Could not read the image "' + file.name + '".')); }; im.src = u;
    });
    var w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0);
    var blob = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.92); });
    if (!blob) throw new Error('Could not read the image "' + file.name + '".');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: 'jpg' };
  }
  function infoRows(i, f) {
    var d = function (x) { return x ? x.toLocaleString() : '—'; };
    var rows = [['File name', f.name], ['File size', fmtSize(i.size)], ['PDF version', i.version], ['Encrypted', i.encrypted ? 'Yes — password-protected' : 'No']];
    if (!i.encrypted) {
      rows.push(['Pages', i.pages]);
      if (i.firstPage) rows.push(['First page size', i.firstPage.w + ' × ' + i.firstPage.h + ' pt (' + Math.round(i.firstPage.w * 25.4 / 72) + ' × ' + Math.round(i.firstPage.h * 25.4 / 72) + ' mm)']);
      rows.push(['Title', i.title || '—'], ['Author', i.author || '—'], ['Subject', i.subject || '—'], ['Created with', i.creator || '—'], ['PDF producer', i.producer || '—'], ['Created', d(i.created)], ['Modified', d(i.modified)]);
    }
    return '<div style="display:grid;gap:8px;margin-top:10px">' + rows.map(function (r) {
      return '<div class="info-row"><span class="info-key">' + esc(r[0]) + '</span><span class="info-val">' + esc(r[1]) + '</span></div>';
    }).join('') + '</div>';
  }

  var RUN = {
    merge: async function (fl) {
      var list = []; for (var i = 0; i < fl.length; i++) list.push({ name: fl[i].name, bytes: await bytes(fl[i]) });
      var out = await Ops.mergePdfs(list), info = await Ops.pdfInfo(out);
      return { title: 'Merged', info: fl.length + ' files → 1 PDF with ' + info.pages + ' pages (' + fmtSize(out.length) + ').', outputs: [{ name: 'merged.pdf', bytes: out, mime: PDF }] };
    },
    split: async function (fl) {
      var out = await Ops.splitPdf(await bytes(fl[0]), val('split-method'), val('split-value'));
      return { title: 'Split', info: 'Created ' + out.length + ' file' + (out.length === 1 ? '' : 's') + '.', zipName: stem(fl[0]) + '-split.zip', outputs: out.map(function (o) { return { name: stem(fl[0]) + '-' + o.name, bytes: o.bytes, mime: PDF }; }) };
    },
    extract: async function (fl) { var o = await Ops.extractPages(await bytes(fl[0]), val('pages-value')); return { title: 'Pages extracted', outputs: [{ name: named(fl[0], '-extracted.pdf'), bytes: o, mime: PDF }] }; },
    delete: async function (fl) { var o = await Ops.deletePages(await bytes(fl[0]), val('pages-value')); return { title: 'Pages deleted', outputs: [{ name: named(fl[0], '-trimmed.pdf'), bytes: o, mime: PDF }] }; },
    reorder: async function (fl) { var o = await Ops.reorderPages(await bytes(fl[0]), val('pages-value')); return { title: 'Pages reordered', outputs: [{ name: named(fl[0], '-reordered.pdf'), bytes: o, mime: PDF }] }; },
    rotate: async function (fl) { var o = await Ops.rotatePages(await bytes(fl[0]), parseInt(val('rot-angle'), 10), val('rot-scope'), val('rot-range')); return { title: 'Rotated', outputs: [{ name: named(fl[0], '-rotated.pdf'), bytes: o, mime: PDF }] }; },
    watermark: async function (fl) {
      var o = await Ops.addWatermark(await bytes(fl[0]), { text: val('wm-text'), position: val('wm-pos'), opacity: parseInt(val('wm-op'), 10) / 100, color: val('wm-color') });
      return { title: 'Watermark added', outputs: [{ name: named(fl[0], '-watermarked.pdf'), bytes: o, mime: PDF }] };
    },
    pagenums: async function (fl) {
      var o = await Ops.addPageNumbers(await bytes(fl[0]), { position: val('pn-pos'), format: val('pn-fmt'), start: val('pn-start'), size: val('pn-size') });
      return { title: 'Page numbers added', outputs: [{ name: named(fl[0], '-numbered.pdf'), bytes: o, mime: PDF }] };
    },
    compress: async function (fl) {
      var r = await Ops.optimizePdf(await bytes(fl[0])), saved = r.before - r.after, pct = r.before ? (saved / r.before * 100) : 0;
      var stats = '<div class="stats-row"><div class="stat-box"><strong>' + fmtSize(r.before) + '</strong><span>Before</span></div><div class="stat-box"><strong>' + fmtSize(r.after) + '</strong><span>After</span></div><div class="stat-box"><strong>' + (pct > 0 ? pct.toFixed(1) + '%' : '0%') + '</strong><span>Saved</span></div></div>';
      if (pct < 2) return { title: 'No meaningful saving', info: 'This file is already compact, so there is nothing to gain without lowering image quality. Your original is the better file.', html: stats };
      return { title: 'Optimized', html: stats, outputs: [{ name: named(fl[0], '-optimized.pdf'), bytes: r.bytes, mime: PDF }] };
    },
    img2pdf: async function (fl) {
      var imgs = []; for (var i = 0; i < fl.length; i++) { status('img2pdf', 'Preparing image ' + (i + 1) + ' of ' + fl.length + '…'); imgs.push(await prepareImage(fl[i])); }
      var o = await Ops.imagesToPdf(imgs, { size: val('i2p-size'), orientation: val('i2p-orient'), margin: val('i2p-margin') });
      return { title: 'PDF created', info: fl.length + ' image' + (fl.length === 1 ? '' : 's') + ' → ' + fl.length + ' page' + (fl.length === 1 ? '' : 's') + ' (' + fmtSize(o.length) + ').', outputs: [{ name: 'images.pdf', bytes: o, mime: PDF }] };
    },
    info: async function (fl) { var i = await Ops.pdfInfo(await bytes(fl[0])); return { title: 'PDF details', html: infoRows(i, fl[0]) }; },
    pdf2jpg: async function (fl) { return imagesJob('jpeg', fl[0], 'pdf2jpg'); },
    pdf2png: async function (fl) { return imagesJob('png', fl[0], 'pdf2png'); },
    pdf2word: async function (fl) { var r = await Conv.convertPdfToWord(fl[0], { onProgress: function (m) { status('pdf2word', m); } }); return { title: 'Converted to Word', info: r.pages + ' page' + (r.pages === 1 ? '' : 's') + ' → ' + esc(r.filename) + '. Check the result: complex layouts and images are not reproduced.', outputs: [{ name: r.filename, blob: r.blob }] }; },
    pdf2excel: async function (fl) {
      var r = await Conv.convertPdfToExcel(fl[0], { multiSheet: val('xl-sheets') === 'multi', numbers: val('xl-num') !== 'no', onProgress: function (m) { status('pdf2excel', m); } });
      return { title: 'Converted to Excel', info: r.pages + ' page' + (r.pages === 1 ? '' : 's') + ' → ' + r.rows + ' rows on ' + r.sheets + ' sheet' + (r.sheets === 1 ? '' : 's') + '. Please check the columns before relying on the numbers.', outputs: [{ name: r.filename, blob: r.blob }] };
    },
    pdf2txt: async function (fl) {
      var r = await Conv.convertPdfToText(fl[0], { onProgress: function (m) { status('pdf2txt', m); } });
      window.__utilproText = r.text;
      var preview = r.text.length > 20000 ? r.text.slice(0, 20000) + '\n\n[Preview shortened — download the file for the full text]' : r.text;
      return { title: 'Text extracted', info: r.pages + ' page' + (r.pages === 1 ? '' : 's') + ', ' + r.text.length.toLocaleString() + ' characters.', outputs: [{ name: r.filename, blob: r.blob }],
        html: '<button class="dl-btn" style="background:#1a73e8;margin-right:8px" onclick="PdfUI.copyText()">📋 Copy all text</button><textarea readonly style="width:100%;margin-top:12px;height:220px;padding:11px;border:1.5px solid var(--border);border-radius:8px;font-family:monospace;font-size:.8rem;resize:vertical;background:var(--bg-light);color:var(--text-dark)">' + esc(preview) + '</textarea>' };
    }
  };
  async function imagesJob(fmt, f, id) {
    var r = await Conv.convertPdfToImages(f, { format: fmt, dpi: parseInt(val('img-dpi'), 10) || 150, quality: (parseInt(val('img-q'), 10) || 92) / 100, onProgress: function (m) { status(id, m); } });
    var th = r.thumbs.map(function (u) { return '<img alt="" src="' + u + '" style="width:90px;border:1px solid var(--border);border-radius:6px">'; }).join('');
    return { title: 'Converted', info: r.pages + ' page' + (r.pages === 1 ? '' : 's') + ' → ' + (fmt === 'png' ? 'PNG' : 'JPG') + ' images in one ZIP.', html: '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:8px 0">' + th + '</div>', outputs: [{ name: r.filename, blob: r.zipBlob }] };
  }

  async function run(id) {
    var fl = files[id] || [], t = T[id];
    if (fl.length < (t.min || 1)) return;
    var b = $('btn-' + id); b.disabled = true; clearOutput(id); status(id, 'Working…');
    try { var r = await RUN[id](fl); status(id, ''); await showResult(id, r); }
    catch (e) { status(id, ''); showError(id, (e && e.message) || 'Something went wrong. Please try again with a different file.'); }
    finally { b.disabled = false; }
  }
  function copyText() {
    var txt = window.__utilproText || '';
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast('Copied to clipboard'); }, function () { toast('Copy failed — select the text and copy it manually.'); });
    else toast('Copy is not supported in this browser — select the text and copy it manually.');
  }

  /* ---------- routing / rendering ---------- */
  function wire(id) {
    var inp = $('in-' + id), dz = $('dz-' + id); if (!inp) return;
    inp.addEventListener('change', function () { addFiles(id, inp.files); inp.value = ''; });
    ['dragover', 'dragenter'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('over'); }); });
    dz.addEventListener('dragleave', function () { dz.classList.remove('over'); });
    dz.addEventListener('drop', function (e) { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer) addFiles(id, e.dataTransfer.files); });
  }
  function render(id) {
    current = id; var c = $('toolsContent'); if (!c) return;
    c.innerHTML = panelHtml(id); wire(id); renderFiles(id); if (files[id] && files[id].length) annotate(id);
    Array.prototype.forEach.call(document.querySelectorAll('.nav-item'), function (a) { a.classList.toggle('active', a.getAttribute('data-tool') === id); });
    var act = document.querySelector('.nav-item.active'); if (act && act.scrollIntoView) { try { act.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* older browsers */ } }
  }
  function route() { var id = (location.hash || '').replace('#', ''); render(T[id] ? id : 'merge'); }
  window.addEventListener('hashchange', route);

  window.PdfUI = { run: run, move: move, remove: remove, copyText: copyText, _test: { addFiles: addFiles, render: render, files: files } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', route); else route();
}());
