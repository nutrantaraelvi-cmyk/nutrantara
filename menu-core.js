/*
 * NUTRANTARA — kartu Menu Juara (sejak 2.2). Skrip biasa tanpa DOM (window.NUTRANTARA_MENU), dipakai bersama:
 *  - server.js lewat rekap-core.js (lembar Menu Juara & Menu PjBL di rekap guru),
 *  - play.html (siswa mengunduh kartu menunya sendiri sebagai PDF, lihat menu-pdf.js).
 * menuJuara(post6, missionPos6) → rancangan Dapur Juara versi terakhir beserta total gizinya (rumus sama dengan game.js).
 * menuPjbl(PJ, group, mine, pj) → prototype menu PjBL POS 6 (gizi & harga dari kartu bahan lewat PJ.validateMenu).
 * Keduanya mengembalikan null bila belum ada menu tersimpan.
 */
window.NUTRANTARA_MENU = (() => {
  const txt = (v, max = 4000) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const arr = (v) => (Array.isArray(v) ? v : []);

  // ---------- Menu Juara (Pos 6 Dapur Juara) ----------
  // Sama dengan NUTRIENTS, parseNumber, dan computeTotals di game.js: nilai per 100 g × berat ÷ 100.
  const NUTRIENTS = [
    { key: 'energy', label: 'Energi', unit: 'kkal' },
    { key: 'protein', label: 'Protein', unit: 'g' },
    { key: 'fiber', label: 'Serat', unit: 'g' }
  ];
  const num = (v) => {
    const t = String(v === undefined || v === null ? '' : v).trim().replace(',', '.');
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const r1 = (n) => Math.round(n * 10) / 10;
  function totalsOf(d) {
    const rows = arr(d.ingredients).map(obj).filter((x) => txt(x.name));
    const out = { bahan: rows.length, berat: r1(rows.reduce((n, x) => n + (num(x.grams) || 0), 0)), kurang: 0 };
    NUTRIENTS.forEach(({ key }) => {
      let v = 0;
      rows.forEach((x) => {
        const g = num(x.grams);
        const p = num(x[key]);
        if (g === null || p === null) out.kurang += 1; else v += (p * g) / 100;
      });
      out[key] = r1(v);
    });
    return out;
  }
  /** Versi terakhir rancangan (revisi bila sudah disimpan, selain itu versi 1) beserta telaah dan perubahan gizinya. */
  function menuJuara(s, project) {
    const awal = obj(s.initial);
    const rev = obj(s.revision);
    const d = rev.savedAt ? rev : awal.savedAt ? awal : null;
    if (!d) return null;
    const t = totalsOf(d);
    const t1 = rev.savedAt && awal.savedAt ? totalsOf(awal) : null;
    const rv = obj(s.review);
    const checks = arr(rv.checks);
    return {
      menu: txt(d.menuName, 80) || '(tanpa nama)', versi: rev.savedAt ? 'Revisi (versi 2)' : 'Rancangan awal (versi 1)',
      status: s.sealed ? 'Tersegel' : 'Draf', sasaran: txt(d.target, 80), waktuMakan: txt(d.mealTime, 40),
      bahan: arr(d.ingredients).map(obj).filter((x) => txt(x.name)).map((x) => {
        const g = num(x.grams);
        const per = (k) => num(x[k]);
        return { nama: txt(x.name, 60), bentuk: txt(x.form, 20), gram: g, sumber: txt(
          x.source,
          80
        ), energi: per('energy'), protein: per('protein'), serat: per('fiber'),
          kontribusi: NUTRIENTS.map(({ key }) => (g === null || per(key) === null ? null : r1((per(key) * g) / 100))) };
      }),
      energi: t.energy, protein: t.protein, serat: t.fiber, berat: t.berat, dataKurang: t.kurang,
      selisih: t1 ? NUTRIENTS.map(({
        key,
        label,
        unit
      }) => `${label} ${t[key] - t1[key] >= 0 ? '+' : ''}${r1(t[key] - t1[key])} ${unit}`).join(', ') : '',
      alasan: txt(d.rationale), dataBelum: txt(d.missingNote), alasanUbah: txt(rev.changeReason),
      telaah: rv.savedAt
          ? `${checks.length}/${arr(project.reviewChecks).length} butir periksa`
          : '', telaahCatatan: txt(rv.notes), penelaah: txt(
        rv.reviewer,
        40
      ),
      telaahTidak: rv.savedAt
          ? arr(project.reviewChecks).filter((c) => !checks.includes(c.value)).map((c) => c.text)
          : [],
      waktu: txt(s.sealedAt || d.savedAt, 30)
    };
  }

  /** Prototype menu PjBL POS 6 (piring Isi Piringku dari kartu bahan): isi piring, total gizi & harga, 10 kriteria, rubrik, presentasi. */
  function menuPjbl(PJ, group, mine, pj) {
    const S6 = PJ.data.pos6;
    const m = group.menu;
    if (!m) return null;
    let v = null;
    try { v = PJ.validateMenu(m); } catch { return null; }
    const t = v.totals;
    const tgt = arr(PJ.data.pos6.targets).find((x) => x.id === m.target);
    const rub = obj(pj && pj.rubric);
    const auto = obj(m && PJ.autoRubric ? PJ.autoRubric(m) : {});
    const manual = obj(group.rubric);
    const rubrik = S6.rubric.map((r) => ({
      nama: r.name, nilai: Number.isInteger(rub[r.id]) ? rub[r.id] : null, sumber: Number.isInteger(manual[r.id]) ? 'guru' : Number.isInteger(auto[r.id]) ? 'otomatis' : ''
    }));
    const dinilai = rubrik.filter((r) => r.nilai !== null);
    const method = (id) => (PJ.methods[id] ? PJ.methods[id].name : id);
    return {
      menu: txt(m.name, 60) || '(tanpa nama)', sasaran: tgt ? txt(tgt.name, 80) : txt(m.target, 40),
      isi: t.rows.map((r) => ({
        nama: txt(r.card.name, 60), kelompok: txt(r.card.group, 20), olah: txt(method(r.method), 30), porsi: r.portion,
        energi: r.energy, protein: r.protein, lemak: r.fat, gula: r.sugar, natrium: r.sodium, harga: r.price
      })),
      selingan: t.snack ? txt(t.snack.name, 80) : '',
      energi: t.energy, protein: t.protein, lemak: t.fat, lemakPersen: t.fatPct, gula: t.sugar, natrium: t.sodium, harga: t.price, sayurBuah: t.vegFruitPct,
      lokal: t.locals.join(', '), alergen: t.allergens.join(', '),
      kriteria: `${v.passed}/${v.checks.length}`, kriteriaList: v.checks.map((c) => ({ nama: txt(c.name, 80), ok: Boolean(c.ok), nilai: txt(c.value, 400) })),
      belum: v.checks.filter((c) => !c.ok).map((c) => txt(c.name, 80)).join('; '),
      rubrik, rubrikTotal: dinilai.length ? `${dinilai.reduce((n, r) => n + r.nilai, 0)}/${S6.rubric.length * 4}${dinilai.length < S6.rubric.length ? ` (${dinilai.length} dari ${S6.rubric.length} aspek dinilai)` : ''}` : '',
      alasan: txt(m.reason), disusun: txt(m.by, 24),
      disajikan: group.presented ? `Ya · ${txt(group.presented.by, 24)} · ${txt(group.presented.at, 30)}` : 'Belum',
      status: group.presented ? 'Disajikan' : 'Draf',
      refleksi: Object.entries(obj(mine.reflect)).map(([i, e]) => { const q = S6.reflection[Number(i)]; return q && txt(obj(e).text) ? { q: txt(q.q), a: txt(obj(e).text) } : null; }).filter(Boolean),
      waktu: txt(m.at, 30)
    };
  }

  return { menuJuara, menuPjbl, totalsOf, NUTRIENTS };
})();
