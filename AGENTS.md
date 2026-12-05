# Panduan Codex untuk NUTRANTARA

Root proyek adalah `D:\nutrantara`. Jalankan perintah dan lakukan perubahan gim dari folder ini.

- Baca [CLAUDE.md](CLAUDE.md) untuk arsitektur, konvensi, dan perintah yang sudah digunakan. Baca [MEMORY.md](MEMORY.md) sebelum mengubah cakupan. Periksa kode dan tes terkait untuk memverifikasi keadaan saat ini.
- Rujuk [GDD](Desain_Game_NUTRANTARA.docx.md), [paket persiapan](Paket_Persiapan_Pengembangan_NUTRANTARA.docx.md), dan [indeks arsitektur](docs/arsitektur/README.md) saat mengubah misi, mekanik, dunia, atau panel guru.
- Gunakan bahasa Indonesia untuk teks antarmuka, komentar baru, dan dokumentasi. Jaga gim tetap orisinal. Pakai alias dan data uji untuk pengujian kelas.
- Gunakan `npm start` untuk menjalankan server kelas dan `npm test` untuk smoke test server. Periksa alur di browser untuk perubahan gameplay atau UI. Jika menyentuh alur bersama, periksa mode kelas dan mode tamu yang terdampak.
