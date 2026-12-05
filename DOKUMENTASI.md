# DOKUMENTASI PENGEMBANGAN NUTRANTARA

> Dokumen induk untuk pengembang dan agent AI yang melanjutkan NUTRANTARA. Isinya: peta arsitektur, alur skor, cara menjalankan/menguji/deploy, aturan kerja paralel per area, catatan perubahan, dan utang teknis.
>
> Terakhir diperbarui: **3 Desember 2026** (setelah sesi perbaikan 6 agent). Versi paket: `0.9.0` di `package.json`, fitur setara **NUTRANTARA 1.7**.
>
> Tupoksi dan jadwal kerja keenam agent ada di [TUPOKSI.md](TUPOKSI.md).
>
> Dokumen ini **merangkum dan menunjuk**. Rincian teknis terlengkap tetap di [CLAUDE.md](CLAUDE.md); riwayat keputusan scope di [MEMORY.md](MEMORY.md). Bila ada perbedaan, kode dan `npm test` yang menang, lalu perbarui dokumen ini.

---

## Daftar isi

1. [Ringkasan produk](#1-ringkasan-produk)
2. [Arsitektur](#2-arsitektur)
3. [Peta modul](#3-peta-modul)
4. [Alur data skor klien ↔ server](#4-alur-data-skor-klien--server)
5. [Menjalankan, menguji, dan deploy](#5-menjalankan-menguji-dan-deploy)
6. [Aturan per area dan kepemilikan file](#6-aturan-per-area-dan-kepemilikan-file)
7. [Aturan wajib lintas area](#7-aturan-wajib-lintas-area)
8. [Changelog 2–3 Desember 2026](#8-changelog-23-desember-2026)
9. [Utang teknis](#9-utang-teknis)
10. [Ide pengembangan berikutnya](#10-ide-pengembangan-berikutnya)
11. [Indeks dokumen lain](#11-indeks-dokumen-lain)

---

## 1. Ringkasan produk

NUTRANTARA — *Misi Pangan Nusantara* adalah game pembelajaran web untuk **Biologi SMA kelas XI (Fase F), topik sistem pencernaan**, dengan Project Based Learning. Siswa (memakai alias, bukan nama asli) dipandu robot **Nara** melewati enam pos di dunia 3D kepulauan melayang:

| Pos | Nama | Isi utama |
| :-: | :-- | :-- |
| 1 | Detektif Menu | Memilah bukti dari data menu (100 varian kasus) |
| 2 | Laboratorium Pencernaan | Meja Uji Reagen (Lugol/Benedict/Biuret/Sudan III), 4 varian enzim rusak |
| 3 | Gerbang Penyerapan | Gerbang Pilah (pencernaan vs penyerapan) + Simulator Vili 3D |
| 4 | Jejak Sebab Akibat | Rantai sebab-akibat, Menara Siaran |
| 5 | Pemecah Klaim | Membongkar klaim iklan pangan |
| 6 | Dapur Juara | Rancang, telaah, revisi menu lokal, refleksi, presentasi |

Lapisan tambahan: Proyek PjBL POS 1–6 (skor terpisah, maks 500), regu proyek 1–4 orang, Butik Nusantara (tukar poin dengan busana, skor tidak berkurang), RPG (XP, level, lencana), event kelas **Bos Mitos Gizi**, Kampung (NPC, quest, Dapur Lapangan), musik gamelan sintetis, dan panel guru dengan Rekap Jawaban (Excel/CSV/cetak).

Tiga mode jalan: **kelas** (server Node + WebSocket, multipemain + panel guru), **tamu/luring** (tanpa server, simpan di `localStorage`), dan **2D** (cadangan tanpa WebGL). **3D adalah mode utama**; 2D hanya cadangan.

---

## 2. Arsitektur

```
┌──────────────────────── Browser siswa (play.html) ────────────────────────┐
│ Skrip klasik (defer) → mengisi window.*                                   │
│   data bersama: missions · world-data · shop-data · rpg-data ·            │
│                 kampung-data/core · pjbl-data/core · music-data           │
│   logika:       net → team → game → pjbl → rpg → kampung → world(2D) ·   │
│                 map-art · island-data/islands · music                      │
│ Modul ES (membaca window.*)                                               │
│   world3d ─┬─ terrain · region · weather · culture · sky · characters ·   │
│            ├─ quest ─┬─ lab (Pos 2) · absorb (Pos 3) · causal (Pos 4) ·   │
│            │         └─ claims (Pos 5) · archive (Pos 6)                   │
│            └─ boss3d · kampung3d · fx                                      │
│   app (alur login → lobi → pilih map → dunia) · shop + fashion            │
└──────────────┬──────────────────────────────────────────┬─────────────────┘
               │ HTTP /api/* (akun)                       │ WebSocket /ws (JSON {type})
┌──────────────▼──────────────────────────────────────────▼─────────────────┐
│ server.js (satu berkas, tanpa framework)                                  │
│   - memuat data bersama lewat vm (loadBrowserScript) → kunci jawaban sama │
│   - validateProgress: hitung ulang skor, batalkan segel tak sah (⚠)       │
│   - regu (overlayTeam, team-op, team-vote), PjBL, RPG, bos, Kampung, Butik│
│   - STATIC whitelist + CSP ketat (script-src 'self')                      │
│   - simpan: data/classroom.json (atau $NUTRANTARA_DATA_DIR)               │
│   - hanya server: boss-data.js, rekap-core.js (tidak dikirim ke browser)  │
└──────────────▲────────────────────────────────────────────────────────────┘
               │ WebSocket (admin-auth + PIN)
┌──────────────┴──────── Panel guru (admin.html) ───────────────────────────┐
│ admin.js · admin-rekap.js · xlsx.js · admin.css                           │
└───────────────────────────────────────────────────────────────────────────┘
```

Prinsip arsitektur:

- **Tanpa build, bundler, atau linter.** Berkas yang diedit adalah berkas yang dikirim.
- **Data bersama browser ↔ server** harus tetap skrip klasik murni: hanya menulis ke `window.*`, tanpa `import/export`, tanpa DOM. Server dan smoke test memuatnya lewat `vm`.
- **Server otoritatif** untuk skor, regu, Butik, PjBL, XP, Kampung, dan bos. Klien boleh menghitung untuk tampilan, tetapi angka resmi selalu dari server.
- **Luring adalah fitur**, bukan kegagalan. Setiap fitur baru harus punya perilaku jelas saat tanpa server.
- **Koordinat dunia** logis 32400×15200, 1 unit = 0,1 m di 3D, dipakai bersama oleh 2D, 3D, peta guru, dan teleport server.

---

## 3. Peta modul

### 3.1 Halaman

| Berkas | Alamat | Isi |
| :-- | :-- | :-- |
| `index.html` + `landing.js` + `splash.js` + `peta3d.js` | `/` | Landing, layar pembuka interaktif 3 detik, diorama 3D kepulauan |
| `play.html` | `/play` | Game: masuk → lobi → pilih map → dunia |
| `admin.html` | `/admin` | Panel guru (PIN) |

### 3.2 Data bersama (dimuat browser **dan** server)

| Berkas | Global | Isi | Jangan diubah sembarangan |
| :-- | :-- | :-- | :-- |
| `missions.js` | `NUTRANTARA_MISSIONS`, `NUTRANTARA_TEAM` | Soal + **kunci jawaban**, varian Pos 1/2, peran regu | Seed & daftar generator varian |
| `world-data.js` | `NUTRANTARA_WORLD` | Pulau, wilayah pos, jembatan | Id pulau |
| `shop-data.js` | `NUTRANTARA_SHOP` | Katalog Butik | Id barang |
| `pjbl-data.js` / `pjbl-core.js` | `NUTRANTARA_PJBL(_CORE)` | Soal & aturan PjBL | Id soal `p1q1…`, id kartu, id rubrik |
| `rpg-data.js` | `NUTRANTARA_RPG` | Rumus XP, level, gelar, lencana | — |
| `kampung-data.js` / `kampung-core.js` | `NUTRANTARA_KAMPUNG(_CORE)` | Bahan, resep, NPC, quest, aturan | Semua id |
| `music-data.js` | `NUTRANTARA_MUSIC` | 20 lagu orisinal (not angka) | — |
| `boss-data.js` | (server saja) | Bank soal Mitos/Fakta | Id soal; tambah di akhir |
| `rekap-core.js` | (server saja) | Penyusun Rekap Jawaban | — |

### 3.3 Logika klien

| Berkas | Peran |
| :-- | :-- |
| `net.js` | Klien WebSocket, memancarkan event (`welcome`, `progress-sync`, `settings`, …) |
| `game.js` | State permainan, `gradeChallenge`, `isCorrect`, `saveState`, rapor (`evaluatePost`, `renderReport`), sinkron regu (`TEAM_KEYS`) |
| `team.js` | Peran regu bergilir, gerbang tugas, HUD regu |
| `pjbl.js` | Layar Proyek PjBL |
| `rpg.js` | Chip level, layar Prestasi, panel bos |
| `kampung.js` | Dialog NPC, tas, Dapur Lapangan |
| `music.js` | Synth Web Audio, pemilih adegan |
| `shop.js`, `fashion.js` | Layar Toko, pratinjau 3D, pemasangan busana |
| `app.js` | Alur aplikasi & mode tamu |
| `map-art.js`, `islands.js`, `island-data.js` | Layar Peta dan atlas pulau (tampilan saja) |

### 3.4 Dunia

| Berkas | Peran |
| :-- | :-- |
| `world3d.js` | Mesin dunia 3D utama: render loop, kamera (orbit/bahu/iso/fp), kontrol, minimap, landmark, kepingan arsip |
| `world.js` | Dunia 2D cadangan |
| `terrain.js` | Medan blok per bioma (invarian: tanpa lubang jebakan) |
| `region.js` | Isi wilayah pos: desa, jalan, bukit, kolam, kampung budaya |
| `weather.js` | Cuaca bergilir 8 menit + musim tetap per pulau |
| `culture.js`, `sky.js`, `characters.js`, `fx.js` | Properti budaya, langit, karakter, efek |
| `quest.js` | Terminal, Papan Laporan, Altar Segel; memuat mini-game pos |
| `lab.js`, `absorb.js`, `causal.js`, `claims.js`, `archive.js` | Mini-game Pos 2, 3, 4, 5, 6 |
| `boss3d.js`, `kampung3d.js` | Model raksasa bos, NPC dan tungku |

### 3.5 Gaya

`styles.css` (dasar) → `app.css` / `landing.css` / `admin.css` → **`theme.css` dimuat terakhir**. Gaya visual baru masuk `theme.css`.

### 3.6 Penyimpanan

| Lokasi | Kunci | Isi |
| :-- | :-- | :-- |
| Server | `data/classroom.json` | settings, players (progress, wardrobe, pjbl, kampung, rpg, explore), teams, chat, audit |
| `localStorage` | `nutrantara-save-v2:<alias>` | Progres (tamu) — ada `SCHEMA_VERSION` |
| `localStorage` | `nutrantara-lemari-v1:`, `nutrantara-pjbl-v1:`, `nutrantara-kampung-v1:` | Butik, PjBL, Kampung (tamu) |
| `localStorage` | `nutrantara-cam`, `nutrantara-musik-v1`, `nutrantara-latar-v1` | Preferensi |

---

## 4. Alur data skor klien ↔ server

### 4.1 Aturan skor ekspedisi (maks 420)

| Kejadian | Poin |
| :-- | :-: |
| Tantangan dijawab **benar** | 30 |
| Tantangan dijawab **salah** | 0 (tetap dihitung selesai) |
| Segel pos | +20 |
| **Maksimum** (12 tantangan × 30 + 6 segel × 20) | **420** |

Setiap tantangan **dijawab sekali** (sejak 0.7). Rapor: A ≥ 90%, B ≥ 75%, C ≥ 60%, selain itu D.

Syarat segel:
- **Pos 1–5:** semua tantangan terjawab, pos sebelumnya tersegel, alasan Paspor ≥ `MIN_REASON` (20) karakter.
- **Pos 6:** pos 5 tersegel; rancangan awal, telaah, dan revisi tersimpan; **refleksi individu** "yang dipelajari" ≥ 20 karakter dan "kontribusi" ≥ 10 karakter (`MIN_CONTRIBUTION`). *Sejak 2 Des 2026 server juga memeriksanya.*

### 4.2 Alur

```
Siswa menjawab di Papan Laporan / layar misi
        │
        ▼
game.js  gradeChallenge()
   ├─ isCorrect(def, response)      ← logika identik dengan server.js
   ├─ c.attempts = 1
   └─ c.points = benar ? awardForAttempt(1)=30 : 0
        │ saveState()
        ├─ applyVariants()          (salin varian Pos 1/2 ke objek misi)
        ├─ localStorage             (tamu)
        ├─ team-op diff             (bagian regu: variant, evidence, activity, challenges*, started)
        └─ net.send('progress')     (mode kelas)
                 │
                 ▼
server.js handleProgress()
   ├─ tolak bila bukan objek / > MAX_PROGRESS (96 KB)
   ├─ overlayTeam()                 (data regu menimpa bagian bersama)
   └─ validateProgress()
        ├─ challengesFor()          (kunci sesuai varian siswa)
        ├─ c.correct = isCorrect()  (mengabaikan klaim klien)
        ├─ c.points  = 30 / 0
        ├─ batalkan segel tak sah   → flags ⚠ di panel guru
        └─ score, seals
                 │
                 ▼
   refreshRpg() → XP dihitung ulang dari fakta (bukan angka dari klien)
   kirim balik progress-sync / rpg ke klien; rekap guru membaca hasil yang sama
```

\* `challenges` tidak bisa diubah lewat `team-op`; jawaban regu dikunci lewat `team-vote` (2 anggota setuju, atau 1 bila anggota lain tidak aktif 24 jam).

### 4.3 Titik yang harus selalu sama

| Klien | Server | Catatan |
| :-- | :-- | :-- |
| `isCorrect` di `game.js` | `isCorrect` di `server.js` | Termasuk cek tipe dan **panjang jawaban urutan** |
| `gradeChallenge` / migrasi simpanan lama | `validateProgress` | Benar = 30, salah = 0 |
| Syarat tombol segel Dapur Juara | Cabang `else if (p.sealed)` di `validateProgress` | Refleksi 20/10 karakter |
| `TEAM_KEYS` | `SHARED_KEYS` | Bagian data regu |
| `RPG.factsFrom` (luring di `rpg.js`) | `refreshRpg` | Satu sumber rumus: `rpg-data.js` |

Mengubah salah satu → ubah pasangannya **dan** tambah asersi di `test/smoke.js`.

### 4.4 Skor lain (terpisah dari 420)

- **PjBL** maks 500, `pjbl-core.js` (`grade` 10/5/0, maks 2 percobaan).
- **XP RPG** dihitung ulang dari fakta; bintang mini-game dibaca dari `activity.*.stars` (bukan `best`, lihat changelog).
- **Saldo Butik** = skor − `spent`; skor/rapor tidak pernah berkurang.

### 4.5 Acuan gizi (sejak 2 Des 2026)

Sasaran kelas XI → **AKG 2019 usia 16–18 tahun**: 2.100 kkal (perempuan), 2.650 kkal (laki-laki). Makan siang = 30% → **630–795 kkal**. Protein makan siang minimal **19,5 g** (siswi, dari 65 g) dan **22,5 g** (siswa, dari 75 g). Tersimpan di `pjbl-data.js` (`limits`) dan `docs/PJBL_POS_1-6.md`. Angka Pos 1–5 tetap **data simulasi**, bukan saran gizi.

---

## 5. Menjalankan, menguji, dan deploy

### 5.1 Lokal

```bash
npm install          # ws (runtime) + three (dev, hanya untuk memperbarui vendor/)
npm start            # server kelas di :3000 — mencetak alamat pemain, /admin, dan PIN
```

PowerShell dengan PIN tetap: `$env:NUTRANTARA_ADMIN_PIN="PIN-RAHASIA"; npm start`

Variabel lingkungan: `PORT` (3000), `NUTRANTARA_ADMIN_PIN` (wajib bila `NODE_ENV=production`), `NUTRANTARA_MAX_PLAYERS` (60), `NUTRANTARA_DATA_DIR` (`data/`), `TRUST_PROXY=1`.

Mode tamu: buka `play.html` langsung atau dari hosting statis.

### 5.2 Uji

```bash
# 1. Cek sintaks (sama dengan CI)
for f in *.js test/*.js; do node --check "$f"; done
# 2. Smoke test server (175 asersi per 2 Des 2026)
npm test
```

`npm test` menjalankan `test/smoke.js`: menyalakan `server.js` di port 3999 dengan folder data sementara, lalu menguji akun, 2 pemain, admin, regu, PjBL, RPG, bos, Kampung, Butik, dan skor lewat WebSocket. Tidak ada runner per uji; tambah asersi `ok(cond, label)` di sana.

**Batas uji otomatis** (pelajaran hari ini): `node --check` dan `npm test` **tidak** menangkap bug di modul browser seperti komentar `//` yang menelan sisa baris di `causal.js`. Setiap perubahan gameplay/UI wajib dicoba di browser:

1. `npm start`, buka `/play`, daftar akun uji (alias, bukan nama asli).
2. Masuk lobi → Main → pilih Pos → pastikan **dunia 3D termuat** tanpa error di konsol.
3. Ganti GRAFIS: 3D Tinggi → 3D Ringan → 2D → 3D Tinggi.
4. Coba mini-game yang disentuh (mis. Menara Siaran, Gerbang Pilah).
5. Buka `/admin`, masukkan PIN, cek tabel, Detail, Rekap.
6. Ulangi alur yang terdampak di **mode tamu** (tanpa server).

Uji gambar layar muat akan gagal bila folder `assets/` tidak ikut disalin ke lingkungan uji; itu bukan bug.

### 5.3 CI

`.github/workflows/blank.yml` pada push/PR ke `main`: cek sintaks, `npm test`, build Docker, jalankan kontainer dengan disk milik root, lalu tunggu `/health` berisi `"storage":true`.

### 5.4 Deploy

Rincian di [docs/DEPLOY.md](docs/DEPLOY.md). Ringkasnya:

| Cara | Multipemain | Catatan |
| :-- | :-: | :-- |
| Laptop guru (LAN) | Ya | `npm start`, izinkan Node di Windows Firewall |
| Docker / Render | Ya | `render.yaml`: Starter + disk 1 GB di `/data`, region Singapura. Isi `NUTRANTARA_ADMIN_PIN` di dasbor, **jangan commit PIN** |
| Hosting statis | Tidak | Mode tamu saja |

Push ke `main` memicu deploy ulang di Render dan server berhenti beberapa detik, jadi **push di luar jam pelajaran**. Cek `https://<layanan>.onrender.com/health`.

### 5.5 Alur Git

Kebiasaan proyek: buat cabang per fitur (mis. `medan-blok-cuaca`), commit dengan pesan bahasa Indonesia, lalu merge fast-forward ke `main`. **Perubahan 2 Des 2026 belum di-commit**; lihat bagian 8.7.

---

## 6. Aturan per area dan kepemilikan file

Tupoksi lengkap dan jadwal tiap agent: [TUPOKSI.md](TUPOKSI.md). Pembagian ini dipakai saat beberapa agent (atau orang) bekerja **bersamaan** di folder yang sama. Satu file hanya punya **satu pemilik** dalam satu sesi kerja.

| Area | Pemilik | File yang boleh diubah | Tanggung jawab |
| :-- | :-- | :-- | :-- |
| **1. Server & data** | Agent 1 | `server.js`, `boss-data.js`, `rekap-core.js`, `xlsx.js`, `net.js`, `Dockerfile`, `render.yaml`, `.github/`, `docs/DEPLOY.md` | Validasi, protokol WS, persistensi, keamanan, deploy |
| **2. Konten misi & PjBL** | Agent 2 | `game.js`, `missions.js`, `quest.js`, `lab.js`, `absorb.js`, `causal.js`, `claims.js`, `archive.js`, `pjbl-data.js`, `pjbl-core.js`, `pjbl.js`, `docs/PJBL_POS_1-6.md` | Materi Biologi, kunci, skor klien, mini-game pos |
| **3. Dunia 3D & grafis** | Agent 3 | `world3d.js`, `world.js`, `world-data.js`, `terrain.js`, `region.js`, `weather.js`, `culture.js`, `sky.js`, `characters.js`, `fx.js`, `peta3d.js`, `boss3d.js`, `kampung3d.js`, `map-art.js`, `islands.js`, `island-data.js`, `vendor/` | Render, kamera, kontrol, performa, mode GRAFIS |
| **4. Gameplay sampingan** | Agent 4 | `rpg-data.js`, `rpg.js`, `kampung-data.js`, `kampung-core.js`, `kampung.js`, `music-data.js`, `music.js`, `team.js`, `shop-data.js`, `shop.js`, `fashion.js` | XP, bos, Kampung, musik, regu, Butik |
| **5. UI & panel guru** | Agent 5 | `app.js`, `index.html`, `play.html`, `landing.js`, `splash.js`, `admin.html`, `admin.js`, `admin-rekap.js`, `styles.css`, `app.css`, `landing.css`, `admin.css`, `theme.css`, `assets/` | Alur masuk–lobi, tema, aksesibilitas, panel guru |
| **6. QA** | Agent 6 | `test/smoke.js` (**hanya menambah asersi**) | Uji sintaks, smoke, browser; melapor, tidak memperbaiki file area lain |
| **Dokumentasi** | Koordinator | `DOKUMENTASI.md`, `CLAUDE.md`, `MEMORY.md`, `README.md`, `AGENTS.md`, `docs/arsitektur/` | Diperbarui di akhir sesi, setelah kode stabil |

Pembagian di atas mengikuti cakupan sesi 2 Des 2026; untuk beberapa file yang tidak disentuh hari itu (mis. `quest.js`, `claims.js`, `archive.js`, `net.js`) pemiliknya adalah usulan dokumen ini.

**Titik rawan bersama** (perlu koordinasi sebelum diubah):

- **`STATIC` di `server.js`**: file front-end baru harus didaftarkan di sini (milik Area 1). Area lain minta lewat koordinator.
- **`test/smoke.js`**: Area 1 menambah uji server, Area 6 menambah uji QA. Jangan menulis ulang blok milik orang lain; tambahkan di akhir.
- **`play.html`**: urutan `<script>` milik Area 5. Modul baru dari area lain diminta lewat koordinator.
- **Pasangan klien–server** di bagian 4.3: perubahan butuh dua pemilik (Area 1 + Area 2/4).

### 6.1 Protokol kerja paralel

1. **Baca dulu, tulis sekali.** Sebelum menulis, baca ulang file **langsung dari `D:\nutrantara`**, bukan dari salinan lokal yang mungkin basi.
2. **Hanya tulis file milik area sendiri.** Temuan di file area lain dilaporkan ke koordinator, yang meneruskannya ke pemilik.
3. **Verifikasi setelah menulis.** Baca kembali file dari `D:\nutrantara`, jalankan `node --check`, dan pastikan isi sama dengan versi yang dimaksud.
4. **Jangan menyalin balik seluruh folder kerja.** Salin hanya file yang memang diubah.
5. **Simpan diff** perubahan (mis. `agent5-perubahan.diff`) agar mudah ditinjau dan dibatalkan.
6. **Komentar di baris sendiri.** Jangan sisipkan `// …` di tengah baris kode.
7. **Laporan akhir** memuat: file yang diubah, hasil uji, apa yang belum diuji di browser, dan temuan untuk area lain.

### 6.2 Pelajaran dari 2 Des 2026

- **Penimpaan file antar-agent.** `causal.js` sudah diperbaiki Agent 2, lalu tertimpa lagi oleh salinan lama yang masih rusak. Penyebab pastinya belum diketahui; dugaan terkuat adalah agent lain menyalin balik salinan lamanya. Akibatnya `quest.js` gagal memuat `causal.js` dan **seluruh dunia 3D tidak bisa dimuat** sampai file ditulis ulang dan diverifikasi langsung dari D:\. Aturan 1–4 di atas mencegah ini.
- **Komentar di tengah baris.** `a.siaran.best = …; } // komentar …, \`teks\`);` membuat sisa baris jadi komentar. `node --check` tetap lolos karena kurung kebetulan seimbang, tetapi logika Menara Siaran rusak. Hanya ketahuan lewat review dan uji browser.
- **Perbaikan lintas area berjalan baik lewat koordinator.** Contoh: Agent 1 menemukan selisih skor di `game.js` → diteruskan ke Agent 2; Agent 2 menemukan bintang lama di data → Agent 4 menjepitnya di `rpg-data.js`.
- **Uji dengan salinan parsial menyesatkan.** Beberapa agent melaporkan uji gagal karena `assets/` atau file area lain di lingkungan ujinya masih versi lama. Uji akhir harus dijalankan pada folder lengkap setelah semua area selesai (peran Area 6).

---

## 7. Aturan wajib lintas area

- **Bahasa Indonesia** untuk teks UI, komentar baru, dan dokumentasi.
- **Orisinal:** boleh terinspirasi genre, tidak boleh meniru karakter, level, atau tampilan game lain.
- **Privasi:** alias, bukan nama lengkap. Obrolan bisa dibaca guru. Gunakan data uji untuk pengujian.
- **Jangan ganti id yang tersimpan:** id barang Butik, soal PjBL (`p1q1…`), kartu, rubrik, Kampung, bos; urutan kepingan arsip (tambah di akhir); seed varian `missions.js`.
- **Ubah bentuk state `game.js` → naikkan `SCHEMA_VERSION`.**
- **File front-end baru → daftarkan di `STATIC`.** CSP ketat: tanpa skrip inline, tanpa CDN.
- **Data bersama tetap DOM-free** dan tanpa `import/export`.
- **Pertahankan penjaga server:** `routeMessage` dalam `try/catch`, batas `MAX_PROGRESS`, `TEAM_LIMIT`, pembatas laju PIN/auth, `clientIp` dari entri X-Forwarded-For paling kanan.
- **Aksesibilitas:** keyboard (Tab/Enter), status tidak hanya lewat warna, lebar 1024 px, zoom 125%, sentuh, laptop lama (3D Ringan/2D), `prefers-reduced-motion`.
- **Perubahan scope** dibahas dulu dampaknya (platform, data siswa, operasional, biaya) dan dicatat di `MEMORY.md`.

---

## 8. Changelog 2–3 Desember 2026

Sesi perbaikan oleh 6 agent paralel. Semua perubahan ditulis ke `D:\nutrantara` dan **belum di-commit**.

### 8.1 Area 1 — Server & data (`server.js`, `test/smoke.js`)

- **Segel Pos 6 kini wajib refleksi di server** (dipelajari ≥ 20, kontribusi ≥ 10 karakter). Sebelumnya progres buatan bisa dapat segel dan +20 poin.
- **Jawaban urutan (Pos 2):** jawaban dengan kartu tambahan tidak lagi dinilai benar; panjang harus sama dengan kunci.
- **Data regu:** jawaban kosong `[]` tidak dihitung selesai (sama dengan pemain solo).
- **Voting regu soal kelompokkan:** isi jawaban divalidasi (teks pendek).
- **3 uji baru:** Pos 6 tanpa refleksi dibatalkan, enam pos sah = 420, urutan berkartu tambahan = salah.

### 8.2 Area 2 — Konten misi & PjBL (`game.js`, `causal.js`, `absorb.js`, `pjbl-data.js`, `docs/PJBL_POS_1-6.md`)

- **Skor klien = server:** `gradeChallenge` memakai `attempts = 1` dan `awardForAttempt(1)`; simpanan lama dengan 25/20 poin disamakan ke 30/0 saat dimuat.
- **`isCorrect` klien identik dengan server**, termasuk cek tipe dan panjang jawaban urutan.
- **Kolom rekor beruntun** Gerbang Pilah (`absorb.js`) dan Menara Siaran (`causal.js`) dipindah dari `best` ke `streak`, karena `rpg-data.js` membaca `best` sebagai bintang.
- **Umpan balik p2q3** diperbaiki (opsi C memang berisi sayur).
- **Acuan gizi diganti ke usia 16–18 tahun** (keputusan pengguna): target makan siang 615–720 → **630–795 kkal**, protein siswa 21 → **22,5 g**, teks soal protein Pos 5 menyebut "siswi 16–18 tahun". Kunci jawaban tidak berubah; contoh menu guru (640 kkal, protein 33,5 g) tetap lolos 10 kriteria. `docs/PJBL_POS_1-6.md` disamakan.
- **Insiden:** komentar di tengah baris `causal.js` (±576) merusak Menara Siaran, lalu file sempat tertimpa salinan lama. Sudah ditulis ulang dan diverifikasi dari D:\.
- Audit materi: 100 varian Pos 1, 4 varian Pos 2, dan 50 soal PjBL dicek; tidak ada kesalahan Biologi lain.

### 8.3 Area 3 — Dunia 3D & grafis (`world3d.js`, `world.js`) ✓ selesai

- **Loop render ganda saat ganti GRAFIS** diperbaiki (setelah 4× ganti mode, adegan sempat digambar 5× per bingkai). Bug sama di 2D juga ditutup.
- **Kebocoran memori GPU** label nama dan gelembung obrolan: tekstur lama kini dibuang.
- Resize tidak lagi membuat objek baru tiap bingkai.
- **3D jadi mode bawaan** untuk pemain baru dan lama. Pilihan 2D hanya berlaku per tab (`sessionStorage`), dan 2D otomatis hanya dipakai bila WebGL tidak tersedia.
- **Posisi pemain dibawa saat beralih 3D ↔ 2D** (sebelumnya pemain kembali ke posisi 2D terakhir).

### 8.4 Area 4 — Gameplay sampingan (7 bug di 7 file)

- `kampung-core.js`: id titik petik dibakukan (`0:01`/`00:1` tidak lagi melewati jeda tumbuh 3 menit).
- `rpg-data.js`: bintang Gerbang Pilah & Menara Siaran tidak lagi membaca `best`; bintang Siaran dijepit oleh jumlah salah (XP sebagian siswa bisa sedikit turun).
- `rpg.js`: tombol MITOS/FAKTA aktif lagi setelah jawaban ditolak server.
- `music.js`: not tertunda tidak berbunyi serentak setelah halaman tersendat; layar misi tanpa pos aktif tetap memutar lagu.
- `team.js`: kabar lama regu baru tidak muncul sebagai toast saat pindah regu.
- `shop.js`: klik ganda di mode tamu tidak memotong saldo dua kali.
- `fashion.js`: tekstur motif di-cache, layar Toko lebih ringan.

### 8.5 Area 5 — UI & panel guru (14 perbaikan di 9 file)

Diff lengkap: `agent5-perubahan.diff` (di folder file proyek).

- Panel guru: form PIN muncul lagi bila server restart dengan PIN baru; peta langsung mengikuti rasio dunia 32400×15200; dialog Detail tidak dibuka ganda saat ubah rubrik; fokus keyboard tidak hilang saat tabel diperbarui; satu loop gambar peta walau tersambung ulang; Rekap tidak macet di "Memuat…" (pulih setelah 30 detik); kolom PIN tidak memaksa papan angka.
- Alur masuk–lobi: pendengar event jaringan tidak menumpuk; klik ganda tombol terjun tidak mengirim dua kali; pembaruan lobi 3 detik tidak membuang fokus; tab Masuk/Daftar bisa dengan panah; pilihan warna dibacakan dengan nama; layar muat hanya mengumumkan langkah pemuatan; model 3D lobi/beranda tidak macet setelah sentuhan dibatalkan.
- Tema & beranda: cincin fokus seragam; teks beranda disesuaikan (regu 1–4, ekspor "Rekap Excel/CSV").

### 8.6 Area 6 — QA

- Cek sintaks semua file lulus.
- `npm test`: **175 asersi lulus** (baseline 170), termasuk 2 uji baru: rekor beruntun lama bukan bintang, dan bahan Kampung tidak bisa dipetik ulang sebelum tumbuh.
- Uji browser dengan server lokal: login, lobi, Pos 1 di 3D, ganti GRAFIS (Tinggi → Ringan → 2D → Tinggi), panel guru, beranda. Tanpa error.

### 8.7 Langkah sebelum dipakai di kelas

1. Jalankan cek sintaks + `npm test` di folder lengkap.
2. Uji browser sesuai 5.2, termasuk **Menara Siaran** dan **Gerbang Pilah** sampai selesai.
3. Commit di cabang baru, mis. `perbaikan-6-agent-2026-12-02`, lalu merge ke `main` di luar jam pelajaran.
4. Perbarui `CLAUDE.md` (syarat refleksi Pos 6 di server, kolom `streak`, acuan gizi 16–18 tahun) dan catat ringkasannya di `MEMORY.md`.

---

## 9. Utang teknis

Diurutkan dari dampak terbesar.

| # | Masalah | Dampak | Usulan | Area |
| :-: | :-- | :-- | :-- | :-: |
| 1 | **Kunci jawaban ikut terkirim ke browser** (`missions.js`) | Siswa paham teknis bisa melihat kunci | Pindahkan kunci ke modul server-only (seperti `boss-data.js`), klien kirim jawaban dan terima hasil | 1+2 |
| 2 | **Progres dibuang diam-diam saat melewati batas laju** (±40 pesan/detik); `net.js` menganggap terkirim | Kemungkinan kecil progres hilang | Server kirim `notice`/nack, klien antre ulang | 1 |
| 3 | **Tidak ada uji modul browser** | Bug seperti komentar di tengah baris lolos CI | Uji headless (Playwright/Puppeteer) yang memuat `/play` mode tamu dan memeriksa konsol | 6 |
| 4 | **Nilai 0–100 di Rekap guru selalu dari 420**, rapor sementara siswa dari pos yang sudah dikerjakan | Angka guru dan siswa berbeda di tengah ekspedisi | Tampilkan keduanya di Rekap atau beri keterangan | 1+5 |
| 5 | **Anti-aliasing hanya dipasang saat halaman dibuka** | Ringan → Tinggi tanpa AA sampai muat ulang | Buat ulang renderer saat ganti mode, atau beri tahu pengguna | 3 |
| 6 | **Jembatan cahaya sampai 60 mesh per jembatan** | Beban draw call | Gabung jadi satu mesh / InstancedMesh, uji di browser asli | 3 |
| 7 | **`server.js` satu berkas ±90 KB** | Sulit dibagi antar orang | Pecah per domain (`server/akun.js`, `regu.js`, `pjbl.js`, `rpg.js`, `kampung.js`) tanpa framework | 1 |
| 8 | **Persistensi satu JSON** | Satu instance per kelas, tidak bisa di-scale | Cukup untuk 1 kelas; bila multi-kelas, pertimbangkan SQLite | 1 |
| 9 | **Versi tidak sinkron** (`package.json` 0.9.0, fitur 1.7, README "prototipe 0.6") | Membingungkan | Samakan versi dan perbarui status README | Dok |
| 10 | **XP siswa lama bisa sedikit turun** setelah penjepitan bintang | Siswa mungkin bertanya | Beri tahu guru sebelum rilis | — |

---

## 10. Ide pengembangan berikutnya

Dari roadmap di `MEMORY.md` (8 fitur RPG/multiplayer pilihan pengguna, 3 sudah jadi):

1. **Tunggangan & perjalanan cepat:** gerak antar wilayah lebih cepat; titik perjalanan cepat di desa yang sudah dikunjungi. (Area 3 + 4)
2. **Duel kuis 1 lawan 1:** bank soal di server, tanpa kekerasan, bisa dimatikan guru. (Area 1 + 4)
3. **Teman & hadiah:** relasi antarsiswa tersimpan, harus terbaca dan bisa dimatikan guru. (Area 1 + 4 + 5)
4. **Pesan pribadi yang dibaca guru.** (Area 1 + 5)

Usulan dari hasil sesi ini:

5. **Validasi jawaban sepenuhnya di server** (utang #1). Prasyarat untuk penilaian berisiko tinggi.
6. **Uji browser otomatis di CI** (utang #3): muat `/play` mode tamu, masuk Pos 1–6, ganti GRAFIS, mainkan mini-game, gagal bila ada error konsol.
7. **Dasbor guru: notifikasi ⚠** saat segel dibatalkan server, dengan alasan yang mudah dibaca.
8. **Pecah `server.js` per domain** agar kerja paralel tidak berebut satu file.
9. **Mode presentasi Pos 6** di layar proyektor kelas.
10. **Sinkronisasi dokumen otomatis:** skrip kecil yang memeriksa angka kunci (420, 630–795 kkal, `MIN_REASON`) sama di kode dan dokumen.

---

## 11. Indeks dokumen lain

| Dokumen | Isi |
| :-- | :-- |
| [TUPOKSI.md](TUPOKSI.md) | Tupoksi 6 agent, rutinitas sesi kantor, rencana sesi berikutnya |
| [CLAUDE.md](CLAUDE.md) | Panduan teknis terlengkap untuk agent (arsitektur rinci, protokol WS, semua subsistem) |
| [AGENTS.md](AGENTS.md) | Panduan singkat untuk agent lain |
| [MEMORY.md](MEMORY.md) | Riwayat keputusan scope 0.3 → 1.7 |
| [README.md](README.md) | Pengenalan untuk guru dan pengguna |
| [Desain_Game_NUTRANTARA.docx.md](Desain_Game_NUTRANTARA.docx.md) | Dokumen desain utama (GDD) |
| [Paket_Persiapan_Pengembangan_NUTRANTARA.docx.md](Paket_Persiapan_Pengembangan_NUTRANTARA.docx.md) | Keputusan implementasi, rencana uji, risiko |
| [docs/arsitektur/README.md](docs/arsitektur/README.md) | Indeks 15 dokumen arsitektur (sistem, kode, engine, RBAC, CI/CD, …) |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Panduan deploy LAN, Docker, Render, statis |
| [docs/PJBL_POS_1-6.md](docs/PJBL_POS_1-6.md) | Konten PjBL POS 1–6 (acuan 16–18 tahun) |
| [docs/PRD.md](docs/PRD.md) | Kebutuhan produk |
| [docs/REVIEW_KODE.md](docs/REVIEW_KODE.md) | Hasil review kode 27 Nov 2026 |
| [docs/KARAKTER.md](docs/KARAKTER.md) | Desain karakter dan peta |
