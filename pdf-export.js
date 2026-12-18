/* PDF export as a real file (jsPDF), used when window.print() is not available:
   app opened from the iPhone / iPad home screen (standalone mode), where iOS shows no print dialog.
   The PDF is built from the form on the device, offline, then shared (Save to Files, Mail...) or downloaded. */
(function () {
  function isStandalone() {
    try {
      if (window.navigator.standalone === true) { return true; }
      return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    } catch (e) { return false; }
  }
  window.pdfExportNeedsFile = isStandalone;

  function loadLib(cb) {
    if (window.jspdf && window.jspdf.jsPDF) { cb(); return; }
    var s = document.createElement('script');
    s.src = 'jspdf.umd.min.js';
    s.onload = function () { cb(); };
    s.onerror = function () { alert('PDF tool not available. Open the app once with internet access, then try again.'); };
    document.head.appendChild(s);
  }

  var MAP = { '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2022': '-',
    '\u2026': '...', '\u00A0': ' ', '\u2264': '<=', '\u2265': '>=', '\u2192': '->', '\u2190': '<-', '\u00B0': ' deg', '\u2248': '~' };
  function clean(s) {
    s = String(s == null ? '' : s);
    var out = '', i, c, code;
    for (i = 0; i < s.length; i++) {
      c = s.charAt(i);
      if (MAP[c] !== undefined) { out += MAP[c]; continue; }
      code = s.charCodeAt(i);
      if (code === 10 || (code >= 32 && code < 127) || (code >= 160 && code <= 255)) { out += c; continue; }
      if (code >= 0xD800 && code <= 0xDBFF) { i++; }
    }
    return out.replace(/[ \t]+/g, ' ').replace(/^\s+|\s+$/g, '');
  }
  function txt(el) { return el ? clean(el.textContent) : ''; }
  function val(id) { var el = document.getElementById(id); return el ? clean(el.value) : ''; }

  function imgSize(src) {
    return new Promise(function (res) {
      var im = new Image();
      im.onload = function () { res({ w: im.naturalWidth || 4, h: im.naturalHeight || 3 }); };
      im.onerror = function () { res(null); };
      im.src = src;
    });
  }

  function collect() {
    var items = [], nodes = document.querySelectorAll('.section-title, [id^="wrap-q"]'), photos = [], n, k;
    for (n = 0; n < nodes.length; n++) {
      var el = nodes[n];
      if (el.classList.contains('section-title')) { items.push({ type: 'sec', text: txt(el) }); continue; }
      var id = el.id.substring(5), ans = '', radios = el.querySelectorAll('input[type="radio"]');
      for (k = 0; k < radios.length; k++) { if (radios[k].checked) { ans = radios[k].value; } }
      var obs = document.getElementById('obs-' + id), cmt = document.getElementById('cmt-' + id);
      var ph = (typeof photoStore !== 'undefined' && photoStore[id]) ? photoStore[id].slice(0) : [];
      var it = { type: 'q', id: id, num: txt(el.querySelector('.q-num')), text: txt(el.querySelector('.q-text')),
        guid: txt(el.querySelector('.guidance')), ans: ans, obs: !!(obs && obs.checked),
        cmt: cmt ? clean(cmt.value) : '', photos: ph };
      for (k = 0; k < ph.length; k++) { photos.push([it, k]); }
      items.push(it);
    }
    return { items: items, photos: photos };
  }

  function preparePhotos(list) {
    var per = list.length ? Math.floor(3500000 / list.length) : 0, jobs = [];
    list.forEach(function (p) {
      var it = p[0], k = p[1], src = it.photos[k];
      var shrink = (typeof shrinkForBudget === 'function') ? shrinkForBudget(src, per) : Promise.resolve(src);
      jobs.push(shrink.then(function (small) {
        return imgSize(small).then(function (sz) { it.photos[k] = sz ? { src: small, w: sz.w, h: sz.h } : null; });
      }, function () { it.photos[k] = null; }));
    });
    return Promise.all(jobs);
  }

  function build(data, fileTitle, pdfTitle) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    var PW = 210, PH = 297, M = 14, W = PW - 2 * M, y = M;
    var NAVY = [0, 59, 110], GREY = [100, 100, 100], GREEN = [30, 132, 73], RED = [192, 57, 43], ORANGE = [211, 84, 0];
    function color(c) { doc.setTextColor(c[0], c[1], c[2]); }
    function need(h) { if (y + h > PH - M - 6) { doc.addPage(); y = M; } }
    function lines(text, size, width) { doc.setFontSize(size); return doc.splitTextToSize(text, width); }
    function para(text, size, style, c, x, width, lh) {
      if (!text) { return; }
      doc.setFont('helvetica', style); color(c);
      var L = lines(text, size, width), h = size * 0.3528 * (lh || 1.25);
      for (var i = 0; i < L.length; i++) { need(h); doc.text(L[i], x, y + h * 0.8); y += h; }
    }

    para(pdfTitle, 14, 'bold', NAVY, M, W);
    y += 3;
    var labels = document.querySelectorAll('.meta-card .meta-field');
    doc.setDrawColor(210, 215, 222);
    for (var m = 0; m < labels.length; m++) {
      var lb = labels[m].querySelector('label'), inp = labels[m].querySelector('input, select, textarea');
      if (!inp) { continue; }
      var v = clean(inp.value) || '-';
      need(6);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); color(GREY); doc.text(txt(lb).toUpperCase(), M, y + 4);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); color([20, 20, 20]); doc.text(lines(v, 10, W - 55)[0], M + 55, y + 4);
      y += 6; doc.line(M, y, M + W, y);
    }
    y += 4;
    var yes = 0, no = 0, na = 0, fnd = [], i, it;
    for (i = 0; i < data.items.length; i++) {
      it = data.items[i];
      if (it.type !== 'q') { continue; }
      if (it.ans === 'YES') { yes++; } else if (it.ans === 'NO') { no++; } else if (it.ans === 'NA') { na++; }
      if (it.obs) { fnd.push(it.num); }
    }
    var boxes = [['YES', yes, GREEN], ['NO', no, RED], ['N/A', na, GREY], ['FINDINGS', fnd.length, ORANGE]], bw = (W - 9) / 4;
    need(16);
    for (i = 0; i < 4; i++) {
      var bx = M + i * (bw + 3), c = boxes[i][2];
      doc.setDrawColor(c[0], c[1], c[2]); doc.roundedRect(bx, y, bw, 14, 2, 2);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(15); color(c); doc.text(String(boxes[i][1]), bx + bw / 2, y + 7, { align: 'center' });
      doc.setFontSize(7.5); doc.text(boxes[i][0], bx + bw / 2, y + 11.5, { align: 'center' });
    }
    y += 19;
    para('Observations / Findings: ' + (fnd.length ? fnd.join(', ') : 'none recorded'), 10, 'bold', NAVY, M, W);
    var gobs = val('general-obs');
    if (gobs) { y += 2; para('General Observations', 10, 'bold', NAVY, M, W); para(gobs, 9.5, 'normal', [20, 20, 20], M, W); }
    y += 4;

    for (i = 0; i < data.items.length; i++) {
      it = data.items[i];
      if (it.type === 'sec') {
        need(16);
        doc.setFillColor(NAVY[0], NAVY[1], NAVY[2]); doc.rect(M, y, W, 8, 'F');
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); color([255, 255, 255]);
        doc.text(lines(it.text, 10.5, W - 6)[0], M + 3, y + 5.5);
        y += 11; continue;
      }
      var x0 = M + (it.obs ? 3 : 0), w0 = W - (it.obs ? 3 : 0), y0;
      need(14);
      if (y < M + 1) { y = M; }
      y0 = y; var p0 = doc.internal.getNumberOfPages();
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); color(it.obs ? ORANGE : NAVY); doc.text(it.num, x0, y + 3.8);
      var qx = x0 + 12;
      y -= 0.2;
      para(it.text, 9.5, 'bold', [20, 30, 45], qx, w0 - 12);
      if (it.guid) { y += 0.5; para(it.guid, 7.5, 'normal', [110, 110, 110], qx, w0 - 12, 1.2); }
      y += 1;
      var lab = it.ans === 'YES' ? ['YES', GREEN] : it.ans === 'NO' ? ['NO', RED] : it.ans === 'NA' ? ['N/A', GREY] : ['Not answered', GREY];
      need(5);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); color(lab[1]); doc.text(lab[0], qx, y + 3.5);
      if (it.obs) { color(ORANGE); doc.text('Observation / Finding', qx + 22, y + 3.5); }
      y += 5;
      if (it.cmt) { para(it.cmt, 9.5, 'normal', [20, 20, 20], qx, w0 - 12); y += 1; }
      var ph = [];
      for (var p = 0; p < it.photos.length; p++) { if (it.photos[p] && it.photos[p].src) { ph.push(it.photos[p]); } }
      var cw = (w0 - 12 - 4) / 2, maxH = 70;
      for (p = 0; p < ph.length; p += 2) {
        var row = ph.slice(p, p + 2), rh = 0, dims = [];
        for (var r = 0; r < row.length; r++) {
          var wmm = cw, hmm = cw * row[r].h / row[r].w;
          if (hmm > maxH) { hmm = maxH; wmm = maxH * row[r].w / row[r].h; }
          dims.push([wmm, hmm]); if (hmm > rh) { rh = hmm; }
        }
        need(rh + 2);
        for (r = 0; r < row.length; r++) {
          try {
            var fmt = /^data:image\/png/i.test(row[r].src) ? 'PNG' : 'JPEG';
            doc.addImage(row[r].src, fmt, qx + r * (cw + 4), y, dims[r][0], dims[r][1]);
          } catch (e) {}
        }
        y += rh + 2;
      }
      if (it.obs) {
        var pEnd = doc.internal.getNumberOfPages();
        doc.setFillColor(ORANGE[0], ORANGE[1], ORANGE[2]);
        for (var pg = p0; pg <= pEnd; pg++) {
          var top = pg === p0 ? y0 : M, bot = pg === pEnd ? y : PH - M - 6;
          doc.setPage(pg); doc.rect(M, top, 1.2, Math.max(2, bot - top), 'F');
        }
        doc.setPage(pEnd);
      }
      y += 2; doc.setDrawColor(225, 228, 232); doc.line(M, y, M + W, y); y += 3;
    }

    var n = doc.internal.getNumberOfPages();
    for (i = 1; i <= n; i++) {
      doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); color(GREY);
      doc.text(lines(pdfTitle, 7.5, W - 25)[0], M, PH - 7);
      doc.text('Page ' + i + ' / ' + n, PW - M, PH - 7, { align: 'right' });
    }
    return doc.output('blob');
  }

  function offer(blob, name, mime, label) {
    mime = mime || 'application/pdf'; label = label || 'PDF';
    var old = document.getElementById('pdf-share-box');
    if (old) { old.parentNode.removeChild(old); }
    var box = document.createElement('div');
    box.id = 'pdf-share-box';
    box.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;z-index:10000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px;font-family:-apple-system,Segoe UI,Arial,sans-serif';
    var card = document.createElement('div');
    card.style.cssText = 'background:#fff;border-radius:12px;padding:18px;max-width:420px;width:100%;text-align:center';
    var t = document.createElement('div');
    t.style.cssText = 'font-size:15px;font-weight:700;color:#003B6E;margin-bottom:6px';
    t.textContent = label + ' ready';
    var f = document.createElement('div');
    f.style.cssText = 'font-size:13px;color:#555;margin-bottom:14px;word-break:break-word';
    f.textContent = name + ' (' + (blob.size > 1048576 ? (blob.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(blob.size / 1024)) + ' KB') + ')';
    var b1 = document.createElement('button'), b2 = document.createElement('button');
    b1.textContent = 'Save / Share ' + label;
    b1.style.cssText = 'display:block;width:100%;padding:13px;border:0;border-radius:8px;background:#e67e22;color:#fff;font-size:16px;font-weight:700;margin-bottom:8px';
    b2.textContent = 'Close';
    b2.style.cssText = 'display:block;width:100%;padding:11px;border:0;border-radius:8px;background:#e9ecef;color:#333;font-size:15px';
    var url = URL.createObjectURL(blob);
    function close() { if (box.parentNode) { box.parentNode.removeChild(box); } setTimeout(function () { URL.revokeObjectURL(url); }, 60000); }
    b2.onclick = close;
    b1.onclick = function () {
      var file = null;
      try { file = new File([blob], name, { type: mime }); } catch (e) {}
      if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).then(close, function (e) {
          if (e && e.name === 'AbortError') { return; }
          download();
        });
      } else { download(); }
    };
    function download() {
      var a = document.createElement('a');
      a.href = url; a.download = name; a.target = '_blank';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    }
    card.appendChild(t); card.appendChild(f); card.appendChild(b1); card.appendChild(b2);
    box.appendChild(card); document.body.appendChild(box);
  }

  window.exportOffer = offer;
  window.exportPdfFile = function (fileTitle, pdfTitle) {
    var ind = document.getElementById('save-indicator');
    if (ind) { ind.textContent = 'Preparing PDF...'; ind.style.opacity = '1'; }
    loadLib(function () {
      var data = collect();
      preparePhotos(data.photos).then(function () {
        var blob = build(data, fileTitle, clean(pdfTitle));
        if (ind) { ind.style.opacity = '0'; }
        offer(blob, (clean(fileTitle) || 'Inspection') + '.pdf');
      })['catch'](function (e) {
        if (ind) { ind.style.opacity = '0'; }
        alert('PDF export error: ' + (e && e.message ? e.message : e));
      });
    });
  };
})();
