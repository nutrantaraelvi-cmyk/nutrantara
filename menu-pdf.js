/*
 * NUTRANTARA — PDF kartu Menu Juara (sejak 2.2), window.NutraMenuPdf. Butuh pdf-mini.js (window.NutraPdf).
 * Satu tata letak untuk panel guru (Rekap Menu Juara, semua siswa) dan siswa (kartu menu sendiri/regu di play.html).
 * Baris data dari menu-core.js (NUTRANTARA_MENU.menuJuara / menuPjbl) ditambah { siswa, regu, sid }.
 *
 * NutraMenuPdf.group(rows, shared) → kartu (rancangan regu digabung, anggota di c.anggota)
 * NutraMenuPdf.build({ list, listPj, title, footer, heading, info, summary }) → Uint8Array berkas .pdf
 *   list = kartu Dapur Juara, listPj = kartu PjBL POS 6, summary: false = tanpa tabel ringkasan.
 */
window.NutraMenuPdf = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  /** Gabungkan baris per regu (shared(r) = rancangan milik regu); status Tersegel menang. */
  function group(rows, shared) {
    const cards = new Map();
    (rows || []).forEach((r) => {
      const key = shared(r) && r.regu ? `regu:${r.regu}` : r.sid;
      if (!cards.has(key)) cards.set(key, { ...r, anggota: [] });
      const c = cards.get(key);
      c.anggota.push(r);
      if (r.status === 'Tersegel') c.status = 'Tersegel';
    });
    return [...cards.values()];
  }

  function build(o) {
    const list = o.list || [];
    const listPj = o.listPj || [];
    const nama = (c, shared) => (shared && c.regu
        ? `Regu ${c.regu}: ${c.anggota.map((a) => a.siswa).join(', ')}`
        : c.siswa + (c.regu ? ` (regu ${c.regu})` : ''));
    const n1 = (v) => (v === null || v === undefined ? '?' : String(v).replace('.', ','));
    const rp = (v) => `Rp${Number(v || 0).toLocaleString('id-ID')}`;
    const doc = window.NutraPdf.create({ title: o.title, footer: o.footer });
    const part = (judul, isi) => {
      if (!isi) return;
      doc.text(judul, { size: 10, bold: true, color: '#0f766e', gap: 1 });
      doc.text(isi, { size: 9.5, gap: 6 });
    };
    doc.text('NUTRANTARA', { size: 9, bold: true, color: '#0f766e', gap: 0 });
    doc.text(o.heading, { size: 18, bold: true, gap: 2 });
    doc.text(o.info, { size: 9, color: '#475569', gap: 8 });

    // ---------- Ringkasan ----------
    if (o.summary !== false && list.length) {
      doc.text('A. Menu Juara · Dapur Juara (Ekspedisi Pos 6)', { size: 12, bold: true, gap: 4 });
      const wd = [22, 130, 135, 50, 52, 46, 40];
      wd.push(doc.contentWidth - wd.reduce((a, b) => a + b, 0));
      doc.row(['No', 'Menu', 'Siswa / regu', 'Status', 'Energi', 'Protein', 'Serat', 'Versi'], wd, { bold: true, fill: '#e2f3f1' });
      list.forEach((c, i) => doc.row([`A${i + 1}`, c.menu, nama(c, c.rancanganRegu), c.status, `${n1(c.energi)} kkal`, `${n1(c.protein)} g`, `${n1(c.serat)} g`, c.versi.startsWith('Revisi') ? 'Revisi' : 'Awal'], wd));
      doc.gap(12);
    }
    if (o.summary !== false && listPj.length) {
      doc.text('B. Prototype Menu PjBL POS 6 (Isi Piringku)', { size: 12, bold: true, gap: 4 });
      const wp = [22, 125, 130, 55, 50, 46, 48];
      wp.push(doc.contentWidth - wp.reduce((a, b) => a + b, 0));
      doc.row(['No', 'Menu', 'Kelompok', 'Status', 'Energi', 'Protein', 'Harga', 'Kriteria'], wp, { bold: true, fill: '#e2f3f1' });
      listPj.forEach((c, i) => doc.row([`B${i + 1}`, c.menu, nama(c, true), c.status, `${n1(c.energi)} kkal`, `${n1(c.protein)} g`, rp(c.harga), c.kriteria], wp));
    }

    // ---------- Kartu Menu Juara Dapur Juara ----------
    list.forEach((c, i) => {
      if (o.summary !== false || i > 0) doc.newPage();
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
      if (o.summary !== false || i > 0 || list.length) doc.newPage();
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
    return doc.build();
  }

  /**
   * Kartu menu milik siswa sendiri (play.html): Menu Juara Dapur Juara + prototype menu PjBL POS 6 regunya.
   * o = { alias, regu, members: [alias anggota regu], post6, project (misi Pos 6), pjblGroup, pjblMine }.
   * Mengembalikan null bila belum ada menu yang tersimpan. Refleksi anggota lain tidak ikut (hanya ada di server).
   */
  function forStudent(o) {
    const M = window.NUTRANTARA_MENU;
    const PJ = window.NUTRANTARA_PJBL_CORE;
    const me = { siswa: o.alias || 'Penjelajah', regu: o.regu || '', sid: 'saya' };
    const others = (o.members || []).filter((a) => a && a !== me.siswa).map((a) => ({ siswa: a, regu: me.regu, refleksi: [] }));
    const card = (row) => (row ? [{ ...row, anggota: [row, ...others] }] : []);
    const s6 = o.post6 || {};
    const mj = o.project ? M.menuJuara(s6, o.project) : null;
    const reflection = s6.reflection || {};
    const list = card(mj && { ...me, ...mj, rancanganRegu: Boolean(me.regu), refleksi: [String(reflection.learned || '').trim(), String(reflection.contribution || '').trim()] });
    let mp = null;
    if (PJ && o.pjblGroup && o.pjblGroup.menu) {
      const group = PJ.normGroup(o.pjblGroup);
      const mine = PJ.normMine(o.pjblMine || {});
      mp = M.menuPjbl(PJ, group, mine, PJ.summary(group, mine));
    }
    const listPj = card(mp && { ...me, ...mp });
    if (!list.length && !listPj.length) return null;
    const who = me.regu ? `Regu ${me.regu}` : me.siswa;
    return build({
      list, listPj, summary: false,
      title: `NUTRANTARA - Kartu Menu Juara ${who}`,
      footer: `NUTRANTARA · Kartu Menu Juara · ${who} · angka gizi Dapur Juara dari data yang kamu tulis`,
      heading: `Kartu Menu Juara · ${who}`,
      info: `Diunduh ${stamp(new Date().toISOString())} oleh ${me.siswa}${me.regu ? ` · rancangan bersama regu ${me.regu}` : ''}`
    });
  }

  return { group, build, forStudent, stamp };
})();
