/*
 * NUTRANTARA — penulis PDF mini tanpa pustaka luar (sejak 2.2), window.NutraPdf.
 * Dipakai panel guru untuk mengunduh Rekap Menu Juara sebagai berkas .pdf asli (CSP melarang CDN, server kelas bisa luring).
 * Isi: PDF 1.4 tanpa kompresi, ukuran A4, fon standar Helvetica/Helvetica-Bold (WinAnsi, tidak perlu menyematkan fon).
 * Huruf di luar WinAnsi (emoji, panah) diganti padanan ASCII. Teks dibungkus otomatis dan halaman berganti sendiri.
 * Skrip biasa tanpa DOM: uji asap memuatnya lewat vm.
 *
 * const doc = NutraPdf.create({ title, footer });
 * doc.text(teks, { size, bold, color, indent, gap }); doc.band(teks, { color }); doc.row(sel, lebar, { bold, fill });
 * doc.gap(pt); doc.rule(); doc.newPage(); doc.ensure(pt); doc.build() → Uint8Array berkas .pdf
 */
window.NutraPdf = (() => {
  const W = 595.28;
  const H = 841.89;
  const M = 40; // margin
  // Lebar huruf Helvetica (AFM, per 1000 em) untuk kode 32–126; huruf lain dianggap 556.
  const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const WIN = {
    '€': 0x80,
    '‚': 0x82,
    '„': 0x84,
    '…': 0x85,
    '‘': 0x91,
    '’': 0x92,
    '“': 0x93,
    '”': 0x94,
    '•': 0x95,
    '–': 0x96,
    '—': 0x97,
    '™': 0x99
  };
  const SUB = {
    '→': '->',
    '←': '<-',
    '✓': 'v',
    '✗': 'x',
    '✦': '*',
    '★': '*',
    '☆': '*',
    '≥': '>=',
    '≤': '<=',
    '×': 'x',
    '−': '-',
    '\t': ' '
  };

  /** Unicode → string satu-bita WinAnsi. */
  function ansi(s) {
    let out = '';
    for (const ch of String(s ?? '').normalize('NFC')) {
      const c = ch.codePointAt(0);
      if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
      else if (SUB[ch]) out += SUB[ch];
      else if ((c >= 32 && c < 127) || (c >= 160 && c < 256) || c === 10) out += ch; // baris baru dipertahankan untuk wrap()
      else if (c >= 0x1f000
          || (c >= 0x2600 && c < 0x2800)
          || (c >= 0xfe00 && c < 0xfe10)
          || c === 0x200d
          || c === 13) continue; // emoji & variasi: buang
      else out += '?';
    }
    return out;
  }
  const charW = (code, bold) => (code >= 32 && code <= 126 ? HW[code - 32] : 556) * (bold ? 1.07 : 1);
  const width = (s, size, bold) => {
    let n = 0;
    for (let i = 0; i < s.length; i += 1) n += charW(s.charCodeAt(i), bold);
    return (n * size) / 1000;
  };
  const esc = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const rgb = (hex) => {
    const n = parseInt(String(hex || '#000').slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(' ');
  };

  /** Bungkus teks (sudah WinAnsi) ke lebar maks.; baris baru di teks asli dipertahankan, kata terlalu panjang dipotong. */
  function wrap(s, max, size, bold) {
    const lines = [];
    s.split(/\r?\n/).forEach((para) => {
      let line = '';
      para.split(/ +/).forEach((word) => {
        const tryLine = line ? `${line} ${word}` : word;
        if (width(tryLine, size, bold) <= max) { line = tryLine; return; }
        if (line) lines.push(line);
        line = word;
        while (width(line, size, bold) > max) {
          let k = line.length - 1;
          while (k > 1 && width(line.slice(0, k), size, bold) > max) k -= 1;
          lines.push(line.slice(0, k));
          line = line.slice(k);
        }
      });
      lines.push(line);
    });
    return lines;
  }

  function create(opts = {}) {
    const pages = [];
    let ops = null;
    let y = 0;
    const newPage = () => { ops = []; pages.push(ops); y = H - M; };
    newPage();
    const ensure = (h) => { if (y - h < M + 14) newPage(); };
    const put = (s, x, yy, size, bold, color) => ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${x.toFixed(2)} ${yy.toFixed(2)} Td (${esc(s)}) Tj ET`
    );

    const api = {
      get y() { return y; },
      contentWidth: W - 2 * M,
      newPage,
      ensure,
      gap(h) { y -= h; },
      text(t, o = {}) {
        const size = o.size || 10;
        const lead = size * 1.3;
        const x = M + (o.indent || 0);
        wrap(ansi(t), W - M - x, size, o.bold).forEach((line) => {
          ensure(lead);
          y -= lead;
          put(line, x, y + size * 0.25, size, o.bold, o.color);
        });
        y -= o.gap ?? 3;
      },
      band(t, o = {}) {
        const size = o.size || 12;
        const lines = wrap(ansi(t), W - 2 * M - 16, size, true);
        const h = lines.length * size * 1.3 + 10;
        ensure(h + 4);
        ops.push(
          `${rgb(o.color || '#0f766e')} rg ${M} ${(y - h).toFixed(2)} ${(W - 2 * M).toFixed(2)} ${h.toFixed(2)} re f`
        );
        lines.forEach(
          (line, i) => put(line, M + 8, y - 5 - (i + 1) * size * 1.3 + size * 0.3, size, true, o.text || '#ffffff')
        );
        y -= h + 6;
      },
      /** Satu baris tabel: cells = teks, widths = lebar kolom (pt), tinggi baris mengikuti sel terpanjang. */
      row(cells, widths, o = {}) {
        const size = o.size || 8.5;
        const lead = size * 1.25;
        const wrapped = cells.map((c, i) => wrap(ansi(c), widths[i] - 6, size, o.bold));
        const h = Math.max(...wrapped.map((l) => l.length)) * lead + 5;
        ensure(h);
        let x = M;
        if (o.fill) ops.push(
          `${rgb(o.fill)} rg ${M} ${(y - h).toFixed(2)} ${widths.reduce(
            (a, b) => a + b,
            0
          ).toFixed(2)} ${h.toFixed(2)} re f`
        );
        ops.push(
          `0.80 0.84 0.86 RG 0.5 w ${M} ${(y - h).toFixed(2)} m ${(M + widths.reduce(
            (a, b) => a + b,
            0
          )).toFixed(2)} ${(y - h).toFixed(2)} l S`
        );
        wrapped.forEach((lines, i) => {
          lines.forEach((line, j) => put(line, x + 3, y - 3 - (j + 1) * lead + size * 0.3, size, o.bold, o.color));
          x += widths[i];
        });
        y -= h;
      },
      rule(color) {
        ensure(8);
        y -= 4;
        ops.push(
          `${rgb(color || '#cbd5e1')} RG 0.8 w ${M} ${y.toFixed(2)} m ${(W - M).toFixed(2)} ${y.toFixed(2)} l S`
        );
        y -= 6;
      },

      build() {
        const foot = ansi(opts.footer || opts.title || '');
        pages.forEach((p, i) => {
          const label = `Halaman ${i + 1} dari ${pages.length}`;
          p.push(`BT /F1 7.5 Tf 0.39 0.45 0.55 rg ${M} 22 Td (${esc(foot)}) Tj ET`);
          p.push(
            `BT /F1 7.5 Tf 0.39 0.45 0.55 rg ${(W - M - width(label, 7.5)).toFixed(2)} 22 Td (${esc(label)}) Tj ET`
          );
        });
        const objs = [];
        const add = (body) => { objs.push(body); return objs.length; };
        const catalog = add('');
        const tree = add('');
        const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
        const kids = pages.map((p) => {
          const stream = p.join('\n');
          const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
          return add(
            `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`
          );
        });
        objs[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
        objs[tree - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
        const info = add(`<< /Title (${esc(ansi(opts.title || 'NUTRANTARA'))}) /Producer (NUTRANTARA) >>`);
        let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
        const offsets = objs.map((body, i) => {
          const at = out.length;
          out += `${i + 1} 0 obj\n${body}\nendobj\n`;
          return at;
        });
        const xref = out.length;
        out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(
          10,
          '0'
        )} 00000 n \n`).join('')}`;
        out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        const bytes = new Uint8Array(out.length);
        for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i) & 255;
        return bytes;
      }
    };
    return api;
  }

  return { create, ansi, wrap };
})();
