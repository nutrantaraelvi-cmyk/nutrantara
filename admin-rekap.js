/*
 * Panel guru NUTRANTARA — Rekap Jawaban Siswa (sejak 1.7).
 * Meminta laporan `rekap` dari server (disusun rekap-core.js di server), menampilkannya dalam empat tampilan
 * (Ringkasan nilai, Jawaban per soal, Analisis butir soal, Tulisan siswa) dengan filter, lalu mengunduhnya sebagai
 * Excel (.xlsx: semua lembar + matriks 1/0), CSV (tampilan & filter aktif), atau mencetaknya (lembar jawaban per siswa).
 * Satu definisi kolom (VIEWS) dipakai untuk tabel layar, CSV, Excel, dan cetak agar isinya selalu sama.
 * Tersambung ke admin.js lewat window.NutraAdmin (kirim perintah) dan event `nutra:admin` (pesan dari server).
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const PAGE = 200; // baris yang digambar di layar; unduhan & cetak selalu memuat semua baris
  const admin = () => window.NutraAdmin;

  let R = null; // laporan terakhir dari server
  let view = 'nilai';
  let limit = PAGE;
  let loading = false;
  const F = { bagian: '', pos: '', regu: '', siswa: '', hasil: '', urut: 'nomor' };

  // Waktu ditulis "2026-11-28 10:32" (waktu lokal) agar bisa diurutkan di Excel.
  const stamp = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? ''
        : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const posLabel = (r) => (r.pos ? `Pos ${r.pos}` : '—');
  const hasilHtml = (r) => (r.hasil === 'Benar'
      ? '<span class="rk-hasil ok">✓ Benar</span>'
      : r.hasil === 'Salah' ? '<span class="rk-hasil no">✗ Salah</span>' : '<span class="rk-hasil">—</span>');
  const sebaranText = (r) => (r.sebaran || []).map((o) => `${o.pilihan}: ${o.n}${o.kunci ? ' (kunci)' : ''}`).join(' | ');
  // Nilai dari pos yang sudah dikerjakan: sama dengan rapor sementara siswa (evaluateAll di game.js).
  // Pos dihitung bila sudah ada jawaban (Pos 1–5) atau sudah dimulai (Pos 6); maks. per pos = tantangan × 30 + segel
  // 20.
  // Bila keenam pos tersegel, dasarnya seluruh 420 sehingga sama dengan nilai ekspedisi.
  const MISSIONS = window.NUTRANTARA_MISSIONS || [];
  const predikatOf = (n) => (n >= 90 ? 'A' : n >= 75 ? 'B' : n >= 60 ? 'C' : 'D');
  const maxPos = (m) => (m.type === 'analysis' ? m.challenges.length * 30 : 0) + 20;
  const progresCache = new WeakMap();
  function progres(r) {
    if (progresCache.has(r)) return progresCache.get(r);
    const started = MISSIONS.filter(
      (m) => (m.type === 'analysis'
          ? r[`pos${m.id}`] !== null && r[`pos${m.id}`] !== undefined
          : r[`pos${m.id}`] && r[`pos${m.id}`] !== 'Belum mulai')
    );
    const finished = MISSIONS.length > 0 && Number(r.segel) >= MISSIONS.length;
    const base = finished ? MISSIONS.reduce((n, m) => n + maxPos(m), 0) : started.reduce((n, m) => n + maxPos(m), 0);
    const nilai = base ? Math.min(100, Math.round(((Number(r.skor) || 0) / base) * 100)) : null;
    const out = { dikerjakan: started.length, maks: base, nilai, predikat: nilai === null ? '—' : predikatOf(nilai) };
    progresCache.set(r, out);
    return out;
  }
  const decimal = (n) => (n === null || n === undefined ? '—' : n.toFixed(2).replace('.', ','));

  // Kolom: h = judul, v = nilai untuk berkas/CSV, w = lebar Excel, wrap = teks terbungkus,
  // screen: false = hanya di berkas, html = isi sel di layar (wajib sudah di-escape), cls = kelas sel di layar.
  const C = {
    siswa: { h: 'Siswa', v: (r) => r.siswa, w: 18 },
    regu: { h: 'Regu', v: (r) => r.regu, w: 9 },
    bagian: { h: 'Bagian', v: (r) => r.bagian, w: 12 },
    pos: { h: 'Pos', v: (r) => r.pos, w: 6, html: posLabel },
    waktu: { h: 'Waktu', v: (r) => stamp(r.waktu), w: 16, cls: 'rk-nowrap' }
  };
  const VIEWS = {
    nilai: {
      label: 'Ringkasan Nilai',
      filters: ['regu', 'siswa'],
      rows: () => R.siswa,
      hint: 'Satu baris per siswa. Skor ekspedisi maks. 420 (nilai 0–100 = skor ÷ 420 × 100; predikat A ≥ 90, B ≥ 75, C ≥ 60, selain itu D). “Nilai pos dikerjakan” = skor ÷ maks. pos yang sudah dikerjakan × 100, sama dengan rapor sementara yang dilihat siswa; setelah 6 segel kedua nilai sama. Skor PjBL terpisah, maks. 500. Kolom tambahan (per POS PjBL, XP, Bos, Kampung) ada di berkas Excel/CSV.',
      cols: [
        C.siswa, C.regu,
        { h: 'Status', v: (r) => r.daring, w: 9, screen: false },
        { h: 'Skor ekspedisi (/420)', v: (r) => r.skor, w: 12 },
        { h: 'Nilai ekspedisi (0–100)', v: (r) => r.nilai, w: 12 },
        { h: 'Predikat', v: (r) => r.predikat, w: 9 },
        { h: 'Pos dikerjakan (/6)', v: (r) => progres(r).dikerjakan, w: 10 },
        { h: 'Maks. pos dikerjakan', v: (r) => progres(r).maks, w: 10, screen: false },
        { h: 'Nilai pos dikerjakan (0–100)', v: (r) => progres(r).nilai, w: 13, html: (r) => {
          const g = progres(r);
          return g.nilai === null ? '—' : `${g.nilai} <small>(${esc(g.predikat)})</small>`;
        } },
        { h: 'Predikat pos dikerjakan', v: (r) => progres(r).predikat, w: 10, screen: false },
        { h: 'Segel (/6)', v: (r) => r.segel, w: 9 },
        { h: 'Benar ekspedisi (/10)', v: (r) => r.ekspBenar, w: 12 },
        ...[1, 2, 3, 4, 5].map((n) => ({ h: `Pos ${n} benar (/2)`, v: (r) => r[`pos${n}`], w: 10 })),
        { h: 'Pos 6', v: (r) => r.pos6, w: 13 },
        { h: 'Skor PjBL (/500)', v: (r) => r.pjbl, w: 11 },
        { h: 'Nilai PjBL (0–100)', v: (r) => r.nilaiPjbl, w: 11 },
        ...[1, 2, 3, 4, 5].map((n) => ({ h: `PjBL POS ${n} (/100)`, v: (r) => r[`pjbl${n}`], w: 10, screen: false })),
        { h: 'Menu POS 6', v: (r) => r.menu, w: 22, screen: false },
        { h: 'Menu disajikan', v: (r) => r.disajikan, w: 10 },
        { h: 'Rubrik prototype', v: (r) => r.rubrik, w: 22 },
        { h: 'Refleksi PjBL', v: (r) => r.refleksiPjbl, w: 10, screen: false },
        { h: 'Level', v: (r) => r.level, w: 7 },
        { h: 'XP', v: (r) => r.xp, w: 8, screen: false },
        { h: 'Quest Kampung tuntas', v: (r) => r.kampung, w: 10, screen: false },
        { h: 'Bos: benar', v: (r) => r.bosBenar, w: 9, screen: false },
        { h: 'Bos: dijawab', v: (r) => r.bosDijawab, w: 9, screen: false },
        { h: 'Terakhir aktif', v: (r) => stamp(r.terakhirAktif), w: 16, cls: 'rk-nowrap' },
        {
          h: 'Catatan validasi server',
          v: (r) => r.catatan,
          w: 40,
          wrap: true,
          html: (r) => (r.catatan
              ? `<span class="warn" title="${esc(r.catatan)}">⚠ ${r.catatan.split(' · ').length} catatan</span>`
              : '')
        }
      ]
    },
    jawaban: {
      label: 'Jawaban per Soal',
      filters: ['bagian', 'pos', 'regu', 'siswa', 'hasil'],
      rows: () => R.jawaban,
      hint: 'Satu baris per siswa per soal yang sudah dijawab, lengkap dengan kunci. Pilih satu siswa lalu tekan Cetak untuk lembar jawaban per siswa. PjBL: Hasil menilai pilihan pribadi, Poin dari jawaban kelompok.',
      cols: [
        C.siswa, C.regu, C.bagian, C.pos,
        { h: 'Kode butir', v: (r) => r.butir, w: 10, screen: false },
        {
          h: 'Butir',
          v: (r) => r.no,
          w: 22,
          wrap: true,
          html: (r) => `<b>${esc(r.butir)}</b><br><small>${esc(r.no)}</small>`
        },
        { h: 'Soal', v: (r) => r.soal, w: 50, wrap: true, cls: 'rk-long' },
        { h: 'Jawaban siswa', v: (r) => r.jawaban, w: 45, wrap: true, cls: 'rk-long' },
        { h: 'Kunci jawaban', v: (r) => r.kunci, w: 45, wrap: true, cls: 'rk-long' },
        { h: 'Hasil', v: (r) => r.hasil, w: 8, html: hasilHtml, cls: 'rk-nowrap' },
        { h: 'Poin', v: (r) => r.poin, w: 6 },
        { h: 'Poin maks.', v: (r) => r.maks, w: 7, screen: false },
        { h: 'Keterangan', v: (r) => r.keterangan, w: 36, wrap: true, cls: 'rk-mid' },
        C.waktu
      ]
    },
    analisis: {
      label: 'Analisis Butir',
      filters: ['bagian', 'pos', 'urut'],
      rows: () => R.analisis,
      hint: 'Tingkat kesukaran = persentase jawaban benar (> 70% mudah, 30–70% sedang, < 30% sukar). Daya beda = proporsi benar kelompok atas 27% dikurangi kelompok bawah 27% (≥ 0,40 sangat baik, 0,30–0,39 baik, 0,20–0,29 cukup, < 0,20 perlu ditinjau); dihitung bila minimal 10 siswa menjawab. Butir dengan % benar rendah menunjukkan miskonsepsi yang perlu dibahas di kelas.',
      cols: [
        { h: 'Kode butir', v: (r) => r.butir, w: 11 },
        C.bagian, C.pos,
        { h: 'Butir', v: (r) => r.no, w: 22, wrap: true },
        { h: 'Soal', v: (r) => r.soal, w: 50, wrap: true, cls: 'rk-long' },
        { h: 'Kunci jawaban', v: (r) => r.kunci, w: 40, wrap: true, cls: 'rk-mid' },
        { h: 'Dijawab', v: (r) => r.dijawab, w: 8 },
        { h: 'Benar', v: (r) => r.benar, w: 8 },
        {
          h: '% benar',
          v: (r) => r.persen,
          w: 8,
          html: (r) => (r.persen === null
              ? '—'
              : `<span class="rk-bar" style="--p:${Number(r.persen)}%"><b>${Number(r.persen)}%</b></span>`)
        },
        { h: 'Tingkat kesukaran', v: (r) => r.tingkat, w: 11 },
        { h: 'Daya beda', v: (r) => r.dayaBeda, w: 9, html: (r) => decimal(r.dayaBeda) },
        { h: 'Kualitas daya beda', v: (r) => r.kualitas, w: 13 },
        {
          h: 'Sebaran jawaban',
          v: sebaranText,
          w: 60,
          wrap: true,
          cls: 'rk-long',
          html: (r) => ((r.sebaran || []).length ? `<ul class="rk-seb">${r.sebaran.map(
            (o) => `<li${o.kunci ? ' class="key"' : ''}><b>${Number(o.n)}×</b> ${esc(o.pilihan)}${o.kunci ? ' <em>(kunci)</em>' : ''}</li>`
          ).join('')}</ul>` : '—')
        },
        { h: 'Jawaban keliru terbanyak', v: (r) => r.keliru, w: 36, wrap: true, screen: false },
        { h: 'Catatan', v: (r) => r.catatan, w: 40, wrap: true, cls: 'rk-mid' }
      ]
    },
    menu: {
      label: 'Menu Juara',
      filters: ['regu', 'siswa'],
      rows: () => R.menu || [],
      hint: 'Rancangan Menu Juara dari Dapur Juara (Pos 6), versi terakhir tiap siswa (revisi bila sudah ada). Tabel ini dan PDF-nya diperbarui otomatis setiap ada siswa menyimpan, merevisi, atau menyegel menu. Angka gizi dihitung dari nilai per 100 g yang ditulis siswa × berat ÷ 100. Tekan “PDF Menu Juara” untuk mengunduh semua kartu menu.',
      cols: [
        C.siswa, C.regu,
        {
          h: 'Nama menu',
          v: (r) => r.menu,
          w: 24,
          wrap: true,
          html: (r) => `<b>${esc(r.menu)}</b>${r.rancanganRegu ? '<br><small>rancangan regu</small>' : ''}`
        },
        { h: 'Versi', v: (r) => r.versi, w: 16 },
        {
          h: 'Status',
          v: (r) => r.status,
          w: 9,
          html: (r) => (r.status === 'Tersegel'
              ? '<span class="rk-hasil ok">✓ Tersegel</span>'
              : '<span class="rk-hasil">Draf</span>')
        },
        { h: 'Sasaran', v: (r) => [r.sasaran, r.waktuMakan].filter(Boolean).join(' · '), w: 22, wrap: true },
        {
          h: 'Bahan (berat, sumber)',
          v: (r) => r.bahan.map(
            (b) => `${b.nama}${b.bentuk ? ` (${b.bentuk})` : ''} ${b.gram ?? '?'} g${b.sumber ? ` [${b.sumber}]` : ''}`
          ).join('; '),
          w: 50,
          wrap: true,
          cls: 'rk-long'
        },
        { h: 'Jumlah bahan', v: (r) => r.bahan.length, w: 8, screen: false },
        { h: 'Berat porsi (g)', v: (r) => r.berat, w: 9 },
        { h: 'Energi (kkal)', v: (r) => r.energi, w: 9 },
        { h: 'Protein (g)', v: (r) => r.protein, w: 9 },
        { h: 'Serat (g)', v: (r) => r.serat, w: 8 },
        { h: 'Data gizi belum lengkap', v: (r) => r.dataKurang, w: 9, screen: false },
        { h: 'Perubahan dari versi 1', v: (r) => r.selisih, w: 30, wrap: true, screen: false },
        { h: 'Alasan berbasis bukti', v: (r) => r.alasan, w: 50, wrap: true, cls: 'rk-long' },
        { h: 'Data yang belum tersedia', v: (r) => r.dataBelum, w: 36, wrap: true, screen: false },
        {
          h: 'Telaah',
          v: (r) => [r.telaah, r.penelaah && `penelaah ${r.penelaah}`].filter(Boolean).join(' · '),
          w: 18,
          wrap: true
        },
        { h: 'Catatan telaah', v: (r) => r.telaahCatatan, w: 40, wrap: true, screen: false },
        { h: 'Alasan revisi', v: (r) => r.alasanUbah, w: 40, wrap: true, cls: 'rk-mid' },
        { h: 'Refleksi: yang dipelajari', v: (r) => r.refleksi[0], w: 40, wrap: true, screen: false },
        { h: 'Refleksi: kontribusi', v: (r) => r.refleksi[1], w: 40, wrap: true, screen: false },
        C.waktu
      ]
    },
    menuPjbl: {
      label: 'Menu PjBL',
      filters: ['regu', 'siswa'],
      rows: () => R.menuPjbl || [],
      hint: 'Prototype menu PjBL POS 6 (piring Isi Piringku dari kartu bahan) milik kelompok tiap siswa, versi terakhir. Gizi dan harga dihitung server dari kartu bahan, cara olah, dan porsi; kriteria = 10 syarat menu POS 6. Rubrik: nilai guru bila sudah diisi, selain itu otomatis. Diperbarui otomatis setiap kelompok menyimpan atau menyajikan menu; ikut masuk PDF Menu Juara.',
      cols: [
        C.siswa, C.regu,
        { h: 'Nama menu', v: (r) => r.menu, w: 24, wrap: true, html: (r) => `<b>${esc(r.menu)}</b>${r.disusun ? `<br><small>disusun ${esc(r.disusun)}</small>` : ''}` },
        { h: 'Status', v: (r) => r.disajikan, w: 14, html: (r) => (r.status === 'Disajikan' ? '<span class="rk-hasil ok">✓ Disajikan</span>' : '<span class="rk-hasil">Draf</span>') },
        { h: 'Sasaran', v: (r) => r.sasaran, w: 22, wrap: true },
        { h: 'Isi piring (cara olah, porsi)', v: (r) => r.isi.map((x) => `${x.nama} (${x.olah.toLowerCase()}, ${x.porsi}×)`).join('; ') + (r.selingan ? `; selingan: ${r.selingan}` : ''), w: 50, wrap: true, cls: 'rk-long' },
        { h: 'Energi (kkal)', v: (r) => r.energi, w: 9 },
        { h: 'Protein (g)', v: (r) => r.protein, w: 9 },
        { h: 'Lemak (g)', v: (r) => r.lemak, w: 8, screen: false },
        { h: '% energi lemak', v: (r) => r.lemakPersen, w: 8, screen: false },
        { h: 'Gula (g)', v: (r) => r.gula, w: 8, screen: false },
        { h: 'Natrium (mg)', v: (r) => r.natrium, w: 9, screen: false },
        { h: '% sayur & buah', v: (r) => r.sayurBuah, w: 8, screen: false },
        { h: 'Harga (Rp)', v: (r) => r.harga, w: 9 },
        { h: 'Kriteria terpenuhi', v: (r) => r.kriteria, w: 9, html: (r) => `${esc(r.kriteria)}${r.belum ? `<br><small title="${esc(r.belum)}">belum: ${esc(r.belum)}</small>` : ''}` },
        { h: 'Kriteria belum terpenuhi', v: (r) => r.belum, w: 36, wrap: true, screen: false },
        { h: 'Bahan lokal', v: (r) => r.lokal, w: 30, wrap: true, screen: false },
        { h: 'Alergen', v: (r) => r.alergen, w: 18, wrap: true, screen: false },
        { h: 'Rubrik (total)', v: (r) => r.rubrikTotal, w: 9 },
        { h: 'Rubrik per aspek', v: (r) => r.rubrik.map((x) => `${x.nama}: ${x.nilai ?? '—'}${x.sumber ? ` (${x.sumber})` : ''}`).join('; '), w: 40, wrap: true, screen: false },
        { h: 'Alasan menu', v: (r) => r.alasan, w: 50, wrap: true, cls: 'rk-long' },
        { h: 'Refleksi PjBL', v: (r) => r.refleksi.map((x, i) => `${i + 1}. ${x.a}`).join('\n'), w: 50, wrap: true, screen: false },
        C.waktu
      ]
    },
    tulisan: {
      label: 'Tulisan Siswa',
      filters: ['bagian', 'pos', 'regu', 'siswa'],
      rows: () => R.tulisan,
      hint: 'Jawaban terbuka untuk dinilai dengan rubrik: alasan Paspor Pos 1–5, rancangan/telaah/revisi/refleksi Pos 6, logbook kelompok, prototype menu, dan refleksi PjBL.',
      cols: [
        C.siswa, C.regu, C.bagian, C.pos,
        { h: 'Jenis', v: (r) => r.jenis, w: 24, wrap: true },
        { h: 'Isi', v: (r) => r.isi, w: 80, wrap: true, cls: 'rk-text' },
        { h: 'Keterangan', v: (r) => r.keterangan, w: 36, wrap: true, cls: 'rk-mid' },
        C.waktu
      ]
    }
  };

  // ---------- Filter ----------

  const FILTER_LABEL = { bagian: 'Bagian', pos: 'Pos', regu: 'Regu', siswa: 'Siswa', hasil: 'Hasil', urut: 'Urutkan' };
  function sortRows(rows) {
    if (view !== 'analisis' || F.urut === 'nomor') return rows;
    const val = F.urut === 'sukar' ? (r) => r.persen : (r) => r.dayaBeda;
    return rows.slice().sort((a, b) => (val(a) === null) - (val(b) === null) || (val(a) ?? 0) - (val(b) ?? 0));
  }
  function filtered() {
    const v = VIEWS[view];
    return sortRows(v.rows().filter((r) => v.filters.every((f) => {
      if (f === 'bagian') return !F.bagian || r.bagian === F.bagian;
      if (f === 'pos') return !F.pos || String(r.pos) === F.pos;
      if (f === 'regu') return !F.regu || (F.regu === '-' ? !r.regu : r.regu === F.regu);
      if (f === 'siswa') return !F.siswa || r.sid === F.siswa;
      if (f === 'hasil') return !F.hasil || r.hasil === F.hasil;
      return true;
    })));
  }
  function describeFilters() {
    const parts = VIEWS[view].filters.filter((f) => f !== 'urut' && F[f]).map((f) => {
      const sel = $(`#rk-f-${f}`);
      const opt = sel && [...sel.options].find((o) => o.value === F[f]);
      return `${FILTER_LABEL[f]}: ${opt ? opt.textContent : F[f]}`;
    });
    return parts.length ? parts.join(' · ') : 'Semua data';
  }

  /** Isi pilihan filter dari data; nilai yang tidak ada lagi dikembalikan ke "Semua". */
  function fillFilters() {
    const set = (key, options) => {
      const sel = $(`#rk-f-${key}`);
      if (!sel) return;
      sel.innerHTML = options.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join('');
      if (!options.some(([value]) => value === F[key])) F[key] = options[0][0];
      sel.value = F[key];
    };
    const rows = VIEWS[view].rows();
    set('bagian', [['', 'Semua bagian'], ...[...new Set(rows.map((r) => r.bagian))].map((b) => [b, b])]);
    set('pos', [
      ['', 'Semua pos'],
      ...[...new Set(rows.map((r) => r.pos).filter(Boolean))].sort((a, b) => a - b).map((n) => [String(n), `Pos ${n}`])
    ]);
    const teams = [...new Set(R.siswa.map((s) => s.regu).filter(Boolean))].sort();
    set('regu', [['', 'Semua regu'], ['-', 'Tanpa regu (solo)'], ...teams.map((t) => [t, `Regu ${t}`])]);
    set('siswa', [['', `Semua siswa (${R.siswa.length})`], ...R.siswa.map((s) => [s.sid, s.siswa])]);
    set('hasil', [['', 'Semua hasil'], ['Benar', '✓ Benar'], ['Salah', '✗ Salah']]);
    set('urut', [['nomor', 'Nomor butir'], ['sukar', 'Paling sukar dulu'], ['beda', 'Daya beda terendah dulu']]);
    Object.keys(FILTER_LABEL).forEach((f) => {
      const wrap = $(`#rk-w-${f}`);
      if (wrap) wrap.hidden = !VIEWS[view].filters.includes(f);
    });
  }

  // ---------- Tampilan ----------

  let loadTimer = null;
  let autoTimer = null;
  function setBusy(on) {
    loading = on;
    clearTimeout(loadTimer);
    // Bila koneksi putus di tengah pemuatan, balasan tidak pernah datang: jangan biarkan tombol terkunci "Memuat…".
    if (on) loadTimer = setTimeout(() => {
      if (loading) {
        setBusy(false);
        render();
        admin().toast('Rekap belum diterima dari server. Periksa koneksi, lalu tekan Muat rekap lagi.');
      }
    }, 30000);
    const b = $('#rk-load');
    b.disabled = on;
    b.textContent = on ? 'Memuat…' : R ? '⟳ Muat ulang rekap' : '⟳ Muat rekap';
    ['#rk-xlsx', '#rk-csv', '#rk-print', '#rk-pdf'].forEach((s) => { $(s).disabled = on || !R; });
  }

  function render() {
    document.querySelectorAll('[data-rk-view]').forEach(
      (b) => b.setAttribute('aria-pressed', String(b.dataset.rkView === view))
    );
    const table = $('#rk-table');
    if (!R) {
      $('#rk-hint').textContent = '';
      $('#rk-count').textContent = loading
          ? 'Memuat rekap dari server…'
          : 'Tekan “Muat rekap” untuk mengambil data jawaban terbaru dari server kelas.';
      table.innerHTML = '';
      $('#rk-more').hidden = true;
      return;
    }
    const v = VIEWS[view];
    const cols = v.cols.filter((c) => c.screen !== false);
    const rows = filtered();
    $('#rk-hint').textContent = v.hint;
    $('#rk-count').textContent = rows.length
      ? `${rows.length.toLocaleString('id-ID')} baris${rows.length > limit
          ? `, ${limit.toLocaleString('id-ID')} pertama ditampilkan`
          : ''} · ${describeFilters()}. CSV dan cetak memuat semua baris yang cocok dengan filter.`
      : `Tidak ada data yang cocok (${describeFilters()}).`;
    const cellHtml = (c, r) => (c.html ? c.html(r) : esc(c.v(r) ?? ''));
    table.innerHTML = `<thead><tr>${cols.map((c) => `<th scope="col">${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${rows.slice(
      0,
      limit
    ).map(
      (r) => `<tr>${cols.map(
        (c, i) => (i === 0 ? `<th scope="row">${cellHtml(
          c,
          r
        )}</th>` : `<td${c.cls ? ` class="${c.cls}"` : ''}>${cellHtml(c, r)}</td>`)
      ).join('')}</tr>`
    ).join('')}</tbody>`;
    const more = $('#rk-more');
    more.hidden = rows.length <= limit;
    more.textContent = `Tampilkan ${Math.min(1000, rows.length - limit).toLocaleString('id-ID')} baris lagi`;
  }

  function load() {
    if (loading) return;
    if (!admin() || !admin().isAuthed()) return;
    setBusy(true);
    render();
    admin().command('rekap');
  }

  // ---------- Unduh & cetak ----------

  const fileStamp = () => stamp(new Date().toISOString()).replace(/[: ]/g, '-');
  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Teks siswa yang diawali = + - @ dijalankan sebagai rumus oleh Excel/Sheets: awali dengan ' agar tetap teks.
  const csvCell = (v) => {
    if (typeof v === 'number') return String(v);
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  function exportCsv() {
    const v = VIEWS[view];
    const rows = filtered();
    const text = [
      v.cols.map((c) => csvCell(c.h)).join(','),
      ...rows.map((r) => v.cols.map((c) => csvCell(c.v(r))).join(','))
    ].join('\r\n');
    download(
      `nutrantara-${v.label.toLowerCase().replace(/\s+/g, '-')}-${fileStamp()}.csv`,
      `﻿${text}`,
      'text/csv;charset=utf-8'
    );
    admin().toast(`CSV “${v.label}” diunduh (${rows.length} baris).`);
  }

  const sheetOf = (key) => {
    const v = VIEWS[key];
    return {
      name: v.label,
      cols: v.cols.map((c) => ({ h: c.h, w: c.w, wrap: c.wrap })),
      rows: v.rows().map((r) => v.cols.map((c) => c.v(r)))
    };
  };
  /** Matriks siswa × butir: 1 = benar, 0 = salah, kosong = belum dijawab (masukan untuk aplikasi analisis butir). */
  function matrixSheet(bagian, name) {
    const items = R.analisis.filter((a) => a.bagian === bagian);
    const map = new Map();
    R.jawaban.forEach((j) => {
      if (j.bagian === bagian && j.hasil !== '—') map.set(`${j.sid}|${j.butir}`, j.hasil === 'Benar' ? 1 : 0);
    });
    return {
      name,
      cols: [
        { h: 'Siswa', w: 18 },
        { h: 'Regu', w: 9 },
        ...items.map((a) => ({ h: a.butir, w: 8 })),
        { h: 'Jumlah benar', w: 10 },
        { h: 'Dijawab', w: 9 }
      ],
      rows: R.siswa.map((s) => {
        const vals = items.map((a) => (map.has(`${s.sid}|${a.butir}`) ? map.get(`${s.sid}|${a.butir}`) : null));
        const got = vals.filter((x) => x !== null);
        return [s.siswa, s.regu, ...vals, got.reduce((n, x) => n + x, 0), got.length];
      })
    };
  }
  function guideSheet() {
    const m = R.meta;
    return {
      name: 'Petunjuk',
      filter: false,
      cols: [{ h: 'Bagian', w: 24 }, { h: 'Keterangan', w: 110, wrap: true }],
      rows: [
        ['Berkas', 'NUTRANTARA — Rekap Jawaban Siswa (Biologi kelas XI, sistem pencernaan)'],
        ['Data server per', stamp(m.dibuat)],
        ['Kode kelas', m.kelas || '(tanpa kode kelas)'],
        ['Jumlah siswa', m.jumlahSiswa],
        [
          'Ringkasan Nilai',
          `Satu baris per siswa: skor ekspedisi (maks. ${m.maksEkspedisi}), nilai 0–100 dan predikat dari ${m.maksEkspedisi} (A ≥ 90, B ≥ 75, C ≥ 60, D), nilai dan predikat dari pos yang sudah dikerjakan (sama dengan rapor sementara siswa; sama dengan nilai dari ${m.maksEkspedisi} setelah 6 segel), segel, benar per pos, skor PjBL (maks. ${m.maksPjbl}), rubrik prototype, level, quest Kampung, jawaban Bos Mitos Gizi, dan catatan validasi server.`
        ],
        [
          'Jawaban per Soal',
          'Satu baris per siswa per soal yang sudah dijawab: soal, jawaban siswa, kunci, hasil (Benar/Salah), poin, keterangan, dan waktu. Ekspedisi: tiap tantangan dijawab sekali (benar 30 poin). Pos 1 dan Pos 2 punya beberapa varian kasus, jadi soal dan kunci mengikuti kasus masing-masing siswa. Pada pos yang dikerjakan regu, jawaban tantangan adalah jawaban bersama regu. PjBL: Hasil menilai pilihan pribadi siswa; Poin berasal dari jawaban kelompok (benar di percobaan 1 = 10, percobaan 2 = 5).'
        ],
        [
          'Matriks Ekspedisi / PjBL',
          '1 = benar, 0 = salah, kosong = belum dijawab. Siap dipakai untuk analisis butir lanjutan (mis. aplikasi analisis soal).'
        ],
        [
          'Analisis Butir',
          `Tingkat kesukaran (persentase benar: > 70% mudah, 30–70% sedang, < 30% sukar), daya beda (kelompok atas − bawah 27%: ≥ 0,40 sangat baik, 0,30–0,39 baik, 0,20–0,29 cukup, < 0,20 perlu ditinjau; dihitung bila ≥ ${m.minDayaBeda} siswa menjawab), sebaran jawaban, dan jawaban keliru terbanyak. Ekspedisi: jawaban regu dihitung sekali per regu. Bos Mitos Gizi: jumlah jawaban seluruh event.`
        ],
        [
          'Menu Juara',
          'Rancangan menu Dapur Juara (Pos 6), versi terakhir tiap siswa: nama menu, sasaran, bahan dengan berat dan sumber data, total energi/protein/serat (nilai per 100 g × berat ÷ 100 dari data yang ditulis siswa), alasan berbasis bukti, hasil telaah, alasan revisi, dan refleksi. Kartu menu lengkap tersedia sebagai PDF lewat tombol “PDF Menu Juara”.'
        ],
        [
          'Menu PjBL',
          'Prototype menu PjBL POS 6 (piring Isi Piringku) milik kelompok tiap siswa: isi piring dengan cara olah dan porsi, total energi/protein/lemak/gula/natrium dan harga (dihitung server dari kartu bahan), persentase sayur & buah, 10 kriteria menu, bahan lokal, alergen, rubrik (nilai guru bila ada, selain itu otomatis), status presentasi, alasan, dan refleksi PjBL. Ikut tercetak di PDF Menu Juara.'
        ],
        [
          'Tulisan Siswa',
          'Jawaban terbuka untuk dinilai dengan rubrik: alasan Paspor, rancangan/telaah/revisi/refleksi Pos 6, logbook kelompok, prototype menu, dan refleksi PjBL.'
        ],
        [
          'Catatan',
          'Angka gizi di Pos 1–5 adalah data simulasi, bukan saran gizi. Siswa yang bermain sebagai tamu (tanpa server kelas) tidak tercatat. Berkas ini berisi alias siswa: simpan dan bagikan sesuai kebijakan data sekolah.'
        ]
      ]
    };
  }
  function exportXlsx() {
    if (!window.NutraXlsx) { admin().toast('Penulis Excel belum termuat. Muat ulang halaman.'); return; }
    const bytes = window.NutraXlsx.build([
      guideSheet(), sheetOf('nilai'), sheetOf('menu'), sheetOf('menuPjbl'), sheetOf('jawaban'), matrixSheet(
        'Ekspedisi',
        'Matriks Ekspedisi'
      ), matrixSheet('PjBL', 'Matriks PjBL'), sheetOf('analisis'), sheetOf('tulisan')
    ]);
    download(
      `nutrantara-rekap-jawaban-${fileStamp()}.xlsx`,
      bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    admin().toast(
      `Excel rekap diunduh: ${R.siswa.length} siswa, ${R.jawaban.length} jawaban, ${R.tulisan.length} tulisan.`
    );
  }

  /**
   * PDF asli (bukan dialog cetak): Menu Juara Dapur Juara (Pos 6) + prototype menu PjBL POS 6.
   * Tiap bagian: daftar ringkas, lalu satu kartu per menu. Rancangan regu/kelompok dicetak sekali, dengan refleksi tiap anggota.
   * Di tampilan Menu Juara / Menu PjBL, filter regu & siswa ikut berlaku; di tampilan lain semua menu dicetak.
   */
  function exportMenuPdf() {
    if (!window.NutraPdf) { admin().toast('Penulis PDF belum termuat. Muat ulang halaman.'); return; }
    const byFilter = view === 'menu' || view === 'menuPjbl';
    const pick = (list) => (list || []).filter((r) => !byFilter || ((!F.regu || (F.regu === '-' ? !r.regu : r.regu === F.regu)) && (!F.siswa || r.sid === F.siswa)));
    const rows = pick(R.menu);
    const rowsPj = pick(R.menuPjbl);
    if (!rows.length && !rowsPj.length) { admin().toast('Belum ada Menu Juara atau prototype menu PjBL yang tersimpan.'); return; }
    const group = (list, shared) => {
      const cards = new Map();
      list.forEach((r) => {
        const key = shared(r) && r.regu ? `regu:${r.regu}` : r.sid;
        if (!cards.has(key)) cards.set(key, { ...r, anggota: [] });
        const c = cards.get(key);
        c.anggota.push(r);
        if (r.status === 'Tersegel') c.status = 'Tersegel';
      });
      return [...cards.values()];
    };
    const list = group(rows, (r) => r.rancanganRegu);
    const listPj = group(rowsPj, () => true); // menu PjBL selalu milik kelompok (regu) bila siswa punya regu
    const nama = (c, shared) => (shared && c.regu
        ? `Regu ${c.regu}: ${c.anggota.map((a) => a.siswa).join(', ')}`
        : c.siswa + (c.regu ? ` (regu ${c.regu})` : ''));
    const n1 = (v) => (v === null || v === undefined ? '?' : String(v).replace('.', ','));
    const rp = (v) => `Rp${Number(v || 0).toLocaleString('id-ID')}`;
    const doc = window.NutraPdf.create({
      title: 'NUTRANTARA - Rekap Menu Juara',
      footer: `NUTRANTARA · Rekap Menu Juara · data server ${stamp(R.meta.dibuat)} · angka gizi Dapur Juara dari data yang ditulis siswa`
    });
    const part = (judul, isi) => {
      if (!isi) return;
      doc.text(judul, { size: 10, bold: true, color: '#0f766e', gap: 1 });
      doc.text(isi, { size: 9.5, gap: 6 });
    };
    doc.text('NUTRANTARA', { size: 9, bold: true, color: '#0f766e', gap: 0 });
    doc.text('Rekap Menu Juara · Pos 6', { size: 18, bold: true, gap: 2 });
    doc.text(`${R.meta.kelas ? `Kelas ${R.meta.kelas} · ` : ''}Dapur Juara: ${list.length} menu · PjBL POS 6: ${listPj.length} menu · ${byFilter ? describeFilters() : 'Semua data'} · data server ${stamp(R.meta.dibuat)} · diunduh ${stamp(new Date().toISOString())}`, { size: 9, color: '#475569', gap: 8 });

    // ---------- Ringkasan ----------
    if (list.length) {
      doc.text('A. Menu Juara · Dapur Juara (Ekspedisi Pos 6)', { size: 12, bold: true, gap: 4 });
      const wd = [22, 130, 135, 50, 52, 46, 40];
      wd.push(doc.contentWidth - wd.reduce((a, b) => a + b, 0));
      doc.row(['No', 'Menu', 'Siswa / regu', 'Status', 'Energi', 'Protein', 'Serat', 'Versi'], wd, { bold: true, fill: '#e2f3f1' });
      list.forEach((c, i) => doc.row([`A${i + 1}`, c.menu, nama(c, c.rancanganRegu), c.status, `${n1(c.energi)} kkal`, `${n1(c.protein)} g`, `${n1(c.serat)} g`, c.versi.startsWith('Revisi') ? 'Revisi' : 'Awal'], wd));
      doc.gap(12);
    }
    if (listPj.length) {
      doc.text('B. Prototype Menu PjBL POS 6 (Isi Piringku)', { size: 12, bold: true, gap: 4 });
      const wp = [22, 125, 130, 55, 50, 46, 48];
      wp.push(doc.contentWidth - wp.reduce((a, b) => a + b, 0));
      doc.row(['No', 'Menu', 'Kelompok', 'Status', 'Energi', 'Protein', 'Harga', 'Kriteria'], wp, { bold: true, fill: '#e2f3f1' });
      listPj.forEach((c, i) => doc.row([`B${i + 1}`, c.menu, nama(c, true), c.status, `${n1(c.energi)} kkal`, `${n1(c.protein)} g`, rp(c.harga), c.kriteria], wp));
    }

    // ---------- Kartu Menu Juara Dapur Juara ----------
    list.forEach((c, i) => {
      doc.newPage();
      doc.band(`A${i + 1}. ${c.menu}`, { color: c.status === 'Tersegel' ? '#0f766e' : '#b45309' });
      doc.text(`Dapur Juara · ${nama(c, c.rancanganRegu)} · ${c.versi} · ${c.status === 'Tersegel' ? 'Tersegel' : 'Draf (belum disegel)'} · ${stamp(c.waktu)}`, { size: 9, color: '#475569', gap: 6 });
      doc.text(`Sasaran: ${c.sasaran || '—'}${c.waktuMakan ? ` · Waktu makan: ${c.waktuMakan}` : ''}`, { bold: true, gap: 6 });
      const bw = [130, 52, 40, 54, 54, 46];
      bw.push(doc.contentWidth - bw.reduce((a, b) => a + b, 0));
      doc.row(['Bahan', 'Bentuk', 'Berat', 'Energi', 'Protein', 'Serat', 'Sumber data'], bw, { bold: true, fill: '#f1f5f9' });
      c.bahan.forEach((b) => doc.row([b.nama, b.bentuk, `${n1(b.gram)} g`, `${n1(b.kontribusi[0])} kkal`, `${n1(b.kontribusi[1])} g`, `${n1(b.kontribusi[2])} g`, b.sumber || '(belum ditulis)'], bw));
      doc.row(['Total satu porsi', '', `${n1(c.berat)} g`, `${n1(c.energi)} kkal`, `${n1(c.protein)} g`, `${n1(c.serat)} g`, c.dataKurang ? `${c.dataKurang} data gizi belum diisi` : ''], bw, { bold: true, fill: '#fef9c3' });
      doc.gap(8);
      part('Alasan berbasis bukti', c.alasan);
      part('Data yang belum tersedia', c.dataBelum);
      part('Telaah', [c.telaah, c.penelaah && `penelaah: ${c.penelaah}`].filter(Boolean).join(' · ') + (c.telaahCatatan ? `\n${c.telaahCatatan}` : '') + (c.telaahTidak.length ? `\nBelum terpenuhi: ${c.telaahTidak.join(' ')}` : ''));
      part('Revisi', [c.alasanUbah, c.selisih && `Perubahan gizi dari versi 1: ${c.selisih}`].filter(Boolean).join('\n'));
      c.anggota.forEach((a) => { if (a.refleksi[0] || a.refleksi[1]) part(`Refleksi ${a.siswa}`, `Yang dipelajari: ${a.refleksi[0] || '—'}\nKontribusi: ${a.refleksi[1] || '—'}`); });
    });

    // ---------- Kartu prototype menu PjBL POS 6 ----------
    listPj.forEach((c, i) => {
      doc.newPage();
      doc.band(`B${i + 1}. ${c.menu}`, { color: c.status === 'Disajikan' ? '#0f766e' : '#b45309' });
      doc.text(`PjBL POS 6 · ${nama(c, true)} · ${c.status === 'Disajikan' ? `disajikan ${c.disajikan.replace(/^Ya · /, '').split(' · ')[0]}` : 'Draf (belum disajikan)'}${c.disusun ? ` · disusun ${c.disusun}` : ''} · ${stamp(c.waktu)}`, { size: 9, color: '#475569', gap: 6 });
      doc.text(`Sasaran: ${c.sasaran || '—'}`, { bold: true, gap: 6 });
      const iw = [120, 60, 30, 50, 46, 40, 40, 44];
      iw.push(doc.contentWidth - iw.reduce((a, b) => a + b, 0));
      doc.row(['Isi piring', 'Cara olah', 'Porsi', 'Energi', 'Protein', 'Lemak', 'Gula', 'Natrium', 'Harga'], iw, { bold: true, fill: '#f1f5f9' });
      c.isi.forEach((x) => doc.row([x.nama, x.olah, `${x.porsi}×`, `${n1(x.energi)} kkal`, `${n1(x.protein)} g`, `${n1(x.lemak)} g`, `${n1(x.gula)} g`, `${n1(x.natrium)} mg`, rp(x.harga)], iw));
      doc.row(['Total', '', '', `${n1(c.energi)} kkal`, `${n1(c.protein)} g`, `${n1(c.lemak)} g`, `${n1(c.gula)} g`, `${n1(c.natrium)} mg`, rp(c.harga)], iw, { bold: true, fill: '#fef9c3' });
      doc.text(`Sayur & buah ${c.sayurBuah}% piring · ${c.lemakPersen}% energi dari lemak${c.selingan ? ` · Selingan: ${c.selingan}` : ''}`, { size: 9, color: '#475569', gap: 8 });
      doc.text(`Kriteria menu POS 6: ${c.kriteria} terpenuhi`, { size: 10, bold: true, color: '#0f766e', gap: 2 });
      const kw = [38, 190];
      kw.push(doc.contentWidth - kw.reduce((a, b) => a + b, 0));
      c.kriteriaList.forEach((k) => doc.row([k.ok ? 'Ya' : 'Belum', k.nama, k.nilai], kw, { color: k.ok ? '#0f172a' : '#b45309' }));
      doc.gap(8);
      part('Bahan lokal', c.lokal);
      part('Alergen', c.alergen);
      part('Alasan menu', c.alasan);
      part('Rubrik prototype', `${c.rubrik.map((x) => `${x.nama}: ${x.nilai ?? '—'}/4${x.sumber ? ` (${x.sumber})` : ''}`).join('\n')}${c.rubrikTotal ? `\nTotal: ${c.rubrikTotal}` : ''}`);
      c.anggota.forEach((a) => { if (a.refleksi.length) part(`Refleksi PjBL ${a.siswa}`, a.refleksi.map((x, j) => `${j + 1}. ${x.q}\n   -> ${x.a}`).join('\n')); });
    });
    download(`nutrantara-menu-juara-${fileStamp()}.pdf`, doc.build(), 'application/pdf');
    admin().toast(`PDF Menu Juara diunduh: ${list.length} menu Dapur Juara, ${listPj.length} menu PjBL.`);
  }

  function printView() {
    const v = VIEWS[view];
    const cols = v.cols.filter((c) => c.screen !== false);
    const rows = filtered();
    const one = F.siswa && v.filters.includes('siswa') ? R.siswa.find((s) => s.sid === F.siswa) : null;
    const title = one && view === 'jawaban' ? `Lembar Jawaban · ${one.siswa}` : v.label;
    const sub = one
        ? `Skor ekspedisi ${one.skor}/420 (nilai ${one.nilai}, predikat ${one.predikat}; dari ${progres(one).dikerjakan} pos dikerjakan: ${progres(one).nilai ?? '—'}, predikat ${progres(one).predikat}) · ${one.segel}/6 segel · PjBL ${one.pjbl ?? 0}/500${one.regu ? ` · regu ${one.regu}` : ''}`
        : '';
    const cellHtml = (c, r) => (c.html ? c.html(r) : esc(c.v(r) ?? ''));
    $('#rekap-print').innerHTML = `<h1>NUTRANTARA · ${esc(title)}</h1>${sub ? `<p><b>${esc(sub)}</b></p>` : ''}<p>${esc(describeFilters())} · ${rows.length} baris · dicetak ${esc(stamp(new Date().toISOString()))} · data server ${esc(stamp(R.meta.dibuat))}</p>
      <table><thead><tr>${cols.map((c) => `<th scope="col">${esc(c.h)}</th>`).join('')}</tr></thead><tbody>${rows.map(
        (r) => `<tr>${cols.map((c) => `<td${c.cls ? ` class="${c.cls}"` : ''}>${cellHtml(c, r)}</td>`).join('')}</tr>`
      ).join('')}</tbody></table>`;
    document.body.classList.add('cetak-rekap');
    window.print();
  }
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('cetak-rekap');
    $('#rekap-print').innerHTML = '';
  });

  // ---------- Peristiwa ----------

  window.addEventListener('nutra:admin', (e) => {
    const m = e.detail || {};
    if (m.type === 'admin-rekap' && m.rekap) {
      R = m.rekap;
      limit = PAGE;
      setBusy(false);
      fillFilters();
      render();
      $('#rk-time').textContent = `DATA ${new Date(R.meta.dibuat).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit'
      })} · ${R.meta.jumlahSiswa} SISWA`;
    } else if (m.type === 'menu-juara') {
      // Siswa menyimpan/merevisi/menyegel Menu Juara: muat ulang rekap (digabung bila banyak yang menyimpan bersamaan).
      admin().toast(
        `${m.kind === 'pjbl'
            ? (m.presented ? 'Menu PjBL POS 6 disajikan' : 'Menu PjBL POS 6 disimpan')
            : m.sealed ? 'Menu Juara disegel' : m.revision ? 'Menu Juara direvisi' : 'Menu Juara baru'}: “${m.menu || 'tanpa nama'}” dari ${m.alias}${m.team ? ` (regu ${m.team})` : ''}. Rekap & PDF diperbarui.`
      );
      clearTimeout(autoTimer);
      autoTimer = setTimeout(() => {
        if (admin().isAuthed()) { if (loading) autoTimer = setTimeout(load, 3000); else load(); }
      }, 2500);
    } else if (m.type === 'admin-error' && loading) {
      setBusy(false);
      render();
    }
  });

  document.querySelectorAll('[data-rk-view]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.rkView;
    limit = PAGE;
    if (R) fillFilters();
    render();
  }));
  Object.keys(FILTER_LABEL).forEach((f) => {
    const sel = $(`#rk-f-${f}`);
    if (sel) sel.addEventListener('change', () => { F[f] = sel.value; limit = PAGE; render(); });
  });
  $('#rk-load').addEventListener('click', load);
  $('#rk-more').addEventListener('click', () => { limit += 1000; render(); });
  $('#rk-csv').addEventListener('click', () => { if (R) exportCsv(); });
  $('#rk-xlsx').addEventListener('click', () => { if (R) exportXlsx(); });
  $('#rk-print').addEventListener('click', () => { if (R) printView(); });
  $('#rk-pdf').addEventListener('click', () => { if (R) exportMenuPdf(); });

  // Rekap dimuat otomatis saat bagian ini pertama kali terlihat (data bisa besar, jadi tidak saat panel dibuka).
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting) && !R && admin() && admin().isAuthed()) { load(); io.disconnect(); }
    });
    io.observe($('#rekap'));
  }

  window.NutraRekap = {
    /** Dari dialog Detail: buka Jawaban per Soal untuk satu siswa. */
    focusStudent(id) {
      view = 'jawaban';
      Object.assign(F, { bagian: '', pos: '', regu: '', hasil: '', siswa: id });
      limit = PAGE;
      if (R) { fillFilters(); render(); } else load();
      $('#rekap').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
  setBusy(false);
  render();
})();
