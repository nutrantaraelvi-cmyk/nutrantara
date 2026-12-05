# Arsitektur CTO — Teknologi

*28 November 2026, NUTRANTARA 1.7. Sudut pandang penanggung jawab teknologi: apa yang dibangun, keputusan teknis yang mengikat, risiko, dan peta jalan teknis. Rincian per bagian ada di dokumen 01–12.*

## 1. Ringkasan satu paragraf

NUTRANTARA adalah aplikasi web tanpa build (HTML + skrip klasik + modul ES, Three.js di-vendor) yang dilayani oleh **satu proses Node.js** (`server.js`, tanpa framework, satu dependensi runtime: `ws`). Data kelas disimpan di **satu berkas JSON** (`data/classroom.json`). Satu server = satu kelas (≤ 60 alias). Tanpa server, game tetap jalan sebagai satu pemain dengan `localStorage`; tanpa WebGL, jatuh ke dunia 2D.

## 2. Tumpukan teknologi

| Lapisan | Pilihan | Alasan |
| :-- | :-- | :-- |
| Klien | HTML/CSS/JS murni, Three.js di `vendor/` | Jalan dari LAN tanpa internet, CSP ketat `script-src 'self'`, mudah diaudit |
| 3D | Mesin sendiri di atas Three.js (`world3d.js`, `terrain.js`, `region.js`) | Kendali penuh atas performa laptop sekolah ("3D Ringan", 2D) |
| Audio | Sintesis Web Audio (`music.js`), tanpa berkas audio | Ukuran unduhan kecil, orisinal |
| Server | Node.js 18+, HTTP + WebSocket `/ws` | Satu berkas, mudah dijalankan guru (`npm start`) |
| Data | JSON tunggal, ditulis ulang tiap simpan | Nol operasi basis data untuk satu kelas |
| Auth | scrypt, sesi token, rate limit per IP, PIN guru | Cukup untuk satu kelas; bukan untuk publik luas |
| Kemasan | Docker (root → `chown` `/data` → `su-exec node`) | Sama di laptop, VPS, Render |
| CI | GitHub Actions: `node --check`, `npm test`, build Docker + `/health` | Lihat [12_CICD.md](12_CICD.md) |

## 3. Keputusan arsitektur yang mengikat

1. **Server berwenang atas nilai.** Skor dihitung ulang di `validateProgress`, XP di `RPG.compute`, saldo Butik, Kampung, PjBL, dan suara regu di handler server.
2. **Aturan ditulis sekali** di `*-data.js` / `*-core.js` (tanpa DOM), dimuat peramban dan server lewat `vm`.
3. **Whitelist `STATIC`.** Berkas front-end baru wajib didaftarkan; berkas rahasia (`boss-data.js`, `rekap-core.js`) sengaja tidak.
4. **ID tersimpan tidak boleh diganti** (item Butik, soal PjBL, NPC/resep Kampung, urutan kepingan arsip, seed varian kasus).
5. **Luring adalah fitur**, bukan mode cadangan yang boleh rusak.

## 4. Peta risiko teknis

| Risiko | Dampak | Status / mitigasi |
| :-- | :-- | :-- |
| Kunci jawaban misi terkirim ke klien | Siswa teknis bisa mencontek | Diketahui; skor tetap divalidasi server. Mitigasi: pindahkan penilaian ke server (seperti `boss-data.js`) |
| JSON tunggal | Tulis ulang penuh tiap simpan, tidak bisa multi-instance | Aman untuk 1 kelas (±11 KB/siswa). Batas `MAX_PROGRESS` 96 KB |
| Satu instance dengan disk | Deploy = jeda beberapa detik, tidak bisa di-scale | Deploy di luar jam pelajaran |
| Siaran posisi 10×/detik ke semua | O(n²) lalu lintas | Batas 60 pemain |
| `server.js` & `world3d.js` besar | Biaya perubahan naik | Kajian usulan pemisahan di [kajian/](kajian/ARSITEKTUR_SERVER.md) |
| Hanya satu smoke test | Regresi UI tidak tertangkap | Tambah asersi di `test/smoke.js` tiap fitur |

## 5. Peta jalan teknis (usulan, belum diputuskan)

Tahap ini hanya dijalankan bila skala berubah (lihat target skala besar di [kajian](kajian/)). Sebelum itu, ruang lingkup, biaya, dan data siswa dibahas dulu.

| Tahap | Pemicu | Perubahan |
| :-- | :-- | :-- |
| T0 (sekarang) | 1 kelas | Tetap: JSON, satu PIN, satu instance |
| T1 | Beberapa kelas di satu sekolah | Satu instance per kelas (sudah bisa), skrip cadangan otomatis |
| T2 | Penilaian berisiko tinggi | Penilaian misi di server, kunci keluar dari `missions.js` |
| T3 | Banyak sekolah | SQLite/Postgres, akun guru multi-kelas (ganti PIN tunggal), ruang per kelas untuk posisi |
| T4 | Publik | Multi-instance + penyimpanan terpusat, moderasi obrolan, kepatuhan UU PDP untuk anak |

## 6. Indikator yang dipantau CTO

- CI hijau di `main`; `npm test` lolos.
- `/health` → `storage: true`.
- Ukuran `classroom.json` dan waktu simpan.
- FPS di laptop kelas pada "3D Ringan" (target ≥ 30).
- Jumlah ⚠ (status tidak sah) di panel guru.
