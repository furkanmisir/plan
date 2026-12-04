/* Cüzdan — dosya okuma/yazma: .xlsx okuma, .xls(HTML) ve CSV okuma, .xlsx yazma. Dış kütüphane yok. */
(function (root) {
  'use strict';

  // ---------- ZIP okuma ----------
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('ZIP değil');
    const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const files = {}; const td = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true); const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      const lnlen = dv.getUint16(off + 26, true), lelen = dv.getUint16(off + 28, true);
      const data = u8.subarray(off + 30 + lnlen + lelen, off + 30 + lnlen + lelen + csize);
      files[name] = { method, data };
      p += 46 + nlen + elen + clen;
    }
    return {
      async text(name) {
        const f = files[name]; if (!f) return null;
        const raw = f.method === 0 ? f.data : await inflateRaw(f.data);
        return td.decode(raw);
      }, names: Object.keys(files)
    };
  }

  // ---------- XLSX okuma ----------
  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  function colIndex(ref) { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
  async function readXlsx(buf) {
    const z = await unzip(buf);
    const ssTxt = await z.text('xl/sharedStrings.xml');
    const shared = ssTxt ? [...xml(ssTxt).getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
    const stylesTxt = await z.text('xl/styles.xml');
    const dateStyles = new Set();
    if (stylesTxt) {
      const sd = xml(stylesTxt); const custom = {};
      for (const nf of sd.getElementsByTagName('numFmt')) custom[nf.getAttribute('numFmtId')] = nf.getAttribute('formatCode') || '';
      const xfs = sd.getElementsByTagName('cellXfs')[0];
      if (xfs) [...xfs.getElementsByTagName('xf')].forEach((xf, i) => {
        const id = +xf.getAttribute('numFmtId');
        if ((id >= 14 && id <= 22) || (custom[id] && /[dy]/i.test(custom[id]) && !/\[/.test(custom[id]))) dateStyles.add(i);
      });
    }
    const sheets = z.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const result = [];
    for (const sn of sheets) {
      const doc = xml(await z.text(sn)); const rows = [];
      for (const r of doc.getElementsByTagName('row')) {
        const row = [];
        for (const c of r.getElementsByTagName('c')) {
          const t = c.getAttribute('t'), s = +c.getAttribute('s'); const v = c.getElementsByTagName('v')[0];
          let val = '';
          if (t === 's') val = shared[+v.textContent] || '';
          else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
          else if (v) { val = v.textContent; if (t !== 'str' && t !== 'b' && !isNaN(+val)) { val = +val; if (dateStyles.has(s) && val > 20000 && val < 80000) val = excelDate(val); } }
          row[colIndex(c.getAttribute('r'))] = val;
        }
        rows.push(Array.from(row, x => x == null ? '' : x));
      }
      result.push(rows);
    }
    return result;
  }
  function excelDate(n) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n * 864e5)); return d.toISOString().slice(0, 10); }

  // ---------- HTML tablo (.xls olarak indirilen ekstreler çoğunlukla budur) ----------
  function readHtmlTables(text) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return [...doc.querySelectorAll('table')].map(t => [...t.rows].map(r => [...r.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim())));
  }

  // ---------- CSV / yapıştırılan metin ----------
  function readDelimited(text) {
    const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim());
    if (!lines.length) return [];
    const sample = lines.slice(0, 10).join('\n');
    const delim = ['\t', ';', ','].map(d => [d, (sample.match(new RegExp(d === '\t' ? '\t' : d, 'g')) || []).length]).sort((a, b) => b[1] - a[1])[0];
    if (delim[1] === 0) return lines.map(l => splitLoose(l));
    return lines.map(l => splitCsvLine(l, delim[0]));
  }
  function splitCsvLine(l, d) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true; else if (ch === d) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim()); return out;
  }
  /** Ayraçsız satır (ör. PDF'ten kopyalanan): "05.11.2026 MIGROS KOCAELI 1.234,56" */
  function splitLoose(l) {
    const m = l.trim().match(/^(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\s+(.*?)\s+(-?[\d.]+,\d{2}-?|-?[\d,]+\.\d{2}-?)(?:\s*TL)?(?:\s+.*)?$/i);
    return m ? [m[1], m[2], m[3]] : [l.trim()];
  }

  async function readAnyFile(file, opts) {
    const buf = await file.arrayBuffer(); const head = new Uint8Array(buf.slice(0, 8));
    if (head[0] === 0x50 && head[1] === 0x4b) return { kind: 'xlsx', sheets: await readXlsx(buf) };
    if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('Bu eski Excel (.xls) biçiminde. Dosyayı Excel/Google E-Tablolar ile açıp .xlsx olarak kaydedin ya da tablo satırlarını kopyalayıp "Yapıştır" alanına yapıştırın.');
    if (head[0] === 0x25 && head[1] === 0x50) { const lines = await readPdfLines(buf, opts && opts.password); return { kind: 'pdf', lines, sheets: [lines.map(l => l.cells)] }; }
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('�')) text = new TextDecoder('windows-1254').decode(buf);
    if (/<table/i.test(text)) return { kind: 'html', sheets: readHtmlTables(text) };
    return { kind: 'csv', sheets: [readDelimited(text)] };
  }

  // ---------- PDF (pdf.js, uygulamanın içinde; dosya cihazdan çıkmaz) ----------
  let pdfjsP = null;
  function loadPdfjs() {
    if (!pdfjsP) pdfjsP = import(new URL('vendor/pdf.min.mjs', location.href).href).then(m => { m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href; return m; });
    return pdfjsP;
  }
  async function readPdfLines(buf, password) {
    const pdfjs = await loadPdfjs();
    let doc;
    try { doc = await pdfjs.getDocument({ data: new Uint8Array(buf), password: password || undefined, isEvalSupported: false, disableFontFace: true }).promise; }
    catch (e) { if (e && e.name === 'PasswordException') { const err = new Error(password ? 'PDF parolası yanlış.' : 'Bu PDF parolalı.'); err.needPassword = true; throw err; } throw e; }
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      pages.push(tc.items.map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
    }
    return self.Core.itemsToLines(pages);
  }

  // ---------- XLSX yazma (sıkıştırmasız ZIP) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files) {
    const te = new TextEncoder(); const parts = []; const central = []; let off = 0;
    for (const [name, content] of files) {
      const nb = te.encode(name), data = typeof content === 'string' ? te.encode(content) : content, crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(h.buffer), nb, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nb);
      off += 30 + nb.length + data.length;
    }
    const csize = central.reduce((a, x) => a + x.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function colName(i) { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  /** sheets: [{name, rows:[[...]], widths?:[]}]; sayılar sayı, 'YYYY-MM-DD' tarih olarak yazılır. */
  function writeXlsx(sheets) {
    const files = [];
    files.push(['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>']);
    files.push(['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>']);
    files.push(['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>']);
    files.push(['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`]);
    // stiller: 0 normal, 1 kalın başlık, 2 para (#,##0.00), 3 tarih (dd.mm.yyyy)
    files.push(['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFEBE3"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>']);
    sheets.forEach((s, i) => {
      const rowsXml = s.rows.map((row, r) => '<row r="' + (r + 1) + '">' + row.map((v, c) => {
        const ref = colName(c) + (r + 1); const head = r === 0 ? ' s="1"' : '';
        if (v === null || v === undefined || v === '') return '';
        if (typeof v === 'number') return `<c r="${ref}"${head || ' s="2"'}><v>${v}</v></c>`;
        if (r > 0 && /^\d{4}-\d{2}-\d{2}$/.test(v)) { const n = (Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5; return `<c r="${ref}" s="3"><v>${n}</v></c>`; }
        return `<c r="${ref}" t="inlineStr"${head}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('') + '</row>').join('');
      const cols = s.widths ? '<cols>' + s.widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>' : '';
      files.push([`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${rowsXml}</sheetData></worksheet>`]);
    });
    return zip(files);
  }

  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  root.IO = { readAnyFile, readDelimited, readXlsx, writeXlsx, download, unzip };
})(self);
