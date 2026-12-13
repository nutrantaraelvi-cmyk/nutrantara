/*
 * Panel guru NUTRANTARA · nilai otomatis ke Google Sheets (sejak 2.3).
 * Status kiriman, sakelar, baris uji, dan penyiapan Apps Script Web App (Administrator).
 * Berbicara dengan server lewat window.NutraAdmin (admin.js) dan event 'nutra:admin'.
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const A = () => window.NutraAdmin;
  const when = (iso) => (iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  let state = null;
  let infoAsked = false;

  // Kode Apps Script yang ditempel guru. Rahasia server diisi saat ditampilkan.
  const script = (secret) => `// NUTRANTARA → Google Sheets: menerima nilai siswa dari server kelas.
// Tempel di Ekstensi → Apps Script, lalu Terapkan sebagai Aplikasi web (Jalankan sebagai: Saya; Akses: Siapa saja).
const RAHASIA = '${secret}';
const KOLOM = ['Waktu', 'Alias', 'Regu', 'Peristiwa', 'Pos', 'Pos tersegel', 'Skor ekspedisi', 'Skor maks',
  'Nilai (0-100)', 'Predikat', 'Skor PjBL', 'PjBL maks'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.secret !== RAHASIA) return balas({ ok: false, error: 'Kode rahasia tidak cocok' });
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName('Nilai') || ss.insertSheet('Nilai');
    if (sh.getLastRow() === 0) {
      sh.appendRow(KOLOM);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, KOLOM.length).setFontWeight('bold');
    }
    const rows = (data.rows || []).map((r) => [new Date(r.waktu), teks(r.alias), teks(r.regu), teks(r.peristiwa),
      r.pos, r.segel, r.skor, r.skorMaks, r.nilai, teks(r.predikat), r.pjbl, r.pjblMaks]);
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, KOLOM.length).setValues(rows);
    return balas({ ok: true, n: rows.length });
  } catch (err) {
    return balas({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Teks yang diawali = + - @ diberi tanda kutip agar tidak pernah dibaca sebagai rumus.
function teks(v) { v = String(v == null ? '' : v); return /^[=+\\-@]/.test(v) ? "'" + v : v; }
function balas(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
`;

  function render() {
    if (!state) return;
    const on = state.configured && state.on;
    $('#sh-state').textContent = !state.configured ? 'BELUM TERHUBUNG' : on ? '● AKTIF' : '○ DIMATIKAN';
    const parts = [];
    if (!state.configured) parts.push('Belum ada URL aplikasi web. Administrator menghubungkannya lewat langkah di bawah.');
    else {
      if (state.fromEnv) parts.push('URL diatur server (NUTRANTARA_SHEETS_URL).');
      parts.push(`Terkirim: ${state.sent} baris · Antrean: ${state.queued} · Terakhir berhasil: ${when(state.lastOk)}`);
      if (state.lastError) parts.push(`⚠ Kiriman terakhir gagal: ${state.lastError}. Dicoba ulang tiap 30 detik.`);
    }
    $('#sh-status').textContent = parts.join(' ');
    const t = $('#sh-toggle');
    t.textContent = on ? '📗 Matikan kiriman nilai' : '📗 Nyalakan kiriman nilai';
    t.setAttribute('aria-pressed', String(on));
    t.disabled = !state.configured;
    $('#sh-test').disabled = !on;
    $('#sh-sync').disabled = !on;
  }

  window.addEventListener('nutra:admin', (e) => {
    const m = e.detail;
    if (m.type === 'admin-state' && m.sheets) {
      // Minta URL & rahasia sekali, dan lagi setiap kali spreadsheet dihubungkan atau diputus.
      const changed = !state || state.configured !== m.sheets.configured;
      state = { ...state, ...m.sheets };
      render();
      if ((changed || !infoAsked) && A().can('sheets-info')) { infoAsked = true; A().command('sheets-info'); }
    } else if (m.type === 'admin-sheets') {
      state = { ...state, ...m };
      $('#sh-code').value = script(m.secret);
      if (document.activeElement !== $('#sh-url')) $('#sh-url').value = m.url || '';
      render();
    }
  });

  $('#sh-toggle').addEventListener('click', () => A().command('set-sheets', { value: !(state && state.on) }));
  $('#sh-test').addEventListener('click', () => A().command('sheets-test'));
  $('#sh-sync').addEventListener('click', () => {
    if (window.confirm('Kirim satu baris rekap untuk setiap siswa yang sudah menyegel minimal 1 pos?')) A().command('sheets-sync');
  });
  $('#sh-copy').addEventListener('click', async () => {
    const code = $('#sh-code').value;
    try { await navigator.clipboard.writeText(code); A().toast('Kode Apps Script disalin.'); } catch {
      $('#sh-code').select();
      A().toast('Tekan Ctrl+C untuk menyalin kode yang sudah dipilih.');
    }
  });
  $('#sh-form').addEventListener('submit', (e) => {
    e.preventDefault();
    A().command('set-sheets-url', { url: $('#sh-url').value.trim() });
  });
  $('#sh-clear').addEventListener('click', () => {
    if (!window.confirm('Putuskan spreadsheet? Baris yang masih di antrean dibuang.')) return;
    $('#sh-url').value = '';
    A().command('set-sheets-url', { url: '' });
  });
})();
