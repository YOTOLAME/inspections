/* Optional "Export for AI review": one ZIP with the completed checklist (answers, comments, findings, photos),
   the report kit and the AI prompt, to have the comments reworded and checked before the final report.
   Same principle as the Field Capture export. Export PDF stays available without it. */
(function () {
  var CRC = null;
  function crc32(u8) {
    var c, i, k;
    if (!CRC) {
      CRC = new Uint32Array(256);
      for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); } CRC[i] = c >>> 0; }
    }
    c = 0xFFFFFFFF;
    for (i = 0; i < u8.length; i++) { c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) {
    var b = unescape(encodeURIComponent(s)), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) { u[i] = b.charCodeAt(i); }
    return u;
  }
  function dataBytes(d) {
    var b = atob(d.substr(d.indexOf(',') + 1)), u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) { u[i] = b.charCodeAt(i); }
    return u;
  }
  function zip(entries) {
    var now = new Date();
    var dt = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    var dd = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    var parts = [], central = [], off = 0, i;
    function u16(v) { return [v & 0xFF, (v >>> 8) & 0xFF]; }
    function u32(v) { return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]; }
    for (i = 0; i < entries.length; i++) {
      var e = entries[i], nm = utf8(e.name), sz = e.data.length;
      var common = [].concat(u16(20), u16(0x0800), u16(0), u16(dt), u16(dd), u32(crc32(e.data)), u32(sz), u32(sz), u16(nm.length), u16(0));
      var lh = new Uint8Array([].concat(u32(0x04034b50), common));
      parts.push(lh, nm, e.data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(off))), nm);
      off += lh.length + nm.length + sz;
    }
    var cd = 0;
    for (i = 0; i < central.length; i++) { cd += central[i].length; }
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cd), u32(off), u16(0)));
    return new Blob(parts.concat(central, [end]), { type: 'application/zip' });
  }
  function get(src, cb) {
    var x = new XMLHttpRequest();
    x.open('GET', src, true); x.responseType = 'arraybuffer';
    x.onload = function () { cb((x.status === 200 || x.status === 0) && x.response ? new Uint8Array(x.response) : null); };
    x.onerror = function () { cb(null); };
    x.send();
  }
  function val(id) { var el = document.getElementById('m-' + id); return el ? String(el.value || '').trim() : ''; }
  function shrink(src, budget) {
    if (typeof shrinkForBudget !== 'function') { return Promise.resolve(src); }
    return shrinkForBudget(src, budget).then(null, function () { return src; });
  }

  window.exportForAI = function () {
    var form = decodeURIComponent(location.pathname.split('/').pop() || '');
    var title = (document.querySelector('title') || {}).textContent || form;
    var ind = document.getElementById('save-indicator');
    if (ind) { ind.textContent = 'Preparing ZIP...'; ind.style.opacity = '1'; }
    if (typeof saveData === 'function') { try { saveData(); } catch (e) {} }
    var details = {}, fields = document.querySelectorAll('.meta-card .meta-field'), i, k;
    for (i = 0; i < fields.length; i++) {
      var lb = fields[i].querySelector('label'), inp = fields[i].querySelector('input, select, textarea');
      if (inp) { details[(lb ? lb.textContent : inp.id).trim()] = String(inp.value || '').trim(); }
    }
    var meta = {
      format: 'tepa-checklist', version: 1, exported: new Date().toISOString(),
      form: form, checklist: title.trim(), framework: /^OVID/.test(form) ? 'OVID' : 'Inspectare',
      vesselName: val('vessel'), inspectionDate: val('insp_date'), inspector: val('inspector'),
      location: val('block') || val('port'), details: details,
      answers: {}, generalObservations: '', observations: []
    };
    var g = document.getElementById('general-obs');
    meta.generalObservations = g ? String(g.value || '').trim() : '';
    var jobs = [], n = 0, nPh = 0;
    for (i = 0; i < ALL_IDS.length; i++) {
      var id = ALL_IDS[i], q = Q_NUMS[id], ans = '', r = document.querySelectorAll('input[name="' + id + '"]');
      for (k = 0; k < r.length; k++) { if (r[k].checked) { ans = r[k].value; } }
      if (ans) { meta.answers[q] = ans; }
      var ob = document.getElementById('obs-' + id), cm = document.getElementById('cmt-' + id);
      var finding = !!(ob && ob.checked), note = cm ? String(cm.value || '').trim() : '';
      var ph = (typeof photoStore !== 'undefined' && photoStore[id]) ? photoStore[id] : [];
      if (!finding && !note && !ph.length) { continue; }
      n++;
      var o = { no: n, q: q, question: Q_TEXTS[id] || '', answer: ans || null, finding: finding, note: note, photos: [] };
      for (k = 0; k < ph.length; k++) {
        var f = 'photos/obs' + (n < 10 ? '0' : '') + n + '_' + (k + 1) + '.jpg';
        o.photos.push(f); jobs.push({ file: f, src: ph[k] }); nPh++;
      }
      meta.observations.push(o);
    }
    if (!n && !Object.keys(meta.answers).length) {
      if (ind) { ind.style.opacity = '0'; }
      alert('Nothing to export: answer the checklist first.'); return;
    }
    var entries = [], budget = nPh ? Math.max(250000, Math.floor(12000000 / nPh)) : 0;
    Promise.all(jobs.map(function (j) {
      return shrink(j.src, budget).then(function (d) { try { entries.push({ name: j.file, data: dataBytes(d) }); } catch (e) {} });
    })).then(function () {
      var kit = [['report_kit.py', 'report_kit.py'], ['tools/PROMPT_REPORT_EN.md', 'AI_PROMPT.md']], left = kit.length, ok = 0;
      kit.forEach(function (x) {
        get(x[0], function (b) {
          if (b) { entries.push({ name: x[1], data: b }); ok++; }
          if (--left) { return; }
          var txt = 'Checklist: ' + meta.checklist + '\r\nVessel / installation: ' + meta.vesselName + '\r\nInspection date: ' + meta.inspectionDate +
            '\r\nInspector: ' + meta.inspector + '\r\nLocation: ' + meta.location + '\r\nAnswered questions: ' + Object.keys(meta.answers).length +
            ' / ' + ALL_IDS.length + '\r\nQuestions with comment, photo or finding: ' + n + '\r\nExported: ' + meta.exported + '\r\n';
          entries.unshift({ name: 'inspection_details.txt', data: utf8(txt) });
          entries.unshift({ name: 'inspection.json', data: utf8(JSON.stringify(meta, null, 2)) });
          var blob = zip(entries);
          if (ind) { ind.style.opacity = '0'; }
          if (ok < kit.length) { alert('Report kit missing: open the app once with internet, then export again. The ZIP still holds your answers and photos.'); }
          var name = (typeof tepaFileName === 'function' ? tepaFileName(meta.inspectionDate, meta.vesselName, 'checklist', meta.inspector) : 'Inspection checklist') + '.zip';
          window.exportOffer(blob, name, 'application/zip', 'ZIP');
        });
      });
    })['catch'](function (e) {
      if (ind) { ind.style.opacity = '0'; }
      alert('Export error: ' + (e && e.message ? e.message : e));
    });
  };
})();
