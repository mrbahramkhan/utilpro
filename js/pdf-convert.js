/*! UtilPro — PDF conversion engine (runs in the browser; nothing is uploaded).
 *  PDF.js reads text and renders pages, SheetJS writes .xlsx, JSZip writes .docx and image ZIPs.
 *  Libraries load on demand from /libs next to this script's folder, so any host or sub-path works.
 *  The layout logic is pure and is also unit-tested in Node (module.exports). */
(function (root) {
  'use strict';
  var isNode = typeof module === 'object' && module.exports;

  /* ---------- library loading ---------- */
  function baseUrl() {
    if (typeof document === 'undefined') return '';
    var s = document.querySelector('script[src*="pdf-convert"]');
    return s ? s.src.replace(/js\/pdf-convert[^\/]*$/, '') : '../';
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var el = document.createElement('script');
      el.src = src; el.onload = res;
      el.onerror = function () { rej(new Error('Could not load ' + src.split('/').pop() + '. Check your connection and reload the page.')); };
      document.head.appendChild(el);
    });
  }
  var _pdfjs = null;
  async function loadPdfJs() {
    if (_pdfjs) return _pdfjs;
    var lib = root['pdfjs-dist/build/pdf'] || root.pdfjsLib;
    if (!lib) { await loadScript(baseUrl() + 'libs/pdf.min.js'); lib = root['pdfjs-dist/build/pdf'] || root.pdfjsLib; }
    if (!lib) throw new Error('The PDF reader library failed to load.');
    if (typeof document !== 'undefined') lib.GlobalWorkerOptions.workerSrc = baseUrl() + 'libs/pdf.worker.min.js';
    _pdfjs = lib; return lib;
  }
  async function loadXlsx() {
    if (!root.XLSX) await loadScript(baseUrl() + 'libs/xlsx.full.min.js');
    if (!root.XLSX) throw new Error('The Excel library failed to load.');
    return root.XLSX;
  }
  async function loadJSZip() {
    if (!root.JSZip) await loadScript(baseUrl() + 'libs/jszip.min.js');
    if (!root.JSZip) throw new Error('The ZIP library failed to load.');
    return root.JSZip;
  }

  /* ---------- reading the PDF ---------- */
  async function openPdf(file) {
    var lib = await loadPdfJs();
    var buf = new Uint8Array(await file.arrayBuffer());
    try { return await lib.getDocument({ data: buf }).promise; }
    catch (e) {
      if (e && e.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password first.');
      if (typeof console !== 'undefined') console.warn('PDF.js could not open the file:', e);
      throw new Error('Could not read this PDF (the file may be damaged).');
    }
  }
  async function pageItems(pdf, n) {
    var page = await pdf.getPage(n);
    var vp = page.getViewport({ scale: 1 });
    var tc = await page.getTextContent();
    var items = tc.items.filter(function (i) { return i.str && i.str.trim(); }).map(function (i) {
      return { str: i.str, x: i.transform[4], y: vp.height - i.transform[5], w: i.width || 0, h: Math.abs(i.height) || Math.abs(i.transform[3]) || 10 };
    });
    return { items: items, width: vp.width, height: vp.height };
  }

  /* ---------- layout analysis (pure) ---------- */
  function medianOf(a) { if (!a.length) return 10; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }

  function buildLines(items) {
    if (!items.length) return [];
    var mh = medianOf(items.map(function (i) { return i.h; }).filter(function (h) { return h > 0; })) || 10;
    var tol = Math.max(2.5, mh * 0.45);
    var sorted = items.slice().sort(function (a, b) { return (a.y - b.y) || (a.x - b.x); });
    var lines = [], cur = null;
    sorted.forEach(function (it) {
      if (!cur || Math.abs(it.y - cur.y) > tol) { cur = { y: it.y, h: it.h, items: [it] }; lines.push(cur); }
      else { cur.items.push(it); cur.y = (cur.y * (cur.items.length - 1) + it.y) / cur.items.length; cur.h = Math.max(cur.h, it.h); }
    });
    lines.forEach(function (l) { l.items.sort(function (a, b) { return a.x - b.x; }); });
    return lines;
  }

  function lineToCells(line) {
    var gapThr = Math.max(9, line.h * 1.1), cells = [];
    line.items.forEach(function (it) {
      var last = cells[cells.length - 1], x1 = it.x + it.w;
      if (last && it.x - last.x1 < gapThr) {
        var gap = it.x - last.x1;
        var space = gap > 1 && !/\s$/.test(last.text) && !/^\s/.test(it.str);
        last.text += (space ? ' ' : '') + it.str; last.x1 = Math.max(last.x1, x1);
      } else cells.push({ x0: it.x, x1: x1, text: it.str });
    });
    cells.forEach(function (c) { c.text = c.text.replace(/\s+/g, ' ').trim(); });
    return cells.filter(function (c) { return c.text; });
  }

  /** Rows of cells; runs of 2+ consecutive multi-cell rows become table "blocks" whose columns come from the horizontal gaps. */
  function analyzePage(items) {
    var rows = buildLines(items).map(function (l) { return { y: l.y, h: l.h, cells: lineToCells(l) }; })
      .filter(function (r) { return r.cells.length; });
    var runs = [], cur = null;
    rows.forEach(function (r, i) {
      if (r.cells.length >= 2) { if (!cur) { cur = { start: i, end: i }; runs.push(cur); } else cur.end = i; }
      else cur = null;
    });
    var blocks = runs.filter(function (b) { return b.end - b.start + 1 >= 2; });
    blocks.forEach(function (b) {
      var iv = [];
      for (var i = b.start; i <= b.end; i++) rows[i].cells.forEach(function (c) { iv.push([c.x0, c.x1]); });
      iv.sort(function (a, c) { return a[0] - c[0]; });
      var cols = [];
      iv.forEach(function (p) {
        var L = cols[cols.length - 1];
        if (L && p[0] <= L.x1 + 2) L.x1 = Math.max(L.x1, p[1]); else cols.push({ x0: p[0], x1: p[1] });
      });
      b.cols = cols;
      for (var j = b.start; j <= b.end; j++) rows[j].block = b;
    });
    return { rows: rows, blocks: blocks };
  }

  function rowToArray(r) {
    if (!r.block) return r.cells.map(function (c) { return c.text; });
    var cols = r.block.cols, arr = new Array(cols.length).fill('');
    r.cells.forEach(function (c) {
      var mid = (c.x0 + c.x1) / 2, k = -1, best = Infinity;
      cols.forEach(function (col, i) { var d = mid < col.x0 ? col.x0 - mid : mid > col.x1 ? mid - col.x1 : 0; if (d < best) { best = d; k = i; } });
      arr[k] = arr[k] ? arr[k] + ' ' + c.text : c.text;
    });
    return arr;
  }

  /** Numbers become numbers; ids with leading zeros and long digit strings (phones, CNIC) stay text. */
  function coerce(t) {
    if (typeof t !== 'string') return t;
    if (/^-?0\d/.test(t)) return t;
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) || /^-?\d{1,9}(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
    return t;
  }

  function pageToGrid(an, numbers) {
    return an.rows.map(function (r) { var a = rowToArray(r); return numbers ? a.map(coerce) : a; });
  }

  async function analyzeAll(file, onProgress) {
    var pdf = await openPdf(file), pages = [], any = false;
    for (var i = 1; i <= pdf.numPages; i++) {
      if (onProgress) onProgress('Reading page ' + i + ' of ' + pdf.numPages + '…');
      var p = await pageItems(pdf, i), an = analyzePage(p.items);
      if (an.rows.length) any = true;
      pages.push(an);
    }
    if (!any) throw new Error('No selectable text found. This looks like a scanned or image-only PDF, and OCR is not supported yet.');
    return { pages: pages, numPages: pdf.numPages };
  }
  var baseName = function (f) { return String(f.name || 'document').replace(/\.pdf$/i, ''); };

  /* ---------- PDF -> Excel ---------- */
  async function convertPdfToExcel(file, o) {
    o = o || {};
    var XLSX = await loadXlsx();
    var data = await analyzeAll(file, o.onProgress);
    if (o.onProgress) o.onProgress('Building the Excel file…');
    var wb = XLSX.utils.book_new(), rowsTotal = 0;
    function addSheet(grid, name) {
      var ws = XLSX.utils.aoa_to_sheet(grid.length ? grid : [['(no text on this page)']]);
      var widths = [];
      grid.forEach(function (r) { r.forEach(function (v, i) { widths[i] = Math.max(widths[i] || 8, Math.min(60, String(v == null ? '' : v).length + 2)); }); });
      ws['!cols'] = widths.map(function (w) { return { wch: w }; });
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    var numbers = o.numbers !== false;
    if (o.multiSheet) {
      data.pages.forEach(function (an, i) { var g = pageToGrid(an, numbers); rowsTotal += g.length; addSheet(g, 'Page ' + (i + 1)); });
    } else {
      var all = []; data.pages.forEach(function (an) { all = all.concat(pageToGrid(an, numbers)); });
      rowsTotal = all.length; addSheet(all, 'Extracted data');
    }
    var out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return {
      blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      filename: baseName(file) + '.xlsx', pages: data.numPages, sheets: wb.SheetNames.length, rows: rowsTotal
    };
  }

  /* ---------- PDF -> Text ---------- */
  async function convertPdfToText(file, o) {
    o = o || {};
    var data = await analyzeAll(file, o.onProgress), parts = [];
    data.pages.forEach(function (an, i) {
      var lines = an.rows.map(function (r) { return r.block ? rowToArray(r).join('\t') : r.cells.map(function (c) { return c.text; }).join('  '); });
      parts.push((data.numPages > 1 ? '--- Page ' + (i + 1) + ' ---\n' : '') + lines.join('\n'));
    });
    var text = parts.join('\n\n');
    return { text: text, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), filename: baseName(file) + '.txt', pages: data.numPages };
  }

  /* ---------- PDF -> Word ---------- */
  function xmlText(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function para(text) { return '<w:p><w:r><w:t xml:space="preserve">' + xmlText(text) + '</w:t></w:r></w:p>'; }
  function tableXml(block, rows) {
    var total = 9638, widths = block.cols.map(function (c) { return Math.max(1, c.x1 - c.x0); });
    var sum = widths.reduce(function (a, b) { return a + b; }, 0);
    var tw = widths.map(function (w) { return Math.max(400, Math.round(total * w / sum)); });
    var b = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (n) { return '<w:' + n + ' w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>'; }).join('');
    var x = '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' + b + '</w:tblBorders></w:tblPr><w:tblGrid>' +
      tw.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>';
    rows.forEach(function (r) {
      x += '<w:tr>' + rowToArray(r).map(function (t, i) { return '<w:tc><w:tcPr><w:tcW w:w="' + tw[i] + '" w:type="dxa"/></w:tcPr>' + para(t) + '</w:tc>'; }).join('') + '</w:tr>';
    });
    return x + '</w:tbl><w:p/>';
  }
  function pageBodyXml(an) {
    var x = '', i = 0, rows = an.rows;
    while (i < rows.length) {
      var r = rows[i];
      if (r.block) { var b = r.block, run = []; while (i < rows.length && rows[i].block === b) { run.push(rows[i]); i++; } x += tableXml(b, run); continue; }
      var text = r.cells.map(function (c) { return c.text; }).join('  ');
      // join wrapped lines of one paragraph: previous line is long, has no sentence end, next line starts at the same left edge right below
      while (i + 1 < rows.length && !rows[i + 1].block && rows[i + 1].cells.length === 1 && r.cells.length === 1 &&
             text.length >= 60 && !/[.!?:;]$/.test(text) && rows[i + 1].y - rows[i].y < rows[i].h * 1.8 &&
             Math.abs(rows[i + 1].cells[0].x0 - r.cells[0].x0) < 6) {
        i++; text = text.replace(/-$/, '') + (/-$/.test(text) ? '' : ' ') + rows[i].cells[0].text;
      }
      x += para(text); i++;
    }
    return x;
  }
  async function buildDocx(pagesXml) {
    var JSZip = await loadJSZip(), zip = new JSZip(), put = function (n, c) { zip.file(n, c, { createFolders: false }); }, NS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    var body = pagesXml.join('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    put('[Content_Types].xml', NS + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>');
    put('_rels/.rels', NS + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
    put('word/document.xml', NS + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
    put('word/_rels/document.xml.rels', NS + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    put('word/styles.xml', NS + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>' +
      '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>');
    put('docProps/core.xml', NS + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>UtilPro</dc:creator></cp:coreProperties>');
    put('docProps/app.xml', NS + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>UtilPro PDF Tools</Application></Properties>');
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  async function convertPdfToWord(file, o) {
    o = o || {};
    var data = await analyzeAll(file, o.onProgress);
    if (o.onProgress) o.onProgress('Building the Word file…');
    var blob = await buildDocx(data.pages.map(pageBodyXml));
    return { blob: blob, filename: baseName(file) + '.docx', pages: data.numPages };
  }

  /* ---------- PDF -> images ---------- */
  async function convertPdfToImages(file, o) {
    o = o || {};
    var fmt = o.format === 'png' ? 'png' : 'jpeg', dpi = o.dpi || 150, quality = o.quality || 0.92;
    var pdf = await openPdf(file), JSZip = await loadJSZip();
    var scale = dpi / 72, canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    var zip = new JSZip(), thumbs = [], ext = fmt === 'jpeg' ? 'jpg' : 'png';
    for (var i = 1; i <= pdf.numPages; i++) {
      if (o.onProgress) o.onProgress('Rendering page ' + i + ' of ' + pdf.numPages + '…');
      var page = await pdf.getPage(i), vp = page.getViewport({ scale: scale });
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      var blob = await new Promise(function (res) { canvas.toBlob(res, 'image/' + fmt, quality); });
      if (!blob) throw new Error('Your browser could not create the image (the page may be too large — try a lower DPI).');
      zip.file('page_' + String(i).padStart(2, '0') + '.' + ext, blob);
      if (thumbs.length < 8) {
        var t = document.createElement('canvas'); t.width = 110; t.height = Math.round(110 * canvas.height / canvas.width);
        t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height); thumbs.push(t.toDataURL('image/jpeg', 0.7));
      }
    }
    var zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    return { zipBlob: zipBlob, filename: baseName(file) + '-pages-' + ext + '.zip', pages: pdf.numPages, thumbs: thumbs };
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
  }

  var api = {
    convertPdfToExcel: convertPdfToExcel, convertPdfToWord: convertPdfToWord, convertPdfToText: convertPdfToText,
    convertPdfToImages: convertPdfToImages, downloadBlob: downloadBlob,
    _internals: { analyzePage: analyzePage, pageToGrid: pageToGrid, coerce: coerce, rowToArray: rowToArray }
  };
  root.PdfConvert = api;
  if (isNode) module.exports = api;
}(typeof self !== 'undefined' ? self : globalThis));
