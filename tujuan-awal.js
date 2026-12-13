/* Halaman Tujuan Pembelajaran tampil SEGERA (skrip klasik sinkron di akhir <body>, seperti splash.js).
 * Isinya HTML statis, tetapi dulu baru ditampilkan app.js, yang menunggu seluruh grafik modul 3D
 * (three.js + ±18 modul) terunduh dan dievaluasi: LCP ±5,7 s di HP murah. Klik "lanjut" sebelum app.js
 * siap dicatat di window.NUTRA_TUJUAN, lalu app.js (showTujuan) langsung melanjutkan. */
(function () {
  // Kembali dari halaman Google (#g-token, #g-daftar, …): app.js melewati halaman ini. Hash jangan diubah.
  if (/(^#|&)g-(token|daftar|linked|error)(=|&|$)/.test(location.hash)) return;
  var el = document.getElementById('phase-tujuan');
  var btn = document.getElementById('tujuan-next');
  if (!el || !btn) return;
  var state = window.NUTRA_TUJUAN = { done: false, ready: false, label: btn.textContent };
  el.hidden = false;
  btn.focus({ preventScroll: true });
  btn.addEventListener('click', function () {
    if (state.ready) return; // app.js sudah memegang tombol ini
    state.done = true;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = 'Menyiapkan dunia…';
  });
})();
