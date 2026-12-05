# Arsitektur COO — Operasional

*28 November 2026, NUTRANTARA 1.7. Sudut pandang penanggung jawab operasional: siapa melakukan apa, bagaimana satu sesi kelas berjalan, dan prosedur saat ada masalah. Teknis deploy ada di [DEPLOY](../DEPLOY.md); hak akses di [11_RBAC.md](11_RBAC.md).*

## 1. Peran operasional

| Peran | Tanggung jawab | Alat |
| :-- | :-- | :-- |
| Guru (admin kelas) | Menjalankan sesi, kode kelas, buka/tutup pos, Butik, musik, Bos, reset kata sandi, ekspor rekap | `/admin` + PIN |
| Siswa | Bermain dengan alias, bekerja dalam regu 1–4 | `/play` |
| Pengelola teknis | Deploy, PIN, cadangan, pemantauan `/health` | Render/Docker, GitHub |
| Sekolah | Persetujuan lokasi & masa simpan data siswa | Kebijakan sekolah |

## 2. Siklus semester

1. **Sebelum semester:** deploy versi terbaru di luar jam pelajaran, ganti PIN, atur kode kelas, cek `/health` (`storage: true`).
2. **Pekan pertama:** siswa daftar alias, bentuk regu (kode 6 karakter / tautan `?regu=`).
3. **Pekan berjalan:** sesi kelas (bagian 3), PjBL POS 1–6 sesuai jadwal.
4. **Akhir semester:** ekspor Rekap (Excel) dan JSON cadangan, simpan sesuai kebijakan, lalu reset atau hapus data.

## 3. Prosedur satu sesi kelas (±2 JP)

| Waktu | Langkah | Di panel guru |
| :-- | :-- | :-- |
| −15 mnt | Nyalakan server (LAN: `npm start`) atau cek `/health` | Catat PIN |
| −5 mnt | Buka pos yang dipakai hari ini | `set-posts` |
| 0 | Siswa masuk lobi → pilih pulau → dunia | Peta langsung |
| Tengah | Pantau progres dan ⚠; teleport siswa tersesat | `teleport` |
| Opsional | Acara kelas Bos Mitos Gizi 5–10 menit | `boss-start` |
| Akhir | Jeda permainan, refleksi, lihat rekap | `set-paused`, Rekap |

## 4. Kapasitas dan batas layanan

- ≤ 60 alias per server; satu server per kelas.
- Deploy membuat server berhenti beberapa detik: **jangan deploy di jam pelajaran**.
- Restart mengakhiri acara Bos tanpa hadiah (data lain aman di disk).
- Laptop lemah: arahkan siswa ke grafis "3D Ringan" atau 2D.

## 5. Penanganan masalah (runbook)

| Gejala | Tindakan pertama |
| :-- | :-- |
| Siswa tidak bisa tersambung (LAN) | Satu Wi-Fi? Izinkan Node.js di Windows Firewall (Private) |
| Halaman jalan tapi tanpa multipemain | Server mati → game tetap jalan luring; nyalakan server, siswa muat ulang |
| `/health` → `storage: false` | Disk tidak bisa ditulis: cek mount `/data`; jangan mulai sesi sampai beres |
| Siswa lupa kata sandi | `reset-password` di panel guru |
| ⚠ di progres siswa | Lihat `detail`; status tidak sah, bukan nilai otomatis salah |
| Lag berat | Kurangi grafis siswa; cek jumlah pemain & jaringan |
| Data hilang setelah deploy | Pulihkan snapshot disk Render (7 hari) atau impor JSON cadangan |

## 6. Data siswa dan kepatuhan

- Alias saja, tanpa nama lengkap. Obrolan dapat dibaca guru (beri tahu siswa).
- Angka gizi Pos 1–5 adalah data simulasi, bukan saran gizi.
- Cadangan JSON berisi jawaban & obrolan: simpan di tempat yang disetujui sekolah, hapus setelah masa simpan.
- Perluasan ke publik memerlukan kebijakan privasi, persetujuan orang tua, dan prosedur kebocoran data (UU PDP) sebelum dibuka.

## 7. Indikator operasional (KPI)

| KPI | Target |
| :-- | :-- |
| Sesi tanpa gangguan server | ≥ 95% |
| Siswa berhasil masuk dalam 5 menit pertama | ≥ 90% |
| Rekap diekspor tiap akhir unit | 100% |
| Cadangan sebelum tiap reset/deploy besar | 100% |
| Pos tersegel per regu per unit | Sesuai rencana guru |
