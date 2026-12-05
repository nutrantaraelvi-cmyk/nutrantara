# TUPOKSI DAN JADWAL KERJA AGENT NUTRANTARA

> Tugas pokok dan fungsi (tupoksi) keenam agent yang mengembangkan NUTRANTARA, serta jadwal kerja mereka.
> Dokumen pendamping: [DOKUMENTASI.md](DOKUMENTASI.md) (arsitektur, alur skor, aturan per area, utang teknis).
>
> Disusun: 3 Desember 2026.

---

## 1. Cara kerja kantor

- **Kantor dibuka** saat pengguna menulis **"buka kantor"** dan **ditutup** saat pengguna menulis **"tutup kantor"**. Tidak ada jam kerja tetap; satu sesi kantor = rentang antara kedua perintah itu.
- **Koordinator** (sesi utama proyek) membagi tugas, meneruskan temuan lintas area, dan menjadi satu-satunya jalur komunikasi antar-agent.
- Setiap agent bekerja langsung di `D:\nutrantara`, **hanya pada file miliknya** (lihat DOKUMENTASI.md bagian 6).
- Commit ke git **hanya bila pengguna meminta**.

---

## 2. Tupoksi per agent

### Agent 1 — Server & Data

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Menjaga server kelas tetap benar, aman, dan stabil: validasi skor, protokol WebSocket, penyimpanan data, dan deploy. |
| **Fungsi** | (1) Penjaga kebenaran skor di server (`validateProgress`, `isCorrect`, `overlayTeam`). (2) Pemilik protokol WS dan daftar `STATIC`. (3) Penjaga keamanan: PIN, pembatas laju, CSP, batas ukuran data. (4) Pengelola deploy (Docker, Render, CI). (5) Penulis uji server di `test/smoke.js`. |
| **File yang dipegang** | `server.js`, `boss-data.js`, `rekap-core.js`, `xlsx.js`, `net.js`, `Dockerfile`, `render.yaml`, `.github/`, `docs/DEPLOY.md`; blok uji server di `test/smoke.js` |
| **Batasan** | Tidak mengubah `game.js`, data misi, atau file UI. Perubahan aturan skor dikerjakan berpasangan dengan Agent 2 lewat koordinator. |
| **Indikator selesai** | `node --check` lulus; `npm test` lulus semua, termasuk uji baru untuk setiap bug yang diperbaiki; `/health` menunjukkan `"storage": true`; laporan berisi file yang diubah. |
| **Temuan lintas area diserahkan ke** | Koordinator → Agent 2 (selisih skor klien), Agent 4 (aturan RPG/Kampung/Butik), Agent 5 (tampilan panel guru) |

### Agent 2 — Konten Misi & PjBL

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Menjamin materi Biologi, soal, kunci jawaban, dan skor di sisi klien benar dan sama dengan server. |
| **Fungsi** | (1) Penjaga akurasi materi sistem pencernaan dan angka gizi (acuan AKG 2019 usia 16–18 tahun). (2) Pemilik logika skor klien (`gradeChallenge`, `isCorrect`, rapor). (3) Pengembang mini-game Pos 1–6. (4) Pengelola konten PjBL POS 1–6. |
| **File yang dipegang** | `game.js`, `missions.js`, `quest.js`, `lab.js`, `absorb.js`, `causal.js`, `claims.js`, `archive.js`, `pjbl-data.js`, `pjbl-core.js`, `pjbl.js`, `docs/PJBL_POS_1-6.md` |
| **Batasan** | Tidak mengubah `server.js`, `rpg-data.js`, atau file dunia 3D. Tidak mengganti id soal/kartu/rubrik atau seed varian. Komentar selalu di baris sendiri. |
| **Indikator selesai** | `node --check` lulus; `npm test` lulus; skor klien sama dengan server (30/0/segel 20/maks 420); mini-game yang disentuh dicoba sampai selesai di browser; file dibaca ulang dari D:\ setelah ditulis. |
| **Temuan lintas area diserahkan ke** | Koordinator → Agent 1 (validasi server), Agent 4 (XP/bintang di `rpg-data.js`), Agent 3 (objek misi di dunia 3D) |

### Agent 3 — Dunia 3D & Grafis

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Menjaga dunia 3D sebagai mode utama yang lancar di laptop sekolah, dengan 2D sebagai cadangan. |
| **Fungsi** | (1) Pemilik render loop, kamera, dan kontrol. (2) Penjaga performa dan memori GPU. (3) Pengelola medan, wilayah, cuaca, musim, dan properti budaya. (4) Penjaga mode GRAFIS (3D Tinggi, 3D Ringan, 2D). |
| **File yang dipegang** | `world3d.js`, `world.js`, `world-data.js`, `terrain.js`, `region.js`, `weather.js`, `culture.js`, `sky.js`, `characters.js`, `fx.js`, `peta3d.js`, `boss3d.js`, `kampung3d.js`, `map-art.js`, `islands.js`, `island-data.js`, `vendor/` |
| **Batasan** | Tidak mengubah logika misi (`quest.js` dan mini-game milik Agent 2) atau UI lobi. Kepingan arsip baru selalu ditambah di akhir daftar. Invarian medan (tanpa lubang jebakan) dicek ulang setiap mengubah generator. |
| **Indikator selesai** | Dunia 3D termuat tanpa error konsol; ganti GRAFIS Tinggi → Ringan → 2D → Tinggi berjalan dengan satu render loop; tidak ada kebocoran memori yang terlihat; mode tamu juga dicoba. |
| **Temuan lintas area diserahkan ke** | Koordinator → Agent 2 (objek misi), Agent 4 (NPC/Butik/bos), Agent 5 (HUD dan layar) |

### Agent 4 — Gameplay Sampingan

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Mengembangkan dan merawat lapisan permainan di luar misi utama: RPG, bos, Kampung, musik, regu, dan Butik. |
| **Fungsi** | (1) Pemilik rumus XP, level, lencana, dan bintang (`rpg-data.js`). (2) Pengelola event Bos Mitos Gizi di sisi klien. (3) Pengelola Kampung (NPC, quest, bahan, resep). (4) Pengelola musik, regu, dan Butik. (5) Pengembang fitur RPG/multiplayer baru dari roadmap. |
| **File yang dipegang** | `rpg-data.js`, `rpg.js`, `kampung-data.js`, `kampung-core.js`, `kampung.js`, `music-data.js`, `music.js`, `team.js`, `shop-data.js`, `shop.js`, `fashion.js` |
| **Batasan** | Tidak mengubah `server.js` (handler server diminta ke Agent 1) atau file dunia 3D. Tidak mengganti id barang, quest, bahan, atau resep. Skor 420 dan rapor tidak boleh berkurang karena fitur sampingan. |
| **Indikator selesai** | `npm test` lulus, termasuk uji Kampung, RPG, bos, dan Butik; fitur dicoba di mode kelas dan mode tamu. |
| **Temuan lintas area diserahkan ke** | Koordinator → Agent 1 (handler WS), Agent 2 (kolom `activity` mini-game), Agent 3 (model 3D) |

### Agent 5 — UI & Panel Guru

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Menjaga alur masuk sampai lobi, tampilan, aksesibilitas, dan panel guru tetap jelas dan mudah dipakai. |
| **Fungsi** | (1) Pemilik alur aplikasi (`app.js`) dan urutan skrip di `play.html`. (2) Penjaga aksesibilitas (keyboard, pembaca layar, 1024 px, zoom 125%, `prefers-reduced-motion`). (3) Pengelola tema (`theme.css`). (4) Pengembang panel guru dan Rekap Jawaban. |
| **File yang dipegang** | `app.js`, `index.html`, `play.html`, `landing.js`, `splash.js`, `admin.html`, `admin.js`, `admin-rekap.js`, `styles.css`, `app.css`, `landing.css`, `admin.css`, `theme.css`, `assets/` |
| **Batasan** | Tidak mengubah logika skor, server, atau dunia 3D. Teks UI dalam bahasa Indonesia; status tidak boleh hanya dibedakan warna. File baru harus didaftarkan di `STATIC` lewat Agent 1. |
| **Indikator selesai** | Uji browser: daftar akun, lobi, regu, panel guru (PIN salah lalu benar, Detail, Rekap), beranda; navigasi keyboard berfungsi; diff perubahan disimpan. |
| **Temuan lintas area diserahkan ke** | Koordinator → Agent 1 (API/WS, `STATIC`), Agent 3 (kanvas dunia), Agent 4 (layar Toko/Prestasi) |

### Agent 6 — QA (Penjamin Mutu)

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Memastikan hasil kerja Agent 1–5 lulus uji dan siap dipakai di kelas. |
| **Fungsi** | (1) Menjalankan uji dasar di awal sesi. (2) Menguji ulang folder lengkap setelah semua agent selesai. (3) Menguji di browser (3D, GRAFIS, mini-game, panel guru, mode tamu). (4) Menambah asersi regresi untuk bug yang ditemukan. (5) Melapor temuan, **bukan** memperbaikinya. |
| **File yang dipegang** | `test/smoke.js` (hanya **menambah** asersi di akhir) |
| **Batasan** | Tidak mengubah file kode milik area lain, termasuk untuk perbaikan kecil. Tidak menulis ulang uji milik Agent 1. |
| **Indikator selesai** | Laporan berisi: hasil cek sintaks, jumlah asersi `npm test` yang lulus/gagal, daftar uji browser yang dijalankan, dan temuan dengan nama pemilik file. |
| **Temuan lintas area diserahkan ke** | Koordinator → pemilik file yang bermasalah |

### Koordinator

| Butir | Isi |
| :-- | :-- |
| **Tugas pokok** | Membagi tugas, meneruskan temuan, dan menjaga dokumentasi. |
| **File yang dipegang** | `DOKUMENTASI.md`, `TUPOKSI.md`, `CLAUDE.md`, `MEMORY.md`, `README.md`, `AGENTS.md`, `docs/arsitektur/` |
| **Batasan** | Tidak mengubah file kode; keputusan yang mengubah tujuan atau scope dibawa ke pengguna. |

---

## 3. Jadwal rutin setiap sesi kantor

### 3.1 Saat "buka kantor"

| Urutan | Langkah | Pelaku |
| :-: | :-- | :-- |
| 1 | Baca `DOKUMENTASI.md`, `TUPOKSI.md`, dan laporan sesi terakhir; pilih tugas sesi ini dari rencana di bagian 4 | Koordinator |
| 2 | Uji dasar: cek sintaks + `npm test` pada folder lengkap, catat jumlah asersi | Agent 6 |
| 3 | Bagikan tugas ke tiap agent beserta daftar file yang boleh diubah | Koordinator |

### 3.2 Selama kantor buka

| Tahap | Agent | Alasan urutan |
| :-: | :-- | :-- |
| **Tahap 1** | **Agent 1** dan **Agent 2** (berpasangan) | Server dan skor klien adalah fondasi; area lain bergantung pada keduanya |
| **Tahap 2** | **Agent 3, 4, 5** (paralel) | Bekerja di file masing-masing setelah fondasi stabil |
| **Tahap 3** | **Agent 6** | Uji ulang folder lengkap setelah semua agent melapor selesai |

Selama bekerja, setiap agent mengikuti protokol kerja paralel (DOKUMENTASI.md bagian 6.1): baca langsung dari D:\, tulis hanya file sendiri, baca ulang setelah menulis, komentar di baris sendiri, dan laporkan temuan lintas area ke koordinator.

### 3.3 Saat "tutup kantor"

| Urutan | Langkah | Pelaku |
| :-: | :-- | :-- |
| 1 | Pastikan tidak ada agent yang masih menulis file | Koordinator |
| 2 | Uji akhir: sintaks, `npm test`, uji browser | Agent 6 |
| 3 | Perbarui changelog dan utang teknis di `DOKUMENTASI.md`; centang tugas di bagian 4 dokumen ini | Koordinator |
| 4 | Commit di cabang baru dan merge ke `main` di luar jam pelajaran, **hanya bila pengguna meminta** | Koordinator |

---

## 4. Rencana sesi berikutnya

Diambil dari utang teknis dan ide di DOKUMENTASI.md (bagian 9–10), diurutkan dari dampak terbesar. Satu sesi = satu kali buka–tutup kantor; sesi bisa digeser sesuai prioritas pengguna.

### Sesi 1 — Kerapian rilis dan jaring pengaman uji

| Agent | Tugas | Sumber |
| :-- | :-- | :-- |
| Agent 1 | Server memberi tahu klien (nack/`notice`) bila progres dibuang karena batas laju, dan `net.js` mengantre ulang progres yang ditolak | Utang #2 |
| Agent 2 | Siapkan ekstraksi kunci jawaban: daftar semua tempat `game.js` dan mini-game membaca kunci | Persiapan utang #1 |
| Agent 3 | Pasang ulang anti-aliasing saat beralih Ringan → Tinggi | Utang #5 |
| Agent 4 | Pesan sekali di layar Prestasi bila XP siswa turun akibat penjepitan bintang lama | Utang #10 |
| Agent 5 | Rekap guru: tampilkan nilai dari 420 dan nilai dari pos yang sudah dikerjakan | Utang #4 |
| Agent 6 | Buat uji browser otomatis (headless) yang memuat `/play` mode tamu dan gagal bila ada error konsol; jadikan bagian CI | Utang #3 |
| Koordinator | Samakan versi (`package.json`, README); catat perubahan 2 Des di `CLAUDE.md` dan `MEMORY.md` | Utang #9 |

### Sesi 2 — Kunci jawaban pindah ke server

| Agent | Tugas | Sumber |
| :-- | :-- | :-- |
| Agent 1 | Pindahkan kunci ke modul server-only; tambah pesan WS untuk menilai jawaban; tetap terima mode tamu | Utang #1 |
| Agent 2 | `gradeChallenge` meminta hasil ke server saat daring; mode tamu tetap memakai kunci lokal terpisah | Utang #1 |
| Agent 5 | Tampilkan status "menilai…" dan galat koneksi dengan jelas | Utang #1 |
| Agent 6 | Uji: kunci tidak ada di respons `/missions.js` mode kelas; skor tetap 30/0/420 | Utang #1 |
| Agent 3, 4 | Tidak terlibat; lanjut tugas sesi 3 bila waktu ada | — |

### Sesi 3 — Performa dan perawatan kode

| Agent | Tugas | Sumber |
| :-- | :-- | :-- |
| Agent 3 | Gabung mesh jembatan cahaya menjadi satu mesh/InstancedMesh per jembatan | Utang #6 |
| Agent 1 | Pecah `server.js` per domain (akun, regu, pjbl, rpg, kampung) tanpa mengubah perilaku | Utang #7 |
| Agent 5 | Notifikasi ⚠ di panel guru saat segel dibatalkan server, dengan alasan yang mudah dibaca | Ide #7 |
| Agent 6 | Uji regresi penuh setelah pemecahan server | — |

### Sesi 4 — Tunggangan & perjalanan cepat

| Agent | Tugas | Sumber |
| :-- | :-- | :-- |
| Agent 3 | Model tunggangan, gerak, titik perjalanan cepat di desa yang sudah dikunjungi | Ide #1 |
| Agent 4 | Aturan membuka tunggangan (lewat quest/XP), tanpa memengaruhi skor 420 | Ide #1 |
| Agent 1 | Validasi teleport perjalanan cepat di server | Ide #1 |
| Agent 5 | Tombol dan peta perjalanan cepat yang bisa dipakai dengan keyboard | Ide #1 |

### Sesi 5 — Duel kuis 1 lawan 1

| Agent | Tugas | Sumber |
| :-- | :-- | :-- |
| Agent 1 | Bank soal duel di server, alur tantang/terima, saklar guru | Ide #2 |
| Agent 4 | Layar duel, hasil, dan XP | Ide #2 |
| Agent 2 | Tulis soal duel dari materi Pos 1–5 | Ide #2 |
| Agent 5 | Kendali guru untuk mematikan duel | Ide #2 |

### Sesi 6 dan seterusnya

- **Teman & hadiah** (Agent 1, 4, 5): relasi antarsiswa harus terbaca dan bisa dimatikan guru. Bahas dulu dampak data siswa dengan pengguna.
- **Pesan pribadi yang dibaca guru** (Agent 1, 5).
- **Mode presentasi Pos 6** untuk proyektor (Agent 2, 5).
- **Pemeriksa konsistensi dokumen** (Agent 6): skrip yang memastikan angka kunci (420, 630–795 kkal, `MIN_REASON`) sama di kode dan dokumen.
- **Persistensi SQLite** (Agent 1) hanya bila server akan melayani beberapa kelas sekaligus.

---

## 5. Format laporan agent

Setiap agent menutup tugasnya dengan laporan singkat:

1. **Hasil:** apa yang selesai, dalam satu kalimat.
2. **File yang diubah** (semuanya milik area sendiri).
3. **Uji:** sintaks, `npm test` (jumlah asersi), dan uji browser yang dijalankan atau yang belum.
4. **Temuan untuk area lain:** file, baris, dan pemiliknya.
5. **Perlu keputusan pengguna** (bila ada).
