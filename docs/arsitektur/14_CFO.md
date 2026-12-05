# Arsitektur CFO — Biaya dan Keuangan

*28 November 2026, NUTRANTARA 1.7. Sudut pandang penanggung jawab keuangan: ke mana uang pergi, apa pendorong biayanya, dan bagaimana biaya berubah bila skala berubah. Semua angka harga adalah **perkiraan** yang harus dicek ulang di situs penyedia sebelum dianggarkan.*

## 1. Prinsip biaya

1. **Biaya nol bisa.** Mode LAN (laptop guru) dan hosting statis (satu pemain) tidak butuh biaya server.
2. **Tanpa lisensi.** Semua dependensi bersumber terbuka (`ws`, Three.js). Tidak ada aset berbayar: model 3D, budaya, dan musik dibuat prosedural.
3. **Tanpa layanan pihak ketiga berbayar.** Tidak ada CDN, analitik, basis data terkelola, atau API AI.
4. **Satu server = satu kelas**, jadi biaya naik linier per kelas, bukan per siswa.

## 2. Struktur biaya saat ini

| Pos | Mode LAN | Mode cloud (Render, sekarang) | Catatan |
| :-- | :-- | :-- | :-- |
| Server | Rp0 (laptop guru) | Starter ±US$7/bulan | `render.yaml`, region Singapura |
| Disk data 1 GB | — | ±US$0,25/bulan | Snapshot harian 7 hari termasuk |
| Domain | — | Opsional | Bisa pakai `*.onrender.com` |
| CI | Rp0 | Rp0 | GitHub Actions, kuota gratis repo |
| Listrik/Wi-Fi sekolah | Ada (sudah dimiliki) | — | |
| **Total kas per kelas** | **Rp0** | **±US$7–8/bulan** | ≈ Rp115–130 rb (kurs ±Rp16.000) |

Biaya tersembunyi terbesar adalah **waktu**: pengembangan, waktu guru menyiapkan kelas, dan dukungan teknis.

## 3. Pendorong biaya (cost drivers)

| Pendorong | Pengaruh | Kendali di kode |
| :-- | :-- | :-- |
| Jumlah kelas serentak | Linier: +1 instance per kelas | `NUTRANTARA_MAX_PLAYERS` |
| Jumlah pemain per kelas | Bandwidth naik kuadratik (siaran posisi) | Batas 60 |
| Data per siswa | ±11 KB per ekspedisi selesai; 1 GB cukup untuk ribuan siswa | `MAX_PROGRESS` 96 KB |
| Ukuran unduhan klien | Bandwidth keluar | Gambar `.webp`, tanpa audio, Three.js terkompresi |
| Jam aktif | Starter selalu menyala | Mode `free` untuk demo (data hilang) |

## 4. Skenario anggaran (perkiraan)

| Skenario | Arsitektur | Perkiraan kas/bulan |
| :-- | :-- | :-- |
| Pilot 1 kelas | 1 × Starter + disk | ±US$8 |
| 1 sekolah, 6 kelas | 6 instance atau LAN per kelas | US$0 (LAN) – ±US$48 |
| 10 sekolah | Perlu tahap T3 di [13_CTO.md](13_CTO.md): DB terkelola + beberapa instance | ±US$50–150 + biaya pengembangan |
| Publik luas | Tahap T4 + kepatuhan UU PDP, moderasi | Ratusan US$ + biaya hukum & operasional |

Lompatan biaya terbesar bukan di server, melainkan di **pengembangan ulang** (T3/T4) dan **kepatuhan data anak**.

## 5. Model nilai (bukan model pendapatan)

NUTRANTARA saat ini adalah alat pembelajaran tanpa monetisasi. Butik Nusantara memakai **poin belajar**, bukan uang, dan tidak mengurangi skor. Bila suatu saat ada pendanaan, pilihannya:

- Anggaran sekolah/MGMP per kelas (paling sederhana: biaya Starter per semester).
- Hibah/program pendidikan untuk perluasan ke banyak sekolah.
- **Tidak disarankan:** iklan atau pembelian dalam game untuk siswa di bawah umur.

## 6. Kontrol keuangan

- Pakai satu akun Render milik sekolah, bukan pribadi; pasang batas tagihan/notifikasi.
- Matikan atau turunkan ke `free` saat libur semester (setelah ekspor JSON cadangan dari panel guru).
- Tinjau tagihan tiap bulan terhadap jumlah kelas aktif.
- Setiap perubahan skala dibahas dulu dari sisi biaya sebelum diimplementasikan.
