/*
 * NUTRANTARA — aturan penilaian ulang progres Ekspedisi (sejak 2.3), window.NUTRANTARA_NILAI.
 * Skrip biasa tanpa DOM. Dipakai server.js (lewat vm, validateProgress untuk setiap progres yang masuk) dan
 * rekap-offline.js (guru menilai ulang berkas hasil siswa dari hosting statis), jadi keduanya selalu sama.
 * Aturan poin juga ada di game.js (gradeChallenge/computeScore): bila diubah, ubah keduanya dan smoke test.
 */
window.NUTRANTARA_NILAI = (() => {
  const SEAL_POINTS = 20;
  const MIN_REASON = 20;
  const MIN_CONTRIBUTION = 10; // refleksi Pos 6: "kontribusimu" minimal 10 karakter (sama dengan game.js)
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const awardForAttempt = (attempts) => Math.max(10, 30 - 5 * Math.max(0, attempts - 1));

  function isCorrect(def, response) {
    if (def.type === 'single') return typeof response === 'string' && response === def.correct;
    if (def.type === 'multi') return Array.isArray(response)
        && response.length === def.correct.length
        && def.correct.every((v) => response.includes(v));
    if (def.type === 'order') return Array.isArray(response)
        && response.length === def.correct.length
        && def.correct.every((v, i) => response[i] === v);
    if (def.type === 'sort') return Boolean(response) && typeof response === 'object' && Object.keys(def.correct).every((k) => response[k] === def.correct[k]);
    return false;
  }

  // Pos bervarian (Pos 1, Pos 2): kunci jawaban diambil dari varian milik siswa. Progres lama tanpa nomor = varian 0.
  function challengesFor(m, p, flags) {
    if (!m.variants) return m.challenges;
    if (p.variant === undefined) return m.variants[0].mission.challenges;
    if (!Number.isInteger(p.variant) || !m.variants[p.variant]) {
      flags.push(`Pos ${m.id}: nomor varian tidak sah, dikembalikan ke varian 1`);
      p.variant = 0;
    }
    return m.variants[p.variant].mission.challenges;
  }

  /**
   * Hitung ulang skor dari kunci jawaban (klaim benar/poin dari klien diabaikan) dan batalkan segel yang tidak
   * memenuhi syarat. Mengubah `state` di tempat. Mengembalikan { score, seals, flags }.
   */
  function validateProgress(state, missions) {
    const flags = [];
    let score = 0;
    let seals = 0;
    let prevSealed = true;
    const posts = (state && state.posts) || {};
    for (const m of missions) {
      const p = posts[m.id];
      if (!p || typeof p !== 'object') { prevSealed = false; continue; }
      if (m.type === 'analysis') {
        const list = Array.isArray(p.challenges) ? p.challenges : [];
        let allDone = true;
        challengesFor(m, p, flags).forEach((def, i) => {
          const c = list[i];
          if (!c || typeof c !== 'object' || !c.complete) { allDone = false; return; }
          // Satu jawaban per tantangan: benar = poin, salah = 0 poin (tetap dianggap selesai).
          const empty = c.response === null
              || c.response === undefined
              || (Array.isArray(c.response) && !c.response.length);
          if (empty) {
            flags.push(`Pos ${m.id} tantangan ${i + 1}: ditandai selesai tanpa jawaban`);
            c.complete = false;
            c.points = 0;
            allDone = false;
            return;
          }
          c.attempts = 1; // satu jawaban per tantangan (sejak 0.7); jumlah percobaan dari klien diabaikan
          c.correct = isCorrect(def, c.response);
          c.points = c.correct ? awardForAttempt(c.attempts) : 0;
          score += c.points;
        });
        const why = [];
        if (!prevSealed) why.push(`Pos ${m.id - 1} belum tersegel`);
        if (!allDone) why.push('belum semua tantangan dijawab');
        if (String(p.reason || '').trim().length < MIN_REASON) why.push(`alasan kurang dari ${MIN_REASON} karakter`);
        if (p.sealed && why.length) {
          // Alasan syarat yang gagal ditulis setelah "dibatalkan:" (ditampilkan panel guru).
          flags.push(`Pos ${m.id}: segel tidak memenuhi syarat dan dibatalkan: ${why.join('; ')}`);
          p.sealed = false;
          p.sealedAt = null;
        }
      } else if (p.sealed) {
        // Sama dengan syarat tombol segel Dapur Juara di game.js: rancangan, telaah, revisi, dan refleksi individu.
        const refl = isObj(p.reflection) ? p.reflection : {};
        const why = [];
        if (!prevSealed) why.push(`Pos ${m.id - 1} belum tersegel`);
        if (!(p.initial && p.initial.savedAt)) why.push('rancangan awal belum disimpan');
        if (!(p.review && p.review.savedAt)) why.push('telaah belum disimpan');
        if (!(p.revision && p.revision.savedAt)) why.push('revisi belum disimpan');
        if (String(refl.learned || '').trim().length < MIN_REASON) why.push(`refleksi "yang dipelajari" kurang dari ${MIN_REASON} karakter`);
        if (String(refl.contribution || '').trim().length < MIN_CONTRIBUTION) why.push(`refleksi "kontribusi" kurang dari ${MIN_CONTRIBUTION} karakter`);
        if (why.length) {
          flags.push(`Pos ${m.id}: segel tidak memenuhi syarat dan dibatalkan: ${why.join('; ')}`);
          p.sealed = false;
          p.sealedAt = null;
        }
      }
      if (p.sealed) { score += SEAL_POINTS; seals += 1; }
      prevSealed = Boolean(p.sealed);
    }
    return { score, seals, flags };
  }

  // ---------- Berkas hasil (hosting statis, sejak 2.3) ----------
  // Segel berkas: SHA-256 dari isi berkas + garam tetap. Garam ini ikut terkirim ke peramban, jadi segel hanya
  // menandai berkas yang diedit tangan (mis. di Notepad), BUKAN pengaman. Nilai selalu dihitung ulang dari jawaban.
  const FILE_KIND = 'nutrantara-hasil';
  const FILE_FORMAT = 1;
  const FILE_SALT = 'NUTRANTARA·berkas-hasil·v1';
  /** JSON kanonik (kunci objek diurutkan) agar urutan properti tidak memengaruhi segel. */
  function canonical(v) {
    if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
    if (isObj(v)) return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map(
      (k) => `${JSON.stringify(k)}:${canonical(v[k])}`
    ).join(',')}}`;
    return JSON.stringify(v === undefined ? null : v);
  }
  // Hash 53-bit (cyrb53) dua kali dengan benih berbeda: sinkron dan jalan juga di http/file:// (tanpa crypto.subtle).
  function cyrb53(str, seed) {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  }
  /** Segel berkas hasil: semua isi kecuali properti `seal` itu sendiri. */
  function fileSeal(file) {
    const { seal, ...rest } = isObj(file) ? file : {};
    const text = FILE_SALT + canonical(rest);
    return cyrb53(text, 7) + cyrb53(text, 1931);
  }

  return {
    SEAL_POINTS, MIN_REASON, MIN_CONTRIBUTION, awardForAttempt, isCorrect, challengesFor, validateProgress,
    FILE_KIND, FILE_FORMAT, canonical, fileSeal
  };
})();
